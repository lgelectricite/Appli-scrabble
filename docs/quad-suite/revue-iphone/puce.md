# Crampons sur un vrai iPhone : la puce graphique

Compte rendu du contradicteur, 24 décembre, lignes relues à 11 h 46 UTC. Des 16 trouvailles du premier lecteur, 14 sont confirmées, la plupart avec un remède corrigé, 2 restent incertaines, aucune n’est fausse ; « + » : ce qu’il avait manqué. **Rien de bloquant dans notre jeu.** Un défaut bloquant pour l’avion et la voiture, déjà en ligne, est signalé à part (§ 6). Rien n’a été modifié dans le dépôt.

Rien n’a tourné sur un iPhone. Les mécanismes ont été lus dans three.js r159 et dans ANGLE, la couche de WebKit qui parle à Metal, branche par branche (iOS 17.0 à 26) ; les durées sont des estimations. « Joué » : essayé dans Node. Tous les remèdes ont été posés ensemble sur des copies, puis par-dessus ceux de `memoire.md`, `duree.md` et `mains.md` : chaque texte cité existe une seule fois, l’ES5 passe. **Aucun nuanceur retouché n’a été compilé** : après la pose, ouvrir le jeu une fois de jour, de nuit et sous la pluie.

Fichiers assemblés, à corriger aussi à la source (mêmes textes, une fois chacun, sous `/home/user/atelier/`) : quad-jeu.js (`jeu/src/08-partie.js`) · quad-effets.js (`effets/parties/3-eau.js`, `4-ondes.js`, `5-grains.js`, `6-roues.js`) · quad-modeles.js (`modeles/partie4.js`, `partie5.js`). Le quad-decor.js de la haute finesse (`finesse/matieres/branchement/`) a les mêmes sept endroits. quad-ciel.js bouge encore : se fier au texte cité.

**Qui fait quoi**, dans l’ordre conseillé
- partie (quad-jeu.js) : `revue()`, qui règle six points d’un coup ; `sommet-porteur`, une ligne
- image (quad-decor.js, quad-effets.js, quad-ponts.js, quad-modeles.js, quad-fenetre.js) : `ombre-en-marches`, `index-eau-partiel`, `rides-eau-converties`, puis le reste des §§ 2 et 3
- nature (quad-nature.js) : `traces-herbe-envoient-tout` · ciel (quad-ciel.js) : sa part de `bornes-a-l-envers`
- finesse : `photo20-un-seul-lecteur`, avant d’écrire la photo à 20 cm
- ensemble : `ami-en-pleine-partie`, au branchement de la 3D
- session qui publie : § 6

**Même défaut, autre clé** : `traces-deux-heures` = `horloge-traces` (`duree.md`, 9), même ligne à écrire, une seule fois. La question laissée par `memoire.md` sur `flat varying` a sa réponse à `sommet-porteur`.

---

## 1. Partie — `js/sim/quad-jeu.js`

### `revue()` : six saccades, une seule cause — mécanisme sûr, durées estimées

Sur iPhone, une matière n’est prête qu’à son **premier dessin** : ANGLE fabrique alors son programme Metal d’un bloc (`newRenderPipelineStateWithDescriptor`, mtl_pipeline_cache.mm), quelques dizaines de millisecondes chaque fois. `compileAsync` ne fait que traduire les textes. Or l’image de chauffe (l. 1387) ne dessine que ce que voit la caméra du départ : la moitié environ des 27 programmes restent à finir en roulant. L’avion et la voiture chauffent de la même façon : rien à copier chez eux.

| clé | où | ce que vit le joueur | gravité |
|---|---|---|---|
| `chauffe-sans-dessin` | 1374-1394 | saccade au premier pont, à la première eau, aux premières roches ou gerbes qui entrent dans l’image | gênant |
| `premiere-vue-pilote` | quad-modeles.js 1450 | saccade au premier passage en vue casque : le pilote change alors de matière | gênant |
| `fantome-depart` | 1384 | le fantôme est rendu visible, mais encore en (0, 0, 0), hors de vue : saccade juste après le départ du chrono | gênant |
| `rival-fondu` | quad-modeles.js 901 | la version tramée d’une machine ne sert que pendant le fondu de 0,35 s entre deux modèles : saccade en pleine course | gênant |
| `premier-frein-halo` | quad-modeles.js 981 | saccade au premier coup de frein (halo des feux) | mineur |
| `embruns-premiere-flaque` | quad-ciel.js 845, `mP.visible = n > 0` | saccade à la première gerbe d’embruns, sur sol mouillé | mineur |

