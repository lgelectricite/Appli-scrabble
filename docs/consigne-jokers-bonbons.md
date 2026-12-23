# Consigne de développement : les jokers de Bonbons et la Confiserie (lot 1)

Pour : la session qui développe ce chantier. Tout ce qu’il vous faut est dans ce fichier : les
règles, les chiffres, les textes à coller et le code du moteur déjà essayé. Le dossier d’étude
n’est pas dans le dépôt : ne le cherchez pas.

Mode d’emploi de ce fichier :
- Les sections 1 à 4 disent QUOI faire. Les sections 5 à 7 disent COMMENT. La section 8 liste les
  pièges. La section 9 liste les tests. La section 10 donne l’ordre de travail.
- Une règle marquée « au choix du développeur » n’est pas imposée : gardez-la, ou faites mieux et
  justifiez-le dans le rapport.
- Les numéros de ligne sont donnés « vers la ligne N à la rédaction » : ils bougent. Cherchez
  toujours la fonction par son nom.

---

## 0. Avant de commencer

1. Partez de la tête de `main` (commit `bc4934f` « Bonbons : sucre final en chaîne, plus de
   points et 3 étoiles accessibles », ou plus récent). Vérifiez la base :
   - `grep -n "var CACHE" sw.js` donne `gggames-v57` ou un numéro plus grand ;
   - `grep -n "function sucreFinal\|function partFinal" js/games/bonbons.js` trouve les deux ;
   - `grep -n "function finDuCoup\|gg-bonbons-sac" js/games/bonbons.js` ne trouve rien.
   Si une condition manque, arrêtez-vous et dites-le au propriétaire.
2. Lisez `docs/V2-GUIDE.md` en entier : droits d’écriture (§1), animations et sons (§3), sécurité
   et `GG.esc` (§5), code ES5 (§6), tests (§7).
3. Travaillez sur une branche, jamais sur `main` : celle que votre session vous impose s’il y en
   a une (un nom de branche fixé par l’environnement), sinon `git switch -c jokers-bonbons`.
   Dans la suite, « votre branche » désigne celle-là.
4. Lancez les tests AVANT de toucher au code et gardez les résultats :
   ```
   node tests/test_syntaxe.js
   node tests/test_newgames.js
   node tests/test_v2_solo.js bonbons
   GG_URL=http://localhost:<port>/index.html CHROMIUM_PATH=/opt/pw-browsers/chromium \
     node tests/browser/test_v2_solo.js bonbons
   ```
   Pour le navigateur, servez le dépôt sur un port libre de votre choix
   (`python3 -m http.server <port>` à la racine), ou lancez `GG_PORT=<port> node tests/tout.js`,
   qui sert l’appli lui-même. Ne lancez jamais `playwright install`. S’il n’y a ni Playwright ni
   Chromium dans votre environnement, dites-le dans le rapport et livrez quand même les tests.
5. Relevez deux valeurs sur `main`, avant de coder (section 9.1, tests T14 et T15) :
   la sentinelle de revenu (sur `main`, le sac n’existe pas encore : par la formule donnée en
   T14) et les vingt scores de la garde du hasard.
6. Fichiers que vous avez le droit de modifier :
   - `js/games/bonbons.js` (tout le code du chantier) ;
   - `css/games/bonbons.css` (tout le style) ;
   - `tests/test_newgames.js`, `tests/test_v2_solo.js`, `tests/browser/test_v2_solo.js` ;
   - `tests/sim_bonbons_jokers.js` (nouveau, lancé à la main) ;
   - `sw.js`, UNE ligne (point 7).
   Tout le reste est interdit : `js/app.js`, `index.html`, `css/style.css`, `js/fx.js`, `js/sfx.js`,
   `js/wallet.js`, `js/games/registry.js`, `README.md`.
7. Dérogation d’une ligne au guide : dans `sw.js`, incrémentez le numéro de
   `var CACHE = 'gggames-vNN';` (vers la ligne 11 à la rédaction). Rien d’autre dans `sw.js`.
   Aucun fichier servi n’est ajouté : la liste des fichiers mis en cache ne change pas.
8. Mise en ligne : JAMAIS sans l’accord explicite du propriétaire, donné dans votre session.
   Ne poussez rien sur `main` (le site se publie depuis `main` par
   `.github/workflows/pages.yml`). Poussez votre branche seulement si le propriétaire le demande.
   La marche à suivre, une fois l’accord donné, est en section 11.
9. Jamais d’identité de modèle dans les fichiers du dépôt (code, commentaires, messages de commit).
10. Conventions : vouvoiement (« Vous pourrez le recommencer… ») ; apostrophe typographique ’
    dans les chaînes affichées ; espace insécable à l’intérieur des guillemets « … » ; `GG.esc`
    pour tout texte variable mis dans du HTML ; ES5 seulement dans `js/games/bonbons.js` (`var`,
    `function`, ni flèches ni `let`).
11. Pas de copie de Candy Crush : noms et dessins maison (petite cuillère, éclair, pépite dorée).
    Ni marteau, ni sucette, ni main, ni « booster ».

---

## 1. Ce que veut le propriétaire

Sa demande, mot pour mot :

> « Je voudrais aussi que tu mettes en place un système de jokers différents qui se gagnent avec
> les points gagnés. Une sorte de boutique. Mais qqch de cohérent. »

Ce qu’il faut savoir de lui et de l’appli :
- Il aime le spectacle. Il vient de demander « plus de spectacle » pour le sucre final.
- Il trouvait les trois étoiles trop dures. Un niveau réussi avec un joker compte normalement.
- L’appli sert en famille : enfants, grands-parents. Un téléphone peut être partagé.
- « Cohérent » veut dire ici :
  - on gagne seulement en progressant (rejouer en boucle ne paie pas) ;
  - un joker rapporte, en moyenne, bien moins qu’il ne coûte, et jamais en boucle : seul le
    record qui monte paie, une fois par niveau. Mesuré sur la v57 (joueur simulé) : une Cuillère
    jouée pour finir un niveau rapporte 6 pépites en moyenne pour 30 ; un Éclair au coup 0 sur
    un niveau déjà réussi, 34 au plus en moyenne pour 60. Une partie chanceuse peut dépasser le
    prix (jusqu’à 45 pour une Cuillère, 79 pour un Éclair au coup 0, contre un record moyen),
    une seule fois, puisque le record monte. Ne promettez donc jamais au propriétaire « un joker
    ne rapporte jamais plus qu’il ne coûte » ;
  - un seul prix par joker, partout et toujours ;
  - rien ne se perd sans effet, rien ne s’obtient sans payer ;
  - tout se lit d’un coup d’œil par un enfant.

Périmètre :
- Bonbons seulement, aventure solo seulement (`state.solo`). Rien en course à plusieurs.
- Lot 1, à livrer : la Petite Cuillère, l’Éclair, le Rab, la tirelire, la Confiserie.
- Lot 2, fait ensuite : le joker d’avant-niveau, la Pochette-surprise (section 12).
- Exclus, avec la vraie raison (ne les proposez pas) :
  - le Tourbillon (mélange payant) : environ 5 fois plus cher par niveau sauvé ;
  - le Passe-passe (échange libre) : même geste qu’un coup normal, armé par mégarde ;
  - « +N coups au départ » : doublon du Rab, sans aucun geste ;
  - vies, cadeaux quotidiens, prix variables, revente, argent réel, monnaie du casino.

---

## 2. Le système en une page

Pour un enfant, en une phrase :

> Chaque fois que vous battez votre record sur un niveau réussi, des pépites tombent dans votre
> tirelire ; à la Confiserie, les pépites s’échangent contre des jokers.

Le détail : 1 pépite = 1 000 points de record. Seul le record qui monte rapporte.

| Joker | Identifiant | Moment | Effet | Prix | Par partie | Stock |
|---|---|---|---|---|---|---|
| la Petite Cuillère | `'cuillere'` | pendant le niveau | croque une case | 30 | 3 | 3 au plus |
| l’Éclair | `'croix'` | pendant le niveau | vide une ligne et une colonne | 60 | 1 | 3 au plus |
| le Rab | `'rab'` | après un échec « à portée » | +5 coups, le niveau reprend | 100 | 1 | ne se stocke pas |

- « Par partie » = par tentative d’un niveau. « Réessayer » ouvre une nouvelle tentative.
- Les prix sont des prix de départ : re-mesurez-les (section 9.3) avant de livrer.
- La Confiserie vend la Cuillère et l’Éclair, au stock. Le Rab s’achète sur place, dans la
  fenêtre d’échec.
- Aucun joker ne dépense de coup. Points, étoiles, records et tirelire comptent normalement.
- Le joueur simulé (`_meilleurCoup`) ne joue jamais de joker. Aucun recalibrage des niveaux.

Le parcours :
1. Niveaux 1 et 2 : on gagne des pépites ; la fenêtre de réussite le montre. Pas de Confiserie.
2. Niveau 3 atteint (`prog.lvl ≥ 3`) : la Confiserie ouvre. Le kit est offert : 1 Cuillère et
   1 Éclair. La fenêtre de réussite du niveau 2 le dit en une ligne (6.7) ; le bouton
   « Confiserie » de la carte palpite avec une pastille « cadeau ».
3. En jeu : une rangée sous le plateau porte « 🗺️ Carte », la Cuillère et l’Éclair.
4. Premier échec « à portée » après l’ouverture : un Rab offert, une seule fois (laissé, il est
   perdu : 6.5).
5. Ensuite : on rachète à la Confiserie ; le Rab se paie dans la fenêtre d’échec.

---

## 3. La tirelire

### 3.1 La monnaie
- L’unité s’appelle la pépite (« 1 pépite », « 12 pépites »). Son dessin est une pastille dorée
  maison, en CSS ou en SVG, dans le style des sprites du jeu. Pas d’emoji pour la pépite.
- Le contenant s’appelle « la tirelire ». Jamais « cagnotte », jamais « jetons » : ce sont les mots
  du casino (`js/wallet.js`, clé `gg-jetons`, écran « Ma cagnotte »).
- La boutique s’appelle « la Confiserie ». Jamais « Boutique » (le mot sert déjà au casino).
- Aucun appel à `GG.wallet`. Les pépites et les jetons du casino ne se mélangent jamais.

### 3.2 La règle de gain (réussites seules)
Le sac garde `rec[L]`, le meilleur score de RÉUSSITE du niveau L, en points (absent = 0).
À une réussite de score S :

```
gain   = floor(max(rec[L], S) / 1000) − floor(rec[L] / 1000)
rec[L] = max(rec[L], S)
pts    = min(9999, pts + gain)
```

- Échec, plateau bloqué, niveau quitté : gain 0, `rec[L]` inchangé.
- Ne lisez jamais `prog.best` pour créditer : `enregistreResultat` le fait monter même sur un échec.
- La règle est idempotente : créditer deux fois le même résultat donne 0 la seconde fois.
- Dix réussites du même niveau rapportent en tout `floor(meilleur score / 1000)`.
- Les points marqués grâce à un joker comptent comme les autres.

### 3.3 Où créditer (code : annexe A, A8 et A9)
- Dans `enregistreResultat` (vers la ligne 2231 à la rédaction), qui tourne dès que l’état passe
  en « result », avant le film du dernier coup. Le sac est écrit AVANT `gg-bonbons-map`.
- Le sac est RELU juste avant d’écrire (deux onglets de l’appli installée peuvent tourner).
  Jamais d’écriture depuis une copie gardée dans la vue.
- `der = { id: res.ts + '-' + L, gain }` garde le dernier crédit, pour réafficher le gain après un
  nouveau rendu. Le code ajoute `der.plein` (1 si le plafond a rogné le gain) et `der.kit` (1 si
  cette réussite a ouvert la Confiserie : la fenêtre de réussite le dit, 6.7).

### 3.4 Plafond et affichage
- Plafond : 9 999 pépites. Au plafond, les boutons d’achat restent normaux ; la ligne « Tirelire
  pleine » remplace la ligne de gain. Gain nul : AUCUNE ligne, jamais « +0 » (détails en 6.6).
- « 🏅 Record du niveau » affiche `rec[L]`. `prog.best` est encore écrit, mais plus affiché.

### 3.5 Les joueurs existants
Clé `gg-bonbons-sac` absente (ou illisible) au premier passage :
- `rec[L] = best[L]` pour chaque niveau qui a au moins 1 étoile ;
- `pts = min(300, Σ floor(best[L] / 1000))` ;
- puis le kit, si `prog.lvl ≥ 3` (1 Cuillère + 1 Éclair au stock) ;
- la clé est créée aussitôt : la migration ne se rejoue pas.
Leurs records datent d’un ancien barème. Le premier rejeu d’un ancien niveau paiera le progrès au
barème du jour. C’est assumé et borné par niveau.

---

## 4. Les jokers, cas par cas

### 4.1 La Petite Cuillère (`'cuillere'`)
Elle croque la case visée. Aucun coup dépensé, `state.n` inchangé.

| Case visée | Effet |
|---|---|
| bonbon ordinaire | croqué (20 points) ; la gelée dessous perd une couche (100) |
| meringue | une couche de moins (60) ; la gelée sous la meringue ne bouge pas |
| bonbon rayé ou enveloppé | il se déclenche, comme pris dans une explosion |
| sucre magique | il croque la couleur la plus présente |
| noisette | REFUSÉ : « La cuillère ne croque pas une noisette. » |
| trou | REFUSÉ : « Choisissez une case du plateau. » |
| case vide sans meringue | REFUSÉ : « Rien à croquer ici. » |

- Une seule vague de joker : `frappe` dans l’argument `prep` d’UN `joueVague`, puis `settleAll`,
  puis `cascade`. Les cascades rapportent ×2, ×3… comme d’habitude.
- Une noisette qui atteint la sortie pendant les chutes est comptée.
- Objectif rempli par la cuillère : réussite et sucre final avec TOUS les coups restants.
- Plus aucun échange après elle : mélange automatique ; si rien n’y fait, « Plateau bloqué ! »
  (le joker est alors consommé). Un refus, lui, ne touche ni l’état ni le sac.
- Limite : 3 par tentative. La 4e est refusée : « Trois cuillères au plus par partie. »

### 4.2 L’Éclair (`'croix'`)
Il vide toute la ligne ET toute la colonne de la case visée, en UNE vague.
- `frappeLigne` et `frappeColonne` dans l’argument `prep` de `joueVague`, avec `st.rows` et
  `st.cols` : `animVague` dessine déjà ces rayons (`.bb-beam`).
- Toute case qui n’est pas un trou peut servir de centre, même une meringue ou une noisette.
- Bonbon touché : croqué, la gelée dessous perd une couche. Meringue : une couche de moins.
  Noisette : reste en place, la gelée dessous perd une couche. Trou : ignoré.
- La case centrale n’est frappée qu’une fois. La vague du joker vaut ×1. Tout spécial touché se
  déclenche en chaîne.
- Points, cascades, objectif rempli, mélange de secours : comme la cuillère.
- Limite : 1 par tentative. Le 2e est refusé : « Un seul Éclair par partie. »
- Classes CSS : préfixe `.bb-jk-` (sauf les modificateurs posés sur une classe `.bb-jk-`, voir
  l’introduction de la section 6). La classe `.bb-eclairs` existe déjà (sucre magique) : ne la
  réutilisez pas pour l’Éclair, ne la renommez pas.

### 4.3 Le Rab (`'rab'`)
+5 coups après un échec. Le niveau reprend exactement où il s’était arrêté : plateau, objectif,
score.
- Proposé seulement si le but est « à portée » à l’échec :
  | Objectif | Condition |
  |---|---|
  | gelée | 3 gelées au plus restantes |
  | meringues | 3 couches au plus restantes |
  | récolte | 15 bonbons au plus manquants, toutes couleurs ensemble |
  | points | 3 000 points au plus manquants |
  | noisettes | jamais |
- Jamais sur un plateau bloqué. Jamais deux fois dans la même tentative.
- Hors portée : pas de bouton ; une ligne grise dit pourquoi (textes en 6.5).
- Plus aucun échange au moment du Rab : on mélange une COPIE du plateau (`copiePlateau`). Si la
  copie a un coup, elle remplace le plateau ; sinon, refus. Le refus ne laisse JAMAIS un état
  modifié : `ctxOf` partage `p.board`, un mélange « pour voir » sur le vrai plateau le modifierait.
- Pas de film : le spectacle se joue dans le gestionnaire (compteur 0 → 5, « +5 » qui s’envole).
- Statistiques : échec, Rab, échec = UNE défaite ; échec, Rab, réussite = une défaite et une
  victoire, assumé (5.6).

