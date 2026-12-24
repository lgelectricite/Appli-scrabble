# Crampons sur un vrai iPhone : le chargement et la mémoire

Compte rendu du contradicteur, 24 décembre. Lignes relues à 11 h 12 UTC. Les 18 trouvailles du premier lecteur sont confirmées, presque toutes avec un remède corrigé ; « + » : ce qu’il avait manqué.

Rien n’a tourné sur un iPhone. Les mégaoctets sont calculés, sauf ceux dits « mesurés » (Node). Tous les remèdes en code ont été posés ensemble sur des copies : chaque morceau cité existe une seule fois, l’ES5 passe, aucun nom n’est resté non déclaré. Ceux de la partie, des missions, des matières, du rivage, des adresses et des images HD ont en plus été joués dans Node. Copies à comparer, tant que la séance dure : `/tmp/claude-0/s/863124522819/scratchpad/copies/` (et `copies2/` pour les matières).

**Qui fait quoi** (ateliers de RESTES.md ; les trois côtés d’`annuler-non-transmis` se posent séparément sans rien casser)
- partie (quad-jeu.js, quad-missions.js) : `carte-retenue-par-les-missions` (trois lignes, 62 Mo : en premier), bloc P (cinq clés), `annuler-non-transmis` (deux ajouts), `depart-bloc`, `jeter-hors-ligne`
- image (quad-decor.js, quad-effets.js, quad-images.js, quad-modeles.js) : `annuler-non-transmis` avec `images-non-rendues-si-annule` et `photo-bloc` (un seul bloc de code), `matieres-ensemble`, `machines-ensemble` (une ligne, −21 Mo au plus haut), `rivage-en-double`, `relief-jetable`, `minuteries-bridees`, `verdicts-contextes`, `machines-images-non-fermees`
- nature (quad-nature.js) : `compile-nature-sans-limite`, `annuler-non-transmis`, `minuteries-bridees`
- finesse, téléchargement (quad.js, quad-charge.js, charge.js, sw.js, table.py) : `version-figee` (avant la première mise en ligne), `ciel-absent-des-listes`, `jeter-hors-ligne`, `reserve-autre-jeu`, `telechargement-au-retour`, `version-neuve-apres-question`, `silence-du-reseau`

**Même défaut, autre clé chez les autres relecteurs** (ne le corriger qu’une fois) : `image-perdue-au-chargement` (même clé dans durée) et `relance-bilan-perdu` = `relance-chargement-sourde` (mains) · `image-rendue-trop-tard` = `tampon-ecran-apres-perte` (durée) · `compile-nature-sans-limite` = `abandon-compilation-nature` (durée) · `annuler-non-transmis` = `abandon-fabrication-continue` (durée) · `nature-orpheline` = `nature-non-rendue-apres-panne` (durée) · `reserve-autre-jeu` = `terrain-garde-chez-les-autres` (durée) · `verdicts-contextes` : même clé dans durée. Si leurs remèdes diffèrent, le bloc P couvre tous ces cas à la fois.

---

## 1. Partie — `js/sim/quad-jeu.js` (mêmes textes, une fois chacun, dans `/home/user/atelier/jeu/src/08-partie.js`)

### Bloc P : cinq défauts, sept morceaux à poser ensemble — GÊNANT, sûr

