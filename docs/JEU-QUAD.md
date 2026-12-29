# Crampons : quads et buggys 4×4 dans la vraie Côte d’Azur

Cahier du jeu `quad`. Il complète `docs/V2-GUIDE.md` (code et textes) et `docs/JEUX-3D.md` (socle 3D), qui restent la règle.
Tout ce qui est écrit ici est un **contrat** entre fichiers : on ne le change pas dans son coin, on le corrige ici d’abord.

## 1. Ce que l’on fait

Un vrai simulateur de tout-terrain, jouable sur un iPhone tenu à deux mains : on roule, on franchit, on se plante, on se treuille.
Trois terrains réels au relief laser de l’IGN (un point tous les 50 cm), quatre véhicules originaux aux proportions et à la mécanique réelles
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
| `barnabe` | Plateau de Saint-Barnabé | −15 360 | −12 288 | 870 à 1 210 m | calcaire blanc, lapiaz, terre rouge, herbe rase, pins | franchissement, trial |
| `esterel` | Massif de l’Estérel | −23 040 | 16 896 | 10 à 410 m | roche rouge, pistes de crête, maquis, vue sur la mer | randonnée, spéciales |
| `esteron` | Vallée de l’Estéron | −4 608 | −19 968 | 95 à 730 m | galets, sable, vase, forêt, bras de rivière | gués, bourbier, treuil |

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

Chaque nature porte : `id`, `nom`, `dur`, `mu` et `muG` (pneu qui tient, pneu qui glisse, au sec), `pousse` (ce que les crampons y gagnent quand la roue pousse, § 5.1), `mouille` (facteur sous la pluie), `c` (kPa), `phi` (degrés), `K` (m), `kz` (raideur
d’enfoncement), `n`, `fond` (m, où cela redevient ferme), `roule` (résistance), `creuse` 0..1 (facilité à creuser une ornière), `couleur`, `poussiere` 0..1, `eclat` 0..1 (boue, eau projetées), `son`.

### 3.2 Données (`data/quad/`, produites par `outils/quad/`)

- `quad.json` : `{version, cartes:{id:{nom, x0, z0, cote}}, fichiers:{chemin: octets}, v:{chemin: huit signes}}`. La table des matières, seule adresse sans version ; écrite par
  `outils/quad/table.py`, qui pèse les fichiers présents. `v` : le début du SHA-1 de chacun. Il entre dans l’adresse : un fichier refait au même poids n’est plus pris pour l’ancien, et un
  fichier inchangé ne se retélécharge jamais. **Relancer `table.py` après le dernier fichier de données**, sinon le terrain est refusé.
- `cartes/<id>-relief.bin` : relief laser 2 561 × 2 561 nœuds (1 m, nœud 0 en `(x0, z0)`), ondelettes et codage arithmétique. Erreur visée 3 cm, plus fine
  près des pistes ; le lissage qui efface les triangles du sol sous la forêt n’écarte jamais le relief du laser de plus de 0,3 m hors du lit de la rivière. Sous les
  routes, les pistes et les chemins, les petits ponts et les buses sont remblayés (creux de moins de 12 m et de plus de 0,3 m sous la corde) et l’on ne dépasse jamais
  45 % sur deux mètres, ni en long ni en dévers ; les sentiers, eux, gardent leurs marches. Une voie a sa largeur entière : le talus qui la mordrait est taillé, le bord qui
  s’écroule remblayé. Les rochers que le modèle de terrain de l’IGN a rabotés sont rendus à leur hauteur (modèle de hauteur, photo et
  échos du laser : jusqu’à 5,6 m à Saint-Barnabé, 8 m dans l’Estérel) : là, le relief s’écarte exprès du modèle de terrain ; ni buisson, ni toit, ni bateau, ni
  voiture n’en est un. Décodé par `js/sim/quad-relief.js` : `GG.sim.quadRelief.decoder(tampon, {surPart(0..1), fin (§ 3.4)}) → Promise<{n:2561, pas:1, unite, zero, h:Int16Array}>`
  (hauteur = zero + h × unite), par tranches d’une dizaine de millisecondes, en rendant la main. Un fichier abîmé est refusé (somme de contrôle).
- `cartes/<id>-sol.bin` (GGP1 ; le lecteur commun `outils.lirePaquet` ne connaît que u8, u16 et i16), sections : `nature` u8 1 281² (nœuds à 2 m, n° du § 3.1),
  `humide` u8 641² (4 m), `arbres` u8 641² (hauteur de la végétation, 0,125 m par pas), `famille` u8 641² (essence, § 3.3), `eau` i16 641² (altitude de l’eau en
  5 cm, −32 768 : à sec), `courant` u8 641² × 2 (0,1 m/s par pas, 128 = nul), `pistes` u16 × 3 (x et z depuis le coin, largeur ; 5 cm par pas ;
  largeur : ce que l’on voit rouler sur la photo à 20 cm, au moins 1,5 m pour un sentier, 2 pour un chemin, 2,6 pour une piste à Saint-Barnabé et 4,2 ailleurs, 3,4 pour une route) avec
  `meta.pistes [{nom, nature, classe, difficulte, debut, n}]` (en points ; `classe` : `route`, `piste` empierrée, `chemin` ou `sentier` ; `difficulte` de 1, tout le
  monde y passe, à 5, franchissement, d’après les pentes, le dévers, la largeur et la rudesse, 3 au moins pour un sentier, 4 dès qu’un endroit dépasse 50 % : ne pas y faire passer un trajet facile ni un départ), `murs` u16 × 7 (x, z, cap en 0,01°, l, L, y0, y1 en 5 cm), `meta.lieux [{nom, x, z}]`,
  `meta.departs [{id, nom, x, z, cap}]`, `meta.limite [[x, z], …]` (contour roulable). Une section à plusieurs valeurs est rangée **par plans** (tous les x, puis
  tous les z, puis toutes les largeurs…) : avec np points, x = `pistes[k]`, z = `pistes[np + k]`, largeur = `pistes[2·np + k]` ; courant : 641² valeurs vers l’est,
  puis 641² vers le sud. x et z des pistes et des murs se comptent depuis le coin (x0, z0) ; ceux de `lieux`, `departs` et `limite` sont ceux du monde.
  Là où deux pistes se rejoignent, le bout de l’une est posé sur l’axe de l’autre (ou sur son bout). Celles qui restent à plus de 30 m hors de la limite ne sont
  pas rangées (la carte des natures les montre). `meta.ponts [{nom, x1, z1, y1, x2, z2, y2, largeur}]` (monde) :
  vrais tabliers de la rivière, d’une culée à l’autre, y = dessus de la chaussée ; le relief passe dessous et les pistes s’arrêtent aux culées. On roule dessus **et** on passe dessous (§ 4, les ponts ; § 6.3, `quad-ponts.js`).
  Murs : `cap` est la direction du grand côté L (0 = nord, 90 = est), l la largeur en travers ; `meta.nMurs` leur nombre (0 : section d’une seule valeur). Les
  `meta.nMaisons` premières boîtes sont celles que le décor commun dessine déjà ; les suivantes, cabanons, serres, ailes de maisons, tout ce qui dépasse 12 m², ont la couleur de
  leur toit dans la section `toits` (u16, rouge 5 bits, vert 6, bleu 5, une par boîte) et sont à dessiner ; `meta.caches` : numéros, dans `data/cote-azur/batiments.bin`, des
  boîtes communes que d’autres remplacent parce qu’elles barraient une rue : à ne pas dessiner.
  Section **facultative** `affleure` (étape du même nom dans `outils/quad/terrain.py`) u8 n² × 2, par plans, n = 321 (nœuds à 8 m : 100 Ko pour les trois cartes en 9 paliers) ou 641 (4 m) : part de roche nue
  (clarté de la photo là où l’infrarouge ne montre pas de vert), puis part de verdure (infrarouge), 0..255 = 0..100 % ; relevée autour des natures 0, 1 et 2 ;
  zéro dans les deux plans : pas de mesure (ombre, ou pas de roche autour). C’est elle qui dit combien de dalles percent, et si l’on trouve entre elles de l’herbe
  ou de la terre pâle ; sans elle, ou sans mesure, `quad-sol.js` l’estime d’après les natures voisines. (Ne pas l’appeler `roche` : ce nom est pris dans la carte décodée.)
- `cartes/<id>-photo.webp` : photo aérienne du carré, 2 048², nord en haut.
- `matieres/couleur.webp` : planche opaque de carreaux 512² (vraie couleur) ; `matieres/relief.webp` : planche **grise**, quatre carreaux par matière (normale x, normale y,
  hauteur, rugosité). Ordre et échelle dans `matieres/matieres.json` `[{id, natures:[n°], taille (m), moyenne:[r,g,b], …}]`. Avec v = octet / 255 : normale
  `n.xy = (2v − 1) × normale`, y vers le haut de l’image, `n.z = √(1 − n.x² − n.y²)` ; hauteur en mètres `(v − 0,5) × relief` ; rugosité v, moyenne `rugosite`.
  `couleur:[x, y]` et `donnees:[[x, y] × 4]` : coins des carreaux 512² dans les planches (à lire, jamais à supposer : une marge les sépare). `moyenne` : albédo moyen **linéaire** du carreau.
  `moyennes {carte:[r, g, b]}`, facultatif : la même, pays par pays, là où l’empierrement change de couleur (gravier rose ocré de l’Estérel, crème ailleurs) ; elle passe avant `moyenne`,
  et sur les pistes avant la teinte de la photo, qui y est surexposée et ne dit plus que les nuances de l’une à l’autre.
  `hd {taille}`, facultatif : la taille du carreau de la haute finesse (§ 3.4), là où elle n’est pas celle de la base ; seul le bois en a une, 1,5 m.
  Une ligne à `paroi:[n° de la roche qu’elle habille]`, sans `couleur` ni `donnees`, est une falaise : elle n’existe que dans la haute finesse (« Parois », § 6.3), et sa `moyenne` est la couleur que le jeu lui donne.
  Chaque carreau se raccorde à lui-même sur ses quatre bords. Le fil du bois suit x. La boue est déjà mouillée : ne pas la foncer deux fois.
- `nature/roches.bin`, `nature/plantes.bin` et leurs images. `vehicules/`. `CREDITS.md`. Fichiers `…-fin.bin` et `…-hd.bin` : § 3.4.

**Aucune donnée dans la couche alpha d’une image** : l’iPhone la prémultiplie. L’alpha ne sert qu’à détourer les feuillages. Les données (normales, rugosité, hauteur,
occlusion) vont dans des planches grises, où WebP garde toute la finesse, et sont assemblées en textures RGBA sur la carte graphique, au chargement.

### 3.3 Essences (`quadSol.ESSENCES`)

`0 rien, 1 pin d’Alep ou sylvestre, 2 pin maritime ou parasol, 3 chêne vert, 4 chêne blanc, 5 olivier, 6 cyprès, 7 peuplier ou saule (rivière), 8 arbousier et
grand maquis, 9 ciste et romarin, 10 genêt, 11 buis et genévrier, 12 herbes hautes, 13 roseau`. Jusqu’à 7 : un tronc, qui arrête un véhicule. Au-delà : un buisson,
que l’on traverse en le couchant.

Poids de la base (sans le § 3.4) : cartes 4,25 Mo ; matières 1,1 ; roches et plantes 1,25 ; les quatre machines 2,5 ; pilote 0,54 ; ciel 0,2. **Jamais plus de 10 Mo** (9,9 le 26 décembre).

### 3.4 La haute finesse (décision du propriétaire, 23 décembre 2026)

La limite de 10 Mo est levée : **100 Mo au plus pour tout le jeu, téléchargés carte par carte.** Ce qui compte encore, c’est la mémoire et la fluidité de l’iPhone (§ 6.1),
qui ne bougent pas. Le jeu se charge en deux étages.

**Le sol, pour tout le monde.** Un seul terrain physique, le même sur tous les appareils : les fantômes, les chronos et les missions en dépendent.
`cartes/<id>-fin.bin` (5 Mo au plus, GGP1 ou codage de `quad-relief.js`) complète la base et vient toujours avec sa carte :
relief laser à **50 cm** et natures à **1 m**. `quadRelief.decoder(relief, {fin: tampon, surPart})` ajoute à la carte décodée
`fin = {n: 5121, unite, e: Int8Array}` : au nœud `(i, j)` compté tous les 50 cm, hauteur = prévision + `e[j·n + i] × unite`, où la prévision est le nœud à 1 m quand i et j sont pairs,
et sinon l’interpolation à quatre points `(−1, 9, 9, −1) / 16` des nœuds à 1 m voisins, axe par axe (bords recopiés) ; `fin.nature` u8 2 561² (nœuds à 1 m).
Codage « GQF1 » (écrit par `outils/quad/relief-fin.js`, lu par `quad-relief.js`, § 5) : huit classes de carrés de 8 m, de 2 cm de pas sur les voies et dans la roche à la seule prévision
sous la forêt fermée. Il porte la somme de contrôle de sa base : **refaire `<id>-relief.bin` oblige à refaire `<id>-fin.bin`** (étapes « ecrire » puis « fin » de `terrain.py`), sinon il est refusé.
Les nœuds sont ceux du laser à 50 cm, demandés à l’IGN sans moyenne : une marche garde sa raideur. Seuls le goudron et les triangles sans mesure sont lissés.
Mesuré : 4,7, 4,9 et 3,2 Mo ; 0,45 à 0,6 s de calcul et 33 Mo de tableaux en plus de la base ; écart type au laser 1,3 à 2,4 cm sur les voies, 1,2 à 1,6 cm dans la roche nue,
3 à 4,3 cm sous la forêt ; neuf marches sur dix de plus de 40 cm gardées dans la roche nue. Une falaise peut perdre jusqu’à quelques mètres sur un nœud (`e` ne dépasse pas ± 1,27 m).
À 1 m, chaque dalle du lapiaz est de la roche, l’herbe et la terre sont entre elles (à 2 m, tout y est calcaire) : à Saint-Barnabé, 38 % des nœuds changent ; ailleurs, 3 à 4 %.
`quad-sol.js` bâtit `S.base` et la fenêtre fine dessus ; sans `fin`, il se comporte comme avant.

**La haute finesse, pour l’œil seulement.** Fichiers `…-hd.bin`, facultatifs, qui embellissent quand ils sont là ; sans eux, tout marche avec la base. Rien n’y touche à la physique.

| Fichier | Contenu | Poids au plus |
| --- | --- | --- |
| `cartes/<id>-photo-hd.bin` | mosaïques WebP de carreaux de 256² : `photo20` (20 cm par point, absente sous la forêt fermée, à plus de 60 m hors de la limite et, sauf dans l’Estéron, à plus de 30 m d’une piste ou d’un passage de mission : `photo40`, plus fidèle au même poids, y prend le relais), `photo40`, `photo80`, entières ; ombres relevées, arbres clairsemés, toits, voitures et câbles effacés. `photo20` est le sol nu, `photo80` a la clarté de la photo de base, `photo40` est à mi-chemin : passer de l’une à l’autre en fondu | 13 Mo |
| `matieres/matieres-hd.bin` | deux tableaux ASTC de 16 couches de 1 024² (les 14 matières, puis les 2 parois), blocs de 8 × 8, onze tailles : `couleur` (rvb sRVB + hauteur dans l’alpha), `relief` (normale x, normale y, rugosité, creux). Ordre des couches : `fiche.matieres`. `fiche.hd[id]` `{taille, relief, normale, moyenne, rugosite, creux}` : les échelles de `matieres.json`, sauf la taille du bois, et `moyenne`, celle des blocs une fois lus, la même à toutes les tailles : **c’est par elle que l’on divise la couleur** ; `creux` : le creux moyen | 11,2 Mo |
| `matieres/maisons-hd.bin` | deux tableaux ASTC de 5 couches (crépi, vieux crépi, pierre, tuiles, bois) : `couleur` 512² (rvb sRVB + hauteur dans l’alpha), `relief` 1 024² (normale x, normale y, rugosité, creux). `fiche.couches[c]` `{id, taille, moyenne, relief, rugosite, creux}`, plus `files` et `rangs` (tuiles), `planches` (bois). Outil : `outils/quad/maisons.py` | 2,2 Mo |
| `vehicules/<id>-hd.bin`, `vehicules/pilote-hd.bin` | cartes 2 048² en ASTC : `couleur`, `relief` (normale x, normale y, occlusion, rugosité) | 3,9 Mo chacun |

Total : base et sol 27 Mo au plus (relief laser natif), haute finesse 80 Mo au plus. Premier départ : la base et le sol de la carte choisie, puis sa haute finesse si le joueur la veut.

**Format GGT1** (`js/sim/quad-images.js` → `GG.sim.quadImages`, `outils/quad/images.py`) : textures **ASTC**, que l’iPhone garde compressées dans sa mémoire graphique (en blocs
de 6 × 6 : neuf fois moins qu’en RGBA), et mosaïques d’images à lire par morceaux. L’alpha y porte des données sans danger : rien ne le prémultiplie.

```
var Q = GG.sim.quadImages, P = Q.lire(tampon)          // ou Q.lireBlob(blob) → Promise<P>, pour une mosaïque : le paquet reste sur le téléphone
if (Q.gere(THREE, renderer)) t = Q.texture(THREE, renderer, P, 'couleur', {repete:true, aniso:4})      // CompressedArrayTexture ou CompressedTexture ; sinon : images de base
Q.carreau(P, 'photo20', i, j) → Promise<ImageBitmap | null>          // null : pas de carreau ici, la mosaïque plus large suffit
```

Mesuré sur nos matières, blocs de 6 × 6 : couleur 35 dB (mieux que nos WebP de base), normales 2,6 à 7° d’erreur moyenne ; blocs de 5 × 5 : 38 dB et 2 à 5° ; de 8 × 8 : 32 dB et 3 à 9°.
À poids égal, mieux vaut une grande image en gros blocs. Sur le calcaire, 8 × 8 à 1 024² l’emporte sur 6 × 6 à 768², 5 × 5 à 640² et 4 × 4 à 512², en couleur (29,5 dB contre 27,5, 26,9 et 26) comme en
relief (10,2° contre 10,5, 11,1 et 11,6). L’encodeur ordinaire y verdit ou rosit des blocs entiers des sols presque gris, d’un à deux points de Lab : `tenir_la_teinte` (`outils/quad/matieres.py`) les refait.
Une image sans ASTC (certains ordinateurs) garde ses textures de base ; les mosaïques de photo, elles, servent partout où l’ETC2 se lit (« La photo fine », § 6.3).
`Q.gere` ne croit pas la carte graphique sur parole : il peint douze points de vrais blocs, image pleine et réduction, dans les deux formats du jeu (l’iPhone simulé d’Apple rend noires les réductions en sRVB :
son moteur les recopie par un chemin qu’un vrai iPhone ne prend pas). Son verdict vaut pour un contexte graphique : un contexte neuf repasse l’essai, un contexte perdu n’en rend aucun.

## 4. Le sol : `js/sim/quad-sol.js` → `GG.sim.quadSol` (pur calcul, marche dans Node)

```
quadSol.NATURES[n], quadSol.N = {calcaire:0, …}
quadSol.decoder({relief:ArrayBuffer, sol:ArrayBuffer, fin:ArrayBuffer, id}, {surPart, graine}) → Promise<carte>      par tranches, rend la main ; la graine (1 d’office) fixe tout le détail
                                        fin : « <id>-fin.bin » (§ 3.4). Facultatif pour les essais, jamais en jeu : le sol, donc les chronos et les fantômes, en dépend
quadSol.creer(carte, {humidite 0..1, gras 0|1, objets:[…], formes, degage, bourbiers, detail:bool}) → S      immédiat (5 à 20 ms) ; reprend la graine de la carte
quadSol.essai({hauteur:function(x,z), nature:n|function(x,z), objets:[…], ponts:[…], eau:altitude|null, detail:false}) → S      sol fabriqué pour les essais
```

`S` :

```
S.x0, S.z0, S.cote ; S.dedans(x, z, marge) → bool        S.carte : la carte décodée (le décor la relit au lieu de redécoder les paquets) ; S.graine
S.base(x, z) → m                        relief laser sans détail : passe par chaque nœud (50 cm avec « fin », 1 m sans), pente continue
S.sonde(x, z, o, y) → o                 o = {h, t, m, tasse, objet}   dessus du sol (m), nature, humidité 0..1, tassement 0..1, n° d’objet ou −1 ; y : voir « Les ponts »
S.hauteur(x, z, y) → m                  le même h, seul
S.normale(x, z, pas, n, y) → n          normale lissée sur « pas » mètres
S.eau(x, z) → altitude de l’eau ou −1e9 ; S.courant(x, z, v) → v {x, z} m/s
S.creuser(x, z, rayon, profondeur) → m  creuse une ornière (abaisse, tasse, pousse un bourrelet) ; rend ce qui a vraiment été creusé
S.vase(x, z) → m                        épaisseur de la vase, du dessus d’origine au fond ferme (0 ailleurs) ; S.bourbiers : les mares voulues par la partie
S.plantesDe(ci, cj) → P                 plantes du carreau de 32 m n° (ci, cj) compté depuis (x0, z0) : P = {n, x, y, z, h, r, cap, teinte, essence} en tableaux
                                        typés ; toujours les mêmes pour un même carreau, gardées en réserve (256 carreaux)
S.rochesDe(ci, cj) → liste d’objets     roches semées par le terrain dans ce carreau (mêmes champs que S.objets), de 0,2 à 4 m
S.preparer(ci, cj, ms) → bool           sème d’avance ce carreau, par morceaux, sans dépasser ms (à 0,3 ms près) ; rappeler le même jusqu’à vrai : plantesDe et rochesDe
                                        répondent alors aussitôt, au lieu de tout semer d’un coup (1 à 2 ms)
S.troncs(x, z, r, liste) → n            {x, z, r, h, essence} des troncs à moins de r (liste remplie sur place, sans rien créer après le premier appel)
S.murs(x, z, r, liste) → n              boîtes orientées {x, z, cap, l, L, y0, y1} (maisons, murs)
S.objets [{id, genre, x, y, z, cap, a, b, c, forme, nature, fixe}]       obstacles posés par la mission ; S.poser(o) → id, S.oter(id)
S.pistes [{nom, nature, largeur, pts:Float32Array [x, z, …]}], S.lieux [{nom, x, z}], S.departs [{id, nom, x, z, cap}]
S.fenetre                               la fenêtre fine, commune à la physique et à l’image (voir ci-dessous)
S.autreFenetre(128 ou 256) → F          la même, plus petite, pour un autre véhicule (S.sonde y lit aussi) ; F.detruire()
S.bord(x, z) → m                        distance à la limite roulable, positive à l’intérieur
S.pistePres(x, z, r, sortie) → sortie   point d’axe le plus proche à moins de r : {piste, s (abscisse, m), ecart (+ à droite), cap, largeur, x, z, nature} ; null si rien
S.surPiste(piste, s, sortie) → sortie   l’axe à l’abscisse s, mêmes champs ; S.pistes[k].longueur
S.vide(p, cote, h)  S.abrupt(p, h, pente)   p : ce que rend S.surPiste ; h : le sol en ce point. Passé le bord, à gauche (−1) ou à droite (1), le sol tombe-t-il (0 à 1) ? Ce qu’il faut s’en méfier (0 à 1,9)
S.pont(x, z, y, cap)   sur le tablier d’un pont, ou à huit mètres de ses bouts : l’allure (m/s) qui laisse tourner à la culée d’en face ; 0 : pas de pont ici. y à 1e9 : une piste finit là, y monte-t-elle ?
S.objet(id) → objet posé ou roche       S.profondeur(x, z) → profondeur d’ornière (m)       S.neuf() : efface toutes les ornières
```

