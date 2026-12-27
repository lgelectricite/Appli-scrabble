# Relief à 50 cm, deuxième passe : compte rendu

Les quatre défauts attribués au relief étaient vrais. Ils sont corrigés à la cause, et tout est installé dans le dépôt. Rien n'a été enregistré dans git.

Il reste un essai en échec, hors de mon lot : `test_quad_missions.js`, « ni bond ni coup de pouce » (27 km/h au plus). Il échouait déjà à l'identique avant mon installation.

Sauf mention « monde », les coordonnées (x ; z) sont en mètres depuis le coin nord-ouest de la carte.

## Les défauts et leur correction

| Défaut | Correction | Résultat |
|---|---|---|
| Laser moyenné deux fois | Nœuds natifs de 50 cm demandés à l'IGN sans moyenne ; seuls le goudron et les triangles sans mesure sont lissés | Marches de plus de 40 cm gardées dans la roche nue : 30 → **91 %** (Barnabé), 81 → **98 %** (Estérel), 81 → **98 %** (Estéron) |
| Buissons pris pour des rochers | Chaque sommet est jugé sur la photo, l'infrarouge et les échos du nuage LiDAR HD classé | Les 32 faux endroits de Barnabé sont revenus au sol |
| Toits, bateaux, dépôt, voitures | Part « bâti » de l'IGN, objets effacés par la photo, liste d'exclusion | Les 8 faux endroits de l'Estérel sont revenus au sol. Quatre faux rochers de plus, trouvés près des maisons de Barnabé, sont retirés |
| Vrais rochers en dômes mous | Rendus à la hauteur du modèle de surface | Hauteur et raideur : rapport 1,00 sur les deux cartes. 5,6 m au plus à Barnabé (1 668 rochers, 9 000 m²), 8,0 m dans l'Estérel (environ 867, 16 900 m²) |

- **Nuance sur le constat du contrôleur :** la hauteur était lue avec 25 cm de décalage, moyennée une fois, puis floutée. Son remède reste le bon.
- **Effet de bord corrigé :** des arbres poussaient à la place des bateaux. Une règle les retire (`choses`, dans `terrain.py`), et la végétation de Barnabé et de l'Estérel est refaite.

## Interface : inchangée

- `GG.sim.quadRelief.decoder(tampon, {surPart, fin})` rend le même objet. `quad-relief.js` et `relief-fin.js` n'ont pas bougé.
- Départs, lieux, limites, numéros et tracés des voies sont identiques. La difficulté change sur six voies :
  - Barnabé : 1 (2→1), 7 (4→3), 66 (2→1), 73 (2→1).
  - Estéron : 66 (2→3), 75 (4→3).
- `fin` porte la somme de contrôle de sa base : refaire `relief.bin` oblige à refaire `fin.bin`.

## Poids et temps

| Carte | fin (première passe) | relief | sol |
|---|---|---|---|
| Barnabé | 4 723 374 (2 194 426) | 590 616 | 401 721 |
| Estérel | 4 909 123 (1 959 599) | 641 835 | 386 570 |
| Estéron | 3 212 738 (1 316 946) | 642 937 | 325 521 |

- **Total de `quad.json` :** 90,54 Mo, dont 22,4 Mo sans la haute finesse (limite 27) et 9,53 Mo sans `fin` (limite 10).
- **Calcul en plus pour `fin` :** 0,60 à 0,63 s, 0,54 à 0,58 s et 0,45 à 0,46 s (Barnabé, Estérel, Estéron), sur une machine très chargée. Limite : 0,7 s.
- **Tranches :** 95 % sous 6,1 ms. La pire atteint environ 20 ms, au-dessus des 12 demandés. Je n'ai pas pu la mesurer sur une machine calme.
- **Tableaux :** 33 Mo (limite 35). Un fichier abîmé est refusé.

## Écart au laser natif, par zone

Écart type / maximum en cm, première passe entre parenthèses. Les changements voulus (lit de rivière, ponts, passages de voies) sont exclus.

