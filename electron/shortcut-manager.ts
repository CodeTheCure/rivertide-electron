import { globalShortcut, screen } from 'electron';
import { state, isMac } from './app-state';
import { muteSystemAudio, restoreSystemAudio } from './audio-control';
import { captureFullContext, captureScreenAndOcr } from './context-capture';
import { startFnMonitor, stopFnMonitor } from './fn-monitor';
import { prepareEditDetection, runEditDetection } from './auto-dict';
import { updateTrayMenu } from './tray-manager';

let lastToggleTime = 0;
let contextGeneration = 0; // guards against stale context capture overwriting new recording's data
const DEBOUNCE_MS = 300;

export function registerShortcuts() {
  globalShortcut.unregisterAll();

  // Keep recording disabled through setup, then allow practice on the final
  // onboarding page once the local Whisper model is ready.
  const dictationAllowed = state.configStore?.get('onboardingCompleted') || state.configStore?.get('onboardingDictationEnabled');
  if (!dictationAllowed || !state.configStore?.get('localWhisperModelDownloaded')) {
    stopFnMonitor();
    updateTrayMenu(toggleRecording);
    return;
  }

  // During the email demo, handle the shortcut in the focused onboarding
  // window. This avoids platform global-shortcut conflicts while keeping the
  // same key available for the rest of the app after onboarding.
  if (!state.configStore?.get('onboardingCompleted') && state.configStore?.get('onboardingDictationEnabled')) {
    stopFnMonitor();
    updateTrayMenu(toggleRecording);
    return;
  }

  const key = state.configStore!.get('globalHotkey') || 'CommandOrControl+Shift+Space';
  const commandKey = state.configStore!.get('commandHotkey') || 'CommandOrControl+Shift+C';

  if (key !== 'Fn' && !key.startsWith('Fn+')) {
    try {
      globalShortcut.register(key, toggleRecording);
      console.log('[Shortcut] registered:', key);
    } catch (e) {
      console.error('[Shortcut] register failed:', key, e);
    }
  }

  // Register command mode shortcut (separate from main hotkey)
  if (!commandKey.startsWith('Fn+')) {
    try {
      globalShortcut.register(commandKey, () => {
        const overlayWindow = state.overlayWindow;
        if (overlayWindow && !overlayWindow.isDestroyed()) {
          overlayWindow.setOpacity(1);
          overlayWindow.showInactive();
          overlayWindow.webContents.send('command:toggle');
        }
      });
      console.log('[Shortcut] registered command mode:', commandKey);
    } catch (e) {
      console.error('[Shortcut] register failed:', commandKey, e);
    }
  }

  // Sync tray menu accelerator with current hotkey
  updateTrayMenu(toggleRecording);

  // startFnMonitor is idempotent — won't restart if already running
  if (isMac) {
    startFnMonitor(toggleRecording, registerShortcuts);
  }
}

/** Toggle command mode (external calls, e.g. from tray menu) */
export function toggleCommandMode() {
  const overlayWindow = state.overlayWindow;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setOpacity(1);
    overlayWindow.showInactive();
    overlayWindow.webContents.send('command:toggle');
  }
}

export function toggleRecording() {
  const dictationAllowed = state.configStore?.get('onboardingCompleted') || state.configStore?.get('onboardingDictationEnabled');
  if (!dictationAllowed || !state.configStore?.get('localWhisperModelDownloaded')) {
    console.log('[Toggle] onboarding or local speech setup incomplete, ignoring');
    return;
  }

  const now = Date.now();
  if (now - lastToggleTime < DEBOUNCE_MS) {
    console.log('[Toggle] debounced');
    return;
  }
  lastToggleTime = now;

  if (state.shortcutsSuspended) {
    console.log('[Toggle] suspended, ignoring');
    return;
  }

  const t0 = now;
  const cfg = state.configStore!.getAll();

  state.isRecording = !state.isRecording;

  // Snapshot edit detection params only when starting recording
  // (will run after context capture to detect user edits since last output)
  const editDetectionParams = state.isRecording ? prepareEditDetection(cfg) : null;
  if (state.overlayWindow) {
    const activeDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { x: dX, y: dY, width: dW, height: dH } = activeDisplay.workArea;
    const pillW = 140, pillH = 40;
    state.overlayWindow.setBounds({
      width: pillW, height: pillH,
      x: dX + Math.round((dW - pillW) / 2),
      y: dY + dH - pillH - 8,
    });
    state.overlayWindow.setOpacity(1);
    state.overlayWindow.webContents.send('toggle-recording');
  }

  if (state.isRecording && cfg.muteSystemAudio) {
    muteSystemAudio();
  } else if (!state.isRecording && state.savedSystemVolume != null) {
    restoreSystemAudio();
  }

  console.log(`[Toggle] isRecording=${state.isRecording} +${Date.now() - t0}ms`);

  if (state.isRecording) {
    // Clear stale data from previous recording
    state.contextPromise = null;
    state.ocrPromise = null;
    state.lastCapturedContext = {};
    const ctxGen = ++contextGeneration;

    setTimeout(() => {
      state.contextPromise = (async () => {
        const ctxStart = Date.now();
        const ctx = await captureFullContext(cfg);
        // Guard: if a new recording started while we were capturing, discard stale result
        if (ctxGen !== contextGeneration) return;
        state.lastCapturedContext = ctx;
        const ctxMs = Date.now() - ctxStart;

        // Run edit detection using the just-captured context (no extra osascript call)
        if (editDetectionParams) {
          runEditDetection(editDetectionParams, ctx, cfg);
        }

        console.log(`[Context] ${ctxMs}ms app=${ctx.appName || '—'} field=${ctx.fieldText ? ctx.fieldText.length + 'c' : '—'} clipboard=${ctx.clipboardText ? ctx.clipboardText.length + 'c' : '—'}`);

        if (cfg.contextOcrEnabled) {
          const gen = ++state.ocrGeneration;
          state.ocrPromise = captureScreenAndOcr().then((result) => {
            if (state.ocrGeneration !== gen) {
              console.log('[OCR] stale generation, discarding');
              return null;
            }
            return result;
          });
        } else {
          state.ocrPromise = null;
        }
      })();
    }, 50);
  }
}
