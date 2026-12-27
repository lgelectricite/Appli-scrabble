# Matières en haute finesse : compte rendu

**Livré :** `/home/user/appli-scrabble/data/quad/matieres/matieres-hd.bin`, 9 790 224 octets (limite 10 Mo), qualité 98, md5 `9b8ce0e76ea003ab408b2c3c3f830afa`. Dans le vrai jeu, le sol est nettement plus fin que la base et prend moins de mémoire graphique. Sans ASTC, l’image est identique à la base, point par point.

## Fichiers touchés dans le dépôt
- `outils/quad/matieres.py` : étapes `hd` et `controle_hd`.
- `data/quad/matieres/matieres-hd.bin` : nouveau.
- `data/quad/matieres/matieres.json` : +20 octets, seulement `"hd":{"taille":1.5}` sur le bois. `couleur.webp` et `relief.webp` n’ont pas changé d’un octet.
- `data/quad/quad.json` : refait par `table.py`.
- `docs/JEU-QUAD.md` (§ 3.2 et 3.4) : le cahier était incomplet, j’ai ajouté le format exact et la raison des blocs de 8 × 8.
- `data/quad/CREDITS.md` : le paragraphe « Matières fines ».
- `js/sim/` : rien touché.

## Réglages
- **Format :** deux tableaux ASTC de 14 couches en 1 024², blocs de 8 × 8, onze tailles : `couleur` (rvb sRVB, hauteur en alpha) et `relief` (normale x, normale y, rugosité, creux).
- **Taille des blocs :** à poids égal, 8 × 8 à 1 024² bat 6 × 6 à 768², 5 × 5 à 640² et 4 × 4 à 512². Sur le calcaire : couleur 29,5 dB contre 27,5, 26,9 et 26.
- **Taille au sol :** celle de la base, sauf le bois (1,5 m au lieu de 1).
- **Réductions :** couleur moyennée en lumière linéaire, pentes moyennées ; la rugosité des petites tailles absorbe la variance des normales.
- **Teinte :** même moyenne à toutes les tailles. L’encodeur verdissait ou rosissait des blocs presque gris ; ils sont refaits.
- **Répétition :** les accidents reconnaissables sont remplacés par du sol ordinaire, et le contraste est remis au niveau de la base.

## Erreurs mesurées après décodage
Taille de 1 024² ; entre parenthèses, ce que la base perd sur son propre travail en 512².

| Matière | mm par point | Couleur dB | Normales ° | Hauteur mm |
|---|---|---|---|---|
| calcaire | 1,95 | 30,5 (28,9) | 7,9 (10,3) | 0,8 (2,3) |
| rhyolite | 2,15 | 34,8 (31,2) | 4,8 (7,1) | 0,9 (2,0) |
| pierrier | 2,15 | 28,3 (28,9) | 10,4 (11,0) | 2,0 (1,1) |
| gravier | 2,34 | 24,4 (24,8) | 14,0 (13,4) | 0,4 (1,2) |
| galets | 2,11 | 34,2 (32,2) | 8,0 (9,0) | 1,2 (2,2) |
| sable | 1,95 | 32,1 (32,6) | 2,9 (3,4) | 0,6 (0,7) |
| terre | 1,95 | 32,9 (31,6) | 10,0 (10,4) | 0,3 (0,7) |
| herbe | 2,15 | 29,9 (28,3) | 13,8 (12,2) | 0,8 (2,6) |
| litière | 1,95 | 28,7 (28,0) | 13,3 (10,1) | 0,3 (1,6) |
| boue | 2,54 | 33,9 (32,0) | 10,0 (11,4) | 0,7 (1,9) |
| goudron | 2,93 | 28,6 (26,7) | 6,9 (6,5) | 0,1 (0,5) |
| pierre | 1,95 | 36,8 (33,2) | 5,8 (8,5) | 1,2 (1,5) |
| bois | 1,46 | 35,6 (32,7) | 2,2 (3,4) | 0,2 (0,3) |
| labour | 1,95 | 37,2 (33,1) | 14,2 (15,9) | 0,5 (1,6) |

- **Rugosité :** erreur de 0,008 à 0,022.
- **Moyennes :** 2,2 % d’écart au plus avec la base ; 1,5 % au plus d’une taille à l’autre.
- **Contraste éclairé, de 4 à 32 cm :** 0,93 à 1,11 fois la base, hors bois.
- **Couture du carreau :** 1,03 à 1,24 fois un bord de bloc ordinaire.
- **Sens des normales :** vérifié par un second décodage indépendant.
- **Scintillement (5 matières) :** celui d’une image parfaitement filtrée, à 15 % près au plus jusqu’à 25 m. Entre 12 et 25 m, il est plus faible que la base, sauf les galets (3,6 % contre 2,95 ; image parfaite 4,0).

## Ce que j’ai vu, matière par matière
- **Gros gain :** litière, gravier, herbe, calcaire, rhyolite, goudron de près.
- **Bon gain :** galets, terre, pierre, labour, sable.
- **Répétition :** à 10, 30 et 100 m, je n’en vois aucune. Les fentes du goudron, les entailles du bois et les trous de la rhyolite, qui se répétaient dans la base, ont disparu.
- **Déçoivent :**
  - boue : le plus petit gain ;
  - bois : banal, et aucune carte ne s’en sert ;
  - goudron : uni, sans fentes. Au décor d’y poser reprises et taches ;
  - pierrier : les faces des gros blocs restent étirées à hauteur de roue. Cela vient du décalage de relief du nuanceur, la base le montre aussi.

