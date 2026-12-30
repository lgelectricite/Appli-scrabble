# Les jeux 3D de GGgames — cahier de conception

Deux jeux, un même monde : la **vraie Côte d’Azur** (Cannes, Antibes, Nice, Monaco, Menton et
l’arrière-pays), fabriquée à partir des données ouvertes de l’IGN.

- **Ciel d’Azur** (`avion`) : simulation de vol. Vol libre et missions à trois étoiles.
- **Corniche** (`voiture`) : simulation de conduite, sur le même socle (`docs/JEU-VOITURE.md`).

Objectif : ce qu’un téléphone peut faire de plus réaliste dans un navigateur — une physique juste, un
paysage reconnaissable, une belle lumière — en restant **ludique dès la première minute**.

Règles de code (rappel de `docs/V2-GUIDE.md`) : ES5 (`var`, `function`), aucun module ES, aucune
étape de construction, commentaires en français, apostrophes typographiques « ’ » dans les textes affichés
(jamais d’apostrophe droite dans une chaîne `'…'`), `GG.esc` pour tout texte variable mis dans du HTML,
espaces insécables dans « … » et devant ; : ! ?, rien ne doit planter hors ligne. Créations originales
uniquement : aucun nom, logo ou modèle d’avion/voiture réel ; les lieux, eux, sont réels.

---

## 1. Fichiers

| Fichier | Rôle | Chargé |
|---|---|---|
| `js/games/avion.js` | module du registre : menu, carte des missions, progression, table `MISSIONS` | au démarrage |
| `css/games/avion.css` | menu et HUD | au démarrage |
| `js/sim/charge.js` | chargeur : bibliothèque, scripts, données, progression, cache hors ligne | au démarrage |
| `vendor/three.min.js` | Three.js r159 (MIT), global `THREE` | à la demande |
| `js/sim/outils.js` | décompression des paquets, hasard reproductible, petits calculs | à la demande |
| `js/sim/monde.js` | terrain, mer, ciel, lumière, brume, météo, sol physique | à la demande |
| `js/sim/decor.js` | bâtiments, arbres, aéroports, nuages, lumières de nuit, bateaux, effets | à la demande |
| `js/sim/ecran.js` | plein écran paysage, rendu, boucle, qualité adaptative | à la demande |
| `js/sim/commandes.js` | manche tactile, gaz, boutons, inclinaison, clavier, manette | à la demande |
| `js/sim/messages.js` | messages courts : une seule ligne, jamais empilée ni répétée (§ 8) | à la demande |
| `js/sim/sons.js` | moteurs, vent, roulement, alarmes (Web Audio) : tout est calculé, sauf les moteurs et les clignotants des voitures, enregistrés | à la demande |
| `js/sim/avion-vol.js` | modèle de vol (pur calcul, testé dans Node) | à la demande |
| `js/sim/avion-modeles.js` | avions et cockpits en 3D, instruments | à la demande |
| `js/sim/avion-jeu.js` | partie en cours : caméras, HUD, missions, notation | à la demande |
| `data/cote-azur/*` | décor fabriqué par `outils/cote-azur/` | à la demande |

Tous les fichiers `js/sim/*.js` sont des IIFE qui complètent `GG.sim` (créé s’il n’existe pas) et
exportent aussi par `module.exports` quand `module` existe ; ils ne touchent ni au DOM ni à `THREE` au
chargement (seulement dans leurs fonctions).

## 2. Repère et unités

Mètres, secondes, radians à l’intérieur ; degrés dans les données et l’affichage.
`x` vers l’**est**, `y` vers le haut (altitude en m, mer = 0), `z` vers le **sud**. Origine au centre de la
zone (Lambert 93 : est 1 038 672, nord 6 293 480). Zone détaillée : x de −28 672 à 28 672, z de −20 480 à
20 480. Cap 0 = nord = −z, 90 = est = +x. Avion : nez vers −z, aile droite vers +x, haut vers +y
(repère Three.js). Quaternions `{x,y,z,w}` corps → monde.

Repères utiles (x, z en m) : aéroport de Nice (800, 0) ; seuil 04R (326, 1379) ; seuil 22L (2302, −825) ;
Promenade des Anglais (3500, −3800) ; vieux Nice et château (6100, −3800) ; cap Ferrat (9800, −2300) ;
Èze village (11700, −6900) ; Monaco (17300, −8600) ; Menton (25000, −15000) ; cap d’Antibes (−4200, 12200) ;
fort Carré d’Antibes (−5200, 7700) ; île Sainte-Marguerite (−11000, 16100) ; île Saint-Honorat (−11200, 17600) ;
Cannes, la Croisette (−13300, 13700) ; aéroport de Cannes (−19400, 13300) ; Estérel (−27000, 18500) ; altisurface de
montagne « Cipières » (−27700, −12000, altitude 1 111 à 1 139 m, en pente). Vérifier sur les données.

## 3. Données `data/cote-azur/`

`monde.json` : `{zone, tuile:8192, colonnes:7, rangees:5, margeTuile, solMer, tuiles:['c_r'…], aero, loin,
pistes, fichiers:{chemin: octets}}`. Rangée 0 = nord, colonne 0 = ouest. Une tuile absente de `tuiles` est
de la mer. Piste : `{id, aero, noms:['04R','22L'], a:{x,y,z}, b:{x,y,z}, largeur, longueur, cap, surface:'dur'|'herbe',
avant:[m,m]}` (`a` = seuil du premier nom, on y atterrit au cap `cap` ; `avant` = bitume avant chaque seuil).

- `sol/c_r.webp` (1024², ≈ 8 m/pixel, obligatoire) et `sol/hd/c_r.webp` (2048², ≈ 4 m/pixel, téléchargé
  ensuite, affiché près de l’avion). Chaque image déborde de 4 pixels sur 2048 de chaque côté
  (`margeTuile` = 4/2048) : l’UV utile va de `m` à `1−m`.
- `aero/nice.webp`, `aero/cannes.webp` (2048²) : 2 et 1,5 m/pixel, emprise dans `monde.aero`.
- `relief.bin` (`y` : u16, 1793 × 1281, pas 32 m, unité 0,25 m), première ligne au nord. Les plates-formes des
  pistes sont déjà nivelées, la mer est à 0.
- `rivage.bin` (`d` : u8, 3584 × 2560, pas 16 m) : distance signée au rivage, 2 m par cran, 128 = rivage,
  < 128 = eau (à filtrer en bilinéaire : le trait de côte est net bien au-delà du pas de la grille).
- `vegetation.bin` (`v` : u8, 1792 × 1280, pas 32 m) : `v & 63` = couverture 0–63, `v >> 6` = type (0 feuillus et
  mixte, 1 conifères, 2 oliviers et vergers, 3 maquis bas).
- `batiments.bin` : 230 000 boîtes rangées par carré de 2 048 m et, dans chaque carré, **du plus gros au
  plus petit** (dessiner les N premières = niveau de détail). Champs décrits dans `meta.doc`. L’altitude du
  pied se lit sur le relief. Couleur du toit prise sur la photo.
- `routes.bin` : grands axes (importance 1 à 4), pour l’éclairage de nuit et la circulation.
- `loin.webp` (2048², 204,8 km de côté) et `loin.bin` (513², pas 400 m, unité 1 m) : l’horizon, des Alpes à la mer.

Lecture : `GG.sim.outils.lirePaquet(ArrayBuffer)`.

## 4. Interfaces

### 4.1 `GG.sim.charge` (js/sim/charge.js)
```
GG.sim.charge.jeu('avion', {progres: function (part 0..1, texte) {}, signal, loin}) → Promise<donnees>
   loin : ce vol d’Europe part loin de la Côte d’Azur, ses photos ne sont pas attendues (s’il y va quand même, image() les demande une par une)
   donnees = { monde: monde.json, relief, rivage, vegetation, batiments, routes, loin   (paquets lus),
               image: function (chemin) → Promise<ImageBitmap | HTMLImageElement> }
GG.sim.charge.poids('avion', {loin}) → Promise<{octets, manquants, postes, vide, hd, hdManquants}>   (pour annoncer le téléchargement ;
   postes : la part des postes de pilotage dans « manquants » ; vide : rien du décor n’est là)
GG.sim.charge.hd({progres, signal, force}) → Promise             (garde les tuiles HD hors ligne)
GG.sim.charge.hdAuto(ms, accord)                                 (les mêmes, une par une et au calme ; sans accord : seulement si connexionLibre())
GG.sim.charge.mo(octets) → '16 Mo'                               (en millions d’octets, comme le téléphone et le forfait les comptent)
GG.sim.charge.pret() → Promise<bool>                             (tout l’obligatoire est déjà en cache ?)
GG.sim.charge.occupe() → bool                                    (un décor se télécharge : l’appli attend qu’il finisse avant de se recharger)
GG.sim.charge.ceder(suite)                                       (entre deux tranches de calcul : rend la main au navigateur sans les 4 ms de setTimeout ;
                                                                  jamais dans une boucle qui ne fait qu’attendre des photos, elle tournerait à vide)
```
Les scripts sont ajoutés une seule fois ; une erreur réseau donne une Promise rejetée avec un message en français.
« Tout garder » (`hd`, et `toutGarder` des autres chargeurs) va chercher des compléments : de quoi jouer est souvent déjà là. S’il perd le réseau, il dit de le
relancer quand il sera revenu (rien ne reprend tout seul), jamais que le décor manque.
Les fichiers 3D (`data/cote-azur/`, `vendor/three.min.js`) vivent dans leur propre cache (`gggames-3d-N`), qui
survit aux mises à jour de l’appli.

