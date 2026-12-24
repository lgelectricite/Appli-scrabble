# Crampons (jeu `quad`) : reprendre le chantier dans une autre session

Écrit le 24 décembre 2026 par la session qui a construit le jeu. À lire en premier, puis `docs/JEU-QUAD.md` (le cahier : contrats entre fichiers, poids, essais), `docs/V2-GUIDE.md` et `docs/JEUX-3D.md`.

## 1. La règle d’or : une seule session à la fois sur cette branche
Tout le chantier est sur `claude/jeu-quad`. Avant de commencer : `git fetch origin claude/jeu-quad`, repartir de sa pointe, et vérifier auprès du propriétaire que l’autre session a passé la main.
Le chemin `/home/user/atelier/…` cité dans les comptes rendus était un dossier de travail de l’ancienne session : il n’existe plus ailleurs. Tout ce qui sert est dans le dépôt ; les fichiers de `js/` sont la seule vraie source.

## 2. Ce que le propriétaire a demandé (toujours valable)
- Jeu de quad et de buggy ultra réaliste : missions, sorties libres, à plusieurs, cartes hyper réalistes, graphismes de qualité. « Les vrais, avec 4x4, blocage de différentiel, conduite et franchissement hyper réalistes en simulation. »
- Branche `claude/jeu-quad` seulement ; ni `main`, ni `gh-pages`, ni pull request, sauf s’il le demande à la session qui publie. Ne pas changer `CACHE` dans `sw.js` hors publication.
- JavaScript ES5 en scripts classiques, three.js r159 du dépôt, aucune adresse extérieure, tout marche sans Internet, progression dans `gg-quad`, créations originales (ni marque ni modèle réel).
- Pièces communes de `js/sim/` : ne pas les modifier, sauf `charge.js`.
- iPhone d’abord : paysage, inclinaison ou doigt ; 60 images par seconde visées, jamais moins de 30 ; au plus 180 appels de dessin, 350 000 triangles, 160 Mo de textures ; rien de créé dans la boucle ; tout libéré en quittant.
- Boutons 48 px, textes 14 px, encoche respectée ; un seul message à la fois, court, jamais au milieu, jamais répété.
- Poids : **100 Mo au plus en tout, téléchargés carte par carte** (accord du propriétaire, qui remplace les 10 Mo du début). Départ ≤ 10 Mo, avec le sol fin ≤ 27 Mo.
- À la fin : un message de remise (branche, commit, fichiers, poids, essais, reste à faire).

## 3. Où en est le jeu
Dans la branche et essayé : conduite tout-terrain (4 roues motrices, blocages, gamme courte, treuil, eau, boue), trois terrains réels au relief laser à 50 cm, 27 missions, sortie libre, neuf franchissements par terrain, ciel et météo, sons,
menu, quatre machines (quad Sanglier, quad sport Sauterelle, petit quad Grillon, buggy Tarasque), salon « Rouler ensemble » et réseau jusqu’à six.

### Ce qui reste, dans l’ordre conseillé
L’ancienne session s’est arrêtée net le 24 décembre à 18 h 48 : plusieurs ateliers étaient en plein travail. Rien n’est perdu : ce qui n’était pas fini est dans `en-cours/`, en retouches à appliquer sur les fichiers du dépôt (`git apply`).

