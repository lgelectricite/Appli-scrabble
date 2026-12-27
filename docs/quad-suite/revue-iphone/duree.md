# Crampons sur un vrai iPhone : la durée

Compte rendu du contradicteur, 24 décembre, lignes relues à 11 h 28 UTC. Des 26 trouvailles du premier lecteur, 24 sont confirmées, souvent avec un remède corrigé, et 2 restent incertaines ; « + » : ce qu’il avait manqué. **Rien de bloquant.** Rien n’a été modifié dans le dépôt.

Rien n’a tourné sur un iPhone. Les remèdes ont été posés sur des copies **par-dessus ceux de `memoire.md`**, puis ceux de `mains.md` par-dessus : chaque texte à remplacer existe une seule fois, l’ES5 passe, aucun nom n’est resté non déclaré. Poser dans cet ordre : mémoire, durée, mains. « Joué » : le résultat a été mesuré dans Node. Copies à comparer tant que la séance dure : `/tmp/claude-0/s/863124522819/scratchpad/duree/trois/` (dans `mains/`, `quad-jeu.js` porte les trois revues).

Fichiers assemblés, à corriger aussi à la source : quad-jeu.js (`atelier/jeu/src/`) · quad-missions.js (`atelier/missions/src/moteur.js`) · quad-physique.js (`atelier/physique/parties/p2.js` et `p7.js`) · quad-effets.js (`atelier/effets/parties/6-roues.js`) · quad-modeles.js (`atelier/modeles/partie5.js`). Encore en cours d’écriture : quad-decor.js, quad-ciel.js, quad-ensemble.js ; se fier au texte cité plus qu’au numéro de ligne.

## Même défaut, autre clé chez les voisins : ne le corriger qu’une fois

| Ici | Ailleurs | Où prendre le remède |
|---|---|---|
| 8 `verdicts-contextes`, 10 réserve des pistes, 13 `abandon-compilation-nature`, 16 `terrain-garde-chez-les-autres` | mémoire : même clé, `carte-retenue-par-les-missions`, `compile-nature-sans-limite`, `reserve-autre-jeu` | même code dans les deux fichiers |
| 14 `image-perdue-au-chargement`, 18 `nature-non-rendue-apres-panne`, 27 `tampon-ecran-apres-perte` | mémoire : bloc P ; mains : bloc A | **bloc P de `memoire.md`**, puis bloc A de `mains.md` |
| 17 `abandon-fabrication-continue` | mémoire : `annuler-non-transmis` | `memoire.md`, §§ 1 et 2 |
| 1 `alleger-sans-suite`, 7 `bilan-pleine-cadence` | mains : `allegement-un-seul-cran`, `panneau-oublie-3d-tourne` | **ici** |
| 28 `veille-en-pause` | mains : `ecran-allume-en-pause` | session qui publie |

## Par où commencer

1. **10** (quad-missions.js) : 62 Mo retenus pour toujours après une mission ; le 16 ne sert à rien sans lui.
2. **13** (quad-nature.js) : une partie entière qui reste en mémoire, après « Annuler » au mauvais moment.
3. **14, 18, 27** (quad-jeu.js, bloc P) : « Réessayer » qui disparaît, fin de partie que le menu n’entend plus, image rendue trop tard à chaque sortie.
4. **1** (quad-jeu.js, quad-nature.js) : un second cran d’allègement quand le téléphone a chaud.
5. **25** (quad-ensemble.js) : au branchement de la 3D. **8** (quad-images.js) : avant de servir la haute finesse.

---

## Partie — `js/sim/quad-jeu.js`

### Gênant

**1. Le jeu ne s’allège qu’une fois** (`alleger-sans-suite`) · quad-jeu.js 1450 et 1770-1773 ; quad-nature.js 1411-1417, 1576, 1598-1603, 1761 · certitude : sûre

Scénario. iPhone 11 après vingt minutes : chaud, bridé, il tombe sous 28 images par seconde à la plus basse finesse. Le sol perd un cinquième de ses mailles, puis plus rien ne change jusqu’à la fin. L’écran commun ne prévient qu’une fois (`_lent`, ecran.js 550) ; le second cran du décor (quad-decor.js 1955) n’est jamais demandé ; quad-nature.js n’a pas d’`alleger`, alors que l’herbe et les arbres sont les plus lourds. La voiture, elle, compte elle-même (voiture-jeu.js 1484-1489).

