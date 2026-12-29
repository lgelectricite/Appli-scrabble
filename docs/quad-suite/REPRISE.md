# Crampons (jeu `quad`) : reprendre le chantier dans une autre session

À lire en premier, puis `docs/JEU-QUAD.md` (le cahier : contrats entre fichiers, poids, essais), `docs/V2-GUIDE.md` et `docs/JEUX-3D.md`. Tenu à jour le 29 décembre 2026, à la mise en ligne de la version 83.

## 1. La règle d’or : une seule session à la fois sur cette branche
**Le jeu est en ligne depuis la version 78 de l’appli** (27 décembre 2026, réunion `d46c9f46`), et ses machines plus fortes depuis la version 83 (29 décembre 2026) : `main` le contient en entier, et `git log origin/main..origin/claude/jeu-quad` dit ce que la branche a de plus, à publier avec l’accord du propriétaire. Pour le reprendre : `git fetch origin main claude/jeu-quad`, réunir d’abord `main` dans `claude/jeu-quad`, y travailler, et vérifier auprès du propriétaire que l’autre session a passé la main.

**Revenir à la version d’avant** (répété sur une copie, même après une version publiée depuis) : `git fetch origin main`, `git checkout -b retour origin/main`, `git read-tree -u --reset b14c5b61` (la version 77, telle quelle), puis `CACHE` dans `sw.js` à un numéro
plus grand que tous ceux déjà publiés (jamais 77 : les téléphones gardent la version au plus grand numéro), un seul commit « Version N : retour à la version 77 », `git push origin HEAD:main`. Ce que les versions suivantes ont apporté part avec. Les joueurs gardent tout,
sauf le terrain de Crampons, à retélécharger s’il revient. Retirer Crampons seul est plus long : `tests/test_quad.js` le refuse. Et toujours avec l’accord du propriétaire.
Pour ne défaire que la version 83 (machines plus fortes, boue, conseils) : la même marche, avec `2d842fe4` (la version 81) à la place de `b14c5b61`. `VERSION` de `quad-ensemble.js` y revient à 1 : on ne roule ensemble qu’entre téléphones à la même version.
Pour le remettre ensuite : réunir ce `main`-là dans une branche en efface tout Crampons. `git revert --no-edit <le commit du retour>` le ramène, sans conflit ; puis `CACHE` à un numéro plus grand encore.

Le chemin `/home/user/atelier/…` cité dans les vieux comptes rendus était un dossier de travail : il n’existe plus. Tout ce qui sert est dans le dépôt ; les fichiers de `js/` sont la seule vraie source.

## 2. Ce que le propriétaire a demandé (toujours valable)
- Jeu de quad et de buggy ultra réaliste : missions, sorties libres, à plusieurs, cartes hyper réalistes, graphismes de qualité. « Les vrais, avec 4x4, blocage de différentiel, conduite et franchissement hyper réalistes en simulation. »
- Branche `claude/jeu-quad` seulement ; ni `main`, ni `gh-pages`, ni pull request, sans son accord, donné à chaque fois (« Oui mets sur gggames », le 27 décembre 2026, pour la version 78 ; « Oui », le 29, pour la version 83). Ne changer `CACHE` dans `sw.js` que pour publier, toujours vers un numéro plus grand.
- Après avoir joué la version 78 sur son iPhone, le 27 décembre 2026, photos et film à l’appui : « Le quad n est clairement pas assez puissant !!! », « En fait c est tous les véhicules qui sont pas assez puissant », « Y a encore du boulot sur la qualité et la jouabilité ».
  Des machines franches, donc : une côte que la machine doit monter se monte gaz ouverts, et l’on n’est jamais pris sans que l’écran dise quoi faire. Ne pas revenir là-dessus au nom du réalisme.
