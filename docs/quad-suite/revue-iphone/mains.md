# Crampons sur un vrai iPhone : les mains, les oreilles, la page

Compte rendu du contradicteur, 24 décembre, lignes relues à 11 h 15 UTC. Des 25 trouvailles du premier lecteur, 24 sont confirmées, souvent avec un remède corrigé, une reste incertaine ; « + » : ce qu’il avait manqué. **Rien de bloquant.**

Rien n’a tourné sur un iPhone, rien n’a été vu à l’écran. Les remèdes ont été posés sur des copies, avec ceux des deux revues voisines : `quad-jeu.js` porte ensemble `memoire.md`, `duree.md` et celle-ci ; `quad-missions.js` et `quad.js`, la mémoire et celle-ci. Chaque texte à remplacer y existe une seule fois, l’ES5 passe, aucun nom n’est resté non déclaré. Joués dans Node : la mission reprise après une coupure, le décompte de la reprise, le retour du capteur, la garde « page agrandie ». Copies à comparer tant que la séance dure : `/tmp/claude-0/s/863124522819/scratchpad/mains/patch/` (`quad-jeu.js`, `quad-missions.js`, `quad.js` ; les `…-patch.js` donnent chaque retouche avec son ancre).

`quad-jeu.js` s’assemble depuis `/home/user/atelier/jeu/src/` : chercher le nom de fonction si la ligne a bougé.

**Qui fait quoi**
- partie (quad-jeu.js, quad-missions.js) : §§ 1, 2, 3
- finesse, téléchargement (quad.js, quad.css) : § 4
- image, nature, ciel : rien ici
- ensemble (quad-ensemble.js) : § 5
- session qui publie (pièces communes) : § 6

**Même défaut, autre clé chez les autres relecteurs** (ne le corriger qu’une fois) :
- `relance-chargement-sourde` = `relance-bilan-perdu` (mémoire) ; `coupure-pendant-le-chargement` = `image-perdue-au-chargement` (mémoire, durée 14) : poser le « bloc P » de `memoire.md`, plus les compléments du bloc A ci-dessous.
- `allegement-un-seul-cran` = `alleger-sans-suite` (durée 1) ; `panneau-oublie-3d-tourne` = `bilan-pleine-cadence` (durée 7) : poser les remèdes de `duree.md`.
- `ecran-allume-en-pause` = `veille-en-pause` (durée 28).

---

## 1. Partie — `js/sim/quad-jeu.js`

### Bloc A : l’image se coupe. Poser d’abord le « bloc P » de `memoire.md`, puis ceci — GÊNANT

| clé | lignes | ce que vit le joueur | certitude |
|---|---|---|---|
| `relance-chargement-sourde` | 1228-1235, 1290 ; quad.js 1653, 1695 | Coupure pendant le chargement, « Réessayer » : l’échec de l’ancien chargement arrive au menu, qui se croit rendu. La sortie relancée finit dans le vide : passage de « Chacun son tour » non compté, « Mission suivante » morte. **Réglé par le bloc P.** | sûr |
| + `coupure-pendant-le-chargement` | 1231, 1241 | Reste après le bloc P : la jauge continue de courir derrière le panneau, et `dejaEssaye = true` saute l’exposé d’une mission que le joueur n’a jamais vue. | sûr |
| + `moteur-sous-image-coupee` | 1245 ; ecran.js 461-471 | Coupure en roulant : la boucle s’arrête, mais personne n’appelle `surPause`. Le moteur tient sa note sous « L’image s’est coupée » jusqu’à ce que l’on touche un bouton. | sûr |
| `mission-perdue-image-coupee` | 1231, 1245, 1262, 1346 | Une mission de dix minutes (tour du plateau : 600 s pour le conducteur simulé) repart de zéro alors que le panneau dit « Votre progression est gardée. » L’avion et la voiture gardent le dernier passage (avion-jeu.js 2393, voiture-missions.js 601). | code sûr ; coupure rare depuis iOS 17.1 (WebKit 261331, 262610, 262628), encore possible par manque de mémoire |