| clé | ligne | ce que vit le joueur |
|---|---|---|
| `image-perdue-au-chargement` | 1194, 1290 | L’iPhone coupe l’image pendant « La garrigue se prépare… » (mémoire au plus haut, ou appli quittée un instant). « L’image s’est coupée » s’affiche, puis le chargement bute sur l’image morte, referme tout et accuse le jeu : « Le jeu n’a pas pu démarrer ». |
| + `relance-bilan-perdu` | 1290 (quad.js 1667, 1695) | S’il touche « Réessayer » à temps, l’échec du premier chargement arrive quand même au menu, qui croit la sortie finie. Au bout de la sortie relancée : ni bilan, ni étoiles, ni passage compté dans « Chacun son tour ». |
| `image-rendue-trop-tard` | 1247 (cause : ecran.js 630-633) | À chaque fin de sortie, l’image (58 à 71 Mo) reste prise jusqu’au ménage du navigateur, et après « Annuler » jusqu’à 140 Mo de textures. Deux ou trois départs de suite s’empilent. L’écran commun coupe le contexte avant de réduire la toile, et un contexte coupé ne rend plus rien (code de WebKit lu). Effet probable, mécanisme sûr. |
| `relance-econome` | 1231, 1236 | Un appel en pleine sortie, l’iPhone reprend l’image d’une appli endormie : « Réessayer » relance un cran plus laid, alors que rien n’était trop lourd. Le socle descend déjà seul quand la perte arrive en jouant. |
| + `nature-orpheline` | 1277 | Sortie pendant la préparation de la végétation : `D` est vide, l’erreur tombe avant qu’elle soit inscrite au rendu ; elle reste en mémoire. |

```js
// l. 1194, à la place de ouvert()
function coupee() { var g = vivant && e.renderer && e.renderer.getContext(); return !!g && g.isContextLost(); }
function ouvert() { if (!vivant || !e.ouvert() || coupee()) throw quitte(); }

// l. 1231 : retirer « x.qualite = moindre(e.qualite); »        l. 1236 : retirer la fonction moindre

// l. 1247, juste après « e._annuleJeu = true; P.e = e; »
var fermeEcran = e.fermer, glEcran = e.renderer.getContext(), creeTexture = glEcran.createTexture, texturesFaites = [];
glEcran.createTexture = function () { var t = creeTexture.call(glEcran); texturesFaites.push(t); return t; };
e.fermer = function (x) {
  if (vivant) { finir(null, x); return; }                       // « Annuler » passe par ici : tout est rendu avant de couper
  if (e.renderer) { texturesFaites.forEach(function (t) { glEcran.deleteTexture(t); }); e.canvas.width = e.canvas.height = 1; }
  texturesFaites.length = 0; fermeEcran.call(e, x);
};

// l. 1277
n = P.n = x; rend(function () { x.detruire(); }); ouvert(); D.nature = n;

// l. 1284, juste après « P.phase = 'pret'; »
glEcran.createTexture = creeTexture; texturesFaites.length = 0;

// l. 1290
}).then(null, function (x) { if (!vivant) return; if (coupee()) { clearInterval(bar.m); return; } finir(null); throw x; });
```
Garder ces noms : `cree` est déjà un utilitaire du fichier, le masquer ferait planter `installer()`. Maquette Node, avant puis après : bilan perdu puis reçu ; écran fermé puis panneau qui reste ; toile et textures gardées puis rendues ; sortie normale, « Revenir au menu » et fichier illisible inchangés.

### `annuler-non-transmis` (part de la partie) — GÊNANT, sûr
l. 1269 et 1274 : ajouter `vivant: function () { return vivant; },` juste avant `progres: avancement`. Le reste au § 2.

### `depart-bloc` — l. 1257-1269 — mineur, probable
Après « Le relief se déplie… », le sol, la mission, la machine et la fenêtre fine se font d’un bloc : 0,3 à 0,5 s sur un iPhone 11. Le rideau se fige, « Annuler » ne répond pas.
```js
// l. 1261, à la place de « nouvelleMission(); » jusqu’à « d = o.reprise || depart(); S.fenetre.suivre(d.x, d.z, 1e9, 0, 0); » compris
  return attends(0);
}).then(function () {
  ouvert(); nouvelleMission();
  if (!M && !P.libre) throw erreur('mission', 'Cette mission n’est pas encore prête.');
  var d = o.reprise || depart();
  return new Promise(function (ok, non) {
    (function pas() { try { ouvert(); S.fenetre.suivre(d.x, d.z, 12, 0, 0); } catch (x) { non(x); return; } if (S.fenetre.reste) setTimeout(pas, 0); else ok(d); })();
  });
}).then(function (d) {
  ouvert();
  // la suite inchangée : moi = P.moi = { … naitre(d) … }
```

## 2. Image — `js/sim/quad-decor.js`, `quad-effets.js`, `quad-images.js`, et la végétation `quad-nature.js`

