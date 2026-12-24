# Crampons, menu et branchements : deuxième passe

Les fautes du contrôleur qui touchent mes fichiers sont vérifiées dans le code et corrigées, sauf deux points qui vous reviennent (fautes 13 et 14). Chaque correction a son essai.

**Limites :**
- Le jeu 3D n'existe pas encore : les parcours sont joués avec un lanceur témoin.
- Le Grillon, la Sauterelle et la Tarasque sont remplacés par des fichiers factices de mon serveur d'essai.
- Rien n'a été vu sur un vrai iPhone.

## 1. Fichiers et poids

| Fichier | Octets | Compressé |
|---|---|---|
| `/home/user/appli-scrabble/js/games/quad.js` | 213 936 | 73 179 |
| `/home/user/appli-scrabble/css/games/quad.css` | 64 289 | 16 090 |
| `/home/user/appli-scrabble/js/sim/quad-charge.js` | 31 392 | 9 867 |
| `/home/user/appli-scrabble/tests/test_quad.js` | 92 328 | |
| `/home/user/appli-scrabble/tests/browser/test_quad.js` | 95 191 | |

- **Pas encore enregistrés** (modifiés depuis 83214b4) : `quad.js`, `quad-charge.js`, les deux essais, `README.md` et `docs/JEU-QUAD.md`.
- **Cahier** : cinq retouches courtes, aux § 8, 8.1 et 9. La dernière : un fichier illisible doit être nommé par `chemin`, sinon rien n'est jeté.
- **Premier départ** : 14,2 Mo, dont 9,46 de décor commun et scripts et 4,76 de terrain avec le Sanglier.

## 2. Fautes

**Du contrôleur**
- 1 à 12 et 15 à 23 : corrigées.
- 13 (premier départ trop lourd) : seules les photos d'aérodrome sont écartées, soit 1,07 Mo. Alléger davantage est votre décision.
- 14 (numéro `CACHE`) : laissé à `gggames-v63`, comme demandé.
- 24 (hors de mes fichiers) : voir § 8.

**Trouvées en plus et corrigées**
- **Cache refusé** (navigation privée) : le menu promettait « une seule fois » et téléchargeait tout le jeu pour rien.
- **« Tout garder »** : il continuait sur un téléphone plein, et ne cédait pas la place à un départ.
- **Fichier illisible du décor commun** : il faisait jeter et reprendre le terrain à chaque essai.
- **Copie périmée** gardée par le navigateur : elle pouvait revenir sans fin.
- **Deux demandes de téléchargement** s'affichaient côte à côte.
- **Affichage** :
  - le sol des dessins était coupé net dans les cadres larges ;
  - le casque passait sous la barre en 1024×768 ;
  - la page de téléchargement débordait en 812×375.

## 3. Essais

**Sur l'état final**
- `node tests/tout.js test_quad` : 5 suites sur 5. La suite navigateur compte 150 contrôles en 421 s.
- `tests/test_quad.js` : 185 contrôles, tout est bon.
- 34 corrections retirées une à une dans une copie : 34 vues par les essais.
- 1 260 gestes au hasard, avec rotations et coupures de réseau : aucune erreur.
- `test_syntaxe`, `test_avion` (84) et `test_games` (266) : verts.

**Avant mes trois dernières corrections, non rejoués depuis**
- `test_avion_missions` (72), `test_avion_urgences` (59) et `test_inclinaison` (100) : verts.
- Navigateur, `test_offline` (6) et `test_avion` (97) : verts.
- Navigateur, `test_platform` (1 échec) et `test_resilience` (2 échecs) : ils comptent encore 25 jeux.

## 4. Écarts au cahier

- Le reste du jeu ne vient après la première sortie que sur un oui, ou si le téléphone annonce une connexion sans compteur.
- Une manche garde son parcours et sa machine.
- Les altitudes affichées sont lues dans le relief livré : 870–1 210, 10–410 et 95–730 m. Elles diffèrent un peu du § 2.
- Des dessins remplacent les photos `img/quad-*.webp`, pas encore livrées.
- La haute finesse n'est pas proposée dans le menu (tâche n° 10). Le chargeur est prêt : `{hd:true}` dans `poids`, `jeu` et `suite`. Endroits conseillés dans `quad.js` : `telecharger()`, `vuePrep()` et `blocStock()`.

## 5. Lignes changées dans les fichiers partagés (par rapport à c00a97e)