Remède. À la fin de `image(dt)`, puis juste après la fonction `alleger` :
```js
      if (vivant) dessiner(dt);
      if (!vivant || !(dt > 0)) return;
      peine(dt);
…
    var tPeine = 0, nPeine = 0;
    function peine(dt) { if (P.allege !== 1) return; tPeine += dt; nPeine++; if (tPeine > 18) { if (tPeine / nPeine > 0.036) alleger(); tPeine = nPeine = 0; } }
```
quad-nature.js, l’herbe d’abord (ordre du cahier, § 4), en douceur :
```js
ECHM = ECO ? 1 : 1.5, BUD = Q.budget, HER = 1, HERV = 1, AISE = BUD * 0.82, neuf = true;        // 1576
HER += (HERV - HER) * Math.min(1, dt); compter(saut ? 1e18 : t0 + MS + 0.8);                    // 1598
hP.n = hL.n = 0; u.nGazon.value.x = Q.pres * HER; u.nGazon.value.y = Q.gazon * HER;             // 1411
if (d - 2.9 < Q.pres * HER && hP.n < hP.cap)                                                    // 1416
if (d + 2.9 > Q.pres * HER * 0.78 && d - 2.9 < Q.gazon * HER && hL.n < hL.cap)                  // 1417
// 1761, dans l’objet rendu :
alleger: function (n) { HERV = n > 1 ? 0.55 : n > 0 ? 0.75 : 1; BUD = Q.budget * (n > 1 ? 0.6 : n > 0 ? 0.8 : 1); AISE = BUD * 0.82; },
```
et `BUD` à la place de `Q.budget` aux lignes 1600, 1601 et 1603. Ne jamais écrire dans `Q.budget` : cette table sert à toutes les parties. La fonction privée `alleger(s)` de la ligne 1049 est autre chose. Joué par la revue des mains : second cran après 18 s à 24 images par seconde, rien à 30 (économie d’énergie).

### Mineur

**2. Une arrivée interrompue est perdue** (`arrivee-non-gardee`) · 1222-1226, 1472, 1662 · sûre

Scénario. La ligne est franchie, un appel arrive pendant le ralenti (1,5 s). Au retour, « Quitter » ou « Recommencer » efface la réussite, les étoiles, le record ; en « Chacun son tour », le passage. Pareil si l’image se perd à cet instant, alors que le panneau promet « Votre progression est gardée ».

Remède :
```js
    function passe() { var r; if (P.phase !== 'fin' || P.res || !M) return null; r = M.resultat(false); r.fantome = P.rec && r.reussi && !o.garde ? P.rec.texte() : ''; return r; }
    function quitter() {
      var q = passe(), r = q || bilanDe(false);
      if (P.res) { r.affiche = true; if (P.noteFaite) r.note = true; } else if (!q) r.quitte = true;
…
    function recommencer() {
      var q = passe(); if (q && o.noter && !o.tour) { P.res = q; P.note = o.noter(q); }
```
Le menu compte et montre alors lui-même le résultat (quad.js 1750 et 1759-1766). Ne pas calculer `P.res` dans `arrivee()` : `quitter()` enverrait `affiche: true`, et le bilan ne serait montré nulle part.

**3. Après un record, le fantôme reste l’ancien** (`fantome-fige`) · 1662-1673 · sûre

Scénario. Chrono battu, « Refaire » : le fantôme est encore l’ancien, plus lent. La voiture le remplace aussitôt (voiture-jeu.js 1194-1204), et le menu promet « Son fantôme roulera ensuite avec vous » (quad.js 1175).

Remède. En tête du saut de `recommencer()`, à la place de `var d, i, k = 1;` :
```js
        var d, i, k = 1, g = P.note && P.note.record && P.res ? P.res.fantome : '', t = g && P.fantome ? lireFantome(S, g) : null;
        if (t && t.id === P.fantome.w.id) { P.fantome.releve = t; o.fantome = g; }
```
Tout premier record, sans fantôme en piste : il arrive au départ suivant depuis le menu. Le créer ici demanderait de connaître aussi le réglage « Rouler avec le fantôme » : pas nécessaire.

**4. Une erreur pendant un fondu laisse l’écran noir** (`sauter-sans-rattrapage`) · 1654 · sûre

Scénario. « Repartir », « Recommencer », « Demi-tour » : si quoi que ce soit lève pendant la remise en place, le voile reste noir et `P.fige` ne se vide plus ; seuls pause et quitter répondent.

