/*
 * GGgames — jeux 3D : tout ce qui est posé sur le paysage de la Côte d’Azur.
 *
 *   GG.sim.decor.creer({ monde, donnees, renderer, scene, qualite }) → Promise<d>
 *   (interface complète : docs/JEUX-3D.md, § 4.3)
 *
 * Principes :
 *  - tout est en instances : une petite géométrie de base et des attributs compacts
 *    (entiers 8 ou 16 bits), un appel de dessin par carré de terrain ou par famille ;
 *  - rien n’apparaît d’un coup : bâtiments et arbres sortent du sol ou s’y enfoncent
 *    selon leur taille à l’écran (le calcul est fait par la carte graphique) ;
 *  - les arbres, les nuages et les fumées viennent de planches fabriquées au démarrage
 *    par la carte graphique (vraies formes 3D photographiées sous plusieurs angles) ;
 *  - aucune allocation régulière : tampons fixes, réemployés.
 *
 * Repère : x vers l’est, y vers le haut, z vers le sud ; caps en degrés (0 = nord).
 *
 * Spectacle (détail devant chaque fonction, partie « spectacle ») — tout est facultatif, rien ne coûte tant qu’on ne l’appelle pas :
 *   d.secours(piste, oui, {suivre}) → s   camions et ambulances, gyrophares, au bord de la piste ('04R', 'nice-04r' ou {x, z, cap, longueur, largeur}) ;
 *                                    ils rattrapent et entourent l’avion (le « sujet » de m.maj) ; s.arroser(bool) ; d.secours(null) les renvoie
 *   d.eclair({x, y, z, sol, energie})     un éclair : trait ramifié, nuages et paysage illuminés. Accepte tel quel l’événement de GG.sim.meteo
 *   d.rideaux([{x, z, rayon, force, base, rafale}])   colonnes de pluie sous les orages ; rafale 0..1 : descendante, bourrelet au sol. À rappeler
 *                                    quand les cellules bougent (quelques fois par seconde suffit) ; [] pour tout effacer
 *   d.pluieVitre({force, vitesse, givre, q, essuie})  gouttes, ruissellement, givre sur le pare-brise ; les modèles l’appellent seuls en vue du poste
 *   d.traces(roue, x, z, demiLargeur, force)          gomme laissée au sol ; les modèles l’appellent seuls ; d.effacerTraces()
 *   d.particules.naitre(…)           bouffées, flammes, étincelles : un seul appel de dessin pour toutes (partie « particules »)
 *
 * Europe (monde.europe ; contrat : docs/EUROPE.md, § 5.4) : d.deplacer(dx, dz) quand l’origine glisse. Ce qui n’existe que sur la Côte d’Azur
 * (bâtiments, routes, lampes, circulation, bateaux, ses cinq pistes) vit dans son propre repère et dort dès que l’origine n’est plus (0, 0) ;
 * ailleurs, les pistes et les aérogares viennent de decor-aeroports.js, les maisons de decor-quartiers.js.
 * La piste se mouille avec met.pluie (reflets du ciel, des feux et des phares) et sèche ensuite ; navettes et avions circulent à Nice.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var RAD = Math.PI / 180;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  /* entre deux tranches de calcul : js/sim/charge.js, à défaut (essais) une minuterie */
  function ceder(f) { var c = GG.sim.charge; if (c && c.ceder) c.ceder(f); else setTimeout(f, 0); }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function melange(a, b, t) { return a + (b - a) * t; }
  /* hasard stable : un nombre dans [0, 1[ pour deux entiers */
  function hache(x, y) {
    var h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function rien() { }
  function suite(graine) {          // générateur reproductible
    var e = new Int32Array(1); e[0] = graine;               // état dans un tableau typé : un tirage n’alloue pas
    return function () {
      var a = e[0] = (e[0] + 0x6D2B79F5) | 0, t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------ qualité */
  var QUALITES = {
    eco: { bati: 230, batiMax: 5500, arbres: 1000, densite: 8, atlas: 128, nuage: 128, nuages: 34, bouffees: 9, bateaux: 180, autos: 700, lampes: .55, pluie: 500, ombres: 0, ombresRes: 0 },
    normale: { bati: 330, batiMax: 7600, arbres: 1700, densite: 11, atlas: 192, nuage: 192, nuages: 56, bouffees: 13, bateaux: 300, autos: 1300, lampes: 1, pluie: 1000, ombres: 1408, ombresRes: 1536 },
    haute: { bati: 460, batiMax: 17000, arbres: 2500, densite: 12, atlas: 256, nuage: 256, nuages: 72, bouffees: 16, bateaux: 600, autos: 2200, lampes: 1, pluie: 1500, ombres: 1920, ombresRes: 2048 }
  };

  /* ------------------------------------------------------------------ GLSL commun */
  var GL_COMMUN = [
    'uniform vec3 dCam; uniform float dTemps; uniform float dNuit; uniform float dPx; uniform vec4 dEclair;',
    /* part d’un intervalle de largeur f centré en x qui tombe dans des créneaux [0, w] de période 1 :',
       motif exact de près, moyenne juste de loin : ni crénelage ni scintillement */
    'float creneau(float x, float w, float f) {',
    '  f = max(f, 1e-4); vec2 p = vec2(x - .5 * f, x + .5 * f);',
    '  vec2 i = floor(p) * w + min(fract(p), vec2(w)); return clamp((i.y - i.x) / f, 0., 1.); }',
    'float bande(float x, float a, float b, float f) {',      // un seul créneau [a, b]
    '  f = max(f, 1e-4); return clamp((min(x + .5 * f, b) - max(x - .5 * f, a)) / f, 0., 1.); }',
    'float dH(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
    'float dBruit(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(dH(i), dH(i + vec2(1., 0.)), f.x), mix(dH(i + vec2(0., 1.)), dH(i + vec2(1., 1.)), f.x), f.y); }',
    'vec3 dLin(vec3 c) { return c * (c * (c * .305306011 + .682171111) + .012522878); }'     // sRVB → linéaire
  ].join('\n');

  /* fin des nuanceurs translucides : la couleur passe par le rendu des tons AVANT d’être pesée par l’opacité (sinon les bords brillent) */
  var FIN_OPACITE = '#include <tonemapping_fragment>\n#include <colorspace_fragment>\n gl_FragColor.rgb *= gl_FragColor.a;';

  /* ------------------------------------------------------------------ atelier : ce que partagent toutes les parties */
  function Atelier(o) {
    var THREE = root.THREE, A = this;
    A.THREE = THREE; A.monde = o.monde; A.donnees = o.donnees; A.renderer = o.renderer; A.scene = o.scene;
    A.qualite = QUALITES[o.qualite] ? o.qualite : 'normale';
    A.q = QUALITES[A.qualite];
    A.groupe = new THREE.Group(); A.groupe.name = 'decor';
    A.zoneAbs = o.donnees.monde.zone; A.pistesZone = o.donnees.monde.pistes || [];
    /* en Europe : l’origine du repère (même objet que celui du monde), et la zone vue de là. « eveil » : on est chez nous, la zone vit */
    A.europe = !!o.monde.europe; A.origine = A.europe && o.monde.origine || { x: 0, z: 0 }; A.eveil = !A.origine.x && !A.origine.z;
    A.zone = { x0: A.zoneAbs.x0 - A.origine.x, z0: A.zoneAbs.z0 - A.origine.z, l: A.zoneAbs.l, h: A.zoneAbs.h };
    A.pistes = A.europe ? o.monde.pistes || [] : A.pistesZone;
    A.mondeZone = A.europe ? solDeLaZone(o.monde, A.origine) : o.monde; A.azur = A.groupe;
    if (A.europe) { A.azur = new THREE.Group(); A.azur.name = 'azur'; A.azur.visible = A.eveil; A.groupe.add(A.azur); }
    A.t = 0; A.nuit = 0; A.vent = { x: 0, y: 0, z: 0 }; A.met = { nuages: .2, base: 1300, visibilite: 40000, pluie: 0, houle: .2, vent: { de: 230, force: 3 } };
    A.cam = new THREE.Vector3(); A.poubelle = [];
    A.u = {                                    // uniformes partagés par tous les nuanceurs du décor
      dEclair: { value: new THREE.Vector4() }, dCam: { value: A.cam }, dTemps: { value: 0 }, dNuit: { value: 0 }, dPx: { value: 700 },
      dSolDir: { value: new THREE.Vector3(.4, .7, .5) }, dSolC: { value: new THREE.Color(1.3, 1.2, 1.05) },
      dCiel: { value: new THREE.Color(.3, .4, .55) }, dTerre: { value: new THREE.Color(.2, .18, .15) },
      dBrumeC: { value: new THREE.Color(.6, .7, .8) }, dExt: { value: .00004 }, dFen: { value: .35 }, dVent: { value: new THREE.Vector2() }
    };
  }
  /* le monde tel que le voit ce qui n’existe que sur la Côte d’Azur : le même, mais son sol se lit toujours en absolu */
  function solDeLaZone(M, O) {
    var m = Object.create(M);
    ['hauteur', 'distRivage'].forEach(function (n) { m[n] = function (X, Z) { return M[n](X - O.x, Z - O.z); }; });
    return m;
  }
  Atelier.prototype.garder = function (x) { this.poubelle.push(x); return x; };
  Atelier.prototype.ajouter = function (o, groupe) { (groupe || this.groupe).add(o); return o; };

  /* Matériau Three standard + morceaux de nuanceur. « p » : { vs, vn, vp, vz, fs, fc, fn, fe, u, cle }
     vs/fs : déclarations ; vn : calcul au début (doit poser objectNormal) ; vp : pose transformed ; vz : après projection ;
     fc : couleur ; fn : normale ; fe : lumière propre. Le monde ajoute sa brume avant ou après, sans gêner. */
  Atelier.prototype.materiau = function (m, p) {
    var A = this, mh = A.monde.habiller;
    if (mh) mh.call(A.monde, m, p.opt);
    var avant = m.onBeforeCompile, cleAvant = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    m.onBeforeCompile = function (s, r) {
      var k;
      if (avant) avant.call(m, s, r);
      for (k in A.u) if (!s.uniforms[k]) s.uniforms[k] = A.u[k];
      if (p.u) for (k in p.u) s.uniforms[k] = p.u[k];
      function apres(src, quoi, ajout) {
        if (!ajout) return src;
        if (src.indexOf(quoi) < 0) { if (root.console) root.console.warn('décor : repère absent', quoi, p.cle); return src; }
        return src.replace(quoi, quoi + '\n' + ajout);
      }
      s.vertexShader = apres(s.vertexShader, '#include <common>', GL_COMMUN + '\n' + (p.vs || ''));
      s.vertexShader = apres(s.vertexShader, '#include <beginnormal_vertex>', p.vn);
      s.vertexShader = apres(s.vertexShader, '#include <begin_vertex>', p.vp);
      s.vertexShader = apres(s.vertexShader, '#include <project_vertex>', p.vz);
      s.fragmentShader = apres(s.fragmentShader, '#include <common>', GL_COMMUN + '\n' + (p.fs || ''));
      s.fragmentShader = apres(s.fragmentShader, '#include <color_fragment>', p.fc);
      s.fragmentShader = apres(s.fragmentShader, '#include <normal_fragment_maps>', p.fn);
      s.fragmentShader = apres(s.fragmentShader, '#include <emissivemap_fragment>', p.fe);
      if (p.ff) s.fragmentShader = apres(s.fragmentShader, '#include <opaque_fragment>', p.ff);
    };
    m.customProgramCacheKey = function () { return cleAvant + '|decor-' + p.cle; };
    return A.garder(m);
  };
  /* le même objet vu par la lampe qui porte les ombres : mêmes sommets, profondeur seule */
  Atelier.prototype.ombre = function (p) {
    var A = this, m = new this.THREE.MeshDepthMaterial({ depthPacking: this.THREE.RGBADepthPacking });
    m.onBeforeCompile = function (s) {
      var k; for (k in A.u) s.uniforms[k] = A.u[k]; for (k in p.u) s.uniforms[k] = p.u[k];
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n#define OMBRE\n' + GL_COMMUN + '\n' + p.vs).replace('#include <begin_vertex>', 'vec3 objectNormal;\n' + p.vn + '\n#include <begin_vertex>\n' + p.vp);
      if (p.fo) s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + p.fs).replace('#include <map_fragment>', p.fo);
    };
    m.customProgramCacheKey = function () { return 'decor-ombre-' + p.cle; };
    return A.garder(m);
  };
  /* n’envoie que les n premières valeurs d’un attribut (la même plage resservie : rien d’alloué) */
  Atelier.prototype.envoi = function (a, n) {
    if (a.updateRanges) {
      if (!a.dPlage) { a.dPlage = { start: 0, count: 0 }; a.updateRanges.length = 0; a.updateRanges.push(a.dPlage); a.clearUpdateRanges = rien; }
      a.dPlage.count = n;
    }
    a.needsUpdate = true;
  };
  Atelier.prototype.attributs = function (g, liste) {     // [[nom, tableau, taille, instance, normalise]…]
    var THREE = this.THREE;
    liste.forEach(function (l) {
      var b = l[3] ? new THREE.InstancedBufferAttribute(l[1], l[2], !!l[4]) : new THREE.BufferAttribute(l[1], l[2], !!l[4]);
      g.setAttribute(l[0], b);
    });
    return g;
  };
  /* géométrie d’instances qui réemploie les sommets d’une géométrie de base */
  Atelier.prototype.instances = function (base, liste, nombre) {
    var g = new this.THREE.InstancedBufferGeometry(), k;
    for (k in base.attributes) g.setAttribute(k, base.attributes[k]);
    if (base.index) g.setIndex(base.index);
    this.attributs(g, liste);
    g.instanceCount = nombre;
    return g;
  };
  /* lumière du moment, lue sur les vraies lampes de la scène : les nuanceurs à part (nuages, fumées) restent d’accord avec elle */
  Atelier.prototype.lireLumiere = function () {
    var A = this, u = A.u, m = A.monde;
    if (!A.lampesScene) {
      A.lampesScene = { s: null, h: null, a: null };
      A.scene.traverse(function (o) {
        if (o.isDirectionalLight && (!A.lampesScene.s || o.intensity > A.lampesScene.s.intensity)) A.lampesScene.s = o;
        else if (o.isHemisphereLight) A.lampesScene.h = o; else if (o.isAmbientLight) A.lampesScene.a = o;
      });
    }
    var l = A.lampesScene, inv = 1 / Math.PI;
    if (l.s) u.dSolC.value.copy(l.s.color).multiplyScalar(l.s.intensity * inv);
    if (l.h) { u.dCiel.value.copy(l.h.color).multiplyScalar(l.h.intensity * inv); u.dTerre.value.copy(l.h.groundColor).multiplyScalar(l.h.intensity * inv); }
    if (l.a) { A.tmpC = A.tmpC || new A.THREE.Color(); A.tmpC.copy(l.a.color).multiplyScalar(l.a.intensity * inv); u.dCiel.value.add(A.tmpC); u.dTerre.value.add(A.tmpC); }
    if (m.uniformes && m.uniformes.uLumDir) u.dSolDir.value.copy(m.uniformes.uLumDir.value).normalize();   // direction exacte donnée par le monde
    else if (l.s && l.s.target) u.dSolDir.value.copy(l.s.position).sub(l.s.target.position).normalize(); else u.dSolDir.value.set(m.soleil.x, m.soleil.y, m.soleil.z).normalize();   // le soleil, ou la lune la nuit
    A.nuit = m.nuit || 0; u.dNuit.value = A.nuit;
    if (A.scene.fog && A.scene.fog.color) u.dBrumeC.value.copy(A.scene.fog.color);
  };
  /* brume pour les nuanceurs écrits en entier : celle du monde si elle est offerte, sinon une exponentielle simple */
  Atelier.prototype.brume = function () {
    var g = this.monde.glsl, um = this.monde.uniformes || {}, u = {}, k, src;
    if (this.glBrume) return this.glBrume;
    if (g && g.brume && g.brume.indexOf('mTraverse') >= 0) {
      src = g.uniformes + '\n' + g.brume;
      for (k in um) if (src.indexOf(k) >= 0) u[k] = um[k];
    } else src = 'uniform vec3 dBrumeC; uniform float dExt; vec3 mCielDe(const in vec3 d) { return dBrumeC; } vec3 mTraverse(const in vec3 r, const in float y) { return vec3(exp(-length(r) * dExt)); } vec3 mBrume(const in vec3 c, const in vec3 r, const in float y) { vec3 t = mTraverse(r, y); return c * t + dBrumeC * (1. - t); }';
    return (this.glBrume = { src: src, u: u });
  };
  /* matériau à nuanceurs entiers, avec les uniformes communs et la brume */
  Atelier.prototype.nuanceur = function (o) {
    var THREE = this.THREE, b = this.brume(), u = {}, k, lum = 'uniform vec3 dSolDir; uniform vec3 dSolC; uniform vec3 dCiel; uniform vec3 dTerre;\n';
    for (k in this.u) u[k] = this.u[k]; for (k in b.u) u[k] = b.u[k]; for (k in o.u) u[k] = o.u[k];
    var m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: '#include <common>\n' + GL_COMMUN + '\n' + lum + b.src + '\n' + o.vs, fragmentShader: '#include <common>\n' + GL_COMMUN + '\n' + lum + b.src + '\n' + o.fs,
      transparent: true, depthWrite: false, side: o.side || THREE.FrontSide, blending: o.additif ? THREE.AdditiveBlending : THREE.NormalBlending, premultipliedAlpha: !o.additif });
    if (o.depthTest === false) m.depthTest = false;
    return this.garder(m);
  };
  /* feux et lampes : points lumineux. « feu » (GLSL) rend position, couleur, diamètre du globe (m) et éclat.
     Jamais plus petits que 2,6 pixels : au loin ils pâlissent au lieu de scintiller. */
  Atelier.prototype.points = function (cle, feu, u, loc) {
    return this.nuanceur({ additif: true, u: u, vs: 'varying vec4 vC;\n' + feu + '\n' + [
      'void main() { vec3 p, c; float t, e; feu(p, c, t, e);' + (loc ? ' p += modelMatrix[3].xyz;' : ''),
      '  vec3 rel = p - dCam; float d = length(rel), s = t * dPx / max(d, 1.), px = clamp(s * 3.4, 2.6, 56.);',
      '  float lum = e * clamp(1.75 * pow(s * 1.2, .62), .07, 1.35);',
      '  vC = vec4(c * lum * mTraverse(rel, dCam.y), px);',
      '  gl_PointSize = px; gl_Position = lum < .012 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(p - rel * min(.004, .6 / max(d, 1.)), 1.); }'].join('\n'),
      fs: ['varying vec4 vC;', 'void main() { vec2 q = gl_PointCoord * 2. - 1.; float r2 = dot(q, q); if (r2 > 1.) discard; float g = smoothstep(4., 26., vC.a);',
        '  float n = exp(-r2 * mix(3.2, 34., g)), h = exp(-r2 * 4.2) * (1. - r2) * .26 * g; vec3 c = vC.rgb; float m = max(c.r, max(c.g, c.b));',
        '  gl_FragColor = vec4(mix(c, vec3(m), .62 * n * g + .18) * n + c * h, 1.); }'].join('\n') });
  };
  Atelier.prototype.piste = function (x, z, marge, bout, liste) {      // le point est-il sur une piste (avec marges) ?
    var l = liste || this.pistes, i, p, dx, dz, L, s, t, av;
    for (i = 0; i < l.length; i++) {
      p = l[i]; dx = p.b.x - p.a.x; dz = p.b.z - p.a.z; L = Math.sqrt(dx * dx + dz * dz); dx /= L; dz /= L; av = p.avant || AVANT[p.id];
      s = (x - p.a.x) * dx + (z - p.a.z) * dz;
      /* bout se compte du seuil, mais jamais moins loin que la chaussée qui le précède, et dix mètres : un cyprès poussait au coin de celle de Cannes 35, longue de 350 m */
      if (s < -Math.max(bout, av && av[0] ? av[0] + 10 : 0) || s > L + Math.max(bout, av && av[1] ? av[1] + 10 : 0)) continue;
      t = (z - p.a.z) * dx - (x - p.a.x) * dz;
      if (Math.abs(t) < p.largeur / 2 + marge) return p;
    }
    return null;
  };

  /* ================================================================== bâtiments
     Une boîte = 30 sommets (4 murs, 2 pans de toit, 2 pignons), 16 octets par bâtiment.
     Façades et toits sont dessinés par le nuanceur, en mètres, avec un filtrage exact. */
  function geomBati(A) {
    var p = [], f = [], ix = [], n = 0;
    function quad(a, b, c, d, face) { p.push.apply(p, a.concat(b, c, d)); f.push(face, face, face, face); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4; }
    var e = .5;
    quad([-e, 0, e], [e, 0, e], [e, 1, e], [-e, 1, e], 0);
    quad([e, 0, -e], [-e, 0, -e], [-e, 1, -e], [e, 1, -e], 1);
    quad([e, 0, e], [e, 0, -e], [e, 1, -e], [e, 1, e], 2);
    quad([-e, 0, -e], [-e, 0, e], [-e, 1, e], [-e, 1, -e], 3);
    quad([-e, 1, e], [e, 1, e], [e, 2, 0], [-e, 2, 0], 4);
    quad([e, 1, -e], [-e, 1, -e], [-e, 2, 0], [e, 2, 0], 5);
    p.push(e, 1, e, e, 1, -e, e, 2, 0, -e, 1, -e, -e, 1, e, -e, 2, 0); f.push(6, 6, 6, 7, 7, 7); ix.push(n, n + 1, n + 2, n + 3, n + 4, n + 5);
    var g = new A.THREE.BufferGeometry();
    A.attributs(g, [['position', new Float32Array(p), 3], ['aF', new Float32Array(f), 1]]);
    g.setIndex(ix);
    return g;
  }

  var BATI_VS = [
    'attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute float aF;',
    'uniform float uK; uniform vec2 uBande;',
    'flat varying vec4 vD; flat varying vec4 vC1; flat varying vec3 vC2; varying vec3 vP;',
    'vec3 bPos; vec3 bNor;',
    'const vec3 ENDUIT[16] = vec3[16](vec3(.86,.68,.42),vec3(.93,.86,.72),vec3(.88,.68,.56),vec3(.94,.92,.87),vec3(.92,.80,.55),vec3(.80,.52,.38),vec3(.90,.78,.65),vec3(.86,.84,.80),',
    '  vec3(.95,.93,.89),vec3(.90,.87,.80),vec3(.93,.89,.80),vec3(.86,.80,.70),vec3(.92,.90,.86),vec3(.82,.79,.74),vec3(.95,.90,.82),vec3(.89,.82,.74));',
    'const vec3 VOLET[8] = vec3[8](vec3(.33,.47,.40),vec3(.45,.58,.62),vec3(.55,.52,.46),vec3(.38,.30,.22),vec3(.72,.70,.64),vec3(.30,.40,.50),vec3(.50,.62,.50),vec3(.60,.40,.28));'
  ].join('\n');

  var BATI_VN = [
    '{',
    '  float usage = mod(iC.x, 4.), toit = mod(floor(iC.x / 4.), 4.), style = floor(iC.x / 16.);',
    '  float L = iB.x * iC.w, l = iB.y * iC.w, H = iB.w * .5, ang = iB.z * PI / 256.;',
    '  if (style > 4.5) { L *= .1; l *= .1; }',
    '  float ca = cos(ang), sa = sin(ang), gr = iC.y / 255.;',
    '  vec3 base = vec3(iA.x, iA.z, iA.y) * .125;',
    '  float g = modelMatrix[1][1];',
    '  vec3 dc = vec3(modelMatrix[3].x, 0., modelMatrix[3].z) + base - dCam;',
    '  float dh = length(dc.xz), d3 = length(dc), taille = pow(L * l * H, .3333);',
    '  float k = g * (1. - smoothstep(.72, 1., d3 / (taille * uK))) * step(uBande.x, dh) * step(dh, uBande.y);',
    '  float monte = toit > .5 ? min(l * .5 * .36, 4.2) : 0.;',
    '  float recul = toit > 1.5 ? min(l * .5, L * .5 - .01) : 0.;',
    '  float estToit = step(3.5, aF), deb = estToit * step(.5, toit) * step(position.y, 1.5) * .45;',
    '  float soc = iC.z * .25, haut = position.y < .5 ? -soc : position.y < 1.5 ? H - deb * .36 : H + monte;',
    '  float sx = sign(position.x), sz = sign(position.z);',
    '  vec3 q = vec3(position.x * L + sx * deb, haut, position.z * l + sz * deb);',
    '  if (position.y > 1.5) q.x -= sx * recul;',
    '  vec3 n = aF < .5 ? vec3(0., 0., 1.) : aF < 1.5 ? vec3(0., 0., -1.) : aF < 2.5 ? vec3(1., 0., 0.) : aF < 3.5 ? vec3(-1., 0., 0.)',
    '    : normalize(vec3(0., l * .5, monte * (aF < 4.5 ? 1. : -1.)));',
    '  if (aF > 5.5) n = normalize(vec3((aF < 6.5 ? 1. : -1.) * max(monte, .01), recul, 0.));',
    '  float lon = aF < 1.5 ? L : l;',
    '  vP = estToit < .5 ? vec3((position.x * n.z - position.z * n.x + .5) * lon, haut, 0.)',
    '     : aF > 5.5 && recul < .02 ? vec3(q.z + l * .5, haut, 0.)',
    '     : vec3(q.x + L * .5, q.z + l * .5, toit > .5 ? 1. : 2.);',
    '  if (aF > 5.5 && recul < .02) lon = l;',
    '  if (aF > 3.5 && !(aF > 5.5 && recul < .02)) lon = L;',
    '  q = vec3(q.x * ca + q.z * sa, position.y < .5 ? q.y : q.y * k, -q.x * sa + q.z * ca);',
    '  bNor = vec3(n.x * ca + n.z * sa, n.y * g, -n.x * sa + n.z * ca);',
    '  bPos = base + (k < .015 ? vec3(0., -3., 0.) : q); bPos.y /= max(g, .001);',
    '  float c = iA.w; vec3 rvb = vec3(floor(c / 2048.) / 31., mod(floor(c / 32.), 64.) / 63., mod(c, 32.) / 31.);',
    '  float pal = style < .5 ? floor(gr * 7.99) : style < 1.5 ? floor(gr * 6.99) : style < 2.5 ? 8. + floor(gr * 7.99) : style < 3.5 ? 12. + floor(gr * 1.99) : 8. + floor(gr * 4.99);',
    '  float h2 = fract(gr * 37.7), h3 = fract(gr * 91.3);',
    '  vec3 mur = dLin(ENDUIT[int(pal)] * (.86 + .14 * h2));',
    '  float estMur = 1. - step(.5, vP.z);',
    '  vD = vec4(lon, estMur > .5 ? H : l, gr * 97. + 3. * aF, style);',
    '  vC1 = vec4(mix(dLin(rvb), mur, estMur), monte);',
    '  if (vP.z > .5 && vP.z < 1.5) { vec3 tu = dLin(rvb); float lu = dot(tu, vec3(.3, .6, .1)); vC1.rgb = mix(tu, vec3(.52, .235, .125) * (.75 + .5 * h2) * mix(1., lu * 4., .45), .45); }',
    '  if (vP.z > 1.5) { float g = dot(vC1.rgb, vec3(.3, .6, .1)); vC1.rgb = mix(vC1.rgb, vec3(g * 1.03, g, g * .95), .78); }',
    '  vC2 = dLin(VOLET[int(h3 * 7.99)]);',
    '  objectNormal = bNor;',
    '}'
  ].join('\n');

  var BATI_FS = [
    'flat varying vec4 vD; flat varying vec4 vC1; flat varying vec3 vC2; varying vec3 vP;',
    'uniform vec3 dSolC; uniform vec3 dCiel; uniform float dFen;',
    'float bVerre; vec3 bLum;',
    'vec3 murs(vec2 p, vec2 f) {',
    '  float lon = vD.x, H = vD.y, gr = vD.z, st = vD.w; vec3 c = vC1.rgb;',
    '  if (st > 4.5) { bVerre = 0.; return c * (.7 + .3 * smoothstep(0., 2., p.y)); }',
    '  float nivs = max(1., floor(H / 3.05)), he = H / nivs, y = p.y / he, fy = f.y / he;',
    '  float pas = st < .5 ? 3.5 : st < 1.5 ? 2.9 : st < 2.5 ? 3.7 : st < 3.5 ? 5.5 : 3.1;',
    '  float nb = max(1., floor(lon / pas)), bx = lon / nb, x = p.x / bx, fx = f.x / bx;',
    '  vec2 cel = vec2(floor(x), floor(y)); float net = 1. - smoothstep(.45, 1.1, max(fx, fy));',
    '  float h1 = dH(cel + gr), h2 = dH(cel * 1.7 + gr * 3.1);',
    '  float aveugle = lon < 7. ? step(.4, fract(gr * 5.3)) : 0.;',                       // petits pignons : souvent aveugles
    '  c *= .94 + .12 * dBruit(p * .23 + gr);',
    '  vec3 verre = mix(vec3(.030, .042, .055), dCiel * .22, .5) * mix(1., .5 + h1, net);',
    '  float dansToit = step(H, p.y);',                                                       // pignon : pas d’étage au-dessus de la corniche
    '  float fen = 0., vol = 0., rdc = bande(p.y, 0., he * .92, f.y) * step(1.5, nivs);',
    '  if (st < 1.5) {',                                                                      // maison, immeuble ancien : fenêtres à volets
    '    float wl = st < .5 ? .30 : .33, hl = st < .5 ? .44 : .60, yb = st < .5 ? .30 : .20;',
    '    float cy = creneau(y - yb, hl, fy);',
    '    fen = creneau(x - .5 + wl * .5, wl, fx) * cy; vol = max(creneau(x - .5 + wl, wl * 2., fx) * cy - fen, 0.);',
    '    float clos = mix(.28, step(.72, h2), net); vol += fen * clos * .9; fen *= 1. - clos * .9;',
    '    if (st > .5) {',
    '      c = mix(c, vec3(.78, .74, .66) * .8, max(bande(p.y, H - .5, H, f.y) * .8, creneau(y, .035, fy) * .35));',    // corniche, bandeaux
    '      float bal = creneau(y - .13, .10, fy) * creneau(x - .5 + .36, .72, fx) * step(.45, fract(gr * 7.7)); c = mix(c, vec3(.10, .10, .10), bal * .5);',
    '      vec3 bout = h1 < .35 ? vec3(.30, .10, .06) : h1 < .6 ? vec3(.10, .16, .12) : vec3(.55, .50, .42);',
    '      c = mix(c, mix(vec3(.20, .16, .13), bout, net), rdc * .55); vol *= 1. - rdc; fen = mix(fen, creneau(x - .12, .76, fx) * bande(p.y, .2, he * .72, f.y), rdc);',
    '    }',
    '  } else if (st < 2.5) {',                                                               // résidence moderne : dalles, garde-corps, loggias
    '    float balc = step(11., lon) * (1. - rdc), aplat = creneau(p.x / (bx * 4.) + fract(gr * 3.3), .82, f.x / (bx * 4.));',
    '    balc *= mix(1., aplat, step(.5, fract(gr * 9.1)));',
    '    float dalle = creneau(y, .075, fy), garde = creneau(y - .075, .31, fy), creux = creneau(y - .385, .615, fy);',
    '    float refend = creneau(x * .5 - .03, .94, fx * .5), ouv = creneau(x - .10, .80, fx);',
    '    vec3 gc = fract(gr * 13.7) < .4 ? vec3(.42, .50, .54) : fract(gr * 13.7) < .7 ? c * .82 : vec3(.30, .30, .31);',
    '    vec3 loggia = mix(c * .42, verre, ouv * .8);',
    '    if (net > 0.) loggia = mix(loggia, h2 < .22 ? vec3(.62, .58, .50) * .6 : loggia, net * ouv * .7);',             // stores
    '    vec3 a = dalle * vec3(.86, .84, .80) + garde * gc + creux * mix(c * .75, loggia, refend); a /= max(dalle + garde + creux, .01);',
    '    float cy = creneau(y - .30, .46, fy), f1 = creneau(x - .5 + .2, .40, fx) * cy;',
    '    fen = mix(f1, creux * ouv * refend * .85, balc); vol = 0.;',
    '    c = mix(c, a, balc); if (balc > .5) { bVerre = fen; }',
    '    c = mix(c, vec3(.24, .22, .20), rdc * .5); c = mix(c, vec3(.82, .80, .76), bande(p.y, H - .6, H, f.y));',
    '    fen = mix(fen, fen * .999, balc); if (balc > .5) { float g = fen; bLum = vec3(g); }',
    '    c = mix(c, verre, f1 * (1. - balc) * (1. - aveugle));',
    '  } else if (st < 3.5) {',                                                               // hangar, atelier : bac acier, bandeau vitré, portes
    '    c = mix(c, vec3(.46, .50, .52), .55) * (.93 + .10 * creneau(p.x / .9, .5, f.x / .9));',
    '    fen = bande(p.y, H - 1.9, H - .8, f.y) * creneau(x - .06, .88, fx) * .8;',
    '    c = mix(c, vec3(.16, .20, .26), bande(p.y, 0., min(4.2, H * .7), f.y) * creneau(x * .25 - .3, .18, fx * .25));',
    '  } else {',                                                                             // bureaux, commerces, hôtels : bandeaux vitrés
    '    float hv = mix(.40, .60, fract(gr * 5.3)), cy = creneau(y - .28, hv, fy); fen = cy * mix(1., creneau(x - .08, .84, fx), .85); fen = mix(fen, creneau(x - .05, .9, fx) * bande(p.y, .3, he * .85, f.y), rdc);',
    '    c = mix(c, vec3(.80, .79, .77) * (.8 + .2 * fract(gr * 3.7)), .4);',
    '  }',
    '  fen *= (1. - aveugle) * (1. - dansToit); vol *= (1. - aveugle) * (1. - dansToit);',
    '  if (st < 1.5 || st > 2.5) { c = mix(c, vC2, clamp(vol, 0., 1.)); c = mix(c, verre, clamp(fen, 0., 1.)); }',
    '  if (vC1.a > .1 && st < 1.6) c *= 1. - .38 * smoothstep(1.1, .15, H - p.y) * step(p.y, H);',     // ombre du débord de toit
    '  c *= .60 + .40 * smoothstep(-.5, 5.5, p.y);',                                                 // pied plus sombre
    '  bVerre = fen;',
    '  float part = dFen * (st > 3.5 ? .8 : st > 2.5 ? .25 : 1.), al = mix(part, step(1. - part, h1), net);',
    '  vec3 chaud = mix(vec3(1., .60, .26), vec3(1., .82, .58), h2); if (h2 > .9) chaud = vec3(.62, .78, 1.);',
    '  bLum = chaud * al * fen * dNuit * mix(.16, .45 + 1.1 * fract(h1 * 17.), net) + vec3(1., .66, .34) * rdc * dNuit * .10 * step(.5, st);',
    '  return c; }',
    'vec3 toits(vec2 p, vec2 f) {',
    '  vec3 c = vC1.rgb; float L = vD.x, l = vD.y, gr = vD.z, fm = max(f.x, f.y);',
    '  if (vP.z < 1.5) {',                                                                    // tuiles : rangs, faîtage, mousse
    '    float rang = creneau(p.y / .42, .5, f.y / .42), col = creneau(p.x / .30, .5, f.x / .30);',
    '    c *= .90 + .12 * rang + .08 * col; c *= .84 + .32 * mix(.5, dBruit(p * vec2(.9, .5) + gr), 1. - smoothstep(.8, 2.5, fm));',
    '    c = mix(c, c * 1.35 + .02, bande(p.y, l * .5 - .22, l * .5 + .22, f.y) * .8); return c; }',
    '  float b = min(min(p.x, L - p.x), min(p.y, l - p.y));',                                 // toit plat : acrotère, ombre portée, petits blocs
    '  float net = 1. - smoothstep(.6, 2.2, fm);',
    '  c *= .88 + .24 * mix(.5, dBruit(p * .35 + gr), 1. - smoothstep(1.5, 5., fm));',
    '  if (min(L, l) > 6.) { c *= 1. - .42 * smoothstep(1.7, .4, b) * smoothstep(.1, .4, b); c = mix(c, vec3(.60, .57, .52), (1. - smoothstep(.38, .38 + fm, b)) * .8);',
    '    vec2 q = p / 5.2, i = floor(q), r = (q - i - .5) * 5.2; float h = dH(i + gr);',
    '    if (h > .80 && b > 2.4) { vec2 t = vec2(.7 + 1.1 * fract(h * 31.), .6 + .8 * fract(h * 57.)); vec2 e = abs(r) - t; float dd = max(e.x, e.y); vec2 eo = abs(r - vec2(.55, .55)) - t; float od = max(eo.x, eo.y);',
    '      c *= 1. - .5 * net * (1. - smoothstep(0., fm + .1, od)); c = mix(c, mix(vec3(.55, .55, .53), vec3(.30, .31, .32), step(.6, fract(h * 13.))), net * (1. - smoothstep(0., fm, dd))); } }',
    '  return c; }'
  ].join('\n');

  var BATI_FC = [
    '{ vec2 f = fwidth(vP.xy) * .9; bLum = vec3(0.); bVerre = 0.;',
    '  if (vP.z < .5) diffuseColor.rgb = murs(vP.xy, f); else diffuseColor.rgb = toits(vP.xy, f); }'
  ].join('\n');
  var BATI_FE = [
    'totalEmissiveRadiance += bLum * 1.5;',
    'if (bVerre > .02) totalEmissiveRadiance += dCiel * bVerre * (.13 + .55 * pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.)) * smoothstep(-2., 9., vP.y);',   // le ciel dans les vitres
    '#if NUM_DIR_LIGHTS > 0',                                                                  // éclat du soleil dans les vitres
    'if (bVerre > .02) { vec3 rv = reflect(-normalize(vViewPosition), normal); float e = max(dot(rv, directionalLights[0].direction), 0.);',
    '  totalEmissiveRadiance += directionalLights[0].color * bVerre * (.05 * pow(e, 12.) + 1.4 * pow(e, 420.)); }',
    '#endif'
  ].join('\n');

  function Batiments(A) {
    var THREE = A.THREE, B = A.donnees.batiments, M = A.mondeZone, S = B.meta.carre, NX = B.meta.nx, NZ = B.meta.nz, nc = NX * NZ;
    var x0 = A.zoneAbs.x0, z0 = A.zoneAbs.z0, debut = new Uint32Array(nc + 1), i;
    for (i = 0; i < nc; i++) debut[i + 1] = debut[i] + B.nb[i];
    var N = debut[nc], base = geomBati(A), carres = [], loin = [];
    var uK = { value: A.q.bati }, BANDE = 5200, T_LOIN = 14.5, LC = 4;
    var bandeP = { value: new THREE.Vector2(-1, BANDE) }, bandeL = { value: new THREE.Vector2(BANDE, 1e9) };
    function mat(b) {
      return A.materiau(new THREE.MeshLambertMaterial(), { cle: 'bati', vs: BATI_VS, vn: BATI_VN, vp: 'transformed = bPos;', fs: BATI_FS, fc: BATI_FC, fe: BATI_FE, u: { uK: uK, uBande: b } });
    }
    var matP = mat(bandeP), matL = mat(bandeL);
    /* quartiers : part de toits de tuiles et densité par maille de 256 m (vieille ville, grands ensembles, zones d’activité…) */
    var QN = NX * S / 256, QM = NZ * S / 256, qTuile = new Uint16Array(QN * QM), qTout = new Uint16Array(QN * QM);
    (function () {
      var c, k, q, co, r, v, b;
      for (c = 0; c < nc; c++) for (k = debut[c]; k < debut[c + 1]; k++) {
        q = (((c / NX) | 0) * 8 + (B.z[k] >> 11)) * QN + (c % NX) * 8 + (B.x[k] >> 11); co = B.c[k]; r = (co >> 11) / 31; v = ((co >> 5) & 63) / 63; b = (co & 31) / 31;
        qTout[q]++; if (r > b * 1.22 && r > v * 1.06) qTuile[q]++;
      }
    })();
    var pied = new Float32Array(N), toits = new Uint8Array(N), exclu = new Uint8Array(N), nExclus = 0;      // altitude du pied, bâtiments écartés (pistes, mer)
    var tA = new Uint16Array(4 * 8000), tB = new Uint8Array(4 * 8000), tC = new Uint8Array(4 * 8000), eA = [], sortie = { n: 0, bas: 0, haut: 0 };

    /* écrit le bâtiment k dans les tampons (rang n) ; rend faux s’il est écarté */
    function ecrire(k, n, ox, oz) {
      var c = carreDe(k), wx = x0 + (c % NX) * S + B.x[k] / 8, wz = z0 + ((c / NX) | 0) * S + B.z[k] / 8;
      var L = B.L[k], l = B.l[k], h = B.h[k] / 2, a = B.a[k] * Math.PI / 256, ca = Math.cos(a) * L / 2, sa = Math.sin(a) * L / 2, cb = Math.cos(a) * l / 2, sb = Math.sin(a) * l / 2;
      var y0, y1, y2, y3, y4, bas, ht;
      if (exclu[k]) return false;
      if (A.piste(wx, wz, Math.max(12, l * .5 + 6), 60 + L * .5, A.pistesZone) || M.distRivage(wx, wz) < -14) { exclu[k] = 1; nExclus++; return false; }
      y0 = M.hauteur(wx, wz); y1 = M.hauteur(wx + ca + sb, wz - sa + cb); y2 = M.hauteur(wx + ca - sb, wz - sa - cb); y3 = M.hauteur(wx - ca + sb, wz + sa + cb); y4 = M.hauteur(wx - ca - sb, wz + sa - cb);
      bas = Math.min(y0, y1, y2, y3, y4); ht = Math.max(y0, y1, y2, y3, y4);
      /* le pied part du point le plus bas ; les murs dépassent d’au moins un étage le point le plus haut */
      var soc = Math.min(63, Math.ceil(2 + (y0 - bas)) * 4), H = borne(Math.round(Math.max(h, ht - y0 + 2.6) * 2), 5, 255);
      var pose = Math.max(0, y0 - Math.min(4, (y0 - bas) * .5));
      pied[k] = pose; toits[k] = H;
      soc = borne(Math.ceil((pose - bas + 1) * 4), 4, 255);
      var gr = hache(B.x[k] + c * 31, B.z[k] + c * 17), co = B.c[k], r = (co >> 11) / 31, v = ((co >> 5) & 63) / 63, b = (co & 31) / 31, u = B.u[k];
      var chaud = r > b * 1.22 && r > v * 1.06, surf = L * l, toit = 0, style;
      var qi = (((c / NX) | 0) * 8 + (B.z[k] >> 11)) * QN + (c % NX) * 8 + (B.x[k] >> 11), vieux = qTout[qi] > 45 && qTuile[qi] > qTout[qi] * .52;
      if (u === 1) style = 3; else if (h < 9.6 && surf < 420 && u !== 2) style = 0; else if (vieux && h < 30 && h > 5) style = 1; else if (u === 2) style = h > 5 && surf > 130 ? 4 : 1;
      else if (chaud && h < 27) style = 1; else style = h > 11 && gr < .35 && surf < 380 ? 1 : 2;
      if (style < 2 && l < 19 && (chaud ? h < 27 : h < 9.6 && surf < 260 && hache(B.z[k], B.x[k]) < .55)) toit = L < l * 2 && hache(B.x[k], c) < .5 ? 2 : 1;
      n *= 4;
      tA[n] = Math.round((wx - ox) * 8); tA[n + 1] = Math.round((wz - oz) * 8); tA[n + 2] = Math.round(pose * 8); tA[n + 3] = co;
      tB[n] = L; tB[n + 1] = l; tB[n + 2] = B.a[k]; tB[n + 3] = H;
      tC[n] = u + toit * 4 + style * 16; tC[n + 1] = gr * 255; tC[n + 2] = soc; tC[n + 3] = 1;
      sortie.bas = Math.min(sortie.bas, bas); sortie.haut = Math.max(sortie.haut, pose + H / 2 + 5);
      if (!toit && style !== 3 && h > 12 && surf > 200 && l > 8) {          // édicule d’ascenseur ou d’escalier sur les grands toits
        var g2 = hache(B.x[k] + 7, B.z[k]), d = (g2 - .5) * .55 * L, dl = (gr - .5) * .3 * l;
        eA.push(Math.round((wx - ox + Math.cos(a) * d + Math.sin(a) * dl) * 8), Math.round((wz - oz - Math.sin(a) * d + Math.cos(a) * dl) * 8), Math.round((pose + H / 2) * 8), 0x9CF3, 35 + g2 * 45, 28 + gr * 18, B.a[k], 5 + (gr * 2 | 0), gr * 255);
      }
      return true;
    }
    var carreCourant = 0;
    function carreDe(k) { while (k >= debut[carreCourant + 1]) carreCourant++; while (k < debut[carreCourant]) carreCourant--; return carreCourant; }

    function finir(n, nb, ox, oz, cote, mt) {
      var a = new Uint16Array(tA.subarray(0, n * 4)), b = new Uint8Array(tB.subarray(0, n * 4)), c = new Uint8Array(tC.subarray(0, n * 4));
      var g = A.instances(base, [['iA', a, 4, 1], ['iB', b, 4, 1], ['iC', c, 4, 1]], n);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cote / 2, (sortie.bas + sortie.haut) / 2, cote / 2), Math.sqrt(cote * cote / 2 + Math.pow((sortie.haut - sortie.bas) / 2, 2)) + 40);
      var m = new THREE.Mesh(g, mt); m.position.set(ox, 0, oz); m.updateMatrix(); m.matrixAutoUpdate = false;
      m.receiveShadow = true; m.name = 'bati'; A.ajouter(m, A.azur); m.visible = false;
      return { m: m, n: n, nb: nb, b: b, naiss: 0 };
    }
    /* un carré se construit en plusieurs images (900 boîtes à la fois), sauf si une collision le réclame tout de suite */
    var ch = { c: -1, k: 0, n: 0, ox: 0, oz: 0 };
    function construire(c, combienDe) {
      if (ch.c !== c) {
        if (ch.c >= 0) construire(ch.c);
        ch.c = c; ch.k = debut[c]; ch.n = 0; ch.ox = x0 + (c % NX) * S; ch.oz = z0 + ((c / NX) | 0) * S; sortie.bas = 1e9; sortie.haut = -1e9; eA.length = 0;
      }
      var ox = ch.ox, oz = ch.oz, n = ch.n, k, i, nb, fin = Math.min(debut[c + 1], ch.k + (combienDe || 1e9));
      for (k = ch.k; k < fin; k++) if (n < 7000 && ecrire(k, n, ox, oz)) n++;
      ch.k = fin; ch.n = n; if (fin < debut[c + 1]) return false;
      ch.c = -1; nb = n;
      for (i = 0; i < eA.length && n < 7990; i += 9, n++) {
        tA[n * 4] = eA[i]; tA[n * 4 + 1] = eA[i + 1]; tA[n * 4 + 2] = eA[i + 2]; tA[n * 4 + 3] = eA[i + 3];
        tB[n * 4] = eA[i + 4]; tB[n * 4 + 1] = eA[i + 5]; tB[n * 4 + 2] = eA[i + 6]; tB[n * 4 + 3] = eA[i + 7];
        tC[n * 4] = 80; tC[n * 4 + 1] = eA[i + 8]; tC[n * 4 + 2] = 0; tC[n * 4 + 3] = 1;
      }
      carres[c] = n ? finir(n, nb, ox, oz, S, matP) : { n: 0 };
      return true;
    }
    function construireLoin(t) {                    // un pavé de 8 km : seulement les grands volumes, vus de loin
      if (ch.c >= 0) construire(ch.c);
      var nl = NX / LC, cx = (t % nl) * LC, cz = ((t / nl) | 0) * LC, ox = x0 + cx * S, oz = z0 + cz * S, n = 0, i, j, k, c, q = [], v = T_LOIN * T_LOIN * T_LOIN * 2;
      sortie.bas = 1e9; sortie.haut = -1e9; eA.length = 0;
      for (j = 0; j < LC; j++) for (i = 0; i < LC; i++) {
        c = (cz + j) * NX + cx + i;
        for (k = debut[c]; k < debut[c + 1] && B.L[k] * B.l[k] * B.h[k] > v; k++) q.push(k);
      }
      q.sort(function (a, b) { return B.L[b] * B.l[b] * B.h[b] - B.L[a] * B.l[a] * B.h[a]; });
      for (i = 0; i < q.length && n < 7990; i++) if (ecrire(q[i], n, ox, oz)) n++;
      loin[t] = n ? finir(n, n, ox, oz, S * LC, matL) : { n: 0 };
    }
    /* nombre d’instances encore visibles à la distance d (elles sont triées de la plus grosse à la plus petite) */
    function combien(o, d) {
      var b = o.b, a = 0, z = o.nb, s = d / uK.value, v = s * s * s * 2, m;
      if (s < 4.6) return o.n;                      // de près : tout, édicules compris
      while (a < z) { m = (a + z) >> 1; if (b[m * 4] * b[m * 4 + 1] * b[m * 4 + 3] > v) a = m + 1; else z = m; }
      return a;
    }
    function dCarre(cx, cz, t) {
      var c = A.cam, dx = Math.max(x0 + cx * t - c.x, 0, c.x - x0 - cx * t - t), dz = Math.max(z0 + cz * t - c.z, 0, c.z - z0 - cz * t - t), dy = A.europe ? Math.max(0, c.y - 1300) : 0;
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    var frustum = new THREE.Frustum(), mt4 = new THREE.Matrix4();
    var api = { total: 0 };
    function montrer(o, d, dt) {
      var t = combien(o, d);
      if (o.naiss < 1) { o.naiss = Math.min(1, o.naiss + dt * .9); o.m.matrix.elements[5] = Math.max(o.naiss, .002); o.m.matrixWorldNeedsUpdate = true; }
      o.m.geometry.instanceCount = t; o.m.visible = t > 0;
      return t && frustum.intersectsObject(o.m) ? t : 0;
    }
    api.maj = function (dt, camera, tout) {
      var cx, cz, c, d, vu = 0, tours = 0, meilleur, md, t = S * LC, nl = NX / LC, nzl = NZ / LC, portee = Math.min(BANDE, uK.value * 60);
      tout = tout || A.rapide > 0; if (tout) dt = 2;
      do {                                          // un carré construit par image, le plus proche d’abord (tous au premier passage, ou rideau baissé)
        meilleur = -1; md = portee + 1100;
        for (cz = 0, c = 0; cz < NZ; cz++) for (cx = 0; cx < NX; cx++, c++) if (!carres[c] && B.nb[c] && (d = dCarre(cx, cz, S)) < md) { md = d; meilleur = c; }
        if (ch.c >= 0) meilleur = ch.c; if (meilleur >= 0) construire(meilleur, tout ? 0 : 900);
      } while (tout && meilleur >= 0);
      if (tout || meilleur < 0) for (cz = 0, c = 0; cz < nzl; cz++) for (cx = 0; cx < nl; cx++, c++)
        if (!loin[c] && dCarre(cx, cz, t) < 17000 && (tout || meilleur < 0)) { construireLoin(c); meilleur = c; }
      A.groupe.updateMatrixWorld();
      mt4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(mt4);
      do {
        vu = 0;
        for (cz = 0, c = 0; cz < NZ; cz++) for (cx = 0; cx < NX; cx++, c++) if (carres[c] && carres[c].n) {
          d = dCarre(cx, cz, S);
          if (d > portee) carres[c].m.visible = false; else vu += montrer(carres[c], d, dt);
        }
        for (cz = 0, c = 0; cz < nzl; cz++) for (cx = 0; cx < nl; cx++, c++) if (loin[c] && loin[c].n) vu += montrer(loin[c], Math.max(dCarre(cx, cz, t), BANDE), dt);
        /* portée ajustée en douceur pour tenir le budget de triangles, quelle que soit la ville sous les ailes */
        api.total = vu;
        d = borne(uK.value * Math.pow(A.q.batiMax / Math.max(vu, 500), .4), A.q.bati * .34, A.q.bati * 1.25);
        uK.value += (d - uK.value) * Math.min(1, dt * (d < uK.value ? 2.6 : .7));      // trop chargé : on allège vite ; de la marge : on regarnit doucement
      } while (tout && ++tours < 6);
    };

    /* ---------- collisions : grille de 64 m par carré, construite au premier passage */
    var grilles = {}, G = 32, pas = S / G, resB = { type: 'immeuble', haut: 0 };
    function grille(c) {
      var g = grilles[c]; if (g) return g;
      var tete = new Int32Array(G * G).fill(-1), qui = [], suivant = [], k, a, L, l, ex, ez, x, z, i, j;
      for (k = debut[c]; k < debut[c + 1]; k++) {
        if (exclu[k]) continue;
        a = B.a[k] * Math.PI / 256; L = B.L[k] / 2; l = B.l[k] / 2; ex = Math.abs(Math.cos(a)) * L + Math.abs(Math.sin(a)) * l; ez = Math.abs(Math.sin(a)) * L + Math.abs(Math.cos(a)) * l;
        x = B.x[k] / 8; z = B.z[k] / 8;
        for (j = Math.max(0, (z - ez) / pas | 0); j <= Math.min(G - 1, (z + ez) / pas | 0); j++) for (i = Math.max(0, (x - ex) / pas | 0); i <= Math.min(G - 1, (x + ex) / pas | 0); i++) { suivant.push(tete[j * G + i]); tete[j * G + i] = qui.length; qui.push(k); }
      }
      return (grilles[c] = { t: tete, q: new Int32Array(qui), s: new Int32Array(suivant) });
    }
    api.obstacle = function (x, y, z, r) {
      var c0 = Math.floor((x - r - x0) / S), c1 = Math.floor((x + r - x0) / S), d0 = Math.floor((z - r - z0) / S), d1 = Math.floor((z + r - z0) / S), cx, cz, c, g, i, j, e, k, lx, lz, dx, dz, a, ca, sa, u, w, h;
      for (cz = Math.max(0, d0); cz <= Math.min(NZ - 1, d1); cz++) for (cx = Math.max(0, c0); cx <= Math.min(NX - 1, c1); cx++) {
        c = cz * NX + cx; if (!B.nb[c]) continue;
        if (!carres[c]) construire(c);
        g = grille(c); lx = x - x0 - cx * S; lz = z - z0 - cz * S;
        for (j = Math.max(0, (lz - r) / pas | 0); j <= Math.min(G - 1, (lz + r) / pas | 0); j++) for (i = Math.max(0, (lx - r) / pas | 0); i <= Math.min(G - 1, (lx + r) / pas | 0); i++)
          for (e = g.t[j * G + i]; e >= 0; e = g.s[e]) {
            k = g.q[e]; h = pied[k] + toits[k] / 2;
            if (y - r > h + 1.2) continue;
            dx = lx - B.x[k] / 8; dz = lz - B.z[k] / 8; a = B.a[k] * Math.PI / 256; ca = Math.cos(a); sa = Math.sin(a);
            u = Math.max(0, Math.abs(dx * ca - dz * sa) - B.L[k] / 2); w = Math.max(0, Math.abs(dx * sa + dz * ca) - B.l[k] / 2);
            if (u * u + w * w < r * r) { resB.haut = h; return resB; }
          }
      }
      return null;
    };
    /* occupation du sol, pour les arbres : f(x, z, L/2, l/2, angle) sur les bâtiments d’un rectangle */
    api.parcourir = function (xa, za, xb, zb, f) {
      var cx, cz, c, k, x, z;
      for (cz = Math.max(0, Math.floor((za - z0) / S)); cz <= Math.min(NZ - 1, Math.floor((zb - z0) / S)); cz++) for (cx = Math.max(0, Math.floor((xa - x0) / S)); cx <= Math.min(NX - 1, Math.floor((xb - x0) / S)); cx++) {
        c = cz * NX + cx;
        for (k = debut[c]; k < debut[c + 1]; k++) { x = x0 + cx * S + B.x[k] / 8; z = z0 + cz * S + B.z[k] / 8; if (x > xa - 60 && x < xb + 60 && z > za - 60 && z < zb + 60 && !exclu[k]) f(x, z, B.L[k] / 2, B.l[k] / 2, B.a[k] * Math.PI / 256, k); }
      }
    };
    api.carres = function (xa, za, xb, zb, f) { var cx, cz, o; for (cz = Math.max(0, Math.floor((za - z0) / S)); cz <= Math.min(NZ - 1, Math.floor((zb - z0) / S)); cz++) for (cx = Math.max(0, Math.floor((xa - x0) / S)); cx <= Math.min(NX - 1, Math.floor((xb - x0) / S)); cx++) { o = carres[cz * NX + cx]; if (o && o.n) f(o.m.geometry, x0 + cx * S, z0 + cz * S, o.nb); } };
    api.densite = function (x, z) { var i = Math.floor((x - x0) / 256), j = Math.floor((z - z0) / 256); return i < 0 || j < 0 || i >= QN || j >= QM ? 0 : qTout[j * QN + i]; };
    api.debut = debut; api.exclus = function () { return nExclus; }; api.uK = uK; api.pied = pied;
    api.verifier = function () { var c; for (c = 0; c < nc; c++) if (B.nb[c] && !carres[c]) construire(c); return nExclus; };
    api.octets = function () { var s = 0; carres.concat(loin).forEach(function (o) { if (o && o.n) s += o.n * 16; }); return s; };
    api.detruire = function () { carres.concat(loin).forEach(function (o) { if (o && o.m) o.m.geometry.dispose(); }); base.dispose(); };
    return api;
  }

  /* ================================================================== planche des arbres
     Huit essences modelées en 3D (feuillages en centaines de petites touffes, troncs, palmes), « photographiées » au
     démarrage par la carte graphique sous quatre élévations (0, 30, 60, 90°) : couleur d’un côté, normales de l’autre.
     Chaque arbre du paysage n’est plus qu’un rectangle tourné vers la caméra, mais éclairé comme un vrai volume.
     Couleurs prémultipliées par l’opacité : aucun liseré clair autour du feuillage. */
  var ESSENCES = 8, VUES = 4, CADRE = 1.36;      // CADRE : côté du cadre pour un arbre de hauteur 1
  var PIN_PARASOL = 0, PIN = 1, CHENE = 2, FEUILLU = 3, OLIVIER = 4, CYPRES = 5, PALMIER = 6, SAPIN = 7;

  function Modele() { this.p = []; this.n = []; this.c = []; this.uv = []; this.ix = []; this.k = 0; }
  Modele.prototype.carte = function (x, y, z, ax, ay, az, bx, by, bz, nx, ny, nz, c, l, g) {
    var i, sx, sy;
    for (i = 0; i < 4; i++) {
      sx = i === 0 || i === 3 ? -1 : 1; sy = i < 2 ? -1 : 1;
      this.p.push(x + ax * sx + bx * sy, y + ay * sx + by * sy, z + az * sx + bz * sy);
      this.n.push(nx, ny, nz); this.c.push(c[0] * l, c[1] * l, c[2] * l, g); this.uv.push(sx, sy);
    }
    this.ix.push(this.k, this.k + 1, this.k + 2, this.k, this.k + 2, this.k + 3); this.k += 4;
  };
  Modele.prototype.tronc = function (x0, y0, z0, x1, y1, z1, r0, r1, c) {
    var i, a, ca, sa, n = 6;
    for (i = 0; i <= n; i++) {
      a = i / n * Math.PI * 2; ca = Math.cos(a); sa = Math.sin(a);
      this.p.push(x0 + ca * r0, y0, z0 + sa * r0, x1 + ca * r1, y1, z1 + sa * r1);
      this.n.push(ca, .1, sa, ca, .1, sa); this.uv.push(0, 0, 0, 0);
      this.c.push(c[0] * .8, c[1] * .8, c[2] * .8, 0, c[0], c[1], c[2], 0);
      if (i < n) this.ix.push(this.k + i * 2, this.k + i * 2 + 1, this.k + i * 2 + 2, this.k + i * 2 + 1, this.k + i * 2 + 3, this.k + i * 2 + 2);
    }
    this.k += 2 * n + 2;
  };
  /* touffe : nuage de petites cartes sur un ellipsoïde ; ombre(x, y, z) assombrit le dedans et le dessous */
  Modele.prototype.touffe = function (h, cx, cy, cz, rx, ry, rz, n, t, col, ombre) {
    var i, u, a, s, dx, dy, dz, ro, x, y, z, nx, ny, nz, l, ax, ay, az, bx, by, bz, e, q;
    n = Math.round(n * 1.5); t *= 1.12;
    for (i = 0; i < n; i++) {
      var noyau = i < n * .3;                  // d’abord un cœur sombre et plein, puis le feuillage clair autour
      u = h() * 2 - 1; a = h() * Math.PI * 2; s = Math.sqrt(1 - u * u); dx = s * Math.cos(a); dy = u; dz = s * Math.sin(a);
      ro = noyau ? .25 + .4 * h() : .66 + .34 * Math.sqrt(h()); x = cx + dx * rx * ro; y = cy + dy * ry * ro; z = cz + dz * rz * ro;
      nx = dx / rx; ny = dy / ry + .25 / ry; nz = dz / rz; l = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= l; ny /= l; nz /= l;
      /* carte à peu près tangente à la touffe, tournée au hasard */
      ax = h() - .5; ay = h() - .5; az = h() - .5; l = ax * nx + ay * ny + az * nz; ax -= l * nx * .8; ay -= l * ny * .8; az -= l * nz * .8; l = Math.sqrt(ax * ax + ay * ay + az * az) || 1; ax /= l; ay /= l; az /= l;
      bx = ny * az - nz * ay; by = nz * ax - nx * az; bz = nx * ay - ny * ax;
      e = t * (.7 + .6 * h()) * (noyau ? 1.75 : 1); q = e * (.6 + .4 * h());
      l = (.62 + .38 * (dy * .5 + .5)) * (.55 + .45 * ro) * ombre(x, y, z) * (.84 + .32 * h()) * (noyau ? .62 : 1);
      this.carte(x, y, z, ax * e, ay * e, az * e, bx * q, by * q, bz * q, nx, ny, nz, col, l, .1 + h() * .9);
    }
  };

  function essence(k) {
    var m = new Modele(), h = suite(7919 * (k + 1)), i, j, a, r, x, y, z, t, e, brun = [.36, .29, .23], ocre = [.46, .33, .25], gris = [.42, .40, .36], v;
    function om(y0, y1, cr) {              // plus clair en haut et vers l’extérieur
      return function (x, y, z) { return (.50 + .50 * lisse(y0, y1, y)) * (.70 + .30 * lisse(0, cr, Math.sqrt(x * x + z * z))); };
    }
    if (k === PIN_PARASOL) {
      m.tronc(0, 0, 0, .02, .34, .01, .026, .020, ocre); m.tronc(.02, .34, .01, .0, .62, 0, .020, .015, ocre);
      for (i = 0; i < 9; i++) { a = i * 2.4; r = .16 + .20 * h(); m.tronc(0, .56 + h() * .05, 0, Math.cos(a) * r, .77, Math.sin(a) * r, .010, .004, ocre); }
      v = [.42, .54, .25];
      for (i = 0; i < 26; i++) { a = i * 2.39996; r = .46 * Math.sqrt((i + .3) / 26); m.touffe(h, Math.cos(a) * r, .87 - r * r * .55 + h() * .02, Math.sin(a) * r, .125, .065, .125, 44, .030, v, om(.70, .93, .5)); }
    } else if (k === PIN) {
      m.tronc(0, 0, 0, .03, .45, .0, .022, .016, brun); m.tronc(.03, .45, 0, .0, .92, .02, .016, .005, brun);
      v = [.40, .50, .27];
      for (i = 0; i < 24; i++) { t = (i + .5) / 24; a = i * 2.4; y = .30 + .64 * t; r = (.08 + .23 * Math.sin(Math.min(1, (1 - t) * 1.25 + .12) * Math.PI * .5)) * (.65 + .6 * h()); m.tronc(.01, y - .05, 0, Math.cos(a) * r, y, Math.sin(a) * r, .007, .003, brun); m.touffe(h, Math.cos(a) * r, y + .01, Math.sin(a) * r, .105, .066, .105, 38, .027, v, om(.22, .95, .34)); }
    } else if (k === CHENE) {
      m.tronc(0, 0, 0, 0, .34, 0, .035, .022, gris);
      v = [.36, .44, .23];
      for (i = 0; i < 34; i++) { t = (i + .5) / 34; a = i * 2.39996; y = .22 + .70 * t; r = .37 * Math.sqrt(Math.max(.03, 1 - Math.pow((t - .42) / .62, 2))); m.touffe(h, Math.cos(a) * r * .86, y, Math.sin(a) * r * .86, .145, .11, .145, 42, .026, v, om(.10, .95, .48)); }
      m.touffe(h, 0, .88, 0, .16, .10, .16, 60, .026, v, om(.10, .95, .3));
    } else if (k === FEUILLU) {
      m.tronc(0, 0, 0, .01, .42, 0, .026, .017, gris);
      v = [.47, .57, .26];
      for (i = 0; i < 36; i++) { t = (i + .5) / 36; a = i * 2.39996 + 1; y = .26 + .68 * t; r = .29 * Math.sqrt(Math.max(.02, 1 - Math.pow((t - .45) / .60, 2))); m.touffe(h, Math.cos(a) * r, y, Math.sin(a) * r, .115, .092, .115, 40, .024, v, om(.18, .97, .4)); }
      m.touffe(h, 0, .92, 0, .10, .08, .10, 50, .024, v, om(.18, .97, .3));
    } else if (k === OLIVIER) {
      m.tronc(0, 0, 0, .04, .22, 0, .045, .030, gris); m.tronc(.04, .22, 0, -.14, .52, .04, .022, .010, gris); m.tronc(.04, .22, 0, .20, .52, -.06, .022, .010, gris); m.tronc(.03, .22, 0, .02, .58, .16, .02, .01, gris);
      v = [.55, .60, .44];
      for (i = 0; i < 22; i++) { t = (i + .5) / 22; a = i * 2.39996; y = .44 + .42 * t; r = .42 * Math.sqrt(Math.max(.04, 1 - Math.pow((t - .35) / .72, 2))) * (.7 + .45 * h()); m.touffe(h, Math.cos(a) * r, y, Math.sin(a) * r, .125, .095, .125, 40, .020, v, om(.30, .95, .5)); }
    } else if (k === CYPRES) {
      m.tronc(0, 0, 0, 0, .1, 0, .018, .016, brun); v = [.27, .36, .20];
      for (i = 0; i < 30; i++) { t = (i + .5) / 30; a = i * 2.4; r = .062 * Math.sin(Math.min(1, t * 3.2 + .35) * Math.PI * .5) * Math.pow(1 - t, .42); m.touffe(h, Math.cos(a) * r * .5, .06 + .90 * t, Math.sin(a) * r * .5, r + .012, .055, r + .012, 34, .017, v, om(-.3, .8, .07)); }
    } else if (k === PALMIER) {
      x = 0; for (i = 0; i < 9; i++) { m.tronc(x, i * .075, 0, x + .003 * i, (i + 1) * .075, 0, (i % 2 ? .023 : .026) + (i ? 0 : .010), i % 2 ? .026 : .023, [.50 - (i % 2) * .06, .43, .35]); x += .003 * i; }
      v = [.38, .50, .25];
      for (i = 0; i < 40; i++) {              // palmes arquées, folioles tombantes ; les plus basses jaunissent
        a = i * 2.39996; e = 1.35 - 1.75 * (i / 40); r = .40 * (.82 + .3 * h());
        var px = x, py = .67, pz = 0, ca = Math.cos(a), sa = Math.sin(a), n = 9, vieux = i > 34, cc = vieux ? [.54, .46, .30] : v, an = e, dl, qx, qy, qz, w, sg, li;
        if (vieux) { an = -.9; r *= .6; }
        for (j = 0; j < n; j++) {
          dl = r / n; qx = px + ca * Math.cos(an) * dl; qy = py + Math.sin(an) * dl; qz = pz + sa * Math.cos(an) * dl; w = .046 * Math.sin((j + 1.2) / (n + 1) * Math.PI * .92 + .12); li = (.50 + .50 * lisse(-1.2, .9, an)) * (.74 + .5 * h()) * (.72 + .28 * j / n);
          for (sg = -1; sg <= 1; sg += 2) m.carte((px + qx) / 2 - sa * w * .5 * sg, (py + qy) / 2 - w * .22, (pz + qz) / 2 + ca * w * .5 * sg, (qx - px) * .56, (qy - py) * .56, (qz - pz) * .56, -sa * w * .5 * sg, -w * .30, ca * w * .5 * sg, -ca * Math.sin(an) * .5 - sa * sg * .35, .8, -sa * Math.sin(an) * .5 + ca * sg * .35, cc, li, 2 + h());
          px = qx; py = qy; pz = qz; an -= .13 + .055 * j;
        }
      }
    } else {
      m.tronc(0, 0, 0, 0, .9, 0, .020, .004, brun); v = [.27, .38, .26];
      for (i = 0; i < 64; i++) { t = i / 64; y = .10 + .86 * t; r = .21 * Math.pow(1 - t, .85) + .012; a = i * 2.39996; m.touffe(h, Math.cos(a) * r * .62, y - r * .12, Math.sin(a) * r * .62, r * .58 + .012, .034, r * .58 + .012, 20, .020, v, om(-.1, .95, .2)); }
      m.touffe(h, 0, .965, 0, .014, .035, .014, 14, .012, v, om(0, 1, .1));
    }
    return m;
  }

  function planche(A) {
    var THREE = A.THREE, r = A.renderer, taille = A.q.atlas, l = VUES * taille, hh = ESSENCES * taille, s, k, sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(0, VUES, ESSENCES, 0, 0, 20);
    var matC = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uN: { value: 0 } },
      vertexShader: 'attribute vec4 aC; varying vec4 vC; varying vec3 vN; varying vec2 vU; void main() { vC = aC; vU = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: ['uniform float uN; varying vec4 vC; varying vec3 vN; varying vec2 vU;',
        'void main() {',
        '  if (vC.a > 1.5) { if (fract(vU.x * 1.5 + abs(vU.y) * .5 + vC.a * 7.) > .78) discard; }',        // folioles de palme
        '  else if (vC.a > .05) { float a = atan(vU.y, vU.x), d = length(vU); if (d > .70 + .20 * sin(a * 5. + vC.a * 40.) + .14 * sin(a * 9. - vC.a * 70.)) discard; }',
        '  vec3 n = normalize(vN); if (n.z < -.2) n.z = -.2; gl_FragColor = vec4(uN > .5 ? normalize(n) * .5 + .5 : vC.rgb, 1.); }'].join('\n') });
    cam.position.z = 10; cam.updateMatrixWorld();
    var geos = [];
    for (s = 0; s < ESSENCES; s++) {
      var m = essence(s), g = new THREE.BufferGeometry();
      A.attributs(g, [['position', new Float32Array(m.p), 3], ['normal', new Float32Array(m.n), 3], ['aC', new Float32Array(m.c), 4], ['uv', new Float32Array(m.uv), 2]]);
      g.translate(0, -.5, 0); g.setIndex(m.ix); geos.push(g);
      for (k = 0; k < VUES; k++) { var me = new THREE.Mesh(g, matC); me.position.set(k + .5, s + .5, 0); me.rotation.x = k * 30 * RAD; me.scale.setScalar(1 / CADRE); me.frustumCulled = false; sc.add(me); }
    }
    /* Une seule cible ×4 pour les deux poses, recopiée point par point dans une cible simple puis rendue aussitôt : ses tampons (couleur ×4 et
       profondeur ×4) pèseraient sinon 36 à 144 Mo pendant tout le vol, pour une photo prise une seule fois. */
    var brut = new THREE.WebGLRenderTarget(l, hh, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, samples: 4, depthBuffer: true, stencilBuffer: false });
    var matQ = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { t: { value: brut.texture } }, vertexShader: 'varying vec2 v; void main() { v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform sampler2D t; varying vec2 v; void main() { gl_FragColor = texture2D(t, v); }' });
    var gq = new THREE.BufferGeometry(), scQ = new THREE.Scene(), quad = new THREE.Mesh(gq, matQ); A.attributs(gq, [['position', new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3]]); quad.frustumCulled = false; scQ.add(quad);
    var cibles = [0, 1].map(function (i) {
      var c = new THREE.WebGLRenderTarget(l, hh, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, stencilBuffer: false });
      c.texture.anisotropy = 2; A.garder(c); matC.uniforms.uN.value = i;
      photographier(A, sc, cam, [brut], rien); photographier(A, scQ, cam, [c], rien);
      return c;
    });
    brut.dispose(); gq.dispose(); matQ.dispose(); geos.forEach(function (g) { g.dispose(); }); matC.dispose();
    return [cibles[0].texture, cibles[1].texture];
  }
  /* rend une scène à part dans des textures, sans déranger l’état du moteur de rendu */
  function photographier(A, sc, cam, cibles, avant) {
    var r = A.renderer, ac = r.autoClear, cc = A.tmpP || (A.tmpP = new A.THREE.Color()), ca = r.getClearAlpha(), rt = r.getRenderTarget(), so = r.shadowMap.autoUpdate, xr = r.xr && r.xr.enabled, i;
    r.getClearColor(cc); r.setClearColor(0x000000, 0); r.autoClear = true; r.shadowMap.autoUpdate = false; if (r.xr) r.xr.enabled = false;
    for (i = 0; i < cibles.length; i++) { avant(i); r.setRenderTarget(cibles[i]); r.clear(); r.render(sc, cam); }
    r.setRenderTarget(rt); r.setClearColor(cc, ca); r.autoClear = ac; r.shadowMap.autoUpdate = so; if (r.xr) r.xr.enabled = xr;
  }

  function fermer(im) { if (im.close && im.width) { try { im.close(); } catch (e) { /* image partagée */ } } }
  /* ================================================================== photo du sol, lue par le processeur
     couleur au point (x, z), pour teinter les arbres et ne pas en planter sur une route claire ou un toit */
  function Photo(A) {
    var don = A.donnees.monde, Z = A.zone, T = don.tuile, nc = don.colonnes, nr = don.rangees, N = 512, BANDE = N / 4, mg = don.margeTuile, tuiles = {}, ordre = [], cv = null, MAX = 5;
    var P = { attente: [] };
    function charger(k) {
      var t = tuiles[k] = { d: null, vide: don.tuiles.indexOf(k) < 0 };
      if (t.vide) { t.fini = true; return t; }
      t.p = A.donnees.image('sol/' + k + '.webp').then(function (im) {
        /* un point pour 16 m, lu en quatre bandes, une par image affichée : la tuile entière d'un coup (un million de points) faisait une saccade en plein vol */
        var u = new Uint16Array(N * N), b = 0, e = im.width / N;
        function bande() {
          if (!cv) { cv = document.createElement('canvas'); cv.width = N; cv.height = BANDE; }
          var c = cv.getContext('2d', { willReadFrequently: true }), d, i, o = b * BANDE * N, f = o + BANDE * N;
          c.drawImage(im, 0, b * BANDE * e, im.width, BANDE * e, 0, 0, N, BANDE); d = c.getImageData(0, 0, N, BANDE).data;
          for (i = 0; o < f; i += 4, o++) u[o] = (d[i] >> 3) << 11 | (d[i + 1] >> 2) << 5 | d[i + 2] >> 3;
          return ++b < 4 ? new Promise(function (ok) { setTimeout(ok, A.monde.pret ? 16 : 0); }).then(bande) : null;
        }
        return Promise.resolve(bande()).then(function () {
          t.d = u; t.fini = true; ordre.push(k);
          while (ordre.length > MAX) { delete tuiles[ordre.shift()]; }
        }).then(function () { fermer(im); }, function (x) { fermer(im); throw x; });
      })['catch'](function () { t.fini = true; });
      P.attente.push(t.p);
      return t;
    }
    /* la tuile qui couvre (x, z) est-elle prête ? la demande sinon */
    P.pret = function (x, z) {
      var c = Math.floor((x - Z.x0) / T), r = Math.floor((z - Z.z0) / T), k = c + '_' + r;
      if (c < 0 || r < 0 || c >= nc || r >= nr) return true;
      return !!(tuiles[k] || charger(k)).fini;
    };
    var cl = '', ct = null;
    P.lire = function (x, z) {                // RVB 5-6-5, ou −1
      var fx = (x - Z.x0) / T, fz = (z - Z.z0) / T, c = Math.floor(fx), r = Math.floor(fz);
      if (c !== P.c || r !== P.r || !ct) { P.c = c; P.r = r; cl = c + '_' + r; ct = tuiles[cl]; }
      if (!ct || !ct.d) return -1;
      return ct.d[Math.min(N - 1, ((mg + (1 - 2 * mg) * (fz - r)) * N) | 0) * N + Math.min(N - 1, ((mg + (1 - 2 * mg) * (fx - c)) * N) | 0)];
    };
    P.oublier = function () { ct = null; };
    P.detruire = function () { tuiles = {}; cv = null; };
    return P;
  }

  /* ================================================================== routes : index par maille de 256 m (arbres, lampes, circulation) */
  function Routes(A) {
    var R = A.donnees.routes, Z = A.zoneAbs, n = R.nb.length, i, j, k, np = R.x.length, seg = 0, C = 256, W = Math.ceil(Z.l / C), H = Math.ceil(Z.h / C);
    for (i = 0; i < n; i++) seg += R.nb[i] - 1;
    var P = { xa: new Float32Array(seg), za: new Float32Array(seg), xb: new Float32Array(seg), zb: new Float32Array(seg), imp: new Uint8Array(seg), larg: new Uint8Array(seg), n: 0, troncon: new Uint32Array(seg) };
    var tete = new Int32Array(W * H).fill(-1), suiv = [], qui = [];
    for (i = 0, k = 0; i < n; i++) {
      for (j = 0; j < R.nb[i]; j++, k++) if (j) {
        var s = P.n++, xa = R.x[k - 1] + Z.x0, za = R.z[k - 1] + Z.z0, xb = R.x[k] + Z.x0, zb = R.z[k] + Z.z0, a, b;
        P.xa[s] = xa; P.za[s] = za; P.xb[s] = xb; P.zb[s] = zb; P.imp[s] = R.imp[i]; P.larg[s] = R.larg[i]; P.troncon[s] = i;
        for (b = Math.max(0, Math.floor((Math.min(za, zb) - 12 - Z.z0) / C)); b <= Math.min(H - 1, Math.floor((Math.max(za, zb) + 12 - Z.z0) / C)); b++)
          for (a = Math.max(0, Math.floor((Math.min(xa, xb) - 12 - Z.x0) / C)); a <= Math.min(W - 1, Math.floor((Math.max(xa, xb) + 12 - Z.x0) / C)); a++) { suiv.push(tete[b * W + a]); tete[b * W + a] = qui.length; qui.push(s); }
      }
    }
    P.parcourir = function (xa, za, xb, zb, f) {       // chaque segment peut être vu plusieurs fois
      var a, b, e;
      for (b = Math.max(0, Math.floor((za - Z.z0) / C)); b <= Math.min(H - 1, Math.floor((zb - Z.z0) / C)); b++) for (a = Math.max(0, Math.floor((xa - Z.x0) / C)); a <= Math.min(W - 1, Math.floor((xb - Z.x0) / C)); a++)
        for (e = tete[b * W + a]; e >= 0; e = suiv[e]) f(qui[e], a, b);
    };
    return P;
  }

  /* ================================================================== arbres semés autour de l’avion */
  var ARBRE_VS = [
    'attribute vec4 iA; attribute vec4 iB; uniform float uArb;',
    'varying vec2 vU0; varying vec2 vU1; flat varying float vF; flat varying vec3 vR; flat varying vec3 vH; flat varying vec3 vA; flat varying vec3 vT; vec3 aPos;',
  ].join('\n');
  var ARBRE_VN = [
    '{ float g = modelMatrix[1][1], T = iA.w / 256., sp = floor(iB.w / 16.), va = mod(iB.w, 16.) / 15., ha = fract(iA.x * .0137 + iA.y * .0071);',
    '  vec3 b = vec3(iA.x / 64., iA.z * .125, iA.y / 64.), c = dCam - vec3(modelMatrix[3].x, 0., modelMatrix[3].z);',
    '  float d = distance(c, b), lim = uArb * (.60 + .40 * ha) * (.45 + .55 * smoothstep(2., 9., T)), k = g * (1. - smoothstep(.78, 1., d / lim));',
    '  T *= k; vec3 ce = b + vec3(0., T * .5, 0.), F = normalize(c - ce), R = normalize(vec3(F.z, 0., -F.x) + vec3(1e-5, 0., 0.)), H = cross(F, R);',
    '  float fl = va < .5 ? -1. : 1., an = (fract(va * 7.3) - .5) * .16 * (1. - F.y), ca = cos(an), sa = sin(an);',
    '  vec3 R2 = R * ca + H * sa, H2 = H * ca - R * sa;',
    '  float e = asin(clamp(F.y, 0., 1.)) * 1.909859, i = min(floor(e), 2.); vF = smoothstep(.2, .8, e - i);',
    '  vec2 p = position.xy; vU0 = vec2(i + p.x + .5, sp + p.y + .5) / vec2(4., 8.); vU1 = vU0 + vec2(.25, 0.);',
    '  float bal = sin(dTemps * 1.3 + iA.x * .01 + iA.y * .013) * .006 * T * (p.y + .5);',
    '  aPos = k < .01 ? b - vec3(0., 4., 0.) : ce + (R2 * p.x * fl + H2 * p.y) * T * 1.36 + R * bal; aPos.y /= max(g, .001);',
    '  vR = mat3(viewMatrix) * R2 * fl; vH = mat3(viewMatrix) * H2; vA = mat3(viewMatrix) * F; vT = iB.rgb / 128.;',
    '  vT = vT * vT; objectNormal = vec3(0., 1., 0.); }'
  ].join('\n');
  var ARBRE_FS = 'uniform sampler2D uTexC; uniform sampler2D uTexN; uniform vec2 uDim; varying vec2 vU0; varying vec2 vU1; flat varying float vF; flat varying vec3 vR; flat varying vec3 vH; flat varying vec3 vA; flat varying vec3 vT; float arA; uniform vec3 dSolDir; uniform vec3 dSolC; uniform vec3 dCiel; uniform vec3 dTerre;';
  var ARBRE_FC = [
    '{ vec4 c = mix(texture2D(uTexC, vU0), texture2D(uTexC, vU1), vF); vec2 dx = dFdx(vU0) * uDim, dy = dFdy(vU0) * uDim;',
    '  float lod = max(0., .5 * log2(max(dot(dx, dx), dot(dy, dy)))); arA = c.a; if (c.a * (1. + lod * .28) < .46) discard;',
    '  diffuseColor.rgb = dLin(c.rgb / c.a) * vT; }'
  ].join('\n');
  /* en Europe la teinte du lieu peut être forte (Provence bleutée) : elle est pour le feuillage ; l’écorce, plus rouge que verte, n’en prend que la clarté */
  var ARBRE_FCE = ARBRE_FC.replace('dLin(c.rgb / c.a) * vT;', 'dLin(c.rgb / c.a) * 1.5625 * mix(vT, vec3(dot(vT, vec3(.3, .6, .1))), smoothstep(-.03, .03, c.r / max(c.g, .001) - 1.)); diffuseColor.rgb = mix(diffuseColor.rgb, vPh.rgb * (.37 + .68 * vPh.w * dot(dLin(c.rgb / c.a), vec3(.2126, .7152, .0722))), vSol.w);');
  var ARBRE_FN = '{ vec4 n = mix(texture2D(uTexN, vU0), texture2D(uTexN, vU1), vF); vec3 q = n.rgb / max(n.a, .01) * 2. - 1.; normal = normalize(vR * q.x + vH * q.y + vA * q.z); }';
  /* en Europe, plus un arbre est loin, plus il prend la couleur et la lumière du sol où, au-delà, la forêt n’est que peinte : sa couleur vue de loin (iC : racine du rouge, du vert, du bleu, puis ce qui
     ramène l’essence à la clarté moyenne de sa planche), la pente du terrain pour normale, plus de lumière à lui. Sinon une forêt claire avancerait avec l’avion sur une forêt sombre, trois fois plus
     sombre par soleil bas. vSol : pente du terrain (x, z), part de sa normale, part du sol. Dans la zone (uChez), les cimes regardent seulement le ciel ; on passe de l’un à l’autre sur ses 2,5 derniers
     kilomètres */
  var ARBRE_VSE = ARBRE_VS + '\nattribute vec4 iC; flat varying vec4 vSol; flat varying vec4 vPh; flat varying float vJour; uniform vec4 uChez; uniform highp sampler2D uHaut; uniform vec4 uGrille; uniform float uMouille; float aPied;';
  var ARBRE_VNE = ARBRE_VN.replace('objectNormal = vec3(0., 1., 0.); }', [
    '{ vec2 s = b.xz + modelMatrix[3].xz, m = min(s - uChez.xy, uChez.zw - s), q = clamp((s - mZone.xy) / uGrille.z, vec2(0.), max(uGrille.xy - 1.001, 0.));',
    '    ivec2 j = ivec2(q); float h0 = texelFetch(uHaut, j, 0).r, h1 = texelFetch(uHaut, j + ivec2(1, 0), 0).r, h2 = texelFetch(uHaut, j + ivec2(0, 1), 0).r, h3 = texelFetch(uHaut, j + ivec2(1, 1), 0).r;',
    '    float l = 1. - smoothstep(0., 2500., min(m.x, m.y)); vJour = l * smoothstep(.35, .85, d / uArb);',
    '    vSol = vec4(vec2(h1 + h3 - h0 - h2, h2 + h3 - h0 - h1) * (.5 * vJour / max(uGrille.z, 1.)), mix(.55 * smoothstep(150., 800., d), 1., vJour), l * smoothstep(.20, .85, d / uArb));',
    '    vPh = vec4(iC.rgb * iC.rgb / 65025. * mix(vec3(1.), vec3(.66, .68, .72), uMouille), iC.w * .1926); aPied = vJour * max(aPos.y * g - b.y - 2., 0.); }',
    '  objectNormal = vec3(0., 1., 0.); }'
  ].join('\n'));
  var ARBRE_FSE = ARBRE_FS + ' flat varying vec4 vSol; flat varying vec4 vPh; flat varying float vJour;';
  var ARBRE_FNE = ARBRE_FN + ' diffuseColor.rgb *= 1. + vJour * (.56 * max(dot(normal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz), 0.) - .30); normal = normalize(mix(normal, (viewMatrix * vec4(-vSol.x, 1., -vSol.y, 0.)).xyz, vSol.z));';      // les flancs d’une cime restent plus sombres que son sommet

  /* le feuillage laisse passer de la lumière : l’ombre propre n’est jamais noire, et le contre-jour l’allume */
  var ARBRE_FE = '{ float cj = pow(max(dot(-vA, mat3(viewMatrix) * dSolDir), 0.), 2.); totalEmissiveRadiance += diffuseColor.rgb * (dCiel * .42 + dTerre * .25 + dSolC * (.10 + .30 * cj * (1. - arA * .3))) * (1. - .6 * dNuit); }';
  var ARBRE_FEE = ARBRE_FE.replace('(1. - .6 * dNuit)', '(1. - .6 * dNuit) * (1. - vJour)');

  function Arbres(A) {
    var THREE = A.THREE, M = A.monde, V = A.donnees.vegetation || { v: [], meta: { l: 0, h: 0 } }, vg = V.v, VL = V.meta.l, VH = V.meta.h, Z = A.zone, TC = 512, CAP = 3400;
    /* un carré se nomme par son rang depuis le coin de la zone ; en Europe il y en a de tous côtés */
    var RANG = A.europe ? 32768 : 512, DEC = A.europe ? 16384 : 0, NXC = Z.l / TC, NZC = Z.h / TC;
    function cleDe(bx, bz) { return (bz + DEC) * RANG + bx + DEC; }
    function deLaZone(bx, bz) { return bx >= 0 && bz >= 0 && bx < NXC && bz < NZC; }
    var tex = A.texArbre = planche(A), photo = A.photo = new Photo(A), routes = A.routes, bati = A.bati;
    var base = new THREE.BufferGeometry(); A.attributs(base, [['position', new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]), 3]]); base.setIndex([0, 1, 2, 0, 2, 3]);
    var uArb = { value: A.q.arbres }, uChez = { value: new THREE.Vector4() }, um = M.uniformes || {};
    var uniformes = { uArb: uArb, uTexC: { value: tex[0] }, uTexN: { value: tex[1] }, uDim: { value: new THREE.Vector2(VUES * A.q.atlas, ESSENCES * A.q.atlas) } };
    if (A.europe) { uniformes.uChez = uChez; uniformes.uHaut = um.uHaut || { value: null }; uniformes.uGrille = um.uGrille || { value: new THREE.Vector4() }; uniformes.uMouille = um.uPluie || { value: 0 }; }
    var mat = A.materiau(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { cle: A.europe ? 'arbre-eu' : 'arbre', fe: A.europe ? ARBRE_FEE : ARBRE_FE, vs: A.europe ? ARBRE_VSE : ARBRE_VS, vn: A.europe ? ARBRE_VNE : ARBRE_VN, vp: 'transformed = aPos;',
      fs: A.europe ? ARBRE_FSE : ARBRE_FS, fc: A.europe ? ARBRE_FCE : ARBRE_FC, fn: A.europe ? ARBRE_FNE : ARBRE_FN, u: uniformes, opt: A.europe ? { pied: 'aPied' } : undefined });
    var libres = [], actifs = {}, nb = 0, MQ = 128, masque = new Uint8Array(MQ * MQ), pasM = TC / MQ, api = { total: 0 };
    /* teinte moyenne de chaque essence sur la planche : l’écart avec la photo sert à colorer */
    var TEINTE = [[126, 126, 118], [122, 122, 122], [122, 120, 118], [124, 124, 114], [128, 127, 126], [120, 122, 120], [126, 126, 118], [118, 122, 126]];

    function morceau() {
      if (libres.length) return libres.pop();
      var a = new Uint16Array(CAP * 4), b = new Uint8Array(CAP * 4), c = A.europe ? new Uint8Array(CAP * 4) : null, l = [['iA', a, 4, 1], ['iB', b, 4, 1]], g = A.instances(base, c ? l.concat([['iC', c, 4, 1]]) : l, 0), m = new THREE.Mesh(g, mat);
      l.forEach(function (n) { g.attributes[n[0]].setUsage(THREE.DynamicDrawUsage); }); if (c) g.attributes.iC.setUsage(THREE.DynamicDrawUsage);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1); m.matrixAutoUpdate = false; m.name = 'arbres'; m.receiveShadow = true; m.visible = false; A.ajouter(m);
      return { m: m, a: a, b: b, c: c, n: 0, naiss: 0, x: 0, z: 0 };
    }
    var ox = 0, oz = 0, cour = null, bas = 0, haut = 0;
    /* une composante de la photo (sa part de la clarté, entre mini et maxi) nuance celle de l’arbre ; là où la photo montre une forêt (f), elle la remplace presque, et la clarté suit à demi : la forêt
       en volume et celle qui est peinte au sol se confondent, en Provence bleutée comme dans les Landes. moyen : la même part, pour cette essence, sur la planche (PARTS : rouge, vert, bleu, clarté) */
    var PARTS = [[.90, 1.14, .48, .20], [.91, 1.11, .60, .19], [.92, 1.11, .56, .16], [.93, 1.13, .46, .22], [.98, 1.05, .77, .26], [.84, 1.15, .61, .14], [.91, 1.12, .56, .27], [.79, 1.14, .80, .13]];
    /* en Europe, ce qui rend à une forêt la clarté qu’elle a vue du ciel, ses ombres comprises : 1,12, et davantage pour les pins et les sapins, dont le rouge et le bleu restent
       entre deux parts du vert (ni bleutés, ni bruns comme le sol) */
    var ECLATS = {}; ECLATS[PIN] = [1.24, 1, 1.08, .90, 1]; ECLATS[SAPIN] = [1.22, 1.24, 1.34, .80, .90];
    /* en Europe, ce qu’un arbre est de loin. En forêt (f), la couleur des bois d’alentour, telle que mTerre la peint dans monde.js ; dans un pré ou un jardin, la moyenne de sa planche à sa propre teinte */
    var MOYENNES = [[.049, .078, .017], [.041, .060, .0185], [.0285, .042, .0122], [.051, .0755, .0162], [.068, .0795, .0438], [.020, .035, .0112], [.0532, .0832, .024], [.0125, .024, .0114]];
    var CLARTES = MOYENNES.map(function (m) { return .2126 * m[0] + .7152 * m[1] + .0722 * m[2]; }), BOIS = [0, 0, 0], LINEAIRE = new Float32Array(128), VUS = new Int32Array(8), PART = new Float32Array(8), AUTOUR = [24, 8, -30, 52, -66, -22, 12, -84, 92, 40, -20, 118, -112, 60, 70, -96];
    for (var li = 0; li < 128; li++) LINEAIRE[li] = li < 6 ? li / 1653.8 : Math.pow((li / 128 + .055) / 1.055, 2.4);
    function clarte(c) { return .3 * ((c >> 11) + .5) / 32 + .6 * ((c >> 5 & 63) + .5) / 64 + .1 * ((c & 31) + .5) / 32; }
    /* cette couleur de la photo est-elle celle d’un bois ? sombre, et d’autant plus verte qu’elle l’est moins */
    function duBois(c) {
      var l = clarte(c), v = ((c >> 5 & 63) + .5) / (2 * (c >> 11) + 1);
      return lisse(.84, .96, v - 1.2 * Math.max(0, l - .30)) * (1 - lisse(.38, .48, l));
    }
    /* la couleur des bois à 140 m à la ronde (BOIS, linéaire), d’après huit points de la photo : ni les prés ni les toits n’y comptent, et les plus sombres comptent plus que ceux où la photo mêle au bois
       le chemin ou le pré voisin. Une lisière n’a donc pas la couleur du champ, ni un rang d’arbres celle d’une ombre de la photo. Rend la part de ces points qui sont du bois */
    function alentour(x, z, h1, h2) {
      var i, c, p, s = 0, t = 0, m = 1, a = .6 + .6 * h1, b = .6 + .6 * h2; BOIS[0] = BOIS[1] = BOIS[2] = 0;
      for (i = 0; i < 8; i++) {
        c = VUS[i] = M.couleurSol(x + AUTOUR[2 * i] * a, z + AUTOUR[2 * i + 1] * b); p = PART[i] = c < 0 ? 0 : duBois(c); s += p;
        if (p > .3) m = Math.min(m, clarte(c));
      }
      for (i = 0; i < 8; i++) if (PART[i]) {
        c = VUS[i]; p = PART[i] * (1 - lisse(.06, .18, clarte(c) - m)); t += p;
        BOIS[0] += p * LINEAIRE[(c >> 11) * 4 + 2]; BOIS[1] += p * LINEAIRE[(c >> 5 & 63) * 2 + 1]; BOIS[2] += p * LINEAIRE[(c & 31) * 4 + 2];
      }
      for (i = 0; i < 3 && t; i++) BOIS[i] /= t;
      return t ? s / 8 : 0;
    }
    /* co : la photo de la zone (−1, sans elle), qui passe peu à peu à celle de l’Europe (suit) */
    function lointain(n, sp, x, z, co, suit, h1, h2, foret) {
      var q = BOIS, f = M.couleurSol && suit && foret ? lisse(0, .4, alentour(x, z, h1, h2)) : 0, k = .84 + .32 * h1, y, i, t;
      if (co >= 0) {
        if (!f) suit = 0; q[0] = melange(LINEAIRE[(co >> 11) * 4 + 2], q[0], suit); q[1] = melange(LINEAIRE[(co >> 5 & 63) * 2 + 1], q[1], suit); q[2] = melange(LINEAIRE[(co & 31) * 4 + 2], q[2], suit);
        f = melange(duBois(co), f, suit);
      }
      f *= foret; for (i = 0; i < 3; i++) q[i] /= 1 + 1.15 * q[i];
      y = .30 * q[0] + .59 * q[1] + .11 * q[2];
      for (i = 0; i < 3; i++) { t = cour.b[n + i] / 128; cour.c[n + i] = Math.min(255, .5 + 255 * Math.sqrt(melange(1.5625 * t * t * MOYENNES[sp][i], k * 1.10 * Math.max(0, y + (q[i] - y) * 1.16), f))); }
      cour.c[n + 3] = 250 * CLARTES[SAPIN] / CLARTES[sp];
    }
    function suivre(x, mini, maxi, moyen, f) { return melange(.55 + .45 * borne(x, mini, maxi), .25 + .75 * borne(x / moyen, .5, 2), f); }
    function poser(x, z, t, sp, co, h1, h2, foret) {         // foret : 0, un arbre isolé, à 1, en plein bois
      if (cour.n >= CAP) return;
      var y = M.hauteur(x, z), n = cour.n++ * 4, T = TEINTE[sp], q = PARTS[sp], r = 1, v = 1, b = 1, l, f, k = .84 + .32 * h1, suit = ch.suit, eu = (suit || ch.bord) && M.couleurSol ? M.couleurSol(x, z, true) : -1;
      if (co >= 0) { r = (co >> 11) / 31; v = ((co >> 5) & 63) / 63; b = (co & 31) / 31; }
      if (eu >= 0) {                                   // la photo d’Europe ; dans la zone, vers le bord, on passe de l’une à l’autre
        if (ch.bord) suit = 1 - lisse(0, 2500, Math.min(x - Z.x0, Z.x0 + Z.l - x, z - Z.z0, Z.z0 + Z.h - z));
        f = co < 0 ? 1 : suit; r = melange(r, (eu >> 16) / 255, f); v = melange(v, (eu >> 8 & 255) / 255, f); b = melange(b, (eu & 255) / 255, f);
      }
      if (co >= 0 || eu >= 0) {                        // la photo donne la nuance du lieu (vert sombre, sec, bleuté)
        l = Math.max(.12, .3 * r + .6 * v + .1 * b); f = suit ? suit * lisse(.98, 1.06, v / Math.max(r, .01)) * (1 - lisse(.36, .46, l)) : 0;
        k *= melange(borne(.72 + l * .85, .78, 1.12), .87 * l / q[3], .6 * f); r = suivre(r / l, .8, 1.25, q[0], f); v = suivre(v / l, .85, 1.2, q[1], f); b = suivre(b / l, .6, 1.2, q[2], f);
      }
      if (suit) { q = ECLATS[sp] || [1.12]; k *= 1 + suit * (q[0] - 1); if (q[1]) { r = melange(r, borne(r, q[1] * v, q[2] * v), suit); b = melange(b, borne(b, q[3] * v, q[4] * v), suit); } k = Math.min(k, 300 / (Math.max(r, v, b) * T[1])); }
      if (A.europe) k /= 1.25;                         // l’octet ne va pas assez haut pour un sapin en plein soleil : le nuanceur d’Europe rend le reste
      cour.a[n] = (x - ox) * 64; cour.a[n + 1] = (z - oz) * 64; cour.a[n + 2] = Math.max(0, y * 8 - 1); cour.a[n + 3] = t * 256;
      cour.b[n] = borne(T[0] * r * k * (.96 + .1 * h2), 0, 255); cour.b[n + 1] = borne(T[1] * v * k, 0, 255); cour.b[n + 2] = borne(T[2] * b * k * (1.04 - .1 * h2), 0, 255); cour.b[n + 3] = sp * 16 + Math.floor(h2 * 15.9);
      if (cour.c && (suit || ch.bord)) lointain(n, sp, x, z, co, suit, h1, h2, foret);
      if (y < bas) bas = y; if (y + t > haut) haut = y + t;
    }
    function boucher(x, z, L, l, a) {                 // rectangle orienté interdit
      var ca = Math.cos(a), sa = Math.sin(a), ex = Math.abs(ca) * L + Math.abs(sa) * l, ez = Math.abs(sa) * L + Math.abs(ca) * l, i, j, u, w;
      for (j = Math.max(0, Math.floor((z - ez - oz) / pasM)); j <= Math.min(MQ - 1, Math.floor((z + ez - oz) / pasM)); j++) for (i = Math.max(0, Math.floor((x - ex - ox) / pasM)); i <= Math.min(MQ - 1, Math.floor((x + ex - ox) / pasM)); i++) {
        u = ox + (i + .5) * pasM - x; w = oz + (j + .5) * pasM - z;
        if (Math.abs(u * ca - w * sa) < L && Math.abs(u * sa + w * ca) < l) masque[j * MQ + i] = 1;
      }
    }
    function interdit(x, z) { var i = ((x - ox) / pasM) | 0, j = ((z - oz) / pasM) | 0; return i < 0 || j < 0 || i >= MQ || j >= MQ || masque[j * MQ + i]; }
    /* le semis d’un carré se fait en plusieurs images : préparation (masque, alignements), puis quelques rangées à la fois */
    var ch = { k: -1, cx: 0, cz: 0, j: 0, occ: 0, pres: false, h: null, suit: 0, bord: false };
    function commencer(cle, cx, cz) {
      var c = cour = morceau(), i, p;
      ch.k = cle; ch.cx = cx; ch.cz = cz; ch.j = 0; ch.h = suite((cx + 1000) * 7349 + (cz + 1000) * 9151);
      ox = Z.x0 + cx * TC; oz = Z.z0 + cz * TC; c.x = ox; c.z = oz; c.n = 0; c.naiss = 0; bas = 1e9; haut = -1e9;
      masque.fill(0); photo.oublier();
      var occ = 0, pres = false; ch.zone = deLaZone(cx, cz); ch.pistes = null;
      /* hors de la zone, les arbres suivent la photo du sol ; dans la zone, ils la suivent peu à peu sur ses 2,5 derniers kilomètres, là où son sol prend les couleurs d’Europe (bordure, dans monde.js) */
      ch.suit = A.europe && !ch.zone ? 1 : 0; ch.bord = A.europe && ch.zone && !!M.couleurSol && Math.min(cx, NXC - 1 - cx, cz, NZC - 1 - cz) * TC < 2500;
      if (bati) bati.parcourir(ox, oz, ox + TC, oz + TC, function (x, z, L, l, a) { occ++; boucher(x, z, L + 2.2, l + 2.2, a); });
      if (routes && A.eveil) routes.parcourir(ox, oz, ox + TC, oz + TC, function (s, a, b) {
        var xa = routes.xa[s], za = routes.za[s], xb = routes.xb[s], zb = routes.zb[s], L = Math.sqrt((xb - xa) * (xb - xa) + (zb - za) * (zb - za));
        boucher((xa + xb) / 2, (za + zb) / 2, L / 2 + 2, routes.larg[s] / 20 + 3, -Math.atan2(zb - za, xb - xa));
      });
      if (A.donnees.chaussees) A.donnees.chaussees(ox, oz, TC, boucher);      // les rues que le jeu de voitures dessine lui-même
      if (A.europe) ch.pistes = [];
      for (i = 0; i < A.pistes.length; i++) { p = A.pistes[i]; if (Math.max(ox - Math.max(p.a.x, p.b.x), Math.min(p.a.x, p.b.x) - ox - TC, oz - Math.max(p.a.z, p.b.z), Math.min(p.a.z, p.b.z) - oz - TC) < 450) { pres = true; if (ch.pistes) ch.pistes.push(p); } }
      /* palmiers d’alignement : les routes du bord de mer */
      if (routes && A.eveil) routes.parcourir(ox, oz, ox + TC, oz + TC, function (s, a, b) {
        if (Math.floor((Math.min(routes.xa[s], routes.xb[s]) - 12 - Z.x0) / 256) !== a && a !== Math.floor((ox - Z.x0) / 256) || routes.imp[s] > 4) return;
        var xa = routes.xa[s], za = routes.za[s], dx = routes.xb[s] - xa, dz = routes.zb[s] - za, L = Math.sqrt(dx * dx + dz * dz), t, w = routes.larg[s] / 20 + 4.2, sg, x, z, h1, d;
        dx /= L; dz /= L;
        for (t = Math.ceil((xa * dx + za * dz) / 13) * 13 - (xa * dx + za * dz); t < L; t += 13) {
          x = xa + dx * t; z = za + dz * t; d = M.distRivage(x, z);
          if (d > 125 || d < 9 || M.hauteur(x, z) > 14) continue;
          for (sg = -1; sg <= 1; sg += 2) {
            var X = x - dz * w * sg, Y = z + dx * w * sg;
            if (X < ox || Y < oz || X >= ox + TC || Y >= oz + TC || interdit(X, Y) || M.distRivage(X, Y) < 7 || A.piste(X, Y, 50, 120, ch.pistes)) continue;
            h1 = hache(X * 4, Y * 4); if (h1 < .16) continue;
            poser(X, Y, 8.5 + 4.5 * h1, PALMIER, -1, h1, hache(Y * 4, X * 4), 0); boucher(X, Y, 3, 3, 0);
          }
        }
      });
      ch.occ = occ; ch.pres = pres;
    }
    function rangees(nb) {
      var cx = ch.cx, cz = ch.cz, h = ch.h, occ = ch.occ, pres = ch.pres, i, j, k, q, cov, typ, x, z, y, n, co, r, v, b, l, ri, t, s, dens = A.q.densite, p, bord, gx, gz, fin = Math.min(TC / 32, ch.j + nb);
      for (j = ch.j; j < fin; j++) for (i = 0; i < TC / 32; i++) {
        gx = cx * 16 + i; gz = cz * 16 + j; if (gx < 0 || gz < 0 || gx >= VL || gz >= VH) continue;
        q = vg[gz * VL + gx]; cov = (q & 63) / 63; typ = q >> 6;
        n = cov > 0 ? Math.floor(cov * dens * (typ === 3 ? .55 : typ === 2 ? .7 : 1) + h()) : occ > 25 ? 5 : 2;
        if (cov > 0 && cov < .5 && occ > 25) n += 3;
        for (k = 0; k < n; k++) {
          /* semis en quinconce bousculé : régulier sans être aligné */
          if (typ === 2 && cov > 0) { x = (k % 4 + .5) * 8 + (h() - .5) * 1.5; z = (((k / 4) | 0) + .5) * 10 + (h() - .5) * 1.5; }
          else { x = ((k * .7548776662 + h() * .22 + gx * .37) % 1) * 32; z = ((k * .5698402910 + h() * .22 + gz * .61) % 1) * 32; }
          x += ox + i * 32; z += oz + j * 32; t = h(); s = h();
          if (interdit(x, z)) continue;
          ri = M.distRivage(x, z); if (ri < 6 || pres && A.piste(x, z, 55, 330, ch.pistes)) continue;
          co = photo.lire(x, z);
          if (co >= 0) {
            r = (co >> 11) / 31; v = ((co >> 5) & 63) / 63; b = (co & 31) / 31; l = .3 * r + .6 * v + .1 * b;
            if (cov === 0 ? !(v > r * 1.05 && v > b && l < .40) : cov < .55 ? !(l < .46 && v > r * .93) : l > .56) continue;
          } else if (cov === 0) continue;
          y = M.hauteur(x, z); if (y > 2100) continue;
          bord = lisse(1800, 300, ri) * lisse(260, 40, y);
          if (typ === 3 && cov > 0) { p = t < .8 ? CHENE : y > 900 ? SAPIN : PIN; b = p === CHENE ? 1.6 + 2.2 * s : 4 + 4 * s; }
          else if (typ === 2 && cov > 0) { p = OLIVIER; b = 4 + 2.4 * s; }
          else if (y > 950) { p = typ === 1 || t < .45 ? SAPIN : t < .7 ? PIN : FEUILLU; b = 9 + 9 * s; }
          else if (typ === 1 && cov > 0) { p = t < .16 + .30 * bord ? PIN_PARASOL : t < .86 ? PIN : CHENE; b = p === PIN_PARASOL ? 9 + 6 * s : p === PIN ? 8 + 7 * s : 5 + 4 * s; }
          else if (occ > 25) {                          // jardins et rues : mélange provençal
            p = t < .14 + .12 * bord ? PIN_PARASOL : t < .34 ? CHENE : t < .56 ? FEUILLU : t < .68 ? CYPRES : t < .74 + .20 * bord ? PALMIER : t < .90 ? OLIVIER : PIN;
            b = p === CYPRES ? 7 + 6 * s : p === PALMIER ? 6 + 6 * s : p === OLIVIER ? 4 + 2.5 * s : p === PIN_PARASOL ? 8 + 6 * s : 6 + 6 * s;
          } else { p = t < .52 ? CHENE : t < .80 ? FEUILLU : t < .93 ? PIN : t < .96 ? CYPRES : PIN_PARASOL; b = p === CHENE ? 6 + 4.5 * s : 8 + 6 * s; }
          poser(x, z, b, p, co, h(), h(), lisse(.05, .30, cov));
        }
      }
      ch.j = fin; return fin < TC / 32 ? null : finir();
    }
    /* hors de la zone : les bois de la carte, tirés arbre par arbre (la lisière n’est jamais une marche d’escalier), des essences
       selon le climat et l’altitude, la nuance de la photo du sol ; ailleurs un arbre isolé de loin en loin, des jardins entre les maisons */
    function essence(c, h, t, u, typ) {                 // c : climat 0…1 ; h : altitude, en part de la limite des arbres ; t, u : hasard ; typ : 0 feuillus, 1 conifères (la carte), autre : on ne sait pas
      var con = typ === 1 ? .90 : typ === 0 ? .10 : Math.max(lisse(.50, 1, c) * .75, lisse(.40, .80, h) * .88, .12);
      if (typ < 0 && c < .30) return t < .42 ? OLIVIER : t < .52 ? CYPRES : t < .70 ? PIN_PARASOL : t < .84 ? PIN : CHENE;
      if (t < con) return u < Math.max(lisse(.22, .62, c), lisse(.4, .8, h) * .85) ? SAPIN : c < .35 && t < con * .4 ? PIN_PARASOL : PIN;
      if (u < lisse(.45, .12, c)) return t < con + .10 ? PIN_PARASOL : t < con + .20 ? PIN : t < con + .26 ? CYPRES : t < con + .34 ? OLIVIER : t < con + .5 ? FEUILLU : CHENE;
      return (t - con) / (1 - con) < .30 ? CHENE : FEUILLU;
    }
    var HAUTEURS = [[8, 6], [10, 9], [7, 7], [9, 9], [4, 2.5], [7, 6], [6, 6], [11, 12]];           // par essence : au moins, et jusqu’à tant de plus
    /* ni sur une rue, ni sur une route de campagne : le sol n’en peint pas dans les pentes, la forêt n’y est pas ouverte */
    function surRoute(x, z, ville) {
      return A.quartiers && A.quartiers.rue && A.quartiers.rue(x, z) < 1.5 && (ville || Math.abs(M.hauteur(x + 8, z) - M.hauteur(x - 8, z)) + Math.abs(M.hauteur(x, z + 8) - M.hauteur(x, z - 8)) < 4.5);
    }
    function rangeesEurope(nb) {
      var h = ch.h, i, j, k, x, z, y, q, cov, typ, ri, cl, lim, t, u, s, p, b, dens = A.q.densite, jardin = ch.occ > 25, fin = Math.min(TC / 32, ch.j + nb), T = A.terrains;
      for (j = ch.j; j < fin; j++) for (i = 0; i < TC / 32; i++) for (k = 0; k < dens; k++) {
        x = ox + (i + (k * .7548776662 + h() * .22 + i * .37) % 1) * 32; z = oz + (j + (k * .5698402910 + h() * .22 + j * .61) % 1) * 32; t = h(); u = h(); s = h();
        q = M.vegetation(x + (h() - .5) * 72, z + (h() - .5) * 72); cov = (q & 63) / 63; typ = q >> 6; b = h();
        if (b > cov * (typ === 3 ? .55 : typ === 2 ? .7 : 1) && b < 1 - (jardin ? .16 : hache(Math.floor((x + A.origine.x) / 384), Math.floor((z + A.origine.z) / 384)) > .62 ? .012 : .0015) || interdit(x, z)) continue;
        ri = M.distRivage(x, z); if (ri < 6 || (T && T.emprise ? T.emprise(x, z, 9, true) : ch.pres && A.piste(x, z, 45, 330, ch.pistes)) || surRoute(x, z, jardin)) continue;
        y = M.hauteur(x, z); cl = M.climat ? M.climat(x, z) : .5; lim = 2250 - 1500 * Math.max(0, cl - y / 2600); if (y > lim - 260 * u) continue;
        if (typ === 3 && cov > .1) { p = t < .55 + .3 * (1 - cl) ? CHENE : essence(cl, y / lim, t, u); b = 1.8 + 2.6 * s; }                  // landes, maquis
        else if (typ === 2 && cov > .1) { p = cl < .33 ? OLIVIER : FEUILLU; b = 3.4 + 2.4 * s; }                                     // vergers
        else { p = jardin && cl < .15 && t > .93 ? PALMIER : essence(cl, y / lim, t, u, cov > .1 ? typ : -1); b = (HAUTEURS[p][0] + HAUTEURS[p][1] * s) * (jardin ? .72 : 1) * (1 - .35 * lisse(.72, 1, y / lim)); }
        poser(x, z, b, p, -1, h(), h(), lisse(.05, .30, cov));
      }
      ch.j = fin; return fin < TC / 32 ? null : finir();
    }
    function finir() {
      var c = cour, g = c.m.geometry; g.instanceCount = c.n; ch.k = -1; g.attributes.iA.needsUpdate = g.attributes.iB.needsUpdate = true;
      A.envoi(g.attributes.iA, Math.max(4, c.n * 4)); A.envoi(g.attributes.iB, Math.max(4, c.n * 4)); if (c.c) A.envoi(g.attributes.iC, Math.max(4, c.n * 4));
      if (c.n) { g.boundingSphere.center.set(TC / 2, (bas + haut) / 2, TC / 2); g.boundingSphere.radius = Math.sqrt(TC * TC / 2 + (haut - bas) * (haut - bas) / 4) + 12; }
      c.m.matrix.makeTranslation(ox, 0, oz); c.m.matrixWorldNeedsUpdate = true;
      return c;
    }
    api.semis = 0;
    /* tout ce qu’il faut savoir pour semer un carré est-il là ? la photo dans la zone ; ailleurs le sol, les maisons, les voies des aéroports */
    function pret(bx, bz) {
      var x = Z.x0 + bx * TC, z = Z.z0 + bz * TC;
      if (deLaZone(bx, bz)) return photo.pret(x + TC / 2, z + TC / 2);
      return (!M.solPret || M.solPret(x + TC / 2, z + TC / 2)) && (!bati || !bati.pret || bati.pret(x, z, x + TC, z + TC)) && (!A.terrains || !A.terrains.pret || A.terrains.pret(x, z, x + TC, z + TC));
    }
    api.maj = function (dt, camera, tout) {
      var cam = A.cam, R = uArb.value, sol = M.hauteur(cam.x, cam.z), hs = Math.max(0, cam.y - sol), k, c, cx, cz, d, dx, dz, meilleur, md, bx, bz, tot = 0, n, tours = 0;
      var r2 = Math.sqrt(Math.max(0, R * R - Math.pow(Math.max(0, hs - 400), 2)));          // en altitude, le disque utile se resserre
      for (k in actifs) {
        c = actifs[k]; dx = Math.max(c.x - cam.x, 0, cam.x - c.x - TC); dz = Math.max(c.z - cam.z, 0, cam.z - c.z - TC); d = Math.sqrt(dx * dx + dz * dz);
        if (d > R + 420) { c.m.visible = false; libres.push(c); delete actifs[k]; nb--; continue; }
        if (c.naiss < 1) { c.naiss = Math.min(1, c.naiss + (tout ? 1 : dt * .8)); c.m.matrix.elements[5] = Math.max(.002, c.naiss * (2 - c.naiss)); c.m.matrixWorldNeedsUpdate = true; }
        c.m.visible = c.n > 0 && d < r2 + 10; if (c.m.visible) tot += c.n;
      }
      api.total = tot; uChez.value.set(Z.x0, Z.z0, Z.x0 + Z.l, Z.z0 + Z.h);
      if (r2 <= 0) return;
      cx = Math.floor((cam.x - Z.x0) / TC); cz = Math.floor((cam.z - Z.z0) / TC); n = Math.ceil(R / TC) + 1;
      var bx0 = cx - n, bx1 = cx + n, bz0 = cz - n, bz1 = cz + n; if (!A.europe) { bx0 = Math.max(0, bx0); bz0 = Math.max(0, bz0); bx1 = Math.min(NXC - 1, bx1); bz1 = Math.min(NZC - 1, bz1); }
      do {
        if (ch.k < 0) {
          meilleur = null; md = r2 + 160;
          for (bz = bz0; bz <= bz1; bz++) for (bx = bx0; bx <= bx1; bx++) {
            k = cleDe(bx, bz); if (actifs[k]) continue;
            dx = Math.max(Z.x0 + bx * TC - cam.x, 0, cam.x - Z.x0 - bx * TC - TC); dz = Math.max(Z.z0 + bz * TC - cam.z, 0, cam.z - Z.z0 - bz * TC - TC); d = Math.sqrt(dx * dx + dz * dz);
            if (d < md && pret(bx, bz)) { md = d; meilleur = k; }
          }
          if (meilleur === null) break;
          commencer(meilleur, meilleur % RANG - DEC, ((meilleur / RANG) | 0) - DEC); if (!(tout || A.rapide)) break;
        }
        k = ch.k; c = (A.europe && !ch.zone ? rangeesEurope : rangees)(tout || A.rapide ? 99 : A.presse ? 16 : 3);
        if (c) { actifs[k] = c; nb++; api.semis++; if (tout || A.rapide) { c.naiss = 1; c.m.visible = c.n > 0; } }
      } while ((tout || A.rapide) && ++tours < 200);
    };
    /* ce qui pousse dans ce rectangle se sème à nouveau : le plan d’un aéroport vient d’y changer */
    api.refaire = function (xa, za, xb, zb) { for (var k in actifs) { var c = actifs[k]; if (c.x < xb && c.x + TC > xa && c.z < zb && c.z + TC > za) { c.m.visible = false; libres.push(c); delete actifs[k]; nb--; } } };
    var resA = { type: 'arbre', haut: 0 };
    api.obstacle = function (x, y, z, r) {
      var c = actifs[cleDe(Math.floor((x - Z.x0) / TC), Math.floor((z - Z.z0) / TC))], i, a, lx, lz, dx, dz, t, y0, sp, rc;
      if (!c) return null;
      a = c.a; lx = (x - c.x) * 64; lz = (z - c.z) * 64; rc = (r + 6) * 64;
      for (i = 0; i < c.n * 4; i += 4) {
        dx = a[i] - lx; if (dx > rc || dx < -rc) continue; dz = a[i + 1] - lz; if (dz > rc || dz < -rc) continue;
        t = a[i + 3] / 256; if (t < 5) continue; y0 = a[i + 2] / 8; if (y - r > y0 + t * .94 || y + r < y0) continue;
        sp = c.b[i + 3] >> 4; rc = r + t * (sp === CYPRES ? .07 : sp === PALMIER ? .10 : sp === SAPIN ? .12 : .26); if (sp <= PIN && y + r < y0 + t * .5) rc = r + .4;
        if ((dx * dx + dz * dz) / 4096 < rc * rc) { resA.haut = y0 + t; return resA; }
        rc = (r + 6) * 64;
      }
      return null;
    };
    api.octets = function () { return (nb + libres.length) * CAP * (A.europe ? 16 : 12); };
    api.detruire = function () { var k; for (k in actifs) actifs[k].m.geometry.dispose(); libres.forEach(function (c) { c.m.geometry.dispose(); }); base.dispose(); photo.detruire(); };
    api.morceaux = function (xa, za, xb, zb, f) { var k, c; for (k in actifs) { c = actifs[k]; if (c.n && c.x < xb && c.x + TC > xa && c.z < zb && c.z + TC > za) f(c.m.geometry, c.x, c.z); } };
    api.uArb = uArb; api.tex = tex;
    /* les photos de la zone dont les carrés d’ici ont besoin : on les demande, et on les attend */
    api.attendre = function () {
      var R = uArb.value + TC, x, z; if (A.eveil) for (x = -R; x <= R; x += TC) for (z = -R; z <= R; z += TC) photo.pret(A.cam.x + x, A.cam.z + z);
      return Promise.all(photo.attente);
    };
    api.deplacer = function (dx, dz) {
      function recule(c) { c.x -= dx; c.z -= dz; c.m.matrix.elements[12] -= dx; c.m.matrix.elements[14] -= dz; c.m.matrixWorldNeedsUpdate = true; }
      for (var k in actifs) recule(actifs[k]);
      if (ch.k >= 0) { ox -= dx; oz -= dz; cour.x = ox; cour.z = oz; }                    // le carré en train d’être semé
    };
    return api;
  }

  /* sol lu par la carte graphique : altitude exacte (mêmes triangles que le terrain) et part de soleil laissée par le relief
     et les nuages ; sert à draper cercles, taches et ombres. Sans les textures du monde : tout est à plat. */
  var ALT_SOL = ['uniform highp sampler2D uHaut; uniform vec4 uGrille;',
    'float altSol(vec2 q, float defaut) { vec2 g = clamp((q - mZone.xy) / uGrille.z, vec2(0.), uGrille.xy - .001), f = fract(g); ivec2 i = ivec2(g); float a = texelFetch(uHaut, i, 0).r, b = texelFetch(uHaut, i + ivec2(1, 0), 0).r, c = texelFetch(uHaut, i + ivec2(0, 1), 0).r, e = texelFetch(uHaut, i + ivec2(1, 1), 0).r;',
    '  float h = f.x > f.y ? a + (b - a) * f.x + (e - b) * f.y : a + (e - c) * f.x + (c - a) * f.y; return max(h, 0.); }'].join('\n');
  function solGL(A) {
    if (A.glSol) return A.glSol;
    var um = A.monde.uniformes || {}, g = A.monde.glsl, src, u = {}, k;
    if (um.uHaut && um.uGrille && um.mZone) {
      src = (g && g.ombre ? g.ombreUniformes : 'uniform vec4 mZone;') + '\n' + ALT_SOL + '\n' +
        (g && g.ombre ? g.ombre + '\nfloat soleilRestant(vec3 p) { return mOmbreRelief(p) * mOmbreNuages(p); }' : 'float soleilRestant(vec3 p) { return 1.; }');
      for (k in um) if (src.indexOf(k) >= 0) u[k] = um[k];
      A.drape = true;
    } else src = 'float altSol(vec2 q, float defaut) { return defaut; } float soleilRestant(vec3 p) { return 1.; }';
    return (A.glSol = { src: src, u: u });
  }

  /* altSol seule, pour les sommets d’un matériau que le monde habille (mZone y est déjà déclarée, avec les ombres) */
  function altSolGL(A) {
    var um = A.monde.uniformes || {}, g = A.monde.glsl; solGL(A);
    if (!A.drape) return { src: 'float altSol(vec2 q, float defaut) { return defaut; }', u: {} };
    return { src: (g && g.ombre && A.monde.habiller ? '' : 'uniform vec4 mZone;\n') + ALT_SOL, u: { uHaut: um.uHaut, uGrille: um.uGrille, mZone: um.mZone } };
  }

  /* ================================================================== ombres portées sur le sol
     Vue d’en haut d’un carré de 1,4 km autour de l’avion : chaque bâtiment, chaque arbre et chaque avion garé y dessine son
     ombre (mélange « maximum » : deux ombres superposées ne s’additionnent pas). L’image n’est refaite que si l’avion a
     avancé ou si le soleil a tourné ; un maillage calé sur les mailles du terrain la pose ensuite sur le sol, en un appel. */
  function Ombres(A, d) {
    var THREE = A.THREE, M = A.monde, api = {}, sg = solGL(A);
    if (!A.q.ombres || !A.drape) { api.maj = function () { }; api.detruire = function () { }; return api; }
    var COTE = A.q.ombres, RES = A.q.ombresRes, NM = COTE / 32, uC = { value: new THREE.Vector4(0, 0, COTE / 2, 0) };
    var cible = new THREE.WebGLRenderTarget(RES, RES, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, stencilBuffer: false });
    cible.texture.anisotropy = 4; A.garder(cible);
    var sc = new THREE.Scene(), cam = new THREE.Camera(); sc.matrixWorldAutoUpdate = true;
    var VERS = 'uniform vec4 uC; void surCarte(vec2 q) { gl_Position = vec4((q - uC.xy) / uC.z, 0., 1.); } vec2 fuite() { return -dSolDir.xz / max(dSolDir.y, .14); }\n';
    function mat(vs, fs, u) {
      var uu = { uC: uC }, k; for (k in A.u) uu[k] = A.u[k]; for (k in u) uu[k] = u[k];
      return A.garder(new THREE.ShaderMaterial({ uniforms: uu, vertexShader: GL_COMMUN + '\nuniform vec3 dSolDir;\n' + VERS + vs, fragmentShader: fs, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
    }
    /* un bâtiment : l’hexagone balayé par son empreinte jusqu’à l’ombre de son toit, et un halo sombre au pied des murs */
    var gB = new THREE.BufferGeometry(); A.attributs(gB, [['aK', new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 1]]); gB.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 6, 7, 8, 6, 8, 9]);
    var mB = mat(['attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute float aK; varying vec4 vK;',
      'void main() { float style = floor(iC.x / 16.), L = iB.x, l = iB.y, H = iB.w * .5, a = iB.z * 3.14159265 / 256.; if (style > 4.5) { gl_Position = vec4(3., 3., 0., 1.); return; } if (mod(floor(iC.x / 4.), 4.) > .5) H += min(l * .1, 2.);',
      '  vec2 ex = vec2(cos(a), -sin(a)), ez = vec2(sin(a), cos(a)), s = fuite() * H, sl = vec2(dot(s, ex), dot(s, ez)), g = vec2(sl.x < 0. ? -1. : 1., sl.y < 0. ? -1. : 1.), h = vec2(L, l) * .5, q;',
      '  if (aK < .5) q = -g * h; else if (aK < 1.5) q = vec2(g.x, -g.y) * h; else if (aK < 2.5) q = vec2(g.x, -g.y) * h + sl; else if (aK < 3.5) q = g * h + sl; else if (aK < 4.5) q = vec2(-g.x, g.y) * h + sl; else if (aK < 5.5) q = vec2(-g.x, g.y) * h;',
      '  else q = vec2(aK < 6.5 || aK > 8.5 ? -1. : 1., aK < 7.5 ? -1. : 1.) * (h + 4.); vK = vec4(q, h); if (aK < 5.5) vK.zw = vec2(-1.); surCarte(modelMatrix[3].xz + iA.xy * .125 + ex * q.x + ez * q.y); }'].join('\n'),
      'varying vec4 vK; void main() { float v = .96; if (vK.z > 0.) { vec2 e = max(abs(vK.xy) - vK.zw, 0.); float D = length(e); v = .55 * max(0., 1. - D / 4.); v *= v * 1.6; } gl_FragColor = vec4(v, 0., 0., 1.); }', {});
    /* un arbre : l’ombre de sa couronne, celle de son tronc, et le sombre qu’il garde à son pied */
    var mA = mat(['attribute vec4 iA; attribute vec4 iB; varying vec4 vK; flat varying vec4 vE;',
      'const vec3 F[8] = vec3[8](vec3(.42, .84, .10), vec3(.27, .62, .34), vec3(.42, .55, .42), vec3(.36, .58, .40), vec3(.40, .55, .40), vec3(.095, .52, .47), vec3(.24, .90, .10), vec3(.17, .50, .46));',
      /* en Europe, bien des arbres sont seuls sur un champ clair : l’ombre rapetisse avec l’arbre qui s’efface au loin (ARBRE_VN) */
      A.europe ? 'uniform float uArb; float taille(float T) { vec3 b = vec3(modelMatrix[3].x + iA.x / 64., iA.z * .125, modelMatrix[3].z + iA.y / 64.); return T * (1. - smoothstep(.78, 1., distance(dCam, b) / (uArb * (.60 + .40 * fract(iA.x * .0137 + iA.y * .0071)) * (.45 + .55 * smoothstep(2., 9., T))))); }' : 'float taille(float T) { return T; }',
      'void main() { float T = taille(iA.w / 256.); vec3 f = F[int(floor(iB.w / 16.) + .5)]; vec2 s = fuite() * T; float lg = max(length(s), .01); vec2 u = s / lg, v = vec2(-u.y, u.x); float w = f.x * T;',
      '  vec2 q = vec2(mix(-w, lg * (f.y + f.z) + w, position.y + .5), position.x * 2. * w); vK = vec4(q, lg, w); vE = vec4(f.y * lg, f.z * lg * .8 + w, T, f.x); surCarte(modelMatrix[3].xz + iA.xy / 64. + u * q.x + v * q.y); }'].join('\n'),
      ['varying vec4 vK; flat varying vec4 vE; void main() { float r = length(vec2((vK.x - vE.x) / vE.y, vK.y / vK.w)), v = .85 * smoothstep(1., .72, r); if (vK.x > 0. && vK.x < vE.x) v = max(v, .8 * (1. - smoothstep(.02 * vE.z, .05 * vE.z, abs(vK.y))));',
        '  v = max(v, .5 * smoothstep(1., .2, length(vK.xy) / vK.w)); gl_FragColor = vec4(v, 0., 0., 1.); }'].join('\n'), A.europe && A.arbres ? { uArb: A.arbres.uArb } : {});
    /* maquettes : leurs propres triangles, couchés au sol dans le sens du soleil */
    var mI = mat('attribute vec4 iP; attribute vec4 iE; void main() { vec3 q = position * iE.x; float c = cos(iP.w), s = sin(iP.w); surCarte(modelMatrix[3].xz + iP.xz + vec2(q.x * c - q.z * s, q.x * s + q.z * c) + fuite() * q.y); }', 'void main() { gl_FragColor = vec4(.96, 0., 0., 1.); }', {});
    var mS = mat(sg.src + '\nvoid main() { vec2 q = position.xz + modelMatrix[3].xz; surCarte(q + fuite() * max(position.y - altSol(q, position.y), 0.)); }', 'void main() { gl_FragColor = vec4(.96, 0., 0., 1.); }', sg.u);
    var pool = [], np = 0, nDessin = 0;
    function poser(g, m, x, z) { var o = pool[np]; if (!o) { o = pool[np] = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; sc.add(o); } o.geometry = g; o.material = m; o.matrix.elements[12] = x; o.matrix.elements[14] = z; o.matrixWorldNeedsUpdate = true; o.visible = true; np++; return o; }
    var gB2 = new Map();                                                    // géométries dérivées des carrés de bâtiments (mêmes instances)

    /* maillage posé sur le terrain */
    var pos = new Float32Array((NM + 1) * (NM + 1) * 3), ix = new Uint16Array(NM * NM * 6), i, j, k = 0, a, b;
    for (j = 0; j <= NM; j++) for (i = 0; i <= NM; i++) { pos[k++] = i * 32 - COTE / 2; pos[k++] = 0; pos[k++] = j * 32 - COTE / 2; }
    for (j = 0, k = 0; j < NM; j++) for (i = 0; i < NM; i++) { a = j * (NM + 1) + i; b = a + NM + 1; ix[k++] = a; ix[k++] = b; ix[k++] = b + 1; ix[k++] = a; ix[k++] = b + 1; ix[k++] = a + 1; }
    var gM = new THREE.BufferGeometry(); A.attributs(gM, [['position', pos, 3]]); gM.setIndex(new THREE.BufferAttribute(ix, 1));
    var uD = { uC: uC, uCarteO: { value: cible.texture }, uPart: { value: .7 } }, kk; for (kk in sg.u) uD[kk] = sg.u[kk];
    var drap = new THREE.Mesh(gM, A.nuanceur({ u: uD, vs: ['uniform vec4 uC; varying vec2 vU; varying float vA;', sg.src,
      'void main() { vec3 p = vec3(position.x + uC.x, 0., position.z + uC.y); p.y = altSol(p.xz, 0.); vec2 q = position.xz / uC.z; vU = q * .5 + .5; vA = soleilRestant(p) * mTraverse(p - dCam, dCam.y).g; vec4 m = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; vec4 c = projectionMatrix * vec4(m.xyz * .9982, 1.); gl_Position.z = c.z / c.w * gl_Position.w; }'].join('\n'),
      fs: ['varying vec2 vU; varying float vA; uniform sampler2D uCarteO; uniform float uPart; uniform vec4 uC;', 'void main() { vec2 q = abs(vU * 2. - 1.); float a = texture2D(uCarteO, vU).r * uPart * uC.w * vA * smoothstep(1., .84, max(q.x, q.y)); if (a < .01) discard;',
        '  gl_FragColor = vec4(vec3(.012, .016, .030) * a, a); }'].join('\n') }));
    drap.frustumCulled = false; drap.renderOrder = -10; drap.name = 'ombres'; drap.visible = false; A.ajouter(drap);

    var faitX = 1e9, faitZ = 1e9, lx = 9, lz = 9, ly = 9, attente = 0, semis = -1, nouveau = 0, vieux = { value: 0 };
    void vieux;
    function dessiner(x, z) {
      np = 0; nDessin++; uC.value.x = x; uC.value.y = z; var R = COTE / 2 + 60, o, k;
      if (A.bati) A.bati.carres(x - R, z - R, x + R, z + R, function (g, gx, gz, nb) {
        var h = gB2.get(g), kk; if (!h) { h = new THREE.InstancedBufferGeometry(); for (kk in gB.attributes) h.setAttribute(kk, gB.attributes[kk]); h.setIndex(gB.index); ['iA', 'iB', 'iC'].forEach(function (n) { h.setAttribute(n, g.attributes[n]); }); gB2.set(g, h); }
        h.instanceCount = nb; h.vu = nDessin; poser(h, mB, gx, gz);
      });
      if (A.europe) gB2.forEach(function (h, g) { if (nDessin - h.vu < 12) return; for (var kk in h.attributes) h.deleteAttribute(kk); h.setIndex(null); h.dispose(); gB2.delete(g); });      // ses sommets et ses instances sont à d’autres
      if (A.arbres) A.arbres.morceaux(x - R, z - R, x + R, z + R, function (g, gx, gz) { poser(g, mA, gx, gz); });
      if (A.aero && A.eveil) A.aero.ombres(x, z, R, function (g, inst) { poser(g, inst ? mI : mS, 0, 0); });
      if (A.terrains) A.terrains.ombres(x, z, R, function (g, inst, gx, gz) { poser(g, inst ? mI : mS, gx, gz); });
      if (A.quartiers && A.quartiers.ombres) A.quartiers.ombres(x, z, R, function (g, inst, gx, gz) { poser(g, inst ? mI : mS, gx, gz); });
      for (k = np; k < pool.length; k++) pool[k].visible = false;
      photographier(A, sc, cam, [cible], rien);
    }
    function rien() { }
    api.maj = function (dt, camera, tout) {
      var c = A.cam, e = camera.matrixWorld.elements, L = A.u.dSolDir.value, h = c.y - M.hauteur(c.x, c.z), fx = -e[8], fz = -e[10], n = Math.sqrt(fx * fx + fz * fz) || 1, x, z, bouge, S = A.u.dSolC.value, C = A.u.dCiel.value, sol, ciel;
      sol = (.21 * S.r + .72 * S.g + .07 * S.b) * Math.max(L.y, 0); ciel = .21 * C.r + .72 * C.g + .07 * C.b; uD.uPart.value = .92 * sol / (sol + ciel + 1e-4) * lisse(.05, .16, L.y);
      uC.value.w = lisse(1500, 1000, h); drap.visible = uC.value.w > .01 && uD.uPart.value > .04; if (!drap.visible) return;
      x = Math.round((c.x + fx / n * COTE * .30 - A.zone.x0) / 32) * 32 + A.zone.x0; z = Math.round((c.z + fz / n * COTE * .30 - A.zone.z0) / 32) * 32 + A.zone.z0;
      attente -= dt; var pose = (A.arbres ? A.arbres.semis : 0) + (A.quartiers && A.quartiers.semis || 0); if (pose !== semis) { nouveau = 1; semis = pose; }
      bouge = Math.abs(x - faitX) + Math.abs(z - faitZ) > 110; if (Math.abs(L.x - lx) + Math.abs(L.z - lz) + Math.abs(L.y - ly) > .012) nouveau = 1;
      if (tout || bouge && attente < .35 || nouveau && (attente <= 0 || A.rapide)) { faitX = x; faitZ = z; lx = L.x; ly = L.y; lz = L.z; nouveau = 0; attente = .5; dessiner(x, z); }
    };
    api.octets = function () { return RES * RES * 1.33; };
    api.deplacer = function (dx, dz) { faitX -= dx; faitZ -= dz; uC.value.x -= dx; uC.value.y -= dz; };
    api.detruire = function () { gB.dispose(); gM.dispose(); gB2.forEach(function (g) { g.dispose(); }); gB2.clear(); };
    return api;
  }

  /* ================================================================== petit modeleur : volumes simples, couleurs par sommet */
  function Maq() { this.p = []; this.n = []; this.c = []; this.ix = []; this.k = 0; this.m = null; }
  /* place les volumes suivants : translation, cap (degrés), échelle */
  Maq.prototype.poser = function (x, y, z, cap, e) { var a = (cap || 0) * RAD; this.m = { x: x, y: y, z: z, c: Math.cos(a), s: Math.sin(a), e: e || 1 }; return this; };
  Maq.prototype.pt = function (x, y, z, nx, ny, nz, c, l) {
    var m = this.m, X = x, Z = z, NX = nx, NZ = nz;
    if (m) { X = (x * m.c - z * m.s) * m.e + m.x; Z = (x * m.s + z * m.c) * m.e + m.z; y = y * m.e + m.y; NX = nx * m.c - nz * m.s; NZ = nx * m.s + nz * m.c; }
    this.p.push(X, y, Z); this.n.push(NX, ny, NZ); this.c.push(c[0], c[1], c[2], l || 0); return this.k++;
  };
  function coul(h) {          // '#rrggbb' ou tableau → linéaire
    if (typeof h !== 'string') return h;
    var v = parseInt(h.length === 4 ? h[1] + h[1] + h[2] + h[2] + h[3] + h[3] : h.slice(1), 16), f = function (x) { x /= 255; return x < .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); };
    return [f(v >> 16 & 255), f(v >> 8 & 255), f(v & 255)];
  }
  Maq.prototype.face = function (a, b, c, d, col, l) {     // quadrilatère (ou triangle si d est nul), normale calculée
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, q = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1, i;
    col = coul(col); nx /= q; ny /= q; nz /= q; i = this.pt(a[0], a[1], a[2], nx, ny, nz, col, l); this.pt(b[0], b[1], b[2], nx, ny, nz, col, l); this.pt(c[0], c[1], c[2], nx, ny, nz, col, l);
    this.ix.push(i, i + 1, i + 2);
    if (d) { this.pt(d[0], d[1], d[2], nx, ny, nz, col, l); this.ix.push(i, i + 2, i + 3); }
    return this;
  };
  Maq.prototype.boite = function (x, y, z, L, H, l, col, lum, dessus) {   // centre au sol (x, y, z), L selon x, l selon z
    var a = x - L / 2, b = x + L / 2, c = z - l / 2, d = z + l / 2, t = y + H;
    this.face([a, y, d], [b, y, d], [b, t, d], [a, t, d], col, lum); this.face([b, y, c], [a, y, c], [a, t, c], [b, t, c], col, lum);
    this.face([b, y, d], [b, y, c], [b, t, c], [b, t, d], col, lum); this.face([a, y, c], [a, y, d], [a, t, d], [a, t, c], col, lum);
    return this.face([a, t, d], [b, t, d], [b, t, c], [a, t, c], dessus || col, dessus ? 0 : lum);
  };
  /* volume de révolution autour d’un axe : anneaux [[position, rayon, couleur?, lumière?]…] ; axe 'y' ou 'z' ; ex, ey aplatissent */
  Maq.prototype.tour = function (x, y, z, anneaux, n, axe, col, ex, ey, plein) {
    var i, j, a, r0, r1, pente, ca, sa, k, c, base = []; col = coul(col); ex = ex || 1; ey = ey || 1;
    for (j = 0; j < anneaux.length; j++) {
      r0 = anneaux[Math.max(0, j - 1)]; r1 = anneaux[Math.min(anneaux.length - 1, j + 1)]; pente = (r0[1] - r1[1]) / (Math.abs(r1[0] - r0[0]) || 1e-3) * (r1[0] > r0[0] ? 1 : -1);
      base.push(this.k); c = anneaux[j][2] ? coul(anneaux[j][2]) : col;
      for (i = 0; i <= n; i++) {
        a = i / n * Math.PI * 2; ca = Math.cos(a); sa = Math.sin(a); k = 1 / Math.sqrt(1 + pente * pente);
        var R = anneaux[j][1], q = anneaux[j][0], dy = anneaux[j][4] || 0;
        if (axe === 'y') this.pt(x + ca * R * ex, y + q, z + sa * R * ey, ca * k, pente * k, sa * k, c, anneaux[j][3]);
        else this.pt(x + ca * R * ex, y + sa * R * ey + dy, z + q, ca * k, sa * k, pente * k, c, anneaux[j][3]);
      }
      if (j) for (i = 0; i < n; i++) { a = base[j - 1] + i; c = base[j] + i; if ((axe === 'y') === (anneaux[j][0] > anneaux[j - 1][0])) this.ix.push(a, c, c + 1, a, c + 1, a + 1); else this.ix.push(a, c + 1, c, a, a + 1, c + 1); }
    }
    return this;
  };
  Maq.prototype.geometrie = function (A) {
    var g = new A.THREE.BufferGeometry();
    A.attributs(g, [['position', new Float32Array(this.p), 3], ['normal', new Float32Array(this.n), 3], ['aCo', new Float32Array(this.c), 4]]);
    g.setIndex(this.ix); g.computeBoundingSphere();
    return g;
  };
  /* matériau commun à toutes les maquettes : couleur par sommet, lumière propre la nuit (aCo.a) ; en instances : iP (x, y, z, cap), iE (échelle, teinte RVB) */
  function matMaq(A, enInstances, u, plus) {
    var THREE = A.THREE, k = enInstances ? 'maq-i' : 'maq';
    plus = plus || {};
    return A.materiau(new THREE.MeshLambertMaterial({ side: plus.double ? THREE.DoubleSide : THREE.FrontSide }), {
      cle: k + (plus.cle || '') + (plus.double ? 'd' : ''), u: u,
      vs: 'attribute vec4 aCo; varying vec4 vCo;' + (enInstances ? 'attribute vec4 iP; attribute vec4 iE; vec3 mPos;' : '') + (plus.vs || ''),
      vn: (enInstances ? ['{ float ca = cos(iP.w), sa = sin(iP.w); vec3 q = position * iE.x, n = normal; vCo = vec4(aCo.a < -.5 ? iE.yzw : aCo.rgb, max(aCo.a, 0.));', plus.vm || '',
        '  mPos = iP.xyz + vec3(q.x * ca - q.z * sa, q.y, q.x * sa + q.z * ca); objectNormal = vec3(n.x * ca - n.z * sa, n.y, n.x * sa + n.z * ca); }'].join('\n') : 'vCo = aCo;'),
      vp: enInstances ? 'transformed = mPos;' : '',
      fs: 'varying vec4 vCo;' + (plus.fs || ''), fc: 'diffuseColor.rgb = vCo.rgb;' + (plus.fc || ''), fe: 'totalEmissiveRadiance += (dot(vCo.rgb, vec3(.33)) < .09 ? vec3(1., .72, .40) : vCo.rgb) * vCo.a * dNuit;'     // une vitre sombre s’éclaire de l’intérieur
    });
  }

  /* ---------- avions garés : formes simples et originales, nez vers −z ; la couleur de dérive vient de l’instance (aCo.a = −1) */
  function maqLigne(A) {
    var m = new Maq(), bl = '#eef0f2', gr = '#9aa3ab', L = 18;
    m.tour(0, 3.6, 0, [[-L, .15, bl, 0, -.5], [-L + 1.1, .95, '#c9ced4', 0, -.3], [-L + 3.2, 1.7, bl, 0, -.05], [-L + 5.2, 1.98], [6, 1.98], [12, 1.45, bl, 0, .45], [17.5, .4, gr, 0, 1.1]], 10, 'z', bl);
    [-1, 1].forEach(function (s) {
      function v(x, y, z) { return [x * s, y, z]; }
      function q(a, b, c, d, co) { if (s > 0) m.face(a, b, c, d, co); else m.face(d, c, b, a, co); }
      q(v(1.7, 3.0, -4), v(1.7, 2.9, 2.6), v(17.2, 4.5, 5.6), v(17.2, 4.5, 4.1), gr); q(v(17.2, 4.45, 4.1), v(17.2, 4.45, 5.6), v(1.7, 2.5, 2.6), v(1.7, 2.6, -4), gr);
      q(v(17.2, 4.5, 4.1), v(17.2, 4.5, 5.6), v(17.7, 6.4, 6.3), v(17.7, 6.4, 5.6), bl); q(v(17.7, 6.4, 5.6), v(17.7, 6.4, 6.3), v(17.25, 4.5, 5.6), v(17.25, 4.5, 4.1), bl);
      q(v(.6, 4.9, 13), v(.6, 4.8, 16.6), v(6.2, 5.3, 17.8), v(6.2, 5.3, 16.6), gr); q(v(6.2, 5.25, 16.6), v(6.2, 5.25, 17.8), v(.6, 4.6, 16.6), v(.6, 4.7, 13), gr);
      m.tour(5.8 * s, 2.0, -3.4, [[-2.2, .85, '#5b636b'], [-1.6, 1.08], [1.2, .98], [2.6, .5, '#5b636b']], 8, 'z', bl);
      m.boite(5.8 * s, 2.7, -2.2, .35, .9, 3.4, gr);
      m.boite(3.2 * s, 0, 1.6, .7, 2.2, 1.2, '#22252a');
    });
    m.boite(0, 0, -13, .5, 2.1, .9, '#22252a');
    var der = [1, 1, 1];
    [[.16, 0], [-.16, 1]].forEach(function (e) {
      var x = e[0], a = [x, 5.2, 10.8], b = [x, 5.0, 16.9], c = [x * .3, 11.2, 18.6], d = [x * .3, 11.2, 16.6], i = m.k;
      if (e[1]) m.face(a, d, c, b, der); else m.face(a, b, c, d, der);
      for (; i < m.k; i++) m.c[i * 4 + 3] = -1;
    });
    [-1, 1].forEach(function (s) { var x = 2.0 * s; if (s > 0) m.face([x, 3.9, 9], [x, 3.9, -13], [x * .985, 4.25, -13], [x * .985, 4.25, 9], '#39424c', .30); else m.face([x, 3.9, -13], [x, 3.9, 9], [x * .985, 4.25, 9], [x * .985, 4.25, -13], '#39424c', .30); });
    m.face([-1.05, 4.35, -16.0], [1.05, 4.35, -16.0], [.95, 5.05, -14.6], [-.95, 5.05, -14.6], '#1c2430');
    return m.geometrie(A);
  }
  function maqLeger(A) {
    var m = new Maq(), bl = '#f2f2ee';
    m.tour(0, 1.35, 0, [[-3.7, .12, '#444a50'], [-3.5, .42], [-2.3, .60], [.8, .62], [4.4, .14, bl, 0, .35]], 8, 'z', bl);
    m.boite(0, 1.75, -.9, 1.05, .55, 1.9, '#27333f');
    [-1, 1].forEach(function (s) { if (s > 0) { m.face([0, 2.4, -.2], [5.3, 2.5, -.1], [5.3, 2.5, -1.3], [0, 2.4, -1.7], bl); m.face([0, 2.28, -1.7], [5.3, 2.42, -1.3], [5.3, 2.42, -.1], [0, 2.28, -.2], '#c8ccd0'); m.face([.1, 1.8, 4.6], [1.7, 1.8, 4.5], [1.7, 1.8, 3.9], [.1, 1.8, 3.6], bl); }
      else { m.face([0, 2.4, -1.7], [-5.3, 2.5, -1.3], [-5.3, 2.5, -.1], [0, 2.4, -.2], bl); m.face([0, 2.28, -.2], [-5.3, 2.42, -.1], [-5.3, 2.42, -1.3], [0, 2.28, -1.7], '#c8ccd0'); m.face([-.1, 1.8, 3.6], [-1.7, 1.8, 3.9], [-1.7, 1.8, 4.5], [-.1, 1.8, 4.6], bl); }
      m.boite(1.2 * s, 0, -.6, .16, .5, .45, '#22252a'); m.boite(.9 * s, .4, -.6, .7, .12, .16, '#c8ccd0'); });
    m.boite(0, 0, -2.8, .16, .9, .4, '#22252a');
    var i = m.k; m.face([.05, 1.7, 3.3], [.05, 1.7, 4.7], [.03, 3.1, 5.0], [.03, 3.1, 4.3], [1, 1, 1]); m.face([-.05, 1.7, 4.7], [-.05, 1.7, 3.3], [-.03, 3.1, 4.3], [-.03, 3.1, 5.0], [1, 1, 1]);
    m.face([.62, 1.25, 1], [.62, 1.25, -2.6], [.62, 1.5, -2.6], [.62, 1.5, 1], [1, 1, 1]); m.face([-.62, 1.25, -2.6], [-.62, 1.25, 1], [-.62, 1.5, 1], [-.62, 1.5, -2.6], [1, 1, 1]);
    for (; i < m.k; i++) m.c[i * 4 + 3] = -1;
    return m.geometrie(A);
  }
  /* garés à l’endroit même où la photo aérienne en montre : [x, z, cap, échelle, forme (0 ligne, 1 léger)] */
  var GARES = [708, -387, 80, 1, 0, 715, -342, 80, 1, 0, 722, -300, 80, 1, 0, 730, -261, 80, 1, 0, 739, -222, 80, 1, 0, 760, -403, 262, 1, 0, 773, -359, 262, 1, 0, 784, -315, 262, 1, 0, 792, -270, 262, 1, 0,
    711, -535, 356, 1, 0, 780, -550, 352, 1, 0, 1013, -438, 318, 1, 0, 920, -337, 140, .62, 0, 582, -303, 258, 1, 0, 589, -244, 258, 1, 0, 527, -393, 218, 1, 0, 625, -105, 255, 1, 0, 645, -62, 262, 1, 0, 970, -191, 130, .5, 0,
    1355, -832, 272, 1.75, 0, 1527, -875, 271, .9, 0, 1317, -778, 311, 1, 0, 1284, -742, 311, 1, 0, 1225, -668, 311, 1, 0, 1181, -642, 316, .95, 0, 1106, -624, 350, 1, 0, 995, -582, 356, 1.2, 0, 1121, -527, 68, .95, 0, 1396, -668, 290, .6, 0, 1336, -596, 290, .6, 0, 1236, -485, 130, .6, 0, 1170, -418, 110, .65, 0,
    -19223, 13455, 5, .62, 0, -19212, 13521, 5, .55, 0, -19181, 13516, 5, .55, 0, -19165, 13579, 0, .45, 0, -19199, 13391, 0, .42, 0, -19317, 12886, 270, .5, 0, -19314, 12948, 90, .42, 0, -19306, 12993, 90, .42, 0, -19303, 13018, 90, .42, 0, -19249, 12994, 0, .42, 0,
    -19040, 13609, 43, 1, 1, -19027, 13598, 43, 1, 1, -19005, 13573, 43, 1, 1, -18996, 13562, 43, 1, 1, -18985, 13550, 43, 1, 1, -18971, 13536, 43, 1, 1, -18961, 13524, 43, 1, 1, -18950, 13512, 43, 1, 1, -18938, 13499, 43, 1, 1, -18927, 13487, 43, 1, 1,
    -18881, 13436, 43, 1, 1, -18859, 13412, 43, 1, 1, -18848, 13400, 43, 1, 1, -18838, 13389, 43, 1, 1, -18803, 13351, 43, 1, 1, -18781, 13328, 43, 1, 1, -18757, 13303, 43, 1, 1, -18886, 13353, 133, 1, 1, -18876, 13372, 133, 1, 1, -18860, 13330, 133, 1, 1, -18845, 13325, 133, 1, 1, -18830, 13312, 133, 1, 1, -18965, 13440, 133, 1, 1, -18955, 13430, 133, 1, 1, -18943, 13418, 133, 1, 1,
    -27905, -11905, 160, 1, 1, -27890, -11910, 165, 1, 1, -27874, -11914, 158, 1, 1];
  var DERIVES = ['#1f7a8c', '#d1495b', '#edae49', '#2e4057', '#3a7d44', '#7b4b94', '#e4572e', '#1657c9', '#0f9d8a', '#b23a48'];

  /* ---------- pistes en dur : bitume et marquages calculés en mètres, nets à toute distance */
  var PISTE_VS = 'attribute vec2 aST; attribute vec4 aDim; attribute vec4 aNum; attribute vec2 aDir; varying vec2 vST; varying vec3 vCamS; flat varying vec4 vDim; flat varying vec4 vNum;';
  var PISTE_FS = [
    'varying vec2 vST; varying vec3 vCamS; flat varying vec4 vDim; flat varying vec4 vNum; uniform sampler2D uChif; uniform float uMouille; uniform vec4 uPhare; uniform vec3 uPhareDir; float pEcl;',
    'float glyphe(float q, vec2 p, vec2 t, vec2 dx, vec2 dy) {',                       // caractère q dans la boîte p ∈ [0, t]
    '  vec2 u = p / t; if (u.x < 0. || u.y < 0. || u.x > 1. || u.y > 1.) return 0.;',
    '  return textureGrad(uChif, vec2((q + .12 + u.x * .76) / 12., .06 + u.y * .88), dx / t * vec2(.76 / 12., .88), dy / t * vec2(.76 / 12., .88)).r; }'
  ].join('\n');
  var PISTE_BITUME = [
    'float mouil = uMouille, flaque = 0.; { float L = vDim.x, W = vDim.y, s = vST.x, t = vST.y; vec2 f = fwidth(vST); float cote = step(L * .5, s), s1 = mix(s, L - s, cote), t1 = mix(t, -t, cote), av = mix(vDim.z, vDim.w, cote), at = abs(t);',
    '  vec2 dx = dFdx(vec2(t1, s1)), dy = dFdy(vec2(t1, s1)); float fs = f.x, ft = f.y, fm = max(fs, ft);',
    /* bitume : bandes de pose de teintes différentes, joints, reprises, fissures colmatées ; de tout près, le gravillon */
    '  float voie = floor(t / 7.5 + .5); vec3 c = vec3(.168, .164, .158) * (.90 + .20 * dH(vec2(voie, 3.) + vDim.xy)); float b1 = dBruit(vec2(s / 210., t / 9.)), b2 = dBruit(vec2(s / 31., t / 2.4)), b3 = dBruit(vec2(s / 5.5, t / 3.1) + 11.);',
    '  c *= .80 + .24 * b1 + .16 * b2 + .10 * b3; c *= 1. - .26 * creneau(t / 7.5 + .5, .016, ft / 7.5) - .10 * creneau(s / 60., .006, fs / 60.);',
    '  float n60 = floor(s / 60.), q0 = dH(vec2(n60, voie)); if (q0 > .80) { vec2 r = vec2(mod(s, 60.) - 14. - 20. * dH(vec2(voie, n60)), mod(t + 3.75, 7.5) - 3.75); float k = bande(r.x, 0., 7. + 9. * q0, fs) * bande(r.y, -3.4, 3.4, ft); c *= 1. - .30 * k * (.75 + .5 * b3); }',
    '  float pres = 1. - smoothstep(.02, .16, fm); if (pres > 0.) {',
    '    float fi = abs(dBruit(vec2(s / 13., t / 4.2) + 31.) - .5), fj = abs(dBruit(vec2(s / 3.6, t / 9.) + 71.) - .5); c = mix(c, vec3(.045, .043, .042), pres * .75 * max(smoothstep(.0042 + fm * .06, .0012, fi), .6 * smoothstep(.0050 + fm * .06, .0015, fj)) * smoothstep(.35, .6, b2));',
    '    float g1 = dBruit(vST * 13.), g2 = dBruit(vST * 4.1 + 5.); c *= 1. + pres * (.42 * (g1 - .5) + .30 * (g2 - .5));',
    '    float tp = 1. - smoothstep(.004, .022, fm); if (tp > 0.) { vec2 pg = mat2(.8, .6, -.6, .8) * vST; float gr = dBruit(pg * 41.), gs = dBruit(pg * 97. + 3.), gt = dBruit(vST * 23. + 9.); c *= 1. + tp * (.60 * (gs - .5) + .85 * smoothstep(.68, .90, gr) - .55 * smoothstep(.34, .12, gt)); } }'
  ].join('\n');
  var PISTE_FC = [PISTE_BITUME,
    '  float cible = L >= 2400. ? 400. : L >= 1200. ? 300. : L >= 800. ? 250. : 150.;',
    /* gomme : des milliers de touchers superposés, chacun une trace fine et longue */
    '  float go = exp(-pow((s1 - cible * .95) / (cible * .62), 2.)) + .35 * exp(-pow((s1 - cible * 1.8) / (cible * 1.1), 2.));',
    '  float fil = .5 * dBruit(vec2(t * 5.3, s / 85.)) + .5 * dBruit(vec2(t * 12.7 + 9., s / 47.)), raie = mix(.55 + .45 * dBruit(vec2(t * 3.1, s / 190.)), .20 + 1.15 * fil, 1. - smoothstep(.04, .5, ft)); go *= (exp(-pow((at - W * .075) / (W * .05), 2.)) + .55 * exp(-pow(at / (W * .13), 2.))) * raie * step(0., s1);',
    '  float p = 0.;',
    /* bords, seuil, axe */
    '  p = max(p, bande(at, W * .5 - (W > 30. ? 1.5 : .9), W * .5 - .6, ft) * step(0., s1));',
    '  float nb = W < 20. ? 2. : W < 25. ? 3. : W < 31. ? 4. : 6.;',
    '  p = max(p, bande(s1, 6., 36., fs) * creneau((at - 1.8) / 3.6, .5, ft / 3.6) * step(1.2, at) * step(at, 1.8 + 3.6 * nb - 1.2));',
    '  p = max(p, bande(s1, -1.2, .6, fs) * step(at, W * .5 - .6) * step(.5, av));',
    '  float lettre = mix(vNum.y, vNum.w, cote), code = mix(vNum.x, vNum.z, cote), hN = W > 30. ? 15. : 9., wN = hN * .36, y0 = 48.;',
    '  if (s1 > 40. && s1 < 100. && at < 9.) { float dz = floor(code / 10.), un = mod(code, 10.);',
    '    if (lettre > .5) { p = max(p, glyphe(9. + lettre, vec2(t1 + wN * .5, s1 - y0), vec2(wN, hN * .8), dx, dy)); }',
    '    float yn = lettre > .5 ? y0 + hN * .8 + 6. : y0;',
    '    p = max(p, glyphe(dz, vec2(t1 + wN + wN * .18, s1 - yn), vec2(wN, hN), dx, dy)); p = max(p, glyphe(un, vec2(t1 - wN * .18, s1 - yn), vec2(wN, hN), dx, dy)); }',
    '  float fin = lettre > .5 ? y0 + hN * 1.8 + 18. : y0 + hN + 12.; p = max(p, creneau((s - L * .5 + 15.) / 50., .6, fs / 50.) * bande(t, -.45, .45, ft) * step(fin, s1));',
    /* points cibles et zone de toucher */
    '  float lc = L >= 1200. ? 50. : L >= 800. ? 40. : 26., wc = W > 30. ? 7. : 3.4, ic = W > 30. ? 9. : 2.6;',
    '  p = max(p, bande(s1, cible, cible + lc, fs) * bande(at, ic, ic + wc, ft));',
    '  if (W > 30.) for (int i = 1; i < 7; i ++) { float d = float(i) * 150.; if (d > L * .5 - 120. || abs(d - cible) < 55. || L < 2400. && i > 3) continue;',
    '    float n = L < 2400. ? (i == 1 ? 2. : 1.) : i < 3 ? 3. : i < 6 ? 2. : 1.; p = max(p, bande(s1, d, d + 22.5, fs) * creneau((at - 9.) / 3.3, .545, ft / 3.3) * step(8.4, at) * step(at, 9. + 3.3 * n - .7)); }',
    /* avant le seuil décalé : flèches */
    '  if (s1 < 0. && av > 40.) { float q = mod(-s1, 45.); p = max(p, bande(t, -.45, .45, ft) * bande(q, 10., 40., fs)); p = max(p, bande(q - 8. - at * 1.5, -1., 1., fs) * step(at, 4.)); p = max(p, bande(at, W * .5 - 1.5, W * .5 - .6, ft)); }',
    /* peinture : usée par les pneus, écaillée de près, salie de gomme */
    '  float use = .78 + .22 * dBruit(vec2(s / 2.6, t * 1.7)), ec = mix(1., smoothstep(.16, .42, dBruit(vST * 6.3) * .6 + dBruit(vST * 19.) * .4 + .12), pres * .85); c = mix(c, vec3(.70, .69, .66), p * use * ec * (1. - .50 * clamp(go, 0., 1.)));',
    '  c = mix(c, vec3(.026, .025, .027), clamp(go * .92, 0., .88) * (1. - .35 * p));',
    /* accotement stabilisé, plus sombre et plus rêche ; puis l’herbe rase et la terre du bord de piste */
    '  float acc = W > 30. ? 7.5 : 1.8, bor = at - W * .5, ond = dBruit(vec2(s / 6., .5)) * 1.5 + dBruit(vec2(s / 1.3, t)) * .6; c = mix(c, vec3(.118, .115, .109) * (.72 + .38 * b2 + .22 * b3), smoothstep(-.15, .15, bor));',
    '  c = mix(c, vec3(.66, .52, .10), W > 30. ? bande(mod(s + bor * 1. + 8., 30.), 0., .9, fs) * bande(bor, .5, 6.6, ft) * .55 * use : 0.);',
    '  float he = smoothstep(acc - .5, acc + .7, bor + ond - 1.); vec3 vh = mix(vec3(.105, .120, .048), vec3(.225, .195, .110), clamp(b2 * .8 + b3 * .5 - .25, 0., 1.)) * (.62 + .75 * mix(.5, dBruit(vST * 2.9), 1. - smoothstep(.1, 1., fm))); c = mix(c, vh, he);',
    '  if (mouil > .004) { flaque = smoothstep(.50, .70, dBruit(vST / vec2(13., 4.1)) * .62 + dBruit(vST / vec2(3.1, 1.4) + 3.) * .38) * (1. - he); c *= mix(1., mix(.62, .42, flaque), mouil); }',
    '  mouil *= 1. - he; float bout = min(s + vDim.z, L + vDim.w - s); diffuseColor.rgb = c;',
    '  diffuseColor.a = (1. - smoothstep(acc + 1.4, acc + 4.3, bor + ond * .9)) * smoothstep(-6., -4., bout);',
    /* de nuit : flaques claires au pied des feux de bord et d’axe */
    '  float m = mod(s + 30., 60.) - 30., e = at - W * .5; pEcl = exp(-(m * m) / 60. - e * e / 34.) * .9 + .16 * exp(-pow(mod(s + 7.5, 15.) - 7.5, 2.) / 7. - t * t / 6.) * step(2000., L); }'
  ].join('\n');
  /* lumière que la piste renvoie : phares de l’avion, ciel dans les flaques, traînées des feux dans l’asphalte mouillé (un peu aussi à sec) */
  var PISTE_FE = [
    '{ vec3 vd = normalize(vBrumeRel); vec3 refl = vec3(0.); float dfe = max(dNuit, .0);',
    '  if (mouil > .004) { float fr = .022 + .978 * pow(1. - clamp(-vd.y, 0., 1.), 5.); refl += mCielDe(normalize(vec3(vd.x, abs(vd.y) + .02, vd.z))) * fr * mouil * mix(.45, .95, flaque); }',
    '  if (uPhare.w > 0.) { vec3 q = vBrumeRel - uPhare.xyz; float l = length(q), c = dot(q / l, uPhareDir), k = uPhare.w * smoothstep(.955, .995, c) / (1. + l * l * .0011); refl += diffuseColor.rgb * RECIPROCAL_PI * vec3(1., .95, .85) * k * max(-q.y / l, 0.) * (1. - .5 * mouil) + vec3(1., .95, .85) * k * .10 * mouil * pow(max(dot(reflect(vd, vec3(0., 1., 0.)), -q / l), 0.), 40.); }',
    '  if (dNuit > .03 && vCamS.z > .3) { float L = vDim.x, W = vDim.y; vec2 F = vST - vCamS.xy; float D = max(length(F), .5); vec2 u = F / D; float lm = .45 * D / vCamS.z, sg = mix(.55, 1.45, mouil);',
    '    for (int i = -1; i <= 1; i ++) { if (i == 0 && L < 1000.) continue; float tk = float(i) * (W * .5 + 1.2), pas = i == 0 ? 30. : 60., of = i == 0 ? 15. : 30., sens = u.x < 0. ? -1. : 1., k0 = (vST.x - of) / pas; k0 = sens > 0. ? ceil(k0) : floor(k0);',
    '      for (int j = 0; j < 3; j ++) { float sk = (k0 + sens * float(j)) * pas + of; if (sk < 0. || sk > L) continue; vec2 Q = vec2(sk, tk) - vST; float l = dot(Q, u); if (l < .02) continue;',
    '        float lat = Q.x * u.y - Q.y * u.x, w = .22 + .022 * l + D * .0014, a = log(l / lm) / sg; refl += vec3(1., .88, .66) * dNuit * exp(-lat * lat / (w * w)) * exp(-a * a) * mix(.05, 1.0, mouil) * (i == 0 ? .6 : 1.) * (.7 + .6 * flaque) / (1. + D * .0016); } } }',
    '  totalEmissiveRadiance += refl; }'
  ].join('\n');

  /* piste en herbe : bandes de tonte, passage des roues, bords fondus dans la prairie */
  var HERBE_FC = [
    '{ float L = vDim.x, W = vDim.y, s = vST.x, t = vST.y, at = abs(t); vec2 f = fwidth(vST);',
    '  float to = creneau(t / 6. + .25, .5, f.y / 6.), n1 = dBruit(vST / vec2(26., 9.)), n2 = dBruit(vST / vec2(5., 2.3) + 7.), n3 = dBruit(vST * 2.7);',
    '  vec3 c = mix(vec3(.150, .190, .062), vec3(.205, .240, .085), to); c *= .72 + .45 * n1 + .20 * n2; c *= 1. + .3 * (n3 - .5) * (1. - smoothstep(.05, .5, max(f.x, f.y)));',
    '  float roue = exp(-pow((at - 1.9) / 1.1, 2.)) * smoothstep(-10., 60., s) * smoothstep(L + 10., L - 60., s); c = mix(c, vec3(.27, .20, .125) * (.8 + .4 * n2), roue * (.30 + .5 * n1));',
    '  float bout = min(s + 25., L + 25. - s); diffuseColor.rgb = c; pEcl = 0.;',
    '  diffuseColor.a = (1. - smoothstep(W * .5 - 1., W * .5 + 7., at + 5. * (n1 - .5) + 2. * (n2 - .5))) * smoothstep(0., 22., bout + 10. * (n2 - .5)); }'
  ].join('\n');

  /* chiffres de piste, tracés à la main (aucune police) : 0-9, L, R ; et C, W si l’on demande quatorze cases */
  function textureChiffres(A, cases) {
    var c = document.createElement('canvas'), x, i, E = 30; cases = cases || 12;
    c.width = cases * 128; c.height = 256; x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, cases * 128, 256); x.strokeStyle = '#fff'; x.lineWidth = E; x.lineJoin = 'miter'; x.lineCap = 'butt';
    /* boîte utile de chaque case : x 15…113, y 15…241 */
    function t(k, f) { x.save(); x.translate(k * 128, 0); x.beginPath(); f(); x.stroke(); x.restore(); }
    var g = 30, d = 98, h = 30, b = 226, m = 124;
    function ovale() { x.moveTo(g, 78); x.quadraticCurveTo(g, h, 64, h); x.quadraticCurveTo(d, h, d, 78); x.lineTo(d, 178); x.quadraticCurveTo(d, b, 64, b); x.quadraticCurveTo(g, b, g, 178); x.closePath(); }
    t(0, ovale);
    t(1, function () { x.moveTo(72, 241); x.lineTo(72, 36); x.lineTo(34, 66); });
    t(2, function () { x.moveTo(g, 88); x.quadraticCurveTo(g, h, 64, h); x.quadraticCurveTo(d, h, d, 80); x.quadraticCurveTo(d, 110, 76, 140); x.lineTo(34, 204); x.lineTo(34, b); x.lineTo(113, b); });
    t(3, function () { x.moveTo(g, 78); x.quadraticCurveTo(g, h, 64, h); x.quadraticCurveTo(d, h, d, 76); x.quadraticCurveTo(d, m, 56, m); x.moveTo(56, m); x.quadraticCurveTo(d, m, d, 176); x.quadraticCurveTo(d, b, 64, b); x.quadraticCurveTo(g, b, g, 176); });
    t(4, function () { x.moveTo(84, 241); x.lineTo(84, 30); x.lineTo(28, 172); x.lineTo(114, 172); });
    t(5, function () { x.moveTo(110, h); x.lineTo(38, h); x.lineTo(34, 122); x.quadraticCurveTo(50, 104, 68, 104); x.quadraticCurveTo(d, 104, d, 164); x.quadraticCurveTo(d, b, 62, b); x.quadraticCurveTo(g, b, 28, 184); });
    t(6, function () { x.moveTo(d, 74); x.quadraticCurveTo(d, h, 64, h); x.quadraticCurveTo(g, h, g, 90); x.lineTo(g, 172); x.quadraticCurveTo(g, b, 64, b); x.quadraticCurveTo(d, b, d, 170); x.quadraticCurveTo(d, 116, 64, 116); x.quadraticCurveTo(g, 116, g, 160); });
    t(7, function () { x.moveTo(15, h); x.lineTo(d, h); x.quadraticCurveTo(66, 130, 56, 241); });
    t(8, function () { x.moveTo(64, h); x.quadraticCurveTo(d, h, d, 74); x.quadraticCurveTo(d, 122, 64, 122); x.quadraticCurveTo(g, 122, g, 74); x.quadraticCurveTo(g, h, 64, h); x.moveTo(64, 122); x.quadraticCurveTo(d + 2, 122, d + 2, 174); x.quadraticCurveTo(d + 2, b, 64, b); x.quadraticCurveTo(g - 2, b, g - 2, 174); x.quadraticCurveTo(g - 2, 122, 64, 122); });
    t(9, function () { x.moveTo(g, 182); x.quadraticCurveTo(g, b, 64, b); x.quadraticCurveTo(d, b, d, 166); x.lineTo(d, 84); x.quadraticCurveTo(d, h, 64, h); x.quadraticCurveTo(g, h, g, 86); x.quadraticCurveTo(g, 140, 64, 140); x.quadraticCurveTo(d, 140, d, 96); });
    t(10, function () { x.moveTo(34, 15); x.lineTo(34, b); x.lineTo(113, b); });
    t(11, function () { x.moveTo(32, 241); x.lineTo(32, h); x.lineTo(64, h); x.quadraticCurveTo(d, h, d, 82); x.quadraticCurveTo(d, 134, 64, 134); x.lineTo(32, 134); x.moveTo(62, 134); x.lineTo(100, 241); });
    if (cases > 12) {
      t(12, function () { x.moveTo(d, 80); x.quadraticCurveTo(d, h, 64, h); x.quadraticCurveTo(g, h, g, 82); x.lineTo(g, 174); x.quadraticCurveTo(g, b, 64, b); x.quadraticCurveTo(d, b, d, 176); });
      x.lineWidth = 21; t(13, function () { x.moveTo(24, 15); x.lineTo(42, 226); x.lineTo(64, 90); x.lineTo(86, 226); x.lineTo(104, 15); }); x.lineWidth = E;
    }
    /* du blanc sur du noir, dont le nuanceur ne lit que le rouge : un octet par point ; et la toile se rend dès que la carte graphique a sa copie */
    var T = new A.THREE.CanvasTexture(c); T.format = A.THREE.RedFormat; T.generateMipmaps = true; T.minFilter = A.THREE.LinearMipmapLinearFilter; T.anisotropy = 8; T.colorSpace = A.THREE.NoColorSpace;
    T.onUpdate = function () { T.onUpdate = null; c.width = c.height = 1; }; return A.garder(T);
  }

  var AVANT = (GG.sim.monde || {}).avant || {};                 // seuils décalés des pistes de la zone : mètres de chaussée avant chaque seuil
  /* tour de contrôle : fût évasé, vigie vitrée, toit plat, antennes ; dessinée dans la maquette m */
  function tourDeControle(m, x, y, z, H, cap) {
    m.poser(x, y, z, cap);
    m.boite(0, 0, 9, 22, 6.5, 14, '#d9d4c8', 0, '#a8a59c'); m.boite(0, 2.6, 16.05, 20, 1.6, .1, '#27323c', .5);
    m.tour(0, 0, 0, [[0, 3.6], [H * .3, 3.0], [H * .72, 2.9], [H * .80, 4.6], [H * .84, 5.4]], 12, 'y', '#e6e2d8');
    m.tour(0, 0, 0, [[H * .84, 5.4, '#b7b9ba'], [H * .87, 5.6, '#b7b9ba'], [H * .87, 4.9, '#1d2c38', .07], [H * .97, 5.7, '#2b4252', .05], [H * .97, 6.3, '#e6e2d8'], [H, 6.3, '#e6e2d8'], [H, .3, '#c9c9c4']], 12, 'y', '#e6e2d8');
    m.boite(1.5, H, 0, .18, 6, .18, '#d8d8d8'); m.boite(-1.4, H, 1, .14, 4.2, .14, '#d8d8d8'); m.tour(-.2, H, -1.6, [[0, .9], [1.2, .9], [1.7, .2]], 8, 'y', '#f4f4f4');
  }
  /* manche à air : mât fixe, manche orienté et tendu par le vent (dans le nuanceur) ; une instance par manche, iP : x, y, z, hauteur du mât ; uV : direction du vent et sa force */
  function mancheAAir(A) {
    var THREE = A.THREE, mm = new Maq(), i2; mm.boite(0, 0, 0, .16, 1, .16, '#e8e8e8');
    for (i2 = 0; i2 < 5; i2++) mm.tour(0, 0, 0, [[i2 / 5, .5 - i2 * .055], [(i2 + 1) / 5, .5 - (i2 + 1) * .055]], 8, 'z', i2 % 2 ? '#f4f4f4' : '#e4401f');
    for (i2 = 0; i2 < mm.k; i2++) mm.c[i2 * 4 + 3] = i2 < 20 ? 0 : .35;
    var gm = mm.geometrie(A), uV = { value: new THREE.Vector3(1, 0, .5) };
    var am = new Float32Array(mm.k); for (i2 = 20; i2 < mm.k; i2++) am[i2] = 1; gm.setAttribute('aMan', new THREE.BufferAttribute(am, 1));
    var matM = A.materiau(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { cle: 'manche', u: { uV: uV }, vs: 'attribute vec4 aCo; attribute float aMan; attribute vec4 iP; varying vec4 vCo; uniform vec3 uV; vec3 mPos;',
      vn: ['{ vCo = aCo; float H = iP.w; vec3 q = position; if (aMan < .5) { mPos = iP.xyz + vec3(q.x, q.y * H, q.z); } else {',
        '  float te = clamp(uV.z / 7., .12, 1.), l = q.z * 3.6, o = sin(dTemps * (3. + uV.z * .5) - q.z * 4. + iP.x) * .10 * q.z, chute = mix(1.35, .12, te) * q.z; vec2 v = uV.xy; vec2 w = vec2(-v.y, v.x);',
        '  mPos = iP.xyz + vec3(v.x * l * cos(chute) + w.x * (q.x + o * 3.), H - .3 - l * sin(chute) * .85 + q.y * (.6 + .4 * te), v.y * l * cos(chute) + w.y * (q.x + o * 3.));',
        '  objectNormal = normalize(vec3(w.x * normal.x, normal.y, w.y * normal.x)); } }'].join('\n'),
      vp: 'transformed = mPos;', fs: 'varying vec4 vCo;', fc: 'diffuseColor.rgb = vCo.rgb;', fe: 'totalEmissiveRadiance += vCo.rgb * vCo.a * dNuit;' });
    return { base: gm, mat: matM, uV: uV };
  }

  function Aeroports(A, d) {
    var THREE = A.THREE, M = A.mondeZone, PISTES = A.pistesZone, api = {}, dur = { p: [], st: [], di: [], nu: [], dr: [], ix: [], n: 0 }, herbe = { p: [], st: [], di: [], nu: [], dr: [], ix: [], n: 0 };
    var feux = { p: [], c: [], d: [] }, statique = new Maq(), manches = [], obst = [];
    var BLANC = [1, .90, .72], VERT = [.25, 1, .45], ROUGE = [1, .16, .10], BLEU = [.20, .38, 1];
    /* genres : 0 fixe visible de partout ; 1 dirigé (dx, dz : vers où il éclaire) ; 2 PAPI (phase = angle en degrés) ; 3 éclat (phase) ; 4 obstacle clignotant */
    function feu(x, y, z, c, t, genre, dx, dz, phase) { feux.p.push(x, y, z); feux.c.push(c[0], c[1], c[2], t); feux.d.push(dx || 0, dz || 0, genre || 0, phase || 0); }
    function codeNum(n) { var m = /^(\d+)([LCR]?)$/.exec(n) || [0, '0', '']; return [+m[1], m[2] === 'L' ? 1 : m[2] === 'R' ? 2 : 0]; }

    PISTES.forEach(function (p) {
      var dx = p.b.x - p.a.x, dz = p.b.z - p.a.z, L = Math.sqrt(dx * dx + dz * dz), W = p.largeur, av = p.avant || AVANT[p.id] || [0, 0], h = p.surface === 'herbe', G = h ? herbe : dur, i, j, s, t, n, k, y;
      dx /= L; dz /= L;
      var rx = -dz, rz = dx, demi = W / 2 + (h ? 9 : W > 30 ? 13.5 : 7), s0 = -av[0] - (h ? 25 : 6), s1 = L + av[1] + (h ? 25 : 6);
      function Y(s) { return p.a.y + (p.b.y - p.a.y) * borne(s / L, 0, 1); }
      function P(s, t) { return [p.a.x + dx * s + rx * t, Y(s), p.a.z + dz * s + rz * t]; }
      n = Math.ceil((s1 - s0) / 60); var na = codeNum(p.noms[0]), nb = codeNum(p.noms[1]);
      for (i = 0; i <= n; i++) for (j = -1; j <= 1; j += 2) { s = s0 + (s1 - s0) * i / n; t = j * demi; k = P(s, t); G.p.push(k[0], (h ? Math.max(k[1], M.hauteur(k[0], k[2])) : k[1]) + .05, k[2]); G.st.push(s, t); G.di.push(L, W, av[0], av[1]); G.nu.push(na[0], na[1], nb[0], nb[1]); G.dr.push(dx, dz); }
      for (i = 0; i < n; i++) { k = G.n + i * 2; G.ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      G.n += (n + 1) * 2;
      if (h) {                                   // altisurface : balises blanches, manche à air, hangar de bois
        for (s = 0; s <= L + 1; s += L / 12) for (j = -1; j <= 1; j += 2) { k = P(s, j * (W / 2 + 1)); y = M.hauteur(k[0], k[2]); statique.m = null; statique.tour(k[0], y - .05, k[2], [[0, .85], [.75, .40], [1.25, .05]], 7, 'y', '#f4f1ea'); }
        for (j = -1; j <= 1; j += 2) for (i = 0; i < 4; i++) { k = P(j < 0 ? 0 : L, (i - 1.5) * W / 4.2); y = M.hauteur(k[0], k[2]); statique.poser(k[0], y, k[2], p.cap); statique.boite(0, 0, 0, 3.4, .14, 1.0, '#f4f1ea'); }
        k = P(70, -W / 2 - 14); manches.push(k[0], M.hauteur(k[0], k[2]), k[2], 6);
        k = P(95, -W / 2 - 38); y = M.hauteur(k[0], k[2]); statique.poser(k[0], y - .6, k[2], p.cap); statique.boite(0, 0, 0, 11, 4.4, 14, '#7c5b3e');
        statique.face([-6, 4.3, -7.5], [-6, 4.3, 7.5], [0, 6.6, 7.5], [0, 6.6, -7.5], '#6e7378'); statique.face([0, 6.6, -7.5], [0, 6.6, 7.5], [6, 4.3, 7.5], [6, 4.3, -7.5], '#7d8388'); statique.face([-5.5, 4.4, 7.05], [5.5, 4.4, 7.05], [0, 6.5, 7.05], null, '#7c5b3e'); statique.face([5.5, 4.4, -7.05], [-5.5, 4.4, -7.05], [0, 6.5, -7.05], null, '#7c5b3e');
        statique.boite(5.55, .6, 0, .1, 3.4, 9, '#3d4247'); obst.push([k[0], y, k[2], 8, 6.6]);
        return;
      }
      /* balisage : bords tous les 60 m, axe tous les 30 m, seuils verts, bouts rouges */
      var grand = L > 1000, e, dir;
      for (s = 30; s < L; s += 60) for (j = -1; j <= 1; j += 2) { k = P(s, j * (W / 2 + 1.2)); feu(k[0], k[1] + .45, k[2], BLANC, .42); }
      if (grand) for (s = 45; s < L - 20; s += 30) { k = P(s, 0); feu(k[0], k[1] + .1, k[2], s > L - 900 && s > L * .6 && ((s / 30) & 1) ? ROUGE : [1, .95, .85], .22, 1, -dx, -dz); feu(k[0], k[1] + .1, k[2], L - s > L - 900 && s < L * .4 && ((s / 30) & 1) ? ROUGE : [1, .95, .85], .22, 1, dx, dz); }
      for (e = 0; e < 2; e++) {
        dir = e ? -1 : 1; var S = e ? L : 0, pa = P(S, 0);
        for (i = 0, n = Math.round(W / 3); i <= n; i++) { k = P(S - dir * 1.5, -W / 2 + i * W / n); feu(k[0], k[1] + .3, k[2], VERT, .42, 1, -dx * dir, -dz * dir); }
        for (i = 0, n = Math.round(W / 7); i <= n; i++) { k = P(S - dir * (av[e] || 0) - dir * 2.5, -W / 2 + i * W / n); feu(k[0], k[1] + .3, k[2], ROUGE, .40, 1, dx * dir, dz * dir); }
        if (!grand) continue;
        /* PAPI, à gauche de la piste ; le boîtier le plus proche de la piste est réglé le plus haut. En Europe, decor-aeroports.js le pose au point visé de l’avion */
        var sp = L >= 2400 ? 400 : L >= 1000 ? 290 : 200, pente = p.papi ? p.papi[e] : 3;
        if (!A.europe || !(GG.sim.decorAeroports || {}).creer) for (i = 0; i < 4; i++) {
          k = P(S + dir * sp, -dir * (W / 2 + 15 + i * 9)); y = Math.max(k[1], M.hauteur(k[0], k[2])); feu(k[0], y + .9, k[2], [-rx * dir * (i - 1.5) * 9, 0, -rz * dir * (i - 1.5) * 9], .95, 2, -dx * dir, -dz * dir, pente + [.5, .17, -.17, -.5][i]);
          statique.poser(k[0], y, k[2], p.cap); statique.boite(0, .35, 0, 1.6, .7, 1.1, '#e8892b');
        }
        /* rampe d’approche : barres tous les 30 m, barre transversale à 300 m, éclats qui courent vers le seuil */
        var longue = L > 2000 ? 600 : av[e] ? 0 : 240;
        for (s = 30; s <= longue; s += 30) {
          k = P(S - dir * (s + av[e]), 0); var sol = M.hauteur(k[0], k[2]), dr = M.distRivage(k[0], k[2]); y = Math.max(pa[1] + .3, sol + .6, dr < 0 ? 3.4 : 0);
          for (i = -2; i <= 2; i++) { t = i * 1.05; feu(k[0] + rx * t, y, k[2] + rz * t, BLANC, .38, 1, -dx * dir, -dz * dir); }
          if (s === 300 || s === 150) for (i = 3; i <= 9; i++) for (j = -1; j <= 1; j += 2) { t = j * i * 1.5; feu(k[0] + rx * t, y, k[2] + rz * t, BLANC, .38, 1, -dx * dir, -dz * dir); }
          if (s > 60) feu(k[0], y + .3, k[2], [.86, .93, 1], .9, 3, -dx * dir, -dz * dir, s / 600);
          if (dr < 4 || y > sol + 1.2) { statique.m = null; statique.boite(k[0], Math.min(sol, 0) - 3, k[2], .5, y - Math.min(sol, 0) + 2.8, .5, '#c9ccd0'); statique.poser(k[0], y - .35, k[2], p.cap); statique.boite(0, 0, 0, s === 300 ? 28 : 5.2, .22, .5, '#c9ccd0'); }
        }
        if (!longue) for (j = -1; j <= 1; j += 2) { k = P(S, j * (W / 2 + 9)); feu(k[0], k[1] + .8, k[2], [.9, .95, 1], .9, 3, -dx * dir, -dz * dir, 0); }
        /* manche à air et panneaux près du seuil */
        k = P(S + dir * 230, dir * (W / 2 + 62)); if (M.distRivage(k[0], k[2]) > 12 && !A.piste(k[0], k[2], 25, 0, PISTES)) manches.push(k[0], M.hauteur(k[0], k[2]), k[2], 7);
        for (i = 0; i < 3; i++) { k = P(S + dir * (20 + i * (L > 2000 ? 620 : 330)), -dir * (W / 2 + 26)); if (M.distRivage(k[0], k[2]) > 6 && !A.piste(k[0], k[2], 6, 0, PISTES)) { statique.poser(k[0], M.hauteur(k[0], k[2]), k[2], p.cap); statique.boite(0, .3, 0, 3.4, 1.2, .3, '#1c1d1f'); [1, -1].forEach(function (f) { function pan(a, b, c, e, z, co) { statique.face([a * f, b, z * f], [c * f, b, z * f], [c * f, e, z * f], [a * f, e, z * f], co, .45); } pan(-1.6, .4, 1.6, 1.4, .17, i ? '#d9ac25' : '#a8221a'); pan(-1.1, .65, -.45, 1.15, .18, i ? '#17181a' : '#f2f2f0'); pan(-.2, .65, .5, 1.15, .18, i ? '#17181a' : '#f2f2f0'); pan(.75, .65, 1.1, 1.15, .18, i ? '#17181a' : '#f2f2f0'); }); } }
      }
      /* feux bleus de la voie de circulation parallèle */
      var cote = p.id === 'nice-04l' ? -1 : p.id === 'cannes-17' ? 1 : 0, ec = p.id === 'nice-04l' ? 182 : 118;
      if (cote) for (s = 20; s < L; s += 45) for (j = -1; j <= 1; j += 2) { k = P(s, -cote * (ec + j * 12)); if (M.distRivage(k[0], k[2]) > 8) feu(k[0], M.hauteur(k[0], k[2]) + .35, k[2], BLEU, .26); }
    });

    function tour(x, z, H, cap) { var y = M.hauteur(x, z) - .5; tourDeControle(statique, x, y, z, H, cap); feu(x, y + H + 6.4, z, ROUGE, .9, 4, 0, 0, 0); obst.push([x, y, z, 6.4, H + 2]); }
    if (PISTES.some(function (p) { return p.aero === 'nice'; })) tour(826, -187, 42, 42);
    if (PISTES.some(function (p) { return p.aero === 'cannes'; })) tour(-19266, 13166, 26, 80);

    /* mâts d’éclairage des aires de trafic : quatre projecteurs, et la nappe de lumière qu’ils posent au sol */
    var MATS = [748, -432, 60, 748, -200, 60, 660, -470, 60, 560, -340, 60, 600, -170, 60, 672, -20, 55, 830, -480, 55, 960, -500, 65, 1080, -560, 60, 1180, -600, 65, 1290, -690, 65, 1370, -760, 65, 1460, -820, 60, 1250, -450, 55, -19235, 13480, 45, -19290, 12960, 45, -19060, 13560, 40, -18950, 13450, 40, -18830, 13320, 40], im, nappes = [];
    for (im = 0; im < MATS.length; im += 3) {
      if (!PISTES.some(function (p) { return Math.abs(p.a.x - MATS[im]) < 4000; })) continue; var ym = M.hauteur(MATS[im], MATS[im + 1]), hm = MATS[im + 2] * .38;
      statique.poser(MATS[im], ym, MATS[im + 1], hache(im, 1) * 90); statique.boite(0, 0, 0, .42, hm, .42, '#a9afb4'); statique.boite(0, hm - .3, 0, 3.6, .5, .5, '#8d9398');
      feu(MATS[im] - 1.4, ym + hm + .1, MATS[im + 1], [1, .93, .78], 1.2, 0); feu(MATS[im] + 1.4, ym + hm + .1, MATS[im + 1], [1, .93, .78], 1.2, 0); nappes.push([MATS[im], ym, MATS[im + 1], MATS[im + 2] * 1.5]);
    }
    function lien(G) { var g = new THREE.BufferGeometry(); A.attributs(g, [['position', new Float32Array(G.p), 3], ['normal', new Float32Array(G.p.map(function (v, i) { return i % 3 === 1 ? 1 : 0; })), 3], ['aST', new Float32Array(G.st), 2], ['aDim', new Float32Array(G.di), 4], ['aNum', new Float32Array(G.nu), 4], ['aDir', new Float32Array(G.dr), 2]]); g.setIndex(G.ix); g.computeBoundingSphere(); return g; }
    var chif = textureChiffres(A), uMouille = { value: 0 }, UM = M.uniformes || {};
    function matP(fc, cle) {
      /* en Europe, chaque nappe est au pied de son feu : bords tous les 60 m depuis 30 m du seuil, axe tous les 30 m depuis 45 m */
      if (A.europe) fc = fc.replace(/float m = mod\(s \+ 30\..*/, 'float m = mod(s, 60.) - 30., g = mod(s, 30.) - 15., e = at - W * .5; pEcl = exp(-(m * m) / 60. - e * e / 34.) * .9 * step(0., s) * step(s - m, L) + .2 * exp(-(g * g) / 7. - t * t / 6.) * step(1000., L) * step(30., s) * step(s - g, L - 20.); }');
      return A.materiau(new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false }), { cle: A.europe ? cle + '-e' : cle, vs: PISTE_VS, vn: 'vST = aST; vDim = aDim; vNum = aNum; { vec3 e = dCam - position; vCamS = vec3(aST.x + dot(e.xz, aDir), aST.y + dot(e.xz, vec2(-aDir.y, aDir.x)), e.y); }', opt: { colle: .002 }, vz: M.faux ? 'gl_Position = projectionMatrix * vec4(mvPosition.xyz * .998, 1.);' : '', fs: PISTE_FS, fc: fc,
        fe: 'totalEmissiveRadiance += vec3(1., .82, .58) * diffuseColor.rgb * pEcl * dNuit * .9;' + (cle === 'piste' ? '\n' + PISTE_FE : ''), u: { uChif: { value: chif }, uMouille: uMouille, uPhare: UM.uPhare || { value: new THREE.Vector4() }, uPhareDir: UM.uPhareDir || { value: new THREE.Vector3(0, 0, -1) } } });
    }
    if (dur.n) { var m1 = new THREE.Mesh(lien(dur), matP(PISTE_FC, 'piste')); m1.receiveShadow = true; m1.renderOrder = -5; m1.name = 'pistes'; A.ajouter(m1, A.azur); }
    if (herbe.n) { var m2 = new THREE.Mesh(lien(herbe), matP(HERBE_FC, 'piste-herbe')); m2.receiveShadow = true; m2.renderOrder = -5; A.ajouter(m2, A.azur); }
    var gStat = null; if (statique.k) { var m3 = new THREE.Mesh(statique.geometrie(A), matMaq(A, false)); m3.receiveShadow = m3.castShadow = true; m3.frustumCulled = false; A.ajouter(m3, A.azur); gStat = m3.geometry; }

    if (nappes.length) {
      var gn = new THREE.RingGeometry(.001, 1, 28, 6), fn; gn.rotateX(-Math.PI / 2); A.garder(gn);
      fn = new Float32Array(nappes.length * 4); nappes.forEach(function (q, i) { fn.set(q, i * 4); });
      var mn = new THREE.Mesh(A.instances(gn, [['iP', fn, 4, 1]], nappes.length), A.nuanceur({ additif: true, u: solGL(A).u, vs: [solGL(A).src, 'attribute vec4 iP; varying vec2 vQ; varying float vA;', 'void main() { vec3 p = vec3(iP.x + position.x * iP.w, 0., iP.z + position.z * iP.w); p.y = altSol(p.xz, iP.y); vQ = position.xz; vA = mTraverse(p - dCam, dCam.y).g; vec4 m = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; vec4 c = projectionMatrix * vec4(m.xyz * .9975, 1.); gl_Position.z = c.z / c.w * gl_Position.w; if (dNuit < .02) gl_Position = vec4(2., 2., 2., 1.); }'].join('\n'),
        fs: 'varying vec2 vQ; varying float vA; void main() { float r = length(vQ), i = pow(max(0., 1. - r), 1.7) * .55; gl_FragColor = vec4(vec3(1., .84, .58) * i * vA * dNuit, 1.); }' }));
      mn.frustumCulled = false; mn.renderOrder = -4; mn.name = 'nappes'; A.ajouter(mn, A.azur); api.nappes = mn;
    }

    /* avions garés */
    [0, 1].forEach(function (f) {
      var P = [], E = [], i, c, x, z; for (i = 0; i < GARES.length; i += 5) if (GARES[i + 4] === f) { x = GARES[i]; z = GARES[i + 1]; c = coul(DERIVES[Math.floor(hache(x, z) * DERIVES.length)]); P.push(x, M.hauteur(x, z) + .02, z, GARES[i + 2] * RAD); E.push(GARES[i + 3], c[0], c[1], c[2]); if (!f) obst.push([x, M.hauteur(x, z), z, 9 * GARES[i + 3], 7 * GARES[i + 3]]); }
      var g = A.instances(f ? maqLeger(A) : maqLigne(A), [['iP', new Float32Array(P), 4, 1], ['iE', new Float32Array(E), 4, 1]], P.length / 4), m = new THREE.Mesh(g, api.matI || (api.matI = matMaq(A, true)));
      m.frustumCulled = false; m.receiveShadow = m.castShadow = true; A.ajouter(m, A.azur); (api.avions = api.avions || []).push(m);
    });

    var ma = mancheAAir(A), uV = ma.uV, mma = new THREE.Mesh(A.instances(ma.base, [['iP', new Float32Array(manches), 4, 1]], manches.length / 4), ma.mat); mma.frustumCulled = false; if (manches.length) A.ajouter(mma, A.azur);

    /* tous les feux : un seul nuage de points */
    var gf = new THREE.BufferGeometry(); A.attributs(gf, [['position', new Float32Array(feux.p), 3], ['aL', new Float32Array(feux.c), 4], ['aD', new Float32Array(feux.d), 4]]);
    var uFeu = { uBalise: { value: 0 } }, matF = A.points('feux', [
      'attribute vec4 aL; attribute vec4 aD; uniform float uBalise;',
      'void feu(out vec3 p, out vec3 c, out float t, out float e) { p = position; c = aL.rgb; t = aL.a; vec3 d = dCam - position; float dh = max(length(d.xz), .1), or = dot(d.xz / dh, aD.xy), n = max(dNuit, uBalise * .55); e = n;',
      '  if (aD.z > 3.5) { e = mix(.25, 1., dNuit) * smoothstep(.2, .5, sin(dTemps * 3.4)) * 1.6; }',
      '  else if (aD.z > 2.5) { float ph = fract(dTemps * 1.6 + aD.w); e = smoothstep(.045, .0, abs(ph - .5) - .02) * smoothstep(.0, .35, or) * mix(1.1, 3.0, dNuit); t *= 1.35; }',
      '  else if (aD.z > 1.5) { p += aL.rgb * clamp(6.5 * dh / (9. * dPx) - 1., 0., 2.6); float a = degrees(atan(d.y, dot(d.xz, aD.xy))); float b = smoothstep(aD.w - .03, aD.w + .03, a); c = mix(vec3(1., .09, .05), vec3(1., .97, .90), b); e = smoothstep(.05, .4, or) * mix(1.6, 2.2, dNuit); }',
      '  else if (aD.z > .5) { e *= smoothstep(.02, .35, or) * 1.25; } }'].join('\n'), uFeu);
    var mf = new THREE.Points(gf, matF); mf.frustumCulled = false; mf.renderOrder = 6; A.ajouter(mf, A.azur); api.nFeux = feux.p.length / 3;

    api.maj = function (dt, camera, premier) {
      var v = A.vent, f = Math.sqrt(v.x * v.x + v.z * v.z);
      if (f > .05) uV.value.set(v.x / f, v.z / f, f);
      uFeu.uBalise.value = lisse(6000, 1500, A.met.visibilite) + lisse(.6, 1, A.met.pluie || 0) * .5;
      if (api.nappes) api.nappes.visible = A.nuit > .02;
      /* la carte d’ombres fine ne couvre que les abords de l’avion : ne pas y dessiner tout l’aéroport quand il est loin */
      if (api.avions && A.sujet) { v = false; for (f = 0; f < obst.length && !v; f++) v = Math.abs(obst[f][0] - A.sujet.x) < 130 && Math.abs(obst[f][2] - A.sujet.z) < 130; for (f = 0; f < api.avions.length; f++) api.avions[f].castShadow = v; }
      /* la piste met une demi-minute à se mouiller, quelques minutes à sécher */
      var mo = lisse(.02, .45, A.met.pluie || 0); uMouille.value = premier || A.rapide ? mo : uMouille.value + borne(mo - uMouille.value, -dt / 180, dt / 30);
    };
    var resT = { type: 'tour', haut: 0 };
    api.obstacle = function (x, y, z, r) {
      var i, o, dx, dz; for (i = 0; i < obst.length; i++) { o = obst[i]; dx = x - o[0]; dz = z - o[2]; if (dx * dx + dz * dz < (o[3] + r) * (o[3] + r) && y - r < o[1] + o[4]) { resT.haut = o[1] + o[4]; return resT; } }
      return null;
    };
    var centres = PISTES.map(function (p) { return [(p.a.x + p.b.x) / 2, (p.a.z + p.b.z) / 2, p.longueur || 1500]; });
    api.ombres = function (x, z, R, f) {
      for (var i = 0, pres = false; i < centres.length; i++) if (Math.abs(centres[i][0] - x) + Math.abs(centres[i][1] - z) < R + centres[i][2] + 1200) pres = true;
      if (!pres) return; if (gStat) f(gStat, false); if (api.avions) for (i = 0; i < api.avions.length; i++) f(api.avions[i].geometry, true);
    };
    api.detruire = function () {};
    return api;
  }

  /* en Europe, on vole au-dessus du couvert et des nuages (rangs 38 à 40) : les lumières du sol se dessinent avant eux, qui les cachent */
  function rangFeu(A, n) { return A.europe ? n - 25 : n; }

  /* ================================================================== lumières de la ville (la nuit) : réverbères, maisons, reflets */
  function Lumieres(A) {
    var THREE = A.THREE, M = A.mondeZone, Z = A.zoneAbs, B = A.donnees.batiments, routes = A.routes, bati = A.batiments, T = 8192, nx = Math.ceil(Z.l / T), nz = Math.ceil(Z.h / T), tuiles = [], api = { total: 0 }, refl = [];
    var mat = A.points('lampes', 'attribute vec4 aL; void feu(out vec3 p, out vec3 c, out float t, out float e) { p = position * .125; c = aL.rgb; t = aL.a * 2.55; e = dNuit; }', {}, true);
    function ville(x, z) { return bati && bati.densite ? bati.densite(x, z) : 0; }
    /* une tuile de 8 km se prépare en 48 pas : 32 bandes de routes, puis 16 carrés de bâtiments */
    var P = [], C = [], ox = 0, oz = 0, bas = 0, haut = 0, enCours = -1, pas48 = 0, garde = A.q.lampes;
    function pose(x, y, z, r, v, b, t) { if (y < 0) y = 0; P.push((x - ox) * 8, y * 8, (z - oz) * 8); C.push(r, v, b, t / 2.55 * 255); if (y < bas) bas = y; if (y > haut) haut = y; }
    function lampesDe(s, a, b) {
      var xa = routes.xa[s], za = routes.za[s], xb = routes.xb[s], zb = routes.zb[s], mx = (xa + xb) / 2, mz = (za + zb) / 2;
      if (Math.floor((mx - Z.x0) / 256) !== a || Math.floor((mz - Z.z0) / 256) !== b) return;                   // une seule fois par segment
      var imp = routes.imp[s], L = Math.sqrt((xb - xa) * (xb - xa) + (zb - za) * (zb - za)), v = ville(mx, mz);
      if (v < (imp === 1 ? 2 : 6)) return;
      var pas = (imp === 1 ? 48 : imp === 2 ? 36 : 40) / garde, dx = (xb - xa) / L, dz = (zb - za) / L, w = routes.larg[s] / 20 + 1.2, d0 = (xa * dx + za * dz), t, n, x, z, y, h, or, d;
      for (t = Math.ceil(d0 / pas) * pas - d0; t < L; t += pas) {
        n = Math.round((d0 + t) / pas) & 1 ? 1 : -1; x = xa + dx * t - dz * w * n; z = za + dz * t + dx * w * n;
        h = hache(x, z); or = hache(Math.floor(x / 1400), Math.floor(z / 1400)) < .62 || imp === 1; y = M.hauteur(x, z) + 8.5;
        if (or) pose(x, y, z, 255, 158 + h * 22, 74 + h * 20, .62 + .16 * (4 - imp)); else pose(x, y, z, 255, 214 + h * 16, 160 + h * 30, .62 + .14 * (4 - imp));
        d = M.distRivage(x, z);
        if (d < 85 && y < 24 && h < .8 * garde) refl.push(x, y, z, Math.max(d, 0) + 3, 1, or ? .64 : .86, or ? .32 : .66, .6 + .4 * h);
      }
    }
    function lampeMaison(x, z, L, l, a, j) {                 // une lampe pour une maison sur trois : le tissu de la ville
      var h = hache(B.x[j] + 11, B.z[j]), g; if (h > .36 * garde || x < zx || z < zz || x >= zx + 2048 || z >= zz + 2048) return;
      g = hache(B.z[j], B.x[j] + 5); pose(x + (g - .5) * 2.4 * l, M.hauteur(x, z) + 2.5 + g * Math.min(9, B.h[j] * .4), z + (h * 5 % 1 - .5) * 2.4 * l, 255, 176 + g * 50, 96 + g * 100, .26 + .30 * h / .36 * g);
    }
    var zx = 0, zz = 0;
    function construire(k, tout) {
      var fin = tout ? 1e9 : performance.now() + 1.2;
      if (enCours < 0) { enCours = k; pas48 = 0; P.length = C.length = 0; ox = Z.x0 + (k % nx) * T; oz = Z.z0 + ((k / nx) | 0) * T; bas = 1e9; haut = -1e9; }
      do {
        if (pas48 < 32) { if (routes) routes.parcourir(ox, oz + pas48 * 256, ox + T - 1, oz + pas48 * 256 + 255, lampesDe); }
        else { zx = ox + (pas48 & 3) * 2048; zz = oz + ((pas48 - 32) >> 2) * 2048; if (bati) bati.parcourir(zx + 60, zz + 60, zx + 1988, zz + 1988, lampeMaison); }
      } while (++pas48 < 48 && (tout || performance.now() < fin));
      if (pas48 < 48) return;
      k = enCours; enCours = -1;
      if (!P.length) { tuiles[k] = { n: 0 }; return; }
      var n48 = P.length / 3, g = new THREE.BufferGeometry(); A.attributs(g, [['position', new Uint16Array(P), 3], ['aL', new Uint8Array(C), 4, 0, 1]]);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(T / 2, (bas + haut) / 2, T / 2), Math.sqrt(T * T / 2 + (haut - bas) * (haut - bas) / 4));
      g.boundingBox = new THREE.Box3(new THREE.Vector3(0, bas, 0), new THREE.Vector3(T, haut, T));
      var m = new THREE.Points(g, mat); m.position.set(ox, 0, oz); m.updateMatrix(); m.matrixAutoUpdate = false; m.renderOrder = rangFeu(A, 60); m.name = 'lampes'; A.ajouter(m, A.azur); m.updateMatrixWorld();
      tuiles[k] = { m: m, n: n48 }; api.total += n48; P.length = C.length = 0;
    }
    /* reflets : rubans posés sur l’eau, étirés vers la caméra, brisés par les vagues */
    var mr = null, nr = 0;
    function reflets() {
      var n = refl.length / 8, a = new Float32Array(n * 4), b = new Float32Array(n * 4), i, j; if (!n) return;
      for (i = 0; i < n; i++) for (j = 0; j < 4; j++) { a[i * 4 + j] = refl[i * 8 + j]; b[i * 4 + j] = refl[i * 8 + 4 + j]; }
      var base = new THREE.BufferGeometry(); A.attributs(base, [['position', new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3]]); base.setIndex([0, 1, 2, 0, 2, 3]);
      var g = A.instances(base, [['iR', a, 4, 1], ['iC', b, 4, 1]], n);
      if (mr) { A.azur.remove(mr); mr.geometry.dispose(); }
      mr = new THREE.Mesh(g, reflets.mat || (reflets.mat = A.nuanceur({ additif: true, side: THREE.DoubleSide,
        vs: ['attribute vec4 iR; attribute vec4 iC; varying vec4 vC; varying vec3 vL;', 'void main() { vec2 v = dCam.xz - iR.xz; float D = length(v), Hc = max(dCam.y, 1.); v /= max(D, .1); vec2 w = vec2(-v.y, v.x);',
          '  float th = Hc / D, a = iR.w * 1.25, l0 = max(a, iR.y / (th + .26)), l1 = min(th > .27 ? iR.y / (th - .25) * 1.6 : 1e4, min(D * .9, 420.)); float ok = step(l0 + 4., l1) * step(D, 5200.) * dNuit;',
          '  float l = mix(l0, l1, position.y), lg = max(1.3, 1.5 * (D - l) / dPx); vec3 p = vec3(iR.xz + v * l + w * position.x * lg, .3).xzy;',
          '  vL = vec3(position.x, l, position.y); vC = vec4(iC.rgb * mTraverse(p - dCam, dCam.y) * ok * iC.a * smoothstep(5200., 2500., D), iR.x);',
          '  gl_Position = ok < .02 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(p, 1.); gl_Position.z -= .0012 * gl_Position.w; }'].join('\n'),
        fs: ['varying vec4 vC; varying vec3 vL;', 'void main() { float n = dBruit(vec2(vL.x * 1.3 + vC.a, vL.y * .42 - dTemps * .9)), k = smoothstep(.32, .75, n) * (1. - vL.x * vL.x) * smoothstep(0., .08, vL.z) * pow(1. - vL.z, 1.6);',
          '  gl_FragColor = vec4(vC.rgb * k * .62, 1.); }'].join('\n') })));
      mr.frustumCulled = false; mr.renderOrder = rangFeu(A, 58); mr.name = 'reflets'; A.ajouter(mr, A.azur); nr = refl.length;
    }
    api.maj = function (dt, camera, tout) {
      var on = A.nuit > .02, k, m = -1, md = 26000, cx, cz, d, dx, dz; api.visible = on;
      if (!on) { for (k = 0; k < tuiles.length; k++) if (tuiles[k] && tuiles[k].m) tuiles[k].m.visible = false; if (mr) mr.visible = false; return; }
      do {
        m = -1; md = 26000;
        for (cz = 0, k = 0; cz < nz; cz++) for (cx = 0; cx < nx; cx++, k++) {
          dx = Math.max(Z.x0 + cx * T - A.cam.x, 0, A.cam.x - Z.x0 - cx * T - T); dz = Math.max(Z.z0 + cz * T - A.cam.z, 0, A.cam.z - Z.z0 - cz * T - T); d = Math.sqrt(dx * dx + dz * dz);
          if (tuiles[k]) { if (tuiles[k].m) tuiles[k].m.visible = d < 24000; } else if (d < md) { md = d; m = k; }
        }
        if (enCours >= 0) m = enCours; if (m >= 0) construire(m, tout || A.rapide || !api.debut);
      } while (m >= 0 && (tout || A.rapide || !api.debut));
      api.debut = true;
      if (refl.length !== nr) reflets();
      if (mr) mr.visible = true;
    };
    api.octets = function () { return api.total * 10; };
    api.reveiller = function () { api.debut = true; };                       // au retour chez nous : une tuile à la fois, jamais tout d’un coup
    api.detruire = function () { tuiles.forEach(function (t) { if (t && t.m) t.m.geometry.dispose(); }); if (mr) mr.geometry.dispose(); };
    return api;
  }

  /* ================================================================== circulation : des voitures qui suivent vraiment les routes */
  function Circulation(A) {
    var THREE = A.THREE, M = A.mondeZone, R = A.donnees.routes, Z = A.zoneAbs, N = A.q.autos, nt = R.nb.length, deb = new Uint32Array(nt + 1), i, api = { total: 0 };
    for (i = 0; i < nt; i++) deb[i + 1] = deb[i] + R.nb[i];
    /* carrefours : tronçons qui partagent un bout */
    var bouts = {}; function noeud(k) { return R.x[k] * 65536 + R.z[k]; }
    for (i = 0; i < nt; i++) if (R.imp[i] <= 3) { [deb[i], deb[i + 1] - 1].forEach(function (k, e) { var n = noeud(k); (bouts[n] = bouts[n] || []).push(i * 2 + e); }); }
    var maille = 1024, W = Math.ceil(Z.l / maille), H = Math.ceil(Z.h / maille), liste = [];           // tronçons par maille, pour faire naître les voitures près de la caméra
    for (i = 0; i < nt; i++) if (R.imp[i] <= 3) { var c = Math.floor(R.z[deb[i]] / maille) * W + Math.floor(R.x[deb[i]] / maille); (liste[c] = liste[c] || []).push(i); }
    /* une voiture : tronçon, sens, sommet suivant, avancée sur le segment, vitesse… */
    var tr = new Int32Array(N).fill(-1), sens = new Int8Array(N), som = new Int32Array(N), av = new Float32Array(N), vi = new Float32Array(N), px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N), ca = new Float32Array(N), te = new Uint8Array(N), al = suite(4711);
    var P = new Float32Array(N * 4), E = new Float32Array(N * 4), Pn = new Float32Array(N * 4), En = new Float32Array(N * 4), RAYON = 3600, tour = 0;
    var COUL = ['#e9e9e6', '#d8d9da', '#8d9196', '#3b3f45', '#17191c', '#7c1f1f', '#27466b', '#c9c2b2'].map(coul);
    var m = new Maq(); m.boite(0, .28, 0, 1.78, .62, 4.2, [1, 1, 1], -1); m.boite(0, .90, .25, 1.55, .52, 2.2, '#1b2126', 0); m.boite(0, 1.42, .25, 1.45, .03, 1.9, [1, 1, 1], -1);
    var gb = m.geometrie(A), g = A.instances(gb, [['iP', P, 4, 1], ['iE', E, 4, 1]], 0), me = new THREE.Mesh(g, matMaq(A, true, {}, { cle: 'auto' })); me.frustumCulled = false; me.name = 'autos'; A.ajouter(me, A.azur);
    g.attributes.iP.setUsage(THREE.DynamicDrawUsage); g.attributes.iE.setUsage(THREE.DynamicDrawUsage);
    var gn = new THREE.BufferGeometry(); A.attributs(gn, [['position', new Float32Array(N * 3), 3], ['aD', Pn, 4]]); var pos = gn.attributes.position; pos.setUsage(THREE.DynamicDrawUsage); gn.attributes.aD.setUsage(THREE.DynamicDrawUsage);
    var mn = new THREE.Points(gn, A.points('phares', ['attribute vec4 aD; void feu(out vec3 p, out vec3 c, out float t, out float e) { p = position; vec3 d = dCam - p; float o = dot(normalize(d.xz + 1e-3), aD.xy);',
      '  c = o > 0. ? vec3(1., .95, .84) : vec3(1., .10, .05); t = o > 0. ? .30 + .55 * smoothstep(.55, 1., o) : .30; e = dNuit * (o > 0. ? .95 : .8); }'].join('\n'), {})); mn.frustumCulled = false; mn.renderOrder = rangFeu(A, 61); mn.name = 'phares'; A.ajouter(mn, A.azur);

    function naitre(k, loin) {
      var a, r, x, z, c, l, t, e;
      for (e = 0; e < 6; e++) {
        a = al() * 6.2832; r = (loin ? .72 + .28 * al() : Math.sqrt(al())) * RAYON; x = Math.floor((A.cam.x + Math.cos(a) * r - Z.x0) / maille); z = Math.floor((A.cam.z + Math.sin(a) * r - Z.z0) / maille);
        if (x < 0 || z < 0 || x >= W || z >= H || !(l = liste[z * W + x])) continue;
        t = l[Math.floor(al() * l.length)]; if (R.imp[t] === 3 && al() < .55) continue;
        tr[k] = t; sens[k] = al() < .5 ? 1 : -1; som[k] = sens[k] > 0 ? deb[t] : deb[t + 1] - 1; av[k] = 0; te[k] = al() * COUL.length;
        a = Math.floor(al() * (R.nb[t] - 1)); som[k] += sens[k] * a;
        vi[k] = (R.imp[t] === 1 ? 29 : R.imp[t] === 2 ? 15 : 11) * (.8 + .4 * al()); py[k] = -1; return;
      }
      tr[k] = -1;
    }
    function avancer(k, dt) {
      var t = tr[k], s = sens[k], a = som[k], b = a + s, d = vi[k] * dt, x0, z0, dx, dz, L, q, l, n, w, tours = 0;
      for (;;) {
        if (b < deb[t] || b >= deb[t + 1]) {                       // bout du tronçon : on continue par un voisin
          l = bouts[noeud(a)]; n = -1;
          if (l && l.length > 1) { q = Math.floor(al() * l.length); if ((l[q] >> 1) === t) q = (q + 1) % l.length; n = l[q]; }
          if (n < 0) { sens[k] = s = -s; b = a + s; } else { t = tr[k] = n >> 1; s = sens[k] = n & 1 ? -1 : 1; a = n & 1 ? deb[t + 1] - 1 : deb[t]; b = a + s; }
          av[k] = 0; if (++tours > 3) return false;
        }
        x0 = R.x[a]; z0 = R.z[a]; dx = R.x[b] - x0; dz = R.z[b] - z0; L = Math.sqrt(dx * dx + dz * dz) || .01;
        if (av[k] + d < L) { av[k] += d; break; }
        d -= L - av[k]; av[k] = 0; a = b; b = a + s; if (++tours > 12) return false;
      }
      som[k] = a; dx /= L; dz /= L; w = Math.max(1.6, R.larg[t] / 40);                          // on roule à droite
      px[k] = Z.x0 + x0 + dx * av[k] - dz * w; pz[k] = Z.z0 + z0 + dz * av[k] + dx * w; ca[k] = Math.atan2(dx, -dz);
      return true;
    }
    api.maj = function (dt, camera, tout) {
      var k, n = 0, nn = 0, cam = A.cam, dx, dz, d2, e = camera.matrixWorld.elements, fx = -e[8], fz = -e[10], nuit = A.nuit > .05, sol = M.hauteur(cam.x, cam.z), haut = cam.y - sol, c, o, r2 = RAYON * RAYON * 1.25;
      dt = Math.min(dt, .1); tour++;
      if (haut > 2600) { me.visible = mn.visible = false; return; }
      for (k = 0; k < N; k++) {
        if (tr[k] < 0) { if (tout || (k + tour) % 40 === 0) naitre(k, !tout); if (tr[k] < 0) continue; }
        if (!avancer(k, dt)) { tr[k] = -1; continue; }
        dx = px[k] - cam.x; dz = pz[k] - cam.z; d2 = dx * dx + dz * dz;
        if (d2 > r2) { naitre(k, true); continue; }
        if (dx * fx + dz * fz < -40) continue;
        if (py[k] < 0 || ((k + tour) & 7) === 0) { o = M.hauteur(px[k], pz[k]); py[k] = o; }
        if (nuit) { o = nn * 3; pos.array[o] = px[k]; pos.array[o + 1] = py[k] + .8; pos.array[o + 2] = pz[k]; o = nn * 4; Pn[o] = Math.sin(ca[k]); Pn[o + 1] = -Math.cos(ca[k]); nn++; }
        if (d2 < 1.44e6 && haut < 900) { o = n * 4; c = COUL[te[k]]; P[o] = px[k]; P[o + 1] = py[k] + .05; P[o + 2] = pz[k]; P[o + 3] = ca[k]; E[o] = 1; E[o + 1] = c[0]; E[o + 2] = c[1]; E[o + 3] = c[2]; n++; }
      }
      api.total = n + nn; me.visible = n > 0; mn.visible = nn > 0;
      if (n) { g.instanceCount = n; A.envoi(g.attributes.iP, n * 4); A.envoi(g.attributes.iE, n * 4); }
      if (nn) { gn.setDrawRange(0, nn); A.envoi(pos, nn * 3); A.envoi(gn.attributes.aD, nn * 4); }
    };
    api.detruire = function () { g.dispose(); gb.dispose(); gn.dispose(); };
    return api;
  }

  /* ================================================================== planche de volutes : la matière des nuages et des fumées
     Huit amas de vapeur en vrai volume (bruit cellulaire en trois dimensions), traversés par un rayon par pixel, et éclairés
     tour à tour depuis six côtés. Au rendu, on mélange les six éclairages selon la direction du soleil : un simple panneau
     réagit à la lumière comme un volume. Planche 0 : lumière de droite, de gauche, du dessus ; planche 1 : du dessous,
     de face, de derrière ; alpha : opacité. Couleurs prémultipliées. */
  function plancheVolutes(A) {
    var THREE = A.THREE, N = 40, al = suite(90210), C = [5, 10], pts = C.map(function (c) { var t = new Float32Array(c * c * c * 3), i; for (i = 0; i < t.length; i++) t[i] = al(); return t; }), px = new Uint8Array(N * N * N), x, y, z, k, m, a, b, c, o, dx, dy, dz, d, v, n, ix, iy, iz, X, Y, Z;
    for (z = 0, o = 0; z < N; z++) for (y = 0; y < N; y++) for (x = 0; x < N; x++, o++) {
      v = 0;
      for (k = 0; k < 2; k++) {
        n = C[k]; X = x / N * n; Y = y / N * n; Z = z / N * n; ix = Math.floor(X); iy = Math.floor(Y); iz = Math.floor(Z); m = 9;
        for (c = -1; c <= 1; c++) for (b = -1; b <= 1; b++) for (a = -1; a <= 1; a++) {
          var q = (((iz + c + n) % n * n + (iy + b + n) % n) * n + (ix + a + n) % n) * 3;
          dx = ix + a + pts[k][q] - X; dy = iy + b + pts[k][q + 1] - Y; dz = iz + c + pts[k][q + 2] - Z; d = dx * dx + dy * dy + dz * dz; if (d < m) m = d;
        }
        v += (k ? .36 : .64) * (1 - Math.min(1, Math.sqrt(m) * .95));
      }
      px[o] = v * 255;
    }
    var t3 = new THREE.Data3DTexture(px, N, N, N); t3.format = THREE.RedFormat; t3.type = THREE.UnsignedByteType; t3.minFilter = t3.magFilter = THREE.LinearFilter; t3.wrapS = t3.wrapT = t3.wrapR = THREE.RepeatWrapping; t3.unpackAlignment = 1; t3.needsUpdate = true;
    var E = A.q.nuage, mat = new THREE.ShaderMaterial({
      uniforms: { uB: { value: t3 }, uPasse: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      vertexShader: 'varying vec2 vU; void main() { vU = uv * vec2(4., 2.); gl_Position = vec4(position.xy * 2., 0., 1.); }',
      fragmentShader: ['precision highp sampler3D; uniform sampler3D uB; uniform float uPasse; varying vec2 vU; vec3 gr;',
        'float dens(vec3 p) { float r2 = dot(p, p); if (r2 > 1.) return 0.; float a = texture(uB, p * .27 + gr).r, b = texture(uB, p * .62 + gr.zxy).r, c = texture(uB, p * 1.55 + gr.yzx).r;',
        '  return clamp((.80 - 1.02 * sqrt(r2) * (1. + .10 * p.y) + (a - .5) * 1.05 + (b - .5) * .52 + (c - .5) * .22) * 5.5, 0., 1.) * smoothstep(1., .80, r2); }',
        'float traverse(vec3 p, vec3 d) { float t = 0., s = .05, x = .025; for (int i = 0; i < 6; i ++) { t += dens(p + d * x) * s; x += s * 1.25; s *= 1.5; } return .72 * exp(-t * 7.5) + .28 * exp(-t * 1.5); }',
        'void main() { vec2 c = floor(vU), q = (fract(vU) * 2. - 1.) * 1.02; float n = c.x + c.y * 4.; gr = fract(vec3(.31, .77, .53) * (n + 1.) * 1.37); vec3 so = vec3(0.); float T = 1., tf = 0.;',
        '  float zm = sqrt(max(0., 1. - dot(q, q))); if (zm <= 0.) { gl_FragColor = vec4(0.); return; }',
        '  for (int i = 0; i < 36; i ++) { vec3 p = vec3(q, zm * (1. - 2. * (float(i) + .5) / 36.)); float ds = zm * 2. / 36., d = dens(p); if (d < .004) continue;',
        '    vec3 l; if (uPasse < .5) l = vec3(traverse(p, vec3(1., 0., 0.)), traverse(p, vec3(-1., 0., 0.)), traverse(p, vec3(0., 1., 0.)));',
        '    else l = vec3(traverse(p, vec3(0., -1., 0.)), .72 * exp(-tf * 7.5) + .28 * exp(-tf * 1.5), traverse(p, vec3(0., 0., -1.)));',
        '    float a = 1. - exp(-d * ds * 11.); so += T * a * l; T *= 1. - a; tf += d * ds; if (T < .01) break; }',
        '  float al = 1. - T; al = clamp((al - .02) / .96, 0., 1.); gl_FragColor = vec4(so * al / max(1. - T, .001), al); }'].join('\n')
    });
    var sc = new THREE.Scene(), g = new THREE.PlaneGeometry(1, 1), me = new THREE.Mesh(g, mat), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); me.frustumCulled = false; sc.add(me);
    var ops = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, stencilBuffer: false }, ci = [new THREE.WebGLRenderTarget(E * 4, E * 2, ops), new THREE.WebGLRenderTarget(E * 4, E * 2, ops)];
    photographier(A, sc, cam, ci, function (i) { mat.uniforms.uPasse.value = i; });
    ci.forEach(function (c) { A.garder(c); }); g.dispose(); mat.dispose(); t3.dispose();
    return [ci[0].texture, ci[1].texture];
  }
  /* panneau de vapeur : repère face à la caméra, tournant avec un angle propre ; lumière décomposée sur ses axes */
  var VOLUTE_VS = [
    'void panneau(vec3 centre, float r, float ang, out vec3 p, out vec3 ax, out vec3 ay, out vec3 az) {',
    '  az = dCam - centre; float d = length(az); az = d > .01 ? az / d : vec3(0., 0., 1.); vec3 h = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);',
    '  h = normalize(mix(vec3(0., 1., 0.), h, smoothstep(.80, .96, abs(az.y)))); ax = normalize(cross(h, az)); ay = cross(az, ax);',
    '  float c = cos(ang), s = sin(ang); vec3 x = ax * c + ay * s; ay = ay * c - ax * s; ax = x; p = centre + (ax * position.x + ay * position.y) * r; }',
    'vec2 case8(float n, vec2 q) { n = mod(n, 8.); return (vec2(mod(n, 4.), floor(n / 4.)) + q) / vec2(4., 2.); }'
  ].join('\n');
  var VOLUTE_FS = [
    'uniform sampler2D uV0; uniform sampler2D uV1;',
    /* part de lumière reçue d’une direction (dans le repère du panneau) : les six éclairages, pesés par le carré des cosinus */
    'float six(vec3 a, vec3 b, vec3 l) { vec3 q = l * l; return (l.x > 0. ? a.r : a.g) * q.x + (l.y > 0. ? a.b : b.r) * q.y + (l.z > 0. ? b.g : b.b) * q.z; }'
  ].join('\n');

  /* ================================================================== nuages bas */
  function Nuages(A, d) {
    var THREE = A.THREE, M = A.monde, UM = M.uniformes || {}, q = A.q, NP = q.bouffees, MAXP = q.nuages * NP + 260, CEL = 8, PORTEE = 17000;
    /* en Europe, ceux que l’on regarde d’abord, et eux seuls sont dessinés : ils peuvent être bien plus nombreux, un sur chaque ombre ; vus de haut (plongee : 0 à 1), jusqu’à LOIN,
       et leurs ombres s’arrêtent avec eux */
    var uPortee = A.europe && UM.mNuagesP, NB = Math.round(q.nuages * (uPortee ? 2.6 : 1)), LOIN = 34000, plongee = 0, portee = PORTEE, lente = 0, manque = 1e9, VP = new THREE.Matrix4();
    A.texNuage = A.texNuage || plancheVolutes(A);
    /* un nuage : cellule, place dans l’espace du bruit des ombres (il suit donc son ombre au sol), forme, bouffées */
    var liste = [], libre = [], parCle = new Map(), hauts = new Map(), i;
    for (i = 0; i < NB; i++) { liste.push({ on: false, cle: 0, qx: 0, qz: 0, x: 0, y: 0, z: 0, R: 0, H: 0, k: 0, vise: 0, n: 0, p: new Float32Array(NP * 6), d: 0 }); libre.push(i); }
    var cen = new Float32Array(MAXP * 4), rel = new Float32Array(MAXP * 4), nua = new Float32Array(MAXP * 4), cle = new Float32Array(MAXP), ordre = new Uint16Array(MAXP), oc = new Float32Array(MAXP * 4), or = new Float32Array(MAXP * 4), on = new Float32Array(MAXP * 4), nOrdre = 0;
    for (i = 0; i < MAXP; i++) ordre[i] = i;
    var base = new THREE.BufferGeometry(); A.attributs(base, [['position', new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3]]); base.setIndex([0, 1, 2, 0, 2, 3]);
    var g = A.instances(base, [['iC', oc, 4, 1], ['iR', or, 4, 1], ['iN', on, 4, 1]], 0); [g.attributes.iC, g.attributes.iR, g.attributes.iN].forEach(function (a) { a.setUsage(THREE.DynamicDrawUsage); });
    var uN = { uV0: { value: A.texNuage[0] }, uV1: { value: A.texNuage[1] }, uCime: { value: new THREE.Color(1, 1, 1) }, uGris: { value: 0 } };
    var VAPEUR = ['varying vec2 vQ; flat varying vec4 vM; varying vec3 vP; varying vec3 vO; flat varying vec3 vL; flat varying vec3 vH; flat varying vec4 vB; varying vec3 vT; varying vec3 vC; uniform vec3 uCime; uniform float uGris;', VOLUTE_FS,
      'vec2 case8(float n, vec2 q) { n = mod(n, 8.); return (vec2(mod(n, 4.), floor(n / 4.)) + q) / vec2(4., 2.); }',
      'void main() { vec2 u = case8(vM.x, vQ); vec4 a = texture2D(uV0, u), b = texture2D(uV1, u); if (a.a < .004) discard;',
      '  float h = (vP.y - vB.y) / vB.z, al = a.a * vM.y * smoothstep(-.10, .10, h + .05 * (a.b - a.r)); if (al < .004) discard;',
      '  vec3 l0 = a.rgb / a.a, l1 = b.rgb / a.a;',
      /* ce qu’il reste de soleil après avoir traversé le nuage lui-même, pris pour une boule aplatie */
      '  float bb = dot(vO, dSolDir), cc = dot(vO, vO) - 1.05, t = -bb + sqrt(max(bb * bb - cc, 0.)), om = .13 + .87 * exp(-max(t, 0.) * 1.35), fin = exp(-max(t, 0.) * 2.4);',
      '  float s = six(l0, l1, vL) * om, av = max(vB.w, 0.), bord = pow(av, 6.) * 1.5 * (1. - al) + pow(av, 40.) * 3. * (1. - al); s = s * (1.05 + .25 * pow(av, 3.)) + bord * fin * six(l0, l1, vL);',
      '  float haut = six(l0, l1, vH), bas = six(l0, l1, -vH), hh = clamp(h, 0., 1.);',
      '  vec3 c = uCime * s * 1.02 + dCiel * haut * mix(.46, 1.15, hh) + dTerre * bas * mix(.80, .35, hh) + dCiel * .07;',
      '  c *= mix(vec3(1.), vec3(.80, .83, .88), uGris * (1. - .6 * hh)); c += vec3(1., .62, .34) * dNuit * .010 * (1. - hh);',
      '  gl_FragColor = vec4(c * vT + vC, al);', FIN_OPACITE, '}'].join('\n');
    var mat = A.nuanceur({ u: uN, vs: ['attribute vec4 iC; attribute vec4 iR; attribute vec4 iN; varying vec2 vQ; flat varying vec4 vM; varying vec3 vP; varying vec3 vO; flat varying vec3 vL; flat varying vec3 vH; flat varying vec4 vB; varying vec3 vT; varying vec3 vC;', VOLUTE_VS,
      'void main() { vec3 p, x, y, z; float n = floor(iR.w), an = fract(iR.w) * 6.2832; panneau(iC.xyz, iC.w, an, p, x, y, z);',
      '  vQ = position.xy * .5 + .5; vM = vec4(n, iN.w, iC.w, 0.); vP = p; vO = iR.xyz + (p - iC.xyz) / iN.x; vL = vec3(dot(dSolDir, x), dot(dSolDir, y), dot(dSolDir, z)); vH = vec3(x.y, y.y, z.y); vB = vec4(iN.xyz, dot(-z, dSolDir));',
      '  vec3 r = p - dCam; vT = mTraverse(r, dCam.y); vC = mCielDe(normalize(r)) * (1. - vT); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }'].join('\n'),
    fs: VAPEUR });
    mat.userData.nuage = true;
    var me = new THREE.Mesh(g, mat); me.frustumCulled = false; me.renderOrder = 40; me.name = 'nuages'; A.ajouter(me);

    /* vus de haut, ces nuages-là s'arrêtent à « portee ». Au-delà, jusqu'à AULOIN : ceux des mêmes cellules, à leur vraie place et à leur taille, en un à trois panneaux chacun.
       La carte graphique décide de tout (il y a une cellule par point de la grille, rangées de la plus lointaine à la plus proche) : le processeur ne donne que la place de la caméra */
    var AULOIN = A.qualite === 'eco' ? 60000 : 100000, uL = null, loin = null, baseLoin = 0;
    if (uPortee) (function () {
      var pas = 9300 / CEL, r0 = Math.floor(.6 * PORTEE / pas) - 1, r1 = Math.ceil(AULOIN / pas) + 1, r2 = A.qualite === 'eco' ? 0 : Math.ceil(50000 / pas), place = new Int32Array(r1 * 4 + 2), t = null, tours, a, b, r, k, n = 0;
      for (tours = 0; tours < 2; tours++) {               // rangées par anneaux d'un quart de cellule, du plus loin au plus près : on les compte, puis on les pose
        for (a = -r1; a <= r1; a++) for (b = -r1; b <= r1; b++) {
          r = Math.sqrt(a * a + b * b); if (r < r0 || r > r1) continue;
          for (k = 0; k < (r > r2 ? 1 : 3); k++) if (t) { n = place[Math.floor((r1 - r) * 4)]++ * 4; t[n] = a; t[n + 1] = b; t[n + 2] = k; } else place[Math.floor((r1 - r) * 4) + 1]++;
        }
        if (!t) { for (k = 1; k < place.length; k++) place[k] += place[k - 1]; t = new Int8Array(place[place.length - 1] * 4); }
      }
      uL = { mReliefLoin: UM.mReliefLoin, mOmbreLoinR: UM.mOmbreLoinR, mGrain: UM.mGrain, mCourbe: UM.mCourbe, uCase: { value: new Int32Array(2) }, uPart: { value: new THREE.Vector2() }, uVue: { value: new THREE.Vector4() }, uBase: { value: new THREE.Vector4() } };
      for (k in uN) uL[k] = uN[k];
      var gl = A.instances(base, [['iL', t, 4, 1]], t.length / 4);
      /* un panneau sur deux est retourné, pour varier les formes : la carte graphique le prend pour une face arrière, d'où les deux faces */
      loin = new THREE.Mesh(gl, A.nuanceur({ side: THREE.DoubleSide, u: uL, vs: ['uniform highp sampler2D mReliefLoin; uniform vec4 mOmbreLoinR; float relief(vec2 p) { return textureLod(mReliefLoin, ((p - mOmbreLoinR.xy) * mOmbreLoinR.z + .5) / mOmbreLoinR.w, 0.).r; } attribute vec4 iL; uniform sampler2D mGrain; uniform vec2 mCourbe; uniform ivec2 uCase; uniform vec2 uPart; uniform vec4 uVue; uniform vec4 uBase; varying vec2 vQ; flat varying vec4 vM; varying vec3 vP; varying vec3 vO; flat varying vec3 vL; flat varying vec3 vH; flat varying vec4 vB; varying vec3 vT; varying vec3 vC;',
        /* les tirages de decor.js (hache, suite) : la même cellule donne le même nuage que de près */
        'float hache(ivec2 p) { uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u; h = (h ^ (h >> 13u)) * 1274126177u; return float((h ^ (h >> 16u)) >> 8u) / 16777216.; }',
        'uint etat; float tire() { etat += 0x6D2B79F5u; uint t = (etat ^ (etat >> 15u)) * (1u | etat); t = (t + (t ^ (t >> 7u)) * (61u | t)) ^ t; return float((t ^ (t >> 14u)) >> 8u) / 16777216.; }',
        'void main() { gl_Position = vec4(2., 2., 2., 1.); vQ = position.xy * .5 + .5; vM = vec4(0.); vP = vO = vL = vH = vT = vC = vec3(0.); vB = vec4(1.);',
        '  ivec2 c = uCase + ivec2(iL.xy); float h = hache(c + ivec2(5000, -3000)); vec2 j = .2 + .6 * vec2(h, fract(h * 7.13)), r = (iL.xy + j - uPart) * uVue.x; float D = length(r);',
        '  float al = smoothstep(uVue.z * .86, uVue.z, D) * (1. - smoothstep(uBase.y * .8, uBase.y, D)) * uVue.w; if (al < .004) return;',
        '  float v = texelFetch(mGrain, ivec2((vec2(c & 7) + j) / 8. * vec2(textureSize(mGrain, 0))), 0).a, k = smoothstep(uBase.w, 2.2 * uBase.w, D);',
        '  v = mix(v, .5 + 1.15 * (.6 * dBruit(vec2(c) / 2.7 + 40.) + .4 * dBruit(vec2(c) / 13. + 7.) - .5), .75 * k);',       // le bruit des ombres revient tous les 9 km : de loin, on le verrait
        '  float sur = v - uVue.y - .05 * (hache(c) - .3); if (sur < 0.) return; al *= smoothstep(0., .05 * min(1., k * 12.) + 1e-5, sur); if (al < .004) return;',       // et en fondu, d’autant plus court qu’il décide moins
        '  etat = (uint(c.x) * 73856093u) ^ (uint(c.y) * 19349663u); float s = smoothstep(uVue.y - .02, uVue.y + .22, v), R = mix(260., 900., pow(s, .8)) * (.8 + .5 * tire()), H = R * mix(.45, 1.05, tire() * (.4 + .6 * s)), ex = .75 + .5 * tire(), an = tire() * 6.28, y = uBase.x + (tire() - .5) * 90.;',
        '  y = max(y, 280. + relief(r + dCam.xz));',
        '  float un = max(uBase.z, smoothstep(38000., 50000., D)), e = tire() * 6.28; vec3 o = vec3(0., .24 * H, 0.); vec2 t = vec2(mix(.80, .98, un), mix(.52, .62, un)) * R;',
        '  if (iL.z > .5) { al *= 1. - un; if (al < .004) return; e += iL.z * 2.4; o = iL.z > 1.5 ? vec3(cos(e) * .24 * R, .66 * H, sin(e) * .24 * R) : vec3(cos(e) * .55 * R, .20 * H, sin(e) * .55 * R); t = vec2(iL.z > 1.5 ? .44 : .50) * R; }',
        '  float cb = max(D - mCourbe.x, 0.); vec3 ce = vec3(r.x, y - dCam.y - cb * cb * mCourbe.y, r.y) + o, z = -normalize(ce), x = normalize(cross(vec3(0., 1., 0.), z)), w = cross(z, x); if (h > .5) x = -x;',
        '  vec3 d = x * position.x * t.x + w * position.y * t.y, p = ce + d; vM = vec4(floor(fract(h * 31.7 + iL.z * .37) * 8.), al, R, 0.); vP = p + dCam; vO = vec3(o.x / R, (o.y / H - .32) * .95, o.z / R) + d / R;',
        '  vL = vec3(dot(dSolDir, x), dot(dSolDir, w), dot(dSolDir, z)); vH = vec3(x.y, w.y, z.y); vB = vec4(R, y - cb * cb * mCourbe.y, H, dot(-z, dSolDir)); vT = mTraverse(p, dCam.y); vC = mCielDe(normalize(p)) * (1. - vT);',
        '  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }'].join('\n'), fs: VAPEUR }));
      loin.frustumCulled = false; loin.renderOrder = 39.5; loin.visible = false; loin.name = 'nuages au loin'; A.garder(gl); A.ajouter(loin);
    })();

    /* bruit des ombres de nuages du monde : les cumulus se posent là où leur ombre est déjà sur le sol */
    var gi = UM.mGrain && UM.mGrain.value && UM.mGrain.value.image, gd = gi && gi.data, gn = gi ? gi.width : 0;
    function champ(x, z) {
      if (!gd) { var a = Math.floor(x * 16), b = Math.floor(z * 16), f = x * 16 - a, h = z * 16 - b; return .25 + .5 * melange(melange(hache(a & 15, b & 15), hache(a + 1 & 15, b & 15), f), melange(hache(a & 15, b + 1 & 15), hache(a + 1 & 15, b + 1 & 15), f), h); }
      x = Math.floor((x - Math.floor(x)) * gn); z = Math.floor((z - Math.floor(z)) * gn); return gd[(z * gn + x) * 4 + 3] / 255;
    }
    var bord = Math.sqrt(q.nuages / Math.PI) * 9300 / CEL, der = [0, 0], tour = [0, 0], ech = 9300, dec = [0, 0], plein = 0, couv = 0, seuil = .6, sale = true, cx0 = 1e9, cz0 = 1e9;
    function former(n, cx, cz, valeur) {               // dessine le nuage d’une cellule : cœur, couronne, tourelles
      var al = suite((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0), i, r, a, e, p = n.p, bas = A.met.base, s = lisse(seuil - .02, seuil + .22, valeur), R, H, nb;
      R = melange(260, 900, Math.pow(s, .8)) * (.8 + .5 * al()); H = R * melange(.45, 1.05, al() * (.4 + .6 * s)); if (plein > .5) { R = 900 + 420 * al(); H = R * (.22 + .22 * al()); }
      n.R = R; n.H = H; n.ex = .75 + .5 * al(); n.ez = 1.5 - n.ex; n.an = al() * 6.28; n.y = bas + (al() - .5) * 90; n.k = 0; n.vise = 1;
      nb = n.n = Math.max(5, Math.round(NP * melange(.6, 1, s)));
      for (i = 0; i < nb; i++) {
        e = i / nb; a = i * 2.399 + al() * .8;
        var coeur = i < nb * .55, h, rr;
        if (coeur) { r = Math.sqrt((i + .5) / (nb * .55)) * .82; h = .12 + .16 * al(); rr = melange(.46, .20, r * r) * (.75 + .5 * al()); }
        else { e = (i - nb * .55) / (nb * .45); r = melange(.50, .10, e) * (.5 + .7 * al()); h = melange(.34, .92, e) * (.85 + .3 * al()); rr = melange(.40, .17, e) * (.8 + .45 * al()); }
        var ox = Math.cos(a) * r * n.ex, oz = Math.sin(a) * r * n.ez, c = Math.cos(n.an), si = Math.sin(n.an);
        p[i * 6] = (ox * c - oz * si) * R; p[i * 6 + 1] = h * H; p[i * 6 + 2] = (ox * si + oz * c) * R; p[i * 6 + 3] = rr * R; p[i * 6 + 4] = Math.floor(al() * 8) + al() * .999; p[i * 6 + 5] = al();
      }
    }
    function rendre(i) { var n = liste[i]; n.on = false; parCle.delete(n.cle); libre.push(i); }
    /* un nuage de cette place dans le bruit est-il hors de la vue, un peu élargie ? */
    function ailleurs(qx, qz) {
      var e = VP.elements, x = (qx - dec[0]) * ech, y = A.met.base + 300, z = (qz - dec[1]) * ech, w = e[3] * x + e[7] * y + e[11] * z + e[15], m = 1.25 * w + 1500;
      return w < 0 || Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) > m || Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) > m;
    }
    function recenser(tout) {                            // quelles cellules portent un nuage autour de la caméra ?
      var pas = 1 / CEL, qx = A.cam.x / ech + dec[0], qz = A.cam.z / ech + dec[1], c0 = Math.floor(qx / pas), c1 = Math.floor(qz / pas), R = Math.ceil((plongee ? LOIN : PORTEE) / (ech * pas)), cachees = [], derriere = [], r, a, b, n, i;
      function placer(x, z, jx, jz, v, vu) {
        var k = (x & 8191) * 8192 + (z & 8191), i = parCle.get(k), n;
        if (i !== undefined) { liste[i].vu = true; return; }
        if (!libre.length && vu && cachees.length) rendre(cachees.pop());
        if (!libre.length) { if (vu) manque = Math.min(manque, Math.sqrt(Math.pow(jx * pas - qx, 2) + Math.pow(jz * pas - qz, 2)) * ech); return; }
        i = libre.pop(); n = liste[i]; n.on = true; n.cle = k; n.qx = jx * pas; n.qz = jz * pas; n.vu = true; parCle.set(k, i); former(n, x, z, v); if (tout) { n.k = 1; n.yy = hauts.get(k); }
      }
      for (i = 0; i < NB; i++) { n = liste[i]; if (n.on) { n.vu = false; if (uPortee && (n.d > portee || ailleurs(n.qx, n.qz))) cachees.push(i); } } cachees.sort(function (a, b) { return liste[a].d - liste[b].d; });
      manque = 1e9;
      for (r = 0; r <= R; r++) for (a = -r; a <= r; a++) for (b = -r; b <= r; b += (Math.abs(a) === r ? 1 : 2 * r || 1)) {
        var x = c0 + a, z = c1 + b, h = hache(x + 5000, z - 3000), jx = x + .2 + .6 * h, jz = z + .2 + .6 * (h * 7.13 % 1), v = champ(jx * pas, jz * pas), actif = couv > .02 && (plein > .5 || v > seuil + .05 * (hache(x, z) - .3));
        if (!actif) continue;
        if (uPortee && ailleurs(jx * pas, jz * pas)) derriere.push([x, z, jx, jz, v]); else placer(x, z, jx, jz, v, true);
      }
      derriere.forEach(function (q) { placer(q[0], q[1], q[2], q[3], q[4], false); });
      for (i = 0; i < NB; i++) { n = liste[i]; if (n.on) { n.vise = n.vu ? 1 : 0; if (!n.vu && (n.k <= 0 || n.d > portee)) rendre(i); } }
    }

    /* couche continue par temps couvert : un dessous gris et un dessus cotonneux. En Europe, on la voit de 11 000 m : elle va jusqu’à l’horizon et suit la rondeur
       de la Terre ; ses détails s’effacent quand un point de l’écran en couvre plusieurs, et de longues ondulations (houle) les remplacent à mesure que l’on monte */
    var hz = UM.uHaut && UM.uGrille && UM.mZone, uS = { uAlt: { value: 0 }, uFace: { value: 0 }, uCouv: { value: 0 }, uDerive: { value: new THREE.Vector2() }, uCime: uN.uCime };
    if (hz) { uS.uHaut = UM.uHaut; uS.uGrille = UM.uGrille; uS.mZone = UM.mZone; }
    if (A.europe) uS.mCourbe = UM.mCourbe || { value: new THREE.Vector2(40000, 0) };
    var RN = A.europe ? 330000 : 60000, gs = new THREE.RingGeometry(1, RN, 48, 22), pp = gs.attributes.position, k0; gs.rotateX(-Math.PI / 2);
    for (k0 = 0; k0 < pp.count; k0++) { var rx = pp.getX(k0), rz = pp.getZ(k0), rr = Math.sqrt(rx * rx + rz * rz), nr = 1 + RN * Math.pow(rr / RN, 3); pp.setX(k0, rx / rr * nr); pp.setZ(k0, rz / rr * nr); }
    A.garder(gs);
    function couche(face, ordre) {
      var u = {}, k; for (k in uS) u[k] = uS[k]; u.uFace = { value: face }; u.uAlt = { value: 0 };
      var m = new THREE.Mesh(gs, A.nuanceur({ side: THREE.DoubleSide, u: u, vs: A.europe ?
        'uniform float uAlt; uniform vec2 mCourbe; varying vec3 vP; void main() { float d = max(length(position.xz) - mCourbe.x, 0.); vP = vec3(position.x + dCam.x, uAlt - d * d * mCourbe.y, position.z + dCam.z); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }' :
        'uniform float uAlt; varying vec3 vP; void main() { vP = vec3(position.x + dCam.x, uAlt, position.z + dCam.z); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }',
        fs: ['varying vec3 vP; uniform float uFace; uniform float uCouv; uniform vec2 uDerive; uniform vec3 uCime;' + (hz ? 'uniform highp sampler2D uHaut; uniform vec4 uGrille; uniform vec4 mZone;' : '') + (A.europe ? 'uniform float uAlt; vec4 fin;' : ''),
          A.europe ? 'float ouate(vec2 p) { return dot(mix(vec4(.5), vec4(dBruit(p), dBruit(p * 2.3 + 7.), dBruit(p * 5.1 + 3.), dBruit(p * 11. + 1.)), fin), vec4(.5, .28, .14, .08)); }\n' +
            'float houle(vec2 p) { return .62 * dBruit(p * .29 + 2.) + .38 * dBruit(p * .071 + 9.); }' +
            /* le relief sous la nappe : au point le plus proche de loin, en pente douce de près, sans quoi le bord du nuage se découpe en carrés sur les versants */
            (hz ? '\nfloat sol(vec2 g, float D) { if (D > 4000.) return texelFetch(uHaut, ivec2(g + .5), 0).r; ivec2 i = ivec2(g), u = ivec2(1, 0); vec2 f = g - vec2(i); return mix(mix(texelFetch(uHaut, i, 0).r, texelFetch(uHaut, i + u, 0).r, f.x), mix(texelFetch(uHaut, i + u.yx, 0).r, texelFetch(uHaut, i + u.xx, 0).r, f.x), f.y); }' : '') :
          'float ouate(vec2 p) { return .5 * dBruit(p) + .28 * dBruit(p * 2.3 + 7.) + .14 * dBruit(p * 5.1 + 3.) + .08 * dBruit(p * 11. + 1.); }',
          A.europe ? 'void main() { vec3 r = vP - dCam; float D = length(r); vec2 q = (vP.xz + uDerive) / 1500.; fin = 1. - smoothstep(.25, .9, D / dPx * sqrt(D / max(abs(r.y), 1.)) / vec4(1500., 652., 294., 136.)); float n = ouate(q), e = .16; float gx = ouate(q + vec2(e, 0.)) - n, gz = ouate(q + vec2(0., e)) - n;' :
          'void main() { vec3 r = vP - dCam; float D = length(r); vec2 q = (vP.xz + uDerive) / 1500.; float n = ouate(q), e = .16; float gx = ouate(q + vec2(e, 0.)) - n, gz = ouate(q + vec2(0., e)) - n;',
          '  float al = smoothstep(.62 - .62 * uCouv, .80 - .50 * uCouv, n + .12) * smoothstep(20., 260., abs(r.y) + D * .12);',
          (hz ? '  { vec2 g = (vP.xz - mZone.xy) / uGrille.z; if (g.x > 0. && g.y > 0. && g.x < uGrille.x && g.y < uGrille.y) { float h = ' + (A.europe ? 'sol(g, D)' : 'texelFetch(uHaut, ivec2(g + .5), 0).r') + '; al *= smoothstep(0., 70., abs(' + (A.europe ? 'uAlt' : 'vP.y') + ' - h)); } }' : '') + (!A.europe ? '' : '\n  float k = smoothstep(1200., 7000., abs(r.y)), h = houle(q); n = .5 + (n - .5) * (1. - .55 * k) + (h - .5) * (.3 + .5 * k); gx = gx * (1. - .55 * k) + (houle(q + vec2(.8, 0.)) - h) * .5 * k; gz = gz * (1. - .55 * k) + (houle(q + vec2(0., .8)) - h) * .5 * k;'),
          '  vec3 N = normalize(vec3(-gx * 3.2, 1., -gz * 3.2)); vec3 c = uFace > .5 ? uCime * (.30 + .75 * max(dot(N, dSolDir), 0.)) * (.55 + .6 * n) + dCiel * (.55 + .4 * n) : (uCime * .14 + dCiel * .52 + dTerre * .18) * (.55 + .75 * (1. - n)) ;',
          '  gl_FragColor = vec4(mBrume(c, r, dCam.y), al);', FIN_OPACITE, '}'].join('\n') }));
      m.frustumCulled = false; m.renderOrder = ordre; m.visible = false; A.ajouter(m); return m;
    }
    var dessous = couche(0, 38), dessus = couche(1, 39), EPAIS = 320;

    /* voile blanc quand la caméra est dans la vapeur ; placé juste derrière l’avion qu’elle suit (34 m au moins) : il reste net. C’est un écran dressé : au ras de la piste,
       il coupait le sol d’un trait. Il part donc de rien là où il le touche (vH = -1) et s’épaissit vers l’horizon (vH = 0), d’autant plus vite que l’on est dedans */
    var uW = { uK: { value: 0 }, uLoin: { value: 34 }, uSol: { value: 1e4 }, uTeinte: { value: new THREE.Color() } }, gv = new THREE.BufferGeometry(); A.attributs(gv, [['position', new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3]]);
    var voile = new THREE.Mesh(gv, A.nuanceur({ u: uW, vs: 'varying vec2 vU; varying float vH; uniform float uLoin; uniform float uSol; void main() { vU = position.xy; vec4 p = projectionMatrix * vec4(0., 0., -uLoin, 1.); gl_Position = vec4(position.xy, p.z / p.w, 1.); ' +
      'vH = dot(viewMatrix[1].xyz, vec3(position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.)) * uLoin / uSol; }',
      fs: ['varying vec2 vU; varying float vH; uniform float uK; uniform vec3 uTeinte;', 'void main() { float n = dBruit(vU * 1.6 + vec2(dTemps * .7, dTemps * .23)) * .6 + dBruit(vU * 3.7 - vec2(dTemps * 1.3, 0.)) * .4; float a = clamp(uK * (1. + .35 * (n - .5)), 0., 1.) * smoothstep(-1., -.3 - .4 * uK, vH);',
        '  gl_FragColor = vec4(uTeinte * (1. + .10 * (n - .5) + .10 * vU.y), a);', FIN_OPACITE, '}'].join('\n') }));
    voile.frustumCulled = false; voile.renderOrder = 900; voile.visible = false; A.ajouter(voile);

    var api = { total: 0, image: 0 }, densite = 0, pl = 0;
    api.meteo = function () {
      var n = A.met.nuages; couv = lisse(.03, .14, n); plein = lisse(.66, .80, n); seuil = UM.mNuagesB ? UM.mNuagesB.value.x : melange(.70, .36, n); seuil += .035;
      hauts.clear(); for (var i = 0; i < NB; i++) if (liste[i].on) { hauts.set(liste[i].cle, liste[i].yy); liste[i].on = false; libre.push(i); } parCle.clear(); sale = true; api.image = 0;
    };
    api.maj = function (dt, camera, tout) {
      var nu = UM.mNuages && UM.mNuages.value, i, j, n, k, o, c = A.cam, dx, dy, dz, D, np = 0, v, dn = 0;
      if (nu) { ech = 1 / nu.z; for (k = 0; k < 2; k++) { v = k ? nu.y : nu.x; tour[k] -= Math.round(v - der[k]); der[k] = v; dec[k] = v + tour[k]; } }
      else { dec[0] -= A.vent.x * dt / ech; dec[1] -= A.vent.z * dt / ech; }
      if (UM.uCimeS && UM.uSoleil && UM.uSoleil.value.y > -.06) uN.uCime.value.setRGB(UM.uCimeS.value.x, UM.uCimeS.value.y, UM.uCimeS.value.z).multiplyScalar(lisse(-.06, .02, UM.uSoleil.value.y) / Math.PI).lerp(A.u.dSolC.value, lisse(.10, .30, UM.uSoleil.value.y)); else uN.uCime.value.copy(A.u.dSolC.value);
      uN.uCime.value.multiplyScalar(1 - .75 * plein * lisse(A.met.base + 400, A.met.base, A.cam.y)); uN.uGris.value = lisse(.35, .8, A.met.nuages);
      if (couv <= .02) { me.visible = dessous.visible = dessus.visible = voile.visible = false; if (loin) loin.visible = false; d.dansNuage = 0; d.degage = true; api.total = 0; return; }
      if (uPortee) {
        tout = tout || A.rapide > 0;                      // derrière le rideau : chaque nuage est entier dès la première image
        plongee = plein > .5 ? 0 : lisse(A.met.base + 1500, A.met.base + 4000, c.y); v = melange(PORTEE, borne(manque, .7 * PORTEE, LOIN), plongee);
        portee += tout ? v - portee : borne(v - portee, -4000 * dt, 4000 * dt); uPortee.value.set(portee * .8, portee, plongee);
        VP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        baseLoin += tout || !loin.visible ? A.met.base - baseLoin : borne(A.met.base - baseLoin, -20 * dt, 20 * dt);       // le plafond change : ils glissent, comme ceux de près
        /* la portée va et vient de un à quatre kilomètres dès que l’avion tourne : ce qui choisit les nuages du lointain ne la suit que de loin, sinon ils s’allument et s’éteignent par dizaines */
        lente += tout || !loin.visible ? portee - lente : borne(portee - lente, -150 * dt, 150 * dt);
        pl += tout ? plein - pl : borne(plein - pl, -.25 * dt, .25 * dt); v = plongee * (1 - pl) * couv;
        if ((loin.visible = v > .01)) {
          dx = (c.x / ech + dec[0]) * CEL; dz = (c.z / ech + dec[1]) * CEL; i = Math.floor(dx); j = Math.floor(dz);
          uL.uCase.value[0] = i; uL.uCase.value[1] = j; uL.uPart.value.set(dx - i, dz - j); uL.uVue.value.set(ech / CEL, seuil, portee, v); uL.uBase.value.set(baseLoin, AULOIN, A.qualite === 'eco' ? 1 : 0, lente);
        }
      }
      if (api.image % (plongee ? 8 : 20) === 0 || sale || tout) { recenser(sale || tout); sale = false; } api.image++;
      var sommet = A.met.base + EPAIS + 60, pied = A.met.base - 110;               // du plus haut des nuages d'ici au plus bas : voir d.degage, à la fin
      for (i = 0; i < NB; i++) {
        n = liste[i]; if (!n.on) continue;
        n.x = (n.qx - dec[0]) * ech; n.z = (n.qz - dec[1]) * ech; dx = n.x - c.x; dz = n.z - c.z; D = n.d = Math.sqrt(dx * dx + dz * dz);
        if (n.sol === undefined || (api.image + i) % 60 === 0 || n.cleSol !== n.cle) { n.cleSol = n.cle; n.sol = Math.max(M.hauteur(n.x, n.z), M.hauteur(n.x + n.R * .6, n.z), M.hauteur(n.x - n.R * .6, n.z), M.hauteur(n.x, n.z + n.R * .6), M.hauteur(n.x, n.z - n.R * .6)); }
        var y0 = Math.max(n.y, n.sol + 280); n.yy = n.yy === undefined || n.k <= 0 || tout ? y0 : n.yy + borne(y0 - n.yy, -20 * dt, 20 * dt);
        if (n.yy + 1.5 * n.H > sommet) sommet = n.yy + 1.5 * n.H; if (n.yy - 60 < pied) pied = n.yy - 60;
        /* un nuage tout proche qui arrive : c’est la caméra qui vient de tourner vers lui, il ne traîne pas */
        n.k = tout ? n.vise : borne(n.k + (n.vise ? dt : -dt) * (plongee || uPortee && D < .8 * portee ? 1.2 : .35), 0, 1); v = n.k * lisse(portee, portee * .86, D); if (plein > .5) v *= lisse(bord, bord * .55, D); if (v <= .003 || uPortee && D > 3000 && ailleurs(n.qx, n.qz)) continue;
        /* au loin, moins de bouffées ; en Europe elles viennent une à une, à mesure que l’on approche, au lieu de changer d’un coup la forme du nuage */
        var garde = uPortee ? .3 + .77 / (1 + Math.pow(D / 8500, 3)) : D > 17000 ? .3 : D > 9000 ? .45 : D > 5500 ? .7 : 1;
        for (j = 0; j < n.n && np < MAXP; j++) {
          k = j * 6; var f = 1, r = n.p[k + 3];
          if (j / n.n > garde && (uPortee || D > 5500)) continue;
          if (D > 5500) r *= 1 + .22 * lisse(5500, 9000, D);                  // un peu plus grosses
          var x = n.x + n.p[k], y = n.yy + n.p[k + 1], z = n.z + n.p[k + 2]; dx = x - c.x; dy = y - c.y; dz = z - c.z; o = Math.sqrt(dx * dx + dy * dy + dz * dz);
          f = v * lisse(r * .55, r * 1.25, o); if (uPortee) f *= Math.min(1, (garde - j / n.n) * 16);
          if (o < r * 1.05 && c.y > n.yy - 30) dn += (1 - o / (r * 1.05)) * v * lisse(-30, 40, c.y - n.yy);
          if (f < .004) continue;
          i = i; o = np * 4; cen[o] = x; cen[o + 1] = y; cen[o + 2] = z; cen[o + 3] = r * 1.18;
          rel[o] = n.p[k] / n.R; rel[o + 1] = (n.p[k + 1] / n.H - .32) * .95; rel[o + 2] = n.p[k + 2] / n.R; rel[o + 3] = n.p[k + 4]; nua[o] = n.R; nua[o + 1] = n.yy; nua[o + 2] = n.H; nua[o + 3] = f;
          cle[np] = dx * dx + dy * dy + dz * dz; np++;
        }
      }
      api.total = np; me.visible = np > 0;
      if (np) {
        /* tri du plus loin au plus proche ; l’ordre d’avant est presque bon, le tri par insertion ne coûte presque rien */
        if (nOrdre !== np) { for (i = 0, j = 0; i < Math.max(nOrdre, MAXP) && j < np; i++) { if (i < MAXP && ordre[i] < np) ordre[j++] = ordre[i]; } if (j < np) for (i = 0; i < np; i++) ordre[i] = i; else for (i = np, k = np; i < MAXP; i++) ordre[i] = k++; nOrdre = np; }
        for (i = 1; i < np; i++) { k = ordre[i]; v = cle[k]; j = i - 1; while (j >= 0 && cle[ordre[j]] < v) { ordre[j + 1] = ordre[j]; j--; } ordre[j + 1] = k; }
        for (i = 0; i < np; i++) { k = ordre[i] * 4; o = i * 4; for (j = 0; j < 4; j++) { oc[o + j] = cen[k + j]; or[o + j] = rel[k + j]; on[o + j] = nua[k + j]; } }
        g.instanceCount = np; A.envoi(g.attributes.iC, np * 4); A.envoi(g.attributes.iR, np * 4); A.envoi(g.attributes.iN, np * 4);
      }
      /* couche continue */
      if (plein > .01 || uPortee && uS.uCouv.value > .002) {
        var b = A.met.base, h = b + EPAIS; k = lisse(.66, .86, A.met.nuages); uS.uCouv.value += uPortee && !tout ? borne(k - uS.uCouv.value, -.06 * dt, .06 * dt) : k - uS.uCouv.value; uS.uDerive.value.set(dec[0] * ech % 1500000, dec[1] * ech % 1500000);
        dessous.material.uniforms.uAlt.value = b; dessus.material.uniforms.uAlt.value = h; dessous.visible = c.y < b + 60; dessus.visible = c.y > h - 60;
        dn = Math.max(dn, uS.uCouv.value * lisse(b - 70, b + 50, c.y) * lisse(h + 70, h - 50, c.y) * 1.2);
      } else dessous.visible = dessus.visible = false;
      /* l’œil et l’avion tous deux au-dessus des nuages, ou tous deux dessous : aucun ne passe entre eux. L’avion dessine alors ses feux et ses traînées par-dessus (avion-modeles.js) */
      v = A.sujet; d.degage = Math.min(c.y, v.y) > sommet || Math.max(c.y, v.y) < pied;
      dn = borne(dn * 1.5, 0, 1); densite += (dn - densite) * (tout ? 1 : Math.min(1, dt * 5)); d.dansNuage = densite < .003 ? 0 : densite;
      voile.visible = densite > .01; uW.uK.value = densite * .97;
      if (voile.visible) { v = A.sujet; o = Math.sqrt((v.x - c.x) * (v.x - c.x) + (v.y - c.y) * (v.y - c.y) + (v.z - c.z) * (v.z - c.z)); uW.uLoin.value = o < 200 ? Math.max(34, o * 1.35 + 8) : 34; uW.uSol.value = Math.max(1, c.y - Math.max(0, M.hauteur(c.x, c.z))); }
      uW.uTeinte.value.copy(uN.uCime.value).multiplyScalar(.42 + .25 * Math.max(0, A.u.dSolDir.value.y)).add(A.tmpD.copy(A.u.dCiel.value).multiplyScalar(.85));
    };
    A.tmpD = new THREE.Color();
    api.octets = function () { return MAXP * 48 + (loin ? loin.geometry.attributes.iL.array.length : 0); };
    /* le monde a déjà décalé mNuages : on en repart, chaque nuage garde sa cellule et sa place au-dessus du sol */
    api.deplacer = function (dx, dz) {
      var nu = UM.mNuages && UM.mNuages.value, k, v; dec[0] += dx / ech; dec[1] += dz / ech;
      if (nu) for (k = 0; k < 2; k++) { v = k ? nu.y : nu.x; der[k] = v; tour[k] = Math.round(dec[k] - v); }
    };
    api.detruire = function () { base.dispose(); g.dispose(); gv.dispose(); };
    return api;
  }

  /* ================================================================== effets : fumées, feux, gerbes, largages, anneaux, balises… */

  /*
   * Toutes les particules tiennent dans un tampon fixe et partent en un seul appel : panneaux de la planche de volutes
   * (éclairés comme les nuages), étincelles et gouttes. Une particule : place, vitesse, âge, durée, taille de départ et
   * de fin, couleur, opacité, chaleur (lumière propre), genre (0 vapeur, 1 goutte ou étincelle), frottement, poussée.
   */
  function Particules(A) {
    var THREE = A.THREE, N = A.qualite === 'eco' ? 1100 : A.qualite === 'haute' ? 2600 : 1900, C = 20, D = new Float32Array(N * C), nb = 0, i;
    A.texNuage = A.texNuage || plancheVolutes(A);
    var a1 = new Float32Array(N * 4), a2 = new Float32Array(N * 4), a3 = new Float32Array(N * 4), ordre = new Uint16Array(N), cle = new Float32Array(N), nO = 0;
    var base = new THREE.BufferGeometry(); A.attributs(base, [['position', new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3]]); base.setIndex([0, 1, 2, 0, 2, 3]);
    var g = A.instances(base, [['iC', a1, 4, 1], ['iT', a2, 4, 1], ['iX', a3, 4, 1]], 0); [g.attributes.iC, g.attributes.iT, g.attributes.iX].forEach(function (a) { a.setUsage(THREE.DynamicDrawUsage); });
    var sg = solGL(A), uP = { uV0: { value: A.texNuage[0] }, uV1: { value: A.texNuage[1] } }, ku; for (ku in sg.u) uP[ku] = sg.u[ku];
    var mat = A.nuanceur({ u: uP,
      vs: [sg.src, 'varying vec2 vS; attribute vec4 iC; attribute vec4 iT; attribute vec4 iX; varying vec2 vQ; varying vec2 vU; flat varying vec4 vT; flat varying vec4 vX; flat varying vec3 vL; flat varying vec3 vH; varying vec3 vA; varying vec3 vB; flat varying float vF;', VOLUTE_VS,
        'void main() { vec3 p, x, y, z; float fl = step(1.2, iX.w) * step(iX.x, .5); panneau(iC.xyz, iC.w, mix(iX.z * 6.2832, (iX.z - .5) * .7, fl), p, x, y, z); p += y * position.y * iC.w * .75 * fl; vQ = position.xy; vU = case8(floor(iX.y), position.xy * .5 + .5); vT = iT; vX = iX;',
        '  vL = vec3(dot(dSolDir, x), dot(dSolDir, y), dot(dSolDir, z)); vH = vec3(x.y, y.y, z.y); vec3 r = p - dCam; float d = length(iC.xyz - dCam); vA = mTraverse(r, dCam.y); vB = mCielDe(normalize(r)) * (1. - vA);',
        '  float so = altSol(iC.xz, 0.); vS = vec2((p.y - so) / iC.w, iX.x); vF = iX.x > .5 ? 1. : smoothstep(iC.w * .35, iC.w * 1.1 + 1.5, d); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }'].join('\n'),
      fs: ['varying vec2 vS; varying vec2 vQ; varying vec2 vU; flat varying vec4 vT; flat varying vec4 vX; flat varying vec3 vL; flat varying vec3 vH; varying vec3 vA; varying vec3 vB; flat varying float vF;', VOLUTE_FS,
        'void main() { float op = floor(vT.a) / 255. * vF, ch = vX.w; vec3 c; float al;',
        '  if (vX.x > .5) { float r = dot(vQ, vQ); if (r > 1.) discard; al = (1. - r) * (1. - r) * op; c = vT.rgb * (dSolC * .55 + dCiel * .9) + vT.rgb * ch; gl_FragColor = vec4(c * vA + vB, al); }',
        '  else { vec4 a = texture2D(uV0, vU), b = texture2D(uV1, vU); al = a.a * op * smoothstep(-.05, .50, vS.x); if (al < .004) discard; vec3 l0 = a.rgb / a.a, l1 = b.rgb / a.a;',
        '    c = vT.rgb * (dSolC * six(l0, l1, vL) * .95 + dCiel * (six(l0, l1, vH) * .9 + .15) + dTerre * six(l0, l1, -vH) * .6);',
        '    if (ch > 0.) { float g = (a.b + b.r + l1.g * a.a) * .42, k = ch * smoothstep(.12, .75, g); float co = smoothstep(.95, .15, length(vQ)) * smoothstep(1.1, -.7, vQ.y); vec3 f = mix(vec3(.75, .045, .003), vec3(1., .22, .016), clamp(k * co * 1.5 - .10, 0., 1.)) * (.25 + k * co * 1.6) * mix(.36, 1.05, clamp(dot(dSolC, vec3(.4)), 0., 1.)); c = c * exp(-ch * 1.5) + f; al *= mix(1., smoothstep(.10 + .16 * (3. - min(ch, 3.)) + .22 * smoothstep(-.4, 1., vQ.y), .62, g), min(ch * .6, 1.)); }',
        '    gl_FragColor = vec4(c * vA + vB, al); }', FIN_OPACITE, '}'].join('\n') });
    var me = new THREE.Mesh(g, mat); me.frustumCulled = false; me.renderOrder = 50; me.name = 'particules'; me.visible = false; A.ajouter(me);
    var api = { nombre: function () { return nb; }, plein: function () { return nb / N; } }, hz = suite(31415);
    api.hasard = hz;
    /* genre 0 vapeur, 1 grain rond ; r, v, b linéaires ; op 0..1 ; ch chaleur ; fr frottement /s ; po poussée m/s² ; vent : part du vent suivie */
    api.naitre = function (x, y, z, vx, vy, vz, duree, t0, t1, r, v, b, op, ch, genre, fr, po, vent) {
      if (nb >= N) return -1;
      var o = nb++ * C; D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = vx; D[o + 4] = vy; D[o + 5] = vz; D[o + 6] = 0; D[o + 7] = duree; D[o + 8] = t0; D[o + 9] = t1; D[o + 10] = r; D[o + 11] = v; D[o + 12] = b; D[o + 13] = op; D[o + 14] = ch || 0; D[o + 15] = genre || 0; D[o + 16] = fr || 0; D[o + 17] = po || 0; D[o + 18] = vent === undefined ? 1 : vent; D[o + 19] = hz();
      return nb - 1;
    };
    api.maj = function (dt) {
      var i, j, k, o, q, c = A.cam, v = A.vent, n = 0, f, t, dx, dy, dz, a;
      for (i = 0; i < nb; i++) {
        o = i * C; D[o + 6] += dt;
        if (D[o + 6] >= D[o + 7]) { nb--; if (i < nb) for (j = 0, q = nb * C; j < C; j++) D[o + j] = D[q + j]; i--; continue; }
        f = Math.exp(-D[o + 16] * dt); t = D[o + 18]; dx = v.x * t; dz = v.z * t;
        D[o + 3] = dx + (D[o + 3] - dx) * f; D[o + 5] = dz + (D[o + 5] - dz) * f; D[o + 4] = D[o + 4] * f + D[o + 17] * dt;
        D[o] += D[o + 3] * dt; D[o + 1] += D[o + 4] * dt; D[o + 2] += D[o + 5] * dt;
      }
      me.visible = nb > 0; if (!nb) { nO = 0; return; }
      for (i = 0; i < nb; i++) { o = i * C; dx = D[o] - c.x; dy = D[o + 1] - c.y; dz = D[o + 2] - c.z; cle[i] = dx * dx + dy * dy + dz * dz; }
      if (nO !== nb) { for (i = 0, j = 0; i < nO; i++) if (ordre[i] < nb) ordre[j++] = ordre[i]; for (i = nO; i < nb; i++) ordre[j++] = i; if (j !== nb) for (i = 0; i < nb; i++) ordre[i] = i; nO = nb; }
      for (i = 1; i < nb; i++) { k = ordre[i]; f = cle[k]; j = i - 1; while (j >= 0 && cle[ordre[j]] < f) { ordre[j + 1] = ordre[j]; j--; } ordre[j + 1] = k; }
      for (i = 0; i < nb; i++) {
        o = ordre[i] * C; q = i * 4; t = D[o + 6] / D[o + 7]; a = D[o + 19];
        a1[q] = D[o]; a1[q + 1] = D[o + 1]; a1[q + 2] = D[o + 2]; a1[q + 3] = D[o + 8] + (D[o + 9] - D[o + 8]) * (D[o + 15] ? t : Math.sqrt(t));
        a2[q] = D[o + 10]; a2[q + 1] = D[o + 11]; a2[q + 2] = D[o + 12];
        a2[q + 3] = 255 * D[o + 13] * Math.min(1, t * (D[o + 15] ? 30 : 9)) * (1 - t) * (D[o + 15] ? 1 : 1.25 - .25 * t);
        a3[q] = D[o + 15]; a3[q + 1] = a * 8; a3[q + 2] = a * 7.3 % 1 + (a - .5) * D[o + 6] * .05; a3[q + 3] = D[o + 14] * Math.max(0, 1 - D[o + 6] * (D[o + 7] > 9 ? .55 : 1.3 / D[o + 7]));
      }
      n = nb * 4; g.instanceCount = nb; A.envoi(g.attributes.iC, n); A.envoi(g.attributes.iT, n); A.envoi(g.attributes.iX, n);
    };
    api.vider = function () { nb = 0; };
    api.deplacer = function (dx, dz) { for (var i = 0; i < nb; i++) { D[i * C] -= dx; D[i * C + 2] -= dz; } };
    api.octets = function () { return N * (48 + C * 4); };
    api.detruire = function () { base.dispose(); g.dispose(); };
    return api;
  }

  /* objets répétés, modifiables un à un (anneaux, pylônes, balises…) : un seul appel par famille */
  function Famille(A, geo, attributs, max, mat, ordre) {
    var THREE = A.THREE, f = { n: 0, max: max, d: [], libres: [] }, liste = attributs.map(function (a) { var t = new Float32Array(max * 4); f.d.push(t); return [a, t, 4, 1]; });
    f.g = A.instances(geo, liste, 0); f.m = new THREE.Mesh(f.g, mat); f.m.frustumCulled = false; f.m.visible = false; if (ordre) f.m.renderOrder = ordre; A.ajouter(f.m); f.objets = [];
    attributs.forEach(function (a) { f.g.attributes[a].setUsage(THREE.DynamicDrawUsage); });
    f.ajouter = function (o) { if (f.n >= max) return null; o.rang = f.n++; f.objets.push(o); f.sale = true; return o; };
    f.poser = function (o, k, a, b, c, d) { if (!o || o.rang < 0) return; var i = o.rang * 4, t = f.d[k]; t[i] = a; t[i + 1] = b; t[i + 2] = c; t[i + 3] = d; f.sale = true; };
    f.retirer = function (o) {
      if (!o || o.rang < 0) return; var d = f.objets[--f.n], k, j; f.objets.length = f.n;
      if (d !== o) { for (k = 0; k < f.d.length; k++) for (j = 0; j < 4; j++) f.d[k][o.rang * 4 + j] = f.d[k][d.rang * 4 + j]; d.rang = o.rang; f.objets[d.rang] = d; }
      o.rang = -1; f.sale = true;
    };
    f.maj = function () { if (!f.sale) return; f.sale = false; f.m.visible = f.n > 0; f.g.instanceCount = f.n; attributs.forEach(function (a) { A.envoi(f.g.attributes[a], Math.max(4, f.n * 4)); }); };
    f.deplacer = function (dx, dz) { for (var t = f.d[0], i = 0; i < f.n; i++) { t[i * 4] -= dx; t[i * 4 + 2] -= dz; } if (f.n) f.sale = true; };      // le premier attribut porte la place
    f.detruire = function () { f.g.dispose(); };
    return f;
  }

  function Effets(A, d) {
    var THREE = A.THREE, M = A.monde, P = Particules(A), al = P.hasard, emetteurs = [], feux = [], paras = [], largages = [], api = {};
    function v3(x, y, z) { return { x: x, y: y, z: z }; }
    function sol(x, z) { return Math.max(0, M.hauteur(x, z)); }
    function retirer(l, o) { var k = l.indexOf(o); if (k >= 0) l.splice(k, 1); }
    /* nombre d’émissions à faire ce pas-ci, avec report du reste */
    function debit(o, parSeconde, dt) { o.reste = (o.reste || 0) + parSeconde * dt; var n = Math.floor(o.reste); o.reste -= n; return Math.min(n, 12); }
    function loin(x, y, z) { var a = x - A.cam.x, b = y - A.cam.y, c = z - A.cam.z; return Math.sqrt(a * a + b * b + c * c); }

    /* ---- fumée : panache continu, poussé par le vent */
    d.fumee = function (o) {
      var c = coul(o.couleur === undefined ? '#e9e9ea' : typeof o.couleur === 'number' ? '#' + ('00000' + o.couleur.toString(16)).slice(-6) : o.couleur), e = { x: o.x, y: o.y, z: o.z, f: o.force === undefined ? 1 : o.force, c: c, on: true, reste: 0 };
      e.arreter = function () { e.on = false; retirer(emetteurs, e); }; emetteurs.push(e); return e;
    };
    function majFumee(e, dt) {
      var D = loin(e.x, e.y, e.z), n = debit(e, (D > 5000 ? 1.6 : 3.4) * Math.min(1.6, .6 + e.f * .5), dt), k, a, f = e.f, g; if (D > 14000) return;
      for (k = 0; k < n; k++) { a = al() * 6.28; g = .85 + .3 * al(); P.naitre(e.x + Math.cos(a) * 1.2 * f, e.y + .6, e.z + Math.sin(a) * 1.2 * f, Math.cos(a) * .7, 3.2 + 1.8 * al() * f, Math.sin(a) * .7, (9 + 5 * al()) * (.8 + .3 * f), 1.3 * f, (11 + 8 * al()) * f, e.c[0] * g, e.c[1] * g, e.c[2] * g, .72, 0, 0, .55, .75, 1); }
    }

    /* ---- feu de forêt */
    var solBrule = Famille(A, disque(), ['iP', 'iE'], 40, A.nuanceur({ u: solGL(A).u,
      vs: [solGL(A).src, 'attribute vec4 iP; attribute vec4 iE; varying vec2 vQ; flat varying vec4 vE; varying vec3 vR;', 'void main() { vQ = position.xz; vE = iE; vec3 p = vec3(iP.x + position.x * iP.w, 0., iP.z + position.z * iP.w); p.y = altSol(p.xz, iP.y); vR = p - dCam; vec4 m = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; vec4 c = projectionMatrix * vec4(m.xyz * .997, 1.); gl_Position.z = c.z / c.w * gl_Position.w; }'].join('\n'),
      fs: ['varying vec2 vQ; flat varying vec4 vE; varying vec3 vR;', 'void main() { float r = length(vQ), n = dBruit(vQ * 7. + vE.z) * .6 + dBruit(vQ * 19. + vE.z) * .4; float a = smoothstep(1., .55, r + .45 * (n - .5)); if (a < .01) discard;',
        /* cendre noire, braises vives sur le front, reflet orangé alentour */
        '  float br = smoothstep(.56, .76, n) * (.35 + .9 * dBruit(vQ * 5. + vec2(dTemps * .7, -dTemps * .4))) * smoothstep(1., .5, r) * vE.x; vec3 c = vec3(.030, .026, .023) * (dSolC + dCiel) * (.7 + .8 * n) + vec3(1., .20, .025) * br * mix(.8, 2.0, clamp(dot(dSolC, vec3(.4)), 0., 1.));',
        '  gl_FragColor = vec4(mBrume(c, vR, dCam.y), a * vE.y);', FIN_OPACITE, '}'].join('\n') }), -4);
    d.feu = function (o) {
      var f = { x: o.x, z: o.z, y: sol(o.x, o.z), rayon: o.rayon || 30, intensite: 1, on: true, vapeur: 0, eteint: 0, reste: 0, r2: 0, r3: 0 };
      f.rang0 = solBrule.ajouter({}); f.graine = al() * 50;
      /* q : litres d’eau reçus (ou une part entre 0 et 1 si q ≤ 1) ; rend l’intensité restante */
      f.eteindre = function (q) { var p = q <= 1 ? q : q / (f.rayon * 110); f.intensite = Math.max(0, f.intensite - p); f.vapeur = Math.min(1.5, f.vapeur + .35 + p); if (f.intensite < .06) f.intensite = 0; return f.intensite; };
      f.arreter = function () { f.on = false; solBrule.retirer(f.rang0); retirer(feux, f); };
      feux.push(f); return f;
    };
    function majFeu(f, dt) {
      var I = f.intensite, D = loin(f.x, f.y + 40, f.z), R = f.rayon * (.45 + .55 * I), k, n, a, r, x, z, y, gd = D > 9000 ? .5 : D > 4000 ? .75 : 1; if (D > 26000) return;
      if (I <= 0) f.eteint += dt; else f.eteint = 0;
      solBrule.poser(f.rang0, 0, f.x, f.y, f.z, f.rayon * 1.45); solBrule.poser(f.rang0, 1, I * (.7 + .3 * Math.sin(A.t * 7 + f.graine)), .88, f.graine, 0);
      if (I > 0) {
        if (D < 7000) for (k = debit(f, (16 + f.rayon * .75) * I * gd, dt); k > 0; k--) {        // flammes
          a = al() * 6.28; r = Math.sqrt(al()) * R; x = f.x + Math.cos(a) * r; z = f.z + Math.sin(a) * r; y = sol(x, z); n = 2.6 + f.rayon * .10 * (.4 + 1.1 * al());
          P.naitre(x, y + n * .55, z, 0, 5 + 5 * al(), 0, .75 + .55 * al(), n * .8, n * 1.35, .08, .06, .05, .95, 1.9 + 1.2 * al(), 0, .3, 5, .55);
          if (al() < .15 && D < 1800) P.naitre(x, y + 3, z, (al() - .5) * 6, 9 + 9 * al(), (al() - .5) * 6, 1.4 + 1.2 * al(), .16, .05, 1, .42, .10, 1, 5, 1, .5, 1.5, 1);
        }
        f.f2 = f.f2 || { reste: 0 };
        for (k = debit(f.f2, 5.4 * I * gd, dt); k > 0; k--) {                                 // fumée : noire et rousse au pied, grise et large en montant
          a = al() * 6.28; r = Math.sqrt(al()) * R * .8; x = f.x + Math.cos(a) * r; z = f.z + Math.sin(a) * r; n = .8 + .4 * al(); var so = al() < .35 ? .5 : 1;
          P.naitre(x, sol(x, z) + 7, z, 0, 9 + 5 * al(), 0, (18 + 10 * al()) * (.7 + .3 * I), f.rayon * .20 + 3, (f.rayon * .85 + 26) * (.7 + .5 * al()), .205 * n * so, .185 * n * so, .165 * n * so, .82, al() < .35 ? .26 : 0, 0, .34, 2.5, 1);
        }
      }
      if (f.vapeur > 0 || (f.eteint > 0 && f.eteint < 25)) {                                  // vapeur blanche après un largage, puis fumerolles
        f.f3 = f.f3 || { reste: 0 };
        for (k = debit(f.f3, f.vapeur > 0 ? 9 : 1.6 * (1 - f.eteint / 25), dt); k > 0; k--) { a = al() * 6.28; r = Math.sqrt(al()) * f.rayon; x = f.x + Math.cos(a) * r; z = f.z + Math.sin(a) * r; P.naitre(x, sol(x, z) + 2, z, 0, 5 + 4 * al(), 0, 5 + 5 * al(), 4, 15 + 9 * al(), .80, .81, .83, f.vapeur > 0 ? .75 : .30, 0, 0, .5, .8, 1); }
        f.vapeur = Math.max(0, f.vapeur - dt * .22);
      }
    }

    /* ---- gerbes, poussières, explosion */
    d.eclabousse = function (x, z, force, y) {              // y : le niveau de l’eau (un lac), 0 par défaut
      var f = borne(force === undefined ? 1 : force, .1, 3), n = Math.round(12 + 14 * f), k, a, r; y = (y || 0) + .2;
      for (k = 0; k < n; k++) {                        // une gerbe : jets serrés et hauts au centre, plus bas et plus larges autour
        a = al() * 6.28; r = al(); P.naitre(x + Math.cos(a) * r * .9 * f, y, z + Math.sin(a) * r * .9 * f, Math.cos(a) * (.6 + 3.6 * r) * f, (12 - 8 * r) * (.6 + .5 * al()) * Math.sqrt(f), Math.sin(a) * (.6 + 3.6 * r) * f, 1.0 + .8 * al(), .35 * f, (1.3 + 1.5 * al()) * f, .86, .91, .95, .62, 0, 0, .6, -9.8, .3);
      }
      for (k = 0; k < n * 1.4; k++) { a = al() * 6.28; P.naitre(x, y, z, Math.cos(a) * (3 + 8 * al()) * f, (6 + 9 * al()) * Math.sqrt(f), Math.sin(a) * (3 + 8 * al()) * f, 1 + .8 * al(), .10 + .16 * al() * f, .06, .9, .95, 1, .9, 0, 1, .25, -9.8, .1); }
      for (k = 0; k < 7; k++) { a = k / 7 * 6.28; P.naitre(x + Math.cos(a) * 2 * f, y, z + Math.sin(a) * 2 * f, Math.cos(a) * 2.4 * f, .15, Math.sin(a) * 2.4 * f, 2.6, 1.2 * f, 4.4 * f, .88, .92, .95, .42, 0, 0, 1.1, 0, .1); }
    };
    d.poussiere = function (x, y, z, force) {
      var f = borne(force === undefined ? 1 : force, .05, 3), s = M.sol ? M.sol(x, z).type : 'terre', dur = s === 'piste', eau = s === 'mer', c = dur ? [.62, .63, .65] : eau ? [.86, .91, .95] : s === 'herbe' ? [.42, .36, .24] : [.50, .40, .27], n = Math.round(3 + 5 * f), k, a;
      for (k = 0; k < n; k++) { a = al() * 6.28; P.naitre(x + (al() - .5) * 1.4, y + .25, z + (al() - .5) * 1.4, Math.cos(a) * 1.6 * f, .5 + 1.2 * al(), Math.sin(a) * 1.6 * f, dur ? 1.1 + .8 * al() : 2 + 1.8 * al(), .35 + .2 * f, (1.6 + 2.2 * al()) * (.6 + .6 * f), c[0], c[1], c[2], dur ? .50 : .55, 0, 0, 1.4, .25, .8); }
    };
    d.explosion = function (x, y, z) {
      var k, a, e, v;
      for (k = 0; k < 16; k++) { a = al() * 6.28; e = al() * 1.4; v = 5 + 9 * al(); P.naitre(x, y + 1.5, z, Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v + 3, Math.sin(a) * Math.cos(e) * v, .7 + .5 * al(), 2.2, 7 + 3 * al(), .16, .13, .11, .95, 3.2, 0, 2.2, 3, .3); }
      for (k = 0; k < 18; k++) { a = al() * 6.28; v = 3 + 7 * al(); P.naitre(x, y + 2, z, Math.cos(a) * v, 3 + 6 * al(), Math.sin(a) * v, 4 + 3 * al(), 3, 12 + 7 * al(), .20, .19, .18, .78, .4, 0, 1.2, 1.6, 1); }
      for (k = 0; k < 26; k++) { a = al() * 6.28; v = 10 + 18 * al(); P.naitre(x, y + 1.5, z, Math.cos(a) * v, 8 + 14 * al(), Math.sin(a) * v, 1 + 1.1 * al(), .22, .06, 1, .55, .16, 1, 6, 1, .5, -9.8, .2); }
    };

    /* ---- largage d’eau : une nappe qui se déchire en tombant, puis la vapeur */
    d.largageEau = function (o) {
      var l = { x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, litres: o.litres || 3000, t: 0, fini: false, impact: null, reste: 0 };
      l.duree = borne(l.litres / 3500, .7, 2.6); l.v0 = v3(l.vx, l.vy, l.vz); l.x0 = l.x; l.y0 = l.y; l.z0 = l.z;
      /* l’eau suit une chute freinée : la vitesse horizontale s’amortit, la chute plafonne à 24 m/s */
      l.suivre = function (x, y, z) { l.x0 = x; l.y0 = y; l.z0 = z; l.suivi = true; };     // facultatif : point de sortie si l’avion manœuvre
      largages.push(l); return l;
    };
    function majLargage(l, dt) {
      l.t += dt; var k, n, y, a, u;
      if (l.t < l.duree) {
        if (!l.suivi) { l.x0 += l.v0.x * dt; l.y0 += l.v0.y * dt; l.z0 += l.v0.z * dt; }
        n = debit(l, 64, dt);
        for (k = 0; k < n; k++) {
          u = al() * dt; a = al(); var ax = l.x0 - l.v0.x * u + (al() - .5) * 2, ay = l.y0 - 1.5 - al(), az = l.z0 - l.v0.z * u + (al() - .5) * 2, fr = .72 + .24 * a;
          /* rideau : le cœur tombe vite et serré, les bords s’effilochent en brume */
          P.naitre(ax, ay, az, l.v0.x * fr, l.v0.y - 3 - 5 * a, l.v0.z * fr, 2.4 + 1.8 * al(), 1.1, 4.2 + 4.5 * (1 - a), .80, .88, .95, .34 + .30 * a, 0, 0, .75, -14, .5);
          P.naitre(ax, ay, az, l.v0.x * fr + (al() - .5) * 7, l.v0.y - 4 - 6 * al(), l.v0.z * fr + (al() - .5) * 7, 3.0, .30, .20, .86, .93, 1, .85, 0, 1, .45, -10, .2);
          if (k & 1) P.naitre(ax, ay - 1, az, l.v0.x * fr + (al() - .5) * 5, l.v0.y - 6 - 6 * al(), l.v0.z * fr + (al() - .5) * 5, 3.0, .42, .26, .86, .93, 1, .8, 0, 1, .5, -10, .2);
        }
      }
      /* la goutte moyenne du front : c’est elle qui dit où et quand l’eau touche */
      a = Math.exp(-.75 * dt); l.vx *= a; l.vz *= a; l.vy = l.vy * a - 13 * dt; l.x += l.vx * dt; l.y += l.vy * dt; l.z += l.vz * dt; y = sol(l.x, l.z);
      if (!l.impact && l.y <= y + 1) {
        l.impact = { x: l.x + l.v0.x * l.duree * .5, z: l.z + l.v0.z * l.duree * .5, y: y, rayon: 14 + Math.sqrt(l.litres) * .22, longueur: Math.sqrt(l.v0.x * l.v0.x + l.v0.z * l.v0.z) * l.duree, litres: l.litres, dx: l.v0.x, dz: l.v0.z, x0: l.x, z0: l.z }; l.t1 = l.t;
      }
      if (l.impact) { n = l.t - l.t1; if (n < l.duree) for (k = debit(l, 26, dt); k > 0; k--) { a = l.x + 0; u = Math.sqrt(al()) * 9; a = al() * 6.28; var px = l.impact.x0 + l.v0.x * n + Math.cos(a) * u, pz = l.impact.z0 + l.v0.z * n + Math.sin(a) * u; P.naitre(px, sol(px, pz) + 1.5, pz, Math.cos(a) * 3, 2.4 + 2 * al(), Math.sin(a) * 3, 2.4 + 2 * al(), 3, 9 + 5 * al(), .84, .89, .93, .55, 0, 0, 1.1, 0, .6); } else { l.fini = true; retirer(largages, l); } l.y = y; l.vy = 0; }
      if (l.t > 40) { l.fini = true; retirer(largages, l); }
    }
    /* eau reçue par un feu pour un largage (litres) : part de la traînée qui recouvre le foyer */
    d.arrosage = function (l, f) {
      var i = l.impact; if (!i) return 0; var v = Math.sqrt(i.dx * i.dx + i.dz * i.dz) || 1, ux = i.dx / v, uz = i.dz / v, a = (f.x - i.x0) * ux + (f.z - i.z0) * uz, b = Math.abs((f.x - i.x0) * -uz + (f.z - i.z0) * ux), r = f.rayon + i.rayon * .5;
      if (b > r) return 0; var c = Math.sqrt(r * r - b * b), t0 = Math.max(0, a - c), t1 = Math.min(Math.max(i.longueur, 1), a + c); return t1 <= t0 ? 0 : i.litres * (t1 - t0) / Math.max(i.longueur, 1) * (1 - .4 * b / r);
    };

    /* ---- parachute et colis */
    var mv = new Maq(), s1, s2; (function () {
      var n = 10, m = 5, R = 3.2, k, j, a0, a1, e0, e1; function pt(a, e) { return [Math.cos(a) * Math.sin(e) * R, Math.cos(e) * R * .72 + 5.6, Math.sin(a) * Math.sin(e) * R]; }
      for (k = 0; k < n; k++) for (j = 0; j < m; j++) { a0 = k / n * 6.2832; a1 = (k + 1) / n * 6.2832; e0 = j / m * 1.72; e1 = (j + 1) / m * 1.72; s1 = mv.k; if (j) mv.face(pt(a0, e0), pt(a1, e0), pt(a1, e1), pt(a0, e1), k & 1 ? '#ffffff' : '#f06a1d'); else mv.face(pt(a0, e0), pt(a1, e1), pt(a0, e1), null, k & 1 ? '#ffffff' : '#f06a1d'); }
      for (k = 0; k < n; k += 2) { a0 = k / n * 6.2832; s2 = pt(a0, 1.72); mv.face([0, 1.1, 0], s2, [s2[0] * .985, s2[1], s2[2] * .985 + .05], null, '#d8d8d8'); }
      mv.boite(0, 0, 0, 1.25, 1.0, 1.25, '#8a5a2b', 0, '#a06a35'); mv.boite(0, -.02, 0, .22, 1.06, 1.29, '#e9e4d6'); mv.boite(0, -.02, 0, 1.29, 1.06, .22, '#e9e4d6');
    })();
    var gPara = mv.geometrie(A), nVoile = mv.k; void nVoile;
    var voiles = Famille(A, gPara, ['iP', 'iE'], 12, matMaq(A, true, {}, { double: true, cle: A.europe ? 'para-e' : 'para', vm: ' float dehors = step(1.2, position.y); q.xz = mix(q.xz, q.xz * iE.y, dehors); q.y = mix(q.y, 1.1 + (q.y - 1.1) * iE.z, dehors); q.x += dehors * sin(dTemps * 1.7 + ' + phase(A, 'iP.x') + ') * .02 * q.y;' }));
    d.parachute = function (o) {
      var p = { pos: v3(o.x, o.y, o.z), vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, pose: false, t: 0, aLaMain: false, cap: al() * 6.28 };
      p.rang0 = voiles.ajouter({});
      /* le jeu peut l’avancer lui-même ; sinon d.maj s’en charge */
      p.maj = function (dt) { p.aLaMain = true; avancerPara(p, dt); return p; };
      p.retirer = function () { voiles.retirer(p.rang0); retirer(paras, p); };
      paras.push(p); return p;
    };
    function avancerPara(p, dt) {
      p.t += dt; var ou = lisse(.9, 2.6, p.t), v = A.vent, y = sol(p.pos.x, p.pos.z), fr, vt, eau;
      if (!p.pose) {
        fr = Math.exp(-(.10 + 1.5 * ou) * dt); vt = melange(-60, -5.6, ou); p.vx = v.x * ou + (p.vx - v.x * ou) * fr; p.vz = v.z * ou + (p.vz - v.z * ou) * fr;
        p.vy = ou > .02 ? vt + (p.vy - vt) * Math.exp(-(.3 + 2.4 * ou) * dt) : p.vy - 9.8 * dt;
        p.pos.x += p.vx * dt; p.pos.y += p.vy * dt; p.pos.z += p.vz * dt;
        if (p.pos.y <= y) { p.pos.y = y; p.pose = true; p.tp = p.t; eau = M.sol && M.sol(p.pos.x, p.pos.z); p.eau = !!eau && eau.type === 'mer'; if (p.eau) d.eclabousse(p.pos.x, p.pos.z, .5, A.europe && eau.y); else d.poussiere(p.pos.x, y, p.pos.z, .7); }
      }
      var ch = p.pose ? lisse(0, 2.4, p.t - p.tp) : 0;
      voiles.poser(p.rang0, 0, p.pos.x, p.pos.y, p.pos.z, p.cap); voiles.poser(p.rang0, 1, 1, melange(.10, 1, ou) * (1 + .35 * ch), melange(.75, 1, ou) * (1 - .86 * ch), 0);
    }

    /* ---- anneaux de guidage : tore fin, lumineux, flux qui tourne ; celui qui vient est vif, les suivants pâles */
    var tore = new THREE.TorusGeometry(1, .026, 8, 72), anneaux = Famille(A, tore, ['iP', 'iE', 'iF'], 64, A.nuanceur({ side: THREE.DoubleSide,
      vs: ['attribute vec3 normal2; attribute vec4 iP; attribute vec4 iE; attribute vec4 iF; varying vec3 vN; varying vec3 vR; flat varying vec4 vE; varying float vA; flat varying vec4 vF;',
        'void main() { float c = cos(iE.x), s = sin(iE.x), cp = cos(iE.y), sp = sin(iE.y); vec3 ax = vec3(c, 0., s), av = vec3(s * cp, sp, -c * cp), ay = cross(ax, av);',
        '  float d = length(iP.xyz - dCam), gros = max(1., 1.6 * d / (dPx * iP.w * .026)); vec3 q = position, m = vec3(normalize(q.xy + 1e-5), 0.); q = m + (q - m) * min(gros, 5.) * iF.y; float R = iP.w * iF.z;',
        '  vec3 p = iP.xyz + (ax * q.x + ay * q.y + av * q.z) * R; vec3 n = normalize(q - m); vN = ax * n.x + ay * n.y + av * n.z; vR = p - dCam; vE = iE; vF = iF; vA = atan(position.y, position.x) / 6.2832; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }'].join('\n').replace('attribute vec3 normal2; ', ''),
      fs: ['varying vec3 vN; varying vec3 vR; flat varying vec4 vE; varying float vA; flat varying vec4 vF;',
        'void main() { vec3 v = normalize(vR); float fr = 1. - abs(dot(normalize(vN), v)); float f = fract(vA * 3. - dTemps * .55), flux = smoothstep(.55, 1., f) * smoothstep(1., .97, f);',
        '  vec3 vif = vec3(.075, .53, 1.), pro = vec3(.010, .10, .57), ok = vec3(.10, .85, .36); vec3 b = vE.z < .5 ? vif : vE.z < 1.5 ? pro * 1.6 : ok; float a = vF.x;',
        '  vec3 c = b * (1.05 + .5 * sin(dTemps * 4.) * step(vE.z, .5)) + vec3(1.) * (flux * (vE.z < .5 ? 1.3 : .5) + fr * fr * .35); gl_FragColor = vec4(mix(mCielDe(v), c, mTraverse(vR * .5, dCam.y)), a);', FIN_OPACITE, '}'].join('\n') }), 70);
    var ETATS = { prochain: 0, suivant: 1, passe: 2 }, listeAnneaux = [];
    d.anneau = function (o) {
      var a = { x: o.x, y: o.y, z: o.z, cap: (o.cap || 0) * RAD, pente: (o.pente || 0) * RAD, rayon: o.rayon || 30, e: 1, op: 0, gr: 1, ech: 1, t: 0 };
      a.rang0 = anneaux.ajouter({});
      a.etat = function (s) { if (s === undefined) return a.nom; a.nom = s; a.e = ETATS[s] === undefined ? 1 : ETATS[s]; a.t = 0; return a; };
      a.retirer = function () { anneaux.retirer(a.rang0); retirer(listeAnneaux, a); };
      a.etat(o.etat || 'suivant'); listeAnneaux.push(a); return a;
    };
    function majAnneau(a, dt) {
      a.t += dt; var op = a.e === 0 ? .96 : a.e === 1 ? .42 : Math.max(0, .95 * (1 - a.t / .8)), k = Math.min(1, dt * 6);
      a.op += (op - a.op) * (a.e === 2 ? Math.min(1, dt * 14) : k); a.gr += ((a.e === 0 ? 1.5 : 1) - a.gr) * k; a.ech = a.e === 2 ? 1 + .5 * lisse(0, .8, a.t) : 1;
      anneaux.poser(a.rang0, 0, a.x, a.y, a.z, a.rayon); anneaux.poser(a.rang0, 1, a.cap, a.pente, a.e, 0); anneaux.poser(a.rang0, 2, a.op, a.gr, a.ech, 0);
    }

    /* ---- pylônes gonflables : cône souple à bandes, tenu par trois sangles, qui ploie un peu dans le vent */
    var mp = new Maq(), bandes = 7; (function () { var k, r0, r1; for (k = 0; k < bandes; k++) { r0 = melange(.155, .045, Math.pow(k / bandes, .8)); r1 = melange(.155, .045, Math.pow((k + 1) / bandes, .8)); mp.tour(0, 0, 0, [[k / bandes, r0 * .97], [(k + .15) / bandes, r0 * 1.02], [(k + .85) / bandes, r1 * 1.03], [(k + 1) / bandes, r1 * .97]], 14, 'y', k & 1 ? '#f5f5f2' : [1, 1, 1]); if (!(k & 1)) for (r0 = mp.k - 60; r0 < mp.k; r0++) mp.c[r0 * 4 + 3] = -1; }
      mp.tour(0, 0, 0, [[.97, .046, '#f5f5f2'], [1.01, .030, '#f5f5f2'], [1.02, .002, '#f5f5f2']], 14, 'y', '#f5f5f2'); mp.tour(0, 0, 0, [[0, .19, '#33373c'], [.02, .19, '#33373c'], [.022, .15, '#33373c']], 14, 'y', '#33373c'); })();
    var pylones = Famille(A, mp.geometrie(A), ['iP', 'iE'], 48, matMaq(A, true, {}, { cle: A.europe ? 'pylone-e' : 'pylone', vm: ' q.xz += q.y * q.y / iE.x * vec2(sin(dTemps * 1.3 + ' + phase(A, 'iP.x') + '), cos(dTemps * 1.1 + ' + phase(A, 'iP.z') + ')) * .018;' })), listeP = [];
    d.pylone = function (o) {
      var c = coul(o.couleur || '#e8322a'), h = o.hauteur || 25, p = { x: o.x, z: o.z, y: sol(o.x, o.z), hauteur: h };
      p.rang0 = pylones.ajouter({}); pylones.poser(p.rang0, 0, p.x, p.y - .1, p.z, hache(o.x, o.z) * 6); pylones.poser(p.rang0, 1, h, c[0], c[1], c[2]);
      p.retirer = function () { pylones.retirer(p.rang0); retirer(listeP, p); }; listeP.push(p); return p;
    };

    /* ---- balise : cercle au sol qui épouse le relief, et colonne de lumière visible de loin */
    var gBal = (function () { var p = [], ix = [], n = 72, k, j, y = [0, .02, .10, .3, 1]; for (k = 0; k <= n; k++) { var a = k / n * 6.2832; p.push(Math.cos(a) * .84, -1, Math.sin(a) * .84, Math.cos(a), -1, Math.sin(a), Math.cos(a) * 1.04, -1, Math.sin(a) * 1.04); }
      for (k = 0; k < n; k++) for (j = 0; j < 2; j++) { var a0 = k * 3 + j, b0 = a0 + 3; ix.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
      var o = p.length / 3; for (k = 0; k <= n; k++) for (j = 0; j < 5; j++) p.push(Math.cos(k / n * 6.2832), y[j], Math.sin(k / n * 6.2832)); for (k = 0; k < n; k++) for (j = 0; j < 4; j++) { a0 = o + k * 5 + j; ix.push(a0, a0 + 1, a0 + 5, a0 + 1, a0 + 6, a0 + 5); }
      var g = new THREE.BufferGeometry(); A.attributs(g, [['position', new Float32Array(p), 3]]); g.setIndex(ix); return g; })();
    var balises = Famille(A, gBal, ['iP', 'iE'], 24, A.nuanceur({ additif: true, side: THREE.DoubleSide, u: solGL(A).u,
      vs: [solGL(A).src, 'attribute vec4 iP; attribute vec4 iE; varying vec3 vC; varying vec4 vK; varying vec3 vR; varying float vF;',
        'void main() { vec3 p; vF = 1.; float D = length(iP.xz - dCam.xz); if (position.y < -.5) { p = vec3(iP.x + position.x * iP.w, 0., iP.z + position.z * iP.w); p.y = altSol(p.xz, iP.y) + .3; vK = vec4(length(position.xz), 0., atan(position.z, position.x), 1.); }',
        '  else { float r = max(iP.w * .5, D * .0045), h = 340. + D * .06; p = iP.xyz + vec3(position.x * r, position.y * h, position.z * r); vK = vec4(1., position.y, atan(position.z, position.x), 0.); vec2 e = normalize(dCam.xz - iP.xz + .001); vF = dot(e, position.xz); }',
        '  vR = p - dCam; vC = iE.rgb; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); if (position.y < -.5) { vec4 c = projectionMatrix * vec4((viewMatrix * vec4(p, 1.)).xyz * .996, 1.); gl_Position.z = c.z / c.w * gl_Position.w; } }'].join('\n'),
      fs: ['varying vec3 vC; varying vec4 vK; varying vec3 vR; varying float vF;', 'void main() { float i; if (vK.w > .5) { float a = smoothstep(.84, .97, vK.x) * smoothstep(1.04, 1., vK.x), t = creneau(vK.z / 6.2832 * 12. + dTemps * .25, .6, fwidth(vK.z) * 2.); i = a * (.35 + .9 * t); }',
        '  else i = pow(1. - vK.y, 1.6) * vF * vF * vF * vF * (.26 + .06 * sin(dTemps * 2.4 - vK.y * 40.)) * smoothstep(0., .01, vK.y) * smoothstep(8., 60., length(vR)); vec3 c = mix(vC, vec3(1.), .18) * i * mix(1.15, .8, dNuit) * mTraverse(vR, dCam.y); gl_FragColor = vec4(c, 1.); }'].join('\n') }), 71);
    d.balise = function (o) { var c = coul(o.couleur || '#4cc3ff'), b = { x: o.x, z: o.z, rayon: o.rayon || 40 }; b.rang0 = balises.ajouter({}); balises.poser(b.rang0, 0, o.x, sol(o.x, o.z), o.z, b.rayon); balises.poser(b.rang0, 1, c[0], c[1], c[2], 0); b.retirer = function () { balises.retirer(b.rang0); }; return b; };

    /* ---- radeau de survie et fusée de détresse */
    var mr = new Maq(); mr.tour(0, .36, 0, [[-.36, 1.25], [-.18, 1.62], [.05, 1.66], [.28, 1.5], [.30, 1.15], [-.05, 1.02]], 12, 'y', '#f2701c'); mr.tour(0, .28, 0, [[0, 1.05], [.01, .01]], 12, 'y', '#23262a');
    mr.face([-1.2, .6, -1], [0, 1.75, -.15], [1.2, .6, -1], null, '#ffb020'); mr.face([1.2, .6, -1], [0, 1.75, -.15], [1.25, .6, .55], null, '#ffa21a'); mr.face([0, 1.75, -.15], [-1.2, .6, -1], [-1.25, .6, .55], null, '#ffa21a'); mr.boite(.25, .5, .5, .42, .62, .30, '#c62a2a'); mr.boite(.25, 1.1, .5, .24, .26, .24, '#d8a583'); mr.boite(-.45, .5, .35, .42, .58, .30, '#e8c020'); mr.boite(-.45, 1.06, .35, .24, .26, .24, '#c08a66');
    var radeaux = Famille(A, mr.geometrie(A), ['iP', 'iE'], 8, matMaq(A, true, {}, { double: true, cle: 'radeau' })), listeR = [], fusees = [], fanal = { p: new Float32Array(8 * 3), a: new Float32Array(8 * 4) };
    d.radeau = function (o) {
      var r = { x: o.x, z: o.z, pos: v3(o.x, 0, o.z), cap: al() * 6.28, y: 0 }; r.rang0 = radeaux.ajouter({}); listeR.push(r);
      r.fusee = function () { if (fusees.length < 8) fusees.push({ x: r.pos.x, y: r.pos.y + 1.6, z: r.pos.z, vy: 62, t: 0, r1: { reste: 0 }, f: .85 + .3 * al() }); return r; };
      r.retirer = function () { radeaux.retirer(r.rang0); retirer(listeR, r); }; return r;
    };
    var gfu = new THREE.BufferGeometry(); A.attributs(gfu, [['position', fanal.p, 3], ['aL', fanal.a, 4]]); var ptF = new THREE.Points(gfu, A.points('fusees', 'attribute vec4 aL; void feu(out vec3 p, out vec3 c, out float t, out float e) { p = position; c = aL.rgb; t = 3.4; e = aL.a; }', {})); ptF.frustumCulled = false; ptF.renderOrder = 72; ptF.visible = false; A.ajouter(ptF);
    function majFusees(dt) {
      var k, f, v = A.vent, n, e;
      for (k = 0; k < fusees.length; k++) {
        f = fusees[k]; f.t += dt; if (f.t < 3.2) { f.vy -= 15 * dt; } else f.vy += (-3.2 - f.vy) * Math.min(1, dt * 1.5); f.y += f.vy * dt; f.x += v.x * dt * (f.t < 3.2 ? .4 : 1); f.z += v.z * dt * (f.t < 3.2 ? .4 : 1);
        for (n = debit(f.r1, f.t < 3.2 ? 22 : 7, dt); n > 0; n--) P.naitre(f.x, f.y - (f.t < 3.2 ? f.vy * dt * al() : -1), f.z, 0, f.t < 3.2 ? 2 : 1, 0, 5 + 3 * al(), .22, 1.7 + 1.2 * al(), f.t < 3.2 ? .85 : .95, f.t < 3.2 ? .60 : .40, f.t < 3.2 ? .55 : .35, .42, 0, 0, .9, .1, 1);
        if (f.t > 34 || f.y < 0) { fusees.splice(k--, 1); }
      }
      n = Math.min(8, fusees.length); ptF.visible = n > 0; if (!n) return;
      for (k = 0; k < n; k++) { f = fusees[k]; e = (f.t < 3.2 ? 1.1 : 2.6) * (.85 + .15 * Math.sin(f.t * 41)) * lisse(34, 30, f.t); fanal.p[k * 3] = f.x; fanal.p[k * 3 + 1] = f.y; fanal.p[k * 3 + 2] = f.z; fanal.a[k * 4] = 1; fanal.a[k * 4 + 1] = .10; fanal.a[k * 4 + 2] = .05; fanal.a[k * 4 + 3] = e; }
      gfu.setDrawRange(0, n); A.envoi(gfu.attributes.position, n * 3); A.envoi(gfu.attributes.aL, n * 4);
    }

    /* ---- à chaque image */
    api.maj = function (dt) {
      var k; dt = Math.min(dt, .1);
      for (k = emetteurs.length - 1; k >= 0; k--) majFumee(emetteurs[k], dt);
      for (k = feux.length - 1; k >= 0; k--) majFeu(feux[k], dt);
      for (k = largages.length - 1; k >= 0; k--) majLargage(largages[k], dt);
      for (k = paras.length - 1; k >= 0; k--) if (!paras[k].aLaMain) avancerPara(paras[k], dt);
      for (k = listeAnneaux.length - 1; k >= 0; k--) majAnneau(listeAnneaux[k], dt);
      for (k = listeR.length - 1; k >= 0; k--) { var r = listeR[k], h = A.met.houle; r.pos.y = -.10 + (.10 + .35 * h) * Math.sin(A.t * 1.1 + r.x) + .08 * Math.sin(A.t * 2.3 + r.z); radeaux.poser(r.rang0, 0, r.pos.x, r.pos.y, r.pos.z, r.cap + .2 * Math.sin(A.t * .3)); radeaux.poser(r.rang0, 1, 1, 1, .5, .1); }
      majFusees(dt); P.maj(dt);
      solBrule.maj(); voiles.maj(); anneaux.maj(); pylones.maj(); balises.maj(); radeaux.maj();
      api.total = P.nombre();
    };
    var res = { type: 'pylone', haut: 0 };
    api.obstacle = function (x, y, z, r) {
      var k, p, dx, dz, h, q; for (k = 0; k < listeP.length; k++) { p = listeP[k]; dx = x - p.x; dz = z - p.z; h = y - p.y; if (h - r > p.hauteur) continue; q = p.hauteur * melange(.155, .045, borne(h / p.hauteur, 0, 1)) + r; if (dx * dx + dz * dz < q * q) { res.haut = p.y + p.hauteur; return res; } }
      return null;
    };
    api.total = 0;
    api.octets = P.octets; api.particules = P; A.particules = P; d.particules = P;
    api.deplacer = function (dx, dz) {
      function recule(o) { o.x -= dx; o.z -= dz; }
      emetteurs.forEach(recule); feux.forEach(recule); listeAnneaux.forEach(recule); listeP.forEach(recule); fusees.forEach(recule);
      paras.forEach(function (p) { recule(p.pos); }); listeR.forEach(function (r) { recule(r.pos); });         // r.x, r.z : la phase de sa houle
      largages.forEach(function (l) { recule(l); l.x0 -= dx; l.z0 -= dz; if (l.impact) { recule(l.impact); l.impact.x0 -= dx; l.impact.z0 -= dz; } });
      [solBrule, voiles, anneaux, pylones, balises, radeaux].forEach(function (f) { f.deplacer(dx, dz); }); P.deplacer(dx, dz);
    };
    api.detruire = function () { P.detruire(); [solBrule, voiles, anneaux, pylones, balises, radeaux].forEach(function (f) { f.detruire(); }); gfu.dispose(); tore.dispose(); gBal.dispose(); emetteurs.length = feux.length = largages.length = paras.length = fusees.length = 0; };
    /* disque plat à anneaux, à draper sur le relief */
    function disque() { var p = [0, 0, 0], ix = [], n = 24, m = 4, k, j; for (j = 1; j <= m; j++) for (k = 0; k < n; k++) p.push(Math.cos(k / n * 6.2832) * j / m, 0, Math.sin(k / n * 6.2832) * j / m); for (k = 0; k < n; k++) ix.push(0, 1 + (k + 1) % n, 1 + k); for (j = 0; j < m - 1; j++) for (k = 0; k < n; k++) { var a = 1 + j * n + k, b = 1 + j * n + (k + 1) % n; ix.push(a, b, a + n, b, b + n, a + n); } var g = new THREE.BufferGeometry(); A.attributs(g, [['position', new Float32Array(p), 3]]); g.setIndex(ix); return A.garder(g); }
    return api;
  }

  /* ================================================================== bateaux */
  /* 2 623 bateaux à quai ou au mouillage, relevés sur la photo aérienne (taches claires et allongées posées sur l’eau) :
     x et z en mètres depuis le coin de la zone (16 bits), longueur (m), cap (256 = 180°), l’un après l’autre par colonnes. */
  var AMARRES = [
    'dyGiIMgg0CC3IJkgziDfIJkgKyFZIY0gTSE5IBkgJyBqIGchXiEJIGEgASGcIBwhHyAmII4gYCHQILEghSBcIXQgxyB7IQIgiCB4IEkgESAYIE0gHyF6IQggOyAYIEwgMiAhIOsgtyDYIMogJSHWILsgESG7IFMhqyDwIKEgciCFIJQg6iBH',
    'IHMg7CAzICwgPSBRIM4g3CCkIF4grSAqIKEgiSC/IBQgkSCjIHYhcyCHIGggdyAqIFIgICBMIGAgYyBRIDkgHCBWIDogbCDwHzwgXiBvICog7B9FIAQgJyBVIBcg6R8KICog/h/0H3khXiErISUhVyE+ITohTSEzIRAhBSF4IVoh6iA5IR4h',
    'byFPIWYhKCHrIEYhDCFYITshEiFzIUYhJyFuISEhPCFnITIhYSFcIU8hRCFLIUghQiEkISkhMyEmIS0hKiFFIWMhpCKNIXUijiGNIXoifiJSIngiTCKFIXciaCJ1IokiwiKKIYMhlyHUIuQiiSK7Idsi4yL+ItAjuSO1I78jxiM5IysjvCNJ',
    'I7kjPSOwIxkjRiMkI2ojBiOkIzAjaCNlI50jziOYIw4j8CKOI7cjwyMbI0Ej/CIrI80jDyPdIhoj6yJNIyYjWyOhI14jZCO4I5sjPiOYI8YjUiOfI/Ii0CKjI9YiMSOoIxgjBSPjIrojQiPxIsMiBSM+I6Aj0yIMI4Ij6iIiI/4igSMiIwUj',
    '5CIEI6gi+iJWI00j8yJOI/IiOiM0I+QiJCPOIskiICP1IssiDiMFI/siliHAIaAhfSHBIb8hkyGHIbQhgiGjIZchfiEYIh4jCSMlIzUljCUnJTclSyX5I+oj8SMdJP0jEyTeI/Mj3yPzI9gj1iPbI+Ij2yOEJJQkmCbEJtAmnib4JtQm3Cbj',
    'JvMmzib3JtMmAyfXJsom9SbnJpA4sDhvOKI4VTjLOEU4xjiLOHQ49DfXOBI4yji1N4040TdsONU3WDiFN6o3TDgYOMY4uTdeONg3qzciODo4xTgROAM4tDfpN9k3rzd4ONk4ZzjMOJY3JzgXOP03AzjrN284sDjQN9o4ozfQOD04pTeMOEM4',
    '0zfdOHU4rDdVONk45Tj4N9g4rzdJOB44eTiwN+Y4lDh/OEw4szeAOOs35DiTOLQ3DTiqN5Q4EDiDODU4YThRONw44TfuNyY4tjdTOAM4Eji/Nys4/jcHOMg4wzcsOBc43Di7N7A47zceOCs45zfdN/43BDicOA84tzg/OJ44FDiqOEM4Vzgp',
    'OLQ4UTg2OEE4UjjBOLo4yji9OL44VjhGOEU4WDhOOEw4dTivOL44pjgSOPI58znuOPI4CDn4OGI6HjtKO8E8Qj2cPWg9Zz1uPWE9fD1+PYQ9hj2KPWg9Iz5cPoY+TT6TPuw9DD4+Pl4+Tz6VPi4+QD5SPn0+Cz6cPgw+PT5JPlM+Yz50PoA+',
    'jD5EPgk+BD5CPgI+RT4CPgM+/z1IPvY9/T3xPUA+9D1APvY97z0uPno+kD4tPuw9kD7rPWQ+5j15Png+ZD5wPow+5T3mPSQ+cj5APic+jD5kPuE9ZT5mPoo+cz48Ptw91D08PmY+Oj5yPiU+0j0EPtk9Ij4iPjg+OD6kPSM+Vj5UPs09JD42',
    'PlU+Uj4iPhU+UD4PPgo+qz0OPg4+rj0UPhU+pD0VPuw9+z24PQE+sT1NP24/YT9cP00/aD9cP/E+6T74Pik/1j4kPwA/Oz86P2w+nD/yP+0/wT/tPzdBR0EBQSNBVkFKQdRAFULCQQRAGUARQC1AMUB8QDJCy0GfQLhBmkHPQT5Ae0BNQFZA',
    'XkD/P0RAFkHuQbRBHELGQBpBPEQRQ8dCOEO7QuJC3kLJQqtCzUPFQ+FDzUPgQ3dE8kKWQ7JD0EKgQ4dCvEJJQ6ZC4kJQQrZCn0L7QpBD00KpQrNCp0N0RbVEz0RuRYFFC0YNRdZErUV1SGZITUhKSCVJlEt+S55LdUtoS4NLHksFS4FLFksz',
    'S+xKakvsSotLM0sNS/5KNEsTS6xL1EqRS+tK5kpMSwZLl0vrShxLkktUS6BKQksgS+RKUEtwS9pK5EpJSyZLgEt1S1xLyEpNS+ZKhkuVSh1LfUv9SqpKLEuPS7lKH0v8Sr1KK0v9SsNKeUuoS5tL10rhSmdLDkvpSt9KkUp+SvJJ/kkMSolL',
    '0EkdSqlLK0qeS6pLkUl7TGtMSkxnTIBMWEwuTBNMMkxkTJNMa0yhTEFMDEx0TBJMsEvAS45Mv0xQTA5MtkxqTF5MqEzOS6VMzUulTChMEky5THxMwUzMS9xMLUzMS9JMHkwrTMhL1EzbTO5MyEvCS+hMw0vPTAhM2EwGTKZMvUuxTKVMJUyM',
    'TM9LJkwcTJhMn0yOTHZMx0vNS35McUwRTGNMWEwuTCZML0w+TEZMKUwNTANMBEz9S+FL20u/S99Lr0uwS7NLvEvOS8pLyE8LVdpW9lYSVyJXB1cXVztXTldEV0tXXlf6Vi1VulmYWaVZiVl9WXhZcFm7WbNZbVlsWapZaFlmWaxZpFlzWWpZ',
    'pFlzWT1ZcFk2WVJZY1lzWThZY1l8WTVZtlmaWWdZSFk7WaZZulkiWXZZaFmnWWBZS1lAWXtZpFlFWT1ZgFlzWTpZfVlyWYJZhVmLWWlZ5VfOV+tXwVe7V+JX2FepV99XfldwV8pXnFeTV4lXg1e0V6pX1VfAV6pX5VfOV2dXalfnV8BXw1dk',
    'V9JXKljxV5xX21cfWBBY+lfoV9BY4lgBWORY/VfaWDhY+VfBV8hYLljKV+9Y/lgYWOFXE1jgWO5X9ljaWAJY/VcXWelYtVj0WD9Z/1jsWL1Y9lgnWe5YP1krWf5YAlkvWcJYilgJWQxZulgcWdhYpVikWMhYxVjSWAVZE1kEWS5Zm1mNWbNY',
    'e1peW/JaZFvmW9lb2FvBW65boluhWxhbOFuOWzNb/FpUW9NZBlppWwtbylksWhRbQFpZWx1bMFv1WfBa7VkbWx5avVoxWydbLFoVWidawVn5WsdZ1VpcWh5aQ1oEW21a/Fq2WlJaF1rmWt9Z5FrzWmxahVpGWu9Z01qMWitawVr7WeZZxlqB',
    'WitaMVrKWjpa5lvOWuhZ9VucWtNZ5FlqWnBa4VmTWgxc3lpZWhta4lkVWvxZ51p2Wmla6Fn5WhZaVlqaW3hbVFqCWnBbJFpAW/5ahFpJW+FZyltIWw1bQ1rJWtNa/lk/WsRbdFpaW29au1rcWgBaa1s6WnJaKFu5WuFZwForW2lbM1poWjNb',
    'clv8WWlaKVutWjBaJVvIWmRaiFv6WX5bBFv4WWparloyWmpaqFqSWxJb+lkvWl9aYlr0WS1aHVuXW65aDVtlWmVa+FkuWiJbolpjWqJaWltkWlBbVltgWh5aYluhWkJbYloxWyZbVFtiWi1bIFudWlRbr1ulW0xbflszW6pbXFuoW0hbeFs5',
    'W7VbR1tyW7BbTVs+W6tbj1uBW2pbS1t0W2dbmVuXW5FbA1vzWSZa9lrDWuRa21oYWyNbNFpPWldaYFrOXOhcs1zsXPtc31wvXbdc9lzbXPFcCl1QXW5d7lw5Xdhcs1xlXdVcU10NXSBdqFw8XbRc1lzwXNdcIl0PXT5d21xqXXNdll3hXEJd',
    'w1z4XFZd+Vx0XSZdV13BXKJdmV0eXpJd7VyjXcld4122XUtd7F06XeJcFV3CXRJdjl1sXWVddl3aXfBdZF3oXPtdPl3oXKBdAF7xXQxenV0YXU5dc10PXt1cIV1mXStdil1zXe5cUF3UXYpdEl6XXdFdcV3OXbJdzl0gXcldoF0+XcZdB17/',
    'Xfhd813hXX1celx6XHpceFxeXHpcblx7XHdcY1xxXEBcUVzuXBZcJl4lXh9eA146XEldI129XGFf0V/HX9Zf8F8lYFBgKl9HXwFfVF9LX0FfJl/6XuJekl6NXgJfTF8FXzVfp2CgYHNgjF+YXopefV7EYN1g6mKjYtVixmKWYo1iM2d0Z2tn',
    'RGdYZ5BnBGoLaqBpI2vsatNqJms+axFsHmzJatdqDmwna81qEGydaitrUmv7a0RrB2yUaiprHGz9aphq9Wuha0lrmWuEanRq+muha7Nr52oCa55q8WuNa7xrM2tYa4Zrrmrya3tqCWtlaohrpWpPa71r0Wp2azNrU2pda75rkGrmahBrLGw0',
    'ayFrt2pZajpqoWsca+xqh2rYaplqumqDa/xq72rSamlrP2rfandqV2vDapFqS2tGasZqpWq8an5qNGuWaqZqH2tOanBqBWv3alRqSWrcas9qpmq6aphqg2qMap1qeGpyaolqdWpXamlqYGpOalhq2GzabcZtCHGzdVt5TXkqeUl5RnlIekp6',
    'QnpCejR4OXj/g/KJzok0iv2J8YkjitCJHIoPikqK1onUicqJPYrhidCJT4rkiemJKYrZiTCKQIo0ikmK4IlNiiWKIYreidSJMIohis+JUYrGiUmKLIojiiyK4YlIikGKNoodiuGJ2IkOismJ1Ym/iRSKuYkiihqKKIpCih2KJopEij+KPopu',
    'ivqJA4pBjbOMYo4GjvSR3pHXkbaRyJHOkaSR8pGXkYmRnZGxkaKRq5GIkdSRmZFikWmRbpFVkV+RsJFYkXGRopEfkRaRCpEAkTWRo5HwkFyRT5FLkReR85BckU2RcZFMkYmRAJEvkW2RGZEokQKREZEVkTuRZZHhkaKRm5Gmka6RsZGvkauR',
    'ppGbkX2Ri5GJkYaRjJGPkXuReZGDkWaRZJFikVuRU5FDkTeRsZFUkTuR9pL5kgmTGpOWkqeS9pKlkpySjpIrk3WSVJN/km+SmpKPkoSSepKTkn2SZ5IMkjuU7pP5kwOUIJRWkimWBpb5leuVJJbPlTOWaJT2lByWjpVTlceUKpXClfOV1ZRK',
    'lZ2WbpZ1ll2WVZZKlsiUiphsmE+Y35namdaZ/Jksmo2aPJpsmgmaoJrRmfSZ8JlnmiOakppjmsyZUpoCmk+agJowmsWZXpqSmk+aHppdmr+ZUZromXaaWZr0mYaa55m8mQ6am5rfmXyaMZqFmpCaRJpTmu2ZtZmLmrKZOZrTmX+aTppJmtCZ',
    'NppImnaaqJnMmaWZypkGmnKaQJramcqZoZmfmTyaw5nAmTiaz5mcmTaamZlomu+ZNJp0mpqZAZpsmjOaIJqTmTCaYpptmrKZvJnGmY+ZXJqKmVia/5momQiadZoWmneZY5pvmhOaj5kXmhGaJJoimlKaZZlYmVCZPJmHmXmZtJn/mbuZBpoL',
    'mtWZ1JkNmsWZGpremRqa4ZkgmjiaLJrlmfCZ3Zk/mjWaQZpImk+aWppemgiab5pnmg6aFZoZmnuaR5pEmiqaE5qGmlyajJocmkSajZpcmgKaj5oImkKaWJr2mQqaj5odmnOahpoamkGaTpo4mlqaKJqBmliaFJs6m6OaLZrxmhiaO5rmmcuZ',
    'sZl9m6mcY5y5nN6cg5tknHWec550nm6eZp5poYyhpKGuoauhv6Gzor6iuaLFosGiyqJpplSmNKYqpmWpUqmOqdCp7K/lr86vS7I+sjWyd7I0siSyZ7KisiKyYLIespOyGbKfshGy97FUsmSyS7KTskayvLKFsqKyarIbsiKyorK2sbuxhrKU',
    'ssexi7LFssWyhbLLsqyypbKXssuy5bQPtRK1FrWAtBi1xrQetW60IrVWtIa0cLTLtN+0U7RctOK0TLTwtD60DbU8tDO0jrSBtDK0KbSJtBO1ibRdtE60LrR2tDG0W7RNtHu0XLQvtHy0qLSBtFK0rLSCtKy0WLSgtGa0WbS2tGu01LTHtIe0',
    '5rTgtNi007S4tNO00bSftBm1H7Uctca0pLQbtXm0v7SstH+0x7T8tLG0vbQGtbK0B7WbtN+0DbXStNq0D7XBtNa05bSztPm0x7QYtcC0trT+tN207LQbteG0BrU/s0yzErMuszqzFrP6sjizGLPxsiizBrMQs1azCrNJs0Kz/rJ+syyzY7MQ',
    'tFKzM7QJsw+0KbR0sx+1TrOBs6yzULMWtVazlrMEte20H7Tps+CzjLQstOWzIbSAtOazJbRps3606rM6tGezf7QntO6zQrQytI6zebORs/+zMbRFtI+zxrO4s9WzFrQbtMGz6LOpszW0nrOps6Kzi7TCs7OzmbSgs5SzkrQ1tKu0sbSTtKO0',
    'l7SNtM6y17Lfsvqy8bIts+iy2rIpsyOz57LfstmyFrfvtjO2Ibbdtf61DbajtdS1Y7ZftZ+1aLVPteW127WmtZy1NLWktT21qrWKtuy1nbVstny2qLWZtfe1qrahtQO2JrWLtui1mrX0tam1dbabtTW1+LU+tQm2IbaitaG1mbU3tfS1kLUJ',
    'tr+12bVYtnG2FLZmtk62/rVstvG14rXatdW1PbYuttK1XrbEtaC2zbVUtue12bUctsy15bXutdy1FrY/tjC1/7U0tVG29LU2tTi1drVqtVe18bV4tW61q7UntWC1nbWytXW1OLXftQK2JbV6tT615LWptbC1ZrWZtS61p7XRtea137XYtcS1',
    'fbUxtU21a7WbtZq1nbWCtXG1RrVStXW5XrlquPa3srrVutS67bpRxuzO3s7RzsnOn87Wzo7Ohc6+zrPOqs7Qzp3Ows6TzonOm869ztnOj861zsHO4M6szqHOxc6OzqPOlM6+zuTOtc6ezqjOp87gzr/O387QzhrRQdHR0DrR9NDU0BzR1NAH',
    '0R/Rm9DH0DDRnNDK0A/Rn9AG0dHQOtGi0KnQCtFi0B7Rq9Da0ELRL9A20bHQI9GC0PPQFdHh0DTQdNC20J/Q6NC80CfQQdA+0UzQ6NDT0FHQSdDC0FXQTNCa0JHQjNCA0FXQWtAoz0bP7c75zjPPIs8ozwbP/c5DzwzPGM80zwzPOs82zybP',
    '7c5az/zOndEh0nrRjdGm0VzRxtEW0gjSTdEz0mPR0dFV0WfR0dHU0VzRo9Fu0djRYtGq0UzRZNGu0XjRmtH90WjRm9FV0W3RSNFZ0bzRotEx0oPRT9Gm0WHRHtJ30YjRD9JY0fbRo9FO0YTRbNFf0VXRR9F+iZGJl4mfiaCJpompibeJuIm6',
    'icOJxInGicuJy4nOidCJ0InRidOJ1InUidaJ2InZidqJ24ncieKJ44nkieuJ7Yntie2J84n1ifaJ+YkAigWKB4oNihGKE4oYih6KHoohiiGKMIo5ijuKO4o9ikGKRYpFikuKUopTilWKVYpWilaKWopcil+KX4pkimWKaIppimmKbYpvinCK',
    'cIpyinmKeYp6in2KgoqDioOKg4qKio+KkIqUipmKmYqaiqaKp4qxirSKuIq+isCKw4rIitCK0YrUitaK2oreit6K6IroiuuK7orwivKK+ooLiw2Lt5HekeGR6ZHpke2R9JH3kf+RBJIHkg2SEpIUkhWSGpIgkiSSK5IwkjKSM5I4kj+SP5JM',
    'kliSXJJikmOSaZJpkm6ScJJ1kn+SipKakqWSs5K3ksmS1JLlku+S9ZIHkxeTdpRZiW6JdImfiamJsIm2ibaJw4nEicWJ04kQiiSKWYqRipWKl4qeiqCKqYqqiqqK4YrzihmLmo2tjbuNvY2+jcqNy43TjdeN3o3oje2N9I32jfuN/40CjgSO',
    'BY4FjgyOEI4UjhiOHI4fjiCOIY4jjiWOJ44oji2OLo4yjjeOPI49jj+ORI5FjkeOTo5QjlCOUY5TjlqOXY5gjmOOZ45njmeOaI5pjmqOcI5xjnKOco54jnqOf46FjoeOiI6JjoyOlI6UjpeOoo6ljreO6I7xjvWO+o77jv+OA48Ijw6PEI8T',
    'jxuPHI83j0mPS49Oj1SPVo9nj3GPgI+IkciR2JHgkeWR65HrkfWR95H/kRCSIpJRkoWTNJZtlm2WoYmmiaqJuom7iXONmI2ejbaNwY3PjeWN8438jQqOGY43jjuOWY7KlR6dbp+AmZaZqpmtmcGZx5nQmdeZ7pn0mfmZ/JkimiOaLJotmjaa',
    'DYIPghGCE4Iagh2CHYIjgiWCJ4IygjSCNYI2gjeCN4I5gj+CQYJCgkWCRYJFgkWCSIJKgk+CUYJRglGCVIJVglWCVoJZglyCX4JigmOCZoJngmeCcIJxgnGCd4J3gnqCf4J/goKCgoKEgoSChIKJgpCCkoKTgpOCloKbgpuCnoKjgqSCpYKq',
    'gqyCrYKugrSCtoK3gr2Cv4LEgseCyILJgsqCy4LLgs2Cz4LSgtKC04LUgtWC1oLXgtiC3ILegt6C34LfguiC7oLxgvqC+4L9gv2C/oIJgw6DKYMsgyyDL4MwgzKDOIM6gzqDQoNGg0mDS4NQg1KDVINVg1mDWoNdg2eDc4N1g3yDgIOHg4uD',
    'kIOig6qD34Pug/GDB4QehEGEWoR2hKSGl4KhguSC+IIbgzmDQoQIhX+EKIXJhROGOYZDhliGWYZbhmWGd4abhrWGu4aghKKEooSihKOEsYS2hMGEwYTChMSExoTOhNCE0YTUhOGE5YTmhOaE54TqhOqE6oTshPWE9oQChQeFDoUdhR6FKYUw',
    'hTmFPIVAhUGFR4VVhV+FYoVshW6FcoV1hX2Fg4WHhZCFlYWWhZmFooWjhaaFp4WohbaFuYW+hcOFxYXFhcaFx4XMhdGF04XThdWF14XjheOF5IXwhfKF+IX+hf+FBIYGhg+GHIYohimGKoYyhjqGPIY9hj6GQoZIhlSGV4ZdhmOGm4ahhqaG',
    'roa1hrqGy4bNhtKG1IbYhtqG64b4hmuHbYd4h4qHjIeRh6SHuYe/h8KHxIfHh82HzofOh9mH7oeOjeuNDI4vjguXToV5hXuFe4WMhZOFl4W8hX2GnYqiiquKsYq0iqGMsIy8jMKMNI03jTiNPY0SjiWOLo40jkuOTo67kAuRtZEKkoOTzJYN',
    'izeMXoyFjJiMq4wGjQmNH41SjWiNco12jZ+NBI7ykBiRG5FDkUiRSpFvkYmRmpG0kdmR7ZExkjGS+5I1k0+TZJNHlSWOLI68kBaRSJG9kR2T2ZcImNt843z4fA99L49ael96X3pgemB6anprenZ6eHp4enx6gnqHeoh6jXqNeo56kHqXepd6',
    'l3qYept6nXqieqR6p3qteq56t3q8er56v3q/esJ6xXrHesp6zXrNes960XrZetp623rfeuR653r/egF7AnsDewh7C3sLexR7FXsfeyJ7I3sqey97MHsyezJ7Nns7ezt7PHs+e/J7OHx0fHSPK5ArkC2QLZAukDKQNpA7kEGQeJCQkPl5DXoQ',
    'ehd6HHomeip6Lno0ejR6NHo7ekZ6RnpLekt6T3pSelV6V3pbelx6X3phemF6anptenB6d3p7en96iXqKeox6jnqPepJ6nnqfeqB6o3qpeql6qnqterF6s3q7esJ6xXrPetV62nrcevB68Xr4evp6/Hr9ev96A3sEewp7CnsSexx7LHsyezJ7',
    'NXs2e0F7RHtFe057VntWe2Z7cXuGe557pnuze7t7vHu+e8J7xntBkF2Qh5CQkJ6QrZDxe7t6jnlUe1x7ZHtpe3V7f3uIe4h7nHuqe/t8hH4CcAlwCnAMcCZwM3A1cDxwQXBQcFZwXHBkcGpwbHBscHdweXB6cIpwknCccKtwq3CucLBwunC6',
    'cM9w0XDVcNdw3XDfcOJw53DqcO1w9nD5cPlw/HAAcQNxB3ELcRtxHXEecSVxLnEzcTlxRXFJcU1xZHEqezN7Ons+e0R7SntNe017UHtQe1J7VntYe2J7Zntue3J7dHt7e4F7inuRe5Z7nXune6l7qnuve7B7t3u6e8J7w3vFe8d7yXvOe9R7',
    '1HvUe9h73Xvfe+B74Hvme+d76nvre+x77nv0e/h7+Xv8e/x7/Xv+e/57/3sAfAZ8CnwYfCZ8KnwsfDF8Mnw2fDp8PXw+fEF8R3x7fH59zX36fRV/an+Pf7V//oBmgXKBeoF+gX+Bp4GzgbWB1YG3gsWCX4MHZz9uRG5vbplvn2+pb7Bvw2/L',
    'b9Jv1G/Wb99v5m/tb/hv+m/7b/1v/m8CcAdwDnAPcBBwEXAScBVwGnAecCJwI3AocCxwL3AycDNwPXBAcEFwRXBGcEZwSXBNcE5wUXBTcFRwVXBXcFhwYnBocGhwaXBscG1wb3BvcHNwdXB3cHhweHB7cHxwfXB+cIRwh3CHcIhwiXCPcJNw',
    'lXCWcJpwpHClcKVwyHDNcNVw2XDacNpw3nDecOBw4HDkcORw5XDmcOhw7HDscO1w7nDwcPVw9nD8cPxw/HD9cAVxBnEMcQ5xGHEYcRhxGnEbcR1xInEicSNxJnEncShxKXEscS1xLnEycTJxNnE4cTlxOnE7cT1xP3FAcUpxSnFLcUtxT3FQ',
    'cVJxVXFVcVhxWnFbcV1xYnFjcWZxaHFqcWpxdnF8cX1xfnGBcYJxhHGHcYtxknGVcZhxmXGacZ1xo3GkcaRxpnGocalxqXGqcatxq3GvcbRxtnG6ccFxxnHKcctx0XHTcdNx1XHWcd5x3nHhceVx53Hrcexx8XH8cf1xA3IKcg1yDnIPchBy',
    'FXIgciJyJnIYczpzPnNLdIx+0n4qgjWCNYI4gjmCPoJgg3mDfIN+g+Fa71rxWv9aAVsHWwhbDFsMWxBbFFsZWxtbG1scWxxbHlsfWyBbK1ssWyxbLVstWy9bMlsyWzVbOVs+Wz5bP1tBW0RbSVtKW0xbTFtNW05bVVtbW1tbW1tbW15bX1th',
    'W2FbYltlW21bdVt5W3pbfFt9W31bflt+W4JbhFuFW4ZbiFuLW4xbkVuTW5pbnlueW6BbolujW6VbqFuqW6tbrFuzW7RbtVu1W7dbuFu4W7xbvFvAW8JbwlvCW8Rbx1vIW9Bb01vXW+Bb4lvkW+db6FvvWwxcHlwqXFxcLm9Wb2Rvdm+Jb4lv',
    'lm+Yb51vxm/Yb9lvLnA5cElwY3Cgfat9tH3cfVSC1ILjgiqD/FdYb2Jvc2+Jb8Fvy2+xd7p3undReF14YHhteKZ4xnjwe/t7s328ffF9C36Kf5Z/sH+AgUOGS4ZVhoF/gn8ahC6EMIQ7hECEVYSAUaNRqFGyUbRR1lFSUnhSrVNTUWZRaVFq',
    'UWpRbVFvUXJRdFF4UXxRfVGCUYRRhVGGUYdRh1GJUYpRjFGNUZNRlFGWUZdRmFGbUZxRnFGdUZ9RoVGhUaJRo1GkUahRqFGpUapRrlGvUa9RsFGyUbNRtFG0UbZRtlG3UbdRuVG6UbpRu1G+Ub5RvlHAUcBRw1HEUcVRxlHGUcZRx1HJUc1R',
    'z1HPUdBR0VHUUdhR21HcUd1R4lHiUeNR5FHmUehR61HsUe1R8VHzUfRR9VH4Uf5R/1EFUhBSEFIVUh9SI1IvUjBSNVI4UjxSPFI9Uj5SQlJJUklSSlJNUk5SUVIsUWFRYlFwWDVZ80gKSYNJWUpkSulL8Uv4SxdMyk4YT6VBuj3BPcI9xT3G',
    'PcY9xz3MPc491D3aPeI94j3oPfM98z0GPgY+Fj4ZPh8+JD4/PkA+Vz5jPm0+eD5+Pn8+lj6ZPpo+nT6ePqM+uD68PsI+yj7RPtI+1D7VPuQ+7z7wPv4+BD8EPwQ/CT8JPxE/Fz8tPzE/Mz84P1Q/XD9xP5g/yT/oP6hC0UKnQg9HTzxkPJ08',
    'rjyvPLU8uzy9PL08wzzFPMY8zDzXPNo82jznPOk86Tz0PPY8Aj0NPRQ9FT0lPSg9Lz03PTw9QT1JPVI9WD1ZPWI9aj1tPW49bz1wPXQ9dz14PXw9fD1/PYE9iD2KPY899D4YP0o/jz+VP6M/xT8HQBJAIkA8QE5AckCkQLZAx0DgQPhAHUEq',
    'QVFBuUHUQeJB70H4QQpCE0LQQlpEdEQ0Ono6gTqGOqI6tzq9OsA60TruOvo6AzsSOyA7IzsoOzM7PTs9O087ezvBO8A8gEGfQapBsUG7QehJ9Tv1O/Y7/DsGPBk8NDxqPJc8mDzSPNw8+TwaPSw9LT3tPbo+JT81Pzk/Oz8/P0w/QEPtRvtG',
    'BEdxN383jDeNN483mzecN543oTeiN6I3pzevN7A3sje3N7g3uDe6N7s3vje/N8A3wzfFN8Y3xzfON9I32DfZN9o32zffN+E34TfhN+I34zfjN+438TfxN/I39Tf5N/43/zcAOAY4EzgYOBo4GzgcOB84JDgmOCg4Mjg0ODU4Ojg+OD44RThF',
    'OEc4SDhKOFQ4VDhXOF44XjhgOGI4YzhmOGY4aDhoOGo4bThvOHE4cjh1OHs4fDh/OIE4gjiFOIU4iDiXOKA4qzirOLs4xDjGOMc4zDjNONM42TjcOOI48TgFOTE5STmJOrc6wzrFOok+yj61P7Y/uD/JP+Y/6D/5P/0/AkAUQBZAG0AcQChA',
    'KEApQClANkA6QEFASUBKQFBAU0BbQF9AYUBiQGdAaEBwQHhAekCFQI5AjkCOQJFAkkCUQJpAm0CgQKFAp0CqQKxArUCwQLJAs0C8QL9AxEDFQMtAz0DZQOlA9ED2QPlAAUEMQSlBv0LOQhlD1EOXRXVGp0a3RsNA/EAIQS1BWkGqQhlD5jTz',
    'NP40DzUZNdox7THwMfIxDzKIM1Q8YDxjPG88nTysPKQyuDLLMtAySzFQMWAxfzG2MbgxyzFxL4EvgS+EL4ovjy+TL5Mvli+WL5wvoC+iL6IvpS+lL6UvrS+uL68vty+5L70vxS/JL9Mv1C/ZL90v6C/oL+wv8S8QMB0wJjA4MFowbzBzMHQw',
    '0jR4Kn8qhCqKKo0qkiqZKpkqniqgKqUqqCqoKqkqriquKrIquCq7Kr4qxCrGKtIq2CraKtwq3SrfKuAq5CrlKuwq7iruKvEq+Cr4Kv8qACsGKwcrDysQKxcrGCsaKyQrJSsmKygrLSsvKzkrPSs+Kz8rQStHK1YrWStxK3krlSueK58roCul',
    'K6orsiuyK7crtyu6K8YryCvXK9kr2SvhK+Er5SvvK/Ir+iv9K/4rACwFLAYsCSwLLA0sDSwWLBcsGCwZLBwsHiwjLCosLiwwLDwtPy1LLVAtWS1iLWctbC1uLXAtcC1wLXQteS16LYAtgS2BLYctiS2JLYktii2PLZItli2YLZktmy2hLaIt',
    'pC2nLaktrS2vLbktvC3KLcwtzC3OLc8t0y3TLdMt2S3dLd8t3y3hLeIt5y3tLfEt8i31LfYt9y36Lf0t/i3/LQAuBC4LLgwuDi4OLg4uDy4QLhIuFS4XLhsuHy4fLiMuJC4lLiUuKC4qLkIucy5+Lo4ujy6VLpkurC+yL7cvyy/XL94v4C/g',
    'L+gvAjA8MEAwTDAPKSEpPSpNKk8qVSpWKmAqYypkKmgqaCppKm4qbypwKnAqcip1KnYqeCqDKoUqhiqGKoYqiiqNKpEqlyqZKp8qoCqpKqkqqSqpKq8qsCqzKrMqwSrIKswqzyrVKtsq4CrgKuEq4iriKu0q7ir5KiIrKysxKzErMis0KzUr',
    'OCs9Kz8rQitHK14rXytfK2IrYytrK28rcSt1K3YreCuAK4UrhyuHK44rkSuYK5krmyucK58rpiumK6orsCuwK7QrtCu4K7srvCu/K8ArwSvCK8QrxivHK8or0SvTK9Mr1CvWK9cr2ivaK9sr3yvjK+Qr5CvmK+gr6ivqK+sr9Cv+KwQsBSwK',
    'LBgsmySuJPQlpysQJEAkSSR+JPcjZRdnF4QXiheTF6EXoRelF6gXqxevF7AXtBe1F7YXwRfFF8UXxhfJF8wXzRfRF9UX1xfcF+EX6hfxF/kX+Rf/FwIYBRgTGB8YLhg7GEIYiBSTFKIUqRSqFK4UshS0FLgUvRS9FL4UwhTIFMoUyxTOFNoU',
    '2xTdFOAU4xTmFOkU7xTvFPAU8RT1FPgU/hT+FP4U/xQEFQQVCBUJFRAVERUYFRgVGxUjFSYVLRU5FT0VPhVBFUEVRRVJFUwVThVPFVIVVRVdFQAXOhd8F30XhxehF6YXuhfHF9QX1hfaF+MX5hfrF/kXChgOGBQYKhhdFGMUaRRrFG8UcBRx',
    'FHYUdhR4FHkUghSFFI0UjhSVFJkUnRSdFKAUqRSsFKwUrhS0FLUUuhS6FLwUvRTBFMQUyRTKFM8U0BTRFNcU2RTbFN4U5BTkFOcU6RTqFPIU+BQMFQwVFBUYFRwVHxUjFQsNChESDQkLCwoJEREWEBIOCQkRCgkOGAwKCwsTCA4JCgwIGAkI',
    'CAkJDwgPCRIIDAkNFQoQDwoKCBYICQgMCAoSCQgOCAkICgsJCRYJFBAjCgoICg0JCQsWDQgKGgoPCQ0LDRMPChIICwwICQgKDAgQCQkLCwwMERAICAgJCQoLCBUJFQgIEwkJEQgJCA4PCwoJCggMDgkJFAwNEA0KCggLFgsICxYQCwsLCwkL',
    'EQwODAomDwkKEQoXDQgMEgkJCBASIA4MDgkLCA4ICRENDggLDgsIDRANEAoMCggJCAsIExUODAkQDAgPCgoOCQsNDBcKDBEKChEICw0KCQwJDBkQDAgLEwgIDQ4bCg8PEREQCAsdCAsKDQwLDQgVCwsOCRAIEAwQChIMCgoICgsSFQ4JCAsO',
    'CxANDQsJCQ0ICggKCgkQEQoICQ8ICQ0QDRkJCwoIEQ8KDAkPCAgJDQkREw8JDQwWDQkJCQ4NDgwPDAgKCgwKCQ0OCgoJCQwRCQkODQgJDA0LEBEICAgXDAkJCQoIDAoOEgkKDQgWCwoRDQ0VCRIJEBIJDAsJDBsKCggJCgkMChAJCQoKHA4J',
    'CAoKCQkKCgsLCRYLJQ8UEgoKCwodCQ8REBYKGAoKDAoNCwsMCQ4LCg0OEgkLDwwiDQsJCRsNCgsJCQsYCgkgDxUIDQ4OCQ8RCRMLCw0JCgkQCg4LCggICQ8MDQkJEQgICQgPEQgKDRgKDAsNCA0KEA4JDRMIEQ8PEggIFAoICgwKJAkVCQgJ',
    'GQkNDA0JFQgKERYJGQgQDAwJCQgLCg0JDwkLGA8KCQkIEA0IDwgKEA4ICg0JEQgKCQ8SDgkIDQoLCAsLCwwOCgkLCQkKCwgJDwgJCAsUDAkRCQ8QCQkLCg8JCgwMCQkODQ4PCQgICQwJCBcPDAkLCQ8QCQkICQkLCQoJCQkOCQkLCAkJCgwO',
    'CAsJCA4JCQkKChIJCBIOEAgKFAkJCg4IDAoPJBIKCgwICA4JDwkLDAkIJwkNDgsLDBMVDAkICQ4IChMKDBILDAoTDggICg0QCQkMCysJCAgQDA8NEwsLCwgJCQoJCw0LEwsKEAgLEAkICAkIDBAMDAoJCgkJFAkNCwkKCQgIFAoQCgkJCAkK',
    'HAoQCQkTCQsJCg4JCQoNCRAICw4LCQwKDRwODQsOCAwQDRInCQsJDSMIEwsJCAsTCBgOCQkLCQkMCQgOCA4MCxUJCgkLDw8JCw0JCQoPCQgJDwoICQoKCwwPCxEIFg8JCwkLCxsJCgkRFRsOCAkMCgkKEhAMEQsWCQgRDAwICAgTDggRCg0I',
    'CQsSCQwJDgsICRYJCQ0KCQoMDgoMCgoZDA8ZCggJCQwODAsKFQsIDQgNCg8MCggPFgoOFhEJDAkKDQoJCQkJDQwNDhEJEgoPCxQKCQwJCQsICQgLCBAJCg0NEA4SCQgICQgOExMLDBAKCQkJCAsNCgoMCg8NDAkKCAkJCA4QCgkJCg0MDQkO',
    'CwoPEAkJEQgLGAoIDwgXCQoJCwkMDggJCwgOEgkOCAgJCQ8NDRMLFw0JCAgICgoJCA4KCxAMDBEOCQkaCgoJEBIJDQkLCg0JERULDwgKDwwNCQoOCQgKCQwKEggMEAsNCQ0ODQkKCAsKCAgICQkMCAwSCBEMDQ4KCgkJGRUODwgMCggMDAgJ',
    'DgkICQkIGQgMEg0LDRIJFAgJDAkKDAkVDQkJCg0SCAwKCQkNCAkJCQwJDQkNCAgPCQgSDBINEQsICgkJCQgMCAoODQgNCQoLCgkLCw0MDQwKDgoXCAkPCgoMCQgICw0MEgsICQ4LCAsJCQ8mCQ8TCggKCgsRCgkMCAoNDwoTEgkNDBYMDQoI',
    'CggJCQwMDgkNDgkIEAwIDQ8JCBQKDAoICREKCQobChAKCQkICxIPCggLCgkOEBUJEAoKCQkJCAgKCgwLChQLCwwLCg4JDAoRDgwICwgICAoLEAgMDA4ICgoIFBAODAkJDBELCAwLCgsJDAgQCQoIChAJCAoNCQwPEBENCgsLCAwKDhERCwkM',
    'CQgKEgsTCQ8SCA0JFAwRCQ8RCwoKCA0JCgoJCRYLCAwIDg8MDA4JCA4WDg8YEgoQChIJDg0PCQgKChwKCwsaJAwOCAsMDgkJCwwJCAsJCQsJDQ0JCQ8QCwkICAkNCwgNCQ4NCQwUCQ0JCwkJEAkSCwgICC0TDAoIDgkZDAoMCx8ICgsPDAsP',
    'Cg0JFA0JCAgJCQgQCAkJEhgKCg0ICgwMCBYJCQ0IDgoJCA0JDAgJDAkJEw4JCQgJCBMMCwsRFQwQCRwJEgoLEwkIFgsKCwsLEwkMCgsJCQsXDQkOCA8NChEJCQsJHAgKDA8KEgkMDR4NCwkLCQ4KDA0JEAw5CQkKCAoNCAoJCgkMCQoREBIJ',
    'DAkSDxAMExAJDxoMCwkPDw8KCgkJDQkODAkICA0NDAgJCAgSCg8WDwsMCQkQDiQKERAiCwwLChgKCAkJCw4PDxAZDBIMCRIJCgkKGRMMCQoKCggJDRQMDQkRFAwNCwkICAwKCgoJCgoKCBQJCQsNDAoIDR4JDQsJCgwIDQkLCQkICQoLCQkL',
    'DQkTCwgXEAoMCA0MEBkWCwsQCwwNCQ0RCQkMDRgbDw0KGgoLDgsICQ8MDTcMCAgQDQwRCQoKCwkMHhILCxsIDAsLEAoMDAwJDA0cCQkICQwZChMJCgoICgsMCQ0ICwsJChQJEQoICgkJDQsICRQQCQkNCBcSDQgJEw4LCQoMCwkKCwkJCQgJ',
    'CA8KDQgMDQkIFQsJCAoMCw0XDQsICQkOCAkKDQkMDwkKDBYQDw4JCwwKCAgJCB8LCAgLCggLCwkKCQsPEBQJCggMCgsMEAoJCAgVCQwLDQ4UCQ4JCAgQDAgICAkYChALCwkICQ8JCwkNCgkNCgkJCwkdCRIOCQ8JCQwJCgsICgoLCggKCw8U',
    'FQwPCBILCAkeCQsRCREJDQwLFAgIEAoJDAsMFxIJCgsIDAkSEg8JEgwKCA4NEwkJCRMQCw8JDQgMCQkLCQsLCA4KDhEKDBMLCgoPFQgJCQ8LFwkLCQsKFw8LDREJCAkJDggLDQkIDQwKDA0LDAkJGBkXCQ8KCQwKEg8JCQsPDAkICQkOEgsL',
    'CgwMEBEKCQsPDgklDwoMDAwQDRQLCAsNDQkOCQ0LCQsLCRILHAkKEQsMDRYaEAkICRUZCBALCAwJEQwQDgwNEwgNCQgSCRMIDBEOGQsOEAkJChQLCgwICQ4ICQkKCwkJCQkQEAwOCREKCgwJCgsaCREPCgwNDwoJCwwJCgkJCAoLCQ8UCwwI',
    'EwwNCAkMEA4PDQoKCQoLCQsNHAsVDAgKCQkKCAkQCggKEQoMEwkLDAwKCAsIEw0dGhAbDgwNDxcKDxcPDgkJCRQJCQsXCQgKCAkICQkUCBEJCRIIDQ4QDBMMDBEJGAsJCw0JIggLCAgJDBQMCQwLCgsNFA4JDRYQEwgJCwkKCAkJCggRDQwI',
    'CQ8JEw0JHw8VCg4WCQwMCgwJDwtH28Rs5NuySVhrKWVe3uzkSfcS4a5fa1Xh4W6oYRBsr/BNtVwAmi7H7u5SGoBYAEPu3ED5btX5V8BhkMdAZMCf3mKAykCrS6zc17zcYmllYRBSwOHb8BLN5uH574mR5O7k9tJo12vbC33EBwB1KHl5VzkA',
    'R01k0TU6NUtAIeIltYvOuSmatTc5xzaAx2YhKEEDBygHN5daOZX5qKSiq5uHrqKemiWcdZUeKxW5hiIRFxgfFRj3rs6yw9ThzrBfx8Ao0V/U5D1igEvRrhoYK8Z1yqS5mtG1sikfs+afnjUowKSotr05hqUugR8UYiszgKazH7+yLrL3QNXB',
    'H56mzqbiqBBAt7BAGrmksLquYtAof4CatUCwubC6rkOs8wDAMgAwtTLyuSs5tavswLLNPzy1gGaAiZ7pwa4ocB7R1IC1LmY5n5hOQEeEmrerxsDDuZhhQMNRsk7RQwDAitcA63N6cF988L1iOYCl/+9mbGnmAAd/YYDkbmHm7tWHeabuYmwH',
    '7otvgPCLkEAucuzw4n15gM6A3/zXZvdh77Bm7pcA79riVXb8cNt1gPBrZmVSgGXiqOb29W7iM/NfbsD5eeaAa7Jl626ya6jELy4/MgAfl8S2MrY1n0MJK5wrPU3B7GJubGFRXm+Aa8caw67AgKZ5yp/sZp7NyZXuAGFfdXJrWE5NJLmLgI53',
    'jfkSfAeJNvL1dXAEGBcAAIcaAAALBh+LfIb/H3+AjYs6h3+XgH+UixHsKaKHefqNy6yK1AGS94CagByAhwSKgANA+ZSHgAB1AH2UEseLCskHuRWAXFeGbs6eiy9m8LVAn7UYgJANzhcHGBCQX/MAGholOUAss7XRnNSzm4BiV2tLcO7AcMsb',
    'UYqAgLmwpUo5WmFObmGvmEeS6eEbgGKsh4CygBqfwItRgLmDNpA51Dlu1QCAnqaAqAC5gJpuubKmdoeRcIccmsTDs6WHqWZhW0oHGoQA8Avrr/ZlVdFYXGHogDX52uKA8yjAQNXiAeHc0uzQ69CAC0flAEFVldxJ6/VXaFCHQHr5DUdQd0b/',
    'AED5Den6AE0AAG51zpLO4q5us8RYrsTAEOmSS8Bitd/KvVzAYp+SKcqAq0qyqUdL5nlO32FHYlJwUH+6th4Q/U55W05zZYBONkfogFKY6WzD88Gsx9KGua6UeUC3wLflALrEUr+uQGZEN5pKOTkaEQBucABLDsCsmjxaEGEeOTBLUkkiADJA',
    '28f1vG7O5rmiepKJijmAdQAL8G4AgNyB7pJarnmJ8DUSGHYSC5qN9XDiiuL5ind2kEALaOxAUE5KQDzbPMdwx8kVwMdG4h5fA9HOss3E2E3J1xwldmFA4kfYycau5r/y62ua5RHNMkDm3OYaLjc/4hoAn5t2ntoAOU0XMjw/ud5HRKQ3UhLH',
    'ALmKwJ55khoGYp/BmNGiZt81NRA1700AdTxN3Lm50a+sWMGS1xIyRLcAn5pEx8DhHL/HprLhrMaex65z0Ho59yRAzgBOFS61ylrHkkoAHM1SgGRAusFHIcAHYq/JUr29UsvVYnW1tUdHosvs9fJDpKUJQQCrrJ+epr1ygDyy0gCiR0Mztq+L',
    'pMOaS5qwpINAH6ZAyfPrToOJgHBVyoAAhosbFYdmgE5Hh3WVJHWNUF9574eAgPZkYo01fIeHim6LcIrigOLih2HmjXKAWDxrgGwLkBhwdrDieoBagGFsZUBDVYDDW9QQkoB9HuIANgdAstWLf4qSgGw3NXzigLlANzWlkCyAFJJN7C4lsv8N',
    '9mHwgPLQ62Zi87A6C4DS9QB9mO9YURLyroeAyu4eFR7aJBrAH2uu32FuMHWpMg6cJTq5YVH1bOROS+HhTuLU9heQ6ANi+YABmgD1MrW2n1umdZKwmp4UJJ8pMqHiGvAHmIP1gFKhdqLEErDs5jk8HixAhspwQanDrNChopUaKU5RShzoQF9m',
    'S1IyIRJ1X1VAh2ssHz9OB/zHUbeQmwsLlRoA9/YA9pCb4cSJbssr4qLkAPoR1cAEAGZJ5vD813eAkPDLwO8N5QD/6XXQr9Xc3J755WvSWMv8kmEywGJcctL2y+ZS7hruEjUUZejX4k4E185H8Msr4u4a3Nto88S55dXV3IsYzu7u4jnb4ubr',
    '4pIAcOkB4hAQa45JUkA5AAD1LO4VCuL2V+KAngAAAH8elNqLZouDgXl9lX3wfZtaN4ABEISuEPn8FyUAgARAABo1AF+HEktiYu/l107QVE5A1UBOHgALmuW8obVsRzVrV8q8R7ZS9y7Ax4DBsh+U2v9K2BowYkmpqb+5mrkajXms1A2QAIcA',
    'nlV6Ax4e9nUEB86mAEecEgPLIQccIjIAHwP9+hHH0O7rDSYcPDohQAAeKTUfQMAaAJ+eGt4fFQMbKSu5LiIVDnnwx826KQCAb2GoVBseR0A3UBJiZkBAEjmsEEBATh6URFgrouuAEq4cnw2XGpWUlXyVmouegJVOF5W6mDKpmJIbniXKV5Br',
    'khJbJpJAJoEfeQaSixEU8EqetZpAn5JfgJWfjYcwRJ6c25Lbi5oVnp6VqymRi5Q2lZIhrp6fgOJHf/mmG6Y17JUKigfHTZG9kJekMzw5A1Gf3JLu2/rkAGKAeXVhR2tEZuJLWlTLQEssSkA3N0fhTkA5Ss6OTSHOeahyQPCNivzLDYphykeS',
    'QNBycrqSuR+5LgbHivAAwA4A7lVXcEopQEAATgDvACZKtoBiwLWb3sC18OYEazIueW9iH18ybkfAucA1uc7ALM6A5j2/x8AlTlQBPMRowLlHGhq569G29XUmRCVGNomJc1JoW3V1gIvyefV1ouj1Ec6SnuJ92pr2nppmaJsAaO55APWAAz0V',
    'kUTkA4DScBp1HmRmdXnwZutwkcGAgDlpuXJf2mZwcHNicOIv2tHmX3DoR5RpZs5c9eF589vAw6za3ubK4gfmRNTu7688ULk5R7xyLr31dVVlAM5fy2hzgGGAhwpH3zd8n5F3B3koZnaSbi7o9YBzgHXSZICARHCAgItr5muDbhSuV2b59fLm',
    'AO/1n/ZR0u4AV4eAm26AAEDHblpAgL3atVBNrj1UBETrOUmipvDpW+7sa2xoANrK6G9udXeAa3N8WGRmZlpmcHdJb19aW293WHVlcHplWsBsgHkAcIBzVACeEPBaOiueFVLr6OkpJWgSgEdvKTVwR3V3UZsBLlIfZm6AYWKAb9qSdc1Xx+tc',
    'UVxiOfPGEE7oS/3HwGJwWwDw4iXH7/ymiWKrYSbsnlVAN0eXsGYYZYROORtaWmFwVUBOdsd13NJly2Ra3stO1dVu2mJhV0Nox+5uQ2E/UdfLUrlin4ti3MNLZtVh899u8v3VYTWLYenN4eHD4S/V5t7bBF/VYdRiYhti4lrrd19SKTVO5gAA',
    'XlJ8sp56QLZSOsdewHLhsl4fubliHlrAR5rAR2za0uLoAGZS8NxmgNL27N/1YtKATq9i7AfL4uTDQGLwV+H9YuRm2mHc5O4AaebvAG+p'
  ].join('');

  /* coque : profil de demi-largeurs et de hauteurs de l’étrave (−z) au tableau arrière ; tout est rapporté à la longueur */
  function coque(m, bau, franc, flanc, pont, bas) {
    var lar = [0, .52, .84, 1, .97, .84], z = [-.5, -.36, -.18, .02, .30, .49], fr = [1.45, 1.25, 1.08, 1, .96, .96], i, s; bas = bas === undefined ? -.012 : bas;
    for (i = 0; i < 5; i++) for (s = -1; s <= 1; s += 2) {
      var a = [s * lar[i] * bau * .74, bas, z[i] + (i ? 0 : .045)], b = [s * lar[i + 1] * bau * .80, bas, z[i + 1]], c = [s * lar[i + 1] * bau, fr[i + 1] * franc, z[i + 1]], d = [s * lar[i] * bau, fr[i] * franc, z[i]];
      if (s > 0) m.face(b, a, d, c, flanc, 0); else m.face(a, b, c, d, flanc, 0);
      if (s > 0) m.face([0, fr[i] * franc * .97, z[i]], [0, fr[i + 1] * franc * .97, z[i + 1]], c, d, pont); else m.face(d, c, [0, fr[i + 1] * franc * .97, z[i + 1]], [0, fr[i] * franc * .97, z[i]], pont);
    }
    m.face([-bau * .84 * .8, bas, z[5]], [bau * .84 * .8, bas, z[5]], [bau * .84, fr[5] * franc, z[5]], [-bau * .84, fr[5] * franc, z[5]], flanc);
  }
  var TEINTE = [1, 1, 1];
  function teinter(m, depuis) { for (var i = depuis; i < m.k; i++) m.c[i * 4 + 3] = -1; }
  function superstructure(m, y, h, za, zb, wa, wb, col, vitre) {            // étage effilé vers l’avant, bandeau vitré tout autour
    var y1 = y + h * .30, y2 = y + h * .74, y3 = y + h, inc = h * .9;
    function anneau(q, k) { return [[-wa * k, q, za + (q - y) / h * inc], [wa * k, q, za + (q - y) / h * inc], [wb * k, q, zb], [-wb * k, q, zb]]; }
    var A0 = anneau(y, 1), A1 = anneau(y1, .99), A2 = anneau(y2, .95), A3 = anneau(y3, .93), i, j, L = [[A0, A1, col, 0], [A1, A2, vitre, .5], [A2, A3, col, 0]];
    L.forEach(function (l) { for (i = 0; i < 4; i++) { j = (i + 1) % 4; m.face(l[0][j], l[0][i], l[1][i], l[1][j], l[2], l[3]); } });
    m.face(A3[3], A3[2], A3[1], A3[0], col);
  }
  function maqBateau(A, type) {
    var m = new Maq(), bl = '#f1f1ee', bois = '#b58a5c', k;
    if (type === 'voilier' || type === 'voiles') {
      k = m.k; coque(m, .145, .085, type === 'voiles' ? TEINTE : bl, bois); if (type === 'voiles') teinter(m, k), blanchirPont(m, k, bois);
      superstructure(m, .082, .045, -.20, .12, .055, .075, bl, '#2a3642'); m.boite(0, .08, -.06, .013, 1.22, .013, '#cfd3d6');
      m.boite(0, .19, .13, .012, .012, .38, '#cfd3d6');
      if (type === 'voilier') { k = m.k; m.boite(0, .20, .13, .034, .035, .36, TEINTE); teinter(m, k); m.boite(0, .10, .33, .15, .012, .012, '#cfd3d6'); }
      else { m.face([.008, .22, -.05], [.075, .22, .32], [.03, 1.27, -.04], null, '#f7f4ea'); m.face([.075, .218, .32], [.008, .218, -.05], [.03, 1.268, -.04], null, '#e7e3d6'); m.face([0, .13, -.49], [.075, .17, .02], [.01, 1.18, -.075], null, '#f7f4ea'); m.face([.075, .168, .02], [0, .128, -.49], [.01, 1.178, -.075], null, '#e7e3d6'); }
    } else if (type === 'yacht') {
      coque(m, .118, .105, bl, bois); superstructure(m, .10, .072, -.20, .34, .055, .092, bl, '#17212b'); superstructure(m, .17, .055, -.06, .24, .045, .070, bl, '#1c2732'); m.boite(0, .225, .10, .11, .010, .05, bl); m.boite(0, .235, .10, .012, .07, .012, '#d5d8da');
      k = m.k; m.boite(0, .028, .02, .232, .012, .52, TEINTE); teinter(m, k);
    } else if (type === 'pointu') {
      k = m.k; coque(m, .17, .095, TEINTE, '#c9a271'); teinter(m, k); blanchirPont(m, k, '#c9a271'); m.boite(0, .09, .02, .15, .15, .16, bl, 0, '#e4e0d6'); m.boite(0, .24, .03, .24, .012, .30, '#e9e6dc');
    } else {                                                                   // ferry
      k = m.k; coque(m, .080, .062, TEINTE, '#5d6d63', -.02); teinter(m, k); blanchirPont(m, k, '#4c6b58');
      superstructure(m, .06, .030, -.31, .42, .060, .076, bl, '#2c3a46'); superstructure(m, .088, .026, -.27, .38, .058, .074, bl, '#26323d'); superstructure(m, .112, .022, -.25, .22, .055, .068, bl, '#1c2732'); superstructure(m, .132, .018, -.24, -.12, .060, .060, bl, '#10181f');
      k = m.k; m.boite(0, .128, .15, .045, .055, .075, TEINTE); teinter(m, k); m.boite(0, .160, .15, .047, .010, .077, '#4cc3ff'); m.boite(0, .148, -.17, .008, .05, .008, '#e6e6e6');
      for (k = 0; k < 6; k++) [-1, 1].forEach(function (s) { m.boite(.077 * s, .094, -.16 + k * .075, .012, .012, .045, '#e8742a'); });
    }
    return m.geometrie(A);
    function blanchirPont(m, d, c) { c = coul(c); for (var i = d; i < m.k; i++) if (m.n[i * 3 + 1] > .8) { m.c[i * 4] = c[0]; m.c[i * 4 + 1] = c[1]; m.c[i * 4 + 2] = c[2]; m.c[i * 4 + 3] = 0; } }
  }

  function Bateaux(A, d) {
    var THREE = A.THREE, M = A.mondeZone, Z = A.zoneAbs, s = atob(AMARRES), n = s.length / 6, ax = new Float32Array(n), az = new Float32Array(n), al = new Float32Array(n), ac = new Float32Array(n), at = new Uint8Array(n), i, api = { total: 0 };
    for (i = 0; i < n; i++) {
      ax[i] = Z.x0 + (s.charCodeAt(i * 2) | s.charCodeAt(i * 2 + 1) << 8); az[i] = Z.z0 + (s.charCodeAt((n + i) * 2) | s.charCodeAt((n + i) * 2 + 1) << 8); al[i] = s.charCodeAt(n * 4 + i); ac[i] = s.charCodeAt(n * 5 + i) / 256 * Math.PI + (hache(i, 3) < .5 ? Math.PI : 0);
      at[i] = al[i] > 19 ? 1 : al[i] < 7.5 ? (hache(i, 7) < .7 ? 2 : 1) : hache(i, 7) < .56 ? 0 : hache(i, 7) < .9 ? 1 : 2;
    }
    var COQUES = ['#f3f3f0', '#f3f3f0', '#f3f3f0', '#e8eaec', '#1d2f4a', '#27405f', '#7e2328', '#2e5d57', '#d9cdb4'].map(coul), TAUDS = ['#1f3f77', '#1f3f77', '#23466e', '#7c2430', '#d8d4c8', '#2f6d66', '#50585f'].map(coul), POINTUS = ['#2d6ca8', '#f0efe9', '#2f8f83', '#c0392b', '#e8b93a', '#3f77b5'].map(coul);
    var u = {}, vagues = { vs: '', vm: ' { float w = dTemps * 1.1 + iP.x * .7 + iP.z * .4, am = clamp(9. / iE.x, .02, 1.); q.y += q.x * sin(w) * .045 * am + q.z * sin(w * .8 + 1.) * .022 * am + sin(w * .7) * .10 * am; }' };
    var CAP = A.q.bateaux, types = ['voilier', 'yacht', 'pointu', 'voiles', 'ferry'], F = {};
    types.forEach(function (t) {
      var nb = t === 'ferry' ? 8 : t === 'voiles' ? 40 : Math.round(CAP * .6), g0 = maqBateau(A, t), P = new Float32Array(nb * 4), E = new Float32Array(nb * 4), g = A.instances(g0, [['iP', P, 4, 1], ['iE', E, 4, 1]], 0), m = new THREE.Mesh(g, api.mat || (api.mat = matMaq(A, true, u, { cle: 'bateau', vm: vagues.vm, double: true })));
      g.attributes.iP.setUsage(THREE.DynamicDrawUsage); g.attributes.iE.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.receiveShadow = true; m.name = 'bateaux'; A.ajouter(m, A.azur); F[t] = { P: P, E: E, g: g, m: m, n: 0, fixe: 0, max: nb };
    });
    function poser(f, x, y, z, cap, L, c) { if (f.n >= f.max) return; var o = f.n++ * 4; f.P[o] = x; f.P[o + 1] = y; f.P[o + 2] = z; f.P[o + 3] = cap; f.E[o] = L; f.E[o + 1] = c[0]; f.E[o + 2] = c[1]; f.E[o + 3] = c[2]; }

    /* bateaux en route : grandes boucles au large, vérifiées point par point contre le rivage */
    var mobiles = [], h = suite(20077), essais = 0, a, b, ok, L, R, cx, cz, t;
    while (mobiles.length < 130 && essais++ < 4000) {
      cx = Z.x0 + h() * Z.l; cz = Z.z0 + 14000 + h() * (Z.h - 16000); t = M.distRivage(cx, cz); if (t > -260 || t < -5200 || h() < -t / 7000) continue;
      R = Math.min(-t - 130, 120 + 900 * h()); if (R < 90) continue; a = h(); t = a < .44 ? 'voiles' : a < .84 ? 'yacht' : 'pointu';
      mobiles.push({ cx: cx, cz: cz, R: R, e: .6 + .4 * h(), an: h() * 6.28, ph: h() * 6.28, s: h() < .5 ? 1 : -1, t: t, L: t === 'voiles' ? 9 + 8 * h() : t === 'yacht' ? 9 + 26 * h() * h() : 6 + 2 * h(), v: t === 'voiles' ? 2.6 + 1.6 * h() : t === 'yacht' ? 7 + 8 * h() : 4 + 2 * h(), c: (t === 'pointu' ? POINTUS : t === 'yacht' ? TAUDS : COQUES)[Math.floor(h() * (t === 'pointu' ? 6 : 7))] });
    }
    /* ferry : du large vers le port de Nice, aller et retour ; paquebots au mouillage */
    var ligne = { x0: 7150, z0: -1700, x1: 16500, z1: 18000, L: 178, v: 10.5, c: coul('#173a63') }, mouilles = [[-14900, 16300, 205, 150, '#f0f0ee'], [10250, -1650, 28, 120, '#f0f0ee']].filter(function (q) { return M.distRivage(q[0], q[1]) < -150; });

    /* sillages : un ruban d’écume par bateau en route */
    var NS = 48, sP = new Float32Array(NS * 4), sE = new Float32Array(NS * 4), gs0 = new THREE.PlaneGeometry(1, 1, 4, 10); gs0.rotateX(-Math.PI / 2); A.garder(gs0);
    var gs = A.instances(gs0, [['iP', sP, 4, 1], ['iE', sE, 4, 1]], 0); gs.attributes.iP.setUsage(THREE.DynamicDrawUsage); gs.attributes.iE.setUsage(THREE.DynamicDrawUsage); var ns = 0;
    var ms = new THREE.Mesh(gs, A.nuanceur({ side: THREE.DoubleSide, vs: ['attribute vec4 iP; attribute vec4 iE; varying vec3 vK; varying vec3 vR; flat varying vec4 vE;',
      /* iP : étrave x, z, cap, longueur ; iE : vitesse, longueur du sillage, demi-largeur au bout, courbure */
      'void main() { float v = position.z + .5, l = -iP.w * .5 + v * (iE.y + iP.w), w = iP.w * .09 + iE.z * pow(v, .8), u = position.x * 2.; float c = cos(iP.z), s = sin(iP.z); vec2 q = vec2(u * w + iE.w * l * l * .5, l);',
      '  vec3 p = vec3(iP.x + q.x * c - q.y * s, .06, iP.y + q.x * s + q.y * c); vR = p - dCam; vK = vec3(u, v, l); vE = vec4(iE.xyz, iP.w); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); vec4 k = projectionMatrix * vec4((viewMatrix * vec4(p, 1.)).xyz * .997, 1.); gl_Position.z = k.z / k.w * gl_Position.w; }'].join('\n'),
      fs: ['varying vec3 vK; varying vec3 vR; flat varying vec4 vE;', 'void main() { float w = vE.w * .09 + vE.z * pow(vK.y, .8), x = vK.x * w, l = vK.z, a = abs(x), D = length(vR); vec2 q = vec2(x, l - dTemps * vE.x * .0); float det = 1. - smoothstep(300., 2600., D);',
        '  float n = mix(.5, dBruit(q * vec2(1.4, .55) + dTemps * vec2(.2, .5)) * .6 + dBruit(q * vec2(3.6, 1.7) - dTemps * .3) * .4, det);',
        /* remous derrière l’hélice, puis les deux bras du V, qui se défont en s’éloignant */
        '  float arr = smoothstep(vE.w * .30, vE.w * .55, l), rem = arr * exp(-pow(a / (vE.w * .11 + l * .020), 2.)) * exp(-l / (vE.y * .42)), bras = exp(-pow((a - w * .80) / (w * .13 + .35), 2.)) * (1. - vK.y) * smoothstep(0., .04, vK.y);',
        '  float f = clamp(rem * (.75 + .7 * n) + bras * (.25 + .75 * n) * .75, 0., 1.) * smoothstep(1.5, 7., vE.x); f = smoothstep(.10, .75, f + (n - .5) * .35 * det * step(.02, f)); if (f < .01) discard;',
        '  vec3 c = vec3(.86, .90, .92) * (dSolC * max(dSolDir.y, 0.) + dCiel); gl_FragColor = vec4(mBrume(c, vR, dCam.y), f * .85); ', FIN_OPACITE, '}'].join('\n') }));
    ms.frustumCulled = false; ms.renderOrder = -3; ms.name = 'sillages'; ms.visible = false; A.ajouter(ms, A.azur);
    function sillage(x, z, cap, L, v, courbe) { if (ns >= NS || v < 1.5) return; var o = ns++ * 4, k = v * (L > 60 ? 38 : 14); sP[o] = x; sP[o + 1] = z; sP[o + 2] = cap; sP[o + 3] = L; sE[o] = v; sE[o + 1] = k; sE[o + 2] = Math.min(L * .10 + k * .17, L > 60 ? 70 : 30); sE[o + 3] = courbe || 0; }

    /* feux de mouillage et de route, la nuit */
    var NF = 260, fp = new Float32Array(NF * 3), fa = new Float32Array(NF * 4), gf = new THREE.BufferGeometry(); A.attributs(gf, [['position', fp, 3], ['aL', fa, 4]]); gf.attributes.position.setUsage(THREE.DynamicDrawUsage); gf.attributes.aL.setUsage(THREE.DynamicDrawUsage);
    var mf = new THREE.Points(gf, A.points('feux-bateaux', 'attribute vec4 aL; void feu(out vec3 p, out vec3 c, out float t, out float e) { p = position; c = aL.rgb; t = aL.a; e = dNuit; }', {})), nf = 0; mf.frustumCulled = false; mf.renderOrder = rangFeu(A, 62); mf.visible = false; A.ajouter(mf, A.azur);
    function feu(x, y, z, r, v, b, t) { if (nf >= NF) return; var o = nf * 3; fp[o] = x; fp[o + 1] = y; fp[o + 2] = z; o = nf++ * 4; fa[o] = r; fa[o + 1] = v; fa[o + 2] = b; fa[o + 3] = t; }

    var places = [], mx = 1e9, mz = 1e9, my = 1e9, fixes = 0, vis = 260, proches = [];
    d.bateau = function (o) {
      var t = F[o.type] ? o.type : 'yacht', L0 = { voilier: 12, voiles: 13, yacht: 24, pointu: 7, ferry: 178 }[t], b = { pos: { x: o.x, y: 0, z: o.z }, cap: o.cap || 0, type: t, longueur: o.longueur || L0, vitesse: o.vitesse || 0, c: coul(o.couleur || (t === 'ferry' ? '#173a63' : t === 'pointu' ? '#2d6ca8' : '#1f3f77')) };
      b.retirer = function () { var k = places.indexOf(b); if (k >= 0) places.splice(k, 1); }; places.push(b); return b;
    };
    function amarres() {                                     // les plus gros à l’écran d’abord : la limite se resserre s’il y en a trop
      var i, x, z, D, k, f, c, essai = 0;
      do {
        for (k = 0; k < 3; k++) F[types[k]].n = 0; fixes = 0; nf = 0; proches.length = 0;
        for (i = 0; i < n; i++) {
          x = ax[i] - A.cam.x; z = az[i] - A.cam.z; D = x * x + z * z + A.cam.y * A.cam.y; k = al[i] * vis; if (D > k * k || (D > 40000 && x * dirX + z * dirZ < -.05 * Math.sqrt(D))) continue;
          k = 1 - lisse(.82, 1, Math.sqrt(D) / k); f = F[types[at[i]]]; c = at[i] === 2 ? POINTUS[i % 6] : TAUDS[i % 7]; poser(f, ax[i], 0, az[i], ac[i], al[i] * (.3 + .7 * k), c); fixes++;
          if (al[i] > 24) proches.push(i);
          if (A.nuit > .05 && hache(i, 9) < (al[i] > 20 ? .9 : .3)) feu(ax[i], at[i] === 0 ? al[i] * 1.25 : al[i] * .22 + .8, az[i], 1, .88, .66, .30 + al[i] * .008);
        }
        if (fixes > CAP) vis *= .86; else if (fixes < CAP * .7 && vis < 300) vis *= 1.06;
      } while (fixes > CAP && essai++ < 12);
      for (k = 0; k < 3; k++) F[types[k]].fixe = F[types[k]].n; api.nfFixe = nf;
    }
    var dirX = 0, dirZ = -1;
    api.maj = function (dt, camera) {
      var c = A.cam, i, b, k, x, z, a, D, f, co, si, ca, t = A.t, p;
      p = camera.matrixWorld.elements; x = -p[8]; z = -p[10]; D = Math.sqrt(x * x + z * z); if (D > .25) { x /= D; z /= D; } else x = z = 0;
      if (Math.abs(c.x - mx) + Math.abs(c.z - mz) + Math.abs(c.y - my) > 60 || Math.abs(A.nuit - (api.nuit || 0)) > .03 || Math.abs(x - dirX) + Math.abs(z - dirZ) > .22) {
        dirX = x; dirZ = z; mx = c.x; mz = c.z; my = c.y; api.nuit = A.nuit; amarres(); }
      for (i = 0; i < 3; i++) F[types[i]].n = F[types[i]].fixe; F.voiles.n = F.ferry.n = 0; nf = api.nfFixe; ns = 0;
      for (i = 0; i < mobiles.length; i++) {
        b = mobiles[i]; x = b.cx - c.x; z = b.cz - c.z; if (x * x + z * z > 4.2e7) continue;
        a = b.ph + b.s * b.v * t / b.R; co = Math.cos(b.an); si = Math.sin(b.an); k = Math.cos(a) * b.R; p = Math.sin(a) * b.R * b.e; x = b.cx + k * co - p * si; z = b.cz + k * si + p * co;
        D = (x - c.x) * (x - c.x) + (z - c.z) * (z - c.z) + c.y * c.y; k = b.L * 420; if (D > k * k) continue;
        k = -Math.sin(a) * b.R * b.s; p = Math.cos(a) * b.R * b.e * b.s; ca = Math.atan2(k * co - p * si, -(k * si + p * co));
        poser(F[b.t], x, 0, z, ca, b.L, b.c); if (D < 2.5e7) sillage(x, z, ca, b.L, b.v, -b.s / b.R);
        if (A.nuit > .05) { feu(x, b.t === 'voiles' ? b.L * 1.2 : b.L * .24, z, 1, .95, .85, .5); feu(x + Math.cos(ca) * b.L * .1, 1.6, z + Math.sin(ca) * b.L * .1, .1, 1, .3, .3); feu(x - Math.cos(ca) * b.L * .1, 1.6, z - Math.sin(ca) * b.L * .1, 1, .1, .05, .3); }
      }
      f = ligne; k = Math.sqrt((f.x1 - f.x0) * (f.x1 - f.x0) + (f.z1 - f.z0) * (f.z1 - f.z0)); a = (t * f.v + 1500) % (2 * k); p = a < k ? 1 : -1; a = (a < k ? a : 2 * k - a) / k; x = melange(f.x0, f.x1, a); z = melange(f.z0, f.z1, a);
      ca = Math.atan2((f.x1 - f.x0) * p, -(f.z1 - f.z0) * p); poser(F.ferry, x, 0, z, ca, f.L, f.c); sillage(x, z, ca, f.L, f.v, 0); if (A.nuit > .05) for (k = -4; k <= 4; k++) feu(x + Math.sin(ca) * k * 18, 20, z - Math.cos(ca) * k * 18, 1, .86, .62, 1);
      for (i = 0; i < mouilles.length; i++) { b = mouilles[i]; poser(F.ferry, b[0], 0, b[1], b[2] * RAD, b[3], b[5] || (b[5] = coul(b[4]))); if (A.nuit > .05) for (k = -5; k <= 5; k++) feu(b[0] + Math.sin(b[2] * RAD) * k * b[3] * .085, 14 + 9 * (1 - Math.abs(k) / 6), b[1] - Math.cos(b[2] * RAD) * k * b[3] * .085, 1, .86, .62, .9); }
      for (i = 0; i < places.length; i++) { b = places[i]; ca = b.cap * RAD; if (b.vitesse) { b.pos.x += Math.sin(ca) * b.vitesse * dt; b.pos.z -= Math.cos(ca) * b.vitesse * dt; } poser(F[b.type], b.pos.x, b.pos.y || 0, b.pos.z, ca, b.longueur, b.c); if (b.vitesse) sillage(b.pos.x, b.pos.z, ca, b.longueur, b.vitesse, 0); if (A.nuit > .05) feu(b.pos.x, b.longueur * (b.type === 'ferry' ? .16 : .3) + 1, b.pos.z, 1, .92, .78, .6); }
      api.total = 0;
      for (i = 0; i < types.length; i++) { f = F[types[i]]; f.m.visible = f.n > 0; f.g.instanceCount = f.n; api.total += f.n; if (f.n) { A.envoi(f.g.attributes.iP, f.n * 4); A.envoi(f.g.attributes.iE, f.n * 4); } }
      ms.visible = ns > 0; if (ns) { gs.instanceCount = ns; A.envoi(gs.attributes.iP, ns * 4); A.envoi(gs.attributes.iE, ns * 4); }
      mf.visible = nf > 0; if (nf) { gf.setDrawRange(0, nf); A.envoi(gf.attributes.position, nf * 3); A.envoi(gf.attributes.aL, nf * 4); }
    };
    var res = { type: 'bateau', haut: 0 };
    api.obstacle = function (x, y, z, r) {                    // seulement les grands : ferry, paquebots, bateaux posés par le jeu, gros yachts
      var f = F.ferry, k, dx, dz, a, b, L, c, s, i; if (y > 60) return null;
      function dans(X, Z, cap, L, bau, H) { dx = x - X; dz = z - Z; if (dx * dx + dz * dz > (L * .5 + r) * (L * .5 + r) || y - r > H) return false; c = Math.cos(cap); s = Math.sin(cap); a = Math.abs(dx * c + dz * s); b = Math.abs(-dx * s + dz * c); return a < L * bau + r && b < L * .5 + r; }
      for (k = 0; k < f.n; k++) if (dans(f.P[k * 4], f.P[k * 4 + 2], f.P[k * 4 + 3], f.E[k * 4], .08, f.E[k * 4] * .15)) { res.haut = f.E[k * 4] * .15; return res; }
      for (k = 0; k < places.length; k++) { b = places[k]; L = b.longueur; if (b.type !== 'ferry' && dans(b.pos.x, b.pos.z, b.cap * RAD, L, .13, L * .25)) { res.haut = L * .25; return res; } }
      for (k = 0; k < proches.length; k++) { i = proches[k]; if (dans(ax[i], az[i], ac[i], al[i], .12, al[i] * .22)) { res.haut = al[i] * .22; return res; } }
      return null;
    };
    api.octets = function () { var o = n * 17, k; for (k in F) o += F[k].max * 32; return o + NF * 28 + NS * 32; };
    api.deplacer = function (dx, dz) { places.forEach(function (b) { b.pos.x -= dx; b.pos.z -= dz; }); };
    api.detruire = function () { for (var k in F) F[k].g.dispose(); gs.dispose(); gf.dispose(); };
    return api;
  }

  /* ================================================================== pluie : traits fins autour de la caméra, couchés par la vitesse */
  function Pluie(A) {
    var THREE = A.THREE, N = A.q.pluie, h = suite(808), p = new Float32Array(N * 4), i, api = {}, BX = 13, av = new THREE.Vector3(1e9, 0, 0), dep = new THREE.Vector3(), vit = new THREE.Vector3(), cible = new THREE.Vector3();
    for (i = 0; i < N * 4; i++) p[i] = h();
    var base = new THREE.BufferGeometry(); A.attributs(base, [['position', new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3]]); base.setIndex([0, 1, 2, 0, 2, 3]);
    var u = { uDep: { value: dep }, uVit: { value: vit }, uQ: { value: 0 } }, g = A.instances(base, [['iG', p, 4, 1]], N);
    var m = new THREE.Mesh(g, A.nuanceur({ side: THREE.DoubleSide, u: u, vs: ['attribute vec4 iG; uniform vec3 uDep; uniform vec3 uVit; uniform float uQ; varying vec3 vK;',
      'void main() { vec3 q = (fract(iG.xyz + uDep) - .5) * ' + BX.toFixed(1) + '; float D = length(q), v = length(uVit); vec3 d = uVit / max(v, .01), l = d * min(v * .022, 2.6); vec3 c = cross(normalize(q + 1e-4), d); c = normalize(c + 1e-5) * max(.006, .75 * D / dPx);',
      '  vec3 r = q + l * (position.y - .5) + c * position.x; vK = vec3(position.x, position.y, step(iG.w, uQ) * smoothstep(' + (BX * .5).toFixed(1) + ', ' + (BX * .28).toFixed(1) + ', D) * smoothstep(.8, 2.2, D)); gl_Position = vK.z < .01 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(dCam + r, 1.); }'].join('\n'),
      fs: ['varying vec3 vK;', 'void main() { float a = (1. - vK.x * vK.x) * smoothstep(0., .25, vK.y) * smoothstep(1., .6, vK.y) * vK.z * .42; gl_FragColor = vec4(dCiel * 1.1 + dSolC * .12 + vec3(.004), a);', FIN_OPACITE, '}'].join('\n') }));
    m.frustumCulled = false; m.renderOrder = 910; m.visible = false; m.name = 'pluie'; A.ajouter(m);
    api.maj = function (dt) {
      var q = A.met.pluie || 0, c = A.cam, sous = lisse(400, -100, c.y - (A.met.base + (A.met.nuages > .7 ? 300 : 900)));
      u.uQ.value = q * sous; m.visible = q * sous > .01; if (!m.visible) { av.copy(c); return; }
      cible.set(A.vent.x, -8.5, A.vent.z); if (dt > 1e-4 && av.distanceToSquared(c) < 400) { cible.x -= (c.x - av.x) / dt; cible.y -= (c.y - av.y) / dt; cible.z -= (c.z - av.z) / dt; }
      vit.lerp(cible, Math.min(1, dt * 6 + .02)); av.copy(c);
      dep.x = (dep.x + cible.x * dt / BX) % 1; dep.y = (dep.y + cible.y * dt / BX) % 1; dep.z = (dep.z + cible.z * dt / BX) % 1;
    };
    api.octets = function () { return N * 16; };
    api.deplacer = function (dx, dz) { av.x -= dx; av.z -= dz; };
    api.detruire = function () { g.dispose(); base.dispose(); };
    return api;
  }

  /* ================================================================== spectacle : traces, secours, trafic, éclairs, rideaux de pluie, pare-brise */

  function Spectacle(A, d) {
    var THREE = A.THREE, M = A.monde, P = A.particules, al = suite(1789), api = {}, sg = solGL(A);

    /* ---- traces de pneus : un ruban d’asphalte noirci par roue, écrit au fur et à mesure dans un tampon tournant */
    var NT = A.qualite === 'eco' ? 500 : 1100, tp = new Float32Array(NT * 12), ta = new Float32Array(NT * 8), tn = 0, tmax = 0, roues = [], gt = new THREE.BufferGeometry(), ti = [], i;
    for (i = 0; i < NT; i++) ti.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    A.attributs(gt, [['position', tp, 3], ['aT', ta, 2]]); gt.setIndex(ti); gt.setDrawRange(0, 0); [gt.attributes.position, gt.attributes.aT].forEach(function (a) { a.setUsage(THREE.DynamicDrawUsage); });
    var mt = new THREE.Mesh(gt, A.nuanceur({ side: THREE.DoubleSide, vs: 'attribute vec2 aT; varying vec2 vT; varying vec3 vR; void main() { vT = aT; vR = position - dCam; vec4 m = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; vec4 c = projectionMatrix * vec4(m.xyz * .9965, 1.); gl_Position.z = c.z / c.w * gl_Position.w; }',
      fs: ['varying vec2 vT; varying vec3 vR;', 'void main() { float y = abs(vT.y), g = .72 + .28 * creneau(vT.y * 2.6, .72, fwidth(vT.y) * 2.6) ; float a = vT.x * smoothstep(1., .72, y) * g * (.80 + .35 * dBruit((vR.xz + dCam.xz) * vec2(3.1, 2.7))); gl_FragColor = vec4(mBrume(vec3(.017, .016, .017) * (dSolC * .8 + dCiel), vR, dCam.y), clamp(a, 0., .88));', FIN_OPACITE, '}'].join('\n') }));
    mt.frustumCulled = false; mt.renderOrder = -3; mt.visible = false; mt.name = 'traces'; A.ajouter(mt);
    /* cle : numéro de roue ; demi : demi-largeur (m) ; force 0..1, 0 = la roue ne marque plus */
    d.traces = function (cle, x, z, demi, force) {
      var r = roues[cle] || (roues[cle] = { on: false, x: 0, z: 0, f: 0, ax: 0, az: 0, bx: 0, bz: 0 }), dx, dz, l, nx, nz, o, k, y;
      if (!(force > .01)) { r.on = false; return; }
      if (!r.on) { r.on = true; r.x = x; r.z = z; r.f = 0; r.neuf = true; return; }
      dx = x - r.x; dz = z - r.z; l = Math.sqrt(dx * dx + dz * dz); if (l < 1.1) return; if (l > 60) { r.x = x; r.z = z; r.neuf = true; return; }
      nx = -dz / l * demi; nz = dx / l * demi; if (r.neuf) { r.ax = r.x + nx; r.az = r.z + nz; r.bx = r.x - nx; r.bz = r.z - nz; r.neuf = false; }
      o = tn * 12; y = M.hauteur(r.x, r.z) + .06; tp[o] = r.ax; tp[o + 1] = y; tp[o + 2] = r.az; tp[o + 3] = r.bx; tp[o + 4] = y; tp[o + 5] = r.bz;
      r.ax = x + nx; r.az = z + nz; r.bx = x - nx; r.bz = z - nz; y = M.hauteur(x, z) + .06; tp[o + 6] = r.ax; tp[o + 7] = y; tp[o + 8] = r.az; tp[o + 9] = r.bx; tp[o + 10] = y; tp[o + 11] = r.bz;
      k = tn * 8; ta[k] = ta[k + 2] = r.f; ta[k + 4] = ta[k + 6] = force; ta[k + 1] = ta[k + 5] = 1; ta[k + 3] = ta[k + 7] = -1;
      r.f = force; r.x = x; r.z = z; tn = (tn + 1) % NT; tmax = Math.min(NT, tmax + 1); api.sale = true;
    };
    d.effacerTraces = function () { tn = tmax = 0; roues.length = 0; gt.setDrawRange(0, 0); mt.visible = false; };

    /* ---- véhicules : silhouettes extrudées (secours, navettes) ; l’avant regarde −z */
    /* pts : contour convexe [z, y] dans le sens des aiguilles d’une montre vu de la droite ; cols : couleur de chaque tranche (défaut col), lum : sa lumière */
    function profil(m, pts, L, col, cols, lum, rentre) {
      var n = pts.length, k, a, b, x = L / 2, s; for (k = 0; k < n; k++) { a = pts[k]; b = pts[(k + 1) % n]; var xa = x - (rentre && a[1] > rentre ? .16 : 0), xb = x - (rentre && b[1] > rentre ? .16 : 0); m.face([-xb, b[1], b[0]], [xb, b[1], b[0]], [xa, a[1], a[0]], [-xa, a[1], a[0]], cols && cols[k] || col, lum && lum[k] || 0); }
      for (s = -1; s <= 1; s += 2) for (k = 1; k < n - 1; k++) { a = pts[0]; b = pts[k]; var c = pts[k + 1], q = function (p) { return [s * (x - (rentre && p[1] > rentre ? .16 : 0)), p[1], p[0]]; }; if (s < 0) m.face(q(a), q(c), q(b), null, col); else m.face(q(a), q(b), q(c), null, col); }
    }
    function flanc(m, x, z0, z1, y0, y1, col, lum, x1) { x1 = x1 === undefined ? x : x1; m.face([x, y0, z1], [x, y0, z0], [x1, y1, z0], [x1, y1, z1], col, lum); m.face([-x, y0, z0], [-x, y0, z1], [-x1, y1, z1], [-x1, y1, z0], col, lum); }
    function roue(m, x, z, R, l) {
      [-1, 1].forEach(function (s) { var k, n = 12, a, b, e = s * x, i = s * (x - l); for (k = 0; k < n; k++) { a = k / n * 6.2832; b = (k + 1) / n * 6.2832; var A1 = [Math.cos(a) * R, Math.sin(a) * R], B1 = [Math.cos(b) * R, Math.sin(b) * R], f = .56;
        if (s < 0) { m.face([i, R + A1[1], z + A1[0]], [i, R + B1[1], z + B1[0]], [e, R + B1[1], z + B1[0]], [e, R + A1[1], z + A1[0]], '#17181a'); m.face([e, R + A1[1], z + A1[0]], [e, R + B1[1], z + B1[0]], [e, R + B1[1] * f, z + B1[0] * f], [e, R + A1[1] * f, z + A1[0] * f], '#1c1d1f'); m.face([e + .05, R + A1[1] * f, z + A1[0] * f], [e + .05, R + B1[1] * f, z + B1[0] * f], [e + .01, R, z], null, '#a7adb2'); }
        else { m.face([e, R + A1[1], z + A1[0]], [e, R + B1[1], z + B1[0]], [i, R + B1[1], z + B1[0]], [i, R + A1[1], z + A1[0]], '#17181a'); m.face([e, R + A1[1] * f, z + A1[0] * f], [e, R + B1[1] * f, z + B1[0] * f], [e, R + B1[1], z + B1[0]], [e, R + A1[1], z + A1[0]], '#1c1d1f'); m.face([e - .01, R, z], [e - .05, R + B1[1] * f, z + B1[0] * f], [e - .05, R + A1[1] * f, z + A1[0] * f], null, '#a7adb2'); } } });
    }
    function face4(m, L, y0, y1, z, col, lum) { [-1, 1].forEach(function (s) { var a = s * L - .2, b = s * L + .2; if (z < 0) m.face([b, y0, z], [a, y0, z], [a, y1, z], [b, y1, z], col, lum); else m.face([a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z], col, lum); }); }
    function vehicule(f) { var m = new Maq(); f(m); return m.geometrie(A); }
    var gPompe = vehicule(function (m) {                 // camion incendie d’aéroport : trois essieux, cabine avancée, canon sur le toit
      var R = '#c8141b', V = '#121c25', J = '#f2d21b', G = '#b4b9bd', x = 1.5;
      profil(m, [[5.55, .62], [-5.35, .62], [-5.6, .78], [-5.62, 1.15], [5.6, 1.15]], 2.96, '#24262a', { 2: '#f1f1ed' });
      profil(m, [[-2.35, 1.12], [-5.6, 1.12], [-5.66, 1.78], [-4.98, 3.22], [-4.6, 3.34], [-2.35, 3.34]], 2.96, R, { 2: V, 4: '#e2e2de' }, { 2: .22 });
      profil(m, [[5.6, 1.12], [-2.28, 1.12], [-2.28, 3.30], [-2.0, 3.46], [5.3, 3.46], [5.6, 3.25]], 3.0, R, { 3: G });
      flanc(m, x - .012, -5.3, -4.0, 1.95, 2.95, V, .22); flanc(m, x - .012, -3.8, -2.6, 1.95, 2.95, V, .22); flanc(m, x - .010, -5.6, -2.36, 1.42, 1.70, J);
      [[-1.9, -.2], [0, 1.7], [1.9, 3.6]].forEach(function (q) { flanc(m, x + .012, q[0], q[1], 1.78, 3.06, G); flanc(m, x + .016, q[0], q[1], 2.40, 2.44, '#7d8388'); }); flanc(m, x + .012, 3.85, 5.4, 1.78, 3.06, '#a01016');
      flanc(m, x + .010, -2.2, 5.55, 1.36, 1.64, J); m.boite(0, 1.30, 5.62, 2.7, 1.6, .05, J, 0); m.boite(0, 1.5, 5.66, 1.7, 1.5, .05, '#9da3a8'); face4(m, 1.25, 1.18, 1.32, 5.70, '#ff2a18', .8);
      face4(m, 1.12, .84, 1.06, -5.66, '#fff6dc', 1); m.boite(0, 1.34, -5.66, 1.3, .26, .05, '#1b1d20');
      m.boite(0, 3.46, 2.4, 2.4, .22, 4.6, '#8c9297'); m.boite(.9, 3.68, 2.2, .5, .10, 5.4, '#d8dbdd'); m.tour(0, 3.34, -3.5, [[0, .42], [.35, .34], [.55, .18]], 10, 'y', '#d9d9d4'); m.tour(0, 3.98, -4.4, [[-1.35, .10, '#8b1015'], [-1.0, .07], [1.0, .12]], 8, 'z', '#e6e6e2');
      m.boite(0, 3.34, -4.55, 2.5, .20, .34, '#2a55ff', 1); m.boite(0, 3.46, 5.1, 2.5, .18, .30, '#2a55ff', 1); m.boite(1.62, 2.1, -5.35, .10, .62, .26, '#17181a'); m.boite(-1.62, 2.1, -5.35, .10, .62, .26, '#17181a');
      roue(m, 1.48, -3.55, .70, .48); roue(m, 1.48, 1.95, .70, .48); roue(m, 1.48, 3.55, .70, .48);
    }), gAmbu = vehicule(function (m) {
      var B = '#f4f4f1', V = '#121c25', x = 1.02;
      profil(m, [[2.95, .42], [-2.86, .42], [-2.98, .72], [-2.92, 1.08], [-2.05, 1.36], [-1.22, 2.24], [-.95, 2.42], [2.86, 2.42], [2.98, 2.2]], 2.04, B, { 1: '#3a3d41', 4: V, 0: '#24262a' }, { 4: .22 }, 1.5);
      flanc(m, x + .006, -1.72, -.72, 1.42, 1.98, V, .2, x - .10); flanc(m, x + .006, -.45, .75, 1.46, 1.98, V, .3, x - .10); flanc(m, x + .010, -2.7, 2.93, .82, 1.14, '#e01b26'); flanc(m, x + .010, -2.7, 2.93, 1.18, 1.30, '#f4d01c');
      m.boite(0, .95, 2.97, 1.8, 1.25, .04, '#e01b26'); m.boite(0, 1.55, 3.0, 1.5, .55, .04, V, .3); m.boite(0, .45, 2.98, 1.9, .18, .12, '#2a2c30'); face4(m, .92, 1.0, 1.35, 3.02, '#ff2a18', .8); face4(m, .74, .80, .98, -2.98, '#fff6dc', 1); m.boite(0, .82, -2.96, .8, .14, .05, '#1b1d20');
      m.boite(0, 2.42, -.75, 1.5, .16, .30, '#2a55ff', 1); m.boite(0, 2.42, 2.6, 1.5, .14, .24, '#2a55ff', 1); m.boite(1.13, 1.35, -1.75, .12, .30, .16, '#17181a'); m.boite(-1.13, 1.35, -1.75, .12, .30, .16, '#17181a');
      roue(m, 1.0, -1.95, .36, .24); roue(m, 1.0, 1.75, .36, .24);
    }), gNavette = vehicule(function (m) {
      var x = 1.4, k; profil(m, [[5.7, .36], [-5.6, .36], [-5.78, .7], [-5.74, 1.15], [-5.45, 2.75], [-5.2, 2.95], [5.5, 2.95], [5.72, 2.7]], 2.8, [1, 1, 1]); for (k = 3; k < m.k * 4; k += 4) m.c[k] = -1;
      m.face([1.25, 1.22, -5.745], [-1.25, 1.22, -5.745], [-1.25, 2.55, -5.50], [1.25, 2.55, -5.50], '#121c25', .35); m.boite(0, 1.35, 5.71, 2.4, 1.1, .04, '#121c25', .4); flanc(m, x + .012, -5.2, 5.4, 1.22, 2.42, '#121c25', .5); for (k = 0; k < 6; k++) flanc(m, x + .018, -3.7 + k * 1.55, -3.62 + k * 1.55, 1.2, 2.44, '#dfe3e6'); flanc(m, x + .012, -5.6, 5.6, .40, .58, '#3a3f45');
      face4(m, 1.05, .74, .94, -5.80, '#fff6dc', 1); face4(m, 1.1, .8, 1.1, 5.76, '#ff2a18', .6); m.boite(0, 2.95, 1, 1.8, .22, 3, '#c9ced2'); roue(m, 1.36, -3.7, .48, .30); roue(m, 1.36, 3.5, .48, .30);
    });
    var gVeh = matMaq(A, true, {}, {}), pompes = Famille(A, gPompe, ['iP', 'iE'], 8, gVeh), ambus = Famille(A, gAmbu, ['iP', 'iE'], 6, gVeh), navettes = Famille(A, gNavette, ['iP', 'iE'], 10, gVeh), ligneT = Famille(A, maqLigne(A), ['iP', 'iE'], 2, gVeh);
    [pompes, ambus, navettes, ligneT].forEach(function (f) { f.m.castShadow = f.m.receiveShadow = true; });

    /* gyrophares : deux éclats décalés par véhicule, bleus ; plus les feux de l’avion qui roule */
    var NG = 34, gp = new Float32Array(NG * 3), ga = new Float32Array(NG * 4), gg = new THREE.BufferGeometry(), ng = 0; A.attributs(gg, [['position', gp, 3], ['aL', ga, 4]]);
    var ptG = new THREE.Points(gg, A.points('gyro', 'attribute vec4 aL; void feu(out vec3 p, out vec3 c, out float t, out float e) { p = position; c = aL.rgb; t = .75; float f = fract(dTemps * 1.9 + aL.a); e = aL.a < -.5 ? .8 * mix(.5, 1., dNuit) : (smoothstep(.10, .02, abs(f - .12)) + smoothstep(.10, .02, abs(f - .34))) * mix(1.6, 3.2, dNuit); }', {})); ptG.frustumCulled = false; ptG.renderOrder = 73; ptG.visible = false; A.ajouter(ptG);
    /* lueur bleue qui balaie le sol autour des véhicules, de nuit */
    var gHalo = (function () { var g = new THREE.CircleGeometry(1, 20); g.rotateX(-Math.PI / 2); return A.garder(g); })();
    var halos = Famille(A, gHalo, ['iP'], 14, A.nuanceur({ additif: true, u: sg.u, vs: [sg.src, 'attribute vec4 iP; varying vec2 vQ; varying float vP;', 'void main() { vec3 p = vec3(iP.x + position.x * 17., 0., iP.z + position.z * 17.); p.y = altSol(p.xz, iP.y); vQ = position.xz; vP = iP.w; vec4 m = viewMatrix * vec4(p, 1.); gl_Position = dNuit < .05 ? vec4(2., 2., 2., 1.) : projectionMatrix * m; vec4 c = projectionMatrix * vec4(m.xyz * .996, 1.); gl_Position.z = c.z / c.w * gl_Position.w; }'].join('\n'),
      fs: 'varying vec2 vQ; varying float vP; void main() { float r = length(vQ), f = fract(dTemps * 1.9 + vP), e = smoothstep(.10, .02, abs(f - .12)) + smoothstep(.10, .02, abs(f - .34)), b = .45 + .55 * cos(atan(vQ.y, vQ.x) - dTemps * 9. - vP * 6.); gl_FragColor = vec4(vec3(.05, .16, 1.) * pow(max(0., 1. - r), 2.) * (e * .55 + b * b * .30) * dNuit, 1.); }' }), -2);

    /*
     * Secours : d.secours(piste, oui, { suivre:true }) → objet, ou null. piste : '04R', 'nice-04r' ou { x, z, cap (degrés), largeur, longueur } (seuil).
     * Quatre camions et deux ambulances attendent le long de la piste, gyrophares allumés ; quand l’avion passe devant eux, ils
     * démarrent, le rattrapent et l’entourent une fois arrêté. s.arroser(oui) : les canons déversent leur mousse. d.secours(null) les renvoie.
     */
    var S = null;
    function trouver(p) {
      if (p && typeof p === 'object' && p.a === undefined) { var c = nombre(p.cap, 0) * RAD; return { x: p.x, z: p.z, dx: Math.sin(c), dz: -Math.cos(c), L: p.longueur || 2500, W: p.largeur || 45 }; }
      var k, q, i, dx, dz, L; for (k = 0; k < A.pistes.length; k++) { q = A.pistes[k]; i = p === q ? 0 : q.id === p ? 0 : q.noms.indexOf(p); if (i < 0) continue; var a = i ? q.b : q.a, b = i ? q.a : q.b; dx = b.x - a.x; dz = b.z - a.z; L = Math.sqrt(dx * dx + dz * dz); return { x: a.x, z: a.z, dx: dx / L, dz: dz / L, L: L, W: q.largeur }; }
      return null;
    }
    function nombre(v, d0) { return typeof v === 'number' && v - v === 0 ? v : d0; }
    d.secours = function (piste, oui, o) {
      var k, v, r; if (S) { for (k = 0; k < S.v.length; k++) { v = S.v[k]; v.f.retirer(v.r); halos.retirer(v.h); } S = null; }
      if (!piste || oui === false) return null; r = trouver(piste); if (!r) return null; o = o || {};
      S = { r: r, v: [], suivre: o.suivre !== false, jet: false, sp: 0, tp: 0, vp: 0, x: 0, z: 0, neuf: true };
      for (k = 0; k < 6; k++) {
        var pompe = k !== 2 && k !== 5, s = Math.min(r.L * .75, [430, 640, 700, 980, 1330, 1390][k] * (r.L < 1500 ? .5 : 1)), c = k % 2 ? 1 : -1, t = c * (r.W / 2 + 21);
        for (var e = 0; e < 7 && (M.distRivage(r.x + r.dx * s - r.dz * t, r.z + r.dz * s + r.dx * t) < 7 || pisteSous(r.x + r.dx * s - r.dz * t, r.z + r.dz * s + r.dx * t)); e++) { if (e === 0) { c = -c; t = c * (r.W / 2 + 21); } else t = c * (r.W / 2 + 21 - e * 2); }
        v = { f: pompe ? pompes : ambus, s: s, t: t, c: c, vit: 0, cap: 0, k: k, pompe: pompe, ph: al(), y: 0, x: 0, z: 0, reste: 0, attend: 1.2 + k * .5 }; v.r = v.f.ajouter({}); v.h = halos.ajouter({}); v.cap = Math.atan2(r.dx, -r.dz) + c * -.5; S.v.push(v);
      }
      S.arroser = function (b) { S.jet = b !== false; return S; }; S.vehicules = S.v; return S;
    };
    function pisteSous(x, z) { return A.piste ? !!A.piste(x, z, 4, 0) : false; }
    function majSecours(dt) {
      var r = S.r, a = A.sujet, rx = a.x - r.x, rz = a.z - r.z, sa = rx * r.dx + rz * r.dz, ta = -rx * r.dz + rz * r.dx, k, v, but, bt, dv, e, au = a.y - M.hauteur(a.x, a.z) < 9 && Math.abs(ta) < 160 && sa > -300 && sa < r.L + 500, capB = Math.atan2(r.dx, -r.dz), n;
      if (S.neuf) { S.sp = sa; S.neuf = false; } else if (dt > 0) S.vp += (borne((sa - S.sp) / dt, -120, 120) - S.vp) * Math.min(1, dt * 3); S.sp = sa;
      for (k = 0; k < S.v.length; k++) {
        v = S.v[k]; but = v.s; bt = v.c * (r.W / 2 + 21); e = 0;
        if (S.suivre && au && (sa > v.s - 60 || Math.abs(S.vp) < 25)) { if (v.attend > 0) v.attend -= dt; else { but = sa + [-38, 30, -52, -20, 44, -62][k]; bt = Math.abs(but - v.s) > 90 ? v.c * (r.W / 2 + 9) : v.c * (r.W * .18 + 21 + (k % 3) * 3) + (Math.abs(ta) > 12 ? ta * .85 : 0); e = 1; } }
        n = but - v.s; dv = e ? borne(n * .45, -14, 27) : 0; if (e && Math.abs(S.vp) > 8 && n > 0) dv = Math.min(27, dv + S.vp * .5); v.vit += borne(dv - v.vit, -5 * dt, 3.2 * dt); v.s += v.vit * dt; dv = borne((bt - v.t) * .5, -4, 4) * Math.min(1, Math.abs(v.vit) / 6); v.t += dv * dt;
        e = Math.abs(v.vit) > .8 ? capB + Math.atan2(dv, Math.abs(v.vit)) * (v.vit < 0 ? -1 : 1) + (v.vit < 0 ? Math.PI : 0) : v.attend > 0 ? capB - v.c * .5 : Math.atan2(rx - (v.s * r.dx - v.t * r.dz), -(rz - (v.s * r.dz + v.t * r.dx)));
        n = ((e - v.cap + Math.PI) % 6.28318 + 6.28318) % 6.28318 - Math.PI; v.cap += borne(n, -1.1 * dt, 1.1 * dt);
        v.x = r.x + v.s * r.dx - v.t * r.dz; v.z = r.z + v.s * r.dz + v.t * r.dx; v.y = Math.max(M.hauteur(v.x, v.z), 0) + .03; v.f.poser(v.r, 0, v.x, v.y, v.z, v.cap); v.f.poser(v.r, 1, 1, 1, 1, 1); halos.poser(v.h, 0, v.x, v.y, v.z, v.ph);
        n = v.pompe ? 3.62 : 2.62; dv = v.pompe ? 4.75 : .75; var sx = Math.sin(v.cap), cz = Math.cos(v.cap);
        for (e = -1; e <= 1; e += 2) if (ng < NG) { gp[ng * 3] = v.x + sx * dv + cz * e * (v.pompe ? 1.05 : .62); gp[ng * 3 + 1] = v.y + n; gp[ng * 3 + 2] = v.z - cz * dv + sx * e * (v.pompe ? 1.05 : .62); ga[ng * 4] = .10; ga[ng * 4 + 1] = .26; ga[ng * 4 + 2] = 1; ga[ng * 4 + 3] = v.ph + (e > 0 ? .5 : 0) - Math.floor(v.ph + (e > 0 ? .5 : 0)); ng++; }
        if (S.jet && v.pompe && Math.abs(v.vit) < 1.5) {           // lance à mousse : arc blanc de la tourelle vers l’avion
          var ux = a.x - v.x, uz = a.z - v.z, dd = Math.sqrt(ux * ux + uz * uz); if (dd > 95 || dd < 6) continue; ux /= dd; uz /= dd; v.reste += 42 * dt; var h0 = Math.sqrt(dd * 9.8 / .9), vh = h0 * .86, vv = h0 * .56;
          for (; v.reste > 1; v.reste--) { var g = .92 + .16 * al(); P.naitre(v.x + ux * 5, v.y + 3.7, v.z + uz * 5, ux * vh * g + (al() - .5) * 1.6, vv * g, uz * vh * g + (al() - .5) * 1.6, 2 * vv / 9.8 + .25 + .3 * al(), .30, 1.5 + 1.0 * al(), .93, .95, .97, .62, 0, 0, .05, -9.8, .12); }
        }
      }
    }

    /* ---- vie de l’aéroport : navettes et tracteurs qui font la noria sur l’aire de trafic, un avion de ligne qui rejoint la piste */
    var ronde = A.pistesZone.some(function (p) { return p.aero === 'nice'; }) ? [700, -395, 1010, -505, 1130, -560, 1300, -668, 1410, -742, 1500, -830, 1488, -846, 1392, -764, 1290, -690, 1118, -580, 1000, -526, 700, -415] : null, lr = 0, lrs = [], nav = [];
    if (ronde) {
      for (i = 0; i < ronde.length; i += 2) { var j = (i + 2) % ronde.length, l0 = Math.sqrt(Math.pow(ronde[j] - ronde[i], 2) + Math.pow(ronde[j + 1] - ronde[i + 1], 2)); lrs.push(l0); lr += l0; }
      for (i = 0; i < (A.qualite === 'eco' ? 4 : 9); i++) { var cn = coul(['#e9ecef', '#f0c419', '#e9ecef', '#2b7bd1', '#e4602a', '#e9ecef', '#f0c419', '#dfe3e6', '#2b7bd1'][i]), nv = navettes.ajouter({}); nav.push({ r: nv, s: i / 9 * lr + 40 * al(), v: 5.5 + 3.5 * al(), c: cn, e: [1, .55, .62, 1, .55, .62, .5, 1, .6][i] }); }
    }
    var taxi = null, p4 = null; A.pistesZone.forEach(function (p) { if (p.id === 'nice-04l') p4 = p; });
    if (p4) { var tl = Math.sqrt(Math.pow(p4.b.x - p4.a.x, 2) + Math.pow(p4.b.z - p4.a.z, 2)), tx = (p4.b.x - p4.a.x) / tl, tz = (p4.b.z - p4.a.z) / tl; taxi = [0, 1].map(function (k) { var c = coul(DERIVES[k ? 4 : 0]), r = ligneT.ajouter({}); ligneT.poser(r, 1, k ? .92 : 1, c[0], c[1], c[2]); return { r: r, s: k ? tl * .62 : tl * .22 }; }); }
    function majTrafic(dt) {
      var k, n, s, i0, f, x, z, c; if (!A.eveil || Math.abs(A.cam.x - 1100) + Math.abs(A.cam.z + 200) > 9000) return false;
      for (k = 0; k < nav.length; k++) { n = nav[k]; n.s = (n.s + n.v * dt) % lr; s = n.s; for (i0 = 0; s > lrs[i0] && i0 < lrs.length - 1; i0++) s -= lrs[i0]; f = s / lrs[i0]; i = i0 * 2; var i1 = (i + 2) % ronde.length; x = melange(ronde[i], ronde[i1], f); z = melange(ronde[i + 1], ronde[i1 + 1], f); c = Math.atan2(ronde[i1] - ronde[i], -(ronde[i1 + 1] - ronde[i + 1])); if (n.cap === undefined) n.cap = c; c = ((c - n.cap + Math.PI) % 6.28318 + 6.28318) % 6.28318 - Math.PI; n.cap += borne(c, -1.2 * dt, 1.2 * dt); navettes.poser(n.r, 0, x, M.hauteur(x, z) + .03, z, n.cap); navettes.poser(n.r, 1, n.e, n.c[0], n.c[1], n.c[2]); }
      if (taxi) for (k = 0; k < taxi.length; k++) { n = taxi[k]; n.s -= 7.5 * dt; if (n.s < tl * .06) n.s = tl * .92; x = p4.a.x + tx * n.s - tz * 182; z = p4.a.z + tz * n.s + tx * 182; if (!p4.cote) { p4.cote = M.distRivage(x, z) > 40 ? 1 : -1; } if (p4.cote < 0) { x = p4.a.x + tx * n.s + tz * 182; z = p4.a.z + tz * n.s - tx * 182; } f = M.hauteur(x, z); ligneT.poser(n.r, 0, x, f + .02, z, Math.atan2(-tx, tz)); if (ng < NG) { gp[ng * 3] = x; gp[ng * 3 + 1] = f + 6.2; gp[ng * 3 + 2] = z; ga[ng * 4] = 1; ga[ng * 4 + 1] = .08; ga[ng * 4 + 2] = .05; ga[ng * 4 + 3] = .37 * k; ng++; } }
      return true;
    }

    /*
     * Éclair : d.eclair({ x, y, z, sol, energie }) (l’événement de GG.sim.meteo convient tel quel) ; sol : altitude du point touché ou
     * null (éclair qui reste dans le nuage). Trait ramifié, nuages éclairés de l’intérieur, paysage entier illuminé une fraction de seconde.
     */
    var NE = 260, ep = new Float32Array(NE * 12), eq = new Float32Array(NE * 12), ec = new Float32Array(NE * 16), ge = new THREE.BufferGeometry(), ei = []; for (i = 0; i < NE; i++) ei.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    A.attributs(ge, [['position', ep, 3], ['aB', eq, 3], ['aC', ec, 4]]); ge.setIndex(ei); var uE = { uF: { value: 0 } }, E = { t: 9, ns: 0, e: 1, x: 0, y: 0, z: 0 };
    var me = new THREE.Mesh(ge, A.nuanceur({ additif: true, side: THREE.DoubleSide, u: uE, vs: ['uniform float uF; attribute vec3 aB; attribute vec4 aC; varying vec2 vQ; varying vec3 vT; varying float vI;', 'void main() { vec4 a = viewMatrix * vec4(position, 1.), b = viewMatrix * vec4(aB, 1.), p = aC.x > .5 ? b : a; vec3 d = b.xyz - a.xyz, w = cross(d, p.xyz); float l = length(w), D = length(p.xyz), r = max(aC.w * 3.2, D / dPx * mix(4., 9., clamp(aC.z * uF, 0., 1.))); p.xyz += l > 1e-4 ? w / l * aC.y * r : vec3(0.); vQ = vec2(aC.y, r / max(D / dPx, .001)); vI = aC.z; vT = mTraverse((aC.x > .5 ? aB : position) - dCam, dCam.y); gl_Position = projectionMatrix * p; }'].join('\n'),
      fs: 'varying vec2 vQ; varying vec3 vT; varying float vI; uniform float uF; void main() { float r = abs(vQ.x), n = exp(-r * r * mix(14., 150., clamp(vI, 0., 1.))), h = pow(1. - r, 3.) * .14; gl_FragColor = vec4((vec3(1., .97, 1.) * n * 5. + vec3(.45, .55, 1.) * h * mix(.5, 3., dNuit)) * vI * uF * mix(vec3(1.), vT, .75), 1.); }' })); me.frustumCulled = false; me.visible = false; me.renderOrder = 60; me.name = 'eclair'; A.ajouter(me);
    function segment(a, b, c, x, y, z, i0, l) { var o = E.ns, k; if (o >= NE) return; for (k = 0; k < 4; k++) { ep[o * 12 + k * 3] = a; ep[o * 12 + k * 3 + 1] = b; ep[o * 12 + k * 3 + 2] = c; eq[o * 12 + k * 3] = x; eq[o * 12 + k * 3 + 1] = y; eq[o * 12 + k * 3 + 2] = z; ec[o * 16 + k * 4] = k > 1 ? 1 : 0; ec[o * 16 + k * 4 + 1] = k & 1 ? 1 : -1; ec[o * 16 + k * 4 + 2] = i0; ec[o * 16 + k * 4 + 3] = l; } E.ns++; }
    function branche(x, y, z, ux, uy, uz, l, i0, gros, prof, y1) {
      var n = Math.max(5, Math.round(l / 34)), k, p = l / n, a, b, c, bx = 0, bz = 0; for (k = 0; k < n && y > y1; k++) { bx = bx * .55 + (al() - .5) * 1.5; bz = bz * .55 + (al() - .5) * 1.5; a = x + (ux + bx) * p; b = Math.max(y1, y + uy * p * (.7 + .6 * al())); c = z + (uz + bz) * p; segment(x, y, z, a, b, c, i0 * (prof ? 1 - k / n : 1), gros); x = a; y = b; z = c; if (prof < 2 && al() < (prof ? .10 : .20)) branche(x, y, z, (al() - .5) * 2.2, -.55 - .4 * al(), (al() - .5) * 2.2, l * (.18 + .25 * al()), i0 * .42, gros * .55, prof + 1, y1); }
      return [x, z];
    }
    d.eclair = function (o) {
      o = o || {}; var y1 = o.sol === null || o.sol === false ? null : nombre(o.sol, Math.max(0, M.hauteur(o.x, o.z))); E.x = o.x; E.z = o.z; E.y = nombre(o.y, A.met.base + 250); E.e = nombre(o.energie, 1); if (E.e > 3) E.e = 1; E.t = 0; E.ns = 0; E.g = al();
      if (y1 !== null) branche(E.x, E.y, E.z, 0, -1, 0, Math.max(60, E.y - y1) * 1.05, 1, .55, 0, y1); else { branche(E.x, E.y, E.z, 1.2, -.15, .4, 1400, .7, .5, 1, E.y - 260); branche(E.x, E.y, E.z, -1.1, .05, -.5, 1200, .7, .5, 1, E.y - 260); }
      ge.setDrawRange(0, E.ns * 6); ge.attributes.position.needsUpdate = ge.attributes.aB.needsUpdate = ge.attributes.aC.needsUpdate = true;
    };
    function eclat(t, g) { return Math.max(0, t < .05 ? t / .05 : Math.exp(-(t - .05) * 11)) + (g > .3 && t > .13 ? .8 * Math.exp(-(t - .13) * 15) : 0) + (g > .6 && t > .26 ? .6 * Math.exp(-(t - .26) * 9) : 0); }
    function majEclair(dt) {
      var v = 0, D, a = A.cam; if (E.t < 1.1) { E.t += dt; v = Math.min(1.25, eclat(E.t, E.g)) * E.e; }
      A.u.dEclair.value.set(E.x, E.y, E.z, v > .01 ? v : 0); me.visible = v > .012 && E.ns > 0; uE.uF.value = v; D = Math.sqrt((a.x - E.x) * (a.x - E.x) + (a.z - E.z) * (a.z - E.z));
      api.lueur = Math.min(1, v * (.35 + .65 * lisse(15000, 1500, D))) * (d.dansNuage ? 1 : .9); if (M.lueur) M.lueur(api.lueur);
    }

    /*
     * Rideaux de pluie : d.rideaux([{ x, z, rayon, force, base, rafale }]) — colonnes d’averse sous les cellules d’orage, visibles de loin.
     * rafale 0..1 : descendante. La colonne s’épaissit, tombe plus vite, et l’air qui s’étale au sol soulève un bourrelet de poussière ou d’embruns.
     */
    var gc = (function () { var p = [], ix = [], n = 28, m = 7, k, q; for (q = 0; q <= m; q++) for (k = 0; k <= n; k++) p.push(k / n, q / m, 0); for (q = 0; q < m; q++) for (k = 0; k < n; k++) { var a = q * (n + 1) + k; ix.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); } for (k = 0; k <= n; k++) for (q = 0; q < 4; q++) p.push(k / n, q / 3, 1); var o = (m + 1) * (n + 1); for (k = 0; k < n; k++) for (q = 0; q < 3; q++) { a = o + k * 4 + q; ix.push(a, a + 4, a + 1, a + 4, a + 5, a + 1); } var g = new THREE.BufferGeometry(); A.attributs(g, [['position', new Float32Array(p), 3]]); g.setIndex(ix); return A.garder(g); })();
    var rideaux = Famille(A, gc, ['iP', 'iE'], 10, A.nuanceur({ side: THREE.DoubleSide, u: sg.u, vs: [sg.src, 'uniform vec2 dVent; attribute vec4 iP; attribute vec4 iE; varying vec3 vK; varying vec3 vR; flat varying vec4 vE; varying float vF;',
      'void main() { float a = position.x * 6.2832, y = position.y; vec2 u = vec2(cos(a), sin(a)); vec3 p; vE = iE; vK = position; if (position.z < .5) { float r = iP.w * (1. + .45 * iE.y * pow(1. - y, 6.) + .10 * sin(a * 3. + ' + phase(A, 'iP.x') + ')); p = vec3(iP.x + u.x * r, 0., iP.z + u.y * r); float so = altSol(p.xz, 0.); p.y = mix(so - 5., iE.z, y); p.xz += dVent * (1. - y) * 9.; }',
      '  else { float r = iP.w * (1.15 + .55 * fract(dTemps * .045)), g = sin(y * 3.1416); r += (y - .5) * 380. * (1. - .4 * y); p = vec3(iP.x + u.x * r, 0., iP.z + u.y * r); p.y = altSol(p.xz, 0.) + 4. + g * (70. + 90. * dBruit(vec2(a * 2., iP.z))) ; }',
      '  vR = p - dCam; vec2 v = normalize(vR.xz); vF = position.z < .5 ? abs(dot(v, u)) : 1.; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }'].join('\n'),
      fs: ['varying vec3 vK; varying vec3 vR; flat varying vec4 vE; varying float vF;', 'void main() { float al; vec3 c; float dp = smoothstep(30., 420., length(vR)); if (vK.z < .5) { float ch = .35 + .5 * vE.y, a = vK.x * 60.; float n = .5 * dBruit(vec2(a, vK.y * 5. + dTemps * ch)) + .3 * dBruit(vec2(a * 2.9 + vK.y * 2., vK.y * 9. + dTemps * ch * 1.7)) + .2 * dBruit(vec2(a * .31, 3.));',
        '    al = vE.x * (.25 + .85 * n) * pow(vF, 1.3) * smoothstep(1., .82, vK.y) * (.70 + .30 * smoothstep(0., .25, vK.y)) * .95; c = dCiel * mix(.20, .13, vE.y) + dTerre * .06 + dSolC * .02; c *= mix(vec3(1.), vec3(.82, .92, 1.02), .6); }',
        '  else { float n = dBruit(vec2(vK.x * 46. + dTemps * .15, vK.y * 3. - dTemps * .5)) * .6 + dBruit(vec2(vK.x * 120., vK.y * 7. - dTemps * .9)) * .4; if (vE.y < .05) discard; al = vE.y * smoothstep(0., .25, vK.y) * smoothstep(1., .55, vK.y) * smoothstep(.25, .75, n) * .62; c = mix(vec3(.46, .40, .32), vec3(.80, .85, .88), vE.w) * (dSolC * .22 + dCiel * .32); }',
        '  c += vec3(.55, .65, .95) * dEclair.w * .06; al *= dp; if (al < .004) discard; gl_FragColor = vec4(mBrume(c, vR, dCam.y), min(al, .92));', FIN_OPACITE, '}'].join('\n') }), 39.5), listeR = [];
    d.rideaux = function (l) {
      var k, q, o; l = l || []; while (listeR.length > l.length) rideaux.retirer(listeR.pop()); while (listeR.length < l.length) { o = rideaux.ajouter({}); if (!o) break; listeR.push(o); }
      for (k = 0; k < listeR.length; k++) { q = l[k]; rideaux.poser(listeR[k], 0, q.x, 0, q.z, q.rayon || 900); rideaux.poser(listeR[k], 1, borne(nombre(q.force, .7), 0, 1), borne(nombre(q.rafale, 0), 0, 1), nombre(q.base, A.met.base) + 60, M.distRivage(q.x, q.z) < 0 ? 1 : 0); }
      return listeR.length;
    };

    /*
     * Pare-brise : d.pluieVitre({ force 0..1, vitesse m/s, givre 0..1, q (attitude de l’avion, un quaternion), essuie:bool }) à chaque image en vue
     * du poste ; d.pluieVitre(null) pour l’arrêter. Gouttes posées sur la vitre (elles tournent avec l’avion, pas avec la tête) ; au-delà
     * de 25 m/s elles filent en ruisseaux vers le haut et les côtés. Dans le paysage seulement : le poste, dessiné ensuite, reste sec.
     */
    var uG = { uF: { value: new THREE.Vector4() }, uAv: { value: new THREE.Matrix3() }, uEch: { value: 1 }, uCoule: { value: 0 }, uEss: { value: 0 } }, gq = new THREE.BufferGeometry(); A.attributs(gq, [['position', new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3]]);
    var vitre = new THREE.Mesh(gq, A.nuanceur({ depthTest: false, u: uG, vs: 'varying vec3 vD; varying vec3 vM; uniform mat3 uAv; void main() { vec4 q = inverse(projectionMatrix) * vec4(position.xy, 1., 1.); vec3 v = q.xyz / q.w; vM = mat3(inverse(viewMatrix)) * v; vD = uAv * vM; gl_Position = vec4(position.xy, 0., 1.); }',
      fs: ['varying vec3 vD; varying vec3 vM; uniform vec4 uF; uniform float uCoule; uniform float uEss;',
        /* une goutte = une lentille : on y voit le paysage à l’envers, le ciel en bas, le sol en haut, et un point de lumière */
        'vec4 goutte(vec2 p, float r, vec2 all) { vec2 q = p / r; q.y *= all.y; q.x *= all.x; float d = dot(q, q); if (d > 1.) return vec4(0.); return vec4(q, sqrt(1. - d), smoothstep(1., .72, d)); }',
        'void main() { vec3 d = normalize(vD), m = normalize(vM); if (d.z > .25) discard; vec2 g = vec2(d.x, d.y) / max(.35, -d.z + .25) * 1.25; float vit = uF.y, fo = uF.x; vec4 best = vec4(0.); float ruis = 0.;',
        '  vec2 fuite = normalize(vec2(g.x * .55, .55 + g.y * .3) + 1e-4);',
        '  for (int k = 0; k < 3; k ++) { float e = k == 0 ? 9. : k == 1 ? 17. : 31.; vec2 q = g * e + float(k) * 7.3; vec2 c = floor(q); for (int i = 0; i < 1; i ++) { float h = dH(c + 3.1), h2 = dH(c * 1.7 + 9.), t = fract(dTemps * (.10 + .16 * h2) + h * 9.), pl = step(h, fo * (k == 0 ? .42 : .62));',
        '      vec2 ce = c + .5 + (vec2(dH(c + 17.), dH(c + 29.)) - .5) * .45; float r = (.10 + .24 * h2) * (1. - .55 * vit) * smoothstep(0., .12, t) * smoothstep(1., .75, t) * pl; if (r > .01) { vec4 G = goutte(q - ce, r, vec2(1. + .12 * h, .84 + .16 * h2)); if (G.w > best.w) best = G; } } }',
        /* ruisseaux poussés par le vent relatif : colonnes étirées le long de la fuite, têtes arrondies qui avancent */
        '  if (vit > .05) for (int k = 0; k < 2; k ++) { float e = k == 0 ? 15. : 26.; vec2 ax = vec2(fuite.y, -fuite.x); float u = dot(g, ax) * e, v = dot(g, fuite) * (k == 0 ? 2.4 : 3.8); u += .22 * sin(v * 3. + float(k)) ; float co = floor(u), h = dH(vec2(co, float(k) + 2.)); v -= uCoule * (.75 + .6 * h); float ce = floor(v), h2 = dH(vec2(co, ce + 5.)); if (h2 > fo * .75) continue; float x = fract(u) - .5, y = fract(v), l = .20 * (1. - .4 * h2), tete = .80; float w = l * (y < tete ? pow(y / tete, .7) : sqrt(max(0., 1. - pow((y - tete) / .12, 2.)))); if (w > .02 && abs(x) < w) { float n = x / w; vec4 G = vec4(ax * n + fuite * (y > tete ? .5 : 0.), sqrt(1. - n * n), smoothstep(1., .55, abs(n)) * smoothstep(0., .25, y) * smoothstep(.05, .4, vit)); if (G.w * .85 > best.w) { best = G; best.w *= .85; } } }',
        '  float es = uEss > .5 ? smoothstep(.10, 0., abs(d.y) - .55) * smoothstep(1.1, .9, abs(g.x)) : 0.; float ph = fract(dTemps * .85), bal = abs(ph * 2. - 1.), ap = atan(g.x + (g.x > 0. ? -.55 : .55), g.y + 1.1); best.w *= 1. - es * .82 * smoothstep(-.02, .10, abs(ap - mix(-.9, .9, bal)) );',
        '  vec4 s = vec4(0.); if (best.w > .01) { vec3 n = vec3(best.xy, best.z), r = normalize(m + vec3(0., -best.y * 1.7, 0.) + (abs(m.z) > abs(m.x) ? vec3(-best.x, 0., 0.) * sign(-m.z) : vec3(0., 0., -best.x) * sign(m.x)) * 1.2); vec3 c = r.y > 0. ? mCielDe(r) : mix(dTerre * .32 + dSolC * .02, mCielDe(vec3(r.x, -r.y, r.z)) * .35, .35); float b = pow(max(0., 1. - length(best.xy - vec2(-.35, .45))), 5.);',
        '    c += (dSolC * .5 + dCiel * .35) * b * .8 + vec3(1., .80, .52) * dNuit * (.030 + .16 * b); float bo = smoothstep(.45, .02, best.z); c *= 1. - .55 * bo; s = vec4(c, best.w * (.50 + .38 * bo + .25 * b)); }',
        /* voile d’eau et givre : cristaux qui gagnent depuis les bords */
        '  float gi = uF.z; if (gi > .01) { float r = length(g * vec2(.62, .95)), a = atan(g.y, g.x), n = dBruit(g * 3.1) * .6 + dBruit(g * 8.) * .4, gr = dBruit(g * 64.) * .55 + dBruit(g * 131. + 7.) * .45, ai = dBruit(vec2(a * 34., r * 5.)) * .6 + dBruit(vec2(a * 71. + 3., r * 9.)) * .4;',
        '    float av = r + (n - .5) * .26 + (ai - .5) * .22 - (.66 - .50 * gi), k = smoothstep(-.09, .17, av + (gr - .5) * .20), al = k * (.46 + .34 * smoothstep(0., .35, av) + .20 * gr); al = clamp(al, 0., .94); vec3 c = (dCiel * .74 + dSolC * .20) * (.76 + .30 * gr + .18 * ai) + dNuit * vec3(.010, .011, .013); s.rgb = mix(s.a > .01 ? s.rgb : c, c, al); s.a = al + s.a * (1. - al); }',
        '  if (fo > 0.) { float v2 = fo * .10 * (1. + .5 * dBruit(g * 3. + dTemps * .4)); s.rgb = mix(dCiel * .30, s.rgb, s.a / max(s.a + v2, .001)); s.a = s.a + v2 * (1. - s.a); }',
        '  if (s.a < .004) discard; gl_FragColor = s;', FIN_OPACITE, '}'].join('\n') })); vitre.frustumCulled = false; vitre.visible = false; vitre.renderOrder = 950; vitre.name = 'pare-brise'; A.ajouter(vitre);
    var V = { force: 0, givre: 0, vu: 0, quat: new THREE.Quaternion(), m4: new THREE.Matrix4() };
    d.pluieVitre = function (o) {
      if (!o) { V.vu = 0; vitre.visible = false; return; }
      V.vu = 5; V.force = borne(nombre(o.force, 0), 0, 1); V.givre = borne(nombre(o.givre, 0), 0, 1); uG.uF.value.set(V.force, lisse(12, 55, nombre(o.vitesse, 0)), V.givre, 0); V.vit = nombre(o.vitesse, 0); uG.uEss.value = o.essuie ? 1 : 0;
      if (o.q) { V.quat.set(o.q.x, o.q.y, o.q.z, o.q.w).invert(); V.m4.makeRotationFromQuaternion(V.quat); uG.uAv.value.setFromMatrix4(V.m4); }
    };

    api.maj = function (dt) {
      ng = 0; if (api.sale) { api.sale = false; gt.setDrawRange(0, tmax * 6); gt.attributes.position.needsUpdate = gt.attributes.aT.needsUpdate = true; mt.visible = tmax > 0; }
      if (S) majSecours(dt); var vie = majTrafic(dt); navettes.m.visible = vie && navettes.n > 0; ligneT.m.visible = vie && ligneT.n > 0;
      var vg = navettes.m.visible, vl = ligneT.m.visible; pompes.maj(); ambus.maj(); navettes.maj(); ligneT.maj(); halos.maj(); rideaux.maj(); navettes.m.visible = vg; ligneT.m.visible = vl; halos.m.visible = halos.n > 0 && A.nuit > .05;
      ptG.visible = ng > 0; if (ng) { gg.setDrawRange(0, ng); A.envoi(gg.attributes.position, ng * 3); A.envoi(gg.attributes.aL, ng * 4); }
      majEclair(dt); vitre.visible = V.vu > 0 && (V.force > .01 || V.givre > .01); if (V.vu > 0) V.vu--; uG.uCoule.value = (uG.uCoule.value + dt * (.15 + V.vit * .022 || .15)) % 4096;
    };
    api.obstacle = function (x, y, z, r) { var k, v; if (S) for (k = 0; k < S.v.length; k++) { v = S.v[k]; if (y - r < v.y + 3.4 && (v.x - x) * (v.x - x) + (v.z - z) * (v.z - z) < (4 + r) * (4 + r)) { resS.haut = v.y + 3.4; return resS; } } return null; };
    var resS = { type: 'vehicule', haut: 0 };
    api.octets = function () { return NT * 80 + NE * 160; };
    api.deplacer = function (dx, dz) {
      var k, i; for (k = 0; k < tmax * 12; k += 3) { tp[k] -= dx; tp[k + 2] -= dz; }
      for (k in roues) { i = roues[k]; i.x -= dx; i.z -= dz; i.ax -= dx; i.az -= dz; i.bx -= dx; i.bz -= dz; }
      api.sale = true; if (S) { S.r.x -= dx; S.r.z -= dz; S.v.forEach(function (v) { v.x -= dx; v.z -= dz; }); }
      E.x -= dx; E.z -= dz; for (k = 0; k < E.ns * 12; k += 3) { ep[k] -= dx; ep[k + 2] -= dz; eq[k] -= dx; eq[k + 2] -= dz; }
      ge.attributes.position.needsUpdate = ge.attributes.aB.needsUpdate = true;
      [pompes, ambus, navettes, ligneT, halos, rideaux].forEach(function (f) { f.deplacer(dx, dz); });
    };
    api.detruire = function () { [pompes, ambus, navettes, ligneT, halos, rideaux].forEach(function (f) { f.detruire(); }); [gt, ge, gg, gq, gPompe, gAmbu, gNavette].forEach(function (g) { g.dispose(); }); };
    return api;
  }

  /* une phase tirée de la place d’un objet : en Europe, 4 096 m font un nombre entier de tours, et l’origine peut glisser sans que rien ne sursaute */
  function phase(A, v) { return A.europe ? v + ' * ' + (652 * 2 * Math.PI / 4096).toFixed(9) : v; }

  /* ce que decor-aeroports.js et decor-quartiers.js empruntent ici (A.outils) */
  var OUTILS = {
    RAD: RAD, borne: borne, lisse: lisse, melange: melange, hache: hache, suite: suite, coul: coul, Maq: Maq, matMaq: matMaq, maqLigne: maqLigne, maqLeger: maqLeger, DERIVES: DERIVES, solGL: solGL, altSolGL: altSolGL, AVANT: AVANT, tourDeControle: tourDeControle, mancheAAir: mancheAAir, GL_COMMUN: GL_COMMUN, FIN_OPACITE: FIN_OPACITE,
    geomBati: geomBati, BATI: { VS: BATI_VS, VN: BATI_VN, FS: BATI_FS, FC: BATI_FC, FE: BATI_FE }, PISTE: { VS: PISTE_VS, FS: PISTE_FS, BITUME: PISTE_BITUME, FE: PISTE_FE }, textureChiffres: textureChiffres
  };

  /* ================================================================== assemblage */
  function creer(o) {
    var A = new Atelier(o), THREE = A.THREE, d = { groupe: A.groupe, dansNuage: 0, degage: false }, sans = String(o.sans || '').split(','), parties = [], bati;
    /* azur : la partie n’existe que sur la Côte d’Azur ; elle dort quand on en est loin */
    function part(nom, F, azur) { if (sans.indexOf(nom) >= 0 || !F) return null; var p = F(A, d); p.nom = nom; p.azur = !!azur && A.europe; parties.push(p); A[nom] = A[nom] || p; return p; }
    /* les bâtiments de la zone pour les ombres et les arbres : rien quand elle dort */
    function veille(p) { return p && { carres: function (a, b, c, e, f) { if (A.eveil) p.carres(a, b, c, e, f); }, parcourir: function (a, b, c, e, f) { if (A.eveil) p.parcourir(a, b, c, e, f); }, densite: function (x, z) { return A.eveil ? p.densite(x, z) : 0; } }; }
    o.scene.add(A.groupe); A.outils = OUTILS;
    /* la pose se fait morceau par morceau, en rendant la main entre deux : l’écran de chargement reste vivant */
    var ETAPES = [
      function () { A.bati = bati = part('batiments', Batiments, true); }, function () { A.routes = A.europe && !A.donnees.routes ? null : new Routes(A); A.arbres = part('arbres', Arbres); },
      function () { A.aero = part('aeroports', Aeroports, true); }, function () { part('ombres', Ombres); part('lumieres', Lumieres, true); }, function () { part('circulation', Circulation, true); part('bateaux', Bateaux, true); },
      function () { part('nuages', Nuages); }, function () { part('pluie', Pluie); part('effets', Effets); part('spectacle', Spectacle); }
    ], mort = false, collisions = [];
    if (A.europe) {                                       // les pièces d’Europe, chacune à son étape
      ETAPES.splice(3, 0, function () { part('terrains', (GG.sim.decorAeroports || {}).creer); });
      ETAPES.splice(1, 0, function () { A.bati = veille(bati); A.bati = part('quartiers', (GG.sim.decorQuartiers || {}).creer) || A.bati; });
    }
    var premier = true, fov = new THREE.Vector2(), vuX = 1e9, vuZ = 0;
    /* un saut (départ, étape suivante, film) : pendant deux cents images, arbres et aéroports se posent plus vite que ce que l’on s’accorde en vol */
    function sauter() {
      var X = A.cam.x + A.origine.x, Z = A.cam.z + A.origine.z; if (Math.abs(X - vuX) + Math.abs(Z - vuZ) > 3000) A.presse = 200; else if (A.presse) A.presse--;
      vuX = X; vuZ = Z;
    }
    d.maj = function (dt, camera, sujet) {
      var i; if (mort) return;
      A.t += dt; A.u.dTemps.value = A.t % 3600;
      A.cam.setFromMatrixPosition(camera.matrixWorld); A.sujet = sujet || A.cam; if (A.europe) sauter();
      o.renderer.getDrawingBufferSize(fov); A.u.dPx.value = fov.y / (2 * Math.tan((camera.fov || 60) * RAD / 2));
      A.lireLumiere(); A.monde.vent(A.cam.x, Math.max(30, A.cam.y), A.cam.z, A.t, A.vent);
      for (i = 0; i < parties.length; i++) if (A.eveil || !parties[i].azur) parties[i].maj(dt, camera, premier);
      premier = false; if (A.rapide && --A.rapide < 1) A.rapide = 0;
    };
    /* tout est prêt autour de la caméra, ou du point donné (repère local) : tuiles de la photo, aéroports ; pour l’écran de chargement et les essais */
    var attentes = 0;
    d.attendre = function (x, y, z) {
      var moi = ++attentes; if (x !== undefined) A.cam.set(x, y, z); A.rapide = 1e9;
      return Promise.race([Promise.all(parties.map(function (p) { return p.attendre ? p.attendre() : null; })), new Promise(function (ok) { setTimeout(ok, 10000); })]).then(function () { if (moi === attentes) A.rapide = 4; });
    };
    d.atelier = A; d.parties = parties;
    /* l’origine du repère vient d’avancer de (dx, dz) (multiples de 4 096 m ; monde.origine et ses uniformes ont déjà changé) : tout recule d’autant */
    d.deplacer = function (dx, dz) {
      var avant = A.eveil; if (mort) return;
      A.zone.x0 = A.zoneAbs.x0 - A.origine.x; A.zone.z0 = A.zoneAbs.z0 - A.origine.z; A.eveil = !A.origine.x && !A.origine.z;
      A.cam.x -= dx; A.cam.z -= dz; A.azur.visible = A.eveil;
      parties.forEach(function (p) { if (p.deplacer) p.deplacer(dx, dz); if (A.eveil && !avant && p.reveiller) p.reveiller(); });
    };
    /* fenêtres allumées selon l’heure : beaucoup en soirée, quelques veilleurs au cœur de la nuit */
    var FEN = [[0, .22], [1.5, .11], [4.5, .08], [6.5, .30], [8, .30], [16, .30], [18, .44], [20, .52], [22, .44], [24, .22]];
    d.heure = function (h) {
      A.lireLumiere(); if (h === undefined || h !== h) return; h = (h % 24 + 24) % 24;
      for (var i = 1; i < FEN.length; i++) if (h <= FEN[i][0]) { A.u.dFen.value = melange(FEN[i - 1][1], FEN[i][1], (h - FEN[i - 1][0]) / (FEN[i][0] - FEN[i - 1][0])); break; }
    };
    d.meteo = function (m) { var k, i; for (k in m) if (k !== 'vent') A.met[k] = m[k]; if (m && m.vent) for (k in m.vent) A.met.vent[k] = m.vent[k]; for (i = 0; i < parties.length; i++) if (parties[i].meteo) parties[i].meteo(); };
    d.stats = function () { var r = {}; parties.forEach(function (p) { if (p.octets) r[p.nom] = Math.round(p.octets() / 1024) + ' Ko'; if (p.total !== undefined) r[p.nom + 'N'] = p.total; }); return r; };
    /* premier objet touché par une sphère : null, ou { type: 'immeuble' | 'tour' | 'pylone' | 'arbre' | 'bateau', haut } (objet réutilisé) */
    d.obstacle = function (x, y, z, r) {
      var i, q; r = r || 1; if (mort) return null;
      for (i = 0; i < collisions.length; i++) if ((A.eveil || !collisions[i].azur) && (q = collisions[i].obstacle(x, y, z, r))) return q;
      return null;
    };
    d.detruire = function () {
      if (mort) return; mort = true;
      parties.forEach(function (p) { if (p.detruire) p.detruire(); });
      A.poubelle.forEach(function (x) { if (x && x.dispose) x.dispose(); }); A.poubelle.length = 0;
      A.groupe.traverse(function (m) { if (m.geometry) m.geometry.dispose(); if (m.material && m.material.dispose) m.material.dispose(); });
      o.scene.remove(A.groupe); A.groupe.clear(); parties.length = collisions.length = 0; d.dansNuage = 0;
    };
    return new Promise(function (ok, non) {
      var i = 0;
      (function etape() {
        if (mort) { ok(d); return; }
        /* en Europe, une pièce ou une donnée absente n’emporte pas le reste */
        try { ETAPES[i++](); } catch (e) { if (!A.europe) { non(e); return; } if (root.console) root.console.warn('décor : étape ' + i + ' sautée', e); }
        if (o.progres) o.progres(i / ETAPES.length);
        if (i < ETAPES.length) { ceder(etape); return; }
        [A.aero, A.terrains, A.effets, A.spectacle, bati, A.quartiers, A.arbres, A.bateaux].forEach(function (p) { if (p && p.obstacle) collisions.push(p); });
        if (A.monde.charge) A.monde.charge('decor', octetsTextures(A.poubelle));
        ok(d);
      })();
    });
  }

  /* place des textures sur la carte graphique, réductions comprises : pour le compte du monde (monde.charge) */
  function octetsTextures(liste) {
    var n = 0;
    liste.forEach(function (x) {
      var t = x && (x.isWebGLRenderTarget ? x.texture : x.isTexture ? x : null), im = x && x.isWebGLRenderTarget ? x : t && t.image; if (!im || !im.width) return;
      n += im.width * im.height * (t.format === 1028 ? 1 : t.format === 1030 ? 2 : 4) * (t.type === 1016 ? 2 : t.type === 1015 ? 4 : 1) * (t.generateMipmaps ? 1.333 : 1);
    });
    return n;
  }

  GG.sim.decor = { creer: creer, QUALITES: QUALITES };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.decor;
})(typeof self !== 'undefined' ? self : globalThis);
