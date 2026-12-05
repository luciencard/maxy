// Raccourcis des jeux installés : sur le bureau et dans le menu Démarrer (Windows), ou fichiers .desktop (Linux),
// avec le logo du jeu. Un double-clic lance le jeu directement (Maxy.exe --jeu=<id>), sans ouvrir le store.
'use strict';
const { app, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs/promises');

// Nom de fichier sûr : « Brèche », « Mon jeu 2 »… sans caractères interdits par Windows.
const fileName = title => (String(title || 'Jeu').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/[. ]+$/, '').trim() || 'Jeu').slice(0, 80);

/** Icône carrée du jeu (vignette 4:3 recadrée au centre) : PNG 256 px, et ICO (PNG dans un ICO, lu par Windows Vista et plus). */
function iconFrom(thumbnail) {
  let img = thumbnail ? nativeImage.createFromDataURL(thumbnail) : nativeImage.createEmpty();
  if (img.isEmpty()) img = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
  const { width: w, height: h } = img.getSize();
  const side = Math.min(w, h);
  if (side > 0 && w !== h) img = img.crop({ x: Math.floor((w - side) / 2), y: Math.floor((h - side) / 2), width: side, height: side });
  const png = img.resize({ width: 256, height: 256, quality: 'best' }).toPNG();
  const ico = Buffer.alloc(22);
  ico.writeUInt16LE(0, 0); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4);   // en-tête : 1 image
  ico.writeUInt8(0, 6); ico.writeUInt8(0, 7);                                    // 256 x 256 (0 = 256)
  ico.writeUInt8(0, 8); ico.writeUInt8(0, 9); ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12);
  ico.writeUInt32LE(png.length, 14); ico.writeUInt32LE(22, 18);
  return { png, ico: Buffer.concat([ico, png]) };
}

function launchArgs(id) {
  // En développement (npm start), Electron a besoin du dossier de l'app avant les arguments.
  return process.defaultApp ? [path.resolve(process.argv[1]), `--jeu=${id}`] : [`--jeu=${id}`];
}

function places(title) {
  const name = fileName(title);
  if (process.platform === 'win32') {
    return [
      path.join(app.getPath('desktop'), `${name}.lnk`),
      path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Maxy', `${name}.lnk`)
    ];
  }
  if (process.platform === 'linux') {
    return [path.join(app.getPath('desktop'), `${name}.desktop`), path.join(app.getPath('home'), '.local', 'share', 'applications', `maxy-${name}.desktop`)];
  }
  return [];
}

/** Crée (ou remplace) les raccourcis d'un jeu. Renvoie la liste des fichiers créés (gardée dans infos.json). */
async function create(dir, id, infos) {
  const { png, ico } = iconFrom(infos.thumbnail);
  await fs.writeFile(path.join(dir, 'icone.png'), png);
  await fs.writeFile(path.join(dir, 'icone.ico'), ico);
  const made = [];
  for (const file of places(infos.title)) {
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      if (process.platform === 'win32') {
        const ok = shell.writeShortcutLink(file, 'create', {
          target: process.execPath, args: launchArgs(id).map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' '),
          icon: path.join(dir, 'icone.ico'), iconIndex: 0, description: `${infos.title || 'Jeu'} (lancé par Maxy)`,
          appUserModelId: `app.maxygame.jeu.${id}`
        });
        if (ok) made.push(file);
      } else {
        const exec = [process.env.APPIMAGE || process.execPath, ...launchArgs(id)].map(a => `"${a.replace(/"/g, '\\"')}"`).join(' ');
        await fs.writeFile(file, `[Desktop Entry]\nType=Application\nName=${String(infos.title || 'Jeu').replace(/\n/g, ' ')}\nComment=Lancé par Maxy\nExec=${exec}\nIcon=${path.join(dir, 'icone.png')}\nTerminal=false\nCategories=Game;\n`, { mode: 0o755 });
        made.push(file);
      }
    } catch (e) { console.warn('raccourci', file, e && e.message); }
  }
  return made;
}

async function remove(list) {
  for (const f of list || []) {
    // Sécurité : on ne supprime que nos propres raccourcis.
    if (!/\.(lnk|desktop)$/i.test(f)) continue;
    await fs.rm(f, { force: true }).catch(() => {});
  }
}

module.exports = { create, remove, iconFrom };