```js
// relancer(), l. 1229-1231 : « avant » se lit avant finir()
var x = {}, k, avant = P.phase === 'charge' || P.phase === 'pret';
for (k in o) x[k] = o[k];
x.allegee = true;
if (!avant) {                                       // coupée avant d’avoir roulé : l’exposé reste à lire, et ce qu’une première coupure avait mis de côté reste gardé
  x.dejaEssaye = true; x.garde = M && !P.libre && M.emporter ? M.emporter() : null;
  x.reprise = P.libre && moi ? { x: moi.v.x, y: moi.v.y, z: moi.v.z, cap: moi.v.cap } : x.garde ? x.garde.reprise : null;
}

// juste avant avancement(), l. 1241 : l’écran commun appelle peutReprendre à l’instant même de la coupure (ecran.js 476)
function aReprendre() {
  if (P.bruits) P.bruits.pause(true); if (P.sons && P.sons.pause) P.sons.pause(true);
  if (P.phase === 'charge' || P.phase === 'pret') clearInterval(bar.m);
  return P.phase === 'bilan' || P.phase === 'fin' ? '' : P.phase === 'route' && (P.libre || M && M.emporter && M.emporter()) ? 'vol' : 'debut';
}
function avancement(p, t) { if (!vivant || !e.ouvert() || coupee()) return; /* la suite inchangée */ }

// l. 1245
peutReprendre: aReprendre, motReprise: P.libre ? 'Reprendre la sortie' : 'Reprendre au dernier passage', motGarde: P.libre ? 'Votre sortie est gardée' : 'Votre mission est gardée' });

// après la l. 1262 (« Cette mission n’est pas encore prête. »)
if (M && o.garde) M.retrouver(o.garde);

// installer(), l. 1346
var d = M && o.garde ? M.reprise : depart(), i;

// recommencer(), juste avant « if (M) { M.detruire(); nouvelleMission(); } »
o.garde = null;

// bilan(), l. 1682 : pas de fantôme d’un tour repris au milieu
r.fantome = P.rec && r.reussi && !o.garde ? P.rec.texte() : '';
```
`coupee()` vient du bloc P (`duree.md` l’appelle `perdue()` : n’en garder qu’une). Si le point 2 de `duree.md` est posé, mettre aussi `&& !o.garde` dans `passe()`. Les fonctions `M.emporter` et `M.retrouver` sont au § 2 ; sans elles, ce bloc marche quand même : la mission repart du début, comme aujourd’hui.

### Bloc B : la reprise, dans `image()` (l. 1445-1448)

- `reprise-sans-delai` — l. 1448, 1699 — GÊNANT, sûr. « Reprendre » à 40 km/h : la machine repart à l’instant du toucher, les pouces encore sur le panneau. La voiture laisse 1,5 s (voiture-jeu.js 1449). Joué : 3, 2, 1, départ à 1,5 s ; à l’arrêt, départ immédiat.
- `neutre-pris-pendant-la-pause` — l. 1698, 1728 — mineur, sûr. Le « tout droit » est pris téléphone tenu pour toucher le panneau (10° d’écart : 12 % de braquage ; 15° : 22 %), alors que le texte promet la position de reprise.
- `neutre-au-toucher` — `partir()` 1432, `recommencer()` 1671 — mineur, sûr, petit effet. Le neutre est pris pendant que le pouce pousse le bouton.