Remède. Au bout de la chaîne de `sauter`, à la place de son dernier `});` :
```js
      }).then(null, function (x) { console.error(x); if (!vivant) return; P.fige = null; P.voile.classList.remove('on'); });
```

**5. La place d’un message est relue à chaque image** (`message-mise-en-page`) · 200 et 264 · sûre

Scénario. Rien de visible seul : pendant chaque message (1,7 à 4,8 s), une chaîne par image et une mise en page forcée en plein milieu de l’image, quand le téléphone peine déjà.

Remède. Ligne 200, puis en dernière ligne de `H.textes` (douze fois par seconde, après les écritures) :
```js
      if (h > mot.fin) efface();
…
      if (mots.dit()) placer(false);
```

**+ 6. « Recommencer » garde les ornières** (à décider) · 1662-1673 ; quad-sol.js 2558 · sûre, joué

Scénario. Le sol n’est pas refait : les ornières de l’essai raté restent. Calcul avec la vraie conduite (Tarasque, vases de 5, 6 et 7 m, 4RM courte, 70 % de gaz) : plantée à la première vase sur un sol neuf, elle passe en 21 s dès le deuxième essai. « Les bourbiers du lac » est donc plus facile en touchant « Recommencer » qu’en repartant du menu.

Remède, si l’on veut des essais égaux. quad-sol.js, après `S.creuser = creuser;` ; puis `S.neuf();` dans le saut de `recommencer()`, juste avant `S.fenetre.suivre` :
```js
    S.neuf = function () { var s, q; for (s = 0; s < oN; s++) { q = oCle[s]; oOu[q] = -1; oCle[s] = -1; oubliee(q % nBlocs, floor(q / nBlocs)); } if (oD) { oD.fill(0, 0, oN * BB); oC.fill(0, 0, oN * BB); } oN = 0; };
```
Joué sur Barnabé : 42 cm d’ornière, puis hauteurs et normales identiques au sol neuf, en 0,13 ms.

**7. Derrière un carton oublié, tout tourne** (`bilan-pleine-cadence`) · 1445-1451 · fait sûr, effet sur la batterie non mesuré

Scénario. On pose le téléphone sur la table devant le bilan ou l’exposé : soixante images complètes par seconde tant que le carton est là, et la mission suivante part sur un appareil déjà chaud.

Remède, à la suite de `peine(dt)` (point 1). C’est le chemin déjà pris quand l’appli passe derrière une autre avec un carton ouvert (`surPause`, 1696) ; tous les boutons du carton sortent déjà de la pause. Pas dans « Rouler ensemble », où les autres attendent mes images.
```js
      tCarton = P.panneau ? tCarton + dt : 0; if (tCarton > 60) { tCarton = 0; e.pause(true, 'carton'); }
…
    var tCarton = 0;      // à côté de tPeine
```
Dessiner une image sur trois, comme proposé d’abord, ferait saccader le lent tour de caméra.

---

## Image

**8. Quatre contextes fermés restent tenus par un tableau** (`verdicts-contextes`) · quad-images.js 31 et 135-142 · **sans effet aujourd’hui, gênant dès que les fichiers « -hd » seront servis** (`gere` n’est appelé que pour eux, quad-modeles.js 547) · retenue sûre, poids probable

Scénario. Haute finesse téléchargée, quatre missions à la suite : les contextes des parties fermées restent joignables. Or WebKit ne rend la mémoire graphique d’un contexte perdu qu’à sa destruction : `forceContextLoss()` ne détruit rien. Jusqu’à quatre images de 58 à 71 Mo s’empilent, au moment où la partie suivante en demande le plus.

Remède (le même que dans `memoire.md`) :
```js
  var verdicts = new WeakMap();
…
    var gl = renderer.getContext(), oui;
    if (verdicts.has(gl)) return verdicts.get(gl);
    if (gl.isContextLost && gl.isContextLost()) return false;
    oui = essaie(THREE, renderer); verdicts.set(gl, oui); return oui;
```
La règle vaut partout : après la sortie, ne garder aucune référence à `gl`, au canevas ou au `renderer`.

**9. Après deux heures, les vieilles traces reparaissent** (`horloge-traces`) · quad-effets.js 1083 (horloge repliée en 1481) · mineur, sûre, très rare

Scénario. Sortie libre de plus de deux heures sans quitter : à la 7 200e seconde, tout le ruban de traces (240 à 520 segments) redevient neuf d’un coup.

