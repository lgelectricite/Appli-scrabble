# Corniche — cahier de conception du jeu de voiture

Second jeu 3D de GGgames (id `voiture`), sur le socle de `docs/JEUX-3D.md` (repère, unités, règles de code : §1 à 4, 8, 9, 11.8, 11.9).
On conduit sur les **vraies routes entre Nice et Monaco**, en tenant l’iPhone comme un volant.

Demande du propriétaire : « Puis un jeu de voitures ? Avec des missions, truc ludique quoi », « surtout la jouabilité avec les inclinaisons
de l’iPhone », « des rendus de cockpit réalistes ». Il joue sur iPhone ; l’appli sert en famille.

**Comment lire ce cahier.** Chaque pièce (§8) se construit seule, à partir des interfaces écrites ici. Une interface ne se change pas sans modifier
ce cahier. Les chiffres marqués **[mesuré]** viennent des vraies données (22/12/2026) ; **[calculé]** : d’un petit modèle ; les autres sont des objectifs.

## 0. Décisions, en bref

1. **Trois corniches, sept liaisons, le cap Ferrat, le port de Nice et le bas de Monaco** : environ 95 km de chaussée jouable, de 0 à 530 m d’altitude.
2. **Le socle dessine le lointain, Corniche dessine tout ce qui est près** (moins de 1,5 km). Rien n’est modifié dans `monde.js` ni `decor.js` pour
   la première version : on leur passe des données retaillées (§3.1).
3. **La photo ne sert jamais de route.** Chaussée, marquages, trottoirs, murs, glissières, façades et arbres proches sont de la géométrie et des matières nettes.
4. **Physique vraie, aides par-dessus.** `voiture-conduite.js` ne triche pas ; les aides transforment les ordres du joueur avant la physique.
5. **Incliner = tourner, et rien d’autre.** Pouce droit : accélérateur ; pouce gauche : frein. Un enfant peut n’avoir que le volant.
6. **On ne peut blesser personne**, par construction : piétons sur les trottoirs, cyclistes intouchables, freinage de secours. Les chronos se courent sur route fermée.
7. **21,9 Mo prévus pour `data/corniche/`** (plafond 25), par secteurs : une première partie tient dans 7 Mo de plus que le décor commun.

---

## 1. La zone et les parcours

### 1.1 La zone

`x` de 6 144 à 18 432, `z` de −12 288 à −2 048 (12 288 × 10 240 m), soit 6 × 5 **secteurs** de 2 048 m et 24 × 20 **tuiles** de 512 m.
Colonne 0 = ouest, rangée 0 = nord. 19 secteurs portent des routes, 156 tuiles sont à moins de 110 m d’une route jouable **[mesuré]**.

**À télécharger en plus** (pièce D1) : `ortho1` et `alti2` ne couvrent que `z` ≥ −10 240. Or La Turbie est à (15 640, −10 445) et la descente de Beausoleil
commence encore plus au nord. Il faut la rangée Lambert N 6 303 720 → 6 305 768, colonnes E 1 044 816 → 1 057 104 (6 carrés de plus). La rangée de mer N 6 293 480 ne sert pas.

### 1.2 Les itinéraires **[remesuré sur les parcours livrés, tunnels et ponts compris]**

| id | Route | Longueur | Altitudes | Dénivelé + | Virage moyen | Épingles | Ce qu’on y voit |
|---|---|---|---|---|---|---|---|
| `basse` | Basse Corniche (M6098), port de Nice → port Hercule | 17,9 km | 2–93 m | 205 m | 388°/km | 1 | cap de Nice, rade de Villefranche, Beaulieu, tunnel du cap Estel (617 m), Cap-d’Ail |
| `moyenne` | Moyenne Corniche (M6007 puis D6007), Riquier → Jardin exotique | 16,6 km | 9–367 m | 401 m | 373°/km | 6 | col de Villefranche, viaduc et rocher d’Èze (150 m), vue plongeante sur la mer |
| `grande` | Grande Corniche (M2564 puis D2564), Saint-Roch → La Turbie | 15,4 km | 17–530 m | 540 m | 345°/km | 0 | observatoire, col des Quatre Chemins, col d’Èze, trophée romain |
| `m33` | Beaulieu → col des Quatre Chemins (M33) | 6,2 km | 16–329 m | 318 m | 607°/km | 16 | montée très serrée au-dessus de la rade, 4,8 m de large |
| `m46` | col d’Èze ↔ Èze village (M46) | 1,7 km | 353–507 m | 153 m | 841°/km | 2 | courte, raide (18 %), parfaite pour un premier chrono |
| `m45` | Èze-bord-de-mer ↔ Èze (M45, avec le tunnel du cap Estel en bas et un bout de Moyenne en haut) | 8,2 km | 19–367 m | 346 m | 680°/km | 9 | lacets dans la garrigue |
| `m37` | La Turbie ↔ Cap-d’Ail (D37, M37) | 7,3 km | 73–480 m | 408 m | 511°/km | 8 | la Tête de Chien, Monaco vu d’en haut |
| `d53` | La Turbie ↔ Monaco par Beausoleil (D53) | 7,8 km (8,0 en montant) | 44–480 m | 439 m | **845°/km** | **17** | la plus longue suite d’épingles : le grand chrono |
| `ferrat` | Beaulieu → Saint-Jean → tour du cap → Beaulieu (M25, M125) | 9,3 km | 1–76 m | 120 m | 534°/km | 2 | villas, pins, port de pêche, phare |
| `boron` | col de Villefranche ↔ Mont Boron | 1,7 km | 145–188 m | 42 m | 507°/km | 4 | baie des Anges d’un côté, rade de l’autre |
| `rade` | col de Villefranche → citadelle → quais (retour : quais → avenue du Maréchal Foch) | 2,5 km (retour 1,1) | 4–150 m | 13 m | 992°/km | — | vieille ville, darse |
| `monaco` | Fontvieille, port Hercule, place du Casino, Larvotto, Jardin exotique | 6,9 km (retour 6,2) | 0–154 m | 217 m | 790°/km | 6 | ports, tours, rampes |

Traverser `basse` en entier prend 18 à 25 minutes : les missions utilisent des **morceaux de 2 à 8 minutes** ; seul le Grand Tour (§7) enchaîne tout.
Deux boucles naturelles pour la conduite libre : *Quatre Chemins–col d’Èze–Èze–Villefranche* et *Èze–La Turbie–Cap-d’Ail–Èze-bord-de-mer*.

### 1.3 Le réseau retenu

- **Classe A** (57 km de tronçons) : les trois corniches, dans les deux sens. Habillage complet.
- **Classe B** (≈ 38 km) : les autres lignes du tableau, plus les raccords port–Riquier–Saint-Roch. Habillage complet, moins d’objets.
- **Classe C** (amorces) : à chacun des ≈ 700 croisements avec une rue non retenue **[mesuré : 719 nœuds sur 1 040]**, les **25 premiers mètres** de la rue sont construits, puis fermés
  par un vrai obstacle : portail, bornes, barrière de résidence, plots de chantier, voitures en stationnement. Jamais de mur invisible au milieu d’une rue.
- Largeurs utiles : 5,5 m (31 km), 7 m (20 km), 6 m (17 km), 5 m (13 km), 4 m (12 km), 3–3,5 m (8 km) **[mesuré]**. En dessous de 4,5 m : on roule au pas, un seul à la fois.

### 1.4 Ce qui est exclu, et pourquoi

- **L’autoroute A8, la voie Mathis, la pénétrante du Paillon** : sans charme, et elles imposeraient un autre habillage. Visibles, jamais jouables.
- **Le sous-sol de Monaco** (giratoires et tunnels de Fontvieille, « −2 » et « −3 ») : altitudes inconnues dans la BD TOPO et plans superposés. On garde le tunnel du front de mer (383 m)
  et l’on ferme les autres accès par une grille.
- **La boucle de course de Monaco** : ses rues sont publiques et la conduite libre peut les emprunter, mais **aucune mission, aucun chrono, aucun nom, aucun vibreur ni tribune** ne l’évoque.
- Au-delà de La Turbie (D2564 vers Roquebrune, 4,1 km, superbe) : seconde version. Il faudrait une colonne de tuiles à l’est.
- Sentiers, escaliers, voies privées (`acces_vehicule_leger` ≠ « Libre »).

---

## 2. Les données `data/corniche/`

### 2.1 Sources vérifiées

| Source | État | Ce qu’on y prend |
|---|---|---|
| BD ORTHO 1 m (`azur/ortho1`, 2 048² par carré de 2 048 m, `<est>_<nord>.jpg`) | là, sauf la rangée nord | sol, axes, couleurs des toits et des façades |
| RGE ALTI 2 m (`azur/alti2`, 1 024² flottants, nord en haut, −99999 = mer) | là, sauf la rangée nord ; **Monaco est couvert** | relief fin |
| BD TOPO `troncon_de_route` (3D, Lambert 93) | là, mais champs trop pauvres : **à reprendre** | voir ci-dessous |
| BD TOPO `batiment` (contours 3D, hauteur, usage) | là : 32 849 dans la zone, 9 315 à moins de 60 m d’une route | façades |
| BD TOPO `construction_lineaire` | **à prendre** (2 132) | murs de soutènement (10,9 km au bord des routes), tunnels, ponts, quais |
| BD TOPO `troncon_de_voie_ferree` (175), `equipement_de_transport` (307), `construction_ponctuelle` (228), `detail_orographique` (89), `terrain_de_sport`, `cimetiere` | **à prendre** | train du littoral, parkings, ports, clochers, phares, noms de lieux |
| BD TOPO `zone_de_vegetation` | là | essences |
| Matières CC0 (ambientCG, Poly Haven) | à prendre | asphalte, pierre, roche, crépi, terre |

Service : `https://data.geopf.fr/wfs/ows`, WFS 2.0.0, `BBOX=1044816,6293480,1057104,6305768,EPSG:2154`, pages de 5 000, `SORTBY=cleabs` **[vérifié : répond sans clé]**.
Champs de route : `nature, nom_collaboratif_gauche, importance, fictif, position_par_rapport_au_sol, etat_de_l_objet, nombre_de_voies, largeur_de_chaussee, prive, sens_de_circulation,
urbain, vitesse_moyenne_vl, acces_vehicule_leger, cpx_numero` (le numéro « M6098 » sort de là). Licence Ouverte 2.0 : citer l’IGN dans `data/corniche/CREDITS.md`.

### 2.2 Les pièges des données **[tous constatés, à traiter dans D2 et D3]**

1. **L’axe BD TOPO n’est pas au milieu de la chaussée** : 1 à 3 m d’écart avec la photo par endroits (cap de Nice, Èze). Il faut le recaler (étape 2).
2. **La largeur annoncée est celle des voies**, pas du bitume : 7 m annoncés font 9 m de bitume sur la Moyenne Corniche.
3. **Des tronçons superposés partagent le même (x, y)** : à (16 777, −8 779), la surface et le souterrain ont 47 m d’écart. Un nœud = (x, y, **z à 1,5 m près**), jamais (x, y) seul.
4. **Altitude −1000 = inconnue** (24 tronçons, 2,9 km : tunnels et Monaco). Interpoler entre les deux bouts connus.
5. **Le relief ment au bord des falaises** : un axe décalé de 2 m tombe dans le vide. Le profil tiré du seul RGE ALTI donne des pentes de 46 % sur la Moyenne Corniche ; celui de
   l’axe BD TOPO reste sous 14,4 %. L’axe BD TOPO commande ; RGE ALTI ne corrige que s’il est à moins de 1 m (écart médian 0,39 m, 90 % sous 1,12 m).
6. **Petites marches entre tronçons** (0,3 à 1,3 m, et jusqu’à 6 m aux bouches de tunnel) : à lisser, et contrôler ensuite que plus rien ne dépasse le tableau du §2.4.

### 2.3 La chaîne `outils/corniche/` (Python, `-I`, scripts hors du dossier de données)

```
python3 -I outils/corniche/telecharger.py <travail>            D1  sources manquantes, reprise automatique
python3 outils/corniche/routes.py <travail> [controle]         D2  reseau.bin, itinéraires et lieux
python3 outils/corniche/sol.py <travail> [relief|photo]        D3  s/c_r.bin, sol/i_j.webp, relief32.bin          (lit reseau.bin)
python3 outils/corniche/habillage.py <travail>                 D4  b/c_r.bin : bâtiments, arbres, objets           (lit reseau.bin)
python3 outils/corniche/lieux.py <travail> [chercher]          D4b lieux.json : lieux des missions, belvédères     (lit reseau.bin, s/)
python3 outils/corniche/matieres.py <matieres>                 D5  mat/<matière>.webp, <matière>-r.webp
<python de Blender> outils/corniche/arbres.py <rendus>         D5  vues des arbres ; idem facades.py : éléments de façade
python3 outils/corniche/atlas.py <rendus>                      D5  mat/arbres, facades, objets (.webp), mat.json
python3 outils/corniche/index.py <travail>                     D6  corniche.json, poids (plafond 25 Mo)
python3 outils/corniche/planches.py <travail> <dossier> …      planches de contrôle (itineraire <id>, profils)
node tests/test_voiture_route.js                               contrôles bloquants du §2.4 sur les vraies données
```
**Ordre après une retouche des routes** (`outils/corniche/retouches.json` ou `choix.py`) : routes, sol, habillage, lieux, index. Les autres étapes n’en dépendent pas.
`<travail>` = `…/scratchpad/azur` : les fichiers déjà là se réutilisent. `paquet()` se recopie de `outils/cote-azur/fabriquer.py` (même format GGP1).

**D2, dans l’ordre** : 1. graphe à nœuds 3D, sens et niveaux. 2. **Recalage** : tous les 4 m, profil transversal de la photo sur ±8 m ; coût = écart à un gris neutre d’asphalte + bords ; chemin de coût
minimal par programmation dynamique le long du tronçon, décalage limité à ±3,5 m et lissé sur 20 m ; sous les arbres et en tunnel : axe d’origine. Il en sort aussi la largeur de bitume. 3. Rééchantillonnage à 2 m, lissage
gaussien σ = 6 m sur les corniches (écart au tracé ≤ 1 m à 99 %, 3,5 m au pire **[mesuré]**), réduit à σ = 3 m quand le rayon passe sous 15 m : à 6 m, les épingles de `m33`, `m46` et `d53` s’écartent de 2 à 4 m du vrai tracé. 4. Profil en long (§2.2-5), lissage σ = 10 m. 5. Dévers : `v²/(g·R)` à
la vitesse limite, borné à ±6 % (±3 % en ville), nul en ligne droite, transition sur 25 m. 6. Bords : tableau du §2.4. 7. Carrefours : tronçons rognés, polygone, altitudes raccordées. 8. **Planche de contrôle** : photo + tracé + bords,
une image par kilomètre, à regarder vraiment.

### 2.4 `reseau.bin` — paquet GGP1, chargé en entier (≈ 0,6 Mo, ≈ 56 000 points)

`x0 = 6144`, `z0 = −12288` (`corniche.json.zone`). Un tronçon est une suite de points à pas constant : `pas = lo / (nb − 1)`, compris entre 1,6 et 2,4 m.
Le sens du tronçon est celui de ses points. **`d` = distance à l’axe, positive à droite dans ce sens** ; `g` = côté gauche (d < 0), `d` = côté droit.

| Section (par point) | Type | Sens |
|---|---|---|
| `xm`, `zm` / `xf`, `zf` | u16 / u8 | `x = x0 + xm + xf/256`, `z = z0 + zm + zf/256` (4 mm) |
| `y` | u16 | altitude de l’axe : `y/100 − 10` m |
| `dv` | u8 | dévers `(dv − 128)/1000` ; altitude à `d` : `y + d · dévers` |
| `lg`, `ld` | u8 | demi-chaussée gauche, droite (jusqu’au bord du bitume), ×0,05 m |
| `ag`, `ad` | u8 | largeur de l’accotement ou du trottoir, ×0,05 m |
| `bg`, `bd` | u8 | bord : 0 rien (carrefour, entrée) · 1 accotement de terre · 2 trottoir seul · 3 muret de pierre 0,6 m · 4 parapet maçonné 0,9 m · 5 glissière métallique · 6 garde-corps · 7 mur de soutènement amont · 8 rocher amont · 9 façade ou clôture · 10 quai ouvert (chaîne) · 11 paroi de tunnel |
| `hg`, `hd` | u8 | sol naturel 6 m derrière le bord, relatif à la chaussée : `(h − 128) × 0,25` m (négatif = vide, positif = talus) |
| `dr` | u8 | bits : 1 tunnel · 2 pont · 4 ville · 8 éclairage public · 16 dépassement interdit · 32 passage piéton (centre) · 64 arrêt de bus · 128 stationnement le long du bord droit |

| Section (par tronçon) | Type | Sens |
|---|---|---|
| `nb`, `na`, `nz` | u16 | nombre de points ; nœud de départ, d’arrivée |
| `lo` | u16 | longueur de l’axe, ×0,05 m |
| `im` | u8 | importance BD TOPO, 1 (grand axe) à 6 : règle les priorités |
| `cl` | u8 | 0 A · 1 B · 2 C (amorce) |
| `vd`, `vi` | u8 | voies dans le sens, en sens inverse (0 = sens unique) |
| `vm` | u8 | vitesse limite en km/h |
| `mq` | u8 | marquage : 0 aucun · 1 axe discontinu · 2 axe continu · 3 mixte à gauche · 4 mixte à droite · 5 voies séparées |
| `rv` | u8 | revêtement : 0 enrobé récent · 1 enrobé ancien · 2 béton · 3 pavés |
| `ru`, `nu` | u16, u8 | rang du nom dans `corniche.json.rues`, du numéro dans `.numeros` |
| `tu` | u8 | rang du tunnel + 1, ou 0 |

| Section (par nœud) | Type | Sens |
|---|---|---|
| `nxm`, `nzm`, `nxf`, `nzf`, `ny` | | position, comme les points |
| `ng` | u8 | 0 raccord · 1 priorité (le tronçon de plus petit `im` passe) · 2 giratoire · 3 feux · 4 stop · 5 fin fermée |
| `np` | u8 | nombre de sommets du maillage de carrefour (0 : les tronçons se touchent, rien à dessiner) |
| `px`, `pz`, `py` | i16 | sommets, relatifs au nœud : ×0,05 m en plan, ×0,01 m en altitude ; contours dans le sens horaire vu du ciel |
| `pb` | u8 | bord de l’arête qui part de ce sommet (mêmes codes que `bg`, `bd` ; 0 = collée à une chaussée) ; + 128 sur le dernier sommet d’un contour |
| `nt` ; `pi` | u8 | par nœud : nombre de triangles ; puis les triplets de sommets (numérotés depuis 0 dans le nœud) |

**Règle des carrefours (précisée par D2 et J1, livrée).** À chaque nœud, **une route passe** : ses deux tronçons vont jusqu’au nœud et s’y prolongent sans cassure (position, direction, altitude, dévers, largeur). Une route
n’est donc jamais coupée par une rue de côté, ni son marquage. **Toutes les autres s’arrêtent au bord** de la chaussée qu’elles rejoignent ; l’espace entre les deux, avec ses coins arrondis, est le maillage du nœud : une embouchure par rue, plusieurs contours possibles.
Il se dessine tel quel (`pi`), dans la même matière que la chaussée, avec un léger décalage de profondeur : ses bords passent 5 cm sous les rubans. `r.carrefour(n)` le rend décodé.
Un giratoire = un anneau de tronçons à sens unique ; son îlot est un objet (§2.6). Le type de bord du point `i` vaut pour l’intervalle `i` → `i + 1`.
**Trottoir ou accotement ?** `GG.sim.route.trottoir(bord, dr)` : trottoir surélevé de 12 cm si le bord est 2 ou 11, ou s’il vaut 3, 4, 6 à 10 en ville (`dr & 4`) ; accotement de terre sinon.

