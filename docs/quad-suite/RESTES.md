# Restes à faire, par atelier (tenu par le chef d’orchestre ; tiré des comptes rendus au 24 décembre, 7 h)

Avant de corriger une ligne : vérifie qu’elle est encore vraie, d’autres ateliers ont pu passer. Raye en le disant dans ton compte rendu, pas ici.

## Retouches préparées
- Posées le 24 à 7 h 21 dans quad-decor.js et quad-sol.js : pistes à la couleur du pays, cailloux et lames en volume, fond de l’eau, lapiaz debout (`quad-decor-pistes`, `quad-decor-volume`, `quad-decor-sous-l-eau`, `quad-sol-semis`).
  Ne plus les appliquer. `quad-nature-rebond.patch` est lui aussi déjà dans quad-nature.js.
- Le sol fin est fini (rapport finesse-sol.md) : 177 contrôles. Qui demande une hauteur sur un pont doit passer `y` : `quad-missions.js` et `quad-decor.js` ont encore des appels sans `y`.

## Décor, effets, ponts (quad-decor.js, quad-effets.js, quad-ponts.js)
- FAIT le 24 à 7 h 31 : les bornes de `smoothstep` remises dans l’ordre dans quad-effets.js et quad-ponts.js (17 endroits). Ne pas en réécrire à l’envers : c’est indéfini en GLSL.
- FAIT le 24 à 7 h 30 : la courbe de couleur du quad (`TON`, `tons()` dans quad-decor.js). Les ombres ne sont plus noires, de jour comme de nuit ; la courbe des autres jeux ne change pas. Tout ce qui se règle à l’œil
  (exposition, `regard()`, teintes sombres) se juge maintenant avec elle : ne pas éclaircir une seconde fois.
- Accès du pont Nucéra dessinés en gravier : ils sont goudronnés. Ovale sombre au gué (−2184 ; −18166).
- Trois programmes se compilent encore à la première nuit avec les phares, deux à la première pluie : les préparer sous le rideau.
- FAIT le 24 à 8 h 25 : exposition de midi (l’œil se ferme d’un quart quand le soleil est haut et direct) ; jugée sur l’Estérel à 13 h.
- Mémoire : 58 Mo de textures du décor + 66 du monde commun + 13 de la nature (39 avant le 24, 6 h 40 ; 28 si le téléphone refuse la compression ETC2) + 24 des machines = 161 pour 160 permis, sans la haute finesse.
  Le levier : `monde.js` sait maintenant charger de petites tuiles au-delà de 5 km (`limites`, `pays` : voir CONSIGNES.md).
- Arbres lointains, au-delà de 560 à 670 m : des boules vertes trop vives. Les désaturer, ou reprendre les portraits de `quad-nature.js`.
- Sous les bois à 17 h (Estérel : /home/user/atelier/nature/affichage/captures/i-n1.jpg) : à revoir avec la nouvelle courbe ; seulement si c’est encore trop sombre, essayer dans `regard()` l’exposant 0,26 → 0,32.
- Les obstacles (planches, barrières) se posent avant `quadDecor.creer`, sinon leur bois n’a pas de photo ; pour ceux posés plus tard, `D.ombresFixes()`.

## Sol (quad-sol.js)
- Trottoirs du pont Nucéra : à vérifier, « finesse : sol » dit les avoir ajoutés. Un seul brouillon partagé par toutes les fenêtres fines. Vers les lignes 753 et 829, un sentier
  se reconnaît à sa largeur au lieu de `meta.pistes[k].classe`.