Remède. À la place de `' float ag = uTr - vTr.x, fy = fract(` :
```js
' float ag = uTr - vTr.x; if ( ag < -1.0 ) ag += 7200.0; float fy = fract(
```
Pas de `mod( …, 7200.0 )` : une trace datée d’un cheveu dans le futur deviendrait vieille de deux heures et clignoterait.

---

## Missions — `js/sim/quad-missions.js`

**+ 10. La réserve des pistes retient le terrain décodé pour toujours** · 484, 487, 535 (moteur.js 13, 16, 64) · **GÊNANT**, sûre, joué

Scénario. `RESEAU.cle` est la carte décodée elle-même (`S.carte`, relief compris, 62 Mo). Dès qu’une mission ou un chrono a tracé une ligne par les pistes, le menu a beau appeler `oublier()` au bout de quatre minutes, la carte reste jusqu’à la fermeture de l’appli. Au départ suivant sur un autre terrain, deux terrains cohabitent pendant tout le décodage, au pic du chargement ; en sortie libre ailleurs, l’ancien reste toute la sortie. Mesuré : 60 Mo toujours là après trois passages du ramasse-miettes.

Remède, trois lignes (les mêmes que dans `memoire.md`) :
```js
  var RESEAU = new WeakMap();
    if (RESEAU.has(cle)) return RESEAU.get(cle);
    o = { N: N, T: T }; RESEAU.set(cle, o); return o;
```
Joué : carte rendue, 0 Mo, et mêmes lignes au millimètre. Essai à ajouter : point 31.

**11. Un adversaire reposé arrête l’image** (`rival-remis-en-place`) · 1138 (moteur.js 667) · mineur, sûre

Scénario. Course à quatre : un adversaire coincé 3,5 s, ou sur le toit, est reposé d’un bloc ; `replacer` fait alors 76 à 480 sous-pas dans la même image, qui saute, et recommence s’il se recoince.

Remède : la longue boucle ne tourne que pour une vitesse nulle (quad-physique.js, `if (vit === 0)`). Restent 66 à 120 sous-pas.
```js
GG.sim.quadPhysique.replacer(w, { x: PV.x, z: PV.z, cap: PV.cap, vitesse: 2 });
```

---

## Sons

**12. Les sons d’une autre machine se calculent en route** (`sons-autre-machine`) · quad-jeu.js 1252 et 1266 · mineur, sûre

Scénario. « Le buggy en panne » : la Tarasque attend à 69 m ; quatre tables de 34 à 62 ms se calculent d’un bloc pendant le film du départ. En roulant ensemble, ce serait en pleine route, à l’approche d’un ami.

Remède. À la place de `if (M) poser();` (l’attente de la ligne 1283, 4 s au plus, s’en charge déjà ; `preparer` accepte une liste, quad-sons.js 566 et 586) :
```js
      if (M) { poser(); if (prepSon) prepSon = Promise.resolve(sim.quadSons.preparer([idVeh].concat(M.autres.map(function (a) { return a.id; })))).then(null, function () { }); }
```
Pour « Rouler ensemble » : passer de même les machines de tous les joueurs.

---

## Chargement

### Gênant

**13. « Annuler » pendant la compilation : la partie ne se ferme jamais** (`abandon-compilation-nature`) · quad-nature.js 1759 · sûre

Scénario. « Annuler » vers 91 %, pendant « La forêt prend place… », puis nouveau départ : la barre piétine douze secondes à 55-59 %. three.js interroge ses programmes toutes les 10 ms ; `dispose()` les a effacés, sa minuterie lève, et la promesse n’est plus jamais tenue. La minuterie `bar.m` retient alors tout : textures, terrain, contexte, plus de 200 Mo jusqu’à la fermeture de l’appli ; autant à chaque nouvel abandon au même endroit.

Remède, celui de `memoire.md` : la borne de 6 s de l’avion (avion-jeu.js 2444) et de la voiture (voiture-jeu.js 1092), et l’arrêt dès que l’image est coupée.
```js
groupe.children.forEach(function (m) { m.visible = true; });
var tFin = maintenant() + 6000;
return Promise.race([renderer.compileAsync(groupe, noire, scene), new Promise(function (ok) { (function voir() { if (gl.isContextLost() || maintenant() > tFin) ok(); else setTimeout(voir, 100); })(); })]).then(function () {}, function () {});
```

**14. Image perdue pendant le chargement** (`image-perdue-au-chargement`) · quad-jeu.js 1194, 1241, 1290 ; quad.js 1653-1672, 1695 · sûre