**Un fichier rangé abîmé** (vide, coupé, illisible) ne doit ni bloquer un jeu ni se perdre hors ligne. À la lecture, sa taille est comparée à celle de la
table ; si elle ne va pas, on demande au réseau s’il répond vraiment (`charge._repond()` : une page de connexion d’hôtel ne compte pas), et seulement alors
un fichier neuf prend sa place. Sans réseau, celui que l’on a sert tel quel : le jeu a presque toujours un repli. Même règle dans `voiture-charge.js`,
`quad-charge.js` et `europe.js`. Une photo du sol qui arrive mauvaise après quatre essais n’est plus redemandée : le forfait du joueur n’est pas à nous.

**Une nouvelle version pendant qu’on est dans le menu.** L’appli se met à jour en arrière-plan : le menu ouvert est alors l’ancien, et les scripts chargés
au moment de décoller seraient les nouveaux. `charge.js` ne les marie pas : `GG.versionNeuve` le lui dit, et `GG.recharger(id)` (js/app.js) recharge la page,
qui revient au même endroit avec « Nouvelle version installée ». Chaque jeu 3D doit donc offrir `mod.avantRecharge()` (noter où l’on en est dans
`sessionStorage`) et le relire à son premier `render`. Rien ne se recharge en vol, ni sous les doigts d’un joueur parti ouvrir un autre jeu, ni pendant un
téléchargement. Vérifié par `tests/browser/test_maj.js`.

**Aucun téléchargement par surprise.** Le poids est toujours dit avant (« Premier vol », « Nouveaux postes de pilotage », « Encore … », « Le téléphone
a effacé le décor » : `manque()` dans js/games/avion.js). Les photos fines (16 Mo) ne partent d’avance toutes seules que si le téléphone dit être sur une
bonne connexion qui n’est pas celle du forfait ; Safari ne le dit jamais : sur iPhone, une carte les propose après le premier vol, et sans réponse seules
les tuiles survolées arrivent. Si le téléphone refuse d’écrire (`localStorage` plein), la progression vit en mémoire et le menu prévient.

### 4.2 `GG.sim.monde` (js/sim/monde.js)
```
var m = GG.sim.monde.creer({ donnees, renderer, scene, qualite })   → Promise<m>
m.hauteur(x, z)            altitude du sol (0 en mer), exactement la surface dessinée
m.normale(x, z)            → {x,y,z}
m.sol(x, z)                → {y, nx, ny, nz, type:'mer'|'piste'|'herbe'|'terre'|'ville'|'foret', piste: id|null}
m.distRivage(x, z)         mètres, négatif en mer
m.heure(h)                 0–24 : soleil, lumières, couleurs du ciel, nuit ; m.nuit 0..1 ; m.soleil {x,y,z} (direction)
m.meteo({nuages 0..1, base (m), visibilite (m), vent:{de (deg), force (m/s), rafales}, pluie 0..1, houle 0..1})
m.vent(x, y, z, t, sortie) → {x,y,z}  vent + gradient de sol + turbulences + ascendances de relief
m.maj(dt, camera, sujet)   à chaque image ; sujet = {x,y,z} suivi (ombres, tuiles HD, arbres)
m.habiller(materiau)       ajoute la brume commune et l’éclairage à un matériau Three standard
m.uniformes                uniformes partagés (soleil, brume, temps, nuit)
m.obstacle(x, y, z, rayon) → null | {type:'immeuble'|'arbre'|'pylone', haut}
m.pistes, m.zone, m.decor (objet de decor.js), m.stats() → {appels, triangles, textures}
m.charge(nom, octets)      ce que les autres pièces occupent sur la carte graphique ('avion', 'decor', 'poste') : m.stats() compte tout, pas
                           seulement le monde ; à redonner quand cela change, 0 quand on libère
m.vuDuPoste()              à redonner à chaque image vue du siège (cockpit.js le fait) : une seule grande tuile de sol au lieu de deux (8 Mo l’une)
m.enDeux                   absent dans la voiture, et là où la carte graphique ne sait pas écrire ces morceaux (le monde l’essaie à sa création :
                           les photos restent alors d’un bloc, avec la mémoire qu’il leur faut, QUALITES[…].bloc) ; { lire, image(img, anisotropie) → Promise<texture> } : une grande image rangée en deux morceaux, comme les
                           photos du sol (la clarté en pleine taille, la teinte en demi-taille) : 2 octets par point au lieu de 5,3. Le poste y range la sienne
m.detruire()
```
Limites du monde : au-delà de la zone détaillée le relief lointain continue ; le jeu ramène le joueur. Entre les deux, sur 128 à 320 m, l’image montre une bande
cousue de triangles : `m.hauteur` les suit un par un (`hauteurBande`), sans marche au bord. Plus loin, elle redescend l’arbre des triangles que l’image a
gardés (`hauteurPays`, d’après `loin.coupes`, que `relieurLoin` note) : on touche partout ce que l’on voit. Sans image (les essais), la grille de 400 m répond.

### 4.3 `GG.sim.decor` (js/sim/decor.js)
```
var d = GG.sim.decor.creer({ monde, donnees, renderer, scene, qualite })   → Promise<d>
d.maj(dt, camera, sujet) ; d.heure(h) ; d.meteo(o) ; d.obstacle(x,y,z,r) ; d.detruire()
d.fumee({x,y,z,force,couleur}) → {arreter()}      d.feu({x,z,rayon}) → {x,z,rayon,intensite,eteindre(q),arreter()}
d.eclabousse(x, z, force)      d.poussiere(x,y,z,force)     d.explosion(x,y,z)  (stylisée, sans violence)
d.parachute({x,y,z,vx,vy,vz}) → {maj(dt), pos, pose}         d.largageEau({x,y,z,vx,vy,vz,litres}) → {fini, impact}
d.anneau({x,y,z,cap,pente,rayon,etat}) → {etat(s), retirer()}  s : 'prochain' | 'suivant' | 'passe'
d.pylone({x,z,hauteur,couleur}) → {retirer()}  d.bateau({x,z,cap,type}) → {pos, retirer()}  d.radeau({x,z}) → {…, fusee()}
d.balise({x,z,rayon,couleur}) → {retirer()}    colonne lumineuse / cercle au sol visible de loin
```

### 4.4 `GG.sim.ecran` (js/sim/ecran.js)
```
var e = GG.sim.ecran.ouvrir({ titre, surQuitter, surPause }) → e        plein écran #sim-plein par-dessus l’appli
e.el, e.canvas, e.hud (div en repère paysage), e.l, e.h (taille logique, toujours l ≥ h), e.renderer
e.boucle(function (dt, t) {})   dt borné ; e.pause(bool) ; e.enPause ; e.point(evt) → {x,y} dans le repère paysage
e.qualite  'eco' | 'normale' | 'haute' (+ résolution dynamique, ne descend jamais sous une image lisible)
e.capture() → dataURL ; e.fermer(enchaine)      enchaine : on rouvre dans la foulée, on ne quitte pas le plein écran
   aussi dans ouvrir({…}) : peutReprendre() → '' | 'vol' | 'debut', surReprendre()      image perdue en route : le bouton « Reprendre le vol »
                            surPanne(cause)      image perdue ou jeu planté, la carte est là : au jeu de faire taire ses sons
e.repos()      la partie est finie, sa carte est à l’écran : le téléphone a le droit de s’éteindre jusqu’au prochain bouton touché
e.repos(false) le jeu repart sans que cet écran ait été touché (un autre joueur a repris) : l’écran est de nouveau tenu allumé
GG.sim.retour() → true si le bouton retour d’Android a été traité (pause au lieu de quitter)
GG.sim.ecran.tenir(nom, bool)      hors d’une partie : l’écran reste allumé tant qu’une raison au moins le veut ; une partie ouverte décide seule
```
Toujours en paysage : plein écran + `screen.orientation.lock` si possible, sinon le conteneur est tourné de 90° en CSS.
Verrou d’écran allumé (`wakeLock`) pendant la partie seulement : rendu en pause, derrière une carte de panne, sur la carte de fin (`e.repos()`) et
en quittant, jamais demandé deux fois à la fois. Hors d’une partie aussi, le temps d’un téléchargement que l’on attend ou d’un salon : tout passe par
`GG.sim.charge.eclaire(nom, bool)`, qui va chercher `ecran.js` s’il n’est pas là (`tenir(promesse)` et `jeu()` le font d’eux-mêmes ; `tenir(promesse, true)`
pour ce que personne n’attend). Ne jamais appeler `navigator.wakeLock` ailleurs : l’iPhone d’avant iOS 18.4, appli posée sur l’écran d’accueil, l’accorde sans
rien tenir, et c’est `ecran.js` qui a le petit film. Ce film a une piste son : en partant il met en pause la musique du menu (règle de WebKit), que
`GG.sfx.unlock()` relance ; et il ne part que d’un geste : appeler `tenir(promesse)` dans le toucher lui-même, avant toute réponse du réseau.
Essai : `tests/browser/test_veille.js`. Pause automatique quand l’appli passe en arrière-plan, encoches
(`env(safe-area-inset-*)`) respectées, geste de zoom et défilement bloqués dans l’écran de jeu seulement.