### + `annuler-non-transmis`, avec `images-non-rendues-si-annule` et `photo-bloc` (mineurs) — GÊNANT, sûr — à poser d’un seul tenant
« Annuler » pendant « Le paysage s’installe… » : le menu revient, mais la fabrication continue sur une image morte ; le départ suivant attend derrière « Le relief se déplie… » jusqu’à 12 s. Les deux planches des matières (76 Mo) ou la photo (17 Mo) restent ouvertes si une étape échoue. Et la photo, le bruit et le semis se font d’un bloc (0,15 à 0,35 s de rideau figé).

`quad-decor.js` :
```js
// l. 2002
function passee() { return parti() || ici !== preparations; }
// l. 2040
function parti() { return mort || !!(o.vivant && !o.vivant()); }
function verifie() { if (parti()) { var x = new Error('terrain fermé'); x.code = 'annule'; throw x; } }
// l. 2052-2059
}).then(function (i) {
  function rendre() { fermer(i[0]); fermer(i[1]); }
  return Promise.resolve().then(function () { verifie(); progres(0.2, 'La roche, la terre et la boue…'); return assemblerMatieres(i[0], i[1]); }).then(rendre, function (x) { rendre(); throw x; });
}).then(function () { return paquets.image('cartes/' + S.id + '-photo.webp'); }).then(function (img) {
  function leBruit() { /* la ligne « var n = 256, t = texture(bruit(n)… » telle quelle */ }
  function leSemis() { /* les deux lignes du semis telles quelles, en commençant par « var n = Q.semis, t = garder(… » */ }
  return Promise.resolve().then(function () { verifie(); progres(0.26, 'La photo aérienne…'); return derouler([{ n: 1, f: function () { preparerPhoto(img); } }, { n: 1, f: leBruit }, { n: 1, f: leSemis }]); }).then(null, function (x) { fermer(img); throw x; });
}).then(function () {
  verifie();
  // la suite inchangée : D.matieres = … ; donM = … ; return sim.monde.creer(…)
// l. 2062, dans sim.monde.creer
progres: function (p, t) { verifie(); progres(0.3 + 0.45 * p, t); }
// l. 2064
if (parti()) { monde.detruire(); verifie(); }
```
Jamais de `verifie()` dans le `progres` donné à `sim.decor.creer` (l. 2068) : le décor commun l’appelle hors de son `try`.

`quad-nature.js` l. 897 : `function verifie() { if (mort || o.vivant && !o.vivant()) { var x = new Error('quad-nature : arrêtée pendant sa préparation'); x.code = 'annule'; throw x; } }`

### `compile-nature-sans-limite` — `quad-nature.js` l. 1759 — GÊNANT, sûr
Seule compilation du jeu sans borne. « Annuler » à ce moment vide le registre de three.js : la promesse ne se règle jamais, le sol et le décor restent en mémoire, le départ suivant attend 12 s.
```js
groupe.children.forEach(function (m) { m.visible = true; });
var tFin = maintenant() + 6000;
return Promise.race([renderer.compileAsync(groupe, noire, scene), new Promise(function (ok) { (function voir() { if (gl.isContextLost() || maintenant() > tFin) ok(); else setTimeout(voir, 100); })(); })]).then(function () {}, function () {});
```