À ajouter juste avant `function chauffer() {` (l. 1374) :
```js
    /* la carte graphique ne prépare une matière qu’à son premier dessin : ici, une fois chacune, dans quatre pixels, même cachées ou hors de vue ; puis tout est remis */
    function revue(r, scene, cam) {
      var fait = [], vus = {}, v = r.getViewport(new THREE.Vector4()), c = r.getScissor(new THREE.Vector4()), t = r.getScissorTest(), k, q;
      function mets(o, n, x) { if (o[n] !== x) { fait.push(o, n, o[n]); o[n] = x; } }
      scene.traverse(function (ob) {
        var g = ob.geometry, a = ob.material, p, b; if (!g || !g.attributes || !a || !a.uuid || !ob.layers.mask) return;
        b = g.index || g.attributes.position; if (b && !b.count) return;
        k = a.uuid + (ob.isInstancedMesh ? 'i' : '') + (ob.receiveShadow ? 'o' : ''); for (p in g.attributes) k += p + g.attributes[p].itemSize + (g.attributes[p].normalized ? 'n' : '');
        if (vus[k]) return; vus[k] = 1;
        for (p = ob; p; p = p.parent) mets(p, 'visible', true);
        mets(ob, 'frustumCulled', false);
        if (ob.isInstancedMesh) mets(ob, 'count', Math.max(1, ob.count)); else if (g.isInstancedBufferGeometry) mets(g, 'instanceCount', Math.max(1, g.instanceCount));
        if (g.drawRange.count < 3) mets(g, 'drawRange', { start: 0, count: 3 });
      });
      try { r.setViewport(0, 0, 2, 2); r.setScissor(0, 0, 2, 2); r.setScissorTest(true); r.render(scene, cam); }
      catch (x) { console.error(x); } finally { while (fait.length) { q = fait.pop(); k = fait.pop(); fait.pop()[k] = q; } r.setViewport(v); r.setScissor(c); r.setScissorTest(t); }
    }
```
et l. 1387 :
```js
        ouvert(); D.maj(0.016, K.cam, v); revue(r, scene, K.cam); r.render(scene, K.cam);
```
Joué avec les vraies classes de three.js et un rendu factice : chaque matière dessinée une fois, tout remis ensuite, même après une erreur. Les cartes d’ombres se refont à l’image suivante. Les deux ponts de l’Estéron y font aussi leurs ombres d’avance, au lieu de la première fois qu’on les voit.

Si `revue()` n’est pas retenue, deux points se règlent seuls. `fantome-depart`, l. 1384 : `P.machines.forEach(function (w) { w.m.groupe.visible = true; if (w.v) w.m.maj(w.v, 0.016, K.cam); });`. `premiere-vue-pilote` : une image de plus derrière le rideau, entre `moi.m.vue('pilote')` et `moi.m.vue('dehors')`.

### + `sommet-porteur` : une ligne contre deux défauts de WebKit — GÊNANT sur iOS 17.0 à 17.3 en image économe, sans objet ailleurs ; sûr dans les sources, jamais vu sur un appareil

L’herbe (quad-nature.js 454 et 516) porte une valeur `flat`. ANGLE recalcule alors ses index à chaque image, 13 824 octets. Sans lissage (« éco », ecran.js 501), les versions d’iOS 17.0 à 17.3 ne rendent jamais ces réserves (WebKit 268071, constaté par d’autres sur iOS 17.3) : 25 à 50 Mo de plus par minute, jusqu’à « L’image s’est coupée » au milieu d’une longue sortie. Corrigé entre iOS 17.4 et 17.6.

L. 1249, à la suite :
```js
    scene = P.scene = new THREE.Scene();
    var pv = e.renderer.getContext().getExtension('WEBGL_provoking_vertex'); if (pv) pv.provokingVertexWEBGL(pv.FIRST_VERTEX_CONVENTION_WEBGL);
```
Plus aucun index à recalculer, donc plus de fuite. Image identique : nos valeurs `flat` sont les mêmes aux trois sommets. Extension offerte depuis iOS 17.0 ; three.js ne touche pas à ce réglage.