- JavaScript ES5 en scripts classiques, three.js r159 du dépôt, aucune adresse extérieure, tout marche sans Internet, progression dans `gg-quad`, créations originales (ni marque ni modèle réel).
- Pièces communes de `js/sim/` : ne pas les modifier, sauf `charge.js`.
- iPhone d’abord : paysage, inclinaison ou doigt ; 60 images par seconde visées, jamais moins de 30 ; au plus 180 appels de dessin, 350 000 triangles, 160 Mo de textures ; rien de créé dans la boucle ; tout libéré en quittant.
- Boutons 48 px, textes 14 px, encoche respectée ; un seul message à la fois, court, jamais au milieu, jamais répété.
- Poids : **100 Mo au plus en tout, téléchargés carte par carte** (accord du propriétaire, qui remplace les 10 Mo du début). Départ ≤ 10 Mo, avec le sol fin ≤ 27 Mo.
- À la fin : un message de remise (branche, commit, fichiers, poids, essais, reste à faire).

## 3. Où en est le jeu
**Fini, en ligne, joué par des essais jusque dans le vrai Safari d’un Mac et d’un iPhone simulé, et par le propriétaire sur un vrai iPhone depuis le 27 décembre 2026.**
- Conduite tout-terrain : quatre roues motrices, blocages, gamme courte, treuil, eau, boue ; quatre machines (quad Sanglier, quad sport Sauterelle, petit quad Grillon, buggy Tarasque).
- Trois terrains réels au relief laser à 50 cm et à la photo à 20 cm (haute finesse, téléchargée carte par carte), qui se prolongent au-delà de leur bord ; maisons en vrai volume au bord des pistes ; ciel et météo, sons.
- 27 missions aux temps d’or remesurés, sortie libre, neuf franchissements par terrain, « Rouler ensemble » de deux à six en 3D.
- Menu avec ses images prises dans le jeu.

### Ce que le vrai iPhone a montré, et ce qui en est fait
Rien de tout cela ne se voyait sur une photo prise à l’arrêt : il a fallu rouler, image après image (`tests/outils/banc-quad.js`). Le détail est dans `docs/JEU-QUAD.md`, §§ 5, 6 et 7.
- Machines qui calaient, gaz à fond, sur un talus ou dans la mare : moteurs et crampons refaits, ponts engagés d’eux-mêmes en Assisté, missions et temps remis d’accord. Les vrais talus se montent gaz ouverts ; sous la pluie, toujours pour les deux lourdes, plus d’une fois sur deux pour les petites. Une mare ordinaire rend toujours la machine ; seule la fosse de la mission « treuil » retient les deux lourdes.
- Sol qui clignotait sous les roues qui creusent : l’horloge de Safari n’avance que d’une milliseconde entière, et un seul morceau en attente retirait tout le sol fin.
- Netteté perdue pour de bon : un iPhone en économie d’énergie, ou chaud, n’affiche que 30 images par seconde quoi que l’on dessine ; le jeu baissait la finesse sans rien y gagner. Une baisse se juge maintenant sur ce qu’elle rapporte.
- Machines plus fortes, donc plus vite dehors : l’aide juge maintenant où l’on sera dans huit dixièmes de seconde, virage compris, et lève le pouce ou freine à temps ; dans un dévers, guidon poussé vers l’amont, elle ralentit et la machine remonte ; sur une piste de montagne, elle se méfie du côté du vide.
- Pris, renversé, perdu, et l’écran muet : chaque cas a sa phrase et sa sortie, à tous les niveaux d’aide, sans nommer une touche que la machine n’a pas (le Grillon et la Sauterelle n’ont que deux roues motrices, et pas de treuil) ; pris une troisième fois au même endroit, c’est « Repartir » qui bat.
- Départ d’une sortie libre tourné vers un cul-de-sac ou un sentier d’un mètre cinquante entre le vide et les arbres : on part par la route prévue, et la flèche montre d’abord un franchissement qui est devant.
- Boue sans relief, buissons étirés comme de la peinture, troncs au travers du quad, ombres d’arbre qui changent de dessin, eau qui grésille, caméra qui colle, saute ou tourne toute seule dans les bois : refaits, regardés en roulant sur les trois terrains.