**Tailles.** `#sim-plein` porte `petit` (hauteur < 380 : les boutons se serrent), `trapu` (< 520, tous les téléphones couchés : pause et bilan passent
en largeur) et `mince` (largeur < 620) ; `console-ouverte` et `voyant` quand le tableau de commandes est ouvert ou montre son voyant, `panne-dite`
quand le bandeau de panne est là (`--sk-mb` : jusqu’où il va ; il a la hauteur de ses mots, 59 à 86 px), `mot-cote` quand il s’écarte de « Centrer »,
`bas` quand il reste moins de 326 px entre les marges (dans Safari, les iPhone de 812 à 852 points de large). Sur `.av-hud` :
`etroit`, `mini` (selon la largeur), `realiste`, `gaucher`, `penche` (à l’inclinaison), `ils` (les deux échelles de l’ILS sont dessinées : sur un écran
`bas`, la radio prend alors la place du carton d’étape, pas la leur), et `court`, `fin`, `sanspuces`, posées par `range()` quand la
consigne et les pastilles n’ont plus la place : on raccourcit, on serre, puis on retire les pastilles, jamais l’inverse. Sur `.vj-hud` : `etroit`,
`mince` et `bas`, d’après la place entre les encoches (`e.marges`), pas d’après l’écran : sur un iPhone couché, la barre du bas prend 21 points et les
bords 47 à 62. Un essai d’affichage sans ces marges ne dit rien des téléphones récents.

**Pages de menu (et tous les autres jeux).** La hauteur qui sert est `--haut` (css/style.css) : l’écran moins l’encoche et la barre du bas. On cale une
page ou un plateau sur elle, jamais sur `100vh`, sinon la page défile pour rien ou le bas reste caché. L’en-tête commun monte déjà dans la marge de
l’encoche. Une barre collée en bas (`position: sticky; bottom: 0`, dernière de la page) prend `margin-bottom: calc(-20px - env(safe-area-inset-bottom))`
et garde la marge de l’iPhone dans son propre rembourrage : elle reste au bord en fin de page. Ce qui doit défiler dans `#sim-plein` porte
`touch-action: pan-x pan-y` : téléphone verrouillé, l’image est tournée et le doigt part de côté.

**La netteté se juge par comparaison (version 84).** Un iPhone en économie d'énergie, ou qui chauffe, ne donne que 30 images par seconde, quoi que l'on
dessine, et il lui en manque souvent. Jugé sur une seule mesure, il finissait au plus flou et passait une semaine pour trop lent. `Regulateur` (js/sim/ecran.js)
baisse donc pour voir, le temps de deux fenêtres ; si rien n'y gagne, il rend la netteté et vise 33,3 ms ; si cela y gagne, il remonte vérifier une fois avant
d'y croire ; et, fluide, il essaie de temps en temps un peu plus net. Bridé, il essaie aussi, de loin en loin, bien plus léger : la bride levée ne se voit pas
tant que l'image ne tient pas dans un soixantième de seconde. « Trop lent » demande une peine sans relâche : une fenêtre sous 36 ms remet le compte à zéro.
Une douzaine de téléphones simulés le vérifient dans tests/test_inclinaison.js.

**Budget et finesse.** `e.qualite` est le budget (textures, ombres), `e.finesse` la netteté. Un iPhone en « Auto » prend le budget `normale` et la
finesse `haute` : sa puce suit, sa mémoire non. Ce que le téléphone nous apprend se garde (`gg-sim-mesure-2`) : trop lent, un cran de moins pendant sept
jours ; image coupée faute de mémoire, un cran de moins pendant trente jours, même sur « Max » ; rechoisir sa qualité dans le menu efface tout.

**Quand Safari coupe.** Deux cas. L’image seule est perdue (`webglcontextlost`) : le jeu referme tout, rouvre plus léger et remet le joueur où il en
était (`P.emporter()` puis `P.retrouver()`, dans avion-jeu.js). La page entière tombe : un témoin (`gg-sim-temoin-2`), redaté toutes les huit secondes en
vol, reste derrière elle ; au lancement suivant, une page née moins de 25 s après lui veut dire que Safari l’a rechargée. Plus tard, c’est peut-être le
joueur qui a balayé l’appli : il en faut alors deux de suite pour alléger. (« -2 » : ce qui avait été retenu avant la version 67 ne compte plus, voir
juste dessous.)

**Le piège des dessins par morceaux sur iPhone (version 66 de Corniche, la page tombait).** Safari dessine avec Metal, qui prend les valeurs `flat` d’un
triangle à son premier sommet ; WebGL les veut au dernier. Il réécrit donc les indices de **chaque** dessin dont le programme a une variable `flat`, dans
un tampon qui va du début des indices jusqu’à la fin du morceau. Avec une grande réserve dessinée en centaines de morceaux (`_multiDrawStarts`,
`BatchedMesh`), cela faisait jusqu’à 1 357 Mo réservés par image. Quatre règles, pour tous les jeux 3D :
1. **jamais de `flat varying` dans un programme dessiné par morceaux** : une `varying` ordinaire, arrondie dans le nuanceur de fragments
   (`#define vF floor( vFl + 0.5 )`) ; `tests/test_syntaxe.js` refuse le reste. Une puce qui interpole en simple précision se trompe de trois millièmes
   sur un long mur vu au ras de l’œil : pas d’entier au-dessus de 255, un plus grand part en morceaux (`ENVOI`, `RECU` dans voiture-rue.js) ;
2. ailleurs, une valeur `flat` est **la même aux trois sommets du triangle** : `ecran.js` demande à Safari la convention du premier sommet
   (`WEBGL_provoking_vertex`), ce qui supprime la réécriture ;
3. on n’écrit pas dans un grand tampon que la carte graphique lit encore (`bufferSubData` : Safari en copie la totalité) : `matieres.reserve` attend la
   fin des dessins, une fois par image au plus. Cette attente peut coûter une image : ce qui change à chaque image (le train) a ses petits tampons à lui
   (`vive: true`), sans attente, et rien ne s’écrit pour ce qui est hors champ ;
4. chaque jeu 3D passe la mesure de `tests/outils/memoire-safari.js` dans sa suite de navigateur : par image, moins de 20 Mo d’indices réécrits et de
   8 Mo de copies.

**Le piège de la netteté dans une branche (en préparant la version 84, la mer clignotait au ras des côtes).** `texture2D` choisit sa finesse en comparant les coordonnées
des quatre points d’un même carré. Sous un `if` qui n’est vrai que pour certains d’entre eux (`if ( eau > 0.0 ) … mer( … )`), la carte graphique n’exécute pas la
branche des autres : leurs coordonnées sont ce qu’un dessin précédent a laissé là, et la couleur change d’une image à l’autre. Sous un tel `if`, on mesure donc
l’avancée **avant** la branche (`dFdx`, `dFdy`) et l’on lit avec `textureGrad` (la mer : `vagues`, `grains` ; le sol d’Europe : `gx`, `gy`), ou l’on donne la finesse
(`textureLod`) ; jamais `texture2D`, sauf si ce qu’on y lit ne pèse rien au bord. Cela ne se voit ni partout ni pareil : rien avec Chrome 158 ; avec le Chrome 161 des
machines de GitHub, seulement quand les coordonnées sont choisies (`a ? b : c`) ; sur une puce d’Apple, dès qu’il y a une branche. `constante` dans
`tests/browser/test_avion_croisiere.js` (et, sur Mac, `tests/safari/avion_croisiere.js`), et les « arbres lointains » de `test_quad_image.js`, redessinent la même image et
n’acceptent aucun point d’écart.

