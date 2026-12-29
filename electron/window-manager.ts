import { BrowserWindow, screen, shell } from 'electron';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { state, isDev, isMac } from './app-state';

/** Only web links may be handed to the OS; anything else is ignored. */
function openExternalSafely(url: string) {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) return;
    void shell.openExternal(parsed.toString());
  } catch {
    // Not a valid absolute URL — drop it.
  }
}

/** True only for the app's own renderer URL (dev server or packaged dist). */
function isInternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (isDev) return parsed.origin === 'http://localhost:5173';
    if (parsed.protocol !== 'file:') return false;
    const distDir = path.resolve(__dirname, '../../dist');
    const filePath = path.resolve(fileURLToPath(parsed));
    const rel = path.relative(distDir, filePath);
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch {
    return false;
  }
}

/** Lock down a window: block navigation to foreign URLs, open external links in system browser */
function hardenWindow(win: BrowserWindow) {
  // Block in-app navigation to foreign origins
  win.webContents.on('will-navigate', (e, url) => {
    if (!isInternalUrl(url)) {
      e.preventDefault();
      openExternalSafely(url);
    }
  });
  // Block new window creation; open in system browser instead
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: 'deny' };
  });
  // Never allow attachments to open in-app
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
}

export function createMainWindow() {
  state.mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 820,
    minHeight: 560,
    frame: false,
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    ...(isMac ? { trafficLightPosition: { x: 12, y: 12 } } : {}),
    icon: path.join(__dirname, isDev ? '../../public/icon.png' : '../../dist/icon.png'),
    backgroundColor: '#09090b',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    show: false,
  });

  hardenWindow(state.mainWindow);

  if (isDev) {
    state.mainWindow.loadURL('http://localhost:5173');
    state.mainWindow.show();
    state.mainWindow.webContents.openDevTools();
    state.mainWindow.webContents.on('console-message', (_e, level, msg) => {
      console.log(`[renderer] ${msg}`);
    });
  } else {
    state.mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
    state.mainWindow.once('ready-to-show', () => state.mainWindow?.show());
  }

  // Keep the renderer in sync when the window enters/leaves fullscreen by any
  // route (our button, Esc, or the native green button).
  state.mainWindow.on('enter-full-screen', () => {
    state.mainWindow?.webContents.send('window:fullscreenChanged', true);
  });
  state.mainWindow.on('leave-full-screen', () => {
    state.mainWindow?.webContents.send('window:fullscreenChanged', false);
  });

  state.mainWindow.on('close', (e) => {
    if (!state.quitting) {
      e.preventDefault();
      state.mainWindow?.hide();
    }
  });
}

export function createOverlayWindow() {
  const display = screen.getPrimaryDisplay();
  const { width: screenW, height: screenH } = display.workAreaSize;
  const overlayW = 140;
  const overlayH = 40;

  state.overlayWindow = new BrowserWindow({
    width: overlayW,
    height: overlayH,
    x: Math.round((screenW - overlayW) / 2),
    y: screenH - overlayH - 8,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    show: true,
    opacity: 0,
  });

  const url = isDev ? 'http://localhost:5173/#/overlay' : undefined;
  if (url) {
    state.overlayWindow.loadURL(url);
  } else {
    state.overlayWindow.loadFile(path.join(__dirname, '../../dist/index.html'), { hash: '/overlay' });
  }

  hardenWindow(state.overlayWindow);
  state.overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
}