- Une piste de galets sans sa trace de roues à (−2222 ; −18177).
- **Barnabé est trop nu** : 26 % de couvert contre 49 % sur la photo ; il manque surtout sur l’« herbe » (3 à 22 % contre 15 à 84 %). Estéron 60 contre 70, Estérel 74 contre 69. Conseils de l’atelier de la nature
  (lignes de la version de 5 h 44) : 2339 et 2361, densité de l’herbe multipliée par un bruit de 4 à 10 m (1,8 dans les taches, 0,15 entre), 3 à 5 petites plantes autour d’une plante sur cinq, le double entre 0,5 et
  1,5 m des pistes ; 2336, à découvert : Estéron `[11,11,9,12,10]`, Barnabé `[11,11,9,12,11,9]` ; `RIVE` : 55 % d’essence 7 et 25 % d’herbes hautes, en traînées dans le sens du courant ; 2337 : roseaux de 2,6 à 3,5 m.

## Partie (quad-jeu.js ; les sources découpées sont dans /home/user/atelier/jeu/src/, assemblées par outils/assembler.sh)
- Attendre `D.preparer` jusqu’à 6 s (2,5 aujourd’hui) dans `sauter()`. Rideau bloquant : jusqu’à 3,6 s.
- FAIT : caméra du pilote pour les quads, `K.oeil` = `[0.02, 0.05, 0.56, 80, 0.10]`. Reste : caméra à 35 cm au moins, mieux 60, au-dessus de `D.effets.surfaceEau`.
- Rivaux dessinés avec le modèle lointain même tout près (vers la ligne 1182). Pièces communes de la version 66 (voir CONSIGNES.md) : le « tout droit » gardé après une pause, le clavier et la manette sont faits ; reste `messages.js`.
- 2 à 5 Mo d’objets créés pour 600 images. Se pencher par l’inclinaison du téléphone : en réaliste seulement. Pas de vue de dessus. Treuil : 15 m. Manette et `-hd.bin` jamais essayés.
- FAIT le 24 à 7 h 48 : l’image des missions était étirée 2,16 fois en largeur (`setViewOffset(1, 1, …)` met les proportions à 1). Toutes les captures de missions d’avant cette heure sont fausses en largeur, et leurs
  comptes de triangles sont trop bas (le champ était deux fois plus étroit) : les refaire.
- Champ de vision : essayé 48° avec un peu plus de recul ; la machine grandit de 15 % mais l’horizon sort de l’image. DÉCISION du chef d’orchestre : on garde 58 à 70° et le recul actuel.
- Pilote debout : le guidon passe sous le bloc des chiffres. Baisser le regard de `0,2 × v.pilote.debout` radian (essai : /home/user/atelier/modeles/captures2/j7.jpg sans, j8.jpg avec, deux images encore étirées).
- Une machine créée en cours de partie n’a pas d’ombre au sol pendant 2 s au plus, sauf appel à `D.preparer`.
- « À quatre roues », machine arrêtée à x −13678, z −10410, qui ne repart pas : ce n’est pas une panne. C’est de l’herbe (nature 7), 27° en moyenne et 31° sur une marche ; arrêté, le Sanglier en 4RM monte 26°
  d’herbe sèche en « assisté » (5 à 8 m en 8 s), pas 30° ; 18° sur l’herbe mouillée. En « réaliste », gaz à fond, il patine sur place dès 22° : à demi-gaz il passe. À juger comme un joueur : le dit-on assez bien
  (reculer, prendre de l’élan, doser les gaz) ? Mesures : node /tmp/claude-0/s/863124522819/scratchpad/pente/tenue.js [mu muG]
- FAIT le 24 à 8 h 20 : réglage « Compteur d’images » (`compteur` dans REGLAGES de quad.js ; place dans 02-styles.js : sous le cartouche, à gauche).

## Conduite (quad-physique.js ; les vraies sources sont dans /home/user/atelier/physique/parties/p1..p10.js, les essais dans essais_quad/t1..t9.js, assemblés par assemble.sh)
- FAIT le 24 à 8 h 05 : point de contact du casque (parties/p6.js) ; 203 contrôles sur 203.
- « Pousser » dans la boue de Barnabé (2208 ; 400) : l’atelier de la partie disait non, la dernière version de la conduite dit 17 s. À revoir dans la partie.
- À régler en premier sur un vrai téléphone : la douceur du guidon.