### 4.5 `GG.sim.commandes` (js/sim/commandes.js)
```
var c = GG.sim.commandes.creer({ ecran, type:'avion'|'voiture', reglages, boutons:[{id, icone, texte, bascule, maintien}] }) → c
c.lire(dt) → avion : {tangage, roulis, lacet (−1..1), gaz 0..1, freins 0..1, actions:[ids…]}   (tangage > 0 = nez vers le haut)
c.regler({inclinaison, inverse, sensibilite, gaucher}) ; c.etat(id, bool|texte) ; c.visible(bool) ; c.gaz(v) ; c.detruire()
```
Avion : manche tactile à gauche (apparaît sous le pouce), manette des gaz verticale à droite, boutons ronds. Par défaut
« tirer vers soi (vers le bas) = monter », réglage pour inverser. Clavier : flèches/ZQSD, Page haut/bas pour les gaz, V volets,
G train, C caméra, B freins, Espace action, Échap pause. Manette de jeu : API Gamepad. Inclinaison du téléphone en option
(permission demandée sur iOS au moment du réglage).

### 4.6 `GG.sim.sons` (js/sim/sons.js)
```
var s = GG.sim.sons.creer() → s     (branché sur les réglages Sons / volume de l’appli, muet si coupé)
s.moteur(type:'piston'|'turboprop'|'jet'|'auto4'|'auto6'|'electrique'[, { vrais: id }]) ; s.maj({regime, charge, vitesse, interieur, volets, train, sol, pluie, decrochage…})
s.jouer('train'|'volets'|'touche'|'crissement'|'alarme'|'decrochage'|'largage'|'eau'|'anneau'|'radio'|'choc'|'reussite'…)
s.demarrer({ volume, delai, interieur, court }) → secondes avant que le moteur prenne (0 : une électrique, qui n’a qu’un contacteur)
s.vrais() → l’identifiant de la voiture dont on entend les enregistrements, ou '' ; s.pause(bool) ; s.detruire()
GG.sim.sons.vrais(id, paquet) → bool     range les enregistrements d’une voiture, ou 'circulation' ; vrais(id) : sont-ils là ? ; vrais(id, null) : les oublier
GG.sim.sons.preparer(type, sec, { vrais, attendu }) → Promise     calcule d’avance ce que les enregistrements ne remplacent pas ; attendu : on ne sait pas encore s’ils seront là
GG.sim.sons.rendre(scenario, secondes) → Promise<AudioBuffer>     hors ligne, pour mesurer
```
Les avions sont entièrement calculés. Les voitures de « Corniche » jouent de vrais enregistrements (`docs/JEU-VOITURE.md`, § 8.6) ; paquet absent,
abîmé ou refusé par le téléphone : le moteur calculé prend sa place, sans erreur ni silence. `maj()` ne crée ni nœud ni objet en régime établi.
**iPhone en silencieux** : Web Audio seul s’y tait. D’ordinaire un lecteur `<audio>` qui a déjà joué suffit (`js/sfx.js`), mais un appel reçu l’efface :
`creer()` met donc `navigator.audioSession.type` sur `playback` quand le son naît, et sur `auto` quand le dernier est détruit ou que l’on coupe nos sons.
Tests : `tests/test_sim_sons.js` (Node, un Web Audio de papier : `tests/outils/faux-audio.js`) et `tests/browser/test_sim_sons.js` (le vrai).

### 4.7 `GG.sim.vol` (js/sim/avion-vol.js) — pur calcul
```
GG.sim.vol.AVIONS[id] = { nom, type, masse, envergure, surface, … , vitesses:{vs0, vs1, vr, vref, vne, croisiere} (m/s) , … }
var a = GG.sim.vol.creer(id, {x,y,z,cap,vitesse,pente,auSol,moteur:true,gaz,volets,train, assistance:'assiste'|'realiste', graine})
GG.sim.vol.pas(a, commandes, milieu, dt)      sous-pas internes fixes (120 Hz), stable de 5 à 120 images/s
   commandes = {tangage, roulis, lacet, gaz, freins, volets (0..1), train (bool), aerofreins (0..1), inverseurs, pieds, direct (voir § 6)}
   milieu = { sol(x,z) → comme monde.sol, vent(x,y,z,t,sortie) }
```
État lisible `a` : `x,y,z`, `q`, `v:{x,y,z}`, `w:{x,y,z}` (rad/s, repère corps), `vi` (vitesse indiquée m/s), `vv` (vraie), `vz`,
`cap, tangage, roulis` (deg), `alpha, beta` (deg), `g`, `altitude`, `hauteur` (au-dessus du sol), `regime` 0..1, `tours`,
`volets, train` (position réelle 0..1, mouvement progressif), `decrochage` 0..1, `auSol`, `roues:[{contact, tasse, x,y,z}]`, `gouvernes:{aileron,
profondeur, direction}`, `carburant`, `eau` (kg, bombardier), `flotte` (sur l’eau), `casse` (null ou cause en français), `evenements` (file vidée
par le jeu : `{t:'touche', vz, piste, roulis}`, `{t:'decolle'}`, `{t:'casse', cause}` (avec `vz` et `tient`, m/s, quand c’est le train qui cède au toucher), `{t:'racle', ou}` (`aile`, `nacelle` ou `queue` a frotté la piste, sans casser), `{t:'decroche'}`, `{t:'ecope'}`…).
Aussi : `GG.sim.vol.trimer(id, {altitude, vitesse, pente})` → état équilibré (départs en vol sans à-coup) ; `GG.sim.vol.arrondi(a, booléen)` → `a`, l’aide à
l’atterrissage du « réaliste » (coupée dans le moteur, mise par le jeu ; § 6) ; `GG.sim.vol.incassable(a, booléen)` → `a`. `replacer` garde les deux.

### 4.8 `GG.sim.modeles` (js/sim/avion-modeles.js)
```
var v = GG.sim.modeles.creer(id, { THREE, monde, qualite }) → { groupe, cockpit, maj(etat, dt), camera:{pilote:{x,y,z}, poursuite:{recul, haut}, aile:{…}},
        lumieres(bool), livree(n), fumeeVoltige(bool), detruire() }
```
Modèle extérieur : gouvernes, hélice (disque flou), train qui rentre, amortisseurs, volets, feux, ombre. Cockpit : tableau de bord
complet avec instruments **qui marchent** (vitesse, horizon, altitude, vario, cap, régime, volets, ILS), casquette, montants, manche animé.
Rentré, le train d’un avion de ligne ne se voit plus, ni dessus ni dessous, volets rentrés ou aux crans de décollage. Une jambe en panne (`effets.train.jambes`) est dessinée où elle est. L’aile n’a là que trente centimètres d’épaisseur : une pièce raide fixée à une jambe qui se
couche remonte d’un mètre au travers. La contrefiche a donc son propre os (`contrefiche()`), raccourcit et reste accrochée des deux côtés ; la trappe de la jambe, couleur de
l’aile, ferme le logement. Un volet est d’un seul tenant, même là où un bec s’arrête en son milieu. Le bord de l’ombre portée sur la tôle est dosé d’un point de la carte
d’ombres à l’autre (`TENTE`), sinon il avance en dents de scie. Essais : test_avion_modeles.js.

### 4.9 `GG.sim.avionJeu` (js/sim/avion-jeu.js)
```
GG.sim.avionJeu.lancer({ mission (objet de MISSIONS ou {libre:true, avion, depart, heure, meteo, froid?, incassable?}), reglages, donnees, surFin }) 
   surFin({ issue:'gagne'|'perdu'|'quitte', etoiles:[bool,bool,bool], score, temps, realiste, details:[{txt, valeur, ok}] })
```
La vue de derrière reste dans l’axe de l’avion (demande du joueur, 27 décembre) : de côté, elle suit le nez et lui seul, jamais la route, sinon elle se met de
biais dès qu’il y a du vent de travers (de la moitié de la dérive : 4° à 10°) ; de haut en bas, moitié le nez, moitié la trajectoire. Et comme elle suit avec
souplesse, `creerCamera` retient la vitesse à laquelle le cap tourne (`lacet`) pour ne pas rester en retard dans un virage. La « Poursuite » du film suit la même
règle. Une exception, aux deux endroits : quand le nez approche de la verticale (boucle, renversement) ou que l’épave glisse à reculons, il n’a plus de côté qui
vaille ; la part de la route s’efface (dans le film, elle reprend sa place), sans à-coup, sinon l’image sursaute ou se retourne. Un doigt ne la tourne qu’au-delà de
12 points de l’endroit où il s’est posé, et revenu là il l’a remise dans l’axe (`regardLibre` ; les voitures font de même) : un pouce posé pour tenir le téléphone la
laissait de travers. Immobile trois secondes à moins de 11° de l’axe, il tient le téléphone et ne regarde rien : la vue revient. Chaque doigt est jugé pour lui-même, et un
pouce posé n’empêche pas l’autre de regarder ni de toucher une manette du poste. Essais : test_avion_camera.js, test_avion.js.

Par vent de travers, donc, la piste n’est plus au milieu de l’image. Par vent de gauche elle arrive à droite, là où se lit l’échelle de pente de l’ILS : l’échelle passe alors de
l’autre côté, contre ce qui y est affiché, et en revient quand la place est libre (`rangeEchelle`). Essai : test_avion_messages.js, « vent de gauche ».