**Contrôles bloquants de D2** : pente ≤ 20 % ; rayon vertical ≥ 120 m ; rayon horizontal de l’axe ≥ 7 m ; aucune marche > 2 cm entre tronçons ou avec un carrefour ; chaque itinéraire continu dans ses deux sens s’il y a lieu ;
largeur de bitume ≥ 3 m ; un tunnel n’est jamais ouvert sur le vide.
Exemptions livrées : rayon de 6 m admis dans les petits giratoires et les boucles de retournement ; rayon vertical libre dans les amorces de classe C (fermées, on n’y roule pas vraiment).
Deux petites ouvertures de terre-plein (au Pont Saint-Jean, et sur l’avenue Prince Rainier III à l’entrée de Cap-d’Ail) gardent un ressaut de 6 à 18 cm à leur bord extrême : deux chaussées de pentes croisées s’y touchent.
Souterrains de Monaco dont le levé n’a pas l’altitude : rampe régulière entre les points connus, ou 6 m sous le sol ; 14 % au plus. Tracé exact, altitude supposée.
Passages couverts : là où le relevé laser passe nettement au-dessus de la route (ponts du chemin de fer à Beaulieu, dalles de Monaco), le bit tunnel est mis aussi ; `tunnels[].nom` = « Passage couvert » sous 45 m, sans panneau ni annonce.
Tout le réseau A et B est d’un seul tenant : de n’importe quel lieu on rejoint n’importe quel autre en respectant les sens uniques (contrôlé).

### 2.5 `corniche.json`

```
{ version, zone:{x0:6144, z0:-12288, l:12288, h:10240}, secteur:2048, tuile:512, marge:4,
  secteurs:{ 'c_r':[ 'i_j', … ] },                       tuiles présentes, i 0..23, j 0..19
  rues:[…], numeros:['M6098', …], tunnels:[{nom, long, lampes:'sodium'|'led', gabarit}],
  itineraires:[{ id:'basse', nom, sens:1|0, troncons:[code…], long }],       code = rang du tronçon × 2 + (1 si parcouru à l’envers)
  lieux:[{ id, nom, genre:'depart'|'belvedere'|'parking'|'gare'|'port'|'place'|'village'|'garage'|'quai', x, y, z, cap, t, u, vue?, l?, h? }],
  fichiers:{ chemin: octets } }
```
Lieux obligatoires (missions, §7) : `port-nice`, `riquier`, `observatoire`, `quatre-chemins`, `col-eze`, `eze-village`, `eze-gare`, `turbie`, `col-villefranche`, `villefranche-darse`, `marinieres`, `beaulieu-gare`,
`beaulieu-fourmis`, `saint-jean-port`, `phare-ferrat`, `capdail-gare`, `mala`, `fontvieille`, `port-hercule`, `place-casino`, `jardin-exotique`, `quai-nice` (terre-plein du bassin de commerce, vers (6 960, −4 230)), et ≥ 12 belvédères.
Livrés : 46 lieux dont 25 belvédères (`bv-…` et `phare-ferrat`). Un lieu est au milieu de la voie de droite, `cap` = sens de marche ; un belvédère s’arrête du côté de la mer, `vue` = cap à regarder (là où le relevé laser laisse voir le plus d’eau).
`quai-nice` est hors de la route : un rectangle plat de `l` = 32 m sur `h` = 108 m, centré en x, z, le long du cap 103° (`t`, `u` : la route la plus proche).

### 2.6 Secteurs et tuiles

**`s/c_r.bin`** (relief, ≈ 215 Ko l’un) — méta `{tuiles:['i_j', …]}` ; `h` u16, `n × 257 × 257`, `pas` 257, altitude `h × 0,05 − 20` m, première ligne au nord, les bords de deux tuiles voisines portent les mêmes valeurs ;
l’arrondi grossit loin de la route (0,05 m dessus, 0,1 m au-delà de 18 m, 0,2 m au-delà de 50 m, 0,4 m au-delà de 115 m) ;
`m` u8, `n × 64 × 64` : nature (4 bits bas : 0 roche · 1 garrigue · 2 herbe ou jardin · 3 terre, gravier · 4 béton, cour · 5 sable · 6 eau) et densité de petite végétation (4 bits hauts).
**Relief recousu à la route** : sous la chaussée, les accotements et 3 m au-delà, le sol est ramené à `route − 0,35 m` ; il rejoint le terrain naturel entre 3 et 9 m, sauf derrière un mur ou un rocher amont (bord 7, 8), où il
remonte tout de suite au niveau `h` et où la géométrie du mur ferme l’écart. Sous un pont, rien n’est touché ; au-dessus d’un tunnel non plus.
Le relief est une maille de 2 m : derrière un mur amont il ne remonte qu’entre 2,35 et 4,4 m du bord, à dessiner avec un couronnement qui va jusque-là ; à la bouche d’un tunnel, la dernière maille monte devant l’ouverture :
**J2 et J4 sautent les triangles dont le centre tombe dans le ruban d’un tunnel et dont le sommet le plus bas est sous la route + 5 m** (le tympan cache le bord).

**`sol/i_j.webp`** (photo, 1 m par pixel, 520 × 520, marge 4 : UV utile de 4/520 à 516/520, qualité 55) — mêmes couleurs que le socle (`etalonner`, `noyer`), puis **bitume, voitures et marquages effacés** : la bande
`chaussée + 1,5 m` est remplie par ce qui l’entoure. 42 Ko par tuile **[mesuré]**.

**`relief32.bin`** — `y` u16, 385 × 321 nœuds à 32 m, unité 0,25 m : ce que le socle doit dessiner dans la zone (§3.1). Inchangé hors des 156 tuiles, en mer et sur leur pourtour ; à l’intérieur :
`max(0,4 ; plus bas point fin dans un rayon de 64 m − 2 m)`.

**`b/c_r.bin`** (habillage) — position dans le secteur en 1/32 m (u16) :
- bâtiments : `ns` u8 sommets, `bx`, `bz` u16 premier sommet, `dx`, `dz` i16 sommets suivants par différence (1/32 m), `bp` u16 pied (×0,05 − 20), `bh` u16 (×0,1 m), `ct`, `cf` u16 toit et façade RVB565,
  `st` u8 (0 villa · 1 immeuble ancien · 2 moderne · 3 commerce · 4 annexe · 5 église · 6 ouvrage), `tt` u8 (0 plat · 1 deux pans · 2 quatre pans), `rz` u8 rez-de-chaussée (bits : vitrine, garage, porte, terrasse, store), `gr` u8 hasard ;
- arbres : `ax`, `az` u16, `ae` u8 essence (0 pin parasol · 1 pin d’Alep · 2 cyprès · 3 palmier · 4 olivier · 5 platane · 6 laurier-rose · 7 bougainvillier · 8 agave, figuier de Barbarie · 9 agrume · 10 buisson), `ah` u8 ×0,1 m, `ar` u8 rotation ;
- objets : `ox`, `oz` u16, `oy` u16 (×0,05 − 20), `oc` u8 cap (256 = 360°), `ot` u8 type, `op` u8 variante — lampadaire, panneau (limite, virage, stop, cédez, entrée de village), feu, banc, poubelle, abribus, borne, plot, barrière,
  portail, horodateur, boîte aux lettres, table de café et parasol, jardinière, fontaine, armoire, voiture garée, scooter garé, îlot de giratoire, bouée, chaise longue, bitte d’amarrage.
  **Numéros `ot`** : dans cet ordre, de 0 (lampadaire) à 21 (bitte) : 1 panneau · 2 feu · 3 banc · 4 poubelle · 5 abribus · 6 borne · 7 plot · 8 barrière · 9 portail · 10 horodateur · 11 boîte aux lettres · 12 table et parasol · 13 jardinière ·
  14 fontaine · 15 armoire · 16 voiture garée · 17 scooter · 18 îlot · 19 bouée · 20 chaise longue. `oc` : cap vers lequel l’objet regarde (un panneau et un feu regardent le conducteur qui arrive, un lampadaire la chaussée, une voiture son avant).
  **Variantes `op`** : panneau 0 limite 30 · 1 limite 50 · 2 limite 70 · 3 virage à gauche · 4 à droite · 5 lacets · 6 stop · 7 cédez le passage · 8 entrée de village · 9 sortie · 10 giratoire · 11 descente · 12 sens interdit · 13 point de vue · 14 tunnel · 15 chevron
  (même ordre que `mat.json.objets.panneaux`) ; portail et barrière : largeur à fermer en dm, l’objet est au milieu ; îlot : rayon en dm ; lampadaire 0 mât de route, 1 lanterne de village ; feu : nombre de voies ; voiture garée 0 à 23 : forme et couleur au choix du jeu ; ailleurs : hasard.
  Le nom d’une entrée ou d’une sortie de village est dans la méta du paquet : `meta.villages = { rang de l’objet : nom }`.
Sont retenus : bâtiments à moins de 150 m d’une route en vue directe, 60 m sinon. Les autres restent les boîtes du socle.

**`mat/`** — `mat.json` dit tout, en pixels depuis le coin haut gauche :
- `matieres.<nom>` = `{cote (m couverts par l’image), teinte (moyenne linéaire)}` pour `enrobe`, `enrobe-use`, `gravier`, `pierre`, `moellon`, `roche`, `crepi`, `terre`, `garrigue`, `beton`, `tuile`, `pave` : `<nom>.webp` (couleur, 512², raccord sans couture),
  `<nom>-r.webp` (R, V normale, V vers le haut de l’image ; B rugosité). `crepi` est presque blanc : il se multiplie par `cf` ;
- `arbres.cases.<essence>` = `{vues:[[x,y,l,h]…] (4 ou 8 angles, tour complet), demi, haut, pied}` : demi-largeur, hauteur et pied de la vue pour un arbre de 1 m ; `rameaux` : la branche à répéter de près. `arbres.webp` couleur + alpha, `arbres-n.webp` normales, moitié de la taille ;
- `facades.cases.<élément>` = `{case, metres:[l, h]}`, 22 éléments : `facades.webp` (alpha 0 = mur, l’enduit du jeu passe derrière), `facades-n.webp` (R, V normale ; B 0 plein, 128 à teinter, 255 vitre) ;
- `objets.cases.<nom>` : les 16 panneaux, `egout`, `trappe`, `avaloir`, `affiche-0` à `-2`.

### 2.7 Budgets de poids

| Contenu | Mo | |
|---|---|---|
| `corniche.json`, `reseau.bin`, `relief32.bin` | 0,5 **[livré]** | au premier lancement |
| `mat/*.webp` : matières, atlas des façades, des arbres, des objets | 1,8 **[livré]** | au premier lancement |
| `s/` relief fin, 19 secteurs | 4,1 **[livré]** | à la demande |
| `sol/` photos, 157 tuiles | 6,4 **[livré]** | à la demande |
| `b/` habillage | 0,75 **[livré]** | à la demande |
| `voitures/` : 5 voitures, extérieur et poste (0,62 à 0,67 chacune) | 3,2 **[livré]** | la voiture choisie d’abord |
| `voitures/circulation.bin` + atlas, `grain.webp` | 0,24 **[livré]** | au premier lancement |
| `voitures/<id>-sons.bin`, un par voiture, et `circulation-sons.bin` : les vrais bruits (§8.6) | 4,0 **[livré]** (4,5 au plus) | avec la voiture choisie ; ne retiennent jamais un départ |
| **Total** | **21,0** **[livré]** | plafond **25,0**, test bloquant |

Millions d’octets, comme le téléphone et le forfait les comptent. `mat/arbres-n.webp` (0,07) est livré mais aucune pièce ne le lit : le chargeur ne le demande pas (`INUTILES`).

**Première partie** **[mesuré, téléphone vide]** : de 12,4 à 14,9 Mo selon la mission (13,5 pour la première), voiture, circulation et leurs bruits (0,7 à 1,2) compris, dont 7,6 de décor commun (déjà là si l’on a volé ; ses photos à plus de 18 km attendent).
Les longs trajets partent avec cinq kilomètres d’avance, la suite arrive en roulant, et le menu le dit ; la mission d’après ne demande que ce qui lui manque.
**Le poids est annoncé avant de télécharger, et juste** : tant que `reseau.bin` n’est pas là, le menu donne au chargeur le trait de la carte (`trace`) ; écart ≤ 0,5 Mo sur les 26 missions et tous les terrains du défi du jour, test bloquant (en ligne droite : jusqu’à 2,3 Mo).
**Les bruits enregistrés ne retiennent personne** : hors ligne, on ne les réclame pas ; réseau qui traîne, ils ont dix secondes une fois le reste arrivé, trois si plus un octet ne vient, puis on part ; ils se rangent en arrivant et prennent leur place en roulant.
Toutes les routes gardées mais pas tous les bruits (après une mise à jour, par exemple) : le menu l’écrit, « toutes les routes, mais pas encore les vrais bruits de toutes les voitures », et « Tout garder hors ligne » va les chercher.
**Hors ligne** : une partie lancée, les alentours du trajet arrivent seuls, au calme, un fichier à la fois. **Le reste de la côte (14 Mo) seulement si le joueur l’accepte**, ou si le téléphone dit lui-même qu’il est sur une connexion sans compteur : Safari ne le dit jamais.
« Tout garder hors ligne » prend aussi le décor commun ; « Libérer la place » retire Corniche et laisse le décor commun, les étoiles et l’avion. Tant qu’il en manque, le menu l’écrit : « Hors ligne : 14 secteurs sur 19 », et
chaque mission dit si elle est prête sans réseau. Un secteur absent en roulant : on garde le relief à 32 m et la route (toujours en mémoire), jamais d’écran noir ni de chute.
**Une voiture refaite** (nouveau modèle ou nouvel habitacle) : l’ancien fichier reste sur le téléphone, et sert, tant que le nouveau n’est pas arrivé ; et si un habitacle manque tout à fait, « Au volant » montre la vue du capot, jamais une caisse vide.

### 2.8 Budgets de mémoire sur iPhone (qualité `normale`)

Safari ferme sans prévenir une page trop lourde : viser **350 Mo en tout, 170 Mo de textures**, mesurés par `stats()` de chaque pièce.

| Poste | Mo |
|---|---|
| Socle (relief, rivage, bâtiments, tables) | 45 |
| Socle, photos : `limites` demandées `{hd:0, pres:3, mo:70}` (§8.3-S7) | 70 |
| Photos à 1 m : 16 tuiles × 1,44 | 23 |
| Matières (12 × 512² × 2, compressées à la source, mipmaps) | 32 |
| Atlas façades, arbres, objets | 24 |
| Voiture (extérieur **ou** intérieur en mémoire graphique, jamais les deux au complet) | 25 |
| Géométrie proche | 25 |
| Relief fin en mémoire : 6 secteurs au plus | 10 |
| Cibles de rendu, ombres, rétroviseur | 30 |

On jette une tuile à plus de 1 600 m, on la reprend à moins de 1 300 m. Une seule image envoyée à la carte graphique par image affichée.
**Mesuré pour le paysage (J4, `normale`)** : photos 21,6 Mo, relief et cartes de sol 13,2, géométrie 25 (21,6 avant la version 71), matières 33,5, soit 93 Mo (le relief et les matières dépassent un peu leur ligne, la géométrie la remplit, les photos restent dessous). En `eco` : 66 Mo en tout.
**La réserve de sommets** (`QUALITES`, voiture-paysage.js : 36 octets par sommet, 4 par indice) se règle sur l’endroit le plus dense, le centre de Monaco : 402 300 sommets à l’arrêt en `normale`, 448 100 en `haute` ; en roulant, où un morceau attend avant de s’en aller, 438 900 et 488 500. En `eco`, elle est toujours pleine : les routes du lointain manquent. Trop petite, elle rend et réécrit sans fin les mêmes morceaux, et le jeu attend la carte graphique presque à chaque image (en version 71, avant son contrôle : 59 fois par seconde). **À chaque ajout de géométrie au bord des routes, la remesurer** : `test_voiture_paysage.js` échoue si elle déborde.
**Mesuré pour la rue (J5)** : 43 Mo en `normale` (géométrie 10,3, façades, feuillages, silhouettes et panneaux 27,9, tables 5), 27 en `eco`, 48 en `haute`.
**Mesuré pour la partie assemblée, tout compté** (23 décembre, Villefranche, `normale`, après ramassage) : **504 Mo** avant le contrôle final, **375 Mo** après (textures 203, tableaux 97, géométrie 33, objets JavaScript 30, toiles 7, cibles 4). L’écart venait de 69 Mo d’images décodées jamais refermées, de la géométrie gardée en double et de reliefs que plus rien ne lisait. Les 163 Mo de textures annoncés plus tôt ne comptaient ni les données du socle envoyées en texture, ni les atlas du décor, ni l’habitacle. À ajouter sur un iPhone : le tampon d’affichage, environ 60 Mo (calculé). Avant ces corrections, à Monaco : 404 Mo en `eco`, 575 en `haute`. **Le total de 350 Mo reste dépassé en `normale`** : si un vrai iPhone ferme la page, réduire d’abord les textures ; `haute` est déconseillée, et le menu le dit. Aucune fuite d’une partie à l’autre ; en passant de l’avion à la voiture, un seul décor reste déplié (20 Mo de moins).

### 2.9 Le lecteur JS — `GG.sim.route` (js/sim/voiture-route.js), pur calcul, testable dans Node