`creer` accepte aussi `degage:[{x, z, r}]` (ni roche ni plante à cet endroit), `ornieres` (blocs d’ornières gardés, 256 par défaut) et `bourbiers:[{x, z, r, L, cap, fond}]` :
une mare de boue de 2 r de large sur L de long, dans le sens du cap, creuse de 14 à 18 cm, sans roche ni plante ; la vase y a 24 cm au large (ou `fond` : 30, 36 et 42 cm dans la mission `bourbier`, 60 dans la fosse du treuil) et finit en mince, 15 au plus au bord. **Un chemin humide reste portant** :
de lui-même, le sol ne met de boue dans les traces que là où la carte en met sur l’axe. Une partie qui veut un passage boueux le demande. La graine se donne à `decoder` ; en donner une autre
à `creer` refait toute la préparation d’un bloc (près d’une seconde) : jamais en jeu.

Un carreau ne porte jamais plus de 160 roches ni de 320 plantes. Sous les bois fermés, `plantesDe` donne aussi un sous-étage (essences 8, 10 et 11, jusqu’à 3,6 m de haut et
2,3 m de rayon) : il cache le ciel sans ajouter de tronc. `carte.nature` est la grille du paquet ; `carte.natureSol`, la même sans les débords des chaussées (au pas de 2 m,
elles dépassent leurs vrais bords en dents de scie) : c’est elle que suit le sol fin, et que le lointain a intérêt à suivre. Avec `fin`, le sol fin suit `carte.natureFine`,
la même au mètre (2 561²). Une essence à tronc (1 à 7) de moins de 2,2 m est un rejet : il plie comme un buisson, et `S.troncs` l’ignore. Un jeune chêne (essences 3 et 4, moins de 6,2 m) se dessine à deux, trois ou quatre tiges : le
rayon que l’on heurte est celui de la touffe, 4,5 cm par mètre de haut, et non celui d’une tige. Cinq genêts au plus sur cent buissons.

**La fenêtre fine.** Autour du véhicule, 64 × 64 m de sol au pas de 12,5 cm (512 × 512), en blocs de 64 × 64 points (8 m), rangés en tore :
le point entier `(i, j)` compté depuis `(S.x0, S.z0)` est à l’indice `((j & 511) << 9) | (i & 511)`.
`F.H` Float32Array (hauteur, m), `F.N` Uint8Array ×4 (normale x et z, 128 = 0 ; humidité ou terre fraîche ; ombre de contact au pied des objets),
`F.T` Uint8Array (nature), `F.suivre(x, z, ms) → n` calcule les blocs qui manquent, du plus proche au plus loin, dans le temps donné ;
`F.sales` : file des blocs à renvoyer à la carte graphique (`F.vide()` la vide) ; `F.pret(x, z)` ; `F.ombre(x, z)`.
`F.i0`, `F.j0` : coin du carré voulu, en points entiers (multiples de 64) ; `F.sales[0 … F.nSales − 1]` : numéros de cases du tore, la case `s` couvre 64 colonnes
depuis `(s & 7) · 64` et 64 lignes depuis `(s >> 3) · 64` ; `F.reste` : blocs qui manquent encore ; `F.N[4k + 3]` : 0 sans ombre, 255 noir ; `F.C` et `F.M` (Uint8Array) :
tassement et humidité, séparés. `F.suivre(x, z, ms, vx, vz)` regarde un peu en avant quand on lui donne la vitesse, et sème d’avance les carreaux que l’on va traverser.
La physique y lit ses hauteurs, l’image les affiche : une roue ne flotte pas et ne s’enfonce pas dans le dessin. Hors de la fenêtre, `S.sonde` calcule directement.

**Les objets** (roches, rondins, marches) ne sont pas dans la fenêtre : `S.sonde` rend le plus haut du sol et des objets, l’image les dessine en vrais modèles.
Genres : `bloc` (boîte : a largeur, b hauteur, c longueur), `rondin` (cylindre couché : a longueur, b rayon), `dome` (demi-ellipsoïde a × b × c), `rampe`
(plan incliné montant vers −z local : a largeur, b hauteur, c longueur), `forme` (roche réelle : empreinte de hauteurs `formes[forme]`, étirée à a × b × c).
`y` est le pied de l’objet, `cap` en degrés, `nature` son numéro de sol.

**Les ponts** (`S.ponts [{nom, x1, z1, y1, x2, z2, y2, largeur}]`, repris de `meta.ponts`). `S.sonde(x, z, o, y)` et `S.hauteur(x, z, y)` : `y`, facultatif, est l’altitude de ce qui demande (centre
de la roue, point de la caisse, caméra) ; sur l’emprise d’un pont, le tablier ne compte que si `y` est au-dessus de lui, ou moins de 60 cm dessous ; sans `y`, il n’existe pas. Ses parapets et
ses piles sont des boîtes de `S.murs`, avec leurs altitudes (`pont: true` ; `air: true` pour un parapet, qui n’a pas de pied au sol ; les mêmes dans `S.ponts[k].murs`), aux cotes de `quad-ponts.js`.
Les trottoirs et le séparateur du pont large (`marches`, 12 cm) comptent dans sa chaussée, avec une rampe d’un mètre vingt à chaque bout.
La fenêtre fine garde le lit de la rivière : on creuse des ornières dessous, jamais dessus. Qui roule, filme, laisse une trace ou de la poussière sur un tablier donne donc son `y`, sinon il voit le lit.

Le détail ajouté au relief laser dépend de la nature : dalles et fissures du calcaire (5 à 15 cm), autant que la photo en montre, pierres, ornières le long des
chemins (17 cm au plus dans la terre), mottes, rides de sable, galets. Une route goudronnée est remise à plat en long ; en travers aussi, ou, avec `fin`, au vrai dévers
du terrain : elle s’écarte du relief laser (`S.base`), se fier à `S.hauteur`. Graine fixe : même endroit, même bosse, partout et toujours.
Avec `fin`, le laser montre déjà tout ce qui mesure plus d’un mètre : le détail n’ajoute que le plus court, à la hauteur que la rugosité mesurée au même endroit laisse attendre. Sur les pistes, aucune bosse en travers n’est plus inventée : les vraies (revers d’eau, saignées)
gardent la hauteur du laser, et une piste rejoint la route de niveau ; un axe mal placé se corrige dans `AXES`. Dans la roche, une
marche de plus de 15 cm d’un nœud à l’autre redevient une arête franche, et aucune roche semée ne se pose en travers. Au-delà de 45°, la roche est nue et casse en bancs ;
la terre et l’herbe n’y tiennent plus que sur les vires. La nature change dans la fenêtre (terre et herbe
au fond des fissures, pierres prises dans le sol) ; au-delà de 42° de pente, terre et herbe deviennent roche nue.

## 5. La conduite : `js/sim/quad-physique.js` → `GG.sim.quadPhysique` (pur calcul)

```
quadPhysique.VEHICULES[id]                fiche ; quadPhysique.preparer(id, options) → constantes
v = quadPhysique.creer(id, sol, {x, z, cap, vitesse, pression:'normale'|'basse', charge (kg), passager:bool, detail:'leger'})      'leger' : véhicules des autres, trois fois
                                                                    moins de calcul ; rien n’est tiré au hasard, donc pas de graine
quadPhysique.aider(v, joueur, reglages, dt, ordres) → ordres        une fois par image
quadPhysique.pas(v, ordres, dt)                                     sous-pas fixes (1/240 s ou mieux), dt 0..0,1
quadPhysique.replacer(v, {x, z, cap, vitesse, y}) ; .redresser(v)   sur ses roues, sans à-coup ; y, facultatif : sur un pont, ou dessous (sans y : du même côté du tablier) ; redresser
                                                                    se pose à côté si l’on n’y tient pas
quadPhysique.immobiliser(v)      net, là où elle est : plus une vitesse, roues et moteur compris (au ralenti) ; en l’air, elle retombe d’aplomb. Au retour d’un téléphone verrouillé en roulant (§ 8.3)
quadPhysique.accrocher(v, {x, y, z} | {vehicule:w}) → bool ; .decrocher(v)      treuil (le câble tire aussi l’autre véhicule)
quadPhysique.toucher(v, w, retard) → bool                           avant pas, pour chaque véhicule proche : contact doux (§ 8.3)
```

`joueur` = `{direction −1..1 (+ droite), gaz 0..1, freins 0..1, arriere:bool, mode:'2rm'|'4rm'|'bloque', blocageAr:bool, gamme:'H'|'L', treuil −1|0|1,
penche:{avant −1..1, cote −1..1}, debout:bool, monter, descendre, pousser:bool (en quad : il descend et pousse)}` ; `ordres` a la même forme, après les aides, plus
`parking`, `neutre` (bool), `boite` et `dosage` (part gardée du frein arrière, 0..1 ; −1 : selon ce que l’arrière porte).
`pas(v, null, dt)` : personne aux commandes, le véhicule freine et se tient. Les objets rendus et publiés sont toujours les mêmes : les lire, ne pas les garder.
`tient` (m/s : le choc qui désarçonne), `rattrape` et `pese` (0..1, § 5.4). `reglages` = `{niveau:'assiste'|'normal'|'realiste', boite:'auto'|'manuelle', seul:bool}` (`seul` : § 5.4).

État lisible (unités SI, angles en degrés pour `cap`, `tangage`, `roulis`) :

```
v.x v.y v.z           origine du repère du véhicule (§ 2)     v.q {x,y,z,w}   v.v {x,y,z} vitesse du centre de gravité   v.w {x,y,z} rotation, repère caisse
v.cap v.tangage v.roulis v.vitesse (m/s, vers l’avant) v.auSol (nombre de roues) v.air (s depuis le décollage) v.retourne (s passées couché ou sur le toit)
v.roues[i] = {x,y,z centre (monde), course (m, + = comprimée, 0 = repos), braquage (rad), angle (rad), omega, charge (N), glisse −1..1+, derive (rad),
              enfonce (m, vraie profondeur sous le sol d’origine), contact:bool (dans la vase, où une roue lancée flotte d’un appui à l’autre : vrai si elle y a touché depuis moins de 0,1 s), nature, moteur (N·m), patine 0..1, nx,ny,nz normale, px,py,pz point de contact, eau 0..1}
v.moteur = {tours, regime 0..1, charge 0..1, marche, noye 0..1}   v.boite = {rapport:'P'|'R'|'N'|'L'|'H'|1..5, gamme, ratio}
v.transmission = {mode, avant:bool bloqué, arriere:bool bloqué, engage 0..1, auto:bool : la machine a engagé ses ponts d’elle-même (§ 5.4)}
v.pilote = {avant, cote, debout, appui (m, < 0 : ses jambes fléchissent), ejecte:bool, apied 0..1 (descendu, il pousse)}
v.treuil = null | {x,y,z, longueur (à vol d’oiseau), cable (déroulé ; plus long : il pend), force (N), sens, tendu:bool}   v.freins 0..1 (après les aides : les feux)
v.eau = {profondeur, flotte 0..1}   v.evenements = [{t:'choc'|'saut'|'reception'|'touche'|'cale'|'noye'|'ejecte'|'retourne'|'plante', force, x,y,z, roue, duree}]
v.conseil (§ 5.4) ; avec 'recule' ou 'avance', v.bute : ce qui le retient, 'arbre', 'mur', 'rocher' ou ''   v.effort −1..1 (ce que le guidon renvoie dans les mains)   v.racle 0..1 (le ventre ou l’arceau frotte)
v.allure (m/s, en assisté : l’allure qui passe les prochains virages et les bosses de la piste ; 40 : rien devant, 0 : hors piste)
```

Événements, `force` en m/s : `choc` et `touche` (la caisse), vitesse absorbée, la même contre un rocher, un mur ou un tronc ; `reception`, vitesse d’enfoncement à l’arrivée (`duree` : secondes en l’air) ; `saut`, vitesse
verticale au départ ; `ejecte`, vitesse du véhicule. `roue` : 0 à 3 quand une jante talonne ou reçoit, −1 sinon. Une roue avance quand `angle` croît : dans le modèle,
`rotation.y = −braquage`, `rotation.x = −angle`.

### 5.1 Principes du modèle

À chaque sous-pas on écrit les équations de l’ensemble (la caisse, une course par roue, une seule pour un pont rigide, le pilote suspendu à ses jambes), on élimine les courses
(complément de Schur) et l’on résout les six qui restent par Cholesky.

1. **Caisse** à six degrés, pilote compris comme masse mobile (il pèse le quart d’un quad : se pencher change tout). Sous-châssis, pare-chocs, repose-pieds,
   guidon, arceau touchent vraiment le sol : on peut rester **posé sur le ventre**, glisser sur un rocher, se coucher.
2. **Quatre roues indépendantes** : masse non suspendue, ressort progressif, amortisseur (compression et détente), butées, barre antiroulis ; pont arrière
   rigide (une seule course pour les deux roues) sur les quads sport. Les débattements sont ceux de la fiche : on voit les ponts se croiser.
3. **Pneu enveloppant.** À basse pression (0,2 à 0,5 bar), le pneu épouse la pierre : trois tranches coupent le sol sous chaque roue ; le profil y est relevé en des points qui restent fixes au sol pendant
   que la roue avance (sinon l’appui tremblerait), et l’écrasement de la gomme est intégré exactement le long de ce profil, vu du moyeu ; un flanc qui bute est cherché de la même façon, en travers. La somme des appuis donne la force **et sa direction**. C’est ce qui permet de grimper une marche, de caler contre une pierre,
   de glisser de côté sur une arête. Aucun cas particulier « marche ».
4. **Adhérence** sur sol dur : déformation du pneu mémorisée (à l’arrêt, elle retient le véhicule en pente ; en roulant, elle suit le glissement avec quelques décimètres de retard), pic puis glissement, cercle d’adhérence.
   Sur sol meuble : cisaillement `F = (A·c + N·tan φ)·(1 − e^(−j/K))`, enfoncement de Bekker `p = kz·z^n`, résistance au compactage, et **une roue qui
   patine creuse** : elle s’enterre (`S.creuser`), jusqu’à poser le châssis.
   **Les crampons poussent** (demandé par le propriétaire le 27 décembre 2026 : « tous les véhicules ne sont pas assez puissants ») : taillés pour la motricité, ils multiplient la
   poussée par `pousse` (2,1 à 2,4 dans la terre, l’herbe, les cailloux ; 1,1 à 1,2 sur la roche et le goudron), jamais le freinage ni la tenue de côté. Mouillée, l’herbe leur retire un quart de ce qu’ils ajoutent, la terre
   un dixième, pas davantage sous l’averse : quand l’eau les noyait tout à fait, 9 talus d’herbe sur 84 se montaient encore sous la pluie avec le petit quad, contre 80 au sec ; maintenant 55. Sur un sol **gras** (`gras`, les leçons
   « À quatre roues » et « Les ponts croisés »), l’eau leur retire tout : c’est là que l’on apprend à quoi servent les quatre roues, puis le blocage. Braqué, ou lancé dans un virage, ils poussent moins aussi.
   Pourquoi si forts : au relief laser, un vrai talus n’est pas lisse. De 18 à 28° en moyenne, il se redresse par endroits, sur trente centimètres, jusqu’à 28 à 48°. Avec 1,5, une machine qui montait 30° de pente lisse y restait plantée, nez en l’air.
   **La boue** est une couche molle sur un fond ferme. Le fond porte et tient ; au-dessus, une roue qui tourne plus vite qu’elle n’avance brasse la vase et la jette : elle s’y porte et s’y pousse, au mieux
   entre 10 et 13 m/s. Une mare ordinaire (24 cm) rend donc toujours la machine, gaz ouverts, même depuis l’arrêt ; dans la fosse des missions (60 cm), les deux lourdes s’enterrent
   si elles s’arrêtent, et le treuil les sort ; en « Réaliste », le Sanglier s’en arrache souvent, gaz à fond (un peu plus d’une fois sur deux). À l’arrêt, rien ne tremble : pas de pompage entre la vase et les ressorts.
5. **Transmission vraie.** Moteur (courbe de couple, inertie, frein moteur), variateur à courroie et embrayage centrifuge (quads utilitaires et buggy) ou
   boîte à cinq rapports (quad sport), gamme courte et longue, marche arrière ; pont arrière bloqué d’origine sur les quads, blocage commandé sur le buggy ;
   quatre roues motrices par arbre rigide sans différentiel central ; **différentiel avant ouvert ou bloqué**. Ouvert : la roue en l’air prend tout le
   mouvement et l’autre ne pousse plus. Tout est résolu ensemble, de façon implicite : rien ne vibre. Comme en vrai, la gamme et le sens de marche ne
   changent que presque à l’arrêt (moins de 5 km/h) et les blocages ne s’engagent qu’au-dessous de 30 : l’affichage montre l’état vrai (`v.boite`,
   `v.transmission`), le bouton l’ordre donné.
6. **Eau** : poussée d’Archimède (les gros pneus flottent), traînée, courant ; prise d’air sous l’eau plus de deux secondes : le moteur cale.
7. **Treuil** : câble de 15 m qui ne pousse pas, 11 kN (quad) ou 16 kN (buggy), 30 cm/s à vide, 15 à pleine charge (deux fois un vrai, pour ne pas attendre) ; ancré à un tronc, un
   rocher ou un autre véhicule.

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
| Moteur | monocylindre 695 cm³ préparé, 60 kW | mono 270 cm³ préparé, 27 kW | mono 449 cm³ préparé, 48 kW | bicylindre 999 cm³ à turbo, 135 kW |
| Transmission | variateur, H L R N P | variateur, avant, R | 5 rapports, R | variateur, H L R N P |
| Roues motrices | 2 ou 4, blocage avant | 2 | 2 | 2 ou 4, blocages avant et arrière |
| Vitesse maximale | 120 (L : 45) km/h | 80 | 130 | 140 (L : 48) |
| Centre de gravité à vide (y, z) | 0,50 ; +0,02 | 0,43 ; +0,02 | 0,42 ; +0,03 | 0,60 ; +0,15 |
| Selle ou assise (y, z) | 0,90 ; +0,20 | 0,80 ; +0,18 | 0,81 ; +0,20 | 0,62 ; +0,22 (x ±0,34) |
| Poignées ou volant | ±0,36 ; 1,16 ; −0,22 | ±0,34 ; 1,03 ; −0,20 | ±0,37 ; 1,05 ; −0,24 | volant −0,34 ; 0,95 ; −0,24 |
| Repose-pieds | ±0,38 ; 0,40 ; +0,02 | ±0,34 ; 0,33 ; +0,02 | ±0,36 ; 0,32 ; +0,04 | pédalier −0,34 ; 0,42 ; −0,68 |
| Treuil (sortie du câble) | 0 ; 0,46 ; −0,98 | — | — | 0 ; 0,60 ; −1,42 |

### 5.3 Ce que les essais exigent (`tests/test_quad_physique.js`)

- Posé au repos sur le plat, ou frein serré à 30° : moins de 1 cm de dérive en 10 s, aucune vibration. Sans moteur, l’énergie ne monte pas ; seul le pilote, qui se replace sur une machine
  posée de travers, peut la soulever un peu dans la première demi-seconde.
- Vitesses maximales de la fiche à 6 % près ; Sanglier 0 à 50 km/h en 2 à 3,2 s sur la terre (en 2RM comme en 4RM) ; à plat, les quatre sont à 30 km/h en moins de 2,2 s ; arrêt depuis
  50 km/h sur terre en 14 à 21 m.
- **De la force, sans un réglage** : arrêtées dans une côte de 30° d’herbe ou de terre, de 24° de cailloux, gaz à fond, les quatre machines montent. Une pente lisse ne prouve rien : sur treize vrais talus de Barnabé
  (18 à 28° de moyenne, et par endroits, sur trente centimètres, jusqu’à 48), arrêté au pied et sans élan, douze au moins se montent en assisté, dix en normal, sept en réaliste. La version 80, en assisté, n’en montait aucun, sauf le Sanglier, six.
- **Et elles ne passent pas par-dessus leur roue arrière** : douze départs sur du presque plat bosselé, gaz à fond d’un coup ; une fois au plus en normal, quatre en réaliste (neuf, si le pilote ne pesait pas sur le guidon).
  Se coucher sur le côté, cela arrive encore, sur les mêmes douze : en réaliste, le Grillon 4 à 7 fois, la Sauterelle 3 à 6, le Sanglier 1 à 3 ; en normal, le Grillon 2 ou 3, les deux autres une au plus.
- Limites, au pas et sans les aides : le Sanglier sur la terre sèche, entre 32 et 40° ; sur l’herbe **grasse**, 20° en 4RM, jamais en 2RM ; sur roche sèche, 4RM bloqué et pilote penché, 38° au moins,
  et il se retourne en arrière quelque part avant 50° ; la Tarasque, 40° de terre sèche en 4RM ; sur l’herbe grasse, 24° en 4RM, pas en 2RM  ; Grillon et Sauterelle, 28° sur la terre au moins.
  Avec les aides, arrêté dans une pente lisse de terre sèche, gaz à fond : 40° pour le Grillon, 42 pour la Sauterelle, 46 pour le Sanglier, 47 pour la Tarasque, au moins ; avec six mètres d’élan, un degré de plus, quatre pour la Tarasque. Au-delà de 34°, les freins ne tiendraient plus la machine :
  on ne lui coupe donc plus les gaz pour la retenir (le Grillon, arrêté entre 36 et 38°, redescendait moteur muet, alors qu’il montait 39). Les treize vrais talus sous la pluie : 13 pour les deux lourdes, 8 ou 9 pour le Grillon, 7 pour la Sauterelle.
- Table basculante : le Sanglier bascule sur le côté entre 33 et 42°, plus tard si le pilote se penche vers l’amont.
- **Croisement de ponts** (bosses alternées de 35 cm sur une montée de 8°, herbe grasse, humidité 0,8, au pas) : bloqué en 2RM, bloqué en 4RM ouvert, **passe** avec le blocage avant. Au sec, trois roues qui touchent suffisent à passer.
- **Marche** au pas (pierre posée sur la terre) : 25 cm, le Sanglier passe en 4RM ; 35 cm, la Tarasque échoue en 2RM et passe en 4RM ; à 60 cm, personne.
- **Mare de boue** (24 cm) : arrêté au milieu, gaz à fond et rien d’autre, on en sort toujours, en moins de 11 s ; lancé, on la traverse sans jamais tomber sous 15 km/h ; arrêté, rien ne tremble.
- **Fosse** de 10 m (60 cm) : 2RM au pas s’y plante ; en 4RM, gaz ouverts, on traverse ; en courte aussi, plus lentement. Arrêté dedans, avec les aides, on s’enterre : le treuil sort de là en une demi-minute.
- **Bloqué, le pouce enfoncé, on n’est jamais laissé sans phrase, à aucun niveau** : au bout de trois secondes d’ordinaire (sept au pire sans assistance, en gigotant contre un arbre), un conseil dit quoi faire, et il aide. De face contre un rocher, roues bloquées net : « reculez » ou « balancez », jamais « poussez », qui n’en sortait personne. Sur les trois cartes aussi, tout droit dans le décor (`tests/test_quad_jeu.js`).
  « Reculez » : tenir le frein suffit. Eau trop profonde : on le dit à temps, on recule, et le moteur vit, pour les quatre machines, en douceur comme à fond.
- Rattrapage : assistée, la machine sur deux roues, à 46° et basculant encore, retombe sur ses quatre roues. Le pilote ne fait pas se dandiner la machine au pas.
- Gué de 60 cm : passe ; 1,1 m : le moteur se noie. Tonneau à 40 km/h dans un dévers : le véhicule finit immobile et le dit (`v.retourne`).
- **Un tronc mince n’entre pas dans la machine**, d’où qu’elle l’aborde : le corps qui heurte les troncs et les murs a la largeur des marchepieds (`K.flanc`), pas celle du réservoir. Avant, un chêne de 7 cm
  de rayon se glissait entre l’aile et la roue jusqu’au milieu du quad. Entre machines, le corps reste l’ancien.
