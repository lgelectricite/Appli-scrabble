# Les prises : d’où viennent les vrais sons de Corniche

Les sons de `data/corniche/voitures/*-sons.bin` sont fabriqués à partir de ces dix-neuf enregistrements. Les fichiers eux-mêmes ne sont pas dans le dépôt
(601 Mo) : on les retélécharge à l’adresse directe, on les range dans un même dossier **sous le nom donné ici**, puis :

    sed -n '/^[0-9a-f]\{64\}  /p' outils/sons/PRISES.md > /tmp/empreintes.txt ; (cd <dossier des prises> && sha256sum -c /tmp/empreintes.txt)
    python3 -I outils/sons/fabriquer.py <dossier des prises>

Les mêmes prises et la même recette redonnent les mêmes paquets, à l’octet près (vérifié deux fois sur les six, numpy 2.5.3 et scipy 1.18.1 ; une autre version peut changer un arrondi).
Quelle voiture se sert de quelle prise : `grep -rl <fichier> outils/sons/recettes`.
Les passages utiles de chaque prise et la façon de la réparer sont dans la recette qui s’en sert.

**Licences.** CC BY 4.0 : le crédit est obligatoire dès que la prise sert (il doit se lire dans l’appli), avec la mention « son modifié ». CC0 et domaine public : crédit par courtoisie.
Les marques citées ici sont celles des titres d’origine ; elles n’apparaissent pas dans le jeu. Aucune prise ne vient de Freesound ni d’une copie de Freesound.

## Empreintes (sha256)

```
d9a7a855c981a488c5f1b2ba9461564e7fd8ebcb3e039f49471b2ba14d3123fa  moteur-essence4_nsu-1200c-1969.wav
def4566caa06067a63a8987c8e5c88b4d42b41b3f4dba950acc8e4641db5940b  moteur-essence4_vw-buggy.wav
6095e4c16e5427c15642d711b83ac6470337baa269dd841dd895a2ef8a1cb7ac  moteur-essence4_course-g13.2-02.wav
d960f21f9aa74aa8f203fba1409fa806a7d214e541f1d39d73c197f5dfff20e0  demarrage-essence_opel-manta-gsi-1984.wav
c9481f33bc4456fe64b184c401f16486b09d778a4a0f0f8fd5c99dda2e78ac75  demarrage-essence_saab-9-3-2000.wav
66d4e02814b6ba1f1520052f7aa1f34872af13b147b751e214270ceab3844a73  demarrage-essence_lada-1200.wav
92ae9fa95b217172a96d6cecd1d9c0cb165c466b2ec2ce1feaa7079033a7d7f9  moteur-essence6_porsche-1972.wav
b90f13805d3ee95e082d566d2b66738d01d5a287da4026504a7e504ffd51c60d  moteur-essence6_course-g13.2-03.wav
c1f377ade7b027874625319116989a6a33379d0da751fcc961c673ef4d2e7292  moteur-essence6_2100tr_r20-37.wav
acc9e567681e138382a2dba595e0badc0a949dd472e7760986ed74e90387ee9b  moteur-diesel4_nissan-qashqai-2017.wav
119f2f43d798ced9c6919bd32d4f43c51b7b28e49854f507249ee15a1a1522f8  moteur-diesel4_peugeot-boxer-1998.wav
c40ea29a6a65f4891511a81835e814915f8f5959d4229d8a7d8226e529eaf081  demarrage-diesel_peugeot-boxer-1998.wav
6c1c8e48f467dc5c92c5fe662d2858fdbeae370f3e890ca4a9911738a84ef9eb  electrique-sifflement_kavalir.wav
8a673648f28c3e0338ac84d86d0e1a22e3393c0d86ed1e54be73f5116cd6654b  electrique-habitacle_bmw-i3.mp3
0d8ce71b9445f58a01938ee77b0fab21be457768cc59bda5f43403287fc59636  electrique-ralentissement_solaris-bus.wav
6d7856bcb21dc6d621d9ab7456862de4a5327226f8bdcd0255e2a454af97570c  autre-roulement_linkoping-2019.wav
10c977ddeffcfcf96a9d902d92e623e72aab58775423950be6afc5f60262d7ce  autre-passage_porsche-1972.wav
07e9b04725cba7eca77a81f41bdcb81804998bda0e8d49bc228e18d23fd12fdd  clignotant-habitacle_amsterdam-2025.wav
60abc4402734bb72ec349db7463604e6b9aa867b90475796ecfe81919f12da8b  clignotant-relais_lada-1200.wav
```

## Fiches

