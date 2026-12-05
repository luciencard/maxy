// Pont entre le store (page web) et l'app : seulement pour les pages de https://maxygame.web.app.
const { contextBridge, ipcRenderer } = require('electron');

if (location.origin === 'https://maxygame.web.app') {
  contextBridge.exposeInMainWorld('maxy', {
    app: true,
    infos: () => ipcRenderer.invoke('app:infos'),
    liste: () => ipcRenderer.invoke('jeux:liste'),
    installer: (id, meta, bytes) => ipcRenderer.invoke('jeux:installer', id, meta, bytes),
    lire: id => ipcRenderer.invoke('jeux:lire', id),
    desinstaller: id => ipcRenderer.invoke('jeux:desinstaller', id),
    ouvrirDossier: () => ipcRenderer.invoke('app:ouvrir-dossier'),
    externe: url => ipcRenderer.invoke('app:externe', url),
    plateforme: process.platform,
    barre: sombre => ipcRenderer.invoke('app:barre', !!sombre),
    surRoute: cb => ipcRenderer.on('route', (_e, route) => cb(route)),
    // Jeux lancés dans leur propre fenêtre (Maxy 1.2)
    lancer: id => ipcRenderer.invoke('jeu:lancer', id),
    surJeu: cb => { ipcRenderer.on('jeu:demarre', (_e, id) => cb('demarre', id)); ipcRenderer.on('jeu:ferme', (_e, id) => cb('ferme', id)); },
    surTicket: cb => ipcRenderer.on('ticket:demande', async (_e, rid, id) => { let r; try { r = await cb(id); } catch { r = { error: 'Jeu en ligne indisponible.' }; } ipcRenderer.invoke('ticket:reponse', rid, r); }),
    // Contrôle parental
    parental: () => ipcRenderer.invoke('parental:etat'),
    parentalRegler: (pin, maxAge, noOnline) => ipcRenderer.invoke('parental:regler', String(pin), +maxAge, !!noOnline),
    parentalDesactiver: pin => ipcRenderer.invoke('parental:desactiver', String(pin)),
    // Maxy 1.3 : l'app demande si le joueur est connecté (jeu lancé depuis son raccourci du bureau)
    surCompte: cb => { compteCb = cb; compteFile.splice(0).forEach(repondreCompte); }
  });
}
// Les demandes arrivées avant que le store ne soit prêt attendent ici.
let compteCb = null;
const compteFile = [];
async function repondreCompte(rid) { let ok = false; try { ok = await compteCb(); } catch { ok = false; } ipcRenderer.invoke('compte:reponse', rid, !!ok); }
if (location.origin === 'https://maxygame.web.app') ipcRenderer.on('compte:demande', (_e, rid) => { if (compteCb) repondreCompte(rid); else compteFile.push(rid); });

// Une vraie app : marque la page pour que le store dessine sa barre de titre.
if (location.origin === 'https://maxygame.web.app') {
  window.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('maxy-app', 'maxy-' + process.platform));
}