Scénario. La mémoire graphique manque pendant le chargement ; « L’image s’est coupée » propose « Réessayer ». Notre chaîne continue derrière. Sur iOS 17 à 26, le premier nuanceur neuf rend `null` et lève : 1 à 5 s plus tard, l’écran se ferme, panneau compris. Si le joueur a touché « Réessayer » à temps, c’est pire : la promesse de l’ancienne partie est rejetée, le menu pose `fini = true` et n’entendra plus la fin de la nouvelle : pas de bilan, tour de « Chacun son tour » perdu, pas de retour au salon.

Remède : le **bloc P** de `memoire.md` (`coupee()`, `ouvert()`, fin de chaîne), puis le **bloc A** de `mains.md` (jauge arrêtée, moteur tu, exposé rendu au joueur). Rien d’autre à poser. Relu et posé ici : l’ancienne promesse se tient sans bruit, le panneau reste, les fichiers abîmés et « Annuler » passent comme avant.

**15.** Image et textures à rendre avant de fermer : voir le point 27, même bloc P.

### Mineur

**16. Le terrain reste pendant qu’un autre jeu se charge** (`terrain-garde-chez-les-autres`) · quad-jeu.js 1207 ; quad.js 2497 · sûre. **Sans effet après une mission tant que le point 10 n’est pas corrigé.**

Scénario. Fin de partie, puis l’avion ou la voiture dans les quatre minutes : 62 à 73 Mo de terrain décodé restent là pendant que l’autre jeu déplie son propre décor.

Remède, celui de `memoire.md` : la coque appelle `cashout` chaque fois que l’on quitte le jeu (app.js 3218, 3900, 4141). La ligne d’abord proposée pour charge.js 516 devient inutile.
```js
  mod.cashout = function () { fermeSalon(); if (GG.sim.quadJeu && GG.sim.quadJeu.oublier) GG.sim.quadJeu.oublier(); if (possede(PAGES, V.vue)) V.vue = 'accueil'; V.mot = ''; };
```

**17. Partie quittée : la fabrication continue un moment** (`abandon-fabrication-continue`) · quad-jeu.js 1269 et 1274 ; quad-decor.js 2002, 2040-2064 ; quad-nature.js 897 · sûre

Scénario. « Annuler » pendant « Le paysage s’installe… » : décor et nature continuent sur un contexte perdu, 1 à 5 s sur iOS 17 à 26 (jusqu’au premier nuanceur neuf, qui lève), jusqu’au bout sur les versions de WebKit à venir. Le départ suivant attend derrière, et trois grandes images restent ouvertes.

Remède : `annuler-non-transmis` de `memoire.md` (§ 1 pour quad-jeu.js, § 2 pour les deux autres). Il suppose le bloc P : sans lui, « Annuler » laisse `vivant` à vrai, et il faudrait `return vivant && e.ouvert();`. Ne pas faire lever le `progres` donné au décor commun ni au sol : ils l’appellent hors de leur `try`.

**18. Nature fabriquée après la sortie : jamais rendue** (`nature-non-rendue-apres-panne`) · quad-jeu.js 1277 · sûre. La partie est quittée pendant « La garrigue se prépare… » : `D` est déjà vide, `D.nature = n` lève avant que `rend` n’ait noté ce qu’il faut détruire. Remède, dans le bloc P : `n = P.n = x; rend(function () { x.detruire(); }); ouvert(); D.nature = n;`

---

## Menu — `js/games/quad.js`, `css/games/quad.css` (tous mineurs)

**19. Deux fenêtres : un réglage efface des étoiles** (`deux-onglets`) · quad.js 1447 et 2570 · sûre

Scénario. Deux onglets ouverts : on gagne des étoiles dans l’un, on change une couleur dans l’autre, resté sur le menu ; `enregistre()` réécrit toute sa vieille progression.

Remède. Dans le bloc `if (!branche)`, après `branche = true;` (le menu écrit toujours aussitôt ce qu’il change : relire ne perd rien) :
```js
      var relit = function () { if (!document.hidden) V.prog = lisProgres(); };
      root.addEventListener('storage', relit); document.addEventListener('visibilitychange', relit);
```

**20. Le menu s’anime sous la 3D** (`animations-menu-sous-3d`) · quad.css 71 et 115 · **incertain** : coût non mesurable ici