### `matieres-ensemble` — l. 1320-1344 et 2052 — GÊNANT en économe et sur SE, probable
relief.webp (4 160 × 3 640, 61 Mo dépliés) et couleur.webp (16 Mo) sont ouverts ensemble, avec jusqu’à 60 Mo de copie de décodage : c’est le plus haut de tout le chargement en économe (jusqu’à 370 Mo), donc sur les téléphones les plus courts. En Auto, le plus haut est aux machines.
Remède : couper **le relief seul** en quatre bandes, une seule ouverte à la fois (17 Mo au lieu de 61, autant de copie en moins). `matieres.json` ne change pas.
- `outils/quad/matieres.py` l. 886 : écrire `relief-0.webp` à `relief-3.webp` = `D_[b * 1040:(b + 1) * 1040]` au lieu de `relief.webp` (partir de `D_`, ne pas recompresser le fichier livré) ; adapter les relectures l. 896 et 904 ; retirer `relief.webp` ; relancer `table.py` ; cahier l. 89. Données et code ensemble.
- `quad-decor.js` (joué dans Node avec 14, 6 et 1 matières, et avec une panne : jamais deux bandes ouvertes, aucune oubliée) :
```js
var BANDE = 1040;
function assemblerMatieres(couleurs) {
  // … le début inchangé, jusqu’à « k = 0; »
  function laquelle(k) { return listeC[k].donnees[0][1] / BANDE | 0; }
  function bande() {
    var h, l = 0; if (k >= NC) return null;
    h = laquelle(k); while (k + l < NC && laquelle(k + l) === h) l++;
    return paquets.image('matieres/relief-' + h + '.webp').then(function (reliefs) {
      return Promise.resolve().then(function () { verifie(); return derouler([{ n: l, f: function () { couche(reliefs, h * BANDE); } }]); }).then(function () { fermer(reliefs); }, function (x) { fermer(reliefs); throw x; });
    }).then(bande);
  }
  function couche(reliefs, y0) { /* le corps actuel de f, avec e.donnees[q][1] - y0 dans g2.drawImage ; il finit par k++ */ }
  return bande().then(function () { /* mipsTableau(matA)… inchangé */ });
}
```
et l. 2052, à la place des deux planches :
```js
}).then(function () { return paquets.image('matieres/couleur.webp'); }).then(function (c) {
  return Promise.resolve().then(function () { verifie(); progres(0.2, 'La roche, la terre et la boue…'); return assemblerMatieres(c); }).then(function () { fermer(c); }, function (x) { fermer(c); throw x; });
```

### Une ligne chacun, mineurs, sûrs
- `rivage-en-double` — l. 1702-1705 — 9,2 Mo : le rivage fin reste en mémoire à côté de sa moitié. Mettre le calcul dans `if (K.meta.pas < 32) { … r.rivage.meta.pas = K.meta.pas * 2; d.rivage = r.rivage; }` : comme la voiture (voiture-paysage.js l. 1382). Au départ suivant, `copie(d)` donne déjà la moitié (joué deux fois sur les vraies données).
- + `relief-jetable` — l. 1698 — 4,6 Mo : `r.relief = { meta: R.meta, y: y, jetable: true };` : le monde commun rend alors le tableau une fois monté (monde.js l. 126), comme pour la voiture (l. 1408).
- `minuteries-bridees` — quad-decor.js l. 853 et 2012, quad-effets.js l. 1441, quad-nature.js l. 1620 et 1622 — Safari arrondit `setTimeout(…, 0)` à 4 ms, et à 30 ms en mode économie d’énergie : environ 4 s de rideau en plus. Recopier `ceder(f)` (quad-relief.js l. 428-432) dans les trois fichiers et remplacer `setTimeout(suite, 0)` par `ceder(suite)`, `setTimeout(un, 0)` par `ceder(un)`, et `souffler()` par `return new Promise(ceder);`.
- + `verdicts-contextes` — quad-images.js l. 31 et 136-141 — quatre contextes perdus restent retenus, avec leur image (jusqu’à 71 Mo chacun). Sans effet aujourd’hui, gênant dès que les fichiers « -hd » serviront. `var verdicts = new WeakMap();` puis :
```js
var gl = renderer.getContext(), oui;
if (verdicts.has(gl)) return verdicts.get(gl);
if (gl.isContextLost && gl.isContextLost()) return false;
oui = essaie(THREE, renderer); verdicts.set(gl, oui); return oui;
```

## 3. Missions — `js/sim/quad-missions.js` (et `/home/user/atelier/missions/src/moteur.js`)

