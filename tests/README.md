# Tests de GGgames

## Tout vérifier d'un coup

```bash
npm i playwright ws               # une fois
node tests/tout.js                # toutes les suites (logique + navigateur), résumé à la fin
node tests/tout.js logique        # seulement la logique (≈ 4 min, dont 2 et demie pour le simulateur de vol)
node tests/tout.js test_v2        # seulement les suites dont le nom contient « test_v2 »
```

Le lanceur sert lui-même l'application sur le port 8642 (ou `GG_PORT`) et
range le journal de chaque suite dans `GG_JOURNAUX` (dossier temporaire par
défaut).

## Tests de logique (Node, sans dépendance)

Ils vérifient les règles de tous les jeux, les moteurs (lettres, IA, générateurs
de grilles), l'anti-triche (redaction des états) et les banques de contenu.

```bash
node tests/test_engine.js     # moteur du jeu de lettres (scores, primes, fin de partie)
node tests/test_ai.js         # IA de Words (coups légaux, niveaux)
node tests/test_mots_regles.js  # Words V2 : fin par passes, tirage au sort, mot refusé, statistiques
node tests/test_mots_ia.js [n]  # Words V2 : dictionnaire, générateur, liste noire, niveaux mesurés
node tests/test_games.js      # tous les jeux de plateau/cartes/enquête
node tests/test_puzzle.js     # sudoku, mots mêlés, mot mystère, mots croisés
node tests/test_newgames.js   # quiz, le plus proche, 8 américain
node tests/test_casino.js     # cagnotte de jetons, blackjack, solitaire, encaissement poker
node tests/test_relais.js     # le relais des parties en ligne (protocole de base)
node tests/test_relais_v2.js  # le relais V2 : coupures de l'hôte, connexions fantômes, débit
node tests/test_relais_arbitre.js   # l'arbitre du relais, avec un faux client : aucun appel réel, rien n'est facturé
node tests/test_syntaxe.js          # tous les fichiers JavaScript du dépôt se lisent
node tests/test_service_worker.js   # sw.js joué dans Node : installation, coupure et reprise, version refusée ou à trous, ménage, réseau muet
node tests/test_bots.js             # les adversaires : des parties entières jouées entre ordinateurs
node tests/test_casino_v2.js        # casino V2 : assurance, abandon, demi-jetons, délais en ligne
node tests/test_grilles.js          # mots fléchés et croisés : lexique, grilles, règles
node tests/test_soiree_contenu.js   # Le Manoir, L'Imposteur, Quiz, Le Plus Proche, Discussion : contenu
node tests/test_v2_cartes_bac.js    # 8 américain, Memory, Petit Bac
node tests/test_v2_classiques.js    # Puissance 4, Morpion, Bataille navale, Yams, Cochon : niveaux mesurés
node tests/test_v2_mots.js          # Mot Mystère, Pendu, Mots mêlés
node tests/test_v2_solo.js          # Sudoku et Bonbons
```

Les essais du relais ont besoin de `ws` (`npm install ws --no-save`). Ils
prennent un port libre et attendent chaque message au lieu de compter des
millisecondes.

Le simulateur « Ciel d’Azur » (durées sur une machine à quatre cœurs ; comptez le double si elle est occupée) :

