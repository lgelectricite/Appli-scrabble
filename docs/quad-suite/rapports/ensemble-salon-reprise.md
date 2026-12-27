# Crampons, salon de « Rouler ensemble » : deuxième passe terminée

Tous les défauts bloquants, importants et mineurs des deux critiques sont corrigés, sauf les prénoms coupés à 14 lettres, qui dépendent de `quad-ensemble.js`.
Rien n'a été essayé sur un vrai iPhone.

La partie `ensemble` de l'essai navigateur donne **166 contrôles, 0 échec** (143 avant). Elle a été rejouée de bout en bout avec le module réseau que le voisin a installé à 16 h 56. `js/online.js` et `relay/` n'ont pas changé d'une ligne, et aucun essai n'a joint le vrai relais.

**À régler par d'autres :** deux parties de `tests/browser/test_quad.js` hors du salon, `versions` et `reseau`, échouent encore (voir « Essais »).

## 1. Fichiers

**Les miens**
- `js/sim/quad-salon.js` : 55 267 → 65 547 octets.
- `css/games/quad-salon.css` : 14 214 → 16 660 octets.

**Partagés, par petits remplacements exacts**
- **`js/app.js`** (+1,7 Ko dans cette passe) :
  - l. 2169-2185 : `renderRappelSortie(box)`, appelée l. 2189 au début de `renderReprise()` ;
  - l. 3875-3883 : un code de Crampons tapé dans le champ commun ouvre Crampons, code déjà rempli ;
  - l. 5085-5086 : le menu ☰ « Quitter la partie » pose la question de `enQuittant()`.
- **`index.html`**, l. 56-70 : page d'attente `#qd-seuil`, seulement si l'adresse porte `?jeu=quad` et `#c=`.
- **`js/games/quad.js`** :
  - l. 1005 : `teinteDe` ;
  - l. 1038 : `leTerrain` ;
  - l. 2054-2058 : la liste prêtée au salon ;
  - l. 2066-2071 : les crochets.
  - Un autre atelier a allégé ce fichier à 16 h 37 ; mes ajouts y sont toujours.
- **Essais et cahier** : partie `ensemble` de `tests/browser/test_quad.js`, `tests/test_quad.js` (deux pages et deux contrôles de plus), § 8.3 de `docs/JEU-QUAD.md`.

## 2. Interface réelle

**`GG.sim.quadSalon.feuille()` → Promise** : la feuille de style, à attendre avant la première page.

**`GG.sim.quadSalon(mod, …fonctions prêtées…)` → L**, une seule fois. La liste prêtée est la même, dans le même ordre, dans `installe()` de `quad.js` ; `tests/test_quad.js` compare les deux.

| Fonction | Rôle |
|---|---|
| `L.entre(vue)` | arrivée : « Rouler ensemble », invitation (`'rejoindre'`) ou page rechargée |
| `L.page(vue)` | le texte d'une page : `'plusieurs'`, `'rejoindre'`, `'salon'`, `'arrivee'` |
| `L.pose(r, h, garde)` | pose la page ; vrai si seul ce qui change a bougé |
| `L.recule()` | « Retour » ; vrai si c'est réglé ici |
| `L.pese()` | la pesée du menu est finie ; vrai si c'est au salon de le dire |
| `L.revient(c)` | la 3D n'a pas pu s'ouvrir |
| `L.rentre(c, res, o)` | la 3D s'est refermée |
| `L.quitte()` | la question à poser avant de fermer, ou `''` |
| `L.ferme()` | tout s'arrête |
| `L.faux(E, plus)` | essais : un salon sans réseau |

**Crochets de `GG.byId.quad` pour l'appli**
- `invite(code, qui)` → vrai si le menu ouvert s'en occupe.
- `sortieGardee()` → sa date, ou 0 : la page vient de se recharger en pleine sortie (une partie plus récente d’un autre jeu passe devant).
- `rappel()` → `[titre, code]` ou null : la carte de l'accueil.
- `rappelle(oui)` : y aller, ou l'oublier.
- `enQuittant()` → question ou `''`.
- `_gardee('sessionStorage' | 'localStorage')` → la place gardée, ou null.

