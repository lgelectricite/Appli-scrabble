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

**Bruits** (`voitures/*-sons.bin`, fabriqués par `outils/sons/`) : moteurs, démarreurs, arrêts, clignotants et voiture que l’on croise viennent de dix-neuf enregistrements libres, **modifiés** (coupés, nettoyés, corrigés en timbre et en régime, mis en boucle). Pneus, vent, pluie, chocs, klaxon et boîte de vitesses sont calculés par le jeu.
Les marques citées sont celles des titres d’origine : les voitures du jeu sont inventées.

| Enregistrement | Sert à |
|---|---|
| « Car Prinz NSU 1200C – engine », Dušan Oblak (Technical Museum of Slovenia), Sounds of Changes, https://www.soundsofchanges.eu/sound/car-prinz-nsu-1200c-engine/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Pitchoun : ralenti, bas et milieu du régime, pied levé, arrêt |
| « Opel Manta GSi: Starting and Running Engine », Konrad Gutkowski, Sounds of Changes, https://www.soundsofchanges.eu/sound/opel-manta-gsi-starting-and-running-engine/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Pitchoun : démarreur |
| « Starting up Lada 1200L Zhiguli Engine », Antti Makkonen (Werstas), Sounds of Changes, https://www.soundsofchanges.eu/sound/starting-up-lada-1200l-zhiguli-engine/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Farandole : démarreur ; bruit de soupapes du bas régime |
| « SAAB 93 CABRIOLET – engine starting », Boštjan Troha, Sounds of Changes, https://www.soundsofchanges.eu/sound/saab-93-cabriolet-engine-starting/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Farandole : arrêt du moteur ; Girelle : démarreur |
| « Nissan Qashqai (Diesel SUV): Running Engine », Kathinka Engels, Sounds of Changes, https://www.soundsofchanges.eu/sound/nissan-qashqai-diesel-suv-running-engine/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Bastidon : moteur, du ralenti à la zone rouge |
| « VAN PEUGEOT BOXER TURBO DIESEL – engine starting », Boštjan Troha, Katarina Batagelj, Sounds of Changes, https://www.soundsofchanges.eu/sound/van-peugeot-boxer-turbo-diesel-engine-running/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Bastidon : démarreur et arrêt |
| « VAN PEUGEOT BOXER TURBO DIESEL – engine running », Boštjan Troha, Katarina Batagelj, Sounds of Changes, https://www.soundsofchanges.eu/sound/van-peugeot-boxer-turbo-diesel-engine-starting/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | moteur de la voiture que l’on croise |
| « Asphalt part 2: Ordinary », Fredrik Johansson, Sounds of Changes, https://www.soundsofchanges.eu/sound/asphalt-part-2-ordinary/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | roulement de la voiture que l’on croise |
| « Electric-powered vehicle Kavalir- soundscape, Ljubljana », Boštjan Troha, Sounds of Changes, https://www.soundsofchanges.eu/sound/electric-powered-vehicle-kavalir-soundscape-ljubljana/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Nacre : moteur électrique, pied au plancher et pied levé |
| « Solaris Urbino 12 electric (inside) », Kimmo Kestinen (Werstas), Sounds of Changes, https://www.soundsofchanges.eu/sound/solaris-urbino-12-electric-inside/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Nacre : pompes et ventilateurs, contact mis |
| D. J. Swart, A. Bekker, J. Bienert, « Electric vehicle sound stimuli data and enhancements », Data in Brief 21 (2018) 1337-1346, https://doi.org/10.1016/j.dib.2018.10.074, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Nacre : souffle dans l’habitacle |
| « Driving Lada 1200L Zhiguli », Antti Makkonen (Werstas), Sounds of Changes, https://www.soundsofchanges.eu/sound/driving-lada-1200l-zhiguli/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié. | Farandole : relais et levier des clignotants ; Nacre : contacteur de la mise en route |
| « Amsterdam, Noord-Holland, Nederland - Driving in car towards home », Jillis Molenaar, radio aporee, https://archive.org/details/aporee_70063_81610, domaine public. | les quatre autres voitures : clignotants et levier |
| « G13.2-02-Sports Cars Race », USC Optical Sound Effects Library (Gold), numérisation Craig Smith, https://archive.org/details/GOLD_TAPE_13.2_Sports_Cars_Race_Cars, CC0 1.0. | Pitchoun : haut du régime |
| « VEHAtv_VW dune buggy starts & drives around_CS_USC », Sunset Editorial / USC Cinema, numérisation Craig Smith, https://archive.org/details/SSE_Library_VEHICLES, CC0 1.0. | Farandole : moteur, du ralenti à la zone rouge |
| « VEHRace_1972 Porsche in fast; idle; stop_CS_USC », Sunset Editorial / USC Cinema, numérisation Craig Smith, https://archive.org/details/SSE_Library_VEHICLES, CC0 1.0. | Girelle : ralenti, bas du régime, arrêt, grain du haut régime |
| « R20-37-Constant Fast Car Engine », USC Optical Sound Effects Library (Red), numérisation Craig Smith, https://archive.org/details/Red_Library_Cars_3, CC0 1.0. | Girelle : milieu du régime et pied levé |
| « G13.2-03-Sports Cars Race Over 1900 CC », USC Optical Sound Effects Library (Gold), numérisation Craig Smith, https://archive.org/details/GOLD_TAPE_13.2_Sports_Cars_Race_Cars, CC0 1.0. | Girelle : haut du régime |
| « VEHRace_1972 Porsche drive by fastw_CS_USC », Sunset Editorial / USC Cinema, numérisation Craig Smith, https://archive.org/details/SSE_Library_VEHICLES, CC0 1.0. | Girelle : grain du milieu du régime et du pied levé |
