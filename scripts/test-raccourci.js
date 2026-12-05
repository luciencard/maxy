// Test : création des raccourcis d'un jeu (bureau + menu Démarrer) avec son logo, puis suppression.
// Lancer : npx electron scripts/test-raccourci.js
const { app, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const raccourcis = require('../raccourcis.js');

app.whenReady().then(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxy-test-'));
  // Vignette 4:3 de test : l'icône de Maxy étirée en 400 x 300
  const thumb = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 400, height: 300 }).toDataURL();
  const made = await raccourcis.create(dir, 'testMaxy13', { title: 'Test Maxy 1.3', thumbnail: thumb });
  console.log('raccourcis :', made);
  for (const f of made) {
    if (process.platform === 'win32') {
      const r = shell.readShortcutLink(f);
      console.log(path.basename(f), '->', r.target, r.args, '| icône :', r.icon, fs.existsSync(r.icon));
    }
  }
  const ico = fs.readFileSync(path.join(dir, 'icone.ico'));
  console.log('ico :', ico.length, 'octets, en-tête', ico.readUInt16LE(2), ico.readUInt16LE(4), '| png carré :', nativeImage.createFromPath(path.join(dir, 'icone.png')).getSize());
  if (process.argv.includes('--garder')) { console.log('gardés pour vérification visuelle'); app.quit(); return; }
  await raccourcis.remove(made);
  console.log('après suppression :', made.map(f => fs.existsSync(f)));
  fs.rmSync(dir, { recursive: true, force: true });
  app.quit();
});