**Place gardée dix minutes**, clé `gg-quad-salon` : `{t: heure, r: 'h'|'g', c: code, d: prénom du guide, s: E.souvenir(), q: dernière épreuve {k, nom, jeu}, l: 1 si l'on roulait}`.
- Dans sessionStorage, si la page se recharge : on y revient tout seul.
- Dans localStorage, si l'appli a été fermée : on propose « Reprendre la sortie ».
- Elle s'écrit aussitôt à `entre, sort, reglages, partez, pret, feu, tour, classement, porte, arrivee`, puis toutes les 30 s.

**Ce que le salon passe à la 3D** : `quadJeu.lancer({… ensemble: E, libre: les réglages de la sortie …})`.

**Ce qu'il lit au retour, dans `surFin(res)`**
- `distance` : « Belle balade ».
- `reussi` et `temps` : « Votre temps », si l'hôte a fermé entre-temps.
- `cause` : la phrase d'erreur.
- `suite: 'encore'` : refaire un départ, ou rejoindre celui qui vient d'être donné.

**Ce qu'il utilise de E**
- Lu : `code, moi, etat, mot, sortie, depart, joueurs, reglages, classement`.
- Appelé : `sur, regler, presenter, pret, partir, revenir, terrain(null), dire('klaxon'), souvenir, quitter`.

## 3. Chiffres, avant et après

| Défaut | Avant | Après |
|---|---|---|
| Hôte rechargé 4 s après le feu | place vieille de 10,4 s, second départ 12,1 s plus tard chez tous | place de 4,2 s ; 46 s plus tard, départ inchangé chez les deux autres, un seul « feu » |
| Coureur rechargé | « abandon », aucune touche | « Reprendre la course », même départ, au classement ; salon retrouvé en 3,8 à 5,1 s |
| Écran de l'hôte pendant que les autres roulent | s'éteint après dix minutes | reste allumé, se relâche quand tous sont rentrés |
| Appli de l'hôte fermée | plus rien à reprendre | quatre chemins de retour, même code, toujours guide ; les autres ne bougent pas |
| Champ du code sous le doigt | contraste 2,6:1 | 15,7:1 |
| Page de réglages à l'arrivée d'un quatrième | saut de 169 px | 0 px |
| « Annuler » sous le doigt | bascule sans fin | cinq touches rapides (120 à 600 ms), plus aucune bascule |
| Guide qui ne répond pas | invité renvoyé à 17,3 s | encore en attente à 22 s, avec la raison affichée ; entrée 1,4 s après son retour |
| Code tapé au champ commun | tout à retaper | Crampons ouvert en 1,8 s, code rempli |

- **Lien touché en 4G faible** : on ne voit plus jamais l'accueil aux touches mortes. L'invitation est prête en 10,9 s à 1,5 Mbit/s et en 30,1 s à 60 Ko/s, sur une machine très chargée.
- **Aussi réglé** :
  - menu ☰ qui ferme sans demander, et invitation déjà envoyée ;
  - joueur coupé annoncé « tout le monde est là », et course lancée sans les autres ;
  - terrain changé pendant un téléchargement, et changement de genre annoncé ;
  - machines toutes de la même couleur, doublon « Basile 2 » ;
  - podium à six et ex æquo, mots à côté, temps perdu quand l'hôte ferme, chevauchements.

## 4. Textes nouveaux
- **Au salon** :
  - « Reprendre la sortie », « Reprendre la course / Votre temps court toujours »
  - « Gardez l'appli ouverte : elle relie les autres. »
  - « Partir quand même ? », « Marc vous attend pour partir. »
  - « En route / Papi a perdu le réseau », « Zoé se prépare encore »
  - « Attendez-moi », « Avec un code »
- **À la fin** : « Tom gagne la course », « Tom est en tête », « a abandonné », « Marc a fermé la sortie. Votre temps : 13,02 s. »
- **À l'accueil** : « Marc vous attend », « Crampons · code ABC234 », « Quitter Crampons », « Votre invitation ne marchera plus. Fermer la sortie ? »
- **Sur un lien lent** : « Marc vous invite / On ouvre Crampons… », puis « Le réseau se fait attendre. » après 7 s.

## 5. Essais

| Essai | Résultat |
|---|---|
| `test_quad.js ensemble` | 166 bons, 0 échec |
| `test_online_ui`, `test_v2_reseau`, `test_urljoin`, `test_platform` | 24, 49, 6 et 49 bons, 0 échec |
| `test_quad.js menu`, `tour` | 11 et 23 bons, 0 échec |
| Node : `test_quad`, `test_syntaxe`, `test_games`, `test_quad_ensemble`, `test_relais` | tous bons |
| Scénarios rejoués avec le module du voisin (t1, t3, t6, t8, hôte et coureur rechargés) | tous bons |