### 4.4 Joker au coup 0
Un joker avant le premier échange est AUTORISÉ, et assumé par écrit.
- Un Éclair d’entrée finit parfois d’emblée les niveaux 11 et 21 (sucre final, ★★★). Ce n’est
  pas une boucle rentable : en moyenne, un Éclair au coup 0 rapporte au plus 34 pépites pour 60
  (niveau 23), et une fois le record monté, le rejeu ne paie plus. T13 garde le cas net : contre
  le meilleur score sans joker, une réussite ne rapporte jamais plus que le prix (54 au plus sur
  la v57 avec quatre graines, 60 avec huit). Une partie chanceuse, contre un record moyen, peut
  dépasser le prix une fois (section 1).

---

## 5. Le moteur

Tout le code de cette section est dans l’annexe A. Il a été essayé sur une copie de la v57 (ce
qu’il a passé est écrit en tête de l’annexe). Reprenez-le, relisez-le, adaptez-le à `main` si
`main` a bougé.

### 5.1 Ce qui change dans `js/games/bonbons.js`
| Où (nom) | Quoi | Annexe |
|---|---|---|
| après `finNiveau` (vers 1354) | `JOKERS_ACTIFS`, `JOKERS`, `nbJoue`, `refusJoker`, `horsPortee`, `refusRab`, `finDuCoup` (`finDuCoup` est posée à l’étape 2, le reste à l’étape 3 : section 10) | A1 |
| action `swap` de `apply` (vers 1533) | le bloc de fin solo devient `finDuCoup(state, p, E, rec)` | A2 |
| `apply`, juste avant la ligne `if (state.phase !== 'play') return { ok: false, error: 'La partie n’a pas commencé.' };` (vers 1504, la garde générale, après le bloc `backmap` ; PAS la garde de l’action `go`, vers 1492, qui finit par `'Aucun niveau en cours.'`) | action `rab` | A3 |
| `apply`, juste avant le dernier `Action inconnue.` | action `joker` | A4 |
| `bilan` (vers 1409) | id repris après un Rab | A5 |
| `monteNiveau` (vers 1214 ; la ligne `state.n = 0;` vers 1257), après `state.n = 0;` | `state.jk = {}`, `state.nf = 0`, `state.rabTs = 0` | A6 |
| `loadProg` (vers 1799) | durci | A7 |
| après `loadProg` | la tirelire : fonctions pures, puis `lisSac`, `ecrisSac`, `changeSac` | A8 |
| `enregistreResultat` (vers 2231) | crédit de la tirelire avant la carte | A9 |
| `valeursAvant` (vers 2544) | lit `fx.cout` (absent = 1) | A10 |
| fin du fichier, après `mod._ING = ING;` | exports pour les tests, en deux temps (étapes 3 et 4 de la section 10) | A11 |

### 5.2 Les deux actions
`{ t: 'joker', k: 'cuillere' | 'croix', i: <case 0 à 63>, anim?: false }`
- Validée par `refusJoker(state, p, k, i)` (A1), fonction pure : `null`, ou le message du refus.
  Les messages exacts et leur ordre sont dans A1 ; ceux qui touchent le joueur sont en 4.1 et 4.2.
- `apply` garde sa garde `phase !== 'play'` avant l’action : jeu terminé → « La partie n’a pas
  commencé. ». L’écran, lui, appelle `refusJoker` directement.

`{ t: 'rab' }`
- Placée AVANT la garde générale `phase !== 'play'` (celle qui rend « La partie n’a pas
  commencé. », pas celle de l’action `go`) : elle se joue en phase « result ». Posée avant la
  garde de `go`, elle tomberait dans le bloc de `go` et le Rab ne serait jamais servi
  (`node --check` et les suites existantes passent quand même : seul T11 le voit).
- Validée par `refusRab(state, p)` (A1), fonction pure ; messages exacts dans A1 et en 6.5.
- Plateau sans échange : mélange d’une copie ; si la copie n’a toujours aucun coup, refus « Plateau
  bloqué : pas de Rab possible. », état intact.
- Effet : `state.jk.rab = 1`, `state.rabTs = state.res.ts`, `state.phase = 'play'`,
  `state.res = null`, `p.moves = 5`. `p.fx` ne change pas. `state.intro` reste faux.

### 5.3 Les champs d’état
- `state.jk` : `{ cuillere: n, croix: n, rab: n }`, jokers joués dans la tentative.
- `state.nf` : compteur des films de joker.
- `state.rabTs` : `ts` du résultat repris par le Rab (0 sinon).
- Les trois sont remis à zéro par `monteNiveau` (action `start` : « ↻ Réessayer », « ↻ Rejouer »,
  « Niveau N ▶ »). Ils survivent à la reprise (`gg-partie`). Une ancienne sauvegarde ne les a
  pas : le code les tolère absents (`nbJoue`, `| 0`).
- Le stock et la tirelire vivent dans le sac (section 7), jamais dans l’état.

### 5.4 La fin de coup commune
- Extrayez d’abord le bloc de fin solo de l’action `swap` dans `finDuCoup(state, p, E, rec)` :
  objectif rempli → `sucreFinal` → `finNiveau` ; sinon fin des coups → `finNiveau` ; sinon
  `ensureMoves`, puis `hasMoveE`, sinon « bloqué ». L’action `joker` appelle la même fonction.
- C’est une extraction pure : le comportement ne change pas. Les tests existants doivent passer
  AVANT que vous n’ajoutiez le moindre joker (section 10, étape 2).

### 5.5 Le film d’un joker
- `rec.n = 'j' + state.nf` : un numéro distinct de `state.n`, qui compte les échanges.
  `rendJeu` compare `fx.n` à `V.fxN` par `!==` : n’y faites jamais d’arithmétique.
- `rec.cout = 0` : `valeursAvant` lit `fx.cout` (absent = 1) pour ne pas rembobiner un coup.
- `rec.joker = k`, `rec.kind = 'joker'`, `rec.at = i`. Le Rab, lui, n’a pas de film.
- La première étape `clear` porte `st.joker = k` et `st.at = i` : `animVague` peut y ajouter le
  dessin de la cuillère (section 6.2). Aucune nouvelle sorte d’étape : `joueTimeline` et
  `etapeReduite` jouent le film sans changement.

### 5.6 Le bilan (statistiques de la coque)
`noteBilan` (`js/app.js`, à ne pas toucher) compte un résultat une fois par id, en ne gardant que
le DERNIER id vu. Pour un échec après un Rab, `bilan` rend l’id `rabTs + '-' + lvl`, celui du
premier échec : la défaite n’est pas comptée deux fois. Une réussite garde son propre id.
Le résultat qui suit un Rab a toujours un `ts` plus grand que `rabTs` (dernière ligne de
`finDuCoup`, A1) : deux résultats peuvent tomber dans la même milliseconde (`finNiveau` prend
`Date.now()`) ; sans cette ligne, la réussite après un Rab reprendrait l’id de l’échec, la garde
`V.enregistre === r.ts` de `enregistreResultat` la sauterait, et T11 échouerait une fois sur deux
en Node (mesuré : 9 à 16 réussites sur 25 tombent dans la même milliseconde).

### 5.7 L’interrupteur
- `var JOKERS_ACTIFS = true;` en tête du bloc A1. Les tests l’éteignent par
  `mod._jokersActifs(false)`.
- À `false` : `apply` refuse `joker` et `rab` ; aucune interface de joker ; la tirelire n’est ni
  lue ni écrite ; l’écran garde exactement la disposition d’aujourd’hui (« 🗺️ Carte » dans
  `.bb-lvl-tag`) ; la ligne de record affiche `prog.best` comme aujourd’hui.
  (Disposition et record à `false` : au choix du développeur.)

---

## 6. L’interface

Toutes les classes nouvelles commencent par `.bb-jk-`, sauf les modificateurs toujours posés sur
une classe `.bb-jk-` : `.max` (6.1), `.offert` et `.confirme` (6.5), `.palpite` (6.7). Les textes
ci-dessous sont exacts : collez-les tels quels (pluriels compris ; les nombres, eux, viennent de
la table, voir ci-dessous). Ils sont mis en HTML par
concaténation : passez tout nombre ou nom variable par `GG.esc` ou `nf`.

Les nombres de ces textes (30, 60 et 100 pépites, +5 coups, « 2 sur 3 en stock ») sont ceux de
la table `JOKERS` (`prix`, `coups`) et de `STOCK_MAX` (A1, A8) à la rédaction. L’étape 5
(section 9.3) peut changer les prix AVANT que vous n’écriviez l’écran : le code de l’écran les
lit dans la table (`JOKERS[k].prix`, `JOKERS.rab.coups`, `STOCK_MAX`), jamais en dur (un seul
prix partout), et les tests navigateur aussi, par `GG.byId.bonbons._JOKERS` (N4, N6).

### 6.1 La rangée sous le plateau
- Une rangée unique `.bb-jk-rangee`, large de `var(--bb-w)`, entre `.bb-stage` et `#bb-modal`
  dans `construitJeu` (vers 1950).
- De gauche à droite :
  1. le bouton « 🗺️ Carte » : DÉPLACEZ le bouton existant, avec sa classe `.bb-carte-btn`, son
     `data-a="quitte"` et son `aria-label="Revenir à la carte"` (les tests le cliquent) ;
  2. la Cuillère : `<button class="bb-jk-btn" data-jk="cuillere" aria-pressed="false">` ;
  3. l’Éclair : `<button class="bb-jk-btn" data-jk="croix" aria-pressed="false">`.
- Boutons de 56 px de haut, cibles d’au moins 44 px.
- Chaque bouton de joker porte son dessin (`.bb-jk-ic`), son nom court (« Cuillère »,
  « Éclair ») et une pastille `.bb-jk-pastille` : « ×2 » s’il y en a au stock, sinon le prix avec
  la pépite dessinée (« 30 ») ; « max » si la limite de la partie est atteinte.
- `aria-label`, exact : « Petite Cuillère : 2 en stock » ; stock vide : « Petite Cuillère :
  30 pépites » ; limite : « Petite Cuillère : plus de cuillère dans cette partie ». Pour l’Éclair :
  « Éclair : 1 en stock », « Éclair : 60 pépites », « Éclair : plus d’Éclair dans cette partie ».
- Bouton réellement `disabled` : pendant un film (`V.busy`), pendant l’intro, hors phase « play »,
  limite atteinte. Pas `disabled` faute de pépites : l’appui ouvre la feuille de 6.3, qui dit ce
  qui manque.
- Pendant un film, pendant l’intro et hors phase « play » : `disabled` réel, mais SANS changer
  d’aspect (ni opacité ni gris ; neutralisez aussi le gris du navigateur sur un bouton
  désactivé), sinon la rangée s’éteint et se rallume à chaque coup (un film dure jusqu’à 6,5 s
  avec le sucre final) et un enfant croit que les jokers disparaissent. L’aspect éteint est
  réservé à la limite atteinte : `.bb-jk-btn:disabled { cursor: default; color: inherit; }` et
  `.bb-jk-btn.max { opacity: .45; }` (avec le texte « max »).
- Avant l’ouverture de la Confiserie (`kit` à 0) : la rangée ne porte que « 🗺️ Carte ». Elle
  existe quand même, pour que le plateau ne change pas de taille au niveau 3.
- La ligne au-dessus du plateau (`.bb-lvl-tag`) ne garde que du texte, sur une ligne : au repos,
  le texte actuel (« Niveau N · nom du monde ») ; joker armé, la consigne de visée (6.2).

### 6.2 La visée en deux temps
Le joker armé vit dans la vue : `V.jk` (`null`, `'cuillere'` ou `'croix'`) et `V.vise` (case de
l’aperçu, −1 sinon). Jamais dans l’état.

| Geste | Effet | Son |
|---|---|---|
| toucher un bouton de joker | arme : `aria-pressed="true"`, contour épais, `V.sel = -1`, `marqueSel(V)`, `finIndice(V)`, teinte `.bb-jk-vise` sur le plateau | `toggle` |
| premier toucher d’une case | aperçu : la cuillère se pose sur la case, ou la ligne et la colonne s’allument (`.bb-jk-apercu`) | `tick` |
| second toucher sur la MÊME case, au moins 350 ms après la dernière apparition de l’aperçu (posé ou déplacé) | déclenche le joker | (sons du film) |
| second toucher sur la même case, moins de 350 ms après la dernière apparition de l’aperçu | ignoré : l’aperçu reste | `tick` |
| toucher une autre case | déplace l’aperçu | `tick` |
| retoucher le bouton armé | désarme | `back` |
| toucher hors du plateau | désarme | `back` |
| glisser un bonbon | désarme, puis joue le coup normalement | (son de l’échange) |
| cible refusée | la case tremble (`GG.fx.shake`), le message de `refusJoker` remplace la consigne 1,5 s | `wrong` |

- Consignes de la ligne au-dessus du plateau, exactes :
  - Cuillère armée : « Touchez la case à croquer »
  - Cuillère, aperçu posé : « Touchez-la encore pour croquer »
  - Éclair armé : « Visez une case : ligne et colonne »
  - Éclair, aperçu posé : « Touchez-la encore pour lancer l’Éclair »
- Le refus se vérifie au PREMIER toucher (pas d’aperçu sur une noisette ou un trou).
- Où brancher : dans `brancheEntrees` (vers 2342). Dans `relache`, avant la logique de sélection,
  traitez la visée si `V.jk`. Dans `pointermove`, quand le geste devient un glisser et que `V.jk`
  est armé : désarmez, puis laissez `tente` jouer le coup.
- « Hors du plateau » couvre tout l’écran de jeu, pas seulement `V.root` (`.bb-jeu`
  s’arrête au bas de la rangée : mesuré à 360×640, environ 52 px d’écran restent dessous). Posez
  UN seul écouteur `pointerdown`, en phase de capture, sur `document`, une fois pour tout le
  module (une variable du module pointe la vue armée). Il désarme si la cible n’est ni dans
  `.bb-board` ni un `.bb-jk-btn`, et ne fait rien si rien n’est armé ou si `!V.root.isConnected`.
- Anti-rebond du tir : le second toucher ne déclenche le joker que s’il arrive au moins 350 ms
  après la dernière apparition de l’aperçu (le même délai que le désarmement des fenêtres de
  résultat). Notez l’heure (`Date.now()`) dans la vue à CHAQUE apparition de l’aperçu, y compris
  quand il se déplace sur une autre case : le délai repart de là. (Ne la remettez jamais à 0 :
  la garde disparaîtrait après un déplacement, et toucher une autre case puis la retoucher
  aussitôt tirerait le joker.) Plus tôt, il est ignoré : l’aperçu reste, le son `tick` rejoue.
  Retoucher un bonbon choisi le désélectionne aujourd’hui (`relache`, vers 2402) : sans ce
  délai, un double appui, un doigt qui tremble ou l’habitude du toucher-toucher ferait partir un
  joker armé par mégarde.
- L’aperçu ne ressemble jamais à une sélection : pas de classe `.sel`. La cuillère dessinée couvre
  la case (ou la croix s’allume), ET le plateau porte la teinte `.bb-jk-vise` tant qu’un joker est
  armé. À l’armement, le contour épais du bouton et la teinte du plateau apparaissent dans le
  même instant : le changement se voit là où regarde le joueur, pas seulement dans la ligne du
  haut.
- Risque restant, accepté par écrit : un joueur qui retouche lentement (plus de 350 ms) la case
  de l’aperçu tire le joker. La consigne de visée et la teinte du plateau l’en préviennent.
- Tout rendu hors phase « play », toute fenêtre ouverte, tout film : désarme.
- Dans le film, la première vague (`st.joker`) montre la cuillère qui croque à `st.at`
  (dessin `.bb-jk-ic` posé dans `#bb-fxl`) ; l’Éclair réutilise les rayons `.bb-beam`.

Le gestionnaire, dans cet ordre (le rendu tourne DANS `ctx.act`) :
1. `refusJoker(state, p, k, i)` : refus → tremblement, son, aucun débit.
2. `changeSac(function (sac) { return prendre(sac, k); })` : `null` → on n’envoie rien.
3. `ctx.act({ t: 'joker', k: k, i: i })`.
4. Si `ctx.act` rend `false` : `changeSac(function (sac) { rendre(sac, k); })`.