```js
// dans image(), à la place de la l. 1448
var k;
if (dt > 0 && P.arret) { P.arret = false; k = C.cmd.inclinaison; if (k && P.neutre) k.reprendre(); else if (k) k.garder(35); P.neutre = false; }
if (dt > 0 && P.reprend > 0) {
  P.reprend -= dt; k = P.reprend > 0 ? Math.ceil(P.reprend * 2) : 0;
  if (k !== P.nReprend) { P.nReprend = k; if (k) { H.toast(String(k), 'compte'); joue('bip', { volume: 0.4 }); } }
  if (k) { C.lire(dt, moi.v); dessiner(0); return; }
}

// surPause(), l. 1699 : en tête du « else »
P.reprend = P.phase === 'route' && !P.fige && abs(moi.v.vitesse) > 3 ? 1.5 : 0; P.nReprend = 0;
// surPause(), juste avant ouvrirPause(…)
if (cause === 'pose') P.neutre = true;
// sauter(), juste avant P.voile.classList.add('on')
P.reprend = 0;
// partir() l. 1432 et recommencer() l. 1671 : à la place de C.cmd.calibrer();
P.neutre = P.arret = true;
// 'commande', l. 1728 : à la place de C.cmd.calibrer();
P.neutre = true;
```
Pas de décompte en « Rouler ensemble », où le monde ne s’arrête pas.

### `allegement-un-seul-cran` — `alleger()` 1770-1773 — GÊNANT, sûr
L’écran commun ne prévient qu’une fois (`_lent`, ecran.js 550) ; le décor a deux crans (quad-decor.js 1955), le second ne sert jamais, et quad-nature.js (l. 1761) ne sait pas s’alléger. Téléphone chaud : plus rien ne se passe. Remède : `duree.md`, point 1. Joué avec le bloc B : second cran après 18 s à 24 images par seconde, rien à 30 (économie d’énergie).

### `verrou-panneaux-figes` — styles, l. 146, 151, 152 — GÊNANT, sûr (code de WebKit)
Verrou de rotation mis : l’écran commun tourne l’image d’un quart de tour, mais `touch-action` compte dans les axes de la page. `pan-y` interdit alors de faire défiler au doigt : les dernières lignes de la pause sont hors d’atteinte.
Aux trois endroits : `touch-action: pan-x pan-y`.

### `pause-lignes-cachees` — l. 152, `htmlPause` 1033-1045 — GÊNANT, sûr (calcul)
Six réglages de 47 px font 282 px (329 pour la Sauterelle), Safari couché en montre 230 à 263 : « Pédales » et « Sons » sont cachés, sans rien qui le dise.
```js
// un style de plus, avant '.qj-note {…'
'.qj-pause > .sim-defile, .qj-carte > .suite { padding-bottom: 14px; -webkit-mask-image: linear-gradient(180deg, #000 calc(100% - 20px), transparent); mask-image: linear-gradient(180deg, #000 calc(100% - 20px), transparent); }',
```
Et remonter la ligne `segments('sonore', 'Sons', …)` (l. 1042) juste avant `segments('aide', 'Conduite', …)`.

### Mineurs

- `panneau-oublie-3d-tourne` — `image()` 1445 — sûr. Exposé ou bilan laissé ouvert : la 3D tourne à pleine cadence, écran allumé. Remède : `duree.md`, point 7 ; tous les boutons de ces panneaux savent sortir de la pause.
- `expose-coupe-sans-signe` — l. 151, `cadrer()` 1429 — sûr. Un exposé trop long défile, mais rien ne le montre (appli posée sur l’écran d’accueil : 16 missions sur 27 dépassent, de 39 px au plus). Même style que ci-dessus, et :
```js
// à la fin de cadrer()
suite(c && c.querySelector('.corps'));
// à côté : le conseil s’en va d’abord ; s’il reste une suite, le bas s’efface
function suite(q) { if (!q) return; q.classList.remove('serre'); q.classList.remove('suite'); if (q.scrollHeight > q.clientHeight + 2) q.classList.add('serre'); if (q.scrollHeight > q.clientHeight + 2) q.classList.add('suite'); }
```
  l. 151 : `#sim-plein.petit .qj-depart .conseil, .qj-depart .serre .conseil { display: none; }`
