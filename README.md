# Maxy

L'app de bureau du store MaxyGame, pour Windows, macOS et Linux. On y trouve, installe et lance les jeux et applications créés avec MaxyStudio.

- Le store lui-même est la page `https://maxygame.web.app/app/` (dans le dépôt du site). Il se met à jour sans réinstaller l'app.
- L'app garde les jeux installés dans `<données de l'app>/jeux/<id>/` (`jeu.maxycode` et `infos.json`).
- Les liens `maxy://jeu/<id>` ouvrent la fiche d'un jeu dans l'app.
- On publie un jeu sur le **Dev Portal** du site : https://maxygame.web.app/publier/ (pas dans l'app).

## Essayer sur son ordinateur

```
npm install
npm start
```

## Publier une nouvelle version

1. Change `"version"` dans `package.json` (ex. : `1.0.1`).
2. `git commit -am "Maxy 1.0.1"`, puis `git tag v1.0.1` et `git push --follow-tags`.
3. GitHub Actions construit `Maxy-Setup.exe`, `Maxy-mac-arm64.dmg`, `Maxy-mac-x64.dmg`, `Maxy-linux-x86_64.AppImage` et `Maxy-linux-amd64.deb`, et les attache à la Release.

Sur Windows et Linux (AppImage), Maxy se met à jour toute seule. Sur macOS, l'app n'est pas signée : au premier lancement, clic droit sur Maxy, puis **Ouvrir**.