### 6.3 L’achat en jeu (stock vide)
Le bouton d’un joker sans stock ouvre une feuille de confirmation dans `#bb-modal`
(`V.modalCle = 'achat'`, sur le modèle de `confirmeCarte`), carte `.bb-carte.bb-jk-feuille` :
- Titre (`.bb-carte-lvl`) : « Petite Cuillère » / « Éclair ».
- Assez de pépites :
  - texte : « Plus de cuillère en stock. En acheter une pour 30 pépites ? » /
    « Plus d’Éclair en stock. En acheter un pour 60 pépites ? » ;
  - second texte : « Il vous restera 12 pépites. » (« 1 pépite », « 0 pépite ») ;
  - boutons : `<button class="btn big jeu" data-a="achete">Acheter · 30</button>` (avec la pépite
    dessinée avant le prix) et `<button class="btn" data-a="garde">Garder mes pépites</button>`.
- Pas assez de pépites :
  - texte : « Il vous manque 12 pépites. Chaque record battu remplit la tirelire. » ;
  - un seul bouton : `<button class="btn" data-a="garde">Fermer</button>`.
- « Acheter » : `changeSac(function (sac) { return acheter(sac, k); })` met le joker AU STOCK
  (`null` : rien, la feuille redit ce qui manque), puis le joker est armé et la feuille se ferme.
  Le tir prend ensuite dans le stock, comme toujours. Son `correct`. (`changeSac(f)` appelle
  `f(sac)` avec UN seul argument : ne lui passez jamais `acheter`, `annulerAchat`, `payerRab` ou
  `rembourserRab` directement, leur second argument serait perdu.)
- Noms accessibles : « Acheter » porte `aria-label="Acheter pour 30 pépites"` (60 pour l’Éclair).
- Deux appuis en tout (bouton du joker, puis « Acheter ») : un enfant qui tapote n’achète pas.
- La feuille ne s’ouvre pas pendant un film, ni à la limite de la partie.

### 6.4 La carte et la Confiserie
Sur la carte (`rendCarte`, vers 1858) :
- `.bb-map-bas` devient une rangée : le bouton « Confiserie » à gauche, « Jouer » à droite.
- Le bouton Confiserie, absent avant l’ouverture (`prog.lvl < 3`) :
  - `<button class="bb-jk-conf-btn" aria-label="Confiserie : 42 pépites">`, avec la pépite
    dessinée, « Confiserie » et le solde dessous (« 42 ») ;
  - ce n’est PAS un `.btn`, il n’a PAS de `data-lvl`, et il vient APRÈS « Jouer » dans le DOM
    (ordre visuel par `order` en CSS) : le test qui clique `.bb-map-bas .btn` trouve « Jouer » ;
  - largeur FIXE de 78 px, hauteur 56 px au moins ; le contenu tient sur deux lignes :
    « Confiserie » en 12,5 px, puis la pépite dessinée et le solde. Mesuré dans Chromium à
    360×640 : avec 78 px, « 🍬 Jouer le niveau 9999 » tient sur une ligne (241 px de large, 56 px
    de haut) ; avec un bouton de largeur naturelle (pépite et « Confiserie » sur une ligne, 100 à
    105 px), « Jouer » passe sur deux lignes (74 px de haut) dès le niveau 123, et dès le
    niveau 12 à 105 px ;
  - quand `kit` vaut 1 : `aria-label="Confiserie : 42 pépites, un cadeau vous attend"`.
- « Jouer » garde sa classe, son `data-lvl` et son texte « 🍬 Jouer le niveau N ». Au-delà du
  niveau 9 999 : « 🍬 Niveau N » (place à 360 px).
- Une troisième pastille de tirelire dans `.bb-map-stats` : au choix du développeur.

La fenêtre (ouverte par le bouton, jamais d’elle-même) :
- `.bb-voile` > `.bb-carte.bb-jk-conf` (`role="dialog"`, `aria-label="La Confiserie"`), dans une
  zone de fenêtre que vous ajoutez à la carte (avec `--ma` et `--mb` du monde courant).
- Titre (`.bb-carte-lvl`) « La Confiserie » ; solde : la pépite dessinée et « 42 pépites dans
  votre tirelire » (« 1 pépite… », « 0 pépite… »).
- Première ouverture après le kit (`kit` à 1) : un bandeau, exact, « Bienvenue à la Confiserie !
  Pour commencer, une Petite Cuillère et un Éclair vous ont été offerts. », puis `kit` passe à 2.
  (Ce texte reste vrai si le kit a déjà été joué : « Niveau 3 ▶ » lance le niveau 3 sans
  repasser par la carte, et le joueur ouvre souvent la Confiserie après avoir joué son cadeau.)
- Deux articles `.bb-jk-article`, l’un sous l’autre :
  | | Petite Cuillère | Éclair |
  |---|---|---|
  | mini-schéma 3×3 `.bb-jk-schema` | case du centre croquée | ligne et colonne du milieu allumées |
  | effet, exact | « Croque la case de votre choix. » | « Vide toute une ligne et toute une colonne. » |
  | stock `.bb-jk-stock` | ●●○ avec `role="img"` et `aria-label="2 sur 3 en stock"` | idem |
  | bouton prix `.bb-jk-prix` | pépite + « 30 » | pépite + « 60 » |
- Le bouton prix porte une jauge de remplissage : la part du prix déjà dans la tirelire (pleine
  au-delà du prix). Ce qui manque se voit.
- Sous un bouton désactivé, une ligne `.bb-jk-manque` : « Il manque 12 pépites » ou « Stock plein ».
- Un appui sur un prix actif = un achat, au stock. Le prix s’envole vers les points de stock
  (`GG.fx.flyTo`), le solde décompte (`GG.fx.countUp`), son `correct`.
- Noms accessibles, exacts : prix `aria-label="Acheter une Petite Cuillère : 30 pépites"` /
  `"Acheter un Éclair : 60 pépites"`, avec `aria-describedby` vers sa ligne `.bb-jk-manque` quand
  il est désactivé ; points de stock
  `<span class="bb-jk-stock" role="img" aria-label="2 sur 3 en stock">` (un `aria-label` sur un
  `span` sans rôle n’est pas annoncé de façon sûre).
- Achat : `changeSac(function (sac) { return acheter(sac, k); })`. Un second achat du même
  article moins de 350 ms après le précédent est ignoré (enfant qui tapote).
- Après un achat, et tant que la fenêtre reste ouverte : un bouton
  `<button class="btn link" data-a="annule">Annuler le dernier achat</button>`. Chaque achat fait
  pendant cette ouverture est empilé dans la vue (`V.achats`, liste des identifiants achetés).
  « Annuler le dernier achat » dépile et rembourse exactement le dernier
  (`changeSac(function (sac) { return annulerAchat(sac, k); })`), son `back`. Le bouton reste là
  tant que la pile n’est pas vide, puis disparaît ; la pile est vidée à la fermeture. Si
  `changeSac` rend `null` (le joker a été joué dans un autre onglet), videz la pile et relisez le
  sac. N’affichez JAMAIS ce bouton sans achat dans la pile : `annulerAchat` rembourse n’importe
  quel joker au stock, même ceux du kit (deux appuis de trop changeraient la Cuillère et l’Éclair
  offerts en 90 pépites).
- `.btn.link` ne fait que 40 px de haut (`css/style.css`) : dans `css/games/bonbons.css`,
  `.bb-jk-conf .btn.link { min-height: 48px; }`.
- Une ligne sur le Rab : « Le Rab (+5 coups) se propose après un échec, quand le but est tout
  près : 100 pépites. »
- Pied : « Chaque record battu remplit la tirelire. », puis
  `<button class="btn" data-a="ferme">Fermer</button>`.
- Hauteur : `max-height: calc(100dvh - 36px)` et `overflow-y: auto`, par sécurité.
- `rendCarte` reconstruit tout le HTML. Mettez à jour le bouton et les pastilles EN PLACE après un
  achat, sans rappeler `rendCarte` (il referait défiler la carte).

### 6.5 La fenêtre d’échec et le Rab
Dans `modaleResultat` (vers 2241), pour un échec qui n’est pas un plateau bloqué, après
l’ouverture de la Confiserie (`kit ≥ 1`) :

| Cas | Ce qui s’affiche |
|---|---|
| Rab offert (`rabOffert` à 0, `refusRab` nul) | AU-DESSUS de « Réessayer » : `<button class="bb-jk-rab offert" data-a="rab">Le Rab : +5 coups · Offert</button>`, doré |
| Rab payant (`rabOffert` à 1), assez de pépites | SOUS « Réessayer » : `<button class="btn bb-jk-rab" data-a="rab">Le Rab : +5 coups · 100</button>` (pépite dessinée avant 100) |
| pas assez de pépites | ligne grise `.bb-jk-rab-non` : « Le Rab coûte 100 pépites : il vous en manque 34. » |
| hors portée | ligne grise : « Le Rab se propose quand le but est tout près. » |
| niveau à noisettes | ligne grise : « Pas de Rab sur les niveaux à noisettes. » |
| Rab déjà servi | ligne grise : « Rab déjà servi pour cette partie. » |

Un seul cas s’affiche : le premier vrai, dans cet ordre.
1. Plateau bloqué, ou Confiserie pas encore ouverte (`kit` à 0) : ni bouton, ni ligne.
2. `refusRab(state, p)` non nul : une ligne grise, qui est le message même de `refusRab` (hors
   portée, noisettes, Rab déjà servi ; « Rien à reprendre. », partie sans objectif : ni bouton,
   ni ligne).
3. `rabOffert` à 0 : le Rab offert, seul (ni Rab payant, ni ligne « il vous en manque » à côté :
   jamais deux boutons de Rab, un Rab gratuit ne se paie pas 100 pépites par mégarde).
4. Assez de pépites (`pts` ≥ prix du Rab) : le Rab payant.
5. Sinon : la ligne « Le Rab coûte 100 pépites : il vous en manque N. ».

- « ↻ Réessayer » (`data-a="retry"`) reste le premier gros bouton (`.btn.big`). Le Rab offert
  n’est pas un `.btn.big` : il a son propre style doré.
- Rab payant, deux appuis : le premier change le texte en « Confirmer · 100 » (classe
  `.confirme`) ; sans second appui, il revient seul à « Le Rab : +5 coups · 100 » après 4 s ; le
  second appui paie et joue. Rab offert : un seul appui (il est gratuit).
- Rab payant : le second appui ne compte que s’il arrive au moins 500 ms après le premier (le
  texte « Confirmer · 100 » doit avoir été visible). Plus tôt, il est ignoré : aucun son, aucun
  débit. Le désarmement de 350 ms déjà en place ne joue qu’à l’ouverture de la fenêtre (vers
  2307), jamais entre deux appuis : sans ce délai, un double appui paie 100 pépites. Le minuteur
  qui remet « Le Rab : +5 coups · 100 » après 4 s vérifie `isConnected`.
- Gestionnaire, exact (offert ou payant ; `offert` est ce que le bouton affichait) :
  ```js
  var offert = bouton.classList.contains('offert');
  if (refusRab(s, p)) return;
  var pris = changeSac(function (sac) { return payerRab(sac, offert); });
  if (!pris) { /* offre déjà prise dans un autre onglet, ou pépites insuffisantes : relisez le sac, redessinez la fenêtre */ return; }
  if (ctx.act({ t: 'rab' }) === false) {
    // apply peut refuser alors que refusRab était nul (plateau sans échange, même mélangé) :
    // la coque montre alors un toast ; on rend exactement ce qui a été pris
    changeSac(function (sac) { rembourserRab(sac, offert); });
  }
  ```
  Ne passez jamais `payerRab` ou `rembourserRab` directement à `changeSac` : `changeSac(f)`
  appelle `f(sac)` avec un seul argument, `offert` vaudrait `undefined` (le Rab offert serait
  payé 100 pépites, ou ne ferait rien sous 100 ; son remboursement verserait 100 pépites jamais
  payées).
- Noms accessibles, exacts : Rab payant `aria-label="Le Rab : 5 coups de plus pour 100 pépites"`,
  puis `"Confirmer le Rab : 100 pépites"` ; Rab offert
  `aria-label="Le Rab offert : 5 coups de plus"`.
- Le Rab offert ne paraît qu’une fois : au premier échec « à portée » après l’ouverture (décision
  arrêtée). Pris, `rabOffert` passe à 1 (`payerRab`). Laissé, il est perdu : si le joueur quitte
  cette fenêtre par « ↻ Réessayer » (`data-a="retry"`) ou « 🗺️ Carte » (`data-a="map"`) alors
  qu’elle montrait le Rab offert, le gestionnaire de ce bouton fait d’abord
  `changeSac(function (sac) { if (sac.rabOffert) return false; sac.rabOffert = 1; })`, puis
  envoie son action (le rendu tourne dans `ctx.act`). Un nouveau rendu ou une reprise de la MÊME
  fenêtre remontre l’offre : c’est le même échec. Joueur sorti par le menu de la coque, sans
  jamais revenir à cette fenêtre : l’offre reviendra au prochain échec à portée (rare, accepté).
  Jamais d’autre Rab offert.
- Après le Rab, la fenêtre se ferme d’elle-même (`modales` voit `res` nul). Le gestionnaire joue
  alors le spectacle : le compteur `#bb-coups` défile de 0 à 5 (`GG.fx.countUp`), un « +5 »
  s’envole (`GG.fx.floatText`), son `reveal`.
- Les boutons héritent du désarmement de 350 ms déjà en place.
- Plateau bloqué, ou Confiserie pas encore ouverte : ni bouton, ni ligne.

### 6.6 La fenêtre de réussite
- Une ligne `.bb-jk-gain` sous le score : la pépite dessinée et « +12 pépites dans votre
  tirelire » (« +1 pépite dans votre tirelire »).
  - Minutage (fenêtre fraîche) : la ligne `.bb-jk-gain` est dans le HTML, mais en
    `visibility: hidden` jusqu’à son tour, APRÈS la dernière étoile : départ à
    `520 × r.stars + 400` ms (les étoiles tombent à 520, 1 040 et 1 560 ms, chacune avec le son
    `coin`, vers 2283). Alors la ligne apparaît, une pépite vole du score vers elle
    (`GG.fx.flyTo`, 500 ms), puis le nombre défile de 1 au gain (`GG.fx.countUp`, 600 ms). Jamais
    « +0 » à l’écran ; le mot garde l’accord du gain final (« +1 pépite », « +12 pépites »). À
    l’arrivée, son `coin` avec `pitch: 1.6` : les étoiles jouent `coin` à 1 ; 1,12 ; 1,24, la
    pépite s’entend à part.
  - Comme pour les étoiles, chaque minuterie vérifie `isConnected` : rien ne vole ni ne sonne si
    le joueur a déjà quitté la fenêtre.
  - Animations réduites : la ligne est visible tout de suite, valeur finale, sans vol ni défilement.
  - « Tirelire pleine » : même moment, sans vol ni défilement, même son.
  - À la reprise ou après un nouveau rendu (fenêtre pas « fraîche », même test `frais` que le
    score) : la valeur finale, sans animation ni son.
  - La valeur vient de `sac.der` quand `der.id === res.ts + '-' + lvl`. Sinon, aucune ligne.
- Gain nul : AUCUNE ligne. Gain rogné par le plafond (`der.plein`) : la ligne `.bb-jk-plein`
  « Tirelire pleine » à la place.
- « 🏅 Record du niveau : N » affiche `rec[L]` lu dans le sac. `rec[L]` à 0 (jamais réussi) :
  pas de ligne de record (au choix du développeur).
- Le son `win` et les étoiles restent tels quels. Un seul son par évènement.

### 6.7 La découverte
- Aucune fenêtre ne s’ouvre d’elle-même.
- La réussite qui ouvre la Confiserie (le crédit qui a fait passer `kit` de 0 à 1, en pratique
  celle du niveau 2 ; le code de A9 la marque `der.kit = 1`) : dans SA fenêtre de réussite, une
  ligne `.bb-jk-ouvre`, exacte, « 🎁 La Confiserie ouvre : un cadeau vous attend ! ». Elle
  apparaît après la ligne de gain, avec le son `bell` (sans animation en animations réduites).
  C’est une ligne dans une fenêtre déjà ouverte, pas une fenêtre de plus. Elle ne s’affiche que
  si `der.id === res.ts + '-' + lvl` et `der.kit === 1`.
- Sur la carte : le bouton Confiserie porte une pastille `.bb-jk-cadeau` « cadeau » et palpite
  (classe `.palpite`) tant que `kit` vaut 1.
- Données qui arrivent loin (niveau 41 sans sac, par exemple) : un seul cadeau, la même pastille,
  le même bandeau de bienvenue. Jamais une suite de fenêtres.