L’autre défaut, plus connu (286297, puces A12 à A14 jusqu’à iOS 18.4), **ne nous touche pas** : il lui faut un maillage à index de plus de 64 triangles. Notre herbe n’a pas d’index ; du décor commun, nous ne gardons que les villages (14 triangles) et les arbres lointains (2). **Rien à changer dans quad-nature.js.** Sans la ligne ci-dessus, ne jamais mettre `flat` dans un maillage à index de plus de 64 triangles.

---

## 2. Image

### Gênant

**+ `ombre-en-marches`** · quad-decor.js 1560, 1561, 1935 · sûr dans les sources, jamais vu sur un appareil

Tous les iPhone d’avant l’A17 Pro (SE, 11 à 15 sauf 15 Pro). La carte d’ombres des machines est à 24 bits ; Metal n’en a pas sur iPhone, ANGLE la fait en flottants 32 bits, que ces puces ne savent pas adoucir, et force la lecture au plus proche (TextureMtl.mm, `supports32BitFloatFiltering` ; tables d’Apple : filtrage à partir de la famille 9). Sous le quad, l’ombre avance par marches de 2 à 3 cm (5 à 6 pixels), là où l’atelier la voit lisse. « éco » n’a pas cette carte ; toutes nos autres cartes d’ombres sont déjà en 16 bits.

Remède : 16 bits aussi, avec une profondeur resserrée autour de la machine pour garder la précision. Aucune lecture de plus.
```js
// l. 1560
        so.shadow.map = carteOmbre(t, THREE.RGBAFormat, THREE.UnsignedShortType); so.shadow.map.texture.name = 'soleil.shadowMap';
// l. 1561
        U.uFine.value = so.shadow.map.depthTexture; U.uFineP.value.set(1 / t, 0.012 / 200, 0, 0);
// l. 1935, début de la ligne
      if (U.uFine.value) { c = so.shadow.camera; if (c.far !== 360) { c.near = 160; c.far = 360; c.updateProjectionMatrix(); so.shadow.bias = -0.006; } so.updateMatrixWorld();
```
`c` est déjà déclaré dans `avancer`. La lampe est à 260 m du véhicule ; le monde commun remet `far` à 3 000 quand il recale son cadre, d’où l’essai à chaque image. Joué : cadrage et profondeur identiques, pas de 3 mm, ombre à partir de 10,5 à 14 mm de garde (12 voulus) ; le biais garde ses 1,2 m pour les matières ordinaires.

**`index-eau-partiel`** · quad-effets.js 644 et 648 · mécanisme sûr, durée probable

Près de l’eau, la liste des carreaux visibles change 2 à 14 fois par seconde (calculé sur l’Estéron). Envoyer un MORCEAU d’index oblige ANGLE à le recopier, puis à le relire au dessin en attendant la carte graphique (`waitUntilCompleted`) : 8 à 15 ms perdues chaque fois. Envoyé entier (32 Ko au plus), il ne s’attend pas.
```js
// l. 644
portee.count = n; idx.needsUpdate = true;
// l. 648
portee.count = 3; idx.needsUpdate = true;
```
(retirer `idx.updateRanges[0] = portee; ` aux deux endroits, rien d’autre). Les envois partiels de sommets (1054, 1057, 1115) n’attendent rien : les garder.

**`rides-eau-converties`** · quad-effets.js 663, 747, 766 · mécanisme sûr depuis iOS 17.2, durée probable

Dans l’eau, trente fois par seconde, les rides partent en nombres de 32 bits pour être rangées en 16 : ANGLE les convertit ligne par ligne en attendant la carte graphique. Tout le gué saccade. Remède : les convertir nous-mêmes.
```js
// l. 663 ; la suite de la ligne, à partir de « tex.wrapS », ne change pas
    var demis = new Uint16Array(N * N * 4), brut = new Uint32Array(out.buffer), tex = new THREE.DataTexture(demis, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
// ligne suivante, à ajouter
    function envoyer() {
      for (var i = 0, n = demis.length, v, e; i < n; i++) { v = brut[i]; e = (v >>> 23 & 255) - 112; demis[i] = e <= 0 ? 0 : (v >>> 16 & 32768) | (e > 30 ? 31743 : e << 10 | v >>> 13 & 1023); }
      tex.needsUpdate = true; if (A.renderer.initTexture) A.renderer.initTexture(tex);
    }
// l. 747, fin
for (k = 0; k < N; k++) sonder(j0 + k); envoyer(); calme = 99;
// l. 766
      if (n && O.actif) envoyer();
```
Retirer `tex.internalFormat = 'RGBA16F';`. Joué : écart relatif d’un millième au plus, 1,2 ms pour 128 × 128 sur cette machine chargée.

