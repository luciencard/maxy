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
const META_KEYS = ['title', 'author', 'type', 'category', 'age', 'ageTags', 'version', 'updatedAt', 'thumbnail', 'orientation'];
function cleanMeta(m) {
  const out = {};
  for (const k of META_KEYS) if (m && m[k] != null) out[k] = typeof m[k] === 'string' ? m[k].slice(0, k === 'thumbnail' ? 300000 : 300) : Array.isArray(m[k]) ? m[k].filter(x => typeof x === 'string').slice(0, 12).map(x => x.slice(0, 60)) : m[k];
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

// ------------------------------------------------------------------ jeux lancés comme sur Steam
// Le moteur de jeu (dossier moteur/) est inclus dans l'app et servi par un petit serveur joignable seulement depuis cet
// ordinateur (127.0.0.1) : il faut une vraie adresse pour le service worker du moteur. Chaque jeu s'ouvre dans sa fenêtre,
// à partir du fichier installé : pas besoin d'Internet (sauf pour les jeux en ligne).
const http = require('http');
const crypto = require('crypto');
const ENGINE_DIR = path.join(__dirname, 'moteur');
const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg',
  wasm: 'application/wasm', txt: 'text/plain; charset=utf-8', woff2: 'font/woff2', ttf: 'font/ttf'
};
let gamePort = 0, serverStarting = null;
function startGameServer() {
  if (serverStarting) return serverStarting;
  serverStarting = new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      // Refuse les requêtes qui ne viennent pas de l'adresse locale (protection contre le « DNS rebinding »).
      if (req.headers.host !== `127.0.0.1:${gamePort}` || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(403).end(); return; }
      let p;
      try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
      if (p === '/') p = '/jeu.html';
      const file = path.join(ENGINE_DIR, path.normalize(p).replace(/^([/\\])+/, ''));
      if (!file.startsWith(ENGINE_DIR + path.sep)) { res.writeHead(403).end(); return; }
      try {
        const data = await fs.readFile(file);
        const headers = { 'Content-Type': MIME[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
        if (p === '/sw.js') headers['Service-Worker-Allowed'] = '/';
        res.writeHead(200, headers);
        res.end(req.method === 'HEAD' ? undefined : data);
      } catch { res.writeHead(404).end('Introuvable'); }
    });
    // Toujours le même port si possible : le cache des jeux reste au même endroit d'une fois sur l'autre.
    const listen = port => server.listen(port, '127.0.0.1');
    server.on('listening', () => { gamePort = server.address().port; resolve(gamePort); });
    server.on('error', err => { if (err.code === 'EADDRINUSE' && server.address() == null) listen(0); else reject(err); });
    listen(47823);
  });
  return serverStarting;
}

const gameWins = new Map(); // webContents.id -> { id, infos, win }
function gameOf(e) {
  const g = gameWins.get(e.sender.id);
  if (!g) throw new Error('Accès refusé.');
  return g;
}