- Démonstration du geste : une par partie au plus. D’abord la Cuillère, à la première partie où
  elle est au stock ; l’Éclair à la partie suivante où il est au stock (le kit met les deux au
  stock en même temps : jamais deux démonstrations dans la même partie).
  - Déclencheur : l’action `go` réussie depuis le bouton « Jouer ! » de l’intro. Jamais à la
    reprise d’une partie (aucune intro n’y est fermée ; les tests navigateur reprennent presque
    tout par `scenario`).
  - Elle montre le VRAI geste, en trois temps : le bouton du joker prend son contour d’armement ;
    la cuillère fantôme (`.bb-jk-fantome`) se pose sur une case près du centre (l’aperçu, son
    `tick`) ; 400 ms plus tard, elle tape une seconde fois et la case brille. Pour l’Éclair :
    bouton armé, croix en aperçu sur une case du centre, puis la croix brille plus fort au second
    temps. Aucun bonbon ne bouge, rien n’est débité, 2,5 s au plus.
  - Case montrée : fixe, le bonbon ordinaire le plus proche du centre (case 27, puis 28, 35,
    36…), sans tirer dans le hasard du jeu (`rnd`/`ri` interdits : le test du sucre final fixe
    ce hasard et attend un film identique ; `Math.random` seulement pour un décor).
  - Elle ne bloque rien : `V.busy` reste faux ; ses éléments ont `pointer-events: none` et vivent
    dans `#bb-fxl` ou en `position: fixed` (jamais sous la rangée : la page ne doit pas grandir).
    Le premier toucher l’arrête ET compte normalement (choix d’un bonbon, échange).
  - Ensuite, le bit du joker passe dans `sac.demo` (1 = Cuillère, 2 = Éclair) par `changeSac`.
  - Animations réduites (`GG.fx.reduced()`) : pas de démonstration animée (`GG.fx.pulse` n’y fait
    qu’un creux d’opacité de 120 ms, et le CSS global ramène toute animation à 0,01 ms). À la
    place, le bouton du joker porte un contour doré fixe et une pastille « nouveau » (classe
    `.bb-jk-nouveau`, sans aucune animation) jusqu’au premier armement de ce joker. La ligne
    au-dessus du plateau affiche 3 s, exact : « Nouveau : touchez Cuillère, puis deux fois une
    case » / « Nouveau : touchez Éclair, puis deux fois une case » (307 et 295 px mesurés : une
    ligne dès que `--bb-w` ≥ 316 px, car `.bb-lvl-tag` a `padding: 0 4px` et le CSS global est en
    `box-sizing: border-box` : la place utile vaut `--bb-w` − 8 px). Le bit de `sac.demo` passe
    au premier armement. Sur la carte, le bouton Confiserie garde un contour doré fixe tant que
    `kit` vaut 1 (la palpitation y est neutralisée par le CSS global).
  (Champ `demo` dans le sac : au choix du développeur.)

### 6.8 Règles du jeu et « Quitter le niveau ? »
- Ajoutez à `mod.regles` (vers 1378) un sixième paragraphe, exact :
  `<p><strong>🥄 Les jokers :</strong> chaque record battu sur un niveau réussi remplit votre tirelire de pépites (1 pépite pour 1 000 points de record). À la Confiserie, échangez-les contre une Petite Cuillère, qui croque la case de votre choix, ou un Éclair, qui vide une ligne et une colonne. Après un échec, quand le but est tout près, le Rab offre 5 coups de plus.</p>`
  Dans cette chaîne, « 1 000 » s’écrit avec l’espace fine insécable U+202F (caractère collé
  ci-dessus, ou `1\u202F000`), comme « 1 000, 1 100, 1 200 » du paragraphe 🍬 Sucre final et
  comme `nf` : avec une espace ordinaire, « 1 » et « 000 » peuvent se séparer en fin de ligne.
- Dans `confirmeCarte` (vers 2315), si `state.jk` compte une cuillère ou un Éclair joué, ajoutez
  la ligne « Les jokers déjà joués ne sont pas rendus. » (au choix du développeur).

### 6.9 Accessibilité, sons, retour Android
- Vrais `<button>`, `disabled` réel, `aria-pressed` pour le joker armé, `aria-label` avec stock et
  prix (6.1), focus visible, cibles ≥ 44 px.
- Jamais la couleur seule : l’état armé a un contour ET `aria-pressed` ; la limite a le texte
  « max » ; le manque a son texte.
- Animations réduites (`GG.fx.reduced()`) : aucun vol, aucun défilement de nombre, valeurs
  finales posées tout de suite ; les films de joker passent par `etapeReduite` comme les autres.
- Sons (`GG.sfx.play`, liste de `docs/V2-GUIDE.md` §3) : armer `toggle` (jamais `select` : ce
  son veut dire « bonbon choisi » en toucher-toucher, vers 2405, et la rangée est à 8 px sous la
  dernière rangée de bonbons ; aucun geste de Bonbons n’utilise `toggle`) ; aperçu `tick` ;
  désarmer et annuler `back` ; refus `wrong` ; achat `correct` ; gain de pépites `coin` avec
  `pitch: 1.6`, après les étoiles (6.6) ; ouverture de la Confiserie `bell` ; Rab `reveal`. Un
  seul son par évènement. (Choix des sons : au choix du développeur, sauf `select` pour armer.)
- Vibrations (`GG.haptic`) : armer `'select'`, refus `'light'`.
- La pépite dessinée porte toujours `aria-hidden="true"` : chaque bouton qui affiche un prix a
  un `aria-label` qui nomme l’unité et l’article (6.3, 6.4, 6.5) ; sinon un lecteur d’écran
  annonce « 30 » ou « Acheter · 30 ».
- Bouton retour d’Android : il ouvre le menu de la coque (`onRetour` est dans `js/app.js`,
  réservé). Il ne désarme pas un joker et ne ferme pas la Confiserie. C’est accepté par écrit,
  comme pour les autres fenêtres du jeu.

### 6.10 La mise en page à 360 px
- La constante de `--bb-w` (`.bb-jeu`, vers la ligne 13 de `css/games/bonbons.css`, écrite deux
  fois : `100vh` puis `100dvh`) se fixe PAR LE TEST NAVIGATEUR, pas par calcul.
- Exigences (tests N1 et N2) : aucun défilement de page à 360×640 ni à 360×616 (appli installée
  sous la barre d’état) ; bonbons d’au moins 40 px à 360×640 ; à 360×600, 24 px de défilement au
  plus ; sous 600 px de haut, rien n’est exigé (léger défilement accepté par écrit).
- Méthode : partez de la constante actuelle (200) et augmentez-la jusqu’à ce que N2 passe ; puis
  vérifiez N1. Elle n’agit que si la hauteur limite le plateau : à 360×616, au-delà d’environ
  272 (estimation : la bonne valeur est sans doute vers 275 à 280 ; le test décide).
- Mesure du dossier d’étude (rangée unique, constante 200) : bas de la rangée à 588 px (un
  objectif) ou 598 px (trois objectifs) à 360×640 ; défilement 0 ou 2 px à 360×616 ; 8 ou 18 px à
  360×600. « Visez une case : ligne et colonne » mesure 204 px sur 344 : vérifiez les autres
  consignes au test N3.

---

## 7. Les données

### 7.1 La clé `gg-bonbons-sac`
```
localStorage['gg-bonbons-sac'] = {
  v: 1,
  pts: 0..9999,                      // pépites
  rec: { '<niveau>': points },       // record de RÉUSSITE par niveau, en points
  stock: { cuillere: 0..3, croix: 0..3 },
  kit: 0 | 1 | 2,                    // 0 rien · 1 kit donné, pas encore vu · 2 vu
  rabOffert: 0 | 1,                  // 1 : Rab offert pris, ou laissé (6.5)
  demo: 0..3,                        // démonstrations vues (1 cuillère, 2 Éclair)
  der: null | { id: '<ts>-<niveau>', gain: 0..9999, plein: 0 | 1, kit: 0 | 1 }
}
```
`kit` sur trois valeurs, `demo`, `der.plein` et `der.kit` : au choix du développeur (ajouts au
format arrêté).

### 7.2 Lecture et écriture
- Lecture validée champ par champ par `normaliserSac` (modèle : `js/wallet.js`) :
  - entiers finis, bornés ; `"7"` devient 7 ; tout le reste prend la valeur basse ;
  - clés de niveau par l’expression `/^[1-9]\d{0,5}$/`, avec `hasOwnProperty` ;
  - stock par liste blanche (`cuillere`, `croix`) ;
  - `der.id` : chaîne de 40 caractères au plus ;
  - les champs inconnus tombent.
- Écriture sous `try/catch` (`ecrisSac` rend vrai ou faux). `lisSac` : clé absente ou illisible
  → migration (3.5), kit si `prog.lvl ≥ 3`, écriture aussitôt. Clé lisible mais `kit` à 0 alors
  que `prog.lvl ≥ 3` (sac créé au niveau 1 puis carte écrite plus loin, comme dans les tests
  navigateur, ou écriture du sac ratée à la réussite du niveau 2) → le kit, écrit aussitôt
  (A8). L’ouverture n’a donc qu’un critère, `prog.lvl ≥ 3` (décision arrêtée) : après toute
  lecture, `kit ≥ 1` en découle, et le bouton Confiserie (6.4), la rangée de jokers (6.1) et le
  Rab (6.5) apparaissent ensemble.
- `changeSac(f)` : relire, appliquer `f`, écrire, dans le même tour. `f` rend `false` pour
  renoncer. Rend le sac écrit, ou `null`. Un débit qui ne s’écrit pas = l’action n’est pas
  envoyée.
- Pour l’affichage, la vue peut garder une copie du sac (`V.sac`), relue à chaque écran et après
  chaque `changeSac`. Jamais de lecture dans `peintHud` (appelée à chaque étape de film).
- Fonctions pures exposées pour les tests : `mod._sac` = `normaliser`, `crediter`, `prendre`,
  `rendre`, `acheter`, `annuler`, `payerRab`, `rembourserRab`, `ouvrir`, `migrer`, `vide`.

### 7.3 `loadProg` durci
- `"7"` devient 7 (aujourd’hui `"7" >= 1` passe, puis `lvl === prog.lvl` échoue et la progression
  se bloque) ;
- jamais d’écriture en lisant ;
- les clés inconnues restent (le code les renvoie telles quelles à `saveProg`).

---

## 8. Les pièges connus

1. `ctxOf` (vers 49) partage `p.board` : tout mélange « pour voir » se fait sur
   `copiePlateau(p)`. Sinon un Rab refusé laisse un plateau mélangé.
2. Le rendu tourne DANS `ctx.act` (`miniApplyAuthority` → `miniAfterChange` dans `js/app.js`).
   Quand `ctx.act` rend la main, le DOM est déjà neuf : relisez vos éléments après coup.
3. Sur un refus, la coque affiche un toast avec `res.error`. L’écran appelle donc `refusJoker` /
   `refusRab` AVANT `ctx.act`, et montre son propre refus (tremblement), sans toast.
4. `rendJeu` appelle `enregistreResultat` AVANT `if (V.busy) return` : le crédit tombe tout de
   suite ; l’AFFICHAGE du gain attend la fenêtre de réussite. `enregistreResultat` se protège par
   `V.enregistre === r.ts` ; après un Rab, le second résultat a toujours un autre `ts` : la
   dernière ligne de `finDuCoup` (A1) le garantit, même dans la même milliseconde (5.6).
5. L’action `start` est refusée pendant une partie (« Un niveau est déjà en cours. ») :
   « Réessayer » ne vient que de la fenêtre de résultat.
6. `bilan` rend `null` pour un plateau bloqué avant tout échange (`state.n` à 0). Un joker joué au
   coup 0 qui mène à « Plateau bloqué ! » ne compte donc pas dans les statistiques : rare, accepté.
7. Le test navigateur clique `.bb-map-bas .btn` pour « Jouer », et `.bb-carte .btn:not(.big):not(.link)`
   prend toute la largeur (vers la ligne 288 du CSS) : le bouton Confiserie et les boutons prix
   ne sont pas des `.btn` ; le Rab payant, lui, en est un (pleine largeur voulue).
8. `testBonbons` efface `gg-bonbons-map` et `gg-partie` au départ : effacez aussi
   `gg-bonbons-sac`, sinon un essai pollue le suivant.
9. Les tests qui écrivent `{ lvl: 75, … }` ou `{ lvl: 41, … }` dans `gg-bonbons-map` : à la
   lecture suivante, `lisSac` donne le kit s’il ne l’a pas encore été (`lvl` 41, contexte neuf :
   sac absent, migration ; `lvl` 75 : sac déjà créé par les niveaux joués plus haut dans
   `testBonbons`, kit donné par `ouvrir` s’il était à 0, A8). La rangée porte alors la Cuillère
   et l’Éclair. Vérifiez que leurs contrôles de taille restent vrais.
10. Aucun tirage de hasard en plus quand aucun joker n’est joué : les tests à graine fixe en
    dépendent (T15). Le mélange du Rab tire du hasard, mais seulement quand un Rab est servi.
11. L’appli sauvegarde la partie 250 ms après chaque action. Appli tuée dans ces 250 ms : le joker
    est perdu, jamais gagné. Accepté.
12. Les classes `.bb-eclairs` (sucre magique) et `.bb-beam` (rayons) existent : préfixez tout le
    neuf par `.bb-jk-` (sauf les modificateurs `.max`, `.offert`, `.confirme` et `.palpite`,
    toujours posés sur une classe `.bb-jk-`).
13. T13 (Éclair au coup 0) a peu de marge sur la base : 54 pépites au plus pour un prix de 60
    (annexe B). Le prix de l’Éclair ne descend jamais sous ce maximum (9.3, planchers) ;
    relancez T13 après tout changement de prix.
14. `changeSac(f)` appelle `f(sac)` avec UN seul argument. `acheter(sac, k)`,
    `annulerAchat(sac, k)`, `payerRab(sac, offert)` et `rembourserRab(sac, offert)` en attendent
    deux : enveloppez-les toujours (`changeSac(function (sac) { return acheter(sac, k); })`).
15. `annulerAchat` rembourse n’importe quel joker au stock, même ceux du kit : seule la vue
    (pile `V.achats`, 6.4) décide qu’il y a un achat à annuler.

---

## 9. Les tests

### 9.1 Tests CI : `tests/test_newgames.js`
C’est la seule suite Bonbons lancée par `.github/workflows/tests.yml` et `pages.yml` : ces tests
bloquent la mise en ligne. Ajoutez-les dans la section « --- Bonbons --- », avant
« --- Discussion --- », avec la fonction `check(nom, condition, info)` du fichier.
Pour T12, posez un `global.localStorage` factice dans un bloc, puis retirez-le
(`delete global.localStorage`) : les autres sections n’en ont pas.

Rejeu d’un film en Node (T10, T16). Le dépôt n’a aucune aide de rejeu en Node : seul le
navigateur compte `_bb.ecarts`. Jouez avec `anim` absent (avec `anim: false`, il n’y a pas de
film), puis :
```js
// rejoue un film (p.fx) depuis fx.before ; vrai s'il retombe exactement sur p.board
function filmJuste(p) {
  const fx = p.fx, pos = {};
  fx.before.b.forEach((x, i) => { if (x) pos[x[0]] = i; });
  const ou = i => Object.keys(pos).find(id => pos[id] === i);
  fx.steps.forEach(st => {
    if (st.k === 'swap' && st.kind === 'match') { const a = ou(st.a), b = ou(st.b); pos[a] = st.b; pos[b] = st.a; }
    else if (st.k === 'clear') { st.pops.forEach(pp => { delete pos[pp[1]]; }); st.born.forEach(bn => { pos[bn[1]] = bn[0]; }); }
    else if (st.k === 'fall') st.ticks.forEach((mv, t) => {
      mv.forEach(m => { pos[m[0]] = m[2]; });
      st.spawns.forEach(sp => { if (sp[3] === t) pos[sp[0]] = sp[4]; });
    });
    else if (st.k === 'exit') st.ingr.forEach(x => { delete pos[x[1]]; });
    else if (st.k === 'shuffle') st.to.forEach(x => { pos[x[0]] = x[1]; });
  });
  const g = new Array(64).fill(null);
  for (const id in pos) { if (g[pos[id]] !== null) return false; g[pos[id]] = +id; }
  return g.every((id, i) => id === (p.board[i] ? p.board[i].id : null));
}
```
(Les étapes `recolor`, `final` et `bouquet` ne déplacent aucun bonbon ; un échange `combo`,
`bomb` ou `wipe` ne déplace rien non plus : `joueEchange` n’échange les cases que pour
`match`. Cette fonction est du code de test, pas du jeu : les flèches y sont permises, comme
dans le reste de `tests/test_newgames.js`. Contre-épreuve conseillée : retirez du film sa
dernière étape `fall` qui déplace un bonbon ; `filmJuste` doit alors rendre `false`, sauf si un
mélange (`shuffle`) la suit : il replace les bonbons et peut masquer l’oubli (sautez ces films).
Ne retirez pas simplement la dernière étape : un film qui finit en sucre final se termine par
`bouquet`, qui ne déplace rien, comme `final` et `recolor` ; amputé de cette étape-là, le film
reste juste, et c’est normal. C’est le cas de l’exemple de T10.)