| Ordre | Sujet | Où ça en est | À prendre |
|---|---|---|---|
| 1 | **Vrai iPhone** | jamais essayé : fluidité, chaleur, mémoire, inclinaison, son. Le propriétaire a eu un lien d’essai, sans réponse à ce jour | réglage « Compteur d’images » |
| 2 | **Rouler ensemble en 3D** (les amis à l’écran, course, trial à tour de rôle, treuil entre amis) | salon et réseau finis et essayés ; la partie 3D est écrite (`09-ensemble`, 60 Ko dans la retouche), se lance sur un banc, **jamais essayée en vrai**. Ensuite : la faire jouer par deux à six téléphones, corriger | `en-cours/ensemble-3d.quad-jeu.diff`, `en-cours/ensemble-outils/` (chemins à adapter), consigne `ateliers/quad-ensemble-2.txt` |
| 3 | **Haute finesse à l’image** (photo aérienne à 20 cm, matières compressées) | les paquets sont prêts, le jeu ne les lit pas encore. Le téléchargement, lui, est fait (`js/sim/quad-finesse.js`, `rapports/finesse-telechargement.md`) et essayé par son auteur seulement | `paquets-hd/`, `matieres-hd/appliquer.py`, `ateliers/quad-finesse-image.txt` |
| 1 bis | **Estérel trop lourd au premier point de mesure** : 384 500 triangles pour 350 000 (416 000 avec les anciens arbres) | tout le reste tient : Barnabé 259 000 et 289 000, Estéron 276 000 et 268 000, les deux autres points de l’Estérel 279 000 et 303 000. Une mesure antérieure donnait 334 000, sans doute parce que la machine d’essai, surchargée, n’avait pas fini de planter la forêt. La scène principale en prend 290 000 : le levier est `Q.budget` dans `quad-nature.js`, à relier à ce que l’image a déjà dépensé | `node tests/browser/test_quad_image.js esterel`, sur une machine calme ; critique dans `rapports/nature-critique.md` |
| 3 ter | Sol : moins de tonneaux sur les pistes étroites (11 → 3 sur 48 passages) | une ligne, 27 missions bonnes, mais « La mare de boue » de Barnabé ne passe plus au cap 120 (`node tests/test_quad_jeu.js barnabe`) : déplacer ou recreuser cette mare en même temps | `en-cours/sol-moins-de-tonneaux.quad-sol.diff` |
| 4 | Machines : seconde passe (Grillon, Sauterelle, Tarasque) | les trois roulent dans le jeu avec leur première version. Le **Grillon de la seconde passe est cuit** (`en-cours/grillon-cuit/`) : il reste à le poser dans `data/quad/vehicules/`, refaire la table, le regarder et essayer ses missions. Pour la Sauterelle et la Tarasque, les programmes Blender sont écrits, pas cuits (compter plusieurs heures de calcul) ; critiques dans `rapports/*-critique.md` | `en-cours/machine-*.diff` |
| 5 | Photo de l’Estérel | celles de Barnabé et de l’Estéron sont en seconde passe ; l’Estérel est resté à la première | `en-cours/photo-hd.diff` |
| 6 | Images du menu | une affiche 800×1200 et sept vignettes 800×450, ≤ 60 Ko chacune, prises dans le jeu, à inscrire dans `IMAGES` (quad.js) et `LEGERS` (sw.js) | cahier, § menu |
| 7 | Missions | temps d’or à remesurer sur le relief définitif ; objectifs annexes de `rivaux` et `depannage` à vérifier | `RESTES.md` |

**Paquets de haute finesse** : ils attendent dans `docs/quad-suite/paquets-hd/`, exprès hors de `data/quad/`. Dès qu’un fichier `*-hd.bin` est dans `data/quad/` et dans la table, le menu propose aux joueurs de le télécharger. Les déplacer (`git mv`) seulement quand
le jeu sait s’en servir, puis `python3 outils/quad/table.py`. Le dossier `docs/quad-suite/` peut être effacé à la fin du chantier.

`RESTES.md` donne le détail par fichier, `revue-iphone/` les 72 points d’une relecture « vrai iPhone » (contrôle : `node docs/quad-suite/cles-iphone.js .`), `rapports/` les comptes rendus utiles, `CONSIGNES.md` les règles données à chaque atelier.

## 4. Essais
- Node : `node tests/tout.js`, et `test_quad.js`, `test_quad_physique.js`, `test_quad_sol.js`, `test_quad_relief.js`, `test_quad_missions.js`, `test_quad_jeu.js`, `test_quad_ensemble.js` ; GitHub les passe à chaque envoi.
- Navigateur : `tests/README.md` ; `tests/browser/test_quad.js` par parties (menu, partie, tour, avion, ensemble, reseau, versions), `test_quad_partie.js`, `test_quad_carte.js`, et `test_quad_image.js` (triangles, appels, mémoire).
- **Rouler ensemble : jamais d’essai sur le vrai relais de la famille**, seulement `tests/relais-local.js`.
- Après tout changement dans `data/quad/` : `python3 outils/quad/table.py`. Après un changement de sol, de conduite ou de roches : `node tests/outils/pilote-quad.js recaler -p2`.

## 5. Pièges déjà payés
- Jamais `flat varying` dans un programme dessiné par morceaux ; par image, moins de 20 Mo d’indices réécrits et 8 Mo de copies (`docs/JEUX-3D.md`, § 4.4).
- Jamais `smoothstep(a, b, x)` avec a > b.
- `pages.yml` ne publie l’appli que si les essais du quad passent : un essai fragile bloquerait toute l’appli de la famille.
- Dans une chaîne `'…'`, l’apostrophe est toujours `’`.
