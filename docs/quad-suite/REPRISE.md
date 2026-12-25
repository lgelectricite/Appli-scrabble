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
menu, quatre machines (quad Sanglier, quad sport Sauterelle, petit quad Grillon, buggy Tarasque), « Rouler ensemble » jusqu’à six (salon, réseau, partie en 3D).

### Ce qui reste, dans l’ordre conseillé
L’ancienne session s’est arrêtée le 24 décembre au soir ; une nouvelle a pris la main à 19 h (heure de Greenwich, comme partout ici) et tient la branche. Tout ce qu’elle avait laissé en retouches (`en-cours/`) est posé dans le dépôt.
**Fait depuis** : les matières compressées sont lues par le jeu et les paquets de haute finesse sont dans `data/quad/` (92,2 Mo en tout) ; les machines de la seconde passe (Grillon, Sauterelle, Tarasque) roulent dans le jeu ; **on roule ensemble en 3D, de deux à six** (balade, course, trial à tour de rôle, treuil entre amis), joué par une famille simulée et sur un réseau hostile, jamais encore sur de vrais téléphones.
**Fait aussi** : de vraies pistes (deux bandes tassées, un dos de pierres ou d’herbe, des bords mordus), la boue qui colle, l’eau et ses flaques, la poussière ; la roue tient dans la vase sans trembler ; toutes les consignes tiennent à 14 px sur le plus petit iPhone.
**La haute finesse est à l’image** : le sol porte la photo à 20 cm et le relief à 50 cm (`js/sim/quad-photo.js`), les parois montrent une vraie roche photographiée, de près comme de loin. 131 à 133 Mo de textures en normale, 293 000 triangles et 98 appels au pire sur 132 km de pistes. Un paquet arrivé pendant une sortie sert au départ suivant.
**Relecture « vrai iPhone »** : 37 points vérifiés un à un, tous traités sauf trois retouches de dessin des machines (en chantier). Un essai relie chaque nuanceur avec les limites d’un iPhone (seize images, 1 024 vecteurs), que le navigateur d’essai ne connaît pas.
**Réglé** : l’Estérel « trop lourd » (384 500 triangles) était une erreur de l’essai, qui additionnait des totaux déjà cumulés d’une passe à l’autre. Vrai compte, forêt entièrement plantée, sur les 50,8 km de pistes : 334 000 au pire, 232 000 en moyenne, 104 appels.
**Réglé** : les missions, remesurées sur le relief définitif. Sans le geste qu’elle apprend, une leçon ne passe plus ; couper la course ou garder le pouce collé aux gaz ne rapporte plus rien ; les temps d’or sont ceux d’un bon joueur simulé, plus 8 %. La retouche des voies étroites (« moins de tonneaux ») est abandonnée : sur 993 km de conduite, elle ne change rien de mesurable.
**En chantier dans cette session** (rien à reprendre ailleurs) : les images du menu ; le dessin des machines dans le jeu (reflets, vitres, harnais, pose du pilote) ; le pays prolongé au-delà du bord de la carte ; puis une relecture à l’œil neuf.

| Ordre | Sujet | Où ça en est | À prendre |
|---|---|---|---|
| 1 | **Vrai iPhone** | jamais essayé : fluidité, chaleur, mémoire, inclinaison, son. Le propriétaire a eu un lien d’essai, sans réponse à ce jour | réglage « Compteur d’images » |
| 2 | Images du menu | une affiche 800×1200 (≤ 120 Ko) et sept vignettes 800×450 (≤ 60 Ko), prises dans le jeu, à inscrire dans `IMAGES` (quad.js) et `LEGERS` (sw.js) | cahier, § menu |

**Photo de l’Estérel** : elle est restée à la première passe, et c’est voulu. Regardée de près, elle est propre ; la seconde n’y effacerait que quelques traces de voitures et de motifs répétés, au prix de plusieurs heures de calcul et de tous les relevés de l’IGN à retélécharger. L’outil (`outils/quad/photo_hd.py`) est celui de la seconde passe.
**Paquets de haute finesse** : ils sont dans `data/quad/` et dans la table ; le menu propose de les télécharger, carte par carte. Le dossier `docs/quad-suite/` peut être effacé à la fin du chantier.

`RESTES.md` donne le détail par fichier, `revue-iphone/` les 72 points d’une relecture « vrai iPhone » (contrôle : `node docs/quad-suite/cles-iphone.js .`), `rapports/` les comptes rendus utiles, `CONSIGNES.md` les règles données à chaque atelier.

## 4. Essais
- Node : `node tests/tout.js`, et `test_quad.js`, `test_quad_physique.js`, `test_quad_sol.js`, `test_quad_relief.js`, `test_quad_missions.js`, `test_quad_jeu.js`, `test_quad_ensemble.js` ; GitHub les passe à chaque envoi.
- Navigateur : `tests/README.md` ; `tests/browser/test_quad.js` par parties (menu, partie, tour, reseau, versions, finesse, avion, ensemble), `test_quad_partie.js`, `test_quad_carte.js`, `test_quad_messages.js`, `test_quad_sons.js`, et `test_quad_image.js` (triangles, appels, mémoire, seize images par nuanceur ; « fine » : avec la haute finesse).
- **Rouler ensemble : jamais d’essai sur le vrai relais de la famille**, seulement `tests/relais-local.js`.
- Après tout changement dans `data/quad/` : `python3 outils/quad/table.py`. Après un changement de sol, de conduite ou de roches : `node tests/outils/pilote-quad.js recaler -p2`.

## 5. Pièges déjà payés
- Jamais `flat varying` dans un programme dessiné par morceaux ; par image, moins de 20 Mo d’indices réécrits et 8 Mo de copies (`docs/JEUX-3D.md`, § 4.4).
- Jamais `smoothstep(a, b, x)` avec a > b.
- `pages.yml` ne publie l’appli que si les essais du quad passent : un essai fragile bloquerait toute l’appli de la famille.
- Dans une chaîne `'…'`, l’apostrophe est toujours `’`.