| N° | Ce qui est vérifié |
|---|---|
| T1 | crédit idempotent : le même résultat crédité deux fois donne 0 la seconde fois |
| T2 | un échec verse 0 et ne change pas `rec`, même avec un score plus haut que le record |
| T3 | dix réussites du même niveau : la somme des gains = `floor(meilleur / 1000)` |
| T4 | `prendre` puis `rendre` = sac identique (JSON) ; `acheter` puis `annuler` = sac identique ; `payerRab(sac, false)` puis `rembourserRab(sac, false)` = sac identique ; `payerRab(sac, true)` puis `rembourserRab(sac, true)` = sac identique. Partez d’un sac où chaque opération réussit, par exemple `mod._sac.normaliser({ v: 1, pts: 200, stock: { cuillere: 1, croix: 1 }, rabOffert: 0 })`, et vérifiez aussi que la première opération de chaque paire rend `true` (depuis `vide()`, `prendre` échoue mais `rendre` ajoute 1 : le contrôle casserait sur un code juste) |
| T5 | plafonds : 9 999 pépites (`der.plein` à 1 quand le gain est rogné) ; stock 3 ; le Rab et un identifiant inconnu ne s’achètent pas ; pas assez de pépites = refus ; `payerRab(sac, true)` deux fois : la seconde rend `false` et ne change rien (le Rab offert ne se prend qu’une fois) ; un Rab offert ne touche jamais `pts` ; `payerRab(sac, false)` à 99 pépites rend `false`, sac identique |
| T6 | migration : seuls les niveaux à ≥ 1 étoile ; `pts` plafonné à 300 ; somme exacte sous 300 ; kit une seule fois, à partir de `prog.lvl` 3 |
| T7 | `normaliser` sur des données abîmées (chaînes, négatifs, `NaN`, géants, clés `'0'`, `'x'`, `'1234567'`, `__proto__`, stock inconnu, `der.id` trop long) : jamais d’exception, valeurs bornées, champs inconnus retirés. Construisez ces données par `JSON.parse('…')` : un littéral `{ '__proto__': 9 }` change le prototype au lieu de créer la clé, et le cas ne serait pas testé. JSON n’a pas de `NaN` (`JSON.parse` lèverait une erreur) : ajoutez-le ensuite, en JavaScript, sur l’objet obtenu (`d.pts = NaN; d.rec['15'] = NaN;`) |
| T8 | refus SANS mutation (`JSON.stringify(state)` identique avant et après) : noisette pour la cuillère, trou pour les deux, `i` hors bornes ou non entier, joker inconnu, intro, course à plusieurs, interrupteur éteint, Rab en jeu, Rab hors portée (3 500 points manquants), Rab sur un niveau à noisettes, Rab quand même le mélange échoue (recette ci-dessous) |
| T9 | limites : la 4e cuillère et le 2e Éclair refusés sans mutation ; le 2e Rab refusé ; `start` depuis le résultat remet `jk`, `nf` et `rabTs` à zéro |
| T10 | effets : cuillère sur gelée (une seule vague `st.joker`, bonbon croqué, gelée −1), sur meringue (−1 couche), sur un rayé (il se déclenche), sur un sucre magique (`st.eats`) ; Éclair (ligne et colonne dans la première vague, la noisette reste, gelée de la ligne et de la colonne −1) ; aucun coup dépensé ; `state.n` inchangé ; film `'j1'`, `cout` 0 ; `filmJuste(p)` ; `valeursAvant(s, p, p.fx).moves === p.moves` tant que la phase reste « play » ; si le joker a fini le niveau (sucre final), `=== p.fx.bonusMoves` (p.moves vaut alors 0 ; exemple : niveau 11, graine 511000, Éclair sur la case 24) |
| T11 | Rab : +5 coups, phase « play », plateau identique ; plateau sans coup mélangé puis servi ; bilan : échec, Rab, échec = même id ; échec, Rab, réussite = autre id, issue « gagne », et `res.ts > rabTs` |
| T12 | lecture et écriture (localStorage factice) : sac absent → migration, kit, clé écrite ; `enregistreResultat({}, state)` crédite le sac ; un second appel ne crédite rien ; la carte garde ses clés inconnues ; `"7"` devient 7 (`loadProg` n’est pas exporté, et `_lisSac` ne le voit pas, puisque `"7" >= 3` est vrai en JavaScript : carte `{ lvl: "7", stars: {}, best: {} }`, puis `mod._enregistreResultat({}, réussite du niveau 7)` : `gg-bonbons-map` doit passer à `lvl` 8 ; avec l’ancien `loadProg`, `7 === "7"` est faux et la carte reste bloquée) ; un sac lisible à `kit` 0 avec une carte à `lvl` 5 : `mod._lisSac()` donne le kit (`kit` 1, une Cuillère et un Éclair de plus au stock) et l’écrit ; une clé illisible donne un sac MIGRÉ depuis `gg-bonbons-map`, comme une clé absente, et non `vide()` (vérifiez `v === 1`, des champs bornés et la clé réécrite) ; deux onglets : après un premier `mod._lisSac()`, écrivez directement dans le `localStorage` factice le même sac avec `pts + 50` et `stock.croix` à 3 (ce qu’aurait fait l’autre onglet), puis `mod._enregistreResultat({}, réussite)` sur un niveau dont le record monte : le sac écrit vaut `pts + 50 + gain` et `stock.croix` reste 3 (un sac gardé en mémoire ferait échouer ce contrôle) ; la réussite du niveau 2 qui ouvre la Confiserie a `der.kit === 1`, la suivante `der.kit === 0` |
| T13 | Éclair au coup 0 jamais rentable (ci-dessous) |
| T14 | sentinelle de revenu (ci-dessous) |
| T15 | garde du hasard (ci-dessous) |
| T16 | marche au hasard : 5 000 actions mêlant échanges, jokers (cases au hasard) et Rab, sur une vingtaine de niveaux ; aucun refus ne mute l’état, aucun alignement en attente en phase « play », identifiants uniques, `p.moves ≥ 0`, `filmJuste(p)` après chaque action acceptée qui a produit un film (`anim` absent) |

Recette de T8, « Rab quand même le mélange échoue » : prenez un objectif à portée, sinon
`horsPortee` refuse AVANT le mélange et la branche du mélange impossible n’est jamais touchée
(un plateau tout en meringue sur un niveau à meringues laisse 62 couches : hors portée). Sur
un niveau 1 en jeu : `st.goal = { k: 'score', n: p.score + 2000 }`, `st.phase = 'result'`,
`st.res = { won: false, stars: 0, score: p.score, lvl: 1, left: 2000, ts: 1, bonusCoups: 0,
bonus: 0 }`, puis `p.block[i] = 1` et `p.board[i] = null` partout sauf deux cases (0 et 63).
Attendu : `_refusRab` nul, mais `apply` rend « Plateau bloqué : pas de Rab possible. » et le JSON
est identique.

Les trois tests chiffrés partent tous d’un état solo comme la section existante :
`bonbons.create(['Solo'])`, `_setRandom(_mulberry(graine))`, puis `{ t: 'start', lvl }` et
`{ t: 'go' }`. Le joueur simulé joue `_meilleurCoup` à chaque coup, avec `anim: false`.
- T14, sentinelle de revenu (casse si le barème bouge), comptée par la règle de la tirelire :
  huit campagnes, c de 0 à 7. Dans chaque campagne, chaque niveau L de 1 à 60 est joué sans
  joker par le joueur simulé, tentative a = 0, 1, 2… (200 au plus), graine
  `9000000 + 100000 × c + 1000 × L + a`, jusqu’à la première réussite. Chaque résultat, échec
  compris, passe par `mod._sac.crediter` sur le sac de la campagne (`mod._sac.vide()`, un `ts`
  unique par résultat) ; contrôlez au passage qu’un échec verse 0 et qu’une première réussite
  verse `floor(S / 1000)`. Mesure : la somme des `pts` des huit sacs. Sur `main`, avant que le
  sac existe, relevez le même nombre par la formule : Σ `floor(S / 1000)` des premières
  réussites. Bornes : cette valeur ± 25 %. Sur la copie v57 : 730 parties, 14 732 pépites
  (campagnes de 1 699 à 1 961), soit 30,7 pépites par niveau neuf ; bornes [11 049, 18 415] ;
  environ 2 s. Six jeux de graines (base 1 000 000 à 5 000 000 et 9 000 000) donnent 13 968 à
  14 732 : ± 25 % ne casse pas par hasard. (L’ancienne mesure, une paie par réussite sur quatre
  graines, donnait 5 002 : elle payait chaque réussite, le contraire de la règle.)
- T13, Éclair au coup 0 :
  - niveaux 1 à 60, graines `500000 + 1000 × L + k`, k de 0 à 3 ; `R[L]` = meilleur score de
    réussite sans joker sur ces quatre parties (177 réussites sur 240 sur la copie v57,
    environ 0,6 s) ;
  - niveaux sans aucune réussite sans joker : exclus, et comptés dans le message ;
  - avec joker : `start`, `go`, puis l’Éclair sur la meilleure case : pour chaque case non-trou,
    essai sur `GG.clone(state)` avec un hasard privé (`_mulberry(graine × 7 + i)`), valeur =
    (réussite ? 10⁹ : 0) − reste × 1 000 + score ; puis `_setRandom(_mulberry(graine))` et
    l’Éclair sur la case retenue ; puis le joueur simulé jusqu’au bout ;
  - contrôle, pour chaque réussite : `floor(max(R, S) / 1000) − floor(R / 1000) ≤ prix de l’Éclair` ;
  - sur la copie v57 : au plus 54 pépites (niveau 12) pour un prix de 60 ; exclus : niveaux 33,
    44 et 58 ; 201 réussites sur 228 ; environ 1,5 s.
- T15, garde du hasard (aucun tirage en plus sans joker) : k de 0 à 19, niveau
  `1 + (7 × k) mod 60`, graine `910000 + k`, joueur simulé jusqu’au bout ; relevez les vingt
  scores finaux sur `main` AVANT de coder, et exigez-les à l’identique après. Sur la copie v57
  (niveau:score, G réussite, P échec, dans l’ordre de k), prêt à coller :
  ```js
  const T15_V57 = ['1:28360G', '8:29700G', '15:25120G', '22:39260G', '29:14060G', '36:14580G', '43:21680G', '50:25080P', '57:23420G', '4:46720G', '11:30920G', '18:11160G', '25:5420P', '32:12040G', '39:9020P', '46:15780G', '53:6900P', '60:9280P', '7:23880G', '14:25740G'];
  ```

`tests/test_v2_solo.js bonbons` (lancé à la main et par `tests/tout.js`) doit rester vert sans
changement de ses attentes.

### 9.2 Tests navigateur : `tests/browser/test_v2_solo.js`
Dans `testBonbons`. Effacez `gg-bonbons-sac` avec les deux autres clés au départ. Préparez les
états avec l’aide `scenario(p, code)`. Là, `p` est la page Playwright ; le code passé tourne dans
la page avec deux noms, `bb` (le module) et `st` (l’état neuf), et le joueur est
`st.players[0]`. Un niveau en phase « play » ; pour un échec, posez dans ce code
`st.players[0].moves = 1` et un score proche du but, puis jouez un coup qui ne finit pas. Écrivez
le sac dans `localStorage` (par `p.evaluate`) AVANT d’appeler `scenario`, qui recharge la page
lui-même, deux fois.

Le sac écrit par un test est toujours complet :
`{ v: 1, pts: P, rec: {}, stock: { cuillere: C, croix: E }, kit: 2, rabOffert: R, demo: 3, der: null }`.
Trois pièges : sans `v: 1`, `lisSac` prend le sac pour absent, migre depuis la carte et
l’écrase ; avec `kit: 0` (valeur par défaut de `normaliserSac`) : carte à `lvl` < 3, ni rangée
de jokers (6.1) ni Rab (6.5) ; carte à `lvl` ≥ 3, `lisSac` donne le kit à la lecture (A8 : une
Cuillère et un Éclair de plus au stock, pastille « cadeau »), et vos C et E changent ; avec
`rabOffert: 0`, c’est le Rab offert doré qui s’affiche, pas le payant.
`demo: 3` évite qu’une démonstration gêne les gestes (sauf N11, qui la teste). Valeurs par test :
N3 : C = 3, E = 3. N4 : C = 0, E = 0, pts = prix de l’Éclair + 40 (100 avec les prix de départ),
puis pts 0. N6 : pts = prix du Rab + 50 (150), rabOffert 1. Les prix se lisent dans
`GG.byId.bonbons._JOKERS`, jamais en dur : l’étape 5 peut les changer. N7 :
pts 0, rabOffert 0. N8, plafond : pts 9 999. Quand un test attend 500 ms ou plus entre deux
appuis, c’est voulu (anti-rebonds de 6.2, 6.4 et 6.5).

| N° | Ce qui est vérifié |
|---|---|
| N1 | 360×640 : rangée `.bb-jk-rangee` sous le plateau, avec `.bb-carte-btn` dedans ; aucun défilement (`scrollHeight ≤ innerHeight`) ; bonbons ≥ 40 px ; aucun débordement (`debord`) |
| N2 | 360×616 : aucun défilement ; 360×600 : défilement ≤ 24 px |
| N3 | visée : armer (`aria-pressed`), 1er toucher = aperçu `.bb-jk-apercu` et état inchangé ; autre case = aperçu déplacé ; 2e toucher sur la case de l’aperçu, au moins 500 ms après son dernier déplacement = joker joué (stock −1, coups inchangés) ; `p.dblclick` sur une case (deux appuis à moins de 350 ms) = aperçu seulement, stock inchangé ; aperçu posé, puis `p.dblclick` sur une AUTRE case (le 1er appui déplace l’aperçu, le 2e suit de moins de 350 ms) = aperçu seulement, stock inchangé ; retoucher le bouton = désarmé ; un toucher sous la rangée désarme (`aria-pressed="false"`) ; glisser = coup normal, stock inchangé ; noisette = refus, stock inchangé ; `document.getElementById('mini-area')._bb.ecarts` reste à 0 ; les consignes tiennent sur une ligne |
| N4 | achat en jeu : stock vide, 100 pépites → feuille → « Acheter » → −prix, joker armé ; « Garder mes pépites » ne coûte rien ; sans pépites : « Il vous manque… » |
| N5 | carte : pas de bouton Confiserie à `lvl` 2 ; à `lvl` 3 avec un sac absent (ou `kit: 1` ; le sac type ci-dessus, à `kit: 2`, n’a plus de cadeau), bouton avec pastille « cadeau » ; `.bb-map-bas .btn` est toujours « Jouer » ; fenêtre : bandeau de bienvenue une fois, achat (−prix, stock +1, en place), « Annuler le dernier achat » (remboursement exact), « Il manque… » et « Stock plein » ; fenêtre ouverte avec le kit au stock et sans achat : pas de bouton « Annuler » ; stock à 0 et 200 pépites : trois appuis sur le prix de la Cuillère (400 ms d’écart), puis trois « Annuler le dernier achat » → sac identique (JSON) à celui de l’ouverture, et le bouton disparaît après le troisième ; 360×640, `lvl` 9 999 avec la Confiserie ouverte : `.bb-map-bas .btn` mesure au plus 58 px de haut, aucun débordement (`debord`) |
| N6 | Rab payant : prix du Rab + 50 pépites (150), échec à portée → « Le Rab : +5 coups · 100 » sous `[data-a="retry"]` ; 1er appui « Confirmer · 100 » ; 2e appui, 600 ms après le 1er → 5 coups, 50 pépites, fenêtre fermée ; sans 2e appui, le texte revient seul ; `p.dblclick('[data-a="rab"]')` → texte « Confirmer · 100 », pépites inchangées |
| N7 | Rab offert : doré au-dessus de « Réessayer », seul (pas de Rab payant ni de ligne « il vous en manque »), un appui → 5 coups, pépites inchangées, `rabOffert` 1 ; échec suivant : plus d’offre ; offre laissée : sac à `rabOffert: 0`, échec à portée, « ↻ Réessayer » → `rabOffert` 1, et à l’échec à portée suivant, la ligne « Le Rab coûte … il vous en manque … » (pts 0) au lieu de l’offre |
| N8 | gain : réussite → « +N pépites dans votre tirelire » avec N = `der.gain` ; rechargement → même ligne, aucun crédit en plus ; réussite sans record battu → aucune `.bb-jk-gain` (jamais « +0 ») ; plafond → « Tirelire pleine » |
| N9 | animations réduites (`emulateMedia({ reducedMotion: 'reduce' })`) : chaque joker et le Rab fonctionnent ; aucune erreur JS nulle part ; première partie avec une Cuillère au stock (`demo: 0`) : `.bb-jk-nouveau` présent, aucun `.bb-jk-fantome` ; absent après le premier armement |
| N10 | aucune fenêtre d’elle-même : sac absent, carte à `lvl` 3 ; puis, sac de nouveau absent, carte à `lvl` 41 → aucun `.bb-voile` sur la carte ; après « Jouer ! », aucun `.bb-voile` ; sac écrit une fois, `kit` 1, un seul kit au stock |
| N11 | démonstration (`demo: 0`, Cuillère et Éclair au stock, partie lancée par « Jouer ! ») : `.bb-jk-fantome` apparaît puis disparaît en 2,5 s ; un clic sur un bonbon pendant la démonstration l’arrête ET sélectionne ce bonbon ; `sac.demo & 1` ; après rechargement, plus de démonstration ; l’Éclair est montré à la partie suivante, pas dans la même |
| N12 | carte à `lvl` 2 et sac complet avec `kit: 0` et un stock vide, réussite du niveau 2 : ligne « 🎁 La Confiserie ouvre : un cadeau vous attend ! » après la ligne de gain ; à la réussite suivante, plus de ligne |
| N13 | sons : envelopper `GG.sfx.play` dans la page pour noter les noms ; armer → `toggle` (jamais `select`) ; aperçu → `tick` ; refus → `wrong` ; achat → `correct` ; dans la réussite, le `coin` de la pépite vient après le dernier `coin` des étoiles ; un seul son par geste |