## Missions (quad-missions.js, tests/outils/pilote-quad.js) — finies le 24 à 7 h 39 (rapport jeu-missions-et-conducteur.md), 27 missions gagnées par le conducteur simulé
- Après chaque changement du sol, de la conduite ou des roches : `node tests/outils/pilote-quad.js recaler -p2` (4 min). Essai complet : `node tests/test_quad_missions.js tout 2`.
- À voir avec un vrai joueur : trial-5 (portes serrées), rivaux peut-être trop faciles (à 330 m de l’arrivée quand le conducteur finit), aide « réaliste » (deux chutes sur la spéciale du plateau, jamais rejouée).
- Bosses de la spéciale : un coin de terre brune, propre mais nu (image /home/user/atelier/missions/vues/bosses-jeu.jpg).
- La vase garde 42 cm d’épaisseur jusqu’à son bord (quad-sol.js) : l’amincir sur le dernier mètre, puis recaler « treuil ».

## Machines et pilote (quad-modeles.js fini le 24 à 7 h 48 : rapport affichage-reprise.md, à lire en entier avant d’y toucher)
- Grillon, Sauterelle et Tarasque sont en fabrication (ateliers Blender), avec la même interface. En attendant, `quad-charge.js` (`carrosseries`) et `quad-modeles.js` (`creer`) leur prêtent la carrosserie du Sanglier : le repli
  s’efface tout seul dès que `data/quad/vehicules/<id>.bin` est dans quad.json. Vérifier alors les treize missions concernées à l’écran.
- quad-jeu.js crée les rivaux avec `loin: a.role === 'rival'` : l’affichage sait maintenant donner de vraies roues aux deux plus grands à l’écran (4 appels, 16 600 triangles de près) ; revoir ce réglage.
- Haute finesse (…-hd.bin) dès que le téléphone lit l’ASTC : 14,1 Mo de mémoire ; images serrées par la carte graphique : 13,3 ; sans ni l’une ni l’autre : 28,7. Vérifier que `serrer` ou `hd` est bien demandé.
- Reste à faire dans le paquet Sanglier : jonction console-capot en dents de scie (/home/user/atelier/modeles/captures2/finz2.jpg), pointe en bas du garde-boue avant (finz.jpg), halos des rivets, lames de calandre ;
  pilote : bout du pouce des gants anguleux, sous les yeux du joueur (h3z.jpg). Crampons déchirés sur une arête vive ; roue dessinée à 5 cm de côté aux grands débattements.
- Machine couchée au bord du cadre : le modèle de loin s’affichait de tout près (image /home/user/atelier/modeles/captures/w6.jpg) : vérifier si c’est encore vrai.
- `meta.ecran` : l’écran du guidon montre la vitesse et la gamme ; vérifier les roues motrices.
- Sur un pont, une machine n’a sans doute pas d’ombre de contact (`js/sim/monde.js:1259`, d’après le code seulement).

## Nature (quad-nature.js) — finie le 24 à 6 h 42, 4 à 9 appels, 9 000 à 92 600 triangles, 12 à 14 Mo
- Encore vrai : feuilles et troncs flous à moins de 2 m ; aiguilles des pins qui font un peu « feuilles » en éco ; grand chêne vert à sommet plat vers 20 m ; dessous pâle des feuilles de chêne vert qui scintille à l’ombre.
- Les rivaux proches pourraient coucher l’herbe (`n.pousser`). Ni `plantes-hd.bin` ni `roches-hd.bin` n’existeront : la ligne du § 3.4 qui les annonce peut tomber.

