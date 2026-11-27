# mieuxtrodoku

Une variante de [metrodoku.fr](https://metrodoku.fr) où l'objectif est de trouver **toutes** les stations possibles dans chaque case pour atteindre **100%** (avec 5 erreurs maximum).

La grille est mise à jour automatiquement chaque jour à minuit (heure de Paris) via GitHub Actions et publiée sur GitHub Pages :
**https://tillwf.github.io/mieuxtrodoku/**

## Build local

```bash
node build.mjs
# ou pour une date précise :
node build.mjs 2026-11-27
```

Le fichier généré est écrit dans `dist/index.html`.