```bash
node tests/test_avion.js            #  2 s   missions, progression, réglages, décor, chargeur, service worker
node tests/test_avion_vol.js        # 10 s   modèle de vol des cinq avions : performances, vrille, pannes, amerrissage
node tests/test_avion_missions.js   # 80 s   les 33 missions jouées par un pilote simulé, parmi les immeubles, les bois et les bateaux du jeu, six d’entre elles par un débutant et un joueur moyen, sans qu’un conseil du bandeau contredise le précédent, puis accidents, reprises, sortie de la région (l’avion rendu tel quel), carnet
node tests/test_atterrissage.js     # 25 s   se poser sans casser : des joueurs maladroits, la largeur du bon geste, ce que tient le train
node tests/test_inclinaison.js      # 11 s   capteur de l’iPhone : filtre, tenues, et des mains simulées qui se posent (17 sur 20 au moins en réaliste)
node tests/test_avion_systemes.js   # 40 s   moteurs, carburant, électricité, hydraulique, feu, alarmes, effets sur le vol
node tests/test_avion_pilote.js     # 55 s   pilote automatique : tenues, approches et atterrissages par vent de travers
node tests/test_avion_meteo.js      #  5 s   orages, vent, givre, visibilité
node tests/test_avion_urgences.js   #  7 s   missions d’urgence, mission du jour, barème
node tests/test_avion_ralenti.js    #  2 s   caméra du ralenti
node tests/test_avion_modeles.js    #  2 s   les cinq avions vus de dehors : ce que leurs peintures prennent sur la carte graphique, et ce qu’elles rendent
node tests/test_sim_messages.js     #  1 s   messages courts des jeux 3D : une seule ligne, jamais empilée ni répétée
node tests/test_sim_sons.js         #  6 s   vrais enregistrements des voitures : contrat des paquets, vitesses et phase, repli, mémoire, l’avion inchangé
node tests/test_cockpit.js          #  2 s   postes de pilotage fabriqués : budgets, pièces mobiles, écrans
node tests/test_cockpit_amphibie.js #  1 s   poste du Pélican : écope, largage, écrans
node tests/test_cockpit_legers.js   #  1 s   postes de la Cigale et du Mistral : cadrans, sélecteurs, visée du doigt
```

L’Europe entière du même simulateur (aucune ne lit les tuiles `data/europe/t` ni les aéroports `data/europe/a` : un échantillon est dans `tests/donnees/europe`) :

```bash
node tests/test_europe.js           # 20 s   base des aéroports, tuiles, téléchargement, hors ligne, sol et eau
node tests/test_europe_sol.js       #  5 s   le sol affiché : ni trou ni recouvrement, places tenues
node tests/test_monde_europe.js     # 35 s   le monde qui suit l’avion : relief, soleil, vent, zone de Nice qui dort et se réveille
node tests/test_decor.js            # 15 s   aéroports bâtis, arbres (aucun le long d’une piste, jusqu’au vrai bout de la chaussée), collisions
node tests/test_quartiers.js        # 20 s   villes et villages, ponts, monuments, lumières
node tests/test_deplacer.js         # 40 s   un vol est le même quand l’origine du monde glisse sous l’avion
node tests/test_navigation.js       # 45 s   plans de vol, routes, reliefs franchis, ILS de chaque piste
node tests/test_cockpit_nav.js      #  7 s   carte et ILS aux postes, page NAV de la console
node tests/test_carte.js            # 32 s   la carte : aéroports, noms, route, doigts
node tests/test_avion_plan.js       #  5 s   le menu du plan de vol, la recherche, la fiche d’un aéroport
node tests/test_avion_europe.js     # 30 s   la partie assemblée : départ, croisière, approche, escale, reprise
node tests/test_avion_camera.js     #  7 s   la caméra de derrière et celle du film restent dans l’axe des cinq avions, vent de travers et virages
```

Le jeu de voitures « Corniche » :

```bash
node tests/test_voiture.js            # 10 s   menu, progression, chapitres, reprises, mémoire pleine, textes, crédits, raccordements
node tests/test_voiture_charge.js     # 35 s   téléchargement : poids annoncé, coupure, hors ligne, mise à jour, place à libérer (faux réseau, vrais fichiers)
node tests/test_voiture_route.js      # 30 s   les 95 km de routes, contrôlés tronçon par tronçon
node tests/test_voiture_conduite.js   # 80 s   les cinq voitures : fiches techniques, glisse, chocs, aides, mains simulées sur un téléphone incliné
node tests/test_voiture_trafic.js     #  2 min circulation, piétons, cyclistes, feux, passages étroits, accidents, embouteillages
node tests/test_voiture_paysage.js    # 20 s   bords de route, sol fin, tunnels ; avec « tout » : la voiture passe sur tout le réseau (une minute de plus)
node tests/test_voiture_rue.js        # 20 s   maisons, arbres, objets, voie ferrée, phare
node tests/test_voiture_missions.js   # 25 s   les 26 missions face aux vraies routes, un échantillon joué pour de bon, 400 défis du jour
node tests/test_voiture_jeu.js        # 35 s   la partie entière, sans image : missions, circulation, reprises, balade, fantôme
node tests/test_voiture_modeles.js    #  3 s   carrosseries et circulation : budgets, pièces mobiles
node tests/test_voiture_habitacles.js #  6 s   les cinq postes de conduite : vue, commandes, rétroviseurs, mémoire
```