Une image de plus d’un cinquantième de seconde se coupe en petits pas (`pas`, avion-jeu.js) : le pilote automatique ne corrige qu’une fois par pas, et avec des images
d’un dixième il posait le Zénith deux fois plus dur. À soixante images par seconde, un seul pas ; en temps accéléré, des vingtièmes.

## 5. Les avions (originaux)

| id | Nom | Genre | Repères de vol réalistes |
|---|---|---|---|
| `cigale` | Cigale | monomoteur à hélice, aile haute, 4 places | 1 100 kg, 180 ch, Vs0 48 kt, Vref 65 kt, croisière 120 kt, finesse 9 |
| `mistral` | Mistral | voltige, aile basse, biplace | 800 kg, 300 ch, ±8 g, roulis 360°/s, Vs 58 kt, 180 kt |
| `pelican` | Pélican | bombardier d’eau amphibie, 2 turbopropulseurs | 19 t, 6 000 l d’eau, écope à 80 kt, Vref 85 kt |
| `comete` | Comète | biréacteur moyen-courrier, 150 places | 62 t, Vref 135 kt, montée 3 000 ft/min sans perdre de vitesse (5 000 au mieux au niveau de la mer), inverseurs, aérofreins |

## 6. Aides au pilotage

- **Assisté** (par défaut) : le manche commande une inclinaison (jusqu’à 55°) et une pente ; à plat quand on lâche ; palonnier
  automatique ; protection de décrochage et de vitesse ; volets/train rappelés. Un enfant de 8 ans doit réussir le premier vol.
- **Réaliste** : commandes directes au roulis et au palonnier, compensation simple, effets de couple, décrochage et vrille possibles. Badge « pilote réaliste » sur la mission.
  - *Le tangage* : la main ne braque pas la gouverne, elle **demande des g en l’air, une vitesse de rotation roues au sol**, et l’avion trouve le braquage
    (`loiRealiste`, avion-vol.js ; demande du joueur du 25/12/2026 : « trop réactifs au tangage »). Un vrai manche pèse des dizaines de kilos par g et retient le
    pilote ; un téléphone ne pèse rien : la demi-course, prise pour un braquage, mettait un avion de ligne à près de 3 g et 10°/s. Elle demande maintenant un tiers
    de g et 2°/s ; au bout de la course, la limite de l’avion (2,5 g). Au décollage, elle fait lever le nez comme sur un vrai : 3°/s pour la Comète, 6 pour la Cigale.
    La main a du poids (près d’une seconde pour traverser sa course) et le nez s’arrête où on le laisse. En dessous d’une vitesse propre à chaque avion (`vite`), elle
    demande toujours la même vitesse du nez, donc moins de g : l’avion se sent pareil de l’approche à la croisière.
    Comète et Zénith ont des commandes électriques : main au neutre, l’assiette tient, et l’altitude aussi jusqu’à 40° d’inclinaison ; l’incidence est gardée sous le
    décrochage, sauf au bout de la course ; après le toucher, le nez descend sans tomber. Cigale, Mistral et Pélican ont des câbles : le braquage par g se calcule
    dans leur fiche et l’avion répond avec sa propre vivacité ; décrochage, vrille et voltige sont ceux d’avant. Une gouverne dure (panne) ne rend que sa part des g.
    Les réglages : `reel.main` dans la fiche de l’avion (mode d’emploi au-dessus des fiches), la course du téléphone dans `PROFILS` (§ 11.8), la courbe du doigt
    dans commandes.js (`courbe` et `DROIT`, presque droite en « réaliste », moins pour la Cigale et le Mistral). En « assisté », `assiste.main` adoucit la main du Mistral et de la Cigale ; devant le relief
    (« Terrain ! »), ils gardent toute leur vivacité. Au décollage (gaz mis, roues au sol, puis dans la montée qui suit), les cinq avions « assistés » cabrent avec leur vivacité
    ordinaire, plus avec celle de l’arrondi (`vifSol`), qui les cabrait d’un coup : 1,19 g au lieu de 1,29 pour le Zénith. La boucle du Mistral (voltige permise, main au-delà de 0,88) s’engage en tirant de plus en plus : 5 g au bout
    de la course, 4 de plus par seconde au départ (`assiste.figure`). Les fourchettes, prises sur de vrais avions de même taille, sont gardées par
    `tests/test_avion_vol.js` (« La main en tangage ») et, du téléphone ou du doigt jusqu’au nez, par `tests/test_inclinaison.js`.
  - *Se poser* (demande du joueur du 29/12/2026 : « impossible d’atterrir sans casser l’avion, c’est trop sensible »). La Comète cassait à 4,2 m/s, la vitesse de
    descente d’une approche normale : arrondi commencé à quinze ou vingt mètres, elle ne restait entière que de 3 à 10° de téléphone ; en dessous le train cédait, au-dessus elle remontait et retombait. Trois choses ont changé, en « réaliste ».
    **L’aide à l’atterrissage** (`arrondir`, avion-vol.js ; `reel.arrondi` dans la fiche) : train sorti, gaz réduits, ailes à peu près à plat, sous 80 m et à une vitesse de finale, elle
    ajoute à la main ce qu’il faut pour que la descente s’adoucisse en approchant du sol, et retire ce qui ferait remonter l’avion ou toucher sa queue. Moteurs arrêtés, la manette oubliée haute ne compte pas (`gazVrais`). Elle s’ajoute, elle ne
    prend pas la main : qui pousse descend, qui remet les gaz s’en va, et un bel arrondi reste deux à trois fois plus doux que l’aide seule. Elle se coupe : menu, pause
    (`progression.reglages.arrondi`, vrai par défaut). **Le train tient ce que tient un vrai** (`touche`) : 6,8 m/s pour les avions de ligne, 5,4 à 5,8 pour les autres, 0,9 fois autant pour la
    roulette de nez ; un vrai est certifié à 3 m/s et des avions de ligne ont tenu 6 à 7 m/s. **Ce qui frotte ne casse pas** (`RACLE`) : une aile, un réacteur ou la queue qui touche la piste
    doucement et brièvement racle, le jeu le dit, et l’on continue. En vol libre, l’entrée en finale est gardée comme un passage : un atterrissage raté se refait de là (« Reprendre en finale »),
    et la carte dit à quelle vitesse on a touché. `tests/test_atterrissage.js` fait poser les cinq avions par des joueurs maladroits.
    En « assisté », l’avion de ligne ne descend plus plus court que le seuil quand on coupe les gaz trop tôt, et se pose au lieu de flotter jusqu’au bout de la piste quand on continue de tirer.
  - *Le pilote automatique* calcule lui-même son braquage : il envoie `direct: true` et garde la gouverne en direct, sa loi n’a pas bougé. Quand il rend la main, ce
    qu’il tenait passe au compensateur et la main part du neutre ; quand il la reprend, il part du braquage du moment : ni marche, ni à-coup.
  - *« Terrain ! »* regarde où l’avion sera dans quelques secondes s’il garde sa pente (`terrainDevant`, avion-jeu.js) : six secondes en « assisté » et pour le
    Mistral, neuf pour la Cigale et le Pélican, douze pour la Comète et le Zénith, qui en mettent deux à cabrer. Mesuré dans la vraie partie, une
    seconde après l’alarme : dix degrés de téléphone passent la montagne deux à trois fois sur quatre, quinze degrés neuf fois sur dix ; une pente qui monte encore
    demande la main entière. Avec six secondes pour tous, dix degrés ne sauvaient qu’un avion de ligne sur dix.
  - *Au roulage*, l’avion de ligne va droit tout seul : palonnier lâché, l’équipage tient des pieds la ligne où il roule, quel que soit le vent de travers
    (`tenirLigne`, avion-vol.js ; demande du joueur du 24/12/2026). Le pied du joueur s’ajoute à celui qui tient le vent, donc un coup de palonnier donne le même
    virage par tous les vents. Une panne d’un seul côté (moteur, pneu, jambe) tire toujours, et l’hélice des petits avions aussi. Le pilote automatique a ses
    propres pieds : il envoie `pieds: false`. Posé en crabe, l’avion remet son nez dans l’axe et revient sur la ligne où ses roues ont touché (la piste sert de
    direction si elle est à moins de 11°, 4° en dessous de 110 km/h) ; en marche arrière, rien n’est tenu. Pendant une mise en route au sol, le régime de chaque réacteur
    est celui de `GG.sim.systemes` (`effets.moteurs[i].depart`) : dès que tous sont « en marche », des gaz mis aussitôt poussent partout en même temps.
  - *Rupture* : plus d’une fois et demie la charge permise, ou cinq secondes de survitesse, et l’avion casse. En vol libre, et quand on choisit soi-même sa panne, cela se coupe : menu,
    pause, ou carte d’accident (`progression.libre.casse`, transmis au jeu par `mission.incassable`, vrai ou faux ; absent des missions et des urgences surprises, où la question
    ne se pose pas). Coupée, elle passe aussi un toucher trop dur, tant que l’avion arrive sur ses
    roues, ailes à plat, sur un sol dégagé ; piquer dans le sol, le relief, la mer et les arbres cassent toujours.
  - *Le bord de la région* : la zone détaillée, élargie autour des points de la mission. En assisté, le copilote fait demi-tour tout seul : il le vole
    d’avance, des deux côtés, avec le vent (`volerTour`), garde le plus court de ceux qui passent à 100 m du relief, en montant s’il le faut, et prend la main un peu
    avant le bord quand ce serait trop tard après ; il la rend quand rien ne barre la route pendant 25 secondes. En réaliste, une alarme
    prévient et, douze kilomètres plus loin, la carte s’arrête : en mission c’est un échec ; en vol libre la carte propose « Faire demi-tour » (`P.peutRevenir()`,
    `P.revenir()`), et l’avion est rendu trois kilomètres à l’intérieur, le nez vers la côte, tel qu’il était en sortant (altitude, vitesse sous la limite, gaz, volets,
    train, pilote automatique, carburant, pannes, chronomètre), avec au moins les gaz qui tiennent sa hauteur, sauf un moteur en panne ; seul le fumigène est éteint. Sous
    cette carte l’avion attend et aucune alarme ne sonne ; si le téléphone coupe l’image à ce moment-là, c’est ce demi-tour que l’on reprend (`P.emporter()`) ; sous la
    carte d’un accident, c’est le dernier passage. En inclinant, le neutre se prend quand le rideau se lève.
    Une carte de fin s’ouvre une seule fois : `image()` ne la redemande pas tant qu’elle est là, et `affiche()` ferme la précédente. Une carte par image, soixante par
    seconde, faisait tomber la page (version 68).
    Le vol libre du menu est un vol d’Europe (version 86) : ce bord n’y existe pas, les limites sont celles de l’Europe (`docs/EUROPE.md`, § 5.9).