Captures à prendre et à REGARDER (outil Read sur les PNG), à 360×640 et 360×616 : carte avec
Confiserie, Confiserie ouverte, jeu avec la rangée, Cuillère armée avec aperçu, Éclair armé avec
aperçu, feuille d’achat, échec avec Rab payant, échec avec Rab offert, réussite avec gain. En plus :
Confiserie au premier passage (bandeau), puis après un achat (« Annuler le dernier achat »
visible), à 360×616 ; démonstration en cours ; carte au niveau 9 999 à 360×640 ; réussite avec
la ligne « La Confiserie ouvre ».

### 9.3 Re-mesure des prix : `tests/sim_bonbons_jokers.js`
Script lancé À LA MAIN (son nom ne commence pas par `test_` : `tests/tout.js` ne le prend pas).
Méthode, à suivre exactement pour retrouver les chiffres de l’annexe B.1 :
- Niveaux `[5, 14, 18, 24, 29, 36, 40, 47, 53, 60, 300, 3002]`, `NB` parties par niveau (300).
  Partie k du niveau n : graine `3000000 + 97 × k + n` ; jeu `g = _mulberry(graine)` posé par
  `_setRandom(g)` ; hasard du joueur `h = _mulberry(graine × 7 + 1)` ; `start`, `go`.
- Deux profils : « bot » = `_meilleurCoup` à chaque coup ; « moyen » = un coup sur deux au hasard
  (`h() < 0.5` : un coup tiré par `h` dans `_allMoves(_ctxOf(st, p, null))`), sinon `_meilleurCoup`.
- Quatre variantes, mêmes graines : sans joker ; 1 Cuillère ; 1 Éclair ; Rab.
- Cuillère et Éclair, joueur avisé : avant chaque coup, s’il reste 1 coup ou s’il manque 3 unités
  au plus (points : 500 points = 1 unité), cherchez la meilleure case ; jouez le joker si elle
  finit le niveau, ou s’il reste 1 coup.
- Meilleure case : pour chaque case que `_refusJoker` accepte, le joker sur `GG.clone(st)`, avec un
  hasard privé unique `_mulberry(987654321)` créé une fois pour tout le script ; valeur =
  (réussite ? 10⁹ : 0) + (objectif hors points ? unités gagnées × 1 000 : 0) + points gagnés ;
  puis `_setRandom(g)` pour rendre la main au hasard du jeu.
- Rab : à l’échec, si `_refusRab` est nul, `{ t: 'rab' }`, et la partie continue.
- Résultat, en pépites dépensées par niveau sauvé : Cuillère et Éclair, prix × usages par partie
  ÷ (taux avec − taux sans) ; Rab, prix ÷ part des Rab servis qui sauvent le niveau. Durée sur la
  copie v57 : environ 5 minutes pour les deux profils.

Règles de décision :
- Aucun joker ne coûte plus de 1,5 fois le meilleur marché (décision arrêtée), jugé sur le profil
  « moyen », celui des mesures d’origine ; le « bot » est imprimé pour information (au choix du
  développeur).
- Si la règle casse : corrigez le prix fautif vers le milieu, par pas de 5 pépites (au choix du
  développeur), et remesurez.
- Niveau général du barème : on bouge TOUT le barème d’un même facteur, jamais un prix isolé,
  seulement si le jeu paraît trop avare ou trop généreux. Repère, à la conception : environ
  25 pépites par niveau neuf pour le joueur moyen. Deux mesures sur la copie v57, à refaire à
  l’identique (niveaux 1 à 60, sans joker, profil « moyen » ci-dessus : hasard du joueur
  `_mulberry(graine × 7 + 1)`) :
  - par la règle du record (la mesure qui compte) : huit campagnes, c de 0 à 7, chaque niveau L
    rejoué jusqu’à la première réussite (300 tentatives au plus), graine
    `7000000 + 100000 × c + 1000 × L + a`, chaque résultat crédité par `mod._sac.crediter` :
    25,2 pépites par niveau neuf (2,7 tentatives par niveau ; campagnes de 1 323 à 1 641
    pépites ; environ 3 s). Le joueur simulé, par la même méthode (graines de T14) : 30,7. Selon
    le niveau, de 12 (niveau 56) à 57 (niveau 57). Mesurés en niveaux neufs, la Cuillère (30)
    coûte environ un niveau, l’Éclair (60) deux, le Rab (100) trois à quatre ;
  - par réussite : graines `3000000 + 97 × k + n` de la méthode ci-dessus, k de 0 à 99 ;
    revenu = moyenne de `floor(score / 1000)` sur les parties réussies : 48,1 % de réussite,
    25 212 points par réussite, 24,7 pépites (environ 10 s).
  Écart de moins de 25 % avec 25 : ne changez pas le barème (au choix du développeur).
- Planchers : Cuillère 12, Rab 20. Éclair : 12 (décision), mais en pratique jamais sous le
  maximum de T13 (54 sur la copie v57 ; 60 avec huit graines, donc aucune marge au-delà de
  quatre graines) : un Éclair moins cher casse la CI. Conséquences : un facteur appliqué à tout
  le barème ne descend pas sous max(T13) / 60 (0,9 sur la v57) ; si la règle du ×1,5 demande de
  baisser l’Éclair sous ce maximum, corrigez plutôt en montant le joker le moins cher. Si T13
  casse avec le prix de 60 et le code de l’annexe A, ne changez ni les graines, ni la règle, ni
  le prix : arrêtez-vous et donnez le chiffre au propriétaire.
- Après tout changement de prix : relancez T13 et T14, et mettez les chiffres dans le rapport.

---

## 10. L’ordre de travail
Un commit par étape, en français. Tests verts à chaque étape.
1. Base : section 0. Relevez T14 et T15 sur `main`.
2. Extraction : `finDuCoup` (annexe A1, dernière fonction, SANS ses trois dernières lignes : le
   commentaire « (étape 3) … », sur deux lignes, et la ligne `rabTs` ; gardez l’accolade
   finale), posée juste après `finNiveau`, et A2. SANS aucun joker. Lancez `test_newgames`,
   `test_v2_solo.js bonbons` et le test navigateur. Rien ne doit changer.
3. Moteur : `JOKERS_ACTIFS`, `JOKERS`, refus, actions `joker` et `rab`, `bilan`, `monteNiveau`,
   `valeursAvant` (A1 à A6, A10). De A1, posez tout SAUF `finDuCoup`, déjà là depuis l’étape 2 :
   ajoutez-lui seulement ses trois dernières lignes (ou remplacez-la entière par celle de A1).
   Contrôle : `grep -c "function finDuCoup" js/games/bonbons.js` donne 1. Deux déclarations
   passent `node --check` et les suites existantes sans bruit, mais la dernière gagne : celle de
   l’étape 2, sans la ligne `rabTs`, et T11 échoue par moments (5.6). De A11, posez SEULEMENT le
   premier bloc (« étape 3 » : `mod._JOKERS`, `mod._refusJoker`, `mod._refusRab`,
   `mod._copiePlateau`, `mod._valeursAvant`, `mod._jokersActifs`). Tests T8 à T11, T15, T16.
4. Tirelire : `loadProg`, le sac, `enregistreResultat` (A7 à A9), puis le second bloc de A11
   (`mod._sac`, `mod._lisSac`, `mod._enregistreResultat`). Ces trois lignes nomment des fonctions
   de A8 et A9 : posées avant elles, le fichier ne se charge plus (« ReferenceError: sacVide is
   not defined ») et tous les tests sont rouges. Tests T1 à T7, T12.
5. Prix : `tests/sim_bonbons_jokers.js` (9.3), re-mesure, table `JOKERS` ; tests T13 et T14.
6. Interface en jeu : rangée, visée, feuille d’achat, film de la cuillère, démonstration ; CSS ;
   `--bb-w`. Tests N1 à N4, N10, N11.
7. Carte et Confiserie. Test N5.
8. Fenêtres d’échec et de réussite, Rab, règles du jeu. Tests N6 à N9, N12, N13.
9. `sw.js` : la ligne `CACHE`. Tous les tests : `node tests/tout.js`.

---

## 11. La livraison
- Commits sur votre branche, messages en français, clairs. Rien sur `main`.
- Le rapport (votre dernier message) dit :
  - ce qui est fait, étape par étape, et ce qui ne l’est pas ;
  - les résultats de tous les tests (nombre de contrôles, échecs) ;
  - les chiffres : T13, T14 (valeur relevée sur `main` et bornes), T15, et la re-mesure des prix
    (les deux profils, le rapport max/min, les prix retenus) ;
  - la constante de `--bb-w` retenue et le défilement mesuré à 360×640, 616 et 600 ;
  - chaque point « au choix du développeur » que vous avez changé, et pourquoi ;
  - les captures 360×640 et 360×616 (section 9.2), regardées.
- Aucune mise en ligne sans l’accord explicite du propriétaire, dans votre session.
- Quand il a dit oui, et seulement alors :
  1. `node tests/tout.js` entièrement vert (toutes les suites) sur votre dernier commit ;
  2. `git fetch origin main`, puis `git merge-base --is-ancestor origin/main HEAD` : si `main` a
     bougé, fusionnez `origin/main` dans votre branche (jamais de rebase ni de force), relancez
     les tests ;
  3. `git push -u origin <votre branche>`, puis `git push origin <votre branche>:main` (simple
     avance de `main`) ; le flux `pages.yml` relance les tests logiques puis publie ;
  4. vérifiez en ligne, après quelques minutes :
     `curl -s https://lgelectricite.github.io/Appli-scrabble/sw.js | grep CACHE` montre votre
     numéro, et l’empreinte md5 de `js/games/bonbons.js` en ligne est celle de votre fichier ;
  5. dites au propriétaire que c’est en ligne, et qu’il faut rouvrir l’appli (ou la recharger)
     pour que la nouvelle version remplace l’ancienne.

---

## 12. Lot 2 : la Pochette-surprise (FAIT)
Le joker d’avant-niveau, commandé par le propriétaire après le lot 1 ; nom retenu :
« Pochette-surprise ». Il reprend la table `JOKERS`, le sac, les fonctions pures et les tests du
lot 1.

### 12.1 Les règles
- Choisie sur la fenêtre de début de niveau, posée par « Jouer ! » : `{ t: 'go', pochette: true }`
  (`{ t: 'go' }` reste l’action d’avant, à l’identique).
- Elle pose un bonbon rayé (sens au hasard) et un bonbon enveloppé sur deux bonbons ordinaires, sans
  changer les couleurs, sans coup ni point. Jamais deux cases voisines (diagonales comprises), jamais
  un trou, une noisette, une meringue ou un spécial. Aucun alignement créé, et le plateau garde au
  moins un échange possible. Sans place, elle se refuse et « Jouer ! » marche toujours.
- Une par tentative, 20 pépites, trois au stock au plus. « Rejouer » repart sans pochette, le bouton
  n’est jamais enfoncé d’avance ; « Quitter le niveau ? » rappelle qu’elle n’est pas rendue.
- Jamais prise par surprise. Le bouton ne se laisse toucher que 0,8 s après l’ouverture de la
  fenêtre, et chaque appui sur la fenêtre pendant ce temps relance l’attente : « Réessayer » et
  « Niveau suivant » sont juste à sa place, tapés deux fois ils la choisissaient. Tapée deux fois,
  elle reste choisie. Payée en pépites, elle dit combien il en restera. « Jouer ! » ne débite jamais
  plus que ce que le bouton annonce : stock vidé dans un autre onglet, le bouton passe au prix et
  rien ne part.
- « Jouer ! » tapé deux fois ne traverse pas la fenêtre : un voile transparent (`poseGarde`, 0,6 s)
  reçoit le second appui.
- Jamais en course à plusieurs. `JOKERS_ACTIFS` à `false` : elle disparaît partout.
- Avant l’ouverture de la Confiserie (kit absent), la fenêtre de début reste celle d’avant. Le cadeau
  de bienvenue n’a pas changé : une Cuillère et un Éclair, pas de pochette.

### 12.2 Le code
- Moteur : `casesOrdinaires`, `pasVoisines`, `refusPochette` (exportée, `mod._refusPochette`),
  `posePochette` ; film `{ k: 'pochette', cells: [[case, id, spécial], …] }`.
- Sac : `stock.pochette` et `poch` (`{ id, pep }`, la dernière pochette servie). La version du sac
  reste 1 : un sac du lot 1 se lit sans perte. `payerPochette(sac, id)` prend au stock d’abord,
  sinon en pépites. Chaque pochette posée se paie : le même début de niveau ouvert dans deux onglets
  en pose deux, et en paie deux. `rendrePochette(sac, id)` la rend exactement où elle a été prise,
  une seule fois (`idPochette` : la tentative).
- Fermeture brutale : la coque enregistre la partie quand l’appli passe en arrière-plan. Si elle est
  tuée avant, `pochettePerdue(sac)` le voit (`gg-partie` attend encore sur la fenêtre de début de la
  tentative payée) et la pochette est rendue : par « Reprendre », où le bouton se retrouve enfoncé, ou
  dès la carte des mondes si l’on revient par la tuile du jeu.
- Mémoire pleine : une pochette perdue qu’on ne peut pas rendre part sans être payée une seconde fois
  (`P.due`).
- Un joker encore neuf : sa démonstration (6.7) attend la fin de la phrase de la pochette
  (`demoApres`), et passe son tour si la partie a déjà commencé. Animations réduites : un cerne d’or
  (`.bb-jk-repere`) montre les deux bonbons posés pendant 3 s.
- Écran : `pochetteHtml`, `branchePochette`, `peintPochette`, `paiePochette`, `rendPochette`,
  `animPochette`, `volBonbon` ; styles `.bb-jk-poch*`, `.bb-jk-deballe`, `.bb-jk-a-pochette`.
- Confiserie : trois articles. Sous 900 px de haut, ils se tassent (le stock à côté du nom) pour se
  lire en entier sans défiler, de 320×548 à 430×932, premier passage compris (sous 700 px de haut, le
  bandeau perd sa première phrase et les notes attendent la visite suivante). Prix de 44 px de haut au
  moins, effet à 14 px sur deux lignes au plus, à toutes les tailles.
- Téléphone couché (moins de 450 px de haut) : le niveau à gauche, la pochette et « Jouer ! » à droite.

### 12.3 Les mesures (`tests/sim_bonbons_jokers.js`, graines fixes)
- `prix`, joueur moyen, 12 niveaux × 300 parties, la pochette ouverte 4 fois par partie (`POSES`) :
  38,2 % de réussite sans joker, 46,4 % avec une pochette, soit + 8,1 points (conception : environ
  + 8). Joueur simulé : 64,1 % puis 72,0 %, soit + 8,0 points.