ipcMain.handle('jeu:lancer', async (e, id) => {
  checkSender(e);
  const dir = checkId(id);
  const infos = JSON.parse(await fs.readFile(path.join(dir, 'infos.json'), 'utf8'));
  const pc = await readParental();
  if (pc.active && infos.age && infos.age > pc.maxAge) throw new Error(`Bloqué par le contrôle parental : ce jeu est classé ${infos.age}+.`);
  if (pc.active && pc.noOnline && (infos.ageTags || []).includes('Les joueurs communiquent entre eux')) throw new Error('Bloqué par le contrôle parental : les joueurs de ce jeu peuvent se parler.');
  for (const g of gameWins.values()) if (g.id === id && !g.win.isDestroyed()) { if (g.win.isMinimized()) g.win.restore(); g.win.focus(); return true; }
  await startGameServer();
  const gw = new BrowserWindow({
    width: 1280, height: 800, minWidth: 480, minHeight: 360, title: infos.title || 'Maxy', backgroundColor: '#1e1838', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    ...(MAC ? { trafficLightPosition: { x: 14, y: 12 } } : { titleBarOverlay: { color: '#1e1838', symbolColor: '#ffffff', height: 40 } }),
    webPreferences: { preload: path.join(__dirname, 'jeu-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
  });
  const wcId = gw.webContents.id;
  gameWins.set(wcId, { id, infos, win: gw });
  gw.once('ready-to-show', () => gw.show());
  gw.on('closed', () => { gameWins.delete(wcId); if (win && !win.isDestroyed()) win.webContents.send('jeu:ferme', id); });
  gw.on('enter-full-screen', () => gw.webContents.send('jeu:plein-ecran', true));
  gw.on('leave-full-screen', () => gw.webContents.send('jeu:plein-ecran', false));
  gw.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  gw.webContents.on('will-navigate', (ev, url) => { if (!url.startsWith(`http://127.0.0.1:${gamePort}/`)) ev.preventDefault(); });
  gw.webContents.setVisualZoomLevelLimits(1, 1);
  gw.loadURL(`http://127.0.0.1:${gamePort}/jeu.html`);
  try { infos.lastPlayed = Date.now(); await fs.writeFile(path.join(dir, 'infos.json'), JSON.stringify(infos)); } catch { /* sans importance */ }
  return true;
});
ipcMain.handle('jeu:infos', e => { const g = gameOf(e); return { id: g.id, title: g.infos.title || '', type: g.infos.type || '2d' }; });
ipcMain.handle('jeu:lire', async e => {
  const g = gameOf(e);
  const b = await fs.readFile(path.join(GAMES_DIR(), g.id, 'jeu.maxycode'));
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
});
ipcMain.handle('jeu:demarre', e => { const g = gameOf(e); if (win && !win.isDestroyed()) win.webContents.send('jeu:demarre', g.id); });
ipcMain.handle('jeu:journal', e => { gameOf(e); });
ipcMain.handle('jeu:plein-ecran', e => { const g = gameOf(e); g.win.setFullScreen(!g.win.isFullScreen()); });

// Jeu en ligne : le ticket est demandé à la fenêtre du store, où le joueur est connecté.
const ticketWaiting = new Map();
ipcMain.handle('jeu:ticket', e => {
  const g = gameOf(e);
  if (!win || win.isDestroyed()) return { error: 'Ouvre Maxy pour jouer en ligne.', code: 'offline' };
  const rid = crypto.randomBytes(8).toString('hex');
  return new Promise(resolve => {
    ticketWaiting.set(rid, resolve);
    win.webContents.send('ticket:demande', rid, g.id);
    setTimeout(() => { if (ticketWaiting.delete(rid)) resolve({ error: 'Maxy ne répond pas.', code: 'offline' }); }, 20000);
  });
});
ipcMain.handle('ticket:reponse', (e, rid, result) => {
  checkSender(e);
  const r = ticketWaiting.get(rid);
  if (r) { ticketWaiting.delete(rid); r(result && typeof result === 'object' ? result : { error: 'Réponse invalide.' }); }
});

// ------------------------------------------------------------------ contrôle parental
// Réglé sur cet ordinateur, protégé par un code à 4 chiffres (gardé chiffré). Il cache et bloque les jeux trop âgés.
const PARENTAL_FILE = () => path.join(app.getPath('userData'), 'controle-parental.json');
let pinFails = 0, pinLockUntil = 0;
async function readParental() {
  try { return { active: false, maxAge: 21, noOnline: false, ...JSON.parse(await fs.readFile(PARENTAL_FILE(), 'utf8')) }; }
  catch { return { active: false, maxAge: 21, noOnline: false }; }
}
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
function checkPin(pc, pin) {
  if (Date.now() < pinLockUntil) throw new Error('Trop d\'essais. Réessaie dans une minute.');
  const ok = pc.salt && pc.hash && crypto.timingSafeEqual(Buffer.from(hashPin(pin, pc.salt), 'hex'), Buffer.from(pc.hash, 'hex'));
  if (!ok) { if (++pinFails >= 5) { pinFails = 0; pinLockUntil = Date.now() + 60000; } throw new Error('Code incorrect.'); }
  pinFails = 0;
}
const AGES_OK = [3, 7, 12, 16, 18, 21];
ipcMain.handle('parental:etat', async e => { checkSender(e); const pc = await readParental(); return { active: !!pc.active, maxAge: pc.maxAge, noOnline: !!pc.noOnline }; });
ipcMain.handle('parental:regler', async (e, pin, maxAge, noOnline) => {
  checkSender(e);
  const pc = await readParental();
  if (pc.active) checkPin(pc, pin);
  else if (!/^[0-9]{4}$/.test(String(pin))) throw new Error('Choisis un code de 4 chiffres.');
  if (!AGES_OK.includes(+maxAge)) throw new Error('Âge invalide.');
  const salt = pc.active ? pc.salt : crypto.randomBytes(16).toString('hex');
  const next = { active: true, maxAge: +maxAge, noOnline: !!noOnline, salt, hash: pc.active ? pc.hash : hashPin(pin, salt) };
  await fs.writeFile(PARENTAL_FILE(), JSON.stringify(next));
  return { active: true, maxAge: next.maxAge, noOnline: next.noOnline };
});
ipcMain.handle('parental:desactiver', async (e, pin) => {
  checkSender(e);
  const pc = await readParental();
  if (!pc.active) return { active: false, maxAge: 21, noOnline: false };
  checkPin(pc, pin);
  await fs.rm(PARENTAL_FILE(), { force: true });
  return { active: false, maxAge: 21, noOnline: false };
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
