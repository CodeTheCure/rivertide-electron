import fs from 'fs';
import path from 'path';
import { app, safeStorage } from 'electron';
import { AppConfig, DEFAULT_CONFIG } from '../src/types/config';

/** Placeholder sent to the renderer in place of a stored credential. */
export const REDACTED_SECRET = '••••••••';

// ─── Secret-at-rest helpers ────────────────────────────────────────────────

function encryptValue(value: unknown): unknown {
  if (typeof value !== 'string' || !value) return value;
  if (!safeStorage.isEncryptionAvailable()) return value;
  try {
    return { __enc: safeStorage.encryptString(value).toString('base64') };
  } catch {
    return value;
  }
}

function decryptValue(value: unknown): string {
  if (value && typeof value === 'object' && typeof (value as any).__enc === 'string') {
    try {
      return safeStorage.decryptString(Buffer.from((value as any).__enc, 'base64'));
    } catch {
      // Keychain entry is gone (restored backup, different machine, etc.).
      // Drop the unusable ciphertext instead of failing the whole config load.
      console.error('[ConfigStore] could not decrypt stored credential — the key must be re-entered');
      return '';
    }
  }
  return typeof value === 'string' ? value : '';
}

/** Encrypt credentials before they hit disk. */
function encryptSecrets(config: AppConfig): Record<string, unknown> {
  const providers = config.llmProviders && typeof config.llmProviders === 'object'
    ? config.llmProviders
    : {};
  return {
    ...config,
    groqApiKey: encryptValue(config.groqApiKey),
    llmProviders: Object.fromEntries(
      Object.entries(providers).map(([id, provider]) => [
        id,
        { ...provider, apiKey: encryptValue(provider?.apiKey) },
      ]),
    ),
  };
}

/** Decrypt credentials read from disk (also tolerates legacy plaintext). */
function decryptSecrets(raw: any): any {
  if (!raw || typeof raw !== 'object') return raw;
  const out: any = { ...raw };
  out.groqApiKey = decryptValue(raw.groqApiKey);
  if (raw.llmProviders && typeof raw.llmProviders === 'object' && !Array.isArray(raw.llmProviders)) {
    out.llmProviders = Object.fromEntries(
      Object.entries(raw.llmProviders).map(([id, provider]: [string, any]) => [
        id,
        { ...(provider ?? {}), apiKey: decryptValue(provider?.apiKey) },
      ]),
    );
  }
  return out;
}

/** Copy of the config safe to hand to the renderer (credentials masked). */
function redactSecrets(config: AppConfig): AppConfig {
  const providers = config.llmProviders && typeof config.llmProviders === 'object'
    ? config.llmProviders
    : {};
  return {
    ...config,
    groqApiKey: config.groqApiKey ? REDACTED_SECRET : '',
    llmProviders: Object.fromEntries(
      Object.entries(providers).map(([id, provider]) => [
        id,
        { ...provider, apiKey: provider?.apiKey ? REDACTED_SECRET : '' },
      ]),
    ),
  };
}

/** Which providers currently have a saved credential. */
export function providerKeyStatus(config: AppConfig): Record<string, boolean> {
  const providers = config.llmProviders ?? {};
  const status: Record<string, boolean> = {};
  for (const id of Object.keys(providers)) status[id] = Boolean(providers[id]?.apiKey);
  if (config.groqApiKey) status.groq = true;
  return status;
}

/**
 * Apply all migrations to a raw config object. Returns { config, changed }.
 * Pure function — no side effects, no file I/O.
 */
