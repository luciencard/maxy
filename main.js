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

// Taille et position de la fenêtre, gardées d'une fois sur l'autre.
const STATE_FILE = () => path.join(app.getPath('userData'), 'fenetre.json');
function loadState() {
  try { return JSON.parse(require('fs').readFileSync(STATE_FILE(), 'utf8')); } catch { return { width: 1280, height: 820 }; }
}
function saveState() {
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds();
  try { require('fs').writeFileSync(STATE_FILE(), JSON.stringify({ ...b, maximized: win.isMaximized() })); } catch { /* sans importance */ }
}

// Petite fenêtre de chargement, comme celle de Steam, le temps que le store arrive.
let splash = null;
function showSplash() {
  splash = new BrowserWindow({
    width: 340, height: 380, frame: false, resizable: false, movable: true, show: false, center: true,
    backgroundColor: '#1e1838', skipTaskbar: false, title: 'Maxy', icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { sandbox: true, contextIsolation: true }
  });
  splash.loadFile(path.join(__dirname, 'splash.html'));
  splash.once('ready-to-show', () => splash && splash.show());
  splash.on('closed', () => { splash = null; });
}
function closeSplash() { if (splash && !splash.isDestroyed()) splash.close(); }

const MAC = process.platform === 'darwin';
function createWindow() {
  const st = loadState();
  win = new BrowserWindow({
    x: st.x, y: st.y, width: st.width || 1280, height: st.height || 820, minWidth: 940, minHeight: 600,
    title: 'Maxy', backgroundColor: '#e9e6f2', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    // Pas de barre de titre ni de menu Windows : le store dessine sa propre barre ; seuls les boutons de la fenêtre restent.
    titleBarStyle: 'hidden',
    ...(MAC ? { trafficLightPosition: { x: 18, y: 20 } } : { titleBarOverlay: { color: '#e9e6f2', symbolColor: '#1e1838', height: 56 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
  });
  win.once('ready-to-show', () => {
    if (st.maximized) win.maximize();
    win.show();
    closeSplash();
  });
  setTimeout(() => { if (win && !win.isVisible()) { win.show(); closeSplash(); } }, 20000);
  ['resize', 'move', 'close'].forEach(ev => win.on(ev, saveState));
  // Une app, pas une page web : pas de zoom à la molette ni au pavé tactile.
  win.webContents.setVisualZoomLevelLimits(1, 1);
  win.webContents.on('zoom-changed', () => win.webContents.setZoomFactor(1));
  // Raccourcis (le menu n'est plus affiché)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const mod = MAC ? input.meta : input.control;
    const k = input.key.toLowerCase();
    if ((mod && k === 'r') || k === 'f5') { e.preventDefault(); win.loadURL(STORE_URL); }
    else if (k === 'f11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    else if (mod && input.shift && k === 'i') { e.preventDefault(); win.webContents.toggleDevTools(); }
    else if (mod && (k === '+' || k === '-' || k === '=' || k === '0')) e.preventDefault();
  });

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

// Couleur des boutons de la fenêtre (clair dans le store, sombre pendant une partie).
ipcMain.handle('app:barre', (e, sombre) => {
  checkSender(e);
  if (!MAC && win && win.setTitleBarOverlay) win.setTitleBarOverlay(sombre ? { color: '#1e1838', symbolColor: '#ffffff' } : { color: '#e9e6f2', symbolColor: '#1e1838' });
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
  // Windows et Linux : aucun menu (comme Steam). Les raccourcis sont gérés dans createWindow.
  if (!mac) { Menu.setApplicationMenu(null); return; }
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
  showSplash();
  createWindow();
  setupUpdates();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