### + `carte-retenue-par-les-missions` — l. 484, 487, 535 — GÊNANT, sûr, mesuré
18 missions sur 27 cherchent leur chemin sur les pistes, et le réseau trouvé est gardé au niveau du module **avec la carte décodée entière comme clé**. La partie finie et la réserve oubliée, 62 Mo restent pris jusqu’à la fermeture de la page. « Premiers tours » puis une sortie libre ou un trial en Estérel : deux terrains en mémoire pendant toute la sortie (mesuré : 142 Mo de tableaux au lieu de 80). Puis l’avion ou la voiture : 62 Mo de moins pour eux.
```js
var RESEAU = new WeakMap();                                         // l. 484
if (RESEAU.has(cle)) return RESEAU.get(cle);                        // l. 487
o = { N: N, T: T }; RESEAU.set(cle, o); return o;                   // l. 535
```
Mesuré après la fin d’une mission : 73,5 Mo de tableaux avant, 11,8 après (les tables communes du sol).

## 4. Chargement — `js/sim/quad-charge.js`, `outils/quad/table.py`, `js/sim/charge.js` (listes du quad), `sw.js`

### `version-figee` — table.py l. 32, quad-charge.js l. 89-97 — GÊNANT, sûr, à faire avant la première mise en ligne
L’adresse d’un fichier ne dit que son poids. Refait au même poids, il garde son adresse et l’ancien reste pour toujours sur les téléphones. Les fichiers HD ont un poids fixe (`pilote-hd.bin` et `sanglier-hd.bin` : 3 896 416 octets l’un comme l’autre) : refaits, ils gardent toujours leur adresse.
```python
# table.py : import hashlib ; f, v = {}, {} ; juste après f[p] = …
with open(os.path.join(d, n), 'rb') as s:
    v[p] = hashlib.sha1(s.read()).hexdigest()[:8]
# et dans t : 'v': dict(sorted(v.items()))          (essayé : 0,4 s, table de 2,7 Ko)
```
```js
// saine(), avant « return r; »
r.v = {}; Object.keys(r.fichiers).forEach(function (c) { if (t.v && /^[0-9a-f]{8}$/.test(t.v[c])) r.v[c] = t.v[c]; });
// fichier(), la fin de l’adresse
'?v=' + t.fichiers[c] + (t.v && t.v[c] ? '-' + t.v[c] : t.version > 1 ? '-' + t.version : '')
```
Une table sans `v` donne les adresses d’aujourd’hui. Cahier : l. 59 et 736.

### `ciel-absent-des-listes` — mineur, sûr, à la livraison du ciel
quad-decor.js sait déjà s’en servir (l. 1860) et les deux images du ciel sont dans quad.json (159 Ko téléchargés pour rien), mais `quad-ciel.js` n’est dans aucune liste : ni chargé, ni gardé hors ligne. charge.js l. 62 : `'quad-ciel'` avant `'quad-decor'` dans `SCRIPTS.quad` ; l. 376 : `'quad-ciel': 'quadCiel'` dans `GLOBAL` ; sw.js l. 92 : `'js/sim/quad-ciel.js'` dans `LEGERS`.

### `jeter-hors-ligne` — mineur, sûr
Hors ligne, un fichier qu’un manque de mémoire a empêché de lire est jeté sans pouvoir être repris : le terrain est perdu jusqu’au prochain réseau.
- quad-charge.js l. 448 : `return (horsLigne() ? Promise.resolve() : jette(fichier(t, chemin).url)).then(…`
- quad.js l. 1671 : `if (x && x.code === 'abime' && x.chemin && !horsLigne()) …` ; l. 1728 : hors ligne, dire « Un fichier du terrain ne se lit pas. Reconnectez-vous un instant, puis réessayez. »
- quad-jeu.js l. 1304 : `if (root.navigator.onLine !== false && sim.quadCharge && sim.quadCharge.jeter) …`

## 5. Menu — `js/games/quad.js` (tous mineurs, sûrs)