**Échecs hors du salon, non touchés**
- **`versions`** s'arrête sur une attente. L'atelier « jeu » a changé l'ordre dans `partir()` : l'appli se recharge maintenant avant de télécharger, et l'essai attend encore l'ancien ordre (l. 708-711). Sur une copie adaptée, toute la suite passe.
- **`reseau`**, un échec (l. 548) : les terrains livrés à 16 h 10 ont grossi. L'Estérel avec le Sanglier pèse 7,0 Mo et dépasse le seuil `PEU` de 5 Mo ; ce départ ouvre donc la page de téléchargement au lieu de partir tout de suite. Soit relever le seuil, soit alléger.
- **`partie`**, un échec : le voile d'attente montre maintenant un conseil au lieu de trois objectifs. Quelqu'un vient de corriger l'essai ; je ne l'ai pas rejoué.

## 6. Captures à regarder
Dossier `/home/user/atelier/ensemble/salon/p2/captures/`. Les planches `pl-` montrent les quatre formats (412×780, 360×640, 1024×768, 844×390) ; je les ai toutes regardées.
- **Reprendre** : `pl-t3-accueil.png`, `pl-s-reprise.png`, `sn/hote-rouvert.png`
- **Avant le départ** : `pl-t1-couleurs.png`, `pl-t1-sans.png`, `pl-s-invitepret.png`, `pl-s-charge.png`, `pl-s-coupepret.png`
- **Retour et podium** : `pl-s-bellehote.png`, `pl-s-podiumhote.png`, `pl-s-podiumsix.png`, `pl-t6-son-temps.png`
- **Fermer** : `pl-t1-menu.png`, `pl-t6-seul.png`, `pl-t1-fermee.png`
- **Entrer** : `t5-lien.png`, `bande-t5.png`, `pl-t4-code.png`, `pl-t6-carte.png`, `pl-t6-champ-commun.png`
- **Module réseau de 16 h 56** : `pl-t8-muet.png`, `pl-t8-ecran.png`

`pl-t6-hote-garde.png` montre encore l'ancienne phrase, plus longue.

## 7. Ce que l'atelier de la partie 3D doit savoir
1. **Reprise d'une course** : si `E.depart` est déjà passé, `feu` part aussitôt. Pas de compte à rebours : poser la machine à la dernière porte franchie, lue dans la ligne `E.moi` de `E.classement`, et ne pas recompter ces portes.
2. **Ne jamais fermer E.** `surFin(res)` rend la main ; le salon appelle lui-même `E.revenir()` et `E.terrain(null)`.
3. **Remplir `res.reussi` et `res.temps`** même si l'hôte est parti : sinon le joueur perd son temps à l'écran.
4. **Le klaxon de l'hôte sert de sonnette au salon** quand personne ne roule. Pendant une sortie, il reste un klaxon.
5. **L'hôte refuse les portes trop rapprochées** (2 s au moins selon le cahier). Une doublure à 0,4 s finit en « a abandonné ».
6. **Hôte rechargé qui ne repart pas** : sa ligne reste « en piste ».

**Pour l'atelier réseau**
- Les prénoms sont coupés à 14 lettres dans `quad-ensemble.js`.
- `adieu` gagnerait un champ `jeu: 'quad'` : `app.js` reconnaît aujourd'hui « Crampons » dans la phrase.
- Le salon n'utilise pas les options `de` et `jeton` de `creer` : il remplace déjà « Votre guide » par le prénom, et garde sa clé lui-même.

## 8. Limites franches
- Chromium seulement. La mise en veille et la fermeture par iOS sont imitées, pas vécues.
- Sur iPhone, un lien s'ouvre en principe dans Safari, pas dans l'appli installée : la place gardée ne devrait pas passer de l'un à l'autre (non essayé).
- La place est gardée dix minutes, mais le relais ne garde l'hôte que trois minutes : au-delà, la sortie peut être perdue.
- Pas de reprise en trial après un rechargement.
- La 3D à plusieurs est jouée par une doublure : la reprise à la bonne porte reste à écrire et à vérifier.
- La phrase « Le réseau se fait attendre. » de la page d'attente n'a pas de capture regardée.

Mes programmes sont arrêtés, et aucune commande git n'a rien modifié.
