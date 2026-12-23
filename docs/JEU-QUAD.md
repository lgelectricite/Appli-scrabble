# Crampons : quads et buggys 4×4 dans la vraie Côte d’Azur

Cahier du jeu `quad`. Il complète `docs/V2-GUIDE.md` (code et textes) et `docs/JEUX-3D.md` (socle 3D), qui restent la règle.
Tout ce qui est écrit ici est un **contrat** entre fichiers : on ne le change pas dans son coin, on le corrige ici d’abord.

## 1. Ce que l’on fait

Un vrai simulateur de tout-terrain, jouable sur un iPhone tenu à deux mains : on roule, on franchit, on se plante, on se treuille.
Trois terrains réels au relief laser de l’IGN (un point par mètre), quatre véhicules originaux aux proportions et à la mécanique réelles
(deux ou quatre roues motrices, gammes longue et courte, blocages de différentiel, treuil), des missions, des sorties libres, des chronos.

Ordre des priorités, quand il faut choisir : **la conduite, puis la fluidité, puis l’image, puis la quantité.**

- **Franchissement d’abord.** Le jeu est réussi si l’on sent chaque roue chercher sa prise, si l’on comprend pourquoi on patine,
  et si le bon geste (engager les quatre roues, bloquer, passer en courte, se pencher, doser) fait passer là où l’on était bloqué.
- **La physique ne triche jamais.** Les aides transforment les ordres du joueur, jamais les forces.
- **Ce que l’on voit est ce sur quoi on roule.** Le sol dessiné près du véhicule et le sol de la physique sont le même tableau de hauteurs,
  ornières comprises.
- **Originaux.** Aucune marque, aucun modèle réel, aucun logo qui y ressemble, aucune copie d’un jeu.
- **En famille.** Personne n’est jamais renversé, aucun animal, aucun sang ; un pilote éjecté se relève. Jamais un reproche à l’écran.
  La règle du jeu dit une fois, simplement : « Dans la vraie vie, on ne roule que sur les pistes autorisées, casqué, et jamais dans une rivière. »

## 2. Repères et unités

Ceux de `docs/JEUX-3D.md` : x est, y haut, z sud, mètres, mer à 0 ; origine Lambert-93 E 1 038 672, N 6 293 480. Secondes, kilogrammes, newtons, radians
dans les calculs, degrés dans les fiches et les états affichés. Cap 0 = nord (−z), 90 = est. Quaternions caisse → monde.

**Repère d’un véhicule** : origine au sol, à mi-empattement, dans l’axe, véhicule posé au repos avec son pilote ; x à droite, y en haut, **nez vers −z**.
Dans Blender on construit x à droite, y vers l’avant, z en haut ; l’export fait `(x, y, z)jeu = (bx, bz, −by)`.
Roues dans l’ordre : `0 avG, 1 avD, 2 arG, 3 arD`. Tangage > 0 : nez en l’air. Roulis > 0 : penché à droite.

## 3. Terrains

Trois carrés de 2 560 m, choisis pour leurs pistes et leur roche. Zone et photo de l’IGN, Licence Ouverte 2.0 (à citer dans `data/quad/CREDITS.md`).

| id | nom | x0 | z0 | altitudes | sol | ce qu’on y fait |
| --- | --- | --- | --- | --- | --- | --- |
| `barnabe` | Plateau de Saint-Barnabé | −15 360 | −12 288 | 800 à 1 200 m | calcaire blanc, lapiaz, terre rouge, herbe rase, pins | franchissement, trial |
| `esterel` | Massif de l’Estérel | −23 040 | 16 896 | 0 à 410 m | roche rouge, pistes de crête, maquis, vue sur la mer | randonnée, spéciales |
| `esteron` | Vallée de l’Estéron | −4 608 | −19 968 | 95 à 740 m | galets, sable, vase, forêt, bras de rivière | gués, bourbier, treuil |

### 3.1 Natures de sol (`GG.sim.quadSol.NATURES`, une seule table pour la physique, l’image et le son)

| n° | id | sol dur ? | n° | id | sol dur ? |
| --- | --- | --- | --- | --- | --- |
| 0 | `calcaire` roche claire | oui | 7 | `herbe` terre végétale, herbe rase | non |
| 1 | `rhyolite` roche rouge | oui | 8 | `litiere` sous-bois, aiguilles | non |
| 2 | `pierrier` cailloux anguleux | oui | 9 | `boue` | non |
| 3 | `gravier` piste empierrée | oui | 10 | `goudron` | oui |
| 4 | `galets` lit de rivière | oui | 11 | `pierre` maçonnerie, béton | oui |
| 5 | `sable` | non | 12 | `bois` rondin, planche | oui |
| 6 | `terre` piste sèche tassée | non | 13 | `labour` terre rouge meuble | non |

Chaque nature porte : `mu`, `muGliss` (pneu sur sol sec), `mouille` (facteur sous la pluie), `c` (kPa), `phi` (degrés), `K` (m), `kz` (raideur
d’enfoncement), `n`, `roulement`, `creuse` 0..1 (facilité à creuser une ornière), `couleur`, `poussiere` 0..1, `eclat` 0..1 (boue, eau projetées), `son`.