## Images à regarder
Dans `/home/user/atelier/finesse/matieres/planches/`, base à gauche et haute finesse à droite, avec le vrai décodage ASTC :
- **Banc, roue et 5 m, soleil à 14° et 60° :** `/home/user/atelier/finesse/matieres/planches/compare-<matière>.jpg` (14 planches).
- **Banc, au loin :** `dix-1.jpg`, `dix-2.jpg`, `trente-<matière>.jpg`, `cent-1.jpg`, `cent-2.jpg`, `dessus-1.jpg`, `dessus-2.jpg`.
- **Vrai jeu :** `jeu-barnabe-1.jpg`, `jeu-barnabe-2.jpg`, `jeu-esterel-1.jpg`, `jeu-esterel-2.jpg`, `jeu-esteron-1.jpg`, `jeu-esteron-2.jpg`, `jeu-esteron-eco.jpg`, `jeu-barnabe-nature.jpg`, `jeu-neuf-esteron.jpg` (décor de 14 h 11).

## Branchement
**Retouches prêtes :** `python3 /home/user/atelier/finesse/matieres/branchement/appliquer.py [dépôt] [sortie]` écrit `quad-decor.js`, `quad-images.js` et `branchement.diff`, sans toucher au dépôt. Il y a 18 remplacements exacts ; si un fichier a bougé, l’outil s’arrête et dit où. Essayé dans le vrai jeu sur le `quad-decor.js` de 14 h 11 (md5 `75289fe4…`).

1. **`quad-images.js` :** `texture()` reçoit `couches: [numéros]` et `depuis: n` (saute les n plus grandes tailles).
2. **`quad-decor.js`, `matieresFines()`, avant la base :**
   - elle demande `paquets.a('matieres/matieres-hd.bin')`, `quadImages.gere`, `paquets.tampon`, puis `lire` ;
   - elle ne prend que les couches de la carte, par `fiche.matieres.indexOf(id)`, avec `depuis: 1` en économe ;
   - les échelles viennent de `fiche.hd[id]` : `{taille, relief, normale, moyenne, rugosite, creux}` ;
   - si elle rend faux, la base se charge comme avant.
3. **Nuanceur, sous `Q_FINES` :**
   - `m.c = A.rgb / uMatG.rgb`, où `uMatG.rgb` est la `moyenne` de la fiche (pas celle de `matieres.json`) et `uMatG.w` son `creux` ;
   - hauteur = `A.a` ; normale = `T.rg` ; rugosité = `T.b` ; creux = `T.a` ;
   - dérivées × 0,7 jusqu’à 11 m, puis retour à 1 vers 30 m ;
   - au plus une lecture de plus dans les coutures (pas en économe), et une au loin hors roches.
4. **Roches, plantes et ponts :** ils suivent par `D.matieres.glsl`. À ajouter : la marque `D.matieres.fines` dans `customProgramCacheKey` (`quad-nature.js` l. 950, `quad-ponts.js` l. 534), pour ne pas réutiliser un programme de la base.

**Mémoire graphique des matières**, au compteur du jeu (1 Mo = 1 048 576 octets), base → haute finesse :

| Qualité | Barnabé (10 couches) | Estérel (9) | Estéron (12) |
|---|---|---|---|
| économe | 4,17 → 1,67 | 3,75 → 1,50 | **5,00 → 2,00** |
| normale | **9,37 → 6,67** | **8,44 → 6,00** | **11,25 → 8,00** |
| haute | 16,67 → 6,67 | 15,00 → 6,00 | 20,00 → **8,00** |

- En gras, relevé dans le jeu ; le reste est calculé.
- Total du décor en normale : 57,1 → 54,4, 56,2 → 53,8 et 59,0 → 55,7. Avec le décor de 14 h 11, l’Estéron passe de 62,7 à 59,4.
- Au chargement, on évite de déplier 76 Mo d’images en mémoire vive.

**Repli :** sans ASTC, et avec un paquet abîmé exprès, zéro point différent de la base sur les deux vues comparées.

## Limites franches
- **Pas mesuré sur un vrai iPhone** : ni durée d’image, ni décodage par sa puce.
- Goudron (2,93 mm) et boue (2,54 mm) dépassent 2,5 mm par point, parce que j’ai gardé la taille de la base.
- Sous 2 m, le sol est jusqu’à 8 % plus sombre que la base, qui s’y éclaircissait. Le vert du labour est 4 à 6 % plus bas au-delà de 20 m, où c’est la base qui dérive.
- Sous 1 m environ, une légère trame de blocs se devine sur les sols lisses.
- Sous un même soleil rasant, herbe, labour et pierrier n’ont que 0,78 à 0,97 fois le contraste de la base.
- Sable rasant : plaques d’ombre bleues aux bords nets, plus douces dans la base. Gravier : une entaille sombre en L à moins d’un mètre. Galets : un peu moins de gros galets que la base.

## À signaler (pas à moi)
- `tests/test_quad.js` a deux échecs : `js/sim/quad-ciel.js` manque à la liste hors ligne, et la base pèse 9 037 367 octets pour 9 Mo permis. `tests/test_syntaxe.js` passe.
- Vers 14 h 17, la machine a manqué de mémoire et coupé deux de mes prises ; je les ai refaites.

**Pour refaire :** `ATELIER=/home/user/atelier nice -n 15 python3 outils/quad/matieres.py hd`, puis `controle_hd`, puis `python3 outils/quad/table.py`. Les blocs déjà encodés sont gardés dans l’atelier. Tous mes programmes sont arrêtés.
