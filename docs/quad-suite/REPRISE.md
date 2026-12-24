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

Ateliers encore ouverts au moment d’écrire ces lignes (le tableau dit quoi vérifier ; s’il manque dans l’historique de la branche, c’est à faire) :

| Sujet | Reste | Consigne prête |
|---|---|---|
| Image | hameau de Barnabé sous 350 000 triangles (376 000 à 400 000 mesurés) ; mare, éclaboussures | `pour-l-image.md` |
| Rouler ensemble en 3D | voir les amis à l’écran, course, trial à tour de rôle, treuil entre amis | `ateliers/quad-ensemble-2.txt` |
| Téléchargement de la haute finesse | un toucher par carte, reprise, retrait, réglage « Finesse » (`js/sim/quad-finesse.js`) | `ateliers/quad-finesse-charge.txt` |
| Haute finesse à l’image | photo aérienne 20 cm et matières compressées : faire lire les paquets par le jeu | `ateliers/quad-finesse-image.txt`, `matieres-hd/appliquer.py` |
| Arbres | feuillages, pins à mi-distance, et `preparer` qui ne finit pas toujours (saccades après « Repartir ») | `ateliers/quad-nature-2.txt` |
| Machines | retouches après critique (Tarasque, Grillon, Sauterelle) | `ateliers/quad-tarasque-2.txt`, `rapports/` |
| Missions | recalage sur le relief définitif, temps d’or | `RESTES.md` |
| Images du menu | une affiche 800×1200 et sept vignettes 800×450, ≤ 60 Ko, prises dans le jeu | `docs/JEU-QUAD.md` |
| Vrai iPhone | **jamais essayé** : fluidité, chaleur, mémoire, inclinaison, son | réglage « Compteur d’images » |

`RESTES.md` donne le détail par fichier, `revue-iphone/` les 72 points d’une relecture « vrai iPhone » (contrôle : `node docs/quad-suite/cles-iphone.js .`), `rapports/` les comptes rendus utiles, `CONSIGNES.md` les règles données à chaque atelier.

## 4. Essais
- Node : `node tests/tout.js`, et `test_quad.js`, `test_quad_physique.js`, `test_quad_sol.js`, `test_quad_relief.js`, `test_quad_missions.js`, `test_quad_jeu.js`, `test_quad_ensemble.js` ; GitHub les passe à chaque envoi.
- Navigateur : `tests/README.md` ; `tests/browser/test_quad.js` par parties (menu, partie, tour, avion, ensemble, reseau, versions), `test_quad_partie.js`, `test_quad_carte.js`, et `test_quad_image.js` (triangles, appels, mémoire).
- **Rouler ensemble : jamais d’essai sur le vrai relais de la famille**, seulement `tests/relais-local.js`.
- Après tout changement dans `data/quad/` : `python3 outils/quad/table.py`. Après un changement de sol, de conduite ou de roches : `node tests/outils/pilote-quad.js recaler -p2`.

## 5. Pièges déjà payés
- Jamais `flat varying` dans un programme dessiné par morceaux ; par image, moins de 20 Mo d’indices réécrits et 8 Mo de copies (`docs/JEUX-3D.md`, § 4.4).
- Jamais `smoothstep(a, b, x)` avec a > b.
- Un fichier `*-hd.bin` n’entre dans `data/quad/quad.json` que lorsque le jeu le lit : sinon les joueurs le téléchargent pour rien.
- `pages.yml` ne publie l’appli que si les essais du quad passent : un essai fragile bloquerait toute l’appli de la famille.
- Dans une chaîne `'…'`, l’apostrophe est toujours `’`.