### 3.2 Données (`data/quad/`, produites par `outils/quad/`)

- `quad.json` : `{version, cartes:{id:{nom, x0, z0, cote}}, fichiers:{chemin: octets}}`. La table des matières, seule adresse sans version ; écrite par
  `outils/quad/table.py`, qui pèse les fichiers présents.
- `cartes/<id>-relief.bin` : relief laser 2 561 × 2 561 nœuds (1 m, nœud 0 en `(x0, z0)`), ondelettes et codage arithmétique. Erreur visée 3 cm, plus fine
  près des pistes. Décodé par `js/sim/quad-relief.js` : `GG.sim.quadRelief.decoder(tampon, {surPart(0..1)}) → Promise<{n:2561, pas:1, unite, zero, h:Int16Array}>`
  (hauteur = zero + h × unite), carreau après carreau, en rendant la main.
- `cartes/<id>-sol.bin` (GGP1 ; le lecteur commun `outils.lirePaquet` ne connaît que u8, u16 et i16), sections : `nature` u8 1 281² (nœuds à 2 m, n° du § 3.1),
  `humide` u8 641² (4 m), `arbres` u8 641² (hauteur de la végétation, 0,125 m par pas), `famille` u8 641² (essence, § 3.3), `eau` i16 641² (altitude de l’eau en
  5 cm, −32 768 : à sec), `courant` u8 641² × 2 (0,1 m/s par pas, 128 = nul), `pistes` u16 × 3 (x et z depuis le coin, largeur ; 5 cm par pas) avec
  `meta.pistes [{nom, nature, debut, n}]` (en points), `murs` u16 × 7 (x, z, cap en 0,01°, l, L, y0, y1 en 5 cm), `meta.lieux [{nom, x, z}]`,
  `meta.departs [{id, nom, x, z, cap}]`, `meta.limite [[x, z], …]` (contour roulable).
- `cartes/<id>-photo.webp` : photo aérienne du carré, 2 048², nord en haut.
- `matieres/couleur.webp` : planche opaque de carreaux 512² (vraie couleur) ; `matieres/relief.webp` : planche **grise**, quatre carreaux par matière (normale x, normale y,
  hauteur, rugosité). Ordre et échelle dans `matieres/matieres.json` `[{id, natures:[n°], taille (m), moyenne:[r,g,b], …}]`.
- `nature/roches.bin`, `nature/plantes.bin` et leurs images. `vehicules/`. `CREDITS.md`.

**Aucune donnée dans la couche alpha d’une image** : l’iPhone la prémultiplie. L’alpha ne sert qu’à détourer les feuillages. Les données (normales, rugosité, hauteur,
occlusion) vont dans des planches grises, où WebP garde toute la finesse, et sont assemblées en textures RGBA sur la carte graphique, au chargement.

### 3.3 Essences (`quadSol.ESSENCES`)

`0 rien, 1 pin d’Alep ou sylvestre, 2 pin maritime ou parasol, 3 chêne vert, 4 chêne blanc, 5 olivier, 6 cyprès, 7 peuplier ou saule (rivière), 8 arbousier et
grand maquis, 9 ciste et romarin, 10 genêt, 11 buis et genévrier, 12 herbes hautes, 13 roseau`. Jusqu’à 7 : un tronc, qui arrête un véhicule. Au-delà : un buisson,
que l’on traverse en le couchant.

Poids : cartes 4,2 Mo ; matières 1,1 ; roches et plantes 1,1 ; véhicules 1,5 ; pilotes 0,35 ; planches 0,25. **Jamais plus de 9 Mo en tout.**

## 4. Le sol : `js/sim/quad-sol.js` → `GG.sim.quadSol` (pur calcul, marche dans Node)

```
quadSol.NATURES[n], quadSol.N = {calcaire:0, …}
quadSol.decoder({relief:ArrayBuffer, sol:ArrayBuffer}, {surPart}) → Promise<carte>      par tranches, rend la main
quadSol.creer(carte, {graine, humidite 0..1, objets:[…], formes, detail:bool}) → S
quadSol.essai({hauteur:function(x,z), nature:n|function(x,z), objets:[…], eau:altitude|null, detail:false}) → S      sol fabriqué pour les essais
```

`S` :