- Face de rocher, mur ou tronc plus haut que les roues : on s’arrête net, jamais catapulté (moins de 40 cm à 60 km/h) ; c’est la violence du choc qui éjecte, pas la nature de l’obstacle.
- À plat et au sec, gaz à fond, personne ne s’enterre. Arrêté dans les pierres ou garé en pente, rien ne bouge. Deux quads de face à 20 km/h se repoussent, pilotes en selle.
- Assisté, le pouce enfoncé du départ à l’arrivée : il reste sur la piste (le petit quad mord jusqu’à deux mètres dehors, une fois sur quatre), ralentit avant une marche ou un passage défoncé, et finit à 20 km/h environ au bout de celle qui ne mène nulle part.
- Assisté, guidon à fond dans une côte de 20° : un quart de tour en moins de 8,2 m. Trois vraies épingles en pente, le pouce enfoncé, quatre machines, vingt départs décalés de quelques millimètres : 1,5 m de l’axe au plus ; les quads allaient jusqu’à 5 m.
- Assisté, le pouce enfoncé, trois cents mètres d’une piste de montagne à quinze pour cent, vingt-quatre par endroits, le vide d’un côté : trois machines restent dessus ; le petit quad, conduit par le débutant des essais, en sortait 23 fois sur 30, deux maintenant.
- Même résultat à 30, 60 ou 120 images par seconde ; mêmes ordres, même trajectoire. Moins de 0,6 ms de calcul par image pour un véhicule.

### 5.4 Aides (`aider`)

`assiste` : le pilote se penche seul (vers l’amont, vers l’intérieur du virage, debout dans les chocs), direction filtrée selon la vitesse, et qui s’ouvre quand deux roues
vont se lever, gaz modérés quand une roue s’emballe, maintien en pente, retournement évité si possible ; vitesse conseillée sur les pistes, d’après les virages, les bosses et ce que le terrain secoue, mais jamais pour un tremplin posé par le jeu (`v.allure` : au-delà, ou s’il
élargit alors qu’il braque pour y rester, le pouce se relève, et l’on freine pour lui ; guidon presque en butée, cette vitesse ne remonte que doucement : elle repartait en pleine épingle) ; quatre degrés de guidon le ramènent quand une roue va mordre dehors, douze s’il y a le vide de ce côté.
Où sera-t-il dans huit dixièmes de seconde ? Là où le mènent son élan **et le virage qu’il a commencé**, comparé à la piste **à cet endroit-là** (`A.sort`) ; au bout d’une piste, celle qui la continue prend le relais aussitôt. Jugé sur son seul cap, et contre la piste sous ses roues, il était
dit dehors à l’entrée de chaque virage et dedans quand il le manquait. Une vitesse limitée d’après la largeur du sentier, essayée en plus, n’évitait pas une sortie de mieux et bridait les machines : elle n’y est pas (92 départs, 37 km : 22 incidents, puis 15, un peu plus vite). Ce frein-là prend d’un coup dès 11 km/h ; et dans un virage qui descend, l’allure baisse encore avec la pente : sans cela, l’épingle du Maure Vieil se prenait à 2 m de l’axe avec le Sanglier et jusqu’à près de 5 avec le Grillon, au lieu de 1,4 au plus.
**Une piste à flanc, le vide d’un côté** : l’allure y baisse d’autant plus que la piste descend et penche vers lui (à plat, 95 km/h ou plus : on n’y sent rien ; 33 à dix pour cent, 20 à vingt), on garde de ce côté un demi-mètre de marge en plus, et l’aide qui remet la machine sur ses roues ne tourne plus
vers le vide : elle freine. Deux des vingt-quatre départs des sorties libres commencent par une descente de ce genre : quinze et dix sorties d’une minute sur seize y tournaient mal, plus aucune maintenant. Ailleurs, on n’y perd rien : 144 départs, 54 km, 18 incidents au lieu de 29, la même distance
dans le même temps. Ralentir davantage n’évitait rien de plus, et bridait les machines ; sans les douze degrés, il restait 25 incidents. Aucun essai ne garde ces trois règles-là (les douze degrés, le demi-mètre, l’aide qui ne tourne plus vers le vide) : leur effet se voit sur vingt conduites, pas sur une. Sans elles, le petit quad sort de la piste de la Germaine 7 fois sur 24 au lieu de 2. Une première version sautait à 50 km/h dès qu’un vide se devinait, même au bord d’une route plate, droite et large (Route du Lac : 76 km/h
au lieu de 106) : la limite descend maintenant peu à peu. Elle ne se relâche qu’au plus faible (`S.abrupt` sous 0,25) : relâchée jusqu’à 0,6, une main lourde tombait de nouveau dans deux descentes au bord du vide (10 fois sur 32 au lieu de 2, 14 au lieu de 8). Et un fossé dont le talus remonte aussitôt n’est pas un vide : on sonde deux points, à 0,9 et à 3,1 m du bord.
**Les ponts** : aucune piste n’en couvre le tablier. L’aide prenait la culée pour un cul-de-sac et freinait en y entrant, puis ne conseillait plus rien : au bout, à cent à l’heure, le virage suivant venait trop tard (145 sorties de route sur 256). `S.pont` donne l’allure d’un bout à
l’autre, 25 à 28 km/h au bout du pont étroit, 38 à 40 au bout du large (18,5 m), où l’on tourne plus à l’aise : plus aucune sortie sur 160 passages. Une piste qui finit à côté du pont, de travers, n’y monte pas : elle garde sa fin de piste
(« Piste du Pont » : 19 km/h au carrefour, sinon 47, et une chute sur deux).
**Après « Repartir »**, le compte des échecs au même endroit (`A.echecs`) est gardé, exprès : sans cela, l’écran redisait « recule » au même joueur, au même talus ; il en vient à « contourne ».
Dans un dévers, guidon poussé vers l’amont, on ralentit aussi pour lui : lancée, la machine se coucherait si elle tournait, alors elle n’obéissait pas et glissait vers le bas ; moins vite, elle remonte (168 départs sur de vrais versants de 15 à 30° :
elle gagne quarante degrés vers l’amont 111 fois, 91 sans cela, 76 avec les machines d’avant). Un coup de frein
au bord d’un tremplin ou en l’air est oublié. `normal` : posture automatique, maintien en pente, freins bruts, sauf une touche quand un quad va passer par-dessus ; gaz retenus
seulement avant le tête-à-queue, le trou ou la culbute ; guidon lâché, il file droit.
`realiste` : rien, sauf la posture automatique tant que le joueur ne la prend pas en main. À ces deux niveaux, le guidon tourne d’autant moins que l’on va vite, sans empêcher la faute, et suit un peu l’arrière qui part, comme sous des bras : à
40 km/h quatre degrés suffisent à se coucher, un téléphone incliné n’a pas cette finesse.
Marche arrière, partout : à l’arrêt, frein relâché puis tenu 0,4 s (aussitôt si l’on est planté à plat ; sans même le relâcher quand le conseil du moment est de reculer) ; le frein devient les gaz,
les gaz arrêtent puis repartent ; 22 km/h au plus.
Demander l’autre sens en roulant (`arriere`), c’est d’abord freiner.
**Les ponts, en assisté** : au pied d’une côte (14° et plus, moins sur un sol trempé), ou dès qu’une roue s’emballe sans que l’on avance, les quatre roues s’engagent, puis les différentiels se bloquent, d’eux-mêmes ;
ils se libèrent une fois lancé, et le blocage s’ouvre quand on braque. `v.transmission.auto` le dit : la touche et le tableau montrent le même mot, l’état vrai, et la touche s’entoure de pointillés ; la toucher
alors, c’est garder ce que la machine a choisi. `reglages.seul` rend tout au joueur :
les trois leçons qui apprennent ces touches (`seul: true` dans leur fiche). En normal et en réaliste, la transmission reste toujours au joueur ; la gamme, à tous les niveaux.
**L’eau trop profonde, en assisté** : devant une eau où le moteur boirait, on arrive au pas (`noie`, sondée sur quinze mètres), et `v.conseil` vaut `'profond'` une seconde avant ; tenir le frein recule, et le moteur
a cinq secondes pour ressortir la prise d’air (deux, si l’on insiste). Dans un gué que la machine passe, pas un mot. Les roues poussent aussi dans l’eau, comme des aubes : les quatre machines sortent des gués.
**On tient mieux en selle, et la machine se rattrape** : `ordres.tient` (le choc qui désarçonne : 8 m/s en assisté, 6,6 en normal, 5,4 en réaliste) et `ordres.rattrape` (1, 0,45, 0) : sur deux roues ou en l’air,
la machine revient vers ses quatre roues, comme si le pilote se jetait de l’autre côté ; pas de quoi tenir couchée dans un dévers. `ordres.pese` (1 en assisté et en normal, 0,7 en réaliste) : dans une montée dès que l’avant
s’allège, à plat dès que le nez passe quinze degrés, le pilote se couche sur le guidon ; les roues avant restent au sol et la machine monte, au lieu de se dresser. Des crampons aussi forts en ont besoin : sans lui, un départ gaz à fond en « Réaliste » finissait sur le dos neuf fois sur douze.
En assisté, les gaz sont retenus juste avant que le nez ne se lève (`levier`), et ce poids-là compte, quatre roues motrices : le Sanglier monte 46° de terre au lieu de 39, et 40 m à 35° en 4,7 s au lieu de 8.
En reculant dans une pente, le frein arrière se relâche : il la retournait.
Au pas, le pilote déplace son poids lentement (plus d’une seconde et demie) : plus vite, il pousse la machine à contretemps et la fait se dandiner.
Une phrase, et un bouton qui bat quand il y en a un, conseillent au bon moment : `v.conseil` vaut `null`, `'4rm'`,
`'bloque'`, `'L'`, `'H'`, `'2rm'` (jamais ceux que la machine engage d’elle-même), `'treuil'`, `'balancer'` (gaz une seconde en avant, une seconde en arrière), `'recule'` (prendre de l’élan ; ou un arbre, un mur, un rocher devant), `'avance'` (il est derrière : on recule contre lui), `'pousser'` (sans treuil,
planté, ou qui patine dans une pente glissante de moins de 26° : le pilote descend et pousse, 800 N ; le bouton tient `pousser`, avec un filet de gaz), `'contourne'` (trop raide : reculez, et passez ailleurs ; dit tout de suite au-delà de 34° à qui n’y monte pas ; au Sanglier, qui monte jusqu’à 46°, on dit le treuil) ou `'profond'` ; il dure trois secondes au moins, sauf s’il est suivi. « Reculez » ne l’est qu’une fois dégagé d’un bon mètre, en reculant, ou en roulant franchement dans l’autre sens : une machine qui, gaz ouverts, pivote autour du tronc et s’y cale un mètre plus loin garde la phrase. Bloqué, même très cabré, elle reste à l’écran
tant que c’est vrai ; un message plus pressé passe devant, et elle revient. La partie tait ceux de la boîte et des ponts en trial, avec une machine au bout du câble,
et quand la consigne du moment en parle déjà ; à l’école, quand la consigne nomme la touche, `balancer`, `recule`, `avance`, `treuil`, `pousser` et `contourne` se taisent aussi, et « Repartir » attend douze secondes.
Ce que souffle la leçon (`M.souffle`) passe devant pendant six secondes. En mission ou sur un chrono, `'contourne'` devient « reculez » : le chemin passe par là ; en balade, il reste « Trop raide : reculez, et passez ailleurs ».
Sans assistance, rien n’est soufflé à qui roule ; planté depuis deux secondes, l’écran parle à tout le monde. Planté depuis plus de cinq secondes sans rien d’autre à dire, ou pour la troisième fois à huit mètres près, c’est « Repartir » qui bat (`vain`), jamais tant que la machine bouge. À pied, ou au bout du câble d’un ami (que « Repartir » lâcherait), il faut dix secondes sans avancer d’un mètre :
le même conseil, au même endroit, ne sortirait personne. Dans ce second cas, il repose la machine vingt-cinq mètres plus tôt (douze, en mission, s’il n’en a pas fait plus), ou sur le chemin le plus proche, et non à quatre mètres du piège. Pris une deuxième fois, ses allers-retours à moins de huit mètres du piège ne sont plus retenus : ils chassaient le reste du chemin de la mémoire, et l’on repartait de la dernière porte.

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
| Maisons du bord des pistes (`quad-maisons`) | 3 | 22 000 | 2,2 Mo, et 4 Mo de géométrie |
| Eau, poussière, boue, traces | 8 | 8 000 | 4 Mo |
| Roches et plantes (`quad-nature`) | 28 | 95 000 | 14 Mo |
| Véhicule et pilote | 10 | 42 000 | 12 Mo |
| Autres véhicules | 12 | 25 000 | — |
| Ombres | 35 | 50 000 | 16 Mo |

On allège dans cet ordre : résolution, herbe, distance des arbres, ombres. **Jamais la physique, jamais les commandes.**

`quad-decor.js` tient le compte tout seul (`borner`) : au-delà de 240 000 triangles dans l’image, 228 000 en haute (300 000 avec les ombres, qui en ajoutent jusqu’à 50 000 ; les autres machines s’y ajoutent), le sol, le relief commun, puis la nature s’allègent par petits pas, et reviennent dès que la vue se dégage.
Une ville qui entre d’un coup dans le champ est triée dans l’image même, avant d’être dessinée (`villes`) : le décor commun y mettait une seconde, avec cent mille triangles de trop.
`renderer.info` court sur toute l’image (`autoReset = false`, quad-jeu.js) : pour un rendu seul, prendre la différence avant et après, ne jamais additionner deux lectures.
Chaque autre machine proche, trois au plus, a droit à un vingtième de plus (12 000). `D.stats().gene` (0 à 1) dit où il en est. Pas de réglage par endroit.

### 6.2 Le monde commun sous le terrain fin

`monde.js` et `decor.js` ne changent pas d’une ligne. `quad-decor.js` prépare une copie superficielle de `donnees` : nœuds du relief à 32 m abaissés de 30 m
à l’intérieur du carré, végétation refaite d’après nos propres bois, dans le carré et, reflétés, autour (l’ourlet, § 6.3), photos lointaines réduites (`donnees.image` enveloppé).
Les maisons restent : une pour une, ce sont les murs de `S.murs`, annexes comprises (celles d’après `meta.nMaisons` s’ajoutent aux bâtiments du décor, `meta.caches` s’en
retirent) : aucun mur invisible. Dans l’ourlet, celles qui barreraient une route ou tomberaient à l’eau s’en retirent aussi (`genants`).
Celles qui sont à moins de 58 m d’une piste ou de 110 m d’un départ (150 m d’une piste si la carte en a moins de 120), et de proche en proche celles qui les touchent, sont bâties en volume
(`quad-maisons.js`, § 6.3) ; leur exemplaire du décor commun garde sa place dans les tampons, à la taille zéro (`M.cacher`). Celles qui sont tout entières dans une autre s’effacent sans être bâties.
Il ajoute ses propres niveaux dans `GG.sim.monde.qualites` et `GG.sim.decor.QUALITES` (`quad-eco`, `quad-normale`, `quad-haute`), crée le monde avec `sansDecor`,
remplace `m.hauteur`, `m.normale`, `m.sol` et `m.vent` par le terrain fin à l’intérieur du carré (les hauteurs de l’ourlet, autour), puis crée le décor avec les parties utiles
seulement. Ses arbres lointains poussent aussi dans le carré, là où la carte des bois en a, à leur vraie hauteur. Après `monde.maj` et `decor.maj`, ce que l’horizon cache
(relief, maisons, arbres) s’éteint : une vallée ne paie pas le pays qui est derrière ses crêtes. Des arbres lointains, seuls se dessinent ceux que l’on peut voir d’où l’on est, un sur quatre
(`elaguer`), et ils reculent les premiers quand l’image coûte trop. Ce que leur nuanceur efface, `portees` le calcule d’avance : qui change l’un change l’autre, l’essai de l’image compare.
Au-delà de 14 à 19 km, le relief commun glisse sur une maille de 512 m et une tuile n’est plus qu’un carreau (`fondre`). Au-delà de 5 km du carré, ses photos sont en 256 et ses hauteurs en demi-réels (`pays`) ;
sans mer ni lac à moins de 5 km, sa carte du rivage est au quart (`eauLoin`).
Ses photos proches tiennent en deux images, la clarté en entier et la teinte deux fois plus petite (`photosEnDeux` de `monde.js`, lues par `LIRE` et `PAYS`) : 12 à 15 Mo de moins, sans rien de visible. Une carte graphique qui refuse
ce format les garde d’un bloc ; `bloc` (table `MONDES`) dit alors la place qu’elles ont. La lisière nord de l’Estéron (`quad-ciel.js`) lit les deux formes. Quand `monde.js` ou `decor.js` change, `tests/test_quad.js` dit quelle phrase empruntée
a disparu ou changé, et `test_quad_image.js` refuse tout « repère absent » dans la console : sans eux, la greffe saute sans bruit.
De ses trente-cinq tuiles de 8 km, on ne garde que les six qui se voient du terrain (`ALENTOURS`, vérifié depuis cent points de chaque carte ; une carte absente de la table garde tout) : 26 Mo de moins.
De près (un point de l’image couvre moins de vingt centimètres), le nuanceur donne aux maisons du décor commun crépi, soubassement, porte, fenêtres en retrait, lames de volets et tuiles (`maisons`).
Le ciel du monde commun, ses nuages, sa pluie et l’habit de ses maisons sont remplacés de même, en mémoire et pour le quad seulement, par `js/sim/quad-ciel.js` (§ 6.3) ; `decor.js` est alors
créé sans ses parties `nuages` et `pluie`. Si ce fichier manque, `quad-decor.js` se contente d’adoucir l’ancien ciel.

### 6.3 `js/sim/quad-decor.js` → `GG.sim.quadDecor`

```
quadDecor.creer({THREE, renderer, scene, donnees, paquets, sol, carte, qualite, heure, meteo, depart, progres}) → Promise<D>
D.monde                     le monde commun, tel que rendu par monde.js      D.fenetre   W du § 6.4      D.effets   E ci-dessous
D.habiller(mat, options)    brume, ombres du relief, des nuages et des arbres : à passer à tout matériau posé dans la scène ; dehors : vrai s’il s’en pose au-delà du carré
D.maj(dt, camera, sujet)    une fois par image, après la physique et S.fenetre.suivre (à la charge de la partie) ; appelle monde.maj, W.maj et E.maj
D.roue(i, etat, vehicule)   nourrit poussière, boue, eau, cailloux et traces d’après v.roues[i]
D.effet(nom, x, y, z, force, dx, dy, dz)      'poussiere' | 'boue' | 'eau' | 'cailloux' | 'fumee' | 'feuilles' | 'etincelles'
D.phares(x, y, z, dx, dy, dz, force)          force : 0 éteints, 14 pleins phares ; le plein jour les noie de lui-même      D.stats()     D.detruire()
D.preparer(x, z, camera) → Promise            tout est prêt autour de ce point, nuanceurs compilés : avant chaque fondu d’ouverture ou de reprise (voir plus bas)
D.nature = n                à poser par la partie après quadNature.creer ; n.ombres(x, z, r), facultatif, est appelé avant de refaire les ombres proches
D.ombresFixes()             les refait (arbre abattu, obstacle posé)         D.gabarit(demi-largeur, demi-longueur)    ombre douce sous la caisse
D.alleger(n)                le téléphone peine : 1, un cinquième des triangles du sol en moins et des matières moins loin ; 2, un tiers ; 0, comme avant. En deux ou trois secondes, sans à-coup ; la nature suit
D.stats()                   entre autres : memoire {decor, monde, nature, ciel, total} en Mo de textures (sans les machines), gene (§ 6.1), imageSeule (triangles de l’image sans ses ombres)
D.matieres {uniformes, couches, couche(n), glsl}      les matières du sol, pour les roches : qMatiere(…), décrite dans le fichier       D.uniformes : ceux du sol, partagés (les ponts les lisent)
```

- `carte` : celle de `quadSol.decoder` ; à défaut, `sol.carte` ; sans l’une ni l’autre, `quad-decor.js` la décode une seconde fois (environ 5 s de perdues au chargement).
- `D.monde.hauteur` est celle du sol fin. Loin du véhicule, préférer `S.base` : la hauteur fine y fabrique un bloc de sol à chaque question (trois cents fois plus lent).
- Ombres des objets : `mesh.userData.fixe = true` (arbres, roches, murs) : carte d’ombres proche, centrée jusqu’à quatre mètres devant la machine, refaite dès que celle-ci en a passé le
  milieu de cinq mètres ; la fenêtre où elle fait foi suit la machine à chaque image (sinon un bosquet entier s’allume d’un coup). Par morceaux de 12 000 à 60 000 triangles (ce que l’image laisse du budget), dans une
  seconde carte qui remplace la première une fois finie : seules les suites d’exemplaires (`InstancedBufferGeometry`) se coupent, le reste part d’un bloc ; `castShadow = true` seul : ombre fine du monde
  commun, à chaque image (ce qui bouge). Jamais les deux. Ce qui bouge et arrive en cours de partie projette la sienne sous deux secondes (aussitôt après `D.preparer`) ; sa
  `boundingSphere` doit être juste : hors du rectangle que couvrent ces boules, le sol ne lit pas la carte d’ombres.
- `D.preparer(x, z, camera)` attend la fenêtre fine, la lumière, `E.prete`, les arbres lointains et `n.preparer` (si `D.nature` est posé), appelle `E.vider`, compile les nuanceurs de tout ce qui
  se dessine ou porte `userData.bientot = true` (encore caché, utile bientôt), puis rend une image de deux points de côté dans un coin de la toile. À appeler **derrière un rideau opaque**, véhicules
  et pilote dans la scène, `D.nature` posé, caméra en place, avant l’ouverture et après toute reprise plus loin : trois secondes environ, dix-huit au plus. Sans lui, la première image compile tout.
  La partie peut garder sa boucle sous le fondu (`D.maj` et le rendu à chaque image) : le travail se fait de même, et ses images remplacent celle de deux points. Un second saut prend la suite du premier.
  Compté : 1 250 questions du moteur à la carte graphique sous le rideau, aucune ensuite, ni à la première image, ni à la première poussière, ni en roulant. Aucun programme ne reste à finir.
- Safari reprend l’image à une page qui attend plus de quinze secondes une réponse de la carte graphique (mesuré, sur Mac et sur iPhone simulé). Pendant tout le chargement, `quad-jeu.js` vide donc la file
  deux fois par seconde (`finish`, puis `getError`, qui attend pour de bon). Une image perdue en plein chargement arrête tout, même rendue aussitôt : elle revient vide.
- Contexte perdu : rien ne se rattrape sur place. Quand l’écran commun rend la main, `D.detruire()`, puis `quadDecor.creer(…)` un cran plus léger, nature et modèles recréés, `D.preparer`, sous le
  rideau, comme le fait `avion-jeu.js`.
- `D.monde.quad {uniformes, couvert, matieres, glsl, ourlet, bas, autre, grimpe}`, pour les nuanceurs maison (les quatre derniers : au-delà du carré, voir plus bas). `couvert.x` et `couvert.y` (230
  et 330 m) : entre ces distances, les bois passent des modèles de la nature au relief du sol et aux arbres lointains du décor commun ; `quad-nature.js` les règle (ces deux nombres seulement) sur la
  portée de ses arbres. Tant que `D.nature` n’est pas posé, les arbres lointains commencent dès soixante mètres.
- Sol : un seul appel, des carreaux de 16 × 16 mailles choisis par un arbre de carrés ; pas de 12,5 cm autour du véhicule, 32 m au bord du carré ; hauteurs de la fenêtre fine
  au centre, du relief à 1 m ensuite : cailloux et ornières ont leur vrai relief jusqu’à treize à dix-huit mètres du véhicule, puis seule la matière les rappelle. Décodée avec `fin` (§ 3.4), la carte
  donne au lointain ses natures au mètre (`carte.natureFine`) et ses hauteurs mesurées : rien ne change plus de matière quand on approche ; sans `fin`, natures à 2 m et relief lissé.