- Pépites dépensées par niveau sauvé, joueur moyen : Pochette-surprise 246, Éclair 216, Cuillère 212,
  Rab 193 ; rapport 1,27, sous la limite de 1,5. Le joueur simulé, pour information : 250, 257, 208
  et 161, rapport 1,59 (Éclair contre Rab, déjà ainsi avant la pochette).
- `record`, niveaux 1 à 60 : une pochette rapporte 0,7 pépite en moyenne au-delà du record pour le
  joueur moyen, 0,9 pour le joueur simulé (record : le meilleur de 16 parties sans joker). Une partie
  seule peut rapporter plus que son prix (jusqu’à 30 et 52 pépites), jamais la moyenne d’un niveau.
  Les niveaux les plus généreux, rejoués 192 fois sur des graines neuves, donnent au plus 2,3 pépites
  au-delà du record et 6,7 de plus sur un niveau neuf. (Le premier passage, 16 parties par niveau,
  est bruité : il donnait 21,5 au niveau 60, qui tombe à 6,2 une fois rejoué.)
- Points par réussite : 24 984 sans, 26 855 avec (joueur moyen) ; 29 414 et 33 222 (joueur simulé).
- Après tout changement de prix ou de barème, relancez `node tests/sim_bonbons_jokers.js prix`, puis
  `record`.

### 12.4 Les tests
- Node (`tests/test_newgames.js`) : T17 (pose, refus, course, interrupteur, anciennes sauvegardes),
  T18 (chaque pochette posée se paie, remboursement unique), T19 (sentinelle : 3,7 pépites en moyenne pour un prix de
  20) ; T4, T5, T7, T12 (`pochettePerdue`) et T16 étendus.
- Navigateur : `node tests/browser/test_v2_solo.js pochette` (fenêtre de début, bascule, ouverture,
  appuis répétés, « Réessayer », paiements, refus, fermeture brutale, deux onglets, animations
  réduites, partie du cadeau) et `confiserie` (onze tailles, premier passage compris).

---

## Annexe A. Le code du moteur, essayé

### Ce qui a été vérifié (à la rédaction)
Ce code a été posé, par ancres uniques, sur une COPIE de `js/games/bonbons.js` (v57, 3 091 lignes)
hors du dépôt. Le dépôt n’a pas été modifié.
- `node --check` : la copie se charge. Les tests recopiés, `require` pointé sur la copie :
  `tests/test_v2_solo.js bonbons` : 102 contrôles OK, 0 échec (autant que l’original recopié de la même façon) ; `tests/test_newgames.js` : 236 contrôles OK, 0 échec (autant que l’original).
- Un script de vérification à part : 64 contrôles, 0 échec. Il couvre les effets de la Cuillère (gelée,
  meringue, rayé, sucre magique) et de l’Éclair (ligne et colonne, noisette qui reste, gelée), les
  refus sans mutation (JSON identique), les limites, le Rab (5 coups, hors portée, noisettes,
  mélange réussi ou impossible, bilan échec-Rab-échec), le sac (règles T1 à T7, `localStorage`
  factice) et une marche au hasard : 20 000 actions au hasard (2 022 jokers, 124 Rab, 16 465 films rejoués) : aucun refus qui mute l’état, aucun alignement en attente, aucun identifiant en double, aucun film faux.
- Sans joker, rien ne change : les vingt parties de T15 donnent les mêmes scores sur la copie et
  sur l’original.
- Après relecture, le code de cette annexe (ligne `rabTs` de `finDuCoup`, `der.kit`, A11 en deux
  blocs) a été reposé tel quel sur une nouvelle copie de la v57, par les ancres données en A2 et
  A6 :
  - copie complète : `node --check` passe ; `tests/test_newgames.js` 236 OK, 0 échec ;
    `tests/test_v2_solo.js bonbons` 102 OK, 0 échec ;
  - copie de l’étape 3 (A1 à A6, A10, premier bloc de A11) : elle se charge ; 236 OK et 102 OK ;
  - script de vérification : 18 127 contrôles, 0 échec, quatre lancements de suite. Il couvre
    T11 sur les 240 parties de T14 suivies d’un Rab (38 Rab, 25 réussites après Rab : autre id,
    `ts > rabTs`), une marche au hasard (8 717 films rejoués par `filmJuste` de 9.1, dont 1 100
    jokers et 320 sucres finaux, 53 Rab, 785 refus sans mutation, 0 film faux ; contre-épreuve :
    un film amputé est rejeté, voir 9.1 pour l’étape à retirer), la recette de T8, l’exemple de
    T10, les ajouts de T4, T5, T7 et T12 (clé illisible, deux onglets, `der.kit`) et T15 ;
  - contre-épreuve : sans la ligne `rabTs`, le même script compte 12 à 14 échecs
    « échec-Rab-réussite » sur 25 ;
  - T14 écrit en 9.1 : 730 parties, 14 732 pépites par la règle sur la copie, 14 732 par la
    formule sur l’original, environ 2 s.
- Contrôle final, après la dernière correction de cette annexe (`lisSac` de A8 donne le kit à un
  sac resté à `kit` 0 quand `prog.lvl ≥ 3`) : blocs extraits de ce fichier par programme, posés
  sur une copie neuve de la v57 dans l’ordre de la section 10, avec les ancres de 5.1 et de A3 :
  - étape 2 (`finDuCoup` sans ses trois dernières lignes, A2), étape 3 (le reste de A1, plus les
    trois lignes ; A3 à A6, A10, premier bloc de A11 ; `grep -c "function finDuCoup"` donne 1),
    étape 4 (A7 à A9, second bloc de A11) : à chaque étape, `node --check` passe,
    `tests/test_syntaxe.js` OK, `tests/test_newgames.js` 236 OK, `tests/test_v2_solo.js bonbons`
    102 OK, 0 échec ;
  - script de contrôle : 24 contrôles, 0 échec sur la copie de l’étape 4 (11 sur celle de
    l’étape 3, sans la tirelire). Il couvre T15 (la liste prête à coller de 9.1, identique),
    l’exemple de T10 (film fini par `bouquet`, amputé de cette étape : encore juste ; privé de sa
    dernière `fall` : rejeté), une marche de 1 061 films (0 faux ; 1 053 privés de leur dernière
    `fall` qui déplace, tous rejetés ; 8 sautés, sans `fall` ou avec un mélange après), T4 depuis
    le sac proposé, T7 (`NaN` ajouté après `JSON.parse`), T11 (41 Rab, 24 réussites après Rab :
    autre id et `ts > rabTs` ; 17 échecs : même id), T12 (`"7"` par une réussite du niveau 7,
    kit donné à la lecture, `der.kit`, deux onglets, clé illisible, carte à 41) et la recette
    de T8 ;
  - contre-épreuve : A1 posée en entier par-dessus l’étape 2 donne deux `function finDuCoup`,
    `node --check` passe, et la dernière déclaration (celle de l’étape 2) n’a pas la ligne
    `rabTs` : d’où le contrôle `grep -c` de l’étape 3.
- Non vérifié : toute l’interface (aucun code d’écran n’a été écrit) et le navigateur.

Si `main` a bougé depuis, reprenez chaque morceau à la main, à son endroit, par le nom des
fonctions.

### A1. La table, les refus, la fin de coup (après `finNiveau`)
```js
  /* ================================================================
   * Les jokers de l'aventure (lot 1) : la table, les refus, la fin de coup
   * ================================================================ */
  /* interrupteur : à false, aucune interface de joker et apply refuse tout joker */
  var JOKERS_ACTIFS = true;
  /* la SEULE table des prix et des limites (l'écran et les tests la lisent : mod._JOKERS) */
  var JOKERS = {
    cuillere: { nom: 'Petite Cuillère', prix: 30, parTentative: 3, stock: 3 },
    croix: { nom: 'Éclair', prix: 60, parTentative: 1, stock: 3 },
    rab: { nom: 'Rab', prix: 100, parTentative: 1, coups: 5,
      // « à portée » : le Rab n'est proposé que si le but est tout près
      portee: { jelly: 3, blocks: 3, collect: 15, score: 3000 } }
  };
  function nbJoue(state, k) { return (state.jk && state.jk[k]) | 0; }

  /* Rend null si le joker k peut viser la case i, sinon le message du refus.
     Fonction pure : apply ET l'écran (avant de débiter quoi que ce soit) l'appellent. */
  function refusJoker(state, p, k, i) {
    if (!JOKERS_ACTIFS) return 'Les jokers ne sont pas disponibles.';
    if (k !== 'cuillere' && k !== 'croix') return 'Joker inconnu.';
    if (!state.solo) return 'Les jokers ne servent que dans l’aventure.';
    if (state.phase !== 'play' || state.intro) return 'Le niveau n’a pas commencé.';
    if ((p.moves | 0) <= 0) return 'Plus de coups.';
    if (nbJoue(state, k) >= JOKERS[k].parTentative) {
      return k === 'croix' ? 'Un seul Éclair par partie.' : 'Trois cuillères au plus par partie.';
    }
    if (typeof i !== 'number' || i !== Math.floor(i) || i < 0 || i >= NN || (state.holes && state.holes[i])) {
      return 'Choisissez une case du plateau.';
    }
    if (k === 'cuillere' && !(p.block && p.block[i] > 0)) {
      var pc = p.board[i];
      if (pc && pc.t === ING) return 'La cuillère ne croque pas une noisette.';
      if (!pc) return 'Rien à croquer ici.';
    }
    return null;
  }

  /* Rab : null si le but est « à portée », sinon la ligne grise qui dit pourquoi */
  function horsPortee(state, p) {
    var g = state.goal, P = JOKERS.rab.portee;
    if (!g) return 'Rien à reprendre.';
    if (g.k === 'ingr') return 'Pas de Rab sur les niveaux à noisettes.';
    var limite = g.k === 'jelly' ? P.jelly : g.k === 'blocks' ? P.blocks : g.k === 'collect' ? P.collect : P.score;
    return goalLeft(state, p) > limite ? 'Le Rab se propose quand le but est tout près.' : null;
  }
  /* Rend null si le Rab peut être servi, sinon le message (fonction pure) */
  function refusRab(state, p) {
    if (!JOKERS_ACTIFS) return 'Les jokers ne sont pas disponibles.';
    var r = state.res;
    if (!state.solo || state.phase !== 'result' || !r || r.won) return 'Rien à reprendre.';
    if (r.bloque) return 'Plateau bloqué : pas de Rab possible.';
    if (nbJoue(state, 'rab') >= JOKERS.rab.parTentative) return 'Rab déjà servi pour cette partie.';
    return horsPortee(state, p);
  }

  /* Fin d'un coup en solo (échange OU joker) : sucre final, fin des coups, ou mélange.
     Extraite telle quelle du bloc solo de l'action swap. */
  function finDuCoup(state, p, E, rec) {
    // objectif rempli (points compris) : le niveau s'arrête, les coups restants
    // partent en sucre final
    var fini = state.goal && goalLeft(state, p) === 0;
    if (fini) {
      var final = null;
      if (p.moves > 0) { rec.bonusMoves = p.moves; final = sucreFinal(E); }
      finNiveau(state, p, true, final);
    } else if (p.moves <= 0) {
      finNiveau(state, p, goalLeft(state, p) === 0);
    } else {
      ensureMoves(E);
      // filet : même mélangé, plus aucun échange possible → fin du niveau plutôt qu'un plateau figé
      if (!hasMoveE(E)) { finNiveau(state, p, false); state.res.bloque = true; }
    }
    // (étape 3) après un Rab, le résultat suivant a toujours un autre ts que celui repris (bilan,
    // tirelire, enregistreResultat) : deux résultats peuvent tomber dans la même milliseconde
    if (state.res && state.rabTs && state.res.ts <= state.rabTs) state.res.ts = state.rabTs + 1;
  }
```

### A2. L’action `swap` : son bloc de fin solo devient
Remplacez les lignes de `if (state.solo) {` (vers 1533) jusqu’à `} else {` (vers 1548) COMPRIS
par ces trois lignes ; le contenu de la branche `else` (course) ne change pas. (Remplacer
seulement de « objectif rempli » à « filet : même mélangé… » laisserait en place la ligne
`if (!hasMoveE(E)) …` et deux accolades.)
```js
        if (state.solo) {
          finDuCoup(state, p, E, rec);
        } else {
```

### A3. L’action `rab` (dans `apply`, juste avant la garde générale)
Juste avant la ligne `if (state.phase !== 'play') return { ok: false, error: 'La partie n’a pas commencé.' };`
(vers 1504, après le bloc `backmap`), PAS avant la garde de l’action `go` (vers 1492, « Aucun
niveau en cours. ») : posée là, l’action `rab` tomberait dans le bloc de `go`.
```js
      if (action.t === 'rab') {
        // +5 coups après un échec « à portée » : le niveau reprend où il s'était arrêté
        var refusR = refusRab(state, p);
        if (refusR) return { ok: false, error: refusR };
        if (!hasMoveE(ctxOf(state, p, null))) {
          // ctxOf partage p.board : on mélange une COPIE, un refus ne change rien
          var copieR = copiePlateau(p), ER = ctxOf(state, copieR, null);
          shuffleBoard(ER);
          if (!hasMoveE(ER)) return { ok: false, error: 'Plateau bloqué : pas de Rab possible.' };
          p.board = copieR.board;
        }
        state.jk = state.jk || {};
        state.jk.rab = nbJoue(state, 'rab') + 1;
        state.rabTs = state.res.ts; // bilan : échec, Rab, échec = UNE défaite
        state.phase = 'play';
        state.res = null;
        p.moves = JOKERS.rab.coups;
        return { ok: true }; // pas de film : p.fx ne change pas
      }
```

### A4. L’action `joker` (dans `apply`, juste avant le dernier `Action inconnue.`)
```js
      if (action.t === 'joker') {
        // un joker de plateau : une seule vague, puis la cascade ; aucun coup dépensé
        var jk = action.k, ji = action.i;
        var refusJ = refusJoker(state, p, jk, ji);
        if (refusJ) return { ok: false, error: refusJ };
        var animJ = action.anim !== false;
        var recJ = { steps: animJ ? [] : null, rows: [], cols: [], bombs: [], pops: [], arc: 0, wipe: false, combo: 0, gain: 0, shuffled: false };
        var EJ = ctxOf(state, p, recJ);
        assureIds(EJ);
        if (animJ) recJ.before = snapshot(EJ);
        etoilesAJour(state);
        var scoreAvJ = p.score, marksJ = zeros(), zoneJ = zeros();
        joueVague(EJ, marksJ, [], [], zoneJ, {}, function (st) {
          st.joker = jk;
          st.at = ji;
          if (jk === 'cuillere') frappe(EJ, marksJ, zoneJ, ji);
          else {
            frappeLigne(EJ, marksJ, zoneJ, ROWC[ji]);
            frappeColonne(EJ, marksJ, zoneJ, COLC[ji]);
            st.rows.push(ROWC[ji]);
            st.cols.push(COLC[ji]);
          }
        });
        settleAll(EJ);
        cascade(EJ);
        state.jk = state.jk || {};
        state.jk[jk] = nbJoue(state, jk) + 1;
        recJ.combo = Math.max(1, recJ.combo);
        recJ.kind = 'joker';
        recJ.at = ji;
        finDuCoup(state, p, EJ, recJ);
        recJ.gain = p.score - scoreAvJ;
        p.lastGain = recJ.gain;
        p.lastCombo = recJ.combo;
        state.nf = (state.nf | 0) + 1;
        recJ.n = 'j' + state.nf; // numéro de film distinct de state.n (les coups joués)
        recJ.ts = Date.now();
        recJ.cout = 0;           // valeursAvant : aucun coup à rembobiner
        recJ.joker = jk;
        p.fx = recJ;
        return { ok: true };
      }
```

### A5. `bilan` (remplace la fonction entière)
```js
    bilan: function (state) {
      // un plateau bloqué avant le moindre coup n'est pas une partie jouée
      if (state.res && state.res.bloque && !(state.n | 0)) return null;
      if (!state.solo || state.phase !== 'result' || !state.res) return null;
      // échec, Rab, échec = UNE défaite : le second résultat reprend l'id du premier
      var ts = !state.res.won && state.rabTs ? state.rabTs : state.res.ts;
      return { id: String(ts) + '-' + state.res.lvl, issue: state.res.won ? 'gagne' : 'perdu' };
    },
```

### A6. `monteNiveau` : les deux lignes `state.startTs = Date.now();` et `state.n = 0;` (vers 1256) deviennent
(Pas les deux premières lignes de la fonction : elles déclarent `def` et `plan`, sans quoi le
niveau ne démarre plus.)
```js
    state.startTs = Date.now();
    state.n = 0;
    state.jk = {};    // jokers joués dans cette tentative
    state.nf = 0;     // numéro des films de joker
    state.rabTs = 0;  // ts du résultat repris par le Rab
```