```
var r = GG.sim.route.creer(reseau, index)        reseau = lirePaquet(reseau.bin), index = corniche.json ; aucun accès réseau, ni THREE, ni DOM
r.poser('c_r', paquetS, paquetB) ; r.retirer('c_r') ; r.pose('c_r') → bool          relief fin et obstacles d’un secteur
r.repli = function (x, z) {…}                     altitude quand le secteur manque (la voiture-jeu y met celle du socle)
r.place = { x, z, long } | null                   avant r.poser : la place d’une mission ; autour d’elle, les murs sont gardés même loin des rues

r.lire(t, u, s) → s        point de l’axe à u mètres du début du tronçon t (interpolation lisse, dérivée continue) :
     s = { x, y, z, tx, ty, tz (tangente unitaire dans le sens du tronçon), cap (deg), courbure (1/m, > 0 = tourne à droite), pente, devers,
           lg, ld, ag, ad (m), bg, bd, hg, hd, dr, t, u }
r.proche(x, z, y, s, k) → s | null       même objet + d (m, > 0 à droite), dist ; cherche à 40 m ; `y` départage les niveaux (le plus haut sous y + 1,5 m)
r.sol(x, z, y, s, k) → s                 le sol sous une roue :
     s = { y, nx, ny, nz, type, adherence (sec, 0..1,1), roulement (frottement), grain (m, relief fin du revêtement), t, u, d, noeud, tunnel, pont }
     type : 'chaussee' | 'marquage' | 'paves' | 'trottoir' | 'accotement' | 'terre' | 'herbe' | 'gravier' | 'sable' | 'roche' | 'beton' | 'eau'
r.contacts(x, z, y, rayon, liste) → n    segments d’obstacles proches, écrits dans liste[0..n−1] : { ax, az, bx, bz, bas, haut, nx, nz (vers la route), type, mou 0..1, leger (kg, 0 = ne cède pas), objet (« c_r:i »), sorte (numéro ot) }
     bords de route, façades, objets solides ; tout bord 3 à 11 arrête une voiture jusqu’à 3 m de haut : on ne tombe pas dans le vide
r.troncon(t) → { t, long, nb, na, nz, classe, vd, vi, limite (km/h), rue, numero, tunnel, revetement, marquage }
r.voie(t, sens, rang[, u]) → { d, largeur }     centre de la voie, d compté dans le sens du tronçon ; sens ±1 ; rang 0 = la plus à droite ; u = à cet endroit
r.sorties(noeud, code) → [{ code, angle (deg, > 0 = à droite), rue, classe }]          triées de gauche à droite, objets réutilisés
r.itineraire(id[, uDebut, uFin, sens]) → P ;  r.chemin({t,u}|lieu, {t,u}|lieu, {classes, eviter, par:[lieux]}) → P | null       sens uniques respectés, jamais de demi-tour ; par : lieux à traverser dans l’ordre (boucle de la mission 25)
P = { long, codes, lire(q, s), proche(x, z, y, s, k) → s + {q, d}, limite(q) → m/s,
      conseil(q, adherence, confort[, volant]) → m/s      vitesse de passage : min sur les 200 m devant de √(v² admis au virage + 2·3,5·distance) ; volant (« Assisté ») : deux virages qui s’opposent à moins de 4 m, on laisse le temps de retourner le volant (v² ≤ 4 / somme des courbures)
      annonce(q) → { distance, genre:'gauche'|'droite'|'epingle-g'|'epingle-d'|'giratoire'|'tunnel'|'tout-droit'|'arrivee', sortie, rue } }
r.lieu(id) → { …, t, u, q? } ; r.secteurs(x, z, rayon, liste) → n     clés « c_r » à avoir en mémoire
r.stats() → { points, troncons, secteurs, octets }
     — ajouts livrés avec J1 —
r.brut = { debut, pas, x, y, z, tx, tz, pente, courbure, suite }     tableaux décodés par point (suite : par bout, 2t ou 2t + 1 → bout qui le prolonge, ou −1), pour dessiner
r.carrefour(n) → { x, y, z, genre, sommets:[x,y,z…], bords, contours:[[…]], triangles:[…] } ; r.noeud(n) → { x, y, z, genre, codes au départ }
r.terrain(x, z) → altitude du sol naturel ; r.permis(code) ; r.fin(code) → nœud d’arrivée ; r.nouveau() → objet « s » vide ; r.parcours(codes[, uDebut, uFin]) → P
P.voie(q, rang) → { d, largeur, biais (dd/dq), courbure (celle de la voie, pas de l’axe : elle contourne les rétrécissements et ouvre les virages de carrefour) }   P.evenements (toutes les annonces)   s.sens = ±1 : sens de marche par rapport au tronçon ; s.noeud ≥ 0 dans un carrefour
GG.sim.route.trottoir(bord, dr), .BORDS (noms), .HAUTEURS, .SOLS
     — ajouts du contrôle commun (routes + conduite) —
r.murs = { ox, oz, gx, gz, dx, dz, nx, nz }      le pied des murs tel qu’on le heurte : par point de tronçon (gauche gx, gz ; droite dx, dz ; relatifs à ox, oz) et par sommet de contour de carrefour (nx, nz, repère du jeu)
r.evases, r.raccords, r.pointes, r.croises, r.otes      combien de bouts évasés, de murs raccordés, de pointes émoussées, de murs croisés coupés, de murs ôtés d’une chaussée (contrôle)
r.renverser(id) ; r.relever([id]) ; r.renverse(id) → bool      objets légers couchés : ils ne sont plus des obstacles jusqu’à r.relever()
```
- **Dessiner les murs là où ils sont heurtés** : J4 lit `r.murs` (et `r.brut`), pas `lg + ag` tout seul. À la création, le lecteur écarte de la chaussée les bouts libres des glissières, murets et parapets, raccorde les murs d’une route à la suivante et aux carrefours, et émousse les pointes entre deux rues ; les bords `ag`, `ad`, `bg`, `bd` du paquet sont retouchés sur place.
- **Sol de raccord, à dessiner comme on le roule** (J4) : le long d’un tronçon, plat jusqu’au bout de l’accotement, puis 1,2 m pour rejoindre `r.terrain` ; au bord du bitume d’un carrefour, plat sur 0,9 m (jusqu’au pied du mur), puis 1,2 m. `r.sol` fait foi.
- **Pentes fortes à connaître** : souterrain de Fontvieille, fin de `basse` et début de `monaco` : 134 m à 14 % (pointe à 20 %) ; rue François Blanc (`d53`) 20 % sur 38 m ; `m46`, `boron`, avenue François Ferry : 17 à 18 %. Le tracé est le vrai ; en tunnel, les altitudes entre les deux bouts sont interpolées, pas relevées.
- **Objets légers** : panneau 22 kg, banc 55, poubelle 25, borne 14, plot 3, horodateur 40, boîte 35, table 18, scooter 110, chaise 6. La voiture les couche et passe (événement `renverse` du §5.2) ; lampadaire, feu, abribus, portail, barrière, jardinière, fontaine, armoire, bitte et voiture garée arrêtent. `id` = secteur, deux-points, rang de l’objet dans `ox`, `ot`… de `b/<secteur>.bin`.
- **Petits giratoires** : un îlot de 2,6 m de rayon ou moins est un dôme franchissable (il secoue, il n’arrête pas) ; `r.sol` en rend la hauteur.
- `k` = petite mémoire de l’appelant (`{}` au départ, une par roue ou par voiture) : la recherche repart du dernier point trouvé. Coût visé : `sol` ≤ 1,5 µs avec mémoire, 6 µs sans.
- **Un parcours peut passer deux fois au même endroit** (`ferrat`, boucles) : `P.proche` garde le bon passage tant que `k` est conservé. Après une remise sur la route, donner `k = { vers: q }`, jamais `{}` — sinon le guide emmène la voiture dans l’autre sens (défaut trouvé et corrigé).
- Aucune allocation : `s` et `liste` appartiennent à l’appelant ; `s` omis → objet interne réutilisé.
- `r.itineraire(id, uDebut, uFin, −1)` : les abscisses se comptent toujours sur l’aller ; le retour part donc de `uFin` et finit à `uDebut` (l’ordre des deux nombres est sans importance).
- Dans un carrefour, `P` suit une courbe de liaison à la mesure d’une voiture (rayon de 4,4 m au moins, loin des murs) : c’est le seul endroit où son axe n’est pas celui d’un tronçon. Le guide, le trafic et les flèches suivent `P.voie(q, 0)`, jamais l’axe.
- Bords : hors chaussée, `y` passe en 0,12 m de haut sur un trottoir (bordure biseautée sur 8 cm, franchissable) ; les pentes s’enchaînent sans marche.
- Le lecteur interpole ; il ne corrige pas : une donnée fausse se répare dans D2.
- **Jeu d’essai commun** : `tests/outils/corniche-essai.js` → `{ reseau, index, secteurs }`, un petit réseau fabriqué dans ce même format (ligne droite de 1 km, courbe de 60 m, épingle de 9 m à 12 %, tunnel de 200 m, pont croisant une
  route dessous, carrefour en T, giratoire, montée de 15 %). **C’est la première chose que livre la pièce J1** : toutes les autres s’en servent sans attendre les vraies données.

---

## 3. La route vue du volant

### 3.1 Vivre avec le socle sans le modifier

**Livré : `GG.sim.paysage.retailler(donnees, { relief32, index, route, secteurs })` → une copie des données du décor** (l’original n’est jamais modifié sur place ; `secteurs` = `{ 'c_r': paquet de b/ }`), à donner à `GG.sim.monde.creer({…, sansDecor: true})` :
1. `relief.y` : les nœuds de `relief32.bin` recopiés à leur place (le terrain du socle passe **sous** le nôtre) ; ceux qui traverseraient un tunnel sont enfoncés du strict nécessaire ;
   à plus de 80 m des routes, ils remontent près de leur vraie hauteur (sinon, vues de loin, les maisons des pentes flottaient de 20 à 40 m) ;
2. `batiments` : sans les boîtes dont le centre tombe dans un contour de `b/` ni ceux à moins de 40 m d’une route, ni ceux qui flotteraient au bord d’une falaise une fois le relief simplifié (le reste des sections est recopié tel quel, `nb` recompté) ;
3. `routes` : sans les tronçons à moins de 30 m du réseau (leurs lampadaires et leur trafic feraient double emploi) ; `vegetation` : cellules à zéro dans la bande de 40 m ;
4. `chaussees` : la fonction par laquelle le décor commun, qui sème ses arbres au hasard, laisse nos chaussées libres (au-dessus d’un tunnel, la colline garde ses pins).

Puis `m.hauteur = p.hauteur` (relief fin là où il est posé, socle ailleurs : les objets du décor l’appellent à chaque fois, ils se posent donc juste) ; enfin
`GG.sim.decor.creer({ monde: m, donnees: retaillees, renderer, scene, qualite: k.decor, sans: 'aeroports,circulation' })` et `m.decor = d`, avec `var k = GG.sim.paysage.qualitesSocle(qualite)` et `qualite: k.monde` pour `GG.sim.monde.creer` :
75 000 à 140 000 triangles de moins par image, sans différence visible de la route ; l’avion garde ses propres réglages. Ces accroches existent déjà (`sansDecor`, `sans`).
Au retour au menu : `detruire()` partout, et `GG.sim.charge.oublier()` si l’on change de jeu.

### 3.2 `GG.sim.paysage` (js/sim/voiture-paysage.js) — sol fin, chaussée, bords, tunnels

```
GG.sim.matieres.creer({ THREE, renderer, monde, image(chemin) → Promise, mat?, images?, qualite }) → Promise<mx>      js/sim/voiture-matieres.js, chargé AVANT voiture-paysage.js
mx.nuanceur({ sommets, fragments, uniformes, defines }) → ShaderMaterial complet ; mx.habiller(materiau, options)      matériau Three d’un autre lot : ombres, brume, PLUS phares et lampes de tunnel
mx.phares([…]) ; mx.meteo({…}) ; mx.octets() ; mx.detruire() ; mx.couches, .cotes, .teintes, .glsl, .uniformes      la rue et les voitures reprennent les mêmes matières, dans deux textures seulement

GG.sim.paysage.creer({ THREE, renderer, scene, monde, route:r, matieres?, image(chemin) → Promise, qualite }) → Promise<p>      sans `matieres`, p crée les siennes (p.matieres)
p.poser('c_r', paquetS, paquetB) ; p.retirer('c_r')      toujours APRÈS r.poser : p lit le relief, les îlots et les lampadaires
p.maj(dt, camera, sujet, vitesse)      après m.maj ; p.preparer(x, z, y) → Promise (tout est net autour : rideau de chargement)
p.meteo({ pluie 0..1, mouille 0..1, flaques 0..1 }) ; p.phares([{x,y,z, dx,dy,dz, force, codes:bool}])   2 au plus, calculés dans nos nuanceurs
p.brouillard({ visibilite (m), dessus (altitude), epaisseur } | null)      nappe de la Grande Corniche : on en sort en descendant ; le socle seul ne descend pas sous 500 m de visibilité
p.tunnel(x, y, z) → 0..1 ; p.exposition(dt) → facteur d’œil (0,8 à 2,4), à MULTIPLIER à renderer.toneMappingExposure APRÈS m.maj
p.trace(x, y, z, dx, dz, largeur, force)      un bout de gomme par roue et par image, dx, dz = chemin parcouru ; les bouts qui se suivent se raccordent ; p.effacerTraces()
p.aire({ x, z, y, cap, long, large, sol:'enrobe'|'beton', places, hauteur? })      AVANT p.preparer : un vrai parking drapé sur le terrain (places peintes, bord ensablé, plus une herbe) ; sert au créneau
p.fermeture([{t, u}…] | null)   barrières d’une route fermée, 24 au plus ; p.hauteur(x, z) ; p.voir(camera, sujet) ; p.passages (passages piétons { t, u })
p.stats() → { appels, triangles, route, sol, touffes, ombre, tuiles, octets, octetsMatieres… } ; p.detruire()
GG.sim.paysage.mailleur, .relever, .passages, .bouches, .ouvrages, .routesParTuile      le calcul pur, essayé dans Node (tests/test_voiture_paysage.js)
```
**Comment c’est fait (écart avec le projet ci-dessous).** Le sol n’est pas triangulé à l’avance : la maille de 2 m reste dans des textures de hauteur, et la carte graphique y choisit elle-même ses niveaux de détail (carreaux de 32 à 512 m, passage continu, donc sans saut).
Routes, murs, talus, voûtes : une seule réserve de sommets, bâtie par morceaux de 32 m près de la voiture et de 128 m au loin, dessinée en **un appel par matière**. Les murs sont dressés au pied même de `r.murs`. Les petits îlots de giratoire (2,6 m et moins) sont dessinés ici ; les plus grands reviennent à la rue.
**Souterrains** : là où deux galeries se rejoignent, la paroi s’ouvre (bord 0), et un carrefour entièrement couvert (`GG.sim.paysage.souterrains(r)`) reçoit ses parois et sa dalle : le giratoire enterré de Fontvieille se traverse sans voir le ciel.
**Mesuré** : 5 à 7 appels de dessin ; route et bords de 7 000 à 40 000 triangles (au-delà, les détails se simplifient d’eux-mêmes un peu plus tôt) ; sol 44 000 à 58 000 ; touffes 12 000 à 15 400 ; ombres 400 à 6 300.
JavaScript de `p.maj` en roulant à 50 km/h dans Monaco, machine d’essai très chargée : 0,66 ms en moyenne, 7,8 ms au 99e centile, 22 ms au pire ; à 90 km/h sur la Moyenne Corniche, au rythme réel : 0,27 ms, 4,2 ms et 20,6 ms ; aucun trou à moins de 150 m. **Pas encore mesuré sur un iPhone.**
**Rien d’autre ne se découpe tout seul** : le lot « rue » doit sauter les arbres et les bâtiments dont le pied tombe au-dessus ou devant un tunnel (`p.tunnel`, `r.brut`, bit tunnel).

**Sol fin (premier projet, remplacé).** Triangulation adaptative (moitiés de triangles rectangles, grille 257²) faite au chargement d’une tuile, par tranches de 3 ms. Seuil d’erreur 0,35 m au bord de la route, relâché jusqu’à 2,9 m au-delà de 100 m (relief lissé σ = 3 m au-delà de 15 m) :
**10 400 triangles par tuile en moyenne, 25 700 au pire** ; tuile lointaine (> 500 m), seuil 3 m : 800 **[mesuré]**. Un seuil uniforme de 0,3 m en coûterait 72 000 : à ne pas faire. Jupes de 6 m entre tuiles. Les triangles entièrement sous l’eau sont retirés
(la mer du socle se voit).
**Matière du sol.** La photo donne la teinte (fréquences basses) ; le grain vient de quatre matières CC0 mêlées selon la pente, la nature `m` et la distance : au-delà de 60 m, photo pure ; à 3 m de la voiture, matière pure teintée par la photo.
Falaises : projection sur trois axes. Petite végétation : touffes en instances, de 2 à 35 m, denses au bord de la route, couchées par le passage des voitures.
**Chaussée.** Ruban de 3 à 7 points de large suivant dévers et bombement ; pas de 2 m à moins de 300 m, 6 m au-delà, 16 m au-delà de 900 m. Dans le nuanceur : enrobé (couleur, relief, rugosité), raccords et rustines, bandes de roulement plus lisses et plus
sombres, bord gravillonné, taches près des arrêts, plaques d’égout. Une variation à grande échelle (40 à 90 m) empêche tout motif répété.
**Marquages**, calculés dans le nuanceur à partir de `(u, d)`, avec anticrénelage exact (fonction `bande` du décor) : axe 3 m peints, 10 m vides (1,33 m vides à l’approche d’une ligne continue) ; ligne continue ; rive 3 m / 3,5 m hors agglomération ; largeur 12 cm (axe) et 18 cm (rive) ;
passages piétons à bandes de 50 cm ; flèches de rabattement, stop, cédez-le-passage, zones 30. Peinture usée par endroits, et plus claire sous les phares.
**Bords.** Bibliothèque de profils extrudés le long de `lg + ag` : bordure de granit et caniveau, muret de pierre sèche (dessus irrégulier), parapet maçonné à couvertine, glissière métallique (lisse ondulée, supports tous les 4 m, embouts), garde-corps, mur de
soutènement avec barbacanes et coulures, rocher (bande déplacée par un bruit, 3 matières), clôtures et haies, chaîne de quai. À chaque bord côté vide : la jupe descend jusqu’au sol naturel (`hg`, `hd`).
**Tunnels.** Profil en voûte ou en cadre, béton noirci, trottoirs techniques, chemins de câbles, portails en pierre. Lampes tous les 10 m : la lumière est une fonction périodique de `u` calculée dans les nuanceurs (route, parois, voitures), donc gratuite. L’œil met
0,8 s à s’habituer, et la sortie éblouit un instant.
**Ponts.** Tablier, corniche, piles jusqu’au sol ; le viaduc d’Èze est modelé à part.

### 3.3 `GG.sim.rue` (js/sim/voiture-rue.js) — bâtiments, végétation, mobilier

```
GG.sim.rue.completer('c_r', paquetB, r, aire)      À APPELER AVANT r.poser, p.poser et b.poser, avec le MÊME paquet : y ajoute les lampadaires qui manquent aux rues (1 104 en tout), range les panneaux, scooters et tables qui mordent sur la chaussée ou dans un mur,
                                                    efface la maison qui mord sur l’aire de béton d’une mission (aire : { x, z, cap, long, large } ou null) ; deux fois ne change rien
GG.sim.rue.creer({ THREE, renderer, scene, monde, route:r, matieres:mx, image(chemin) → Promise, mat (mat.json lu), qualite, autosAilleurs? }) → Promise<b>
b.poser('c_r', paquetB) ; b.retirer('c_r')      après p.poser (il faut le relief)
b.maj(dt, camera, sujet)      après m.maj et p.maj ; b.voir(camera, sujet) seul après un saut de caméra ; b.preparer(x, z) → Promise (rideau de chargement, avec p.preparer)
b.objet({ type, x, z, y?, cap (degrés : là où regarde le devant), variante, etat, nom, large, long, haut }) → { x, z, pose({…}), renverser(vx, vz), retirer() }
b.mission(g.objets)      à chaque image, le tableau des missions tel quel ; [] ou null à la fin : tout s’enlève
b.renverser('c_r:rang', vx, vz) ; b.relever()      sur l’événement `renverse` de la conduite, en plus de r.renverser(id) ; au redémarrage, en plus de r.relever()
b.feuEn = c.feuEn      à brancher sur la circulation ; sans elle, un cycle de secours de 40 s. b.feuDe = c.feu ; b.feu(noeud)
b.autosAilleurs = true      si la circulation dessine elle-même les voitures garées ; b.garees(x, z, rayon, liste) → [{x, y, z, cap, variante}]
b.libre = { x, z, cap, long, large } | null      AVANT b.preparer : l’aire d’une mission (parking, quai), où aucun arbre ne pousse
b.train({ s?, sens?, vit? }) ; b.etatTrain() → { actif, x, y, z, vit… } (pour le son) ; b.voie.lire(abscisse, o)
b.heure(h), b.meteo(o)      ne font rien : tout se lit dans le socle ; b.stats() ; b.detruire()
GG.sim.rue.SORTES, .MISSIONS (genres d’objets) ; GG.sim.rue.calcul      le calcul pur, essayé dans Node (tests/test_voiture_rue.js)
```
**Maisons.** Vrais contours extrudés ; pied descendu jusqu’au sol fin ; toits de tuiles à débord et génoise, noues dans les plans en L, toits plats à acrotère, cheminées, édicules. `programme` range chaque façade en travées et en étages selon le quartier (vieille maison, villa, immeuble, tour, chapelle, garage) ;
murs, fenêtres et enduits sont dessinés par le nuanceur ; à moins de 70 m s’y ajoutent en vrai relief volets, appuis, stores, enseignes inventées, descentes d’eau, climatiseurs, et les balcons à moins de 140 m. Au-delà de 330 m (620 m pour les hautes) : une boîte de 10 triangles, même façade. La nuit, une partie des pièces s’allume, chacune à son heure, avec rideaux et meubles.
Une maison qui mord dans un tunnel est poussée de quatre mètres au plus ; bâtie dessus, son plancher monte ; devant une bouche, elle n’est pas dessinée.
**Arbres.** Onze essences, seize modèles bâtis au chargement (pas d’atlas de Blender, écart avec le projet) : à moins de 44 m, tronc, branches et rameaux en volume ; plus loin, silhouettes photographiées par la carte graphique au chargement, sous 8 angles, avec leurs normales. Le vent les remue.
**Mobilier.** 22 sortes d’objets, 13 objets de mission (l’arrêt d’une livraison est un panneau de bois entre deux pots de fleurs, vert une fois servi) ; halos des lampes ; les 16 lampes les plus proches éclairent façades et arbres, 28 éclairent la route (p). **Voie ferrée** : 11,7 km recalés sur le sol à 2 m, ballast, caténaires, et un train de temps en temps ; rien ne pousse entre les rails (le paysage lit le tracé dans `GG.sim.rue`, à charger avant `p.poser`).
**Un seul tampon** de sommets pour tout ce qui est proche, bâti petit à petit (2 ms par image) : 3 à 5 appels de dessin, ombres comprises dans deux de plus.