export function migrateConfig(raw: any): { config: AppConfig; changed: boolean } {
  const result = { ...DEFAULT_CONFIG, ...raw };
  let changed = false;

  // The old default muted system audio and had no setting to control it.
  // Turn that inherited default off once, while preserving future user choices.
  // A brand-new install has no persisted settings to migrate; DEFAULT_CONFIG
  // already contains the new opt-in value and migration marker. Only legacy
  // non-empty config files need this one-time normalization.
  if (raw && Object.keys(raw).length > 0 && typeof raw.muteSystemAudioDefaultApplied !== 'boolean') {
    result.muteSystemAudio = false;
    result.muteSystemAudioDefaultApplied = true;
    changed = true;
  }

  // Migration 1: personalDictionary string[] → DictionaryEntry[]
  if (Array.isArray(result.personalDictionary) && result.personalDictionary.length > 0
      && typeof result.personalDictionary[0] === 'string') {
    result.personalDictionary = result.personalDictionary.map((w: string) => ({
      word: w, source: 'manual', addedAt: Date.now(),
    }));
    changed = true;
  }

  // Migration 2: old provider fields → simplified config
  // If old sttProvider was set and not 'local', mark as migrated
  if (result.sttProvider && result.sttProvider !== 'local') {
    result.sttProvider = 'local';
    changed = true;
  }

  // Migration 3: remove old providers record if it exists but is complex
  if (result.providers && typeof result.providers === 'object') {
    // Clear old provider configs to free space
    const hasOldData = Object.keys(result.providers).length > 0;
    if (hasOldData) {
      result.providers = {};
      changed = true;
    }
  }

  // Migration 4: rename cerebrasApiKey → groqApiKey
  if (result.cerebrasApiKey) {
    if (!result.groqApiKey) {
      result.groqApiKey = result.cerebrasApiKey;
      changed = true;
    }
    // Drop the legacy key either way, so a stale credential isn't left on disk.
    delete result.cerebrasApiKey;
    changed = true;
  }

  // Migration 5: ensure llmProviders is a well-formed record
  if (!result.llmProviders || typeof result.llmProviders !== 'object' || Array.isArray(result.llmProviders)) {
    result.llmProviders = {};
    changed = true;
  } else {
    // Shallow-spreading DEFAULT_CONFIG shares this nested object by reference.
    // Without this copy, seeding below would mutate the module-level default and
    // leak one user's credentials into every later load.
    result.llmProviders = { ...result.llmProviders };
  }
  if (typeof result.activeLlmProvider !== 'string' || !result.activeLlmProvider) {
    result.activeLlmProvider = 'groq';
    changed = true;
  }

  // Migration 6: seed the Groq entry from the legacy top-level key
  if (result.groqApiKey && !result.llmProviders.groq?.apiKey) {
    result.llmProviders.groq = {
      apiKey: result.groqApiKey,
      baseUrl: '',
      model: '',
    };
    changed = true;
  }

  return { config: result, changed };
}

// ─── ConfigStore ─────────────────────────────────────────────────────────────

export class ConfigStore {
  private filePath: string;
  private data: AppConfig;

  constructor() {
    const userDir = app?.getPath?.('userData') ?? path.join(process.env.HOME || '.', '.rivertide');
    this.filePath = path.join(userDir, 'config.json');
    const { config, changed } = this.load();
    this.data = config;
    if (changed) this.save();
  }

  private load(): { config: AppConfig; changed: boolean } {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
        return migrateConfig(decryptSecrets(raw));
      }
    } catch (e) {
      console.error('[ConfigStore] load error — attempting backup recovery:', e);
      const bakPath = this.filePath + '.bak';
      try {
        if (fs.existsSync(bakPath)) {
          const raw = JSON.parse(fs.readFileSync(bakPath, 'utf-8'));
          console.log('[ConfigStore] recovered from backup');
          return migrateConfig(decryptSecrets(raw));
        }
      } catch (bakErr) {
        console.error('[ConfigStore] backup recovery also failed:', bakErr);
      }
    }
    return { config: { ...DEFAULT_CONFIG }, changed: false };
  }

  private save(): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmpPath = this.filePath + '.tmp';
      const json = JSON.stringify(encryptSecrets(this.data), null, 2);
      // Credentials live in this file — keep it owner-only.
      fs.writeFileSync(tmpPath, json, { encoding: 'utf-8', mode: 0o600 });
      try { fs.chmodSync(tmpPath, 0o600); } catch {}
      if (fs.existsSync(this.filePath)) {
        try {
          fs.copyFileSync(this.filePath, this.filePath + '.bak');
          fs.chmodSync(this.filePath + '.bak', 0o600);
        } catch {}
      }
      fs.renameSync(tmpPath, this.filePath);
      try { fs.chmodSync(this.filePath, 0o600); } catch {}
    } catch (e) {
      console.error('[ConfigStore] save error:', e);
    }
  }

  get<K extends keyof AppConfig>(key: K): AppConfig[K] {
    return this.data[key];
  }

  set<K extends keyof AppConfig>(key: K, value: AppConfig[K]): void {
    this.data[key] = value;
    this.save();
  }

  getAll(): AppConfig {
    return { ...this.data };
  }

  /** Config with credentials masked — the only shape the renderer should see. */
  getAllRedacted(): AppConfig {
    return redactSecrets(this.data);
  }

  getRedacted<K extends keyof AppConfig>(key: K): AppConfig[K] {
    return redactSecrets(this.data)[key];
  }

  hasSecret(providerId: string): boolean {
    return Boolean(this.data.llmProviders?.[providerId]?.apiKey || (providerId === 'groq' && this.data.groqApiKey));
  }
}
