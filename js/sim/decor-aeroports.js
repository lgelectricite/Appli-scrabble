/*
 * GGgames — jeux 3D : les aéroports d’Europe, posés d’après les données (contrat : docs/EUROPE.md, § 5.4).
 *
 * decor.js crée cette partie quand le monde est celui de l’Europe : GG.sim.decorAeroports.creer(A, d) → {maj, deplacer, obstacle, ombres,
 * emprise, pret, attendre, octets, detruire, total, terrains}. Elle tient à jour, autour de l’avion, les aéroports qui ont une piste dans monde.pistes :
 *   légers    pistes (dur, herbe, terre, neige), numéros, balisage, PAPI et rampe à chaque bout guidé : jusqu’à 45 km, dix au plus ;
 *   complets  en plus voies, aires, aérogares, hangars, tour, avions garés, passerelles, mâts, manches à air, panneaux : à moins de 14 km,
 *             trois au plus tant que leur poids le permet, d’après GG.sim.europe.charge.detail(id).
 * Tout se construit par tranches de 1,5 ms (12 ms dans les secondes qui suivent un saut : départ, étape, film) et se rend entièrement (géométries comprises) quand on s’éloigne.
 *
 * Elle ajoute au décor :
 *   d.avion({vise, roues})      vise : recul du point visé par cet avion sur une longue piste (m) ; roues : hauteur de son repère au-dessus des
 *                               roues (m). Le PAPI est posé à ce point et se lit d’après les roues : deux blanches, deux rouges = aiguille au milieu.
 *   d.arrivee(piste, sens)      la piste d’arrivée choisie : 'id/nom', ou (fiche ou id, nom ou 0 | 1) ; toujours éclairée la nuit, et mieux que les
 *                               autres. d.arrivee(null) : plus de choix.
 *   d.tours() → [{x, z, h}]     les tours de contrôle debout autour de l’avion (repère local, hauteur au-dessus du sol) : pour les caméras du film
 * et, pour le nuanceur du sol, GG.sim.decorAeroports.masque : l’enceinte des aéroports autour de l’avion (uniformes partagés uAero, uAeroR).
 *
 * Repères : X, Z absolus ; chaque aéroport est un groupe posé en (X − origine.x, 0, Z − origine.z), ses sommets sont relatifs à son centre : quand
 * l’origine glisse, seuls les groupes reculent. Voies et aires sont découpées aux mailles du relief et prennent leur hauteur dans le nuanceur,
 * sur la même carte que le sol affiché : elles l’épousent sans trembler ni s’enfoncer. Les pistes suivent GG.sim.outils.altPiste
 * et, là où deux se croisent, la roue (`m.hauteur`), qui passe de l’une à l’autre ; leur pelouse aussi, pour ne pas recouvrir la voisine.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var RAD = Math.PI / 180, MAILLE = 32;
  var PORTEE = 45000, LEGERS = 10, PROCHE = 14000, COMPLETS = 3, POIDS = 11000, HAUTEUR = 7000, CADASTRE = 16000, REPRISE = 8000, TRANCHE = 1.5, SOMMETS = 6500;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function melange(a, b, t) { return a + (b - a) * t; }
  /* l’enceinte des aéroports autour de l’avion, en une petite image que le nuanceur du sol peut lire (europe-sol.js) : uAeroR : coin nord-ouest (local),
     1 / côté, 1 s’il y a quelque chose. 1 dans l’image : herbe rase, ni rues, ni champs, ni lueur de ville */
  var MASQUE = { uAero: { value: null }, uAeroR: { value: { x: 0, y: 0, z: 0, w: 0 } } }, POINTS = 256, PAS = 32;
  function maintenant() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }

  /* ================================================================== règles, sans rien de l’affichage */
  /* '09R' → [9, 2] : nombre et lettre (1 L, 2 R, 3 C, 4 W) ; nom illisible → [-1, 0] : rien n’est peint */
  function numero(nom) { var m = /^(\d{1,2})([LRCW]?)$/.exec(String(nom || '')); return m && +m[1] <= 36 ? [+m[1], m[2] ? ' LRCW'.indexOf(m[2]) : 0] : [-1, 0]; }
  /* pente du plan de descente d’un sens (0 : barré par le relief) et recul du point visé : les règles du jeu et de l’ILS */
  function pente(q, s) { return q.pentes ? q.pentes[s] || 0 : q.longueur < 800 ? 4 : 3; }
  function recul(L, vise) { return L > 2000 ? vise : L > 900 ? Math.min(vise, 150) : 60; }
  /* peinture d’une piste : barres du seuil de chaque côté de l’axe, hauteur des chiffres, premier chiffre après le seuil (m) ; rien ne déborde */
  function marques(L, W) {
    var nb = L < 300 || W < 10 ? 0 : Math.min(8, Math.floor((W / 2 - .6) / 3.6));
    return { nb: nb, chiffre: Math.min(W > 30 ? 15 : 9, (W - 1.6) / .85), debut: nb ? 48 : 14 };
  }
  /* rampe d’approche : sa longueur avant le seuil */
  function rampe(L) { return L > 2000 ? 600 : L > 900 ? 300 : 180; }

  /* ---------- découpe d’un polygone (creux ou non) aux mailles du relief : lignes x et z tous les 32 m ABSOLUS et diagonales nord-ouest → sud-est.
     Chaque morceau tient dans un seul triangle du sol : posé dessus, il l’épouse exactement. Un sommet : x, z, puis des valeurs interpolées
     (K nombres en tout) ; ex, ez : ce qu’il faut ajouter à x, z pour compter depuis une ligne de la maille. */
  function Decoupe(K, ex, ez, sortie) {
    var E = 1e-4, libre = [];
    /* un tampon pour ce que laisse une coupe de n sommets : elle en ajoute au plus un par côté coupé */
    function tampon(n) { var P = libre.pop() || { n: 0, v: new Float64Array(K * 64) }; if (P.v.length < (2 * n + 8) * K) P.v = new Float64Array((2 * n + 24) * K); P.n = 0; return P; }
    function copie(P, i, Q) { for (var k = 0, a = i * K, b = Q.n++ * K; k < K; k++) Q.v[b + k] = P.v[a + k]; }
    /* D reçoit a·x + b·z ≥ c, G le reste */
    function scinde(P, a, b, c, D, G) {
      var n = P.n, v = P.v, i, j = n - 1, k, e, f = a * v[j * K] + b * v[j * K + 1] - c, t, u, w; D.n = G.n = 0;
      for (i = 0; i < n; j = i++) {
        e = f; f = a * v[i * K] + b * v[i * K + 1] - c;
        if (e > E && f < -E || e < -E && f > E) { t = e / (e - f); u = D.n++ * K; w = G.n++ * K; for (k = 0; k < K; k++) D.v[u + k] = G.v[w + k] = v[j * K + k] + (v[i * K + k] - v[j * K + k]) * t; }
        if (f >= -E) copie(P, i, D); if (f <= E) copie(P, i, G);
      }
    }
    function rend(P) { if (P.n > 2) sortie(P.v, P.n); }
    function etendue(P, k, d) { var a = 1e9, b = -1e9, i, q; for (i = 0; i < P.n; i++) { q = P.v[i * K + k] + d; if (q < a) a = q; if (q > b) b = q; } etendue.a = Math.floor(a / MAILLE + 1e-5); etendue.b = Math.ceil(b / MAILLE - 1e-5); }
    /* coupe P le long d’un axe (k : 0 x, 1 z) et passe chaque tranche à la suite */
    function tranches(P, k, suite, i0) {
      var d = k ? ez : ex, a, b, i, R = P, D, G; etendue(P, k, d); a = etendue.a; b = etendue.b;
      for (i = a + 1; i < b; i++) { D = tampon(R.n); G = tampon(R.n); scinde(R, k ? 0 : 1, k ? 1 : 0, i * MAILLE - d, D, G); if (G.n > 2) suite(G, i - 1, i0); libre.push(G); if (R !== P) libre.push(R); R = D; }
      if (R.n > 2) suite(R, Math.max(a, b - 1), i0); if (R !== P) libre.push(R);
    }
    function rangee(P, i) { tranches(P, 1, cellule, i); }
    function cellule(P, j, i) { var D = tampon(P.n), G = tampon(P.n); scinde(P, 1, -1, (i - j) * MAILLE - ex + ez, D, G); rend(D); rend(G); libre.push(D, G); }
    return function (v, n) { var P = tampon(n), k; P.n = n; for (k = 0; k < n * K; k++) P.v[k] = v[k]; tranches(P, 0, rangee); libre.push(P); };
  }

  /* ---------- ruban autour d’une ligne brisée : quad(ax, az, ta, sa, bx, bz…) pour chaque segment, assemblés en onglet ; un angle trop vif est coupé et bouché.
     p : [x, z, x, z…] ; large : demi-largeur ; rend chaque quadrilatère dans Q (4 sommets x, z, s, t) */
  function ruban(p, large, quad) {
    var q = [], i, n, dx, dz, l, U = [], s = 0, a, b, m, Q = new Float64Array(16), f, g, k;
    for (i = 0; i < p.length; i += 2) if (!q.length || Math.abs(p[i] - q[q.length - 2]) + Math.abs(p[i + 1] - q[q.length - 1]) > .4) q.push(p[i], p[i + 1]);
    n = q.length / 2; if (n < 2) return 0;
    for (i = 0; i < n - 1; i++) { dx = q[i * 2 + 2] - q[i * 2]; dz = q[i * 2 + 3] - q[i * 2 + 1]; l = Math.sqrt(dx * dx + dz * dz); U.push([dx / l, dz / l, l]); }
    function bord(i, a, b) {                              // au point i, entre les segments a et b : l’écart vers la droite, et s’il a fallu couper
      if (!a || !b) { a = a || b; return [-a[1], a[0], false]; }
      m = 1 + a[0] * b[0] + a[1] * b[1]; return m < .5 ? null : [-(a[1] + b[1]) / m, (a[0] + b[0]) / m, false];
    }
    for (i = 0; i < n - 1; i++) {
      a = U[i]; f = bord(i, U[i - 1], a) || [-a[1], a[0], true]; g = bord(i + 1, a, U[i + 1]) || [-a[1], a[0], true];
      for (k = 0; k < 4; k++) { b = k === 0 || k === 3; m = b ? f : g; l = k < 2 ? 1 : -1; Q[k * 4] = q[(i + (b ? 0 : 1)) * 2] + m[0] * large * l; Q[k * 4 + 1] = q[(i + (b ? 0 : 1)) * 2 + 1] + m[1] * large * l; Q[k * 4 + 2] = b ? s : s + a[2]; Q[k * 4 + 3] = large * l; }
      quad(Q, 4); s += a[2];
      if (g[2]) {                                         // angle vif : le coin extérieur, en trois pointes
        b = U[i + 1]; f = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]); g = Math.atan2(a[0], -a[1]) + (f > 0 ? Math.PI : 0); dx = q[i * 2 + 2]; dz = q[i * 2 + 3]; Q[0] = dx; Q[1] = dz; Q[2] = s; Q[3] = 0;
        for (k = 0; k < 3; k++) { for (l = 0; l < 2; l++) { m = g + f * (k + l) / 3; Q[4 + l * 4] = dx + Math.cos(m) * large; Q[5 + l * 4] = dz + Math.sin(m) * large; Q[6 + l * 4] = s; Q[7 + l * 4] = large; } quad(Q, 3); }
      }
    }
    return s;
  }
  /* la même ligne à e mètres près, avec moins de points */
  function simple(p, e) {
    var n = p.length / 2, g = [], pile = [[0, n - 1]], s, i, d, m, k, dx, dz, l, r = []; g[0] = g[n - 1] = 1;
    while (pile.length) {
      s = pile.pop(); dx = p[s[1] * 2] - p[s[0] * 2]; dz = p[s[1] * 2 + 1] - p[s[0] * 2 + 1]; l = Math.sqrt(dx * dx + dz * dz); m = e; k = 0;
      for (i = s[0] + 1; i < s[1]; i++) { d = p[i * 2] - p[s[0] * 2]; d = l > .5 ? Math.abs(d * dz - (p[i * 2 + 1] - p[s[0] * 2 + 1]) * dx) / l : Math.sqrt(d * d + Math.pow(p[i * 2 + 1] - p[s[0] * 2 + 1], 2)); if (d > m) { m = d; k = i; } }
      if (k) { g[k] = 1; pile.push([s[0], k], [k, s[1]]); }
    }
    for (i = 0; i < n; i++) if (g[i]) r.push(p[i * 2], p[i * 2 + 1]);
    return r;
  }
  function aire(p) { for (var s = 0, i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1]; return s / 2; }
  function dansPoly(p, x, z) { for (var d = false, i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) d = !d; return d; }
  /* distance au bord d’un polygone, ou à une ligne (ouverte) */
  function auBord(p, x, z, ouverte) {
    var d = 1e18, i, j, dx, dz, t, l, ex, ez;
    for (i = ouverte ? 2 : 0, j = ouverte ? 0 : p.length - 2; i < p.length; j = i, i += 2) {
      dx = p[i] - p[j]; dz = p[i + 1] - p[j + 1]; l = dx * dx + dz * dz; t = l ? borne(((x - p[j]) * dx + (z - p[j + 1]) * dz) / l, 0, 1) : 0; ex = p[j] + dx * t - x; ez = p[j + 1] + dz * t - z; l = ex * ex + ez * ez;
      if (l < d) { d = l; auBord.x = p[j] + dx * t; auBord.z = p[j + 1] + dz * t; auBord.i = j; }
    }
    return Math.sqrt(d);
  }

  /* ================================================================== nuanceurs */
  /* tirer vers la caméra ce qui est posé sur le sol : un rien de près ; plus au loin, où le relief affiché est plus grossier que la piste */
  var GL_COLLE = 'float dColle(float l) { return .002 + .007 * smoothstep(4000., 16000., l); }';
  var VZ_COLLE = '{ vec4 pc = projectionMatrix * vec4(mvPosition.xyz * (1. - dColle(length(mvPosition.xyz))), 1.); gl_Position.z = pc.z / pc.w * gl_Position.w; }';

  /* ---------- pistes : aST (le long depuis le seuil a, à droite de l’axe), aDim (longueur, largeur, chaussée avant a et b), aNum (nombre et lettre des deux bouts),
     aPar (dur : ton du bitume, hauteur des chiffres, barres du seuil, usage 0…1 ; sinon : surface 1 herbe, 2 terre, 3 neige, chiffres), aSol (le sol voisin sur la photo ; largeur de la pelouse), aOn (éclairée) */
  var BANDE_VS = 'attribute vec2 aST; attribute vec4 aDim; attribute vec4 aNum; attribute vec2 aDir; attribute vec4 aPar; attribute vec4 aSol; attribute float aOn; varying vec2 vST; varying vec3 vCamS; varying vec4 vSol; varying float vPel; flat varying vec4 vDim; flat varying vec4 vNum; flat varying vec4 vPar;\n' + GL_COLLE;
  var BANDE_VN = 'objectNormal = vec3(0., 1., 0.); vST = aST; vDim = aDim; vNum = aNum; vPar = aPar; vSol = vec4(aSol.rgb, aOn); vPel = aSol.w; { vec3 e = dCam - modelMatrix[3].xyz - position; vCamS = vec3(aST.x + dot(e.xz, aDir), aST.y + dot(e.xz, vec2(-aDir.y, aDir.x)), e.y); }';
  var BANDE_FS = '\nvarying vec4 vSol; varying float vPel; flat varying vec4 vPar;\n' +
    /* la nuit, une nappe claire au pied de chaque feu de bord : tous les 60 m à partir de 30 m du seuil, d’un bout à l’autre de la chaussée */
    'float nappe(float s, float e) { float m = mod(s, 60.) - 30.; return .9 * exp(-(m * m) / 60. - e * e / 34.) * step(-60. * floor(vDim.z / 60.), s) * step(s - m, vDim.x + vDim.w); }';
  /* peinture des pistes en dur : mêmes marques que sur la Côte d’Azur, bornées à la chaussée, pour toutes les largeurs ; dp : mètres hors de la chaussée et de ses accotements */
  var DUR_FC = [
    '  float acc = W > 30. ? 7.5 : W > 14. ? 1.8 : .7, bor = at - W * .5, dp = max(bor - acc, -5. - min(s + vDim.z, L + vDim.w - s)), ond = dBruit(vec2(s / 6., .5)) * 1.5 + dBruit(vec2(s / 1.3, t)) * .6;',
    '  if (dp < 2.) { float hN = vPar.y, nb = vPar.z, usage = vPar.w, ub = W * .5 - .6, cible = L >= 2400. ? 400. : L >= 1200. ? 300. : L >= 800. ? 250. : 150., p = 0.; c *= vPar.x;',
    /* gomme : des milliers de touchers superposés, là où il y a du trafic */
    '  float go = exp(-pow((s1 - cible * .95) / (cible * .62), 2.)) + .35 * exp(-pow((s1 - cible * 1.8) / (cible * 1.1), 2.));',
    '  float fil = .5 * dBruit(vec2(t * 5.3, s / 85.)) + .5 * dBruit(vec2(t * 12.7 + 9., s / 47.)), raie = mix(.55 + .45 * dBruit(vec2(t * 3.1, s / 190.)), .20 + 1.15 * fil, 1. - smoothstep(.04, .5, ft)); go *= (exp(-pow((at - W * .075) / (W * .05), 2.)) + .55 * exp(-pow(at / (W * .13), 2.))) * raie * step(0., s1) * usage;',
    /* bords, seuil, axe, numéros */
    '  p = max(p, bande(at, W * .5 - (W > 30. ? 1.5 : .9), ub, ft) * step(0., s1));',
    '  p = max(p, bande(s1, 6., 36., fs) * creneau((at - 1.8) / 3.6, .5, ft / 3.6) * step(1.2, at) * step(at, 1.8 + 3.6 * nb - 1.2) * step(.5, nb));',
    '  p = max(p, bande(s1, -1.2, .6, fs) * step(at, ub) * step(.5, av));',
    '  float lettre = mix(vNum.y, vNum.w, cote), code = mix(vNum.x, vNum.z, cote), wN = hN * .36, y0 = nb > .5 ? 48. : 14., yn = lettre > .5 ? y0 + hN * 1.2 : y0;',
    '  if (code > -.5 && s1 > y0 - 4. && s1 < y0 + 40. && at < wN * 1.4) {',
    '    if (lettre > .5) p = max(p, glyphe(9. + lettre, vec2(t1 + wN * .5, s1 - y0), vec2(wN, hN * .8), dx, dy));',
    '    p = max(p, glyphe(floor(code / 10. + .01), vec2(t1 + wN + wN * .18, s1 - yn), vec2(wN, hN), dx, dy)); p = max(p, glyphe(mod(code + .01, 10.), vec2(t1 - wN * .18, s1 - yn), vec2(wN, hN), dx, dy)); }',
    '  float fin = code < 0. ? y0 : yn + hN + 12.; p = max(p, creneau((s - L * .5 + 15.) / 50., .6, fs / 50.) * bande(t, -.45, .45, ft) * step(fin, s1));',
    /* points cibles et zone de toucher */
    '  float lc = L >= 1200. ? 50. : L >= 800. ? 40. : 26., ic = W > 30. ? 9. : 2.6, wc = min(W > 30. ? 7. : 3.4, ub - ic - .3);',
    '  if (wc > .8 && L > 500.) p = max(p, bande(s1, cible, cible + lc, fs) * bande(at, ic, ic + wc, ft));',
    '  if (W > 30.) for (int i = 1; i < 7; i ++) { float d = float(i) * 150.; if (d > L * .5 - 120. || abs(d - cible) < 55. || L < 2400. && i > 3) continue;',
    '    float n = L < 2400. ? (i == 1 ? 2. : 1.) : i < 3 ? 3. : i < 6 ? 2. : 1.; p = max(p, bande(s1, d, d + 22.5, fs) * creneau((at - 9.) / 3.3, .545, ft / 3.3) * step(8.4, at) * step(at, 9. + 3.3 * n - .7)); }',
    /* avant un seuil décalé : flèches vers le seuil, bords peints, et la rangée de pointes juste avant la barre */
    '  if (s1 < 0. && av > 8.) { float q = mod(-s1, 45.), la = min(4., ub); if (av > 40.) { p = max(p, bande(t, -.45, .45, ft) * bande(q, 10., 40., fs)); p = max(p, bande(q - 8. - at * 1.5, -1., 1., fs) * step(at, la)); }',
    '    float pl = abs(mod(t + 3.75, 7.5) - 3.75); if (av > 60. && at < ub - 1.) p = max(p, bande(-s1 - 3. - pl * 3.2, 0., 2.2, fs) * step(pl, 2.2)); p = max(p, bande(at, W * .5 - (W > 30. ? 1.5 : .9), ub, ft)); }',
    '  p *= step(at, W * .5 - .3);',
    '  float use = .78 + .22 * dBruit(vec2(s / 2.6, t * 1.7)), ec = mix(1., smoothstep(.16, .42, dBruit(vST * 6.3) * .6 + dBruit(vST * 19.) * .4 + .12), pres * .85); c = mix(c, vec3(.70, .69, .66), p * use * ec * (1. - .50 * clamp(go, 0., 1.)) * mix(.80, 1., usage));',
    '  c = mix(c, vec3(.026, .025, .027), clamp(go * .92, 0., .88) * (1. - .35 * p));',
    /* accotement stabilisé et ses chevrons ; puis la pelouse : elle prend la nuance du sol voisin, avec les bandes de la tondeuse */
    '  c = mix(c, vec3(.118, .115, .109) * vPar.x * (.72 + .38 * b2 + .22 * b3), smoothstep(-.15, .15, bor)); c = mix(c, vec3(.66, .52, .10), W > 30. ? bande(mod(s + bor + 8., 30.), 0., .9, fs) * bande(bor, .5, 6.6, ft) * .45 * use : 0.); }',
    '  float he = smoothstep(-.5, .7, dp + ond - 1.), hb = clamp(b1 * .5 + b2 * .4 + b3 * .4 - .15, 0., 1.); vec3 vh = mix(vSol.rgb * (.76 + .48 * hb), mix(vec3(.096, .118, .042), vec3(.205, .190, .098), hb), .28) * (.82 + .36 * mix(.5, dBruit(vST * 2.9), 1. - smoothstep(.1, 1., fm))) * (.965 + .07 * creneau(t / 15. + .25, .5, ft / 15.));',
    '  if (pres > 0.) vh *= 1. + pres * (.55 * (dBruit(vST * vec2(17., 29.)) - .5) + .5 * (dBruit(vST * 7.3 + 3.) - .5)); c = mix(c, vh, he);',
    '  if (mouil > .004) { flaque = smoothstep(.50, .70, dBruit(vST / vec2(13., 4.1)) * .62 + dBruit(vST / vec2(3.1, 1.4) + 3.) * .38) * (1. - he); c *= mix(1., mix(.62, .42, flaque), mouil); }',
    '  mouil *= 1. - he; diffuseColor.rgb = c; diffuseColor.a = 1. - smoothstep(vPel * .42, vPel * .96, dp + 9. * (b2 - .5) + 3. * (b3 - .5));',
    /* de même sous les feux d’axe (tous les 30 m) et sous les barres d’approche encastrées avant un seuil décalé */
    '  float g = mod(s1 < 0. ? s1 + 15. : s, 30.) - 15.; pEcl = vSol.a * (nappe(s, at - W * .5) + .2 * exp(-(g * g) / 7. - t * t / 6.) * (s1 < -15. ? 1. : L > 1000. ? step(30., s) * step(s - g, L - 20.) : 0.)); }'
  ].join('\n');

  /* herbe : bandes de tonte, passage des roues ; terre : ornières et cailloux ; neige : passages de la dameuse. Le numéro est tracé à la chaux (sombre sur la neige) */
  var NATURE_FC = [
    'float mouil = 0., flaque = 0.; { float L = vDim.x, W = vDim.y, s = vST.x, t = vST.y, at = abs(t), sf = vPar.x; vec2 f = fwidth(vST), dx, dy; float cote = step(L * .5, s), s1 = mix(s, L - s, cote), t1 = mix(t, -t, cote), fm = max(f.x, f.y), pres = 1. - smoothstep(.05, .5, fm);',
    '  dx = dFdx(vec2(t1, s1)); dy = dFdy(vec2(t1, s1)); float n1 = dBruit(vST / vec2(26., 9.)), n2 = dBruit(vST / vec2(5., 2.3) + 7.), n3 = dBruit(vST * 2.7); vec3 c;',
    /* le grain du sol, du mètre au brin d’herbe : chaque taille s’efface avant de scintiller */
    '  float grain = .32 * (n3 - .5) * pres; if (fm < .16) grain += .36 * (dBruit(vST * 6.1 + 2.) - .5) * (1. - smoothstep(.05, .16, fm)); if (fm < .08) grain += .36 * (dBruit(vST * vec2(11., 14.)) - .5) * (1. - smoothstep(.02, .08, fm)); if (fm < .03) grain += .44 * (dBruit(vST * vec2(29., 41.)) - .5) * (1. - smoothstep(.008, .03, fm));',
    '  float roue = exp(-pow((at - 1.9) / 1.1, 2.)) * smoothstep(-10., 60., s) * smoothstep(L + 10., L - 60., s), cen = exp(-pow(at / (W * .22), 2.));',
    '  if (sf < 1.5) { float to = creneau(t / 6. + .25, .5, f.y / 6.); c = mix(vec3(.150, .190, .062), vec3(.205, .240, .085), to); c = mix(c, vSol.rgb * mix(.98, 1.34, to), .45); c *= .74 + .42 * n1 + .20 * n2;',
    '    c = mix(c, vec3(.27, .20, .125) * (.8 + .4 * n2), roue * (.22 + .45 * n1)); c *= 1. + grain; }',
    '  else if (sf < 2.5) { c = mix(vec3(.37, .275, .175), vSol.rgb * 1.25, .35); c *= .78 + .30 * n1 + .22 * n2; c = mix(c, c * vec3(.74, .72, .70), roue * (.5 + .5 * n2)); c *= 1. + 1.2 * grain; c = mix(c, c * 1.18, cen); }',
    '  else { float da = creneau(t / 4.6, .06, f.y / 4.6), ri = mix(.5, .5 + .5 * sin(t * 34.), 1. - smoothstep(.02, .09, f.y)); c = vec3(.80, .84, .90) * (.90 + .10 * n1 + .05 * n2 - .10 * da - .06 * ri + .16 * grain); }',
    '  float code = mix(vNum.x, vNum.z, cote), lettre = mix(vNum.y, vNum.w, cote), hN = vPar.y, wN = hN * .36, y0 = 14., yn = lettre > .5 ? y0 + hN * 1.2 : y0, p = 0.;',
    '  if (code > -.5 && s1 > 8. && s1 < 50. && at < wN * 1.4) { if (lettre > .5) p = max(p, glyphe(9. + lettre, vec2(t1 + wN * .5, s1 - y0), vec2(wN, hN * .8), dx, dy));',
    '    p = max(p, glyphe(floor(code / 10. + .01), vec2(t1 + wN + wN * .18, s1 - yn), vec2(wN, hN), dx, dy)); p = max(p, glyphe(mod(code + .01, 10.), vec2(t1 - wN * .18, s1 - yn), vec2(wN, hN), dx, dy)); }',
    '  p = max(p, bande(s1, 1., 2.4, f.x) * step(at, W * .5 - .5)); c = mix(c, sf > 2.5 ? vec3(.10, .035, .03) : vec3(.66, .66, .60), p * (.50 + .40 * mix(.7, n3, pres)));',
    '  float bout = min(s + vDim.z + 25., L + vDim.w + 25. - s); diffuseColor.rgb = c; mouil = 0.; pEcl = vSol.a * nappe(s, at - W * .5);',
    '  diffuseColor.a = (1. - smoothstep(W * .5 - 1., W * .5 + 7., at + 5. * (n1 - .5) + 2. * (n2 - .5))) * smoothstep(0., 22., bout + 10. * (n2 - .5)); }'
  ].join('\n');

  /* ---------- voies et aires : aR (le long, en travers, demi-largeur ; négative : une aire), aC (matière 0 bitume, 1 béton ; opacité ; lumière des mâts ; ton) */
  var SOLS_VS = 'attribute vec3 aR; attribute vec4 aC; varying vec3 vR; varying vec4 vC; varying float vLoin;\n' + GL_COLLE + '\n';
  var SOLS_VN = 'objectNormal = vec3(0., 1., 0.); vR = aR; vC = aC;';
  var SOLS_VP = '{ vec3 g = modelMatrix[3].xyz; transformed.y = altSol(position.xz + g.xz, position.y) + .04; vLoin = 1. - smoothstep(7400., 8700., length(transformed + g - dCam)); }';
  var SOLS_FS = 'varying vec3 vR; varying vec4 vC; varying float vLoin; float sLum;';
  var SOLS_FC = [
    '{ vec2 q = vR.xy, f = fwidth(q); float fm = max(f.x, f.y), pres = 1. - smoothstep(.02, .16, fm), at = abs(q.y), b1 = dBruit(q / vec2(47., 13.)), b2 = dBruit(q / vec2(9., 4.) + 5.), b3 = dBruit(q / 2.3 + 11.); vec3 c;',
    '  float be = step(.5, vC.x), ton = vC.w * 2.;',
    /* béton : dalles de sept mètres et demi, joints, taches d’huile ; bitume : reprises, bande plus sombre sous les roues */
    '  if (be > .5) { vec2 d = floor(q / 7.5); float va = 1. - smoothstep(1.2, 3.6, fm), sa = 1. - smoothstep(.4, 2., fm); c = vec3(.300, .291, .266) * ton * (.88 + .15 * b1 + .10 * b2 + va * .085 * (dH(d + 3.) - .5)); c *= 1. - va * .40 * max(creneau(q.x / 7.5 + .004, .008, f.x / 7.5), creneau(q.y / 7.5 + .004, .008, f.y / 7.5));',
    '    float ta = smoothstep(.62, .92, dBruit(q / 3.7 + 40.) * .62 + .38 * dBruit(q / 1.3 + 9.)), tr = smoothstep(.55, .95, dBruit(q / vec2(23., 2.7) + 17.)); c *= 1. - sa * (.26 * ta + .13 * tr); }',
    '  else { c = vec3(.150, .147, .142) * ton * (.78 + .26 * b1 + .16 * b2 + .08 * b3); c *= 1. - .16 * creneau(q.x / 41., .012, f.x / 41.); if (vR.z > 0.) c *= 1. - .16 * exp(-pow((at - 2.4) / 1.1, 2.)) - .10 * exp(-pow(at / 1.2, 2.)); else c *= 1. - .22 * creneau(q.y / 7.5 + .5, .012, f.y / 7.5); }',
    '  if (pres > 0.) { c *= 1. + pres * (.34 * (dBruit(q * 13.) - .5) + .26 * (dBruit(q * 4.1 + 5.) - .5)); float tp = 1. - smoothstep(.004, .022, fm); if (tp > 0.) c *= 1. + tp * .7 * (dBruit(q * 71.) - .5); }',
    '  float m = uMouille; if (m > .004) c *= mix(1., mix(.66, .46, smoothstep(.5, .7, b2 * .6 + b1 * .4)), m);',
    '  diffuseColor.rgb = c; sLum = vR.z > 0. ? vC.z : vC.z * (.66 + .68 * dBruit(q / 27. + 3.)); diffuseColor.a = vLoin * (vR.z > 0. ? 1. - smoothstep(vR.z - .35, vR.z + .75, at + .8 * (b3 - .5) * smoothstep(.0, .5, 1. - fm)) : vC.y); }'
  ].join('\n');
  /* la nuit, les nappes des mâts ; le ciel dans le sol mouillé */
  var SOLS_FE = [
    '{ float m = uMouille; totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .84, .60) * sLum * dNuit * .55;',
    '  if (m > .004) { vec3 vd = normalize(vBrumeRel); totalEmissiveRadiance += mCielDe(normalize(vec3(vd.x, abs(vd.y) + .02, vd.z))) * (.02 + .98 * pow(1. - clamp(-vd.y, 0., 1.), 5.)) * m * .6 + vec3(1., .84, .60) * sLum * dNuit * m * .10; }',
    '  if (uPhare.w > 0.) { vec3 q = vBrumeRel - uPhare.xyz; float l = length(q), k = uPhare.w * smoothstep(.955, .995, dot(q / l, uPhareDir)) / (1. + l * l * .0011); totalEmissiveRadiance += diffuseColor.rgb * RECIPROCAL_PI * vec3(1., .95, .85) * k * max(-q.y / l, 0.); } }'
  ].join('\n');

  /* ---------- lignes peintes : aR (le long, en travers, demi-largeur de la ligne), aC (genre 0 axe jaune, 1 point d’arrêt, 2 blanc, 3 rouge ; opacité ; lumière) */
  var LIGNES_FC = [
    '{ float t = vR.y, s = vR.x, g = floor(vC.x * 255. + .5); vec2 f = fwidth(vR.xy); float w = vR.z, p = 0., o = 0.; vec3 c = g < 1.5 ? vec3(.72, .47, .035) : g < 2.5 ? vec3(.70, .69, .66) : vec3(.55, .035, .03);',
    '  if (g < .5) { p = bande(t, -w, w, f.y); o = bande(t, -w - .16, w + .16, f.y) * .55; }',
    '  else if (g < 1.5) { float b = max(bande(t, -1.05, -.75, f.y), bande(t, -.45, -.15, f.y)), d = max(bande(t, .15, .45, f.y), bande(t, .75, 1.05, f.y)); p = max(b, d * creneau(s / 1.8, .5, f.x / 1.8)); o = bande(t, -1.2, 1.2, f.y) * .5; }',
    '  else p = bande(t, -w, w, f.y) * (g > 2.5 ? 1. : creneau(s / 2., .6, f.x / 2.));',
    '  float us = .72 + .28 * dBruit(vec2(s / 2.1, t * 3.)); diffuseColor.rgb = mix(vec3(.03), c * us, p / max(max(p, o), .001)); sLum = vC.z; diffuseColor.a = max(p * .92, o) * vLoin * vC.y * (1. - smoothstep(1500., 2300., length(vBrumeRel))); if (diffuseColor.a < .01) discard; }'
  ].join('\n');

  /* ---------- feux : comme sur la Côte d’Azur (genres 0 fixe, 1 dirigé, 2 PAPI, 3 éclat, 4 obstacle), plus aOn (0 éteint, 1 allumé, davantage : la piste choisie ; négatif : de jour seulement).
     Le PAPI (genre 2) se lit d’après les roues de l’avion : aL.rb écarte les boîtiers vus de loin (à l’opposé de la piste), aL.g ramène l’altitude au seuil ; son rouge n’a ni vert ni bleu, même
     quand le point blanchit : ajouté à l’herbe au soleil, il virerait à l’orange */
  var FEUX = [
    'attribute vec4 aL; attribute vec4 aD; attribute float aOn; uniform float uBalise; uniform vec3 uRoues;\n' + GL_COLLE,
    'void feu(out vec3 p, out vec3 c, out float t, out float e) { vec3 g = modelMatrix[3].xyz, d = dCam - g - position; p = position; c = aL.rgb; t = aL.a; float dh = max(length(d.xz), .1), or = dot(d.xz / dh, aD.xy), n = max(dNuit, uBalise * .55); e = n;',
    '  if (aD.z > 3.5) { e = mix(.25, 1., dNuit) * smoothstep(.2, .5, sin(dTemps * 3.4)) * 1.6; }',
    '  else if (aD.z > 2.5) { float ph = fract(dTemps * 1.6 + aD.w); e = smoothstep(.045, .0, abs(ph - .5) - .02) * smoothstep(.0, .35, or) * mix(1.1, 3.0, dNuit); t *= 1.35; }',
    '  else if (aD.z > 1.5) { p.xz += aL.rb * clamp(6.5 * dh / (9. * dPx) - 1., 0., 2.6); t *= mix(.42, 1., smoothstep(50., 600., dh)); vec3 r = uRoues - g - vec3(position.x, position.y + aL.g, position.z); float a = degrees(atan(r.y, dot(r.xz, aD.xy)));',
    '    c = mix(vec3(1., -.2, -.2), vec3(1., .97, .90), smoothstep(aD.w - .03, aD.w + .03, a)); e = smoothstep(.05, .4, or) * mix(1.6, 2.2, dNuit); }',
    '  else if (aD.z > .5) { e *= smoothstep(.02, .35, or) * 1.25; }',
    '  e *= aOn < 0. ? max(1. - 2. * dNuit, 0.) : aOn; p += d * (dColle(length(d)) - .002); }'
  ].join('\n');

  /* ---------- bâtiments : aF (le long du mur, hauteur depuis le pied, longueur et hauteur du mur ; sur un toit : repère du bâtiment, taille), aB (genre 0 bâtiment,
     1 aérogare, 2 hangar, plus 4 au bord d’une aire éclairée ; hasard ; face 0 mur, 1 toit, 2 rive et sous-face ; 1 entrepôt ou mur à grandes portes) */
  var MURS_VS = 'attribute vec4 aF; attribute vec4 aB; varying vec2 vF; flat varying vec2 vG; flat varying vec4 vB; flat varying vec3 vNb;';
  var MURS_VN = 'vF = aF.xy; vG = aF.zw; vB = vec4(aB.x, aB.y / 255., aB.z, aB.w); vNb = normalize(normal.xyz);';
  var MURS_FS = [
    'varying vec2 vF; flat varying vec2 vG; flat varying vec4 vB; flat varying vec3 vNb; uniform float dFen; uniform vec3 dTerre; vec3 bL;',
    'vec3 bReflet(vec3 vd, vec3 n) { vec3 r = reflect(vd, n); return r.y > 0. ? mCielDe(normalize(vec3(r.x, r.y + .01, r.z))) : dTerre; }',
    /* un étage vu à travers sa vitre : le regard va jusqu’au plafond ou au plancher ; plafonniers en lignes, le fond plus sombre */
    'float bDedans(vec3 vd, vec3 n, float u, float r, float h) { float dn = max(-dot(vd, n), .12), pr = min((vd.y > 0. ? h - r : r) / max(abs(vd.y), .02) * dn, 16.), ui = u + dot(vd, vec3(-n.z, 0., n.x)) / dn * pr; vec2 q = vec2(ui / 3., pr / 4.), g = min(fwidth(q), vec2(1.));',
    '  float l = pr < 15.9 && vd.y > 0. ? creneau(q.x, .62, g.x) * creneau(q.y + .5, .22, g.y) : 0.; return (.34 + .30 * dBruit(vec2(ui / 2.3, r * .7)) + 1.7 * l) * (1. - .038 * pr); }'
  ].join('\n');
  var MURS_FC = [
    '{ vec2 f = fwidth(vF); float u = vF.x, v = vF.y, L = vG.x, H = vG.y, gr = vB.y, mt = step(3.5, vB.x), ge = floor(vB.x - 4. * mt + .5), fa = floor(vB.z + .5); vec3 n = vNb, vd = normalize(vBrumeRel), c; bL = vec3(0.);',
    '  if (fa > 1.5) { c = vec3(.60, .61, .61); if (n.y < -.5) { c *= .55; bL = vec3(1., .84, .60) * dNuit * .16; } }',
    '  else if (fa > .5) { float b = dBruit(vF / vec2(17., 9.)), b2 = dBruit(vF / 2.7 + 9.);',
    '    if (ge > .5 && ge < 1.5) { c = mix(vec3(.30, .315, .325), vec3(.43, .43, .415), gr) * (.84 + .16 * b + .08 * b2); c *= 1. - .16 * creneau(u / 3., .03, f.x / 3.);',
    '      if (H > 3000.) { float k = creneau(u / 24. + .5, .13, f.x / 24.) * creneau(v / 9., .72, f.y / 9.); c = mix(c, vec3(.07, .10, .12), k); bL += (bReflet(vd, n) * .12 + vec3(1., .84, .60) * dNuit * .55) * k; } }',
    '    else if (ge > 1.5) { c = (gr < .35 ? vec3(.44, .46, .47) : gr < .55 ? vec3(.27, .33, .39) : gr < .8 ? vec3(.52, .51, .47) : vec3(.34, .38, .33)) * (.86 + .16 * b) * (.93 + .10 * creneau(u / .5, .5, f.x / .5)); c *= 1. - .22 * smoothstep(.55, .85, b2) * b; }',
    '    else { c = mix(vec3(.27, .265, .255), vec3(.45, .44, .42), fract(gr * 7.)) * (.80 + .24 * b + .08 * b2); c *= 1. - .14 * creneau(v / 8., .02, f.y / 8.); } }',
    /* aérogare : murs rideaux, dalles et montants clairs, bandeau de rive */
    '  else if (ge > .5 && ge < 1.5) { float h = H > 13. ? 5.2 : 4.2, et = floor(v / h), r = v - et * h; float me = creneau(u / 1.5 + .02, .05, f.x / 1.5), gm = creneau(u / 9. + .02, .035, f.x / 9.), da = bande(r, h - .6, h, f.y), tr = bande(r, h * .5 - .04, h * .5 + .04, f.y);',
    '    float m = max(max(gm, da), max(max(me, tr) * .85, smoothstep(H - 1.3, H - 1.2, v))); float fr = .10 + .90 * pow(1. - clamp(-dot(vd, n), 0., 1.), 4.); vec2 vi = vec2(floor(u / 1.5), et);',
    '    c = mix(vec3(.030, .050, .058), vec3(.55, .57, .58) * (.9 + .1 * gr), m); bL = bReflet(vd, n) * (.16 + .74 * fr) * (.86 + .22 * dH(vi + gr * 40.)) * (1. - m);',
    '    float oc = step(.10, dH(vec2(floor(u / 9.), et * 3. + floor(gr * 90.)))), li = bDedans(vd, n, u, r, h); bL += vec3(1., .82, .56) * li * mix(.18, 1., oc) * (1. - m) * (dNuit * .80 + .035); c *= .82 + .18 * smoothstep(0., 2.5, v); }',
    /* hangar : bardage nervuré ; devant, de grands vantaux à bandeau vitré, l’un d’eux parfois ouvert */
    '  else if (ge > 1.5) { vec3 to = gr < .35 ? vec3(.47, .49, .50) : gr < .55 ? vec3(.29, .36, .43) : gr < .8 ? vec3(.54, .53, .48) : vec3(.35, .41, .35); c = to * (.88 + .12 * creneau(u / .36, .5, f.x / .36)) * (.90 + .12 * dBruit(vec2(u / 3., v / 7.))) * (1. - .14 * creneau(u / 6., .02, f.x / 6.));',
    '    float hp = max(H * .82, H - 2.4), lp = min(L * .5 - 1.2, 46.), xu = u - L * .5 + lp; if (vB.w > .5 && xu > 0. && xu < 2. * lp && v < hp) { float nb = max(2., floor(2. * lp / 7. + .5)), la = 2. * lp / nb, k = floor(xu / la), jo = max(creneau(xu / la + .02, .04, f.x / la), bande(v, hp - .3, hp, f.y));',
    '      c = mix(to, vec3(.60, .62, .64), .55) * (.90 + .10 * creneau(u / .8, .5, f.x / .8)) * (1. - .55 * jo); float vt = bande(v, hp * .60, hp * .60 + 1.2, f.y) * (1. - jo); c = mix(c, vec3(.05, .07, .08), vt); bL = (bReflet(vd, n) * .14 + vec3(1., .80, .52) * dNuit * .55) * vt;',
    '      if (gr > .30 && abs(k - floor(fract(gr * 13.7) * nb)) < .5) { c = vec3(.022, .021, .020) * (1. - jo) + c * jo; bL = vec3(1., .82, .55) * bDedans(vd, n, u, min(v, hp - .1), hp) * (dNuit * .62 + .02) * (1. - jo); } } c *= .80 + .20 * smoothstep(0., 2., v); }',
    /* entrepôt : bardage lisse, quais ; bureaux : bandeaux ou fenêtres, quelques-unes allumées */
    '  else { vec3 to = gr < .28 ? vec3(.60, .585, .54) : gr < .46 ? vec3(.40, .405, .41) : gr < .66 ? vec3(.52, .46, .36) : gr < .78 ? vec3(.30, .165, .115) : gr < .90 ? vec3(.35, .39, .43) : vec3(.64, .64, .63); c = to * (.88 + .12 * dBruit(vec2(u / 4., v / 5.) + gr * 30.));',
    '    if (vB.w > .5) { c = mix(c, vec3(.50, .51, .51), .5) * (.94 + .06 * creneau(u / .6, .5, f.x / .6)); float q = creneau(u / 7. + .3, .50, f.x / 7.) * bande(v, 1., 4.4, f.y); c = mix(c, vec3(.30, .32, .34) * (.8 + .4 * dH(vec2(floor(u / 7. + .3), 2.))), q); c = mix(c, vec3(.16, .26, .40), bande(v, H - 1.8, H - .8, f.y) * step(.5, fract(gr * 9.)));',
    '      float vt = bande(v, H - 3.2, H - 2.2, f.y); c = mix(c, vec3(.06, .08, .09), vt); bL = vec3(1., .85, .62) * dNuit * (vt * .22 + .5 * q * step(.82, dH(vec2(floor(u / 7. + .3), gr * 50.)))); }',
    '    else { float h = 3.4, et = floor(v / h), r = v - et * h, ba = floor(u / 3.2 + .22), k = bande(r, .95, 2.45, f.y) * step(v, floor(H / h + .15) * h) * mix(creneau(u / 3.2 + .22, .56, f.x / 3.2), 1. - .10 * creneau(u / 1.6, .08, f.x / 1.6), step(.55, fract(gr * 5.)));',
    '      c = mix(c, vec3(.045, .060, .070), k); bL = (bReflet(vd, n) * (.10 + .5 * pow(1. - clamp(-dot(vd, n), 0., 1.), 4.)) + vec3(1., .82, .55) * .62 * dNuit * step(dH(vec2(ba, et) + floor(gr * 200.)), dFen + .10)) * k; } c *= .80 + .20 * smoothstep(0., 2., v); }',
    '  bL += c * vec3(1., .84, .60) * dNuit * mt * (fa > .5 ? .035 : .20 * (1. - .6 * clamp(v / 22., 0., 1.))); diffuseColor.rgb = c; }'
  ].join('\n');

  /* avions garés : la maquette de decor.js, éclairée la nuit par les mâts de l’aire (iL) */
  var AVION_VS = 'attribute vec4 aCo; varying vec4 vCo; attribute vec4 iP; attribute vec4 iE; attribute float iL; varying float vLu; vec3 mPos;';
  var AVION_VN = '{ float ca = cos(iP.w), sa = sin(iP.w); vec3 q = position * iE.x, n = normal; vCo = vec4(aCo.a < -.5 ? iE.yzw : aCo.rgb, max(aCo.a, 0.)); vLu = iL * (.30 + .70 * max(n.y, 0.) + .25 * abs(n.x)); mPos = iP.xyz + vec3(q.x * ca - q.z * sa, q.y, q.x * sa + q.z * ca); objectNormal = vec3(n.x * ca - n.z * sa, n.y, n.x * sa + n.z * ca); }';

  /* ================================================================== la partie du décor */
  function creer(A, d) {
    var THREE = A.THREE, M = A.monde, O = A.origine, S = A.outils, Maq = S.Maq, coul = S.coul, hache = S.hache, UM = M.uniformes || {}, B = M.base || null, api = { total: 0 }, eco = A.qualite === 'eco';
    var BLANC = [1, .90, .72], VERT = [.25, 1, .45], ROUGE = [1, .16, .10], BLEU = [.20, .38, 1], LAMPE = [1, .93, .78], alt = GG.sim.outils.altPiste;
    var visee = 300, roues = 0, choix = null, terrains = {}, fiches = {}, plans = {}, file = [], vuX = 1e9, vuZ = 0, prochain = 0, proches = [], cadastre = [];

    /* ---------- l’atelier : tout ce que les aéroports partagent, fabriqué une fois */
    var uMouille = { value: 0 }, uBalise = { value: 0 }, uRoues = { value: new THREE.Vector3(0, 100, 0) }, uSol = { uMouille: uMouille, uPhare: UM.uPhare || { value: new THREE.Vector4() }, uPhareDir: UM.uPhareDir || { value: new THREE.Vector3(0, 0, -1) } };
    var alti = S.altSolGL(A), k;
    for (k in alti.u) uSol[k] = alti.u[k];
    function bande(cle, fc, fe) {
      return A.materiau(new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false }), { cle: 'eu-' + cle, vs: BANDE_VS, vn: BANDE_VN, vz: VZ_COLLE, fs: S.PISTE.FS.replace(/\/ 12\./g, '/ 14.') + BANDE_FS, fc: fc,
        fe: 'totalEmissiveRadiance += vec3(1., .82, .58) * diffuseColor.rgb * pEcl * dNuit * .9;\n' + fe, u: { uChif: { value: chif }, uMouille: uMouille, uPhare: uSol.uPhare, uPhareDir: uSol.uPhareDir } });
    }
    function surSol(cle, fc, fe) {
      return A.materiau(new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false }), { cle: 'eu-' + cle, vs: alti.src + '\n' + SOLS_VS, vn: SOLS_VN, vp: SOLS_VP, vz: VZ_COLLE, fs: 'uniform float uMouille; uniform vec4 uPhare; uniform vec3 uPhareDir;' + SOLS_FS, fc: fc, fe: fe, u: uSol });
    }
    var chif = S.textureChiffres(A, 14), feDur = S.PISTE.FE.replace('dNuit > .03', 'dNuit * vSol.a > .03').replace('* dNuit * exp(', '* dNuit * vSol.a * exp(');
    var MAT = {
      dur: bande('dur', S.PISTE.BITUME + '\n' + DUR_FC, feDur), nature: bande('nature', NATURE_FC, ''), sols: surSol('sols', SOLS_FC, SOLS_FE), lignes: surSol('lignes', LIGNES_FC, 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .84, .60) * sLum * dNuit * .55;'),
      murs: A.materiau(new THREE.MeshLambertMaterial(), { cle: 'eu-murs', vs: MURS_VS, vn: MURS_VN, fs: MURS_FS, fc: MURS_FC, fe: 'totalEmissiveRadiance += bL;' }), statique: S.matMaq(A, false),
      avions: A.materiau(new THREE.MeshLambertMaterial(), { cle: 'eu-avions', vs: AVION_VS, vn: AVION_VN, vp: 'transformed = mPos;', fs: 'varying vec4 vCo; varying float vLu;', fc: 'diffuseColor.rgb = vCo.rgb;', fe: 'totalEmissiveRadiance += dNuit * ((dot(vCo.rgb, vec3(.33)) < .09 ? vec3(1., .72, .40) : vCo.rgb) * vCo.a + vCo.rgb * vec3(1., .84, .60) * vLu * .5);' }),
      feux: A.points('eu-feux', FEUX, { uBalise: uBalise, uRoues: uRoues }, true), ombreAvions: A.ombre({ cle: 'eu-avions', vs: AVION_VS, vn: AVION_VN, vp: 'transformed = mPos;' })
    };
    var MAQ = { ligne: A.garder(S.maqLigne(A)), leger: A.garder(S.maqLeger(A)), engin: A.garder(maqEngin()), camion: A.garder(maqCamion()) }, manche = S.mancheAAir(A); A.garder(manche.base);
    /* chaque nuanceur se compile pendant l’écran de chargement, sur un triangle nul, pas à l’arrivée du premier aéroport */
    var amorces = new THREE.Group(), gA = new THREE.BufferGeometry(); gA.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); A.ajouter(amorces);
    ['dur', 'nature', 'sols', 'lignes', 'murs', 'statique', 'avions', 'feux'].forEach(function (n) { var o = n === 'feux' ? new THREE.Points(gA, MAT[n]) : new THREE.Mesh(gA, MAT[n]); o.frustumCulled = false; if (n !== 'murs' && n !== 'statique' && n !== 'feux') o.receiveShadow = true; amorces.add(o); });

    function maqEngin() {                                 // un tracteur à bagages et ses deux chariots, vers −z
      var m = new Maq(), r, i; m.boite(0, .35, -3.2, 1.5, .8, 2.6, '#e8b923'); m.boite(0, 1.15, -2.6, 1.3, .75, .9, '#2a2f34'); m.boite(0, 1.9, -2.6, 1.4, .08, 1.1, '#e8b923');
      for (i = 0; i < 2; i++) { r = 1.2 + i * 3.6; m.boite(0, .45, r, 1.6, .15, 3.0, '#6d747a'); m.boite(0, .6, r, 1.4, 1.1, 2.6, i ? '#3d5a80' : '#7a5c43', 0, '#c9ced4'); m.boite(0, .5, r - 1.8, .1, .1, .8, '#3b3f44'); }
      [-1, 1].forEach(function (s) { m.boite(.65 * s, 0, -4.0, .25, .55, .55, '#1b1d1f'); m.boite(.65 * s, 0, -2.3, .25, .55, .55, '#1b1d1f'); for (i = 0; i < 2; i++) m.boite(.7 * s, 0, 1.2 + i * 3.6, .2, .45, 2.2, '#1b1d1f'); });
      return m.geometrie(A);
    }
    function maqCamion() {                                // un camion de service, cabine vers −z ; la caisse prend la couleur de l’instance
      var m = new Maq(), i; m.boite(0, .5, -3.0, 2.3, 1.7, 1.9, '#eceff1'); m.boite(0, 1.3, -3.98, 2.1, .75, .06, '#1c2430'); m.boite(0, .55, .8, 2.3, .3, 5.8, '#4a5056');
      i = m.k; m.boite(0, .85, .9, 2.4, 2.1, 5.4, [1, 1, 1]); for (; i < m.k; i++) m.c[i * 4 + 3] = -1;
      [-1, 1].forEach(function (s) { m.boite(1.0 * s, 0, -2.9, .3, .9, .9, '#1b1d1f'); m.boite(1.0 * s, 0, 2.2, .3, .9, 1.9, '#1b1d1f'); });
      return m.geometrie(A);
    }

    /* couleur de la photo à cet endroit (repère local), en lumière linéaire ; null sans photo */
    function lin(v) { return v < .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }
    function photo(x, z) { var v = M.couleurSol ? M.couleurSol(x, z) : -1; return v < 0 ? null : [lin((v >> 11 & 31) / 31), lin((v >> 5 & 63) / 63), lin((v & 31) / 31)]; }
    function clarte(c) { return .30 * c[0] + .59 * c[1] + .11 * c[2]; }

    /* ---------- fiches : un aéroport et ses pistes, en mètres depuis son centre (X, Z absolus) */
    function fiche(id, q) {
      var F = fiches[id], a, l; if (F) return F;
      a = B && B.aeroport(id); l = B && a ? B.pistes(id) : M.pistes.filter(function (p) { return (p.terrain || p.aero) === id; }).map(function (p) { var o = {}, k; for (k in p) o[k] = p[k]; o.a = { x: p.a.x + O.x, y: p.a.y, z: p.a.z + O.z }; o.b = { x: p.b.x + O.x, y: p.b.y, z: p.b.z + O.z }; return o; });
      F = fiches[id] = { id: id, a: a || { id: id, genre: 0, ligne: false, zone: Math.abs(q.a.x + O.x) < 28672 && Math.abs(q.a.z + O.z) < 20480, detail: false }, X: a ? a.x : Math.round(l[0].a.x), Z: a ? a.z : Math.round(l[0].a.z), taille: 0, rayon: 0, haut: 0 };
      F.pistes = l.map(function (p) {
        var dx = p.b.x - p.a.x, dz = p.b.z - p.a.z, L = Math.sqrt(dx * dx + dz * dz), r = { q: p, id: p.id, X: p.a.x, Z: p.a.z, ax: p.a.x - F.X, az: p.a.z - F.Z, ux: dx / L, uz: dz / L, L: L, W: p.largeur, av: S.AVANT[p.id] || p.avant || [0, 0], dur: !p.surface || p.surface === 'dur', lit: !!p.balisee, raccords: [], libre: p.largeur / 2 + (L > 1800 ? 180 : L > 900 ? 90 : 34) };      // libre : ni maison ni arbre de part et d’autre, comme les vraies surfaces de dégagement
        F.haut = Math.max(F.haut, p.a.y, p.b.y); F.taille = Math.max(F.taille, L * (r.dur ? 1 : .55) * Math.pow(r.W / 30, .3)); F.lit = F.lit || r.lit;
        [[r.ax, r.az], [r.ax + dx, r.az + dz]].forEach(function (e) { F.rayon = Math.max(F.rayon, Math.sqrt(e[0] * e[0] + e[1] * e[1])); });
        return r;
      });
      return F;
    }
    /* ses parkings sont-ils éclairés la nuit ? */
    function eclaire(F) { return F.lit && F.a.genre > 0; }
    function haut(F, x, z) { return M.hauteur(x + F.X - O.x, z + F.Z - O.z); }
    /* le rivage n’est sûr que sur les tuiles fines ; sur les autres (la fine n’est pas encore là, réseau coupé, Afrique) il est à cinquante mètres près ou bien pire : on croit alors
       le plan de l’aéroport, et rien ne passe pour de l’eau */
    function flou(F, x, z) { var n = M.niveau ? M.niveau(x + F.X - O.x, z + F.Z - O.z) : 0; return n < 0 || n > 1; }
    function rive(F, x, z) { return flou(F, x, z) ? 99 : M.distRivage(x + F.X - O.x, z + F.Z - O.z); }
    /* sur une de ses pistes, à m mètres près (b : au bout) ; m = −1 : ou dans son dégagement */
    function surPiste(F, x, z, m, b) {
      for (var i = 0, r, s, t; i < F.pistes.length; i++) { r = F.pistes[i]; s = (x - r.ax) * r.ux + (z - r.az) * r.uz; t = (z - r.az) * r.ux - (x - r.ax) * r.uz; if (Math.abs(t) < (m < 0 ? r.libre : r.W / 2 + m) && s > -r.av[0] - b && s < r.L + r.av[1] + b) return r; }
      return null;
    }

    /* ---------- cadastre : le plan de chaque aéroport proche (voies, aires, bâtiments, postes), rangé par carrés de 64 m ; il sert aux arbres et aux maisons
       avant même que l’aéroport soit construit. etat : 0 demandé, 1 prêt */
    function cleCarre(i, j) { return (i + 512) * 1024 + j + 512; }
    function plan(a) {
      var P = plans[a.id]; if (P) return P;
      P = plans[a.id] = { a: a, F: fiche(a.id), D: null, etat: 0, cases: new Map(), domaine: new Set(), rayon: 0, poids: 0, perdu: 0, mort: false };
      function lu(D) { if (P.mort) return; if (D) epure(P, D); else tache(P, function () { P.D = invente(P.F); }); ranger(P); }
      P.promesse = (a.detail && charge() ? charge().detail(a.id) : Promise.resolve(null)).then(lu).then(null, function () { P.perdu = maintenant() + REPRISE; lu(null); });
      return P;
    }
    /* le réseau a manqué : en attendant, l’aéroport est inventé. Son vrai plan se redemande ; dès qu’il est là, l’aéroport et ses abords se refont d’après lui */
    function redemander(P) {
      var a = P.a, T, r; P.perdu = 0;
      charge().detail(a.id).then(function (D) {
        if (P.mort || !D) return; T = terrains[a.id]; r = Math.max(P.rayon, ETENDUE[a.genre || 0]);
        P.mort = true; delete plans[a.id]; plan(a); E8.qui = null; if (T && T.complet) alleger(T);
        if (A.quartiers && A.quartiers.refaire) A.quartiers.refaire(a.id); if (A.arbres && A.arbres.refaire) A.arbres.refaire(a.x - O.x - r, a.z - O.z - r, a.x - O.x + r, a.z - O.z + r);
      }, function () { P.perdu = maintenant() + REPRISE; });
    }
    /* ce qui sépare deux voies, deux aires ou une aire et ses hangars n’est que pelouse : les vides de moins de 2 k carrés de large se referment (on étend l’ensemble de k carrés,
       puis on le réduit d’autant : son contour ne bouge pas) */
    function refermer(s, k) {
      var i0 = 1e9, i1 = -1e9, j0 = 1e9, j1 = -1e9, m = k + 1, W, H, t;
      s.forEach(function (c) { var i = Math.floor(c / 1024), j = c % 1024; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }); if (i1 < i0) return;
      i0 -= m; j0 -= m; W = i1 - i0 + 1 + m; H = j1 - j0 + 1 + m; t = new Uint8Array(W * H); s.forEach(function (c) { t[(Math.floor(c / 1024) - i0) * H + c % 1024 - j0] = 1; });
      function etendre(v, pas, n, saut, lignes) {                    // la valeur v gagne k cases le long de chaque ligne
        var u = t.slice(), l, i, d; for (l = 0; l < lignes; l++) for (i = 0; i < n; i++) if (u[l * saut + i * pas] === v) for (d = Math.max(0, i - k); d <= Math.min(n - 1, i + k); d++) t[l * saut + d * pas] = v;
      }
      etendre(1, 1, H, H, W); etendre(1, H, W, 1, H); etendre(0, 1, H, H, W); etendre(0, H, W, 1, H);
      for (i1 = 0; i1 < W; i1++) for (j1 = 0; j1 < H; j1++) if (t[i1 * H + j1]) s.add((i1 + i0) * 1024 + j1 + j0);
    }
    function charge() { var c = GG.sim.europe && GG.sim.europe.charge; return c && c.detail ? c : null; }
    /* ce qu’un bâtiment peut avoir de haut au bout des pistes : rien à moins de cent mètres, puis sous une pente de 2 %. Un « mur » étroit en travers de l’axe est l’antenne de l’ILS : 0 */
    function plafond(F, p) {
      var h = 1e9, i, k, r, s, t, s0, s1, t0, t1, d, m;
      for (k = 0; k < F.pistes.length; k++) {
        r = F.pistes[k]; s0 = t0 = 1e9; s1 = t1 = -1e9;
        for (i = 0; i < p.length; i += 2) { s = (p[i] - r.ax) * r.ux + (p[i + 1] - r.az) * r.uz; t = (p[i + 1] - r.az) * r.ux - (p[i] - r.ax) * r.uz; s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
        d = Math.max(-r.av[0] - s1, s0 - r.L - r.av[1]); m = r.W / 2 + d * .1;
        if (d <= 0 || d > 900 || t0 > m || t1 < -m) continue;
        h = d < 100 || s1 - s0 < 9 && t0 < 0 && t1 > 0 ? 0 : Math.min(h, Math.max(4, d * .02));
        if (!h) break;
      }
      return h;
    }
    /* les données viennent de tiers : on écarte ce qui n’a pas de sens (bâtiment sans mur, ou qui n’est que l’image d’une aire) ; le reste est rangé par
       quartiers d’un kilomètre, pour qu’un paquet de triangles hors du champ ne soit pas dessiné */
    function epure(P, D) {
      var E = { tour: D.tour, voies: [], aires: [], batiments: [], postes: D.postes.map(function (q) { return { x: q.x, z: q.z, cap: q.cap, t: q.t }; }) };
      function ranges(l) { l.forEach(function (o) { o.rang = Math.floor(o.p[0] / 1100) * 64 + Math.floor(o.p[1] / 1100); }); return l.sort(function (a, b) { return a.rang - b.rang; }); }
      chaque(P, D.aires, function (s) { if (s.p.length > 5 && Math.abs(aire(s.p)) > 100) E.aires.push(cadre({ s: s.s, p: s.p })); });
      chaque(P, D.voies, function (v) { if (v.p.length > 3 && v.l > 1) E.voies.push({ l: v.l, nom: v.nom, p: simple(v.p, .3) }); });
      chaque(P, D.batiments, function (b) {
        var n = 0, i, k, p = b.p, h; if (p.length < 6 || Math.abs(aire(p)) < 20) return; for (i = 0; i < p.length; i += 2) if (surPiste(P.F, p[i], p[i + 1], 8, 5)) return;
        h = plafond(P.F, p); if (!h) return;
        if (!b.g) for (i = 0; i < p.length; i += 2) for (k = 0; k < E.aires.length; k++) if (touche(E.aires[k], p[i], p[i + 1], 1.5) && (dansPoly(E.aires[k].p, p[i], p[i + 1]) || auBord(E.aires[k].p, p[i], p[i + 1]) < 1.5)) { n++; break; }
        if (n < p.length / 2 * .7) E.batiments.push({ g: b.g, h: Math.min(b.h, h), bas: h < 1e9, p: p });
      });
      tache(P, function () { if (P.F.a.ligne && !E.aires.length) invente(P.F, E); aerogares(P.F, E); ranges(E.aires); ranges(E.voies); ranges(E.batiments); P.D = E; });
    }
    /* le rectangle d’un contour ; x, z y est-il, à m mètres près ? */
    function cadre(o) { var p = o.p, i; o.x0 = o.z0 = 1e9; o.x1 = o.z1 = -1e9; for (i = 0; i < p.length; i += 2) { o.x0 = Math.min(o.x0, p[i]); o.x1 = Math.max(o.x1, p[i]); o.z0 = Math.min(o.z0, p[i + 1]); o.z1 = Math.max(o.z1, p[i + 1]); } return o; }
    function touche(o, x, z, m) { return x > o.x0 - m && x < o.x1 + m && z > o.z0 - m && z < o.z1 + m; }
    /* un aéroport de ligne a une aérogare : si les données n’en montrent pas (ou une bien petite pour un grand aéroport), c’est le bâtiment le plus grand et le plus découpé
       au bord d’une aire ; s’il n’y a aucun bâtiment, on en pose une petite derrière l’aire, du côté opposé à la piste */
    function aerogares(F, D) {
      var S = 0, l, but = F.a.genre > 1 ? 18000 : 1, r = F.pistes[0]; if (!F.a.ligne || !D.aires.length) return;
      D.batiments.forEach(function (b) { if (b.g === 1) S += Math.abs(aire(b.p)); }); if (S >= but) return;
      l = D.batiments.filter(function (b) { b.aire = Math.abs(aire(b.p)); return !b.g && !b.bas && b.h >= 4 && b.aire > 150 && b.aire > but * .4; }).map(function (b) {
        var s = b.aire, t = 0, n = 0, i, j, k; for (i = 0, j = b.p.length - 2; i < b.p.length; j = i, i += 2) { t += Math.abs(b.p[i] - b.p[j]) + Math.abs(b.p[i + 1] - b.p[j + 1]); for (k = 0; k < D.aires.length; k++) if (touche(D.aires[k], b.p[i], b.p[i + 1], 40) && auBord(D.aires[k].p, b.p[i], b.p[i + 1]) < 40) { n++; break; } }
        return { b: b, s: n > 1 ? s * t / Math.sqrt(s) : 0 };
      }).filter(function (q) { return q.s; }).sort(function (a, b) { return b.s - a.s; });
      if (l.length) { l[0].b.g = 1; l[0].b.h = Math.max(l[0].b.h, F.a.genre > 1 ? 14 : 6.5); if (F.a.genre > 1 && l[1] && l[1].s > l[0].s * .55) l[1].b.g = 1; return; }
      if (S || !r) return;
      var a = D.aires.slice().sort(function (a, b) { return Math.abs(aire(b.p)) - Math.abs(aire(a.p)); })[0].p, m = -1, c = 0, i, j, x, z, dx, dz, q, sg = aire(a) > 0 ? 1 : -1;
      for (i = 0, j = a.length - 2; i < a.length; j = i, i += 2) { x = (a[i] + a[j]) / 2; z = (a[i + 1] + a[j + 1]) / 2; q = Math.sqrt(Math.pow(a[i] - a[j], 2) + Math.pow(a[i + 1] - a[j + 1], 2)); if (q < 8) continue; q = Math.min(q, 60) + 1.5 * Math.abs((z - r.az) * r.ux - (x - r.ax) * r.uz); if (q > m) { m = q; c = [j, i]; } }
      if (!c) return; dx = a[c[1]] - a[c[0]]; dz = a[c[1] + 1] - a[c[0] + 1]; q = Math.sqrt(dx * dx + dz * dz); dx /= q; dz /= q; m = Math.max(9, Math.min(q * .42, 24)); x = (a[c[0]] + a[c[1]]) / 2 + dz * sg * 9; z = (a[c[0] + 1] + a[c[1] + 1]) / 2 - dx * sg * 9;
      if (rive(F, x, z) > 25) D.batiments.push({ g: 1, h: 7, p: [[-m, 0], [m, 0], [m, 13], [-m, 13]].reduce(function (l, e) { l.push(x + dx * e[0] + dz * sg * e[1], z + dz * e[0] - dx * sg * e[1]); return l; }, []) });
    }
    /* un terrain dont on ne connaît que la piste : le plus souvent un hangar et deux ou trois avions, du même côté à chaque visite ; s’il reçoit des lignes, une voie, une aire et une
       aérogare. D : le plan d’un aéroport de ligne où ne manque que l’aire de stationnement ; elle se loge entre ce qui existe */
    function invente(F, D) {
      var r = F.pistes[0], h = function (k) { return hache(Math.round(F.X) + k * 31, Math.round(F.Z) - k * 17); }, c, s, t, i, n, k, grand, e, l, d, ici, moins = 1e9, connu = !M.niveau || M.niveau(F.X - O.x, F.Z - O.z) >= 0; D = D || { tour: null, voies: [], aires: [], batiments: [], postes: [] };
      if (!r || F.a.zone) return D; F.pistes.forEach(function (q) { if (q.L > r.L) r = q; }); grand = r.dur && (F.a.ligne || F.a.genre && r.L > 700); if (!grand && (D.batiments.length || h(1) > .82 && !F.a.ligne)) return D;
      e = !grand || r.L < 900 ? .62 : F.a.genre > 1 ? 2.2 : 1; l = D.voies.concat(D.batiments); l.forEach(cadre);
      function p(s, t) { return [r.ax + r.ux * s - r.uz * t, r.az + r.uz * s + r.ux * t]; }
      function rect(g, s0, s1, t0, t1) { return { g: g, h: g === 1 && e > 2 ? 14 : 7, p: [].concat(p(s + s0 * e, t + c * t0 * e), p(s + s1 * e, t + c * t0 * e), p(s + s1 * e, t + c * t1 * e), p(s + s0 * e, t + c * t1 * e)) }; }
      function ecart() {                                  // de combien le sol s’écarte de la piste (m) ; 1e9 si l’endroit est pris, ou dans l’eau
        var pire = 0, a, b, q; for (a = -60; a < 55; a += 27) for (b = 0; b < 101; b += 25) {
          q = p(s + a * e, t + c * b * e); if (rive(F, q[0], q[1]) < 20 || surPiste(F, q[0], q[1], grand ? 60 : 30, 60) || l.some(function (o) { var m = 14 + (o.l || 0) / 2; return touche(o, q[0], q[1], m) && (!o.l && dansPoly(o.p, q[0], q[1]) || auBord(o.p, q[0], q[1], !!o.l) < m); })) return 1e9;
          if (connu) pire = Math.max(pire, Math.abs(haut(F, q[0], q[1]) - alt(r.q, s)));
        }
        return pire;
      }
      /* la première place à peu près plate, d’un côté puis de l’autre, de plus en plus loin ; à défaut la moins pentue, si l’aéroport a besoin d’une aérogare */
      for (i = 0; i < 126 && moins > 9; i++) { k = i >> 1; c = (h(2) < .5) === (i % 2 > 0) ? 1 : -1; s = r.L * (.12 + (.5 * h(3) + .084 * k) % .76); t = c * (r.W / 2 + (grand ? 70 : 46) + 45 * Math.floor(k / 9)); n = ecart(); if (n < moins) { moins = n; ici = [c, s, t]; } }
      if (moins > (grand ? 1e8 : 9)) return D; c = ici[0]; s = ici[1]; t = ici[2];
      if (grand) {
        n = p(s, t + c * 8); k = p(s, 0); d = 400; D.voies.forEach(function (v) { var m = auBord(v.p, n[0], n[1], true); if (m < d) { d = m; k = [auBord.x, auBord.z]; } }); D.voies.push({ l: 15, nom: '', p: k.concat(n) });
        D.aires.push({ s: 1, p: rect(0, -55, 45, 0, 62).p }); D.batiments.push(rect(1, -40, -4, 72, 85), rect(2, 14, 38, 72, 92));
        for (i = 0; i < 2; i++) { k = p(s + (i * 44 - 36) * e, t + c * 30 * e); D.postes.push({ x: k[0], z: k[1], cap: Math.atan2(-r.uz * c, -r.ux * c) / RAD, t: r.L > 1100 ? 1 : 0 }); } return D;
      }
      n = h(4) < .4 ? 2 : 1;
      for (i = 0; i < n; i++) D.batiments.push({ g: 2, h: 5.2, p: [].concat(p(s + i * 21, t), p(s + i * 21 + 17, t), p(s + i * 21 + 17, t + c * 13), p(s + i * 21, t + c * 13)) });
      for (i = 0, n = 2 + Math.floor(h(5) * 3); i < n; i++) { k = p(s - 16 - i * 14, t + c * 4); D.postes.push({ x: k[0], z: k[1], cap: Math.atan2(r.uz * c, r.ux * c) / RAD, t: 0, nom: '' }); }
      return D;
    }
    function ranger(P) {
      var F = P.F, cles = [], sol = new Set();
      /* une voie en biais ne prend pas tout son rectangle : seulement les carrés où elle passe, à m mètres près ; de même un contour */
      function passe(o, x, z, m) {
        if (!o.v) return dansPoly(o.p, x, z) || auBord(o.p, x, z) < m;
        var n = o.dx * o.dx + o.dz * o.dz || 1, t = borne(((x - o.x) * o.dx + (z - o.z) * o.dz) / n, 0, 1), ex = x - o.x - o.dx * t, ez = z - o.z - o.dz * t; return ex * ex + ez * ez < m * m;
      }
      function mettre(x0, z0, x1, z1, r, o) {
        P.rayon = Math.max(P.rayon, -x0, x1, -z0, z1);
        var i, j, c, l, a = Math.floor((x0 - r) / 64), b = Math.floor((x1 + r) / 64), e = Math.floor((z0 - r) / 64), f = Math.floor((z1 + r) / 64), gros = (b - a + 1) * (f - e + 1) > 4;
        for (i = a; i <= b; i++) for (j = e; j <= f; j++) {
          if (gros && !passe(o, (i + .5) * 64, (j + .5) * 64, r + 46)) continue; c = cleCarre(i, j); l = P.cases.get(c); if (l) l.push(o); else P.cases.set(c, [o]); if (!o.b && !sol.has(c)) { sol.add(c); cles.push([i, j]); } }
      }
      chaque(P, function () { return P.D.voies; }, function (v) { for (var k = 0, p = v.p; k + 3 < p.length; k += 2) mettre(Math.min(p[k], p[k + 2]), Math.min(p[k + 1], p[k + 3]), Math.max(p[k], p[k + 2]), Math.max(p[k + 1], p[k + 3]), v.l / 2 + 16, { v: v, x: p[k], z: p[k + 1], dx: p[k + 2] - p[k], dz: p[k + 3] - p[k + 1], r: v.l / 2 }); P.poids += p.length / 2; });
      chaque(P, function () { return P.D.aires; }, function (s) { cadre(s); mettre(s.x0, s.z0, s.x1, s.z1, 16, { s: s, p: s.p }); P.poids += s.p.length; });
      chaque(P, function () { return P.D.batiments; }, function (b) { cadre(b); mettre(b.x0, b.z0, b.x1, b.z1, 16, { b: b, p: b.p }); P.poids += b.p.length; });
      /* le domaine : tout ce qui s’étend entre une piste et ses voies ou ses aires n’est que pelouse */
      chaque(P, function () { return cles; }, function (c) {
        var x = (c[0] + .5) * 64, z = (c[1] + .5) * 64, best = 1500, n, i; P.domaine.add(cleCarre(c[0], c[1]));
        F.pistes.forEach(function (r) { var s = (x - r.ax) * r.ux + (z - r.az) * r.uz, t = (z - r.az) * r.ux - (x - r.ax) * r.uz; if (s > -r.av[0] - 200 && s < r.L + r.av[1] + 200 && Math.abs(t) < Math.abs(best)) { best = t; n = r; } });
        if (n) for (i = Math.floor(Math.abs(best) / 48); i > 0; i--) P.domaine.add(cleCarre(Math.floor((x + n.uz * i * 48 * (best < 0 ? -1 : 1)) / 64), Math.floor((z - n.ux * i * 48 * (best < 0 ? -1 : 1)) / 64)));
      });
      /* un grand aéroport a de la place : personne n’habite à moins d’une centaine de mètres de ses voies et de ses aires */
      if (F.a.genre > 1) chaque(P, function () { var l = []; P.domaine.forEach(function (c) { l.push(c); }); return l; }, function (c) { for (var i = -1024; i < 1025; i += 1024) for (var j = -1; j < 2; j++) P.domaine.add(c + i + j); });
      tache(P, function () { refermer(P.domaine, F.a.genre > 1 ? 4 : 2); });
      if (F.a.ligne || F.a.genre > 1) { chaque(P, function () { return P.D.batiments.filter(function (b) { return b.g === 1; }); }, function (b) { accoster(P, b); }); chaque(P, function () { return P.D.aires.slice().sort(function (a, b) { return (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0); }); }, function (s) { aligner(P, s); }); }
      tache(P, function () { P.rayon = Math.max(P.rayon, F.rayon); P.etat = 1; prochain = 0; });
    }
    /* l’image de l’enceinte : 8 km de côté autour de l’avion, refaite par tranches quand il s’éloigne du centre ou qu’un plan arrive */
    var image = new THREE.DataTexture(new Uint8Array(POINTS * POINTS), POINTS, POINTS, THREE.RedFormat), brouillon = new Uint8Array(POINTS * POINTS), E8 = { F: { id: 'enceinte' }, chantier: 0, X: 1e9, Z: 1e9, x0: 0, z0: 0, qui: '' };
    image.magFilter = image.minFilter = THREE.LinearFilter; MASQUE.uAero.value = image; MASQUE.uAeroR.value.w = 0;
    function calerEnceinte() { var r = MASQUE.uAeroR.value; r.x = E8.x0 - O.x; r.y = E8.z0 - O.z; r.z = 1 / (POINTS * PAS); }
    function enceinte(X, Z) {
      var D = POINTS * PAS / 2, l = cadastre.filter(function (P) { return Math.abs(P.F.X - X) < D + 1500 + P.rayon && Math.abs(P.F.Z - Z) < D + 1500 + P.rayon; }), qui = l.map(function (P) { return P.F.id; }).sort().join(), x0, z0, rangs = [], j;
      if (qui === E8.qui && (!qui || Math.abs(X - E8.X) < 1500 && Math.abs(Z - E8.Z) < 1500)) return;
      E8.X = X; E8.Z = Z; E8.qui = qui; E8.chantier++; if (!qui) { MASQUE.uAeroR.value.w = 0; return; }
      x0 = Math.round((X - D) / 256) * 256; z0 = Math.round((Z - D) / 256) * 256; for (j = 1; j < POINTS - 1; j++) rangs.push(j);
      tache(E8, function () { brouillon.fill(0); }, E8.chantier);
      chaque(E8, rangs, function (j) {
        l.forEach(function (P) {
          var F = P.F, z = z0 + (j + .5) * PAS - F.Z, x, i, R = P.rayon + 200, a = Math.max(1, Math.floor((F.X - R - x0) / PAS)), b = Math.min(POINTS - 1, Math.ceil((F.X + R - x0) / PAS)); if (Math.abs(z) > R) return;
          for (i = a; i < b; i++) { x = x0 + (i + .5) * PAS - F.X; if (P.domaine.has(cleCarre(Math.floor(x / 64), Math.floor(z / 64))) || surPiste(F, x, z, -1, 130)) brouillon[j * POINTS + i] = 255; }
        });
      }, E8.chantier);
      tache(E8, function () { image.image.data.set(brouillon); image.needsUpdate = true; E8.x0 = x0; E8.z0 = z0; MASQUE.uAeroR.value.w = 1; calerEnceinte(); }, E8.chantier);
    }
    /* ---------- postes de stationnement : les données n’en donnent souvent que quelques-uns ; on complète, le nez vers l’aérogare là où une aire borde ses murs, puis en rangées au bord des aires vides */
    function quota(P) { if (!P.quota) { var s = 0; P.D.aires.forEach(function (a) { s += Math.abs(aire(a.p)) / 1e4; }); P.quota = P.a.genre > 1 ? borne(Math.round(s * .9), 14, eco ? 50 : 120) : P.a.genre ? borne(Math.round(s * .7), 3, 26) : 3; } return P.quota; }
    function poste(P, x, z, u, w, t, m) {                 // u, w : vers où regarde l’avion ; m : place libre autour de lui
      var e = t > 1 ? 1.5 : 1, D = P.D, i, q; if (D.postes.length >= quota(P)) return false; if (!dansAire(P, x, z, 5) || !dansAire(P, x - u * 17 * e, z - w * 17 * e, 1) || surPlan(P, x, z, 14, 2) || surPlan(P, x - u * 15 * e, z - w * 15 * e, 8, 2) || surPiste(P.F, x, z, 75, 60)) return false;
      for (i = 0; i < D.postes.length; i++) { q = D.postes[i]; if (Math.abs(q.x - x) < m && Math.abs(q.z - z) < m && (q.x - x) * (q.x - x) + (q.z - z) * (q.z - z) < m * m) return false; }
      if (roule(P, x, z, u, w) || roule(P, x - u * 14 * e, z - w * 14 * e, u, w)) return false; D.postes.push({ x: x, z: z, cap: Math.atan2(u, -w) / RAD, t: t }); return true;
    }
    /* une voie passe-t-elle ici en travers de l’avion ? (celle qui mène au poste ne gêne pas) */
    function roule(P, x, z, u, w) { var l = P.cases.get(cleCarre(Math.floor(x / 64), Math.floor(z / 64))), i, o, n, t, ex, ez; if (l) for (i = 0; i < l.length; i++) { o = l[i]; if (!o.v) continue; n = Math.sqrt(o.dx * o.dx + o.dz * o.dz) || 1; if (Math.abs(o.dx * u + o.dz * w) / n > .72) continue; t = borne(((x - o.x) * o.dx + (z - o.z) * o.dz) / (n * n), 0, 1); ex = x - o.x - o.dx * t; ez = z - o.z - o.dz * t; if (ex * ex + ez * ez < 400) return true; } return false; }
    function accoster(P, b) {
      var p = propre(b.p), n = p.length, i, j, dx, dz, L, t, gros, pas, e;
      for (i = 0; i < n; i += 2) {
        j = (i + 2) % n; dx = p[j] - p[i]; dz = p[j + 1] - p[i + 1]; L = Math.sqrt(dx * dx + dz * dz); if (L < 32) continue; dx /= L; dz /= L;
        gros = P.a.genre > 1 && L > 140 && hache(Math.round(p[i] + P.F.X), Math.round(p[i + 1] + P.F.Z)) > .55; pas = gros ? 67 : 43; e = gros ? 1.5 : 1;
        for (t = (L - Math.floor(Math.max(0, L - 32) / pas) * pas) / 2; t < L - 12; t += pas) poste(P, p[i] + dx * t + dz * (10 + 17.5 * e), p[i + 1] + dz * t - dx * (10 + 17.5 * e), -dz, dx, gros ? 2 : 1, gros ? 60 : 40);
      }
    }
    function aligner(P, s) {
      var p = s.p, n = p.length, sg = aire(p) > 0 ? 1 : -1, i, j, dx, dz, L, t; if (P.D.postes.length > quota(P) * .85 || Math.abs(aire(p)) < 9000) return;
      for (i = 0, j = n - 2; i < n; j = i, i += 2) {
        dx = p[i] - p[j]; dz = p[i + 1] - p[j + 1]; L = Math.sqrt(dx * dx + dz * dz); if (L < 80) continue; dx /= L; dz /= L;
        for (t = 30; t < L - 26; t += 45) poste(P, p[j] + dx * t - dz * sg * 25, p[j + 1] + dz * t + dx * sg * 25, dz * sg, -dx * sg, 1, 42);
      }
    }
    /* sur une voie, une aire (genre 1) ou un bâtiment (genre 2), à m mètres près (seize au plus) ; sauf : la voie à ne pas compter */
    function surPlan(P, x, z, m, genres, sauf) {
      var l = P.cases.get(cleCarre(Math.floor(x / 64), Math.floor(z / 64))), i, o, ex, ez, t; if (!l) return null;
      for (i = 0; i < l.length; i++) {
        o = l[i];
        if (o.p) { if ((o.b ? 2 : 1) & genres && (dansPoly(o.p, x, z) || m > 0 && auBord(o.p, x, z) < m)) return o; continue; }
        if (!(genres & 1) || o.v === sauf) continue;
        ex = x - o.x; ez = z - o.z; t = borne((ex * o.dx + ez * o.dz) / (o.dx * o.dx + o.dz * o.dz || 1), 0, 1); ex -= o.dx * t; ez -= o.dz * t; if (ex * ex + ez * ez < (o.r + m) * (o.r + m)) return o;
      }
      return null;
    }
    /* à m mètres au moins à l’intérieur d’une aire */
    function dansAire(P, x, z, m) { var l = P.cases.get(cleCarre(Math.floor(x / 64), Math.floor(z / 64))), i; if (l) for (i = 0; i < l.length; i++) if (l[i].s && dansPoly(l[i].p, x, z) && auBord(l[i].p, x, z) >= m) return true; return false; }
    /* là où rien ne pousse et où personne n’habite (repère local) : abords des pistes, rampes, domaine de l’aéroport, bâtiments à m mètres près ; arbre : aussi la trouée
       d’approche ; mais au-delà du bout de la piste, là où le sol plonge, un arbre de 13 + m mètres qui reste sous la pente des avions a sa place */
    api.emprise = function (x, z, m, arbre) {
      var X = x + O.x, Z = z + O.z, i, r, P, dx, dz, s, t, y, dessous; m = Math.min(m || 0, 16);
      for (i = 0; i < proches.length; i++) {
        r = proches[i]; dx = X - r.X; dz = Z - r.Z; s = dx * r.ux + dz * r.uz; y = (s < r.L / 2 ? r.q.a : r.q.b).y; t = Math.abs(dz * r.ux - dx * r.uz); s = Math.max(-r.av[0] - s, s - r.L - r.av[1]);
        if (s > 1000 || t > 300) continue; dessous = arbre && s > 11 + m ? y - M.hauteur(x, z) - 13 - m : -1;
        if (dessous < 0 && (s < 150 && t < r.libre + m || r.lit && s > 0 && s < rampe(r.L) + 90 && t < 34 + m) || arbre && s > 0 && s < 471 + m && t < r.W / 2 + 15 + .16 * s + m && dessous < -.02 * s) return true;
      }
      for (i = 0; i < cadastre.length; i++) { P = cadastre[i]; dx = X - P.a.x; dz = Z - P.a.z; if (Math.abs(dx) < P.rayon + 80 && Math.abs(dz) < P.rayon + 80 && (P.domaine.has(cleCarre(Math.floor(dx / 64), Math.floor(dz / 64))) || surPlan(P, dx, dz, m, 2))) return true; }
      return false;
    };
    var ETENDUE = [1600, 3200, 6500];
    api.pret = function (xa, za, xb, zb) {
      if (Math.abs(A.cam.x + O.x - vuX) + Math.abs(A.cam.z + O.z - vuZ) > 3000) return false;      // un saut : on n’a pas encore regardé quels aéroports sont là
      for (var id in plans) { var P = plans[id], r = ETENDUE[P.a.genre || 0]; if (!P.etat && P.a.x - O.x > xa - r && P.a.x - O.x < xb + r && P.a.z - O.z > za - r && P.a.z - O.z < zb + r) return false; }
      return true;
    };

    /* ================================================================== un aéroport posé : T */
    function placer(T) { T.groupe.matrix.makeTranslation(T.F.X - O.x, 0, T.F.Z - O.z); T.groupe.updateMatrixWorld(true); }
    function montrer(T, o, ordre, nom) { o.matrixAutoUpdate = false; o.renderOrder = ordre; o.name = nom; T.groupe.add(o); o.updateMatrixWorld(true); return o; }
    /* rend une géométrie à la carte graphique ; ce qu’elle emprunte à une autre (partage) n’est pas à elle, sauf quand tout s’en va */
    function jeter(g) { var k; if (g.partage && !mort) { for (k in g.partage.attributes) g.deleteAttribute(k); g.setIndex(null); } g.dispose(); }
    function oter(T, o) { if (o) { T.groupe.remove(o); jeter(o.geometry); } return null; }
    function nouveau(F) {
      var T = { F: F, groupe: new THREE.Group(), complet: false, corps: [], murs: [], avions: [], obst: [], refs: [], chantier: 0, mort: false, zone: F.a.zone && A.eveil };
      T.groupe.name = 'aeroport ' + F.id; T.groupe.matrixAutoUpdate = false; A.ajouter(T.groupe); placer(T); terrains[F.id] = T; T.releve = sonder(T);
      if (!T.zone) bandes(T); else tache(T, function () { var m = new Maq(); F.pistes.forEach(function (r) { socles(T, m, r, bout(r, 0)); socles(T, m, r, bout(r, 1)); }); if (m.k) montrer(T, new THREE.Mesh(m.geometrie(A), MAT.statique), 0, 'boîtiers'); });
      balisage(T); return T;
    }
    function retirer(T) {
      T.mort = true; delete terrains[T.F.id]; T.groupe.children.slice().forEach(function (o) { oter(T, o); }); A.groupe.remove(T.groupe);
    }
    /* k : le chantier auquel elle appartient ; abandonné entre-temps, elle ne sera pas faite */
    function tache(T, f, k) { file.push({ T: T, f: f, k: k }); }
    /* g sur chaque élément de l (une liste, ou ce qui la donnera le moment venu), une milliseconde à la fois : une tâche qui rend « vrai » n’a pas fini */
    function chaque(T, l, g, k) { var i = 0; tache(T, function () { var t = maintenant(); if (typeof l === 'function') l = l(); while (i < l.length) { g(l[i++]); if (i < l.length && maintenant() - t > 1) return true; } return false; }, k); }
    function choisie(r) { return !!choix && choix.id === r.id; }

    /* ---------- les pistes : accotements d’abord, chaussées ensuite ; quand voies et aires sont là, elles se glissent entre les deux (deux maillages, mêmes sommets) */
    function bandes(T) {
      tache(T, function () { T.chaussees = oter(T, T.chaussees); T.bandes = oter(T, T.bandes); var g = tracer(T, true); if (g) { T.bandes = new THREE.Mesh(g, MAT.dur); T.bandes.receiveShadow = true; montrer(T, T.bandes, -5, 'pistes'); separer(T); } });
      tache(T, function () { T.nature = oter(T, T.nature); var g = tracer(T, false); if (g) { T.nature = new THREE.Mesh(g, MAT.nature); T.nature.receiveShadow = true; montrer(T, T.nature, -5.2, 'pistes naturelles'); } });
    }
    function separer(T) {
      var g, k, b = T.bandes; if (!b) return; T.chaussees = oter(T, T.chaussees); b.geometry.setDrawRange(0, T.complet ? b.geometry.accotements : Infinity); b.renderOrder = T.complet ? -8 : -5; if (!T.complet) return;
      g = new THREE.BufferGeometry(); for (k in b.geometry.attributes) g.setAttribute(k, b.geometry.attributes[k]); g.setIndex(b.geometry.index); g.partage = b.geometry; g.boundingSphere = b.geometry.boundingSphere; g.setDrawRange(b.geometry.accotements, Infinity);
      T.chaussees = new THREE.Mesh(g, MAT.dur); T.chaussees.receiveShadow = true; montrer(T, T.chaussees, -5, 'chaussees');
    }
    var SURFACES = { herbe: 1, terre: 2, neige: 3 };
    /* deux pistes qui se croisent n’ont la même altitude qu’au milieu : la roue passe d’un plan à l’autre en quelques mètres (surPiste, europe.js), et la chaussée dessinée fait de même,
       sinon l’avion y roule au-dessous ou au-dessus de ce que l’on voit. L’écart à s mètres du seuil et t à droite ; hors de la chaussée, celui de son bord */
    function ecartRoue(F, r, s, t) { s = borne(s, -r.av[0], r.L + r.av[1]); t = borne(t, -r.W / 2, r.W / 2); return haut(F, r.ax + r.ux * s - r.uz * t, r.az + r.uz * s + r.ux * t) - alt(r.q, s); }
    /* les tronçons [s0, s1] de r, entre deux de ses rangs, où cet écart se voit : sur elle, ou là où une autre traverse sa pelouse */
    function raccords(F, r, l) {
      var q = F.pistes.filter(function (q) { return q !== r; });
      function autre(s, t, m) { var x = r.ax + r.ux * s - r.uz * t, z = r.az + r.uz * s + r.ux * t; return q.some(function (o) { var a = (x - o.ax) * o.ux + (z - o.az) * o.uz; return Math.abs((z - o.az) * o.ux - (x - o.ax) * o.uz) < o.W / 2 + m && a > -o.av[0] - m && a < o.L + o.av[1] + m; }); }
      return l.slice(1).map(function (b, i) { return [l[i], b]; }).filter(function (c) {
        for (var s = c[0], t; s < c[1]; s += 6) {
          if (autre(s, 0, r.W / 2 + 24)) for (t = -1; t < 2; t++) if (Math.abs(ecartRoue(F, r, s, t * r.W / 2)) > .03) return true;
          if (autre(s, 0, r.demi)) for (t = 3 - r.demi; t < r.demi; t += 6) if (pelouse(r, s, t) && autre(s, t, 0) && Math.abs(haut(F, r.ax + r.ux * s - r.uz * t, r.az + r.uz * s + r.ux * t) - alt(r.q, s)) > .05) return true;
        }
        return false;
      });
    }
    function pelouse(r, s, t) { return Math.abs(t) > r.W / 2 + .4 || s < -r.av[0] - 5 || s > r.L + r.av[1] + 5; }
    function raccorde(r, s) { return r.raccords.some(function (c) { return s >= c[0] && s <= c[1]; }); }
    function dessus(F, r, s, t) { return alt(r.q, s) + (raccorde(r, s) ? ecartRoue(F, r, s, t) : 0); }
    function tracer(T, dur) {
      /* la plus grande en dernier : au croisement, ce sont ses marques que l’on voit */
      var F = T.F, l = F.pistes.filter(function (r) { return r.dur === dur; }).sort(function (a, b) { return a.L * a.W - b.L * b.W; }), nv = 0, v = 0, ix = [], milieu = [], g;
      if (!l.length) return null;
      l.forEach(function (r) { var n = Math.max(2, Math.ceil((r.L + r.av[0] + r.av[1]) / 60)), i, l = r.base = []; r.acc = r.W > 30 ? 7.5 : r.W > 14 ? 1.8 : .7; r.pel = dur ? r.W > 30 ? 46 : r.W > 14 ? 27 : 14 : 25;
        l.push(-r.av[0] - 5 - r.pel); for (i = 0; i <= n; i++) l.push(-r.av[0] - 5 + (r.L + r.av[0] + r.av[1] + 10) * i / n); l.push(r.L + r.av[1] + 5 + r.pel);
        /* un rang tous les 60 m : [s, le précédent de r.base, la part du chemin vers le suivant] ; aux raccords, des rangs et des files tous les six mètres */
        r.demi = r.W / 2 + (dur ? r.acc + r.pel : 9); r.plat = dur ? r.W / 2 + .4 : r.demi; r.raccords = raccords(F, r, l); r.rangs = []; r.files = dur ? [-r.demi, -r.plat] : [-r.demi];
        l.forEach(function (s, i) { r.rangs.push([s, i, 0]); if (r.raccords.some(function (c) { return c[0] === s; })) for (var k = 1, n = Math.ceil((l[i + 1] - s) / 6); k < n; k++) r.rangs.push([melange(s, l[i + 1], k / n), i, k / n]); });
        if (r.raccords.length) for (n = Math.ceil(r.W / 6), i = dur ? 1 : 0; i < (dur ? n : n + 1); i++) r.files.push(r.W * (i / n - .5));
        r.files.push(r.plat); if (dur) r.files.push(r.demi);
        r.herbe = 1; if (dur && r.raccords.length) { [6, 14, 26, 39].forEach(function (d) { if (d < r.demi - r.plat - 5) { r.files.push(-r.plat - d, r.plat + d); r.herbe++; } }); r.files.sort(function (a, b) { return a - b; }); }
        nv += r.rangs.length * r.files.length; });
      /* la hauteur d’un sommet. La pelouse va tout droit du bord de la piste à la sienne, posée sur le terrain ; à un raccord, elle suit le sol */
      function sol(r, s, t) {
        function ras(t) { return haut(F, r.ax + r.ux * s - r.uz * t, r.az + r.uz * s + r.ux * t); }
        var c = t < 0 ? -1 : 1, k = dur ? (Math.abs(t) - r.plat) / (r.demi - r.plat) : 0;
        if (k === 1 || raccorde(r, s) && pelouse(r, s, t)) return ras(t);
        return k > 0 ? melange(dessus(F, r, s, c * r.plat), ras(c * r.demi), k) : dessus(F, r, s, t);
      }
      var p = new Float32Array(nv * 3), st = new Float32Array(nv * 2), di = new Float32Array(nv * 4), nu = new Float32Array(nv * 4), dr = new Float32Array(nv * 2), pa = new Float32Array(nv * 4), so = new Float32Array(nv * 4), on = new Float32Array(nv);
      l.forEach(function (r) {
        var W = r.W, C = r.files.length, a = numero(r.q.noms[0]), b = numero(r.q.noms[1]), k = marques(r.L, W), i, j, s, t, x, z, y, c = [], cotes, u, o, v0 = v;
        var h = hache(Math.round(r.ax + F.X), Math.round(r.az + F.Z)), par = dur ? [h > .86 ? 1.75 : melange(.84, 1.28, h / .86), k.chiffre, k.nb, r.lit ? F.a.genre > 1 || F.a.ligne ? 1 : .55 : .16] : [SURFACES[r.q.surface] || 1, k.chiffre, 0, 0];
        var dim = [r.L, W, r.av[0], r.av[1]], num = [a[0], a[1], b[0], b[1]], eclaire = allume(r);
        cotes = r.base.map(function (s) { return c = [voisin(F, r, s, -1, r.demi, c[0]), voisin(F, r, s, 1, r.demi, c[1])]; });
        for (i = 0; i < r.rangs.length; i++) {
          s = r.rangs[i][0]; a = cotes[r.rangs[i][1]]; b = cotes[r.rangs[i][1] + 1] || a; u = r.rangs[i][2];
          for (j = 0; j < C; j++, v++) {
            t = r.files[j]; x = r.ax + r.ux * s - r.uz * t; z = r.az + r.uz * s + r.ux * t; o = borne((t / r.plat + 1) / 2, 0, 1); y = sol(r, s, t) + .05;
            p[v * 3] = x; p[v * 3 + 1] = y; p[v * 3 + 2] = z; st[v * 2] = s; st[v * 2 + 1] = t; dr[v * 2] = r.ux; dr[v * 2 + 1] = r.uz; on[v] = eclaire;
            for (k = 0; k < 4; k++) { di[v * 4 + k] = dim[k]; nu[v * 4 + k] = num[k]; pa[v * 4 + k] = par[k]; so[v * 4 + k] = melange(melange(a[0][k], b[0][k], u), melange(a[1][k], b[1][k], u), o); }
          }
        }
        for (i = 0; i < r.rangs.length - 1; i++) for (j = 0; j < C - 1; j++) { o = v0 + i * C + j; (dur && j >= r.herbe && j < C - 1 - r.herbe ? milieu : ix).push(o, o + 1, o + C, o + 1, o + C + 1, o + C); }
      });
      g = new THREE.BufferGeometry(); A.attributs(g, [['position', p, 3], ['aST', st, 2], ['aDim', di, 4], ['aNum', nu, 4], ['aDir', dr, 2], ['aPar', pa, 4], ['aSol', so, 4], ['aOn', on, 1]]);
      g.accotements = ix.length; g.setIndex(ix.concat(milieu)); g.computeBoundingSphere(); return g;
    }
    /* le sol d’un côté de la piste : la teinte la plus verte de la photo entre le bord de la pelouse et cent mètres plus loin, adoucie le long de la piste ; et la largeur de la pelouse, qui s’arrête à l’eau */
    function voisin(F, r, s, cote, demi, avant) {
      var i, t, x, z, q, v, m = -1, c = null, p = r.pel; for (i = 0; i < 3; i++) { t = cote * (demi + 8 + i * 30); q = photo(r.ax + r.ux * s - r.uz * t + F.X - O.x, r.az + r.uz * s + r.ux * t + F.Z - O.z); if (!q) continue; v = q[1] / (q[0] + q[1] + q[2] + .001); if (v > m) { m = v; c = q; } }
      c = c || (avant ? avant.slice(0, 3) : [.115, .130, .060]); if (avant) for (i = 0; i < 3; i++) c[i] = melange(avant[i], c[i], .4);
      for (; p > 1.2; p *= .6) { t = cote * (r.W / 2 + r.acc + p); x = r.ax + r.ux * s; z = r.az + r.uz * s; if (rive(F, x - r.uz * t, z + r.ux * t) > 3 && (s > -r.av[0] - 6 && s < r.L + r.av[1] + 6 || rive(F, x, z) > 3)) break; }
      c[3] = p > 1.2 ? p : .01; return c;
    }
    function allume(r) { return choisie(r) ? 1.3 : r.lit ? 1 : 0; }

    /* ---------- les feux d’un lot : bords, axe, seuils, PAPI, rampes. genre : 0 fixe, 1 dirigé (dx, dz : vers où il éclaire), 2 PAPI (phase : son angle), 3 éclat (phase), 4 obstacle */
    function Lot() { this.p = []; this.c = []; this.d = []; this.o = []; }
    Lot.prototype.feu = function (x, y, z, c, t, on, genre, dx, dz, phase) { this.p.push(x, y, z); this.c.push(c[0], c[1], c[2], t); this.d.push(dx || 0, dz || 0, genre || 0, phase || 0); this.o.push(on); };
    Lot.prototype.points = function () {
      var g = new THREE.BufferGeometry(), m; A.attributs(g, [['position', new Float32Array(this.p), 3], ['aL', new Float32Array(this.c), 4], ['aD', new Float32Array(this.d), 4], ['aOn', new Float32Array(this.o), 1]]); g.computeBoundingSphere(); g.boundingSphere.radius += 60; m = new THREE.Points(g, MAT.feux); return m;
    };
    /* ce que decor.js pose déjà lui-même chez nous : tout, sauf les PAPI, et la rampe là où il n’y en a pas */
    function rampeDeLaZone(r) { return r.dur && r.L > 1000 && (r.L > 2000 || r.id !== 'cannes-17'); }
    function balisage(T) {
      var G = T.lot = new Lot();                          // le dernier demandé l’emporte
      chaque(T, T.F.pistes, function (r) { if (T.lot === G) feuxPiste(G, T, r); });
      tache(T, function () { if (T.lot !== G) return; T.lot = null; T.feux = oter(T, T.feux); if (G.p.length) T.feux = montrer(T, G.points(), 6, 'balisage'); });
    }
    /* un bout de piste : le sens de l’atterrissage, l’altitude du seuil, son plan ; f(s, t) : point à s mètres après le seuil, t à droite */
    function bout(r, e) {
      var dir = e ? -1 : 1, S = e ? r.L : 0;
      return { dir: dir, S: S, y: e ? r.q.b.y : r.q.a.y, plan: pente(r.q, e), dx: -r.ux * dir, dz: -r.uz * dir, av: r.av[e] || 0, f: function (s, t) { var a = S + dir * s, b = dir * t; return [r.ax + r.ux * a - r.uz * b, alt(r.q, a), r.az + r.uz * a + r.ux * b]; } };
    }
    function feuxPiste(G, T, r) {
      var F = T.F, L = r.L, W = r.W, on = allume(r), propre = !T.zone || !r.dur && on > 0, i, j, n, s, k, e, E, t, y, lo, sol, mer, o, ec;
      function P(s, t) { return [r.ax + r.ux * s - r.uz * t, dessus(F, r, s, t), r.az + r.uz * s + r.ux * t]; }
      if (on && propre) {
        for (s = 30 - Math.floor(r.av[0] / 60) * 60; s < L + r.av[1]; s += 60) for (j = -1; j <= 1; j += 2) { k = P(s, j * (W / 2 + 1.2)); G.feu(k[0], k[1] + .45, k[2], BLANC, .42, on); }
        if (r.dur && L > 1000) for (s = 45; s < L - 20; s += 30) for (e = -1; e < 2; e += 2) { k = P(s, 0); t = e < 0 ? L - s : s; G.feu(k[0], k[1] + .1, k[2], t < 900 && t < L * .4 && (s / 30 & 1) ? ROUGE : [1, .95, .85], .22, on, 1, r.ux * e, r.uz * e); }
      }
      for (e = 0; e < 2; e++) {
        E = bout(r, e);
        if (on && propre) {
          for (i = 0, n = Math.max(3, Math.round(W / 3)); i <= n; i++) { k = E.f(-1.5, -W / 2 + i * W / n); G.feu(k[0], k[1] + .3, k[2], VERT, .42, on, 1, E.dx, E.dz); }
          for (i = 0, n = Math.max(2, Math.round(W / 7)); i <= n; i++) { k = E.f(-E.av - 2.5, -W / 2 + i * W / n); G.feu(k[0], k[1] + .3, k[2], ROUGE, .40, on, 1, -E.dx, -E.dz); }
        }
        if (!E.plan) continue;                            // sens barré par le relief : pas de guidage
        /* PAPI, à gauche : le boîtier le plus proche de la piste est réglé le plus haut ; deux blanches et deux rouges quand les roues sont sur le plan de l’ILS.
           Sans balisage, il ne s’allume que le jour, ou pour la piste choisie */
        for (i = 0; i < 4; i++) {
          k = E.f(recul(L, visee), -(W / 2 + (W > 20 ? 15 : 8) + i * 9)); o = i * 9; G.feu(k[0], k[1] + .9, k[2], [-E.dz * o, 0, E.dx * o], .95, on || -1, 2, E.dx, E.dz, E.plan + [.5, .17, -.17, -.5][i]); G.c[G.c.length - 3] = E.y - k[1] - .9;
        }
        if (!on || T.zone && rampeDeLaZone(r)) continue;
        /* rampe : barres tous les 30 m, barres transversales à 150 et 300 m, éclats qui courent vers le seuil ; encastrée dans la chaussée d’un seuil décalé, sur des poteaux au-delà ; elle s’arrête où le sol se dérobe */
        ec = !choix || !choisie(r) || choix.s === e; lo = Math.max(rampe(L), E.av && E.av < 500 ? E.av + 120 : 0);
        for (s = 30; s <= lo; s += 30) {
          k = E.f(-s, 0); y = k[1] + .12;
          if (s > E.av) { sol = haut(F, k[0], k[2]); mer = rive(F, k[0], k[2]) < 0; y = Math.max(E.y + .3, sol + .6, mer ? 3.4 : 0); if (y - Math.max(sol, 0) > 12) break; }
          for (i = -2; i <= 2; i++) G.feu(k[0] - E.dz * i * 1.05, y, k[2] + E.dx * i * 1.05, BLANC, .38, on, 1, E.dx, E.dz);
          if (s === 300 || s === 150 && L > 900) for (i = 3; i <= (W > 20 ? 9 : 6); i++) for (j = -1; j < 2; j += 2) { t = j * i * 1.5; G.feu(k[0] - E.dz * t, y, k[2] + E.dx * t, BLANC, .38, on, 1, E.dx, E.dz); }
          if (s > 60 && ec) G.feu(k[0], y + .3, k[2], [.86, .93, 1], .9, on, 3, E.dx, E.dz, s / 600);
        }
        for (j = -1; j < 2; j += 2) if (ec) { k = E.f(0, j * (W / 2 + 9)); G.feu(k[0], k[1] + .8, k[2], [.9, .95, 1], .9, on, 3, E.dx, E.dz, 0); }
      }
    }

    /* ================================================================== un aéroport complet : tout ce qui n’est pas piste */
    /* ce qui se pose à plat : on recueille sommets et triangles, et on les remet à la carte graphique par paquets */
    var N = { n: 0, m: 0, place: 0, p: null, r: null, c: null, ix: new Uint32Array(60000), cles: new Map() }, BUF = new Float64Array(5 * 4), IDS = [];
    function grandir() {
      var q = Math.max(9000, N.place * 2), p = new Float32Array(q * 3), r = new Float32Array(q * 3), c = new Uint8Array(q * 4); if (N.n) { p.set(N.p); r.set(N.r); c.set(N.c); }
      N.p = p; N.r = r; N.c = c; N.place = q;
    }
    function coin(a, b, c) { if (N.m + 3 > N.ix.length) { var g = new Uint32Array(N.ix.length * 2); g.set(N.ix); N.ix = g; } N.ix[N.m++] = a; N.ix[N.m++] = b; N.ix[N.m++] = c; }
    function ouvrir(T, mat, ordre, nom, portee) { N.T = T; N.mat = mat; N.ordre = ordre; N.nom = nom; N.portee = portee; N.n = N.m = 0; N.cles.clear(); N.decoupe = Decoupe(5, reste(T.F.X), reste(T.F.Z), morceau); if (!N.p) grandir(); }
    function reste(v) { return v - Math.floor(v / MAILLE) * MAILLE; }
    /* genre : matière, ou sorte de ligne ; large : demi-largeur (négative : une aire) ; ton : 1 = tel quel */
    function bandeNeuve(genre, large, ton) { N.genre = genre; N.large = large; N.ton = borne(Math.round(ton * 127.5), 0, 255); N.fond = 0; N.cles.clear(); }
    function livrer(tout) {
      var g, m; if (!N.n || !tout && N.n < SOMMETS) return;
      g = new THREE.BufferGeometry(); A.attributs(g, [['position', N.p.slice(0, N.n * 3), 3], ['aR', N.r.slice(0, N.n * 3), 3], ['aC', N.c.slice(0, N.n * 4), 4, 0, 1]]);
      g.setIndex(new THREE.BufferAttribute(N.n > 65535 ? N.ix.slice(0, N.m) : new Uint16Array(N.ix.subarray(0, N.m)), 1)); sphere(g, g.attributes.position.array, 3, 1);
      m = new THREE.Mesh(g, N.mat); m.receiveShadow = true; ajouterAuCorps(N.T, m, N.ordre, N.nom, N.portee); N.ordre += .01; N.n = N.m = 0; N.cles.clear();
    }
    function ajouterAuCorps(T, m, ordre, nom, portee, porte) { m.portee = portee; m.porte = !!porte; m.visible = T.d < portee; T.corps.push(m); return montrer(T, m, ordre, nom); }
    /* un morceau, tout entier dans un triangle du sol : ses sommets, partagés avec les morceaux voisins de la même bande, et ses triangles tournés vers le ciel */
    function morceau(v, n) {
      var i, j, k, a = 0, x, z, q, F = N.T.F, creux = false, tri, s;
      for (i = 0, j = n - 1; i < n; j = i++) a += v[j * 5] * v[i * 5 + 1] - v[i * 5] * v[j * 5 + 1];
      if (Math.abs(a) < .02) return;
      for (i = 0; i < n; i++) {
        x = v[i * 5]; z = v[i * 5 + 1]; q = Math.round((x + 8192) * 32) * 1048576 + Math.round((z + 8192) * 32); k = N.cles.get(q);
        if (k === undefined) {
          if (N.n >= N.place) grandir(); k = N.n++; N.cles.set(q, k); N.p[k * 3] = x; N.p[k * 3 + 1] = haut(F, x, z); N.p[k * 3 + 2] = z; N.r[k * 3] = v[i * 5 + 2]; N.r[k * 3 + 1] = v[i * 5 + 3]; N.r[k * 3 + 2] = N.large;
          N.c[k * 4] = N.genre; N.c[k * 4 + 1] = v[i * 5 + 4] * 255; N.c[k * 4 + 2] = Math.max(N.fond, eclat(N.T, x, z)) * 255; N.c[k * 4 + 3] = N.ton;
        }
        IDS[i] = k;
      }
      function triangle(a, b, c, s) { if (a === b || b === c || a === c) return; if (s < 0) coin(a, b, c); else coin(a, c, b); }
      function tord(i, j, k) { return (v[j * 5] - v[i * 5]) * (v[k * 5 + 1] - v[i * 5 + 1]) - (v[k * 5] - v[i * 5]) * (v[j * 5 + 1] - v[i * 5 + 1]); }
      for (i = 0; i < n && !creux && n > 3; i++) creux = tord(i, (i + 1) % n, (i + 2) % n) * a < -.01;
      if (!creux) { for (i = 2; i < n; i++) triangle(IDS[0], IDS[i - 1], IDS[i], a); return; }
      for (i = 0, q = []; i < n; i++) q.push(new THREE.Vector2(v[i * 5], v[i * 5 + 1]));
      tri = THREE.ShapeUtils.triangulateShape(q, []); for (i = 0; i < tri.length; i++) { s = tri[i]; triangle(IDS[s[0]], IDS[s[1]], IDS[s[2]], tord(s[0], s[1], s[2])); }
    }
    function lacet(p, large) { return ruban(p, large, function (Q, n) { for (var i = 0; i < n; i++) { BUF[i * 5] = Q[i * 4]; BUF[i * 5 + 1] = Q[i * 4 + 1]; BUF[i * 5 + 2] = Q[i * 4 + 2]; BUF[i * 5 + 3] = Q[i * 4 + 3]; BUF[i * 5 + 4] = 1; } N.decoupe(BUF, n); }); }
    /* ton d’un revêtement d’après la photo : elle voit la vraie clarté du béton et du bitume */
    function ton(F, x, z, ref) { var c = photo(x + F.X - O.x, z + F.Z - O.z); return c ? borne(clarte(c) / ref, .72, 1.38) : 1; }
    /* une voie : son ruban, sauf là où une aire la recouvre (il n’y reste que sa ligne) */
    function voieAuSol(T, v) {
      var p = v.p, k = (p.length >> 2) * 2, i, q = [], m = v.l / 2 - 1; bandeNeuve(0, v.l / 2, ton(T.F, p[k], p[k + 1], .125) * (.94 + .12 * hache(Math.round(p[0]), Math.round(p[1]))));
      function couvert(x, z) { return dansAire(T.P, x, z, m); }
      for (i = 0; i + 3 < p.length; i += 2) {
        if (couvert(p[i], p[i + 1]) && couvert(p[i + 2], p[i + 3]) && couvert((p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)) { if (q.length) lacet(q, v.l / 2 + 1.2); q = []; } else { if (!q.length) q.push(p[i], p[i + 1]); q.push(p[i + 2], p[i + 3]); }
      }
      if (q.length) lacet(q, v.l / 2 + 1.2); livrer();
    }
    function aireAuSol(T, s) {
      var p = s.p, n = p.length, i, j, k, l, m = 0, c = 1, d = 0, q = new Float64Array(n / 2 * 5), sg = aire(p) > 0 ? 1 : -1, E = [], a, b, cx = 0, cz = 0;
      for (i = 0, j = n - 2; i < n; j = i, i += 2) { a = p[i] - p[j]; b = p[i + 1] - p[j + 1]; l = Math.sqrt(a * a + b * b) || 1; E.push([a / l, b / l]); if (l > m) { m = l; c = a / l; d = b / l; } cx += p[i] * 2 / n; cz += p[i + 1] * 2 / n; }
      function mettre(B, k, x, z, o) { B[k * 5] = x; B[k * 5 + 1] = z; B[k * 5 + 2] = x * c + z * d; B[k * 5 + 3] = z * c - x * d; B[k * 5 + 4] = o; }
      bandeNeuve(s.s ? 0 : 255, -1, dansPoly(p, cx, cz) ? borne(ton(T.F, cx, cz, s.s ? .125 : .36), .8, 1.18) : 1); if (eclaire(T.F)) N.fond = .31;                    // les parkings d’un aéroport restent éclairés, mât proche ou non
      for (i = 0; i < n; i += 2) mettre(q, i / 2, p[i], p[i + 1], 1); N.decoupe(q, n / 2);
      /* le bord s’efface dans l’herbe sur un mètre et demi */
      if (!eco) {
        for (i = 0, k = []; i < n / 2; i++) { a = E[i]; b = E[(i + 1) % (n / 2)]; m = Math.max(1 + a[0] * b[0] + a[1] * b[1], .7); k.push(p[i * 2] + (a[1] + b[1]) / m * 1.5 * sg, p[i * 2 + 1] - (a[0] + b[0]) / m * 1.5 * sg); }
        for (i = 0, j = n - 2; i < n; j = i, i += 2) { mettre(BUF, 0, p[j], p[j + 1], 1); mettre(BUF, 1, p[i], p[i + 1], 1); mettre(BUF, 2, k[i], k[i + 1], 0); mettre(BUF, 3, k[j], k[j + 1], 0); N.decoupe(BUF, 4); }
      }
      livrer();
    }

    /* ---------- lignes : axes jaunes des voies, points d’arrêt avant les pistes, entrées des postes */
    function ligne(p, genre, demi, large) { bandeNeuve(genre, demi, 1); lacet(p, large); }
    function lignesDeVoie(T, v) {
      var F = T.F, i, k, r, x0, z0, x1, z1, a, b, H, f, s, x, z, l, u, w; if (v.l > 5) ligne(v.p, 0, .15, .6);
      for (i = 0; i + 3 < v.p.length; i += 2) for (k = 0; k < F.pistes.length; k++) {
        r = F.pistes[k]; if (!r.dur) continue; x0 = v.p[i]; z0 = v.p[i + 1]; x1 = v.p[i + 2]; z1 = v.p[i + 3]; H = r.L > 1800 ? 90 : r.L > 1200 ? 75 : 45;
        a = (z0 - r.az) * r.ux - (x0 - r.ax) * r.uz; b = (z1 - r.az) * r.ux - (x1 - r.ax) * r.uz; if ((Math.abs(a) - H) * (Math.abs(b) - H) >= 0 || a * b < 0) continue;
        f = (Math.abs(a) - H) / (Math.abs(a) - Math.abs(b)); x = x0 + (x1 - x0) * f; z = z0 + (z1 - z0) * f; s = (x - r.ax) * r.ux + (z - r.az) * r.uz; if (s < -r.av[0] - 30 || s > r.L + r.av[1] + 30) continue;
        l = Math.sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0)); u = (x1 - x0) / l; w = (z1 - z0) / l; if (Math.abs(b) > Math.abs(a)) { u = -u; w = -w; }      // u, w : vers la piste
        if (surPlan(T.P, x, z, 0, 2)) continue; ligne([x + w * v.l / 2, z - u * v.l / 2, x - w * v.l / 2, z + u * v.l / 2], 1, .15, 1.3); T.arrets.push({ x: x, z: z, u: u, w: w, l: v.l, r: r, bout: s < r.L / 2 ? 0 : 1 });
      }
      livrer();
    }
    function lignesDesPostes(T, l) {
      l.forEach(function (q) { var a = q.cap * RAD, u = Math.sin(a), w = -Math.cos(a), e = q.t ? q.e || 1 : .42; ligne([q.x - u * 27 * e, q.z - w * 27 * e, q.x + u * 17 * e, q.z + w * 17 * e], 0, .12, .5); ligne([q.x + u * 15 * e - w * 2.6 * e, q.z + w * 15 * e + u * 2.6 * e, q.x + u * 15 * e + w * 2.6 * e, q.z + w * 15 * e - u * 2.6 * e], 0, .15, .5); });
      livrer();
    }

    /* ---------- mâts d’éclairage au bord des aires ; leur lumière est calculée une fois, aux sommets du sol et des avions */
    function mats(T) {
      var F = T.F, P = T.P, g = F.a.genre, h = [9, 18, 25][g], max = [5, 40, eco ? 100 : 230][g], pas = [60, 85, 95][g], l = T.mats, c = T.nappes, R = 28 + 2.9 * h;
      if (!F.lit && !g) return;
      chaque(T, function () { return P.D.aires.slice().sort(function (a, b) { return Math.abs(aire(b.p)) - Math.abs(aire(a.p)); }); }, function (s) {
        var p = s.p, n = p.length, sg = aire(p) > 0 ? 1 : -1, i, j, dx, dz, L, t = pas * .5, x, z; if (Math.abs(aire(p)) < 1500) return;
        for (i = 0, j = n - 2; i < n; j = i, i += 2) {
          dx = p[i] - p[j]; dz = p[i + 1] - p[j + 1]; L = Math.sqrt(dx * dx + dz * dz);
          for (; t < L; t += pas) {
            x = p[j] + dx * t / L + dz / L * 3.2 * sg; z = p[j + 1] + dz * t / L - dx / L * 3.2 * sg;
            if (l.length >= max || surPlan(P, x, z, 2.6, 3) || surPiste(F, x, z, 45, 120) || l.some(function (m) { return Math.abs(m.x - x) + Math.abs(m.z - z) < pas * .7; }) || rive(F, x, z) < 4) continue;
            allumer({ x: x, z: z, h: h, R: R, a: Math.atan2(dz, dx) / RAD });
          }
          t -= L;
        }
      }, T.chantier);
      function allumer(m) { l.push(m); for (var i = Math.floor((m.x - m.R) / 128), j, k; i <= Math.floor((m.x + m.R) / 128); i++) for (j = Math.floor((m.z - m.R) / 128); j <= Math.floor((m.z + m.R) / 128); j++) { k = cleCarre(i, j); if (c.has(k)) c.get(k).push(m); else c.set(k, [m]); } T.obst.push({ x: m.x, z: m.z, r: .7, h: m.h, type: 'pylone' }); }
    }
    function eclat(T, x, z) { var l = T.nappes.get(cleCarre(Math.floor(x / 128), Math.floor(z / 128))), s = 0, i, m, q; if (!l) return 0; for (i = 0; i < l.length; i++) { m = l[i]; q = 1 - ((x - m.x) * (x - m.x) + (z - m.z) * (z - m.z)) / (m.R * m.R); if (q > 0) s += q * q * .8; } return s < 1 ? s : 1; }

    /* ---------- bâtiments : murs, toits, casquettes des aérogares, pignons des hangars */
    var B0 = { p: [], n: [], f: [], b: [], ix: [], k: 0 }, reperes = [], clairs = 0;
    function sommetMur(x, y, z, nx, ny, nz, a, b, c, d, ge, gr, fa, w) { B0.p.push(x, y, z); B0.n.push(nx * 127, ny * 127, nz * 127, 0); B0.f.push(a, b, c, d); B0.b.push(ge + clairs, gr, fa, w); return B0.k++; }
    function livrerMurs(T, tout) {
      var g, m; if (!B0.k || !tout && B0.k < SOMMETS) return;
      g = new THREE.BufferGeometry(); A.attributs(g, [['position', new Float32Array(B0.p), 3], ['normal', new Int8Array(B0.n), 4, 0, 1], ['aF', new Float32Array(B0.f), 4], ['aB', new Uint8Array(B0.b), 4]]); g.setIndex(B0.ix); g.computeBoundingSphere();
      m = new THREE.Mesh(g, MAT.murs); m.receiveShadow = true; ajouterAuCorps(T, m, 0, 'batiments', 3e4, true); T.murs.push(m); reperer(T, g, 3); B0 = { p: [], n: [], f: [], b: [], ix: [], k: 0 };
    }
    /* ce que porte un point du sol : quand le relief s’affine, tout ce morceau de géométrie suit son altitude */
    function reperer(T, g, pas) { var at = pas === 4 ? g.attributes.iP : g.attributes.position; reperes.forEach(function (r) { r.at = at; r.pas = pas; T.refs.push(r); }); reperes = []; }
    function pied(F, p) { var y = 1e9, i; for (i = 0; i < p.length; i += 2) y = Math.min(y, haut(F, p[i], p[i + 1])); return y; }
    /* contour propre : sans points doublés ni presque alignés, tournant dans le sens des aiguilles */
    function propre(p) {
      var q = [], i, n, a, b, c, d; for (i = 0; i < p.length; i += 2) if (!q.length || Math.abs(p[i] - q[q.length - 2]) + Math.abs(p[i + 1] - q[q.length - 1]) > .3) q.push(p[i], p[i + 1]);
      for (i = 0; i < q.length && q.length > 8; i += 2) { n = q.length; a = q[(i + n - 2) % n]; b = q[(i + n - 1) % n]; c = q[(i + 2) % n]; d = q[(i + 3) % n]; if (Math.abs((q[i] - a) * (d - b) - (c - a) * (q[i + 1] - b)) < .25 * Math.sqrt((c - a) * (c - a) + (d - b) * (d - b))) { q.splice(i, 2); i -= 2; } }
      if (aire(q) < 0) { for (i = 0, a = []; i < q.length; i += 2) a.unshift(q[i], q[i + 1]); q = a; } return q;
    }
    function batir(T, b) {
      var F = T.F, p = propre(b.p), n = p.length / 2, S = Math.abs(aire(p)), y = pied(F, p), H = b.h, ge = b.g, gr = Math.floor(hache(Math.round(p[0] + F.X), Math.round(p[1] + F.Z)) * 255.9), k0 = B0.k, i, j, L = [], m, dx, dz, y0 = y - 1.5, y1, u, v, porte = -1, best = -1, q, ox, oz, o, cx = 0, cz = 0, faites, h2, m2, entrepot = ge === 0 && S > 1400 && H > 5 ? 1 : 0;
      if (n < 3 || S < 20) return;
      H = ge === 1 ? Math.max(H, 6.5) : ge === 2 ? Math.max(H, 5) : Math.max(H, 3); y1 = y + H; H = y1 - y0;
      for (i = 0; i < n; i++) { j = (i + 1) % n; dx = p[j * 2] - p[i * 2]; dz = p[j * 2 + 1] - p[i * 2 + 1]; m = Math.sqrt(dx * dx + dz * dz); L.push([dx / m, dz / m, m]); cx += p[i * 2] / n; cz += p[i * 2 + 1] / n; }
      /* les grandes portes du hangar : le plus long mur qui donne sur une aire, une voie ou, à défaut, la piste */
      if (ge === 2) for (i = 0; i < n; i++) { j = (i + 1) % n; ox = (p[i * 2] + p[j * 2]) / 2 + L[i][1] * 14; oz = (p[i * 2 + 1] + p[j * 2 + 1]) / 2 - L[i][0] * 14; q = F.pistes[0]; m = L[i][2] * (surPlan(T.P, ox, oz, 8, 1) ? 3 : 1) + (q && ((q.ax + q.ux * q.L / 2 - cx) * L[i][1] - (q.az + q.uz * q.L / 2 - cz) * L[i][0]) > 0 ? L[i][2] * .3 : 0); if (surPlan(T.P, ox, oz, 0, 2)) m *= .1; if (m > best) { best = m; porte = i; } }
      function mur(i, a, b, fa, w) {                       // du sommet i au suivant, entre les altitudes a et b
        var j = (i + 1) % n, l = L[i], nx = l[1], nz = -l[0], x0 = p[i * 2], z0 = p[i * 2 + 1], x1 = p[j * 2], z1 = p[j * 2 + 1], k = sommetMur(x0, a, z0, nx, 0, nz, 0, a - y0, l[2], H, ge, gr, fa, w);
        sommetMur(x1, a, z1, nx, 0, nz, l[2], a - y0, l[2], H, ge, gr, fa, w); sommetMur(x1, b, z1, nx, 0, nz, l[2], b - y0, l[2], H, ge, gr, fa, w); sommetMur(x0, b, z0, nx, 0, nz, 0, b - y0, l[2], H, ge, gr, fa, w); B0.ix.push(k, k + 2, k + 1, k, k + 3, k + 2);
      }
      for (i = 0; i < n; i++) mur(i, y0, y1, 0, ge === 2 ? i === porte ? 1 : 0 : entrepot);
      function toit(l, fa, nx, ny, nz) { var k = B0.k, i; for (i = 0; i < l.length; i++) { u = (l[i][0] - cx) * L[0][0] + (l[i][2] - cz) * L[0][1]; v = (l[i][2] - cz) * L[0][0] - (l[i][0] - cx) * L[0][1]; sommetMur(l[i][0], l[i][1], l[i][2], nx, ny, nz, u, v, L[0][2], S, ge, gr, fa, 0); } return k; }
      faites = ge === 2 && n === 4 && Math.abs(L[0][0] * L[1][0] + L[0][1] * L[1][1]) < .12;
      if (faites) {                                       // deux pans, faîtage dans la longueur
        o = L[0][2] >= L[1][2] ? 0 : 1; m = L[(o + 1) % 4][2]; h2 = Math.min(m * .11, 4.5);
        var c = [0, 1, 2, 3].map(function (i) { i = (i + o) % 4; return [p[i * 2], y1, p[i * 2 + 1]]; }), f0 = [(c[1][0] + c[2][0]) / 2, y1 + h2, (c[1][2] + c[2][2]) / 2], f1 = [(c[3][0] + c[0][0]) / 2, y1 + h2, (c[3][2] + c[0][2]) / 2], e = Math.sqrt(h2 * h2 + m * m / 4), ny = m / 2 / e, nh = h2 / e;
        i = toit([c[0], c[1], f0, f1], 1, L[o][1] * nh, ny, -L[o][0] * nh); B0.ix.push(i, i + 2, i + 1, i, i + 3, i + 2); i = toit([c[2], c[3], f1, f0], 1, -L[o][1] * nh, ny, L[o][0] * nh); B0.ix.push(i, i + 2, i + 1, i, i + 3, i + 2);
        [[c[1], c[2], f0, (o + 1) % 4], [c[3], c[0], f1, (o + 3) % 4]].forEach(function (t) { var l = L[t[3]], k = B0.k; [t[0], t[1], t[2]].forEach(function (a, i) { sommetMur(a[0], a[1], a[2], l[1], 0, -l[0], i > 1 ? l[2] / 2 : i * l[2], a[1] - y0, l[2], H, ge, gr, 0, 0); }); B0.ix.push(k, k + 2, k + 1); });
      } else {
        for (i = 0, q = []; i < n; i++) q.push(new THREE.Vector2(p[i * 2], p[i * 2 + 1]));
        i = toit(q.map(function (a) { return [a.x, y1, a.y]; }), 1, 0, 1, 0);
        THREE.ShapeUtils.triangulateShape(q, []).forEach(function (t) { var a = q[t[0]], b = q[t[1]], c = q[t[2]]; if ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y) < 0) B0.ix.push(i + t[0], i + t[1], i + t[2]); else B0.ix.push(i + t[0], i + t[2], i + t[1]); });
      }
      if (S > 1500 && !faites) for (i = 0, m = Math.min(ge === 1 ? 16 : 7, S / 800); i < m; i++) {      // ventilation, machineries d’ascenseur
        q = hache(Math.round(p[0] + F.X) + i * 7, Math.round(p[1] + F.Z)); u = hache(Math.round(p[1] + F.Z) + i * 13, Math.round(p[0] + F.X)); v = cadre({ p: p }); ox = melange(v.x0, v.x1, q); oz = melange(v.z0, v.z1, u); if (dansPoly(p, ox, oz) && auBord(p, ox, oz) > 6) coffre(ox, oz, 1.5 + 2.4 * u, 1.3 + 1.6 * q, 1.3 + 1.2 * u);
      }
      function coffre(x, z, a, b, h) {                    // un coffre de 2a × 2b, haut de h, aligné sur le premier mur
        var c = L[0][0], d = L[0][1], q = [[-a, -b], [a, -b], [a, b], [-a, b]].map(function (e) { return [x + c * e[0] - d * e[1], z + d * e[0] + c * e[1]]; }), i, j, k; k = toit(q.map(function (e) { return [e[0], y1 + h, e[1]]; }), 2, 0, 1, 0); B0.ix.push(k, k + 2, k + 1, k, k + 3, k + 2);
        for (i = 0; i < 4; i++) { j = (i + 1) % 4; dx = (q[j][0] - q[i][0]) / 2; dz = (q[j][1] - q[i][1]) / 2; m2 = Math.sqrt(dx * dx + dz * dz); k = toit([[q[i][0], y1, q[i][1]], [q[j][0], y1, q[j][1]], [q[j][0], y1 + h, q[j][1]], [q[i][0], y1 + h, q[i][1]]], 2, dz / m2, 0, -dx / m2); B0.ix.push(k, k + 2, k + 1, k, k + 3, k + 2); }
      }
      if (ge === 1 && H > 7) {                             // la casquette d’une aérogare : une dalle claire qui déborde de deux mètres
        for (i = 0, o = []; i < n; i++) { q = L[(i + n - 1) % n]; m = Math.max(1 + q[0] * L[i][0] + q[1] * L[i][1], .6); o.push([p[i * 2] + (q[1] + L[i][1]) / m * 2, p[i * 2 + 1] - (q[0] + L[i][0]) / m * 2]); }
        for (i = 0; i < n; i++) {
          j = (i + 1) % n; var a0 = [p[i * 2], p[i * 2 + 1]], a1 = [p[j * 2], p[j * 2 + 1]], q0 = o[i], q1 = o[j], ya = y1 + .25, yb = y1 - .75;
          m = toit([[a0[0], ya, a0[1]], [q0[0], ya, q0[1]], [q1[0], ya, q1[1]], [a1[0], ya, a1[1]]], 2, 0, 1, 0); B0.ix.push(m, m + 2, m + 1, m, m + 3, m + 2);
          m = toit([[q0[0], yb, q0[1]], [a0[0], yb, a0[1]], [a1[0], yb, a1[1]], [q1[0], yb, q1[1]]], 2, 0, -1, 0); B0.ix.push(m, m + 2, m + 1, m, m + 3, m + 2);
          m = toit([[q0[0], yb, q0[1]], [q1[0], yb, q1[1]], [q1[0], ya, q1[1]], [q0[0], ya, q0[1]]], 2, L[i][1], 0, -L[i][0]); B0.ix.push(m, m + 2, m + 1, m, m + 3, m + 2);
        }
      }
      reperes.push({ k0: k0, k1: B0.k, y: y, f: function () { return pied(F, p); } });
      for (i = 0, m = { p: p, h: b.h + 1.5, type: 'immeuble', aerogare: ge === 1, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 }; i < n; i++) { m.x0 = Math.min(m.x0, p[i * 2]); m.x1 = Math.max(m.x1, p[i * 2]); m.z0 = Math.min(m.z0, p[i * 2 + 1]); m.z1 = Math.max(m.z1, p[i * 2 + 1]); } m.x = cx; m.z = cz; T.obst.push(m);
      livrerMurs(T);
    }

    /* ---------- ce qui est fait de volumes simples : tour, mâts, passerelles, panneaux, boîtiers de PAPI, poteaux de rampe, balises des pistes en herbe */
    /* pose : dessine en (x, z), à l’altitude du sol ; le morceau suivra le sol si le relief s’affine */
    function pose(T, m, x, z, f, y0) { var k0 = m.k, y = haut(T.F, x, z); m.m = null; f(y); reperes.push({ k0: k0, k1: m.k, y: y, f: y0 || function () { return haut(T.F, x, z); } }); }
    function livrerMaq(T, m, nom, portee) { if (!m.k) return; if (eclaire(T.F)) for (var i = 3; i < m.c.length; i += 4) if (!m.c[i] && m.c[i - 3] + m.c[i - 2] + m.c[i - 1] > .3) m.c[i] = .13; var g = m.geometrie(A), o = new THREE.Mesh(g, MAT.statique); o.receiveShadow = true; ajouterAuCorps(T, o, 0, nom, portee, true); T.murs.push(o); reperer(T, g, 3); }
    /* un tube carré entre deux points (a, b : [x, y, z] du plancher), l large, h haut ; vitré sur ses deux côtés */
    function tube(m, a, b, l, h, col, vitre) {
      var dx = b[0] - a[0], dz = b[2] - a[2], n = Math.sqrt(dx * dx + dz * dz) || 1, rx = -dz / n * l / 2, rz = dx / n * l / 2;
      function p(q, s, y) { return [q[0] + rx * s, q[1] + y, q[2] + rz * s]; }
      [1, -1].forEach(function (s) {
        var A0 = p(a, s, 0), B0 = p(b, s, 0), C0 = p(b, s, h), D0 = p(a, s, h), e = s * 1.03, v = [p(a, e, h * .34), p(b, e, h * .34), p(b, e, h * .80), p(a, e, h * .80)];
        if (s > 0) { m.face(B0, A0, D0, C0, col); if (vitre) m.face(v[1], v[0], v[3], v[2], '#1c2a33', .5); } else { m.face(A0, B0, C0, D0, col); if (vitre) m.face(v[0], v[1], v[2], v[3], '#1c2a33', .5); }
      });
      m.face(p(a, -1, h), p(b, -1, h), p(b, 1, h), p(a, 1, h), '#d8dadb'); m.face(p(a, 1, 0), p(b, 1, 0), p(b, -1, 0), p(a, -1, 0), '#6f767c'); m.face(p(b, 1, 0), p(b, -1, 0), p(b, -1, h), p(b, 1, h), col); m.face(p(a, -1, 0), p(a, 1, 0), p(a, 1, h), p(a, -1, h), col);
    }
    /* passerelle : du mur de l’aérogare le plus proche à la porte avant gauche de l’avion */
    function passerelle(T, m, q, terminaux) {
      var a = q.cap * RAD, u = Math.sin(a), w = -Math.cos(a), e = q.e || 1, dx = q.x + u * 12.0 * e + w * 2.2 * e, dz = q.z + w * 12.0 * e - u * 2.2 * e, sx = dx + w * 15, sz = dz - u * 15, best = 62, bx, bz, d, r, L;
      terminaux.forEach(function (b) { if (sx < b.x0 - 70 || sx > b.x1 + 70 || sz < b.z0 - 70 || sz > b.z1 + 70 || dansPoly(b.p, sx, sz)) return; d = auBord(b.p, sx, sz); if (d < best) { best = d; bx = auBord.x; bz = auBord.z; } });
      if (bx === undefined) return; L = Math.sqrt((bx - dx) * (bx - dx) + (bz - dz) * (bz - dz)); if (L < 9 || L > 75) return;
      r = 6.5 / L; pose(T, m, dx, dz, function (y) {
        var P0 = [bx, y + 4.4, bz], P1 = [bx + (dx - bx) * r, y + 4.4, bz + (dz - bz) * r], P2 = [dx - (dx - bx) / L * 1.6, y + 3.3 * e - .1, dz - (dz - bz) / L * 1.6];
        tube(m, P0, P1, 3.0, 2.9, '#c3c8cb', true); m.tour(P1[0], y + 3.9, P1[2], [[0, 2.5], [3.8, 2.5], [4.2, .4]], 10, 'y', '#aab1b6'); m.tour(P1[0], y - 1, P1[2], [[0, .8], [5, .8]], 8, 'y', '#8d959b');
        tube(m, P1, [P1[0] + (P2[0] - P1[0]) * .56, P1[1] + (P2[1] - P1[1]) * .56, P1[2] + (P2[2] - P1[2]) * .56], 3.1, 3.0, '#d2d6d8', true); tube(m, [P1[0] + (P2[0] - P1[0]) * .5, P1[1] + (P2[1] - P1[1]) * .5 + .1, P1[2] + (P2[2] - P1[2]) * .5], P2, 2.7, 2.6, '#c6cbce', true);
        d = .78; m.poser(P1[0] + (P2[0] - P1[0]) * d, y, P1[2] + (P2[2] - P1[2]) * d, q.cap); m.boite(-1.5, 0, 0, .5, 3.2, .5, '#8d959b'); m.boite(1.5, 0, 0, .5, 3.2, .5, '#8d959b'); m.boite(0, .1, 0, 4.2, .9, 1.4, '#e0a92c');
        m.poser(P2[0], P2[1] - .15, P2[2], q.cap); m.boite(-.6, 0, 0, 3.4, 3.0, 3.6, '#b4babe'); m.boite(-.6, 1.1, -1.85, 2.6, 1.2, .08, '#1c2a33', .5); m.m = null;
      });
      T.obst.push({ x: (bx + dx) / 2, z: (bz + dz) / 2, r: Math.min(L * .3, 9), h: 8, type: 'immeuble' });
    }
    /* un panneau de piste : fond rouge ou jaune, les caractères sont suggérés */
    function panneau(T, m, x, z, cap, rouge) {
      pose(T, m, x, z, function (y) {
        m.poser(x, y, z, cap); m.boite(0, .3, 0, 3.4, 1.2, .3, '#1c1d1f'); var en = rouge ? '#f2f2f0' : '#17181a';
        [1, -1].forEach(function (f) { function pan(a, b, c, e, z, co) { m.face([a * f, b, z * f], [c * f, b, z * f], [c * f, e, z * f], [a * f, e, z * f], co, .45); } pan(-1.6, .4, 1.6, 1.4, .17, rouge ? '#a8221a' : '#d9ac25'); pan(-1.1, .65, -.45, 1.15, .18, en); pan(-.2, .65, .5, 1.15, .18, en); pan(.75, .65, 1.1, 1.15, .18, en); });
      });
    }
    function libre(T, x, z, m) { return !surPiste(T.F, x, z, m + 4, 30) && !surPlan(T.P, x, z, m, 3) && rive(T.F, x, z) > 6; }
    /* la tour : où disent les données ; sinon, pour un aéroport qui en a sûrement une, près de l’aérogare ou de la plus grande aire */
    function placeDeLaTour(T) {
      var D = T.P.D, F = T.F, b, c, i, k, a, r, x, z, S = 0; D.aires.forEach(function (s) { S += Math.abs(aire(s.p)) / 1e4; });
      var h = borne(16 + .6 * S, 15, 58); if (D.tour) return [D.tour[0], D.tour[1], Math.min(h, Math.max(D.tour[2], 12))];
      b = D.batiments.filter(function (b) { return b.g === 3; })[0]; if (b) { for (i = 0, x = z = 0; i < b.p.length; i += 2) { x += b.p[i] * 2 / b.p.length; z += b.p[i + 1] * 2 / b.p.length; } return [x, z, Math.max(h, b.h)]; }
      if (F.a.genre < 1 || !F.lit || !D.aires.length) return null;
      c = (D.batiments.filter(function (b) { return b.g === 1; }).sort(function (a, b) { return Math.abs(aire(b.p)) - Math.abs(aire(a.p)); })[0] || D.aires.slice().sort(function (a, b) { return Math.abs(aire(b.p)) - Math.abs(aire(a.p)); })[0]).p;
      for (r = 0; r < 400; r += 40) for (k = 0; k < c.length; k += 2) { a = hache(k, r) * 6.28; x = c[k] + Math.cos(a) * (22 + r); z = c[k + 1] + Math.sin(a) * (22 + r); if (libre(T, x, z, 14) && !surPiste(F, x, z, 160, 300)) return [x, z, h]; }
      return null;
    }
    function volumes(T) {                                  // tour, mâts, balises : un premier lot, visible de loin
      var m = new Maq();
      tache(T, function () { var t = T.tour = placeDeLaTour(T); if (!t) return; pose(T, m, t[0], t[1], function (y) { S.tourDeControle(m, t[0], y - .5, t[1], t[2], 0); m.m = null; }); T.obst.push({ x: t[0], z: t[1], r: 6.4, h: t[2] + 2, type: 'tour' }); }, T.chantier);
      chaque(T, T.mats, function (q) { pose(T, m, q.x, q.z, function (y) { m.poser(q.x, y, q.z, q.a); m.boite(0, 0, 0, .42, q.h, .42, '#a9afb4'); m.boite(0, q.h - .3, 0, 3.6, .5, .5, '#8d9398'); }); }, T.chantier);
      tache(T, function () { livrerMaq(T, m, 'tour et mâts', 2e4); }, T.chantier);
    }
    /* boîtiers du PAPI et support de la rampe, à un bout de piste */
    function socles(T, m, r, E) {
      var L = r.L, W = r.W, i, k, s, n, y, sol, mer; if (!E.plan) return;
      for (i = 0; i < 4; i++) { k = E.f(recul(L, visee), -(W / 2 + (W > 20 ? 15 : 8) + i * 9)); m.poser(k[0], k[1], k[2], r.q.cap); m.boite(0, .35, 0, 1.6, .7, 1.1, '#e8892b'); m.boite(-.6, 0, 0, .12, .4, .12, '#5b636b'); m.boite(.6, 0, 0, .12, .4, .12, '#5b636b'); m.m = null; }
      if (allume(r) && !(T.zone && rampeDeLaZone(r))) for (s = 30, n = Math.max(rampe(L), E.av && E.av < 500 ? E.av + 120 : 0); s <= n; s += 30) {
        if (s <= E.av) continue; k = E.f(-s, 0); sol = haut(T.F, k[0], k[2]); mer = rive(T.F, k[0], k[2]) < 0; y = Math.max(E.y + .3, sol + .6, mer ? 3.4 : 0); if (y - Math.max(sol, 0) > 12) break;
        if (y > sol + 1.2) m.boite(k[0], mer ? -3 : sol - .5, k[2], .5, y - (mer ? -3 : sol - .5) - .2, .5, '#c9ccd0');
        m.poser(k[0], y - .35, k[2], r.q.cap); m.boite(0, .1, 0, s === 300 || s === 150 && L > 900 ? W > 20 ? 28 : 19 : 5.0, .14, .16, '#b9bdc1'); m.m = null;
      }
    }
    function detailsDesPistes(T) {
      var F = T.F, m = new Maq();
      chaque(T, F.pistes, function (r) {
        var L = r.L, W = r.W, e, E, i, j, k, s, n; function P(s, t) { return [r.ax + r.ux * s - r.uz * t, 0, r.az + r.uz * s + r.ux * t]; }
        if (!r.dur) {                                      // cônes blancs le long de la bande, plaques couchées aux seuils
          for (s = 0, n = Math.max(6, Math.round(L / 60)); s <= n; s++) for (j = -1; j < 2; j += 2) { k = P(s * L / n, j * (W / 2 + 1)); pose(T, m, k[0], k[2], function (y) { m.tour(k[0], y - .05, k[2], [[0, .85], [.75, .40], [1.25, .05]], 6, 'y', r.q.surface === 'neige' ? '#e4571f' : '#f4f1ea'); }); }
          for (j = 0; j < 2; j++) for (i = 0; i < 4; i++) { k = P(j * L, (i - 1.5) * W / 4.2); pose(T, m, k[0], k[2], function (y) { m.poser(k[0], y, k[2], r.q.cap); m.boite(0, 0, 0, Math.min(3.4, W / 5), .14, 1.0, r.q.surface === 'neige' ? '#e4571f' : '#f4f1ea'); }); }
        }
        for (e = 0; e < 2; e++) {
          E = bout(r, e); socles(T, m, r, E);
          k = E.f(Math.min(230, L * .2), W / 2 + (r.dur ? 62 : 16)); if (T.manches.length < 6 && libre(T, k[0], k[2], 2)) T.manches.push(k[0], haut(F, k[0], k[2]), k[2], r.dur && L > 1000 ? 7 : 5.5);
          if (r.dur && r.lit) for (i = 0; i < 3; i++) { k = E.f(20 + i * (L > 2000 ? 620 : 330), -(W / 2 + 26)); if (libre(T, k[0], k[2], 2)) panneau(T, m, k[0], k[2], r.q.cap, !i); }
        }
      }, T.chantier);
      chaque(T, T.arrets, function (a) { var x = a.x + a.w * (a.l / 2 + 7), z = a.z - a.u * (a.l / 2 + 7); if (libre(T, x, z, 2)) panneau(T, m, x, z, Math.atan2(a.u, -a.w) / RAD, true); }, T.chantier);
      tache(T, function () {
      if (!T.manches.length) F.pistes.slice(0, 1).forEach(function (r) { var k = bout(r, 0).f(r.L * .3, -(r.W / 2 + 30)); T.manches.push(k[0], haut(F, k[0], k[2]), k[2], 6); });
      livrerMaq(T, m, 'details des pistes', 9000);
      var n = T.manches.length / 4, g = A.instances(manche.base, [['iP', new Float32Array(T.manches), 4, 1]], n), o; g.partage = manche.base; sphere(g, T.manches, 4, 30);
      o = new THREE.Mesh(g, manche.mat); ajouterAuCorps(T, o, 0, 'manches à air', 6000); for (var i = 0; i < n; i++) repereInstance(T, g, i, T.manches[i * 4], T.manches[i * 4 + 2], T.manches[i * 4 + 1]);
      }, T.chantier);
    }
    function repereInstance(T, g, i, x, z, y) { T.refs.push({ k0: i, k1: i + 1, pas: 4, y: y, at: g.attributes.iP, f: function () { return haut(T.F, x, z); } }); }
    /* sphère qui contient tous les points, ou toutes les instances (r : leur taille) : l’objet n’est dessiné que s’il est dans le champ */
    function sphere(g, P, pas, r) {
      var i, k, v, a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9], c, d; for (i = 0; i < P.length; i += pas) for (k = 0; k < 3; k++) { v = P[i + k]; if (v < a[k]) a[k] = v; if (v > b[k]) b[k] = v; }
      c = new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); d = c.distanceTo(new THREE.Vector3(b[0], b[1], b[2])); g.boundingSphere = new THREE.Sphere(c, d + r);
    }

    /* ---------- avions garés, tracteurs et camions autour d’eux ; les mêmes à chaque visite */
    function occuper(T) {
      var F = T.F, P = T.P, l = P.D.postes, taux = F.a.genre ? .62 : .8, pris = [], max = eco ? 45 : 110; T.gares = [];
      l.forEach(function (q) {
        var X = Math.round(q.x + F.X), Z = Math.round(q.z + F.Z), h = hache(X, Z), h2 = hache(Z, X + 7); q.e = q.t === 2 ? 1 + .75 * h2 * h2 : q.t === 1 ? h2 < .25 ? .62 + .7 * h2 : .84 + .2 * h2 : .9 + .25 * h2; q.ote = false;
        if (h < taux && pris.length < max) pris.push(q);
      }); if (!pris.length && l.length && F.a.ligne) pris.push(l[0]);
      /* un avion ne dépasse pas la place que lui laissent ses voisins, ni celle que laissent les murs ; faute de place, il s’en va */
      chaque(T, pris, function (q) {
        var d = 1e9, dem = q.t ? 17.7 : 5.3, a = q.cap * RAD, u = Math.sin(a), w = -Math.cos(a), k, c; pris.forEach(function (o) { if (o !== q && !o.ote) d = Math.min(d, (Math.sqrt((o.x - q.x) * (o.x - q.x) + (o.z - q.z) * (o.z - q.z)) - (q.t ? 4 : 1)) / 2); });
        q.e = Math.min(q.e, d / dem); if (q.t && q.e < .55 && q.e >= .36) q.e = Math.max(q.e, .45);
        for (k = 0; k < 3; k++) { c = [[u, w, 17.5], [w, -u, 17], [-w, u, 17]].every(function (v) { var r = v[2] * q.e * (q.t ? 1 : .3); return !surPlan(P, q.x + v[0] * r, q.z + v[1] * r, .5, 2); }); if (c) break; q.e *= .8; }
        q.ote = !c || q.e < (q.t ? .36 : .8) || !!surPlan(P, q.x, q.z, 0, 2) || !!surPiste(F, q.x, q.z, 20, 20); if (!q.ote) T.gares.push(q);
      }, T.chantier);
    }
    function garer(T) {
      var F = T.F, m = new Maq(), lots = { ligne: [], leger: [], engin: [], camion: [] }, terminaux;
      function lot(n, x, z, cap, e, teinte) { lots[n].push([x, haut(F, x, z) + .04, z, cap * RAD, e, teinte, (eclaire(F) ? .34 : .10) + eclat(T, x, z)]); }
      chaque(T, T.gares, function (q) {
        var X = Math.round(q.x + F.X), Z = Math.round(q.z + F.Z), h = hache(X + 3, Z), c = coul(S.DERIVES[Math.floor(hache(X, Z + 5) * S.DERIVES.length)]), a = q.cap * RAD, u = Math.sin(a), w = -Math.cos(a), e = q.e;
        lot(q.t ? 'ligne' : 'leger', q.x, q.z, q.cap, e, c); T.obst.push({ x: q.x, z: q.z, r: q.t ? 9 * e : 4, h: q.t ? 7 * e : 3, type: 'avion' }); if (!q.t || e < .55) return;
        if (h < .55) lot('engin', q.x - w * 8.5 * e + u * 6 * e, q.z + u * 8.5 * e + w * 6 * e, q.cap + 20 * h, 1, [1, 1, 1]);
        if (h > .35) lot('camion', q.x + w * 6.5 * e - u * 11 * e, q.z - u * 6.5 * e - w * 11 * e, q.cap + 80 + 25 * h, 1, coul(h > .7 ? '#e9ecee' : h > .5 ? '#3c6e8f' : '#c9a23a'));
      }, T.chantier);
      chaque(T, T.P.D.postes, function (q) { terminaux = terminaux || T.obst.filter(function (o) { return o.aerogare; }); if (q.t && terminaux.length && q.e > .55) passerelle(T, m, q, terminaux); }, T.chantier);
      tache(T, function () { livrerMaq(T, m, 'passerelles', 9000); }, T.chantier);
      chaque(T, Object.keys(lots), function (n) {
        var l = lots[n], P = new Float32Array(l.length * 4), E = new Float32Array(l.length * 4), K = new Float32Array(l.length), g, o; if (!l.length) return;
        l.forEach(function (q, i) { P.set(q.slice(0, 4), i * 4); E.set([q[4], q[5][0], q[5][1], q[5][2]], i * 4); K[i] = Math.min(q[6], 1); });
        g = A.instances(MAQ[n], [['iP', P, 4, 1], ['iE', E, 4, 1], ['iL', K, 1, 1]], l.length); g.partage = MAQ[n]; sphere(g, P, 4, 35); o = new THREE.Mesh(g, MAT.avions); o.customDepthMaterial = MAT.ombreAvions; o.receiveShadow = true;
        ajouterAuCorps(T, o, 0, n === 'ligne' || n === 'leger' ? 'avions garés' : 'engins', n === 'ligne' ? 9000 : n === 'leger' ? 5000 : 2600, true); T.avions.push(o); l.forEach(function (q, i) { repereInstance(T, g, i, q[0], q[2], q[1] - .04); });
      }, T.chantier);
    }

    /* ---------- lampes de l’aéroport : mâts, tour, feux bleus des voies */
    function feuxBleus(T, G, v) {
      var F = T.F, i, dx, dz, L, t = 12, x, z, j, b; for (i = 0; i + 3 < v.p.length; i += 2) {
        dx = v.p[i + 2] - v.p[i]; dz = v.p[i + 3] - v.p[i + 1]; L = Math.sqrt(dx * dx + dz * dz); if (!L) continue;
        for (; t < L; t += 45) for (j = -1; j < 2; j += 2) { b = j * (v.l / 2 + 1); x = v.p[i] + dx * t / L - dz / L * b; z = v.p[i + 1] + dz * t / L + dx / L * b; if (surPlan(T.P, x, z, .4, 3, v) || surPiste(F, x, z, 1, 5)) continue; G.feu(x, haut(F, x, z) + .35, z, BLEU, .26, 1); G.h.push(.35); } t -= L;
      }
    }
    function lamper(T, G) {
      var F = T.F; T.mats.forEach(function (m) { var a = m.a * RAD, y = haut(F, m.x, m.z); [-1.4, 1.4].forEach(function (d) { G.feu(m.x + Math.cos(a) * d, y + m.h + .1, m.z + Math.sin(a) * d, LAMPE, 1.2, 1); G.h.push(m.h + .1); }); });
      if (T.tour) { G.feu(T.tour[0], haut(F, T.tour[0], T.tour[1]) + T.tour[2] + 6, T.tour[1], ROUGE, .9, 1, 4); G.h.push(T.tour[2] + 6); }
      if (!G.p.length) return; var o = G.points(), h = new Float32Array(G.h); ajouterAuCorps(T, o, 6, 'lampes', 3e4); T.lampes = { at: o.geometry.attributes.position, h: h };
    }

    /* ---------- le chantier d’un aéroport complet, tâche par tâche ; puis son retour à l’état léger */
    function completer(T, P) {
      T.complet = true; T.P = P; T.corps = []; T.murs = []; T.avions = []; T.obst = []; T.refs = []; T.arrets = []; T.manches = []; T.mats = []; T.gares = []; T.nappes = new Map(); T.lampes = T.tour = null; T.releve = sonder(T);
      var D = P.D, G = new Lot(), sol = D.voies.length + D.aires.length; G.h = [];
      function f(g) { tache(T, g, T.chantier); }
      function tous(l, g) { chaque(T, l, g, T.chantier); }
      mats(T);
      if (sol) {
        f(function () { separer(T); ouvrir(T, MAT.sols, -7, 'voies et aires', 9500); });
        tous(D.voies, function (v) { voieAuSol(T, v); }); tous(D.aires, function (s) { aireAuSol(T, s); }); f(function () { livrer(true); });
      }
      f(function () { reperes = []; clairs = eclaire(T.F) ? 4 : 0; B0 = { p: [], n: [], f: [], b: [], ix: [], k: 0 }; });
      tous(D.batiments, function (b) { if (b.g < 3) batir(T, b); }); f(function () { livrerMurs(T, true); });
      volumes(T); occuper(T); garer(T);
      if (sol) { f(function () { ouvrir(T, MAT.lignes, -5.5, 'lignes', 2600); }); tous(D.voies, function (v) { lignesDeVoie(T, v); }); f(function () { lignesDesPostes(T, D.postes); livrer(true); }); }
      detailsDesPistes(T);
      if (T.F.lit) tous(D.voies, function (v) { feuxBleus(T, G, v); });
      f(function () { lamper(T, G); T.pret = true; });
    }
    function alleger(T) { T.corps.forEach(function (o) { oter(T, o); }); T.corps = []; T.murs = []; T.avions = []; T.obst = []; T.refs = []; T.lampes = T.tour = null; T.complet = T.pret = false; T.chantier++; T.P = null; T.releve = sonder(T); separer(T); }
    /* le relief s’est affiné sous l’aéroport : tout reprend son altitude */
    function recaler(T) {
      T.refs.forEach(function (r) { var y = r.f(), d = y - r.y, k, a = r.at.array; if (Math.abs(d) < .02) return; r.y = y; for (k = r.k0; k < r.k1; k++) a[k * r.pas + 1] += d; r.at.needsUpdate = true; });
      if (T.lampes) { var p = T.lampes.at.array, h = T.lampes.h, i; for (i = 0; i < h.length; i++) p[i * 3 + 1] = haut(T.F, p[i * 3], p[i * 3 + 2]) + h[i]; T.lampes.at.needsUpdate = true; }
    }
    /* altitudes relevées en une douzaine de points, et finesse du rivage aux bouts des pistes : elles changent quand une tuile plus fine arrive */
    function sonder(T) {
      var F = T.F, s = 0, l = T.P && T.P.D.batiments || [], i, k = Math.max(1, Math.floor(l.length / 6));
      F.pistes.slice(0, 4).forEach(function (r) { [0, 1].forEach(function (e) { var p = bout(r, e).f(-420, 160); s += haut(F, p[0], p[2]) + (flou(F, p[0], p[2]) ? 5e4 : 0); }); }); for (i = 0; i < l.length; i += k) s += haut(F, l[i].p[0], l[i].p[1]);
      return s;
    }

    /* ---------- le registre : qui est là, léger ou complet ; deux fois par seconde */
    function recenser() {
      var c = A.cam, X = c.x + O.x, Z = c.z + O.z, vus = {}, l = [], voulus = {}, garde = {}, id, T, n, poids = 0;
      M.pistes.forEach(function (q) {
        var id = q.terrain || q.aero, F, dx, dz; if (vus[id]) return; vus[id] = 1; F = fiche(id, q); T = terrains[id]; dx = X - F.X; dz = Z - F.Z;
        F.d = Math.max(0, Math.sqrt(dx * dx + dz * dz) - F.rayon); F.h = c.y - F.pistes[0].q.a.y; F.elue = !!choix && F.pistes.some(choisie); F.note = F.elue ? 1e9 : F.taille / Math.max(F.d, 1500) * (T ? 1.25 : 1);
        if (F.d < (T ? PORTEE + 3000 : PORTEE) && (F.elue || F.note > .012)) l.push(F);
      });
      proches = []; for (id in vus) if (fiches[id].d < 14000) fiches[id].pistes.forEach(function (r) { proches.push(r); });
      l.sort(function (a, b) { return b.note - a.note; }); n = 0;
      l.forEach(function (F) { if (F.a.zone && A.eveil) voulus[F.id] = 1; else if (n < LEGERS || F.d < 4000) { n++; voulus[F.id] = 1; } });
      for (id in terrains) if (!voulus[id] || terrains[id].zone !== (terrains[id].F.a.zone && A.eveil)) retirer(terrains[id]);
      l.forEach(function (F) { if (voulus[F.id]) { T = terrains[F.id]; F.d3 = Math.sqrt(F.d * F.d + F.h * F.h); if (T) T.d = F.d3; } });
      (B && B.pres ? B.pres(X, Z, CADASTRE, 60) : []).forEach(function (q) { if (!q.a.zone) { garde[q.a.id] = 1; plan(q.a); } });
      /* complets : la piste choisie d’abord, puis les plus proches, tant que l’ensemble reste léger */
      l = l.filter(function (F) { T = terrains[F.id]; return voulus[F.id] && !(F.a.zone && A.eveil) && F.d3 < (T && T.complet ? PROCHE + 3000 : PROCHE) && F.h < (T && T.complet ? HAUTEUR + 600 : HAUTEUR); }).sort(function (a, b) { return b.elue - a.elue || a.d3 - b.d3; }); n = 0;
      l.forEach(function (F) {
        T = terrains[F.id]; garde[F.id] = 1; var P = plan(F.a); if (!P.etat) return;
        if (n < COMPLETS && (!n || poids + P.poids < POIDS)) { n++; poids += P.poids; F.plein = 1; } else F.plein = 0;
      });
      for (id in terrains) if (terrains[id].complet && !(l.indexOf(terrains[id].F) >= 0 && terrains[id].F.plein)) alleger(terrains[id]);
      l.forEach(function (F) { if (F.plein && plans[F.id] && plans[F.id].etat) { if (!terrains[F.id]) terrains[F.id] = nouveau(F); T = terrains[F.id]; T.d = F.d3; if (!T.complet) completer(T, plans[F.id]); } });
      l = null; for (id in voulus) if (!terrains[id]) { T = nouveau(fiches[id]); T.d = fiches[id].d3; }
      for (id in plans) if (plans[id].perdu && maintenant() > plans[id].perdu) redemander(plans[id]);
      cadastre = []; for (id in plans) if (!garde[id]) { plans[id].mort = true; delete plans[id]; } else if (plans[id].etat) cadastre.push(plans[id]);
      for (id in terrains) suivre(terrains[id]); enceinte(X, Z);
      n = 0; for (id in fiches) n++; if (n > 500) for (id in fiches) if (!vus[id] && !terrains[id] && !plans[id]) delete fiches[id];
      vuX = X; vuZ = Z;
    }
    function suivre(T) {
      var s, i, o, x, z, j; if (T.d < 20000) { s = sonder(T); if (Math.abs(s - T.releve) > .05) { T.releve = s; tache(T, function () { recaler(T); }); balisage(T); if (!T.zone) bandes(T); } }
      if (!T.complet) return; j = A.sujet || A.cam; x = j.x + O.x - T.F.X; z = j.z + O.z - T.F.Z; s = Math.sqrt(x * x + z * z) < T.P.rayon + 250 && T.F.h < 700;
      for (i = 0; i < T.corps.length; i++) { o = T.corps[i]; o.visible = T.d < o.portee; if (o.porte) o.castShadow = s; }
    }
    /* construit, la montre en main */
    function derouler(ms) {
      var t = maintenant(), q, encore; while (file.length) {
        q = file[0]; encore = false; if (!q.T.mort && (q.k === undefined || q.k === q.T.chantier)) try { encore = q.f() === true; } catch (e) { if (root.console) root.console.warn('aéroport ' + q.T.F.id + ' : une pièce manque', e); }
        if (!encore) file.shift(); if (maintenant() - t > ms) break;
      }
    }

    /* ================================================================== ce que le décor appelle */
    var images = 0, mort = false, res = { type: '', haut: 0 };
    api.maj = function (dt, camera, premier) {
      var v = A.vent, f = Math.sqrt(v.x * v.x + v.z * v.z), mo = lisse(.02, .45, A.met.pluie || 0), p = A.sujet || A.cam, t = maintenant();
      if (f > .05) manche.uV.value.set(v.x / f, v.z / f, f);
      uBalise.value = lisse(6000, 1500, A.met.visibilite) + lisse(.6, 1, A.met.pluie || 0) * .5; uRoues.value.set(p.x, p.y - roues, p.z);
      /* la piste met une demi-minute à se mouiller, quelques minutes à sécher */
      uMouille.value = premier || A.rapide ? mo : uMouille.value + borne(mo - uMouille.value, -dt / 180, dt / 30);
      if (premier || t > prochain || A.presse === 200) { prochain = t + 450; recenser(); }      // tout de suite après un saut
      if (file.length) derouler(premier || A.rapide ? 250 : A.presse ? 12 : TRANCHE);
      if (amorces && ++images > 3) { A.groupe.remove(amorces); gA.dispose(); amorces = null; }
    };
    /* l’origine du repère a bougé : chaque aéroport reprend sa place */
    api.deplacer = function () { for (var id in terrains) placer(terrains[id]); calerEnceinte(); };
    /* premier obstacle touché par une sphère : bâtiment, tour, mât, avion garé */
    api.obstacle = function (x, y, z, r) {
      var id, T, X, Z, i, o, dx, dz, h; for (id in terrains) {
        T = terrains[id]; if (!T.complet || y - r > T.F.haut + 160) continue; X = x + O.x - T.F.X; Z = z + O.z - T.F.Z; if (Math.abs(X) > T.P.rayon + 60 || Math.abs(Z) > T.P.rayon + 60) continue;
        for (i = 0; i < T.obst.length; i++) {
          o = T.obst[i]; if (o.p) { if (X < o.x0 - r || X > o.x1 + r || Z < o.z0 - r || Z > o.z1 + r || !dansPoly(o.p, X, Z) && auBord(o.p, X, Z) > r) continue; }
          else { dx = X - o.x; dz = Z - o.z; if (dx * dx + dz * dz > (o.r + r) * (o.r + r)) continue; }
          h = haut(T.F, o.x, o.z) + o.h; if (y - r < h) { res.type = o.type; res.haut = h; return res; }
        }
      }
      return null;
    };
    api.ombres = function (x, z, R, f) {
      var id, T, gx, gz; function donne(o) { if (o.visible) f(o.geometry, T.avions.indexOf(o) >= 0, gx, gz); }
      for (id in terrains) { T = terrains[id]; if (!T.complet) continue; gx = T.F.X - O.x; gz = T.F.Z - O.z; if (Math.abs(x - gx) < R + T.P.rayon && Math.abs(z - gz) < R + T.P.rayon) { T.murs.forEach(donne); T.avions.forEach(donne); } }
    };
    /* rideau baissé : tout ce qui doit être là l’est, dix secondes au plus */
    api.attendre = function () {
      var fin = maintenant() + 10000, calme = 0;
      return new Promise(function (ok) {
        (function suite() {
          var id, manque = false; if (mort) { ok(); return; }
          recenser(); derouler(12); for (id in plans) if (!plans[id].etat) manque = true;
          calme = file.length || manque ? 0 : calme + 1; if (calme > 1 || maintenant() > fin) ok(); else setTimeout(suite, manque && !file.length ? 30 : 0);
        })();
      });
    };
    api.octets = function () { var n = 0; A.groupe.traverse(function (o) { var g = o.geometry, k; if (!g || !o.parent || o.parent.name.indexOf('aeroport') || g.partage) return; for (k in g.attributes) n += g.attributes[k].array.byteLength; if (g.index) n += g.index.array.byteLength; }); return n; };
    api.terrains = terrains;
    api.detruire = function () { mort = true; file.length = 0; image.dispose(); if (MASQUE.uAero.value === image) { MASQUE.uAero.value = null; MASQUE.uAeroR.value.w = 0; } Object.keys(terrains).forEach(function (id) { retirer(terrains[id]); }); if (amorces) { A.groupe.remove(amorces); gA.dispose(); } plans = {}; fiches = {}; };

    /* l’avion du joueur : le PAPI de chaque bout se pose à son point visé et se lit d’après ses roues */
    d.avion = function (a) { var v = a && a.vise || 300; roues = a && a.roues || 0; if (v === visee) return; visee = v; Object.keys(terrains).forEach(function (id) { retirer(terrains[id]); }); prochain = 0; };
    d.tours = function () {
      var l = A.eveil ? [{ x: 826, z: -187, h: 42 }, { x: -19266, z: 13166, h: 26 }] : [], id, T;
      for (id in terrains) { T = terrains[id]; if (T.tour) l.push({ x: T.tour[0] + T.F.X - O.x, z: T.tour[1] + T.F.Z - O.z, h: T.tour[2] }); } return l;
    };
    /* la piste d’arrivée choisie : ('id/nom'), (fiche ou id, nom ou 0 | 1), (null) */
    d.arrivee = function (q, s) {
      var c = typeof q === 'string' ? q.split('/') : q ? [q.id] : [], id = c[0], n = null, avant = choix, p; if (c.length > 1) s = c[1];
      if (id) { p = B && B.piste(id) || M.pistes.filter(function (r) { return r.id === id; })[0]; if (p) n = { id: id, s: typeof s === 'number' ? s : Math.max(0, p.noms.indexOf(s)) }; }
      if (n === avant || n && avant && n.id === avant.id && n.s === avant.s) return; choix = n; prochain = 0;
      Object.keys(terrains).forEach(function (id) { var T = terrains[id]; if (T.F.pistes.some(function (r) { return n && r.id === n.id || avant && r.id === avant.id; })) { if (!T.zone) bandes(T); balisage(T); } });
    };
    return api;
  }

  GG.sim.decorAeroports = { creer: creer, masque: MASQUE, numero: numero, pente: pente, recul: recul, marques: marques, rampe: rampe, Decoupe: Decoupe, ruban: ruban };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.decorAeroports;
})(typeof self !== 'undefined' ? self : globalThis);