### `moteur-essence4_nsu-1200c-1969.wav`
- 6 427 806 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/car-prinz-nsu-1200c-engine/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/55c/55ccb4c91b37d.wav>
- Crédit : « Car Prinz NSU 1200C – engine », Dušan Oblak (Technical Museum of Slovenia), Sounds of Changes, https://www.soundsofchanges.eu/sound/car-prinz-nsu-1200c-engine/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `moteur-essence4_vw-buggy.wav`
- 15 730 984 octets. Licence : CC0 1.0.
- Page : <https://archive.org/details/SSE_Library_VEHICLES>
- Adresse directe : <https://archive.org/download/SSE_Library_VEHICLES/ATV/VEHAtv_VW%20dune%20buggy%20starts%20%26%20drives%20around_CS_USC.wav>
- Crédit : « VEHAtv_VW dune buggy starts & drives around_CS_USC », Sunset Editorial / USC Cinema, numérisation Craig Smith, https://archive.org/details/SSE_Library_VEHICLES, CC0 1.0.

### `moteur-essence4_course-g13.2-02.wav`
- 19 578 374 octets. Licence : CC0 1.0.
- Page : <https://archive.org/details/GOLD_TAPE_13.2_Sports_Cars_Race_Cars>
- Adresse directe : <https://archive.org/download/GOLD_TAPE_13.2_Sports_Cars_Race_Cars/G13.2-02-Sports%20Cars%20Race.wav>
- Crédit : « G13.2-02-Sports Cars Race », USC Optical Sound Effects Library (Gold), numérisation Craig Smith, https://archive.org/details/GOLD_TAPE_13.2_Sports_Cars_Race_Cars, CC0 1.0.

### `demarrage-essence_opel-manta-gsi-1984.wav`
- 12 036 722 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/opel-manta-gsi-starting-and-running-engine/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5b9/5b96621dafb6a.wav>
- Crédit : « Opel Manta GSi: Starting and Running Engine », Konrad Gutkowski, Sounds of Changes, https://www.soundsofchanges.eu/sound/opel-manta-gsi-starting-and-running-engine/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `demarrage-essence_saab-9-3-2000.wav`
- 7 203 276 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/saab-93-cabriolet-engine-starting/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5d8/5d887bd547a67.wav>
- Crédit : « SAAB 93 CABRIOLET – engine starting », Boštjan Troha, Sounds of Changes, https://www.soundsofchanges.eu/sound/saab-93-cabriolet-engine-starting/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `demarrage-essence_lada-1200.wav`
- 31 073 696 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/starting-up-lada-1200l-zhiguli-engine/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5b7/5b7bff0acb0f8.wav>
- Crédit : « Starting up Lada 1200L Zhiguli Engine », Antti Makkonen (Werstas), Sounds of Changes, https://www.soundsofchanges.eu/sound/starting-up-lada-1200l-zhiguli-engine/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `moteur-essence6_porsche-1972.wav`
- 2 082 414 octets. Licence : CC0 1.0.
- Page : <https://archive.org/details/SSE_Library_VEHICLES>
- Adresse directe : <https://archive.org/download/SSE_Library_VEHICLES/RACING/VEHRace_1972%20Porsche%20in%20fast%3B%20idle%3B%20stop_CS_USC.wav>
- Crédit : « VEHRace_1972 Porsche in fast; idle; stop_CS_USC », Sunset Editorial / USC Cinema, numérisation Craig Smith, https://archive.org/details/SSE_Library_VEHICLES, CC0 1.0.

### `moteur-essence6_course-g13.2-03.wav`
- 30 702 658 octets. Licence : CC0 1.0.
- Page : <https://archive.org/details/GOLD_TAPE_13.2_Sports_Cars_Race_Cars>
- Adresse directe : <https://archive.org/download/GOLD_TAPE_13.2_Sports_Cars_Race_Cars/G13.2-03-Sports%20Cars%20Race%20Over%201900%20CC.wav>
- Crédit : « G13.2-03-Sports Cars Race Over 1900 CC », USC Optical Sound Effects Library (Gold), numérisation Craig Smith, https://archive.org/details/GOLD_TAPE_13.2_Sports_Cars_Race_Cars, CC0 1.0.

### `moteur-essence6_2100tr_r20-37.wav`
- 4 269 864 octets. Licence : CC0 1.0.
- Page : <https://archive.org/details/Red_Library_Cars_3>
- Adresse directe : <https://archive.org/download/Red_Library_Cars_3/R20-37-Constant%20Fast%20Car%20Engine.wav>
- Crédit : « R20-37-Constant Fast Car Engine », USC Optical Sound Effects Library (Red), numérisation Craig Smith, https://archive.org/details/Red_Library_Cars_3, CC0 1.0.