- **Au-delà du carré** (l’ourlet), le terrain fin continue sur 512 m, plié sur le bord : chaque point y prend la photo, les bois, les matières, les roches et les plantes du point du carré qui lui
  fait face. Les grandes formes restent vraies : hauteur = relief commun + a × (laser − relief commun, au reflet), a allant de 1 au bord à 0 au bout, et au ras de la mer ; ni marche au bord, ni au
  bout, où sa couleur rejoint celle de la photo commune (`teindre`), et sa lumière celle du lointain ; vu de très haut seulement, un cran de clarté y reste. Mêmes
  carreaux, même matière, même appel de dessin. La lumière cuite dans la photo y est corrigée pour la pente d’ici (`penteDehors`), et l’ombre des versants s’y cherche vers le soleil (`qVersant`) :
  elle rejoint au bord celle du dedans. Dessous, le relief commun descend aussi de 30 m, dans sa texture seulement ; `D.monde.hauteur` dit ce que l’on voit. L’eau y est une couleur du sol, celle que
  la rivière et le lac ont au bord même (`eauDehors`), avec leurs rides, et le reflet des rives, puis des montagnes (`uLoin`, huit directions). En mer, le terrain fin suit le fond : la mer que l’on
  voit est celle du monde commun. La physique n’en sait rien : on fait demi-tour à 40 m du bord. Une carte de plus n’a rien à régler.
- Ce que l’ourlet ne reflète pas tel quel : une route qui sort ne monte pas en toboggan, une rivière ne grimpe pas. Autour des routes d’au moins 3,5 m, le pays se plie jusqu’à 90 m du bord, et plus
  loin tant qu’il suffit de quatre mètres (`adoucir`) ; passé cela, une route à plus d’un mètre sur quatre, ou un lit reflété sur un versant (`lits`), laisse voir un autre coin du pays, boisé : un
  décalage par secteur de 896 m, choisi au chargement (`choisirAutre`, `uAutre`, `D.monde.quad.autre`), suivi par la photo, les bois, les plantes et les arbres lointains. Entre deux de ces coins, une bande
  de moins de 130 m est boisée aussi (`combler`) : restée seule, elle faisait de loin un carré clair sur la crête.
- Prix de l’ourlet, sur 8 350 images le long du bord, en normale : 77 appels et 290 000 triangles au pire ; 3 % de triangles de plus en moyenne que sans lui, un mégaoctet, un tiers de seconde au
  chargement. Le nuanceur du sol lit ses seize images, pas une de plus ; ce qu’il coûte à la puce d’un vrai téléphone reste à mesurer. Nuanceurs : `glsl.bord` contient `glsl.jour`, plus
  `qDehors(g)`, `qReflet(g)` et `qTerre(g)`.
- Matières : textures photographiques CC0 en tableau, mélange par la hauteur, projection à deux axes sur les parois, teinte et grandes taches prises à la photo aérienne.
  Paroi ou sol : c’est la plus raide de la pente et de la facette de la maille qui choisit ; à la seule pente, la matière filait en stries au sommet et au pied des talus.
  Champs facultatifs de `matieres.json` : `photo` (confiance dans la teinte de la photo, 0..1), `semis` (pierres et touffes à mi-distance, 0..1), `dure` (bord net, vrai ou faux).
  La teinte moyenne de chaque nature est propre à chaque carte (`TEINTES`, dans le fichier, relevées sur la photo) : hors des pistes, le pays est deux à quatre fois plus sombre qu’elles.
- **Les mares de boue** (`S.bourbiers`, quatre au plus). Filmée sur un iPhone le 27 décembre 2026, « La mare de boue » avait l’air d’une route sèche : la photo calcaire la teintait, et elle n’existait que dans la
  fenêtre fine, à moins de dix-sept mètres. Chacune est maintenant relevée au chargement, là où la physique l’a creusée (`travauxMares`) : écart au bord, hauteur d’eau et creux, sur 2 048 cases de 17 à 22 cm, 32 Ko, au
  bout de la table des pistes (`uPis`), car le sol lisait déjà ses seize images. Le même contour et la même eau servent à trois mètres comme à cent : rien ne saute quand la fenêtre fine arrive (film à quatre images par
  seconde, de 38 m jusque dans la mare, à 36 km/h). Ce n’est que de l’image. La physique en fait une cuvette presque plate, où l’eau se perdait en miettes ; le relevé la range dans les deux ornières de ceux qui sont
  passés avant nous et dans quelques creux, sur un gros tiers de la mare, découpe le bord sur un demi-mètre et l’étire dans l’axe des roues. Les roues, elles, lisent toujours la physique.
  Peinture (`G_MARES`, puis « la mare de boue » dans `solF`). Dedans : ni photo, ni poussière, ni cailloux ; une vase sombre dont les mottes luisent, et l’eau brune dans les creux du relevé et dans ceux que les roues
  ouvrent. Au fil de l’eau (`rive`), sur deux doigts, la boue fonce et se lisse, et le reflet s’efface à moitié ; de près et de biais, il s’assombrit aussi par plaques : sans cela, sous la pluie, l’eau était une feuille
  de papier découpée. Au-delà de quatorze mètres, elle garde tout son éclat. Un flanc d’ornière reste terne : il ne voit que l’autre flanc (sa pente se lit dans `nf`, la normale fine ; `Ng`, au mètre près, le rate, et
  l’eau y coulait comme un rideau bleu) ; mais il garde toujours un quart du jour : creux, flanc et dessous de machine multipliés l’un par l’autre, dix passages le rendaient noir d’encre. Dehors : une frange humide d’un mètre et demi ; des éclaboussures, si serrées tout contre la mare qu’elles en brouillent le bord (sur une terre déjà sombre, la vase avait l’air
  d’une dalle posée là), puis plus rares, en paquets que mangent les cailloux et en gouttes (le même bruit relu à 1,27 m, à moins de six mètres du bord) : faites d’un seul bruit, elles semblaient peintes au pochoir ;
  enfin ce que les roues ont emporté, éteint avant quatorze mètres : plus loin, le nuanceur ne connaît plus la mare (`uMareE`), et la traînée s’arrêtait net, sur un cercle. Couleurs par terrain dans `BOUES` (vase, eau ; valeurs linéaires) : brun sombre à Barnabé, rouge-brun à l’Estérel, gris-brun à l’Estéron ;
  `D.monde.quad.vase` les donne aux gerbes.
  À quarante mètres, une mare n’est qu’un trait de moins d’un demi-degré de haut : c’est l’éclat de l’eau qui la signale. Son reflet vise donc toujours le ciel, une vingtaine de degrés au-dessus de l’horizon au moins,
  sans chercher les arbres tout proches (vingt lectures de moins par point) ; celui de la vase et de sa frange ne dépasse pas quatre fois et demie leur propre clarté : au couchant, la mare devenait une dalle grise, et
  en économie, qui ne reflète que le ciel, un liseré violet l’entourait. De même pour le soleil : il n’accroche que le haut des mottes ; étalé sur la frange que les roues ont tassée, il y posait une dalle pâle. En
  économie, un ciel de pluie ne compte que pour moitié.
  Prix : pas un appel, pas un triangle, pas une image de plus ; une cinquantaine de petits travaux par mare au chargement (0,10 à 0,19 s sur une machine d’essai à cinq fois sa charge). Dans le nuanceur, un test de
  distance par mare, et le reste seulement à moins d’une quinzaine de mètres de son bord. Dessiner le sol seul, 956 × 440 points, au processeur, faute de carte graphique (médianes, avant puis après, à 5 % près) : 1 730
  et 1 713 ms la mare plein cadre ; 1 943 et 1 993 sur l’écran du joueur à quatre mètres ; 1 683 et 1 810 à douze mètres ; les éclaboussures relues de près et le fil de l’eau, venus après, y ajoutent trois à six pour
  cent. Ailleurs, et dans une partie sans mare, l’image du sol est la même au point près. Reste à mesurer sur la puce d’un vrai téléphone. La boue que la carte met d’elle-même au bord des lacs (nature 9 hors des mares)
  garde son ancien aspect.
- **La photo fine** (§ 3.4) : `js/sim/quad-photo.js` → `GG.sim.quadPhoto.creer({THREE, renderer, paquet, x0, z0, qualite, relief}) → F`, créé par `quad-decor.js` si `<id>-photo-hd.bin` est là quand le terrain se bâtit,
  à charger avant lui ; `null` sans ETC2 : la photo de base reste. `F.texture` : un seul tableau, trois fenêtres en tore de huit carreaux sur huit (20, 40 et 80 cm par point), 8 Mo ; `F.uniformes` ; `F.glsl {sommet, sol}` ;
  `F.maj(x, z, vx, vz, ms, dt)` ; `F.pret(x, z)` (attendu par `D.preparer`) ; `F.stats()` (`D.stats().photo`) ; `F.detruire()`. Un ouvrier déplie les carreaux, leur donne les retouches de la photo de base et les serre en ETC2,
  réductions comprises ; sans ouvrier, le même travail se fait ici, par tranches. Au-delà du bord, il donne à chaque case le carreau d’en face, retourné. Un carreau par image va à la carte graphique (43 Ko), deux s’il y a du retard. Les fondus se pèsent aux sommets : un point ne lit qu’une couche, deux à la frontière.
  Le même fichier tient le relief à 50 cm (`carte.relief.fin`) : un tore de 512 m de côté (2,7 Mo) dit de combien la pente s’écarte d’un relief adouci, et ce qui dépasse ou se creuse ; dalles, murets et ravines se lisent jusqu’à 200 m.
- Ce que la photo fine fait au sol (`Q_PHOTO`) : hors des pistes, elle place pierre, terre et herbe au point près jusqu’à 90 m, et sa clarté creuse un peu les normales jusqu’à 60 m ; au ras du sol et sur les parois, elle s’efface ; de près, un talus garde sa matière, et les galets ne font que foncer.
  L’ombre d’une photo est bleue ; éclaircie, elle laissait des nappes mauves sur la pierre blanche au soleil : un sol plus bleu que sa matière, de près, ne garde de la photo que la clarté.
  Un buisson, vu d’en haut, n’est qu’une tache sombre au bord lisse : sur des cailloux, elle ne pose que des touffes éparses, au bord effrangé, entre lesquelles les pierres percent. D’un seul tenant, c’était un tapis découpé.
  Les matières s’arrêtent à 150 m, et le bruit se lit dans la troisième couche du semis : le nuanceur du sol a ses seize lecteurs d’images, pas un de plus (l’iPhone n’en permet pas davantage, le navigateur d’essai si : `tests/outils/limites-iphone.js` le vérifie pour tous les nuanceurs).
- Parois (`Q_PAROI`) : au-delà de cinquante degrés, la roche porte une vraie falaise relevée au drone, sept à huit mètres d’un seul tenant (une rouge pour la rhyolite, une claire pour le
  calcaire), par-dessus le grain de son carreau de deux mètres ; plus loin que trente mètres, la même s’y ajoute trois fois plus grande. Rien de meuble ne tient à soixante degrés : terre et herbe y cèdent la place à la roche.
  Le côté où elle se pose se décide sur la pente à sept mètres près (`vMur`), pas facette par facette, et les deux côtés s’emboîtent par la hauteur ; elle reste visible jusqu’à 750 m, et la photo aérienne n’y compte presque plus.
  Sans la haute finesse, pas de falaise photographiée, mais la règle demeure : la roche seule, à la couleur de sa paroi (`Q_TEINTEP`, la `moyenne` de la ligne `paroi`), de près comme de loin.
- Pistes : l’image les lit sur leur tracé (`carte.P`), jamais dans la grille des natures ; leur humeur (les canaux de `quad-sol.js`, aux deux bouts de chaque tronçon) est dans la
  seconde moitié de la table `uPis`. Goudron : bord cassé, un demi-mètre d’accotement, bandes polies, reprises et ligne axiale usée (chaussées de plus de 4,90 m). Ailleurs, jusqu’à 95 m : deux
  bandes tassées, claires par temps sec, sombres et luisantes sous la pluie, là où la physique les creuse (76 cm de l’axe), une troisième trace dans les virages et sur les pistes larges ; un dos de
  pierres par nappes (pierrier, ou galets sur l’Estéron), d’herbe ou de terre par plaques ; des bords mordus de 30 à 50 cm, jamais les mêmes à gauche et à droite, un bourrelet de gravier en aval et
  au-dehors des virages, la terre du talus en amont ; l’eau reste dans les bandes, à plat seulement ; teinte prise à la photo le long de l’axe. En éco : bandes, bords et plaques d’herbe ou de terre,
  sans les pierres.
- Lumière : la part éclairée d’une ombre est relevée comme le fait un téléphone (`qOeil`), sur le sol et sur tout ce qui est habillé ; au-delà de 900 m, celle du monde commun. La teinte du ciel à l’ombre
  (`qCiel`) est la même à toute distance : sinon, le soir, le pied des montagnes vire au bleu marine.
- Exposition : `D.maj` règle seule `renderer.toneMappingExposure`, d’après le lieu, l’heure et le temps (1,6 à midi, 2,1 à 2,3 le matin et le soir au soleil, 2,4 la nuit, 2,7 sous la pluie de l’après-midi, 3 au
  crépuscule) : la partie n’y touche pas. L’œil se règle sur le sol au soleil ; la voûte (`uVoute`) retient un quart de la lumière du zénith, sans quoi le ciel l’emporterait et le plateau aurait l’air brun.
- Courbe de couleur : celle du monde commun (ACES), aux ombres relevées (`TON`) : deux fois plus de lumière dans le noir, rien de changé au-dessus d’un quart. Elle tient dans la place libre de
  three.js (`CustomToneMapping`), prise à l’arrivée du monde commun, rendue par `D.detruire()` : l’avion et la voiture gardent la leur. Un nuanceur maison passe par `toneMapping(…)`, jamais par ACES nommé.
- `quadDecor.compare(THREE, renderer)` : la carte graphique sait-elle comparer deux profondeurs ? Non sur une puce A8 (iPad mini 4, iPad Air 2, iPhone simulé d’Apple), où Safari répond « à l’ombre » partout :
  la partie prend alors les ombres de l’économie, et garde le reste de sa qualité. De même `quadNature.essayerSerre` : si les réductions des feuilles serrées se perdent, elles restent ordinaires (16 Mo de plus).
- Économie : ni carte d’ombres proche, ni ombre fine du véhicule ; sa silhouette (caisse, châssis, roues, pilote ou arceaux) est calculée dans la matière du sol, d’après `D.gabarit` et le cap du `sujet`.
- Autres machines : la carte d’ombres fine ne couvre que douze mètres autour du joueur. Au-delà, et partout en économie, l’ombre des cinq machines les plus proches de la caméra (à moins de 140 m) est
  calculée de même, relais sans à-coup compris. Rien à appeler : il suffit que leur groupe, nommé `machine <id>` comme le fait `quad-modeles.js`, soit posé directement dans la scène. Un fantôme n’en a pas.
  Sous chaque pneu, une ombre courte qui s’efface dès que la roue se lève (`uCorpsP` : l’assiette de la machine) ; sur un pont, l’ombre fine des machines ; la nuit, une nappe de phares au sol devant chacune.
- Ornières et terre fraîche : elles viennent de la fenêtre fine (géométrie, normale, humidité), pas d’un autocollant.
- Mesuré avec la vraie machine, la nature et le relief à 50 cm (appels et triangles de toute l’image, ombres comprises ; textures : sol et décor, puis monde commun) :
  normale, 84 appels et 293 000 triangles au plus sur les 132 km de pistes des trois terrains, sans allègement (en moyenne 253 000 à l’Estérel, 252 000 à l’Estéron, 229 000 à Saint-Barnabé ; sol : 14 000 à 78 000), 70 à 72 et 30 Mo avec la haute finesse, 12 à 18 lectures de texture par point (16 en moyenne ; 15,6 avant la photo fine) ;
  économie, 34 à 56 appels, 131 000 à 233 000 triangles, 36 et 18 Mo, 10 à 11 lectures ; haute, 79 appels et 297 000 triangles au plus sur les mêmes pistes (242 000 à 245 000 en moyenne), 73 et 32 Mo, 15 à 16 lectures. `D.maj` : 0,3 à 0,6 ms en moyenne.
  Relevé sur la carte graphique, la machine du joueur comprise, version 75 : en normale, 123 à 125 Mo avec la haute finesse, 131 sans elle ; en haute, 132 ; en économie, 80.
  Six machines de trois sortes, groupées devant l’œil : 103 appels au plus, 334 000 triangles et 136 Mo en normale, 345 000 et 145 en haute.
- Ponts : `js/sim/quad-ponts.js` → `GG.sim.quadPonts.creer({THREE, scene, sol, carte, habiller, qualite}) → {plans, objets, stats(), detruire()}`, créé par `quad-decor.js` après les effets (rien sans
  `meta.ponts`) : tabliers, piles, culées et parapets des deux vrais ponts de l’Estéron, chaussée au ras de `y1 → y2`, raccordée au sol sur quatre mètres à chaque bout comme dans `S.sonde`. Un appel par
  pont, 5 600 triangles pour les deux (6 000 au plus) ; ombre `fixe` de près, inscrite au loin dans la carte d’ombres du terrain. `quadPonts.plan(pont)` (calcul pur) donne piles, culées, baies, `murs` et
  `marches` `[[d0, d1, hauteur]…]` : les trottoirs, 12 cm au-dessus de la chaussée, d mètres à droite de l’axe. Le fichier se charge avant `quad-decor.js` : listes de `charge.js` et de `sw.js`.
- Maisons : `js/sim/quad-maisons.js` → `GG.sim.quadMaisons.creer({THREE, renderer, scene, monde, sol, carte, habiller, qualite, paquets, demi, aniso, toits}) → Promise<M>`, créé par `quad-decor.js`, à charger avant lui.
  `M.maj(camera, x, y, z, tout)` à chaque image, `M.cacher(maillage)`, `M.stats()`, `M.detruire()` ; `plans` et `mailler` marchent sans three.js. Une maison est une boîte de `S.murs`, au centimètre ; même place, même
  maison. Une matière, un maillage, un appel (deux avec l’ombre). De loin, tout est écrit une fois pour toutes ; de près (72 m en normale, 90 en haute, 40 en économie), les murs sont percés pour de bon, et les tuiles ont
  leur bout rond sous 24 m (32 en haute) : réserve de 12 400 faces au plus (5 400 en économie), une maison écrite par image. Contre une voisine aussi haute, le mur est mitoyen : ni avant-toit, ni gouttière ; une descente
  change de coin ou s’efface plutôt que d’entrer chez la voisine. Ombres : volumes simples de près, `inscrire` au loin, `pied` pour le ciel que les murs cachent au sol ; avant-toits, volets et tableaux se calculent dans le
  nuanceur, comme l’ombre des voisines : une table (`Voisines`) donne à chaque maison les trois boîtes qui lui cachent le plus de soleil, et rien ne change quand on approche.
  Pièges : une face cachée juste derrière une autre perce en pointillé, vue d’enfilade : l’orienter dos à l’œil ; deux morceaux d’un même mur se chevauchent de trois centimètres et portent la même lumière.
- Ciel, nuages, pluie, lointain : `js/sim/quad-ciel.js` → `GG.sim.quadCiel.creer({THREE, renderer, scene, monde, sol, paquets, qualite, graine}) → C`, créé et appelé par `quad-decor.js` (`D.ciel`), à charger
  avant lui. `C.prete` (Promise, jamais rejetée) ; `C.maj(dt, camera, sujet)` après `monde.maj` ; `C.stats()` → `{cumulus, nuages, pluie, triangles, megaoctets, ms, seuil, nuit, crete}` ;
  `C.meteo({cirrus, moutons, laiteux, plafond, seuil})` force une part de l’aspect (0..1), `C.meteo(null)` la rend ; `C.detruire()` rend au monde commun son dôme, sa table, ses lumières et sa courbe,
  avant que le décor ne rende la sienne. L’heure et le temps se lisent dans le monde commun ; les changer refait tout le ciel (un quart de seconde) : sous le rideau.
  Ciel : la table du monde commun (`mCielLut`) est récrite d’après un vrai calcul de l’air ; brume, mer et reflets la lisent sans rien savoir. Le dôme a la sienne, égale à l’horizon : au-dessus, la
  brume prend la couleur de l’air du bas (un versant à l’ombre reste gris-vert, pas bleu marine) et perd sa lumière directe derrière une crête qui cache un soleil bas. Le dôme est un seul triangle,
  qui porte aussi cirrus, moutons, plafond de pluie, lueur des villes, Voie lactée et lune.
  Nuit : `uCielE`, `uSolE` et `uLumCoul` sont à demi décolorés, à éclat égal (les relire, ne pas les garder) ; la courbe de couleur reçoit une ligne de plus, posée à la création, avant toute
  compilation : ce qu’aucune lampe n’éclaire tourne au gris et s’assombrit d’un tiers. Une matière qui teinte l’image déjà codée (`toneMapped: false`) y échappe : celle de l’eau est retouchée à part. De jour, rien ne change.
  Couchant (soleil sous huit degrés) : la même place reçoit l’arrondi du soir (`rond`) : l’éclat baissé les trois couleurs ensemble, avant la courbe, qui ferait virer l’or au citron. Le dôme et les nuages le font
  eux-mêmes, à mesure (`cOr`), et portent `QOR` pour ne pas le recevoir deux fois ; ainsi une crête dans la brume a la couleur du ciel qu’elle cache, un peu moins claire. Tout près du soleil, il pâlit vers un blanc chaud.
  Cumulus : un au-dessus de chaque tache d’ombre du sol, fait d’un à cinq panneaux (douze formes, jamais la même à moins de 6 km), et une couronne de petits à l’horizon (20 à 41 km), éclairés
  d’après des nuages simulés hors ligne : `data/quad/ciel/nuages.webp` et `hauts.webp` (186 Ko), par `outils/quad/ciel.py` et `ciel.c`. Leur place, le lit des cirrus et leur quantité viennent de
  `graine` (entier, facultatif) ; sans elle, de la carte, de l’heure à la création et du jour universel : deux téléphones qui partent ensemble voient le même ciel.
  Absentes du catalogue : l’ancien ciel reste ; si leur téléchargement échoue : ciel juste, sans nuages.
  Pluie : traits en trois volumes (13, 26 et 52 m), couronnes de 5 à 8 cm à moins de 7 m au sol et sur la carrosserie, embruns des roues, gouttes sur l’objectif ; le sol fonce et ses creux
  tiennent l’eau, la poussière ne vole plus (trois phrases de la matière `sol`, deux de `poussière, boue et gouttes`, changées comme ci-dessous) ; les ronds sur l’eau restent à `quad-effets.js`.
  Lointain : les mêmes boîtes au centimètre près (`S.murs`), enduits et tuiles de Provence ; versants au-delà de 1,2 km (houppes, ravins, modelé du soleil) et arbres lointains : phrases changées dans
  les matières du monde commun avant leur première compilation. Une phrase absente : un mot dans la console, et cette matière reste telle quelle.
  Coût, en `normale` : 2 appels ; 150 à 550 triangles par temps sec, 6 750 sous la pluie (`eco` 2 600, `haute` 8 250) ; 5,0 Mo de textures (`eco` 1,3) ;
  `C.maj` 0,02 ms en moyenne en roulant, sans pointe au-dessus de 0,35 ms.