### 3.4 Direction artistique

Référence : une fin d’après-midi de septembre sur la Moyenne Corniche. Contraste franc, blancs jamais brûlés, asphalte jamais noir ni bleu, mer profonde. La vitesse se lit au sol (gravillons, bandes, ombres d’arbres), pas à un flou plaqué sur l’image.

| Ambiance | Réglage | Ce qui doit frapper |
|---|---|---|
| Matin (8 h) | soleil rasant de l’est, brume légère sur la mer | longues ombres de parapet, façades roses |
| Plein jour (15 h) | ciel net, quelques cumulus | murs blancs, taches de lumière sous les platanes |
| **Crépuscule** (heure du soleil à +3°, par défaut des missions de charme) | contre-jour doré vers Nice, fenêtres qui s’allument | reflets sur le capot, mer cuivrée, phares utiles mais pas indispensables |
| Nuit | `m.nuit` = 1, lune | pinceau des phares sur les murets, chapelet de lumières de la côte, tableau de bord doux ; **jamais trop sombre** : la route reste lisible à 60 m en codes, 140 m en phares |
| Pluie | `pluie` 0,3 à 1, `mouille` monte en 40 s, redescend en 4 min | asphalte sombre et luisant, traînées de feux dans l’eau, flaques dans les creux du profil, gerbes, gouttes sur le pare-brise et balais |
| Orage | nuages bas, éclairs de `GG.sim.meteo` | une image blanche de 80 ms, tonnerre selon la distance |
| Brouillard (Grande Corniche) | visibilité 60 à 120 m au-dessus de 400 m d’altitude | on descend, on sort de la nappe, et la mer apparaît |

Affichage : verre sombre translucide, une seule couleur d’accent (`--jeu-a:#ff8a3d`, `--jeu-b:#c2361b`), vitesse en gros, prochaine manœuvre, rien au centre. Textes ≥ 14 px, touches ≥ 48 px. Petite carte tracée depuis les axes, désactivable.
**Livré (J8)** : bandeau de route en haut à gauche (flèche, distance, rue ou détail, consigne), jauges de la mission dessous, mot du personnage à sa droite (4 à 9 s, le temps de le lire), vitesse, rapport et limite à gauche des pédales, petite carte seulement en vue extérieure (au poste, l’écran de bord la porte déjà). Un nom de rue trop long s’abrège comme sur les plaques (« Av. du Mal de Lattre… ») puis passe à la ligne ; rien n’est coupé. Nuit d’averse : exposition relevée de moitié.
Caméras : **conducteur** (par défaut), capot, poursuite proche, poursuite large ; glisser au centre = regarder autour (au-delà de 12 points : un pouce posé laisse la vue droit devant) ; double toucher = regarder derrière. Champ 62° (vertical, en paysage), +7° au plus avec la vitesse. Option « Caméra calme » : horizon amorti, aucune secousse.

### 3.5 Budget par image (qualité `normale`, 60 images/s visées, 30 au pire)

| Poste | Triangles | Appels |
|---|---|---|
| Sol fin | 60 000 | 14 |
| Chaussée, bords, tunnels | 40 000 | 16 |
| Bâtiments proches | 45 000 | 10 |
| Végétation et touffes | 40 000 | 10 |
| Mobilier | 10 000 | 10 |
| Socle : terrain, mer, ciel, horizon | 35 000 | 30 |
| Décor lointain du socle | 25 000 | 25 |
| Circulation, piétons, vélos | 20 000 | 9 |
| Habitacle (ou carrosserie : 25 000 / 8) | 32 000 | 14 |
| Ombres portées | 30 000 | 22 |
| **Total** | **337 000** (≤ 350 000) | **160** (≤ 180) |

JavaScript ≤ 6 ms : physique 0,6 · circulation 0,8 · missions et HUD 0,5 · paysage et rue 1,5 · socle 2,0. Rien n’est alloué dans la boucle. `eco` : pas d’ombres portées, touffes coupées, 9 tuiles. `haute` : rétroviseur vivant, reflets de proximité, ombres 2 048².
**Mesuré pour la rue (J5, `normale`)** : 12 000 à 66 000 triangles en 3 à 5 appels, dont 7 000 à 38 000 pour les maisons proches, 3 000 à 37 000 pour les boîtes lointaines, 10 000 au plus de mobilier, 3 000 à 7 000 d’arbres ; ombres 8 000 à 19 000 (23 000 en `haute`). JavaScript de `b.maj` en roulant : 0,2 à 0,5 ms en moyenne, 4 ms au 99ᵉ centile sur la machine d’essai.
Image entière sans voiture ni circulation, réglages du socle ci-dessus : 143 000 à 342 000 triangles et 35 à 51 appels en `normale`, 96 000 à 256 000 en `eco`, 183 000 à 444 000 en `haute`. Le vieux Villefranche dépasse donc les 350 000 une fois la voiture et la circulation ajoutées.
Quand l’image ralentit : la résolution d’abord ; puis, en quatre crans au plus, touffes et portée du paysage (`p.alleger()`), portée des maisons, des objets et des arbres (`b.alleger()`), le rétroviseur vivant dès le premier ; **jamais la physique ni les commandes**. On ne remonte pas pendant la partie.

---

## 4. Les voitures

Cinq créations, silhouettes à nous. Noms provençaux ou méditerranéens ; une recherche rapide n’a trouvé aucun modèle automobile de ces noms, **mais aucune base de marques n’a été consultée**. Aucun logo ; sur la calandre et le volant, un petit « G ». Plaques « GG-001-GG ».

| id | **`pitchoun`** Pitchoun | **`farandole`** Farandole | **`girelle`** Girelle | **`nacre`** Nacre | **`bastidon`** Bastidon |
|---|---|---|---|---|---|
| Genre | petite citadine | cabriolet, dessin années 60 | coupé sportif | berline électrique | fourgonnette de livraison |
| Caractère | vive, facile, amusante | légère, survireuse, il faut l’écouter | précise, rapide, exigeante | silencieuse, lourde, bondit | haute, chargée, freine tard |
| L × l × h (m), empattement | 3,55 × 1,62 × 1,50 ; 2,42 | 3,95 × 1,55 × 1,25 ; 2,25 | 4,25 × 1,83 × 1,29 ; 2,55 | 4,55 × 1,86 × 1,46 ; 2,80 | 4,15 × 1,75 × 1,85 ; 2,70 |
| Masse avec conducteur (kg), hauteur du centre de gravité (m) | 965 ; 0,54 | 935 ; 0,47 | 1 395 ; 0,44 | 1 965 ; 0,46 | 1 405 (+ 0 à 400 de charge) ; 0,68 |
| Part du poids à l’avant | 0,62 | 0,50 | 0,42 | 0,49 | 0,58 |
| Moteur | 3 cyl. 1,0 l, 69 ch | 4 cyl. 1,3 l, 76 ch | 6 cyl. 3,0 l central, 320 ch | 2 moteurs, 350 ch, 72 kWh | 4 cyl. diesel 1,5 l, 90 ch |
| Couple (tr/min : N·m) | 800:62 1500:80 2500:91 3600:95 4800:92 5800:84 6400:68 | 800:78 1500:96 2500:106 3500:108 4500:104 5600:95 6200:78 | 1000:215 2000:265 3500:305 5200:330 6500:322 7200:312 7800:280 | 0–5000:480 7000:341 9000:265 11000:217 13000:184 15000:159 | 900:110 1500:200 1750:220 2600:216 3800:166 4400:130 4700:90 |
| Roues motrices | avant | arrière | arrière | quatre (45/55) | avant |
| Rapports ; pont | 3,73 2,05 1,32 0,97 0,76 ; 4,06 | 3,75 2,30 1,49 1,00 ; 4,10 | 3,40 2,20 1,60 1,25 1,02 0,84 ; 3,55 | unique 9,6 | 3,45 1,87 1,16 0,82 0,62 ; 4,05 |
| Rayon de roue (m), SCx (m²), adhérence sur sec | 0,286 ; 0,66 ; 0,95 | 0,313 ; 0,72 ; 0,82 | 0,340 ; 0,64 ; 1,10 | 0,338 ; 0,56 ; 1,00 | 0,308 ; 0,86 ; 0,90 |
| Aides d’origine | ABS | aucune | ABS, antipatinage, stabilité débrayable | tout, récupération au lever de pied | ABS |
| 0–100 km/h ; vitesse de pointe **[calculé]** | 13,2 s ; ≈ 165 | 11,5 s ; ≈ 165 | 5,2 s ; ≈ 285 | 5,1 s ; 200 bridée | 13,7 s ; ≈ 165 |
| 100–0 km/h (39,3 / adhérence) | 41 m | 48 m (roues bloquées : 63) | 36 m | 39 m | 44 m |
| Teintes | jaune mimosa, menthe, corail | rouge cerise, crème, bleu Riviera | bleu nuit, orange, vert | nacré, gris perle, prune | blanc, ocre, vert olive |

### 4.1 Extérieurs — `outils/voitures/exterieur.py` (fait)

La forme est une fonction de distance (caisse × pavillon, passages de roue et prises creusés, joints tracés) évaluée par un petit programme C++ (`geo.cpp`, compilé au premier lancement), tirée en maillage, allégée puis habillée par `caisse.py`, `forme.py` et `pieces.py` : Blender ne sert plus, un essai prend une à deux minutes.
`VOITURES=<dossier de travail> python3 outils/voitures/exterieur.py <id> [apercu] ecrire` ; `circulation.py ecrire` pour les six formes, le vélo et la personne.
`data/corniche/voitures/<id>.bin` (GGP1 : `pos` i16, `nor` octaèdre i16, `uv` u16, `mat` u8, `ao` u8, `pie` u8, `idx` u16 ; seule une moitié est stockée, le jeu la retourne) + `<id>-peau.webp` (1 024² : relief des joints, occlusion, poussière et projections). Environ 0,20 Mo par voiture.
Pièces mobiles : quatre roues (moyeu et étrier à part), volant, deux essuie-glaces. Méta : `roues`, `feux`, `volant`, `essuies`, `boite`. **Les dimensions de `GG.sim.conduite.VOITURES` font foi** (longueur, largeur, hauteur, voies, empattement, pneu).
Trois niveaux : ≤ 25 000 triangles (la sienne), ≤ 6 000 (dès 30 m, et pour l’ombre portée), ≤ 1 200 (dès 90 m). Matières, toutes dans un seul nuanceur : peinture en deux couches (fond, nacre rasante, paillettes, vernis), second ton, verre teinté, chrome, plastique grainé, pneu, jante à rayons, optiques creuses à projecteur, sellerie, conducteur.
Une teinte se choisit au jeu (trois par voiture), elle n’est pas cuite.
Circulation : 6 formes anonymes (petite, compacte, break, camionnette, vieille, bus) de 942 à 1 068 triangles, un vélo (940) et une personne (678) : `circulation.bin` + `circulation-peau.webp`, 0,10 Mo.

### 4.2 Intérieurs — chaîne `outils/cockpits/commun.py` (JEUX-3D §11.9) (fait ; test : `tests/test_voiture_habitacles.js`)

Un poste par voiture : `outils/voitures/interieur_<id>.py` → `data/corniche/voitures/<id>-poste.bin` et ses six cartes (couleur, matière, jour, nuit, étiquettes, reflets) ; `grain.webp` est commun aux cinq. Plafonds : 1,05 Mo, 32 000 triangles, 14 appels.
Pièces partagées : `habitacle.py` (volant, coussin, commodos, sièges, contre-portes, montants, rétroviseur, objets), `coque.py` (lit la carrosserie `<id>.bin` : pare-brise, montants, glaces de porte et essuie-glaces du poste sont **relevés sur elle**, donc alignés). Étapes : `apercu` (géométrie), `cuire jour nuit sonde`, `paquet`.
Toute retouche de forme ou de matière demande de recuire (deux à trois minutes par voiture) ; un réglage de `meta` seul, `paquet`.
- `pitchoun` : planche claire, un gros compteur rond et un écran de 7 pouces ; `farandole` : tôle peinte, noyer, volant fin à trois branches, cinq cadrans à aiguille, capote ouverte ; `girelle` : cuir corail et maille technique, compte-tours central, palettes ;
  `nacre` : planche en vague, deux grands écrans, frêne clair ; `bastidon` : plastique solide, deux cadrans, porte-gobelet, « Tournée du jour », cloison et colis derrière.
- Conduite à gauche. Champ 62° ; œil et tangage par voiture dans `FICHES[id].oeil` (tangage de −0,4° à −7°), **égaux à `OEIL` et `K['tangage']` du script** : le test le vérifie, un écart décale la planche de la carrosserie. Paysage : 60 % (pitchoun, girelle), 61 % (nacre), 64 % (bastidon), 65 % (farandole) de l’image, carrosserie et rétroviseurs déduits ; la route se lit dès 6,5 m environ au-dessus du volant.
- **Clés des pièces mobiles** (posées par `a.maj` avec `c.regler(cle, v)`, `v` de 0 à 1) : `volant` (0,5 = droit ; 0 à 1 = −450° à +450°), `compteur`, `compte-tours`, `carburant`, `temperature`, `huile`, `levier.x` et `levier.y` (la grille, à la place de `levier`), `frein-main`, `pedale.gaz`, `pedale.frein`, `pedale.embrayage`,
  `clignotant.g` et `clignotant.d` (voyants verts), `commodo.g` (la tige), `essuie-glace`, `phares`, `palette.g`, `palette.d`. Volant et pédales suivent dans l’image même, sans amorti. Une voiture n’a que les pièces qu’elle montre. Écrans `combine` et `central` : `GG.sim.voitures.ecrans(id)`.
- **`meta` propre aux voitures** : `gain` et `soleil` (exposition du poste), `oeil.place` (l’œil dans le repère de la voiture), `verre` (`pare` : pare-brise courbe ; `balais`, `course` : secteurs essuyés, un par balai ; `ouvert` : sans toit), `miroir` (`m`, `l`, `h`, `r` : la glace du milieu ; `lunette`, `cotes`, `tetes`, `ouvert` : ce que voit le reflet calculé ; `portes` : glaces des rétroviseurs extérieurs).
- **Rétroviseurs** : un seul maillage pour les trois glaces. `a.miroir(texture)` y met l’image vraie de `retro(…)` (qualité `haute`) ; `a.miroir(null)`, un reflet calculé : route, murs et ciel de l’endroit, lunette, montants et appuie-tête.
- **Vu du dedans**, la carrosserie cache son propre habitacle, ses vitres, ses glaces de rétroviseur et, par les boîtes `FICHES[id].efface`, ce qui passerait devant la planche ; capot, ailes, essuie-glaces et coques de rétroviseur restent les siens. Le poste y ajoute ses vitres : pluie, balayage, traces en contre-jour, reflet de la planche.
- Nuit : rhéostat, cadrans et écrans allumés, plafonnier ; en tunnel, chaque lampe qui passe éclaire l’habitacle (`ctx.tunnel` et les lampes de `matieres`).
- **Départ au crépuscule** : la carte d’ombre du poste est rendue une première fois même si aucun rayon n’entre ; sinon WebGL refuse de dessiner tout le poste (défaut d’origine de `cockpit.js`, il touche aussi les avions).
- **Mesuré** (décembre 2026) : 0,54 à 0,60 Mo par voiture (le `grain` commun de 140 ko compris), 20 300 à 23 100 triangles, 8 appels de dessin (poste, glaces et carrosserie vue du dedans), 14 dans le banc d’essai entier (sol, ciel et ombres compris), 12 en `eco` ; 22 à 24,5 Mo de textures en mémoire graphique, auxquels s’ajoute la carrosserie (6 à 7 Mo), qui reste affichée pour le capot : la ligne « voiture » du § 2.8 est dépassée d’environ 5 Mo vue du dedans. `a.maj` : moins de 0,01 ms de processeur, hors dessin des écrans. Dossier `voitures/` entier : 3,3 Mo.

### 4.3 `GG.sim.voitures` (js/sim/voiture-modeles.js) (fait ; test : `tests/test_voiture_modeles.js`)