Options utiles : `node tests/test_inclinaison.js --compare` (tableau complet des mains simulées, 70 s),
`node tests/test_avion_missions.js 24 --detail` (une seule mission, étape par étape),
`node tests/test_avion_missions.js 5 --joueur=debutant` (la même mission, dix fois, par un débutant simulé téléphone en main : combien de fois il la finit),
`node tests/outils/joue-partie.js taxi moyen normal` (une mission de Corniche, dans la vraie partie, avec la circulation).
`tests/outils/memoire-safari.js` n’est pas une suite : les essais de navigateur l’installent dans la page pour compter ce que Safari réserverait à chaque
image sur un iPhone (le piège est raconté dans `docs/JEUX-3D.md` §4.4). Un nouveau jeu 3D doit passer cette mesure.
`tests/outils/decor-noeud.js` non plus : il construit le vrai décor de la Côte d’Azur dans Node, pour qu’une partie sans image rencontre les
immeubles, les bateaux et les bois du jeu. Sans lui, un essai ne connaît que le relief.

Les quads et buggys « Crampons » :

```bash
node tests/test_quad.js             #  5 s   missions, progression, chacun son tour, réglages, chargeur, service worker
node tests/test_quad_relief.js      #  6 s   les trois terrains : lecture du relief laser, écarts, pistes, fichiers abîmés refusés
node tests/test_quad_sol.js         # 40 s   le sol sous les roues : fenêtre fine, ornières, roches et plantes, pistes, départs, temps
node tests/test_quad_maisons.js     #  8 s   les maisons du bord des pistes : murs, toits, ouvertures, voisines, descentes, réserve de faces, temps de construction
node tests/test_quad_physique.js    # 2 min  conduite : 4 roues motrices, blocages, pentes, boue, treuil, chocs, quatre machines
node tests/test_quad_missions.js    # 10 s   textes, lieux et règles des missions ; « tout » les fait jouer par un conducteur simulé (2 min sur quatre cœurs)
node tests/test_quad_ensemble.js    # 40 s   « Rouler ensemble » : jusqu’à six téléphones sur un réseau imité (retards, coupures, veille), contacts et câbles ; avec « ws », un vrai relais local en plus
node tests/test_quad_jeu.js         # 90 s   les sorties libres : chaque franchissement se franchit pour de bon, au conducteur simulé ; à plusieurs, les six places de chaque départ, et « Rejoindre »
```

GitHub les joue par lots, côte à côte, à chaque push (`.github/workflows/tests.yml`)
et avant chaque mise en ligne (`.github/workflows/pages.yml`). La liste des lots
est dans `tests/lot.js` (`node tests/lot.js europe` en joue un) ; `test_syntaxe.js`
refuse une suite qui n’est rangée nulle part. Une suite de ces lots ne doit
dépendre ni du hasard ni de la vitesse de la machine :

- hasard à graine fixe, ou `Math.random` remplacé ;
- un temps de calcul se juge sur la meilleure de plusieurs mesures, ou sur le
  temps de processeur, avec une grande marge ;
- on attend un état (`attendu(…)`, `waitForFunction`), jamais un délai ;
- un objet créé en trop se compte dans un Node tout neuf (`test_avion_meteo.js`),
  car la compilation à la volée laisse des nombres en mémoire selon l'humeur.

## Tests d'interface (Playwright)

Ils pilotent l'application dans un vrai Chromium : catalogue, parties complètes
en solo, à plusieurs sur un téléphone (écrans de passage) et en réseau
(hôte + invités WebRTC sur la même page), QR d'invitation, et le test
« mode avion » (chargement, coupure totale du réseau, re-lancement). Ils ne
gardent pas la mise en ligne : lancez-les avant de livrer ce qu'ils couvrent,
ici, ou sur les machines de GitHub (`.github/workflows/navigateur.yml`, une
machine par suite) en poussant sur une branche `claude/…` un message de commit
qui contient `[navigateur]`, ou `[navigateur: avion voiture]` pour quelques-unes.
Le dessin 3D y est logiciel, donc très lent : une vitesse mesurée là ne dit rien
d'un téléphone.

