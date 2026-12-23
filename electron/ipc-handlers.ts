import { app, ipcMain, clipboard, globalShortcut, systemPreferences, screen, shell } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { state, isMac, isDev } from './app-state';
import { errMsg } from './utils';
import { registerShortcuts, toggleRecording } from './shortcut-manager';
import { restartFnMonitor } from './fn-monitor';
import { schedulePostPipelineExtraction, recordTypedText } from './auto-dict';
import { schedulePostPipelineKG } from './knowledge-graph-extractor';
import { restoreSystemAudio } from './audio-control';
import { REDACTED_SECRET, providerKeyStatus } from './config-store';
import { GROQ_MODEL, DEFAULT_CONFIG, AppConfig, LLM_PROVIDER_MAP } from '../src/types/config';

// ─── Module state ───────────────────────────────────────────────────────────

let pipelineRunning = false;
let pipelineStartedAt = 0;
const PIPELINE_TIMEOUT_MS = 60_000;
const MAX_CHAT_HISTORY_BYTES = 2 * 1024 * 1024;

// ─── IPC trust boundary ─────────────────────────────────────────────────────
// Every handler rejects calls that do not originate from one of our own
// windows, so an injected frame or webview cannot drive privileged APIs.

function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const frameUrl = event.senderFrame?.url ?? '';
  try {
    const url = new URL(frameUrl);
    if (isDev) return url.origin === 'http://localhost:5173';
    if (url.protocol !== 'file:') return false;
    const distDir = path.resolve(__dirname, '../../dist');
    const filePath = path.resolve(fileURLToPath(url));
    const rel = path.relative(distDir, filePath);
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch {
    return false;
  }
}

function handle<A extends unknown[], R>(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: A) => R,
) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) throw new Error(`Blocked ${channel}: untrusted sender`);
    return listener(event, ...(args as A));
  });
}

function on(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void) {
  ipcMain.on(channel, (event, ...args) => {
    if (!isTrustedSender(event)) return;
    listener(event, ...args);
  });
}

// ─── Config write validation ────────────────────────────────────────────────

const CONFIG_KEYS = new Set(Object.keys(DEFAULT_CONFIG));
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function assertConfigKey(key: unknown): asserts key is keyof AppConfig {
  if (typeof key !== 'string' || FORBIDDEN_KEYS.has(key) || !CONFIG_KEYS.has(key)) {
    throw new Error(`Invalid config key: ${String(key)}`);
  }
}

/** Keep only the fields we persist for a provider, masking never overwrites a key. */
function sanitizeProviders(value: unknown, existing: AppConfig['llmProviders']): AppConfig['llmProviders'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid value for llmProviders');
  }
  const out: AppConfig['llmProviders'] = {};
  for (const [id, rawProvider] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[a-z0-9_-]{1,40}$/i.test(id)) continue;
    const provider = (rawProvider && typeof rawProvider === 'object' ? rawProvider : {}) as Record<string, unknown>;
    const incomingKey = typeof provider.apiKey === 'string' ? provider.apiKey : '';
    out[id] = {
      apiKey: incomingKey === REDACTED_SECRET ? (existing[id]?.apiKey ?? '') : incomingKey,
      baseUrl: String(provider.baseUrl ?? '').slice(0, 500),
      model: String(provider.model ?? '').slice(0, 200),
    };
  }
  return out;
}