**`photo20-un-seul-lecteur`** · quad-decor.js 1453 (`matS`) · sûr ; à lire avant de brancher la photo à 20 cm

Un iPhone donne 16 lecteurs d’images par nuanceur. Le sol en prend 15 (12 en « éco »), et toujours 15 avec les matières fines à venir (compté de la même façon). Deux de plus et le sol est noir sans un mot : en ligne, les erreurs de nuanceur ne sont pas lues. Remède : la photo fine dans UN seul lecteur (atlas ou `sampler2DArray`), ou à la place d’`uPhoto`. S’il en faut davantage, réunir d’abord `uPis` et `uPisG`, ou `uSemis` et `uNat`. Puis compter (§ 7).

### Mineur

**`fenetre-envoie-tout`** · quad-fenetre.js 76-79 · sûr. Safari recopie aussi les octets sautés : 1,2 Mo en moyenne, 2,1 au plus, pour un bloc de relief qui en pèse 0,04. Même méthode que quad-decor.js 1418, quad-nature.js 999 et quad-ponts.js 548 :
```js
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, n);
          lier(W.tH); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, BLOC, BLOC, gl.RED, gl.FLOAT, F.H, y * n + x);
          lier(W.tN); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, BLOC, BLOC, gl.RGBA, gl.UNSIGNED_BYTE, F.N, (y * n + x) * 4);
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
```

**`traces-herbe-envoient-tout`** · quad-nature.js 1450-1451 (la 1449 ne change pas) · sûr. Même défaut : 35 Ko par carré de 256 octets, jusqu’à 24 carrés par image.
```js
      for (k = 0; k < n; k++) { s = trListe[--nSales]; trSale[s] = 0; x = (s & 15) * 16; y = (s >> 4) * 16; gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, 16, 16, gl.RED, gl.UNSIGNED_BYTE, tr8, y * 256 + x); }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); renderer.state.unbindTexture();
```

**`messages-textures`** · quad-decor.js 1056 et 2028 · sûr. three.js compte ensemble les lecteurs des deux étages et avertit au-delà de 16, à tort : 360 à 420 messages par seconde (240 en « éco »), autant de phrases fabriquées pour rien.
```js
// après la l. 1056, « function poste(nom, octets) { … } »
    var dire = root.console && root.console.warn, taire = function (a) { if (typeof a !== 'string' || a.indexOf('texture units while') < 0) dire.apply(root.console, arguments); }; if (dire) root.console.warn = taire;
// l. 2028, juste après « mort = true; »
if (dire && root.console.warn === taire) root.console.warn = dire;
```

**`traces-deux-heures`** · quad-effets.js 1083 (horloge repliée en 1481) · sûr, très rare. Après deux heures sans quitter, l’âge des traces devient négatif : tout le ruban redevient neuf, avec des calculs qui débordent. La même ligne que `duree.md` 9 :
```js
' float ag = uTr - vTr.x; if ( ag < -1.0 ) ag += 7200.0; float fy = fract( vTu.y * 5.6 + 0.9 * abs( vTu.x - 0.5 ) ), px = fwidth( vTu.y ) * 5.6;',
```

**+ `bornes-a-l-envers`** · treize `smoothstep` aux bornes inversées, indéfinis en GLSL · sûr pour le code ; tout va bien aujourd’hui, rien ne le garantit demain. RESTES.md l’interdit déjà. Remplacer chacun par l’écriture de droite :