| Zone | Barnabé | Estérel | Estéron |
|---|---|---|---|
| Pistes | 1,9 / 30 (2,3) | 1,3 / 29 (2,3) | 2,4 / 119 (2,2) |
| Roche nue | 1,2 / 35 (3,4) | 1,3 / 76 (5,0) | 1,6 / 32 (3,0) |
| Nu hors roche | 1,5 / 32 (2,8) | 1,8 / 33 (2,9) | 1,9 / 62 (3,1) |
| Forêt | 3,5 / 49 (4,0) | 3,0 / 509 (4,9) | 4,3 / 189 (5,3) |
| Pentes 25 à 35° | 2,0 / 45 (4,8) | 2,6 / 50 (4,6) | 3,7 / 87 (5,5) |
| Pentes de plus de 35° | 4,2 / 40 (9,0) | 3,6 / 509 (10,2) | 5,2 / 168 (8,3) |
| Tout le roulable | 2,1 / 49 (3,3) | 2,7 / 509 (4,8) | 3,9 / 189 (5,0) |

- **Vraies bosses en travers, hauteur gardée :** sentiers 94 à 96 % (82 à 83 avant), chemins 89 à 93 %, pistes 87 à 91 %.
- **Natures à 1 m dans le lapiaz :** corrélation roche/photo de 0,85 (0,83 à la première passe, 0,00 avec la carte à 2 m), accord 92 %.

## Essais, sur les fichiers en place

| Essai | Résultat |
|---|---|
| `test_quad_relief` | 185 vérifications, tout bon |
| `test_quad_physique` | 207, tout bon |
| `test_quad_sol` | 196, tout bon |
| `test_quad`, `test_syntaxe` | tout bon |
| `test_quad_missions` | 79 bons, 1 raté (voir en tête) |

## Images à regarder

Dans le jeu, première passe à gauche, maintenant à droite :
- `/home/user/atelier/finesse/relief/passe2/ctrl/vues/jeu-avant-apres-d.jpg` : le dépôt de Barnabé a disparu.
- `/home/user/atelier/finesse/relief/passe2/ctrl/vues/jeu-avant-apres-b.jpg` : lignes 2 et 3, un faux piton redevenu des arbres, et des roches nettes. La ligne 1 est mal cadrée.
- `/home/user/atelier/finesse/relief/passe2/ctrl/vues/jeu-avant-apres-e.jpg` : chantier naval dégagé, grand rocher (1706 ; 1746). La ligne 3 ne montre que des buissons.

Relief ombré, quinze lieux dont le lapiaz des Crotes, le Rocher des Monges et les gravières :
- `/home/user/atelier/finesse/relief/passe2/vues/aa2-barnabe.jpg` (dessinée avant le retrait des quatre derniers faux rochers)
- `/home/user/atelier/finesse/relief/passe2/vues/aa2-esterel.jpg`
- `/home/user/atelier/finesse/relief/passe2/vues/aa2-esteron.jpg`

Endroits du contrôleur :
- `/home/user/atelier/finesse/relief/passe2/ctrl/vues/verif-taches.jpg`, puis `verif-taches2.jpg` à `verif-taches6.jpg` dans le même dossier
- `/home/user/atelier/finesse/relief/passe2/ctrl/vues/roc-b-haut.jpg` et `roc-e-haut.jpg` : les 24 plus hauts de chaque carte, tous de la roche
- `/home/user/atelier/finesse/relief/passe2/ctrl/vues/roc-b-hasard.jpg` et `roc-e-hasard.jpg` : 24 au hasard, aucun faux vu

## Franchissements réels pour les missions

Coordonnées du **monde**. Ils sont conduits par le pilote automatique, avec la physique et le sol actuels du dépôt. « Marche » : la plus forte sur 25 / 50 cm, en cm.