```
S.x0, S.z0, S.cote ; S.dedans(x, z, marge) → bool
S.base(x, z) → m                        relief laser lissé, sans détail
S.sonde(x, z, o) → o                    o = {h, t, m, tasse, objet}   dessus du sol (m), nature, humidité 0..1, tassement 0..1, n° d’objet ou −1
S.hauteur(x, z) → m                     le même h, seul
S.normale(x, z, pas, n) → n             normale lissée sur « pas » mètres
S.eau(x, z) → altitude de l’eau ou −1e9 ; S.courant(x, z, v) → v {x, z} m/s
S.creuser(x, z, rayon, profondeur) → m  creuse une ornière (abaisse, tasse, pousse un bourrelet) ; rend ce qui a vraiment été creusé
S.plantesDe(ci, cj) → P                 plantes du carreau de 32 m n° (ci, cj) compté depuis (x0, z0) : P = {n, x, y, z, h, r, cap, teinte, essence} en tableaux
                                        typés ; toujours les mêmes pour un même carreau, gardées en réserve (256 carreaux)
S.rochesDe(ci, cj) → liste d’objets     roches semées par le terrain dans ce carreau (mêmes champs que S.objets), de 0,2 à 4 m
S.troncs(x, z, r, liste) → n            {x, z, r, h, essence} des troncs à moins de r (liste remplie sur place, sans rien créer après le premier appel)
S.murs(x, z, r, liste) → n              boîtes orientées {x, z, cap, l, L, y0, y1} (maisons, murs)
S.objets [{id, genre, x, y, z, cap, a, b, c, forme, nature, fixe}]       obstacles posés par la mission ; S.poser(o) → id, S.oter(id)
S.pistes [{nom, nature, largeur, pts:Float32Array [x, z, …]}], S.lieux [{nom, x, z}], S.departs [{id, nom, x, z, cap}]
S.fenetre                               la fenêtre fine, commune à la physique et à l’image (voir ci-dessous)
```

**La fenêtre fine.** Autour du véhicule, 64 × 64 m de sol au pas de 12,5 cm (512 × 512), en blocs de 64 × 64 points (8 m), rangés en tore :
le point entier `(i, j)` compté depuis `(S.x0, S.z0)` est à l’indice `((j & 511) << 9) | (i & 511)`.
`F.H` Float32Array (hauteur, m), `F.N` Uint8Array ×4 (normale x et z, 128 = 0 ; humidité ou terre fraîche ; ombre de contact au pied des objets),
`F.T` Uint8Array (nature), `F.suivre(x, z, ms) → n` calcule les blocs qui manquent, du plus proche au plus loin, dans le temps donné ;
`F.sales` : file des blocs à renvoyer à la carte graphique (`F.vide()` la vide) ; `F.pret(x, z)` ; `F.ombre(x, z)`.
La physique y lit ses hauteurs, l’image les affiche : une roue ne flotte pas et ne s’enfonce pas dans le dessin. Hors de la fenêtre, `S.sonde` calcule directement.

**Les objets** (roches, rondins, marches) ne sont pas dans la fenêtre : `S.sonde` rend le plus haut du sol et des objets, l’image les dessine en vrais modèles.
Genres : `bloc` (boîte : a largeur, b hauteur, c longueur), `rondin` (cylindre couché : a longueur, b rayon), `dome` (demi-ellipsoïde a × b × c), `rampe`
(plan incliné montant vers −z local : a largeur, b hauteur, c longueur), `forme` (roche réelle : empreinte de hauteurs `formes[forme]`, étirée à a × b × c).
`y` est le pied de l’objet, `cap` en degrés, `nature` son numéro de sol.

Le détail ajouté au relief laser dépend de la nature : dalles et fissures du calcaire (5 à 15 cm), pierres, ornières le long des pistes (profondes dans la
terre et la boue), mottes, rides de sable, galets. Graine fixe : même endroit, même bosse, partout et toujours.

## 5. La conduite : `js/sim/quad-physique.js` → `GG.sim.quadPhysique` (pur calcul)

```
quadPhysique.VEHICULES[id]                fiche ; quadPhysique.preparer(id, options) → constantes
v = quadPhysique.creer(id, sol, {x, z, cap, pression:'normale'|'basse', charge (kg), passager:bool, graine})
quadPhysique.aider(v, joueur, reglages, dt, ordres) → ordres        une fois par image
quadPhysique.pas(v, ordres, dt)                                     sous-pas fixes (1/240 s ou mieux), dt 0..0,1
quadPhysique.replacer(v, {x, z, cap, vitesse}) ; .redresser(v)      sur ses roues, sans à-coup
quadPhysique.accrocher(v, {x, y, z} | {vehicule:w}) → bool ; .decrocher(v)      treuil (le câble tire aussi l’autre véhicule)
```

`joueur` = `{direction −1..1 (+ droite), gaz 0..1, freins 0..1, arriere:bool, mode:'2rm'|'4rm'|'bloque', blocageAr:bool, gamme:'H'|'L', treuil −1|0|1,
penche:{avant −1..1, cote −1..1}, debout:bool, monter, descendre}` ; `ordres` a la même forme, après les aides.
`reglages` = `{niveau:'assiste'|'normal'|'realiste', boite:'auto'|'manuelle'}`.

État lisible (unités SI, angles en degrés pour `cap`, `tangage`, `roulis`) :