## Trouvé par le chef d’orchestre le 24 à 9 h 20 (photo de près : /home/user/atelier/photos/menu1/affiche.png, bas de l’image)
- **La pierre du lapiaz « coulait » comme du marbre fondu** au ras du sol. RÉGLÉ le 24 à 9 h 55 dans quad-decor.js (`qDev`, l. 579) : l’effet de profondeur des cailloux ne s’applique plus aux regards rasants (sinus de l’angle < 0,16, entier au-delà de 0,42)
  et sa course est bornée (1/0,34 au lieu de 1/0,20). Preuves : /tmp/claude-0/s/863124522819/scratchpad/vue/lames/comparer1.png, comparer2.png, comparer3.png. Ne pas revenir en arrière.
- Essais Node : aucun contrôle ne doit refuser une machine parce qu’elle est lente (ils gardent la mise en ligne de toute l’appli, sur les machines de GitHub). On vise un temps, on écrit « LENT » s’il est dépassé, on ne refuse
  qu’au-delà de plusieurs fois ce temps : voir `lent()` dans tests/test_quad_relief.js. Après chaque envoi : `gh run list --branch claude/jeu-quad`.
- Gué de l’Estéron (photo /home/user/atelier/photos/menu1/esteron-2.png, 1733 ; 879 à 17 h) : les gerbes d’eau derrière les roues se dessinent en griffures blanches plates, comme une écriture. À reprendre en vraies
  gouttes et voiles d’eau (atelier du ciel et des éclaboussures).
- Même photo, au fond à gauche : les pentes du monde commun restent un tapis vert lisse, avec des immeubles posés dessus (atelier du ciel : villages lointains, versants).
- Belles vues à garder pour juger avant et après : /home/user/atelier/photos/menu1/esteron.png (2450 ; 1842), sanglier.png (787,5 ; 1566,5), commandes dans /home/user/atelier/photos/vues-menu.json (photo.js : l’appareil se pose où l’on veut).
- **Versants lisses au-delà de 2,6 km (ciel, ou à défaut l’atelier « photo et sol »)** : le nuanceur du sol commun (js/sim/monde.js, `graine`, `pres = 1.0 - smoothstep( 900.0, 2600.0, dist )`) arrête le grain des bois à 2,6 km : vu du sol,
  tout le haut de l’image devient un tapis vert (photo /home/user/atelier/photos/menu1/esteron.png, montagnes au fond). Sans toucher à monde.js, dans la scène du quad seulement : retoucher cette matière avant sa première compilation
  (comme quad-decor.js le fait pour les arbres lointains) et porter ce fondu à environ 2 500 → 7 500 m, le grain de 57 m (g1) restant, lui, limité au près ; ajouter la lumière d’un seul côté (`re`) au même titre. Un versant boisé à 4 km doit
  montrer ses bosses de cimes, ses ravins plus sombres et ses pierriers clairs. Coût : aucune lecture de plus en deçà de 2,6 km, une ou deux au-delà. Juger sur esteron 2450 ; 1842 à 17 h et barnabe 787,5 ; 1566,5 à 8 h 30, regard vers la vallée.
- Détail (image) : sur le lapiaz, vue de très près, une couture droite coupe la pierre là où la pente casse net (/tmp/claude-0/s/863124522819/scratchpad/vue/lames/couture.png, à mi-hauteur) : la matière passe d’un coup de la pose à plat à la pose
  contre le mur, parce que la normale saute d’une facette à l’autre et que le fondu (`kb`, |pl| < 0,055) n’a pas la place de se faire. Élargir le fondu (|pl| < 0,12) ou le calculer sur une normale adoucie. Invisible dans la vue de jeu : à faire en dernier.
- **Budget dépassé en qualité haute** (cahier : 350 000 triangles par image, ombres comprises) : 356 800 triangles et 66 appels sur le lapiaz (barnabe 787,5 ; 1566,5 ; cap 240, vue de poursuite, 8 h 30) et 352 600 à l’Estéron (2446 ; 1852, 17 h).
  Mesuré par renderer.info sur la version 79cac0a, avec une seule machine : à plusieurs (six machines) ce sera pire. Prévoir une marge de 15 % en haute avec une machine, et vérifier les lieux chargés avec quatre machines.