- `recommencer-sans-question`, + `quitter-sans-question` — `agir()` 1711-1712 — sûr. Un doigt de travers efface jusqu’à dix minutes ; la voiture pose la question. Le bouton qui efface vient en premier, à gauche : jamais sous le doigt qui vient de toucher.
```js
function longue() { return !!P.pause && !!M && !P.libre && M.passage > 0 && M.temps > 60; }
function demande(t, a, mot) { P.pause.el.querySelector('.bas').innerHTML = bouton(a, mot) + bouton('passage', 'Dernier passage', 'jeu') + bouton('non', 'Annuler'); noter(t); }
// dans agir(), à la place des deux lignes
case 'recommencer': if (longue()) { demande('Repartir du tout début\u00a0?', 'debut', 'Du tout début'); break; } recommencer(); break;
case 'debut': recommencer(); break;
case 'non': ouvrirPause(''); break;
case 'quitter': if (longue()) { demande('Quitter\u00a0? Il faudra repartir du début.', 'terminer', 'Quitter'); break; } quitter(); break;
case 'terminer': quitter(); break;
```
- `capteur-perdu-sans-retour` — `veilleCapteur()` 1415-1421 — sûr. Capteur muet 1,4 s (un appel, une bascule d’appli) : on finit la sortie au doigt. La voiture reprend l’inclinaison toute seule.
```js
// l. 1415
var tMuet = 0, perdu = false, capDe = -9, capVu = -9, pouce = false, tTravers = 0;
// veilleCapteur() : à côté de « perdu = true; », ajouter « pouce = false; »
// à côté
function capteurRevenu(ev) {
  var t = heure();
  if (!perdu || !vivant || e.enPause || P.phase !== 'route' || typeof ev.beta !== 'number') return;
  if (t - capVu > 1.2) capDe = t; capVu = t; if (t - capDe < 1) return;
  perdu = false;
  if (pouce) { H.toast('L’inclinaison est revenue\u00a0: voyez la pause', 'long'); return; }
  R.inclinaison = true; C.cmd.regler({ inclinaison: true }); P.neutre = P.arret = true; H.placer(); H.toast('L’inclinaison est revenue', 'long');
}
// installer(), après regardLibre();
ecoute(root, 'deviceorientation', capteurRevenu);
// avance(), après j = C.lire(dt, v);
if (perdu && abs(j.direction) > 0.08) pouce = true;
```
- + `neutre-repris-a-tort` — l. 440 — sûr. « Neutre repris » s’affiche même quand rien n’a été pris (capteur muet, téléphone à plus de 70° de travers). `case 'centrer': H.toast(c.inclinaison && c.inclinaison.centrer() ? 'Neutre repris' : 'Tenez le téléphone moins de travers', 'geste'); break;`
- `couche-sur-le-cote` (part de la partie) — fin de `veilleCapteur()` — sûr. Voir § 6. `tTravers = R.inclinaison && i && P.phase === 'route' && !i.muet() && !C.cmd.capteur.centre ? tTravers + dt : 0; if (tTravers > 3) { tTravers = -60; H.toast('Tenez le téléphone moins de travers', 'aide'); }`
- + `regard-coince` — `regardLibre()` 1766 — probable. Une capture de doigt perdue sans « lever » : regarder autour ne marche plus, et la vue reste tenue jusqu’à la fin. Ajouter `ecoute(c, 'lostpointercapture', lache);`.
- `affichage-agrandi` — l. 354 — probable (calcul). Écran de moins de 328 px de haut (Affichage agrandi, ou zoom de page de Safari à 115 %), direction au doigt : « Sur roues » passe sous « Pause ».
```js
// creerMains(), après B.redresser.classList.add('secours');
retire.push(e.surTaille(function (l, h) { el.classList.toggle('bas', h < 328); }));
// une chaîne de plus à la fin de STYLES_MAINS
'#sim-plein .qj.bas:not(.penche) .sim-rond[data-id="redresser"] { right: calc(var(--sa-d) + var(--u) * 232px) !important; bottom: calc(var(--sa-b) + var(--u) * 160px) !important; } #sim-plein .qj.bas.gaucher:not(.penche) .sim-rond[data-id="redresser"] { right: auto !important; left: calc(var(--sa-g) + var(--u) * 232px) !important; }'
```
- `secousses-animations-reduites` — `secousses()` 1576 — sûr. « Réduire les animations » n’arrête pas la caméra qui tressaute. Avant la fonction : `var calme = !!(GG.fx && GG.fx.reduced && GG.fx.reduced());` puis `if (c > 0.7) { if (!calme) K.choc(c); …` : la main sent toujours le choc.
- `panneaux-sans-nom` — `panneau()` 1018 — sûr. VoiceOver annonce une fenêtre sans nom et reste derrière. Après `e.el.appendChild(d);` : `var h = d.querySelector('h2, .tx'); d.setAttribute('aria-label', h && h.textContent || 'Panneau'); d.setAttribute('aria-modal', 'true'); d.tabIndex = -1; d.style.outline = 'none'; d.focus({ preventScroll: true });`
- `cibles-sous-48` (part de la partie) — l. 153 — sûr. Choix de la pause à 44 px. Sans les grandir : `position: relative;` à la fin de `#sim-plein .qj-seg button { … }`, et à la suite `.qj-seg button::after { content: \'\'; position: absolute; inset: -2px 0; }`.