Unités : km/h et mètres par défaut ; option « unités aviation » (kt, ft).

## 7. Les missions de Ciel d’Azur

Chaque mission : un briefing court (2–3 phrases), des étapes annoncées une par une (bandeau en haut + flèche de guidage + distance), **trois
étoiles = trois objectifs affichés avant de partir** (le premier est toujours « Mission accomplie » ; les étoiles gagnées s’additionnent d’un
essai à l’autre). Échec doux : « Recommencer » immédiat, et reprise au dernier point de passage quand la mission est longue. Un passage atteint au ras de
l’eau ou du sol est promis, et se note dès 25 m : assez haut pour que l’avion repris se sauve encore.
Le bandeau ne se contredit pas : jamais « plus de gaz » puis « moins de gaz » dans les cinq secondes, sauf dans l’arrondi ; un conseil qui dépend d’un seuil
a deux seuils, un pour venir, un pour partir (`tests/test_avion_missions.js` compte les contre-ordres d’un débutant simulé).
Qu’elle se finisse ne suffit pas : un débutant simulé, téléphone en main (`tests/outils/joueur-avion.js`), doit la finir en assisté au moins une fois
sur deux, et les trois étoiles rester rares pour lui. `tests/test_avion_missions.js` le vérifie pour les 5, 13, 15, 19 et 25 (et la 17, étoiles à part),
et le mesure pour les autres (`--joueur=debutant`). Ces parties se jouent au milieu du vrai décor, construit sans écran
(`tests/outils/decor-noeud.js`) : le relief seul ne dit rien du paquebot au mouillage, de l’immeuble ou du pin qu’un départ, un foyer ou un
anneau déplacé met sur la route. Un avion de ligne trop rapide ne tient pas un virage de 2 km : ses anneaux se posent sur 2,8 km.

1. **Premier envol** (École, Cigale, Cannes) : décoller, monter, suivre des anneaux au-dessus de la baie.
2. **Retour au bercail** (École, Cigale) : approche guidée et atterrissage à Cannes.
3. **Le tour des îles** (École, Cigale) : décollage, tour des îles de Lérins, atterrissage.
4. **Colis pour les îles** (Utile, Cigale) : trois largages en parachute sur des cibles.
5. **Feu dans l’Estérel** (Utile, Pélican) : écoper en mer, larguer sur les foyers, plusieurs rotations.
6. **Naufragés** (Utile, Pélican) : trouver les radeaux grâce aux fusées, larguer le matériel de survie tout près.
7. **Panne au-dessus de la baie** (Sang-froid, Cigale) : moteur coupé, planer jusqu’à une piste.
8. **Slalom des Anges** (Sensations, Mistral) : course de pylônes au ras de l’eau.
9. **Voltige** (Sensations, Mistral) : boucle, tonneau, vol dos… reconnus et notés.
10. **Les gorges du Loup** (Sensations, Mistral) : anneaux au fond des vallées.
11. **L’altisurface** (Sang-froid, Cigale) : se poser en montée à 1 100 m d’altitude, en montagne.
12. **Coup de mistral** (Sang-froid, Comète) : atterrissage à Nice par fort vent de travers.
13. **Nuit sur la baie** (Ligne, Comète) : arrivée de nuit, ville illuminée.
14. **Dans le brouillard** (Ligne, Comète) : approche aux instruments (ILS), piste visible au dernier moment.
15. **Le grand vol** (Ligne, Comète) : vol complet, décollage, tour par Monaco, retour.

Vol libre ouvert dès le début, partout en Europe : plan de vol sur la carte ou voyage tout prêt, avion, heure, météo (`docs/EUROPE.md`, § 5.10).
Urgences : celle du jour, ou une urgence tirée au hasard selon la difficulté et l’avion ; la panne aussi peut se choisir, et elle amène alors sa difficulté.

## 8. Direction artistique

Photo-réalisme méditerranéen : lumière chaude, mer profonde qui scintille vers le soleil, lointains bleutés par la brume, ombres douces, villes aux
toits de tuiles. Exposition filmique (ACES), jamais laiteux ni délavé. Le HUD est de verre sombre translucide, chiffres nets, une seule couleur
d’accent (celle du jeu : `--jeu-a:#4cc3ff`, `--jeu-b:#1657c9`), rien d’inutile au centre de l’image. Textes ≥ 14 px, boutons ≥ 48 px, lisibles en plein soleil.

**Les messages courts** (demande du 23/12/2026) : « volets au maximum » ne s’affiche ni au milieu de l’image, ni autant de fois que l’on appuie. Règle pour
tous les jeux 3D : **une seule ligne, en haut**, sous le compas ou sous la radio ; un message prend la place du précédent, rien ne s’empile ; un refus
déjà lu ne revient pas tant que l’on insiste (sept secondes) ; **c’est le bouton qui répond** à chaque appui : pâle quand il est au bout de sa course,
il secoue la tête quand on le presse pour rien. Un nom de vue remplace toujours le précédent. Une mauvaise nouvelle ne se laisse pas chasser par la réponse
à un bouton ; un conseil pressant ou une alarme n’est jamais caché. Ce que fait le copilote attend son tour, sans jamais être dit deux fois de suite
(genre `aide`) ; une réponse chassée avant d’avoir été lue revient une fois. Un texte qui n’est plus vrai s’en va aussitôt : `H.obei(quoi)` quand la commande
refusée finit par obéir, `H.tait(quoi)` pour le reste (la question confirmée, « Pilote automatique coupé » quand on le rengage). Un bouton que quelqu’un
d’autre tient (le pilote automatique : train, volets, aérofreins) est pâle et le dit, il ne fait pas semblant. Un message tient en une cinquantaine de
caractères.

Tout cela est écrit une seule fois, dans **`js/sim/messages.js`**, pour tous les jeux 3D ; chaque jeu ne garde que la façon de dessiner sa ligne :

```
var mot = GG.sim.messages.creer({ montre: function (texte, genre) {…}, cache: function () {…} });
mot.dit(texte, genre)    vrai si le joueur le lira. Nouvelles : '' | long | or | rate | mal | aide ; réponses à un bouton : refus | geste | etat
mot.maj()                à chaque image, pause comprise : la ligne s’en va à l’heure, ce qui attend prend sa place
mot.obei(quoi)           la commande refusée obéit : son refus s’efface            mot.tait(quoi)   ce texte n’est plus vrai
mot.confirme()           le bouton pressé pour rien a répondu lui-même             mot.neuf()       nouvelle partie, ligne vide
```

Dans l’avion, la porte d’entrée s’appelle `H.toast(texte, genre)` ; le tableau de commandes passe par elle aussi (`surMot`). Dans la voiture,
`H.toast(texte, genre, silence)` : la ligne se pose sous la voix tant qu’elle parle ; sur un écran étroit, la carte de mission se réduit à la flèche et à la
distance pour lui laisser la place, et sur le plus étroit la voix s’efface le temps du message, puis finit sa phrase.
`tests/test_sim_messages.js` vérifie la règle sans écran ; `tests/browser/test_avion_messages.js` martèle chaque bouton dans chaque vue et mesure la place
de la ligne à trois tailles d’écran.

## 9. Budget (téléphone Android milieu de gamme, 2022)