```
v.x v.y v.z           origine du repère du véhicule (§ 2)     v.q {x,y,z,w}   v.v {x,y,z} vitesse du centre de gravité   v.w {x,y,z} rotation, repère caisse
v.cap v.tangage v.roulis v.vitesse (m/s, vers l’avant) v.auSol (nombre de roues) v.air (s depuis le décollage) v.retourne (s passées couché ou sur le toit)
v.roues[i] = {x,y,z centre (monde), course (m, + = comprimée, 0 = repos), braquage (rad), angle (rad), omega, charge (N), glisse −1..1+, derive (rad),
              enfonce (m), contact:bool, nature, moteur (N·m), patine 0..1, nx,ny,nz normale, px,py,pz point de contact, eau 0..1}
v.moteur = {tours, regime 0..1, charge 0..1, marche, noye 0..1}   v.boite = {rapport:'P'|'R'|'N'|'L'|'H'|1..5, gamme, ratio}
v.transmission = {mode, avant:bool bloqué, arriere:bool bloqué, engage 0..1}
v.pilote = {avant, cote, debout, ejecte:bool}   v.treuil = null | {x,y,z, longueur, force (N), sens, tendu:bool}
v.eau = {profondeur, flotte 0..1}   v.evenements = [{t:'choc'|'saut'|'reception'|'touche'|'cale'|'noye'|'ejecte'|'retourne'|'plante', force, x,y,z, …}]
```

### 5.1 Principes du modèle

1. **Caisse** à six degrés, pilote compris comme masse mobile (il pèse le quart d’un quad : se pencher change tout). Sous-châssis, pare-chocs, repose-pieds,
   guidon, arceau touchent vraiment le sol : on peut rester **posé sur le ventre**, glisser sur un rocher, se coucher.
2. **Quatre roues indépendantes** : masse non suspendue, ressort progressif, amortisseur (compression et détente), butées, barre antiroulis ; pont arrière
   rigide (une seule course pour les deux roues) sur les quads sport. Les débattements sont ceux de la fiche : on voit les ponts se croiser.
3. **Pneu enveloppant.** À basse pression (0,2 à 0,5 bar), le pneu épouse la pierre : le contact se cherche sur un éventail de rayons dans le plan de la
   roue et sur sa largeur ; la somme des appuis donne la force **et sa direction**. C’est ce qui permet de grimper une marche, de caler contre une pierre,
   de glisser de côté sur une arête. Aucun cas particulier « marche ».
4. **Adhérence** sur sol dur : déformation du pneu mémorisée (à l’arrêt, elle retient le véhicule en pente), pic puis glissement, cercle d’adhérence.
   Sur sol meuble : cisaillement `F = (A·c + N·tan φ)·(1 − e^(−j/K))`, enfoncement de Bekker `p = kz·z^n`, résistance au compactage, et **une roue qui
   patine creuse** : elle s’enterre (`S.creuser`), jusqu’à poser le châssis.
5. **Transmission vraie.** Moteur (courbe de couple, inertie, frein moteur), variateur à courroie et embrayage centrifuge (quads utilitaires et buggy) ou
   boîte à cinq rapports (quad sport), gamme courte et longue, marche arrière ; pont arrière bloqué d’origine sur les quads, blocage commandé sur le buggy ;
   quatre roues motrices par arbre rigide sans différentiel central ; **différentiel avant ouvert ou bloqué**. Ouvert : la roue en l’air prend tout le
   mouvement et l’autre ne pousse plus. Tout est résolu ensemble, de façon implicite : rien ne vibre.
6. **Eau** : poussée d’Archimède (les gros pneus flottent), traînée, courant ; prise d’air sous l’eau plus de deux secondes : le moteur cale.
7. **Treuil** : câble qui ne pousse pas, force limitée, vitesse lente, ancré à un tronc, un rocher ou un autre véhicule.

### 5.2 Véhicules (source unique des cotes, pour la physique **et** les modèles ; mètres, kilogrammes)