- Eau, poussière, boue, gerbes, fumée : `js/sim/quad-effets.js` → `GG.sim.quadEffets.creer({THREE, renderer, scene, monde, sol, habiller, fenetre:W, qualite}) → E`
  (`E.maj(dt, camera, sujet)`, `E.roue(i, etat, vehicule)`, `E.effet(…)`, `E.stats()`, `E.detruire()`), créé et appelé par `quad-decor.js`. Eau : surface à la hauteur donnée
  par le sol, courant, transparence selon la profondeur, écume aux pierres et aux radiers, contact sombre, rides et sillage autour des pneus et du ventre ; elle reflète ciel, rives, véhicule du joueur et pont le plus proche, et se
  fond au bord de la carte dans celle de l’ourlet (plus haut). Les rides du sillage sont plus fines que les points de l’écran : ce que la pente change d’un point à son voisin (`dFdx`, `dFdy`) compte comme rugosité, pour le
  reflet comme pour l’éclat du soleil ; sans cela, chaque facette sautait du blanc au noir d’une image à l’autre. En plus : `E.prete` (Promise, à attendre avant de lever l’écran de chargement : une seconde de préparation, puis tous les
  nuanceurs de l’eau et des grains compilés ; faire suivre de trois images sous le rideau, ici comme après `E.vider()`) ; `E.surfaceEau(x, z)` (altitude de l’eau dessinée, −1e9 à sec) pour la caméra, à tenir
  35 cm au moins au-dessus ; `E.vider()` après un replacement ; `E.effet` accepte aussi 'vapeur'. Lit `v.moteur`, `v.racle` et `v.evenements` (§ 5) en plus de `v.roues[i]`. Traces, gravillons et
  gouttes retombent sur la chaussée des ponts (`S.sonde` et `S.hauteur` appelées avec `y`). Ce qui vole tient en deux appels : les grains, et les lames (§ 6 bis du fichier), rubans d’eau ou de
  vase que chaque roue ouvre de part et d’autre selon sa vitesse et son enfoncement, sans avoir à patiner. Une roue qui patine dans la vase jette en plus des langues derrière elle, larges comme le pneu (`jaillir`, `rideau`), un mètre de haut au plus pour ne cacher ni la machine ni la route, et des mottes d’un à cinq centimètres ; tout cela a la couleur de la vase du lieu, sans la teinte de la photo (un rouge négatif dans `iC` le dit au nuanceur) : teintés par un sol calcaire, les grains semblaient des miettes de biscuit. Au sortir d’une mare, les pneus marquent de boue n’importe quel sol. Une langue de vase ne luit que par fils, et ses grains moins que ceux des autres terres : en plein soleil, tout tournait au café au lait. Au couchant et sous la pluie, ces grains reçoivent au moins autant de jour que la mare d’où ils sortent (`boue`, dans `GRAIN_V`) : le sol n’en renvoyait presque plus, ils viraient à la suie. De trois mètres avant une mare à une dizaine de mètres après, tout ce qu’une roue jette est de vase, flaque ordinaire comprise (`sale`) : la physique dit encore « terre » sous une roue déjà dedans, et des miettes crème, à la teinte du calcaire, en jaillissaient. Lames libres : 10, 15 et 18 selon la qualité (8, 10 et 16 avant), mêmes plafonds de bandes (170, 260 et 400). Pneus, ventre et reflet ont les cotes de la fiche du véhicule (`v.id`, § 5.2). La poussière s’éteint dès qu’une roue touche l’eau ou la vase ; elle ne revient qu’une dizaine de mètres plus loin, peu à peu. La nuit, là où les phares ne l’éclairent pas, elle est trois fois plus légère : derrière la machine, c’était un voile noir devant la piste éclairée. Poussière, vase et saleté prennent la teinte du sol traversé : rouge ou ocre à l’Estérel, beige sur les calcaires, grise dans les marnes de l’Estéron (`limon`, § 8 du fichier, et `LIMON` de quad-modeles.js corrigent la table des sols, brune partout). Laisse dans `scene.userData.quad` `{monde, renderer, reseau, temps}` ce que les ponts viennent y prendre.

### 6.4 La nature : `js/sim/quad-fenetre.js` et `js/sim/quad-nature.js`

```
quadFenetre.creer({THREE, renderer, sol}) → W        la fenêtre fine sur la carte graphique, partagée par le sol et la nature
W.tH (R32F 512², hauteur)  W.tN (RGBA8, comme F.N)  W.tT (RG8 : nature, tassement)     tores : texel (i & 511, j & 511) = point (i, j) compté depuis (x0, z0), pas 12,5 cm
W.uniformes {uFenH, uFenN, uFenT, uFenO (x0, z0, pas, 512), uFenC (rectangle tenu : i, j du premier point, du dernier)}   W.maj(ms) → blocs envoyés (1 ms, deux ou trois blocs au moins ; ms ≥ 50 : tout, d’un coup)   W.sur[s] (le bloc montré)   W.octets   W.detruire()

quadNature.creer({THREE, renderer, scene, monde, sol, paquets, habiller, qualite, fenetre:W, x, z, progres}) → Promise<n>        x, z : départ (facultatif)
n.maj(dt, camera, sujet)   n.pousser(x, z, r, force)  (à chaque image, une fois par roue : l’herbe s’y couche, un buisson se couche tout entier ou s’écarte)   n.groupe   n.detruire()
n.preparer(x, z) → Promise (tout ce qui est proche de ce point)   n.ombres(x, z, demi) (appelé par le décor)   quadNature.formes(tampon de nature/roches.bin) → `formes` de quadSol.creer
n.stats() → {appels, triangles, detail, plantes, imposteurs, hauts, omis, caches, roches, herbe, ombres, attente, pagesLibres, perdues, echelle, ms, mo, detailMo, portrait}
             triangles sans les ombres ; mo : textures, en Mo ; omis et perdues doivent rester à 0 (une liste ou la mémoire des plantes déborderait)
```

Ordre : `quadSol.creer` (avec `formes`), `S.objets` posés, `quadDecor.creer`, `quadNature.creer` (elle lit `D.monde.quad` et `D.fenetre`), `D.nature = n`. À chaque image, `n.maj` avant
`D.maj`. Une reprise plus loin : `n.preparer` puis `D.preparer`. Des obstacles posés plus tard sont vus aussitôt (appeler `D.ombresFixes()`), mais leur bois n’a pas de photo.
Mesuré (éco ; normale ; haute) : 9 appels au plus ; 9 000 à 43 000, 32 000 à 92 000 et 71 000 à 93 000 triangles ; 12,2, 13,2 et 13,6 Mo de textures. Les images des plantes, leurs portraits et le
relief des roches sont serrés au chargement, sur le téléphone même (ETC2 et EAC, après un essai pour de vrai) : quatre fois moins de mémoire, rien de plus à télécharger. Sinon, les mêmes en clair : 28 Mo.

Placement tiré du sol (`S.plantesDe`, `S.rochesDe`, `S.objets`) : ce que l’on voit est ce que l’on heurte. Au-delà du carré, un carreau de 32 m prend en miroir les plantes et les roches de celui qui
lui fait face (`regarder`). Trois niveaux de détail, puis des portraits (quatre de côté, huit en miroir, et un d’en haut) pris au chargement sur les mêmes modèles ; on passe de l’un à l’autre en
0,3 s ; à l’arrêt, aucun fondu. Tout près de l’œil, et dans un cône qui va de l’œil au véhicule, les feuillages et les branches s’ouvrent, piqués de points ; les troncs qui passent devant la machine
pâlissent, jusqu’à 30 % seulement : on doit encore les voir en reculant ; l’herbe autour des roues reste. C’est ce qui permet à la caméra de ne plus se soucier des arbres (§ 7.3). Le pied des troncs descend
35 cm sous terre : dans une pente, il se voyait coupé net.
Dans la carte d’ombres proche, un arbre et un buisson sont toujours leur portrait, à deux mètres comme à trente : la carte se refait tous les huit mètres, et l’ombre d’un arbre qui passait alors d’un modèle à l’autre
changeait de dessin sous les roues, une fois par seconde (route sous la falaise de l’Estéron). Mesuré sur quatorze cartes de suite : 0,1 % de l’image au plus change d’un coup.
Les roches portent la matière du sol voisin (mêmes textures en tableau), plus leur propre carte de normales et de creux. L’herbe rase est semée par la carte graphique, d’après la fenêtre fine.
**L’horloge de Safari n’avance que d’une milliseconde entière.** Un budget d’une milliseconde y est donc parfois « écoulé » dès le premier geste : tout travail étalé sur les images garde un minimum compté en blocs, pas
en temps. Filmé sur un iPhone le 27 décembre 2026 : dans la boue, où les roues salissent un à quatre blocs par image, un bloc en attente faisait perdre tout le sol fin, quatre fois par seconde. Un bloc que l’on
retouche reste bon à montrer en attendant ; seul un bloc jamais arrivé borne le sol fin (`uFenR` pour le terrain et les plantes, `uFenC` pour l’eau et la poussière). Essais : `tests/test_quad_sol.js` (carte graphique
feinte, horloge à la milliseconde) et `tests/browser/test_quad_partie.js sortie` (dans la vraie mare).
Le sol donne l’essence, la place et la taille ; l’espèce se tire au sort selon le massif, l’altitude et la taille (`PAYS`, en tête de quad-nature.js : une carte de plus y voudrait sa table).
`CLARTES`, au même endroit : par plante, ce qui rend la maille lointaine et les portraits aussi clairs que le niveau moyen ; à mesurer de nouveau dès qu’une plante change de forme ou de teinte.
Là où aucune carte d’ombres ne couvre une machine (en éco ; loin du joueur), son ombre sur l’herbe, les plantes et les roches se calcule par sommet, d’après `uCorps` et `uCorpsD` du décor
(tableaux de six ; `w` : 0 rien, 1 vraie ombre, 2 ombre toute calculée) : ne pas en changer le sens d’un seul côté.
Buissons traversés : la trace des roues garde deux choses, la bande elle-même (l’herbe s’y couche brin par brin) et la même bande étalée sur un mètre. Un buisson lit la seconde à son pied, pas à chaque feuille : il s’affaisse tout entier quand on lui passe dessus, et se penche de l’autre côté quand on le frôle (`nFoule`). Chaque rameau y descend d’un bloc, selon la hauteur de son milieu, rangée avec chaque sommet du niveau fin (`tirer`, `M.milieu`) ; le bois, lui, plie. Couché point par point, un buisson avait des rameaux à cheval sur le bord de la bande, étirés d’un mètre comme de la peinture.
Pied des buissons : une ombre de contact à toute distance, au soleil comme à l’ombre ; de près, en cinq couches (`ETAGES`) qui s’éteignent en montant sur les tiges ; dessinée après le sol et avant les plantes lointaines, qu’elle barrerait d’un trait noir sur les talus. La nuit, l’herbe et le feuillage prennent les phares même vus par la tranche. Bois des arbustes assombri (`BOIS_ARBUSTE`, `brunir`).
Pierres : une ombre dès 18 cm à moins de 18 m, dès 35 cm au-delà ; pas de mousse sur les pistes.

- `nature/roches.bin` : `meta.roches [{id, forme, nature, matiere, dessin, a, b, c (m), boite, niveaux:[{v, nv, i, ni}], empreinte}]` ; sections `pos` u16×3, `nor` u8×2 (octaèdre d’axe z), `uv` u16×2,
  `ix` u16 (compté depuis `v`), rangées par plans comme au § 3.2 ; `empreintes` u8 32² par roche (`empreinte` : son rang ; ligne = z, colonne = x ; 0 : hors de la roche ; 255 : sommet).
  `boite [x0, y0, z0, x1, y1, z1]` : ce que valent 0 et 65 535 de `pos`, en mètres, à la taille naturelle a × b × c. Le pied est à y = 0 ; le dessous, fermé et plat, descend un peu
  plus bas. Un objet `forme` de A × B × C se dessine à l’échelle (A/a, B/b, C/c), tourné de −cap autour de y. `formes[k] = {nature, a, b, c, n:32, h}`, dans l’ordre de `meta.roches`.
  `matiere` : la nature dont la roche porte le carreau (un galet, nature 4, porte le calcaire : couvert de l’image d’autres galets, il aurait l’air d’un béton).
  `dessin` : part des écarts de couleur de ce carreau à garder autour de sa moyenne (calcaire 0,7, rhyolite 0,9, galet 0,45 : au-delà, il paraît moisi).
  Vingt fiches pour seize roches : plusieurs fiches peuvent avoir les mêmes `niveaux` ; `forme` nomme la roche, `nature` dit de quel pays est la fiche. Leur **ordre** règle ce que l’on voit : le sol tire
  une fiche au hasard, puis avance jusqu’à la première du pays. Les rangs 2, 3 et 4 (arrondie, usée, dalle) servent aux missions : ne pas les déplacer. Les lames du lapiaz (`lames-a`, `lames-b`,
  `lame`) s’allongent le long de x : pour les coucher dans les diaclases, `cap` = direction des fentes − 90°.
  Image grise `nature/roches.webp`, 2 048² en quatre quarts : normale x, normale y ; dessous, creux (1 : ouvert) et hauteur. `uv` : dans un quart, depuis le coin haut gauche.
  Normale du repère (u, v, N) commune aux trois niveaux, y vers le **haut** de l’image, donc vers −v ; `n.xy = (2v − 1) × meta.image.normale` ; hauteur (m) = `(v − 0,5) × meta.image.relief × max(a, c)`.
- `nature/plantes.bin` : `meta.plantes [{essence, variantes:[{nom, h, r (m), teinte:[r, v, b], bois:[r, v, b], boite, niveaux:[{v, nv, i, ni}]}]}]` ; `pos`, `nor`, `uv`, `ix`, `boite` : comme les
  roches, pied du tronc en (0, 0, 0), y vers le haut, `uv` sur toute l’image ; `h`, `r` : cime et demi-largeur du feuillage visible. Échelle : h voulue / h ; en largeur, r voulu / r, entre 0,65 et 1,5 fois
  la hauteur. Les niveaux moyen et lointain des arbres et des buissons à rameaux n’ont que leur bois : `tailler`, dans quad-nature.js, y remet au chargement de vrais rameaux du niveau proche, moins
  nombreux et plus grands. `vie` u8×2 par plans : souplesse au vent (0 au pied, 1 au bout des rameaux), ombre propre (part de ciel vue).
  Couleur `nature/plantes.webp`, 1 024 × 2 304 ; détourage `a = (alpha − p) / (1 − p)`, `p = meta.plancher` (0,25 : l’alpha n’est jamais nul, les couleurs étalées sous les bords survivent
  à la prémultiplication). `nature/plantes-relief.webp`, grise, quatre quarts de 512 × 1 152 : normale x, normale y (vers le haut de l’image), translucidité (< 0,08 : bois, que
  `bois` colore ; `teinte` colore le reste), finesse (1 : aiguilles et brins ; 0 : larges feuilles ; aussi la liste `meta.doux`). `meta.carreaux {nom:[x, y, l, h]}` en points, `meta.metres` : largeur vraie des
  écorces, `meta.moyennes` : couleur des herbes. Réduire l’image carreau par carreau, en gardant la part de points où `a` > 0,5 et en ravivant opacité et couleur (`reduire`), sinon les pins fondent au loin et
  les chênes tournent au carton. La normale des feuillages est celle du houppier : ne pas la retourner sur l’envers des plaques ; une plaque vue par la tranche se clairsème feuille après feuille.
  r159 recopie `map`, `alphaTest` et `side` de la matière dans la matière d’ombre : lui donner un `alphaTest`, sinon l’ombre est pleine.
  Aux niveaux moyen et lointain, lire dans la carte d’ombre l’ombre des autres, pas la sienne (de grandes plaques s’y ombreraient en polygones noirs ; l’ombre propre est déjà dans `vie`) :
  `vDirectionalShadowCoord[i].z -= 2 r / (far − near) × min(1, 3 × souplesse)` dans le nuanceur de sommets ; le tronc garde ainsi l’ombre du houppier.
  Leur feuillage garde alors `min(1, 0,3 + 0,8 × n·l)` du soleil direct : sans cela, il est 15 à 30 % plus clair qu’au niveau proche et le passage se voit.

### 6.5 Modèles : `data/quad/vehicules/<id>.bin` (GGP1) et `js/sim/quad-modeles.js` → `GG.sim.quadModeles`

```
quadModeles.creer(id, {THREE, renderer, paquets, habiller, qualite, sol, carte, couleur, tenue, tenuePassager, pilote:bool, passager:bool, loin:bool, fantome:bool|'#rrggbb', serrer:bool}) → Promise<m>
m.groupe   m.maj(v, dt, camera)   m.phares(k)   m.freins(k|null)   m.salir(boue 0..1, poussiere 0..1, terre [r, v, b])   m.mouiller(pluie 0..1)   m.vue('pilote'|'dehors')
m.pousser(k)   m.reperes {oeil, casque, treuil, phareG, phareD…}   m.monde(nom, sortie)   m.regard   m.compiler(camera, scene) → Promise   m.octets   m.stats()   m.detruire()
```
`sol` : S du § 4, pour que la gomme épouse la roche et que le pilote tombé se pose. `carte` : les uniformes du décor ; l’écran central du buggy y lit la vraie carte du lieu, l’avant en haut, et son
rétroviseur le pays derrière lui, sans une image de plus (leur place est écrite dans le nuanceur : `tests/test_quad_jeu.js` vérifie que le modèle s’y tient). `m.vue('pilote')` : ni casque ni sac, et rien
de lui n’est tranché par le plan proche. `terre` : le sol tel que la table le peint ; claire, elle est prise pour sèche et sa boue est plus sombre. La poussière prend d’abord au bas de caisse et dans les
creux ; en roulant, elle tend vers 0,35, en plus de deux minutes de piste sèche. `quad-jeu.js` en pose un voile au départ (0,05, couleur de la piste ; rien sous la pluie ni pour un fantôme). Le détail est
en tête du fichier.
Une machine absente de la table (`vehicules/<id>.bin`) prend la carrosserie du Sanglier, et sa propre conduite : le chargeur (`carrosseries`) et `creer` font le même choix, le jeu reste jouable en entier.

Un véhicule est **un seul maillage à os rigides** (chaque sommet suit une pièce) et un petit maillage transparent : 2 ou 3 appels de dessin. Compté, pilote et ombre du monde compris : 5 appels et
42 000 triangles, un appel de plus feux allumés (leur halo). S’y ajoute, dans `m.maj` et pour la seule machine du joueur hors économie, une carte d’ombre à elle, la seule assez fine pour ce qu’elle se
porte à elle-même (1 024², 1 536² en qualité haute, 2 appels, 21 400 triangles en profondeur) : d’où `renderer`, et `m.maj` avant le rendu de l’image. Adversaire (`loin`) : 2 appels, 4 100 triangles ; les deux plus grands à
l’écran retrouvent leurs vraies roues (4 appels, 16 600), et le premier, en qualité haute, toute la machine. Les images sont serrées au chargement par la carte graphique (ETC2 et EAC), relues et
comparées : 13 Mo au lieu de 29. Rien de tel avec les `-hd.bin`, ni sur un rendu logiciel (navigateur d’essai), où `serrer: true` l’impose.
Pièces (os), mêmes noms partout : `caisse`, `guidon` ou `volant`, et pour chaque roue k = `avG avD arG arD` : `roue_k`, `moyeu_k`, `triHaut_k`, `triBas_k`
(ou `bras_k`, ou `brasAr` pour un pont rigide), `amortoHaut_k`, `amortoBas_k`, `ressort_k`, `biellette_k`, `cardan_k`, `antiroulis_k` ; pont rigide, un seul amortisseur derrière : `amortoHaut_ar`, `amortoBas_ar`, `ressort_ar` ; `treuil` ; `chaine` (Sauterelle : du pignon à l’essieu, `sur: 'brasAr'`, `etire: 1` ; sa bande de la planche porte 42 paires de maillons, qui défilent avec la roue).
La Tarasque y ajoute `rampe` (optique de toit) et `secours` (la roue de secours et ses sangles, qu’on peut ôter quand la benne porte autre chose) ; ses repères du passager portent le suffixe P
(`assiseP`, `mainDP`, `piedGP`, `piedDP`), `porteBagagesAr` dit où poser la charge (sur la roue de secours ; `plateau` : au fond de la benne, `secours` ôtée), et `meta.demultiplication` combien de fois le volant tourne pour un tour de roue.
Sections : `pos` u16 ×3 (dans `meta.boite`), `nor` u8 ×2 (octaèdre), `uv` u16 ×2, `os` u8, `liv` u8 (part de la couleur de livrée), `met` u8 (métal),
`lum` u8 (0 rien, 1 phares, 2 feux arrière, 3 écran), `ix` u16, et les mêmes suffixées `L` pour le modèle de loin ; de près seulement, `mat` u8 (le grain, ci-dessous).
`meta` : `{id, boite, pieces:[{nom, parent, pivot:[x,y,z], axe:[x,y,z], bout:[x,y,z], sur}], reperes:{mainG, mainD, piedG, piedD, assise, oeil, treuil, phareG, phareD, feuG, feuD…},
lots:[{materiau:'plein'|'verre', debut, n}]}`, tout dans le repère du véhicule au repos. `axe` : charnière ; `bout` : l’autre attache au repos (rotule d’un triangle, bas d’un
amortisseur, croisillon extérieur d’un cardan) et `sur` la pièce qui la porte. L’image oriente chaque pièce de son pivot vers son bout : bras, amortisseurs et cardans suivent la roue.
Cartes cuites par véhicule : `<id>-couleur.webp` (1 024² opaque ; les zones de livrée y sont peintes en gris clair, multipliées par la teinte choisie) et
`<id>-relief.webp` (2 048² **gris**, quatre quarts : normale x, normale y, occlusion, rugosité).
Lecture : une section à k composantes est rangée **par plans** (tous les x, puis tous les y… ; `pas` = nombre de sommets). Position = a + (b − a) · v / 65 535, `boite` = `[a, b]` ;
`nor` : (v − 128) / 127, octaèdre replié sur z ; `uv` = v / 65 535, v vers le bas de l’image (`flipY = false`). Relief : normale x en haut à gauche, y en haut à droite,
occlusion en bas à gauche, rugosité en bas à droite. Normale des cartes : (v − 128) / 127, x le long des u, y le long
des v, z reconstruit, repère tangent par dérivées (`perturbNormal2Arb`), pièces en miroir comprises. Le gris de livrée vaut 0,61 en linéaire (Grillon 0,39, Sauterelle 0,33) : teinte = 0,56 × couleur voulue / gris, un peu plus vive ; plus claire, le plein soleil la blanchissait.
`lots` et `lotsL` : `debut` et `n` en indices ; `plein` se dessine sur ses **deux faces** (`DoubleSide` : les coques n’ont pas d’envers), `verre` sur une seule. `etire: 1` : la pièce s’allonge le long de pivot → bout pour toucher exactement. `antiroulis_k` : levier de barre, comme un bras. `brasAr` (pont rigide) se déclare
comme un bras ordinaire : `bout` sur l’essieu, `sur: 'moyeu_arD'`, `etire: 1` ; les deux `moyeu_ar*` tiennent à la caisse, jamais à lui (chacun attendrait l’autre, et le pont se poserait de travers).
`cinematique` `{av, ar}` : lignes `[course, dx, carrossage]` qui gardent les bras à leur longueur ; moyeu droit = déplacé de (dx, course), tourné de `carrossage` autour de z, puis
braqué autour de son `axe` ; à gauche, dx et carrossage changent de signe. Les `axe` montrent la droite ou le haut : tourner de −`angle` (roues) et de −`braquage` (moyeux avant,
guidon). `ecran` : centre et demi-côtés de l’afficheur. La règle écrite noir sur blanc : `poser()` dans `outils/quad/atelier.py`.
Grain de près, commun à toutes les machines (sans lui, le modèle reste juste) : `vehicules/grain.webp`, planche grise de quatre colonnes (plastique, cuir, fonte, gomme) et trois
rangs (normale x, normale y, rugosité ; repos à 128), un carreau = 80 mm. `mat` = 0 : lisse ; sinon colonne (mat − 1) mod 4, répétée 8 · 2^(⌊(mat − 1) / 4⌋ / 3) fois par unité d’`uv`.
À lire dans une texture à couches qui se répète, avec ses réductions : normale xy += (v − 128) / 127, rugosité += (v − 128) / 254, fondu entre 3 et 7 m.
Pilote : `pilote.bin`, maillage à 20 os (quatre poids par sommet), posé par cinématique inverse : mains aux poignées, pieds aux repose-pieds, bassin selon
`v.pilote`, tête qui garde l’horizon. Le jeu y coud, sans appel de plus, ses gants et le harnais du buggy, qui suit le buste ; de près, celui que le modèle pose sur le siège n’est alors plus
dessiné. Triangles : Sanglier 29 000, petits quads 25 000, buggy 32 000, pilote 9 000 (12 000 dans ses yeux, 14 000 à moins de deux mètres) ; de loin 3 000 et 1 200.
Ses sections et ses cartes se lisent comme celles d’un véhicule ; `os` et `poids` : u8 ×4 chacun, par plans (poids / 255, de somme 1). Repère du pilote : origine à l’assise, x à droite,
y en haut, avant vers −z. `meta` : `{os:[{nom, parent, tete, bout, repos}], prises:{mainG, mainD:{p, axe}, piedG, piedD, oeil, casque:{p}}, lots:[corps, casque, sac]}`, dans la posture de
référence (assis, mains fermées sur des poignées de 32 mm) ; `repos` : quaternion [x, y, z, w] du repère de l’os (x charnière, y le long de l’os) ; `axe` : celui de la poignée, vers l’extérieur.
Un os posé est (q, t) : sommet = Σ poids · (q · (x − tete) + t). Tout se dessine sur deux faces ; le lot `casque` (et tour de cou) se cache en vue du pilote, le lot `sac` dans un baquet.
La règle à recopier : `poser()` (cinématique inverse) et `posture(avant, cote, debout, appui)` (de `v.pilote` au bassin, au buste et aux `coudes` : 0 ils tombent le long du
corps, assis ; 1 ils sortent, debout) dans `outils/quad/pilote.py` ; debout, le jeu couche le buste et plie les genoux davantage. En marche arrière, le pilote regarde par-dessus son épaule (la vue du pilote, elle, passe derrière la machine : ci-dessous). Le pouce droit est posé derrière la gâchette des gaz ; le bras qui salue est donc le gauche, au poing fermé.
Boue : gomme et jantes s’en couvrent aux premiers tours, et la perdent en roulant au sec ou au gué ; prise dans la vase, la machine les a déjà chargées. Feux allumés dès le crépuscule ; de face, un phare éblouit.
`meta.gris` : gris moyen des zones de livrée du pilote, en linéaire, à mettre à la place de 0,61. Vue du pilote sur un quad, buste redressé de 20° : caméra 2 cm au-dessus et 10 cm en
arrière de `oeil`, 30° vers le bas (20° dans le buggy), champ 80°, plan proche 0,10 m ; on voit gants, avant-bras, guidon et écran, jamais les épaules ni le col. Le regard suit les deux cinquièmes
du tangage et le quart de la pente qui vient (un tiers dans le buggy), et debout il ne baisse que de 6° : en roulant, l’horizon reste en haut de l’image, et dans une côte on en voit le bout. Il va dans le virage : jusqu’à 29° au pas, 9° en vitesse.
La vue sort d’elle-même quand on n’y verrait plus rien : pilote tombé ou machine sur le toit (elle ne rentre qu’une fois, tout remis d’aplomb), et marche arrière de plus d’une demi-seconde (tourner la tête mettrait la
direction à l’envers de l’image). `K.tete` : la machine dont le pilote a ôté son casque pour elle ; quoi que l’on regarde ensuite, on le lui rend. Un fantôme est invisible à moins d’un mètre trente de l’œil, entier à trois. Le soleil, sur la peinture à moins d’un mètre cinquante, s’étale
au lieu d’y faire un aplat blanc (`G_VU`, `G_CREUX`).
Gants : sections `…G`, la main droite seule, dont la gauche est le reflet, en deux finesses (`meta.gants.triangles`) : 3 100 par main dans les yeux du pilote et de tout près, 520 en poursuite. `osG` : place
sur la chaîne avant-bras → main → index, en soixante-troisièmes ; `livG` : 255 teinté, 1 l’ourlet de la manche, taillé à part pour le bras gauche (`posO`, `norO`) ; `posP`, `norP` : le pouce droit, derrière
la palette des gaz. Sept os de plus : trois phalanges par index (20 à 25) et ce pouce (26). Sur un quad, l’index serre le levier de frein et le pouce pousse la palette, que le jeu détache du guidon au
chargement (`detacher`) ; `LEVIER` et `PALETTE` : le point touché, par machine, à revoir si un guidon change. Au volant, la main roule autour de la jante pour garder le poignet à vingt degrés vers le
dos, et reprend plus loin avant de cacher le compteur ou d’entrer dans la cuisse. Image des gants : 1,35 mm par point en moyenne, 0,7 en haute finesse. Les refaire sans toucher au reste du pilote : `gants_fins`, `greffer`, `greffer_hd`.

