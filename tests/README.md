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
```

Le simulateur « Ciel d’Azur » (durées mesurées sur une machine occupée) :

```bash
node tests/test_avion.js            #  2 s   missions, progression, réglages, décor, chargeur, service worker
node tests/test_avion_vol.js        # 30 s   modèle de vol des cinq avions : performances, vrille, pannes, amerrissage
node tests/test_avion_missions.js   # 13 s   les 33 missions jouées par un pilote simulé sur le vrai relief
node tests/test_inclinaison.js      # 20 s   capteur de l’iPhone : filtre, tenues, et des mains simulées qui se posent (17 sur 20 au moins en réaliste)
node tests/test_avion_systemes.js   # 50 s   moteurs, carburant, électricité, hydraulique, feu, alarmes, effets sur le vol
node tests/test_avion_pilote.js     # 25 s   pilote automatique : tenues, approches et atterrissages par vent de travers
node tests/test_avion_meteo.js      #  5 s   orages, vent, givre, visibilité
node tests/test_avion_urgences.js   #  7 s   missions d’urgence, mission du jour, barème
node tests/test_avion_ralenti.js    #  5 s   caméra du ralenti
node tests/test_cockpit.js          #  2 s   postes de pilotage fabriqués : budgets, pièces mobiles, écrans
node tests/test_cockpit_amphibie.js #  1 s   poste du Pélican : écope, largage, écrans
node tests/test_cockpit_legers.js   #  1 s   postes de la Cigale et du Mistral : cadrans, sélecteurs, visée du doigt
```

Options utiles : `node tests/test_inclinaison.js --compare` (tableau complet des mains simulées, 70 s).

Ils tournent automatiquement en CI à chaque push (`.github/workflows/tests.yml`).

## Tests d'interface (Playwright)

Ils pilotent l'application dans un vrai Chromium : catalogue, parties complètes
en solo, à plusieurs sur un téléphone (écrans de passage) et en réseau
(hôte + invités WebRTC sur la même page), QR d'invitation, et le test
« mode avion » (chargement, coupure totale du réseau, re-lancement).

```bash
npm i playwright                       # une fois
python3 -m http.server 8642 &          # sert l'appli à la racine du dépôt
node tests/browser/test_platform.js    # catalogue + parcours de chaque écran
node tests/browser/test_ui.js          # Words en réseau : hôte + 3 invités
node tests/browser/test_v2_words.js    # Words V2 : partie solo complète, à deux, en ligne, bugs corrigés
node tests/browser/test_offline.js     # mode avion de bout en bout
node tests/browser/test_avion.js       # Ciel d’Azur au doigt : menu, vol, pause, accident, bilan, vol libre avec les cinq avions ;
                                       # urgences, panne traitée à la console, leviers du poste, film, pilote automatique
node tests/browser/test_avion_inclinaison.js  # Ciel d’Azur en inclinant : faux capteur et question d’iOS (GG_CAPTURES=dossier garde les images)
node tests/browser/test_avion_console.js      # le tableau de commandes tactile du simulateur
node tests/browser/test_casino_ui.js   # boutique, blackjack, solitaire, barrière de jetons
# … voir le dossier pour les autres suites
```

`CHROMIUM_PATH` permet d'utiliser un Chromium déjà installé au lieu de celui
téléchargé par Playwright.