| | `sanglier` | `grillon` | `sauterelle` | `tarasque` |
| --- | --- | --- | --- | --- |
| Nom | Sanglier 700 | Grillon 300 | Sauterelle 450 | Tarasque 1000 |
| Genre | quad utilitaire 4×4 | petit quad facile | quad sport | buggy 4×4, deux places |
| Masse à vide (pilote 78) | 350 | 200 | 178 | 690 |
| Essieux z avant / arrière | −0,650 / +0,650 | −0,570 / +0,570 | −0,635 / +0,635 | −1,145 / +1,145 |
| Roues x avant / arrière | ±0,475 / ±0,465 | ±0,400 / ±0,390 | ±0,510 / ±0,470 | ±0,695 / ±0,690 |
| Pneu, rayon libre av / ar | 0,330 / 0,330 | 0,280 / 0,278 | 0,267 / 0,254 | 0,381 / 0,381 |
| Pneu, largeur av / ar | 0,205 / 0,255 | 0,180 / 0,250 | 0,180 / 0,260 | 0,250 / 0,275 |
| Jante, diamètre | 0,305 | 0,254 | 0,254 | 0,356 |
| Hauteur d’axe au repos | 0,318 | 0,270 | 0,258 / 0,245 | 0,368 |
| Longueur, largeur, hauteur | 2,12 × 1,20 × 1,22 | 1,78 × 1,02 × 1,10 | 1,85 × 1,24 × 1,10 | 3,10 × 1,66 × 1,83 |
| Garde au sol | 0,29 | 0,21 | 0,25 | 0,36 |
| Débattement av (compr. + détente) | 0,14 + 0,10 | 0,09 + 0,06 | 0,16 + 0,09 | 0,26 + 0,18 |
| Débattement ar | 0,15 + 0,10 | 0,10 + 0,06 | 0,17 + 0,10 | 0,28 + 0,18 |
| Suspension av / ar | triangles / triangles | triangles / bras, pont rigide | triangles / bras, pont rigide | triangles / bras tiré |
| Moteur | monocylindre 695 cm³, 35 kW | mono 270 cm³, 16 kW | mono 449 cm³, 32 kW | bicylindre 999 cm³, 80 kW |
| Transmission | variateur, H L R N P | variateur, avant, R | 5 rapports, R | variateur, H L R N P |
| Roues motrices | 2 ou 4, blocage avant | 2 | 2 | 2 ou 4, blocages avant et arrière |
| Vitesse maximale | 105 (L : 45) km/h | 65 | 115 | 122 (L : 48) |
| Centre de gravité à vide (y, z) | 0,50 ; +0,02 | 0,43 ; +0,02 | 0,42 ; +0,03 | 0,60 ; +0,15 |
| Selle ou assise (y, z) | 0,90 ; +0,20 | 0,80 ; +0,18 | 0,81 ; +0,20 | 0,62 ; +0,22 (x ±0,34) |
| Poignées ou volant | ±0,36 ; 1,16 ; −0,22 | ±0,34 ; 1,03 ; −0,20 | ±0,37 ; 1,05 ; −0,24 | volant −0,34 ; 0,95 ; −0,24 |
| Repose-pieds | ±0,38 ; 0,40 ; +0,02 | ±0,34 ; 0,33 ; +0,02 | ±0,36 ; 0,32 ; +0,04 | pédalier −0,34 ; 0,42 ; −0,68 |
| Treuil (sortie du câble) | 0 ; 0,46 ; −0,98 | — | — | 0 ; 0,60 ; −1,42 |

### 5.3 Ce que les essais exigent (`tests/test_quad.js`)

- Posé au repos sur le plat, ou frein serré à 30° : moins de 1 cm de dérive en 10 s, aucune vibration. Sans moteur, l’énergie ne monte jamais.
- Vitesses maximales de la fiche à 6 % près ; Sanglier 0 à 50 km/h en 4 à 5,5 s ; arrêt depuis 50 km/h sur terre en 14 à 21 m.
- Pente sur terre sèche, départ arrêté : Sanglier en 2RM entre 17 et 25°, en 4RM entre 28 et 36° ; sur roche sèche, 4RM bloqué et pilote penché : 38° au moins,
  et il se retourne en arrière quelque part avant 50°.
- Table basculante : le Sanglier bascule sur le côté entre 33 et 42°, plus tard si le pilote se penche vers l’amont.
- **Croisement de ponts** (bosses alternées de 35 cm sur une montée de 8°) : bloqué en 2RM, bloqué en 4RM ouvert, **passe** avec le blocage avant.
- **Marche** de 25 cm au pas : 2RM échoue, 4RM passe ; à 60 cm, personne ne passe.
- **Bourbier** de 10 m : 2RM s’y plante, gaz à fond en 4RM on s’enterre, en courte et en douceur on passe ; planté, le treuil sort de là.
- Gué de 60 cm : passe ; 1,1 m : le moteur se noie. Tonneau à 40 km/h dans un dévers : le véhicule finit immobile et le dit (`v.retourne`).
- Même résultat à 30, 60 ou 120 images par seconde ; mêmes ordres, même trajectoire. Moins de 0,6 ms de calcul par image pour un véhicule.

### 5.4 Aides (`aider`)

`assiste` : le pilote se penche seul (vers l’amont, vers l’intérieur du virage, debout dans les chocs), direction filtrée selon la vitesse, gaz modérés quand une
roue s’emballe, maintien en pente, retournement évité si possible ; vitesse conseillée sur les pistes. `normal` : posture automatique, gaz et direction bruts,
maintien en pente. `realiste` : rien, sauf la posture automatique tant que le joueur ne la prend pas en main.
Le mode de transmission et la gamme restent **toujours** au joueur ; en assisté, une phrase et un bouton qui bat les conseillent au bon moment.

`pas` avance par sous-pas fixes et garde le reste ; les champs publiés (`v.x`, `v.q`, roues) sont interpolés entre les deux derniers sous-pas : l’image ne tremble pas,
quelle que soit sa cadence. `v.evenements` est vidée au début de chaque `pas`, ses objets sont réutilisés.

## 6. L’image

### 6.1 Budget par image (iPhone, qualité normale)

180 appels, 350 000 triangles, 160 Mo de textures, 6 ms de JavaScript, aucun objet créé dans la boucle.

| Poste | Appels | Triangles | Textures |
| --- | --- | --- | --- |
| Monde commun (relief lointain, mer, ciel) | 45 | 45 000 | 60 Mo |
| Décor commun (maisons, forêts au loin, nuages) | 15 | 25 000 | 8 Mo |
| Sol proche (`quad-decor`) | 12 | 60 000 | 45 Mo |
| Eau, poussière, boue, traces | 8 | 8 000 | 4 Mo |
| Roches et plantes (`quad-nature`) | 28 | 95 000 | 14 Mo |
| Véhicule et pilote | 10 | 42 000 | 12 Mo |
| Autres véhicules | 12 | 25 000 | — |
| Ombres | 35 | 50 000 | 16 Mo |

