import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1. Enable hardware acceleration & high performance flags for MediaPipe and Three.js
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('disable-http-cache', 'false');

const isDev = process.argv.includes('--dev') || !app.isPackaged;
const DEV_URL = 'http://127.0.0.1:5183/';

let mainWindow: BrowserWindow | null = null;

async function waitForDevServer(url: string, maxAttempts = 60): Promise<boolean> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        console.info(`[Desktop] Server responded OK on attempt ${attempt}`);
        return true;
      }
    } catch {
      // Server still launching
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function setupPermissions(): void {
  // Automatically grant camera and microphone access so desktop players don't see browser permission dialogs
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true);
      return;
    }
    callback(true);
  });

  session.defaultSession.setPermissionCheckHandler(() => true);
}

async function createWindow(): Promise<void> {
  console.info('[Desktop] Initializing main window...');
  setupPermissions();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    title: 'Kawan Ceria Sofea - Motion Game',
    backgroundColor: '#050b14',
    autoHideMenuBar: true,
    show: true, // Make immediately visible
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webgl: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.focus();

  // Toggle fullscreen with F11 or F key
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.key === 'F11' || input.key.toLowerCase() === 'f')) {
      if (mainWindow) {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
        event.preventDefault();
      }
    }
  });

  if (isDev) {
    console.info(`[Desktop] Waiting for dev server at ${DEV_URL}...`);
    const ready = await waitForDevServer(DEV_URL);
    if (!ready) {
      console.warn(`[Desktop] Dev server timed out, loading fallback error page.`);
      await mainWindow.loadURL(
        `data:text/html,<html><body style="background:#050b14;color:#ecf4ff;font-family:sans-serif;display:grid;place-items:center;height:100vh;"><div><h2>Could not connect to game server</h2><p>Please make sure the dev server is running on http://127.0.0.1:5183</p></div></body></html>`
      );
      return;
    }
    console.info(`[Desktop] Loading game from ${DEV_URL}...`);
    await mainWindow.loadURL(DEV_URL);
    console.info('[Desktop] Game loaded successfully in desktop window!');
  } else {
    const distPath = path.resolve(__dirname, '../../game-client/dist/index.html');
    await mainWindow.loadFile(distPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Single instance lock
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.warn('[Desktop] Another instance is already running. Exiting duplicate process.');
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(createWindow).catch(console.error);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
}