## 7. Commandes et affichage

- Direction : téléphone incliné comme un guidon (réglage d’office) ou pouce gauche. Pièces communes `commandes.js` et `inclinaison.js`, type `voiture`.
- **Gaz et frein progressifs** : le doigt posé sur la pédale commune dose par sa hauteur (`quad-jeu.js` lit la position du doigt sur l’élément de `commandes.js`).
- Marche arrière : à l’arrêt, relâcher puis tenir le frein 0,4 s (§ 5.4).
- Boutons (48 px au moins) : transmission `2RM → 4RM → BLOC`, gamme `H / L`, treuil (visible quand il sert ; l’ancre proposée est à moins de 15 m, la portée du câble) ou, sans treuil, « Pousser »
  (le pilote descend ; il remonte tout seul), vue, pause. Le blocage arrière du buggy vient avec `BLOC`.
- Posture : automatique ; en réaliste, l’avant-arrière du téléphone peut la commander (réglage).
- Affichage, verre sombre, coins et bords seulement : vitesse, rapport, mode ; **inclinomètre** (roulis, tangage, seuil qui rougit) ; **quatre roues** qui
  s’éclairent quand elles patinent ou décollent, avec les blocages dessinés ; flèche et distance du prochain passage ; un seul message à la fois, en haut. Dans l’œil du pilote, la machine montre
  elle-même vitesse, rapport et modes : seul reste l’inclinomètre (ou la tension du câble), au-dessus du pouce de direction (sous la carte de l’objectif ; à droite, sous « Vue », pour un gaucher),
  et le bas de l’image est aux mains. Sur le Grillon et la Sauterelle, au compteur trop petit (huit ou neuf points), la vitesse et le rapport restent avec lui. À plusieurs, la liste des amis ne descend
  jamais sur un bouton : elle se serre, puis ne garde que soi et ses voisins.
- Vues : poursuite (au pas, en courte, elle descend d’elle-même près des roues), franchissement (basse, trois quarts arrière), pilote ; vue de dessus : la carte (§ 7.2), depuis la pause.

### 7.1 Le son : `js/sim/quad-sons.js` → `GG.sim.quadSons` (tout est calculé, aucun fichier audio)

```
quadSons.preparer(id | [ids]) → Promise      fabrique les sons par tranches de quelques millisecondes : à lancer pendant le chargement (en route, un petit pas toutes les 40 ms)
Q = quadSons.creer({sons, vehicule, passager, sol, heure, meteo, volume})      sons : l’objet de GG.sim.sons.creer()
Q.maj(v, dt, camera)      une fois par image ; lit tout dans l’état de la physique (§ 5), v.evenements compris (ne pas les redire par Q.evenement)
                          plus d’appel pendant une demi-seconde (image perdue, avarie, page figée) : silence ; l’appel suivant rend le son
Q.autre(k, w, camera)     moteur d’un autre joueur, k de 0 à 7, après maj ; w de la forme de v ; null : il est parti
Q.cable(w)                le treuil d’un autre tient ma machine : on entend le câble ici, son moteur au loin ; w de la forme de v.treuil, avant maj ; null : lâché
Q.jouer(nom, {volume, hauteur, pan, delai})   quadSons.noms : 'crabot', 'verrou', 'levier', 'relais', 'porte', 'pierre', 'cloche'…
Q.reglages({heure, meteo, volume, ambiance})   Q.pause(oui)   Q.detruire()   quadSons.rendre(scene, secondes) → Promise<AudioBuffer>, .duree(), .pire() : millisecondes de fabrication, et le plus long bloc (essais)
```

Un moteur = des suites d’explosions calculées une à une, dans un pot fixe (filtre à convolution) : la hauteur monte avec les tours, pas la taille de l’échappement. Un sol = une
pluie de grains propre à sa nature (colonne `son` de `NATURES`). En régime, aucun nœud n’est créé : seuls en lancent un les faits, le pneu qui prend une arête et la boucle qui se réveille. À allure constante le moteur s’efface peu à peu ; à
l’arrêt, le lieu revient (vent, cigales, oiseaux, rivière selon sa distance, sonnailles sur le plateau). Un choc franc monte avec la charge du moteur et creuse un court instant tout le reste (3,6 dB au
plus) : il s’entend même plein gaz. Un nouvel événement de la physique est ignoré sans erreur : l’ajouter dans `fait`.

### 7.2 La carte : `js/sim/quad-carte.js` → `GG.sim.quadCarte`

```
C = quadCarte.creer({sol:S, table})   C.pret → Promise   C.avancement 0..1      le fond se calcule seul, par tranches ; on peut dessiner aussitôt
C.dessiner(canevas, vue) → true si rien ne manque       vue {x, z, echelle, densite, cap, vehicule {x, z, cap}, cible, repere, franchir, portes, ligne, avance, trace, nTrace, autres, marges}
C.toucher(px, py, canevas, vue) → {x, z}                C.viser(px, py, canevas, vue) → {x, z, nom?, franchir?, deja?}      le franchissement à moins de 40 points du doigt, sinon l’endroit
C.cadrer(vue, points, canevas)      règle x, z et echelle pour tout montrer      C.montrer(vue, canevas)      l’ouverture en sortie libre : le véhicule, la cible, les franchissements proches
C.mener(canevas, vue, {point, surPose, surVue}) → {redessiner(), aller(x, z, echelle), fermer()}      les doigts : glisser avec élan, pincer, toucher = surPose(C.viser(…))
C.reposer()   (la carte se ferme : rend ses images)     C.detruire()
```

`echelle` : mètres par point d’écran, de 0,3 (de tout près) à 7 (le carré entier) ; `densite` : vrais points par point (2) ; `marges` {g, d, h, b, coin} : bords pris par des boutons ; `coin` : la hauteur jusqu’où la marge de droite est prise. Le jeu mesure ses boutons (« Fermer », « Où suis-je », « Rejoindre Léa ») : plus bas qu’eux, la carte se voit jusqu’au bord, et qui y roule y est dessiné.
`portes` = `M.passages`, `ligne` = `M.ligne`, `avance` = mètres faits dessus, `trace` = `[x, z, x, z…]` avec `nTrace` nombres. La dernière vue est redessinée d’elle-même tant que des feuilles
manquent : modifier l’objet, puis rappeler `dessiner`. Courbes tous les 10 m, une sur cinq grasse et cotée ; les chevrons pointent vers le haut de la côte.
`franchir` = la liste d’une sortie libre `[{nom, x, z, r, fait}]`, relue à chaque dessin : un losange par franchissement, creux à faire, plein réussi, et leur compte au-dessus de l’échelle. Celui où
est `cible` est cerclé et nommé. Le nom des autres paraît quand le doigt approche ; le lever choisit, glisser y renonce ; `deja` : la flèche y mène déjà, le toucher de nouveau l’éteint.
`autres` = `[{x, z, cap, nom, couleur}]`, les amis : une pointe à la teinte de chacun, son nom dessous, sur un petit fond clair ; serrés, les noms se rangent en colonne à côté du groupe ; hors de la vue,
une pastille au bord, avec son nom et sa distance (le dessin pose alors sur l’élément `bord`, `bx`, `bz` : l’endroit du monde qui est sous elle). `montrer` cadre tout le monde d’abord, les franchissements ensuite.
Donnée dans `portes` et sans `cap`, la même liste se montre de même (noms repris par leur rang : `NOMS`, mot pour mot ceux de `FRANCHIS`, dans le même ordre ; l’essai compare).
De tout près (moins de 0,75 m par point), le relief est celui où l’on roule, à 50 cm. Essais : `tests/browser/test_quad_carte.js`.

### 7.3 La partie : `js/sim/quad-jeu.js` → `GG.sim.quadJeu` (`lancer(o)`, § 8.1 ; `oublier()` rend le terrain gardé quatre minutes en réserve)

- Les machines sont dans une liste : `jeu().machines [{role:'moi'|'panne'|'rival'|'ami'|'fantome', id, nom, v, m, F}]`, la mienne d’abord ; `v` se lit comme au § 5, `m` comme au § 6.5. Ce que l’on y
  ajoute est animé, entendu (`quadSons.autre`) et heurté : la partie appelle seule `quadPhysique.toucher`, deux à deux, avant `pas`, **sauf** entre la mienne et une machine `'ami'` : celle-là, c’est
  `E.toucher(v)` (§ 8.3) qui la heurte et la tire, à cette même place dans l’image. Les deux à la fois compteraient chaque choc deux fois.
- Une image : commandes → `aider` → contacts → `pas` → fenêtres fines du sol → mission → caméra → modèles, nature, décor → sons → affichage → rendu. Un saut de place passe par `sauter` :
  voile de 0,35 s, `D.preparer` et `n.preparer` avant de le lever. Les fenêtres se partagent un brouillon : une seule avance par image, la mienne d’abord, puis celles des autres machines.
- En balade, neuf endroits à franchir par terrain (`GG.byId.quad.FRANCHIS`, dans `js/games/quad.js` : une seule table pour le menu et pour le jeu ; `quadJeu.defis(carte)` : combien). La flèche va
  au plus proche, ou à celui que l’on a touché sur la carte (`balade.choisir`) jusqu’à ce qu’il soit franchi ; ailleurs sur la carte, le toucher pose un repère. Quatre fanions, le long d’une
  ligne roulée pour de bon (`cap` ; un seul sens si le drapeau est à 1) ; traversé de part en part, il est coché pour toujours (`franchis`, § 8.1). La mare de chaque terrain est
  creusée par le jeu (`bourbiers` de `creer`, § 4) : elle rend toujours la machine, gaz ouverts, même en deux roues et au pas (demandé par le propriétaire). Seule la fosse du treuil retient les deux lourdes, gaz à fond en 2RM, en 4RM ou bloqué (en « Réaliste », le Sanglier en sort une fois sur deux) ; les bourbiers de mission, plus profonds, rendent la machine gaz à fond en 4RM, pas toujours en 2RM (on dit alors de passer en 4RM). D’un filet de gaz, on reste dans toutes. Neuf mètres de long, trois à quatre secondes de vraie boue ; cinq au temps où les machines y restaient. L’ordre de la table ne change plus : on n’en ajoute qu’à la fin.
- La caméra laisse toujours les roues au-dessus du bloc des chiffres (`K.bas`, mesuré par `H.placer`), quelle que soit la pente, **sauf** quand son bras est raccourci : elle regarderait alors ses pieds.
- **Seuls le sol, la roche et les murs raccourcissent le bras de la caméra.** Les arbres et les buissons ne le touchent plus : ils pâlissent devant la machine (§ 6.4). Un tronc derrière soi collait la caméra à deux
  mètres, et le regard tombait au sol : dans les bois de Barnabé, l’horizon sortait de l’image 59 % du temps, avec huit sauts et douze pivots en 36 secondes ; plus un seul aujourd’hui. Contre un arbre, elle ne
  tourne plus d’elle-même. Les films et le spectateur, eux, s’écartent encore des troncs. Machine couchée : l’objectif reste à 80 cm du sol au moins, tout autour, pour qu’une bosse ne la cache pas.
- **La netteté** se règle ici, pas dans l’écran commun (`quadJeu._nettete` : `regle`, `pose`, `pardonne`). Le propriétaire a joué le 27 décembre sur un iPhone bridé à 30 images par seconde (sa vidéo : 29 à 30, quoi que
  l’on dessine ; iOS le fait en économie d’énergie, ou quand le téléphone chauffe). L’écran commun, qui vise 60, baissait la netteté pour rien, restait coincé au plus flou, et classait le téléphone « trop lent » pour
  sept jours. Ici, une baisse se juge sur ce qu’elle rapporte depuis son point de départ. Rien : la netteté est rendue, et l’on vise 30 images bien régulières ; de temps en temps, ou dès que des images plus vives
  reviennent, on regarde s’il sait de nouveau aller plus vite. Des images trop longues sans que la netteté y soit pour rien : c’est l’herbe et le lointain qui s’allègent (`alleger`). « Trop lent » ne se dit que si les points
  comptent. Le régulateur de la partie prend cette méthode à sa première image ; l’avion et la voiture gardent la leur. Essais : huit téléphones imaginaires dans `tests/test_quad_jeu.js`.
- Ce qui bouge à chaque image dans l’affichage ne bouge que par `transform`, sans ombre calculée (`filter`) : la flèche, l’ancre, le trait des pédales.
- Un conseil (§ 5.4) fait battre son bouton, ou la pédale : le frein quand il faut reculer, les gaz quand il faut avancer. Toucher le bouton qui bat mène à ce que dit le conseil, pas au cran suivant. Rien où accrocher le câble, ou dix secondes
  à pousser pour rien : c’est « Repartir » qui bat. La partie en a cinq à elle : `rien` et `vain` (« Repartir »), `cable` (le câble tire, ou les gaz, depuis trois secondes et demie sans que rien ne vienne : le bouton devient « Décrocher »), `couche` et
  `selle` (à terre : « Touchez « Relever » », et aucun autre bouton pour s’y tromper). Un arbre ou un mur devant : le treuil n’est pas proposé, il ne ferait qu’y serrer la machine ; on recule.
- La réponse à un toucher (nouvel état, ou refus et sa raison) prend aussitôt la place du conseil affiché. Une étape faite, sa consigne quitte l’écran et la file, et la suivante arrive sans attendre.
- La flèche dit de combien braquer : elle se lit depuis le guidon (`v.cap`), jamais depuis la caméra, qui se met de trois quarts dans les passages lents. Elle ne montre jamais derrière au départ d’une sortie libre :
  on part dans le sens prévu ; dans l’autre si le premier franchissement à trouver est à moins de 400 m dans le dos, ou s’il n’y en a aucun devant (`_vers`). S’il est plus loin, la flèche en montre d’abord un devant (`B.partir`), et le cède au plus proche dès que l’on va vers lui, dès que l’on en a franchi un autre, ou après « Recommencer ».
  Retourné à coup sûr, « Le Hameau » s’ouvrait sur un sentier de 1,5 m entre des arbres et le vide, « Le Petit Plan » sur un cul-de-sac.
- Un fanion que l’objectif va traverser se replie (à moins de deux mètres) : sinon, un ruban barre toute l’image.
- Tout message passe par `H.toast(texte, genre)`, genres `geste, etat, refus, aide, or, long, mal, compte` ; `H.obei(quoi)`, `H.tait(quoi)` retirent un texte qui n’est plus vrai.
- À plusieurs, tout est dans `creerEnsemble` (§ 13 du fichier), que la partie voit comme `jeu().ens` et n’appelle qu’à travers lui : voir la fin du § 8.3.
- Essais : `GG.sim.test` (`etat, avancer(s), commander(fn), camera(nom), aller(x, z, cap), geler(oui), jeu(), finir()`), `tests/browser/test_quad_messages.js` (les mots, les mains), `tests/browser/test_quad_partie.js` (rien de gagné ne se perd :
  image coupée, « Repartir », tour par tour, cartons et consignes à leur place ; avec des amis simulés, `a-plusieurs`, une balade, `zone`, `course`, et `salon`, du vrai menu à la vraie partie) et
  `tests/test_quad_jeu.js`, qui roule chaque endroit à franchir des sorties libres, et vérifie les six places de chaque départ et « Rejoindre ».

## 8. Missions, sorties libres, progression

- Table légère dans `js/games/quad.js` : `CHAPITRES [{id, nom, etoiles (pour l’ouvrir), txt}]` et `MISSIONS [{id, chapitre, nom, carte, vehicule, heure, meteo, texte, objectifs:[3
  phrases], minutes, conseil, lieu, ici:[x, z] (mètres depuis le coin nord-ouest : le point sur la carte du menu)}]`, plus `avec:[véhicules]` (à charger aussi), `chrono` et
  `permis:[véhicules]` (parcours ouverts aux chronos). Seuils, minutes et objectifs chiffrés s’y règlent d’après les vrais tracés.
- Tracés, obstacles et règles dans `js/sim/quad-missions.js`, pur calcul, avec les mêmes identifiants, essayés dans Node par un pilote simulé
  (`tests/outils/pilote-quad.js`) qui doit **réussir chaque mission** par les seules commandes d’un joueur. Son temps fait foi : l’étoile de temps à 1,3 fois (1,15 pour les trois spéciales : là, il faut piloter).
  Le temps d’or (`ORS`, là où le temps compte) est celui du même quand il s’applique (« vif », plus vite que la fiche là où elle ménage la machine) plus 8 %, et toujours moins que `TEMPS`,
  spéciales à part ; il se gagne dans les règles : toutes les portes, et la deuxième étoile. Battu, le premier objectif le dit et `res.moniteur` est vrai.
- **Le sol, la conduite, les roches ou une mission ont changé** : `node tests/outils/pilote-quad.js recaler -p2` (quelques minutes) revérifie lignes, portes et reprises, fait rouler le pilote, récrit
  les temps (`TEMPS`, `ORS`) et ce qui en découle au menu (départ, minutes, objectifs 2 et 3), et dit ce qui reste à regarder. `jouer`, `verifier`, `voie` : voir son en-tête.
- **27 décembre, machines plus fortes** (demandé par le propriétaire, § 5) : tous les temps ont été refaits ; `trial-4` et `trial-5` se jouent en 4RM, BLOC seulement là où une roue se lève (bloqué d’un bout à l’autre, on ne
  tournait plus assez court) ; `lapiaz`, `escalier` et `trial-3` restent en BLOC. « Nuit au col des Monges » : ses deux pierres rapprochées sont là où la piste est droite et rapide (188 et 198 m) : à la vue des phares on passe, gaz collés jamais. Le pierrier se passe parfois en longue,
  mais au frein tout du long.
  Deux essais au navigateur ont changé de geste, pas d’exigence : on accélère moins longtemps avant de regarder le feu stop (au bout de deux secondes, l’aide freine d’elle-même, et le feu a raison de s’allumer),
  et les arbres lointains se comptent toujours du même endroit.
- Dans la partie : `quadMissions.sol(id)` se joint aux options de `quadSol.creer` (vase à creuser ; `humidite` et `gras`, si la leçon veut un sol plus trempé et plus gras que ne le dit le ciel ; hors des pistes, passage débarrassé des pierres semées et des arbres) ;
  `M = creer(id | {libre}, S, {vehicule, aide})`, `M.placer()` (les autres machines), puis à chaque image `aider → pas → M.conduire(dt, v) → M.maj(v, joueur, dt)`. L’en-tête du fichier dit tout.
  `aide` : celle du joueur, que ses rivaux prennent aussi ('assiste' sans rien dire). `couleur` : la sienne ; un rival qui l’aurait, ou presque, court en vert vif.
- Une pierre posée se demande par son allure (`dalle`, `arrondie`, `usee`, `bloc`, `chaos`, `plaque`, `lames-a`, `lames-b`) : on prend la plus ressemblante de `roches.bin`, jamais un rang.
- À l’école, hors des pistes, on ôte les roches semées à sept mètres de chaque côté de la ligne (`couloir`, ronds `{roches: true}` de `degage`) : une pierre cachée dans l’herbe couchait un débutant dans sa toute première leçon.
  Dans cette leçon-là (`discret: true`), une étoile perdue ne se dit pas ; et nulle part on ne parle d’étoile à qui est à terre.
- Une leçon fait sentir l’échec avant la solution : `attend(M, v, joueur)` clôt une étape sans porte ; `conseils:[{t, d, si}]` se disent à qui reste planté `d` secondes, sans jamais remplacer
  la consigne ; `sinon:{t, si}` donne l’autre phrase quand la machine a passé en force ; `notes:[{s, t}]` parlent en route (jamais plus d’une minute de silence). Tout ce qui est écrit doit se dire :
  l’essai le vérifie. Une phrase ne demande jamais un geste que l’écran n’offre pas (le pilote se penche et se lève tout seul).
  Dans un bourbier, on dit d’abord « Tous les gaz, et gardez-les » ; le treuil n’est proposé qu’après six secondes sans avancer.
