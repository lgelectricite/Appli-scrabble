**Matières en haute finesse, deuxième passe : le paquet est livré dans le dépôt. Le branchement est prêt et essayé, mais pas posé : le jeu ne lit pas encore ce paquet.**

**À décider en premier.** Un autre atelier a branché aujourd'hui le téléchargement de la haute finesse (`quad-charge.js` à 17 h 44, `quad-finesse.js` à 18 h 10). Tant que mon branchement n'est pas posé, un joueur qui choisit la haute finesse télécharge 9,8 Mo de matières pour rien. Les deux doivent partir ensemble.

## 1. Fichier et poids
- **Paquet :** `/home/user/appli-scrabble/data/quad/matieres/matieres-hd.bin`, **9 790 208 octets** (limite : 10 Mo).
  - Il contient 14 matières en 1 024², en deux tableaux ASTC 8×8 à la qualité 98.
  - sha1 `144982cd…`, identique à l'empreinte de `quad.json`.
- **Base inchangée :** `couleur.webp`, `relief.webp` et `matieres.json` ont les mêmes empreintes qu'avant.
- **Matières refaites :** pierrier, gravier, galets, sable, boue, goudron. Les huit autres sont identiques bloc pour bloc à la première passe.
- **Aussi modifiés dans le dépôt :** `outils/quad/matieres.py`, `data/quad/quad.json` (par `table.py`), `data/quad/CREDITS.md` (« relief du sable et du goudron adouci »). Rien n'est commité.

## 2. Les défauts du contrôleur

| Défaut | État |
|---|---|
| Le jeu ne lit pas le paquet | Branchement prêt (§ 5), **à poser** |
| Sable léopard au soleil bas | Corrigé, vérifié au même endroit à 8 h 36 |
| Goudron gris uniforme | Corrigé par le nuanceur : fissures, cordons de bitume, usure, bord égrené |
| Goudron : bruit et scintillement | Corrigé |
| Boue en damier | Corrigé |
| Pierrier : stries verticales | **Réduites, pas supprimées** |
| Galets : contours en dents de scie | Corrigé |
| Gravier et galets : formes reconnaissables | Corrigé |
| Pierrier : jumeaux et trou noir | Jumeaux nettement réduits, trou noir remplacé |
| Bois banal | Laissé tel quel |
| Aucune mesure sur un vrai iPhone | **Toujours vrai** |

Labour : un essai contre la répétition gagnait trop peu (0,086 → 0,074), je ne l'ai pas retenu.

**Réglages** (`RECETTES_HD` dans `matieres.py`) :
- **Boue :** quarts recomposés.
- **Gravier, galets, pierrier :** 3, 6 et 8 endroits greffés.
- **Sable et goudron :** contraste et relief adoucis, sans remontée vers la vigueur de la base.

## 3. Mesures

| | Base | Passe 1 | Passe 2 |
|---|---|---|---|
| Sable, part à l'ombre à 14° | 4,4 % | 5,6 % | **0,8 %** |
| Sable, écart type de clarté | 0,048 | 0,156 | **0,071** |
| Goudron, grain de clarté | 0,169 | 0,367 | **0,266** |
| Boue, pic de répétition | – | 0,448 | **0,021** |
| Pierrier, pic de répétition | – | 0,088 | **0,054** |

Scintillement en %, à 1,5-3 m puis 3-6 m :

| | Base | Passe 1 | Passe 2 |
|---|---|---|---|
| Goudron | 3,7 / 2,5 | 6,9 / 3,6 | **4,5 / 2,4** |
| Sable | 3,0 / 3,3 | 3,7 / 3,9 | **2,5 / 2,2** |
| Galets | 9,9 / 8,7 | 12,1 / 11,4 | 12,3 / 11,5 |
| Pierrier | 8,6 / 8,5 | 10,3 / 10,3 | 10,3 / 10,3 |
| Gravier | 5,9 / 3,4 | 8,6 / 4,7 | 8,6 / 4,7 |
| Boue | 11,3 / 10,0 | 14,3 / 11,2 | 14,8 / 12,0 |

- **Compression en 1 024² :** couleur de 24,4 dB (gravier) à 38,2 dB (sable), normales de 2,2° (bois) à 14,2° (labour).
- **Couleur moyenne :** à 2,2 % de la base au pire (litière, bleu).

