/**
 * Local Whisper STT service.
 * Manages downloading a GGML Whisper model and running transcription
 * via the whisper.cpp CLI.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { app } from 'electron';
import { execFile, execFileSync } from 'child_process';
import { WHISPER_MODEL, WHISPER_MODEL_URL } from '../src/types/config';

/** Coarse phase of the download/install flow, surfaced to the UI. */
export type WhisperInstallStage =
  | 'model-download'
  | 'model-verify'
  | 'engine-download'
  | 'engine-install'
  | 'done';

// ─── Paths ──────────────────────────────────────────────────────────────────

function getModelsDir(): string {
  const dir = path.join(app.getPath('userData'), 'whisper-models');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function getBinaryDir(): string {
  const dir = path.join(app.getPath('userData'), 'whisper-bin');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function modelPath(): string {
  return path.join(getModelsDir(), WHISPER_MODEL);
}

/** Determine the whisper.cpp CLI binary name for the current platform */
function whisperBinaryName(): string {
  if (process.platform === 'win32') return 'whisper-cli.exe';
  return 'whisper-cli';
}

function whisperBinaryPath(): string {
  return path.join(getBinaryDir(), whisperBinaryName());
}

/** Locations Homebrew / distro packages commonly install the CLI to. */
const SYSTEM_BINARY_CANDIDATES = [
  '/opt/homebrew/bin/whisper-cli',
  '/usr/local/bin/whisper-cli',
  '/usr/bin/whisper-cli',
  '/usr/local/bin/whisper',
];

function resolveSystemBinary(): string | null {
  for (const candidate of SYSTEM_BINARY_CANDIDATES) {
    try { if (fs.existsSync(candidate)) return candidate; } catch {}
  }
  for (const name of ['whisper-cli', 'whisper']) {
    try {
      const found = execFileSync('which', [name], { timeout: 5000 }).toString().trim();
      if (found) return found;
    } catch { /* not on PATH */ }
  }
  return null;
}

function sha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** Reject files that are clearly not a GGML/GGUF Whisper model. */
function looksLikeGgmlModel(buf: Buffer): boolean {
  if (buf.length < 16) return false;
  const magic = buf.subarray(0, 4).toString('latin1');
  return magic === 'lmgg' || magic === 'ggml' || magic === 'GGUF';
}

/**
 * Ask Hugging Face for the published SHA-256 of the model file (LFS metadata).
 * Returns null when the metadata endpoint is unavailable so callers can fall
 * back to a structural check instead of failing the download.
 */
async function expectedModelSha256(): Promise<string | null> {
  try {
    const res = await fetch('https://huggingface.co/api/models/ggerganov/whisper.cpp/tree/main', {
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const entries = await res.json() as Array<{ path?: string; lfs?: { oid?: string } }>;
    if (!Array.isArray(entries)) return null;
    const match = entries.find((entry) => entry.path === WHISPER_MODEL);
    const oid = match?.lfs?.oid;
    return typeof oid === 'string' && /^[0-9a-f]{64}$/i.test(oid) ? oid.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** SHA-256 published by GitHub for a release asset, when available. */
async function expectedReleaseAssetSha256(tag: string, assetName: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/ggml-org/whisper.cpp/releases/tags/${tag}`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const release = await res.json() as { assets?: Array<{ name?: string; digest?: string }> };
    const asset = release.assets?.find((a) => a.name === assetName);
    const digest = asset?.digest;
    if (typeof digest === 'string' && digest.startsWith('sha256:')) {
      const value = digest.slice('sha256:'.length).toLowerCase();
      if (/^[0-9a-f]{64}$/.test(value)) return value;
    }
    return null;
  } catch {
    return null;
  }
}

/** Verify bytes against an expected hash, or a structural fallback. */
function assertIntegrity(buf: Buffer, expected: string | null, kind: 'model' | 'archive'): void {
  if (expected) {
    const actual = sha256(buf);
    if (actual !== expected) {
      throw new Error(
        `The downloaded ${kind} failed its integrity check and was discarded. ` +
        'Please try the download again.',
      );
    }
    return;
  }
  if (kind === 'model' && !looksLikeGgmlModel(buf)) {
    throw new Error('The downloaded model file was not a valid Whisper model. Please try again.');
  }
}

function findBrew(): string | null {
  for (const candidate of ['/opt/homebrew/bin/brew', '/usr/local/bin/brew']) {
    try { if (fs.existsSync(candidate)) return candidate; } catch {}
  }
  try {
    return execFileSync('which', ['brew'], { timeout: 5000 }).toString().trim() || null;
  } catch {
    return null;
  }
}

function extractArchive(archivePath: string, destDir: string): void {
  const lower = archivePath.toLowerCase();
  if (lower.endsWith('.zip')) {
    if (process.platform === 'win32') {
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath "${archivePath}" -DestinationPath "${destDir}"`,
      ], { timeout: 30_000 });
    } else {
      execFileSync('unzip', ['-o', '-q', archivePath, '-d', destDir], { timeout: 30_000 });
    }
    return;
  }
  execFileSync('tar', ['-xzf', archivePath, '-C', destDir], { timeout: 30_000 });
}

// ─── WhisperService ─────────────────────────────────────────────────────────

export class WhisperService {
  private _downloadProgress = 0;
  private _downloading = false;
  private _abortController: AbortController | null = null;

  // ─── Model status ───────────────────────────────────────────────────────

  isModelDownloaded(): boolean {
    try {
      return fs.existsSync(modelPath()) && fs.statSync(modelPath()).size > 1_000_000;
    } catch {
      return false;
    }
  }

  isBinaryAvailable(): boolean {
    try {
      if (fs.existsSync(whisperBinaryPath())) return true;
    } catch {}
    try {
      return Boolean(resolveSystemBinary());
    } catch {
      return false;
    }
  }

  getDownloadProgress(): number {
    return this._downloadProgress;
  }

  isDownloading(): boolean {
    return this._downloading;
  }

  modelFileSize(): number {
    try {
      if (fs.existsSync(modelPath())) return fs.statSync(modelPath()).size;
    } catch {}
    return 0;
  }

  // ─── Download ───────────────────────────────────────────────────────────

  /**
   * Download the Whisper GGML model (and the CLI engine when needed).
   * Emits a 0–100 progress value plus a coarse stage label.
   */
  async downloadModel(
    onProgress?: (percent: number) => void,
    onStage?: (stage: WhisperInstallStage) => void,
  ): Promise<void> {
    if (this._downloading) throw new Error('Download already in progress');
    this._downloading = true;
    this._downloadProgress = 0;
    this._abortController = new AbortController();

    // Remaining 8% covers verification and engine installation.
    const toPercent = (fraction: number) => Math.min(92, Math.round(fraction * 92));

    try {
      // Model already on disk and only the engine is missing: skip the
      // half-gigabyte re-download and install the engine directly.
      if (this.isModelDownloaded() && !this.isBinaryAvailable()) {
        this._downloadProgress = 95;
        onProgress?.(95);
        await this.downloadBinaryIfNeeded(onProgress, onStage);
        this._downloadProgress = 100;
        onStage?.('done');
        onProgress?.(100);
        return;
      }

      onStage?.('model-download');
      const response = await fetch(WHISPER_MODEL_URL, {
        signal: this._abortController.signal,
      });
      if (!response.ok) {
        throw new Error(`Model download failed: HTTP ${response.status}`);
      }

      const contentLength = response.headers.get('content-length');
      const total = contentLength ? parseInt(contentLength, 10) : 0;
      let received = 0;

      const reader = response.body!.getReader();
      const chunks: Uint8Array[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          if (total) {
            this._downloadProgress = toPercent(received / total);
            onProgress?.(this._downloadProgress);
          }
        }
      }

      const buf = Buffer.concat(chunks);
      if (buf.length < 1_000_000) {
        throw new Error('The model download was incomplete. Please try again.');
      }

      onStage?.('model-verify');
      onProgress?.(94);
      const expected = await expectedModelSha256();
      assertIntegrity(buf, expected, 'model');
      if (!expected) {
        console.warn('[Whisper] Hugging Face did not return a checksum; verified GGML header instead');
      }

      // Write to temp file then rename (atomic write)
      const tmpPath = modelPath() + '.download';
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, modelPath());

      this._downloadProgress = 95;
      onProgress?.(95);

      // Also try to download/install the whisper binary if not present
      await this.downloadBinaryIfNeeded(onProgress, onStage);

      this._downloadProgress = 100;
      onStage?.('done');
      onProgress?.(100);
    } catch (e: any) {
      this._downloadProgress = 0;
      onProgress?.(0);
      // Clean up partial file
      try { if (fs.existsSync(modelPath() + '.download')) fs.unlinkSync(modelPath() + '.download'); } catch {}
      if ((e as Error).name === 'AbortError') {
        throw new Error('Download cancelled');
      }
      throw e;
    } finally {
      this._downloading = false;
      this._abortController = null;
    }
  }

  cancelDownload(): void {
    this._abortController?.abort();
  }

  private async downloadBinaryIfNeeded(
    onProgress?: (p: number) => void,
    onStage?: (stage: WhisperInstallStage) => void,
  ): Promise<void> {
    if (this.isBinaryAvailable()) return;
    onProgress?.(96);

    const tag = 'v1.9.1';

    // macOS: install via Homebrew (no pre-built binary in releases)
    if (process.platform === 'darwin') {
      onStage?.('engine-install');
      onProgress?.(97);
      const brew = findBrew();
      if (!brew) {
        throw new Error(
          'The local Whisper engine could not be installed automatically because Homebrew was not found. ' +
          'Install Homebrew from https://brew.sh, then click Download again. ' +
          'Your model has already been saved, so only the engine will be installed.',
        );
      }
      console.log('[Whisper] Installing whisper-cpp via Homebrew...');
      try {
        execFileSync(brew, ['install', 'whisper-cpp'], { timeout: 600_000, stdio: 'pipe' });
        console.log('[Whisper] Homebrew install succeeded');
      } catch (e: any) {
        const detail = (e?.stderr ? e.stderr.toString().slice(-300) : '') || (e as Error).message;
        throw new Error(
          'Rivertide could not finish installing the local Whisper engine with Homebrew. ' +
          'Check your internet connection and click Download again. ' +
          `(${detail})`,
        );
      }
      if (!this.isBinaryAvailable()) {
        throw new Error('The Whisper engine was installed but could not be found. Please restart Rivertide.');
      }
      onProgress?.(100);
      return;
    }

    onStage?.('engine-download');
    onProgress?.(97);

    const platformMap: Record<string, { asset: string; releaseDir: string; binary: string }> = {
      'linux-x64': { asset: 'whisper-bin-ubuntu-x64.tar.gz', releaseDir: 'whisper-bin-ubuntu-x64', binary: 'whisper-cli' },
      'linux-arm64': { asset: 'whisper-bin-ubuntu-arm64.tar.gz', releaseDir: 'whisper-bin-ubuntu-arm64', binary: 'whisper-cli' },
      'win32-x64': { asset: 'whisper-bin-x64.zip', releaseDir: 'Release', binary: 'whisper-cli.exe' },
    };

    const key = `${process.platform}-${process.arch}`;
    const entry = platformMap[key];
    if (!entry) {
      throw new Error(`No automatic Whisper engine is available for ${key}.`);
    }

    const url = `https://github.com/ggml-org/whisper.cpp/releases/download/${tag}/${entry.asset}`;

    const response = await fetch(url, { signal: this._abortController?.signal });
    if (!response.ok) {
      throw new Error(`Whisper engine download failed (HTTP ${response.status}). Please try again.`);
    }
    const buf = Buffer.from(await response.arrayBuffer());
    const expected = await expectedReleaseAssetSha256(tag, entry.asset);
    assertIntegrity(buf, expected, 'archive');
    if (!expected) {
      console.warn('[Whisper] GitHub did not return a checksum; verified archive extraction instead');
    }

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rivertide-whisper-'));
    try {
      const archivePath = path.join(workDir, entry.asset);
      fs.writeFileSync(archivePath, buf);
      const extractDir = path.join(workDir, 'extract');
      fs.mkdirSync(extractDir, { recursive: true });
      extractArchive(archivePath, extractDir);

      const releaseDir = path.join(extractDir, entry.releaseDir);
      const sourceDir = fs.existsSync(releaseDir) ? releaseDir : extractDir;
      const binDir = getBinaryDir();
      fs.copyFileSync(path.join(sourceDir, entry.binary), path.join(binDir, entry.binary));
      for (const f of fs.readdirSync(sourceDir)) {
        if (f.endsWith('.so') || f.endsWith('.dylib') || f.endsWith('.dll')) {
          fs.copyFileSync(path.join(sourceDir, f), path.join(binDir, f));
        }
      }
      const binPath = whisperBinaryPath();
      fs.chmodSync(binPath, 0o755);
      console.log('[Whisper] Engine downloaded to', binPath);
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }

  // ─── Transcription ──────────────────────────────────────────────────────

  /**
   * Transcribe audio using whisper.cpp CLI.
   * Falls back to error if binary isn't available.
   */
  async transcribe(audioBuffer: Buffer, prompt = ''): Promise<string> {
    if (!this.isModelDownloaded()) {
      throw new Error('Whisper model not downloaded. Go to Settings → Speech Recognition to download it.');
    }

    // Write audio to a private temp file (0600) and always remove it.
    const tmpDir = app.getPath('temp');
    const wavPath = path.join(tmpDir, `rivertide-${crypto.randomUUID()}.wav`);
    fs.writeFileSync(wavPath, audioBuffer, { mode: 0o600 });

    try {
      // Try downloaded binary first, then system (brew) whisper-cli
      if (fs.existsSync(whisperBinaryPath())) {
        return await this.transcribeWithCLI(wavPath, prompt);
      }
      return await this.transcribeWithSystemWhisper(wavPath, prompt);
    } finally {
      try { fs.unlinkSync(wavPath); } catch {}
    }
  }

  /**
   * Run whisper-cli and read transcription from stdout.
   * `--no-prints` means "do not print anything other than the results",
   * so the transcription still appears on stdout — just without loading noise.
   */
  private transcribeWithArgs(wavPath: string, binPath: string, prompt: string): Promise<string> {
    const model = modelPath();
    const args = ['-f', wavPath, '-m', model, '--no-prints', '-nt', '--language', 'auto'];
    if (prompt) args.push('--prompt', prompt);

    return new Promise((resolve, reject) => {
      execFile(binPath,
        args,
        { timeout: 120_000 },
        (err, stdout, stderr) => {
          if (err) {
            reject(new Error(`Whisper CLI error: ${err.message}. stderr: ${stderr.slice(0, 200)}`));
            return;
          }
          resolve(stdout.trim());
        },
      );
    });
  }

  private transcribeWithCLI(wavPath: string, prompt: string): Promise<string> {
    return this.transcribeWithArgs(wavPath, whisperBinaryPath(), prompt);
  }

  private transcribeWithSystemWhisper(wavPath: string, prompt: string): Promise<string> {
    const binPath = resolveSystemBinary();
    if (!binPath) {
      return Promise.reject(new Error(
        'The local Whisper engine is not installed yet. Open Settings → Transcription and click Download to install it automatically.',
      ));
    }
    return this.transcribeWithArgs(wavPath, binPath, prompt);
  }

  // ─── Connection test ────────────────────────────────────────────────────

  async testConnection(): Promise<{ success: boolean; text?: string; error?: string }> {
    const t0 = Date.now();

    if (!this.isModelDownloaded()) {
      return { success: false, error: 'Whisper model not downloaded' };
    }

    // Create a tiny silent WAV to test
    const sampleRate = 16000;
    const durationSec = 0.3;
    const numSamples = Math.floor(sampleRate * durationSec);
    const dataBytes = numSamples * 2;
    const buf = Buffer.alloc(44 + dataBytes);
    const ascii = (off: number, s: string) => { for (let i = 0; i < s.length; i++) buf.writeUInt8(s.charCodeAt(i), off + i); };
    ascii(0, 'RIFF'); buf.writeUInt32LE(36 + dataBytes, 4);
    ascii(8, 'WAVE'); ascii(12, 'fmt ');
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(sampleRate, 24);
    buf.writeUInt32LE(sampleRate * 2, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    ascii(36, 'data'); buf.writeUInt32LE(dataBytes, 40);

    try {
      await this.transcribe(buf);
      return { success: true, text: `${Date.now() - t0}ms` };
    } catch (e: any) {
      if (e.message?.includes('No speech') || e.message?.includes('silence')) {
        return { success: true, text: `${Date.now() - t0}ms` };
      }
      return { success: false, error: e.message || String(e) };
    }
  }
}