export function setupIPC() {
  on('command:message', (_event, message: { id: string; role: 'user' | 'assistant'; content: string; timestamp: number }) => {
    if (state.mainWindow && !state.mainWindow.isDestroyed()) {
      state.mainWindow.webContents.send('command:message', message);
    }
  });

  // ─── Config ──────────────────────────────────────────────────────────────
  handle('config:get', (_e, key: string) => {
    assertConfigKey(key);
    return state.configStore!.getRedacted(key);
  });
  handle('config:set', (event, key: string, val: any) => {
    assertConfigKey(key);
    if (key === 'groqApiKey') {
      if (typeof val !== 'string') throw new Error('Invalid value for groqApiKey');
      // The mask means "unchanged" — never overwrite the stored credential with it.
      if (val !== REDACTED_SECRET) state.configStore!.set('groqApiKey', val.slice(0, 500));
    } else if (key === 'llmProviders') {
      state.configStore!.set(
        'llmProviders',
        sanitizeProviders(val, state.configStore!.getAll().llmProviders),
      );
    } else {
      state.configStore!.set(key, val);
    }
    if (key === 'onboardingCompleted' || key === 'onboardingDictationEnabled' || key === 'localWhisperModelDownloaded') {
      if (val) restartFnMonitor(toggleRecording, registerShortcuts);
      // Always re-evaluate: a falsy value must unregister the hotkey again.
      registerShortcuts();
    }
    if (key === 'launchOnStartup') {
      app.setLoginItemSettings({ openAtLogin: !!val });
    }
    if (key === 'history') {
      const senderId = event.sender.id;
      for (const win of [state.mainWindow, state.overlayWindow]) {
        if (win && !win.isDestroyed() && win.webContents.id !== senderId) {
          win.webContents.send('config:history-updated', val);
        }
      }
    }
    return true;
  });
  handle('config:getAll', () => state.configStore!.getAllRedacted());

  // Credential status only — keys themselves never cross the bridge.
  handle('secrets:status', () => providerKeyStatus(state.configStore!.getAll()));
  handle('secrets:clearProviderKey', (_e, providerId: string) => {
    if (typeof providerId !== 'string' || !/^[a-z0-9_-]{1,40}$/i.test(providerId)) {
      throw new Error('Invalid provider id');
    }
    if (providerId === 'groq') state.configStore!.set('groqApiKey', '');
    const providers = { ...state.configStore!.getAll().llmProviders };
    if (providers[providerId]) {
      providers[providerId] = { ...providers[providerId], apiKey: '' };
      state.configStore!.set('llmProviders', providers);
    }
    return true;
  });

  // ─── Whisper Model Management ────────────────────────────────────────────

  handle('whisper:isDownloaded', () => {
    return state.sttService!.getWhisperService().isModelDownloaded();
  });

  handle('whisper:isDownloading', () => {
    return state.sttService!.getWhisperService().isDownloading();
  });

  handle('whisper:modelSize', () => {
    return state.sttService!.getWhisperService().modelFileSize();
  });

  handle('whisper:isBinaryAvailable', () => {
    return state.sttService!.getWhisperService().isBinaryAvailable();
  });

  handle('whisper:startDownload', async (event) => {
    const ws = state.sttService!.getWhisperService();
    try {
      await ws.downloadModel(
        (percent) => {
          // Broadcast progress to all windows
          state.mainWindow?.webContents.send('whisper:download-progress', percent);
          state.overlayWindow?.webContents.send('whisper:download-progress', percent);
        },
        (stage) => {
          state.mainWindow?.webContents.send('whisper:download-stage', stage);
          state.overlayWindow?.webContents.send('whisper:download-stage', stage);
        },
      );
      // Update config to mark model as downloaded
      state.configStore!.set('localWhisperModelDownloaded' as any, true);
      registerShortcuts();
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message || String(e) };
    }
  });

  handle('whisper:cancelDownload', () => {
    state.sttService!.getWhisperService().cancelDownload();
    return true;
  });

  // ─── Media file storage ─────────────────────────────────────────────────

  const mediaDir = path.join(app.getPath('userData'), 'media');
  if (!fs.existsSync(mediaDir)) fs.mkdirSync(mediaDir, { recursive: true });

  const mediaDirResolved = path.resolve(mediaDir);
  function assertMediaPath(filePath: string): string {
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(mediaDirResolved + path.sep) && resolved !== mediaDirResolved) {
      throw new Error('Access denied: path outside media directory');
    }
    return resolved;
  }

  handle('media:save', (_e, filename: string, base64: string) => {
    const safeName = path.basename(filename);
    const filePath = path.join(mediaDir, safeName);
    assertMediaPath(filePath);
    fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
    return filePath;
  });

  handle('media:read', (_e, filePath: string) => {
    try {
      assertMediaPath(filePath);
      if (!fs.existsSync(filePath)) return null;
      return fs.readFileSync(filePath).toString('base64');
    } catch { return null; }
  });

  handle('media:delete', (_e, filePath: string) => {
    assertMediaPath(filePath);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return true;
  });

  // ─── Microphone permission ──────────────────────────────────────────────
  handle('mic:checkPermission', async () => {
    if (isMac) return systemPreferences.getMediaAccessStatus('microphone');
    return 'granted';
  });

  handle('mic:requestPermission', async () => {
    if (isMac) return systemPreferences.askForMediaAccess('microphone');
    return true;
  });

  // ─── Shortcuts ──────────────────────────────────────────────────────────
  handle('shortcuts:reregister', () => {
    restartFnMonitor(toggleRecording, registerShortcuts);
    registerShortcuts();
    return true;
  });

  handle('shortcuts:toggle-dictation', () => {
    toggleRecording();
    return true;
  });

  handle('shortcuts:suspend', () => {
    globalShortcut.unregisterAll();
    state.shortcutsSuspended = true;
    return true;
  });

  handle('shortcuts:resume', () => {
    state.shortcutsSuspended = false;
    registerShortcuts();
    return true;
  });

  // ─── STT ────────────────────────────────────────────────────────────────
  handle('stt:transcribe', async (_e, buf: ArrayBuffer, opts?: { language?: string }) => {
    try {
      const text = await state.sttService!.transcribe(Buffer.from(buf), state.configStore!.getAll(), opts);
      return { success: true, text };
    } catch (e) {
      return { success: false, error: errMsg(e) };
    }
  });

  // STT test
  handle('stt:testConnection', async () => {
    try {
      return await state.sttService!.testConnection();
    } catch (e) {
      return { success: false, error: errMsg(e) };
    }
  });

  // ─── Pipeline ───────────────────────────────────────────────────────────

  // Resolve context: wait for contextPromise + ocrPromise, merge OCR results
  async function resolveContext() {
    if (state.contextPromise) {
      try { await state.contextPromise; } catch {}
      state.contextPromise = null;
    }
    if (state.ocrPromise) {
      try {
        const ocrResult = await state.ocrPromise;
        if (ocrResult) {
          state.lastCapturedContext.screenContext = ocrResult.text;
          state.lastCapturedContext.screenshotDataUrl = ocrResult.screenshot;
          state.lastCapturedContext.ocrDurationMs = ocrResult.durationMs;
        }
      } catch (e) {
        console.error('[OCR] await error:', errMsg(e));
      }
      state.ocrPromise = null;
    }
    return state.lastCapturedContext;
  }

  function sendPhase(phase: string) {
    const wc = state.overlayWindow?.webContents;
    if (wc && !wc.isDestroyed()) wc.send('pipeline:phase', phase);
  }

  handle('pipeline:process', async (_e, buf: ArrayBuffer) => {
    if (pipelineRunning && Date.now() - pipelineStartedAt > PIPELINE_TIMEOUT_MS) {
      console.warn('[Pipeline] force-unlocking stale pipeline');
      pipelineRunning = false;
    }
    if (pipelineRunning) return { success: false, rawText: '', processedText: '', error: 'Pipeline busy' };
    pipelineRunning = true;
    pipelineStartedAt = Date.now();
    const cfg = state.configStore!.getAll();

    let sttDurationMs = 0;
    let llmDurationMs = 0;

    try {
      let raw: string;
      let ctx: import('./context-capture').CapturedContext;

      // ── Batch mode (local Whisper) ──
      sendPhase('stt');
      console.log('[Pipeline] Local Whisper STT');
      const sttStart = Date.now();
      const [sttText, resolvedCtx] = await Promise.all([
        state.sttService!.transcribe(Buffer.from(buf), cfg),
        resolveContext(),
      ]);
      raw = sttText;
      ctx = resolvedCtx;
      sttDurationMs = Date.now() - sttStart;
      console.log('[Pipeline] STT done in', sttDurationMs, 'ms:', raw.slice(0, 100));

      // Send STT text to overlay
      const overlayWC = state.overlayWindow?.webContents;
      if (overlayWC && !overlayWC.isDestroyed() && raw.trim()) {
        overlayWC.send('pipeline:stt-delta', { delta: raw, accumulated: raw });
      }

      if (!raw.trim()) {
        state.isRecording = false;
        sendPhase('done');
        return {
          success: true, rawText: '', processedText: '', skipped: true,
          sttModel: 'Local Whisper', llmModel: GROQ_MODEL,
          sttDurationMs, llmDurationMs,
        };
      }

      let processedText = raw;
      let systemPromptUsed = '';

      if (cfg.llmPostProcessing) {
        sendPhase('llm');
        console.log('[Pipeline] LLM via Groq');
        const llmStart = Date.now();
        try {
          const llmResult = await state.llmService!.process(raw, cfg, ctx);
          processedText = llmResult.text;
          systemPromptUsed = llmResult.systemPrompt;
          schedulePostPipelineExtraction(raw, processedText, cfg);
          schedulePostPipelineKG(raw, processedText, cfg);
        } catch (e) {
          console.warn('[Pipeline] LLM failed, falling back to raw STT:', errMsg(e));
          processedText = raw;
        }
        llmDurationMs = Date.now() - llmStart;
      }

      state.isRecording = false;
      sendPhase('done');

      return {
        success: true,
        rawText: raw,
        processedText,
        systemPrompt: systemPromptUsed,
        sttModel: 'Local Whisper',
        llmModel: GROQ_MODEL,
        sttDurationMs, llmDurationMs,
      };
    } catch (e) {
      state.isRecording = false;
      sendPhase('done');
      return {
        success: false, rawText: '', processedText: '', error: errMsg(e),
        sttModel: 'Local Whisper', llmModel: GROQ_MODEL,
        sttDurationMs, llmDurationMs,
      };
    } finally {
      pipelineRunning = false;
    }
  });

  // ─── LLM ────────────────────────────────────────────────────────────────
  handle('llm:process', async (_e, text: string, ctx?: Record<string, unknown>) => {
    try {
      const result = await state.llmService!.process(text, state.configStore!.getAll(), ctx);
      return { success: true, text: result.text };
    } catch (e) {
      return { success: false, error: errMsg(e) };
    }
  });

  handle('llm:rewrite', async (_e, text: string, instruction: string) => {
    try {
      const result = await state.llmService!.rewrite(text, instruction, state.configStore!.getAll());
      return { success: true, text: result };
    } catch (e) {
      return { success: false, error: errMsg(e) };
    }
  });

  // ─── Speech Analysis ────────────────────────────────────────────────────
  handle('analysis:analyze', async (_e, params: {
    rawText: string;
    processedText: string;
    durationMs: number;
  }) => {
    try {
      const config = state.configStore!.getAll();
      if (!config.speechAnalysisEnabled) {
        return { success: false, error: 'Speech analysis is disabled' };
      }
      const data = await state.llmService!.analyzeSpeech(
        params.rawText,
        params.processedText,
        params.durationMs,
        config,
      );
      return { success: true, data };
    } catch (e) {
      console.error('[SpeechAnalysis] IPC analysis failed:', errMsg(e));
      return { success: false, error: errMsg(e) };
    }
  });

  // ─── Chat ──────────────────────────────────────────────────────────────
  handle('chat:send', async (_e, message: string, history: Array<{ role: 'user' | 'assistant'; content: string }>) => {
    try {
      const cfg = state.configStore!.getAll();
      if (process.env.GROQ_API_KEY) {
        const activeId = cfg.activeLlmProvider || 'groq';
        const activeKey = cfg.llmProviders?.[activeId]?.apiKey || (activeId === 'groq' ? cfg.groqApiKey : '');
        if (!activeKey) {
          cfg.groqApiKey = process.env.GROQ_API_KEY;
          cfg.activeLlmProvider = 'groq';
        }
      }
      const kg = cfg.knowledgeGraph || [];
      const response = await state.llmService!.chat(
        [...history, { role: 'user', content: message }],
        cfg,
        kg,
      );
      return { success: true, response };
    } catch (e) {
      return { success: false, error: errMsg(e) };
    }
  });

  const chatHistoryPath = path.join(app.getPath('userData'), 'chat-history.json');

  handle('chat:history:save', async (_e, messages: Array<unknown>) => {
    try {
      if (!Array.isArray(messages) || messages.length > 500) {
        return { success: false, error: 'Invalid chat history payload' };
      }
      const json = JSON.stringify(messages, null, 2);
      if (Buffer.byteLength(json, 'utf8') > MAX_CHAT_HISTORY_BYTES) {
        return { success: false, error: 'Chat history is too large to save' };
      }
      fs.writeFileSync(chatHistoryPath, json, { encoding: 'utf-8', mode: 0o600 });
      return { success: true };
    } catch (e) {
      return { success: false, error: errMsg(e) };
    }
  });

  handle('chat:history:load', async () => {
    try {
      if (!fs.existsSync(chatHistoryPath)) return [];
      const raw = fs.readFileSync(chatHistoryPath, 'utf-8');
      return JSON.parse(raw);
    } catch {
      return [];
    }
  });

  // ─── LLM Provider connection test ───────────────────────────────────────
  handle('groq:testConnection', async (_e, candidate?: {
    providerId?: string;
    apiKey?: string;
    baseUrl?: string;
    model?: string;
  }) => {
    try {
      const saved = state.configStore!.getAll();
      const testConfig: AppConfig = {
        ...saved,
        llmProviders: { ...(saved.llmProviders ?? {}) },
      };

      const rawId = candidate && typeof candidate === 'object' && typeof candidate.providerId === 'string'
        ? candidate.providerId.trim()
        : '';
      if (rawId) {
        if (!/^[a-z0-9_-]{1,40}$/i.test(rawId)) throw new Error('Invalid provider id');
        testConfig.activeLlmProvider = rawId;
      }

      const activeId = testConfig.activeLlmProvider || 'groq';
      const def = LLM_PROVIDER_MAP[activeId] ?? LLM_PROVIDER_MAP.groq;
      const existing = testConfig.llmProviders[def.id] ?? { apiKey: '', baseUrl: '', model: '' };
      const override = { ...existing };

      if (candidate && typeof candidate === 'object') {
        if (typeof candidate.apiKey === 'string' && candidate.apiKey.trim()) {
          const nextKey = candidate.apiKey.trim().slice(0, 500);
          override.apiKey = nextKey;
          if (def.id === 'groq') testConfig.groqApiKey = nextKey;
        }
        if (typeof candidate.baseUrl === 'string') {
          override.baseUrl = candidate.baseUrl.trim().slice(0, 500);
        }
        if (typeof candidate.model === 'string') {
          override.model = candidate.model.trim().slice(0, 200);
        }
      }

      if (def.id === 'groq' && !override.apiKey && !testConfig.groqApiKey && process.env.GROQ_API_KEY) {
        testConfig.groqApiKey = process.env.GROQ_API_KEY;
      }
      testConfig.llmProviders[def.id] = override;

      const effectiveKey = override.apiKey || (def.id === 'groq' ? testConfig.groqApiKey : '');
      if (def.requiresKey && !effectiveKey) {
        throw new Error(`No API key configured for ${def.name}.`);
      }

      const msg = await state.llmService!.testConnection(testConfig);
      return { success: true, message: msg };
    } catch (e) {
      const detail = errMsg(e);
      console.warn('[LLM] Connection test failed:', detail);
      return { success: false, error: detail };
    }
  });

  // ─── Clipboard ──────────────────────────────────────────────────────────
  handle('clipboard:write', (_e, text: string) => { clipboard.writeText(text); return true; });

  // ─── Onboarding practice delivery ───────────────────────────────────────
  // During the practice step the transcript must land in the onboarding draft,
  // not at the OS cursor: typeAtCursor drives ⌘V through System Events, which
  // needs Accessibility permission a new user has not granted yet.
  handle('onboarding:deliverText', (_e, text: string) => {
    const practicing =
      !state.configStore?.get('onboardingCompleted') &&
      !!state.configStore?.get('onboardingDictationEnabled');
    if (!practicing) return false;
    if (typeof text !== 'string' || !text.trim()) return false;
    if (state.mainWindow && !state.mainWindow.isDestroyed()) {
      state.mainWindow.webContents.send('onboarding:practice-text', text);
    }
    return true;
  });

  // ─── Type at cursor ─────────────────────────────────────────────────────
  handle('text:typeAtCursor', async (_e, text: string) => {
    let prevClipboard = '';
    let pasted = false;
    try {
      prevClipboard = clipboard.readText();
      clipboard.writeText(text);
      await new Promise((r) => setTimeout(r, 50));

      // Build AppleScript as argv instead of a shell string so app names can
      // never break out into a shell command.
      const runAppleScript = (script: string, timeout = 1500) =>
        execFileSync('osascript', ['-e', script], { timeout, stdio: 'ignore' });

      if (isMac) {
        const bid = (state.lastCapturedContext?.bundleId || '').replace(/[^a-zA-Z0-9._-]/g, '');
        const targetApp = (state.lastCapturedContext?.appName || '').replace(/[^a-zA-Z0-9 ._-]/g, '');
        if (bid) {
          try {
            runAppleScript(`tell application id "${bid}" to activate`);
            await new Promise((r) => setTimeout(r, 120));
          } catch {
            if (targetApp) {
              try {
                runAppleScript(`tell application "${targetApp}" to activate`);
                await new Promise((r) => setTimeout(r, 120));
              } catch {}
            }
          }
        }
      }

      if (isMac) {
        runAppleScript('tell application "System Events" to keystroke "v" using command down');
      } else if (process.platform === 'win32') {
        execFileSync('powershell', [
          '-NoProfile',
          '-Command',
          "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')",
        ], { timeout: 5000 });
      } else {
        try {
          execFileSync('xdotool', ['key', 'ctrl+v'], { timeout: 5000 });
        } catch {
          execFileSync('xdotool', ['type', '--', text], { timeout: 5000 });
        }
      }
      pasted = true;

      recordTypedText(text);
      return { success: true };
    } catch (e) {
      return { success: false, error: errMsg(e) };
    } finally {
      if (pasted) {
        setTimeout(() => {
          try { if (clipboard.readText() === text) clipboard.writeText(prevClipboard); } catch {}
        }, 500);
      } else {
        try { clipboard.writeText(prevClipboard); } catch {}
      }
    }
  });

  // ─── Window controls ────────────────────────────────────────────────────
  handle('window:minimize', () => state.mainWindow?.minimize());
  handle('window:maximize', () => {
    state.mainWindow?.isMaximized() ? state.mainWindow.unmaximize() : state.mainWindow?.maximize();
  });
  handle('window:close', () => state.mainWindow?.hide());
  handle('window:toggleFullscreen', () => {
    const win = state.mainWindow;
    if (!win) return false;
    const next = !win.isFullScreen();
    win.setFullScreen(next);
    return next;
  });
  handle('window:hideOverlay', () => {
    if (state.isRecording) state.isRecording = false;
    const ACTIVATE_SUPPRESS_MS = 600;
    state.suppressActivateUntil = Date.now() + ACTIVATE_SUPPRESS_MS;
    if (!state.overlayWindow) return;
    state.overlayWindow.setOpacity(0);
    if (isMac) app.hide();
    const display = screen.getPrimaryDisplay();
    const { x: dX, y: dY, width: dW, height: dH } = display.workArea;
    const pillW = 140, pillH = 40;
    state.overlayWindow.setBounds({
      width: pillW, height: pillH,
      x: dX + Math.round((dW - pillW) / 2),
      y: dY + dH - pillH - 8,
    });
  });
  handle('window:resizeOverlay', (_e, w: number, h: number) => {
    if (!state.overlayWindow) return;
    const overlayBounds = state.overlayWindow.getBounds();
    const display = screen.getDisplayNearestPoint({ x: overlayBounds.x, y: overlayBounds.y });
    const { x: dX, y: dY, width: dW, height: dH } = display.workArea;
    const width = Math.min(Math.max(Math.round(Number(w) || 0), 120), Math.min(1000, dW));
    const height = Math.min(Math.max(Math.round(Number(h) || 0), 40), Math.min(900, dH));
    state.overlayWindow.setBounds({
      width, height,
      x: dX + Math.round((dW - width) / 2),
      y: dY + dH - height - 8,
    });
  });

  // ─── Auto updater ────────────────────────────────────────────────────────
  handle('updater:check', () => {
    const { checkForUpdatesNow } = require('./auto-updater');
    return checkForUpdatesNow();
  });
  handle('updater:download', () => {
    const { downloadUpdateNow } = require('./auto-updater');
    return downloadUpdateNow();
  });
  handle('updater:install', () => {
    const { quitAndInstallUpdate } = require('./auto-updater');
    quitAndInstallUpdate();
  });
  handle('updater:getVersion', () => app.getVersion());

  // ─── Context awareness ───────────────────────────────────────────────────
  handle('context:getLastContext', () => resolveContext());

  handle('context:checkAccessibility', () => {
    if (!isMac) return 'granted';
    return systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'not-determined';
  });

  handle('context:requestAccessibility', () => {
    if (!isMac) return true;
    return systemPreferences.isTrustedAccessibilityClient(true);
  });

  // ─── Shell: Show item in folder ───────────────────────────────────
  handle('shell:showItemInFolder', (_e, filePath: string) => {
    try {
      const userDataDir = path.resolve(app.getPath('userData'));
      const resolved = path.resolve(String(filePath));
      const rel = path.relative(userDataDir, resolved);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
        return { success: false, error: 'Access denied: path outside app data' };
      }
      shell.showItemInFolder(resolved);
      return { success: true };
    } catch (e) {
      return { success: false, error: errMsg(e) };
    }
  });
}