- `reserve-autre-jeu` — l. 2497 — le terrain décodé (62 Mo, mesuré) attend quatre minutes un nouvel essai, même si l’on part voler ou conduire. `mod.cashout = function () { fermeSalon(); if (GG.sim.quadJeu && GG.sim.quadJeu.oublier) GG.sim.quadJeu.oublier(); …`. Ne sert à rien sans `carte-retenue-par-les-missions`.
- `telechargement-au-retour` — on quitte l’appli pendant les 16 Mo : au retour l’écran ne reste plus allumé, et quand le réseau revient rien ne repart. l. 2570, après `branche = true;` : `document.addEventListener('visibilitychange', function () { if (!document.hidden && D.occupe) veille(true); });` · `D.aReprendre = false;` en tête de `prepare()` (l. 1529) et de `telecharger()` (après l. 1594) · l. 1617, juste avant `V.erreur = messageDe(e);` : `D.aReprendre = !!e && (e.code === 'reseau' || e.code === 'hors-ligne');` · l. 2572, en tête de l’écouteur `online` : `if (D.aReprendre && V.vue === 'prep' && visible() && !pris()) { telecharger(); return; }`
- `version-neuve-apres-question` — une version neuve attend : on accepte le capteur, la page se recharge, l’iPhone repose la question ; ou bien le téléchargement commence et se coupe. `function neuve() { return !!(GG.versionNeuve && GG.recharger && !GG.sim.quadJeu && GG.recharger('quad')); }`, puis `if (neuve()) return;` après `if (pris()) return;` l. 1533, 1594, 2365 et 2376 (modèle : voiture.js, `demarrer`).
- `silence-du-reseau` — réseau très lent : jusqu’à 78 s sans un mot. l. 1597, avec `D.occupe = true;` : `D.vu = Date.now();` · l. 1605 : `var r = Math.min(D.total, D.deja + recu); if (r > D.recu) D.vu = Date.now(); D.recu = r;` · l. 1637, dans `astuce()`, avant `a.textContent` : `if (D.occupe && Date.now() - D.vu > 6000) { D.txt = 'Le réseau se fait attendre\u00a0: on insiste…'; majPrep(); }`

## 6. Machines — `js/sim/quad-modeles.js`

- `machines-ensemble` — l. 1458 — mineur, probable — la machine et le pilote ouvrent leurs images ensemble : c’est le plus haut du chargement en Auto (461 Mo). `b = avec ? a.then(function () { return ressource(o, 'pilote', true); }) : Promise.resolve(null);` : −21 Mo ; les erreurs restent bien rendues.
- + `machines-images-non-fermees` — l. 553-564 — mineur, sûr — erreur ou « Annuler » pendant l’assemblage : les deux images restent ouvertes (21 Mo par modèle). Mettre le corps du `then(function (I) { … })` dans `try { … } catch (x) { I.forEach(function (i) { if (i.close) i.close(); }); throw x; }`.

## 7. Socle (à signaler à la session qui publie, ne pas modifier)

- `js/sim/ecran.js` l. 630-633 : mettre `canvas.width = canvas.height = 1` **avant** `dispose()` et `forceContextLoss()`. L’avion et la voiture laissent aussi 58 à 71 Mo à chaque sortie.
- `js/sim/ecran.js` l. 611 : « Annuler » n’avertit pas le jeu ; `e._annuleJeu` est posé par les trois jeux et lu nulle part.
- `js/sim/monde.js` et `decor.js` : leurs `setTimeout(…, 0)` restent bridés (4 ms, 30 en économie d’énergie).

## 8. Essais à ajouter

- Pendant « La garrigue se prépare… » : `GG.sim.ecran.actuel().renderer.getContext().getExtension('WEBGL_lose_context').loseContext()`, puis « Réessayer », puis finir : le bilan doit arriver au menu.
- « Annuler » au même endroit, nouveau départ aussitôt : il doit commencer en moins de 2 s.
- Dans Node, sans option : `require('v8').setFlagsFromString('--expose-gc')`, `gc = require('vm').runInNewContext('gc')` ; décoder Barnabé, créer « premiers-tours » deux fois, tout lâcher, `gc()` : `new WeakRef(carte).deref()` doit être vide (essayé : retenue aujourd’hui, rendue avec le remède).

---

## Chiffres utiles (Mo, iPhone 11 ; calcul, Safari non compté)

| | Économe | Normale (Auto) | Haute |
|---|---|---|---|
| terrain décodé (Barnabé) | 182 | 246 | 246 |
| matières (plus jusqu’à 60 de copie) | 310 | 380 | 380 |
| machine et pilote | 358 | **461** | 512 |
| en roulant | 300 | 412 | 464 |