| où | aujourd’hui | à écrire |
|---|---|---|
| quad-effets.js 803 | `smoothstep( doigt + 0.04, doigt - 0.22, y )` | `( 1.0 - smoothstep( doigt - 0.22, doigt + 0.04, y ) )` |
| 803 | `smoothstep( doigt + 0.20, doigt - 0.06, y )` | `( 1.0 - smoothstep( doigt - 0.06, doigt + 0.20, y ) )` |
| 803 | `smoothstep( doigt, doigt - 0.35, y )` | `( 1.0 - smoothstep( doigt - 0.35, doigt, y ) )` |
| 826 | `smoothstep( 1.02 - 0.22 * fract( k * 0.37 ), 0.86 - 0.22 * fract( k * 0.37 ), y )` | `( 1.0 - smoothstep( 0.86 - 0.22 * fract( k * 0.37 ), 1.02 - 0.22 * fract( k * 0.37 ), y ) )` |
| quad-ponts.js 358 | `smoothstep( vec2( 0.045 ), vec2( 0.0 ), e )` | `( 1.0 - smoothstep( vec2( 0.0 ), vec2( 0.045 ), e ) )` |
| quad-modeles.js 658 | `smoothstep( uqEau.x + 0.05, uqEau.x - 0.03, vqN.w + 0.06 * ( b1.x - 0.5 ) )` | `( 1.0 - smoothstep( uqEau.x - 0.03, uqEau.x + 0.05, vqN.w + 0.06 * ( b1.x - 0.5 ) ) )` |
| quad-ciel.js 187 | `smoothstep( 0.0060, 0.0048, an )` | `( 1.0 - smoothstep( 0.0048, 0.0060, an ) )` |
| 201 | `smoothstep( 1.0, 0.86, r )` | `( 1.0 - smoothstep( 0.86, 1.0, r ) )` |
| 326 | `smoothstep( 1.0, 0.6, y )` | `( 1.0 - smoothstep( 0.6, 1.0, y ) )` |
| 327 | `smoothstep( 0.24, 0.05, abs( w ) )` | `( 1.0 - smoothstep( 0.05, 0.24, abs( w ) ) )` |
| 327 | `smoothstep( 0.30, 0.0, y )` | `( 1.0 - smoothstep( 0.0, 0.30, y ) )` |
| 328 | `smoothstep( 1.0, 0.5, r )` | `( 1.0 - smoothstep( 0.5, 1.0, r ) )` |
| 359, second texte seulement | `smoothstep(1.35, .20, H - p.y)` | `(1. - smoothstep(.20, 1.35, H - p.y))` |

Ne pas toucher à `smoothstep(1.1, .15, …)` (quad-ciel.js 359, premier texte) ni à `smoothstep(6.5, 3.6, …)` (quad-decor.js 1892) : ce sont des phrases cherchées dans decor.js.

**`cout-pixel-sol`** · quad-decor.js 596 et 635 · **incertain**, mesurable seulement sur un iPhone ; l’écran commun baisse déjà la finesse quand l’image traîne. Au ras du sol caillouteux, un pixel lit jusqu’à 65 à 70 fois des images. Deux lignes en ôtent 6 à 12, là où le relief ne se voit plus :
```js
// avant la l. 596 (« QMatiere m2; qMatiere( b, … »)
    '      qDev *= smoothstep( 0.2, 0.45, t );',
// avant la l. 635 (« QMatiere mp; qMatiere( Q_ROCHE, … »)
    '      qDev = vec2( 0.0 );',
```

**Missions, sons, chargement, menu** : rien qui touche la puce.

---

## 3. Machines — `js/sim/quad-modeles.js`

`premiere-vue-pilote`, `rival-fondu` et `premier-frein-halo` : réglés par `revue()` (§ 1), rien à faire ici.

**`ecran-guidon-relu`** · 787 · mineur, sûr. L’écran du guidon, repeint jusqu’à cinq fois par seconde, est dessiné par la carte graphique puis relu pour redevenir une image. Dessiné par le processeur, il n’y a plus rien à relire (iOS 18 et après ; sans effet avant). avion-modeles.js 632 le fait déjà.
```js
g = c.getContext('2d', { alpha: false, willReadFrequently: true }) || c.getContext('2d');
```

## 4. Ciel — `js/sim/quad-ciel.js`

`embruns-premiere-flaque` : réglé par `revue()`. Les sept `smoothstep` : tableau du § 2.

## 5. Ensemble

