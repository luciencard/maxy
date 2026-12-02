// Copie le moteur de jeu du site (dossier maxygame/public) dans moteur/, pour que Maxy lance les jeux sans Internet.
// À relancer quand le moteur change sur le site : node scripts/copier-moteur.js ../maxygame/public
const fs = require('fs');
const path = require('path');

const src = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'maxygame', 'public'));
const dst = path.join(__dirname, '..', 'moteur');
const ITEMS = ['moteur.html', 'sw.js', 'favicon.svg', 'engine-favicon.svg', 'assets', 'lib', 'three', 'studio', 'icons', 'site/player.js', 'site/maxygame.svg'];

if (!fs.existsSync(path.join(src, 'moteur.html'))) { console.error('moteur.html introuvable dans ' + src); process.exit(1); }
// jeu.html est propre à l'app : on le garde
const keep = fs.existsSync(path.join(dst, 'jeu.html')) ? fs.readFileSync(path.join(dst, 'jeu.html')) : null;
fs.rmSync(dst, { recursive: true, force: true });
for (const it of ITEMS) {
  const from = path.join(src, it);
  if (!fs.existsSync(from)) { console.warn('absent : ' + it); continue; }
  fs.cpSync(from, path.join(dst, it), { recursive: true });
}
if (keep) fs.writeFileSync(path.join(dst, 'jeu.html'), keep);
let n = 0, size = 0;
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { n++; size += fs.statSync(p).size; } } })(dst);
console.log(`moteur/ : ${n} fichiers, ${(size / 1048576).toFixed(1)} Mo`);