```
GG.sim.voitures.creer(id, { THREE, monde, renderer, lire(fichier, 'bin'|'image'), qualite, teinte, poste:bool, matieres }) → Promise<a>      matieres : GG.sim.matieres, pour la lumière des tunnels
a.groupe (à ajouter à la scène ; origine : milieu des essieux, au sol ; nez vers −z) ; a.poste (objet de GG.sim.cockpit, ou null si l’habitacle manque) ; a.oeil {x,y,z,fov,tangage} ; a.cameras {capot {x,y,z,fov,tangage}, poursuite et large {distance, hauteur, vise, fov}}
a.maj(v, dt, { nuit, pluie, camera, tunnel, route:{ hg, hd, dg, dd, ng, nd (natures des bords : 2 des maisons, 1 un mur ou une place, 0 la terre, −1 le vide), nu (loin des routes : un sol sans marques) }, bati (0 à 1 : murs clairs ou verdure), croises, autos (la circulation : cinq véhicules de derrière au plus dans les glaces du poste), carte:{ points:[x, z…], n, distance, sens, texte, metres (hauteur montrée ; 420 sans elle) } })      v : état du § 5 ; ctx réutilisé d’une image à l’autre ; tout est facultatif sauf camera
a.lumieres [2] { x, y, z, dx, dy, dz, force, codes } : à donner tels quels à mx.phares(a.lumieres) ; a.feux({ phares:0|1|2, stop, recul, g, d, detresse }) ; a.feux(null) : feux déduits de v
a.teinte(n) ; a.teintes [{ nom }] ; a.collant(couches | null) (l’autocollant gagné, table DESSINS de js/games/voiture.js, peint dans la laque : portières avant et, en petit, à l’arrière) ; a.miroir(texture | null) ; a.vue('dedans'|'dehors') ; a.niveau(0|1|2|'auto') ; a.salir(0..1) ; a.poser(x, y, z, cap) puis a.maj(null, dt, …) (garage) ; a.mesures() → { triangles, appels, octets } ; a.detruire()
GG.sim.voitures.circulation({ THREE, monde, lire, qualite, matieres }) → Promise<c> ; c.groupe ; c.maj(trafic, camera, dt, { nuit, pluie, lumieres:a.lumieres, retro (vrai quand l’image vraie du rétroviseur sert : ce qui roule derrière est dessiné aussi) }) ; c.croises (à rendre à a.maj) ; c.mesures() ; c.detruire()
GG.sim.voitures.retro({ renderer, scene, qualite, cacher:[objets], portee:260 }) → { texture, actif, rendre(camera, v, a.groupe, force) → bool, detruire() }      256 × 96, une image sur trois, `haute` seulement ; l’appelant garde ses phares suiveurs ailleurs
GG.sim.voitures.ecrans(id) → { combine, central } ; GG.sim.voitures.FICHES[id].cadrans { vitesse, tours, rapports } : la pleine échelle des aiguilles (`compteur`, `compte-tours` et `levier` vont de 0 à 1 sur elle), à graver telle quelle dans l’habitacle
```
**Dessin.** Une voiture : 4 appels (opaque, vitres, tache de contact, éclats). La circulation : un appel par forme présente, un pour les vélos, un pour les gens, un pour les ombres de contact et les halos : 9 au plus ; la portée (420 m voitures, 250 m vélos, 150 m piétons) se resserre seule, en fondu, pour rester sous 20 000 triangles
(12 000 en `eco`). Une voiture qui engloberait la caméra s’efface. La circulation ne projette pas d’ombre : une tache de contact la pose au sol. Les gens : un seul maillage plié dans le nuanceur, neuf poses, toutes paisibles (§ 6.2).
**Reflets.** Le nuanceur de peinture lit le ciel du monde (`mCielLut`) et y ajoute le proche : horizon local par côté (hauteur du mur ou du rocher, `hg`/`hd`, à la distance `dg`/`dd`), chaussée, mer, lampes de tunnel et phares croisés, qui défilent avec la route. Le petit cube de 96 px prévu en `haute` n’est pas fait : six
rendus de scène en plus pour un gain que l’horizon local donne déjà presque. `creer` ramène aussi le biais de la carte d’ombres à −0,00008 : à −0,0004 (réglage de l’avion), l’ombre se décollait des roues de plus d’un mètre.


---

## 5. La conduite

### 5.1 Le pilotage

- **Volant = le téléphone.** `GG.sim.inclinaison.creer({ type:'voiture' })`, champ `direction` (course 38° assisté, 45° réaliste, douce au centre). L’image tourne à l’inverse du téléphone, de 55 % de son inclinaison et 24° au plus : l’horizon reste presque droit sans que le poste semble décroché. Le tangage ne sert à rien : on peut se tenir comme on veut. Autorisation demandée par la touche « Démarrer » (geste iOS) ; refus → volant tactile
  aussitôt. « Centrer » toujours visible ; recentrage automatique au départ et quand on recommence (`inclinaison.reprendre()`). Après une pause ou une remise sur la route, la main tient peut-être déjà un virage : le « tout droit » d’avant est gardé, sauf si le téléphone en est à plus de 35° (`inclinaison.garder(35)`), et si l’on roulait, un décompte 3-2-1 d’une seconde et demie laisse le temps de se remettre en main. Une image longue de moins de 2,5 s, pendant un chargement, ne recentre pas : en virage, elle aurait pris le braquage pour « tout droit ».
- **Pouce droit** : accélérateur, bande verticale de 84 × 150 px dans le coin bas droit ; appuyer = tout de suite 60 %, glisser vers le haut = plein gaz, vers le bas = filet. **Pouce gauche** : frein, même geste. Au-dessus du frein : **frein à main** ; au-dessus de l’accélérateur en boîte manuelle : palettes **+** et **−**.
- **Livré** : la pédale prend sa valeur sous le doigt dès l’appui (S4) ; au clavier et à la manette, avancer ne coupe plus le volant incliné. La prise en main (trois cônes à toucher) est une vraie scène du jeu, dans `voiture-jeu.js` (`creerEssai`), avec la voiture et la vue de la mission : S5 n’a pas servi.
- À l’arrêt, **relâcher le frein puis le reprendre 0,5 s** → marche arrière (le frein recule, l’accélérateur freine) ; un bip et la caméra arrière le confirment. Garder le frein à un feu ne recule jamais.
- **Accélération automatique** (« Je ne fais que tourner », proposée d’emblée au profil enfant) : la voiture tient toute seule la vitesse conseillée, ralentit aux virages et derrière les autres, s’arrête au but. Le frein reste disponible. Dans les missions, elle fait aussi ce que les pédales auraient fait : tenir la distance (`suivre`), la moyenne (`chrono`), ralentir devant une vue (`voir`), laisser filer quand on compte l’essence ou l’énergie (`eco` ; 12 % d’essence en plus dans « Le voyant est allumé »).
- Autres : volant tactile (glisser à gauche), clavier (flèches ou ZQSD, Espace frein à main, A/E rapports, C vue, Échap), manette. Main gauche : tout s’inverse. Vibrations légères : bordure, ABS, changement de rapport.
- **Prise en main** : au premier lancement, écran « Prenez le volant » (trois cônes à toucher en inclinant, 15 s), puis la mission 1 où il suffit de suivre la route.

### 5.2 `GG.sim.conduite` (js/sim/voiture-conduite.js) — pur calcul, testable dans Node

```
GG.sim.conduite.VOITURES[id] = { nom, masse, inertie:[Ix,Iy,Iz], empattement, voies:[av,ar], cg:{h, avant 0..1}, pneu:{rayon, mu, alpha0 (deg), kappa0}, suspension:{f:[av,ar] (Hz), zeta, debattement, antiroulis:[av,ar]},
     moteur:{couple:[[tr/min, N·m]…], ralenti, maxi, inertie, frein (N·m)}, boite:{rapports, arriere, pont, duree (s)}, motrices:'av'|'ar'|'4', repartition, differentiel 0..1, frein:{couple, avant 0..1, main}, scx, portance,
     braquage (deg), demultiplication, abs, asr, esp, recuperation (kW), reservoir (l ou kWh), conso, gabarit:{l, L, h, porteAv, porteAr} }

var v = GG.sim.conduite.creer(id, { x, y, z, cap, vitesse (m/s), rapport, moteur:true, charge (kg), carburant 0..1, graine })
GG.sim.conduite.pas(v, ordres, milieu, dt)              sous-pas fixes de 1/240 s, accumulateur interne ; dt réel de 0 à 0,1 s
GG.sim.conduite.aider(v, joueur, milieu, reglages, sortie) → ordres        transforme les ordres du joueur ; à appeler UNE fois par image, avant pas()
GG.sim.conduite.replacer(v, { x, y, z, cap, q })        remet la voiture droite, à l’arrêt, sans à-coup ; q = abscisse sur le parcours (à toujours donner)

joueur, ordres = { direction −1..1 (+ = droite), gaz 0..1, freins 0..1, freinMain 0..1, monter:bool, descendre:bool, arriere:bool, embrayage 0..1 }
reglages = { niveau:'assiste'|'normal'|'realiste', autoGaz:bool, boite:'auto'|'manuelle', guide 0..1, parcours:P|null, limite:bool, devant:{distance, vitesse}|null }
milieu = { sol(x, z, y, s, k) → comme r.sol ; contacts(x, z, y, rayon, liste) → n ; mouille 0..1 ; vent(x, y, z, t, s) facultatif ; t (s) }
```
État lisible `v` (aucun champ n’est à écrire de dehors, sauf `v.effets`) :
```
x, y, z (milieu des essieux, au sol) ; q {x,y,z,w} ; v {x,y,z} (m/s) ; w {x,y,z} (rad/s, caisse) ; vitesse (m/s, signée, dans l’axe) ; cap, tangage, roulis (deg)
regime (tr/min) ; rapport (−1, 0, 1…) ; embraye 0..1 ; gaz, freins, freinMain (réellement appliqués) ; volant (deg, + = droite) ; alat, along (g) ; derive (deg, angle entre nez et trajectoire)
roues[4] (AvG, AvD, ArG, ArD) : { contact, charge (N), tasse (m), rot (rad), vrot (rad/s), braquage (rad), kappa, alpha, glisse 0..1, type, temp (°C), x, y, z }
route { t, u, d, noeud, tunnel } ; surRoute:bool ; distance (m) ; carburant 0..1 ; energie (kWh consommés, négatif = récupérés) ; conso (l/100 ou kWh/100, moyenne) ; frein.usure 0..1
aides { abs, asr, esp, urgence, conseil (m/s) }   ce qui agit en ce moment, pour l’affichage et le son
effets { moteur 0..1, freins 0..1, freinMain 0..1, direction 0..1, pneus:[4 × 0..1], charge (kg) }   pannes, posées par les missions
evenements [] vidée par le jeu : { t:'choc', force (m/s), type, x, y, z } { t:'bordure', roue } { t:'rapport', de, a } { t:'cale' } { t:'saut', duree } { t:'crissement', roue, force } { t:'surchauffe' } { t:'secours' } { t:'replace', cause }
     — ajouts livrés avec J2 —
VOITURES[id] a aussi : type, genre 'essence'|'diesel'|'electrique', rendement, pneu.av (adhérence du train avant), pneu.ar:[adhérence, dérive] (train arrière), pneu.raideur, frein.disques:[av, ar] (kg), boite.vmax (km/h, bridage), moteur.reponse (s), gabarit.garde, chargeMax, chargeEn
creer : options.dommages:true = un gros choc fausse un peu la direction (sinon, tout reste cosmétique)      replacer : { …, vitesse, rapport, cause } acceptés
GG.sim.conduite.demarrer(v, bool) ; .braquageMax(v, niveau) → rad ; .coupleMax(id, tr/min) → N·m ; .preparer(id) → constantes ; .EAU (adhérence mouillée par revêtement)
reglages : aides:{ abs, asr, esp : false pour débrayer } ; embrayage:true (pédale au joueur : elle peut caler) ; vitesse (m/s, plafond d’autoGaz) ; decale (m, à droite de la voie) ; arriereAuto:false ; guideFort:true (toute autorité au guide : un rocher à contourner, quelqu’un à croiser de près, les essais) ; croise:true (quelqu’un arrive en face, de près : le guide reprend sa ligne plus vite)
reglages.devant : { distance, vitesse, genre:'pieton'|'cycliste'|'auto' } ou personne:true — c’est ce qui déclenche le freinage d’urgence du réaliste
ordres rendus par aider : les sept du joueur, plus boite, abs, asr, esp, calage (à passer tels quels à pas)
milieu.mobiles(x, z, y, rayon, liste) → n     facultatif : les voitures proches { x, z, y, cap, long, large, haut, vx, vz, masse } ; un choc y AJOUTE dvx, dvz (m/s) et dlacet (rad/s) : J3 applique la secousse, puis remet à zéro
milieu.sol peut rendre flaque 0..1 (aquaplanage) en plus des champs de r.sol
v.moteur (tourne ou non) ; v.effort −1..1 (ce que le volant renvoie, faiblit quand l’avant décroche) ; v.frotte 0..1 (raclement, pour le son) ; v.enLair (s) ; v.dommages { av, ar, g, d, total 0..1, chocs, direction }
v.aides : aussi ralentit (freine pour le virage), guide −1..1, marche ±1        événements de plus : { t:'panne-seche' } ; { t:'renverse', objet, sorte, x, y, z, vx, vz (vitesse que prend l’objet), force (m/s perdus) } : J8 le couche à l’écran (J5) et appelle r.renverser(objet) ; surchauffe et bordure portent roue ; un choc ne donne qu’UN événement, dont force grandit pendant 0,35 s
```
- **`v.effets` : 1 = tout va bien, 0 = en panne** (moteur, freins, freinMain, direction, pneus) ; `charge` en kg, 0 au départ.
- **Marche arrière.** Garder le frein à l’arrêt ne recule jamais : il faut **le relâcher, puis le reprendre** 0,5 s (sinon chaque feu rouge finirait en marche arrière). `joueur.arriere` la demande aussi, directement ; l’accélérateur repasse en avant.
- Deux valeurs de la fiche du code s’écartent du §4 pour tenir les chiffres annoncés : couple de la Farandole + 6 %, frein du Bastidon plus doux. **La fiche du code fait foi.**
- **Pilote d’essai** : `tests/outils/pilote-voiture.js` (débutant, enfant, moyen, bon ; retard, tremblement et erreur de main, à travers le vrai `GG.sim.inclinaison`). `PiloteVoiture.rouler({ conduite, id, route, pilote, graine, reglages, inclinaison, replacer })` → bilan ; J7 et J8 s’en servent pour caler les missions.

### 5.3 Le modèle

- **Caisse** : solide à six degrés de liberté, intégration semi-implicite, quaternion renormalisé. Quatre rayons verticaux dans le repère de la caisse, ressort (raideur = `(2πf)² · masse portée`), amortisseur (`ζ` 0,30 en compression, 0,38 en détente), butée progressive, barre antiroulis. Fréquences : 1,3 Hz (Bastidon) à 1,9 Hz (Girelle).
- **Pneus** : glissements normalisés `σx = κ/κ0`, `σy = tan α / tan α0`, `σ = √(σx² + σy²)` ; force totale `μ · Fz · sin(1,45 · atan(1,885 σ))` (maximum à σ = 1, 76 % en glisse complète), répartie selon `σx/σ` et `σy/σ`. `α0` = 8° (10° Farandole et Bastidon, 7° Girelle), `κ0` = 0,11.
  Sensibilité à la charge `μ = μ0 (1 − 0,08 (Fz/Fz0 − 1))`. Longueur de relaxation 0,35 m. Sous 1,5 m/s : ressort d’ancrage au sol, plafonné à `μ Fz` — à l’arrêt en pente de 18 %, la voiture ne glisse pas d’un millimètre.
- **Adhérence** = pneu × sol × eau : chaussée 1,0 · pavés 0,85 · marquage 0,95 (0,60 mouillé) · trottoir 0,9 · terre 0,65 · herbe 0,45 · gravier 0,55 · sable 0,4. Eau : ×0,72 ; au-dessus de 80 km/h avec flaque, aquaplanage progressif.
- **Transmission** : moteur à inertie, embrayage qui patine au démarrage, boîte (0,35 s ; 0,12 s Girelle), différentiel, frein moteur (la clé des descentes), récupération électrique ≤ 70 kW. Boîte auto : montée selon le gaz, rétrogradage au freinage et au plancher, tient le rapport dans les virages.
- **Freins** : température par roue (chauffe `½ m v²`, refroidit avec la vitesse) ; au-delà de 420 °C l’efficacité tombe jusqu’à 45 % : descendre 400 m pied sur le frein se paie, en réaliste.
- **Ressaut du sol** de plus de 16 cm (talus, bord d’une route en contre-haut) : la roue y monte à 2,4 m/s au plus. Sans ce plafond, un ressaut de 70 cm pris à 80 km/h lançait la voiture à 4 m de haut et la retournait.
- **Air** : traînée, portance, vent latéral. **Chocs** : boîte orientée contre segments ; restitution 0,12, frottement 0,35, jamais d’accrochage ; ni tonneau spectaculaire ni destruction : peinture rayée, note de soin.
  Passé 10° de gîte, un couple redresse la caisse : aucune voiture ne se couche, même la fourgonnette retenue par un muret.
- **Organes et aides.** Antiblocage, antipatinage, antidérapage, répartiteur de freinage et boîte automatique vivent dans `pas` (240 mesures par seconde) ; `aider` dit seulement s’ils sont armés. Un moteur ne cale jamais, sauf si le joueur tient la pédale d’embrayage. Réservoir vide, on débraye : la voiture finit en roue libre (676 m à plat depuis 90 km/h, contre 181 moteur calé en prise) et repart seule dans une descente.

### 5.4 Le volant dépend de la vitesse

`braquage = direction × min(braquage mécanique, empattement · a / v² + 0,3° · a/g)` avec `a = 0,85 μg` (assisté), `1,1 μg` (normal), `1,4 μg` (réaliste : on peut trop demander). À 90 km/h, téléphone à fond ≈ 0,9 g demandé ; à 10 km/h, il braque en butée. Vitesse du volant ≤ 540°/s, retour naturel. L’œil lit le virage : le volant 3D tourne de l’angle vrai.
Quand l’arrière part, la course s’ouvre de quelques degrés et les roues avant suivent d’elles-mêmes la trajectoire (85 % en assisté, 70 % en normal, 55 % en réaliste) : c’est ce qui rend un dérapage rattrapable au téléphone.

### 5.5 Les aides (dans `aider`, jamais dans la physique)

| | Assisté (défaut) | Normal | Réaliste |
|---|---|---|---|
| Guide de voie | **le geste du joueur s’ajoute toujours au travail du guide, il n’est jamais annulé** (refait le 23 décembre : auparavant, rien jusqu’à 23° d’inclinaison, puis un départ d’un coup). Le guide lit la courbe juste devant et complète ce qui manque, aux quatre cinquièmes, 35 % du braquage au plus. Ce que le joueur fait de plus, ou à l’opposé, passe en entier dans les roues ; un ressort rappelle la voiture vers le milieu de la voie, et s’efface en continu, sans palier ni zone morte, quand ce geste grandit (d’un dixième aux trois quarts de la course). Il ne reste alors qu’un frein à l’approche du bord de la chaussée (`A.retient`). `guideFort` : toute autorité, le temps de contourner un rocher ou de croiser quelqu’un de près, et dans les essais | non | non |
| Vitesse de virage | suit `P.conseil(q, adhérence, 0,60, true)` : gaz coupés, puis freinage jusqu’à 5,5 m/s² ; encore de travers à la sortie d’une épingle, on ne relance pas vers le trottoir d’en face (`A.vire`) | fléchage coloré au sol, en option | rien |
| ABS, antipatinage, stabilité | toujours | selon la voiture | selon la voiture, débrayables |
| Obstacle devant | freine seul jusqu’à l’arrêt | freine si le choc est sûr | freinage d’urgence **seulement pour les personnes** |
| Boîte | auto | au choix | au choix, calage possible |
| Frein à main | aide à pivoter doucement | direct | direct |

Un enfant de 7 ans doit finir la mission 1 sans rien lire. En réaliste, la mission porte le badge « conduite réaliste » (aucune étoile en plus : fierté seulement).

### 5.6 Retour sur la route