```bash
npm i playwright                       # une fois
python3 -m http.server 8642 &          # sert l'appli à la racine du dépôt
node tests/browser/test_platform.js    # catalogue + parcours de chaque écran
node tests/browser/test_offline.js     # mode avion de bout en bout, simulateur de vol compris
node tests/browser/test_maj.js         # mise à jour automatique : au retour dans l’appli, jamais en pleine partie, jamais deux versions mêlées ; « Recharger l’application » avec et sans réseau (sert lui-même les versions ; GG_SEUL=avion|recharger : cette partie seulement)
node tests/browser/test_resilience.js  # un fichier de jeu abîmé ne vide jamais l'étagère
node tests/browser/test_parties.js     # les parties gardées : ouvrir un autre jeu n’en efface aucune, trois mises de côté au plus, jamais une table de casino comptée deux fois
node tests/browser/test_veille.js      # l’écran allumé pendant un téléchargement que l’on attend, en partie, jamais après ; le petit film des vieux iPhone (GG_SEUL=avion|voiture|quad)
node tests/browser/test_fx.js          # animations, sons, vibrations, réglages communs

# jeu de lettres
node tests/browser/test_ui.js          # Words en réseau : hôte + 3 invités
node tests/browser/test_ui_solo.js     # Words contre l'ordinateur
node tests/browser/test_rack.js        # le chevalet
node tests/browser/test_dictcheck.js   # la vérification des mots
node tests/browser/test_v2_words.js    # Words V2 : partie solo complète, à deux, en ligne, bugs corrigés

# autres jeux
node tests/browser/test_bots_ui.js     # chaque jeu contre l'ordinateur
node tests/browser/test_newgames_ui.js # quiz, le plus proche, 8 américain
node tests/browser/test_puzzle_ui.js   # sudoku, mots mêlés, mots croisés
node tests/browser/test_casino_ui.js   # boutique, blackjack, solitaire, barrière de jetons
node tests/browser/test_poker_ui.js    # poker en ligne
node tests/browser/test_imposteur_ui.js ; node tests/browser/test_manoir_ui.js ; node tests/browser/test_chat_ui.js
node tests/browser/test_v2_classiques.js [jeu]   # p4, morpion, bataille, yams, cochon
node tests/browser/test_v2_cartes_bac.js ; node tests/browser/test_v2_casino.js ; node tests/browser/test_v2_grilles.js
node tests/browser/test_v2_mots.js ; node tests/browser/test_v2_solo.js ; node tests/browser/test_v2_soiree.js
node tests/browser/test_v2_arbitre.js  # l'arbitre du Petit Bac, relais simulé
node tests/browser/test_v2_audio.js    # bruitages et musiques
node tests/browser/test_v2_recette.js  # ce que la recette a relevé ne revient pas

# à plusieurs téléphones (vrai relais en local)
node tests/browser/test_online_ui.js ; node tests/browser/test_distance.js ; node tests/browser/test_urljoin.js
node tests/browser/test_v2_reseau.js   # coupures et reprises

# Ciel d’Azur
node tests/browser/test_avion.js       # au doigt : menu (premier vol, mise à jour, réseau coupé, téléphone plein), vol, pause, accident, bilan,
                                       # les cinq avions dehors et au poste, vol libre, panne au choix, panne traitée à la console, leviers du poste, film, pilote automatique
node tests/browser/test_avion_inclinaison.js  # en inclinant : faux capteur et question d’iOS (GG_CAPTURES=dossier garde les images)
node tests/browser/test_avion_console.js      # le tableau de commandes tactile
node tests/browser/test_avion_messages.js     # les messages courts : chaque bouton martelé, une seule ligne, en haut, jamais répétée ; téléphone couché, le titre
                                              # des missions se lit entre les boutons, et la tour ne cache ni l’ILS ni la panne
node tests/browser/test_sim_sons.js           # les sons des jeux 3D
node tests/browser/test_avion_europe.js       # de Nice à Marseille sans se poser : le bord de la Côte d’Azur, la carte en vol, « Y aller », l’ILS, « Passer la croisière », et le même
                                              # bord sans réseau (six minutes)
node tests/browser/test_avion_croisiere.js    # la vue de croisière, mesurée sur l’image : la mer sans carreau répété ni cercle, ancrée quand l’avion avance ; des nuages jusqu’à 100 km, chacun à la
                                              # place de celui que l’on bâtit de près (une minute ; [mer] [nuages], GG_CAPTURES=dossier garde les images)
node tests/browser/test_avion_plan.js         # le plan de vol au doigt : la carte, trois tailles d’écran, et ce qui se lit téléphone couché avant « Décoller »

# Corniche (six minutes), avec ses vrais bruits : hors ligne compris, et le silence quand le téléphone reprend l’image
node tests/browser/test_voiture.js     # menu, poids annoncé, téléchargement coupé puis repris, prise en main en inclinant, mission 1, pause, bilan,
                                       # hors ligne, place gardée en quittant, fantôme, autocollant gagné, voiture à suivre, balade, allers et
                                       # retours avec l’avion (GG_CAPTURES=dossier garde les images)
# Crampons
node tests/browser/test_quad.js [menu|partie|tour|reseau|versions|finesse|avion|ensemble]      # du menu au bilan, à neuf formats de téléphone ; réseau coupé, mise à jour, haute finesse, mode avion ; « Rouler ensemble » à six, par le relais local (« ws », comme test_v2_reseau.js)
node tests/browser/test_quad_messages.js   # les mains (pédales, clavier, manette) et les messages courts : chaque bouton martelé dans chaque vue, une seule ligne, en haut, jamais répétée
node tests/browser/test_quad_sons.js       # le son : rythme des moteurs, niveaux, écrêtage, un seul contexte, tout est rendu en quittant
node tests/browser/test_quad_carte.js      # la carte : fond, losanges des franchissements, repère sous le doigt, amis au bord, sur les trois terrains
node tests/browser/test_quad_partie.js     # ce qui ne doit jamais se perdre : victoire quittée au ralenti, image retirée par l’iPhone, « Repartir » ; les consignes des 27 missions tiennent dans l’écran ;
                                           # « a-plusieurs » (une balade), « zone », « course » et « salon » (du vrai menu à la partie), avec « ws » : des amis simulés sous Node (outils/amis-quad.js), par le relais local
node tests/browser/test_quad_image.js [barnabe] [esterel] [esteron] [eco|normale|haute] [fine] [sanglier|…] [partout=1/3] [vieille]      # chaque image aux endroits les plus chargés : 180 appels, 350 000 triangles, mémoire et seize images par nuanceur comme sur iPhone, tout rendu en quittant (1 à 3 min par terrain) ; « fine » : avec la haute finesse ; « partout » : tout le long des pistes (dix minutes, ou en parts) ; « vieille » : un terrain sur une puce qui ne sait ni comparer deux profondeurs ni garder les réductions des images serrées, comme l’iPhone simulé d’Apple
node tests/browser/test_quad_pistes.js [barnabe] [esterel] [esteron]      # le même compte, haute finesse comprise, le long des 132 km de pistes ; long : à demander aux machines de GitHub ([navigateur: quad_pistes quad_pistes_haute])
node tests/browser/test_quad_pistes_haute.js [barnabe] [esterel] [esteron]      # la même chose en « haute »
node tests/outils/tour-quad.js <dossier> [mission …]      # pas un essai, l’œil : les missions jouées à l’image par le conducteur simulé, quatre photos de chacune, à regarder ; deux à dix minutes par mission
node tests/outils/banc-quad.js <dossier> [port]            # pas un essai non plus : une partie ouverte, où l’on joue de petits scripts (rouler, photographier, filmer, compter ce qui clignote) ; mode d’emploi en tête du fichier
```

