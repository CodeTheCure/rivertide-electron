import {
  app, BrowserWindow, globalShortcut,
  session, systemPreferences, Menu,
  protocol, net, nativeImage,
} from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { state, isDev, isMac } from './app-state';
import { ConfigStore } from './config-store';
import { STTService } from './stt-service';
import { LLMService } from './llm-service';
import { createMainWindow, createOverlayWindow } from './window-manager';
import { createTray } from './tray-manager';
import { registerShortcuts, toggleRecording } from './shortcut-manager';
import { setupIPC } from './ipc-handlers';
import { setupAutoUpdater } from './auto-updater';
import { stopFnMonitor } from './fn-monitor';
import { restoreSystemAudioSync } from './audio-control';

// Load developer-provided secrets without exposing them to the renderer.
// Existing process environment values always take precedence.
function loadLocalEnv() {
  const envPath = path.join(app.getAppPath(), '.env');
  try {
    const contents = fs.readFileSync(envPath, 'utf8');
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?GROQ_API_KEY\s*=\s*(.*?)\s*$/);
      if (match && !process.env.GROQ_API_KEY) {
        process.env.GROQ_API_KEY = match[1].replace(/^(['"])(.*)\1$/, '$2');
      }
    }
  } catch { /* .env is optional */ }
}

// ─── Microphone Permissions ─────────────────────────────────────────────────

function setupPermissions() {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = ['media', 'mediaKeySystem'];
    callback(allowed.includes(permission));
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    if (permission === 'media') return true;
    return false;
  });
}

// ─── App Menu ────────────────────────────────────────────────────────────────

function setupAppMenu() {
  const devTools = isDev ? [
    { type: 'separator' as const },
    { role: 'toggleDevTools' as const },
    { role: 'forceReload' as const },
  ] : [];

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const },
        ...devTools,
      ],
    },
    {
      role: 'editMenu' as const,
    },
    {
      role: 'windowMenu' as const,
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ─── Custom Protocol: media:// ──────────────────────────────────────────────
// Serves local media files (audio/screenshots) without base64 IPC roundtrips.
// Usage in renderer: new Audio('media:///path/to/file.wav')

protocol.registerSchemesAsPrivileged([{
  scheme: 'media',
  privileges: { secure: true, supportFetchAPI: true, stream: true },
}]);

// ─── Single Instance Lock ──────────────────────────────────────────────────

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Focus existing window when user tries to launch a second instance
    if (state.mainWindow) {
      if (state.mainWindow.isMinimized()) state.mainWindow.restore();
      state.mainWindow.show();
      state.mainWindow.focus();
    }
  });
}

// ─── App Lifecycle ──────────────────────────────────────────────────────────

app.whenReady().then(() => {
  loadLocalEnv();
  // Register media:// handler — streams local files via net.fetch
  // URL format: media:///absolute/path/to/file (non-standard scheme, raw path after media://)
  // Only recordings/screenshots in userData/media are served — never the
  // config, keys or any other file in the app data directory.
  const mediaDir = path.resolve(path.join(app.getPath('userData'), 'media'));
  const isInsideMediaDir = (candidate: string) => {
    const rel = path.relative(mediaDir, candidate);
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  protocol.handle('media', (req) => {
    let resolved: string;
    try {
      resolved = path.resolve(decodeURIComponent(new URL(req.url).pathname));
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    if (!isInsideMediaDir(resolved)) {
      return new Response('Forbidden', { status: 403 });
    }
    // Follow symlinks so a link inside media/ cannot point outside it.
    try {
      const real = fs.realpathSync(resolved);
      if (!isInsideMediaDir(real)) return new Response('Forbidden', { status: 403 });
      return net.fetch(pathToFileURL(real).toString());
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
  state.configStore = new ConfigStore();
  state.sttService = new STTService();
  state.llmService = new LLMService();

  // Sync launch-on-startup setting with OS
  const launchOnStartup = state.configStore.get('launchOnStartup');
  app.setLoginItemSettings({ openAtLogin: launchOnStartup });

  setupPermissions();

  if (isMac) {
    systemPreferences.isTrustedAccessibilityClient(true);
  }

  createMainWindow();
  createOverlayWindow();
  createTray(toggleRecording);
  registerShortcuts();
  setupIPC();
  if (!isDev) setupAutoUpdater();
  setupAppMenu();

  // macOS Dock menu
  if (isMac && app.dock) {
    const dockMenu = Menu.buildFromTemplate([
      { label: 'Start Dictation', click: toggleRecording },
      { type: 'separator' },
      { label: 'Settings', click: () => { state.mainWindow?.show(); state.mainWindow?.focus(); state.mainWindow?.webContents.send('navigate', 'settings'); } },
    ]);
    app.dock.setMenu(dockMenu);
    // Override dock icon in dev mode (defaults to Electron atom icon otherwise)
    if (isDev) {
      try {
        const iconPath = path.join(__dirname, '../../public/icon.png');
        app.dock.setIcon(nativeImage.createFromPath(iconPath));
      } catch {}
    }
  }

  app.on('activate', () => {
    if (state.isRecording || (state.overlayWindow?.getOpacity() ?? 0) > 0 || Date.now() < state.suppressActivateUntil) return;
    state.mainWindow?.show();
  });
});

app.on('before-quit', () => {
  state.quitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopFnMonitor();
  restoreSystemAudioSync();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