On allège dans cet ordre : résolution, herbe, distance des arbres, ombres. **Jamais la physique, jamais les commandes.**

### 6.2 Le monde commun sous le terrain fin

`monde.js` et `decor.js` ne changent pas d’une ligne. `quad-decor.js` prépare une copie superficielle de `donnees` : nœuds du relief à 32 m abaissés de 30 m
à l’intérieur du carré (le bord reste, pour le raccord), végétation et densité bâtie effacées dans le carré, photos lointaines réduites (`donnees.image` enveloppé).
Il ajoute ses propres niveaux dans `GG.sim.monde.qualites` et `GG.sim.decor.QUALITES` (`quad-eco`, `quad-normale`, `quad-haute`), crée le monde avec `sansDecor`,
remplace `m.hauteur` par le terrain fin à l’intérieur du carré, puis crée le décor avec les parties utiles seulement.

### 6.3 `js/sim/quad-decor.js` → `GG.sim.quadDecor`

```
quadDecor.creer({THREE, renderer, scene, donnees, paquets, sol, qualite, heure, meteo, depart, progres}) → Promise<D>
D.monde                     le monde commun, tel que rendu par monde.js
D.habiller(mat, options)    brume, ombres du relief, des nuages et des arbres : à passer à tout matériau posé dans la scène
D.maj(dt, camera, sujet)    une fois par image, après la physique
D.roue(i, etat, vehicule)   nourrit poussière, boue, eau, cailloux et traces d’après v.roues[i]
D.effet(nom, x, y, z, force, dx, dy, dz)      'poussiere' | 'boue' | 'eau' | 'cailloux' | 'fumee' | 'feuilles' | 'etincelles'
D.phares(x, y, z, dx, dy, dz, force)          D.preparer(x, z) → Promise     D.stats()     D.detruire()
```

- Sol proche : anneaux de grille emboîtés, lus dans la texture de hauteurs ; pas de 12,5 cm autour du véhicule, 32 m au bord du carré ; hauteurs de la fenêtre fine
  au centre, du relief à 1 m ensuite. Au-delà de 250 m, les forêts se lisent en relief dans le maillage lui-même.
- Matières : textures photographiques CC0 en tableau, mélange par la hauteur, projection à trois axes sur les parois, teinte et grandes taches prises à la photo aérienne.
- Ornières et terre fraîche : elles viennent de la fenêtre fine (géométrie, normale, humidité), pas d’un autocollant.
- Eau : surface à la hauteur donnée par le sol, courant, transparence selon la profondeur, écume aux pierres, gerbes sous les roues.

### 6.4 La nature : `js/sim/quad-fenetre.js` et `js/sim/quad-nature.js`

```
quadFenetre.creer({THREE, renderer, sol}) → W        la fenêtre fine sur la carte graphique, partagée par le sol et la nature
W.tH (R32F 512², hauteur)  W.tN (RGBA8, comme F.N)  W.tT (R8, nature)     tores : texel (i & 511, j & 511) = point (i, j) compté depuis (x0, z0), pas 12,5 cm
W.uniformes {uFenH, uFenN, uFenT, uFenO (x0, z0, pas, 512), uFenC (coin i, j, validité)}   W.maj(ms) → blocs envoyés   W.detruire()

quadNature.creer({THREE, renderer, scene, monde, sol, paquets, habiller, qualite, fenetre:W}) → Promise<n>
n.maj(dt, camera, sujet)   n.pousser(x, z, r, force)  (l’herbe et les buissons se couchent sous les roues)   n.stats()   n.detruire()
```

Placement tiré du sol (`S.plantesDe`, `S.rochesDe`, `S.objets`) : ce que l’on voit est ce que l’on heurte. Trois niveaux de détail, fondus sans saut ; au loin, des images
(imposteurs) fabriquées au chargement à partir des mêmes modèles. Les roches portent la matière du sol voisin (mêmes textures en tableau), plus leur propre carte de
normales et de creux. L’herbe rase est semée par la carte graphique, d’après la fenêtre fine.

- `nature/roches.bin` : `meta.roches [{id, nature, a, b, c (m), niveaux:[{v, nv, i, ni}], empreinte}]` ; sections `pos` u16×3, `nor` u8×2, `uv` u16×2, `ix` u16,
  `empreintes` u8 32² par roche (0 : hors de la roche ; 255 : sommet). Image grise `nature/roches.webp` (normale x, normale y, creux, hauteur).
- `nature/plantes.bin` : `meta.plantes [{essence, variantes:[{h, r, niveaux:[…]}]}]` ; sections `pos`, `nor`, `uv`, `ix` et `vie` u8×2 (souplesse au vent, ombre propre).
  Images `nature/plantes.webp` (couleur et détourage) et `nature/plantes-relief.webp` (grise : normale x, normale y, translucidité, rugosité).

### 6.5 Modèles : `data/quad/vehicules/<id>.bin` (GGP1) et `js/sim/quad-modeles.js` → `GG.sim.quadModeles`