`GG.sim.conduite` ne décide rien ; `voiture-jeu.js` garde le dernier bon point toutes les 0,5 s. Replacement après : plus de 12 m hors chaussée et accotement pendant 2 s, sur le flanc ou le toit 1,5 s, roues dans l’eau, immobile et coincé 4 s gaz ouverts, ou touche « Remettre sur la route » (dans la pause et en geste long sur « Centrer »).
**Image reprise par le téléphone** (mémoire pleine, long passage en fond) : l’écran propose « Reprendre la route », en image allégée. On repart de l’endroit même quand c’est possible, sinon du dernier passage ou du début ; en balade, de la rue où l’on était. Kilomètres, rues et cartes postales suivent.
**Aussi : 15 s sans gagner 4 m alors que le joueur insiste** (il avance, recule, tape encore) → bouton « Remettre sur la route » proposé en grand, et remise 12 m **plus loin** : 15 m avant, il retomberait dans le même piège. Le conducteur simulé en a eu besoin une fois tous les 250 km environ.
**Et : elle bute, repart, bute encore au même endroit** : au bout de 8 s et deux heurts, on propose ; au bout de 15 s et quatre heurts, on remet au-delà de l’obstacle. En gaz automatique, « coincé » se juge aux gaz que donne la voiture, pas au pied du joueur. Au slalom, on revient face à la porte suivante, à 4 m au moins du bord du quai.
Fondu de 0,35 s, voiture à droite, arrêtée, dans le bon sens, 15 m avant l’incident. En chrono : +5 s. Jamais de message de reproche.

---

## 6. La circulation et la vie

### 6.1 `GG.sim.trafic` (js/sim/voiture-trafic.js) — pur calcul

```
var c = GG.sim.trafic.creer({ route:r, graine, densite 0..1, pietons 0..1, cyclistes 0..1, heure 0..24 })        une seule circulation vivante à la fois ; 0,3 à 0,5 s la première fois : pendant le voile
c.maj(dt, v, { nuit, pluie, camera:{x,y,z,dx,dz}, phares:0|1|2, autres:g.acteurs, parcours:P })        une fois par image, APRÈS conduite.pas() ; v = voiture du joueur, ou null
c.autos [24]     { actif, id, genre, teinte, role, x, y, z (milieu, au sol), cap, tangage, roulis, v, vx, vz, long, large, haut, masse, stop, g, d, warnings, phares, codes, appel, klaxon, braquage, roue, fondu }
c.cyclistes [6]  même forme, genre 'velo', cadence ; c.pietons [24] { actif, id, x, y, z, cap, allure, pas, pose, habits, taille, fondu }        poses : marche, arret, telephone, parle, salue, recule, accoude, assis
c.mobiles(x, z, y, rayon, liste) → n        pour milieu.mobiles : les véhicules, JAMAIS une personne ; un choc y ajoute dvx, dvz, dlacet, maj() les applique et les remet à zéro
c.devant(v, portee) → { distance, vitesse, genre, id } | null ; c.libre(x, z, y, rayon) → bool ; c.feu(noeud, code) et c.feuEn(x, z, cap) → 'vert'|'orange'|'rouge' ; c.klaxon(x, z)
c.fermer(bool)  route fermée : chacun se range puis disparaît hors de vue ; c.densite(d), c.pietonsPart(p), c.cyclistesPart(p), c.heure(h) ; c.vider() après un replacement lointain
c.ajouter({ genre, teinte, parcours:P, q, vitesse, role:'convoi'|'ami'|'ouvreur'|'gene'|'camera', ecart, decale }) → véhicule { q, vise(vitesse), suivre(ecart), garer(), repartir(), retirer() }
c.personne({ x, z, y, cap, pose, habits }) → passant fixe { retirer() }, ou null sur la chaussée ; c.poser('c_r', paquetB), c.retirer('c_r')   terrasses et bancs du secteur
c.evenements (à vider) : { t:'depasse', genre, propre, ecart } { t:'gene' } { t:'frole', ecart } { t:'accrochage', force } { t:'merci' } { t:'rouge' } { t:'trottoir' } { t:'ebloui' } ; c.stats()
```
- **24 voitures au plus** à moins de 450 m, nées et retirées hors de vue, surtout sur la route que suit le joueur, devant lui ; 6 cyclistes, 24 piétons, dont des paires qui marchent ensemble ; densité selon l’heure (Monaco le soir, corniches vides à l’aube). 185 km de voies. Mesuré à 40 km/h : 3 à 8 voitures croisées par minute dès `densite` 0,15.
- **Suivre et freiner** : modèle de conducteur intelligent (accélération 0,8 à 1,5, confort 2,0 m/s², écart 1,6 s) ; vitesse = limite × (0,85 à 1,02), réduite par la courbe. Ils ne dépassent qu’un cycliste ou un véhicule en panne, clignotent, s’arrêtent aux stops et aux feux, laissent sortir.
- **Carrefours** : réservation du mouvement et de la place derrière lui ; priorité au tronçon le plus important ; giratoire : à l’anneau, dont le nombre de voitures est borné. En cas de doute, l’autre attend ; au bout de 7 à 16 s d’attente générale, le premier qui se lasse passe au pas. Le joueur a tort ou raison, **les autres l’évitent toujours**. Feux : le vert long va à la plus grande des routes (là où deux rues se rejoignent, à celle qui sort d’un tunnel ou qui continue au-delà) ; un carrefour à deux nœuds ne s’arrête pas entre les deux, et deux feux trop proches pour que l’on attende entre eux passent au vert ensemble ; au vert, celui qui guette un trou pour tourner à gauche finit par l’avoir. Les lignes d’arrêt trop avancées reculent. Dans un giratoire, chaque sortie a sa part, selon la rue : on n’en fait presque jamais le tour pour repartir d’où l’on vient.
- **Rues étroites** (moins de 3,90 m) : chacun son tour, on attend là où l’autre peut sortir ; ailleurs, on se serre à droite et l’un des deux attend si les carrosseries devaient se toucher. Le joueur et son cortège passent d’abord ; nez à nez avec lui, l’aide s’arrête avant de toucher et c’est l’autre qui recule (carrosseries au contact, il ne le peut plus). Camionnettes et bus (un seul à la fois) restent sur les rues où l’on peut les croiser. On attend son tour là où la rue fait cinq mètres depuis dix mètres déjà, jusqu’à cinquante mètres avant : qui sort du passage a le temps de reprendre sa droite (`e.att` ; `e.pres` : la ligne la plus proche, celle qui compte pour le joueur). Un passage peut tenir plusieurs rues : tant que le joueur y est, ou s’il doit y arriver avant qu’on en sorte, personne ne s’y engage en face ; l’auto qu’il suit ne s’arrête pas à l’entrée pour céder son tour. Là où sa voie prend toute la rue (épingle, coin serré), celui d’en face attend avant. Qui a reculé pour lui attend qu’il soit passé. Entre deux autos nez à nez, l’une recule et laisse passer l’autre. Quand la rue ne laisse pas la place de deux voitures (moins de 0,8 m de jeu en tout), celui d’en face le voit venir et s’arrête avant (`barre()`, `V.cedeJ`) ; s’il faut quand même qu’il recule, c’est à 3,2 m/s (`V.recule`, `V.poliJ`), et le joueur repart en une demi-minute au pire des trois rues du banc.
- **Freiner pour une tôle** (`aider()`, js/sim/voiture-conduite.js) : `devant.bord` dit de combien une voiture mord sur la trajectoire. Moins de 40 cm : un coup de volant suffit, le conducteur s’en charge, sauf dans la dernière demi-seconde. Plus : l’urgence attend un dixième de seconde (une trajectoire qui balaie la voiture d’en face, le temps d’une image, n’est pas un danger), une seule fois, et jamais en dessous de 3 m/s. Une personne, elle, n’attend jamais.
- **Devant le joueur** : ils ralentissent s’il arrive de travers, serrent à droite s’il colle, klaxonnent une fois, remercient d’un appel de phares s’il laisse passer ; un cycliste derrière qui l’on patiente huit secondes serre à droite et lève le pied. Un accrochage : warnings, chacun repart. Garé, ou arrêté en pleine voie, il est contourné, un par un, cyclistes compris ; ceux qu’il gêne vraiment patientent, sans disparaître sous ses yeux. Qui s’est arrêté contre sa portière n’est pas devant lui (`devant()` l’ignore) : sinon, chacun attendrait l’autre. Un cycliste qui mène une file se range au premier endroit droit, assez large et à plus de 60 m d’un carrefour, et repart quand elle est passée. Personne ne coupe une noce. `accrochage` (« Un constat à l’amiable… ») n’est émis que pour un choc que le bilan compte (un mètre par seconde encaissé, ou plus) ou pour un cycliste bousculé ; un simple contact ne dit rien.
- **Croiser** (vidéo d’un joueur, 24 décembre : gaz à fond, un cycliste en face, et la voiture tombait de 44 à 4 km/h). Qui arrive en face roule de son côté : `c.devant` ne le rend que si les deux corps se toucheraient dans les 1,25 s, lui en avançant de son pas et le joueur du sien, et si cela dure (0,15 s) : des roues tournées un instant vers lui ne comptent plus. Trois exceptions, trouvées en contre-essai : une auto **arrêtée** (ou qui recule) dans notre couloir reste un obstacle, dès 14 m ou dès la distance de freinage ; à moins de 14 m, quand l’un des deux est au pas et qu’elle n’a pas la place de se ranger, elle en reste un aussi (sans cela, à l’arrêt nez à nez, les corps « ne se toucheront pas » : la voiture remettait les gaz, freinait, remettait les gaz) ; un cycliste **en plein sur notre ligne**, le long de la route, compte dès 2,4 s : c’est nous qui roulons de son côté. En échange, `ecarte` lui laisse sa place : la voie se décale à droite pour garder 0,75 m à une auto, 1 m à un cycliste, quand la rue le permet, et en « Assisté » le guide a toute autorité jusqu’à la rencontre. On ne double pas un cycliste quand un autre arrive en face. Mesuré gaz à fond, six missions, « Assisté » : 156 cyclistes croisés, plus aucun freinage de secours (11 avant), aucun arrêt, aucun frôlé.
- **Dernier recours** : arrêté plus de 23 s sans raison (ni feu, ni file), quarante sous les yeux du joueur, un véhicule s’efface en fondu. La partie peut le demander plus tôt (`a.efface = true`) : la circulation n’obéit pas si ce véhicule roule, recule ou va le faire, deux fois de suite au plus. Mesuré : 2 fois en cent minutes à cinq endroits (Monaco, Moyenne Corniche, Grande Corniche, un carrefour à feux, Nice), et ni véhicule l’un dans l’autre, ni passant dans une voiture, ni saut, ni demi-tour sur place.

### 6.2 Les personnes : règles absolues

1. Piétons **sur les trottoirs, quais et terrasses seulement**, jamais sur la chaussée, même aux passages piétons (arrêtez-vous : ils attendent et saluent).
2. **Aucune collision possible** avec un piéton ou un cycliste : à moins de 6 m d’une trajectoire qui les menace, ils reculent d’un pas vers la façade ; la voiture est freinée d’office (`aides.urgence`, dans tous les niveaux, par `c.devant`) ; en dernier recours ils s’effacent en 0,15 s, et d’un coup si le pare-chocs arrive à 0,24 m. Une voiture arrêtée ne leur fait pas peur : ils la contournent ou font demi-tour. Il n’existe ni son, ni pose, ni événement de choc avec une personne.
3. Rouler sur un trottoir occupé (événement `trottoir`) arrête la voiture et affiche « Laissez le trottoir aux piétons ». Toute note de « style » en cours est perdue.
4. Cyclistes : à droite, 18 à 25 km/h. Un dépassement est « propre » à plus de 1 m en ville, 1,5 m ailleurs, sans gêner en face ; sinon il ne rapporte rien. Rien ne récompense de frôler, d’effrayer ni de klaxonner.
5. Aucune étoile de vitesse sur route ouverte : les chronos ont lieu **route fermée** (barrières, gilets jaunes, panneau « Route réservée »), et le menu le dit : « Sur la vraie route, on respecte les limites. »
   Quelques missions ouvertes ont un horaire (5, 6, 9, 21, 24) : il se tient **sous les limites**, et l’étoile de temps est refusée si `respect` < 85 %.

### 6.3 Le reste

Bateaux du décor (rade, ports), train du littoral toutes les 6 à 9 minutes, mouettes, drapeaux, linge aux fenêtres, terrasses à midi, fontaines, cloches à l’heure juste, cigales l’après-midi au-dessus de 15 h en été. Aucun commerce réel.

---

## 7. Les missions

### 7.1 Forme commune

Table `MISSIONS` dans `js/games/voiture.js`, même esprit que celle d’`avion.js`. **Construit** : la forme réelle est décrite en tête de `js/games/voiture.js` ; `GG.sim.missionsVoiture.valider(mission, r)` la vérifie sur les vraies routes.
```
{ id, n, nom, chapitre, voiture, lieu, duree (min), niveau 1..5, niveauMin?:'normal' (16 : les aides empêcheraient de glisser ; le menu relève le niveau et le dit), heure, meteo, mouille?, ferme, trafic 0..1, qui, brief, fin,
  trajet:{ it | liste, de, a, sens, apres } | zone:{x, y, z, cap, long, large, type, adherence} + depart:{u, w, cap}, etapes:[…], objectifs:[3 × {txt, test}], montre:[jauges], fragile?, reservoir?, decor?, limites?, carte:{x, z, r} (calculée) }
etapes.type : rouler · arreter · embarquer · livrer · portes · garer · photo · suivre · convoi · tenir · derapage · chrono (moyenne? controles?) · panne · attendre · voir · questions · plots · reculer        un endroit : 'lieu' | {q} | {f: part du trajet} | {fin: m avant la fin}
objectifs, test.type : fini · temps · chrono · avance · intact · confort · soin · respect · precision · manoeuvres · conso · energie · photos · regularite · derive · huit (un demi-tour en glisse de chaque côté, d’affilée) · ecart · jamais · propres · portes · cones ·
  vitesse · gravier · eblouis · reponses · vus · porte · plots · tous {liste}
```
Les trois étoiles sont montrées **avant** de partir ; la première est toujours « Mission accomplie » ; elles s’additionnent d’un essai à l’autre. Échec doux : « Recommencer » immédiat, reprise au dernier passage. Après deux échecs, la fiche propose : « Voulez-vous rouler en assisté ? »
Une mission de plus d’un quart d’heure (8, 10, 24, 25, 26) garde aussi la place en chemin, toutes les deux minutes et demie, jamais là où il serait trop tard pour l’heure limite. Les pour cent du bilan (confort, colis, limites) sont ceux de la jauge, au même arrondi, et ce sont eux qui font l’étoile. Panne sèche (22) : perdue après trois secondes d’arrêt sur le plat, pas tant que la route descend. En « Assistée », un chargement fragile perd moins à chaque choc (× 0,6).
À la pause et en quittant, la mission garde l’endroit exact où l’on est (`g.emporter(v, true)`) ; s’il y est trop tard pour l’heure limite, le dernier passage. Reparti du tout début, l’ancienne place tient jusqu’au premier passage.
Ce que le jeu lit en plus : `g.reste` (s, avant l’heure limite), `g.allure` (m/s, ce que l’étape demande à « Je ne fais que tourner » ; 0 : rien), `P.doux` (g, ce que les aides visent quand le chargement ou le passager est fragile). `g.portes` : les portes qui restent au slalom, que l’écran de bord dessine (`ctx.carte.metres` = 130). Ce qui se dit en route : `propos: [{ f: 0..1 du trajet, dit, qui }]`, chaque phrase une fois, jamais sur les talons d’une autre. Ceux qui accompagnent (mariés, voiture-caméra, cousin) finissent leur route après le joueur : appeler `maj()` tant que la voiture est à l’image.

**Jauges, réglées à l’essai** : *confort* perd (13 par g au-delà de **0,32 g** + 3 par g/s au-delà de **1,5 g/s**) par seconde ; *fragile* perd (14 par g au-delà de 0,32 g + 4 par g/s au-delà de 1,5 g/s) par seconde, plus la fonte (mission 7) ; un choc coûte 3 à 20 de confort et 4 à 35 de fragile, une bordure 1,5 et 2. Les seuils prévus (0,30 et 0,22 g) vidaient la jauge d’un conducteur soigneux.
*respect* = part du temps ≤ limite + 5 km/h et dans sa voie ; doubler un cycliste ne compte pas. **Sur route ouverte, l’étoile de temps est refusée si *respect* < 85 %** : la jauge « Limites » paraît d’elle-même sous 90 % (à la place du temps s’il y a déjà deux jauges : la place manque pour trois), et le bilan dit pourquoi (« 5 min 55, limites 78 % »). Se garer : place tenue 0,4 s frein appuyé (au-delà, la marche arrière automatique partirait).
**Seuils de temps** : `seuils(t)` = 1,15 × t (★ 2) et 0,98 × t (★ 3), arrondis à 5 s au-dessus, t étant le temps du conducteur automatique « moyen » en « normal » : `node tests/outils/joue-missions.js tout`. Les missions 6, 21 et 24 ont leur horaire en troisième étoile.
**Un horaire se juge dans la vraie partie, avec la circulation** : `node tests/outils/joue-partie.js`. Douze parties par mission (quatre conducteurs, trois graines, réglages du 23 décembre). Mission 6 : 8 min 20 sans circulation, 9 min 06 à 10 min 31 avec elle ; à 9 min personne ne passe, à 10 min dix sur douze, et quatre gagnent les trois étoiles. Mission 25 : 19 à 20 s d’écart pour qui tient la moyenne ; un même retard ne compte qu’une fois. Mission 23 : plots posés à 4 à 60 cm ; tous passent à 70 cm.
Calés sur les routes et la conduite **corrigées par le contrôle commun** (limites de vitesse revues) ; à refaire si elles changent encore : `joue-missions.js tout`, `defis.js releves` (tableau `RELEVES`), `defis.js verifie`, `carte-voiture.js`.
**Objet léger renversé** (événement `renverse` de la conduite) : 3 points de confort et 4 de fragile, l’étoile « sans aucun choc » n’est pas perdue.
**Relevés à corriger** : sur le parcours d’une mission, `g.contacts` écarte les obstacles que les données posent dans la voie (liste dans le rapport du lot). La conduite libre n’a pas cette protection.
**Coincé (§ 5.6)** : à mesurer sur le chemin parcouru (moins de 1,5 m en 5 s, gaz appuyés), pas sur `v.vitesse` ; et proposer « Me replacer » après 25 s sans avancer de 6 m : un débutant peut cogner et reculer sans fin devant le même rocher (missions 19 et 23). Un replacement ajoute 5 s.

**Données définitives (version 261223, posées dans cette copie le 23 décembre à 3 h 45 UTC)** : routes, murs, sol et conduite ont été corrigés après 1 000 km d’essais (coins de rue reculés, pointes de murs émoussées, tunnels, giratoires, objets légers renversables, remise sur la route avec `q`). Rapport : contrôle « voiture-controle.md ».
Tout ce qui a été mesuré avant (temps, seuils, relevés à corriger, protections d’obstacles) est à relancer sur ces données : `node tests/outils/joue-missions.js tout`. Énergie de la mission 11 : une batterie pleine ne récupère rien, la faire partir à 60 %. Un objet léger renversé est une petite faute de soin, pas un choc.
Relancé sur ces données pour les missions et le défi du jour : les 26 missions donnent trois étoiles au conducteur « moyen » (graine 8), les seuils et `RELEVES` ci-dessus en viennent. Mission 11 : `g.preparer` fait partir la Nacre à 80 %, et cela suffit (0,95 à 1,14 kWh rendus, seuils 0,6 et 0,9).

### 7.2 Les chapitres

| Chapitre | S’ouvre à | Esprit |
|---|---|---|
| `volant` En main 🔑 | 0 ★ | tourner, freiner, se garer |
| `services` Petits services 📦 | 2 ★ | livrer, transporter, rendre heureux |
| `carte` Carte postale 📸 | 5 ★ | prendre son temps, regarder |
| `sensations` Sensations 🏁 | 9 ★ | route fermée, chronos, glisse |
| `sangfroid` Sang-froid 🧊 | 14 ★ | orage, panne, nuit |
| `voyage` Grand voyage 🗺️ | 20 ★ | les belles et longues |

