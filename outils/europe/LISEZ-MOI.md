# Fabriquer l’Europe du jeu d’avion

Ces scripts fabriquent `data/europe/` (format : `docs/EUROPE.md`). Rien d’eux ne part sur le téléphone. Aucun fichier brut n’entre dans le dépôt : tout ce qui est lu ou gardé en route va dans un **dossier de travail** à part, noté `<travail>` ci-dessous (2 à 3 Go).

Il faut Python 3 avec numpy, scipy, Pillow (qui sache écrire l’AVIF), rasterio, shapely et pyshp ; pyarrow pour les extraits d’Overture ; Node pour l’étape 11 ; Internet pour les étapes 0, 3, 5 et 9.

## Dans l’ordre

| | commande | rend |
| --- | --- | --- |
| 0 | `telecharger.py <travail>` | `<travail>/brut/` : tout ce qui est décrit plus bas (environ une heure) |
| 1 | `aeroports.py <travail>` | `aeroports.pkl` : 7 503 aéroports, 9 273 pistes ; un terrain qu’OurAirports dit fermé n’en est pas |
| 2 | `details.py <travail>` | `details.pkl` : voies, aires, bâtiments, postes |
| 3 | `approches.py <travail>` | `approches.pkl` : pente et portée de l’ILS de chaque bout, altitude sûre |
| 4 | `fabriquer.py <travail> plan` | ce qu’il y a à fabriquer, sans rien faire |
| 5 | `fabriquer.py <travail> calculer [k n]` | `<travail>/tuiles/<niveau>/<i>_<j>.pkl` ; k-ième part sur n |
| 6 | `fabriquer.py <travail> hauts` | les étages 6 à 9, tirés de l’étage 5 |
| 7 | `carte.py <travail>` | `carte.pkl` : villes, sommets, mers, pays, frontières, plus haut relief par case |
| 8 | `fabriquer.py <travail> assembler <sortie>` | `<sortie>/t/`, `<travail>/familles.pkl` |
| 9 | `fabriquer.py <travail> azur <sortie>` | `<sortie>/azur.webp` |
| 10 | `base.py <travail> <sortie>` | `<sortie>/base.bin`, `europe.json`, `<sortie>/a/` |
| 11 | `node degager.js <degage.json>`, `degager.py <travail> <degage.json>`, puis l’étape 10 de nouveau | `approches.pkl` et `base.bin` corrigés : chaque plan de descente relu sur le sol définitif dès 40 m du seuil, pentes relevées ou sens fermés |
| 12 | `verifier.py <sortie> <travail>` | relit tout comme le jeu ; code 1 à la moindre faute |

L’étape 5 est de loin la plus longue : 23 791 tuiles, à deux par seconde environ sur quatre cœurs. Elle se reprend où elle s’est arrêtée : une tuile faite n’est pas refaite. `FILS=9` règle le nombre de lectures à la fois ; deux moitiés côte à côte (`calculer 0 2` et `calculer 1 2`) occupent quatre cœurs, à lancer sous `nice -n 19`. Une source qui ne répond pas est réessayée trois fois, puis la tuile est signalée « ECHEC » : relancer la même commande suffit.

L’étape 11 lit `data/europe` du dépôt, qui doit être la `<sortie>` complète (deux à cinq minutes). Relancée ensuite, elle ne trouve plus rien à corriger.

**Une piste a bougé** (nouvelle liste d’aéroports) : garder l’ancien `aeroports.pkl`, puis `fabriquer.py <travail> perimees <ancien.pkl>` efface les tuiles dont le sol change, et l’on reprend à l’étape 5. `approches.py <travail> <ancien.pkl>` ne recalcule que ce qui a changé.

## Ce que `<travail>/brut` doit contenir

`telecharger.py` prépare tout ; `telecharger.py <travail> osm bati` ne fait que ces étapes. Il reprend où il s’était arrêté, et `OVERTURE=<date>` choisit la parution d’Overture Maps (les anciennes disparaissent au bout de quelques mois).

- `airports.csv`, `runways.csv` : OurAirports.
- `osm.pkl`, `bati.pkl`, `villes.pkl`, `sommets.pkl` : extraits d’Overture Maps (OpenStreetMap et bases ouvertes), découpés à l’Europe.
- `ne/` : Natural Earth au 1/10 000 000 (pays, frontières, mers, lacs, régions).
- `masque.npz`, `pays.npz`, `pays_noms.pkl` : l’occupation du sol et le pays de chaque kilomètre carré, tirés de WorldCover et de Natural Earth.

Les photos (Sentinel-2), l’occupation du sol (WorldCover) et le relief (Copernicus) ne sont pas téléchargés d’un bloc : `sources.py` ne lit à distance que la fenêtre utile.

## Les autres fichiers

- `tuile.py` : une tuile, de la photo brute aux octets : couleurs, contraste local, eau, relief, aplanissement des pistes, codage.
- `latin.py` : les noms écrits en cyrillique, en grec, en géorgien ou en arménien, rendus lisibles.

## Ce qui se règle

- **Quoi, et à quelle finesse** : `ZONES` dans `fabriquer.py` (autour des pistes, par classe d’aéroport) et `plan()` (France à 32 m par pixel, Europe à 64 m).
- **Le poids** : `image()` dans `tuile.py` vise 15,5 Ko par photo AVIF. Le site entier doit tenir sous 1 Go chez l’hébergeur, tous jeux compris.
- **Les couleurs** : `couleurs()` et `relever()` dans `tuile.py`. `azur.webp` et les tuiles passent par les mêmes fonctions : changer l’une oblige à refaire l’autre.

## Licences

Elles sont dites dans `docs/EUROPE.md`, § 8, et dans les crédits de l’appli : à ne jamais retirer. `base.bin` et `a/` dérivent d’OpenStreetMap : ils restent sous ODbL.