- `{g:'chicane', s, n, pas, e, l, v}` dans `pts` : `n` portes décalées de `e` m, à droite puis à gauche (`e` négatif : l’inverse). C’est ce qui oblige à lever le pied : pouce collé aux gaz, on n’a pas trois étoiles. `verifier` refuse celle qui envoie dans un talus, se prend tout droit ou finit devant un ressaut de plus de 30 cm.
  Seize à dix-huit mètres d’une porte à l’autre : plus serrées, le Grillon et le Sanglier s’y couchent dès que l’aide baisse. Elle se pose là où le bas-côté est plat jusqu’au-delà des piquets :
  sur une voie de deux mètres taillée à flanc, elle envoie dans le talus (`verifier` refuse plus de 10 % de pente entre la ligne et le piquet du dehors, et des portes si peu décalées qu’on les
  prend tout droit). On ôte les pierres de ses bas-côtés (`sol.degage`).
- Porte manquée : `saute:true` (école, randonnées) la laisse derrière et continue, sans pénalité si l’on est passé de peu ; `manque:true` (chronos, trials) coûte 10 s, 15 dans une chicane, plus
  que l’on n’en gagne à l’éviter. Rien ne se gagne à côté : on ne laisse une porte derrière soi qu’après avoir vraiment roulé 22 m de plus qu’elle (`M.fait`), deux de suite au plus, jamais en
  trial ni à une porte `oblige:true` (les gués) ; qui a coupé, la flèche et un mot l’y ramènent. Arriver les mains vides n’est pas livrer (`charge.rien`) ; « Dernière porte » rend le chargement,
  pas son étoile.
- « Dernier passage » et « Repartir » comptent comme un recul, et coûtent une faute (5 s) en trial, sauf juste après une chute, qui a déjà coûté. « Repartir » ne perd ni la porte ni la
  progression, mais ne mène jamais plus loin que là où l’on était arrivé ; à moins de cinq mètres du départ, il y ramène ; là où la leçon est le treuil (`sansSecours`, `M.sansSecours`), il ramène
  au dernier passage. Deux chutes au même endroit (trois en trial) : on est remis de l’autre côté, et c’est de là que l’on repart ; la porte qui était au pied du trou reste derrière, manquée. Ce que
  l’on tire revient avec nous (`reprise`).
- Une bosse à sauter se pose : `{genre:'table', s, a, b, c, plat, nature}` dans `objets` (une montée, un dessus plat, une descente, calés sur le sol). En assisté, la conduite ralentit devant une À l’image, des pièces de terre qui se suivent (sable, terre, herbe, boue, labour) ne font qu’une butte (`butte`, `js/sim/quad-nature.js`) : bords usés, flancs éboulés jusqu’au sol, terre tassée là où passent les roues. Pour les roues, rien ne change : seul le dessus porte, au même endroit.
  bosse du terrain, jamais devant un objet posé.
- Rivaux : `rivaux:[{nom, id, couleur, s, e, niveau, allant, fond}]`, le plus lent devant, le plus vif juste devant nous. De vrais conducteurs, avec notre conduite. Chacun va à son `allant`
  (part de l’allure permise) ; dépassé, il s’accroche et monte jusqu’à son `fond`, ce dont il est capable, jamais au-delà : ni élastique, ni coup de pouce. Suivi de près par plus rapide que lui,
  un rival se range à droite, jusque sur le bas-côté s’il est libre (ni tronc, ni pierre, ni mur, moins de 13° de dévers), et lève le pied ; sorti de la piste, il ne gêne plus personne.
  Dans une épingle, on ne se double pas. Un contact se compte à qui l’a causé : à qui rattrape l’autre, ou se rabat sur lui ; un frôlement n’est rien, un rival qui nous pousse
  le dit (« ça ne compte pas »), et rester une seconde collé à son pare-chocs, c’est pousser.
- Page fermée ou image coupée : `M.emporter()` rend un petit objet (JSON), `M.retrouver(o)` remet la mission où elle en était, sa charge comprise
  (`null` : rien à garder ; le dépannage et les rivaux, eux, repartent du début). Seul en mission, la partie range à chaque porte `localStorage['gg-quad-mission']`, `{t (quand), m (id), a (aide), n (portes),
  g (le petit objet)}` : une heure durant, l’accueil propose « Reprendre » ou « Oublier ». Effacé à l’arrivée, à « Quitter », à « Recommencer », ou si le parcours n’a plus autant de portes ; gardé quand
  l’image se perd : si l’affichage refuse de revenir, un panneau le dit, avec « Réessayer » et « Revenir au menu ».
- Une mission qui roule sur un pont le dit dans sa fiche, `pont: true` ; sinon ses portes se posent dessous. `verifier` le réclame.
- À l’arrêt, un frein tenu passe la marche arrière (§ 5.4). Qui conduit par programme passe son ordre à `quadMissions.tenir(v, joueur)` juste avant `aider`.
- Trois étoiles = trois objectifs montrés avant de partir ; la première est toujours « Mission accomplie ». Échec doux, reprise immédiate au dernier passage. Une étoile perdue se dit une fois, et s’éteint
  à la pause. « Temps d’or » : celui de la mission ; « À battre » : celui d’un autre joueur, en « Chacun son tour ».
- L’eau d’une benne a un fond (`bac`) : une secousse en renverse, elle ne s’y vide plus toute seule en pente. Ce qui reste s’affiche en litres ; vide, `M.vide()` rend la phrase à montrer.
- Sortie libre : terrain, véhicule, couleur, départ, heure, temps ; chronos avec fantôme ; « Chacun son tour » pour jouer à plusieurs sur un seul téléphone.
- `localStorage['gg-quad']` : `{v, m:{id:{e:[0|1,0|1,0|1], s (réussites), t, n, o (1 : temps d’or battu)}}, chronos:{parcours:{t, v, f, q (qui), d:{véhicule:t}}}, reglages, libre, couleurs:{véhicule:'#rrggbb'}, chrono,
  tour (la manche en cours comprise, avec son parcours `c` et sa machine `v`), ouverts:{chapitre:1}, vus:{nom:1}, franchis:{carte:'0100…'}, fin:{carte:0|1|2} (§ 9.1), sorties:n, km:n}`, toujours relu avec méfiance.

| Chapitre | Missions (id : nom, terrain, véhicule) |
| --- | --- |
| `ecole` École 4×4 | `premiers-tours` : Premiers tours, barnabe, grillon · `quatre-roues` : À quatre roues, barnabe, sanglier · `gamme-courte` : Courte et doucement, barnabe, sanglier · `ponts-croises` : Les ponts croisés, barnabe, tarasque · `treuil` : Au bout du câble, esteron, sanglier |
| `franchir` Franchissement | `lapiaz` : Le lapiaz, barnabe, sanglier · `escalier` : L’escalier de pierre, barnabe, tarasque · `pierrier-rouge` : Le pierrier rouge, esterel, sanglier · `gue` : Le grand gué, esteron, sanglier · `bourbier` : Les bourbiers du lac, esteron, tarasque |
| `randonnee` Randonnée | `tour-plateau` : La traversée du plateau, barnabe, sanglier · `balcon` : Le balcon sur la mer, esterel, grillon · `remontee` : La remontée de l’Estéron, esteron, tarasque · `nuit-monges` : Nuit au col des Monges, esterel, sanglier |
| `chronos` Chronos | `speciale-barnabe`, `speciale-esterel`, `speciale-esteron` : une spéciale par terrain, sauterelle ou tarasque · `rivaux` : Trois devant vous, esterel, sauterelle |
| `secours` Coups de main | `depannage` : Le buggy en panne, esteron, sanglier · `berger` : Le foin du berger, barnabe, sanglier · `citerne` : La citerne des pompiers, esterel, tarasque · `colis` : Le colis de Nougueiret, barnabe, sauterelle |
| `trial` Trial | `trial-1` à `trial-5` : zones à portes, de facile à terrible, sanglier puis tarasque |

### 8.1 Lancement

```
GG.sim.quadJeu.lancer({
  mission: id | null, fiche: ligne de MISSIONS | null,
  libre: {carte, vehicule, couleur, depart, heure, meteo, jeu:'balade'|'chrono', parcours} | null,
  tour: {nom, rang, sur, meilleur:{nom, t}} | null,                         « Chacun son tour »
  ensemble: E | null,                                                       « Rouler ensemble » (§ 8.3) : `libre` porte les réglages de la sortie, le reste se lit dans E
  sortie, epreuve, prochaine,                                               avec elle : le numéro de la sortie que l’on lance, son jeu ('course'…, même si l’hôte règle déjà la suivante), et prochaine() → « trial, La combe (Estérel) » | ''
  reglages, donnees (décor commun, par charge.js), paquets (par quad-charge.js), accord (inclinaison), fantome, qualite, echelleFixe, allegee,
  garde (ce qu’a rendu `M.emporter()`), reprise (`garde.reprise` : où poser la machine), dejaEssaye (bool : ni carton, ni présentation),      pour reprendre une mission interrompue
  franchis ('0100…' : les endroits déjà franchis de ce terrain), connue (bool : déjà jouée, on part sans le carton des commandes),
  noter(res), regler(cle, valeur), surFin(res) })
res = {mission, reussi, etoiles:[0|1,0|1,0|1], temps (s), penalites, distance (m), quitte:bool, stats:{vmax (km/h), air (s), tonneaux, chutes, treuil, patine (s)}, fantome,
  moniteur:bool (le temps d’or est battu)}
```

Réglages : `commande 'incliner'|'doigt'`, `sensibilite` 0,5..1,6, `aide 'assiste'|'normal'|'realiste'`, `boite 'auto'|'manuelle'` (sans effet en assisté), `posture 'auto'|'incliner'`, `qualite
'auto'|'eco'|'normale'|'haute'`, `finesse 'essentielle'|'haute'` (§ 9.1 ; le jeu n’a pas à la lire : `paquets.a('…-hd.bin')` en tient compte), `vue 'poursuite'|'franchir'|'pilote'`, `gaucher` bool, `son` 0..1, `musique` bool, `vibre` bool, `unite 'kmh'`, `compteur` bool (images par seconde et netteté, à l’écran).

- `fiche` accompagne toujours `mission` : la ligne de la table de `js/games/quad.js` (carte, vehicule, couleur, heure, meteo, texte, objectifs). `couleur` : `'#rrggbb'`, la teinte de livrée.
  `heure` : 0 à 24. `meteo` : l’objet du décor commun `{nom, nuages, base, visibilite, vent:{de, force, rafales}, pluie, houle}` plus `humidite` 0..1 (sol sec à détrempé, pour `quadSol.creer`).
- `depart` : un `id` de `meta.departs` (table du § 8.2) ; inconnu, on part du premier. `parcours` : l’`id` d’une mission à chrono (`speciale-…`, `trial-…`), avec le véhicule choisi.
- `temps` : en secondes, **pénalités comprises** (c’est lui que l’on classe) ; `penalites` : la part de pénalités, en secondes. `fantome` : chaîne de 24 000 caractères au plus
  (gardée telle quelle dans `localStorage`, rendue telle quelle au tour suivant), vide s’il n’y en a pas.
- Comme pour l’avion : `noter(res)` à chaque essai fini sans quitter (« Recommencer ») rend `{etoiles:[cumulées], gagnees, record, suivante:{id, nom}|null}` ; dans ce cas le dernier `surFin`
  porte `note:true`. `affiche:true` : le bilan a déjà été montré en 3D ; `suite:'suivante'` : ouvrir la mission suivante ; `cause` : une phrase quand ce n’est pas réussi.
- `reglages` porte aussi `inclinaison` (bool : capteur présent et choisi), `realiste` (bool) et `vus {nom:1}` ; `regler('vu:<nom>', true)` (minuscules, chiffres, tirets) retient un
  conseil déjà lu, `regler('franchis:<carte>', '0100…')` les endroits franchis. `tour.rang` : le numéro du passage, de 1 à `sur`. `donnees.absents` : les scripts qui ne sont pas venus ; sans sons, effets ou carte, le menu lance quand même.
- En « Chacun son tour », **un seul passage par joueur** : pas de « Recommencer », et `surFin` dès que l’arrivée a été montrée.
- En « Rouler ensemble », le jeu ne ferme jamais E : `surFin(res)` rend la main au salon, qui reste ouvert (`res.suite:'encore'` : une autre sortie part, l’hôte l’a demandée ici, ou ouverte pendant ce temps ; le salon la rejoint, ou propose « Les rejoindre » s’il manque un terrain). La pause n’arrête que soi.
- `lancer` peut rendre une promesse. Refusée : l’écran 3D se ferme et le menu revient avec le message de l’erreur **seulement si elle porte un `code` à nous** (une chaîne),
  une phrase générale sinon (la console garde le vrai message : ceux des navigateurs sont en anglais) ; `code:'annule'` : sans un mot ; `code:'abime'` : un fichier entier
  mais illisible, à nommer par `chemin` (relatif à `data/quad/`) : il est jeté, et repris au départ suivant ; sans son nom, rien n’est jeté et le message est montré tel quel. L’écran 3D est déjà ouvert (`GG.sim.ecran.actuel()`), sa barre à 55 % ; après `surFin`, le menu le ferme lui-même.

### 8.2 Départs des sorties libres (`meta.departs` de chaque carte ; posés sur les vraies pistes, pente de moins de 9°)

| Carte | id : nom, x, z, cap |
| --- | --- |
| `barnabe` | `hameau` : Saint-Barnabé, −13 595, −11 028, 303 · `lune` : Vers le Serre de la Lune, −14 658, −11 081, 208 · `martine` : Chemin de Colle Martine, −13 586, −11 716, 139 · `eynesi` : L’Adrech d’Eynesi, −14 836, −11 667, 249 |
| `esterel` | `monges` : Col des Monges, −21 462, 19 038, 55 · `trayas` : Col du Trayas, −21 857, 19 240, 103 · `californie` : Piste de la Californie, −21 516, 17 947, 2 · `maure-vieil` : Maure Vieil, −22 626, 17 529, 173 |
| `esteron` | `iscles` : Berges de l’Estéron, −2 848, −18 967, 144 · `gravieres` : Les gravières, −2 626, −18 082, 42 · `plan` : Le Plan, −3 868, −19 449, 154 · `germaine` : Chemin de la Germaine, −3 744, −18 648, 134 |

`meta.departs` donne la position exacte, celle de ce tableau, et quatre départs de plus par carte, mêmes règles. Un départ qui porte le nom d’un lieu en est à moins de 150 m ; les autres portent le nom de leur chemin :
`barnabe` : `pousseires` Pousseires (−15 036, −10 357), `ibaud` Clos Ibaud (−13 554, −10 316), `nougueiret` Nougueiret (−12 927, −11 135), `paoulo` Pra de Paoulo, au bord d’une vraie mare de boue où tournent les 4×4 (−13 043, −11 879) ·
`esterel` : `cadiere` Piste de la Cadière (−21 290, 18 352), `sarrazin` Pont Sarrazin (−22 431, 17 956), `roc-rouge` Chemin du Roc Rouge (−22 324, 17 065), `rague` Piste de la Rague (−22 161, 18 168) ·
`esteron` : `lac` Lac du Broc, au-dessus de la grande vasière de la gravière (−2 352, −17 998), `confluent` Le confluent (−2 128, −18 063), `boucle` Boucle des Iscles (−2 674, −18 408), `petit-plan` Le Petit Plan (−4 245, −19 829).

### 8.3 Rouler ensemble, chacun sur son téléphone : `js/sim/quad-ensemble.js` → `GG.sim.quadEnsemble` (calcul et réseau seulement : ni écran, ni THREE)

Jusqu’à **six** joueurs, par un code à six caractères, avec le module `js/online.js` et le relais de l’appli **tels quels** (rien à y changer). Chaque téléphone calcule **son** véhicule avec
la vraie physique et envoie son état ; il dessine ceux des autres d’après ce qu’il reçoit. L’hôte est l’arbitre : qui est là, quel terrain, quel départ, quel classement.

```
quadEnsemble.creer({role:'h'|'g', code, nom, vehicule, couleur, souvenir, de, jeton, reseau}) → E      ouvre le salon (h) ou le rejoint (g, code) par `GG.Online` ; souvenir : reprendre sa place
                                             après un rechargement (voir E.souvenir) ; de : le prénom de l’hôte (celui du lien), pour les phrases d’attente ; jeton : 8 à 64 lettres propres à
                                             ce téléphone, si l’on a perdu le souvenir ; reseau : une doublure de `GG.Online`, pour les essais
E.role   E.code   E.moi (id : 'h', 'j1', 'j2'… le même après une coupure)   E.etat 'ouvre'|'salon'|'sortie' (ma 3D est posée)|'fini'   E.mot (la dernière phrase)   E.sortie (numéro de la sortie : 0, 1, 2…)
E.joueurs [{id, nom, vehicule, couleur, casque 0..5, hote, moi, pret, charge 0..1, la, ou:'salon'|'sortie', attendu, nouvelles 0..1, retard (ms), distance (m)}]      ordre d’arrivée ; chacun garde le
                                             même objet tant qu’il est là ; attendu : au départ, ou dans les tours de la zone ; nouvelles : à 0 on n’en a plus, son nom pâlit ; `ou` change à E.place()
E.reglages {carte, heure, meteo, jeu:'balade'|'course'|'zone', parcours, depart}      E.regler(r) (hôte)      E.presenter({nom, vehicule, couleur})      changer sa machine, sa couleur
E.pret(oui, charge)       se dire prêt, et où en est son téléchargement                E.partir() (hôte)       ouvre la sortie suivante : chacun reçoit 'partez' et lance la 3D
E.terrain(S | null)       notre sol (quadSol) : les roues des autres s’y posent
E.place(portes, sortie) → bool      ma 3D est chargée, ma machine est posée ; course et zone : combien le parcours a de portes (celui de l’hôte fait foi). Tous en place, ou 40 s après le premier,
                          l’hôte fixe E.depart, 4 s plus tard : 'feu'. sortie : le E.sortie lu au lancement ; faux : l’hôte en a ouvert une autre pendant que l’on chargeait, rendre la main (suite:'encore')
E.depart                  heure commune du départ (ms), ou null                         E.heure() → heure commune (ms)
E.tour {id, rang, sur, puis} | null      (zone) à qui de rouler, et puis à qui ('' : c’est le dernier) ; les autres regardent. Qui ouvre change à chaque sortie
E.suivant(plusTard)       celui qui roule a fini : au suivant ; l’hôte peut aussi passer le tour d’un autre. plusTard : il n’a pas commencé, il repasse en dernier, une seule fois
E.regarder(id | null)     celui que suit notre caméra : ses roues se posent sur notre sol, si loin que soit notre machine
E.panne() → '' | 'moi' | 'hote' | 'veille' (il ne répond pas) | 'doute'      à qui la faute ; après 'fin', la cause. quadEnsemble.mots(E.panne(), prénom de l’hôte) → [en trois mots, en une phrase]
à chaque image, dans cet ordre : w = E.lire(id, w) pour chacun des autres · E.toucher(v) · quadPhysique.pas(v, …) · E.envoyer(v)      sous un fondu, les mêmes sans pas(), et E.envoyer(v, true) : ma machine s’arrête chez les autres (E.lire seul : au bout de deux secondes)
E.pause()                 ma page se cache, mon image est perdue : ma machine s’arrête chez les autres sur-le-champ, avant que le téléphone ne s’endorme ; ils n’en voient plus qu’une ombre. À mon retour : quadPhysique.immobiliser(v)
E.envoyer(v, arret)       n’écrit au réseau que quand il le faut (ci-dessous), sans rien allouer entre deux envois ; arret, vrai : ma machine est arrêtée net, sous un fondu ; v.feux, v.klaxon et v.plante, s’ils sont là, partent avec (la partie les pose à chaque pas : v.freins > 0,04 ; plante : deux secondes qu’il ne s’en sort pas)
E.lire(id, w) → w         l’état à afficher maintenant pour ce joueur, de la même forme que v (§ 5) : modèles, effets et sons le lisent comme un véhicule ; w.present 0..1 (sous 0,5 il n’est plus solide) ; w.plante ; w.treuil.a : à qui tient son câble
E.toucher(v) → nombre     contacts et câble avec les autres, là où ils sont maintenant ; ne pousse et ne tire que v, par S.jx, S.jz, S.iy. Remplace quadPhysique.toucher : la boucle des contacts de la partie (§ 7.3) saute les 'ami'
E.accrocher(v, id) → bool mon treuil va chercher la machine de id, à 15 m au plus (et non quadPhysique.accrocher : chaque téléphone calcule le même câble et n’applique que sa moitié)
E.decrocher(v)            lâche ; celui que l’on tire le peut aussi (sa demande se répète jusqu’à ce que le câble tombe : 'lache' chez celui qui tirait)
E.dire(genre, donnees)    'geste' | 'klaxon' | 'porte' ({portes, temps} : combien sont franchies) | 'arrivee' ({temps, penalites} : en secondes, pénalités comprises, après la dernière porte)
E.classement [{id, nom, temps, penalites, portes, etat:'roule'|'arrive'|'abandon'}]      trié, à jour pendant la course
E.revenir()               je quitte la 3D pour le salon                                 E.quitter()             je m’en vais (l’hôte : le salon ferme, les balades continuent)
E.souvenir() → {…}        de quoi reprendre ma place (code, clé, jeton : jamais montrés) ; le salon la garde dix minutes
E.sur(f) → retirer        f(genre, id, donnees) : 'pret' (code à partager) · 'entre' · 'sort' · 'joueurs' · 'reglages' · 'partez' · 'feu' · 'tour' · 'classement' · 'etat' (une phrase : coupure,
                          hôte absent ; vide : tout va bien) · 'fin' (une phrase : c’est fini, et pourquoi) · 'cable' ({a} : l’id de celui qu’il tient, '' un arbre, null il a lâché) · 'lache' (id s’est défait de mon câble) · et tout ce qui vient de `dire`
```

- **Se retrouver.** Le lien d’invitation est celui de l’appli : `…/?jeu=quad&de=Prénom#c=CODE` ; `js/app.js` ouvre alors le salon de Crampons au lieu du salon commun. Un visiteur du salon commun qui tape
  notre code passe dans Crampons, le code déjà rempli ; si c’est nous qui tapons le code d’un autre jeu, on le dit et l’on raccroche. Le premier message d’un invité : `{t:'hello', jeu:'quad', …}`.
- **Ce que lit le salon** (`js/sim/quad-salon.js`). `reglages.meteo` : le mot d’un ciel du menu (`'beau'|'voile'|'humide'|'pluie'|'brume'`), qu’il traduit pour `libre.meteo` ; `parcours` : l’`id` d’une spéciale
  ou d’un trial, vide en balade ; `libre.jeu` vaut `'chrono'` en course comme en zone, `E.reglages.jeu` les distingue. `casque` : la teinte du joueur, de 0 à 5, la première libre, donnée par l’hôte à son
  arrivée et la même sur tous les téléphones. `partir` remet `E.depart` à null et vide `E.classement` ; `revenir` avant l’arrivée d’une course vaut abandon. Les phrases de 'etat' et de 'fin' sont dans
  `donnees`, et la dernière reste dans `E.mot`. L’`adieu` rendu à un visiteur du salon commun porte aussi `refus:true` : à ces deux signes (`refus`, et « Crampons » dans la phrase), `js/app.js` nous l’envoie. Qui n’est pas prêt à 'partez' reste au salon, et rejoint plus tard
  par le même `lancer` (« Les rejoindre » avant le feu : la grille l’attend) : une balade tant que quelqu’un roule, une course tant que `E.depart` est null, ou si l’on y était
  avant que la page se recharge : « Reprendre la course », même départ, le temps court toujours. La 3D pose alors la machine à la dernière porte franchie (sa ligne d’`E.classement`), sans compte à rebours.
- **Quand le téléphone s’en mêle.** La place est gardée dix minutes sous `gg-quad-salon` : dans sessionStorage (page rechargée : on y revient seul), et dans localStorage (appli tuée : « Reprendre la sortie », à
  l’accueil et dans « À plusieurs » ; taper ou toucher son propre code revient au même, et l’hôte reste l’hôte). Elle s’écrit aussitôt à chaque signe qui compte ('partez', 'feu', 'tour', 'classement'…). L’écran de
  l’hôte reste allumé tant que quelqu’un roule. En course et en zone, partir sans quelqu’un se confirme ; le 'klaxon' de l’hôte sonne alors chez ceux qui sont au salon. Pour la coque : `quad.rappel()` →
  [titre, code, date] | null (une partie plus récente d’un autre jeu passe devant ; une invitation, jamais dépassée, est datée de l’infini), `quad.rappelle(oui)`, et `quad.enQuittant()` → la question à poser avant de fermer, ou ''.
