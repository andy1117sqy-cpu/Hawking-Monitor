import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_URL, createAssetHandler, validateBundle } from './assets.mjs';

app.setName('HawkingWorld');
app.setAppUserModelId('org.hawkingworld.explorer');
protocol.registerSchemesAsPrivileged([{ scheme: 'hawking', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true,
} }]);

const requestedProfile = app.commandLine.getSwitchValue('user-data-dir');
const profile = requestedProfile ? path.resolve(requestedProfile) : path.join(app.getPath('appData'), 'HawkingWorld');
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.setPath('sessionData', profile);
const logDirectory = path.join(profile, 'logs');
fs.mkdirSync(logDirectory, { recursive: true });
app.setAppLogsPath(logDirectory);
const logFile = path.join(logDirectory, 'startup.log');
try { if (fs.statSync(logFile).size > 1024 * 1024) fs.renameSync(logFile, logFile + '.previous'); } catch {}
function log(event, detail = {}) {
  try { fs.appendFileSync(logFile, JSON.stringify({ time: new Date().toISOString(), event, ...detail }) + '\n'); } catch {}
}

let mainWindow;
let fatalShown = false;
let quitting = false;
const allowedLinks = new Set(['https://cesium.com/', 'https://cesium.com/platform/cesiumjs/']);
async function externalLink(address) {
  try {
    const url = new URL(address);
    if (url.protocol === 'https:' && !url.username && !url.password && allowedLinks.has(url.href)) {
      await shell.openExternal(url.href);
      return;
    }
  } catch {}
  log('blocked-external-navigation', { address });
}
async function fatal(error) {
  if (quitting) return;
  log('startup-error', { message: error.message ?? String(error), stack: error.stack });
  if (fatalShown) return;
  fatalShown = true;
  if (!app.isReady()) {
    dialog.showErrorBox('HawkingWorld could not start', `${error.message}\n\nDiagnostic log: ${logFile}`);
    return app.exit(1);
  }
  const result = await dialog.showMessageBox({ type: 'error', title: 'HawkingWorld could not start',
    message: 'The game could not finish loading.', detail: `${error.message}\n\nDiagnostic log: ${logFile}`,
    buttons: ['Close', 'Open logs'], defaultId: 0, cancelId: 0 });
  if (result.response === 1) await shell.openPath(logDirectory);
  app.exit(1);
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_PHOTO_BYTES = 50 * 1024 * 1024;
async function savePhoto(event, bytes, suggestedName) {
  if (!mainWindow || event.sender !== mainWindow.webContents || !event.senderFrame?.url.startsWith(APP_URL))
    throw new Error('Photo requests are only accepted from the game page.');
  if (!(bytes instanceof Uint8Array) || bytes.length < 64 || bytes.length > MAX_PHOTO_BYTES
    || PNG_SIGNATURE.some((value, index) => bytes[index] !== value))
    throw new Error('The photo is not a valid PNG image.');
  const name = (String(suggestedName).replace(/[^a-z0-9._-]+/gi, '-').replace(/^[-.]+/, '').slice(0, 80) || 'hawking-world')
    .replace(/\.png$/i, '') + '.png';
  const folder = path.join(app.getPath('pictures'), 'HawkingWorld');
  fs.mkdirSync(folder, { recursive: true });
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { title: 'Save photo',
    defaultPath: path.join(folder, name), filters: [{ name: 'PNG image', extensions: ['png'] }] });
  if (canceled || !filePath) return { saved: false };
  const target = filePath.toLowerCase().endsWith('.png') ? filePath : filePath + '.png';
  await fs.promises.writeFile(target, bytes);
  log('photo-saved', { bytes: bytes.length });
  return { saved: true, path: target };
}

process.on('uncaughtException', fatal);
process.on('unhandledRejection', error => fatal(error instanceof Error ? error : new Error(String(error))));