## 2. Missions — `js/sim/quad-missions.js`

### `mission-perdue-image-coupee` (suite du bloc A) — juste avant `M.resultat`, l. 1151 — GÊNANT, joué dans Node
```js
M.emporter = function () {
  var n = {}, r = {}, k;
  if (M.etat !== 'encours' || !M.passage || D.autre || D.rivaux || D.charge) return null;
  for (k in N0) n[k] = N0[k]; for (k in M.reprise) r[k] = M.reprise[k];
  return { passage: M.passage, etape: M.etape, temps: M.temps, penalites: M.penalites, distance: M.distance, avance: M.avance, n: n, reprise: r, etats: P.map(function (p) { return p.etat; }), tenus: M.objectifs.map(function (q) { return q.tenu; }), des: DES.slice(), zero: ZERO.slice() };
};
M.retrouver = function (g) {
  var i, k;
  M.passage = g.passage; M.etape = g.etape; M.temps = g.temps; M.penalites = g.penalites; M.distance = g.distance; M.avance = g.avance; M.parti = true; M.compte = 0; DES = g.des; ZERO = g.zero;
  for (k in g.n) N0[k] = g.n[k]; for (k in g.reprise) M.reprise[k] = g.reprise[k];
  for (i = 0; i < P.length; i++) P[i].etat = g.etats[i];
  for (i = 0; i < M.objectifs.length; i++) M.objectifs[i].tenu = g.tenus[i];
  neuf = false; px = M.reprise.x; pz = M.reprise.z; prochaine(); dire(D.etapes[M.etape].t, 'etape', 5);
};
```
Dépannage, rivaux, berger, citerne et colis (autre machine, rivaux, charge) repartent du début, comme aujourd’hui.
Coupures simulées, puis reprises par le conducteur du banc d’essai : premiers-tours au passage 6 sur 13, trial-1 au 3 sur 6, spéciale de l’Estéron au 7 sur 14 : toutes gagnées, trois étoiles, chrono continu.

## 3. Sons — `js/sim/quad-jeu.js`

- + `moteur-sous-image-coupee` — GÊNANT, sûr. Réglé par `aReprendre()` (bloc A). Reste le cas « Petite avarie » (erreur de programme) : le moteur tourne encore sous ce panneau-là.
- `sons-coupes-pas-tous` — l. 1197, 1722 — mineur, sûr. « Coupés » et « Doux » n’agissent que sur le moteur et le sol ; bips, portes et fanfare restent à plein volume.
```js
function joue(nom, opt) { var q = { volume: 1 }, k; if (!P.sons || !(R.son > 0)) return; for (k in opt) q[k] = opt[k]; q.volume *= R.son; P.sons.jouer(nom, q); }
```
- + `sonnerie-coupee-apres-appel` — l. 1360 — mineur, probable (code de WebKit, `MediaSessionManagerCocoa.mm`, `updateSessionState`). Bouton de sonnerie sur silence, le jeu s’entend parce que la musique de l’appli a déjà joué. Après un appel, Siri ou un réveil, ce crédit est perdu : plus un son, sans un mot. Juste avant `P.sons = sim.sons.creer()` :
```js
try { if (root.navigator.audioSession) { root.navigator.audioSession.type = 'playback'; rend(function () { root.navigator.audioSession.type = 'auto'; }); } } catch (x) { /* iPhone plus ancien */ }
```