Voitures : Pitchoun et Bastidon au départ, Farandole à 5 ★, Nacre à 9 ★, Girelle à 14 ★. **Une mission prête toujours sa voiture**, même non débloquée. Réglage familial « Toutes les clés » : tout ouvert (le propriétaire décide). Teintes et autocollants à 100 % d’un chapitre. **Construit** : un chapitre s’ouvre aussi quand toutes les missions ouvertes avant lui sont accomplies, pour que personne ne reste bloqué ; deux teintes au départ, une de plus par chapitre à trois étoiles partout, cinq au plus.

### 7.3 Les 26 missions (textes, étoiles et longueurs **tels que construits**)

| n | id — Nom | Voiture, heure, ciel | Parcours | Accueil (texte affiché) | Déroulé | ★ 2 | ★ 3 |
|---|---|---|---|---|---|---|---|
| 1 | `cles` **Les clés** | Pitchoun, 17 h, beau | `grande`, 2,4 km avant le col d’Èze, sans trafic | « Voici les clés. La route est à vous, la mer est à droite. Un rien de volant, et elle tourne. » | rouler, trois portes larges, s’arrêter au belvédère | Sans aucun choc | Arrêt à moins d’un mètre et demi de la ligne |
| 2 | `marche` **Le petit marché** | Pitchoun, 9 h, beau | Beaulieu → port de Saint-Jean, 2,4 km, trafic léger | « Tante Lise attend ses citrons. En ville, on roule doucement et on laisse passer. » | embarquer, rouler, s’arrêter devant l’étal | Rouler comme il faut, 95 % du trajet | Dépasser le cycliste à un mètre au moins |
| 3 | `creneau` **Une place au soleil** | Pitchoun, 11 h, beau | port de Saint-Jean, trois places de plus en plus courtes | « Trois places, trois tailles. La dernière impressionne toujours les terrasses. » | bataille, créneau de 6,4 m, créneau de 5,7 m | Trois manœuvres au plus par place | Ne rien toucher du tout |
| 4 | `oeufs` **Douze douzaines d’œufs** | Bastidon, 7 h, brume | col d’Èze → Èze village (`m46`), 1,8 km, −155 m | « Cent quarante-quatre œufs et pas une boîte fermée. La route descend. Bonne chance. » | charger, descendre les lacets, livrer | Au moins 80 % des œufs intacts | Au moins 92 % des œufs intacts |
| 5 | `boulanger` **Avant que ça refroidisse** | Bastidon, 6 h 12, aube | Villefranche → Beaulieu, 4,2 km, 5 arrêts | « Cinq portes, cinq baguettes tièdes. Le quartier se réveille à l’odeur. » | cinq livraisons à la fenêtre, ordre libre | Tout livré en moins de 8 min 10 | Jamais à plus de 2 m de la porte |
| 6 | `taxi` **Taxi pressé, client douillet** | Nacre, 18 h, beau | gare de Cap-d’Ail → place du Casino, 4,4 km | « Il a peu de temps, un smoking et l’estomac fragile. Sans secousse, sans excès, et à l’heure. » | embarquer, conduire vite sans secouer, déposer | Confort d’au moins 70 % | Arriver en moins de 10 min |
| 7 | `glaces` **Quarante parfums** | Bastidon, 15 h, canicule | port de Nice → plage des Marinières, 5,7 km | « La glacière est en panne. Le citron tiendra, la pistache, rien n’est moins sûr. » | la glace fond avec le temps et les secousses ; ombre et tunnels la sauvent | Au moins 55 % des glaces sauvées | Au moins 70 % des glaces sauvées |
| 8 | `noces` **Le convoi des mariés** | Farandole, 16 h, beau | Èze village → plage d’Èze-bord-de-mer par `m45`, 8,2 km | « Vous ouvrez la marche. Derrière, quatre voitures, un accordéon et la grand-mère. » | mener quatre voitures sans en semer une | Convoi groupé 90 % du temps | Confort d’au moins 85 % |
| 9 | `album` **L’album photo** | Farandole, 18 h 30, crépuscule | port de Nice → rade de Villefranche, 4,1 km, 5 belvédères | « Une pellicule, cinq vues. Garez-vous, visez, respirez. » | s’arrêter, cadrer en inclinant, déclencher | Note moyenne d’au moins 3,5 sur 5 | Les cinq vues avant le coucher du soleil |
| 10 | `cap` **Le tour du cap** | Farandole, 10 h, beau | `ferrat`, 7,0 km depuis Saint-Jean | « Vingt-six à l’heure de moyenne, ni plus, ni moins. C’est une balade, pas une course. » | rallye de régularité, 5 contrôles | Moins de 30 s d’écart cumulé | Moins de 12 s d’écart cumulé |
| 11 | `goutte` **La montagne rend le courant** | Nacre, 12 h, beau | La Turbie → Cap-d’Ail (`m37`), 7,3 km, −405 m | « Arrivez avec plus d’énergie qu’au départ. La pente fait le plein, si vous l’écoutez. » | éco-conduite, frein moteur électrique | Au moins 0,6 kWh rendu | Au moins 0,9 kWh rendu |
| 12 | `cinema` **Moteur… Action !** | Girelle, 19 h, crépuscule | `moyenne` autour d’Èze, 3,2 km, **fermée** | « Vous doublez la vedette. Restez à côté de la voiture-caméra, au centimètre. » | tenir position et vitesse à côté d’elle, trois plans | À la bonne place 80 % du temps | À la bonne place 95 % du temps |
| 13 | `guide` **La visite de Mamie Rose** | Pitchoun, 14 h, beau | Èze gare → port Hercule, 7,2 km | « Elle connaît chaque virage et vous le dira. Ne la contrariez pas : ralentissez pour la vue. » | arrêts, anecdotes vraies sur les lieux, questions à la fin | Rouler comme il faut, 95 % du trajet | Trois bonnes réponses à la fin |
| 14 | `sprint` **Le col en apnée** | Girelle, 8 h, beau | `m46` montée, 1,7 km, **fermée** | « Cent cinquante-cinq mètres à grimper. Les commissaires ont fermé la route, elle est à vous. » | chrono | Moins de 2 min | Moins de 1 min 40 |
| 15 | `dixsept` **Dix-sept épingles** | Pitchoun, 9 h, beau | `d53` montée, 8,0 km, **fermée** | « Une petite voiture, dix-sept épingles. Ici, on gagne au freinage. » | chrono, 4 passages intermédiaires | Moins de 10 min 40 | Moins de 9 min 10 |
| 16 | `gomme` **De travers** | Farandole, 16 h, sol mouillé | `quai-nice`, terre-plein **fermé** | « Un quai vide, de l’eau, une propulsion. Enfin. » | dérapages : angle, durée, enchaînement ; murs de pneus | Au moins 1 000 points | Un demi-tour en glisse de chaque côté, d’affilée |
| 17 | `cones` **Le slalom du dimanche** | Pitchoun, 11 h, beau | `quai-nice`, 40 portes, **fermé** | « Les cônes ont été comptés. Ils le seront aussi après. » | deux manches | Les deux manches en moins de 1 min 45 | Aucun cône couché, aucune porte manquée |
| 18 | `cousin` **Le cousin devant** | Girelle, 17 h, beau | `grande`, Quatre Chemins → col d’Èze, 4,6 km, **fermée** | « Il dit qu’il connaît un raccourci. Il n’y en a pas. Gardez-le en vue. » | rester entre 15 et 60 m derrière lui | À bonne distance 75 % du temps | Jamais touché, jamais perdu de vue |
| 19 | `orage` **L’orage du col** | Nacre, 21 h, orage | `grande`, col d’Èze → La Turbie, 5,4 km | « Le ciel est tombé sur la Grande Corniche. On vous attend à La Turbie, entier. » | pluie forte, flaques, branches, brèves nappes de brouillard | Sans aucun choc | Confort d’au moins 80 % |
| 20 | `freins` **Plus de freins** | Bastidon, 15 h, beau | `m37` descente, 4,3 km, **vidée par les gendarmes** | « La pédale est molle ? Levez le pied, le moteur la retiendra. Le lit de gravier est au bout, et les gendarmes ont vidé la route. » | panne progressive ; frein moteur, frein à main par touches, lit d’arrêt | Jamais au-dessus de 60 km/h | Arrêt au milieu du gravier |
| 21 | `lune` **Sans lune** | Farandole, 23 h, nuit | `moyenne`, Èze → Jardin exotique, 6,4 km | « Phares pour voir, codes pour croiser. La politesse, la nuit, c’est de la lumière. » | passer en codes à chaque croisement | N’éblouir personne, et rallumer après | Sans choc et en moins de 7 min 30 |
| 22 | `reserve` **Le voyant est allumé** | Pitchoun, 13 h, beau | La Turbie → Cap-d’Ail, 7,3 km | « Il reste un verre d’essence et sept kilomètres. Heureusement, ça descend. » | rouler en roue libre, sans gêner derrière | Garder au moins 0,05 L au fond | Garder au moins 0,1 L au fond |
| 23 | `rochers` **La route a bougé** | Bastidon, 7 h, après la pluie | `basse`, tunnel du cap Estel → Cap-d’Ail, 1,2 km | « Un éboulis cette nuit. Ouvrez la voie aux agents, au pas, et posez les plots. » | chicanes étroites, plots à poser, marche arrière sur 40 m | Ne rien toucher | Plots posés à moins de 70 cm |
| 24 | `bateau` **Le dernier bateau** | Nacre, 19 h 35, crépuscule | Èze village → port Hercule, 9,5 km | « La navette part à 19 h 56. Elle n’attend personne, mais vous connaissez la route. » | temps large si l’on roule bien, trois itinéraires possibles | Rouler comme il faut, 90 % du trajet | Embarquer avec 2 min d’avance |
| 25 | `regularite` **La boucle d’argent** | Farandole, 10 h, beau | Quatre Chemins → Èze → Villefranche → Beaulieu → Quatre Chemins, 24,1 km | « Une carte, un chronomètre, une moyenne : 32. L’élégance fera le reste. » | régularité, 8 contrôles, navigation sans flèches (option) | Moins de 90 s d’écart cumulé | Moins de 45 s d’écart cumulé |
| 26 | `tour` **Le grand tour des corniches** | au choix, de l’aube au soir | port de Nice → Monaco par `basse`, La Turbie par `d53`, Nice par `grande`, 44,1 km | « Trois routes, une journée, toute la côte. Prenez de l’eau. On peut s’arrêter et reprendre un autre jour. » | 9 passages, le soleil suit, reprise un autre jour | Rouler comme il faut, 90 % du trajet | Pas un choc du début à la fin |

Anecdotes (n° 13) : faits exacts et vérifiables, relus avant livraison (dates, hauteurs, noms). Un texte n’affirme rien qui ne soit sourcé dans le code.

### 7.4 Conduite libre, défi du jour, à plusieurs

- **Conduite libre**, ouverte dès le début : voiture, lieu, heure (ou « maintenant »), ciel (ou « le vrai temps », `GG.sim.meteo.reelle()`), circulation. Vingt-quatre **cartes postales** cachées aux belvédères, compteur de rues parcourues (« 38 km sur 95 »), photo à tout moment.
- **Défi du jour** : `GG.sim.missionsVoiture.duJour('AAAA-MM-JJ')`, tiré d’une graine, le même pour toute la famille. Un modèle (livraison, régularité, éco, créneau, chrono fermé, photo) × un morceau d’itinéraire de 1,5 à 4 km × voiture × ciel, avec des seuils calculés par la formule du §7.1. Toujours faisable : 400 jours vérifiés dans Node, et toutes les combinaisons jouées par le conducteur automatique (`tests/outils/defis.js verifie`). La régularité évite les coins `phare` et `fleuri`, la livraison évite `phare`. Changer les routes ou la conduite oblige à refaire `RELEVES` : `node tests/outils/defis.js releves`.
- **Chacun son tour** : 2 à 6 prénoms, même mission, on passe le téléphone, tableau final. **Fantôme** (son meilleur passage rejoué, sans collision) : construit (`GG.sim.voitureJeu.fantome`), seulement sur route fermée et chronométrée ; un passage pèse 4 à 30 Ko dans « gg-voiture-fantomes », relu à 60 cm près ; l’écart en secondes s’affiche avec les jauges.
- Progression : `localStorage` « gg-voiture » `{ m:{id:{e:[0|1,0|1,0|1], s, t, r, n, f (échecs de suite)}}, reglages, libre, garage:{voiture:{teinte, collant}}, vus:{v, l, km}, cartes, km, jour:{date, e, s, serie, dernier}, reprises:{<mission>:{mission, voiture, etape…}}, tour }`, toujours relue avec méfiance (l’ancienne `reprise` unique est reprise). Chaque mission laissée en route garde sa place et sa voiture ; seule sa propre réussite l’efface, et repartir du début demande confirmation. Si le téléphone refuse d’écrire, la séance continue en mémoire et le menu le dit. Prénoms affichés par `GG.esc`. La partie qui complète les étoiles d’un chapitre rapporte `prix:{ nom, dessin, teinte }` (rendu par `noter`) : le bilan montre l’autocollant et ouvre le garage.
- Classement de « Chacun son tour » : étoiles, puis points. Sur route fermée seulement, les points comptent aussi la seconde gagnée ou les points de glisse, et le temps départage ; sur route ouverte, jamais.

---

## 8. Les pièces

### 8.1 Tableau

| | Fichier | Rôle, interface | Dépend de | Vérification |
|---|---|---|---|---|
| **D1** | `outils/corniche/telecharger.py` | sources du §2.1 | réseau | nombres d’entités attendus (13 268 tronçons, 2 132 ouvrages), 6 carrés nord sans trou |
| **D2** | `outils/corniche/routes.py` → `reseau.bin`, `itineraires.json`, `lieux.json` | §2.3, 2.4 | D1 | contrôles bloquants du §2.4 ; planches regardées kilomètre par kilomètre |
| **D3** | `outils/corniche/sol.py` → `s/`, `sol/`, `relief32.bin` | §2.6 | D2 | sol sous route partout ; bords de tuiles identiques ; poids |
| **D4** | `outils/corniche/habillage.py` → `b/` | §2.6 | D2 | aucun mur ni arbre sur la chaussée ; 25 tirages regardés |
| **D5** | `outils/corniche/matieres.py`, `arbres.py` → `mat/` | matières, atlas | — | planche ; raccords invisibles ; `CREDITS.md` |
| **D6** | `outils/corniche/index.py` → `corniche.json` | §2.5 | D2–D5, V | total ≤ 25 Mo, sinon erreur |
| **V1** | `outils/voitures/exterieur.py` + 5 formes, `circulation.py` | §4.1 | — | rendus Cycles, puis dans le jeu |
| **V2** | `outils/voitures/interieur_<id>.py` (5 lots indépendants) | §4.2 | `outils/cockpits/commun.py` | `sens` après chaque moule ; jour, contre-jour, nuit |
| **J0** | `js/sim/voiture-charge.js` — `GG.sim.chargeVoiture` | ci-dessous | `charge.js` | `tests/test_voiture_charge.js` |
| **J1** | `js/sim/voiture-route.js` — `GG.sim.route` | §2.9 | `outils.js` | `tests/test_voiture_route.js` + `tests/outils/corniche-essai.js` |
| **J2** | `js/sim/voiture-conduite.js` — `GG.sim.conduite` | §5.2 | rien | `tests/test_voiture_conduite.js` |
| **J3** | `js/sim/voiture-trafic.js` — `GG.sim.trafic` | §6.1 | J1 | `tests/test_voiture_trafic.js` |
| **J4** | `js/sim/voiture-paysage.js` — `GG.sim.paysage` | §3.2 | J1, D5 | harnais navigateur + captures |
| **J5** | `js/sim/voiture-rue.js` — `GG.sim.rue` | §3.3 | J1, D5 | idem |
| **J6** | `js/sim/voiture-modeles.js` — `GG.sim.voitures` | §4.3 | `cockpit.js`, V1, V2 | idem |
| **J7** | `js/sim/voiture-missions.js` — `GG.sim.missionsVoiture` | ci-dessous | J1 | `tests/test_voiture_missions.js` |
| **J8** | `js/sim/voiture-jeu.js` — `GG.sim.voitureJeu` | ci-dessous | tout | `tests/browser/test_voiture.js` |
| **J9** | `js/games/voiture.js`, `css/games/voiture.css` | menu, carte des missions, garage, `MISSIONS`, progression | `GG.sim.charge` | `tests/test_voiture.js`, navigateur à 360 et 412 px |

```
GG.sim.chargeVoiture.jeu(o + { trace?:[{x, z, q}…] (le trait de la carte, tant que le réseau des routes n’est pas là), toute?:bool (le joueur veut toute la côte), progres(part, texte, {octets, total}), signal }) → Promise<{ donnees, corniche:d }>        à préférer : le socle puis Corniche, une seule barre
   .index() → Promise<corniche.json> ; .poids(o = { mission|libre, voiture, trace }) → Promise<{ octets, manquants, socle, corniche, suite, chemin (la fin d’un long trajet), enRoute (ce qui arrivera sans accord), musique (celle du menu, que js/sfx.js va chercher : 0 si elle est coupée ou déjà là), estime }> ; .pret(o) → Promise<bool>
   .ouvrir({ mission|libre, voiture, progres, signal }) → Promise<d>     d = { index, reseau, relief32, mat, matieres:{nom: image}, route (GG.sim.route déjà créée), parcours|null, absents, lire(chemin, 'bin'|'image'|'json') → Promise, image(chemin), secteur('c_r') → Promise<{ s, b }> }
   .auCalme(ms)  une fois la partie lancée : le reste du trajet et ses alentours, puis toute la côte si `toute` ou si la connexion se dit sans compteur, un fichier à la fois ; auCalme(-1) l’arrête
   .toutGarder({ progres, signal, force }) → Promise<{ faits, total }> (le socle d’abord) ; .liberer() (Corniche seulement) ; .etat() → Promise<{ secteurs, voitures, octets, manquants, socle:{octets, manquants}, complet, texte }>       cache « gggames-corniche-1 », adresses versionnées `?v=<version>-<octets>` comme dans charge.js

var g = GG.sim.missionsVoiture.creer({ mission, route:r, graine, reprise?:ce qu’a rendu passage() })        les règles, sans image ; à appeler pendant le voile de chargement (jusqu’à 1 s pour les longs trajets)
g.depart {x, y, z, cap, q, vitesse} (à passer tel quel à conduite.creer : q évite de se tromper de passage dans une boucle) ; g.preparer(v) une fois ; g.parcours (pour aider(), le guide, les panneaux) ; g.guide faux pendant une manœuvre : ne pas donner de parcours à aider()
g.sol, g.contacts, g.mobiles        à donner à la physique À LA PLACE de ceux de la route (cônes, rochers, bacs, véhicules de mission)
g.maj(v, trafic, dt) → g            après conduite.pas(), AVANT de vider v.evenements (chocs, bordures, « replace »)
g.etape, g.etapes, g.consigne, g.detail, g.cible {x, y, z, q, distance, genre, cap, long, large, derriere} | null, g.jauges, g.montre, g.points, g.ecart, g.chrono, g.fini, g.raison, g.evenements (à vider), g.acteurs, g.objets, g.viseur, g.question, g.devant(v, portee)
g.agir('photo' | 'phares' | 'plot' | 'reponse' | 'partir', valeur) ; g.passage() → JSON | null ; g.reprendre(v) → {x, y, z, cap, q, vitesse}
g.bilan() → { issue, etoiles:[bool × 3], score, temps, realiste, details:[{txt, valeur, ok}] }
GG.sim.missionsVoiture.duJour('AAAA-MM-JJ'), .valider(mission, r) → [erreurs], .trajet(mission, r), .seuils(t) → {bien, or}, .duree(s)        la liste complète des événements est en tête du fichier

GG.sim.voitureJeu.lancer({ mission | {libre:true, id:'libre', nom, lieu, voiture, depart:{lieu}, heure, maintenant, meteo, vraiTemps, trafic, mouille}, voiture, garage:{teinte, collant},
   reglages:{niveau, commande, inclinaison, sensibilite, autoGaz, boite, gaucher, vue, calme, carte, fleches, qualite, compteur, essaiFait, realiste}, donnees (socle), corniche (d), accord (promesse du capteur, demandée dans le geste | null),
   reprise, gardee (la place déjà gardée, qu’on la reprenne ou non), tour:{nom, rang, sur} | null, carnet:{cartes, vus}, noter(res) → {etoiles, gagnees, record, suivante}, garder(o) (reprise, à chaque passage, à la pause et en quittant), regler(cle, valeur), surFin(res) })
   res = g.bilan() + { km, cartes:[ids de belvédères], vus:{v, l, km}, cause?, affiche? (le jeu a déjà montré le bilan), suite? ('suivante'), note? (déjà passé à noter) }        vraiTemps : `meteo` est déjà le relevé, demandé par le menu à GG.sim.meteo.reelle()
GG.sim.voitureJeu.partie({ route, mission, voiture, reglages, graine, trafic, lieux }) → P        la partie sans image, celle que lancer() fait tourner : tests/test_voiture_jeu.js, tests/outils/joue-partie.js
GG.sim.voitureJeu.fantome { vaut(mission), traceur(), lecteur(f), garde(id, f), lit(id) } ; .plafond(mission)        voitures en circulation permises
GG.sim.test { etat(), avancer(s, muet), preparer(), commander(fn), camera(nom), jeu() }        preparer() : après un grand saut, attend que le décor d’ici soit bâti
```