### Ce qui reste
| Ordre | Sujet | À prendre |
|---|---|---|
| 1 | **Un vrai iPhone**, encore : chaleur, mémoire, inclinaison, son, à plusieurs | `RESTES.md`, § 1 : les lieux et les gestes, dans l’ordre ; réglage « Compteur d’images » |
| 2 | Les défauts des pièces communes, laissés tels quels à la mise en ligne | `RESTES.md`, § 3 |

`RESTES.md` dit aussi les limites connues. `revue-iphone/` garde les 75 points des relectures (contrôle : `node docs/quad-suite/cles-iphone.js .`), `rapports/` les comptes rendus utiles, `CONSIGNES.md` les règles données aux ateliers. Une fois le jeu essayé sur un vrai iPhone, tout le dossier `docs/quad-suite/` pourra être effacé.

## 4. Essais
- Node : `node tests/tout.js`, et `test_quad.js`, `test_quad_physique.js`, `test_quad_sol.js`, `test_quad_relief.js`, `test_quad_missions.js`, `test_quad_jeu.js`, `test_quad_ensemble.js`, `test_quad_maisons.js` (ou d’un coup le lot `quad` de `tests/lot.js`) ; GitHub les passe à chaque envoi.
- Navigateur : `tests/README.md` ; `tests/browser/test_quad.js` par parties (menu, partie, tour, reseau, versions, finesse, avion, ensemble…), `test_quad_partie.js`, `test_quad_carte.js`, `test_quad_messages.js`, `test_quad_sons.js`, `test_quad_image.js` (triangles, appels, mémoire, seize images par nuanceur ; « fine » : avec la haute finesse) et `test_quad_pistes.js` (le même compte sur les 132 km de pistes).
  Sur les machines de GitHub : `[navigateur: quad quad_partie quad_image quad_pistes quad_pistes_haute quad_carte quad_messages quad_sons]` dans le message du dernier commit envoyé sur une branche `claude/…`.
- Vrai Safari, sur les Mac de GitHub : `[safari: crampons]` dans le message du dernier commit (`[safari: crampons/iphone]` : l’iPhone simulé seulement ; avec `enligne`, la même chose sur le vrai site). `tests/safari/crampons.js` joue cinq sorties : l’image et la peinture relues dans la carte graphique,
  un vrai doigt sur la pédale, la cadence, la mémoire, et « Rouler ensemble » avec deux amis simulés ; `crampons_lent.js` refait la rivière sur un téléphone débordé ; `crampons_puce.js` dit ce que la carte graphique d’Apple lit de nos images ; `crampons_amis.js` ne joue que « Rouler ensemble », avec ce que met chaque nouvelle à arriver. Un Mac se fait parfois attendre un quart d’heure, ou ne vient pas : relancer.
- **Rouler ensemble : jamais d’essai sur le vrai relais de la famille**, seulement `tests/relais-local.js`.
- À l’œil, après tout changement d’image : `node tests/outils/tour-quad.js <dossier> [mission …]` joue les missions à l’image et range quatre photos de chacune, comme le joueur les voit. Les 27 ont été regardées ainsi le 26 décembre 2026 ;
  deux défauts qu’aucun chiffre ne disait en sont sortis, la nuit voilée par la poussière et un rival de la couleur du joueur.
- En roulant, image après image : `node tests/outils/banc-quad.js <dossier>` garde une partie ouverte, où l’on joue de petits scripts autant de fois qu’on veut (conduire, photographier, filmer ; compter ce qui clignote, ce qui surgit, ce que l’on voit de la machine). Mode d’emploi en tête du fichier.
- Après tout changement dans `data/quad/` : `python3 outils/quad/table.py`. Après un changement de sol, de conduite ou de roches : `node tests/outils/pilote-quad.js recaler -p2`.

