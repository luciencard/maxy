// Maxy : l'app de bureau du store MaxyGame (Windows, macOS, Linux).
// La fenêtre affiche le store hébergé sur https://maxygame.web.app/app/ (il se met à jour sans réinstaller l'app).
// Cette partie s'occupe seulement de ce qu'une page web ne peut pas faire : garder les jeux installés sur le disque,
// les liens maxy://, la connexion Google/Microsoft et les mises à jour de l'app.
const { app, BrowserWindow, ipcMain, shell, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs/promises');

const STORE_ORIGIN = 'https://maxygame.web.app';
const STORE_URL = `${STORE_ORIGIN}/app/`;
// Pages de connexion autorisées dans une fenêtre de l'app (Firebase Auth, Google, Microsoft).
const AUTH_HOSTS = [/^scratch3code\.firebaseapp\.com$/, /^accounts\.google\.com$/, /^accounts\.youtube\.com$/, /(^|\.)google\.[a-z.]+$/, /^login\.microsoftonline\.com$/, /^login\.live\.com$/, /^account\.live\.com$/];
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const GAMES_DIR = () => path.join(app.getPath('userData'), 'jeux');

// Google refuse la connexion dans les navigateurs « intégrés » : on se présente comme Chrome.
app.userAgentFallback = app.userAgentFallback.replace(/\s(maxy|Maxy)\/\S+/g, '').replace(/\sElectron\/\S+/, '');

let win = null;
let pendingLink = null;

// ------------------------------------------------------------------ liens maxy://jeu/<id>
if (process.defaultApp) app.setAsDefaultProtocolClient('maxy', process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient('maxy');

function linkToRoute(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'maxy:') return null;
    const parts = (u.hostname + u.pathname).split('/').filter(Boolean);
    if (parts[0] === 'jeu' && ID_RE.test(parts[1] || '')) return `#/jeu/${parts[1]}`;
    return '#/';
  } catch { return null; }
}
function openLink(url) {
  const route = linkToRoute(url);
  if (!route) return;
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
    win.webContents.send('route', route);
  } else pendingLink = route;
}

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, argv) => {
  const link = argv.find(a => a.startsWith('maxy://'));
  if (link) openLink(link);
  else if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});
app.on('open-url', (e, url) => { e.preventDefault(); openLink(url); }); // macOS

// ------------------------------------------------------------------ fenêtre
const isStore = url => { try { return new URL(url).origin === STORE_ORIGIN; } catch { return false; } };
const isAuth = url => { try { const h = new URL(url).hostname; return AUTH_HOSTS.some(r => r.test(h)); } catch { return false; } };

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600,
    title: 'Maxy', backgroundColor: '#16182a', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.once('ready-to-show', () => win.show());

  const firstLink = process.argv.find(a => a.startsWith('maxy://'));
  const route = pendingLink || (firstLink && linkToRoute(firstLink)) || '';
  pendingLink = null;
  win.loadURL(STORE_URL + route);

  // Hors ligne : petite page locale avec un bouton « Réessayer ».
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3 && isStore(url)) win.loadFile(path.join(__dirname, 'offline.html'));
  });

  // La fenêtre ne quitte jamais le store : les autres sites s'ouvrent dans le navigateur.
  win.webContents.on('will-navigate', (e, url) => {
    if (isStore(url) || url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAuth(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, parent: win, modal: false, autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true } } };
    }
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('closed', () => { win = null; });
}

// ------------------------------------------------------------------ jeux installés
// Chaque jeu : <userData>/jeux/<id>/jeu.maxycode + infos.json
function checkSender(e) {
  if (!isStore(e.senderFrame && e.senderFrame.url)) throw new Error('Accès refusé.');
}
function checkId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new Error('Identifiant de jeu invalide.');
  return path.join(GAMES_DIR(), id);
}
const META_KEYS = ['title', 'author', 'type', 'category', 'age', 'version', 'updatedAt', 'thumbnail', 'orientation'];
function cleanMeta(m) {
  const out = {};
  for (const k of META_KEYS) if (m && m[k] != null) out[k] = typeof m[k] === 'string' ? m[k].slice(0, k === 'thumbnail' ? 300000 : 300) : m[k];
  return out;
}

ipcMain.handle('jeux:liste', async e => {
  checkSender(e);
  const list = [];
  let dirs = [];
  try { dirs = await fs.readdir(GAMES_DIR()); } catch { return list; }
  for (const id of dirs) {
    if (!ID_RE.test(id)) continue;
    try { list.push({ id, ...JSON.parse(await fs.readFile(path.join(GAMES_DIR(), id, 'infos.json'), 'utf8')) }); } catch { /* jeu incomplet : ignoré */ }
  }
  return list.sort((a, b) => (b.lastPlayed || b.installedAt || 0) - (a.lastPlayed || a.installedAt || 0));
});