## 4. Chargement et menu — `js/games/quad.js`, `css/games/quad.css`

Chargement : voir le bloc A ; rien d’autre sous cet angle.

### `page-agrandie-emportee` — `surClic()` 1934 — GÊNANT, probable
Page agrandie en pinçant (le guide de l’appli le veut possible), puis « En route » : WebKit garde l’échelle du joueur (`WebPageIOS.mm`, `viewportConfigurationChanged`), la 3D s’ouvre agrandie, les pédales hors de l’écran, et l’écran de jeu bloque le pincement. Dans Safari, aucun script ne sait remettre l’échelle : il faut le demander avant.
**Ne pas tester `visualViewport.scale`** : il peut compter aussi le zoom de page réglé dans Safari (`VisualViewport.cpp`), et le jeu ne partirait plus jamais chez qui l’a mis à 115 %. Comparer les largeurs.
```js
// juste avant surClic()
var OUVRENT = /^(partir|partir-pret|partir-avant|balade|chronometrer|rouler|rejouer|s-partir|s-partir-oui|s-pret|s-rejoint)$/;
function agrandie(b) { // la touche le dit elle-même, sous le doigt, et reprend son nom dès que la page est réduite
  var v = root.visualViewport;
  function trop() { return !!v && v.width < document.documentElement.clientWidth * 0.95; }
  if (!trop()) return false;
  b.textContent = 'Page agrandie\u00a0: pincez-la pour la réduire';
  son('error');
  v.addEventListener('resize', function f() { if (trop()) return; v.removeEventListener('resize', f); if (visible()) montre(true); });
  return true;
}
// dans surClic(), juste avant « if (!b.classList.contains('qd-go')) renonce(); »
if (OUVRENT.test(a) && agrandie(b)) return;
```

### `texte-gonfle-couche` — quad.css l. 8 — GÊNANT, sûr (code de WebKit, `RenderBlockFlow.cpp`)
Téléphone couché, Safari gonfle de lui-même les textes longs du menu : notes de 15 à 22-25 px, titres de 18,5 à 22-25, à côté de textes courts restés petits. Ajouter à `body[data-jeu="quad"] { … }` : `-webkit-text-size-adjust: 100%; text-size-adjust: 100%;`

### Mineurs
- `vibrations-sans-effet` — `vueReglages()` 1275 — sûr. L’iPhone n’a pas `navigator.vibrate` : le réglage ne fait rien. `(root.navigator && typeof root.navigator.vibrate === 'function' ? bascule('vibre', …) : '')`
- `posture-sans-effet-au-doigt` — l. 1272 — sûr. « Se pencher : avec le téléphone » reste offert quand on conduit au doigt. `(oui ? '<div class="qd-regle"><b>Se pencher</b>' + … + '</p></div>' : '') + '</div><div>' +` (`oui` existe déjà dans la fonction).
- `cibles-sous-48` — quad.css l. 78 et 194 (46), 99, 142 et 180 (44), 231 (46 × 46) — sûr. Le guide demande 44, c’est respecté ; 48 est plus confortable : `min-height: 48px` (l. 99 : `height: 48px` ; l. 231 : 48 × 48).
- `annuler-la-saisie` — `lance()` 1650 — INCERTAIN (défaut WebKit 250792, vu sur d’autres jeux ; il faut une vraie secousse après avoir tapé un prénom ou un code). « Annuler la saisie » peut s’ouvrir en pleine piste. Après `arreteTout();`, un cadre ajouté puis retiré vide la mémoire des saisies (`FrameLoader.cpp`, `detachFromParent`) : `try { var f = document.createElement('iframe'); f.style.display = 'none'; document.body.appendChild(f); document.body.removeChild(f); } catch (x) { /* rien */ }`