```
quadModeles.creer(id, {THREE, paquets, habiller, qualite, couleur, pilote:bool, passager:bool, loin:bool}) → m
m.groupe   m.maj(v, dt)   m.phares(k)   m.salir(boue 0..1, poussiere 0..1)   m.reperes {oeil, casque, treuil, phares…}   m.octets   m.detruire()
```

Un véhicule est **un seul maillage à os rigides** (chaque sommet suit une pièce) et un petit maillage transparent : 2 ou 3 appels de dessin.
Pièces (os), mêmes noms partout : `caisse`, `guidon` ou `volant`, et pour chaque roue k = `avG avD arG arD` : `roue_k`, `moyeu_k`, `triHaut_k`, `triBas_k`
(ou `bras_k`, ou `brasAr` pour un pont rigide), `amortoHaut_k`, `amortoBas_k`, `ressort_k`, `biellette_k`, `cardan_k` ; `treuil`.
Sections : `pos` u16 ×3 (dans `meta.boite`), `nor` u8 ×2 (octaèdre), `uv` u16 ×2, `os` u8, `liv` u8 (part de la couleur de livrée), `met` u8 (métal),
`lum` u8 (0 rien, 1 phares, 2 feux arrière, 3 écran), `ix` u16, et les mêmes suffixées `L` pour le modèle de loin.
`meta` : `{id, boite, pieces:[{nom, parent, pivot:[x,y,z], axe:[x,y,z], bout:[x,y,z], sur}], reperes:{mainG, mainD, piedG, piedD, assise, oeil, treuil, phareG, phareD, feuG, feuD…},
lots:[{materiau:'plein'|'verre', debut, n}]}`, tout dans le repère du véhicule au repos. `axe` : charnière ; `bout` : l’autre attache au repos (rotule d’un triangle, bas d’un
amortisseur, croisillon extérieur d’un cardan) et `sur` la pièce qui la porte. L’image oriente chaque pièce de son pivot vers son bout : bras, amortisseurs et cardans suivent la roue.
Cartes cuites par véhicule : `<id>-couleur.webp` (1 024² opaque ; les zones de livrée y sont peintes en gris clair, multipliées par la teinte choisie) et
`<id>-relief.webp` (2 048² **gris**, quatre quarts : normale x, normale y, occlusion, rugosité).
Pilote : `pilote.bin`, maillage à 20 os (quatre poids par sommet), posé par cinématique inverse : mains aux poignées, pieds aux repose-pieds, bassin selon
`v.pilote`, tête qui garde l’horizon. Triangles : quad 24 000, buggy 30 000, pilote 9 000 ; de loin 3 000 et 1 200.

## 7. Commandes et affichage

- Direction : téléphone incliné comme un guidon (réglage d’office) ou pouce gauche. Pièces communes `commandes.js` et `inclinaison.js`, type `voiture`.
- **Gaz et frein progressifs** : le doigt posé sur la pédale commune dose par sa hauteur (`quad-jeu.js` lit la position du doigt sur l’élément de `commandes.js`).
- Marche arrière : à l’arrêt, relâcher puis tenir le frein une demi-seconde.
- Boutons (48 px au moins) : transmission `2RM → 4RM → BLOC`, gamme `H / L`, treuil (visible quand il sert), vue, pause. Le blocage arrière du buggy vient avec `BLOC`.
- Posture : automatique ; en réaliste, l’avant-arrière du téléphone peut la commander (réglage).
- Affichage, verre sombre, coins et bords seulement : vitesse, rapport, mode ; **inclinomètre** (roulis, tangage, seuil qui rougit) ; **quatre roues** qui
  s’éclairent quand elles patinent ou décollent, avec les blocages dessinés ; flèche et distance du prochain passage ; un seul message à la fois, en haut.
- Vues : poursuite, franchissement (basse, près des roues), pilote, dessus.

## 8. Missions, sorties libres, progression

- Table légère dans `js/games/quad.js` : `CHAPITRES [{id, nom, carte?, etoiles (pour l’ouvrir)}]` et `MISSIONS [{id, chapitre, nom, carte, vehicule, heure, meteo, texte, objectifs:[3
  phrases], minutes}]`. Tracés, obstacles et règles dans `js/sim/quad-missions.js`, pur calcul, avec les mêmes identifiants, essayés dans Node par un pilote simulé
  (`tests/outils/pilote-quad.js`) qui doit **réussir chaque mission**.
- Trois étoiles = trois objectifs montrés avant de partir ; la première est toujours « Mission accomplie ». Échec doux, reprise immédiate au dernier passage.
- Sortie libre : terrain, véhicule, couleur, départ, heure, temps ; chronos avec fantôme ; « Chacun son tour » pour jouer à plusieurs sur un seul téléphone.
- `localStorage['gg-quad']` : `{m:{id:{e:[0|1,0|1,0|1], s, t, n}}, chronos:{parcours:{t, v, f}}, reglages:{…}, libre:{…}, vus:{…}, sorties:n, km:n}`, toujours relu avec méfiance.