**`ami-en-pleine-partie`** · quad-modeles.js 561 (`serrer`), quad-jeu.js 1281 et 1332 · gênant · **incertain** : le mécanisme est sûr, mais quad-jeu.js ne charge encore aucune machine d’ami. Charger une machine en roulant, c’est une dizaine de relectures de la carte graphique, des nuanceurs à traduire et un premier dessin : la sortie de tous se fige.
- Au départ : passer chaque type de machine attendu (`vehicules`, déjà fourni par le menu) dans `habit()` avant `chauffer()`, groupe caché ; `revue()` fait le reste.
- Arrivée tardive d’un type pas encore chargé : seulement sous un fondu ou une pause, avec `serrer: false`, machine cachée jusqu’à la fin de `compiler()`, puis `revue(e.renderer, scene, K.cam)`.

**Physique** : rien qui touche la puce.

---

## 6. Socle : à signaler à la session qui publie, ne pas modifier

**+ `contexte-perdu-avion-voiture`** · **BLOQUANT** pour les iPhone à puce A12 à A14 (XS, XR, 11, 12, SE 2020) restés entre iOS 17.0 et 18.4 · cause sûre dans les sources, jamais constatée chez nous

Un maillage à index de plus de 64 triangles, en nombre non multiple de 64, dont le nuanceur a une valeur `flat`, fait écrire la carte graphique hors de sa mémoire (WebKit 286297, reproduit par d’autres sur un iPhone 11, corrigé dans iOS 18.5 ; ProvokingVertexHelper.mm transmet l’adresse du nombre de triangles au lieu du nombre). L’image se perd, et plus aucune page n’a de 3D avant que Safari soit fermé. Sont dans ce cas les tableaux de bord de l’avion (18 288 à 41 820 triangles, cockpit.js 221 et 277), les carrosseries et la circulation (voiture-modeles.js 133, 687, 763), la route et les maisons (voiture-paysage.js 1512, voiture-rue.js 1051 et 1267). En image économe s’y ajoute la fuite d’iOS 17.0 à 17.3 (§ 1).

Remède, une ligne dans ecran.js, juste après l’accolade qui ferme le `catch` de `new THREE.WebGLRenderer(p)` (l. 506) :
```js
      var pv = e.renderer.getContext().getExtension('WEBGL_provoking_vertex'); if (pv) pv.provokingVertexWEBGL(pv.FIRST_VERTEX_CONVENTION_WEBGL);
```
Image inchangée : joué, plus d’un million de triangles (tableaux de bord, carrosseries, circulation, arbres, 601 maisons, 370 morceaux de route), aucun ne porte des valeurs plates différentes à son premier et à son dernier sommet. La ligne de quad-jeu.js devient alors inutile, sans gêner.

**Pour mémoire** : environ 35 `smoothstep` à l’envers dans decor.js, monde.js et voiture-modeles.js, en ligne sans défaut connu. Ne pas y toucher.

---

## 7. Essais

**Dans tests/test_quad.js** (Node seul, instantané). Joué : quatre lignes rouges aujourd’hui, tout vert après correction.
```js
fs.readdirSync(path.join(ROOT, 'js/sim')).filter(n => /^quad-.*\.js$/.test(n)).forEach(n => {
  const t = lisTexte('js/sim/' + n), envers = [];
  t.replace(/smoothstep\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,/g, (m, a, b, i) => { if (+a > +b && !/^smoothstep\((6\.5, 3\.6|1\.1, \.15),/.test(m)) envers.push(m + ' l. ' + t.slice(0, i).split('\n').length); return m; });      // les deux exceptions : des phrases cherchées dans decor.js
  check(n + ' : bornes de smoothstep dans l’ordre', !envers.length, envers);
  check(n + ' : ni index envoyé par morceaux, ni flottants à convertir, ni ombre à 24 bits', !/idx\.updateRanges\[|internalFormat = 'RGBA16F'|carteOmbre\([^)]*UnsignedIntType/.test(t));
});
check('quad-jeu.js : la revue des matières et la convention du premier sommet', /revue\(r, scene, K\.cam\)/.test(lisTexte('js/sim/quad-jeu.js')) && /FIRST_VERTEX_CONVENTION_WEBGL/.test(lisTexte('js/sim/quad-jeu.js')));
```

**Dans l’essai qui ouvre une vraie partie** : après la chauffe, pour chaque programme de `renderer.info.programs`, compter les lecteurs que le texte final emploie vraiment depuis `main` (`gl.getShaderSource`), et refuser plus de 16 par étage. Certains ordinateurs en donnent 32 : ceux-là ne diront rien.