if (!app.requestSingleInstanceLock()) {
  log('existing-instance-focused');
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    log('second-instance');
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; log('shutdown'); });

  app.whenReady().then(async () => {
    log('startup', { version: app.getVersion(), electron: process.versions.electron, packaged: app.isPackaged });
    const directory = app.isPackaged ? path.join(process.resourcesPath, 'game')
      : fileURLToPath(new URL('../dist/', import.meta.url));
    const { root, manifest } = await validateBundle(directory);
    for (const scene of manifest.scenes)
      for (const reference of scene.sources ?? []) allowedLinks.add(new URL(reference.url).href);

    protocol.handle('hawking', createAssetHandler(root, address => net.fetch(address), log));
    ipcMain.handle('photo:save', savePhoto);
    const gameSession = session.defaultSession;
    gameSession.setPermissionRequestHandler((contents, permission, callback) =>
      callback(permission === 'fullscreen' && contents.getURL().startsWith(APP_URL)));
    gameSession.setPermissionCheckHandler((contents, permission) =>
      permission === 'fullscreen' && !!contents?.getURL().startsWith(APP_URL));

    mainWindow = new BrowserWindow({ width: 1440, height: 1000, minWidth: 800, minHeight: 720,
      title: "The World Through Hawking's Eyes", backgroundColor: '#0c181e', show: false,
      icon: fileURLToPath(new URL('./assets/hawking.ico', import.meta.url)),
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
        spellcheck: false, navigateOnDragDrop: false,
        preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)) } });
    const contents = mainWindow.webContents;
    contents.setWindowOpenHandler(({ url }) => { void externalLink(url); return { action: 'deny' }; });
    contents.on('will-navigate', (event, address) => {
      if (!address.startsWith(APP_URL)) { event.preventDefault(); void externalLink(address); }
    });
    contents.on('will-attach-webview', event => event.preventDefault());
    contents.on('did-fail-load', (_event, code, description, address, mainFrame) => {
      if (mainFrame && code !== -3) void fatal(new Error(`Game page failed to load: ${description} (${code}).`));
    });
    contents.on('render-process-gone', (_event, detail) => {
      if (!['clean-exit'].includes(detail.reason)) void fatal(new Error(`The game renderer stopped (${detail.reason}). Reopen HawkingWorld to try again.`));
    });
    contents.on('console-message', (_event, detail) => {
      if (detail.level === 'error') log('renderer-error', { message: detail.message });
    });
    mainWindow.once('ready-to-show', () => mainWindow.show());
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'Game', submenu: [{ label: 'Fullscreen', role: 'togglefullscreen' }, { type: 'separator' }, { role: 'quit' }] },
      { label: 'Help', submenu: [
        { label: 'About HawkingWorld', click: () => { app.setAboutPanelOptions({ applicationName: "The World Through Hawking's Eyes", applicationVersion: app.getVersion(), iconPath: fileURLToPath(new URL('./assets/hawking.ico', import.meta.url)) }); app.showAboutPanel(); } },
        { label: 'Open diagnostic logs', click: () => { void shell.openPath(logDirectory); } },
        { label: 'Open saved photos', click: () => { const folder = path.join(app.getPath('pictures'), 'HawkingWorld'); fs.mkdirSync(folder, { recursive: true }); void shell.openPath(folder); } },
        { label: 'Third-party licenses', click: () => { void shell.openPath(path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'THIRD-PARTY-NOTICES.txt')); } },
      ] },
    ]));
    try { await mainWindow.loadURL(APP_URL); }
    catch (error) {
      if (error.code !== 'ERR_ABORTED' && error.errno !== -3) throw error;
      log('initial-navigation-interrupted');
    }
    if (quitting || mainWindow.isDestroyed()) return;
    const mounted = await contents.executeJavaScript(`new Promise(resolve => {
      const deadline = Date.now() + 10000;
      const check = () => document.querySelector('#root')?.firstElementChild ? resolve(true)
        : Date.now() > deadline ? resolve(false) : setTimeout(check, 100);
      check();
    })`);
    if (!mounted) throw new Error('The game interface did not start. A bundled script may be damaged.');
    log('ready', { origin: APP_URL, scenes: manifest.scenes.length });
  }).catch(fatal);
}