## 5. Ensemble — `js/sim/quad-ensemble.js`

- + `invite-renvoye-en-quinze-secondes` — `battre()`, chercher `nHello > 4` (fichier en cours d’écriture) — mineur, possible. L’hôte partage le code, puis va dans ses messages : iOS suspend sa page, mais le relais le croit là tant que sa liaison n’est pas fermée. L’invité est renvoyé au bout de 15 s (« Cette sortie ne répond pas. »), quand partout ailleurs on attend trois minutes. `nHello > 11` : environ 36 s.

Machines, ciel, image, physique : rien sous cet angle. Aucun de ces fichiers ne touche à la page, aux doigts ni aux réserves.

## 6. Socle (à signaler à la session qui publie, ne pas modifier)

- `ecran-allume-en-pause` — ecran.js `pause()` 579-590, `veille()` 356 — GÊNANT, sûr. L’écran n’est jamais rendu en pause : téléphone oublié sur la table, il reste allumé jusqu’à la batterie vide, dans les trois jeux 3D. Pas de contournement chez nous. Rendre `sommeil` dans `pause(true)`, et dans `veille()` : `if (!ouvert || document.hidden || e.enPause) return;`, avec le même contrôle dans son `then`.
- + `moteur-sous-image-coupee` — ecran.js `panne()` 461 — même défaut dans l’avion et la voiture : y appeler `opts.surPause(true)`, sous `try`.
- `verrou-panneaux-figes` — avion.css 510 et 521 : même `pan-y`, même remède.
- `couche-sur-le-cote` — inclinaison.js `essaieNeutre()` 248 — mineur, sûr. Allongé sur le côté (plus de 53° de travers), le neutre n’est jamais pris et rien ne le dit. Notre phrase est au § 1.
- `musique-des-autres-applis` — sfx.js 1166, 1476 — mineur, probable. Dès que la musique de l’appli a joué, celle du téléphone s’arrête, même musique coupée dans les réglages. Le premier remède proposé était faux : il rendait les trois jeux 3D muets, sonnerie coupée. À la coque de choisir : ne préparer ses lecteurs que si la musique est voulue, et passer en `playback` pendant une sortie 3D.

## 7. Essais à ajouter
- Tailles : 693 × 270, 812 × 325 et 568 × 276 pour le jeu ; 320 × 550 pour le menu.
- Couper l’image (`WEBGL_lose_context`) à trois moments : au chargement (l’exposé doit revenir), en mission après deux portes (reprise au dernier passage, moteur muet), pendant le rechargement qui suit (la place est toujours gardée).
- Page pincée puis « En route » ; pause à 40 km/h puis « Reprendre » ; « Recommencer » après une minute.

---

## Chiffres utiles
- **Hauteur utile, Safari couché** : SE 331 ; 12 à 16 : 340 à 343 ; 11 : 364. **Appli posée** : SE 375 ; 12 à 14 : 390 ; 15 et 16 : 393 ; 16 Pro et 17 : 402 ; 11 : 414 ; Air 420 ; 14 Plus 428 ; 15 Pro Max 430 ; 16 Pro Max 440.
- **Exposés qui dépassent** (sur 27, et de combien au pire) : Safari, SE : 1, 15 px ; les autres : aucun. Appli posée : 12 à 14 : 16, 39 px ; 15 et 16 : 19, 36 px ; 16 Pro et 17 : 11, 27 px ; Air : 2, 9 px. Affichage agrandi 693 × 270 : 27, 76 px ; 568 × 276 : 27, 70 px ; 812 × 325 : 8, 21 px.
- **Réglages visibles en pause** (sur 6, ou 7 pour la Sauterelle ; 47 px chacun) : 331 px de haut : 4,9 ; 340 : 5,1 ; 364 : 5,6 ; 375 : 5,8 ; 390 : 6,1 ; 440 : 7 ; 270 : 3,6.
- **Doigts** : pédales à 16 px du bord et 20 du bas, plus les marges du téléphone ; boutons ronds de 52 px au moins, plus 5 de halo.
- **Sons** : environ 119 nœuds permanents et 24 communs, 8 voix brèves, 3 autres machines au plus ; 30 réglages par seconde ; tout est débranché 180 ms après la pause, le moteur audio suspendu après 30 s.
- **Conduite** : pas de 1/240 s, au plus 0,1 s rattrapée par image. Économie d’énergie (30 images par seconde) : image adoucie 1 à 3 s, puis rendue.
- **Chronos des étoiles** : tour du plateau 780 s, remontée 330, citerne 310, rivaux 300, spéciales 180 à 230, balcon 210, les autres 50 à 200.