---

## Chiffres utiles

- Limites d’un iPhone : 16 lecteurs d’images par étage, 32 en tout (27 au plus chez nous) ; variables entre étages : 14 vecteurs au plus chez nous.
- Lecteurs, pixels puis sommets : sol 15 et 11 (12 avec une rivière), « éco » 12 et 11 ; machine 10 et 5 ; verre 7 et 5 ; pilote 8 et 5 ; fantôme 5 et 5 ; plantes 2-3 et 9 ; portraits 2-3 et 7 ; herbe 1-2 et 13-14 ; roches 4-5 et 11 ; obstacles 5-6 et 9 ; eau 8-9 et 8 ; mer 5-6 et 1 ; pont 5-7 et 5 ; lointain 5 ; dôme 4 ; nuages 5.
- Lectures par pixel : sol 65 à 70 au pire, une vingtaine d’ordinaire, 22 en « éco » ; roches 35 ; eau 23 à 26 en deux passes ; machines 25, jusqu’à 42 avec la boue (petite surface). Matières fines à venir : une ou deux de plus par matière.
- Une image : 1 688 × 780, quatre échantillons par pixel sauf en « éco ». Passes : fenêtre de lumière 512², ombres proches 1 024 ou 2 048 tous les 9 m, ombre propre de chaque machine 1 024, ombres du soleil 768 ou 1 024 sur 24 m, image.
- Envois après correction : index d’eau 32 Ko au plus ; rides 128 Ko trente fois par seconde ; bloc de relief 0,26 Mo au lieu de 1,2 ; carré de traces 3,9 Ko au lieu de 35.
- Réserve de programmes Metal d’ANGLE : 128, ménage à partir de 32 ; nous en avons 27.

## Contrôlé et trouvé bon

- Aucune limite d’iPhone dépassée, nulle part ; aucune relecture (`readPixels`, `getError`, `getParameter`) en roulant.
- Dérivées calculées avant les branches, puis `textureGrad`, `textureLod` ou `texelFetch` ; `discard` ne casse pas celles des voisins.
- Positions comptées depuis un coin du terrain, en `highp` ; hasard fait de nombres entiers ou d’images. Un seul petit `sin( … ) * 43.7`, sans conséquence.
- Sol opaque sans `discard` ; nombre de lampes constant ; aucun changement de `defines` en roulant.
- Nuit et pluie (RESTES.md) : tout est compilé derrière le rideau, objets cachés compris ; restait le premier dessin, réglé par `revue()`.
- Envois partiels de sommets : ils n’attendent pas la carte graphique.
- Fenêtre fine : flottants de 32 bits rangés tels quels, jamais filtrés par la carte graphique.
- Herbe et plantes : `flat` sans danger (§ 1), transparence par échantillons et images serrées essayées avant usage.
- Machines : tableaux bien alignés, fantôme en deux temps correct, images serrées vérifiées à la relecture ; ombre propre déjà en 16 bits.
- Ponts : matières de retouche préparées derrière le rideau ; ponts et villages jamais recompilés.
- Eau, embruns, câble du treuil, ciel : nuanceurs relus en entier, rien d’autre que les bornes à l’envers ; horloges repliées.
- quad-images.js : le format serré est essayé pour de bon avant de servir, avec repli.
- quad-ensemble.js, quad-physique.js, quad-sol.js, quad-missions.js, quad-sons.js, quad-carte.js : aucun appel à la carte graphique.
- Contexte demandé comme il faut (opaque, sans pochoir, lissage sauf en « éco ») ; un seul par partie, coupé à la fermeture.
- Une seule image principale par tour ; erreurs de nuanceur non relues en ligne ; pas de flou de page par-dessus la 3D.

## Non tranché

- Toutes les durées : à mesurer sur un iPhone 11 et un SE, au premier passage en vue casque, au premier gué et au premier rival croisé.
- Les fichiers « -hd » n’ont encore jamais été dessinés par une vraie puce d’iPhone.
- Numéros d’iOS donnés d’après ceux de Safari ; la version exacte qui corrige 268071 (17.4, 17.5 ou 17.6) n’est pas établie.
- quad-ciel.js et quad-ensemble.js changeaient encore pendant la relecture ; le sol en haute finesse n’a été lu que pour ses lecteurs d’images.