## 5. Pièges déjà payés
- Jamais `flat varying` dans un programme dessiné par morceaux ; par image, moins de 20 Mo d’indices réécrits et 8 Mo de copies (`docs/JEUX-3D.md`, § 4.4).
- Mémoire d’image : à six machines en qualité haute, 145 Mo sur 160, mais 159,5 sur une carte graphique qui garde les photos du lointain d’un bloc (`RESTES.md`, § 2). Une image de plus ou plus grande se paie donc ailleurs, par une image de moins.
- Le quad retouche en mémoire des nuanceurs de `monde.js` et de `decor.js`, phrase par phrase : si `main` les change, une retouche peut sauter sans bruit. `tests/test_quad.js` et `test_quad_image.js` le disent ; regarder ensuite l’image, au loin surtout.
- `js/games/quad.js` doit rester sous 220 000 octets, `js/sim/quad-physique.js` sous 200 000 caractères (deux essais le vérifient) : il n’en reste presque rien. Un ajout s’y paie par une phrase de moins.
- Une pente lisse ne dit rien d’un vrai talus : au relief laser, 22° de moyenne sont faits de bouts de 30 à 45°, et des machines qui montaient 35° à l’essai calaient dans le jeu. La force se juge sur les vrais terrains, à l’arrêt au pied et gaz ouverts (`talus()` dans `tests/test_quad_physique.js`), à chaque niveau d’aide.
- Regarder en roulant, avec le mouvement du jeu : une photo posée ne montre ni ce qui clignote, ni ce qui surgit, ni une plante écrasée par les roues, ni une caméra qui tremble.
- Safari coupe l’image dès qu’une réponse de la carte graphique tarde plus de quinze secondes (mesuré, Mac et iPhone simulé). Le chargement vide donc sa file deux fois par seconde (`quad-jeu.js`, `bar.m`). Une image coupée pendant le chargement arrête tout,
  même si le téléphone la rend aussitôt : elle revient vide.
- Une carte graphique qui dit lire l’ASTC peut mentir : l’iPhone simulé d’Apple rend noires les réductions des images en sRVB (un vrai iPhone ne prend pas ce chemin). L’essai de `quad-images.js` peint donc douze points de vrais blocs, réductions comprises,
  et le jeu garde ses images de base au moindre écart. Sur l’iPhone simulé, la haute finesse n’est donc jamais prise : la juger sur le Mac, ou sur un vrai téléphone.
- Ce même iPhone simulé se présente comme une puce A8 (2014) : Safari y répond « à l’ombre » à toute comparaison de profondeurs, et les réductions des images ETC2 s’y perdent toutes. Le quad y roulait dans l’ombre, entre des arbres nus.
  `compare` (`quad-decor.js`) et `essayerSerre` (`quad-nature.js`) essaient donc la carte graphique, et le jeu se passe de ce qu’elle ne sait pas faire. `test_quad_image.js vieille` joue un terrain sur cette puce imitée. Regarder les photos des essais, pas seulement leur verdict : c’est elles qui l’ont dit.
- Une face cachée juste derrière une autre et vue en rasant perce en pointillé : l’orienter pour qu’elle tourne le dos à l’œil.
- Seize images au plus par nuanceur sur iPhone : le sol en haute finesse les prend toutes. Un essai le vérifie, le navigateur d’essai ne le dirait pas.
- Jamais `smoothstep(a, b, x)` avec a > b.
- `pages.yml` ne publie l’appli que si les essais du quad passent : un essai fragile, ou qui dépend de la vitesse de la machine, bloquerait toute l’appli de la famille.
- Une mission ne remet jamais la machine plus loin que là où elle est arrivée : un essai qui la déplace pose d’abord `P.M.reprise`.
- Dans une chaîne `'…'`, l’apostrophe est toujours `’`.