Par image en qualité « normale » : ≤ 180 appels de dessin, ≤ 350 000 triangles (jusqu’à 450 000 au-dessus des plus grandes villes d’Europe), ≤ 175 Mo de textures (mipmaps comprises ; 245 au plus quand la Côte d’Azur et l’Europe sont à l’écran ensemble), ≤ 6 ms de JavaScript ;
aucune allocation régulière dans la boucle (pas de `new` par image). Cible 60 images/s, plancher 30, résolution dynamique (0,6 à 2 pixels par
pixel CSS). Premier lancement : 16 Mo obligatoires (10,5 de décor et de bibliothèque 3D, 5,2 de postes de pilotage),
puis 16 Mo de photos fines au plus, facultatives.

## 10. Tests

- Node : `tests/test_avion.js` (missions, progression, menu, décor, chargeur) et dix autres suites, une par pièce ; liste et durées dans `tests/README.md`.
- Une suite qui tourne avant la mise en ligne ne dépend ni du hasard ni de la vitesse de la machine : graines fixes, meilleure de plusieurs mesures, attente d’un état plutôt que d’un délai.
- Navigateur : `tests/browser/test_avion.js` (chargement, 3D affichée, vol piloté, mission jouée par un pilote automatique, pause, retour, hors ligne).
  Chromium sans écran sait faire du WebGL logiciel :
  `args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']` (lent : petites tailles).
- `GG.sim.test` (posé par avion-jeu.js) : accroches de test (`etat()`, `avancer(secondes)`, `commander(fn)`, `camera(nom)`), sans effet sur le jeu.

## 11. Niveau minimal : « au moins aussi réaliste qu’Extreme Landings »

Exigence reçue le 22/12/2026. C’est un **plancher de réalisme**, pas un modèle à copier : ni nom, ni image, ni texte, ni mission, ni avion repris.
Tout reste original (avions inventés, lieux réels, urgences écrites par nous). Ce que ce niveau impose :

| Attendu | Chez nous |
|---|---|
| Moteurs commandés un par un : démarrage, incendie, extincteurs | `avion-systemes.js` + `avion-console.js` |
| Carburant : consommation réelle, réservoirs, équilibrage, vidange en vol | idem |
| APU, électricité, hydraulique, pressurisation, dégivrage | idem |
| Train : sortie de secours, roue bloquée, pneu éclaté, freins chauds | idem |
| Volets, aérofreins, inverseurs, palonnier complets | `avion-vol.js` (fait), pannes par `a.effets` |
| Pilote automatique : vitesse, cap/route, altitude, vitesse verticale, ILS | `avion-pilote.js` |
| Écran de vol, écran de navigation, radar météo | `avion-modeles.js` (écrans du poste) + `avion-console.js` |
| Rafale descendante, givre, vent, orage, météo réelle du moment | `avion-meteo.js` |
| Pannes combinées, niveaux de difficulté, défis comparables entre joueurs | `avion-urgences.js` |
| Ralenti de cinéma | `avion-ralenti.js` |
| Poste de pilotage 3D complet et gros-porteur | `avion-modeles.js` (Comète enrichie, nouveau Zénith) |

Au-delà du plancher : vraie photo aérienne et vrais immeubles, physique à 120 Hz vérifiée par des tests, tout est ouvert et sans publicité.
**Limite assumée** : une seule région (Cannes–Nice–Menton, 5 pistes), pas 500 aéroports dans le monde.

Cinquième avion : `zenith` — Zénith, quadriréacteur long-courrier original (silhouette à nous), 285 t au plus à l’atterrissage, 64 m d’envergure,
Vref 145 kt, inverseurs, aérofreins, train principal à quatre bogies ; Nice seulement.

### 11.1 `GG.sim.systemes` (js/sim/avion-systemes.js) — pur calcul, testable dans Node
```
var s = GG.sim.systemes.creer(id, {depart:'vol'|'froid'|'pret', carburant (kg), graine})
s.pas(a, milieu, dt)         a = état de vol (lu, jamais modifié sauf a.effets) ; milieu = {exterieur °C, givrage 0..1, pluie 0..1, amerrir : on se pose sur l’eau, le train rentré n’est pas une faute}
s.commande(cle, valeur)      → true si acceptée. Clés : 'moteur1.demarrage', 'moteur1.robinet' (carburant), 'moteur1.feu' (poignée),
                             'moteur1.extincteur1', 'moteur1.extincteur2', 'apu', 'generatrice1', 'batterie', 'eolienne', 'pompeA'…,
                             'transfert', 'vidange', 'pompe.gauche'…, 'train.secours', 'degivrage.ailes', 'degivrage.moteurs', 'pressurisation',
                             'masques', 'autofrein' (0..3), 'alarme.acquit'
s.lire(cle)                  → valeur affichable ; s.cles() → [{cle, type:'bascule'|'poussoir'|'garde'|'rotatif', nom, etats}]
s.effets                     lu par le vol :  { moteurs:[{poussee 0..1.05, trainee 0..1}], volets:{max 0..1, fige:bool, asymetrie −1..1},
                               train:{jambes:[0..1 × 3], bloque:bool}, freins 0..1, gouvernes:{tangage 0..1, roulis 0..1, lacet 0..1, lenteur 0..1},
                               aerofreins 0..1, inverseurs:[bool…], portance 0.5..1, trainee 0..1, masse (kg, givre), carburant (kg), balourd −1..1 }
s.etat                       n1, n2, egt, huile, vibration, feu par moteur ; réservoirs ; tensions ; pressions hydrauliques ; altitude cabine ;
                             température des freins ; givre — tout ce qu’affichent les écrans
s.panne(id, {moteur, cote, gravite}) ; s.pannes ; GG.sim.systemes.CATALOGUE = {id: {nom, systeme, avions, gravite 1..5, …}}
s.alertes                    [{id, niveau:'alarme'|'alerte'|'info', texte, depuis}]  triées, texte court en français
s.procedures                 [{id, titre, urgence, etapes:[{txt, cle, valeur, faite, aide}]}]  cochées toutes seules quand l’action est faite
s.evenements                 file vidée par le jeu : {t:'feu', moteur}, {t:'eteint'}, {t:'pompage'}, {t:'pneu'}, {t:'masques'}, {t:'voix', texte}…
```
Les petits avions ont une version réduite (moteur, essence, batterie, volets, train s’il rentre).

### 11.2 `GG.sim.pilote` (js/sim/avion-pilote.js) — pilote automatique, pur calcul
```
var p = GG.sim.pilote.creer(id)
p.engager(bool) ; p.mode({vitesse: m/s|null, cap: deg|null, route: plan|null, altitude: m|null, vz: m/s|null, approche: idPiste|null})
p.pas(a, milieu, dt, sortie) → commandes du §4.7 (gaz compris si automanette, direct vrai s’il pilote ; quand il faut ralentir plus que le ralenti ne le permet,
    l’automanette sort juste ce qu’il faut d’aérofreins et ne remet pas de gaz contre eux) ; p.etat → {engage, lateral, vertical, manette, arme:[], ecarts}
p.debraye                     raison, s’il a rendu la main (panne, manche tenu, hors domaine) — jamais en silence
p.guide(a, milieu) → {ecartLateral, ecartVertical, distance, tangageVise, roulisVise}   directeur de vol, même débrayé
GG.sim.pilote.plan({de, vers, par}) → {points:[{nom, x, z, alt, vitesse}]}
```

### 11.3 `GG.sim.meteo` (js/sim/avion-meteo.js) — pur calcul + une lecture réseau facultative
```
var t = GG.sim.meteo.creer({graine, type:'beau'|'voile'|'couvert'|'brouillard'|'pluie'|'orage'|'mistral'|'givre'|'reelle', options})
t.vent(x, y, z, temps, sortie)   s’AJOUTE à m.vent : rafales descendantes (anneau tourbillonnaire), cisaillement, orage
t.maj(dt) ; t.monde → objet pour m.meteo({…}) ; t.givrage(x,y,z) 0..1 ; t.pluie(x,z) 0..1 ; t.temperature(y) ; t.eclairs (file)
t.radar(x, z, cap, portee, taille) → Uint8Array taille×taille (0 rien, 1 vert, 2 jaune, 3 rouge, 4 magenta = cisaillement)
t.cisaillement(a) → {alerte:bool, force}         « Cisaillement devant »
GG.sim.meteo.reelle() → Promise<options>          temps qu’il fait vraiment à Nice (Open-Meteo, sans clé, coordonnées fixes de l’aéroport :
                                                  aucune donnée du joueur) ; mise en cache 30 min ; hors ligne → dernière météo connue
```