| Chapitre | Missions (id : nom, terrain, véhicule) |
| --- | --- |
| `ecole` École 4×4 | `premiers-tours` : Premiers tours, barnabe, grillon · `quatre-roues` : À quatre roues, barnabe, sanglier · `gamme-courte` : Courte et doucement, barnabe, sanglier · `ponts-croises` : Les ponts croisés, barnabe, sanglier · `treuil` : Au bout du câble, esteron, sanglier |
| `franchir` Franchissement | `lapiaz` : Le lapiaz, barnabe, sanglier · `escalier` : L’escalier de pierre, barnabe, tarasque · `pierrier-rouge` : Le pierrier rouge, esterel, sanglier · `gue` : Le grand gué, esteron, sanglier · `bourbier` : Le bourbier des Iscles, esteron, tarasque |
| `randonnee` Randonnée | `tour-plateau` : Le tour du plateau, barnabe, sanglier · `balcon` : Le balcon sur la mer, esterel, grillon · `remontee` : La remontée de l’Estéron, esteron, tarasque · `nuit-monges` : Nuit au col des Monges, esterel, sanglier |
| `chronos` Chronos | `speciale-barnabe`, `speciale-esterel`, `speciale-esteron` : une spéciale par terrain, sauterelle ou tarasque · `rivaux` : Trois contre la montre, esterel, sauterelle |
| `secours` Coups de main | `depannage` : Le buggy en panne, esteron, sanglier · `berger` : Le foin du berger, barnabe, sanglier · `citerne` : La citerne des pompiers, esterel, tarasque · `colis` : Le colis de Nougueiret, barnabe, sauterelle |
| `trial` Trial | `trial-1` à `trial-5` : zones à portes, de facile à terrible, sanglier puis tarasque |

### 8.1 Lancement

```
GG.sim.quadJeu.lancer({
  mission: id | null,
  libre: {carte, vehicule, couleur, depart, heure, meteo, jeu:'balade'|'chrono', parcours} | null,
  tour: {nom, rang, sur, meilleur:{nom, t}} | null,                         « Chacun son tour »
  reglages, donnees (décor commun, par charge.js), paquets (par quad-charge.js), accord (inclinaison), fantome, qualite, echelleFixe, allegee,
  noter(res), regler(cle, valeur), surFin(res) })
res = {mission, reussi, etoiles:[0|1,0|1,0|1], temps (s), penalites, distance (m), quitte:bool, stats:{vmax (km/h), air (s), tonneaux, treuil, patine (s)}, fantome}
```

Réglages : `commande 'incliner'|'doigt'`, `sensibilite` 0,5..1,6, `aide 'assiste'|'normal'|'realiste'`, `boite 'auto'|'manuelle'`, `posture 'auto'|'incliner'`, `qualite
'auto'|'eco'|'normale'|'haute'`, `vue 'poursuite'|'franchir'|'pilote'`, `gaucher` bool, `son` 0..1, `musique` bool, `vibre` bool, `unite 'kmh'`.

## 9. Chargement et hors ligne

```
GG.sim.quadCharge.poids(carte?) → Promise<{octets, manquants, vide}>       tout le jeu, ou ce qu’il faut pour une carte
GG.sim.quadCharge.jeu({carte, vehicules:[ids], signal, progres(fait, total, texte)}) → Promise<paquets>
paquets = {json(chemin), tampon(chemin) → ArrayBuffer, image(chemin) → ImageBitmap|Image, table}       chemins relatifs à data/quad/, déjà en mémoire ou dans le cache
GG.sim.quadCharge.effacer()
```

- Cache à lui (`gggames-quad-1`), adresses versionnées par la taille (`?v=octets`, table `quad.json`), 25 s de patience par fichier, trois essais, reprise après coupure, ménage
  des anciennes versions. D’abord ce que demande la carte choisie ; le reste se complète ensuite, sans gêner.
- Le décor commun, three.js et les scripts viennent de `charge.js` (`SCRIPTS.quad`, `GLOBAL`), sans les postes de pilotage de l’avion.
- `sw.js` garde ce cache et laisse passer les demandes marquées du chargeur. Hors ligne, tout ce qui a été chargé se joue ; le reste le dit clairement.

## 10. Fichiers

| Fichier | Rôle |
| --- | --- |
| `js/games/quad.js`, `css/games/quad.css` (préfixe `qd-`) | tuile, menu, missions, progression |
| `js/sim/quad-relief.js` | décodeur du relief laser |
| `js/sim/quad-sol.js` | terrain : hauteurs, natures, ornières, objets, eau |
| `js/sim/quad-physique.js` | conduite |
| `js/sim/quad-decor.js`, `js/sim/quad-nature.js`, `js/sim/quad-modeles.js` | image |
| `js/sim/quad-missions.js`, `js/sim/quad-jeu.js` (préfixe `qj-`), `js/sim/quad-sons.js`, `js/sim/quad-charge.js` | partie, affichage, sons, chargement |
| `outils/quad/` | fabrication des données (Python, Blender) |
| `tests/test_quad.js`, `tests/test_quad_physique.js`, `tests/browser/test_quad.js`, `tests/outils/pilote-quad.js` | essais |