- `index.html` : 7, 12, 51, 262-264, 672-673
- `js/app.js` : 2475
- `js/sim/charge.js` : 4, 6, 12-13, 58-61, 63-64, 103-104, 108, 135-143, 333, 336, 339-340, 344, 347, 372-374, 472-473, 496-497, 539-540, 602
- `sw.js` : 19-22, 26-27, 66-78, 124, 172-173, 225, 277-278, 280-281
- `.github/workflows/pages.yml` : 52-53
- `.github/workflows/tests.yml` : 43-44
- `README.md` : 38

Dans `charge.js`, je suis allé au-delà des tables : version d'avant, téléphone plein, protection du décor de l'avion.

## 6. Captures à regarder

Dans `/home/user/atelier/menu/passe2/captures/` :
- `/home/user/atelier/menu/passe2/captures/final-b.png` : 390×844, 15 écrans
- `/home/user/atelier/menu/passe2/captures/final-a.png` : 360×640
- `/home/user/atelier/menu/passe2/captures/final-e.png` : 844×390
- `/home/user/atelier/menu/passe2/captures/final-m.png` : couché avec encoche
- `/home/user/atelier/menu/passe2/captures/final-affiche.png` : l'affiche en huit formats
- `/home/user/atelier/menu/passe2/captures/zoom-bas.png` : le bas des pages
- `/home/user/atelier/menu/passe2/captures/final-divers2.png` : pannes, terrain prêt, question
- `/home/user/atelier/menu/passe2/captures/zoom-plein.png` : téléphone qui ne garde rien
- `/home/user/atelier/menu/passe2/captures/zoom-tablette.png` : 768×1024

## 7. Ce que l'atelier du jeu doit fournir

- **Scripts** : `quad-modeles`, `quad-missions`, `quad-carte`, `quad-sons` et `quad-jeu`, chacun à ajouter à `LEGERS` dans `sw.js`. `tests/test_quad.js` dit ce qui manque.
- **Photos** (60 Ko au plus), à inscrire dans `IMAGES` de `quad.js` et dans `LEGERS` :
  - `quad-affiche` : 800×1200, la machine entre 35 et 55 % de la hauteur ;
  - les sept autres : 800×450.
- **`quadJeu.lancer`** :
  - l'écran est déjà ouvert, sa barre à 55 % ; la fonction peut rendre une promesse ;
  - toute erreur porte un `code` en texte : `'annule'` reste muet, `'abime'` exige `chemin` ;
  - `d.accord` est une promesse (`'ok'`, `'refuse'` ou `'absent'`) ou `null` ;
  - `d.donnees.absents` liste les scripts manquants.
- **« Chacun son tour »** : un seul passage par joueur, puis `surFin`.
- **Pièces communes** : `peutReprendre()` rend `'debut'`. Un conseil lu se retient par `regler('vu:<nom>', true)`.
- **Missions** : garder les 27 identifiants. Points `ici` à recaler :
  - `colis` et `remontee`, à 15 m de la limite ;
  - `speciale-esteron`, dans 50 cm d'eau ;
  - `balcon` (pente de 27°) et `trial-4` (30°).
- **Départs** : garder les identifiants, noms et places de `meta.departs`, sinon l'essai le signale.

## 8. À signaler, hors de mes fichiers

- **À la livraison** : passer `CACHE` à v64. Relancer `python3 outils/quad/table.py` après le dernier fichier de données, et augmenter `version` si un fichier change sans changer de taille. Une table périmée rend le terrain injouable ; elle était juste à 23 h 36.
- **Nombre de jeux** : `tests/browser/test_platform.js` l. 24 (25 → 26) ; `tests/browser/test_resilience.js` l. 28 (24 → 25) et l. 86 (25 → 26) ; `README.md` l. 201. Voir aussi `README.md` l. 149 ; `tests/README.md` ne cite pas le quad.
- **`js/sim/charge.js`**, fautes d'origine :
  - l. 192 : accepte toute réponse dont la taille est celle annoncée par le serveur ;
  - l. 441 : une image illisible n'est jamais effacée du téléphone, il faudrait la supprimer du cache sur `'abime'` ;
  - l. 116 : un cache refusé n'est pas compté comme plein.
- **`css/style.css`** : l. 230, chaque écran défile de 34 px pour rien sur les téléphones à encoche ; l. 182 et 726, la marge du haut est comptée deux fois.
- **`js/app.js`** l. 5049 : « La partie en cours sera perdue » est faux pour Crampons. Le filtre « À plusieurs » cache aussi le jeu.
- **`js/sfx.js`** l. 1141 : `quad` manque dans `AMBIANCE_DU_JEU`.
- **Avion** : mêmes défauts à revoir dans `avion.js` l. 1188 et 1231, et `avion.css` l. 264.

Mon serveur (port 8771) est arrêté.