## Vu par le chef d’orchestre sur les images du ciel (24 à 10 h, /home/user/atelier/ciel/captures/finale/) — pour la critique et la reprise du ciel, et pour l’image
- **esteron-184-coucher.jpg** : une tache orange et olive au milieu du versant, sous le soleil couché : la brume dorée se peint DEVANT la colline, bien plus saturée que le ciel juste au-dessus d’elle (crème rosé). Dans la direction du soleil, la brume d’un
  versant doit prendre la couleur du ciel à l’horizon au même azimut, jamais une teinte plus vive que lui, et s’éteindre quand la crête cache le soleil.
- **esteron-22h-lune.jpg** : (a) le nuage a un liseré blanc régulier tout autour, comme une icône : un nuage au clair de lune n’a de bord d’argent que du côté de la lune, large et doux, et son ventre reste gris sombre ; (b) l’eau (turquoise) et le grand versant
  (vert franc) gardent des couleurs de plein jour à côté d’un sol déjà gris : à la lune, tout perd sa couleur de la même façon ; (c) les arbres du monde commun sont des points noirs sur un versant plus clair qu’eux.
- **esteron-12h-beau.jpg** : le ciel, les cirrus et le village perché sont très beaux. Ce qui trahit encore : **la piste est un ruban** : deux bords parfaitement droits et parallèles, une matière égale d’un bord à l’autre. Une piste a deux bandes de roulement
  plus claires et tassées, un dos au milieu avec du gravier plus gros et de l’herbe rase par places, des bords mordus (± 30 cm, à grande et petite échelle), des touffes qui débordent, des nids-de-poule (atelier de l’image : quad-decor.js, distance à l’axe `P.d`, `P.e`).
  Les façades du village et des maisons virent au rouge sombre : ocre, rose pâle, blanc cassé, tuiles moins saturées.
- **esteron-14h-orage.jpg** : très juste. Le sol mouillé pourrait briller davantage dans les creux de la piste (flaques et reflet du ciel).

## Ensemble (salon) — mesuré par le chef d’orchestre le 24 à 10 h 05
- **js/games/quad.js est chargé au démarrage de toute l’appli, même par qui ne joue jamais au quad** : 216 Ko avant le salon, 267 Ko avec (90 Ko compressés), contre 149 Ko pour l’avion et 200 Ko pour les voitures. Le cahier du propriétaire le veut « léger ».
  À la reprise du salon : sortir tout ce qui ne sert qu’à « Rouler ensemble » (salon, arrivée, code, invitation, terrasse et pilotes dessinés, branchement de `E`) dans un fichier chargé en ouvrant « À plusieurs », avec js/sim/quad-ensemble.js
  (`js/sim/quad-salon.js` → `GG.sim.quadSalon`, déclaré dans LEGERS et ASSETS comme les autres ; il reçoit du menu ce dont il a besoin par un petit objet). quad.js revient sous 220 Ko. Même traitement pour css/games/quad.css si c’est simple (77 Ko, autant que les autres : pas une urgence).
  Le lien d’invitation doit continuer de marcher quand ces fichiers ne sont pas encore là : la page « on rejoint… » les attend, avec un message si le réseau manque.

## Vu par le chef d’orchestre sur les photos de 10 h 18 (/home/user/atelier/photos/menu2/, version 79cac0a, qualité haute, 1 600 × 900)
- **BUDGET (image, décisif)** : en haute, 399 900 triangles et 81 appels à l’Estérel (1750 ; 1456, cap 38, caméra derrière à 8 m, vers la mer), 366 900 (717 ; 169, cap 193), 324 100 (505 ; 766) ; Barnabé 298 000. Limite du cahier : 350 000, ombres comprises, avec TOUTES les machines.
  Trouver qui les dépense (relief commun, relief du quad, ombres, nature) et tenir 300 000 avec une seule machine, partout. Une borne automatique vaut mieux qu’un réglage par endroit.