`CHROMIUM_PATH` permet d'utiliser un Chromium déjà installé au lieu de celui
téléchargé par Playwright.

## Essais dans le vrai Safari (Mac et iPhone simulé)

Chromium ne dit rien de la mémoire que Safari réserve, ni de ce qu’il refuse. Les jeux 3D se jouent donc aussi dans le vrai Safari, sur les
machines macOS de GitHub (`.github/workflows/safari.yml`, à la main ou en poussant sur une branche `claude/…` un message de commit qui contient
`[safari]`, `[safari: sonde corniche]`, `[safari: avion_europe mac 1]`…). Les captures et la sortie sont jointes à l’essai.

```bash
node tests/safari/sonde.js mac         # ce que sait faire le Safari de la machine : 3D, son, cache, toiles, images AVIF, textures. À lire en premier
node tests/safari/corniche.js mac      # trois missions de Corniche : la page tient-elle, entend-on le moteur, combien de mémoire
node tests/safari/avion_europe.js mac  # Ciel d’Azur, de Nice à Marseille par la grande carte, et des images du sol
node tests/safari/avion_croisiere.js mac  # la mer et les nuages vus de haut, mesurés comme dans test_avion_croisiere.js, et ce que coûte une image
```

`iphone` au lieu de `mac` : Mobile Safari, dans le simulateur (l’écran d’un Pro Max). `GG_URL` : le même essai sur une autre adresse, le site en
ligne par exemple. Trois choses à savoir avant d’accuser le jeu :
- les Mac virtuels de GitHub ne savent ni relire ni coller une toile 2D ordinaire, et une image réduite ou coupée par `createImageBitmap` y est
  vide. `pilote.js` leur donne des toiles tenues par le processeur (`toilesDeLecture`) ; sans elles, le sol y est noir, version en ligne comprise.
  Ni un vrai Mac ni un iPhone n’ont ce défaut : comparer toujours avec le site en ligne (`enligne`) sur la même machine ;