- Estérel et Estéron : 10 de moins au terrain, à 1 ou 2 près ensuite. SE : −23 ; 15 Pro : −7 ; grands écrans : +10.
- Plus haut du chargement une fois tout corrigé : Auto 461 → 426 ; économe 370 → 323.
- Ces totaux additionnent **deux** programmes de l’iPhone. En Auto, en roulant : environ 187 de tableaux et de code (trop : la page se recharge) et 226 de textures et d’image (trop : « L’image s’est coupée »).
- En roulant : carte et sol 80, monde commun 41, JavaScript 32, sons 16, textures 114 / 155 / 204, image 7 / 71 / 71 (48 octets par point : 58 au départ, 71 au plus net).
- Décodage d’un terrain : 105 à 115 de tableaux au plus haut ; 62 gardés ensuite (mesuré).
- Temps estimés sur A13 : terrain 1,5 à 3 s, matières 0,15 à 0,3 s, eau 1 s, en tout 8 à 13 s, 4 de plus en économie d’énergie.
- À télécharger : décor commun 9,5 ; premier départ 15,6 à 16,5 ; terrain suivant 2,8 à 3,7. Les fichiers « -hd » (46,7) ne sont pas demandés.

## Contrôlé et trouvé bon

- ES5 : 20 fichiers sur 20. Fonctions récentes du navigateur : toutes ont un repli. Feuille de style : tout existe sous iOS 17.
- Qualité de départ juste (« normale » et finesse « haute » en Auto) ; page tombée : économe pendant 30 jours.
- Contrôle à l’octet près ; page d’hôtel jamais rangée ; une coupure ne perd que le fichier en route.
- Table neuve adoptée seulement si rien ne se perd ; deux onglets ne se gênent pas.
- Téléphone plein ou navigation privée : on joue depuis la mémoire, et c’est dit.
- Hors ligne : jamais deux versions mêlées, jamais de retour en arrière.
- Aucun rechargement pendant un téléchargement ou une sortie ; le salon retrouve sa place.
- Rien ne se télécharge en fond sans « oui » ; écran tenu allumé tant que l’on regarde.
- Décodage du terrain par courtes tranches, un seul à la fois, abandonné si personne ne l’attend.
- `finir()` rend tout, dans l’ordre, avant de fermer, et vide ses propres fils ; tous les écouteurs posés sont retirés.
- Variables gardées au niveau du module par les 17 fichiers `quad-*.js` et par quad.js, recensées une à une : seule celle des missions retient un terrain, seule `verdicts` un contexte.
- Végétation : images fermées même en erreur. Machines : textures serrées, réserves vidées même en erreur.
- Photos du lointain réduites puis fermées. Sons fabriqués par tranches de 7 ms, rendus après 5 min.
- Carte de sortie créée seulement si on l’ouvre, bornée (38 Mo), rendue à la fermeture.
- Ciel : images fermées, y compris si l’on part avant (corrigé par son atelier à 10 h 59) ; attente bornée à 12 s.
- Ensemble : minuteries arrêtées à la fin. La voiture, elle, ne laisse que 7 Mo derrière elle.
- Rideau sous le panneau de panne ; question du capteur posée dans le geste ; pas de musique du menu sous le rideau.

## Non tranché

- Aucune limite de mémoire n’est publiée pour le programme graphique de l’iPhone ; pour la page, des relevés donnent 1,5 à 2 Go, bien au-dessus de nos chiffres, mais la mémoire pas encore ramassée compte.
- Moment du ménage du navigateur, poids réel du lissage ×4, durée des compilations, coût des copies d’images vers la toile 2D des matières : à mesurer sur un vrai téléphone, le SE d’abord.
- Mémoire en « -hd » : non étudiée, ces fichiers ne sont pas encore demandés.
- `flat varying` dans quad-nature.js l. 454 et 516 (défaut connu de WebKit sur A12 à A14, corrigé dans iOS 18.5) : voir `puce.md`.