- **PINS (nature)** : à mi-distance (20 à 80 m), les pins maritimes de l’Estérel ont l’air de jeunes peupliers : colonne feuillue de haut en bas, vert citron, découpée en larges feuilles plates (planche /home/user/atelier/photos/menu2/feuilles.png, bas ; feuilles2.png, haut).
  Un pin maritime : tronc nu sur la moitié ou les deux tiers, gris-mauve à orangé, cime irrégulière et claire, aiguilles en pinceaux sombres, vert bleuté à olive. **Confié à un atelier à part (flux/quad-nature-2.js) : les autres ateliers ne touchent pas à js/sim/quad-nature.js ni à outils/quad/plantes.py.**
- Arbousiers : feuilles trop grandes à mi-distance (feuilles.png, haut). Même atelier.
- Très réussi, à ne pas perdre : le sous-bois de Barnabé (feuilles3.png, bas), la piste rouge au-dessus de la mer (esterel-cadiere.png), la poussière derrière les roues.

## RELECTURE « VRAI IPHONE » (24 décembre, 10 h) — à traiter par CHAQUE atelier pour ses propres fichiers, avant tout embellissement
Quatre relecteurs ont lu tout le jeu en pensant à Safari et aux puces d’Apple ; quatre autres ont vérifié chaque trouvaille. Résultat, rangé par gravité, avec remède : `/home/user/atelier/jeu/revue-iphone/puce.md`, `memoire.md`, `mains.md`, `duree.md`
(les fichiers arrivent l’un après l’autre ; s’il en manque un, regarde de nouveau avant de rendre ton travail). Traite tout ce qui est « bloquant » ou « gênant » dans tes fichiers, et le « mineur » quand c’est une ligne sûre. Écris dans ton compte rendu : clé, fait ou non, pourquoi.
Qui fait quoi : `quad-jeu.js`, `quad-missions.js` → atelier « partie » · `quad-decor.js`, `quad-effets.js`, `quad-ponts.js`, `quad-modeles.js` → atelier « image » · `quad-ciel.js` → atelier du ciel · `quad-nature.js` → atelier de la nature (quad-nature-2) ·
`quad-sons.js`, `quad-carte.js` → atelier « sons et carte » · `js/games/quad.js`, `quad-charge.js`, `charge.js`, `sw.js`, `outils/quad/table.py` → atelier « finesse : téléchargement » · `quad-ensemble.js` et le salon → atelier « ensemble ».
Les pièces communes (`ecran.js`, `commandes.js`, `inclinaison.js`, `sons.js`…) ne se modifient pas : contournement dans nos fichiers quand il est proposé, et le défaut est signalé à la session qui publie.

## LEÇON DU VRAI IPHONE (24 décembre, 11 h 50) — version 67 de l’appli : Corniche (les voitures) faisait tomber la page sur iPhone
Trouvé par la session qui publie, sur un vrai téléphone. Safari dessine avec Metal, qui prend les valeurs `flat` d’un triangle à son premier sommet ; WebGL les veut au dernier. Safari réécrit donc les indices de chaque dessin
dont le programme a une valeur `flat`, en réservant la place du dessin PLUS tout ce qui le précède dans son tampon : jusqu’à 1 357 Mo par image pour une grande réserve dessinée par morceaux. Règles (docs/JEUX-3D.md § 4.4, dans main ; fusion en cours) :
1. jamais de `flat varying` dans un programme dessiné par morceaux (`_multiDrawStarts`, `BatchedMesh`, `groups` ou `drawRange` loin dans un grand tampon) : une `varying` ordinaire, arrondie dans le nuanceur de fragments ; pas d’entier au-dessus de 255 ;
2. ailleurs, une valeur `flat` est la même aux trois sommets du triangle ; `ecran.js` (version 67) demande lui-même la convention du premier sommet : la ligne `sommet-porteur` de puce.md § 1 devient inutile (ne pas l’ajouter si `ecran.js` a `premierSommet`) ;
3. ne pas écrire (`bufferSubData`, `updateRanges`) dans un GRAND tampon que la carte graphique lit encore : Safari en recopie la totalité à chaque écriture. Petits tampons à part, ou envoi entier ;
4. mesure à passer : `tests/outils/memoire-safari.js` (à poser par `addInitScript` avant la page, puis `window.__safari.clore()`, `.vider()`, `.lis()`) : par image, moins de 20 Mo d’indices réécrits et moins de 8 Mo de copies. Le chef d’orchestre
   mesure le quad et ajoute ce contrôle à `tests/browser/test_quad.js`.