- une image dépliée par un ouvrier peut ne jamais arriver jusqu’à la page : garder ses octets, pour l’y relire ;
- sur l’iPhone simulé, la photo d’écran d’un jeu en marche est parfois coupée de haut en bas, avec deux images de suite de part et d’autre : l’écran a changé pendant la photo.
  Dans l’image relue dans la carte graphique (les `.jpg` de `crampons.js`), rien de tel.

« Crampons » s'y joue en entier : `tests/safari/crampons.js`, avec
`[safari: crampons]`. Quatre missions y sont conduites en temps réel, puis l'on
roule avec deux amis simulés, par le relais local (« ws ») ; on y voit ce que
Chromium ne montre pas : les nuanceurs compilés par Apple, un vrai doigt sur la
pédale, la mémoire des processus (trois sorties de suite comprises), une page qui
tombe. Les photos sont dans les fichiers joints à l'essai. `[safari: crampons/iphone]`
ou `[safari: crampons/mac]` ne prend qu'un des deux appareils. Un Mac peut manquer chez
GitHub (« not acquired by Runner ») : on relance, rien n'est cassé. Un iPhone simulé
qui vient de s'allumer surcharge sa machine, et Safari y perd l'image en plein
chargement : l'essai attend donc qu'elle se calme, huit minutes au plus. Si elle est
encore débordée, il joue quand même et le dit : « L'image s'est coupée » ne prouve
alors rien, on relance.

Trois essais plus courts l'accompagnent. `crampons_amis` ne joue que la sortie à
plusieurs ; il écrit, comme `crampons`, ce que met le courrier d'un joueur à l'autre, et
qui de l'ordinateur d'essai ou de la page était en retard. `crampons_lent` rejoue la remontée de rivière
sur un téléphone débordé (processeur freiné neuf fois) : Safari retire l'image à qui
fait attendre une réponse plus de quinze secondes. `crampons_puce` est une sonde, sans
verdict : ce que la carte graphique d'Apple lit de chacune de nos images, réductions
comprises, et combien de temps elle fait patienter Safari. L'iPhone simulé rend noires
les réductions des images ASTC en sRVB (son moteur les recopie par un autre chemin
qu'un vrai iPhone) : le jeu s'en aperçoit, et garde les images de base.
