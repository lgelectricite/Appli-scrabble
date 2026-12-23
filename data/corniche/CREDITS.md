# Jeu « Corniche » : sources et licences

Fichiers fabriqués par `outils/corniche/` à partir de données ouvertes, téléchargées en décembre 2026 (territoire : Nice, Villefranche, Beaulieu, Saint-Jean, Èze, La Turbie, Cap-d’Ail, Monaco, Beausoleil).

| Donnée | Producteur | Licence | Usage |
|---|---|---|---|
| Routes en 3D, bâtiments, ouvrages, végétation, voies ferrées, équipements (BD TOPO®) | IGN | Licence Ouverte / Etalab 2.0 | tracé, sens de circulation, noms, maisons, murs |
| Photographies aériennes à 0,25 m et à 1 m (BD ORTHO®) | IGN | Licence Ouverte / Etalab 2.0 | recalage des axes et des largeurs, couleur du sol et des toits |
| Relief à 0,5 m, terrain et surface (LiDAR HD) | IGN | Licence Ouverte / Etalab 2.0 | profils des routes, relief fin, hauteur des arbres et des maisons |
| Relief (RGE ALTI®) | IGN | Licence Ouverte / Etalab 2.0 | relief lointain, trous du précédent |
| Matières photographiées (tableau suivant) | Poly Haven, polyhaven.com | CC0 1.0 | bitume, pierre, roche, crépi, terre, tuiles |
| Police Inter | The Inter Project Authors | SIL Open Font License 1.1 | chiffres des panneaux et affiches (en image) |

| Matière | Titre chez Poly Haven | Auteurs |
|---|---|---|
| enrobe | Asphalt 04 | Jenelle van Heerden, Sergej Majboroda |
| enrobe-use | Asphalt 02 | Rob Tuytel |
| gravier | Gravel Floor 02 | Jenelle van Heerden, Dimitrios Savva |
| pierre | Rustic Stone Wall 02 | Amal Kumar |
| moellon | Coral Stone Wall | Dimitrios Savva |
| roche | Rock Face 03 | Dario Barresi, Rico Cilliers |
| crepi | Painted Plaster Wall | Amal Kumar |
| terre | Dry Ground Rocks | Rob Tuytel |
| garrigue | Forest Ground 01 | Rob Tuytel |
| beton | Concrete Wall 008 | Dario Barresi, Charlotte Baglioni |
| tuile | Clay Roof Tiles 02 | Amal Kumar |
| pave | Cobblestone Square | Rob Tuytel |

**Modifications** : recalage des axes sur la photographie, lissage des profils, reconstitution des carrefours, relief recousu sous la chaussée, véhicules et marquages effacés de la photo du sol, étalonnage des couleurs, réduction, simplification, mise en paquets compacts.

**Créations originales** (aucune donnée extérieure) : arbres (`outils/corniche/arbres.py`), éléments de façade (`facades.py`), panneaux, plaques et affiches (`atlas.py`). Les affiches et les enseignes sont inventées ; les panneaux suivent le code de la route.

**Ce qui n’est pas réel** : mobilier de rue, voitures garées, couleur des façades, essence des arbres et panneaux sont posés selon des règles, pas relevés sur place. Les limites de vitesse sont déduites du type de route. Ce décor n’est pas une carte et ne sert pas à se guider.

**Habitacles** (`voitures/<voiture>-poste*`, `voitures/grain.webp`) : géométrie, dessins, étiquettes, écrans et objets sont des créations originales fabriquées par `outils/voitures/` (aucun modèle, logo ni plan d’une voiture réelle ; « Radio Mimosa », « Le Mistral » et les noms des voitures sont inventés).

| Ressource | Auteur | Licence | Usage |
|---|---|---|---|
| Leather026, Leather037, Plastic012A, Plastic013A, Plastic018B, Metal009, Carpet012, Fabric030, Fabric034, Fabric061, Fabric066, Rubber004, PaintedMetal006, Wood066, Wood095, Fingerprints009 | ambientCG (ambientcg.com) | CC0 1.0 | motifs des cuirs, plastiques, tissus, moquettes, métaux, peintures et bois ; grain ; traces de doigts |
| Police Inter | The Inter Project Authors | SIL Open Font License 1.1 | graduations et étiquettes gravées (en image) |