Scénario. Pendant toute la partie, le fil de lumière du bouton « En route » (désactivé, donc animé) et l’onde des punaises tournent sous l’écran 3D opaque.

Remède, une ligne sûre à la fin de quad.css, avant le dernier `@media (prefers-reduced-motion…)`. La coque fige déjà ses aurores en partie (style.css 210). Ne pas cacher tout le menu : il reparaît à la sortie.
```css
body.sim-ouvert .qd-go::after, body.sim-ouvert .qd-punaise::after { animation: none; }
```

**21. Une balade tuée en route n’est pas comptée** (`km-page-tuee`) · quad.js 309 · sûre, **laisser ainsi**. Une heure de sortie libre, un long appel, iOS ferme la page : ni kilomètres ni sortie. Rien d’autre n’est perdu ; écrire à chaque passage en arrière-plan, puis retrancher, coûterait plus que le gain.

**22. Une progression venue d’une version plus récente est appauvrie** (`version-plus-recente`) · quad.js 212-240 · sûre, **ne rien changer aujourd’hui**. Il n’existe pas de version plus récente, et tests/test_quad.js 144 exige que les missions inconnues soient jetées : les garder dans `assainit` ferait échouer l’essai. À reprendre le jour où `v` passera à 2.

---

## Machines

**23. L’écran du guidon se repeint même illisible** (`ecran-de-bord`) · quad-modeles.js 801, 803, 1033 · mineur, sûre pour le code, gain faible

Scénario. En vue de poursuite, l’écran fait une dizaine de points ; il est pourtant repeint, renvoyé et réduit jusqu’à cinq fois par seconde (256 × 160).

Remède : deux secondes entre deux envois quand la machine est petite à l’image (environ 135 points par mètre en poursuite, plus de 800 en vue du casque).
```js
if (ecran) ecran.maj(v, dt, A[PIX] > 250 ? 0.2 : 2);      // 1033
maj: function (v, dt, pas) {                              // 801
if (T < pas && vu[0] >= 0) return;                        // 803
```

---

## Ciel

**24.** Rien à faire. Les images laissées ouvertes quand on quitte (`image-ciel-non-fermee`) étaient vraies ; l’atelier du ciel les a corrigées (`if (mort) { fermer(img); return; }`, deux fois).

---

## Ensemble — `js/sim/quad-ensemble.js`

**+ 25. Le salon garde le terrain de la sortie précédente** · `E.terrain` et `E.revenir` (vers 1100 et 1125) · **GÊNANT dès que la 3D sera branchée**, sûre

Scénario. Salon ouvert, sortie dans l’Estérel, retour, réglages, sortie à Barnabé : `sol` tient toujours le premier terrain (62 Mo, ornières et fenêtres en plus) pendant tout le chargement du second. Et si le salon s’est fermé pendant la partie, `E.revenir` sort aussitôt (`fini`), alors que le menu garde ce salon dans `V.cible.ensemble` (quad.js 2397).

Remède :
```js
    E.terrain = function (S) { sol = S && S.sonde ? S : null; if (!sol) monV = null; };
    E.revenir = function () { monV = sol = null; if (fini ||      // la suite inchangée
```
et, au branchement dans quad-jeu.js : `E.terrain(S); rend(function () { E.terrain(null); });`. Le cahier (§ 8.3) ne dit encore rien de `E.terrain` : l’ajouter. À prévoir aussi au branchement : les sons des autres machines (point 12) ; pas de pause automatique devant un carton (point 7).

---

## Physique

**26. Un objet et une chaîne par paire de machines et par image** (`toucher-prepare`) · quad-physique.js 188, 1210 et 1250 · mineur, sûre

Scénario. Course à quatre : douze objets et douze chaînes par image, même loin les uns des autres ; câble tendu vers la machine d’un ami : à chaque sous-pas. Contraire à la règle du cahier (rien ne se crée en roulant).

Remède. `var PAR_ID = {};` juste avant `function preparer(id, o)`, puis aux deux lignes `L = preparer(w.id);` :
```js
L = PAR_ID[w.id] || (PAR_ID[w.id] = preparer(w.id));
```

---

## Socle : à signaler à la session qui publie, ne pas modifier

### Gênant

**27. Le tampon d’image est réduit trop tard** (`tampon-ecran-apres-perte`) · ecran.js 629-633 · sûre (code de WebKit)