### A7. `loadProg` durci (remplace la fonction entière)
```js
  function loadProg() {
    try {
      var d = JSON.parse(localStorage.getItem('gg-bonbons-map') || 'null');
      // durci : "7" devient 7, rien n'est écrit en lisant, les clés inconnues restent
      if (d && typeof d === 'object') {
        var lvl = entierBorne(d.lvl, 0, 100001);
        if (lvl >= 1) {
          d.lvl = lvl;
          d.stars = d.stars && typeof d.stars === 'object' ? d.stars : {};
          d.best = d.best && typeof d.best === 'object' ? d.best : {};
          return d;
        }
      }
    } catch (e) {}
    return { lvl: 1, stars: {}, best: {} };
  }
```

### A8. La tirelire (juste après `loadProg`)
```js
  /* ================================================================
   * La tirelire : localStorage 'gg-bonbons-sac' (sur le modèle de js/wallet.js)
   * Fonctions pures d'abord (testées en CI par mod._sac), lecture et écriture ensuite.
   * ================================================================ */
  var SAC_CLE = 'gg-bonbons-sac', SAC_PLAFOND = 9999, STOCK_MAX = 3, DOTATION_MAX = 300, REC_MAX = 99999999;
  var CLE_NIVEAU = /^[1-9]\d{0,5}$/;
  function aCle(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  /* entier fini borné ; "7" devient 7 ; tout le reste vaut min */
  function entierBorne(x, min, max) {
    if (typeof x === 'string' && /^-?\d{1,12}$/.test(x)) x = +x;
    if (typeof x !== 'number' || !isFinite(x)) return min;
    x = Math.floor(x);
    return x < min ? min : x > max ? max : x;
  }
  function sacVide() {
    return { v: 1, pts: 0, rec: {}, stock: { cuillere: 0, croix: 0 }, kit: 0, rabOffert: 0, demo: 0, der: null };
  }
  /* lecture validée champ par champ ; les champs inconnus tombent */
  function normaliserSac(d) {
    var s = sacVide(), k;
    if (!d || typeof d !== 'object') return s;
    s.pts = entierBorne(d.pts, 0, SAC_PLAFOND);
    if (d.rec && typeof d.rec === 'object') {
      for (k in d.rec) {
        if (!aCle(d.rec, k) || !CLE_NIVEAU.test(k)) continue;
        var v = entierBorne(d.rec[k], 0, REC_MAX);
        if (v > 0) s.rec[k] = v;
      }
    }
    if (d.stock && typeof d.stock === 'object') {
      ['cuillere', 'croix'].forEach(function (j) {
        if (aCle(d.stock, j)) s.stock[j] = entierBorne(d.stock[j], 0, STOCK_MAX);
      });
    }
    s.kit = entierBorne(d.kit, 0, 2);            // 0 : rien · 1 : cadeau pas encore vu · 2 : vu
    s.rabOffert = entierBorne(d.rabOffert, 0, 1);
    s.demo = entierBorne(d.demo, 0, 3);          // 1 : geste de la cuillère montré · 2 : celui de l'Éclair
    if (d.der && typeof d.der === 'object' && typeof d.der.id === 'string' && d.der.id.length <= 40) {
      s.der = { id: d.der.id, gain: entierBorne(d.der.gain, 0, SAC_PLAFOND), plein: d.der.plein ? 1 : 0, kit: d.der.kit ? 1 : 0 };
    }
    return s;
  }
  /* crédit d'une réussite (idempotent) : seuls les milliers NOUVEAUX du record comptent */
  function crediter(sac, res) {
    if (!res || !res.won || !(res.lvl >= 1)) return 0;
    var L = String(res.lvl | 0), id = String(res.ts) + '-' + L;
    if (sac.der && sac.der.id === id) return 0;
    var avant = sac.rec[L] | 0, apres = Math.max(avant, entierBorne(res.score, 0, REC_MAX));
    var gain = Math.floor(apres / 1000) - Math.floor(avant / 1000);
    if (apres > 0) sac.rec[L] = apres;
    var verse = Math.min(gain, SAC_PLAFOND - sac.pts);
    sac.pts += verse;
    sac.der = { id: id, gain: verse, plein: verse < gain ? 1 : 0, kit: 0 }; // kit : posé par enregistreResultat
    return verse;
  }
  function prendre(sac, k) {
    if (!aCle(sac.stock, k) || sac.stock[k] <= 0) return false;
    sac.stock[k]--;
    return true;
  }
  function rendre(sac, k) {
    if (!aCle(sac.stock, k)) return false;
    sac.stock[k] = Math.min(STOCK_MAX, sac.stock[k] + 1);
    return true;
  }
  /* la Confiserie ne vend que ce qui se stocke : la cuillère et l'Éclair */
  function acheter(sac, k) {
    if (!aCle(sac.stock, k) || sac.stock[k] >= STOCK_MAX || sac.pts < JOKERS[k].prix) return false;
    sac.pts -= JOKERS[k].prix;
    sac.stock[k]++;
    return true;
  }
  function annulerAchat(sac, k) {
    if (!aCle(sac.stock, k) || sac.stock[k] <= 0) return false;
    sac.stock[k]--;
    sac.pts = Math.min(SAC_PLAFOND, sac.pts + JOKERS[k].prix);
    return true;
  }
  /* le Rab se paie au moment de le servir ; offert : une seule fois dans la vie du sac */
  function payerRab(sac, offert) {
    if (offert) { if (sac.rabOffert) return false; sac.rabOffert = 1; return true; }
    if (sac.pts < JOKERS.rab.prix) return false;
    sac.pts -= JOKERS.rab.prix;
    return true;
  }
  function rembourserRab(sac, offert) {
    if (offert) sac.rabOffert = 0;
    else sac.pts = Math.min(SAC_PLAFOND, sac.pts + JOKERS.rab.prix);
  }
  /* la Confiserie ouvre au niveau 3 : le kit (1 cuillère + 1 Éclair) une seule fois */
  function ouvrir(sac, lvl) {
    if ((lvl | 0) < 3 || sac.kit) return false;
    sac.stock.cuillere = Math.min(STOCK_MAX, sac.stock.cuillere + 1);
    sac.stock.croix = Math.min(STOCK_MAX, sac.stock.croix + 1);
    sac.kit = 1;
    return true;
  }
  /* joueur existant (clé absente) : records des niveaux à au moins une étoile, dotation plafonnée */
  function migrer(prog) {
    var s = sacVide(), tot = 0, best = (prog && prog.best) || {}, et = (prog && prog.stars) || {};
    for (var k in best) {
      if (!aCle(best, k) || !CLE_NIVEAU.test(k)) continue;
      if (entierBorne(et[k], 0, 3) < 1) continue;
      var v = entierBorne(best[k], 0, REC_MAX);
      if (v > 0) { s.rec[k] = v; tot += Math.floor(v / 1000); }
    }
    s.pts = Math.min(DOTATION_MAX, tot);
    return s;
  }

  /* --- lecture et écriture (jamais depuis une copie gardée dans la vue) --- */
  function lisSac() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(SAC_CLE) || 'null'); } catch (e) { d = null; }
    var prog = loadProg(), s;
    if (d && typeof d === 'object' && d.v === 1) {
      s = normaliserSac(d);
      // un seul critère d'ouverture, prog.lvl >= 3 : un sac resté à kit 0 reçoit le kit ici
      if (ouvrir(s, prog.lvl)) ecrisSac(s);
      return s;
    }
    // clé absente ou illisible : on migre et la clé est créée aussitôt
    s = migrer(prog);
    ouvrir(s, prog.lvl);
    ecrisSac(s);
    return s;
  }
  function ecrisSac(s) {
    try { localStorage.setItem(SAC_CLE, JSON.stringify(s)); return true; } catch (e) { return false; }
  }
  /* relire, modifier, écrire dans le même tour (deux onglets) ; f rend false pour renoncer.
     Rend le sac écrit, ou null (renoncé ou écriture impossible : l'action n'est pas envoyée). */
  function changeSac(f) {
    var s = lisSac();
    if (f(s) === false) return null;
    return ecrisSac(s) ? s : null;
  }
```

### A9. `enregistreResultat` (remplace la fonction entière)
```js
  function enregistreResultat(V, s) {
    var r = s.res;
    if (!s.solo || s.phase !== 'result' || !r || V.enregistre === r.ts) return;
    V.enregistre = r.ts;
    var prog = loadProg(), lvl = s.soloLvl | 0;
    if ((prog.best[lvl] | 0) < r.score) prog.best[lvl] = r.score;
    if ((prog.stars[lvl] | 0) < r.stars) prog.stars[lvl] = r.stars;
    if (r.won && lvl === prog.lvl) prog.lvl = lvl + 1;
    // la tirelire d'abord (relue juste avant d'écrire), la carte ensuite
    if (JOKERS_ACTIFS) changeSac(function (sac) {
      crediter(sac, r);
      // la réussite qui ouvre la Confiserie le dit dans sa fenêtre (der.kit, section 6.7)
      if (ouvrir(sac, prog.lvl) && sac.der && sac.der.id === String(r.ts) + '-' + lvl) sac.der.kit = 1;
    });
    saveProg(prog);
  }
```

### A10. `valeursAvant` : ses deux premières lignes deviennent
```js
    var cout = fx.cout === undefined ? 1 : fx.cout;
    var vals = { moves: p.moves + cout, score: p.score - (fx.gain | 0), restes: [], goalDone: false };
    if (s.phase === 'result' && fx.bonusMoves) vals.moves = fx.bonusMoves + cout;
```

### A11. Exports pour les tests (après `mod._ING = ING;`), en deux temps
Étape 3 (section 10), avec le moteur :
```js
  mod._JOKERS = JOKERS;
  mod._refusJoker = refusJoker;
  mod._refusRab = refusRab;
  mod._copiePlateau = copiePlateau;
  mod._valeursAvant = valeursAvant;
  mod._jokersActifs = function (v) { JOKERS_ACTIFS = !!v; }; // tests de l'interrupteur
```
Étape 4, avec la tirelire, juste après le bloc précédent (ces lignes nomment des fonctions de A8
et A9 : posées plus tôt, le fichier ne se charge plus, « ReferenceError: sacVide is not
defined ») :
```js
  mod._sac = {
    vide: sacVide, normaliser: normaliserSac, crediter: crediter, prendre: prendre, rendre: rendre,
    acheter: acheter, annuler: annulerAchat, payerRab: payerRab, rembourserRab: rembourserRab,
    ouvrir: ouvrir, migrer: migrer, PLAFOND: SAC_PLAFOND, STOCK_MAX: STOCK_MAX, DOTATION_MAX: DOTATION_MAX
  };
  mod._lisSac = lisSac;                         // tests : avec un localStorage factice
  mod._enregistreResultat = enregistreResultat; // tests : (V, state) avec V = {}
```

---

## Annexe B. Les chiffres qui justifient les choix

Deux sortes de chiffres. Ceux de B.1 ont été mesurés à la rédaction sur la copie v57 avec le code
de l’annexe A. Ceux de B.2 viennent de l’étude, sur un MOTEUR ANTÉRIEUR (avant le sucre final en
chaîne) : ils expliquent les choix, mais doivent être re-mesurés (section 9.3).

### B.1 Mesures sur la copie v57 (rédaction)
- Re-mesure des prix (méthode de 9.3, `NB=300`, 12 niveaux × 300 parties, environ 5 minutes) :
  | Profil | sans joker | Cuillère | Éclair | Rab servis, sauvés | Cuillère | Éclair | Rab | max/min |
  |---|---|---|---|---|---|---|---|---|
  | moyen | 38,2 % | 51,3 % (0,91 usage) | 64,1 % (0,95 usage) | 1 190, 51,7 % | 210 | 220 | 193 | 1,14 |
  | bot | 64,1 % | 76,6 % (0,85 usage) | 84,8 % (0,91 usage) | 851, 61,9 % | 202 | 264 | 161 | 1,63 |

  (Les quatre dernières colonnes : pépites dépensées par niveau sauvé.)
  Sur le profil moyen, la règle du ×1,5 tient avec les prix de départ (30, 60, 100). Le profil
  bot la casse (Rab moins cher par niveau sauvé) : pour information seulement.
- Revenu du joueur moyen (un coup sur deux au hasard), niveaux 1 à 60, sans joker (méthodes
  exactes en 9.3) : par la règle du record, chaque niveau rejoué jusqu’à la réussite, 25,2
  pépites par niveau neuf (2,7 tentatives par niveau) ; par réussite, graines
  `3000000 + 97 × k + n`, k de 0 à 99 : 48,1 % de réussite, 25 212 points par réussite, soit
  24,7 pépites (moyenne de `floor(score / 1000)`). Joueur simulé, règle du record : 30,7 par
  niveau neuf (1,5 tentative). À la conception : environ 25 000 points par niveau neuf. Le
  barème n’a pas à bouger.
- Gain d’un joker, contre le record sans joker (joueur simulé, niveaux 1 à 60, huit graines
  `500000 + 1000 × L + k`) : une Cuillère jouée en « joueur avisé » (9.3) rapporte 6,0 pépites
  en moyenne pour 30 ; au plus 35 contre le meilleur record (niveau 22), 45 contre le record
  moyen (12 parties sur 480 au-delà du prix) ; trois Cuillères au coup 0, au plus 61 pour 90.
  Un Éclair au coup 0 rapporte en moyenne 33,8 au plus (niveau 23) ; au plus 60 contre le
  meilleur record, 79 contre le record moyen (4 parties au-delà du prix), 112 contre le plus
  faible, 130 sur un niveau neuf. Seul le record qui monte paie : ce gain ne se répète pas.
- Le joueur simulé marque bien plus qu’avant : somme des scores moyens de réussite, niveaux 1 à
  60, 1 004 403 avant le sucre final en chaîne, 1 734 242 sur la v57.
- T14 (règle du record, huit campagnes) donne 14 732 pépites ; six jeux de graines, de 13 968 à
  14 732. L’ancienne mesure, une paie par réussite, donnait 5 002, 10 093, 20 312 pépites selon
  le nombre de graines par niveau (4, 8, 16). T13 donne au plus 54 (niveau 12), 60 (niveau 23),
  54 (niveau 9) pour un Éclair à 60, avec 4, 8 et 16 graines. La marge de T13 est mince : la
  règle tient, de justesse, à 8 graines ; le prix de l’Éclair ne peut pas descendre (9.3).

### B.2 Mesures de l’étude (moteur antérieur, à re-mesurer)
- Coût en points par niveau sauvé, joueur moyen : Cuillère ≈ 208 000, Éclair ≈ 223 000, Rab à
  portée ≈ 205 000, Mise en bouche (lot 2) ≈ 256 000. Le Tourbillon coûtait environ 5 fois plus :
  exclu.
- Taux de réussite (12 niveaux × 300 parties), moyen / bot : sans joker 38,2 / 64,1 % ;
  1 Cuillère 51,3 / 76,3 % ; 3 Cuillères 65,2 / 86,1 % ; 1 Éclair 63,8 / 85,3 %.
- Le Rab : sans garde, il sauve 33,3 % des échecs. Avec la garde « à portée », il est proposé sur
  61,5 % des échecs et en sauve 48,8 % ; hors portée, 8,5 % ; une noisette manquante, 29 %, d’où
  « noisette : jamais ».
- Aucun joker ne se rembourse : au plus 14 % de retour (+293 491 points pour 2 047 500
  dépensés). Le Rab fait même baisser le total gagné (−59 070 pour le joueur moyen).
- Rejouer un niveau réussi : +6 464, puis +3 698, +2 500, puis environ +1 160 par réussite.
  Neuf rejeux rapportent moins qu’un niveau neuf.
- Revenu du joueur moyen : environ 25 000 points par niveau neuf (mondes 1 à 6), 16 000 à 20 000
  sur les niveaux générés.
- Éclair au coup 0 (bot, 60 niveaux × 16 parties) : 85,2 % de réussite ; les niveaux 11 et 21
  finissent d’emblée. Versé au-delà du MEILLEUR score sans joker, en moyenne : 13 299 points au
  plus (T13 est plus sévère : il prend chaque partie).
- Cumul, joueur moyen : un de chaque → 86,7 % ; 3 Cuillères + 1 Éclair + 1 Rab → 93 %.
- Échecs « à une unité près » : 24 % (joueur moyen), 37 % (bot). C’est le besoin de la Cuillère.