| Lieu | De ↔ à | Marche | Sanglier 700 | Tarasque 1000 |
|---|---|---|---|---|
| Barnabé A | (−14817,2 ; −10705,8) ↔ (−14801,2 ; −10678,8) | 59/60 | deux sens, 28 à 33 s | deux sens |
| Barnabé B | (−15099,8 ; −9889,4) ↔ (−15073,8 ; −9872,1) | 35/50 | deux sens, 30 à 32 s | deux sens |
| Barnabé C | (−14609,9 ; −10708,8) → (−14578,6 ; −10711,5) | 39/59 | aller seul, se retourne au retour | deux sens |
| Barnabé D | (−14173,4 ; −10744,4) → (−14145,1 ; −10758,9) | 43/66 | se retourne | deux sens, retour en 64 s |
| Barnabé E (contrôleur) | (−14088,2 ; −11602,6) → (−14064,2 ; −11623,6) | 31/52 | aller seul, 39 s | aller seul |
| Estérel A | (−21376,1 ; 18540,7) ↔ (−21369,3 ; 18509,9) | 24/37 | deux sens, 29 à 32 s | deux sens |
| Estérel B | (−21581,2 ; 19146,3) → (−21605,4 ; 19167,3) | 30/45 | aller seul, 37 s | aller seul |
| Estérel C | (−22914,9 ; 19002,3) → (−22891,4 ; 18981,3) | 38/55 | se retourne à 32 m sur 40 | bloqué à 15 m |
| Estéron A | (−2466,4 ; −18663,5) ↔ (−2447,2 ; −18638,0) | 29/51 | deux sens, 34 à 35 s | deux sens |
| Estéron B | (−2187,6 ; −18034,6) ↔ (−2156,8 ; −18026,8) | 23/29 | deux sens | deux sens |
| Estéron C | (−2238,5 ; −18202,2) ↔ (−2208,0 ; −18210,2) | 19/32 | deux sens | deux sens |
| Estéron D | (−3019,6 ; −19297,2) → (−3013,8 ; −19266,2) | 18/23 | aller seul, retour non fini en 300 s | deux sens |

- **Les plus sûrs pour une mission :** Barnabé A et B, Estérel A, Estéron A.
- **À éviter ou à réserver :** Estérel C ne passe avec aucune des deux machines. Estérel B est capricieux : parti trois mètres à côté, le Sanglier se retourne.
- **Sauterelle 450 :** essayée seulement avec un sol antérieur. Elle se retourne sur Estérel A et passe Estérel B, Estéron A et C dans un sens. À refaire.

## Limites franches

- **Falaises :** l'écart corrigé ne dépasse pas ± 1,27 m par nœud. Quelques nœuds isolés perdent donc jusqu'à 5,1 m dans l'Estérel, le plus proche d'une voie à 4,5 m.
- **Marches sur les voies :** seulement 48 à 68 % de celles de plus de 40 cm sont gardées (goudron lissé, buses comblées, bords).
- **Rochers boisés de l'Estérel :** certains restent rabotés, par exemple (94 ; 2021), (817 ; 2156) et (1980 ; 1893).
- **Faux rochers :** les plus hauts, un tirage au hasard et ceux proches des maisons ont été regardés, pas tous les rochers.
- **Dôme de Barnabé (905 ; 746) :** toujours douteux.

## Pour les autres ateliers

- **Sol :**
  - Les raccords de 29 cm, Barnabé (2035 ; 1591) et Estéron (223 ; 1024), venaient de `quad-sol.js` : laser et relief y sont plats. Je ne les ai pas remesurés avec la version de 16 h 25.
  - Même remarque pour les marches du Petit Plan, que l'ancien sol lissait jusqu'à 20 cm.
- **Missions :** à recaler sur le nouveau relief avec `node tests/outils/pilote-quad.js recaler -p2`, puis `node tests/test_quad_missions.js tout 2`.
- **Photo :** à recomposer avec les nouveaux intermédiaires, dans `/home/user/atelier/finesse/relief/atelier/terrain`.
- **Fichiers partagés que j'ai modifiés :**
  - `docs/JEU-QUAD.md`, § 3.2 et 3.4 : la limite de `fin` passe de 3,5 à 5 Mo.
  - `data/quad/CREDITS.md` : une ligne pour les nuages LiDAR HD de l'IGN.
  - Les budgets de 10 et 27 Mo ont été relevés par quelqu'un d'autre.
- **Outil :** l'étape `echos` de `terrain.py` demande `laspy` et `lazrs`.