Scénario. À la fermeture, `canvas.width = 1` vient après `forceContextLoss()` : WebKit ne redimensionne plus un contexte perdu. L’image de la partie finie (58 à 71 Mo) attend le ramasse-miettes, et l’on enchaîne les missions ; après un « Annuler », les textures jamais rendues attendent avec elle. L’avion et la voiture font de même.

Socle : `canvas.width = canvas.height = 1` **avant** `dispose()` et `forceContextLoss()`. Chez nous, en attendant : le **bloc P** de `memoire.md` (quad-jeu.js 1247 et 1284). Sa liste de textures se vide une fois la partie prête : elle ne grossit pas en roulant.

**28. En pause, l’écran reste allumé sans fin** (`veille-en-pause`) · ecran.js 356-368 et 579-586 · sûre

Scénario. Une pause « pour passer à table », et le téléphone oublié là vide sa batterie, dans les trois jeux 3D. Pas de contournement chez nous.

Socle : rendre `sommeil` dans `pause(true)`, à côté de `if (film) film.pause();` ; dans `veille()`, `if (!ouvert || document.hidden || e.enPause) return;`, et le même contrôle dans son `then` (sinon chaque toucher du panneau le redemande). La reprise appelle déjà `veille()`.

### Mineur

**29. Les reflets se refiltrent en une seule image** (`reflets-d-un-bloc`) · monde.js 1684 · **incertain** : 13 à 17 petites passes selon la qualité, au plus toutes les 8 s et tous les 500 m. Rien à faire sans l’avoir vu au compteur d’un iPhone 11.

**30. Petites créations à chaque image** (`petites-creations`) · commandes.js 396 (`getGamepads`), decor.js 747 et 928 · sûre, invisible. Seulement si l’on rouvre le socle.

---

## Essais

**31. Contre le retour du point 10**, dans la partie rapide de tests/test_quad_missions.js (joué : rouge aujourd’hui, vert après correction, 40 ms) :
```js
function memoire() {
  require('v8').setFlagsFromString('--expose_gc');
  var ramasse = require('vm').runInNewContext('gc'), temoin, k = 0;
  (function () {
    var P = [{ pts: [0, 0, 100, 0], longueur: 100, largeur: 3 }, { pts: [100, 0, 100, 100], longueur: 100, largeur: 3 }], S = { id: 'x', carte: { x: 1 }, x0: 0, z0: 0, pistes: P,
      surPiste: function (q, s, o) { o.x = q ? 100 : s; o.z = q ? s : 0; o.s = s; o.largeur = 3; return o; },
      pistePres: function (x, z, r, o) { o.piste = x < 99 ? 0 : 1; o.s = x < 99 ? x : z; o.ecart = 0; o.largeur = 3; return o; } };
    temoin = new WeakRef(S.carte); QM.ligne(S, [[10, 0], [100, 80]]);
  })();
  return new Promise(function (ok) {
    (function tour() { ramasse(); if (++k < 4) { setTimeout(tour, 10); return; } verifie(!temoin.deref(), 'une partie finie rend son terrain : la réserve des pistes ne le retient pas'); ok(); })();
  });
}
```

**32. À rejouer dans le navigateur une fois les corrections posées** (la perte d’image se simule par `gl.getExtension('WEBGL_lose_context').loseContext()`) :
- « Annuler » pendant « La forêt prend place… », puis un autre départ : la barre ne doit pas s’arrêter douze secondes à 55-59 % ;
- image perdue à 60, 75 et 90 % : le panneau reste seul ; « Réessayer » aboutit, et la fin de cette partie donne bien son bilan au menu ;
- arrivée franchie, pause dans la seconde, « Quitter » : le bilan paraît dans le menu, les étoiles sont comptées ;
- chrono battu, « Refaire » : le fantôme est le nouveau ;
- dix parties de suite sur trois terrains : la mémoire de la page revient au même niveau.

---

## Chiffres utiles