- **La page n’attend jamais Crampons.** Juste après une publication, `index.html`, tout neuf, est servi avec les fichiers de la version d’avant, gardés sur le téléphone. `quad.css`, `quad-charge.js` et `quad.js` n’y
  sont donc demandés que si `css/style.css` (`--crampons`) et `js/sim/charge.js` (`_SCRIPTS.quad`) le connaissent ; les deux scripts, aussi pour une invitation, que la page d’attente (`#qd-seuil`, lisible
  sans notre feuille) annonce : sinon, sur un réseau muet, la page resterait blanche. Une invitation ouverte par l’appli d’avant se rouvre seule quand la neuve arrive, si son code est toujours à l’écran.
- **Le salon vient à part.** `js/games/quad.js`, chargé au démarrage de l’appli, n’en garde que la porte (`porte`, `vuePorte`, `installe`) ; `js/sim/quad-salon.js` et `css/games/quad-salon.css` arrivent en
  ouvrant « À plusieurs », ou sur une invitation. `installe` prête au salon les dessins, les gestes et les mots du menu, dans le même ordre des deux côtés : une fonction prêtée se renomme aux deux endroits
  (`tests/test_quad.js` compare les deux listes).
- **Débit.** Les autres prolongent notre mouvement à partir du dernier état reçu ; on n’envoie que si cette prolongation s’écarte de la vérité de plus de 8 cm ou 3° (3 cm au pas, 1,5 cm au bout d’un câble),
  10 fois par seconde au plus (toujours, quand on se touche), une fois au moins ; à plus de 300 m de tout le monde, 2 fois par seconde ; seul dehors, toutes les 5 s. Un état : 53 octets, 63 avec un câble. L’hôte regroupe et diffuse en un seul envoi. Le relais gratuit compte
  vingt messages pour une demande (100 000 par jour) : une heure à quatre en coûte moins de 6 000. Ne jamais dépasser 200 messages par tranche de 10 s et par téléphone.
- **Lissage.** Affichage en retard sur le vrai : 100 à 250 ms avec l’hôte, 280 à 450 entre deux invités (tout passe par l’hôte), jusqu’à 1,4 s sur un très mauvais réseau. À 50 km/h, l’image d’un autre a donc
  jusqu’à six mètres de retard : pour dire qui est devant, `E.classement` et la `distance` de `E.joueurs` (celle de maintenant) font foi, pas l’image. Courbe continue en position et en vitesse, roues posées sur **notre** sol ; sans nouvelle : 1,3 s
  prolongées (la suivante était attendue au bout d’une seconde au plus), puis le véhicule s’arrête et son nom pâlit ; après 8 s, il s’efface ; il revient en fondu, jamais en se téléportant sous nos yeux. À moins
  de 14 m, il rattrape peu à peu ce retard : à portée de choc, on le montre là où il est maintenant, pour se toucher là où l’on se voit. Ce qu’une nouvelle change à ce que l’on montrait déjà, quelques centimètres
  d’ordinaire, s’efface en un huitième de seconde : dans les bosses, l’image reste juste à 4 cm et 1,5° près (à 95 %).
- **Un téléphone se fige** quelques dixièmes de seconde (un message, une photo, une appli qui s’ouvre) : le jeu ne rattrape ensuite qu’un dixième de seconde, sa machine est donc d’un coup des mètres derrière
  l’endroit où les autres la montrent. Sa première nouvelle d’après le dit (`PLA` : 3 ; `gele`), et son image l’attend comme le ferait une machine, avec son élan (`absorber`, `rattraper`) : elle ralentit, jusqu’à un dixième de
  son allure, sur la route qu’il suit, sans que le nez tourne à l’envers, puis repart sans le dépasser. S’il s’arrête juste après, elle revient au pas. Elle ne s’efface que si elle est bien trop loin de lui, ou nous serait
  passée au travers, et reparaît alors d’emblée à sa vraie place (`poser`, `rapprocher`) ; on ne se touche pas tant que son image n’est pas là (`attendu` : seulement dans les trois secondes d’un gel, et s’il reste plus d’un mètre à
  rattraper. Sans gel, une image n’a que son retard d’affichage : à 50 km/h de face, il dépasse cette distance, et l’on doit se heurter quand même). L’image d’un téléphone peut aussi se figer seule, son réseau
  restant éveillé : au bout de deux secondes sans une image, sa machine s’arrête chez les autres (`battre`).
- **Il cache sa page**, ou son jeu passe sous un fondu : il le dit aussitôt (`E.pause`, `E.envoyer(v, true)` ; `PLA` : 2), sinon sa machine roulerait encore deux secondes, seule, chez les autres. Elle s’arrête là ; tant qu’il
  n’est pas revenu, ce n’est qu’une ombre : on la traverse sans choc, et elle ne retient pas un câble. À son retour, sa machine est à l’arrêt là où on l’a vue (`quadPhysique.immobiliser`), derrière le panneau de pause ; elle
  redevient solide une fois sortis l’un de l’autre, ou tous deux à l’arrêt, à moins d’un demi-mètre l’un dans l’autre (on s’était garé contre son ombre) : freins serrés, je ne bouge pas ; freins lâchés, on s’écarte doucement (`C.dans`, ci-dessous). Qui roule attend d’être séparé, pour ne pas être jeté de côté.
- **« Pause », au milieu des autres**, laisse tourner le jeu : la machine freine, puis se tient, même nez en bas sur une forte pente (`retenir`, dans `js/sim/quad-jeu.js`). Elle se dit freinée à fond, feux éteints, et annonce d’avance qu’elle ne bougera pas (`MUR`, le dernier bit du dernier octet ; une version
  d’avant ne le lit pas, et tout marche comme avant) : ni les gaz tenus, ni un choc à 35 km/h, ni la Tarasque ne la déplacent d’un centimètre, et l’on ne s’y enfonce pas de plus de 25. C’est `E.toucher(v, mur)` ; de même avant le départ, et au podium.
  Le propriétaire a voulu des machines fortes (27 décembre) : sans cela, qui gardait les gaz emmenait de cinq mètres, au besoin dans la rivière, la machine de qui a posé son téléphone. Qui tient son frein sans être en pause, lui, se laisse pousser par plus fort.
- **L’un dans l’autre** (posés là, ou revenu pendant que l’on était dans son ombre) : chacun s’écarte de l’autre à un demi-mètre par seconde (`C.dans`, gardé jusqu’à ce qu’ils soient sortis : un instant de choc au milieu, et la Tarasque partait à 9 km/h), sans se jeter ; tant que l’autre n’est chez moi qu’une ombre, je ne bouge pas : c’est lui qui sort.
  Les coins des deux boîtes ne voient que quarante centimètres d’emboîtement quand les machines sont dans le même axe : `AP[5]` mesure le vrai. Deux roues qui lèvent : on cesse de pousser, sinon un petit quad poussé de côté se couche.
- **En toupie** (plus de 3 rad/s et plus de 5 m/s : un choc l’a fait tourner sur elle-même), une machine se prolonge tout droit : sa route ne tourne pas avec elle. Sinon, son double, sur un réseau lent, nous frappait à des mètres de là où on la voit.
  Moins vite que cela, elle fait des ronds serrés : son double tourne avec elle.
- **Qui me pousse, et avec quoi** (`elan`). Chacun annonce ce qui pousse sa machine en dehors des contacts, pour que son double réagisse comme elle. À l’arrêt ou au pas, sans gaz, ce que font ses pneus n’est que sa résistance à l’autre : il n’annonce que la pente, sauf si l’autre pousse au moteur, où cette
  résistance compte dès 0,18 km/h.
  Essais de tout cela : `node tests/test_quad_ensemble.js fige` ; dans le jeu, `node tests/browser/test_quad_partie.js a-plusieurs`.
- **Même monde.** Même carte, même graine, mêmes objets ; les roues des autres creusent aussi notre sol quand elles sont à moins de 30 m. Un joueur qui n’a pas la carte la télécharge dans le salon.
  Une machine de plus, ou plus forte, une carte ou un parcours qui change : augmenter `VERSION` (et compléter `MACHINES`) dans `quad-ensemble.js` ; deux versions qui ne se comprendraient pas se le disent.
  Elle vaut 2 depuis les machines plus fortes, les mares et les troncs refaits (27 décembre) : l’ancienne et la nouvelle auraient roulé ensemble sans un mot, l’une deux secondes plus vite sur deux cents mètres, dans des mares différentes.
- **Balade** : on arrive et on repart quand on veut ; « Rejoindre » pose près d’un ami, sur une piste ; on se treuille entre amis. **Course** : une spéciale, départ commun sur l’heure de l’hôte,
  chacun valide ses portes et son temps, classement en direct. **Zone** : trial à tour de rôle, les autres regardent avec la caméra du spectateur ; le classement va au moins de pénalités, le temps départage. Au départ, chacun se pose à la case de son
  `casque` (0 à 5) : elle n’est qu’à lui, et la même sur tous les téléphones.
- **Une arrivée se vérifie.** L’hôte n’admet qu’une porte toutes les 2 s, l’arrivée après la dernière seulement, et un temps qui colle à son chronomètre à 2 s près ; sinon, c’est le sien qui compte. En zone,
  il compte depuis le départ de ce passage-là, même si l’on a perdu le réseau en route et qu’il est passé au suivant.
- **Un téléphone dort.** Muet 12 s, il est dit absent (`la` faux) : personne ne l’attend plus de 20 s ; sa place l’attend, 45 s au salon et quatre minutes en route (20 s quand le salon est plein). Le même prénom sur une page neuve reprend sa place vide, sauf en pleine course ; la même
  place ouverte sur deux écrans reste au dernier. Coupé lui-même, et quatre secondes après son retour, l’hôte ne juge personne : ni absence, ni tour passé. L’hôte parti envoyer le code : l’invité patiente trois minutes. Un `souvenir` ne se rend qu’à une page : jamais à deux onglets à la fois.
- L’hôte s’en va : les autres continuent leur balade, chacun de son côté. Coupure : on roule sans s’en apercevoir, on se retrouve au retour. Rien de ce qui vient du réseau n’est cru sur parole :
  nombres bornés, textes passés par `GG.esc`, tailles limitées ; un visiteur qui n’est pas une partie de Crampons est éconduit d’une phrase (`{t:'adieu', msg}`, comme le reste de l’appli).

**Ce qu’en fait la partie** (`creerEnsemble` de `js/sim/quad-jeu.js`) :

- **Les amis.** Un modèle « de loin » chacun, préparé derrière le rideau pour tous ceux du salon ; quad-modeles.js donne de vraies roues aux deux plus grands de ceux que l’on voit (moins de cinq mètres). Une machine d’un
  type jamais préparé arrive en route : on la voit tout de suite, sous l’allure de la mienne, et elle prend la sienne dès que je m’arrête ou sous un fondu, pour ne rien figer. Prénom au-dessus, qui s’efface de
  près ; ceux que l’on ne voit pas : une flèche et une distance, en liste à gauche. En course, la liste est le classement, avec les écarts ; en zone, les pénalités. Un ami entre la caméra et moi s’efface à demi (`X.voile`).
- **« Pause » n’arrête que ma machine** (`jeu().halte`) : l’image, les amis et mes nouvelles continuent, sans décompte au retour. Ce qu’elle montre vit aussi : les distances, et « À vous ! » si mon tour ou le feu
  vient pendant ce temps, même carte ouverte. Seul un téléphone verrouillé arrête l’écran ; au retour, la pause est là, et les amis.
- **Un tout premier départ** passe par la prise en main de l’inclinaison pendant que les autres attendent (40 s au plus). Rien ne commence derrière cet écran : le feu, le tour, l’ami à regarder se rattrapent en le quittant.
- **Le câble entre deux amis tire les deux bouts.** Celui qui n’est pas planté tient donc ses freins tout seul (« Assisté », « Normal ») ; un doigt sur les gaz les rend. Suspendu moins de trois secondes par un trou du
  réseau, il ne s’annonce pas. Un ami à moins de 3,5 m n’est pas « en panne » : il nous pousse.
- **Percuté à l’arrêt par un ami**, on freine tout seul quatre dixièmes de seconde après le choc, sauf en « Réaliste » (`X.tient`) : on finit à 5 ou 10 m, au lieu de 15 à 30. Une poussée au pas ne le déclenche pas.
- **Regarder un ami** (zone, et course une fois arrivé) : `K.film('spectateur', fiche)`, de côté, à six ou huit mètres. Un arbre peut passer devant ; elle ne se met jamais dans un buisson ou derrière un mur, monte
  si la vue est bouchée, et change de bord d’un coup, comme à la télévision.
- **Le chronomètre est celui de l’hôte** : en course depuis le feu, en zone depuis le feu ou depuis que mon tour a commencé, que je bouge ou non. Le temps montré à l’arrivée est donc celui du podium.
- **En zone, à mon tour**, la pause propose « Passer mon tour » (avant ma première porte, une seule fois : je repasse en dernier), sinon « Abandonner », qui se confirme ; chez l’hôte, « Passer son tour » si l’ami ne part
  pas depuis trente secondes, ou n’a plus de réseau.
- **Une coupure se dit avec un prénom**, et le bon (`E.panne`) : la mienne, celle de l’hôte, celle d’un ami muet depuis six secondes ; jamais dans les quatre secondes qui suivent un retour. La course continue. L’arrivée
  franchie sans réseau compte : elle est au podium, « À confirmer quand Papi sera de retour », et l’hôte la lit en revenant (une arrivée se tient, comme les portes).
- **L’hôte s’en va en course ou en zone**, même avant le feu : on finit son parcours seul, l’arrivée compte et le podium la montre, avec les temps déjà faits, et eux seuls. Pendant que je charge : la piste est à moi, et on me le dit.
- **Le podium** vit : qui roule encore, qui en est pour la suivante (« J’en suis ! »), et ce que l’hôte a réglé entre-temps (`prochaine`). S’il donne le départ, l’écran se referme et le salon enchaîne.
- **Les mots.** D’un prénom on ne sait pas s’il est d’un garçon ou d’une fille : aucune phrase ne s’accorde (« fait la culbute », « est hors d’affaire ! ») ; `deNom` écrit « d’Hugo ». Un temps s’arrondit partout par `dix`
  (`dixieme` au salon) : au centième, comme l’hôte, puis au dixième ; l’arrivée, le podium et le salon disent donc le même.
- `jeu().ens.etat()` dit tout aux essais ; `quadJeu._cases`, `quadJeu._presDe` : les six places d’un départ, l’endroit où pose « Rejoindre ». Des amis simulés sous Node, par le relais d’ici : `tests/outils/amis-quad.js`.

## 9. Chargement et hors ligne

```
GG.sim.quadCharge.poids(carte?, vehicules?, {hd}?) → Promise<{octets, manquants, vide, reste, avant, communs, cartes, machines}>       tout le jeu, ou ce qu’il faut pour une carte
GG.sim.quadCharge.jeu({carte, vehicules:[ids], signal, progres(fait, total, texte), hd, avant, suite, accord}) → Promise<paquets>       avant : rouler avec la version d’avant, entière
paquets = {json(chemin) → Promise<objet>, tampon(chemin) → Promise<ArrayBuffer>, image(chemin) → Promise<ImageBitmap|Image>, blob(chemin) → Promise<Blob>, a(chemin) → bool, guette(fn(chemin)) → arrêter(), table, carte}
                                          chemins relatifs à data/quad/, déjà sur le téléphone (cache) ou en mémoire
GG.sim.quadCharge.suite({force, accord, signal, progres, hd}) → Promise<{complet}>       tout le reste, au calme ; seul, 20 s après `jeu`, **si le joueur l’a accepté** ou en Wi-Fi annoncé
GG.sim.quadCharge.jeter({carte, vehicules, chemin}), .effacer() → Promise ; .plein() → bool       plein : ce téléphone ne garde rien, il faudra tout reprendre
```

- Haute finesse (§ 3.4). `poids` ne compte les `…-hd.bin` qu’avec `hd:true`. Dans `jeu`, `hd` a trois valeurs : absent, on se sert de ce qui est déjà sur le téléphone ; `true`, ils viennent
  après la base, avant de partir ; `false`, `a()` les dit absents. Le menu part toujours avec la base, et ils arrivent en fond (§ 9.1).
- **Pour l’image.** `paquets.a('cartes/<id>-photo-hd.bin')` dit s’il est là **maintenant**, entier et vérifié. `paquets.blob(chemin)` le rend sans le copier (à lire par `slice`),
  `paquets.tampon(chemin)` en fait une copie en mémoire. Il peut arriver pendant une sortie : `var arrete = paquets.guette(function (chemin) { … })` prévient une fois par fichier ;
  appeler `arrete()` en quittant. Un `-hd.bin` absent ne se télécharge jamais par ces fonctions : erreur `.code === 'absent'`, et l’on garde la base.
  Le sol ne guette pas : la photo fine et les matières arrivées pendant une sortie servent au départ suivant. Les brancher en route recompilerait son nuanceur et referait la photo de base : une demi-seconde d’arrêt.

- `tampon` rend une copie neuve à chaque appel : on peut la transférer à un ouvrier. `image` : première ligne en haut, ni retournée, ni prémultipliée, couleurs intactes ;
  l’appelant la ferme (`close()`) une fois envoyée à la carte graphique. Un chemin absent de la table échoue avec une erreur `.code === 'absent'`.
- Rangement par le nom : `cartes/<id>-…` ne vient qu’avec sa carte, `vehicules/<id>.bin` et `vehicules/<id>-…` avec leur véhicule ; tout le reste (matières, nature, pilote) sert partout.

- Cache à lui (`gggames-quad-1`), adresses versionnées par la taille et l’empreinte (`?v=octets-sha1`, table `quad.json`), 25 s de silence au plus, trois essais, reprise après coupure, ménage
  des anciennes versions. Un fichier de plus de 2 Mo vient par morceaux de 512 Kio (en-tête `Range`), chacun rangé aussitôt à son adresse (`…&o=<début>-<fin>`) ; une petite fiche
  (`…&entier`) dit que tout y est et que l’empreinte est la bonne. Un serveur sans `Range` renvoie tout : on n’en garde que ce qui manquait. D’abord ce que demande la carte choisie ; le reste se complète ensuite, sans gêner, et jamais sans un oui.
- **Un fichier n’est gardé que s’il a exactement la taille que dit `quad.json`** : relancer `outils/quad/table.py` après le dernier fichier de données, sinon le terrain est
  refusé. Dans une table sans `v` seulement, un fichier changé sans changer de taille demande d’augmenter `version`.
- Le décor commun, three.js et les scripts viennent de `charge.js` (`SCRIPTS.quad`, `GLOBAL`), sans les postes de pilotage de l’avion ni ses pistes d’aérodrome (`aero/`).
- `sw.js` garde ce cache et laisse passer les demandes marquées du chargeur. Hors ligne, tout ce qui a été chargé se joue ; le reste le dit clairement.

### 9.1 La haute finesse, carte par carte : `js/sim/quad-finesse.js` → `GG.sim.quadFinesse`

Chargé 0,4 s après l’ouverture du menu ; sans lui, tout se joue avec la base. La première moitié est la file (`veut`, `va`, `arrete`, `retire`, `etat`, `pese`, `ecoute` : en-tête du fichier),
la seconde, `menu(outils)`, écrit ce que le menu en montre ; `js/games/quad.js` lui prête ses outils (`poseFin`) et appelle `fin('stock' | 'question' | 'touche' | 'signe' | 'regle' | …)`.

- **Jamais d’office.** La question est posée une fois, après la première sortie, le poids dit. « Oui » vaut pour ce terrain et les suivants, chacun annoncé sous la grande touche (« puis 13 Mo en
  fond ») et refusable (« Sans »). « Non merci » : plus rien n’est proposé hors des réglages. Une carte prise d’elle-même, d’un toucher, n’engage qu’elle.
- **Ordre** : la photo de la première carte, les murs et les toits (`maisons-hd`, 2 Mo), puis ce qui sert à toutes (matières, pilote, machines déjà là), compté une seule fois, puis les autres photos.
- **Elle s’efface** devant un départ, attend 20 s après lui, et pendant la sortie prend un morceau puis se repose au moins quatre fois plus longtemps (2 s au moins). Pause : pleine vitesse.
- **Coupures** : elle attend le réseau et repart seule, page rechargée comprise (sessionStorage `gg-quad-fin`). Appli fermée, ou plus d’une demi-heure d’absence : elle propose « Reprendre ».
- **Progression** : `reglages.finesse`, `fin:{carte: 1 voulue | 2 arrêtée | 0 non}`, `vus['fin-oui' | 'fin-non' | 'fin-su']`.
- « Essentielle » arrête la file et laisse de côté ce qui est là, sans l’effacer. Une place qui manque pour elle n’empêche rien d’autre : `plein()` reste faux.

## 10. Fichiers

| Fichier | Rôle |
| --- | --- |
| `js/games/quad.js`, `css/games/quad.css` (préfixe `qd-`) | tuile, menu, missions, progression |
| `js/sim/quad-relief.js` | décodeur du relief laser |
| `js/sim/quad-images.js` | textures compressées et mosaïques de la haute finesse (§ 3.4) |
| `js/sim/quad-photo.js` | la photo à 20 cm et le relief à 50 cm dans l’image du sol (§ 6.3) |
| `js/sim/quad-sol.js` | terrain : hauteurs, natures, ornières, objets, eau |
| `js/sim/quad-physique.js` | conduite |
| `js/sim/quad-fenetre.js`, `js/sim/quad-decor.js`, `js/sim/quad-ciel.js`, `js/sim/quad-effets.js`, `js/sim/quad-ponts.js`, `js/sim/quad-maisons.js`, `js/sim/quad-nature.js`, `js/sim/quad-modeles.js` | image |
| `js/sim/quad-missions.js`, `js/sim/quad-jeu.js` (préfixe `qj-`), `js/sim/quad-carte.js`, `js/sim/quad-sons.js`, `js/sim/quad-charge.js` | partie, affichage, carte, sons, chargement |
| `js/sim/quad-finesse.js` | la haute finesse : la file, et ce que le menu en montre (§ 9.1) |
| `js/sim/quad-ensemble.js` | rouler à plusieurs, chacun sur son téléphone (§ 8.3) |
| `js/sim/quad-salon.js`, `css/games/quad-salon.css` (préfixe `qd-`) | les pages de « Rouler ensemble » : l’entrée, le code, le salon, l’arrivée (§ 8.3) |
| `outils/quad/` | fabrication des données (Python, Blender) |
| `tests/test_quad.js`, `tests/test_quad_relief.js`, `tests/test_quad_sol.js`, `tests/test_quad_physique.js`, `tests/test_quad_maisons.js`, `tests/test_quad_missions.js`, `tests/test_quad_jeu.js`, `tests/test_quad_ensemble.js`, `tests/outils/pilote-quad.js` | essais sans écran |
| `tests/browser/test_quad.js` (le menu, le téléchargement, une partie), `test_quad_partie.js`, `test_quad_messages.js`, `test_quad_carte.js`, `test_quad_sons.js`, `test_quad_image.js` (budgets, iPhone compris : `tests/outils/limites-iphone.js`), `test_quad_pistes.js` et `test_quad_pistes_haute.js` (les mêmes, sur les 132 km de pistes) | essais dans le navigateur (`tests/README.md`) |
| `tests/outils/tour-quad.js` | les 27 missions jouées à l’image par le conducteur simulé, quatre photos de chacune : à regarder après tout changement d’image |
| `tests/test_quad_ensemble.js`, `tests/browser/test_quad_partie.js` (`a-plusieurs`, `zone`, `course`, `salon`), `tests/outils/amis-quad.js` | essais à plusieurs, toujours par `tests/relais-local.js`, jamais par le relais de l’appli |