### 8.2 Ce qui est réutilisé tel quel du socle

`outils.js` (paquets, hasard), `ecran.js` (plein écran, boucle, qualité, pause, panneaux), `inclinaison.js` (type `voiture`, contre-rotation, repère), `monde.js` (ciel, mer, lumière, brume, `habiller`, `glsl`, ombres), `decor.js` (lointain, nuages, bateaux, pluie, fumées, `balise`), `sons.js`
(moteurs enregistrés, §8.6, et leurs secours calculés `auto4`, `auto6`, `electrique` ; crissement, choc, voix), `cockpit.js`, `avion-meteo.js` (orage, météo réelle), `charge.js` (`jeu('voiture')` charge le décor commun ; les scripts absents de sa liste sont signalés, pas bloquants).

### 8.3 Ce qu’il faudra ajouter au socle (petit, par leur auteur, chacun avec son repli)

| | Où | Ajout | Sans lui |
|---|---|---|---|
| **S1** (fait) | `sw.js` | garder le cache `gggames-corniche-1` à l’activation ; laisser passer `data/corniche/` marqué `x-gg-charge` ; ajouter `js/sim/voiture-*.js` aux fichiers légers | **bloquant** : chaque mise à jour effacerait 24 Mo |
| **S2** | `index.html`, `js/app.js` (rayon Simulation), `pages.yml`, `tests.yml` | déclarer jeu, feuille de style, tests | bloquant pour publier |
| **S3** (fait) | `charge.js` | `SCRIPTS.voiture` : remplacer `voiture-physique, voiture-modeles, voiture-jeu` par la liste du §8.1 ; `GLOBAL` assorti | `voiture.js` charge lui-même par `GG.sim.charge.script` |
| **S4** (fait) | `commandes.js` | pédales **progressives** (`S.gaz`, `S.freins` selon la hauteur du pouce), palettes, touches A/E, bouton `klaxon` | pédales tout ou rien, à rampe (existe) |
| **S5** (inutile) | `inclinaison.js` | textes et cibles de `essai()` pour `type:'voiture'` (« Prenez le volant ») | essai propre dans `voiture-jeu.js` |
| **S6** (fait) | `sons.js` | roulement asphalte, pavés, gravier, trottoir ; pluie sur le toit ; clignotant, klaxon, balais, palette ; réverbération de tunnel ; second moteur pour la voiture suivie ; puis de **vrais enregistrements** (§8.6) | sons existants |
| **S7** (fait) | `monde.js` | `creer({ limites:{hd, pres, dpres, mo} })` pour borner les photos lointaines | qualité `eco` pour les photos : ombres perdues ; **à demander tôt** |
| **S8** (fait) | `cockpit.js` | option `vif:[clés]` : ces pièces suivent sans amorti ; option `vehicule:'voiture'` : pas de calcul d’avion, `c.maj(v, null, dt, bord)` remplit `X` pour les écrans (`v`, `bord`, `vi`, `tours`, `essence`, `cap`, `alertes`, `heure`), l’essuie-glace et les feux suivent `c.regler` | retard léger du volant 3D |
| **S9** (fait) | `js/games/voiture.js`, `charge.js` | une nouvelle version de l’appli arrivée pendant qu’on est dans le menu (JEUX-3D §4.1) : `mod.avantRecharge()` note où l’on en est (`gg-voiture-ou`), le premier affichage y revient ; « Démarrer » la prend d’abord, avant la question de l’iPhone et le plein écran ; les morceaux du jeu sont demandés au nom du menu, `scripts(noms, 'voiture')`, pour ne jamais recharger la page d’un joueur parti ailleurs ; `charge.tenir(promesse)` : tant que Corniche se télécharge, `charge.occupe()` est vrai et l’accueil ne se recharge pas ; peser une mission ne charge aucun morceau neuf | « Démarrer » échouerait après chaque publication, ou deux versions se mêleraient |

### 8.4 Ordre de construction

1. **Vague 1, en parallèle, sans se parler** : D1 → D2 ; J1 (le jeu d’essai d’abord) ; J2 ; J7 (règles, sur le jeu d’essai) ; D5 ; V1 et V2 Pitchoun ; J0. Demander S1 et S7.
2. **Vague 2** : D3, D4 (dès `reseau.bin`) ; J3 ; J4 ; J5 ; J6 ; J9 ; V2 des quatre autres.
3. **Vague 3** : J8 et une **tranche verticale** : mission 1 complète, Pitchoun, secteurs du col d’Èze, sur un vrai iPhone. **On n’ouvre rien d’autre avant que cette minute-là soit belle, fluide et amusante.**
4. **Vague 4** : missions 2 à 26, défi du jour, S2 à S8, hors ligne, calage des seuils par le pilote automatique.
5. **Vague 5** : relecture adverse (sécurité, textes, faits, originalité), mémoire, longue partie de 30 minutes, publication.

### 8.5 Les tests

**Node** (rapides, dans `pages.yml`) :
- `test_voiture_route.js` : lecture du format ; `lire` continu (saut < 1 mm, tangente < 0,5°) ; `proche` et `sol` d’accord ; deux niveaux séparés sur le pont ; `chemin` respecte les sens uniques ; 1 million d’appels à `sol` en moins de 3 s. Puis, si `data/corniche/` est là : tous les contrôles du §2.4 sur les vraies données, secteur par secteur.
- `test_voiture_conduite.js`, pour chaque voiture : 0–100 à ±8 % du tableau ; 100–0 à ±6 % ; accélération latérale tenue sur un cercle de 40 m = μ à ±8 % ; sous-virage (Pitchoun, Bastidon) ou survirage au lever de pied (Farandole) comme annoncé ; arrêt en pente de 18 % : glissement < 1 mm en 60 s ;
  même trajectoire à 30, 60, 120 images/s et avec des dt de 0,1 s (écart < 0,3 m après 60 s) ; deux exécutions identiques au bit près dans le même moteur ; aucun NaN sur 10 minutes d’ordres au hasard ; ni tonneau ni envol à 130 km/h sur `corniche-essai` ; mur frappé à 90 km/h : vitesse finale < 12 km/h, jamais traversé ;
  assisté, gaz à fond et direction pilotée par un suiveur naïf : l’épingle de 9 m passe sans choc ; `autoGaz` : le parcours d’essai entier sans toucher aux pédales ; coût ≤ 0,6 ms pour 16,7 ms de jeu.
- `test_voiture_trafic.js [partie]` (une demi-minute) : 30 minutes simulées dans dix lieux, 24 voitures : aucune superposition, aucun blocage > 31 s, au plus 14 effacements de secours, limites et feux respectés ; dépassements, passages étroits, chocs, cortège ; un joueur qui fonce de travers n’obtient jamais de contact avec une personne (**10 000 tirages**) ; aucun piéton sur la chaussée, jamais.
- `test_voiture_jeu.js` (une demi-minute) : la partie complète sans image (`GG.sim.voitureJeu.partie`), sur les vraies données : la première mission par un pilote, un débutant et un enfant qui ne fait que tourner ; piéton, mur, eau, vide, gaz automatiques contre un mur, porte de slalom ; fantôme ; reprise ; coût par image. Les 26 au complet : `node tests/outils/joue-partie.js tout [enfant|debutant|moyen|bon] [assiste|normal|realiste] [auto|non] [graine] [images par seconde]` (trois à quatre minutes).
- `test_voiture_missions.js` : `valider` sur les 26 ; huit parties jouées pour de bon, dont un enfant et un débutant (les 26 au complet, trop longues pour chaque publication : `node tests/outils/joue-missions.js tout [profil] [niveau] [style] [graine]`) ; 400 défis du jour ; aucune mission chronométrée sans `ferme:true` (sauf 5, 6, 9, 21 et 24 : le pilote y tient l’horaire avec `respect` = 100 %, sinon le test échoue).
- `test_voiture.js` : registre, progression abîmée, chapitres jamais bloqués, toutes les pages du menu (trous, apostrophes, insécables, vouvoiement, marques), reprises, mémoire pleine, retour au même endroit après une mise à jour, raccordements, poids total ≤ 25 Mo. Les tracés de la carte du menu se refont par `node tests/outils/carte-voiture.js` quand les routes changent.
- `test_voiture_charge.js` : faux réseau, vrais fichiers. Poids annoncé (juste à 0,5 Mo près pour les 26 missions et le défi du jour), coupure et reprise, téléphone neuf sans réseau, téléphone plein, « Tout garder », « Libérer la place », rien au-delà du trajet sans accord, mise à jour de la route comme de l’appli, voiture refaite dont le nouveau fichier n’est pas encore arrivé, un seul décor déplié en mémoire.

**Navigateur** (`tests/browser/test_voiture.js`, WebGL logiciel, petite image, six minutes) : menu, « Retour » pendant le calcul, poids annoncé, premier téléchargement interrompu puis repris, prise en main en inclinant, mission 1 menée au belvédère par le pilote, aucun arbre sur la chaussée, pause, réglages, replacement, bilan, **hors ligne** après la première partie, mission quittée puis reprise au même endroit, slalom et son fantôme, autocollant gagné puis choisi au garage, voiture à suivre, balade sous le temps relevé (joué par le test : rien ne sort de la machine), changement de jeu avion ↔ voiture sans fuite ni question inutile en quittant.
Captures à regarder à chaque lot : 12 vues fixes (Èze jour et crépuscule, tunnel, nuit, pluie, port, cap Ferrat, épingle `d53`, Monaco, habitacle ×3).

### 8.6 Les bruits : de vrais enregistrements

Moteurs, démarreurs, arrêts, levier et relais des clignotants, voiture que l’on croise : des prises libres de droits, choisies, coupées et mises en boucle par `outils/sons/` (prises, licences et marche à suivre dans ce dossier ;
crédits dans l’appli et dans `data/corniche/CREDITS.md`). Une commande refait les six paquets, à l’octet près ; ce que plusieurs voitures se partagent est dans `recettes/communs/` : un vrai relais pour les clignotants de la Farandole, le petit haut-parleur du tableau de bord pour les autres. Le reste (pneus, vent, pluie, chocs, klaxon, boîte) est toujours calculé par `js/sim/sons.js`.

**Le paquet** : `data/corniche/voitures/<id>-sons.bin` (1,0 Mo au plus) et `circulation-sons.bin` (0,3 au plus), format GGP1, sections `i16` à une voie. Ce que dit `meta` :

```
{ v:1, fe:24000,
  moteur: { genre:'explosion'|'electrique', ralenti, maxi,                          tr/min, ceux de voiture-conduite.js
     charge:  [{ s, tr, cycles, gain, dedans, accord }, …]   4 à 7 boucles          pied au plancher, du ralenti à la zone rouge
     leve:    [{ s, tr, cycles, gain, dedans, accord }, …]   jusqu’à 4 ou 7         pied levé ; peut reprendre une section de « charge ». Huit sections en tout, pas plus
     souffle: [{ s, gain, v }],                              facultatif             l’électrique : ce qui suit la vitesse (v, en m/s, celle de la prise) et non le régime
     repos:   [{ s, gain }] },                               facultatif             l’électrique : ce qui tourne contact mis, même à l’arrêt (pompes, ventilateurs)
  bruits: { demarrage:[{ s, gain, dedans, lance, prise, fondu }], arret:[…], clignotant:[…], 'clignotant-fin':[…], comodo:[…], 'comodo-fin':[…] }        plusieurs lignes = des variantes
  autre:  { moteur:[{ s, tr, cycles, gain }, … 1 à 3], roulement:[{ s, gain, v }] } }        dans circulation-sons.bin seulement : la voiture d’à côté
```

- `s` : la section ; `fe` peut se redire ligne par ligne (48 000 pour un clic). `cycles` : le nombre **entier** de cycles du moteur (deux tours) que la boucle contient. Le jeu en tire le régime, `cycles × 120 × fe / longueur`, et refuse le paquet si `tr` s’en écarte de 0,2 %.
- **Toutes les boucles d’une voiture commencent à la même phase de l’allumage.** Le jeu les lance au même instant et change leurs vitesses au même instant : elles restent en phase des heures durant, et l’on passe de l’une à l’autre sans battement ni creux.
- Une même section peut être citée plusieurs fois : pied levé, une boucle de « charge » à un autre niveau ; pour une électrique, la même boucle à d’autres régimes, autant de points sur sa courbe de niveau. Elle ne joue qu’une fois, à la vitesse que donne sa **première** citation.
- Un bruit que la voiture n’a pas se cherche dans `circulation-sons.bin` : ce qui est commun à toutes (les clignotants) peut n’y être rangé qu’une fois.
- `gain` : « échantillon × gain » est le niveau que l’on entend au bout du compte, vu de dehors, volume à fond (`outils/sons/reference-v69.json` : les niveaux d’avant, en dB A). Le jeu n’a que deux constantes, communes à toutes les voitures, `RENDU` et `RENDU_BRUIT`.
- `dedans` (1 par défaut) : ce qu’il faut rendre à la boucle, dans la cabine, du niveau que le filtre lui ôte. `accord` (0 par défaut, de −0,5 à 1) : à quel point elle ressemble, en phase, à la suivante ; deux boucles pareilles s’ajoutent et feraient une bosse.
- Sans effet dans le jeu : `propre`, le vrai régime d’une boucle citée à un autre ; `cale`, du remplissage dont la longueur sort du contenu (un téléphone reconnaît un fichier déjà gardé à sa taille : elle change ainsi dès qu’un seul réglage change).
- `demarrage` : `lance`, la seconde où les cylindres prennent ; `prise`, celle où la boucle du ralenti entre ; `fondu`, en combien de temps. Une ligne abîmée laisse sa place au bruit calculé ; un moteur abîmé fait refuser le paquet, et `GG.sim.sons.vrais.refus` dit pourquoi.

**Dans le jeu.** `voiture-jeu.js` lit les deux paquets pendant que le paysage se prépare (`lire(f, 'paquet')`, dépliés par l’ouvrier), quatre secondes au plus ; en retard, ils remplacent les sons calculés en pleine route. Le régime choisit deux boucles voisines, en fondu
à puissance constante ; la pédale passe de « levé » à « charge » en moins d’un dixième de seconde ; un rapport qui passe coupe les gaz un instant ; au rupteur, l’allumage saute une quinzaine de fois par seconde. La cabine adoucit l’aigu sans éteindre : un téléphone ne rend presque rien sous 400 Hz.
Clignotants : le levier, puis « tic » quand le voyant s’allume, « tac » quand il s’éteint (34 ms après l’instant juste, pour battre régulier à toute cadence d’image), et le levier qui revient ; on ne les entend que de sa place. Elle cale : bruit d’arrêt, puis un demi-coup de démarreur, celui qui précède `lance`. Une électrique n’a pas de démarreur : un contacteur claque, et ses pompes tournent tout bas ; pied levé, sa seule boucle s’adoucit.
La voiture d’à côté est la plus proche : quand ce n’est plus la même, l’une s’efface et l’autre vient, en moins d’une demi-seconde (`MOD.voisine`).

**Le secours** : paquet absent, abîmé, perdu en route ou refusé par le téléphone, le moteur calculé joue, sans erreur ni silence. **Rien d’inutile** : ce que les enregistrements remplacent n’est pas calculé ; un son ne devient un tampon audio que quand on s’en sert ;
seules la voiture que l’on conduit et la circulation restent en mémoire, et tout s’en va une minute et demie après la dernière partie.

**Essais** : `tests/test_sim_sons.js` (paquets livrés compris : contrat, poids, régime, raccords, variantes, mémoire), `tests/browser/test_sim_sons.js` (joués par un vrai navigateur), `tests/test_voiture_jeu.js` (levier et voyant), `tests/test_voiture_charge.js` (réseau absent ou lent), `tests/browser/test_voiture.js` (la vraie partie : son moteur sans réseau, et plus un bruit quand le téléphone reprend l’image).

---

## 9. Risques, et ce que ce cahier n’a pas vérifié

1. **Le recalage des axes** (D2) est la pièce la plus incertaine : arbres et ombres cachent la route. Prévoir un fichier de corrections à la main (`outils/corniche/retouches.json` : décalages, bords, largeurs), et regarder les planches.
2. **Mémoire d’iPhone** : le socle seul vise 166 Mo de textures en `normale`. Sans S7, risque de fermeture par Safari.
3. **La route étroite en photo-réalisme** : les premiers mètres au-delà du bitume font tout. Commencer par les bords, pas par les bâtiments.
4. **Mal des transports** : horizon calme, 60 images/s, retard volant–image < 50 ms ; à éprouver avec les enfants.
5. **Monaco** : tours très hautes, chaussées superposées, altitudes manquantes : dernier secteur à construire.
6. Longueurs, écarts d’altitude, poids des photos et du relief, nombre de triangles, décompte des bâtiments : **mesurés** sur les données. Accélérations : **calculées** par un modèle simplifié. Poids des matières, des voitures et des habitacles, mémoire, images par seconde, budgets d’appels : **objectifs**, à mesurer.
7. **Aucun vrai iPhone n’a servi** avant la mise en ligne (la version 66 y faisait tomber la page : le piège et ses règles sont dans JEUX-3D §4.4), ni pour l’inclinaison, ni pour la cadence d’images, ni pour les sons et les vibrations : tout vient de Chromium sans carte graphique et de conducteurs simulés. Rien n’a été essayé en roulant : la sensation de volant (§5.4) et les seuils de confort se régleront en main.
8. Noms des voitures : simple recherche sur le web, pas de recherche d’antériorité.