Chez nous, un seul fichier a du `flat` : quad-nature.js (herbe, sans indices, 13 Ko) : sans danger. Personne d’autre n’en ajoute.

## CONTRÔLE COMMUN DE L’IMAGE (24 décembre, 12 h 05)
`tests/browser/test_quad_image.js` (chef d’orchestre) ouvre la vraie partie aux endroits les plus lourds des trois terrains, roule 24 images et vérifie, ombres comprises : 180 appels, 350 000 triangles, moins de 20 Mo d’indices réécrits et 8 Mo de copies par image (Safari), une image qui n’est pas vide, tout rangé en quittant.
`GG_URL=http://localhost:<ton port>/index.html nice node tests/browser/test_quad_image.js [barnabe] [esterel] [esteron] [eco|normale|haute]` : cinq à dix minutes par terrain, un seul terrain à la fois quand la machine est chargée. Il compte **tous** les rendus d’une image (ombres, reflets). Attention : le jeu remet le compteur du moteur à zéro une fois par image (`info.autoReset = false`), chaque passe dit donc le total depuis le début : ne jamais les additionner.
Qui touche à l’image, à la nature, aux machines ou au ciel le lance sur le terrain qu’il a changé avant de rendre son travail. Il n’appartient à personne d’autre : ne le modifie pas, signale ce qui cloche dans ton compte rendu.
Les corrections « vrai iPhone » se pointent avec `node /home/user/atelier/controle/cles-iphone.js`.

## PREMIER PASSAGE DU CONTRÔLE COMMUN (24 décembre, 12 h 46, version be038a7, « normale »)
Mémoire façon Safari : bonne partout (1,9 Mo réécrits au pire, limites 20 et 8). Estéron : 325 114 triangles au pire. **Estérel : 516 184** (ombre de la machine 37 901, ombres proches des arbres refaites tous les 9 m 130 753, image 347 530) : détail dans jeu/pour-l-image.md.
**Bloquant, quad-nature.js (atelier « nature ») : `preparer(x, z)` ne s’arrête jamais si la partie repart avant sa fin.** `sauter()` (quad-jeu.js) n’attend que 2,5 à 6 s ; ensuite, chaque tranche de `preparer` recentre les carreaux sur l’ancien point (`recentrer`, `F[15]`, `F[16]`, `neuf = true`) pendant que `maj()` les recentre sur la caméra. Dès que l’on
s’est éloigné de plus de 60 m, `maj()` croit à chaque image que la caméra a sauté (`charger(1e18, 72)`, `compter(1e18)`, sans limite de temps), et les deux se volent leurs carreaux sans fin : saccades jusqu’à la fin de la sortie. Vu trois fois sur trois sur une machine lente (trois `aller()` de suite, encore en route en quittant) ; sur un iPhone, en économie d’énergie.
Remède : un numéro d’ordre (`preparer` neuf : l’ancien s’arrête) ; `maj()` l’arrête aussi quand la caméra est à plus de 40 m du point préparé ; douze secondes au plus ; et la promesse se règle alors sans erreur (abandon ou jeu quitté), pour que la console reste propre. Essai à écrire : `preparer` lent, on roule 100 m, il doit être arrêté et `stats().attente` revenir à 0.