ipcMain.handle('jeux:installer', async (e, id, meta, bytes) => {
  checkSender(e);
  const dir = checkId(id);
  if (!(bytes instanceof Uint8Array) || bytes.length < 22 || bytes.length > 2 * 1024 * 1024 * 1024) throw new Error('Fichier du jeu invalide.');
  await fs.mkdir(dir, { recursive: true });
  // Écriture dans un fichier temporaire puis renommage : un jeu à moitié écrit n'est jamais lancé.
  await fs.writeFile(path.join(dir, 'jeu.maxycode.tmp'), bytes);
  await fs.rename(path.join(dir, 'jeu.maxycode.tmp'), path.join(dir, 'jeu.maxycode'));
  const infos = { ...cleanMeta(meta), size: bytes.length, installedAt: Date.now() };
  await fs.writeFile(path.join(dir, 'infos.json'), JSON.stringify(infos));
  return { id, ...infos };
});

ipcMain.handle('jeux:lire', async (e, id) => {
  checkSender(e);
  const dir = checkId(id);
  const bytes = await fs.readFile(path.join(dir, 'jeu.maxycode'));
  // Note la dernière partie (pour trier la bibliothèque).
  try {
    const f = path.join(dir, 'infos.json');
    const infos = JSON.parse(await fs.readFile(f, 'utf8'));
    infos.lastPlayed = Date.now();
    await fs.writeFile(f, JSON.stringify(infos));
  } catch { /* sans importance */ }
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
});

ipcMain.handle('jeux:desinstaller', async (e, id) => {
  checkSender(e);
  await fs.rm(checkId(id), { recursive: true, force: true });
  return true;
});

ipcMain.handle('app:ouvrir-dossier', async e => {
  checkSender(e);
  await fs.mkdir(GAMES_DIR(), { recursive: true });
  return shell.openPath(GAMES_DIR());
});

ipcMain.handle('app:infos', e => {
  checkSender(e);
  return { version: app.getVersion(), platform: process.platform, arch: process.arch };
});

ipcMain.handle('app:externe', (e, url) => {
  checkSender(e);
  if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url);
});

// ------------------------------------------------------------------ mises à jour de l'app
// Windows et Linux (AppImage) : téléchargées et installées toutes seules depuis les Releases GitHub.
// macOS : une app non signée ne peut pas se mettre à jour toute seule ; le store affiche un lien vers la nouvelle version.
function setupUpdates() {
  if (!app.isPackaged || process.platform === 'darwin') return;
  if (process.platform === 'linux' && !process.env.APPIMAGE) return; // .deb : mise à jour par le paquet
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.on('update-downloaded', async info => {
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Redémarrer maintenant', 'Plus tard'], defaultId: 0, cancelId: 1,
      title: 'Mise à jour de Maxy', message: `Maxy ${info.version} est prête.`, detail: 'Redémarre Maxy pour utiliser la nouvelle version.'
    });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.on('error', err => console.warn('Mise à jour :', err && err.message));
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 60 * 60 * 1000);
}

// ------------------------------------------------------------------ menu (court)
function buildMenu() {
  const mac = process.platform === 'darwin';
  const template = [
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'Maxy', submenu: [
      { label: 'Accueil', accelerator: 'CmdOrCtrl+H', click: () => win && win.webContents.send('route', '#/') },
      { label: 'Ma bibliothèque', accelerator: 'CmdOrCtrl+B', click: () => win && win.webContents.send('route', '#/biblio') },
      { type: 'separator' },
      { label: 'Publier un jeu (Dev Portal)', click: () => shell.openExternal(`${STORE_ORIGIN}/publier/`) },
      { type: 'separator' },
      { label: 'Recharger', accelerator: 'CmdOrCtrl+R', click: () => win && win.loadURL(STORE_URL) },
      { role: 'togglefullscreen', label: 'Plein écran' },
      ...(mac ? [] : [{ type: 'separator' }, { role: 'quit', label: 'Quitter' }])
    ] },
    { label: 'Édition', submenu: [{ role: 'undo', label: 'Annuler' }, { role: 'redo', label: 'Rétablir' }, { type: 'separator' }, { role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' }, { role: 'selectAll', label: 'Tout sélectionner' }] },
    { label: 'Aide', submenu: [
      { label: 'Règles et âges', click: () => shell.openExternal(`${STORE_ORIGIN}/regles/`) },
      { label: 'Confidentialité', click: () => shell.openExternal(`${STORE_ORIGIN}/confidentialite/`) },
      { label: 'Outils de développement', accelerator: 'CmdOrCtrl+Shift+I', click: () => win && win.webContents.toggleDevTools() }
    ] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  setupUpdates();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