## 4. Images à regarder
Dans `/home/user/atelier/finesse/matieres/passe2/planches/` (toutes regardées) :
- `jeu-bas-tout.jpg` et `jeu-bas-sable.jpg` : vues du contrôleur à 8 h 36, passe 1 contre passe 2
- `jeu-bas-barnabe.jpg`, `jeu-esterel.jpg`, `route-finale.jpg`, `pont.jpg`, `jeu-eco.jpg`
- `compare-<matière>.jpg` (14 planches) : hauteur de roue et cinq mètres, soleil à 14° et 60°
- `soleil-sable-final.jpg`, `soleil-goudron-final.jpg` : base, passe 1, passe 2, à 6, 14 et 45°
- `d10.jpg`, `d10-b.jpg`, `d30-a.jpg`, `d30-b.jpg`, `d100.jpg`, `dessus.jpg` : vues lointaines

## 5. Mode d'emploi du branchement
Commande : `python3 /home/user/atelier/finesse/matieres/branchement/appliquer.py /home/user/appli-scrabble [sortie]`

- **Ce qu'elle fait :** 23 retouches exactes dans `quad-images.js`, `quad-decor.js`, `quad-nature.js` et `quad-ponts.js`. Elle écrit les quatre fichiers et `branchement.diff` dans la sortie, sans toucher au dépôt.
- **La relancer au moment de poser :** `quad-decor.js` a changé deux fois aujourd'hui. Les fichiers générés correspondent à l'empreinte `ecc31408…`. Ne pas recopier d'anciens fichiers.
- **Option :** le mot `sans-route` en troisième argument retire les fissures et l'usure du goudron.

**Fonctionnement :**
- `matieresFines()` sert si `paquets.a('matieres/matieres-hd.bin')` et `quadImages.gere()` disent oui. Il ne prend que les couches du terrain.
- `D.matieres.fines` et `#define Q_FINES` suivent. Un « f » s'ajoute aux clés de programme des plantes et des ponts.
- La couleur se divise par `fiche.hd[id].moyenne`.
- Le choix se fait à la création du terrain : un paquet arrivé en pleine sortie ne servira qu'à la création suivante.

**Mémoire graphique des matières :**

| | Avant | Après |
|---|---|---|
| Estéron (12 couches) | 11,2 Mo | 8,0 Mo |
| Barnabé (10 couches) | 9,4 Mo | 6,7 Mo |
| Estérel (9 couches) | 8,4 Mo | 6,0 Mo |
| Estéron, qualité éco | 5,0 Mo | 2,0 Mo |

Il faut ajouter une copie d'environ 10 Mo en mémoire vive pendant la lecture. Coût dans le nuanceur : une lecture de plus par matière à moins de 12 m (hors éco), trois de plus sur la route.

**Vérifié dans le jeu :**
- **Repli sur la base :** sans ASTC ou avec un paquet abîmé, l'image est identique à l'octet près à celle du dépôt intact, sur les deux vues de sol comparées.
- **Avec plantes, pont et rivière, sans ASTC :** seules l'eau et les herbes au vent diffèrent, et elles bougent aussi entre deux prises du dépôt intact.
- **Les quatre fichiers retouchés ensemble** n'ont été essayés que sur l'Estéron, au vieux pont, sans erreur de nuanceur. Les vues de Barnabé, de l'Estérel et de la route datent d'avant la dernière modification de `quad-decor.js`, et sans les retouches des plantes et des ponts.

## 6. Limites franches
- Tout est vu dans un navigateur d'essai à rendu logiciel. Fluidité, chauffe et scintillement en roulant restent à mesurer sur un vrai iPhone.
- Le pierrier garde quelques stries sur ses faces raides, vu de très près.
- Galets, pierrier, gravier et boue scintillent plus que la base.
- À cinq mètres, sable, goudron et bois sont plus calmes que la base (environ 0,4 à 0,7 fois son contraste, hors grain le plus fin).
- Au banc, au soleil bas, le goudron tire de 1 à 3 niveaux sur 255 vers le mauve. Rien de tel dans les vues du jeu.

## 7. Signalé, pas touché
- `tests/test_quad.js` passait entièrement vers 17 h 20. Vers 18 h 20 il a un échec étranger à mes fichiers : « rien ne parle d'avion hors des crédits -> ["fiche escalier"] ». `test_syntaxe.js` passait vers 17 h 20, je ne l'ai pas relancé.
- En qualité éco, une fine ligne de raccord traverse le sol de près, avec la base comme avec les matières fines.

Mes programmes sont arrêtés. Mon dossier d'atelier occupe environ 1,4 Go, dont `travail/fin` (365 Mo), qui se recalcule depuis `travail/brut`.