- **Créations par image, en roulant** : physique 0 par sous-pas, 1 objet et 1 chaîne par paire de machines (point 26) ; sol, ponts, décor, ciel, nature, effets, missions 0 ; machines 4 petites chaînes par pilote ; sons 0, plus une source par bruit ponctuel ; affichage 6 à 12 chaînes douze fois par seconde ; socle 1 tableau.
- **Physique** : sous-pas de 1/240 s (1/120 pour rivaux et fantôme), `dt` borné à 0,1 s, donc 24 sous-pas au plus : pas de spirale. Node, à quatre machines : nature 1,64 ms, physique 1,46, décor 1,29, mission 0,37, machines 0,27, sol 0,13.
- **Ce qui revient de temps en temps** : ombre proche tous les 9 m (4 appels, 49 000 triangles, une image) ; ciel 0,10 à 0,18 ms par image pendant environ 290 images, tous les 30 m de dénivelé ; reflets au plus toutes les 8 s ; première ornière 5 Mo, une fois ; carte topographique 365 ms en tranches de 7 ms, en pause ; remise en place du joueur 7 à 126 ms, sous le fondu.
- **Après la sortie** : terrain 62 Mo pendant 4 min (toujours, après une mission : point 10) ; sons 22 Mo pendant 90 s (5 min si la partie n’a pas commencé) ; tables du sol 10 Mo à vie ; image 58 à 71 Mo jusqu’au ramasse-miettes. Rouvrir un terrain oublié : 3,3 s dans Node et 26 Mo de travail.
- **Bornes** : 24 miettes ; chemin 1 200 points ; 256 blocs d’ornières ; 420, 760 ou 900 grains ; 240, 420 ou 520 traces ; fantôme 24 000 lettres, 8 chronos, 192 Ko au plus dans la progression ; salon 6 joueurs, 16 états chacun, 48 messages.
- **Contextes** : un d’essai, puis un par partie ; WebKit en admet 16 et recycle le plus ancien.
- **WebKit, iOS 17 à 26** : sur un contexte perdu, `createShader` et `createProgram` rendent `null`, et three.js lève au premier nuanceur neuf ; un contexte perdu ne rend sa mémoire qu’à sa destruction.

## Contrôlé et trouvé bon

- `finir()` referme tout dans l’ordre inverse, sans danger s’il passe deux fois ; quitter en pause, au bilan ou par le bouton retour marche.
- Recommencer vingt fois ne fait grandir aucune mémoire : fenêtres des adversaires, obstacles et réserves des machines sont rendus (seules les ornières restent, point 6).
- Variables de module des fichiers quad-*.js relevées une à une : hors points 8 et 10, seulement des constantes ou de petits brouillons.
- Aucune création par sous-pas ni par image dans le sol, la nature, le ciel, les effets et les missions.
- Attentes bornées : décor 12 s, effets 6 s, compilation 8 s, capteur 20 s, remise en place 2,5 s ; seule la nature ne l’était pas (point 13).
- Un seul contexte par partie ; image perdue en route : « Reprendre » relance à la même place en sortie libre.
- Haute finesse illisible : la base prend le relais, et le fichier est jeté.
- Réponse en retard d’un chargement abandonné : sans effet sur le suivant, hors image perdue (point 14).
- Progression : relue avant chaque ajout, jamais comptée deux fois, remise d’aplomb si elle est abîmée, allégée de ses fantômes si la place manque.
- Lancer Crampons vide le décor des autres jeux (charge.js 516).
- Horloges repliées : vent 64 s et 1 024 m, sans saut ; monde 3 600 s ; eau et effets 7 200 s (sauf les traces, point 9).
- Rampes de son programmées seulement si la cible change ; les rampes passées sont effacées par WebKit à chaque bloc (lu dans son code).
- Sons : un seul contexte audio partagé, jamais recréé.
- Carte topographique : en pause seulement, minuteries arrêtées à la fermeture, rendue en sortant.
- Régulateur : le mode économie d’énergie (30 images par seconde) n’est pas pris pour une lenteur (seuil 36 ms).
- Téléchargements de fond : après un oui, un fichier à la fois, arrêtés au départ suivant.
- « Rouler ensemble » : rien ne grandit pendant une sortie, tout s’arrête en partant (version de 11 h 26).
- Écouteurs du menu posés une seule fois ; aucun flou d’arrière-plan sur l’image 3D ; vibreur sans effet sur iPhone.

## Pas lu

quad-decor.js 1 à 769 ; quad-nature.js 60 à 860 et 1625 à 1735 ; quad-modeles.js 1 à 230, 280 à 480, 604 à 760 et 1100 à 1465 ; quad-effets.js 1 à 1040 ; quad-missions.js 1 à 214 et 700 à 862 ; quad-sol.js 330 à 1860, 2060 à 2110 et 2400 à 2526 ; quad-sons.js 1 à 527 et 880 à 980 ; quad-carte.js 1 à 225 et 300 à 455 ; quad-charge.js 130 à 325 : nuanceurs, formes et tables, parcourus seulement pour leurs variables de module.