### 11.4 `GG.sim.urgences` (js/sim/avion-urgences.js) — scénarios et notes, pur calcul
```
GG.sim.urgences.MISSIONS        missions 16 à 33, même forme que celles du §7 (+ pannes programmées : {quand, id, options})
GG.sim.urgences.tirage({niveau 1..5, graine, avion}) → mission « Atterrissage d’urgence » jouable et toujours possible
GG.sim.urgences.duJour(date) → mission du jour, la même pour tout le monde
GG.sim.urgences.note({touche, arret, piste, a, s, temps}) → {total 0..100, lettre, lignes:[{txt, valeur, points, sur}]}
GG.sim.urgences.GRADES          progression de carrière d’élève pilote à commandant d’essais, d’après les étoiles et les notes
```

### 11.5 `GG.sim.console` (js/sim/avion-console.js) — tableau de commandes tactile
```
var k = GG.sim.console.creer({ecran, avion:id, systemes:s, pilote:p, meteo:t, unites, surCommande}) → k
k.ouvrir('moteurs'|'carburant'|'feu'|'systemes'|'pilote'|'meteo'|'procedures'|null) ; k.ouvert ; k.maj(a, dt) ; k.alarme ; k.detruire()
k.annonce → false, ou { l, x, y, px, py } : la largeur du bandeau de panne, puis son écart au bord et au haut, dehors (x, y) et au poste (px, py) ;
   le HUD s’en sert pour lui laisser la place
```
Panneau bas en paysage (≤ 45 % de la hauteur, le ciel reste visible, le pilotage continue), onglets ≥ 48 px, vrais leviers, poignées feu sous cache,
cadrans animés, voyant ALARME / ALERTE qui ouvre la bonne procédure. En mode assisté, la prochaine étape est surlignée et une touche suffit.

### 11.6 `GG.sim.ralenti` (js/sim/avion-ralenti.js)
```
var r = GG.sim.ralenti.creer({secondes: 180}) ; r.noter(a, s, temps)   (mémoire fixe, aucune allocation par image)
r.duree ; r.lire(temps, sortie) → état de vol interpolé, dessinable par modeles.maj ; r.evenements
r.camera(temps, plan, sortie) → {x,y,z, cible, fov}   plans : 'poursuite','aile','tour','piste','passage','poste','drone','auto' (montage automatique)
```

### 11.7 Images : ce qui doit égaler ou dépasser
Reflets sur le métal et les vitres, hublots et dérive éclairés la nuit, moteur en feu (flammes, fumée noire, lueur), traces de pneus et fumée au
toucher, ailes qui fléchissent, jets de pluie sur le pare-brise, éclairs, traînées, véhicules de secours au bord de la piste, trafic au sol, pistes nettes de
près (texture de détail), aucune dent d’ombre sur le fuselage, poste de ligne complet : plafonnier, pylône central, deux places, six écrans.

### 11.8 L’iPhone incliné : la commande principale — `GG.sim.inclinaison` (js/sim/inclinaison.js)
Demande explicite : la jouabilité à l’inclinaison compte **autant que l’image**. Sur un téléphone, on pilote en inclinant ; le doigt est l’autre choix.
```
GG.sim.inclinaison.possible() → bool ; .demander() → Promise<'ok'|'refuse'|'absent'>   à appeler DANS le geste (iOS), à chaque lancement
var n = GG.sim.inclinaison.creer({type:'avion'|'voiture', reglages, horloge})
n.mesure(beta, gamma, angleImage, t)   une mesure du capteur (branchée par n.brancher(ecran))
n.lire(t, sortie) → {roulis −1..1, tangage −1..1, vivant:bool, brut:{roulis°, assiette°}}   prêt pour le modèle de vol
n.attend() → secondes passées à attendre un neutre (téléphone encore debout) ; au-delà de 2, le jeu dit « Redressez l’image pour piloter »
n.centrer()   la tenue actuelle devient le neutre ; n.regler({sensibilite, roulisMax, tangageMax, inverse, douceur}) ; n.debrancher()
GG.sim.inclinaison.essai(ecran, n) → Promise<'incliner'|'doigt'>   écran « Prenez votre avion en main » du premier vol
```
- **Toutes les tenues marchent** : assis, debout, allongé, téléphone presque à plat ou dressé. Le neutre est la tenue au moment de « Centrer »
  (automatique au départ et à la reprise ; bouton toujours visible en vol). Paysage gauche ou droit, image tournée en CSS comprise.
- **Téléphone encore debout au départ ou à la reprise** : le neutre attend. Au-delà de 65° de travers, jamais de neutre ; entre 27° et 65°, seulement après
  cinq secondes (quelqu’un qui joue vraiment penché) ; ensuite la main doit être redevenue calme. Sans cela, le neutre se prenait au milieu du geste et
  l’avion partait en virage serré.
- **Volant** : tourner le téléphone comme un volant = roulis ; ramener le haut vers soi = nez qui monte (inversable). Course ±30 à 32° et ±20° en assisté,
  ±38 à 40° et ±24 à 26° en réaliste, selon l’avion (`PROFILS`). En réaliste, 3 à 6° de tangage sont une correction fine, 10 à 15° une manœuvre ordinaire, et le bout
  de la course demande tout : la douceur au centre est dans la loi de vol (§ 6), la courbe du téléphone n’en rajoute presque pas, sauf pour le Mistral.
- **Même sur un téléphone qui rame** : le neutre se prend et l’ordre passe dès 2 images par seconde ; une image en retard ne déplace pas le neutre.
- **Vif et calme à la fois** : moins de 50 ms entre la main et l’avion, aucun tremblement au repos (filtre à vitesse variable), petite zone morte sans
  marche, réponse douce au centre et franche au bout, valeur lissée entre deux mesures (capteur à 60 Hz, écran à 60 ou 120 Hz).
- **Téléphone posé** (écran vers le plafond, plus rien ne bouge) : en vol, le jeu se met en pause et le dit (`n.pose()`), au lieu de laisser filer l’avion.
- **L’image ne bascule jamais en plein virage** : iOS ne laisse pas verrouiller l’orientation. Si le système tourne la page pendant un vol, l’image
  est aussitôt recontre-tournée pour rester fixe par rapport au téléphone, et les axes suivent sans à-coup.
- iOS redemande l’autorisation à chaque ouverture : c’est la touche « Décoller » qui la demande. Refus ou capteur muet → manche tactile tout de
  suite, message clair, et comment réautoriser.
- En inclinaison, les deux pouces sont libres : gaz à droite, freins et palonnier à gauche ; **glisser au centre de l’image = regarder autour de soi**.
- Repère discret à l’écran : un petit point montre l’ordre donné par rapport au neutre.

### 11.9 Cockpits réalistes : fabriqués dans Blender, lumière « cuite » — `GG.sim.cockpit` (js/sim/cockpit.js)
Les cockpits 3D gratuits du web reproduisent des appareils de marque et demandent un compte : on fabrique les nôtres, avec l’outil des studios.
`outils/cockpits/*.py` (Blender en module Python, Cycles) construit chaque poste, l’habille de matières photographiées CC0 (ambientCG, Poly Haven), calcule
la lumière au lancer de rayons et la cuit dans les textures. L’iPhone n’affiche que le résultat : très beau et léger.
```
data/cockpits/<id>.bin (paquet GGP1 : géométrie quantifiée, pièces mobiles, écrans, fenêtres) + <id>-jour.webp + <id>-nuit.webp + <id>-matiere.webp ;
   ≤ 2,2 Mo par poste ; ≤ 45 000 triangles, ≤ 14 appels de dessin ; gardé hors ligne
GG.sim.cockpit.creer(id, {THREE, monde, donnees, qualite, ecrans}) → Promise<c>
c.groupe, c.oeil {x,y,z, fov, tangage}, c.maj(etat, systemes, dt), c.lumieres({plafond, tableau, ecrans}), c.toucher(rayon) → cle|null, c.detruire()
GG.sim.cockpit.COTES = { haute, normale, eco }      côté des textures en pixels : couleur, matière, jour, nuit, étiquettes, reflets, grain
                                                   (0 : pas chargée) ; au-delà, l’image à l’écran ne change plus
```
- Contenu d’un poste de ligne : casquette, montants, joints et vis, pare-brise avec essuie-glaces, plafonnier garni, pylône central (manettes par moteur,
  volets, aérofreins, inverseurs, radio), deux volants, six écrans, panneau de pilote automatique, sièges, palonniers, compas, étiquettes gravées lisibles, usure légère.
- **Le soleil entre pour de vrai** : dans le nuanceur, chaque point teste si le rayon vers le soleil passe par une vitre ; les taches de lumière tournent avec l’avion.
- Nuit : éclairage des étiquettes et des écrans, lumière cuite à part, mélangée selon l’heure et les rhéostats. Alarme : lueur rouge.
- Pièces qui bougent vraiment : volants, manettes, leviers, interrupteurs, aiguilles ; écrans = dessins vivants du jeu. Reflets légers des vitres et des écrans.
- Postes : `ligne` (Comète et Zénith, manettes selon le nombre de moteurs), `amphibie` (Pélican), `leger` (Cigale), `voltige` (Mistral).
- Photos réelles = références de proportions et de matières seulement, jamais copiées ni livrées. Matières : sources dans `data/cockpits/CREDITS.md`.
