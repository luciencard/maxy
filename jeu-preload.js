// Pont pour la fenêtre d'un jeu installé (page jeu.html servie par l'app sur 127.0.0.1).
const { contextBridge, ipcRenderer } = require('electron');

if (location.hostname === '127.0.0.1' && location.pathname === '/jeu.html') {
  contextBridge.exposeInMainWorld('maxyJeu', {
    plateforme: process.platform,
    infos: () => ipcRenderer.invoke('jeu:infos'),
    lire: () => ipcRenderer.invoke('jeu:lire'),
    demarre: () => ipcRenderer.invoke('jeu:demarre'),
    journal: (level, text) => ipcRenderer.invoke('jeu:journal', String(level), String(text).slice(0, 500)),
    ticket: () => ipcRenderer.invoke('jeu:ticket'),
    pleinEcran: () => ipcRenderer.invoke('jeu:plein-ecran'),
    surPleinEcran: cb => ipcRenderer.on('jeu:plein-ecran', (_e, on) => cb(!!on))
  });
}