### `moteur-diesel4_nissan-qashqai-2017.wav`
- 42 217 454 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/nissan-qashqai-diesel-suv-running-engine/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5b9/5b97afd3beb5d.wav>
- Crédit : « Nissan Qashqai (Diesel SUV): Running Engine », Kathinka Engels, Sounds of Changes, https://www.soundsofchanges.eu/sound/nissan-qashqai-diesel-suv-running-engine/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `moteur-diesel4_peugeot-boxer-1998.wav`
- 13 113 496 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/van-peugeot-boxer-turbo-diesel-engine-starting/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5d8/5d889cfb6001b.wav>
- Crédit : « VAN PEUGEOT BOXER TURBO DIESEL – engine running », Boštjan Troha, Katarina Batagelj, Sounds of Changes, https://www.soundsofchanges.eu/sound/van-peugeot-boxer-turbo-diesel-engine-starting/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `demarrage-diesel_peugeot-boxer-1998.wav`
- 7 587 640 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/van-peugeot-boxer-turbo-diesel-engine-running/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5d8/5d8887ef96767.wav>
- Crédit : « VAN PEUGEOT BOXER TURBO DIESEL – engine starting », Boštjan Troha, Katarina Batagelj, Sounds of Changes, https://www.soundsofchanges.eu/sound/van-peugeot-boxer-turbo-diesel-engine-running/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `electrique-sifflement_kavalir.wav`
- 46 103 720 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/electric-powered-vehicle-kavalir-soundscape-ljubljana/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5d8/5d84ada600dd7.wav>
- Crédit : « Electric-powered vehicle Kavalir- soundscape, Ljubljana », Boštjan Troha, Sounds of Changes, https://www.soundsofchanges.eu/sound/electric-powered-vehicle-kavalir-soundscape-ljubljana/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `electrique-habitacle_bmw-i3.mp3`
- 168 400 octets. Licence : CC BY 4.0.
- Page : <https://pmc.ncbi.nlm.nih.gov/articles/PMC6230979/>
- Adresse directe : <https://pmc-oa-opendata.s3.amazonaws.com/PMC6230979.1/mmc2.mp3>
- Crédit : D. J. Swart, A. Bekker, J. Bienert, « Electric vehicle sound stimuli data and enhancements », Data in Brief 21 (2018) 1337-1346, https://doi.org/10.1016/j.dib.2018.10.074, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `electrique-ralentissement_solaris-bus.wav`
- 63 616 082 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/solaris-urbino-12-electric-inside/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5d8/5d80c954a75b8.wav>
- Crédit : « Solaris Urbino 12 electric (inside) », Kimmo Kestinen (Werstas), Sounds of Changes, https://www.soundsofchanges.eu/sound/solaris-urbino-12-electric-inside/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `autre-roulement_linkoping-2019.wav`
- 15 818 810 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/asphalt-part-2-ordinary/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5ce/5ce28080b421f.wav>
- Crédit : « Asphalt part 2: Ordinary », Fredrik Johansson, Sounds of Changes, https://www.soundsofchanges.eu/sound/asphalt-part-2-ordinary/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.

### `autre-passage_porsche-1972.wav`
- 4 419 602 octets. Licence : CC0 1.0.
- Page : <https://archive.org/details/SSE_Library_VEHICLES>
- Adresse directe : <https://archive.org/download/SSE_Library_VEHICLES/RACING/VEHRace_1972%20Porsche%20drive%20by%20fastw_CS_USC.wav>
- Crédit : « VEHRace_1972 Porsche drive by fastw_CS_USC », Sunset Editorial / USC Cinema, numérisation Craig Smith, https://archive.org/details/SSE_Library_VEHICLES, CC0 1.0.

### `clignotant-habitacle_amsterdam-2025.wav`
- 168 595 786 octets. Licence : Domaine public (Public Domain Mark 1.0).
- Page : <https://archive.org/details/aporee_70063_81610>
- Adresse directe : <https://archive.org/download/aporee_70063_81610/AmsterdamGeinIntAutoRijdennaarAbcoudeBinauralDPA406020251030105918.wav>
- Crédit : « Amsterdam, Noord-Holland, Nederland - Driving in car towards home », Jillis Molenaar, radio aporee, https://archive.org/details/aporee_70063_81610, domaine public.

### `clignotant-relais_lada-1200.wav`
- 110 601 380 octets. Licence : CC BY 4.0.
- Page : <https://www.soundsofchanges.eu/sound/driving-lada-1200l-zhiguli/>
- Adresse directe : <https://www.soundsofchanges.eu/soundfiles/5b7/5b7bfcf9b025a.wav>
- Crédit : « Driving Lada 1200L Zhiguli », Antti Makkonen (Werstas), Sounds of Changes, https://www.soundsofchanges.eu/sound/driving-lada-1200l-zhiguli/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), son modifié.