## Contrôlé et trouvé bon
- Pédales, treuil et boutons lâchés au lever, à l’annulation, à la perte du doigt et de la fenêtre ; chaque doigt suivi à part ; loin des gestes du téléphone.
- Carte : second doigt, annulation, toucher ou glisser, densité bornée à 2.
- Temps borné, pas fixes, écrans à 120 Hz ramenés à 60 ; appli quittée : pause, horloge remise, aucun saut.
- Mode économie d’énergie reconnu ; verrou de rotation suivi, marges comprises, dans les deux sens.
- Capteur demandé dans un vrai toucher ; refus et silence expliqués ; « Au doigt » toujours possible ; pour l’invité, l’accord se donne à « C’est bon pour moi ».
- Avant-arrière dans le bon sens, avec zone morte ; neutre gardé après une pause, sauf tenue changée de plus de 35° ; téléphone posé 1,5 s : pause.
- Textes de 14 px au moins ; champs de saisie à 18 px (Safari n’agrandit pas) ; hauteurs `dvh` avec repli.
- Un seul message à la fois ; animations réduites respectées dans le menu ; un panneau ignore le doigt qui vient de l’ouvrir.
- Sortie libre reprise sur place après une coupure ; écran tenu allumé redemandé au retour ; WebKit n’exige un geste (5 s) que la première fois, donc l’invité lancé par l’hôte le garde aussi.
- Ni loupe, ni sélection, ni rebond, ni zoom au double toucher ; retour par le bord gauche : pause.
- Invitation partagée dans le geste, avec repli ; invitation entière collée : le code en est tiré.
- Son créé dans un geste, réveillé à chaque lever de doigt et à « Reprendre » ; coupé en pause, en quittant et derrière une autre appli ; écouteurs débranchés : il revient au toucher suivant.
- Résonance réglée sur la cadence du téléphone ; moteur audible sur un petit haut-parleur (harmoniques vers 360 Hz).
- Résultat gardé dès que le bilan s’affiche ; place au salon gardée dix minutes ; salon jamais redessiné sous un doigt, clavier conservé ; musique du menu muette en roulant.
- Pas de flou coûteux ; exposés entiers dans Safari couché ; plein écran jamais demandé sur iPhone (il n’existe pas : WebKit 206854).
- Rouler ensemble : heure commune recalée après une veille ; la machine d’un joueur en pause s’arrête chez les autres.

## Pas vu, à regarder sur un vrai téléphone
- Hauteurs des barres de Safari supposées (iOS 26 peut différer) ; centre de contrôle ou notification tirée en roulant : les pédales se lâchent, le jeu ne se met pas en pause.
- iOS 26.0 décale les éléments fixes d’environ 24 px après le clavier (WebKit 297779, 300523, 301857), corrigé pour l’essentiel en 26.1.
- Écouteurs sans fil branchés en pleine partie ; menu à 320 px de large ; « Rouler ensemble » côté 3D, pas encore branché.
- Un lien d’invitation ouvre Safari, pas l’appli posée : le texte donne déjà le code.
