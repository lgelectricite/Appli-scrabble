/*
 * GGgames — jeux 3D : les villes et les villages d’Europe, en volume autour de l’avion, et leurs lumières la nuit.
 * Contrat : docs/EUROPE.md, § 5.4. Aucune donnée à lui : tout est tiré de la part de sol bâti (monde.densiteVille), des villes de la
 * base, de la couleur de la photo et des coordonnées ABSOLUES. Même ville à chaque visite, rien ne bouge quand l’origine glisse.
 *
 *   GG.sim.decorQuartiers.rues            le plan des rues, le même en JS et dans les nuanceurs : le sol les dessine, les maisons les bordent
 *   GG.sim.decorQuartiers.toits(M, X, Z)  les teintes des toits de ce pays, pour qui les peint au sol plus loin que nos maisons
 *   GG.sim.decorQuartiers.creer(A, d) → q pièce du décor (A : l’Atelier de decor.js) :
 *     q.maj(dt, camera, tout)             construit au plus 900 maisons par image, règle les distances, compte ce qui se voit
 *     q.deplacer(dx, dz)                  l’origine du repère vient d’avancer
 *     q.carres, q.parcourir, q.densite    comme les bâtiments de la zone (ombres, arbres), zone comprise quand elle est éveillée
 *     q.pret(xa, za, xb, zb)              vrai quand les maisons de ce rectangle sont posées (ou qu’il n’y en aura pas)
 *     q.rue(x, z)                         mètres jusqu’au bord de la rue la plus proche, négatif quand on est dessus
 *     q.obstacle(x, y, z, r), q.octets(), q.total, q.detruire()
 *
 * Trois étages de détail : les maisons une à une (quartiers de 2 048 m, jusqu’à 3 à 5 km) ; au loin, un seul volume par îlot serré, avec sa
 * cour, et les grands bâtiments (pavés de 4 096 m, jusqu’à 14 km) ; la nuit, les réverbères (jusqu’à 24 km). Les géométries sont réemployées.
 * Rien ne pousse dans un fleuve, même trop étroit pour la carte de l’eau (« Rive ») : les avenues et les routes le passent sur un pont.
 *
 *   X, Z majuscules : mètres absolus ; x, z minuscules : locaux, absolus − monde.origine.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  /* ================================================================== 1. hasard ancré au sol : entiers de 32 bits, les mêmes dans le nuanceur */
  function mele(x, y) {
    var h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }
  function part(h, k) { return ((h >>> (k * 8)) & 255) / 255; }                             // quatre tirages 0..1 par hachage

  /* ================================================================== 2. le plan des rues
     Un quadrillage de 512 m plissé en douceur (grandes ondes de 4 km, petites de 512 m), découpé en quartiers de 2 048 m qui ont
     chacun leur orientation. Entre deux quartiers, une route qui continue au-delà ; tous les 512 m, une avenue qui traverse le
     quartier ; entre les avenues, 5 à 8 rangs de 3 à 5 îlots, séparés par des rues et des ruelles. Les rangs d’un bloc vont du plus
     étroit au plus profond (ou l’inverse), les îlots d’un rang aussi : v ↦ v (1 + k (1 − v)), v de 0 à 1 en travers du bloc. */
  var BLOC = 512, COTE = 2048, PLI_A = 420, PLI_B = 38, DEMI = [3, 3.5, 6, 6.5];             // demi-largeurs : ruelle, rue, avenue, route
  var P = { x: 0, z: 0 };
  function bruit(a, i, j, u, v) {
    var h0 = mele(i, j), h1 = mele(i + 1, j), h2 = mele(i, j + 1), h3 = mele(i + 1, j + 1), k0, k1, k2, k3;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); k0 = (1 - u) * (1 - v); k1 = u * (1 - v); k2 = (1 - u) * v; k3 = u * v;
    P.x += a * (((h0 & 65535) * k0 + (h1 & 65535) * k1 + (h2 & 65535) * k2 + (h3 & 65535) * k3) / 32767.5 - 1);
    P.z += a * (((h0 >>> 16) * k0 + (h1 >>> 16) * k1 + (h2 >>> 16) * k2 + (h3 >>> 16) * k3) / 32767.5 - 1);
  }
  /* du sol au plan : le point plissé, dans P */
  function plier(X, Z) {
    var i = Math.floor(X / BLOC), j = Math.floor(Z / BLOC), u = X / BLOC - i, v = Z / BLOC - j;
    P.x = X; P.z = Z;
    bruit(PLI_A, (i >> 3) + 5000, (j >> 3) + 5000, ((i & 7) + u) / 8, ((j & 7) + v) / 8);
    bruit(PLI_B, i, j, u, v);
    return P;
  }
  /* du plan au sol, dans P : le pli est doux, quelques pas suffisent (moins de 3 cm) ; (x, z) : un point de départ, s’il est connu */
  function deplier(qx, qz, x, z) {
    var k, a, b, e;
    if (x === undefined) { x = qx; z = qz; }
    for (k = 0; k < 14; k++) { plier(x, z); a = qx - P.x + x; b = qz - P.z + z; e = Math.abs(a - x) + Math.abs(b - z); x = a; z = b; if (e < .03) break; }
    P.x = x; P.z = z;
    return P;
  }
  /* orientation d’un quartier, dans T : une rotation de 0 à 90° tirée d’une fraction (ni sinus ni cosinus : les cartes graphiques les arrondissent chacune à leur façon) */
  var T = { ca: 1, sa: 0 };
  function tourner(h) { var t = (h & 255) / 256, u = 1 + t * t; T.ca = (1 - t * t) / u; T.sa = 2 * t / u; return T; }
  function hachQuartier(i, j) { return mele(i + 9000, j + 9000); }
  function hachBloc(i, j, a, b) { return mele(i * 8 + a + 20004, j * 8 + b + 20004); }        // a, b : −3 à 2, place du bloc dans son quartier
  function hachRang(b, r) { return mele(b & 65535, r + 7); }
  function hachIlot(c, k) { return mele(c & 65535, k + 3); }
  function rangs(b) { return 5 + ((b >>> 1) & 3); }
  function ilots(c) { return 3 + c % 3; }
  function serrer(h) { return (h & 31) / 51.6667 - .3; }                                     // k, de −0,3 à 0,3 : tiré de h = b >>> 3 pour les rangs, c >>> 8 pour les îlots
  function limite(i, n, k) { var c = i / n, a = 1 + k; return BLOC * 2 * c / (a + Math.sqrt(a * a - 4 * k * c)); }      // où passe la rue entre les rangs i − 1 et i, en mètres

  /* la rue la plus proche d’un point absolu, parmi celles de rang ≥ mini :
     { d : mètres jusqu’à son axe, demi : sa demi-largeur, rang : 0 ruelle, 1 rue, 2 avenue, 3 route, ilot : 0..1 } */
  function lireRue(X, Z, s, mini) {
    var q = plier(X, Z), g = q.x / BLOC, h = q.z / BLOC, i = Math.floor(g), j = Math.floor(h), ex = ((i & 3) + g - i - 2) * BLOC, ez = ((j & 3) + h - j - 2) * BLOC, b, c, r, k, l, n, m, e, a, ca, sa, x, z, u, v;
    s = s || {}; mini = mini || 0; s.d = COTE / 2 - Math.max(Math.abs(ex), Math.abs(ez)); s.rang = 3; s.ilot = 0;
    if (mini < 3) {
      a = tourner(hachQuartier(i >> 2, j >> 2)); ca = a.ca; sa = a.sa; x = ex * ca + ez * sa; z = ez * ca - ex * sa; m = Math.floor(x / BLOC); n = Math.floor(z / BLOC);
      b = hachBloc(i >> 2, j >> 2, m, n); x -= m * BLOC; z -= n * BLOC;
      e = Math.min(x, BLOC - x, z, BLOC - z); if (e - DEMI[2] < s.d - DEMI[s.rang]) { s.d = e; s.rang = 2; }
      if (mini < 2) {
        if (b & 1) { k = x; x = z; z = k; }
        n = rangs(b); k = serrer(b >>> 3); u = z / BLOC; v = u * (1 + k * (1 - u)) * n; r = Math.min(n - 1, Math.floor(v)); v -= r; l = BLOC / n / (1 + k * (1 - 2 * u));
        e = Math.min(r > 0 ? v : 1e4, r < n - 1 ? 1 - v : 1e4) * l; if (e - DEMI[1] < s.d - DEMI[s.rang]) { s.d = e; s.rang = 1; }
        c = hachRang(b, r); n = ilots(c); k = serrer(c >>> 8); u = x / BLOC; v = u * (1 + k * (1 - u)) * n; l = BLOC / n / (1 + k * (1 - 2 * u)); k = Math.min(n - 1, Math.floor(v)); v -= k;
        if (mini < 1) { e = Math.min(k > 0 ? v : 1e4, k < n - 1 ? 1 - v : 1e4) * l; if (e - DEMI[0] < s.d - DEMI[s.rang]) { s.d = e; s.rang = 0; } }
        s.ilot = hachIlot(c, k) / 4294967296;
      }
    }
    s.demi = DEMI[s.rang];
    return s;
  }

  var RUES_GL = [
    'uniform ivec2 uRues;',                                                        // origine locale, en blocs de 512 m
    'uint qMele(ivec2 c) { uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; return h ^ (h >> 16); }',
    'vec2 qNoeud(ivec2 c) { uint h = qMele(c); return vec2(float(h & 65535u), float(h >> 16)) / 32767.5 - 1.; }',
    'vec2 qPli(ivec2 c, vec2 f) { f = f * f * (3. - 2. * f); return mix(mix(qNoeud(c), qNoeud(c + ivec2(1, 0)), f.x), mix(qNoeud(c + ivec2(0, 1)), qNoeud(c + ivec2(1, 1)), f.x), f.y); }',
    /* p : position locale (m), mini : rang le plus petit à regarder → x : mètres jusqu’à l’axe de la rue la plus proche ; y : sa demi-largeur ;
       z : son rang (0 ruelle, 1 rue, 2 avenue, 3 route) ; w : hasard de l’îlot (0 si mini > 1). Avec mini = 2 : la moitié des calculs. */
    'vec4 qRues(vec2 p, float mini) {',
    '  vec2 g = p / 512., k = floor(g), f = g - k; ivec2 c = ivec2(k) + uRues;',
    '  g = (p + ' + PLI_A.toFixed(1) + ' * qPli((c >> 3) + 5000, (vec2(c & 7) + f) * .125) + ' + PLI_B.toFixed(1) + ' * qPli(c, f)) / 512.; k = floor(g); f = g - k; c = ivec2(k) + uRues;',
    '  ivec2 d = c >> 2; vec2 e = (vec2(c & 3) + f - 2.) * 512.; vec4 r = vec4(1024. - max(abs(e.x), abs(e.y)), ' + DEMI[3].toFixed(1) + ', 3., 0.);',
    '  if (mini > 2.5) return r;',
    '  float a = float(qMele(d + 9000) & 255u) / 256., ca = (1. - a * a) / (1. + a * a), sa = 2. * a / (1. + a * a);',
    '  vec2 t = vec2(e.x * ca + e.y * sa, e.y * ca - e.x * sa), m = floor(t / 512.); t -= m * 512.;',
    '  vec2 v = min(t, 512. - t); float s = min(v.x, v.y);',
    '  if (s - ' + DEMI[2].toFixed(1) + ' < r.x - r.y) r.xyz = vec3(s, ' + DEMI[2].toFixed(1) + ', 2.);',
    '  if (mini > 1.5) return r;',
    '  uint b = qMele(d * 8 + ivec2(m) + 20004); if ((b & 1u) == 1u) t = t.yx;',
    '  float n = 5. + float((b >> 1) & 3u), q = float((b >> 3) & 31u) / 51.6667 - .3, u = t.y / 512., w = u * (1. + q * (1. - u)) * n, i = min(n - 1., floor(w)); w -= i;',
    '  s = min(i > 0. ? w : 1e4, i < n - 1. ? 1. - w : 1e4) * 512. / n / (1. + q * (1. - 2. * u));',
    '  if (s - ' + DEMI[1].toFixed(1) + ' < r.x - r.y) r.xyz = vec3(s, ' + DEMI[1].toFixed(1) + ', 1.);',
    '  b = qMele(ivec2(int(b & 65535u), int(i) + 7)); n = 3. + float(b % 3u); q = float((b >> 8) & 31u) / 51.6667 - .3; u = t.x / 512.; w = u * (1. + q * (1. - u)) * n; i = min(n - 1., floor(w)); w -= i;',
    '  s = min(i > 0. ? w : 1e4, i < n - 1. ? 1. - w : 1e4) * 512. / n / (1. + q * (1. - 2. * u));',
    '  if (mini < .5 && s - ' + DEMI[0].toFixed(1) + ' < r.x - r.y) r.xyz = vec3(s, ' + DEMI[0].toFixed(1) + ', 0.);',
    '  r.w = float(qMele(ivec2(int(b & 65535u), int(i) + 3)) >> 8) / 16777216.; return r; }',
    'vec4 qRues(vec2 p) { return qRues(p, 0.); }'
  ].join('\n');
  var RUES = {
    glsl: RUES_GL, uniformes: { uRues: { value: { x: 0, y: 0 } }, uPortee: { value: 3000 } }, lire: lireRue, plier: plier, deplier: deplier,
    caler: function (o) { RUES.uniformes.uRues.value.x = Math.round((o ? o.x : 0) / BLOC); RUES.uniformes.uRues.value.y = Math.round((o ? o.z : 0) / BLOC); }
  };

  /* un quartier parcouru îlot par îlot : à chaque appel, le polygone de l’îlot suivant (bord des rues ôté), dans le repère du quartier */
  var LIM = COTE / 2 - DEMI[3];
  function parcours(I, J, p) {                                                               // p : un parcours fini, à réemployer
    var h = hachQuartier(I, J), a = tourner(h);
    p = p || { nr: 1, ni: 1, kr: 0, ki: 0, hb: 0, hr: 0, hi: 0, N: 0, x: new Float64Array(16), z: new Float64Array(16), rang: new Uint8Array(16), entier: true, x0: 0, z0: 0, x1: 0, z1: 0, bx: 0, bz: 0, dx: 0, dz: 0 };
    p.I = I; p.J = J; p.cx = (I + .5) * COTE; p.cz = (J + .5) * COTE; p.h = h; p.ca = a.ca; p.sa = a.sa; p.m = -4; p.n = -3; p.r = p.k = 0; p.nr = p.ni = 1; p.dx = p.dz = 0;
    return p;
  }
  var cx = new Float64Array(16), cz = new Float64Array(16), cr = new Uint8Array(16);
  function versQuartier(p, x, z, k) {                                                        // du repère du bloc à celui du quartier
    var t; if (p.hb & 1) { t = x; x = z; z = t; } x += p.m * BLOC; z += p.n * BLOC;
    p.x[k] = x * p.ca - z * p.sa; p.z[k] = x * p.sa + z * p.ca;
  }
  function couper(p, u, s) {                                                                 // garde s · u ≤ LIM (u : les x ou les z du polygone)
    var i, j, n = 0, a, b, t, N = p.N;
    for (i = 0; i < N; i++) {
      j = (i + 1) % N; a = s * u[i] - LIM; b = s * u[j] - LIM;
      if (a <= 0) { cx[n] = p.x[i]; cz[n] = p.z[i]; cr[n++] = p.rang[i]; }
      if ((a <= 0) !== (b <= 0)) { t = a / (a - b); cx[n] = p.x[i] + (p.x[j] - p.x[i]) * t; cz[n] = p.z[i] + (p.z[j] - p.z[i]) * t; cr[n++] = a <= 0 ? 3 : p.rang[i]; }
    }
    for (i = 0; i < n; i++) { p.x[i] = cx[i]; p.z[i] = cz[i]; p.rang[i] = cr[i]; }
    p.N = n;
  }
  function ilotSuivant(p) {
    var l, i, dehors, d;
    for (;;) {
      if (++p.k >= p.ni) {
        p.k = 0;
        if (++p.r >= p.nr) {
          p.r = 0;
          if (++p.m > 2) { p.m = -3; if (++p.n > 2) return false; }
          p.hb = hachBloc(p.I, p.J, p.m, p.n); p.nr = rangs(p.hb); p.kr = serrer(p.hb >>> 3);
          versQuartier(p, 256, 256, 0); p.bx = p.x[0]; p.bz = p.z[0]; d = LIM + 256 * (p.ca + p.sa);
          if (Math.abs(p.bx) >= d || Math.abs(p.bz) >= d) { p.nr = p.ni = 1; continue; }
        }
        p.hr = hachRang(p.hb, p.r); p.ni = ilots(p.hr); p.ki = serrer(p.hr >>> 8);
      }
      p.hi = hachIlot(p.hr, p.k);
      p.x0 = limite(p.k, p.ni, p.ki) + (p.k ? DEMI[0] : DEMI[2]); p.x1 = limite(p.k + 1, p.ni, p.ki) - (p.k < p.ni - 1 ? DEMI[0] : DEMI[2]);
      p.z0 = limite(p.r, p.nr, p.kr) + (p.r ? DEMI[1] : DEMI[2]); p.z1 = limite(p.r + 1, p.nr, p.kr) - (p.r < p.nr - 1 ? DEMI[1] : DEMI[2]);
      versQuartier(p, p.x0, p.z0, 0); versQuartier(p, p.x1, p.z0, 1); versQuartier(p, p.x1, p.z1, 2); versQuartier(p, p.x0, p.z1, 3);
      p.rang[0] = p.r ? 1 : 2; p.rang[1] = p.k < p.ni - 1 ? 0 : 2; p.rang[2] = p.r < p.nr - 1 ? 1 : 2; p.rang[3] = p.k ? 0 : 2; p.N = 4;
      for (dehors = 0, i = 0; i < 4; i++) if (Math.abs(p.x[i]) > LIM || Math.abs(p.z[i]) > LIM) dehors++;
      p.entier = !dehors;
      if (dehors) {
        couper(p, p.x, 1); if (p.N > 2) couper(p, p.x, -1); if (p.N > 2) couper(p, p.z, 1); if (p.N > 2) couper(p, p.z, -1);
        if (p.N < 3) continue;
      }
      for (d = 0, i = 0; i < p.N; i++) { l = (i + 1) % p.N; d += p.x[i] * p.z[l] - p.x[l] * p.z[i]; }
      p.aire = Math.abs(d) / 2; p.sens = d > 0 ? 1 : -1;
      if (p.aire > 260) return true;
    }
  }

  /* ================================================================== 3. les pays : murs, toits, pentes, hauteurs, clochers */
  /* couleurs des murs (sRVB), les mêmes dans le nuanceur : 0-15 enduits et pierres, 16-19 briques, 20-21 colombages, 22-28 bois (28 : chalet, bas maçonné),
     29-30 tôles, 31 verre */
  var MURS = ['f0eee6', 'e9e1d0', 'e8d8ba', 'dbb378', 'dba685', 'c5805f', 'ebd392', 'e3c0b0', 'c3cfb5', 'bccad6', 'd3c5a8', 'cfc3ab', '9e9994', '8a8883', 'b6b3ae', 'd3c5ac',
    '94503e', '774d3d', 'b49b74', '633f35', 'e8e2d4', 'd9bf8f', 'a47c50', '6c4a34', '51443a', '7d2c23', 'd5b06c', 'e4e4dc', '96683f', 'b2b8bd', '6d7884', '5c7180'];
  /* pente des toits (hauteur gagnée par mètre de demi-largeur) et hauteur la plus grande, par classe ; 6 : dôme, 7 : flèche */
  var PENTES = [.22, .34, .48, .68, .92, 1.25, 1, 7.5], COMBLE = [2.6, 4.4, 5.4, 5.2, 8, 10.5, 9, 58];
  var TOITS = {
    canal: ['b0714b', 'a26443', 'bb8159', '965a3e', 'c2936e'], plate: ['86513e', '77493a', '905e49', '69453a', '976a51'], rouge: ['a8523a', '994734', 'b56248', '884032', 'ab5a40'],
    ardoise: ['4c5259', '575d63', '434950', '62676c', '4f5156'], zinc: ['8b9298', '969ca1', '7e868d', 'a0a4a7', '888b8f'], beton: ['a5a199', '96928b', 'b4afa5', '8c8a86', '9d968d'],
    noir: ['414144', '4c4846', '56514d', '3b3d41', '5e5a56'], tole: ['8a8f92', '6f7c74', '8a4c42', '7d858a', '607184'], blanc: ['e4e0d7', 'dad5cb', 'ebe8e0', 'd6cfc2', 'dfdad0'], sable: ['c0b093', 'b3a384', 'cbbca0', 'a79878', 'bdac91']
  };
  /* par région : m murs des maisons, v des immeubles ; t toits des maisons, u des immeubles ; p et q leurs pentes ; plat, croupe : parts de toits plats et à quatre pans ;
     tour : part de grands ensembles en banlieue ; rang : part de maisons en rangée ; et : hauteur des cœurs de ville ; co : leur étendue ;
     vif : pays clair, où une photo claire ne trahit ni carrière ni zone d’activité ; cl : clocher (0 flèche, 1 campanile, 2 bulbe, 3 tour carrée, 4 dôme bleu, 5 minaret) */
  var R = {
    provence: { m: [3, 2, 4, 6, 15, 5, 1], v: [3, 4, 6, 2, 15, 7], t: ['canal'], u: ['canal'], p: 1, q: 1, plat: .10, croupe: .35, tour: .10, rang: .15, et: 1, co: 1, cl: 1 },
    aquitaine: { m: [10, 15, 1, 2, 0], v: [10, 11, 15, 1], t: ['canal'], u: ['canal', 'plate'], p: 1, q: 1, plat: .08, croupe: .3, tour: .08, rang: .2, et: .85, co: 1, cl: 0 },
    toulouse: { m: [16, 15, 4, 2, 1], v: [16, 4, 15, 5], t: ['canal'], u: ['canal'], p: 1, q: 1, plat: .08, croupe: .3, tour: .12, rang: .2, et: .9, co: 1, cl: 3 },
    lyon: { m: [15, 2, 1, 10, 3], v: [15, 3, 4, 10, 2], t: ['canal', 'plate'], u: ['canal', 'plate'], p: 2, q: 1, plat: .1, croupe: .35, tour: .14, rang: .15, et: 1, co: 1, cl: 0 },
    paris: { m: [15, 1, 10, 2], v: [11, 10, 11, 1, 11], t: ['plate', 'plate', 'ardoise'], u: ['zinc', 'zinc', 'zinc', 'ardoise'], p: 4, q: 3, plat: .08, croupe: .25, tour: .18, rang: .2, et: 1, co: 1.05, cl: 0 },
    centre: { m: [15, 1, 2, 10, 0], v: [15, 10, 1, 11], t: ['plate', 'ardoise', 'plate'], u: ['ardoise', 'plate'], p: 4, q: 4, plat: .08, croupe: .25, tour: .13, rang: .2, et: .9, co: 1, cl: 0 },
    est: { m: [15, 1, 10, 2, 0], v: [10, 15, 1, 2], t: ['plate', 'rouge', 'plate'], u: ['plate', 'plate', 'ardoise'], p: 3, q: 3, plat: .08, croupe: .3, tour: .13, rang: .2, et: .9, co: 1, cl: 0 },
    ouest: { m: [0, 1, 0, 13, 2], v: [12, 1, 10, 0], t: ['ardoise'], u: ['ardoise'], p: 4, q: 4, plat: .08, croupe: .15, tour: .10, rang: .2, et: .85, co: 1, cl: 0 },
    nord: { m: [16, 16, 17, 1], v: [16, 1, 12, 17], t: ['rouge', 'noir', 'plate'], u: ['ardoise', 'rouge'], p: 4, q: 4, plat: .08, croupe: .1, tour: .12, rang: .5, et: .85, co: 1, cl: 0 },
    alsace: { m: [20, 1, 2, 21, 4, 0], v: [20, 1, 12, 4, 21], t: ['plate', 'rouge'], u: ['plate'], p: 5, q: 5, plat: .06, croupe: .15, tour: .12, rang: .15, et: .9, co: 1, cl: 0 },
    alpes: { m: [28, 28, 22, 1, 28, 2], v: [2, 1, 7, 6, 28], t: ['plate', 'noir', 'plate'], u: ['plate', 'noir'], p: 2, q: 2, plat: .04, croupe: .06, tour: .02, rang: .05, et: .85, co: .9, cl: 0 },
    andalou: { m: [0, 0, 1, 0, 6], v: [0, 1, 2, 0], t: ['canal'], u: ['blanc', 'canal', 'beton'], p: 1, q: 1, plat: .4, croupe: .2, tour: .12, rang: .45, et: 1, co: 1.2, vif: 1, cl: 1 },
    castille: { m: [15, 3, 16, 1, 10], v: [16, 15, 10, 2, 18], t: ['rouge', 'canal'], u: ['canal', 'beton', 'rouge'], p: 1, q: 1, plat: .2, croupe: .25, tour: .18, rang: .35, et: 1.12, co: 1.2, vif: 1, cl: 3 },
    cantabre: { m: [0, 12, 1, 15], v: [10, 16, 1, 12], t: ['rouge'], u: ['rouge', 'beton'], p: 2, q: 1, plat: .12, croupe: .35, tour: .12, rang: .15, et: 1.1, co: 1.1, cl: 1 },
    portugal: { m: [0, 0, 1, 6, 0], v: [0, 1, 9, 6, 7], t: ['rouge'], u: ['rouge'], p: 2, q: 1, plat: .1, croupe: .5, tour: .14, rang: .25, et: .95, co: 1.05, vif: 1, cl: 1 },
    italie: { m: [3, 4, 2, 6, 15, 5], v: [3, 4, 6, 5, 2], t: ['canal', 'rouge'], u: ['canal'], p: 1, q: 1, plat: .1, croupe: .45, tour: .12, rang: .15, et: 1.05, co: 1.1, cl: 1 },
    mezzogiorno: { m: [1, 0, 2, 10, 3], v: [2, 1, 3, 10], t: ['canal'], u: ['beton', 'canal', 'sable'], p: 1, q: 1, plat: .55, croupe: .3, tour: .14, rang: .3, et: 1, co: 1.15, vif: 1, cl: 1 },
    grece: { m: [0, 1, 2, 0], v: [0, 1, 2, 14], t: ['canal', 'rouge'], u: ['beton', 'blanc', 'canal'], p: 1, q: 1, plat: .5, croupe: .6, tour: .05, rang: .15, et: .95, co: 1.25, vif: 1, cl: 4 },
    cyclades: { m: [0, 0, 0, 1, 0, 0, 7], v: [0, 0, 1], t: ['blanc'], u: ['blanc'], p: 1, q: 1, plat: 1, croupe: 0, tour: 0, rang: 0, et: .7, co: 1, vif: 1, cl: 4 },
    malte: { m: [10], v: [10, 11], t: ['sable'], u: ['sable'], p: 1, q: 1, plat: 1, croupe: 0, tour: .1, rang: .6, et: .9, co: 1.2, vif: 1, cl: 1 },
    maghreb: { m: [1, 3, 0, 15, 5], v: [0, 1, 2, 15], t: ['sable', 'blanc'], u: ['blanc', 'sable', 'beton'], p: 1, q: 1, plat: .95, croupe: .5, tour: .18, rang: .5, et: .9, co: 1.2, vif: 1, cl: 5 },
    levant: { m: [10, 1, 10, 15], v: [10, 11, 14, 1], t: ['beton', 'rouge'], u: ['beton', 'sable'], p: 1, q: 1, plat: .82, croupe: .8, tour: .2, rang: .2, et: 1, co: 1.2, vif: 1, cl: 5 },
    turquie: { m: [1, 2, 7, 8, 6], v: [1, 6, 7, 8, 2, 9], t: ['rouge'], u: ['rouge', 'rouge', 'beton'], p: 1, q: 1, plat: .25, croupe: .75, tour: .34, rang: .1, et: 1.05, co: 1.25, vif: 1, cl: 5 },
    balkans: { m: [1, 0, 16, 2, 15], v: [2, 1, 7, 14, 6], t: ['rouge'], u: ['rouge', 'beton'], p: 2, q: 2, plat: .06, croupe: .45, tour: .24, rang: .1, et: .9, co: .95, cl: 0 },
    dalmatie: { m: [10, 1, 0, 10], v: [10, 11, 1], t: ['rouge', 'canal'], u: ['rouge'], p: 2, q: 2, plat: .06, croupe: .45, tour: .15, rang: .2, et: .9, co: 1, cl: 1 },
    roumanie: { m: [2, 7, 8, 1, 6], v: [2, 6, 7, 14, 1], t: ['rouge', 'tole', 'plate'], u: ['tole', 'beton'], p: 3, q: 3, plat: .05, croupe: .5, tour: .36, rang: .08, et: .9, co: .9, cl: 2 },
    boheme: { m: [2, 1, 6, 8, 7, 0], v: [2, 6, 7, 8, 1], t: ['rouge', 'plate'], u: ['rouge', 'plate'], p: 4, q: 4, plat: .08, croupe: .3, tour: .28, rang: .15, et: 1, co: .95, cl: 2 },
    pologne: { m: [1, 2, 0, 16, 6], v: [2, 1, 16, 7, 14], t: ['rouge', 'noir', 'tole'], u: ['rouge', 'beton'], p: 4, q: 4, plat: .14, croupe: .35, tour: .34, rang: .1, et: .95, co: .9, cl: 0 },
    baviere: { m: [1, 0, 2, 1], v: [2, 6, 1, 7, 8], t: ['rouge', 'plate'], u: ['rouge', 'plate'], p: 3, q: 4, plat: .05, croupe: .15, tour: .12, rang: .12, et: .95, co: .95, cl: 2 },
    allemagne: { m: [1, 0, 2, 20, 1], v: [2, 1, 15, 12, 20], t: ['plate', 'noir', 'rouge'], u: ['plate', 'rouge', 'beton'], p: 4, q: 4, plat: .08, croupe: .15, tour: .15, rang: .18, et: .95, co: .9, cl: 0 },
    hanse: { m: [16, 16, 1, 17, 0], v: [16, 1, 2, 17], t: ['rouge', 'noir'], u: ['rouge', 'noir', 'beton'], p: 5, q: 4, plat: .08, croupe: .2, tour: .18, rang: .22, et: .95, co: .9, cl: 0 },
    hollande: { m: [17, 16, 16, 18, 0], v: [17, 16, 17, 1], t: ['rouge', 'noir', 'rouge'], u: ['noir', 'beton', 'rouge'], p: 5, q: 4, plat: .12, croupe: .06, tour: .16, rang: .78, et: .82, co: 1, cl: 0 },
    belgique: { m: [16, 1, 17, 16, 0], v: [16, 1, 12, 17], t: ['noir', 'rouge', 'noir'], u: ['noir', 'beton'], p: 4, q: 4, plat: .1, croupe: .12, tour: .08, rang: .6, et: .85, co: 1, cl: 0 },
    angleterre: { m: [16, 17, 16, 1, 18], v: [18, 16, 1, 11, 17], t: ['noir', 'plate', 'ardoise'], u: ['ardoise', 'beton', 'zinc'], p: 3, q: 3, plat: .06, croupe: .2, tour: .09, rang: .62, et: .78, co: .8, cl: 3 },
    ecosse: { m: [12, 13, 1, 15], v: [12, 13, 10], t: ['ardoise'], u: ['ardoise'], p: 4, q: 4, plat: .06, croupe: .15, tour: .12, rang: .5, et: .85, co: .8, cl: 0 },
    irlande: { m: [0, 1, 12, 0, 6], v: [16, 12, 1, 17], t: ['ardoise', 'noir'], u: ['ardoise'], p: 3, q: 3, plat: .05, croupe: .15, tour: .03, rang: .4, et: .72, co: .7, cl: 0 },
    danemark: { m: [16, 18, 0, 16], v: [16, 18, 2, 6], t: ['rouge', 'noir'], u: ['rouge', 'ardoise'], p: 4, q: 4, plat: .1, croupe: .12, tour: .14, rang: .25, et: .95, co: .95, cl: 3 },
    scandinavie: { m: [25, 26, 27, 25, 24, 9], v: [6, 2, 7, 3, 1], t: ['noir', 'rouge', 'tole'], u: ['noir', 'rouge', 'tole'], p: 3, q: 3, plat: .08, croupe: .1, tour: .26, rang: .12, et: .95, co: .8, cl: 0 },
    islande: { m: [27, 0, 9, 1, 25], v: [1, 0, 14, 9], t: ['tole'], u: ['tole', 'beton'], p: 3, q: 3, plat: .1, croupe: .15, tour: .1, rang: .2, et: .7, co: .8, cl: 0 },
    baltes: { m: [26, 24, 1, 23, 8], v: [2, 6, 1, 14], t: ['tole', 'rouge', 'noir'], u: ['rouge', 'tole', 'beton'], p: 4, q: 4, plat: .06, croupe: .2, tour: .4, rang: .04, et: .9, co: .8, cl: 0 },
    russie: { m: [23, 8, 9, 22, 1, 26], v: [6, 2, 7, 14, 8], t: ['tole'], u: ['tole', 'beton'], p: 4, q: 2, plat: .05, croupe: .35, tour: .46, rang: .03, et: 1, co: .85, cl: 2 },
    caucase: { m: [15, 16, 12, 1], v: [15, 12, 14, 7], t: ['tole', 'rouge'], u: ['tole', 'beton'], p: 2, q: 1, plat: .15, croupe: .6, tour: .35, rang: .1, et: .95, co: .95, cl: 0 }
  };
  var PAYS = { ES: 'castille', AD: 'alpes', PT: 'portugal', GI: 'andalou', IT: 'italie', SM: 'italie', VA: 'italie', MT: 'malte', GR: 'grece', CY: 'grece', TR: 'turquie', MA: 'maghreb', DZ: 'maghreb', TN: 'maghreb', LY: 'maghreb', EG: 'maghreb', EH: 'maghreb',
    IL: 'levant', PS: 'levant', LB: 'levant', SY: 'levant', JO: 'levant', IQ: 'levant', SA: 'levant', KW: 'levant', IR: 'levant', HR: 'balkans', SI: 'baviere', BA: 'balkans', RS: 'balkans', ME: 'dalmatie', MK: 'balkans', AL: 'balkans', XK: 'balkans', BG: 'balkans',
    RO: 'roumanie', MD: 'roumanie', HU: 'boheme', CZ: 'boheme', SK: 'boheme', PL: 'pologne', AT: 'baviere', CH: 'baviere', LI: 'baviere', DE: 'allemagne', LU: 'centre', BE: 'belgique', NL: 'hollande', GB: 'angleterre', IM: 'angleterre', GG: 'angleterre', JE: 'angleterre', IE: 'irlande',
    DK: 'danemark', FO: 'islande', SE: 'scandinavie', NO: 'scandinavie', FI: 'scandinavie', AX: 'scandinavie', IS: 'islande', GL: 'islande', SJ: 'scandinavie', EE: 'baltes', LV: 'baltes', LT: 'baltes', RU: 'russie', BY: 'russie', UA: 'russie', KZ: 'russie', GE: 'caucase', AM: 'caucase', AZ: 'caucase', MC: 'provence' };
  function region(code, lon, lat, alt) {
    var alpes = lon > 5.5 && lon < 16.5 && lat > 44 && lat < 48;
    if (code === 'FR') {
      if (alpes && alt > 900) return 'alpes';
      if (lon < 3.2 && lon > -2 && lat < 43.2 && alt > 700) return 'ouest';                    // Pyrénées : pierre et ardoise
      if (lon > 8.4 && lat < 43.1) return 'provence';                                          // Corse
      if (lat < 44.35 && lon > 2.6) return 'provence';
      if (lon < -.95 && lat > 46.9 || lon < .6 && lat > 48.35) return 'ouest';
      if (lat > 49.75 && lon > 1.6) return 'nord';
      if (lon > 6.95 && lat > 47.4) return 'alsace';
      if (lat > 48.35 && lat < 49.3 && lon > 1.7 && lon < 3.05) return 'paris';
      if (lat < 44.2 && lon > .7) return 'toulouse';
      if (lat < 45.8 && lon < 1.6) return 'aquitaine';
      return lat < 46.6 && lon > 2 ? 'lyon' : lon > 3.4 ? 'est' : 'centre';
    }
    if (code === 'ES') return lat < 38.9 ? 'andalou' : lat > 42.6 && lon < -1 ? 'cantabre' : lon > 1.1 && lat < 40.2 ? 'andalou' : 'castille';
    if (code === 'IT') return alpes && lat > 45.4 && alt > 800 ? 'alpes' : lat < 41.6 ? 'mezzogiorno' : 'italie';
    if (code === 'AT' || code === 'CH' || code === 'LI') return alt > 750 ? 'alpes' : 'baviere';
    if (code === 'SI') return alt > 800 ? 'alpes' : 'baviere';
    if (code === 'DE') return lat < 48.2 && alt > 780 ? 'alpes' : lat < 49 && lon > 9.2 ? 'baviere' : lat > 52.1 ? 'hanse' : 'allemagne';
    if (code === 'GB') return lat > 55.1 || lon < -5.3 && lat > 54 && lat < 55.4 ? lat > 55.1 ? 'ecosse' : 'irlande' : 'angleterre';
    if (code === 'GR') return lon > 24.1 && lon < 26.35 && lat > 35.95 && lat < 38.05 ? 'cyclades' : 'grece';
    if (code === 'HR') return lat < 45.4 && alt < 420 && (lon < 15.4 || lat < 44.1) ? 'dalmatie' : 'balkans';
    return PAYS[code] || null;
  }

  /* rayon du cœur serré d’une ville (m) d’après sa place dans la liste (les plus peuplées d’abord) et les bornes des rangs */
  var PALIERS = [73, 1e6, 343, 3e5, 1116, 1e5, 3894, 3e4, 11677, 1e4, 25071, 4e3];
  function habitants(k) {
    var i, a, b; k++;
    if (k <= PALIERS[0]) return 1e6 * Math.pow(PALIERS[0] / k, .75);
    for (i = 0; i < PALIERS.length - 2; i += 2) { a = PALIERS[i]; b = PALIERS[i + 2]; if (k <= b || i === PALIERS.length - 4) return PALIERS[i + 1] * Math.pow(k / a, Math.log(PALIERS[i + 3] / PALIERS[i + 1]) / Math.log(b / a)); }
  }
  function rayonCoeur(hab) { return Math.min(6000, 5500 * Math.pow(hab / 2.1e6, .6)); }

  /* quartiers d’affaires : longitude, latitude, rayon (m), plus haute tour (m) */
  var AFFAIRES = [2.2385, 48.892, 560, 200, 2.322, 48.8421, 40, 200, 2.2825, 48.849, 260, 95, 2.364, 48.8245, 320, 100, -.083, 51.514, 460, 230, -.019, 51.5045, 460, 235, -.0865, 51.5045, 40, 300, 8.67, 50.1115, 620, 250, 21.003, 52.231, 700, 220,
    37.539, 55.749, 360, 330, 29.011, 41.079, 900, 230, 9.19, 45.484, 360, 190, 9.156, 45.478, 200, 200, -3.688, 40.477, 210, 245, -3.693, 40.45, 260, 150, 2.216, 41.408, 400, 130, 4.487, 51.913, 620, 160, 4.323, 52.079, 340, 135, 4.357, 50.86, 340, 140,
    4.857, 45.7605, 300, 180, 5.365, 43.3135, 200, 145, 16.413, 48.233, 360, 210, -.127, 38.538, 1100, 160, 13.374, 52.509, 200, 100, 14.279, 40.859, 340, 120, 30.177, 59.987, 40, 440, 32.808, 39.912, 620, 180, 34.792, 32.075, 640, 200, 12.976, 55.613, 40, 185,
    26.09, 44.479, 300, 115, 20.444, 44.803, 210, 130, 25.278, 54.696, 260, 125, 24.76, 59.435, 200, 110];

  /* ================================================================== 4. le semeur : de la densité aux maisons
     T0 : taille à laquelle les maisons d’un îlot serré cèdent la place à son volume entier ; T_LOIN : celle des grands bâtiments, visibles loin ;
     BAS : un îlot entier est large mais bas, il ne compte que pour les deux tiers de sa taille.
     « S » = un travail en cours : les volumes d’un quartier (de près) ou d’un pavé de quatre quartiers (au loin). */
  var CAP = 12288, RANGS = 36, T0 = 6.5, T_LOIN = 14.5, BAS = .66, GROS = T_LOIN * T_LOIN * T_LOIN, FERME = 0, PAVILLON = 1, RANGEE = 2, FAUBOURG = 3, SERRE = 4, GRAND = 5, ACTIVITE = 6, AFFAIRE = 7, CUBES = 8;
  var ZONE_X = 28672, ZONE_Z = 20480;                                                        // la Côte d’Azur détaillée a ses vrais bâtiments
  var TABLE = [0, 0, .07, 45, .18, 175, .30, 350, .43, 548, .57, 692, .65, 814, .78, 1076, .88, 1347, .93, 1648, 1.2, 1900];
  /* bâtiments par km² pour une part de sol bâti : relevé sur les 230 000 vrais bâtiments de la Côte d’Azur */
  function parKm2(v) { var i = 2; while (i < TABLE.length - 2 && v > TABLE[i]) i += 2; return TABLE[i - 1] + (TABLE[i + 1] - TABLE[i - 1]) * Math.max(0, (v - TABLE[i - 2]) / (TABLE[i] - TABLE[i - 2])); }
  function rvb(h) { return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  var COS = new Float64Array(256), SIN = new Float64Array(256);
  (function () { for (var i = 0; i < 256; i++) { COS[i] = Math.cos(i * Math.PI / 256); SIN[i] = Math.sin(i * Math.PI / 256); } })();
  function comble(l, pente) { return Math.min(l * .5 * PENTES[pente], COMBLE[pente]); }      // hauteur d’un toit au-dessus de la corniche

  var TONS = {}; (function () { for (var k in TOITS) TONS[k] = TOITS[k].map(rvb); })();

  /* le style d’un point absolu : f(X, Z, altitude) → nom dans R. L’aéroport le plus proche dit le pays ; la latitude et l’altitude font le reste */
  function Pays(M) {
    var O = M.origine || { x: 0, z: 0 }, B = M.base || null, codes = {};
    function geo(X, Z) { var E = GG.sim.europe; return E && E.versGeo ? E.versGeo(X, Z) : { lon: 3 + X / 73000, lat: 43.6 - Z / 111000 }; }
    return function (X, Z, alt) {
      var g = geo(X, Z), cle = Math.floor(X / 16384) + '/' + Math.floor(Z / 16384), code = codes[cle], l, m;
      if (code === undefined) { l = B && B.pres ? B.pres(X, Z, 160000, 1) : []; code = codes[cle] = l.length ? l[0].a.pays : ''; }
      m = region(code, g.lon, g.lat, alt);
      if (!m) { l = M.climat ? M.climat(X - O.x, Z - O.z) : .6; m = l < .3 ? 'provence' : l < .6 ? 'centre' : 'allemagne'; }
      return m;
    };
  }
  /* pour qui peint au sol les toits trop lointains pour être bâtis : leurs teintes au point absolu (X, Z), les mêmes que celles des volumes, en couleurs linéaires.
     { region, maisons : trois teintes [r, v, b], ville : trois autres pour les cœurs serrés des villes, plats : part de toits plats } */
  var teintes = {};
  function toitsDe(M, X, Z) {
    var O = M.origine || { x: 0, z: 0 }, n, r;
    function moyenne(fam) { var s = [0, 0, 0]; TONS[fam].forEach(function (t) { t.forEach(function (v, i) { v /= 255; s[i] += v * (v * (v * .305306011 + .682171111) + .012522878) / 5; }); }); return s; }
    if (!M.paysDe) M.paysDe = Pays(M);          // gardé par le monde lui-même : une variable d’ici retiendrait toute la partie finie
    n = M.paysDe(X, Z, M.hauteur(X - O.x, Z - O.z)); r = R[n];
    return teintes[n] || (teintes[n] = { region: n, plats: r.plat, maisons: [0, 1, 2].map(function (i) { return moyenne(r.t[i % r.t.length]); }), ville: [0, 1, 2].map(function (i) { return moyenne(r.u[i % r.u.length]); }) });
  }
  /* sur une de ces pistes ou ses abords immédiats : « large » mètres de part et d’autre d’une piste de ligne, la moitié sinon */
  function surPiste(l, X, Z, large) {
    var i, q, dx, dz, L, s;
    for (i = 0; i < l.length; i++) {
      q = l[i]; dx = q.b.x - q.a.x; dz = q.b.z - q.a.z; L = Math.sqrt(dx * dx + dz * dz); if (L < 1) continue; dx /= L; dz /= L; s = (X - q.a.x) * dx + (Z - q.a.z) * dz;
      if (s > -large && s < L + large && Math.abs((Z - q.a.z) * dx - (X - q.a.x) * dz) < (L < 1500 ? large / 2 : large)) return true;
    }
    return false;
  }

  /* l’enceinte des aéroports telle que le sol la lit (decor-aeroports.js, « masque ») en un point local : 0 dehors, 1 dedans, où aucune rue n’est peinte */
  function enceinte(x, z) {
    var q = GG.sim.decorAeroports && GG.sim.decorAeroports.masque, r = q && q.uAeroR.value, t = q && q.uAero.value, n, i, k; if (!t || !(r.w > 0)) return 0;
    n = t.image.width; i = Math.floor((x - r.x) * r.z * n); k = Math.floor((z - r.y) * r.z * n);
    return i >= 0 && k >= 0 && i < n && k < n ? t.image.data[k * n + i] / 255 : 0;
  }

  /* la rive telle que le sol la peint. Un fleuve plus étroit qu’une case de la carte de l’eau n’y laisse qu’un creux en V, sans toucher zéro : js/sim/europe-sol.js le recoud (« cote »),
     et voici où : là où la distance remonte des deux côtés mais reste basse devant et derrière, l’axe est au milieu ; ce qu’il manque de distance sur les côtés est la moitié de sa largeur.
     Rend f(x, z) : mètres jusqu’à l’eau, négatif dessus. */
  function Rive(M) {
    var niveau = M.niveau || M.E && M.E.niveau || function () { return 0; }, m = new Float64Array(8), e = new Float64Array(8), a = new Float64Array(8);
    return function (x, z) {
      var d = M.distRivage(x, z), n, l, i, f, g, u, v, k = 0; if (d < -109 || d > 218) return d;
      n = niveau(x, z); if (n < 0 || n > 3) return d;                                        // plus grossier, le sol ne recoud plus
      l = Math.max(60, 27.2 * (1 << n)); if (d < -.5 * l || d > l) return d;
      for (i = 0; i < 8; i++) { u = COS[i * 32] * l; v = SIN[i * 32] * l; f = M.distRivage(x + u, z + v); g = M.distRivage(x - u, z - v); m[i] = (f + g) / 2; e[i] = Math.abs(f - g) / 2; a[i] = Math.max(f, g); if (m[i] > m[k]) k = i; }
      return m[k] - d < .15 * l || a[(k + 4) & 7] > .7 * l ? d : Math.min(d, e[k] - Math.max(l - m[k] + 4, 9.2 * (1 << n)));
    };
  }

  function Semeur(A) {
    var M = A.monde, O = M.origine || { x: 0, z: 0 }, B = M.base || null, tons = TONS, regionDe = Pays(M), rive = Rive(M);
    var api = { a: new Uint16Array(CAP * 4), b: new Uint8Array(CAP * 4), c: new Uint8Array(CAP * 4), cle: new Uint8Array(CAP), n: 0, bas: 0, haut: 0, X0: 0, Z0: 0, loin: false, sobre: false, omis: 0, plein: false };
    var niveau = M.niveau || M.E && M.E.niveau || function () { return 0; };                  // finesse des données du sol en un point (0 : la plus fine, −1 : rien)

    function dens(X, Z) { return M.densiteVille(X - O.x, Z - O.z); }

    /* ---------- le quartier : pays, cœurs (villes de la base et villages trouvés dans la densité), clochers, pistes, quartiers d’affaires */
    var lieux = {}, nLieux = 0, PAS = 128, G = 48, brut = new Float32Array(G * G), passe = new Float32Array(G * G), doux = new Float32Array(G * G), villes = null, PAV = 32768, affaires = null;
    function indexer() {                                                                     // les villes de la base par pavés de 32 km
      var V = B && B.villes, i, c; villes = {}; if (!V) return;
      for (i = 0; i < V.n; i++) { c = Math.floor(V.x[i] / PAV) + '/' + Math.floor(V.z[i] / PAV); (villes[c] = villes[c] || []).push(i); }
    }
    var SITE = { I: 0, J: 0, m: 0, n: 0, r: 0, k: 0 };
    function situer(X, Z) {                                                                  // l’îlot où tombe un point absolu
      var q = plier(X, Z), I = Math.floor(q.x / COTE), J = Math.floor(q.z / COTE), a = tourner(hachQuartier(I, J)), ca = a.ca, sa = a.sa, ex = q.x - (I + .5) * COTE, ez = q.z - (J + .5) * COTE;
      var x = ex * ca + ez * sa, z = ez * ca - ex * sa, m = Math.floor(x / BLOC), n = Math.floor(z / BLOC), b = hachBloc(I, J, m, n), t; x = x / BLOC - m; z = z / BLOC - n; if (b & 1) { t = x; x = z; z = t; }
      SITE.I = I; SITE.J = J; SITE.m = m; SITE.n = n; SITE.r = Math.min(rangs(b) - 1, Math.floor(z * (1 + serrer(b >>> 3) * (1 - z)) * rangs(b)));
      b = hachRang(b, SITE.r); t = ilots(b); SITE.k = Math.min(t - 1, Math.floor(x * (1 + serrer(b >>> 8) * (1 - x)) * t)); return SITE;
    }
    function clocher(c, X, Z, hab) {
      var s = situer(X, Z); if (s.I !== c.I || s.J !== c.J) return;
      c.eglises.push({ m: s.m, n: s.n, r: s.r, k: s.k, hab: hab, h: mele(Math.round(X), Math.round(Z)) });
    }
    function lieu(I, J) {
      var cle = I + '/' + J, c = lieux[cle], i, j, a, b, i0, j0, nx, nz, v, w, x, z, l, e, s, t, tx, tz, xx, zz, xz, tr, de;
      if (c && niveau(c.X - O.x, c.Z - O.z) >= c.niveau) return c;                             // des données plus fines sont arrivées : on regarde à nouveau
      c = { I: I, J: J, niveau: 0, coeurs: [], eglises: [], monuments: null, pistes: null, affaires: null, ville: 0, max: 0, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 };
      for (i = 0; i < 16; i++) {                                                             // étendue au sol, d’après le bord plissé
        a = (i & 3) / 4; b = i >> 2; x = b === 0 ? a : b === 1 ? 1 : b === 2 ? 1 - a : 0; z = b === 0 ? 0 : b === 1 ? a : b === 2 ? 1 : 1 - a;
        deplier((I + x) * COTE, (J + z) * COTE); c.x0 = Math.min(c.x0, P.x); c.x1 = Math.max(c.x1, P.x); c.z0 = Math.min(c.z0, P.z); c.z1 = Math.max(c.z1, P.z);
      }
      c.x0 -= 40; c.z0 -= 40; c.x1 += 40; c.z1 += 40;
      deplier((I + .5) * COTE, (J + .5) * COTE); c.X = P.x; c.Z = P.z;
      c.alt = M.hauteur(c.X - O.x, c.Z - O.z); c.niveau = niveau(c.X - O.x, c.Z - O.z); c.monuments = placesPres(c.X, c.Z, (c.x1 - c.x0 + c.z1 - c.z0) / 4 + 100);
      /* densité relevée tous les 128 m, 1 km au-delà des bords : lissée, elle montre les villages ; ses alignements trahissent les routes */
      i0 = Math.floor(c.x0 / PAS) - 8; j0 = Math.floor(c.z0 / PAS) - 8; nx = Math.min(G, Math.ceil(c.x1 / PAS) + 9 - i0); nz = Math.min(G, Math.ceil(c.z1 / PAS) + 9 - j0);
      for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) { v = brut[j * G + i] = dens((i0 + i) * PAS, (j0 + j) * PAS); if (v > c.max) c.max = v; }
      c.gi = i0 + 8; c.gj = j0 + 8; c.gn = nx - 16; c.gm = nz - 16; c.f = null;
      if (c.max > .01) {
        for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) { for (v = 0, a = -2; a <= 2; a++) v += brut[j * G + borne(i + a, 0, nx - 1)]; passe[j * G + i] = v / 5; }
        for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) { for (v = 0, a = -2; a <= 2; a++) v += passe[borne(j + a, 0, nz - 1) * G + i]; doux[j * G + i] = v / 5; }
        c.f = new Uint8Array(c.gn * c.gm); c.region = regionDe(c.X, c.Z, c.alt); c.R = R[c.region]; c.pistes = B && B.pistesPres ? B.pistesPres(c.X, c.Z, 9500, 24) : M.pistes || [];
        for (j = 8; j < nz - 8; j++) for (i = 8; i < nx - 8; i++) {
          for (s = tx = tz = xx = zz = xz = 0, b = -3; b <= 3; b++) for (a = -3; a <= 3; a++) { v = brut[(j + b) * G + i + a]; s += v; tx += v * a; tz += v * b; xx += v * a * a; zz += v * b * b; xz += v * a * b; }
          if (s < .01) { c.f[(j - 8) * c.gn + i - 8] = 255; continue; }
          tx /= s; tz /= s; xx = xx / s - tx * tx + .02; zz = zz / s - tz * tz + .02; xz = xz / s - tx * tz; tr = (xx + zz) / 2; de = Math.sqrt(Math.max(0, tr * tr - xx * zz + xz * xz));
          v = Math.max(lisse(.10, .27, (tr - de) / (tr + de)), lisse(.22, .40, doux[j * G + i]), lisse(2.6, 1.6, tr + de));     // une route : longue, mince, sans rien autour
          c.f[(j - 8) * c.gn + i - 8] = Math.round(255 * (.12 + .88 * v));
        }
        /* les villes de la base : leur cœur serré, et leur banlieue */
        if (!villes) indexer();
        a = Math.floor(c.X / PAV); b = Math.floor(c.Z / PAV);
        for (j = b - 1; j <= b + 1; j++) for (i = a - 1; i <= a + 1; i++) for (l = villes[i + '/' + j] || [], e = 0; e < l.length; e++) {
          w = habitants(l[e]); x = B.villes.x[l[e]]; z = B.villes.z[l[e]]; s = rayonCoeur(w) * c.R.co; v = Math.sqrt((x - c.X) * (x - c.X) + (z - c.Z) * (z - c.Z));
          if (w > 14000) c.ville = Math.max(c.ville, 1 - v / (s * 4 + 2600));
          if (v < s * 2.4 + 1900) { c.coeurs.push({ x: x, z: z, r: s, hab: w }); clocher(c, x, z, w); }
        }
        c.ville = Math.max(0, c.ville);
        /* les villages : un maximum de la densité lissée à 770 m à la ronde ; un clocher au milieu */
        for (j = 8; j < nz - 8; j++) for (i = 8; i < nx - 8; i++) {
          v = doux[j * G + i]; if (v < .05) continue;
          t = v + mele(i0 + i, j0 + j) * 1e-14; s = 0; w = 0;
          for (b = -6; b <= 6 && t; b++) for (a = -6; a <= 6; a++) {
            if (a * a + b * b > 36 || !a && !b) continue;
            if (doux[(j + b) * G + i + a] + mele(i0 + i + a, j0 + j + b) * 1e-14 > t) { t = 0; break; }
            if (a * a + b * b <= 16) { s += brut[(j + b) * G + i + a]; w++; }
          }
          s /= Math.max(w, 1); if (!t || s < .035) continue;
          x = (i0 + i) * PAS; z = (j0 + j) * PAS; w = 0;
          for (e = 0; e < c.coeurs.length; e++) { v = Math.abs(c.coeurs[e].x - x) + Math.abs(c.coeurs[e].z - z); if (v < 520 + c.coeurs[e].r * .25) t = 0; if (v < c.coeurs[e].r * 1.1) w = 1; }
          if (!t || !c.R.vif && photo(x, z) && PH.l > .58) continue;                             // une carrière, claire sur la photo, n’est pas un village
          if (!w) c.coeurs.push({ x: x, z: z, r: borne(430 * Math.sqrt(s), 60, 230), hab: 700 + s * 4000 }); clocher(c, x, z, 700 + s * 4000);
        }
        /* une grande ville a ses paroisses : une église de plus dans un bloc de 512 m sur quatre, là où le tissu est serré */
        for (e = 0; e < 36; e++) {
          a = e % 6 - 3; b = Math.floor(e / 6) - 3; t = mele(I * 6 + a + 7000, J * 6 + b + 7000); if (t & 3) continue;
          deplier((I + .5 + (a + .5) / 4) * COTE, (J + .5 + (b + .5) / 4) * COTE); x = P.x; z = P.z;
          for (w = 0, l = 0; l < c.coeurs.length; l++) if (c.coeurs[l].hab > 60000 && Math.sqrt((x - c.coeurs[l].x) * (x - c.coeurs[l].x) + (z - c.coeurs[l].z) * (z - c.coeurs[l].z)) < c.coeurs[l].r) w = c.coeurs[l].hab;
          if (w && dens(x, z) > .4) clocher(c, x, z, t & 4 ? 40000 : 90000);
        }
        if (!affaires) for (affaires = [], i = 0; i < AFFAIRES.length; i += 4) if (GG.sim.europe && GG.sim.europe.versMonde) { x = GG.sim.europe.versMonde(AFFAIRES[i], AFFAIRES[i + 1]); affaires.push({ x: x.x, z: x.z, r: AFFAIRES[i + 2], h: AFFAIRES[i + 3] }); }
        c.affaires = affaires.filter(function (q) { return Math.abs(q.x - c.X) + Math.abs(q.z - c.Z) < 4200; });
        /* clarté moyenne de la photo : une zone d’activité est plus claire et plus grise que son voisinage */
        c.clair = 0; c.nClair = 0;
        for (i = 0; i < 16; i++) if (photo(c.x0 + (c.x1 - c.x0) * ((i & 3) + .5) / 4, c.z0 + (c.z1 - c.z0) * ((i >> 2) + .5) / 4)) { c.clair += PH.l; c.nClair++; }
        c.clair = c.nClair ? c.clair / c.nClair : 0;
      }
      if (nLieux > 420) { lieux = {}; nLieux = 0; }
      lieux[cle] = c; nLieux++;
      return c;
    }
    /* ce qu’il faut garder de la densité en un point : une route seule au milieu des champs n’attire pas de maisons */
    function filtre(c, X, Z) {
      var a = borne(X / PAS - c.gi, 0, c.gn - 1.001), b = borne(Z / PAS - c.gj, 0, c.gm - 1.001), i = Math.floor(a), j = Math.floor(b), k = j * c.gn + i, f = c.f; a -= i; b -= j;
      return ((f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + c.gn] * (1 - a) + f[k + c.gn + 1] * a) * b) / 255;
    }
    var PH = { r: 0, v: 0, b: 0, l: 0, s: 0 };
    function photo(X, Z) {                                                                    // la couleur du sol vue d’en haut, si elle est connue
      var q = M.couleurSol ? M.couleurSol(X - O.x, Z - O.z) : -1; if (!(q >= 0)) return false;
      PH.r = (q >> 11) * 8.226; PH.v = ((q >> 5) & 63) * 4.048; PH.b = (q & 31) * 8.226; PH.l = (.3 * PH.r + .59 * PH.v + .11 * PH.b) / 255; PH.s = (Math.max(PH.r, PH.v, PH.b) - Math.min(PH.r, PH.v, PH.b)) / Math.max(PH.r, PH.v, PH.b, 1);
      return true;
    }

    /* ---------- le contour d’un îlot, au sol : chaque bord est une ligne brisée qui suit le pli de la rue */
    var BX = new Float64Array(128), BZ = new Float64Array(128), BS = new Float64Array(128), ED = new Uint8Array(16), EP = new Uint8Array(16), EL = new Float64Array(16), EN = 0, CX = 0, CZ = 0, sens = 1, V = { x: 0, z: 0, dx: 0, dz: 0, nx: 0, nz: 0 };
    function contour(p) {
      var e, i, n, k = 0, a, b, l, ax, az, qx, qz, gx = CX - p.cx - p.gx, gz = CZ - p.cz - p.gz;  // écart sol − plan au centre : un bon point de départ
      EN = p.N; sens = p.sens;
      for (e = 0; e < EN; e++) {
        a = e; b = (e + 1) % EN; ax = p.x[b] - p.x[a]; az = p.z[b] - p.z[a]; l = Math.sqrt(ax * ax + az * az); n = Math.max(1, Math.ceil(l / 66)); ED[e] = k; EP[e] = n + 1;
        for (i = 0; i <= n; i++, k++) {
          if (!i && e) { BX[k] = BX[k - 1]; BZ[k] = BZ[k - 1]; } else if (i === n && b === 0) { BX[k] = BX[0]; BZ[k] = BZ[0]; }
          else { qx = p.cx + p.x[a] + ax * i / n; qz = p.cz + p.z[a] + az * i / n; deplier(qx, qz, qx + gx, qz + gz); BX[k] = P.x; BZ[k] = P.z; }
          BS[k] = i ? BS[k - 1] + Math.sqrt((BX[k] - BX[k - 1]) * (BX[k] - BX[k - 1]) + (BZ[k] - BZ[k - 1]) * (BZ[k] - BZ[k - 1])) : 0;
        }
        EL[e] = BS[k - 1];
      }
    }
    /* le point du bord e à s mètres de son début, reculé de « r » mètres vers l’intérieur : dans V, avec la direction de la rue et la normale rentrante */
    function surBord(e, s, r) {
      var k = ED[e], f = k + EP[e] - 2, l, t; while (k < f && BS[k + 1] < s) k++;
      l = BS[k + 1] - BS[k] || 1; t = (s - BS[k]) / l; V.dx = (BX[k + 1] - BX[k]) / l; V.dz = (BZ[k + 1] - BZ[k]) / l; V.nx = -V.dz * sens; V.nz = V.dx * sens;
      V.x = BX[k] + (BX[k + 1] - BX[k]) * t + V.nx * r; V.z = BZ[k] + (BZ[k + 1] - BZ[k]) * t + V.nz * r; return V;
    }
    /* un îlot rogné par une route finit en pointe : ce point est-il encore dedans ? */
    function dedans(X, Z) {
      var e, k, f, oui = false;
      for (e = 0; e < EN; e++) for (k = ED[e], f = k + EP[e] - 1; k < f; k++) if ((BZ[k] > Z) !== (BZ[k + 1] > Z) && X < BX[k] + (BX[k + 1] - BX[k]) * (Z - BZ[k]) / (BZ[k + 1] - BZ[k])) oui = !oui;
      return oui;
    }

    /* le contour touche-t-il le terrain laissé libre autour d’un monument ? */
    function reserve(l) {
      var i, e, k, f, dx, dz, t, x, z, r; for (i = 0; i < l.length; i++) {
        x = l[i].X; z = l[i].Z; r = l[i].libre * l[i].libre; if (dedans(x, z)) return true;
        for (e = 0; e < EN; e++) for (k = ED[e], f = k + EP[e] - 1; k < f; k++) { dx = BX[k + 1] - BX[k]; dz = BZ[k + 1] - BZ[k]; t = borne(((x - BX[k]) * dx + (z - BZ[k]) * dz) / (dx * dx + dz * dz || 1), 0, 1); dx = BX[k] + dx * t - x; dz = BZ[k] + dz * t - z; if (dx * dx + dz * dz < r) return true; }
      }
      return false;
    }

    /* ---------- un volume, avec ses refus : eau, piste et ses dégagements, pente raide, zone détaillée */
    var c0 = null;                                                                            // le quartier en cours
    /* altitude à ne pas dépasser près des pistes (surfaces de dégagement), infinie ailleurs ; −1 : rien du tout ici */
    function plafond(X, Z, marge) {
      var l = c0.pistes, i, q, dx, dz, L, s, t, h, y, haut = 1e9, w, u, x = X, z = Z;
      if (!l.length) return haut;
      if (A.terrains && A.terrains.emprise && A.terrains.emprise(X - O.x, Z - O.z, marge)) return -1;
      if (l === M.pistes) { x -= O.x; z -= O.z; }                                             // sans base : les pistes du monde, en local
      for (i = 0; i < l.length; i++) {
        q = l[i]; dx = q.b.x - q.a.x; dz = q.b.z - q.a.z; L = Math.sqrt(dx * dx + dz * dz); if (L < 1) continue; dx /= L; dz /= L;
        s = (x - q.a.x) * dx + (z - q.a.z) * dz; t = Math.abs((z - q.a.z) * dx - (x - q.a.x) * dz) - marge * .5; w = L < 900 ? 55 : L < 1500 ? 90 : 150; u = s < 0 ? -s : s > L ? s - L : 0; u = Math.max(0, u - 60 - marge * .5);
        if (u > 9000 || t > 4000) continue;
        y = s < L / 2 ? q.a.y : q.b.y; if (!u && t < w) return -1;
        h = u ? Math.max(0, t - w - u * .15) * .143 + Math.min(u, 3000) * .02 + Math.max(0, u - 3000) * .025 : (t - w) * .143;   // trouée d’envol, puis pentes latérales
        haut = Math.min(haut, y + h);
      }
      return haut;
    }
    var pose = { y: 0, h: 0 };
    /* (dx, dz) : direction du long côté ; H : murs, en mètres ; base : altitude imposée (étage posé sur un autre), sinon le sol. Rend faux si le volume est refusé. */
    function poser(X, Z, dx, dz, L, l, H, toit, style, usage, mur, pente, coul, gr, base) {
      var a, ca, sa, x, z, t, y0, y1, y2, y3, y4, bas, ht, soc = 0, n = api.n, vol, cL, sL, cl, sl, e;
      if (n >= CAP) { api.plein = true; return false; }
      L = borne(Math.round(L), 2, 255); l = borne(Math.round(l), 2, 255);
      if (api.loin && usage < 3 && L * l * (H + 7) < GROS && base === undefined) return false;
      a = Math.round(Math.atan2(-dz, dx) * 256 / Math.PI) & 255; ca = COS[a]; sa = SIN[a]; X = Math.round(X * 8) / 8; Z = Math.round(Z * 8) / 8; x = X - O.x; z = Z - O.z; cL = ca * L / 2; sL = sa * L / 2; cl = sa * l / 2; sl = ca * l / 2;
      if (base === undefined) {
        e = Math.max(L, l) / 2; if (Math.abs(X) < ZONE_X + e && Math.abs(Z) < ZONE_Z + e) return false;
        if (!p0.entier && usage !== 3 && !dedans(X, Z)) return false;
        t = rive(x, z); if (t < 7 + l * .5 || (t < 60 || e > 30) && (rive(x + cL + cl, z - sL + sl) < 5 || rive(x + cL - cl, z - sL - sl) < 5 || rive(x - cL + cl, z + sL + sl) < 5 || rive(x - cL - cl, z + sL - sl) < 5)) return false;
        y0 = M.hauteur(x, z); y1 = M.hauteur(x + cL + cl, z - sL + sl); y2 = M.hauteur(x + cL - cl, z - sL - sl); y3 = M.hauteur(x - cL + cl, z + sL + sl); y4 = M.hauteur(x - cL - cl, z + sL - sl);
        bas = Math.min(y0, y1, y2, y3, y4); ht = Math.max(y0, y1, y2, y3, y4);
        t = plafond(X, Z, e);
        if (usage === 3) {                                                                    // tout un îlot : le volume se penche avec le terrain
          if (t < y0 + H) return false;
          pose.y = Math.max(0, y0); soc = borne(Math.round((y1 + y2 - y3 - y4) / (2 * L) / .04) + 8, 0, 15) + 16 * borne(Math.round((y1 + y3 - y2 - y4) / (2 * l) / .04) + 8, 0, 15); ht += H + 8;
        } else {
          if (ht - bas > (c0.region === 'alpes' || c0.region === 'cyclades' ? .62 : .44) * Math.sqrt(L * L + l * l)) return false;
          e = toit ? comble(l, pente) : 0;
          if (t < y0 + H + e) { if (t < y0 + 3.4 + e || H < 12) return false; H = t - y0 - e; }                       // près d’une piste, on bâtit bas
          pose.y = Math.max(0, y0 - Math.min(4, (y0 - bas) * .5)); H = Math.max(H, ht - pose.y + 2.6); soc = borne(Math.ceil((pose.y - bas + 1) * 4), 4, 255); ht = pose.y + H + e;
        }
      } else { pose.y = base; bas = base; ht = base + H + (toit ? comble(l, pente) : 0); }
      H = borne(Math.round(H * 2), 3, 255); pose.h = H / 2; vol = L * l * H * .5; if (api.loin && usage < 3 && vol < GROS && base === undefined) return false;
      if (bas < api.bas) api.bas = bas; if (ht > api.haut) api.haut = ht;
      x = Math.round((X - api.X0) * 8); z = Math.round((Z - api.Z0) * 8); if (x < 0 || z < 0 || x > 65535 || z > 65535) return false;
      t = n * 4; api.a[t] = x; api.a[t + 1] = z; api.a[t + 2] = Math.round(pose.y * 8); api.a[t + 3] = coul; api.b[t] = L; api.b[t + 1] = l; api.b[t + 2] = a; api.b[t + 3] = H;
      api.c[t] = usage + toit * 4 + style * 16; api.c[t + 1] = gr; api.c[t + 2] = soc; api.c[t + 3] = mur + pente * 32;
      api.cle[n] = clef(usage === 2 ? T0 : style > 4 ? 4.6 : Math.pow(vol, 1 / 3) * (usage > 2 ? BAS : 1)); api.n = n + 1;
      return true;
    }

    /* ---------- ce que l’on bâtit dans l’îlot en cours */
    var p0 = null, D0 = 0, RG = null, HAB = 0, KAP = 0, TC = [0, 0, 0], TF = null, membre = 0;    // parcours, densité, région, cœur le plus proche, teinte de toit de l’îlot, sa famille, 2 si un volume d’îlot prend le relais au loin
    function tir(e, i) { return mele((p0.hi & 65535) + e * 65536 + 11, i + 101); }
    function choix(l, h) { return l[Math.floor(h * l.length * .9999)]; }
    /* teinte d’un toit : la famille du pays, la couleur de l’îlot le plus souvent, un peu de la photo du sol */
    function teinteToit(fam, h, propre) {
      var t = propre || h % 5 > 2 ? tons[fam][(h >>> 4) % 5] : TC, g = .90 + .20 * part(h, 1), w = !p0.photo ? 0 : p0.vert ? .08 : .26, r = t[0] * g, v = t[1] * g, b = t[2] * g;
      if (t === TC && TF !== fam) { t = tons[fam][(h >>> 4) % 5]; r = t[0] * g; v = t[1] * g; b = t[2] * g; }
      r += (p0.pr - r) * w; v += (p0.pv - v) * w; b += (p0.pb - b) * w;
      return (borne(Math.round(r / 8.226), 0, 31) << 11) | (borne(Math.round(v / 4.048), 0, 63) << 5) | borne(Math.round(b / 8.226), 0, 31);
    }
    function densIci(X, Z) { return dens(X, Z) * filtre(c0, X, Z); }

    /* maison : L le long de la rue ou en travers, un ou deux niveaux, toit du pays */
    function maison(h, h2, L, l, H, travers, e) {
      var plat = part(h, 0) < RG.plat, chalet = c0.region === 'alpes', toit = plat ? 0 : part(h, 1) < RG.croupe && L < l * 2 ? 2 : 1, mur = choix(RG.m, part(h2, 0)), dx = V.dx, dz = V.dz, g = (part(h2, 1) - .5) * .13, t;
      if (chalet) { t = M.hauteur(V.x + V.nx * 9 - O.x, V.z + V.nz * 9 - O.z) - M.hauteur(V.x - V.nx * 9 - O.x, V.z - V.nz * 9 - O.z); g *= .5; travers = Math.abs(t) > 1.6; if (toit === 2) toit = 1; }     // faîtage dans le sens de la pente
      if (travers) { t = dx; dx = -dz; dz = t; }
      t = dx; dx += -dz * g; dz += t * g;
      return poser(V.x, V.z, dx, dz, L, l, H, toit, 0, 0, mur, plat ? 0 : RG.p, teinteToit(plat ? RG.plat > .3 ? choix(RG.u, part(h, 2)) : 'beton' : choix(RG.t, part(h, 2)), h2, part(h, 3) > .5), h2 & 255);
    }
    /* petit immeuble de ville */
    function immeuble(h, h2, L, l, et, usage) {
      var plat = part(h, 0) < RG.plat || et > 7, neuf = usage ? part(h, 1) > .86 : part(h, 1) > .45, toit = plat || neuf && et > 4 ? 0 : 1, mur = neuf && et > 3 ? choix([14, 1, 0, 15, 2], part(h2, 0)) : choix(RG.v, part(h2, 0));
      if (toit && !usage && part(h, 3) < RG.croupe) toit = 2;
      return poser(V.x, V.z, V.dx, V.dz, L, l, et * 3.05 + .6, toit, neuf ? 2 : 1, usage, mur, toit ? RG.q : 0, teinteToit(toit ? choix(RG.u, part(h, 2)) : RG.u[0] === 'blanc' ? 'blanc' : 'beton', h2, !usage), h2 & 255);
    }

    /* des parcelles le long des bords : maisons, rangées, petits immeubles ; « part » de parcelles bâties = ce que veut la densité */
    function parcelles(genre) {
      var hb = p0.hb, w = genre === RANGEE ? 21 + 8 * part(hb, 1) : genre === FAUBOURG ? 25 : 17 + 7 * part(hb, 1), e, i, n, tot = 0, s, dl, q, h, h2, L, l, H, r, coin, f = genre === FERME, ga = 1, veut;
      for (e = 0; e < EN; e++) { coin = e & 1 ? 27 : 3; tot += Math.max(0, Math.floor((EL[e] - 2 * coin) / w)); }
      if (!tot) return;
      if (D0 < .30) {                                                                         // campagne : des hameaux serrés le long des routes plutôt que des maisons semées partout
        for (q = 0, e = 0; e < EN; e++) if (p0.rang[e] > 1) q = 1;
        ga = borne(.22 + 2.3 * D0 + (q ? .22 : -.08), .1, 1); if ((p0.hi >>> 8 & 1023) / 1023 > ga) return;
      }
      for (e = 0; e < EN; e++) {
        coin = e & 1 ? 27 : 3; n = Math.floor((EL[e] - 2 * coin) / w);
        for (i = 0; i < n; i++) {
          h = tir(e, i); h2 = mele(h & 65535, h >>> 16); s = coin + (EL[e] - 2 * coin) * (i + .5) / n;
          surBord(e, s, 9); dl = densIci(V.x, V.z); if (dl < .03) continue;
          veut = parKm2(dl) * p0.aire * (1.35 + .5 * dl) * 1e-6 / tot / ga; if ((h >>> 5 & 4095) / 4095 >= veut) continue;
          if (genre === FAUBOURG && part(h2, 2) < lisse(.45, .8, dl) * .75 || genre === FAUBOURG && part(h2, 2) > .97) {
            r = part(h2, 3); L = 17 + 9 * r; l = 11 + 3 * part(h, 3); surBord(e, s, l / 2 + 3); immeuble(h, h2, L, l, 3 + Math.floor(r * 2.4 + HAB * .5), 0);
          } else if (genre === RANGEE) {
            l = 8 + 2 * part(h2, 3); surBord(e, s, l / 2 + 3.5); L = i % 5 === 4 ? w - 5 : w + .5; H = part(hb, 2) < .16 ? 8.8 : 5.9;
            poser(V.x, V.z, V.dx, V.dz, L, l, H, 1, 0, 0, part(hb, 3) < .72 ? RG.m[p0.hr % RG.m.length] : choix(RG.m, part(h2, 0)), RG.p, teinteToit(choix(RG.t, part(p0.hr, 1)), p0.hr, 0), h2 & 255);
          } else {
            r = part(h2, 3); L = 9.5 + 8.5 * r * r + 3 * part(h, 3); l = Math.min(L, 7.6 + 3.2 * part(h2, 2)); H = part(h, 3) < .5 ? 3.3 + 1.4 * r : 5.7 + 1.1 * r; if (c0.region === 'alpes') { H = 5.6 + 3 * r; l = Math.min(L, l + 1.5); }
            surBord(e, s, l / 2 + 4.5 + 5 * part(h, 1)); q = maison(h, h2, L, l, H, part(h, 2) < .34, e);
            if (q && h2 % 7 === 1) { surBord(e, s + L / 2 + 4.5, 8 + 4 * r); poser(V.x, V.z, V.dx, V.dz, 6.5, 4.5, 2.8, RG.plat > .3 ? 0 : 1, 0, 0, choix(RG.m, part(h, 0)), RG.p, teinteToit(choix(RG.t, .5), h, 0), h & 255); }   // garage, remise
            if (veut > 1.05 && p0.prof > 60 && (h2 >>> 7 & 255) / 255 < veut - 1) { surBord(e, s, 24 + 6 * r); maison(h2, h, L * .8, Math.min(L * .8, l), H, 1, e); }
          }
        }
      }
      if (f && EN > 2 && (p0.hi >>> 20 & 7) < 3 && D0 > .035) { h = tir(9, 1); surBord(0, EL[0] * (.3 + .4 * part(h, 0)), 26 + 8 * part(h, 1)); poser(V.x, V.z, V.dx, V.dz, 19 + 16 * part(h, 2), 9 + 5 * part(h, 3), 4.6 + 2 * part(h, 1), 1, RG.p > 2 ? 0 : 3, 0, choix(RG.m, part(h, 0)), Math.min(RG.p, 3), teinteToit(choix(RG.t, part(h, 1)), h, 0), h & 255); }   // grange
    }

    /* îlot fermé : des façades mitoyennes tout autour, une cour au milieu. « creuse » rend le recul de la première rangée. */
    var SER = { prof: 0, front: 0, et: 0 };
    function mesurer() {                                                                      // ce que partagent les maisons d’un îlot serré et son volume vu de loin
      var hab = c0.hab, et = 2.05 + 1.5 * Math.log(Math.max(1, hab / 2600)) / Math.LN10, r = part(p0.hi, 1), s = Math.min(p0.x1 - p0.x0, p0.z1 - p0.z0);
      et = Math.min(6.8, et) * RG.et * (.80 + .20 * Math.min(1, KAP * 2.4)) + (r - .5) * .9; if (hab > 2e5 && RG.et > .9) et = Math.max(et, 4);
      SER.et = Math.max(1.7, et); SER.prof = Math.min(s * .33, hab > 60000 ? 12.5 + 1.5 * r : 8.6 + 1.8 * r); SER.front = hab > 60000 ? 24 + 9 * part(p0.hr, 2) : 15 + 7 * part(p0.hr, 2);
    }
    function entame(e) { return !(e & 1) && !(EN & 1 && e === EN - 1); }                      // ce bord-là prend les angles
    /* du bord de la chaussée à la façade, selon le rang de la rue (ruelle, rue, avenue, route) et la taille de la ville : une avenue se lit de haut par ses trottoirs */
    var TROTTOIRS = [[.3, .4, 1.4, 2], [.3, .8, 2.6, 3], [.5, 1.5, 4.5, 4.5]];
    function trottoir(e) { return TROTTOIRS[HAB > 1 ? 2 : HAB][p0.rang[(e + EN) % EN]]; }
    function serre() {
      var e, i, n, s0, s1, s, w, h, h2, dl, l, et, usage = membre, D = SER.prof, eg = p0.eglise, tr;
      for (e = 0; e < EN; e++) {
        s0 = entame(e) ? 0 : D - .5; s1 = EL[e] - s0 - trottoir(e + 1); s0 += trottoir(e - 1); tr = trottoir(e); if (s1 - s0 < 7 || eg && e === 0) continue;
        n = Math.max(1, Math.round((s1 - s0) / SER.front)); w = (s1 - s0) / n;
        for (i = 0; i < n; i++) {
          h = tir(e, i); h2 = mele(h & 65535, h >>> 16); s = s0 + (i + .5) * w; l = D * (.92 + .16 * part(h2, 1)); surBord(e, s, l / 2 + tr); dl = densIci(V.x, V.z);
          if ((h >>> 5 & 4095) / 4095 > lisse(.08, .40, dl) * (HAB > 1.5 ? 1 : HAB ? .95 : p0.rang[e] ? .9 : .62)) continue;     // au village, des jardins sur les ruelles
          et = SER.et + (part(h2, 2) < .2 ? -1 : part(h2, 2) > .86 ? 1 : 0);
          if (SER.et < 3.2) {                                                                 // bourg, village : maisons mitoyennes
            q0(h, h2, w + .6, l, Math.max(2.9, et * 2.85 + .3), usage);
          } else immeuble(h, h2, w + .6, l, Math.max(2, Math.round(et)), usage);
          if (HAB > 1.5 && !eg && p0.prof > D * 2 + 13 && h2 % 9 < 4 && !(e & 1)) {              // aile sur cour
            s = Math.min(24, (p0.prof - 2 * D - tr) * .5); surBord(e, s0 + (i + .2) * w, tr + D + s / 2 - .6);
            poser(V.x, V.z, V.nx, V.nz, s, 9 + 2.5 * part(h2, 0), Math.max(1.6, et * .78) * 3.05, 0, 1, usage, choix(RG.v, part(h, 3)), 0, teinteToit(RG.u[0], h, 0), h & 255);
          }
        }
      }
    }
    function q0(h, h2, L, l, H, usage) {
      var plat = part(h, 0) < RG.plat, toit = plat ? 0 : 1;
      return poser(V.x, V.z, V.dx, V.dz, L, l, H, toit, H > 7.6 ? 1 : 0, usage, choix(part(h, 1) < .5 ? RG.v : RG.m, part(h2, 0)), toit ? RG.p : 0, teinteToit(plat ? RG.u[0] : choix(RG.t, part(p0.hi, 2)), h2, 0), h2 & 255);
    }
    /* le même îlot vu de loin : un seul volume penché avec le terrain, dont le nuanceur dessine les toits, la cour et les façades ; coupé en deux s’il est trop long */
    var coins = new Float64Array(8);
    function volume() {
      var X0 = p0.x0, X1 = p0.x1, Z0 = p0.z0, Z1 = p0.z1, k, i, u, n, t, dx, dz, L, l, x = coins, pire, qui;
      if (p0.entier) { X0 += trottoir(3); X1 -= trottoir(1); Z0 += trottoir(0); Z1 -= trottoir(2); }
      for (k = 0; k < 24 && !p0.entier; k++) {                                                // îlot rogné par une route : le plus grand rectangle qui reste dedans, à peu près
        pire = 0; qui = -1;
        for (i = 0; i < 4; i++) { versQuartier(q1, i & 1 ? X1 : X0, i & 2 ? Z1 : Z0, 0); u = Math.max(Math.abs(q1.x[0]), Math.abs(q1.z[0])) - LIM; if (u > pire) { pire = u; qui = i; } }
        if (qui < 0) break;
        if (X1 - X0 > (Z1 - Z0) * 1.4) { u = Math.max(4, (X1 - X0) * .08); if (qui & 1) X1 -= u; else X0 += u; } else { u = Math.max(3, (Z1 - Z0) * .08); if (qui & 2) Z1 -= u; else Z0 += u; }
        if (X1 - X0 < 22 || Z1 - Z0 < 22) return;
      }
      n = X1 - X0 > 190 ? 2 : 1;
      for (k = 0; k < n; k++) {
        for (i = 0; i < 4; i++) { u = X0 + (X1 - X0) * (k + (i & 1)) / n; versQuartier(q1, u, i & 2 ? Z1 : Z0, 0); u = p0.cx + q1.x[0]; t = p0.cz + q1.z[0]; deplier(u, t, u + CX - p0.cx - p0.gx, t + CZ - p0.cz - p0.gz); x[i * 2] = P.x; x[i * 2 + 1] = P.z; }
        dx = x[2] + x[6] - x[0] - x[4]; dz = x[3] + x[7] - x[1] - x[5]; L = Math.sqrt(dx * dx + dz * dz) / 2; l = Math.sqrt(Math.pow(x[4] + x[6] - x[0] - x[2], 2) + Math.pow(x[5] + x[7] - x[1] - x[3], 2)) / 2;
        poser((x[0] + x[2] + x[4] + x[6]) / 4, (x[1] + x[3] + x[5] + x[7]) / 4, dx, dz, n > 1 ? L + 1 : L - 1.4, l - 1.4, SER.et * (SER.et < 3.2 ? 2.85 : 3.05) + (part(p0.hi, 0) < RG.plat ? .2 : 1.4), 0, 1, 3, choix(RG.v, part(p0.hi, 3)), Math.round(borne(SER.prof / 2, 0, 7)), teinteToit(TF, 0x7F00, 0), p0.hi & 255);
      }
    }

    /* grands ensembles : barres et tours dans la verdure */
    function grands() {
      var h = tir(0, 1), h2 = mele(h & 65535, 5), haut = (HAB > 2 ? [5, 5, 9, 11, 15] : HAB > 1 ? [4, 5, 5, 9, 11] : [4, 4, 5, 5, 9])[h % 5], n, i, e = EL[0] > EL[1] ? 0 : 1, L, l = 11.5 + 2 * part(h, 1), mur = choix([14, 1, 14, 15, 2, 0], part(p0.hb, 2)), s, t = teinteToit('beton', h2, 1), prof = p0.prof;
      if (EL[e] < 46 || D0 < .16) return;
      if (h % 7 < 5) {                                                                        // une ou deux barres le long de l’îlot, parfois une en équerre
        n = prof > 62 && h2 % 3 ? 2 : 1; if (haut > 9 && part(h2, 2) < .5) haut = 9;
        for (i = 0; i < n; i++) {
          L = borne(EL[e] * (.45 + .35 * part(h2, i)), 40, 116); s = L / 2 + 6 + (EL[e] - L - 12) * part(h, 2 + i); surBord(e, borne(s, L / 2, Math.max(L / 2, EL[e] - L / 2)), n > 1 && i ? prof - 11 - l / 2 : 11 + l / 2);
          if (densIci(V.x, V.z) > .1) coiffer(poser(V.x, V.z, V.dx, V.dz, L, l, haut * 2.85 + 1, 0, 2, 0, mur, 0, t, h2 & 255), L, l, h2);
        }
        if (n === 1 && EL[e] > 130 && prof > 48) { surBord(e, EL[e] * .84, prof / 2); poser(V.x, V.z, V.nx, V.nz, Math.min(prof * .8, 60), l, haut * 2.85 + 1, 0, 2, 0, mur, 0, t, h & 255); }
      } else {
        haut = HAB < 2 ? haut + 3 : borne(haut + 5, 9, 18); n = Math.min(3, Math.floor(EL[e] / 58));
        for (i = 0; i < n; i++) { L = 19 + 5 * part(h2, i); surBord(e, EL[e] * (i + .5) / n, prof * .5 + (part(h, i) - .5) * 14); if (densIci(V.x, V.z) > .1) coiffer(poser(V.x, V.z, V.dx, V.dz, L, L * .92, haut * 2.9 + 1, 0, 2, 0, mur, 0, t, (h2 >>> i) & 255), L, L, h2 >>> i); }
      }
    }
    /* édicule d’ascenseur sur un grand toit plat */
    function coiffer(oui, L, l, h) {
      if (!oui || api.loin) return;
      var u = (part(h, 0) - .5) * .5 * L, y = pose.y + pose.h; poser(V.x + V.dx * u, V.z + V.dz * u, V.dx, V.dz, 4 + 3 * part(h, 1), 4, 2.6, 0, 5, 0, 14, 0, 0x9CD3, h & 255, y);
    }
    /* zone d’activité : hangars, entrepôts, grandes surfaces, sur leurs parkings */
    function activite() {
      var e = EL[0] > EL[1] ? 0 : 1, prof = p0.prof, h = tir(1, 1), n = Math.max(1, Math.round(EL[e] / (44 + 52 * part(h, 0)))), i, j, m = prof > 74 && h % 3 === 0 ? 2 : 1, h2, L, l, w = EL[e] / n;
      for (j = 0; j < m; j++) for (i = 0; i < n; i++) {
        h2 = tir(2 + j, i); L = w - 9 - 10 * part(h2, 0); l = Math.min(prof / m - 13, 17 + 38 * part(h2, 1)); if (L < 14 || l < 10) continue;
        surBord(e, w * (i + .5), prof * (j + .5) / m); if (densIci(V.x, V.z) < .13) continue;
        poser(V.x, V.z, V.dx, V.dz, L, l, 5.4 + 7 * part(h2, 2) * part(h2, 2) + 1.5, 0, part(h2, 3) < .72 ? 3 : 4, 0, choix([29, 29, 30, 14, 1, 0, 29], part(h, 2)), 0, teinteToit(choix(['zinc', 'beton', 'blanc', 'zinc', 'tole', 'beton'], part(h2, 3) * 3 % 1), h2, 1), h2 & 255);
      }
    }
    /* quartier d’affaires : des tours, posées par étages de 120 m au plus */
    function tours(q) {
      var i, n, h, H, L, l, y, r, e = EL[0] > EL[1] ? 0 : 1, seul = q.r < 60;
      n = seul ? 1 : borne(Math.round(EL[e] / 85), 1, 3);
      for (i = 0; i < n; i++) {
        h = tir(5, i); surBord(e, EL[e] * (i + .5) / n, p0.prof * .5); if (seul) { V.x = q.x; V.z = q.z; }
        r = Math.sqrt((V.x - q.x) * (V.x - q.x) + (V.z - q.z) * (V.z - q.z)) / q.r; H = seul ? q.h : q.h * (1 - .55 * Math.min(1, r)) * (.38 + .62 * part(h, 0)); if (H < 26) H = 26;
        L = seul ? 42 : 24 + 14 * part(h, 1); l = seul ? 34 : Math.min(L, 21 + 12 * part(h, 2)); r = h % 3 ? 31 : 14;
        if (!poser(V.x, V.z, V.dx, V.dz, L, l, Math.min(H, 120), 0, r === 31 ? 4 : 2, 0, r, 0, teinteToit('beton', h, 1), h >>> 8 & 255)) continue;
        for (y = pose.y + pose.h, H -= 120; H > 6; H -= 120, y += pose.h) poser(V.x, V.z, V.dx, V.dz, L - 1, l - 1, Math.min(H, 120), 0, r === 31 ? 4 : 2, 0, r, 0, teinteToit('beton', h, 1), h >>> 8 & 255, y);
      }
    }
    /* village blanc : de petits cubes serrés, posés un peu de travers */
    function cubes() {
      var e, i, n, w, h, h2, dl, j, l, L;
      for (e = 0; e < EN; e++) for (w = 10.5, n = Math.floor(EL[e] / w), j = 0; j < 2; j++) for (i = 0; i < n; i++) {
        h = tir(e + 16 * j, i); h2 = mele(h & 65535, h >>> 16); surBord(e, (i + .5) * w, 6 + j * 11 + 3 * part(h2, 0)); dl = densIci(V.x, V.z); if ((h >>> 5 & 4095) / 4095 > lisse(.05, .62, dl) * (KAP > 0 ? .92 : .6)) continue;
        L = 7 + 5.5 * part(h, 1); l = Math.min(L, 6 + 3 * part(h, 2)); w = 10.5;
        poser(V.x, V.z, V.dx + V.nx * (part(h2, 1) - .5) * .4, V.dz + V.nz * (part(h2, 1) - .5) * .4, L, l, part(h2, 2) < .55 ? 3.4 : 6.2, 0, 0, 0, choix(RG.m, part(h2, 3)), 0, teinteToit('blanc', h2, 0), h & 255);
      }
    }
    /* l’église au milieu de son îlot : nef, clocher du pays ; cathédrale dans les grandes villes */
    function eglise(q) {
      var h = q.h, g = q.hab > 2.5e5 ? 2 : q.hab > 28000 ? 1 : 0, cl = RG.cl, mur = { provence: 10, italie: 3, mezzogiorno: 10, cyclades: 0, grece: 0, nord: 16, hanse: 16, danemark: 16, pologne: 16, toulouse: 16, baviere: 1, boheme: 2, roumanie: 1, russie: 0, alpes: 1, andalou: 1, portugal: 0, maghreb: 1, turquie: 10, malte: 10, scandinavie: 27, islande: 27 }[c0.region];
      var L = [24 + 12 * part(h, 0), 46 + 14 * part(h, 0), 78 + 24 * part(h, 0)][g], l = [9.5 + 3 * part(h, 1), 17 + 4 * part(h, 1), 24 + 5 * part(h, 1)][g], H = [7 + 2.5 * part(h, 2), 14 + 4 * part(h, 2), 21 + 6 * part(h, 2)][g], T = [5.6 + 1.6 * part(h, 1), 8.5, 11.5][g], haut = [H + 5 + 7 * part(h, 3), H + 14 + 8 * part(h, 3), H + 24 + 14 * part(h, 3)][g];
      var e = EL[0] > EL[1] ? 0 : 1, fam, dx, dz, x, z, s; if (mur === undefined) mur = part(h, 2) < .5 ? 12 : 10;
      fam = cl === 0 ? 'ardoise' : cl === 2 ? 'tole' : RG.t[0]; surBord(e, EL[e] / 2, p0.prof / 2); L = Math.min(L, EL[e] * .7); dx = V.dx; dz = V.dz; x = V.x; z = V.z;
      if (cl === 5) {                                                                         // mosquée : salle carrée, coupole, minaret élancé
        l = L = Math.max(14, l * 1.5); if (!poser(x, z, dx, dz, L, l, H, 0, 1, 1, mur, 0, teinteToit('blanc', h, 1), h & 255)) return;
        poser(x, z, dx, dz, L * .7, l * .7, 1.5, 2, 1, 1, mur, 6, teinteToit(c0.region === 'turquie' ? 'zinc' : 'blanc', h, 1), h & 255, pose.y + pose.h);
        poser(x + (dx - dz) * L * .56, z + (dz + dx) * L * .56, dx, dz, 3, 3, H + 14 + 16 * part(h, 3), 2, 1, 1, mur, 7, teinteToit('zinc', h, 1), h & 255); return;
      }
      if (cl === 4) {                                                                         // chapelle blanche, dôme bleu
        l = Math.max(7.5, l * .9); L = l * 1.35; if (!poser(x, z, dx, dz, L, l, H * .72, 0, 1, 1, 0, 0, teinteToit('blanc', h, 1), h & 255)) return;
        poser(x, z, dx, dz, l * .72, l * .72, 1.6, 2, 1, 1, 0, 6, c0.region === 'cyclades' ? 0x2B36 : teinteToit('canal', h, 1), h & 255, pose.y + pose.h);
        poser(x + dx * L * .5, z + dz * L * .5, dx, dz, 2.6, 2.6, H * .72 + 4.5, 2, 1, 1, 0, 6, c0.region === 'cyclades' ? 0x2B36 : teinteToit('canal', h, 1), h & 255); return;
      }
      if (!poser(x, z, dx, dz, L, l, H, 1, 1, 1, mur, cl === 1 ? RG.q : 4, teinteToit(fam, h, 1), h & 255)) return;
      s = L / 2 + T / 2 - 1; toitClocher(x - dx * s, z - dz * s, dx, dz, T, haut, cl, mur, h);
      if (g) { toitClocher(x - dx * s - dz * (l - T) * .5, z - dz * s + dx * (l - T) * .5, dx, dz, T, haut * (g > 1 ? 1 : .5), cl, mur, h); poser(x + dx * L * .18, z + dz * L * .18, -dz, dx, l * 1.7, l * .72, H * .96, 1, 1, 1, mur, cl === 1 ? RG.q : 4, teinteToit(fam, h, 1), h & 255); }     // seconde tour, transept
    }
    function toitClocher(x, z, dx, dz, T, haut, cl, mur, h) {
      poser(x, z, dx, dz, T, T, cl === 0 ? haut * .82 : haut, cl === 3 ? 0 : 2, 1, 1, mur, cl === 0 ? 7 : cl === 2 ? 6 : cl === 1 ? 2 : 0, cl === 2 ? 0x5C6E : teinteToit(cl === 1 ? RG.t[0] : 'ardoise', h, 1), h & 255);
    }

    /* ---------- un îlot : où il est, ce qu’il est, ce qu’on y pose. Rend vrai s’il y a quelque chose. */
    function ilot(c, p) {
      var i, k, q, r, v, d1, gx = 0, gz = 0, g, qui, best = -9, hab = 0, h, zone, vif = c.R.vif;
      for (i = 0; i < p.N; i++) { gx += p.x[i] / p.N; gz += p.z[i] / p.N; }
      p.gx = gx; p.gz = gz; deplier(p.cx + gx, p.cz + gz, p.cx + gx + p.dx, p.cz + gz + p.dz); CX = P.x; CZ = P.z; p.dx = CX - p.cx - gx; p.dz = CZ - p.cz - gz;
      if (Math.abs(CX) < ZONE_X - 160 && Math.abs(CZ) < ZONE_Z - 160) return false;
      c0 = c; p0 = p; RG = c.R; p.prof = Math.min(p.x1 - p.x0, p.z1 - p.z0);
      if (!p.entier) { for (q = 0, i = 0; i < p.N; i++) { k = (i + 1) % p.N; q = Math.max(q, Math.sqrt((p.x[k] - p.x[i]) * (p.x[k] - p.x[i]) + (p.z[k] - p.z[i]) * (p.z[k] - p.z[i]))); } p.prof = Math.min(p.prof, (p.N < 4 ? 2 : 1.2) * p.aire / q); }
      /* densité : le centre et deux points au quart de l’îlot */
      D0 = densIci(CX, CZ); q = (p.x1 - p.x0) * .27; k = p.hb & 1; r = (k ? -p.sa : p.ca) * q; v = (k ? p.ca : p.sa) * q; D0 = (D0 * 2 + densIci(CX + r, CZ + v) + densIci(CX - r, CZ - v)) / 4;
      p.eglise = null; for (i = 0; i < c.eglises.length; i++) { q = c.eglises[i]; if (q.m === p.m && q.n === p.n && q.r === p.r && q.k === p.k) p.eglise = q; }
      if (D0 < .018 && !p.eglise) return false;
      for (i = 0; i < c.coeurs.length; i++) { q = c.coeurs[i]; k = 1 - Math.sqrt((CX - q.x) * (CX - q.x) + (CZ - q.z) * (CZ - q.z)) / q.r + (part(p.hb, 1) - .5) * .26; if (k > 0 && best > 0 ? q.hab > hab : k > best) { best = k; hab = q.hab; } }
      KAP = best; c.hab = hab; HAB = hab > 9e5 ? 3 : hab > 9e4 ? 2 : hab > 9000 ? 1 : 0;
      p.photo = photo(CX, CZ); p.pr = PH.r; p.pv = PH.v; p.pb = PH.b; p.vert = p.photo && PH.v > PH.r * 1.03 && PH.v > PH.b * 1.12; zone = p.photo && PH.l > Math.max(.5, c.clair + .085) && PH.s < .19 && (c.region !== 'alpes' || (p.hb >>> 6 & 7) < 2);      // en montagne, un sol clair est plus souvent un pré ras, une piste de ski
      if (p.photo && !vif && PH.l > .6 && PH.s < .3 && c.ville < .25) { if (D0 < .3 || part(p.hi, 2) > .3) return true; zone = true; best = Math.min(best, -.5); }        // carrière, chantier : presque rien
      g = -1; h = p.hb >>> 9;
      for (i = 0; i < c.affaires.length; i++) { q = c.affaires[i]; r = Math.sqrt((CX - q.x) * (CX - q.x) + (CZ - q.z) * (CZ - q.z)); if (r < q.r || q.r < 60 && r < 130 && situer(q.x, q.z) && SITE.m === p.m && SITE.n === p.n && SITE.r === p.r && SITE.k === p.k) { g = AFFAIRE; qui = q; } }
      if (g < 0) {
        if (c.region === 'cyclades') g = D0 > .1 ? CUBES : FERME;
        else if (best > 0 && D0 > .27 && (c.region !== 'alpes' || hab > 9000)) g = SERRE;
        else if (D0 > .24 && (zone || pistePres(CX, CZ) && (h & 255) < 105 || (h & 255) < (c.region === 'alpes' ? 0 : c.ville > .06 && surRoute() ? 80 : c.ville > .2 ? 7 : 3))) g = ACTIVITE;
        else if (D0 > .26 && c.ville > .12 && (h >>> 8 & 255) / 255 < RG.tour * lisse(.1, .5, c.ville) * (.2 + 1.05 * lisse(9.6, RG.tour > .22 ? 12.4 : 14.2, Math.log(hab + 1)))) g = GRAND;      // peu de barres autour d’une petite ville, sauf à l’est et au nord
        else if (D0 > .40 && (best > -.55 && HAB > 1 || c.ville > .45 && (h >>> 4 & 255) / 255 < c.ville * .8 || D0 > .78)) g = FAUBOURG;
        else if (D0 > .30 && part(p.hb, 3) < RG.rang) g = RANGEE;
        else g = D0 < .15 ? FERME : PAVILLON;
      }
      if (api.loin && !p.eglise && (g < GRAND && g !== SERRE && g !== FAUBOURG || g === CUBES)) return true;
      if (api.sobre && !p.eglise && g === SERRE) { api.omis++; return true; }
      contour(p); if (c.monuments.length && reserve(c.monuments)) return true;
      TF = g === SERRE && hab > 9000 ? choix(RG.u, part(p.hi, 2)) : choix(RG.t, part(p.hi, 2)); TC = tons[TF][(p.hi >>> 13) % 5];
      if (p.eglise && g !== AFFAIRE) { eglise(p.eglise); if (g === SERRE ? hab > 28000 : g !== CUBES) return true; }      // une grande église a son parvis ; celle d’un bourg, des maisons autour
      membre = 0;
      if (g === SERRE) { mesurer(); if (p.eglise) serre(); else if (api.loin) volume(); else { membre = 2; serre(); } }
      else if (g === GRAND) grands(); else if (g === ACTIVITE) activite(); else if (g === AFFAIRE) tours(qui); else if (g === CUBES) cubes(); else parcelles(g);
      return true;
    }
    function surRoute() { for (var i = 0; i < p0.N; i++) if (p0.rang[i] > 2) return true; return false; }      // au bord d’un grand axe : hangars et grandes surfaces, par blocs entiers
    function pistePres(X, Z) {                                                                // à moins de 2,5 km d’une piste de ligne
      var l = c0.pistes, i, q, a; if (l === M.pistes) return false;
      for (i = 0; i < l.length; i++) { q = l[i]; if (q.longueur < 1500) continue; a = B.aeroport ? B.aeroport(q.aero || q.terrain) : null; if (Math.abs((q.a.x + q.b.x) / 2 - X) + Math.abs((q.a.z + q.b.z) / 2 - Z) < 3600 && (!a || a.genre > 1 || a.ligne)) return true; }
      return false;
    }
    var q1 = null;
    api.lieu = lieu; api.dens = dens; api.niveau = niveau;
    /* loin : seulement ce qui se voit à plus de 3 km ; sobre : sans les maisons des îlots serrés (leur nombre d’îlots, dans omis) */
    api.commencer = function (X0, Z0, loin, sobre) { api.n = api.omis = 0; api.bas = 1e9; api.haut = -1e9; api.loin = loin; api.sobre = sobre; api.X0 = X0; api.Z0 = Z0; api.plein = false; };
    /* prépare des îlots jusqu’à « max » volumes ou l’heure « fin » ; rend vrai quand le quartier est fini */
    api.semer = function (c, p, max, horloge, fin) {
      var n0 = api.n, k = 0;
      if (c.max < .018 || !c.f) return true;
      q1 = q1 || parcours(0, 0);
      for (;;) {
        if (!ilotSuivant(p)) return true;
        q1.hb = p.hb; q1.m = p.m; q1.n = p.n; q1.ca = p.ca; q1.sa = p.sa;
        ilot(c, p);
        if (api.n - n0 >= max || api.plein || !(++k & 3) && horloge() > fin) return api.plein;
      }
    };
    return api;
  }
  function clef(t) { return borne(Math.floor(8 * Math.log(t) / Math.LN2) - 16, 0, RANGS - 1); }    // rang de taille, de 4 à 90 m : un pas = 9 %

  /* ================================================================== 5. le nuanceur : la boîte de la zone (30 sommets, 16 octets par bâtiment, mêmes attributs
     iA, iB, iC : ses ombres et ses arbres lisent nos maisons sans rien savoir d’elles), avec les murs, les toits et les îlots d’ici.
     iC.x = usage (0 bâtiment, 1 église, 2 maison d’un îlot serré, 3 îlot entier vu de loin) + 4 × toit (0 plat, 1 deux pans, 2 quatre pans) + 16 × style
     iC.z = socle en quarts de mètre (îlot entier : ses deux pentes) ; iC.w = mur + 32 × classe de pente (îlot entier : demi-profondeur des bâtiments) */
  function reel(v) { var s = String(v); return s.indexOf('.') < 0 ? s + '.' : s; }
  var NQ_VS = [
    'attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute float aF;',
    'uniform float uK, uNe, uPas; uniform vec3 uBande;',
    'flat varying vec4 vD; flat varying vec4 vC1; flat varying vec3 vC2; flat varying vec4 vE; varying vec3 vP;',
    'vec3 bPos; vec3 bNor;',
    'const vec3 MUR[32] = vec3[32](' + MURS.map(function (h) { var c = rvb(h); return 'vec3(' + c.map(function (v) { return (v / 255).toFixed(3); }).join(',') + ')'; }).join(', ') + ');',
    'const float PENTE[8] = float[8](' + PENTES.map(reel).join(',') + '), COMBLE[8] = float[8](' + COMBLE.map(reel).join(',') + ');',
    'const vec3 VOLET[8] = vec3[8](vec3(.33,.47,.40),vec3(.45,.58,.62),vec3(.55,.52,.46),vec3(.38,.30,.22),vec3(.72,.70,.64),vec3(.30,.40,.50),vec3(.50,.62,.50),vec3(.60,.40,.28));'
  ].join('\n');

  var NQ_VN = [
    '{',
    '  float usage = mod(iC.x, 4.), toit = mod(floor(iC.x * .25), 4.), style = floor(iC.x * .0625);',
    '  float L = iB.x, l = iB.y, H = iB.w * .5, ang = iB.z * PI / 256., ca = cos(ang), sa = sin(ang), gr = iC.y / 255.;',
    '  int mur = int(mod(iC.w, 32.) + .5), pen = int(iC.w * .03125);',
    '  float neuf = step(32767.5, iA.z); vec3 base = vec3(iA.x * uPas, (iA.z - neuf * 32768.) * .125, iA.y * uPas);',               // bit de poids fort : un nouveau venu, qui sort de terre
    '  vec3 dc = vec3(modelMatrix[3].x, 0., modelMatrix[3].z) + base - dCam;',
    '  float dh = length(dc.xz), s = length(dc) / uK, k; bool pate = usage > 2.5; float taille = pow(L * l * H, .33333) * (pate ? ' + reel(BAS) + ' : 1.);',
    /* apparition par la taille à l’écran ; un îlot serré : ses maisons s’effacent plus tôt, son volume entier monte juste avant */
    '  if (pate) k = smoothstep(.55, .68, s / ' + reel(T0) + ') * (1. - smoothstep(.72, 1., s / taille)) * (1. - smoothstep(.86, 1., dh / uBande.z));',
    '  else if (usage > 1.5) k = 1. - smoothstep(.72, 1., s / ' + reel(T0) + ');',
    '  else if (uBande.z > 0.) k = step(uBande.x, dh) * (1. - smoothstep(.72, 1., s / taille)) * (1. - smoothstep(.86, 1., dh / uBande.z));',
    '  else k = taille >= ' + reel(T_LOIN) + ' ? step(dh, uBande.y) * (1. - smoothstep(.72, 1., s / taille)) : 1. - smoothstep(.72, 1., max(s / taille, dh / uBande.y));',
    '  k *= mix(1., uNe, neuf);',
    '  float monte = pate ? -min(10., H * .6) : toit > .5 ? min(l * .5 * PENTE[pen], COMBLE[pen]) : 0.;',                 // îlot entier : le milieu se creuse, c’est la cour
    '  float recul = pate || toit > 1.5 ? min(l * .5, L * .5 - .01) : 0.;',
    '  float large = mur == 28 || mur > 21 && mur < 25 && pen == 2 ? 1.25 : usage > .5 && usage < 1.5 ? pen > 5 ? .06 : .25 : .45;',
    '  float estToit = step(3.5, aF), deb = estToit * step(.5, toit) * step(position.y, 1.5) * large;',
    '  float soc = pate ? 4. : iC.z * .25, haut = position.y < .5 ? -soc : position.y < 1.5 ? H - deb * PENTE[pen] : H + monte;',
    '  float sx = sign(position.x), sz = sign(position.z);',
    '  vec3 q = vec3(position.x * L + sx * deb, haut, position.z * l + sz * deb);',
    '  if (position.y > 1.5) q.x -= sx * recul;',
    '  vec3 n = aF < .5 ? vec3(0., 0., 1.) : aF < 1.5 ? vec3(0., 0., -1.) : aF < 2.5 ? vec3(1., 0., 0.) : aF < 3.5 ? vec3(-1., 0., 0.)',
    '    : normalize(vec3(0., l * .5, monte * (aF < 4.5 ? 1. : -1.)));',
    '  if (aF > 5.5) n = normalize(vec3((aF < 6.5 ? 1. : -1.) * (pate ? monte : max(monte, .01)), recul, 0.));',
    '  float lon = aF < 1.5 ? L : l;',
    '  vP = estToit < .5 ? vec3((position.x * n.z - position.z * n.x + .5) * lon, haut, 0.)',
    '     : aF > 5.5 && recul < .02 ? vec3(q.z + l * .5, haut, 0.)',
    '     : vec3(q.x + L * .5, q.z + l * .5, pate ? 3. : toit > .5 ? 1. : 2.);',
    '  if (aF > 5.5 && recul < .02) lon = l;',
    '  if (aF > 3.5 && !(aF > 5.5 && recul < .02)) lon = L;',
    '  float penche = pate ? q.x * (mod(iC.z, 16.) - 8.) * .04 + q.z * (floor(iC.z * .0625) - 8.) * .04 : 0.;',
    '  q = vec3(q.x * ca + q.z * sa, position.y < .5 ? q.y : q.y * k, -q.x * sa + q.z * ca); q.y += penche;',
    '  bNor = vec3(n.x * ca + n.z * sa, n.y, -n.x * sa + n.z * ca);',
    '  bPos = base + (k < .015 ? vec3(0., -3., 0.) : q);',
    '  float c = iA.w; vec3 rvb = vec3(floor(c / 2048.) / 31., mod(floor(c / 32.), 64.) / 63., mod(c, 32.) / 31.);',
    '  float h2 = fract(gr * 37.7), h3 = fract(gr * 91.3), estMur = 1. - step(.5, vP.z); vec3 ton = MUR[mur];',
    '  if (mur < 16) ton *= vec3(1.) + (vec3(h2, .5, 1. - h2) - .5) * .07;',
    '  vD = vec4(lon, estMur > .5 ? H : l, gr * 97. + 3. * aF, style);',
    '  vC1 = vec4(estMur > .5 ? dLin(ton * (.87 + .13 * h3)) : dLin(rvb), monte);',
    '  vC2 = mur > 15 && mur < 28 ? vec3(.72, .71, .68) : dLin(VOLET[int(h3 * 7.99)]);',
    '  vE = vec4(float(mur), usage, float(pen), ang);',
    '  objectNormal = bNor;',
    '}'
  ].join('\n');

  var NQ_FS = [
    'flat varying vec4 vD; flat varying vec4 vC1; flat varying vec3 vC2; flat varying vec4 vE; varying vec3 vP;',
    'uniform vec3 dSolC; uniform vec3 dCiel; uniform vec3 dSolDir; uniform float dFen;',
    'float bVerre; vec3 bLum;',
    /* église, clocher : pierre, hautes baies, ouïes sous la flèche ; éclairés d’en bas la nuit */
    'vec3 monument(vec2 p, vec2 f, vec3 c) {',
    '  float lon = vD.x, H = vD.y, gr = vD.z, nb = max(1., floor(lon / 5.2)), x = p.x / lon * nb, fx = f.x / lon * nb;',
    '  c *= .88 + .22 * dBruit(p * .35 + gr);',
    '  float baie = lon < 12.5 && H > lon * 1.5 ? bande(p.y, H - lon * .72, H - lon * .16, f.y) * creneau(p.x / lon - .28, .44, f.x / lon) : creneau(x - .37, .26, fx) * bande(p.y, H * .32, H * .84, f.y);',
    '  c = mix(c, vec3(.035, .040, .050), baie * .88); c *= .66 + .34 * smoothstep(-.5, 6., p.y);',
    '  bLum = (c * vec3(1., .72, .40) * .50 * (.35 + .65 * exp(-max(p.y, 0.) * .05)) + vec3(1., .68, .32) * baie * .12) * dNuit; return c; }',
    'vec3 murs(vec2 p, vec2 f) {',
    '  float lon = vD.x, H = vD.y, gr = vD.z, st = vD.w, mu = vE.x; vec3 c = vC1.rgb; bVerre = 0.;',
    '  if (st > 4.5) return c * (.7 + .3 * smoothstep(0., 2., p.y));',
    '  if (vE.y > .5 && vE.y < 1.5) return monument(p, f, c);',
    '  if (vE.y > 1.5 || st < .5 && lon > 14.5) {',                                            // façades mitoyennes : chaque maison a sa teinte
    '    float w = vE.y > 2.5 ? 23. : 8.4, m = floor(p.x / w), h = dH(vec2(m, gr)); if (vE.y > 2.5 || st < .5) { c *= vec3(.90 + .20 * h, .92 + .14 * h, .88 + .16 * fract(h * 7.3)); gr += m * 5.7; } }',
    '  float nivs = max(1., floor(H / 3.05)), he = H / nivs, y = p.y / he, fy = f.y / he;',
    '  float pas = st < .5 ? 3.5 : st < 1.5 ? 2.9 : st < 2.5 ? 3.7 : st < 3.5 ? 5.5 : 3.1;',
    '  float nb = max(1., floor(lon / pas)), bx = lon / nb, x = p.x / bx, fx = f.x / bx;',
    '  vec2 cel = vec2(floor(x), floor(y)); float net = 1. - smoothstep(.45, 1.1, max(fx, fy));',
    '  float h1 = dH(cel + gr), h2 = dH(cel * 1.7 + gr * 3.1);',
    '  float aveugle = lon < 7. ? step(.4, fract(gr * 5.3)) : 0.;',                             // petits pignons : souvent aveugles
    '  c *= .94 + .12 * dBruit(p * .23 + gr);',
    /* la matière des murs : briques et leurs joints, colombages, planches, chalet au bas crépi et aux balcons de bois */
    '  float volet = 1.;',
    '  if (mu > 15.5 && mu < 27.5) {',
    '    volet = .34;',
    '    if (mu < 19.5) c *= .90 + .14 * creneau(p.y / .30, .5, f.y / .30) + .05 * creneau(p.x / .46 + .5 * step(.5, fract(p.y / .6)), .5, f.x / .46);',
    '    else if (mu < 21.5) { float s = mod(floor(p.x / 3.), 2.) < .5 ? 1. : -1., b = max(max(creneau(p.x / 1.5 + .06, .12, f.x / 1.5), creneau(y + .05, .10, fy)), creneau((p.x + s * p.y) / 3., .055, (f.x + f.y) / 3.) * .9); c = mix(c, vec3(.050, .032, .020), b * step(he * .96, p.y) * .86); volet = .15; }',
    '    else c *= .86 + .18 * creneau(p.y / .24, .76, f.y / .24);',
    '  } else if (mu > 27.5 && mu < 28.5) {',
    '    c = mix(vec3(.74, .70, .62) * (.9 + .1 * h2), c * (.84 + .20 * creneau(p.y / .24, .76, f.y / .24)), smoothstep(he - .08 - f.y, he + .08 + f.y, p.y));',
    '    c = mix(c, vec3(.075, .042, .024), creneau(y - .02, .30, fy) * step(.8, y) * step(p.y, H + .8) * .75);',
    '  }',
    '  vec3 verre = mix(vec3(.030, .042, .055), dCiel * .22, .5) * mix(1., .5 + h1, net);',
    '  float dansToit = step(H, p.y);',                                                       // pignon : pas d’étage au-dessus de la corniche
    '  float fen = 0., vol = 0., rdc = bande(p.y, 0., he * .92, f.y) * step(1.5, nivs);',
    '  if (st < 1.5) {',                                                                      // maison, immeuble ancien : fenêtres à volets ou à encadrement
    '    float wl = st < .5 ? .30 : .33, hl = st < .5 ? .44 : .60, yb = st < .5 ? .30 : .20;',
    '    float cy = creneau(y - yb, hl, fy), cv = volet < .9 ? creneau(y - yb + .05, hl + .10, fy) : cy, lv = wl * (1. + volet);',
    '    fen = creneau(x - .5 + wl * .5, wl, fx) * cy; vol = max(creneau(x - .5 + lv * .5, lv, fx) * cv - fen, 0.);',
    '    float clos = volet < .9 ? 0. : mix(.28, step(.72, h2), net); vol += fen * clos * .9; fen *= 1. - clos * .9;',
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
    '    fen = mix(f1, creux * ouv * refend * .85, balc);',
    '    c = mix(c, a, balc); c = mix(c, vec3(.24, .22, .20), rdc * .5); c = mix(c, vec3(.82, .80, .76), bande(p.y, H - .6, H, f.y));',
    '    c = mix(c, verre, f1 * (1. - balc) * (1. - aveugle));',
    '  } else if (st < 3.5) {',                                                               // hangar, atelier : bac acier, bandeau vitré, portes
    '    c = mix(c, vec3(.46, .50, .52), .35) * (.93 + .10 * creneau(p.x / .9, .5, f.x / .9));',
    '    fen = bande(p.y, H - 1.9, H - .8, f.y) * creneau(x - .06, .88, fx) * .8;',
    '    c = mix(c, vec3(.16, .20, .26), bande(p.y, 0., min(4.2, H * .7), f.y) * creneau(x * .25 - .3, .18, fx * .25));',
    '  } else if (mu > 30.5) {',                                                              // tour de verre : dalles fines, meneaux
    '    fen = creneau(y - .14, .86, fy) * mix(1., creneau(x * 2. - .05, .90, fx * 2.), .7); c = mix(vec3(.30, .32, .34), vec3(.62, .62, .60), step(.5, fract(gr * 5.3))); verre = mix(vec3(.035, .060, .080), dCiel * vec3(.26, .34, .40), .7) * (.75 + .5 * h1 * net);',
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
    '  bLum = chaud * al * fen * dNuit * mix(.46, .45 + 1.1 * fract(h1 * 17.), net) + vec3(1., .66, .34) * rdc * dNuit * .10 * step(.5, st);',
    '  bLum += c * vec3(1., .60, .28) * dNuit * (vE.y > 1.5 ? mix(.24, .50, smoothstep(6.5, 12., H)) : st > .5 ? .30 : .10) * exp(-max(p.y, 0.) * .13);',                    // le bas des façades dans la lumière des réverbères
    '  return c; }',
    /* un îlot entier vu de loin : une couronne de toits, une maison après l’autre, chaque versant selon le soleil ; derrière, les ailes et les ateliers des cours en ville, les jardins au village */
    'vec3 pate(vec2 p, vec2 f) {',
    '  vec3 c = vC1.rgb; float L = vD.x, l = vD.y, gr = vD.z, D = vE.z * 2., bx = min(p.x, L - p.x), by = min(p.y, l - p.y), b = min(bx, by), fm = max(f.x, f.y);',
    '  bool lo = by < bx; float s = lo ? p.x : p.y, cote = lo ? step(l * .5, p.y) : 2. + step(L * .5, p.x), m = floor(s / 23.), h = dH(vec2(m + cote * 17., gr)), u = fract(s / 23.);',
    '  vec2 n = lo ? vec2(0., p.y < l * .5 ? -1. : 1.) : vec2(p.x < L * .5 ? -1. : 1., 0.); n *= b < D * .5 ? 1. : -1.;',
    '  float ca = cos(vE.w), sa = sin(vE.w); vec2 w = vec2(n.x * ca + n.y * sa, -n.x * sa + n.y * ca); vec3 t = c * (.80 + .36 * h) * (1. + .42 * dot(w, dSolDir.xz) * (1. - dNuit));',
    '  t *= 1. - .16 * (1. - smoothstep(.5, 1.6 + fm, abs(b - D * .5)));',
    '  float cour = smoothstep(D - .5 * fm - .2, D + .5 * fm + .2, b), ville = step(11., D);',
    '  float aile = ville * step(h, .62) * (1. - smoothstep(.42, .46 + fm / 23., u)), bas = ville * step(.45, fract(h * 9.7)) * step(D + 9. * fract(h * 5.1), b);',
    '  vec3 cc = ville > .5 ? mix(vec3(.105, .098, .088), vec3(.060, .085, .032), step(.72, fract(gr * 3.7)) * .7) : mix(vec3(.135, .150, .082), vec3(.055, .085, .030), smoothstep(.50, .62, dBruit(p * .11 + gr)));  cc *= .7 + .6 * dBruit(p * .14 + gr);',
    '  cc = mix(mix(cc, mix(c, vec3(.30, .29, .27), .5) * (.55 + .5 * fract(h * 13.)), bas), c * (.70 + .4 * fract(h * 7.)), aile);',
    '  bLum = dNuit * (vec3(1., .62, .30) * .055 * exp(-b * .30) + vec3(1., .74, .44) * cour * mix(.022, .30 * step(.86, dH(floor(p / 3.4) + gr)), 1. - smoothstep(1.2, 3., fm)));',     // la rue éclaire l’égout du toit ; dans la cour, des fenêtres
    '  return mix(t, cc, cour); }',
    'vec3 toits(vec2 p, vec2 f) {',
    '  if (vP.z > 2.5) return pate(p, f);',
    '  vec3 c = vC1.rgb; float L = vD.x, l = vD.y, gr = vD.z, fm = max(f.x, f.y);',
    '  if (vP.z < 1.5) {',
    '    float fin = 1. - smoothstep(.8, 2.5, fm), b = abs(p.y - l * .5) / max(l * .5, .1);',
    '    if (c.r > c.b * 1.7) {',                                                               // tuiles : rangs, mousse
    '      c *= .90 + .12 * creneau(p.y / .42, .5, f.y / .42) + .08 * creneau(p.x / .30, .5, f.x / .30); c *= .84 + .32 * mix(.5, dBruit(p * vec2(.9, .5) + gr), fin);',
    '    } else {',                                                                             // ardoise, zinc, tôle : joints debout, reflets
    '      c *= .95 + .07 * creneau(p.x / .62, .88, f.x / .62); c *= .90 + .20 * mix(.5, dBruit(p * vec2(.35, .8) + gr), fin);',
    '    }',
    '    c = mix(c, c * 1.35 + .02, bande(p.y, l * .5 - .22, l * .5 + .22, f.y) * .8);',        // faîtage
    '    if (vD.w > .5 && vD.w < 1.5 && vE.z > 2.5 && vE.z < 5.5 && vE.y != 1.) {',              // lucarnes des immeubles aux toits pentus
    '      float lu = creneau(p.x / 3.1 - .32, .36, f.x / 3.1) * bande(b, .52, .86, f.y / l * 2.), vi = creneau(p.x / 3.1 - .39, .22, f.x / 3.1) * bande(b, .58, .80, f.y / l * 2.);',
    '      c = mix(c, vec3(.52, .50, .46), lu * .7); c = mix(c, vec3(.035, .045, .055), vi); bLum += vec3(1., .70, .36) * vi * dNuit * .30 * step(1. - dFen, dH(vec2(floor(p.x / 3.1), gr)));',
    '    }',
    '    return c; }',
    '  float b = min(min(p.x, L - p.x), min(p.y, l - p.y));',                                 // toit plat : acrotère, ombre portée, petits blocs
    '  float net = 1. - smoothstep(.6, 2.2, fm);',
    '  c *= .88 + .24 * mix(.5, dBruit(p * .35 + gr), 1. - smoothstep(1.5, 5., fm));',
    '  if (min(L, l) > 6.) { c *= 1. - .42 * smoothstep(1.7, .4, b) * smoothstep(.1, .4, b); c = mix(c, max(c * 1.2, vec3(.52, .50, .46)), (1. - smoothstep(.38, .38 + fm, b)) * .8);',
    '    vec2 q = p / 5.2, i = floor(q), r = (q - i - .5) * 5.2; float h = dH(i + gr);',
    '    if (h > .80 && b > 2.4) { vec2 t = vec2(.7 + 1.1 * fract(h * 31.), .6 + .8 * fract(h * 57.)); vec2 e = abs(r) - t; float dd = max(e.x, e.y); vec2 eo = abs(r - vec2(.55, .55)) - t; float od = max(eo.x, eo.y);',
    '      c *= 1. - .5 * net * (1. - smoothstep(0., fm + .1, od)); c = mix(c, mix(vec3(.55, .55, .53), vec3(.30, .31, .32), step(.6, fract(h * 13.))), net * (1. - smoothstep(0., fm, dd))); } }',
    '  return c; }'
  ].join('\n');

  var NQ_FC = [
    '{ vec2 f = fwidth(vP.xy) * .9; bLum = vec3(0.); bVerre = 0.;',
    '  if (vP.z < .5) diffuseColor.rgb = murs(vP.xy, f); else diffuseColor.rgb = toits(vP.xy, f); }'
  ].join('\n');
  var NQ_FE = [
    'totalEmissiveRadiance += bLum * mix(1.5, 1., smoothstep(1500., 6000., length(vViewPosition)));',     // de loin, les réverbères dominent les façades
    'if (bVerre > .02) totalEmissiveRadiance += dCiel * bVerre * (.13 + .55 * pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.)) * smoothstep(-2., 9., vP.y);',   // le ciel dans les vitres
    '#if NUM_DIR_LIGHTS > 0',                                                                  // éclat du soleil dans les vitres
    'if (bVerre > .02) { vec3 rv = reflect(-normalize(vViewPosition), normal); float e = max(dot(rv, directionalLights[0].direction), 0.);',
    '  totalEmissiveRadiance += directionalLights[0].color * bVerre * (.05 * pow(e, 12.) + 1.4 * pow(e, 420.)); }',
    '#endif'
  ].join('\n');

  /* ================================================================== 6. les réverbères, semés le long des mêmes rues : 8 octets chacun
     (x, y, z en huitièmes de mètre de près, en quarts au loin, puis 2 bits de teinte, 4 de hasard, 2 de rang, 8 de diamètre).
     Le rang règle la trame lointaine : passé 7 km, les lampes de rang 2 (la moitié) s’effacent peu à peu, passé 14 km celles de rang 1 (un quart) ; celles qui restent brillent davantage. */
  var CAPL = 16384;
  function Allumeur(A, ponts) {
    var M = A.monde, O = A.origine, api = { a: new Uint16Array(CAPL * 4), n: 0, bas: 0, haut: 0, X0: 0, Z0: 0, grain: 8, trame: 0, loin: false }, q = parcours(0, 0), pistes = [], sites = [], passages = [], rive = Rive(M);
    /* ni au pied d’un monument, ni sur une piste ou ses abords, ni dans l’enceinte d’un aéroport dont le plan est connu */
    function interdit(X, Z) { return sites.length > 0 && surMonument(sites, X, Z, -12) || pistes.length > 0 && (surPiste(pistes, X, Z, 110) || !!(A.terrains && A.terrains.emprise && A.terrains.emprise(X - O.x, Z - O.z, 4))); }
    function poser(X, Z, haut, teinte, h, t, rang, sol) {
      var n = api.n * 4, x = Math.round((X - api.X0) * api.grain), z = Math.round((Z - api.Z0) * api.grain), y = (sol === undefined ? Math.max(0, M.hauteur(X - O.x, Z - O.z)) : sol) + haut; if (api.n >= CAPL || x < 0 || z < 0 || x > 65535 || z > 65535) return;
      api.a[n] = x; api.a[n + 1] = Math.round(y * api.grain); api.a[n + 2] = z; api.a[n + 3] = teinte * 16384 + ((h >>> 9) & 15) * 1024 + rang * 256 + Math.min(255, Math.round(t * 100)); api.n++;
      if (y < api.bas) api.bas = y; if (y > api.haut) api.haut = y;
    }
    function ton(X, Z) { return mele(Math.floor(X / 1400), Math.floor(Z / 1400)) % 100 < 58 ? 0 : 1; }      // orangé ou blanc, par grands quartiers
    /* les réverbères d’un pont : d’un côté dans la trame lointaine, de l’autre dans celle de près */
    function travee(p) {
      var n = p.ville ? Math.max(1, Math.round(p.L / 40)) : 0, c = api.loin ? 1 : 3, w = (p.l / 2 - 1.4) * (2 - c), i, r, u;
      for (i = 0; i < n; i++) { r = api.loin ? rangDe(i) : 0; if (r > api.trame) continue; u = ((i + c * .25) / n - .5) * p.L; poser(p.X + p.dx * u - p.dz * w, p.Z + p.dz * u + p.dx * w, 8.5, ton(p.X, p.Z), mele(Math.round(p.X), i * 4 + c), .98, r, tablier(p, u)); }
    }
    /* un réverbère au point (ex, ez) du quartier (repère du plan), s’il y a une ville autour et pas d’eau dessous */
    function lampe(ex, ez, h, seuil, t, rang) {
      var x, z, d; if (Math.abs(ex) > COTE / 2 || Math.abs(ez) > COTE / 2) return;
      deplier(q.cx + ex, q.cz + ez, q.cx + ex + q.dx, q.cz + ez + q.dz); q.dx = P.x - q.cx - ex; q.dz = P.z - q.cz - ez; x = P.x - O.x; z = P.z - O.z;
      d = M.densiteVille(x, z); if (d < seuil * .5 || passages.length && surPont(passages, P.x, P.z, 1)) return;
      d = (d * 2 + M.densiteVille(x + 170, z + 60) + M.densiteVille(x - 170, z - 60) + M.densiteVille(x - 60, z + 170) + M.densiteVille(x + 60, z - 170)) / 6;      // une maille bâtie toute seule n’éclaire pas les champs
      if ((h & 255) / 255 >= lisse(seuil * .6, seuil * 1.9, d) || Math.abs(P.x) < ZONE_X && Math.abs(P.z) < ZONE_Z || rive(x, z) < 4 || interdit(P.x, P.z)) return;
      poser(P.x, P.z, 8.5, ton(P.x, P.z), h, t, rang);
    }
    function rangDe(i) { return i & 1 ? 2 : i >> 1 & 1; }
    /* le long d’un bord du bloc : de (x, z) dans la direction (u, v), une lampe tous les « pas » mètres, à « cote » mètres de l’axe */
    function rangee(x, z, u, v, l, depart, pas, cote, alterne, graine, seuil, t) {
      var s, i = 0, c, h, bx, bz, k, r;
      for (s = depart; s < l; s += pas, i++) {
        r = api.loin ? rangDe(i + (graine >>> 5)) : 0; if (r > api.trame) continue;
        c = alterne && i & 1 ? -cote : cote; bx = x + u * s + v * c; bz = z + v * s + u * c; h = mele(graine & 65535, i * 7 + (graine >>> 16)); if (q.hb & 1) { k = bx; bx = bz; bz = k; }
        bx += q.m * BLOC; bz += q.n * BLOC; lampe(bx * q.ca - bz * q.sa, bx * q.sa + bz * q.ca, h, seuil, t, r);
      }
    }
    api.commencer = function (X0, Z0, loin, cran) { api.n = 0; api.bas = 1e9; api.haut = -1e9; api.X0 = X0; api.Z0 = Z0; api.loin = loin; api.grain = loin ? 4 : 8; api.trame = 2 - (cran || 0); };
    /* un bloc du quartier (I, J), le k-ième de 36 ; de loin : les avenues, les routes, quelques lampes des rues, jusqu’au rang « trame » ; de près : tout le reste */
    api.bloc = function (I, J, k) {
      var r, i, n, h, g, a, d;
      if (!k) { parcours(I, J, q); pistes = M.base && M.base.pistesPres ? M.base.pistesPres(q.cx, q.cz, 9500, 24) : []; sites = placesPres(q.cx, q.cz, 2300); passages = ponts.quartier(I, J); passages.forEach(travee); }
      if (!k && api.loin) for (g = 12, i = 0; g < COTE; g += 82, i++) if ((r = rangDe(i)) <= api.trame) { h = mele(q.h & 65535, g); lampe(g - COTE / 2, 5.9 - COTE / 2, h, .06, 1.12, r); lampe(5.9 - COTE / 2, g - COTE / 2, h ^ 0x5A5A, .06, 1.12, r); }
      q.m = k % 6 - 3; q.n = Math.floor(k / 6) - 3; q.hb = hachBloc(I, J, q.m, q.n); a = (q.m + .5) * BLOC; d = (q.n + .5) * BLOC;
      if (Math.abs(a * q.ca - d * q.sa) > COTE / 2 + 362 || Math.abs(a * q.sa + d * q.ca) > COTE / 2 + 362) return;
      if (api.loin) {
        rangee(0, 0, 1, 0, BLOC, 10, 80, 5.3, true, q.hb, .09, .98); rangee(0, 0, 0, 1, BLOC, 50, 80, 5.3, true, q.hb + 7, .09, .98);
        for (n = rangs(q.hb), a = serrer(q.hb >>> 3), r = 1; r < n; r++) rangee(0, limite(r, n, a), 1, 0, BLOC, 60 + (q.hb >>> r & 63), 172, 2.9, true, q.hb + 31 + r * 37, .22, .62);      // le tissu des rues, une lampe de loin en loin
        return;
      }
      rangee(0, 0, 1, 0, BLOC, 50, 80, 5.3, true, q.hb + 1, .11, .84); rangee(0, 0, 0, 1, BLOC, 10, 80, 5.3, true, q.hb + 2, .11, .84);
      rangee(0, 0, 1, 0, BLOC, 30, 40, -5.3, true, q.hb + 3, .16, .78); rangee(0, 0, 0, 1, BLOC, 30, 40, -5.3, true, q.hb + 4, .16, .78);
      n = rangs(q.hb); a = serrer(q.hb >>> 3);
      for (r = 0; r < n; r++) {
        d = limite(r, n, a); h = limite(r + 1, n, a) - d;
        if (r) rangee(0, d, 1, 0, BLOC, 24, 39, 2.9, true, q.hb + 11 + r, .15, .64);
        g = hachRang(q.hb, r); for (k = ilots(g), i = 1; i < k; i++) rangee(limite(i, k, serrer(g >>> 8)), d, 0, 1, h, h * .28, h * .44, 2.4, true, g + i, .20, .52);
      }
    };
    /* une lampe pour une maison sur trois (une sur huit dans les îlots serrés), sur sa façade ou côté cour : le tissu de la ville ; « s » : les maisons déjà posées de ce quartier */
    api.maisons = function (s) {
      var i, a, h, g, k, w, ca, sa, x, z; for (i = 0; i < s.n; i++) {
        a = i * 4; h = mele(s.a[a], s.a[a + 1]); if ((h & 1023) > (s.c[a] % 4 === 2 ? 130 : 368) || s.c[a] > 79 || s.c[a] % 4 === 1) continue;
        g = (h >>> 10 & 255) / 255; k = s.b[a + 2]; ca = COS[k]; sa = SIN[k]; k = (g - .5) * .7 * s.b[a]; w = (s.b[a + 1] / 2 + 1.2) * (h >>> 18 & 1 ? 1 : -1);
        x = s.X0 + s.a[a] / 8 + k * ca + w * sa; z = s.Z0 + s.a[a + 1] / 8 - k * sa + w * ca;
        if (!interdit(x, z)) poser(x, z, 2.5 + g * Math.min(9, s.b[a + 3] * .2), 2, h, .26 + .30 * g * (h % 101) / 100, 0, s.a[a + 2] / 8);
      }
    };
    return api;
  }
  /* uTrame : mètres par unité, puis 1 si la trame s’éclaircit avec la distance */
  var LAMPE_VS = 'attribute vec4 aL; uniform float uFeux; uniform vec2 uTrame; void feu(out vec3 p, out vec3 c, out float t, out float e) { p = aL.xyz * uTrame.x; float g = floor(aL.w / 16384.), h = mod(floor(aL.w / 1024.), 16.) / 15., r = mod(floor(aL.w / 256.), 4.), d = length(p + modelMatrix[3].xyz - dCam); t = mod(aL.w, 256.) * .01;' +
    ' c = g < .5 ? vec3(1., .62 + .086 * h, .29 + .078 * h) : g < 1.5 ? vec3(1., .84 + .063 * h, .63 + .118 * h) : vec3(1., .69 + .196 * h, .376 + .39 * h);' +
    ' vec2 v = smoothstep(vec2(5500., 11000.), vec2(8000., 15000.), vec2(d)) * uTrame.y; e = dNuit * modelMatrix[1][1] * (1. - smoothstep(.72, 1., d / uFeux)) * (1. + .8 * uTrame.y * smoothstep(2000., 5500., d)) * (r > 1.5 ? 1. - v.x : (r > .5 ? 1. - v.y : 1. + .6 * v.y) * (1. + .6 * v.x)); }';

  /* ================================================================== 7. la pièce du décor : ce qu’il faut autour de la caméra
     Les volumes semés restent en mémoire, rangés par morceaux d’un seizième de carré et, dans chacun, du plus gros au plus petit. La carte graphique
     n’en reçoit que deux listes, de près et de loin, refaites quelques fois par seconde : ce qui est dans le champ et assez grand pour se voir.
     Deux appels de dessin, presque aucun sommet perdu, et rien à créer ni à détruire en vol. */
  var POIDS = 4 * 1048576, MORCEAUX = 32;      // 16 morceaux, îlots entiers à part
  function creer(A) {
    var THREE = A.THREE, M = A.monde, O = A.origine, S = Semeur(A), F = null, rive = Rive(M), q = { total: 0, poses: 0, semis: 0 }, k;
    var K0 = A.q.bati, PLEIN = Math.min(22000, A.q.batiMax * 1.9), uK = { value: K0 }, uPres = { value: new THREE.Vector3(-1, 0, 0) }, uLoin = { value: new THREE.Vector3(0, 0, Math.min(14500, K0 * 42)) }, uFeux = { value: 4500 }, uHorizon = { value: 0 }, uNe = { value: 1 };
    var horloge = typeof performance !== 'undefined' && performance.now ? function () { return performance.now(); } : Date.now;
    /* quatre couches, chacune par carrés du plan des rues : les quartiers de près, les pavés lointains, les lampes des rues, celles des avenues.
       pas : quartiers par côté ; r : portée du moment ; poids et plus : ordre de construction (le plus petit d’abord) ; patience : secondes avant de se contenter de données grossières */
    var COUCHES = [
      { pas: 1, loin: false, lampes: false, e: new Map(), r: 0, poids: 1, plus: 0, patience: 5 },
      { pas: 2, loin: true, lampes: false, e: new Map(), r: 0, poids: .4, plus: 700, patience: 2 },
      { pas: 1, loin: false, lampes: true, e: new Map(), r: 0, poids: 1.1, plus: 400, patience: 5, mat: A.points('reverberes', LAMPE_VS, { uFeux: uFeux, uTrame: { value: new THREE.Vector2(.125, 0) } }, true) },
      { pas: 4, loin: true, lampes: true, e: new Map(), r: 0, poids: .25, plus: 900, patience: 1.5, mat: A.points('reverberes', LAMPE_VS, { uFeux: uHorizon, uTrame: { value: new THREE.Vector2(.25, 1) } }, true) }
    ];

    /* ---------- les listes : positions au quart de mètre de près (± 8 km), au demi-mètre au loin (± 16 km), dans un repère calé sur 512 m */
    var base = A.outils.geomBati(A), octets = 0;
    function liste(cap, dec, u, nom) {
      var l = { cap: cap, n: 0, dec: dec, demi: 4096 << dec, a: new Uint16Array(cap * 4), b: new Uint8Array(cap * 4), c: new Uint8Array(cap * 4), X0: 0, Z0: 0, g: null, m: null }, attr = [['iA', l.a, 4, 1], ['iB', l.b, 4, 1], ['iC', l.c, 4, 1]];
      l.b32 = new Uint32Array(l.b.buffer); l.c32 = new Uint32Array(l.c.buffer); octets += cap * 16;
      if (!u) { l.g = new THREE.InstancedBufferGeometry(); A.attributs(l.g, attr); return l; }
      l.g = A.instances(base, attr, 0);
      l.m = new THREE.Mesh(l.g, A.materiau(new THREE.MeshLambertMaterial(), { cle: 'bati-europe', vs: NQ_VS, vn: NQ_VN, vp: 'transformed = bPos;', fs: NQ_FS, fc: NQ_FC, fe: NQ_FE, u: { uK: uK, uBande: u, uNe: uNe, uPas: { value: (1 << dec) / 8 } } }));
      l.m.frustumCulled = false; l.m.matrixAutoUpdate = false; l.m.receiveShadow = true; l.m.name = nom; A.ajouter(l.m);
      return l;
    }
    COUCHES[0].liste = liste(Math.ceil(PLEIN * 1.2 / 1024) * 1024, 1, uPres, 'quartiers'); COUCHES[1].liste = liste(Math.ceil(PLEIN * .84 / 1024) * 1024, 2, uLoin, 'faubourgs');
    var ponts = Ponts(A); octets += ponts.octets;
    var avenues = A.outils.Maq && A.outils.altSolGL ? Avenues(A, ponts) : null; if (avenues) octets += avenues.octets;
    var sites = A.outils.Maq && A.outils.matMaq ? Monuments(A) : null;
    var auSol = A.q.ombres ? liste(8192, 0, null) : null;                                     // les maisons dont l’ombre se dessine

    /* ---------- le vivier : au plus 4 Mo, rendus et repris ; quand il est plein, le plus lointain cède sa place */
    var libres = [], borneP = 1e9;                                                            // borneP : au-delà, plus de place
    function neuf(lampes, cap) {
      var s = { cap: cap, lampes: lampes, n: 0, octets: cap * (lampes ? 8 : 16), a: new Uint16Array(cap * 4), X0: 0, Z0: 0, x0: 0, z0: 0, x1: 0, z1: 0, bas: 0, haut: 0 }, at;
      if (lampes) {
        s.g = new THREE.BufferGeometry(); at = new THREE.BufferAttribute(s.a, 4); s.g.setAttribute('position', at); s.g.setAttribute('aL', at); s.g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
        /* dessinées avant le couvert et les nuages (38 à 40) : vues de plus haut qu’eux, ils les cachent */
        s.m = new THREE.Points(s.g, COUCHES[3].mat); s.m.renderOrder = 35; s.m.matrixAutoUpdate = false; s.m.visible = false; s.m.name = 'lampes d’Europe'; A.ajouter(s.m);
      } else {
        s.b = new Uint8Array(cap * 4); s.c = new Uint8Array(cap * 4); s.b32 = new Uint32Array(s.b.buffer); s.c32 = new Uint32Array(s.c.buffer);
        s.debut = new Uint16Array(MORCEAUX + 1); s.cumul = new Uint16Array(MORCEAUX * RANGS); s.boite = new Float32Array(MORCEAUX * 6); s.octets += MORCEAUX * (RANGS * 2 + 26);
      }
      octets += s.octets;
      return s;
    }
    function jeter(s) { octets -= s.octets; if (s.m) { A.groupe.remove(s.m); s.g.dispose(); } }
    function rendre(e) { if (e.s) { if (e.s.m) e.s.m.visible = false; e.s.n = 0; libres.push(e.s); e.s = null; sale = true; } }
    /* ce qui cède sa place d’abord : le plus lointain ; les lampes des villes au loin comptent pour trois fois plus proches, c’est elles qu’on voit la nuit */
    function recul(e) { return e.couche === 3 ? e.d * .33 : e.d; }
    function deborde(o) { return octets + (sites ? sites.octets : 0) + o > POIDS; }
    /* fait de la place : une géométrie libre, à défaut ce qu’il y a de plus reculé au-delà de d ; faux si tout est pris par plus proche */
    function ceder(d) {
      var pire = null, c; if (libres.length) { jeter(libres.pop()); return true; }
      for (c = 0; c < 4; c++) COUCHES[c].e.forEach(function (e) { if (e.s && (!pire || recul(e) > recul(pire))) pire = e; });
      if (!pire || recul(pire) <= d) return false;
      borneP = Math.min(borneP, recul(pire)); rendre(pire); COUCHES[pire.couche].e['delete'](pire.cle); return true;
    }
    /* une place pour n volumes (ou lampes) à d mètres, taillée au plus juste, reprise au vivier s’il en a une à peu près à la taille ; null s’il n’y en a pas */
    function prendre(lampes, n, d) {
      var i, k = n < 1024 ? 128 : n < 4096 ? 256 : 512, cap = Math.min(Math.ceil(Math.max(n, 1) / k) * k, lampes ? CAPL : CAP);
      for (;;) {
        for (k = -1, i = 0; i < libres.length; i++) if (libres[i].lampes === lampes && libres[i].cap >= n && libres[i].cap <= cap * 1.3 + 128 && (k < 0 || libres[i].cap < libres[k].cap)) k = i;
        if (k >= 0) return libres.splice(k, 1)[0];
        if (!deborde(cap * (lampes ? 8 : 16) + 4096)) return neuf(lampes, cap);
        if (!ceder(d)) return null;
      }
    }

    /* ---------- que construire ensuite */
    var rideau = false, manque = false;                                                       // rideau baissé, le temps du décor ne passe pas ; manque : des maisons proches attendent encore le sol fin
    function etat(e) {                                                                       // 2 : le sol le plus fin est là ; 1 : du plus grossier, 0 : rien encore
      var i, x, z, v, r = 2, nv = 0;
      for (i = 0; i < 10; i += 2) {
        x = e.p[i] - O.x; z = e.p[i + 1] - O.z; v = S.niveau(x, z); if (v < 0) return 0;
        if (v > nv) nv = v; if (M.solPret && !M.solPret(x, z)) r = 1;
      }
      e.nv = nv; if (r < 2 || !A.terrains || !A.terrains.pret) return r;
      /* un aéroport par ici : son plan n’est lu qu’à l’approche ; d’ici là, on ne sait pas encore où ne pas bâtir */
      for (i = 0; i < e.aero.length; i++) { x = e.aero[i].x - O.x - A.cam.x; z = e.aero[i].z - O.z - A.cam.z; if (x * x + z * z > 2.4e8) return 1; }
      v = COTE * COUCHES[e.couche].pas * .64; return A.terrains.pret(e.p[0] - O.x - v, e.p[1] - O.z - v, e.p[0] - O.x + v, e.p[1] - O.z + v) ? 2 : 1;
    }
    function creerElement(c, i, j, cle) {
      var C = COTE * c.pas, k, p = new Float64Array(10);
      for (k = 0; k < 5; k++) { deplier((i + (k ? k & 1 ? .12 : .88 : .5)) * C, (j + (k ? k < 3 ? .12 : .88 : .5)) * C); p[k * 2] = P.x; p[k * 2 + 1] = P.z; }
      for (k = 0; k < 5 && Math.abs(p[k * 2]) < ZONE_X - 700 && Math.abs(p[k * 2 + 1]) < ZONE_Z - 700;) k++;       // tout entier dans la zone détaillée : rien à y faire
      return { couche: COUCHES.indexOf(c), i: i, j: j, cle: cle, p: p, aero: k < 5 && M.base && M.base.pres ? M.base.pres(p[0], p[1], C * .71 + 3000, 9).map(function (l) { return l.a; }).filter(function (a) { return !a.zone; }) : [], d: 0, s: null, pose: k > 4, fini: k > 4, sobre: 0, voulu: 0, niv: 99, nv: 99, ne: A.t, apres: 0, naiss: 0, etat: 0 };
    }
    /* ce qui ne se verrait pas d’ici n’est pas semé (« sobre ») : les maisons des îlots serrés, les îlots entiers, les lampes que leur distance éteint ; k : une marge, pour ne pas refaire à chaque pas */
    function sobre(e, k) {
      if (e.couche > 1) return e.couche === 2 || e.d < 7600 + 1400 * k ? 0 : e.d < 14600 + 1400 * k ? 1 : 2;
      return (e.couche ? e.d / 36 : Math.sqrt(e.d * e.d + hSol * hSol) / T0) > (1.06 + .14 * k) * uK.value ? 1 : 0;
    }
    function clefDe(i, j) { return (j + 8192) * 16384 + i + 8192; }
    function chercher(vite) {
      var p = plier(A.cam.x + O.x, A.cam.z + O.z), px = p.x, pz = p.z, note, md = 1e9, choix = null, k, c, C, r, i, j, dx, dz, d, e, cle, v, i0, i1, j1, refaire; manque = false;
      for (k = 0; k < 4; k++) {
        c = COUCHES[k]; if (c.r <= 0) continue;
        C = COTE * c.pas; r = Math.min(c.r * 1.06, k === 3 ? borneP * 3 : borneP); i0 = Math.floor((px - r) / C); i1 = Math.floor((px + r) / C); j1 = Math.floor((pz + r) / C);
        for (j = Math.floor((pz - r) / C); j <= j1; j++) for (i = i0; i <= i1; i++) {
          dx = Math.max(i * C - px, 0, px - (i + 1) * C); dz = Math.max(j * C - pz, 0, pz - (j + 1) * C); d = Math.sqrt(dx * dx + dz * dz); if (d > r) continue;
          note = d * c.poids + c.plus; if (note >= md) continue;
          cle = clefDe(i, j); e = c.e.get(cle); if (!e) { e = creerElement(c, i, j, cle); c.e.set(cle, e); }
          e.d = d; refaire = e.sobre > sobre(e, 0) || e.s !== null && borneP < 1e8 && (k > 2 ? e.voulu < sobre(e, 1) : !k && e.voulu < sobre(e, 3));      // trop peu semé pour cette distance ; ou trop, quand la place manque
          if (!refaire) { if (e.fini || A.t < e.apres - (rideau ? .4 : 0)) continue; if (e.pose) { note += 2500; if (note >= md) continue; } }
          if (k === 2 && d < COUCHES[0].r && !((v = COUCHES[0].e.get(cle)) && v.pose)) continue;      // les lampes des maisons attendent les maisons
          v = etat(e);
          if (!v || v < 2 && !refaire && (e.pose ? e.nv >= e.niv : !vite && A.t - e.ne < c.patience && !(rideau && (k || d > 2500)))) { if (v && !e.pose) manque = true; e.apres = A.t + .3; continue; }
          e.etat = v; md = note; choix = e;
        }
      }
      return choix;
    }

    /* ---------- construire, par tranches */
    var job = null, unQuartier = parcours(0, 0), hSol = 0;                                    // hSol : hauteur de la caméra au-dessus du plus haut toit d’alentour
    function commencer(e) {
      var c = COUCHES[e.couche], i, j, l = [];
      for (j = 0; j < c.pas; j++) for (i = 0; i < c.pas; i++) l.push({ I: e.i * c.pas + i, J: e.j * c.pas + j, c: null });
      job = { e: e, c: c, l: l, k: 0, b: 0, pret: false, etat: e.etat, niv: e.nv, sobre: sobre(e, 1) };
      if (c.lampes && !F) F = Allumeur(A, ponts);
    }
    /* avance le travail en cours jusqu’à « fin » ; rend vrai quand il est posé */
    function avancer(fin, max) {
      var j = job, e = j.e, l, n0 = S.n, k, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      if (!j.pret) {
        while (j.k < j.l.length) {
          l = j.l[j.k++];
          if (j.c.lampes) { bord(l); } else l.c = S.lieu(l.I, l.J);
          if (j.k < j.l.length && horloge() > fin) return false;
        }
        for (k = 0; k < j.l.length; k++) { l = j.l[k].c; x0 = Math.min(x0, l.x0); z0 = Math.min(z0, l.z0); x1 = Math.max(x1, l.x1); z1 = Math.max(z1, l.z1); }
        j.x0 = x0; j.z0 = z0; j.x1 = x1; j.z1 = z1; j.X0 = Math.floor(x0 / 64) * 64 - 128; j.Z0 = Math.floor(z0 / 64) * 64 - 128; j.k = 0; j.pret = true;
        (j.c.lampes ? F : S).commencer(j.X0, j.Z0, j.c.loin, j.sobre); if (!j.c.lampes) parcours(j.l[0].I, j.l[0].J, unQuartier); n0 = 0;
        if (horloge() > fin) return false;
      }
      while (j.k < j.l.length) {
        l = j.l[j.k];
        if (j.c.lampes) {
          if (l.c.max > .03) while (j.b < 36) { F.bloc(l.I, l.J, j.b++); if (!(j.b & 3) && horloge() > fin) return false; }
          j.b = 0; if (!j.c.loin && (k = COUCHES[0].e.get(e.cle)) && k.s) F.maisons(k.s);
        } else if (!S.semer(l.c, unQuartier, max - S.n + n0, horloge, fin)) return false;
        if (++j.k < j.l.length && !j.c.lampes) parcours(j.l[j.k].I, j.l[j.k].J, unQuartier);
      }
      poser(j); job = null;
      return true;
    }
    /* pour les lampes : étendue au sol d’un quartier et densité la plus forte, relevées à la va-vite */
    function bord(l) {
      var c = l.c = { x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9, max: 0 }, i, j, x, z;
      for (j = 0; j < 9; j++) for (i = 0; i < 9; i++) {
        if (i && j && i < 8 && j < 8) { x = c.x0 + (c.x1 - c.x0) * i / 8; z = c.z0 + (c.z1 - c.z0) * j / 8; } else { deplier((l.I + i / 8) * COTE, (l.J + j / 8) * COTE); x = P.x; z = P.z; c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.z0 = Math.min(c.z0, z); c.z1 = Math.max(c.z1, z); }
        c.max = Math.max(c.max, M.densiteVille(x - O.x, z - O.z));
      }
      c.x0 -= 30; c.z0 -= 30; c.x1 += 30; c.z1 += 30;
    }
    /* le travail fini passe dans le vivier, trié par morceau puis du plus gros volume au plus petit */
    var rang = new Uint16Array(MORCEAUX * RANGS), qui = new Uint16Array(CAP);
    function poser(j) {
      var e = j.e, L = j.c.lampes, X = L ? F : S, n = X.n, s = null, i, k, t, u, w, x, z, y, ex, b, lx = 4 / (j.x1 - j.x0), lz = 4 / (j.z1 - j.z0);
      if (j.c.e.get(e.cle) !== e) return;                                                     // trop loin maintenant : oublié en chemin
      if (n && !(s = prendre(L, n, recul(e)))) { borneP = Math.min(borneP, Math.max(900, recul(e))); e.apres = A.t + 6; return; }
      rendre(e); e.s = s;
      if (s) {
        s.n = n; s.X0 = j.X0; s.Z0 = j.Z0; s.x0 = j.x0; s.z0 = j.z0; s.x1 = j.x1; s.z1 = j.z1; s.bas = X.bas; s.haut = X.haut;
        if (L) {
          s.a.set(X.a.subarray(0, n * 4)); s.g.setDrawRange(0, n); A.envoi(s.g.attributes.aL, n * 4); s.m.material = j.c.mat;
          b = s.g.boundingSphere; x = s.x1 - s.x0; z = s.z1 - s.z0; y = s.haut - s.bas; b.center.set((s.x0 + s.x1) / 2 - s.X0, (s.bas + s.haut) / 2, (s.z0 + s.z1) / 2 - s.Z0); b.radius = Math.sqrt(x * x + y * y + z * z) / 2 + 12; caler(s);
        } else {
          rang.fill(0);
          for (i = 0; i < n; i++) { u = i * 4; k = Math.min(3, Math.max(0, Math.floor((X.a[u] / 8 + j.X0 - j.x0) * lx))) + 4 * Math.min(3, Math.max(0, Math.floor((X.a[u + 1] / 8 + j.Z0 - j.z0) * lz))); if (X.c[u] % 4 === 3) k += 16; rang[(qui[i] = k * RANGS + RANGS - 1 - X.cle[i])]++; }
          for (t = 0, k = 0; k < MORCEAUX; k++) for (s.debut[k] = t, i = 0; i < RANGS; i++) { u = rang[k * RANGS + i]; rang[k * RANGS + i] = t; t += u; s.cumul[(k + 1) * RANGS - 1 - i] = t - s.debut[k]; }
          s.debut[MORCEAUX] = t; for (k = 0; k < MORCEAUX * 6; k++) s.boite[k] = k % 6 < 2 || k % 6 === 4 ? 1e9 : -1e9;
          for (i = 0; i < n; i++) {
            t = rang[qui[i]]++ * 4; u = i * 4; b = Math.floor(qui[i] / RANGS) * 6; for (w = 0; w < 4; w++) { s.a[t + w] = X.a[u + w]; s.b[t + w] = X.b[u + w]; s.c[t + w] = X.c[u + w]; }
            x = s.a[t] / 8; z = s.a[t + 1] / 8; y = s.a[t + 2] / 8; ex = Math.max(s.b[t], s.b[t + 1]) * .71; w = y + s.b[t + 3] / 2 + ((s.c[t] >> 2) & 3 ? comble(s.b[t + 1], s.c[t + 3] >> 5) : 0); y -= s.c[t] % 4 === 3 ? 25 : s.c[t + 2] / 4;
            if (x - ex < s.boite[b]) s.boite[b] = x - ex; if (z - ex < s.boite[b + 1]) s.boite[b + 1] = z - ex; if (x + ex > s.boite[b + 2]) s.boite[b + 2] = x + ex; if (z + ex > s.boite[b + 3]) s.boite[b + 3] = z + ex; if (y < s.boite[b + 4]) s.boite[b + 4] = y; if (w > s.boite[b + 5]) s.boite[b + 5] = w;
          }
        }
      }
      if (!L) { e.naiss = saut > 0 || A.rapide || e.pose ? 1 : 0; sale = true; }
      if (!e.couche && (k = COUCHES[2].e.get(e.cle)) && k.pose) k.fini = false;                 // les maisons ont changé : leurs lampes aussi
      e.pose = true; e.fini = j.etat === 2; e.niv = j.niv; e.voulu = j.sobre; e.sobre = (L ? n : S.omis) ? j.sobre : 0; e.apres = A.t + .5;
    }
    function caler(s) { var t = s.m.matrix.elements; t[12] = s.X0 - O.x; t[14] = s.Z0 - O.z; s.m.matrixWorld.copy(s.m.matrix); s.m.matrixWorldNeedsUpdate = true; }

    /* ---------- dresser les listes : par morceau, combien de volumes se voient d’ici, avec un peu d’avance sur ce que la caméra fera d’ici la prochaine fois */
    var frustum = new THREE.Frustum(), mt4 = new THREE.Matrix4(), AVANCE = 60, sale = true, plein = false, vague = false, fait = { x: 1e9, y: 0, z: 0, uK: 0, B: 0, t: 0, p: 0, e: new Float64Array(6) };
    function ranger(e, l, loin) {
      var s = e.s, cx = A.cam.x + O.x - s.X0, cy = A.cam.y, cz = A.cam.z + O.z - s.Z0, uk = uK.value * 1.04, B = uPres.value.y, k, b, bo = s.boite, n, dx, dz, dy, d, D, P = frustum.planes, i, f, t, r, x, y, z, p, ox = (s.X0 - l.X0) * 8 >> l.dec, oz = (s.Z0 - l.Z0) * 8 >> l.dec, ne = e.naiss < 1 ? 32768 : 0;
      for (k = 0; k < MORCEAUX; k++) {
        n = s.debut[k + 1] - s.debut[k]; if (!n) continue;
        b = k * 6; dx = Math.max(bo[b] - cx, 0, cx - bo[b + 2]); dz = Math.max(bo[b + 1] - cz, 0, cz - bo[b + 3]); dy = Math.max(bo[b + 4] - cy, 0, cy - bo[b + 5]); d = Math.sqrt(dx * dx + dz * dz);
        if (d > (loin ? uLoin.value.z : B) + AVANCE) continue;
        if (loin) {                                                                           // tout entier dans le cercle où les maisons sont une à une : rien
          x = Math.max(cx - bo[b], bo[b + 2] - cx); z = Math.max(cz - bo[b + 1], bo[b + 3] - cz); D = Math.sqrt(x * x + z * z); if (k > 15) { y = Math.max(cy - bo[b + 4], bo[b + 5] - cy); if (Math.sqrt(D * D + y * y) < .55 * T0 * uK.value - AVANCE) continue; } else if (D < B - AVANCE) continue;
        }
        d = Math.sqrt(d * d + dy * dy) - AVANCE; if (d > 0) n = s.cumul[k * RANGS + clef(d / uk)]; if (!n) continue;
        x = (bo[b] + bo[b + 2]) / 2; y = (bo[b + 4] + bo[b + 5]) / 2; z = (bo[b + 1] + bo[b + 3]) / 2; dx = bo[b + 2] - x; dy = bo[b + 5] - y; dz = bo[b + 3] - z; r = Math.sqrt(dx * dx + dy * dy + dz * dz) * 1.07 + AVANCE + Math.max(0, d) * .07; x += s.X0 - O.x; z += s.Z0 - O.z;
        for (i = 0; i < 6; i++) { p = P[i]; if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant < -r) break; }
        if (i < 6 || bo[b] + s.X0 < l.X0 || bo[b + 1] + s.Z0 < l.Z0 || bo[b + 2] + s.X0 > l.X0 + (l.demi << 1) || bo[b + 3] + s.Z0 > l.Z0 + (l.demi << 1)) continue;
        if (l.n + n > l.cap) { plein = true; n = l.cap - l.n; }
        for (i = s.debut[k], f = i + n, t = l.n; i < f; i++, t++) {
          l.a[t * 4] = (s.a[i * 4] >> l.dec) + ox; l.a[t * 4 + 1] = (s.a[i * 4 + 1] >> l.dec) + oz; l.a[t * 4 + 2] = s.a[i * 4 + 2] + ne; l.a[t * 4 + 3] = s.a[i * 4 + 3]; l.b32[t] = s.b32[i]; l.c32[t] = s.c32[i];
        }
        l.n = t;
      }
    }
    function dresser(camera) {
      var c = A.cam, w = camera.matrixWorld.elements, i, l, naitre = false;
      mt4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(mt4);
      if (!vague) for (i = 0; i < 2; i++) COUCHES[i].e.forEach(function (e) { if (e.s && !e.naiss) { e.naiss = .5; naitre = true; } });      // les nouveaux venus montent ensemble
      if (naitre) { vague = true; uNe.value = 0; }
      for (plein = false, q.total = 0, i = 0; i < 2; i++) {
        l = COUCHES[i].liste; l.n = 0; l.X0 = Math.floor((c.x + O.x) / 512) * 512 - l.demi; l.Z0 = Math.floor((c.z + O.z) / 512) * 512 - l.demi;
        COUCHES[i].e.forEach(function (e) { if (e.s && e.naiss) ranger(e, l, i); });
        l.g.instanceCount = l.n; l.m.visible = l.n > 0; q.total += l.n; caler(l); if (l.n) { A.envoi(l.g.attributes.iA, l.n * 4); A.envoi(l.g.attributes.iB, l.n * 4); A.envoi(l.g.attributes.iC, l.n * 4); }
      }
      fait.x = c.x; fait.y = c.y; fait.z = c.z; fait.uK = uK.value; fait.B = uPres.value.y; fait.t = A.t; fait.p = camera.projectionMatrix.elements[5]; for (i = 0; i < 3; i++) { fait.e[i] = w[i]; fait.e[i + 3] = w[i + 8]; } sale = false;
    }
    function perime(camera) {
      var c = A.cam, w = camera.matrixWorld.elements, i, d = 0; if (sale || A.t - fait.t > .8) return true;
      if (Math.abs(c.x - fait.x) + Math.abs(c.y - fait.y) + Math.abs(c.z - fait.z) > 45 || Math.abs(uK.value / fait.uK - 1) > .03 || Math.abs(uPres.value.y - fait.B) > 45 || Math.abs(camera.projectionMatrix.elements[5] / fait.p - 1) > .03) return true;
      for (i = 0; i < 3; i++) d += Math.pow(w[i] - fait.e[i], 2) + Math.pow(w[i + 8] - fait.e[i + 3], 2);
      return d > .003;                                                                        // la caméra a tourné de 3°
    }

    /* ---------- à chaque image */
    var mort = false, repos = 0, saut = 12, ax = 1e9, az = 1e9, solX = 1e9, solZ = 1e9, solHaut = 0;
    /* le sol le plus haut à 2 km à la ronde : au-dessus de lui, plus la caméra est haute, moins il faut de quartiers de près */
    function relever(c) {
      var i, h = -1e9; if (Math.abs(c.x - solX) + Math.abs(c.z - solZ) < 250) return solHaut;
      solX = c.x; solZ = c.z; for (i = 0; i < 9; i++) h = Math.max(h, M.hauteur(c.x + (i % 3 - 1) * 1500, c.z + (Math.floor(i / 3) - 1) * 1500));
      return (solHaut = Math.max(0, h));
    }
    function portees() {                                                                      // jusqu’où bâtir, d’ici : le cercle où une sphère centrée sur la caméra coupe le sol
      var h = hSol = Math.max(0, A.cam.y - relever(A.cam) - 40), R = Math.min(5200, (12.7 - 2.4 * lisse(900, 2600, h)) * uK.value), B = h < R ? Math.sqrt(R * R - h * h) : 0;
      uPres.value.y = uLoin.value.x = B; COUCHES[0].r = B > 200 ? B + 250 : 0; COUCHES[1].r = uLoin.value.z; RUES.uniformes.uPortee.value = 9.5 * uK.value;
      COUCHES[2].r = A.nuit > .02 && h < uFeux.value ? Math.sqrt(uFeux.value * uFeux.value - h * h) : 0; COUCHES[3].r = A.nuit > .02 ? 24000 : 0;
      if (job && !COUCHES[job.e.couche].r) job = null;
    }
    /* les lampes lointaines s’éteignent peu à peu avant le premier carré qui manque : ni bord droit dans la nuit, ni carré qui s’allume d’un coup */
    function horizon(dt) {
      var c = COUCHES[3], C = COTE * c.pas, p, i, j, i0, i1, j1, e, dx, dz, d = 25000; if (!c.r) { uHorizon.value = 0; return; }
      p = plier(A.cam.x + O.x, A.cam.z + O.z); i0 = Math.floor((p.x - d) / C); i1 = Math.floor((p.x + d) / C); j1 = Math.floor((p.z + d) / C);
      for (j = Math.floor((p.z - d) / C); j <= j1; j++) for (i = i0; i <= i1; i++) {
        if ((e = c.e.get(clefDe(i, j))) && e.pose) continue;
        dx = Math.max(i * C - p.x, 0, p.x - (i + 1) * C); dz = Math.max(j * C - p.z, 0, p.z - (j + 1) * C); d = Math.min(d, Math.sqrt(dx * dx + dz * dz));
      }
      d = Math.max(1, d - 300); uHorizon.value = dt > 1 ? d : borne(d, uHorizon.value - 30000 * dt, uHorizon.value + 9000 * dt);
    }
    function batir(fin, reste, vite) {                                                        // jusqu’à l’heure dite, « reste » maisons au plus ; vrai : plus rien à construire d’ici
      var c, e, n0;
      while (reste > 0 && horloge() < fin) {
        if (!job) { if (!vite && !rideau && ++repos < 5) break; repos = 0; e = chercher(vite); if (!e) return true; repos = 9; commencer(e); }
        c = job.c; n0 = job.pret ? S.n : 0; avancer(fin, reste); if (!c.lampes) reste -= S.n - n0;
      }
      return false;
    }
    function majSites(vite) { if (sites) { sites.maj(vite); while (deborde(0) && ceder(0)); } }                 // des monuments viennent d’arriver : les 4 Mo tiennent toujours
    /* rideau baissé : la ville et ses lampes sont là quand il se lève. Trois secondes pour que le sol fin et les plans d’aéroport arrivent ; ensuite, avec ce qu’il y a */
    q.attendre = function () {
      var debut = horloge();
      return new Promise(function (ok) {
        (function suite() {
          var t = horloge(), vite = t > debut + 3000, fini = mort || t > debut + 8000;
          if (!fini) {
            rideau = true; portees(); fini = batir(t + 25, 1e9, vite) && !(manque && !vite); ponts.maj(true); if (avenues) avenues.maj(hSol, true); majSites(true); rideau = false;
            if (fini) { saut = 0; ax = A.cam.x + O.x; az = A.cam.z + O.z; }                   // tout est là : le vol commence sans hâte
          }
          if (fini) ok(); else setTimeout(suite, manque ? 20 : 0);
        })();
      });
    };
    q.maj = function (dt, camera, tout) {
      var cam = A.cam, t0 = horloge(), vite, k, c, max, d, tours = 0;
      if (Math.abs(cam.x + O.x - ax) + Math.abs(cam.z + O.z - az) > 3000) { saut = 25; borneP = 1e9; }      // arrivée ailleurs d’un coup : la ville se construit en quelques images
      ax = cam.x + O.x; az = cam.z + O.z; vite = !!(tout || A.rapide || saut > 0); saut--; if (tout) dt = 2;
      borneP = Math.min(1e9, borneP + dt * (octets < POIDS * .93 || libres.length ? 150 : 0)); if (borneP > 30000) borneP = 1e9;
      portees(); batir(t0 + (tout ? 900 : vite ? 40 : avenues && avenues.reste ? .5 : 1.3), vite ? 1e9 : 860, vite);      // un îlot entamé se termine : 900 maisons au plus
      horizon(saut >= 0 ? 2 : dt);
      for (q.poses = 0, k = 0; k < 4; k++) {
        c = COUCHES[k];
        c.e.forEach(function (x, cle) {
          var a = Math.max(x.p[0] - O.x - cam.x, cam.x - x.p[0] + O.x), b = Math.max(x.p[1] - O.z - cam.z, cam.z - x.p[1] + O.z), s = x.s;
          x.d = Math.max(0, Math.sqrt(a * a + b * b) - COTE * c.pas * .6);
          if ((x.d > c.r * 1.25 + 1800 || c.lampes && !c.r) && !(job && job.e === x)) { rendre(x); c.e['delete'](cle); return; }
          if (!s) return; q.poses += s.n;
          if (c.lampes) { a = Math.max(s.x0 - O.x - cam.x, 0, cam.x - s.x1 + O.x); b = Math.max(s.z0 - O.z - cam.z, 0, cam.z - s.z1 + O.z); d = c.loin ? uHorizon.value : uFeux.value; s.m.visible = c.r > 0 && a * a + b * b < d * d; }
        });
      }
      if (vague && (uNe.value = Math.min(1, uNe.value + dt * .9)) >= 1) { vague = false; sale = true; q.semis++; for (k = 0; k < 2; k++) COUCHES[k].e.forEach(function (x) { if (x.naiss) x.naiss = 1; }); }
      ponts.maj(vite);
      if (avenues) avenues.maj(hSol, vite);
      majSites(vite);
      max = PLEIN; if (A.eveil && A.batiments) max *= Math.max(.35, 1 - (A.batiments.total || 0) / A.q.batiMax);
      do {
        if (tout || perime(camera)) dresser(camera);
        d = borne(uK.value * Math.pow(max / Math.max(plein ? q.total * 1.6 : q.total, 500), .4), K0 * .5, K0 * 1.25);
        uK.value += (d - uK.value) * Math.min(1, dt * (d < uK.value ? 2.6 : .7));             // trop chargé : on allège vite ; de la marge : on regarnit doucement
      } while (tout && ++tours < 6);
    };

    /* ---------- l’origine du repère vient d’avancer : tout est rangé en absolu, il suffit de reposer les maillages */
    q.deplacer = function (dx, dz) {
      var k; RUES.caler(O); solX -= dx; solZ -= dz; fait.x -= dx; fait.z -= dz;
      ponts.deplacer(); if (avenues) avenues.deplacer();
      if (sites) sites.deplacer();
      for (k = 0; k < 4; k++) if (COUCHES[k].lampes) COUCHES[k].e.forEach(function (e) { if (e.s) caler(e.s); }); else caler(COUCHES[k].liste);
    };

    /* ---------- ce que les autres pièces demandent : f(s, premier, dernier) pour chaque morceau de maisons qui touche ce rectangle local */
    function pres(xa, za, xb, zb, f) {
      COUCHES[0].e.forEach(function (e) {
        var s = e.s, k, b, bo; if (!s || e.naiss < 1 || s.x0 - O.x > xb + 60 || s.x1 - O.x < xa - 60 || s.z0 - O.z > zb + 60 || s.z1 - O.z < za - 60) return;
        for (bo = s.boite, k = 0; k < 16; k++) if (s.debut[k + 1] > s.debut[k]) { b = k * 6; if (bo[b] + s.X0 - O.x < xb && bo[b + 2] + s.X0 - O.x > xa && bo[b + 1] + s.Z0 - O.z < zb && bo[b + 3] + s.Z0 - O.z > za) f(s, s.debut[k], s.debut[k + 1], bo[b + 5]); }
      });
    }
    q.carres = function (xa, za, xb, zb, f) {                                                 // maisons dont l’ombre peut tomber là : une seule liste, valable jusqu’au prochain appel
      var l = auSol, x0 = xa + O.x, z0 = za + O.z, x1 = xb + O.x, z1 = zb + O.z;
      if (A.eveil && A.batiments) A.batiments.carres(xa, za, xb, zb, f);
      if (!l) return;
      l.n = 0; l.X0 = Math.floor(x0 / 64) * 64; l.Z0 = Math.floor(z0 / 64) * 64;
      pres(xa, za, xb, zb, function (s, i, n) {
        for (var ox = s.X0 - l.X0, oz = s.Z0 - l.Z0, x, z, t = l.n; i < n && t < l.cap; i++) {
          x = s.a[i * 4] / 8 + ox; z = s.a[i * 4 + 1] / 8 + oz; if (x < 0 || z < 0 || x > x1 - l.X0 || z > z1 - l.Z0) continue;
          l.a[t * 4] = x * 8; l.a[t * 4 + 1] = z * 8; l.a[t * 4 + 2] = s.a[i * 4 + 2]; l.a[t * 4 + 3] = s.a[i * 4 + 3]; l.b32[t] = s.b32[i]; l.c32[t] = s.c32[i]; l.n = ++t;
        }
      });
      if (l.n) { A.envoi(l.g.attributes.iA, l.n * 4); A.envoi(l.g.attributes.iB, l.n * 4); A.envoi(l.g.attributes.iC, l.n * 4); f(l.g, l.X0 - O.x, l.Z0 - O.z, l.n); }
    };
    q.ombres = function (x, z, R, f) { if (sites) sites.ombres(x + O.x, z + O.z, R, f); };       // les monuments, couchés au sol avec leurs propres triangles : f(géométrie, false, x, z du repère)
    q.parcourir = function (xa, za, xb, zb, f) {
      var x, z, n;
      if (A.eveil && A.batiments) A.batiments.parcourir(xa, za, xb, zb, f);
      pres(xa, za, xb, zb, function (s, i, n) {
        var ox = s.X0 - O.x, oz = s.Z0 - O.z;
        for (i *= 4, n *= 4; i < n; i += 4) { x = ox + s.a[i] / 8; z = oz + s.a[i + 1] / 8; if (x > xa - 60 && x < xb + 60 && z > za - 60 && z < zb + 60 && s.c[i] < 80) f(x, z, s.b[i] / 2, s.b[i + 1] / 2, s.b[i + 2] * Math.PI / 256, i >> 2); }
      });
      placesPres((xa + xb) / 2 + O.x, (za + zb) / 2 + O.z, Math.max(xb - xa, zb - za) / 2).forEach(function (o) { f(o.X - O.x, o.Z - O.z, o.libre * .8, o.libre * .8, 0, 0); });
      if (Math.abs((xa + xb) / 2 + O.x) < ZONE_X && Math.abs((za + zb) / 2 + O.z) < ZONE_Z) return;
      for (z = za + 16; z < zb + 16; z += 32) for (n = 0, x = xa + 16; x < xb + 48; x += 32) {      // un fleuve recousu : rien n’y pousse
        if (x < xb + 16 && M.distRivage(x, z) > 0 && rive(x, z) < 12) n++; else if (n) { f(x - 16 * (n + 1), z, 16 * n, 17, 0, 0); n = 0; }
      }
    };
    q.densite = function (x, z) {                                                             // bâtiments par maille de 256 m
      if (A.eveil && A.batiments && Math.abs(x) < ZONE_X && Math.abs(z) < ZONE_Z) return A.batiments.densite(x, z);
      return parKm2(M.densiteVille(x, z)) * .0655;
    };
    q.pret = function (xa, za, xb, zb) {
      var k, p, e; for (k = 0; k < 5; k++) {
        p = plier((k === 4 ? (xa + xb) / 2 : k & 1 ? xb : xa) + O.x, (k === 4 ? (za + zb) / 2 : k & 2 ? zb : za) + O.z); e = COUCHES[0].e.get(clefDe(Math.floor(p.x / COTE), Math.floor(p.z / COTE)));
        if (!e || !e.pose || e.sobre) return false;
      }
      return true;
    };
    /* le plan de cet aéroport a changé : autour de lui, maisons et lampes se refont */
    q.refaire = function (id) { COUCHES.forEach(function (c) { c.e.forEach(function (e) { if (e.aero.some(function (a) { return a.id === id; })) { e.fini = false; e.apres = 0; } }); }); };
    var SR = {};
    q.rue = function (x, z) { var v = M.densiteVille(x, z), s = lireRue(x + O.x, z + O.z, SR, v > .25 ? 0 : v > .05 ? 2 : 3); return s.d - s.demi; };

    /* ---------- collisions : une sphère contre les murs et le vrai toit de chaque maison du morceau survolé */
    var resQ = { type: 'immeuble', haut: 0 };
    function toitEn(s, a, u, w) {                                                             // hauteur du toit en (u, w), repère du bâtiment, au-dessus de son pied
      var L = s.b[a] / 2, l = s.b[a + 1] / 2, H = s.b[a + 3] / 2, t = (s.c[a] >> 2) & 3, m; if (!t) return H;
      m = comble(l * 2, s.c[a + 3] >> 5); return H + m * Math.max(0, Math.min(1 - w / l, t > 1 ? (L - u) / Math.min(l, L) : 1));
    }
    q.obstacle = function (x, y, z, r) {
      var touche = null;
      pres(x - r, z - r, x + r, z + r, function (s, i, n, haut) {
        var X, Z, dx, dz, ca, sa, u, w, eu, ew, f, d, g;
        if (touche || y - r > haut) return;
        X = x + O.x - s.X0; Z = z + O.z - s.Z0;
        for (i *= 4, n *= 4; i < n; i += 4) {
          dx = X - s.a[i] / 8; dz = Z - s.a[i + 1] / 8; g = (s.b[i] + s.b[i + 1]) / 2 + r; if (dx > g || dx < -g || dz > g || dz < -g || s.c[i] > 79) continue;
          ca = COS[s.b[i + 2]]; sa = SIN[s.b[i + 2]]; u = Math.abs(dx * ca - dz * sa); w = Math.abs(dx * sa + dz * ca);
          eu = Math.max(0, u - s.b[i] / 2); ew = Math.max(0, w - s.b[i + 1] / 2); if (eu * eu + ew * ew >= r * r) continue;
          /* la sphère contre le toit : au plus proche, puis de plus en plus vers le faîte */
          for (f = 0; f < 4; f++) {
            eu = Math.min(u, s.b[i] / 2) * (1 - f / 3); ew = Math.min(w, s.b[i + 1] / 2) * (1 - f / 3); d = r * r - (u - eu) * (u - eu) - (w - ew) * (w - ew); if (d <= 0) break;
            resQ.haut = s.a[i + 2] / 8 + toitEn(s, i, eu, ew); if (y - Math.sqrt(d) <= resQ.haut) { touche = resQ; return; }
          }
        }
      });
      return touche || ponts.obstacle(x, y, z, r) || (sites ? sites.obstacle(x, y, z, r) : null);
    };
    q.octets = function () { return octets + (sites ? sites.octets : 0); };
    q.reglages = { uK: uK, horizon: uHorizon, couches: COUCHES, semeur: S, avenues: avenues, ponts: ponts, monuments: sites, enCours: function () { return job; } };
    q.detruire = function () {
      var k; mort = true; job = null; for (k = 0; k < 4; k++) { COUCHES[k].e.forEach(rendre); COUCHES[k].e.clear(); }
      libres.forEach(jeter); libres.length = 0; ponts.detruire(); if (avenues) avenues.detruire(); if (sites) sites.detruire(); COUCHES[0].liste.g.dispose(); COUCHES[1].liste.g.dispose(); base.dispose();
    };
    for (k = 0; k < 2; k++) COUCHES[k].liste.m.visible = true;                               // sans rien à montrer, mais les nuanceurs sont compilés au chargement, pas en vol
    libres.push(neuf(true, 256)); libres[0].m.visible = true;
    RUES.caler(O);
    return q;
  }

  /* ================================================================== 8. les avenues vivent : des voitures, et leurs phares la nuit
     Une voiture parcourt son bout d’avenue de 64 m puis le reprend au début (le jour, une seconde la suit, un demi-bout derrière). Sur une même file, toutes
     ont la même allure : chacune prend la place de celle de devant, et la file coule sans couture. Place, couleur, hauteur du sol, tout se calcule sur la carte graphique ; ici on ne fait que dresser,
     quand la caméra a fait du chemin, la liste des bouts d’avenue des environs, un quartier par image. 16 octets par bout et par sens. */
  var ROULE = [
    'attribute vec4 iS; attribute vec4 iF; attribute vec2 iH; vec3 rPos; vec2 rCap; float rH;',
    'float rouler(float suite) {',
    '  vec2 a = iS.xy * .15 + modelMatrix[3].xz, e = (iS.zw - 32768.) * .0625; float s = dTemps * (.16 + .08 * iF.z / 255.) + iF.x / 255. + suite * .5, w = floor(s);',
    '  rH = dH(vec2(mod(iF.y - w, 256.) + suite * 311., iF.z * 3. + iF.x)); rCap = normalize(e + vec2(1e-4, 0.)); a += e * (s - w) + vec2(-rCap.y, rCap.x) * 2.7;',      // on roule à droite
    '  rPos = vec3(a.x, (iH.x > 0. ? mix(iH.x, iH.y, s - w) * .125 - 60. : altSol(a, 0.)) + .05, a.y); return step(rH, iF.w / 255.); }'
  ].join('\n');
  function Avenues(A, ponts) {
    var THREE = A.THREE, M = A.monde, O = A.origine, PASV = 64, CAPV = 8192, api = { total: 0, reste: 0 }, q = parcours(0, 0), pistes = [], sites = [], passages = [], rive = Rive(M), l1 = tampon(), l2 = tampon(), aVoir = [], fait = { x: 1e9, z: 1e9, r: 0, s: 0, p: false, e: '' }, px = 0, pz = 0, X0 = 0, Z0 = 0, X1 = 0, Z1 = 0, pres = 0, loin = 0, R = 0, k;
    var AUTO = ['e9e9e6', 'd8d9da', '8d9196', '3b3f45', '17191c', '7c1f1f', '27466b', 'c9c2b2'], uV = { value: 800 };
    function tampon() { return { a: new Uint16Array(CAPV * 4), f: new Uint8Array(CAPV * 4), h: new Uint16Array(CAPV * 2) }; }
    var m = new A.outils.Maq(), sm = A.outils.altSolGL(A), sp = A.outils.solGL(A), u = { uVoitures: uV }, base, g, me, gn, mn;
    [0, 9].forEach(function (y) { m.boite(0, y + .28, 0, 4.2, .62, 1.78, [1, 1, 1], -1); m.boite(-.25, y + .90, 0, 2.2, .52, 1.55, '#1b2126', 0); m.c.splice(-16, 16, 1, 1, 1, -1, 1, 1, 1, -1, 1, 1, 1, -1, 1, 1, 1, -1); });      // caisse ; vitres, sous un toit de la couleur de la caisse ; 9 m plus haut, la voiture qui suit
    base = m.geometrie(A); g = A.instances(base, [['iS', l1.a, 4, 1], ['iF', l1.f, 4, 1], ['iH', l1.h, 2, 1]], 0); for (k in sm.u) u[k] = sm.u[k];
    me = new THREE.Mesh(g, A.materiau(new THREE.MeshLambertMaterial(), { cle: 'auto-europe', u: u,
      vs: 'attribute vec4 aCo; varying vec3 vCo; vec3 mPos; uniform float uVoitures;\nconst vec3 AUTO[8] = vec3[8](' + AUTO.map(function (h) { return 'vec3(' + rvb(h).map(function (v) { return (v / 255).toFixed(3); }).join(',') + ')'; }).join(', ') + ');\n' + sm.src + '\n' + ROULE,
      vn: '{ float suite = step(5., position.y), la = rouler(suite), h = fract(rH * 91.7), gros = step(.93, h); vec3 e = (position - vec3(0., 9. * suite, 0.)) * mix(vec3(1.), vec3(2.1, 2., 1.35), gros); la *= step(length(rPos - dCam), uVoitures) * (1. - suite * smoothstep(.1, .3, dNuit)); vec2 d = rCap * e.x + vec2(-rCap.y, rCap.x) * e.z;\n' +
        '  mPos = rPos + vec3(d.x, e.y, d.y) * la - modelMatrix[3].xyz; objectNormal = vec3(rCap.x * normal.x - rCap.y * normal.z, normal.y, rCap.y * normal.x + rCap.x * normal.z); vCo = aCo.a < -.5 ? dLin(AUTO[int(fract(rH * 37.3) * 7.99)]) : aCo.rgb; }',
      vp: 'transformed = mPos;', fs: 'varying vec3 vCo;', fc: 'diffuseColor.rgb = vCo;' }));
    gn = new THREE.BufferGeometry(); A.attributs(gn, [['iS', l1.a, 4], ['iF', l1.f, 4], ['iH', l1.h, 2]]); gn.setAttribute('position', gn.attributes.iS); gn.setDrawRange(0, 0);
    mn = new THREE.Points(gn, A.points('phares-europe', sp.src + '\n' + ROULE + '\nvoid feu(out vec3 p, out vec3 c, out float t, out float e) { float la = rouler(0.), o = dot(normalize(dCam.xz - rPos.xz + 1e-3), rCap), s = (o > 0. ? 2.5 : -2.5) * (1. + 1.1 * step(.93, fract(rH * 91.7))); p = rPos + vec3(rCap.x * s, .75, rCap.y * s);\n' +
      '  c = o > 0. ? vec3(1., .95, .84) : vec3(1., .10, .05); t = o > 0. ? .30 + .55 * smoothstep(.55, 1., o) : .30; e = la * dNuit * (o > 0. ? .95 : .8); }', sp.u));
    [me, mn].forEach(function (o, i) { o.frustumCulled = false; o.matrixAutoUpdate = false; o.name = i ? 'phares d’Europe' : 'voitures d’Europe'; A.ajouter(o); }); mn.renderOrder = 36;

    /* une file droite dans le repère du quartier : de (x, z), direction (dx, dz), n pas ; f : 1 pour une route, plus chargée et plus rapide */
    var na = new Float64Array(98), nh = new Float64Array(49);                                 // ses nœuds : place, altitude de la chaussée (NaN dans l’eau, là où il n’y a pas de pont)
    function file(x, z, dx, dz, n, f, h) {
      var i, a, b, X, Z, d, c = A.cam, t, u = 0, v = 0, mx, mz, hors = true, pont = null, avant, ex, ez, clos;
      for (i = 0; i <= n; i++) {
        a = x + dx * i * PASV; b = z + dz * i * PASV; if (Math.abs(a) > COTE / 2 || Math.abs(b) > COTE / 2 || Math.abs(q.cx + a - px) > R + 90 || Math.abs(q.cz + b - pz) > R + 90) { hors = true; continue; }
        deplier(q.cx + a, q.cz + b, q.cx + a + u, q.cz + b + v); X = P.x; Z = P.z; u = X - q.cx - a; v = Z - q.cz - b; avant = pont; pont = passages.length ? pontDe(passages, X, Z, dx, dz) : null;
        if (pont) { X = pont.X + pont.dx * SUR.u; Z = pont.Z + pont.dz * SUR.u; nh[i] = tablier(pont, SUR.u) + 2460 * pont.f / (pont.L * pont.L); }      // sur le tablier, droit et bombé entre deux nœuds
        else nh[i] = rive(X - O.x, Z - O.z) < 4 ? NaN : M.hauteur(X - O.x, Z - O.z);
        na[i * 2] = X; na[i * 2 + 1] = Z;
        if (hors) { hors = false; continue; }
        mx = (X + na[i * 2 - 2]) / 2; mz = (Z + na[i * 2 - 1]) / 2; t = Math.max(Math.abs(mx - O.x - c.x), Math.abs(mz - O.z - c.z)); if (t > R || !(nh[i] + nh[i - 1] > -1e9)) continue;
        d = M.densiteVille(mx - O.x, mz - O.z); avant = avant || pont; if (avant) d = Math.max(d, .3); else if (passages.length && surPont(passages, mx, mz, 0)) continue;      // un pont plus court qu’un pas : personne dessus
        if (Math.abs(mx) < ZONE_X && Math.abs(mz) < ZONE_Z || !avant && rive(mx - O.x, mz - O.z) < 8 || sites.length && surMonument(sites, mx, mz, 20)) continue;
        /* pas de voiture sans chaussée peinte (js/sim/europe-sol.js, « route ») : ni avenue en rase campagne ou dans l’enceinte d’un aéroport, ni route à flanc de paroi */
        clos = enceinte(mx - O.x, mz - O.z); if (f ? d < .05 || clos > .5 : d * (1 - clos) < .085) continue;
        ex = (X - na[i * 2 - 2]) / 4; ez = (Z - na[i * 2 - 1]) / 4; a = (nh[i] - nh[i - 1]) / PASV; b = avant ? 0 : (M.hauteur(mx - O.x - ez, mz - O.z + ex) - M.hauteur(mx - O.x + ez, mz - O.z - ex)) / (PASV / 2); if (a * a + b * b > .055) continue;
        if (pistes.length && (surPiste(pistes, mx, mz, 110) || A.terrains && A.terrains.emprise && A.terrains.emprise(mx - O.x, mz - O.z, 8))) continue;
        d = Math.round((f ? 215 : 165) * lisse(.02, .55, d)); if (pres + loin + 2 > CAPV) return;
        voiture(na[i * 2 - 2], na[i * 2 - 1], X, Z, i, h, d, f, t, avant ? nh[i - 1] : NaN, nh[i]); voiture(X, Z, na[i * 2 - 2], na[i * 2 - 1], 255 - i, h >>> 8, d, f, t, avant ? nh[i] : NaN, nh[i - 1]);
      }
    }
    /* les plus proches au début de la liste (dessinées en volume le jour), les autres depuis la fin (leurs phares seulement) */
    /* ya, yb : l’altitude des deux bouts sur un pont ; ailleurs, le sol se lit sur la carte graphique */
    function voiture(xa, za, xb, zb, i, h, d, f, t, ya, yb) {
      var k = (t < uV.value + 260 ? pres++ : CAPV - ++loin) * 4, a = l2.a, b = l2.f, e = l2.h;
      a[k] = Math.round((xa - X1) / .15); a[k + 1] = Math.round((za - Z1) / .15); a[k + 2] = Math.round((xb - xa) * 16) + 32768; a[k + 3] = Math.round((zb - za) * 16) + 32768; b[k] = h & 255; b[k + 1] = i; b[k + 2] = f ? 200 + (h >>> 8 & 55) : h >>> 8 & 127; b[k + 3] = d; e[k / 2] = ya === ya ? Math.round((ya + 60) * 8) : 0; e[k / 2 + 1] = ya === ya ? Math.round((yb + 60) * 8) : 0;
    }
    function quartier(I, J) {
      var k, e, B = COTE / 2; parcours(I, J, q); if (aVenise(q.cx, q.cz)) return;
      pistes = M.base && M.base.pistesPres ? M.base.pistesPres(q.cx, q.cz, 9500, 24) : []; sites = placesPres(q.cx, q.cz, 2300); passages = ponts.quartier(I, J);
      file(-B, -B, 1, 0, 32, 1, mele(q.h & 65535, 71)); file(-B, -B, 0, 1, 32, 1, mele(q.h & 65535, 72));
      for (k = -2; k <= 2; k++) { e = k * BLOC; file(e * q.ca + 1536 * q.sa, e * q.sa - 1536 * q.ca, -q.sa, q.ca, 48, 0, mele(q.h & 65535, 81 + k)); file(-1536 * q.ca - e * q.sa, -1536 * q.sa + e * q.ca, q.ca, q.sa, 48, 0, mele(q.h & 65535, 91 + k)); }
    }
    function caler() { [me, mn].forEach(function (o) { var t = o.matrix.elements; t[12] = X0 - O.x; t[14] = Z0 - O.z; o.matrixWorld.copy(o.matrix); o.matrixWorldNeedsUpdate = true; }); }
    function livrer() {
      var n = pres + loin, i, k; l1.a.set(l2.a.subarray(0, pres * 4)); l1.f.set(l2.f.subarray(0, pres * 4)); l1.h.set(l2.h.subarray(0, pres * 2)); k = (CAPV - loin) * 4; l1.a.set(l2.a.subarray(k), pres * 4); l1.f.set(l2.f.subarray(k), pres * 4); l1.h.set(l2.h.subarray(k / 2), pres * 2);
      X0 = X1; Z0 = Z1; api.total = n; g.instanceCount = pres; gn.setDrawRange(0, n); for (i in { iS: 1, iF: 1, iH: 1 }) { k = i === 'iH' ? 2 : 4; if (pres) A.envoi(g.attributes[i], pres * k); if (n && A.nuit > .02) A.envoi(gn.attributes[i], n * k); } caler();
    }
    /* h : hauteur de la caméra au-dessus du sol */
    api.maj = function (h, vite) {
      var c = A.cam, nuit = A.nuit > .02, X = c.x + O.x, Z = c.z + O.z, r = h > 2600 ? 0 : nuit ? 4300 : h > 900 ? 0 : 1100, p, i, j, n, s = A.quartiers ? A.quartiers.semis : 0, e = GG.sim.decorAeroports && GG.sim.decorAeroports.masque;
      me.visible = api.total > 0 && h < uV.value; mn.visible = api.total > 0 && nuit && r > 0;
      if (!r) { api.reste = aVoir.length = api.total = 0; fait.x = 1e9; return; }
      p = !A.terrains || !A.terrains.pret || A.terrains.pret(c.x - r, c.z - r, c.x + r, c.z + r);                 // les plans d’aéroport arrivent après coup : on n’y roule pas
      e = e && e.uAero.value && e.uAeroR.value.w > 0 ? [e.uAeroR.value.x + O.x, e.uAeroR.value.y + O.z, e.uAero.value.version].join() : '';
      if (!aVoir.length && (Math.abs(X - fait.x) + Math.abs(Z - fait.z) > r * .14 || r !== fait.r || p !== fait.p || s !== fait.s || e !== fait.e)) {
        fait.x = X; fait.z = Z; fait.r = R = r; fait.p = p; fait.s = s; fait.e = e; pres = loin = 0; X1 = Math.floor(X / 512) * 512 - 4608; Z1 = Math.floor(Z / 512) * 512 - 4608; p = plier(X, Z); px = p.x; pz = p.z; n = r + 60;
        for (j = Math.floor((pz - n) / COTE); j <= Math.floor((pz + n) / COTE); j++) for (i = Math.floor((px - n) / COTE); i <= Math.floor((px + n) / COTE); i++) aVoir.push([i, j, Math.abs((i + .5) * COTE - px) + Math.abs((j + .5) * COTE - pz)]);
        aVoir.sort(function (a, b) { return b[2] - a[2]; });                                    // du plus lointain au plus proche : on prend par la fin
        if (!vite) return;
      }
      while (aVoir.length) { p = aVoir.pop(); quartier(p[0], p[1]); if (!aVoir.length) livrer(); if (!vite) break; }
      api.reste = aVoir.length;
    };
    api.deplacer = caler; api.octets = CAPV * 32;
    api.detruire = function () { A.groupe.remove(me, mn); g.dispose(); gn.dispose(); base.dispose(); };
    return api;
  }

  /* ================================================================== 9. les ponts : là où une avenue ou une route du plan rencontre un fleuve, elle le franchit
     Rien que le plan des rues et la rive : d’une rive à l’autre, à peu près d’équerre, une ville (ou une route) de chaque côté, de l’eau en amont comme en aval, et 240 m au moins entre deux ponts.
     Un pont : X, Z son milieu, (dx, dz) sa direction, L et l sa longueur et sa largeur, ya et yb ses deux bouts, f sa flèche, eau, n arches, genre (0 pierre, 1 poutre de béton, 2 arcs de métal), ton, ville, ne : l’heure où il est sorti de terre. */
  var PONT_MAX = 480, TONS_PONT = ['cdbf9f', 'c9b083', 'aba79f', 'a08d78', 'b7b4ac', 'a3a5a3', '5f7a70', '6f7f8c'];
  /* à Venise : de petits ponts et pas une voiture */
  function aVenise(X, Z) { return Math.abs(X - 389500) < 4300 && Math.abs(Z + 231450) < 4300; }
  /* le Vieux-Port de Marseille : ses voiliers en sortent, aucun pont n’en ferme l’entrée */
  function auVieuxPort(X, Z) { return Math.abs(X + 146350) < 1300 && Math.abs(Z - 46600) < 900; }
  /* là où l’on bâtit surtout des ponts à poutres ; là où la pierre est blonde */
  var A_POUTRES = ' scandinavie islande baltes russie hollande danemark maghreb levant turquie caucase grece cyclades malte roumanie ', PIERRE_BLONDE = ' paris centre lyon provence aquitaine toulouse italie mezzogiorno andalou castille portugal dalmatie malte levant maghreb ';
  function tablier(p, u) { var t = u / p.L + .5; return p.ya + (p.yb - p.ya) * t + 4 * p.f * t * (1 - t); }      // altitude de la chaussée à u mètres du milieu
  /* le pont de cette liste où se trouve un point absolu, à « marge » mètres près ; SUR.u, SUR.w : sa place le long du tablier et en travers */
  var SUR = { u: 0, w: 0 };
  function placeSur(p, X, Z) { X -= p.X; Z -= p.Z; SUR.u = X * p.dx + Z * p.dz; SUR.w = Z * p.dx - X * p.dz; }
  function surPont(l, X, Z, marge) {
    for (var i = 0, p; i < l.length; i++) { p = l[i]; placeSur(p, X, Z); if (Math.abs(SUR.u) <= p.L / 2 + marge && Math.abs(SUR.w) <= p.l / 2 + marge) return p; }
    return null;
  }
  /* le pont où passe une avenue de direction (a, b) au point absolu (X, Z) : elle serpente un peu, le tablier est droit ; SUR.u : sa place, au plus près des deux bouts */
  function pontDe(l, X, Z, a, b) {
    for (var i = 0, p; i < l.length; i++) { p = l[i]; placeSur(p, X, Z); if (Math.abs(SUR.u) <= p.L / 2 && Math.abs(SUR.w) <= p.l / 2 + 9 + .12 * p.L && Math.abs(a * p.dx + b * p.dz) > .7) return p; }
    return null;
  }
  function Ponts(A) {
    var THREE = A.THREE, M = A.monde, O = A.origine, rive = Rive(M), regionDe = Pays(M), niveau = M.niveau || M.E && M.E.niveau || function () { return 0; };
    var q = parcours(0, 0), connus = new Map(), CAPP = 256, api = { total: 0, reste: 0, octets: CAPP * 56, liste: [] }, trouves, calculs = 0, presse = false, ou = { x: 0, z: 0, dx: 0, dz: 0 };

    /* le point du sol à s mètres du début de la ligne suivie, dans P ; rend la distance à l’eau */
    var decX = 0, decZ = 0;
    function suivre(s) {
      var a = ou.x + ou.dx * s, b = ou.z + ou.dz * s; if (Math.abs(a) > COTE / 2 || Math.abs(b) > COTE / 2) return -1e9;
      deplier(q.cx + a, q.cz + b, q.cx + a + decX, q.cz + b + decZ); decX = P.x - q.cx - a; decZ = P.z - q.cz - b; return rive(P.x - O.x, P.z - O.z);
    }
    function bord(sec, mouille) { for (var k = 0, m; k < 5; k++) { m = (sec + mouille) / 2; if (suivre(m) >= 0) sec = m; else mouille = m; } return sec; }
    /* de l’eau à la fois en amont et en aval, à peu près en travers du pont ? */
    function traverse(x, z, dx, dz, L) {
      var c = [], i, j, k, n, a, r, b = 3, gx = 0, gz = 0;
      for (i = 0; i < 16; i++) { a = i * Math.PI / 8; for (n = 0, k = 0; k < 3; k++) { r = L * .5 + 50 + k * 60; if (rive(x + Math.cos(a) * r, z + Math.sin(a) * r) < 0) n++; } c.push(n); }
      for (i = 0; i < 16; i++) for (j = i + 6; j <= i + 10; j++) if (Math.min(c[i], c[j & 15]) > 1 && c[i] + c[j & 15] > b) { b = c[i] + c[j & 15]; gx = Math.cos(i * Math.PI / 8) - Math.cos(j * Math.PI / 8); gz = Math.sin(i * Math.PI / 8) - Math.sin(j * Math.PI / 8); }
      return b > 3 ? Math.abs(dx * gz - dz * gx) / Math.sqrt(gx * gx + gz * gz) : 0;
    }
    function franchir(sec1, eau1, eau2, sec2, rang, h) {
      var xa, za, xb, zb, L, dx, dz, x, z, i, t, y, f, ha, hb, da, db, eau = 1e9, haut = [], droit, genre, reg;
      sec1 = bord(sec1, eau1); sec2 = bord(sec2, eau2); if (suivre(sec1 - 14) < 0) return; xa = P.x; za = P.z; if (suivre(sec2 + 14) < 0) return; xb = P.x; zb = P.z;
      dx = xb - xa; dz = zb - za; L = Math.sqrt(dx * dx + dz * dz); x = (xa + xb) / 2; z = (za + zb) / 2; if (L < 44 || L > (aVenise(x, z) ? 130 : PONT_MAX)) return; dx /= L; dz /= L;
      i = (sec1 + sec2) / 2; if (rang < 3 && Math.max(Math.abs(ou.x + ou.dx * i), Math.abs(ou.z + ou.dz * i)) > COTE / 2 - 230 || rang > 2 && (i < 140 || i > COTE - 140)) return;      // au bord du quartier, c’est la route qui passe
      if (Math.abs(x) < ZONE_X + 400 && Math.abs(z) < ZONE_Z + 400 || surMonument(placesPres(x, z, 600), x, z, L / 2 + 30)) return;
      if (M.base && M.base.pistesPres && surPiste(M.base.pistesPres(x, z, 6000, 24), x, z, 420) || A.terrains && A.terrains.emprise && (A.terrains.emprise(xa - O.x, za - O.z, 20) || A.terrains.emprise(xb - O.x, zb - O.z, 20))) return;
      da = Math.max(M.densiteVille(xa - dx * 40 - O.x, za - dz * 40 - O.z), M.densiteVille(xa - dx * 120 - O.x, za - dz * 120 - O.z)); db = Math.max(M.densiteVille(xb + dx * 40 - O.x, zb + dz * 40 - O.z), M.densiteVille(xb + dx * 120 - O.x, zb + dz * 120 - O.z));
      da = Math.min(da, db); if (rang < 3 ? da < .12 : da < .08 && niveau(x - O.x, z - O.z) < 2) return;      // là où le sol ne dessine pas de route, pas de pont
      if (da < .02 && L > 240 || auVieuxPort(x, z)) return;                                   // loin de toute maison, personne n’a bâti un grand ouvrage pour un chemin
      droit = traverse(x - O.x, z - O.z, dx, dz, L); if (droit < .68) return;
      /* son profil : posé sur les deux rives, bombé juste ce qu’il faut au-dessus de l’eau, sans rampe raide */
      ha = Math.max(0, M.hauteur(xa - O.x, za - O.z)); hb = Math.max(0, M.hauteur(xb - O.x, zb - O.z));
      if (Math.abs(ha - hb) > .05 * L + 2 || Math.abs(M.hauteur(xa - dx * 40 - O.x, za - dz * 40 - O.z) - ha) > 9 || Math.abs(M.hauteur(xb + dx * 40 - O.x, zb + dz * 40 - O.z) - hb) > 9) return;
      for (f = .012 * L, i = 0; i < 7; i++) { t = .2 + i * .1; y = Math.max(0, M.hauteur(xa + dx * L * t - O.x, za + dz * L * t - O.z)); haut.push(y); eau = Math.min(eau, y); f = Math.max(f, (y + 3.6 - ha - (hb - ha) * t) / (4 * t * (1 - t))); }
      f = Math.min(f, .034 * L); for (i = 0; i < 7; i++) { t = .2 + i * .1; if (ha + (hb - ha) * t + 4 * f * t * (1 - t) < haut[i] + 1.6) return; }
      reg = ' ' + regionDe(x, z, ha) + ' '; genre = part(h, 0) < (A_POUTRES.indexOf(reg) < 0 ? .72 : .12) * (L > 280 ? .5 : 1) * (da < .3 ? .6 : 1) ? 0 : part(h, 1) < .4 ? 2 : 1;
      i = genre ? genre > 1 ? Math.round((L - 28) / (56 + 24 * part(h, 2))) : Math.round((L - 28) / (32 + 14 * part(h, 2))) : Math.round((L - 28) / (17 + 9 * part(h, 2))) - 1 | 1;      // la pierre : un nombre impair d’arches
      trouves.push({ X: x, Z: z, dx: dx, dz: dz, L: L, l: 2 * DEMI[rang] + 5, ya: ha + .35, yb: hb + .35, f: f, eau: eau, n: Math.max(1, i), genre: genre, ton: (genre ? genre > 1 ? 6 : 4 : PIERRE_BLONDE.indexOf(reg) < 0 ? 2 : 0) + (h >>> 28 & 1) + part(h, 3) * .99, ville: da > .08, ne: presse ? A.t - 9 : A.t, note: rang + droit });
    }
    /* suit une ligne du plan : à grands pas loin de l’eau, à petits pas près d’elle */
    function file(x, z, dx, dz, lon, rang, h) {
      var s = 0, d, dedans = -1, sec = -1, av = 0; ou.x = x; ou.z = z; ou.dx = dx; ou.dz = dz; decX = decZ = 0;
      while (s <= lon) {
        d = suivre(s);
        if (d < -1e8) { sec = dedans = -1; s += 24; continue; }
        if (d >= 0) { if (dedans >= 0 && sec >= 0) { franchir(sec, dedans, av, s, rang, h); suivre(s); } dedans = -1; sec = s; s += Math.max(16, d - 146); }
        else { if (dedans < 0) dedans = s; av = s; s += 16; }
      }
    }
    /* les ponts du quartier (I, J), toujours les mêmes ; relus quand un sol plus fin est arrivé */
    api.quartier = function (I, J) {
      var cle = (J + 8192) * 16384 + I + 8192, c = connus.get(cle), i, k, e, nv = 0, vieux = null, eau = false, l;
      if (c) { for (i = 0; i < 10; i += 2) nv += niveau(c.p[i] - O.x, c.p[i + 1] - O.z); if (nv === c.nv) return c.l; vieux = c.l; }
      else {
        if (connus.size > 900) connus.clear();
        c = { p: new Float64Array(10), nv: 0, l: [], x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 }; connus.set(cle, c);
        for (i = 0; i < 17; i++) { k = i >> 2; e = (i & 3) / 4; deplier((I + (i > 15 ? .5 : k ? k < 2 ? 1 : k < 3 ? 1 - e : 0 : e)) * COTE, (J + (i > 15 ? .5 : k ? k < 2 ? e : k < 3 ? 1 : 1 - e : 0)) * COTE); c.x0 = Math.min(c.x0, P.x); c.x1 = Math.max(c.x1, P.x); c.z0 = Math.min(c.z0, P.z); c.z1 = Math.max(c.z1, P.z); if (!(i & 3)) { c.p[k * 2] = P.x; c.p[k * 2 + 1] = P.z; } }
        for (i = 0; i < 10; i += 2) nv += niveau(c.p[i] - O.x, c.p[i + 1] - O.z);
      }
      c.nv = nv; trouves = []; calculs++;
      for (i = 0; i < 100 && !eau; i++) eau = M.distRivage(c.x0 + (c.x1 - c.x0) * (i % 10) / 9 - O.x, c.z0 + (c.z1 - c.z0) * Math.floor(i / 10) / 9 - O.z) < 240;
      if (eau) {
        parcours(I, J, q);
        file(-COTE / 2, -COTE / 2, 1, 0, COTE, 3, mele(q.h & 65535, 401)); file(-COTE / 2, -COTE / 2, 0, 1, COTE, 3, mele(q.h & 65535, 402));
        for (k = -2; k <= 2; k++) { e = k * BLOC; file(e * q.ca + 1536 * q.sa, e * q.sa - 1536 * q.ca, -q.sa, q.ca, 3072, 2, mele(q.h & 65535, 411 + k)); file(-1536 * q.ca - e * q.sa, -1536 * q.sa + e * q.ca, q.ca, q.sa, 3072, 2, mele(q.h & 65535, 421 + k)); }
        trouves.sort(function (a, b) { return b.note - a.note || a.X - b.X; });
        for (l = [], i = 0; i < trouves.length; i++) { e = trouves[i]; for (k = 0; k < l.length && Math.abs(l[k].X - e.X) + Math.abs(l[k].Z - e.Z) > 330; k++); if (k === l.length) l.push(e); }
        trouves = l;
        if (vieux) trouves.forEach(function (e) { var o = surPont(vieux, e.X, e.Z, 40); if (o) e.ne = o.ne; });
      }
      return (c.l = trouves);
    };

    /* ---------- le dessin : un seul appel, 72 triangles par pont ; les arches sont peintes sur les deux faces */
    var p1 = new Float32Array(CAPP * 4), p2 = new Float32Array(CAPP * 4), p3 = new Float32Array(CAPP * 4), p4 = new Float32Array(CAPP * 2), uHeure = { value: 0 }, uLoin = { value: 9000 }, X0 = 0, Z0 = 0, base = new THREE.BufferGeometry(), g, me, N = 12;
    (function () {
      var p = [], f = [], ix = [], i, k, n = 0;
      for (k = 0; k < 3; k++) for (i = 0; i <= N; i++) {
        if (k) p.push(i / N, 0, k * 2 - 3, i / N, 1, k * 2 - 3); else p.push(i / N, 1, -1, i / N, 1, 1); f.push(k, k);
        if (i < N) { if (k < 2) ix.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); else ix.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); } n += 2;
      }
      A.attributs(base, [['position', new Float32Array(p), 3], ['aF', new Float32Array(f), 1]]); base.setAttribute('normal', base.attributes.position); base.setIndex(ix);
    })();
    g = A.instances(base, [['iP', p1, 4, 1], ['iQ', p2, 4, 1], ['iR', p3, 4, 1], ['iN', p4, 2, 1]], 0);
    me = new THREE.Mesh(g, A.materiau(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { cle: 'ponts-europe', u: { uHeure: uHeure, uLoin: uLoin },
      vs: 'attribute vec4 iP, iQ, iR; attribute vec2 iN; attribute float aF; uniform float uHeure, uLoin; flat varying vec4 vB, vT; varying vec3 vU; vec3 pPos;\nconst vec3 TONP[8] = vec3[8](' + TONS_PONT.map(function (h) { return 'vec3(' + rvb(h).map(function (v) { return (v / 255).toFixed(3); }).join(',') + ')'; }).join(', ') + ');',
      vn: '{ float t = position.x, lon = iQ.x, la = iQ.y * .5, y = mix(iP.z, iP.w, t) + iQ.z * 4. * t * (1. - t), pen = (iP.w - iP.z + iQ.z * (4. - 8. * t)) / lon; vec2 d = iR.xy, n = vec2(-d.y, d.x) * position.z;\n' +
        '  float k = smoothstep(0., 1., (uHeure - iN.x) * 1.1) * (1. - smoothstep(.86, 1., length(iP.xy + modelMatrix[3].xz - dCam.xz) / uLoin)); y = mix(iQ.w, y, k);\n' +
        '  float haut = aF < .5 ? y : position.y > .5 ? y + 1.05 : iQ.w; vec2 p = iP.xy + d * (t - .5) * lon + n * la; pPos = vec3(p.x, k < .01 ? -90. : haut, p.y);\n' +
        '  objectNormal = aF < .5 ? normalize(vec3(-d.x * pen, 1., -d.y * pen)) : vec3(n.x, 0., n.y);\n' +
        '  vU = vec3(t * lon, aF < .5 ? position.z * la : haut - y, y - iQ.w - 3.); vB = vec4(lon, la, iR.z, iN.y); vT = vec4(dLin(TONP[int(iR.w)]) * (.88 + .22 * fract(iR.w)), aF); }',
      vp: 'transformed = pPos;',
      fs: 'uniform vec3 dCiel; flat varying vec4 vB, vT; varying vec3 vU; vec3 pLum;',
      fc: '{ vec2 f = fwidth(vU.xy) * .9; float u = vU.x; vec3 c;\n' +
        '  if (vT.w < .5) {\n' +                                                               // chaussée, tirets, trottoirs, parapets
        '    float w = abs(vU.y), la = vB.y, b = la - 2.6; c = mix(vec3(.150, .146, .140), vec3(.33, .32, .295), smoothstep(b - f.y, b + f.y, w));\n' +
        '    c = mix(c, vec3(.60), creneau(u / 9., .34, f.x / 9.) * bande(w, -.12, .12, f.y) * .8); c = mix(c, vT.rgb * 1.08, smoothstep(la - .55 - f.y, la - .55 + f.y, w)); c *= .90 + .18 * dBruit(vec2(u, vU.y) * .7);\n' +
        '    pLum = c * vec3(1., .68, .38) * dNuit * vB.w * (.80 + .45 * cos(u * .157)) * smoothstep(la + 6., 0., w);\n' +
        '  } else {\n' +                                                                       // h : mètres sous la chaussée ; H : jusqu’à l’eau ; x : du milieu de l’arche ; s : sa demi-portée
        '    float h = -vU.y, H = max(vU.z, 1.), P = vB.x / floor(vB.z / 4.), ge = mod(vB.z, 4.), x = (fract(u / P) - .5) * P, e = ge < .5 ? clamp(P * .07, 1.2, 2.4) : ge < 1.5 ? .8 : 1.7, s = max(P * .5 - e, 1.), q = clamp(1. - x * x / (s * s), 0., 1.), fw = f.y + f.x * .5;\n' +
        '    float di = ge < .5 ? 1. + min(s * .85, max(H - 1.8, .8)) * (1. - sqrt(q)) : ge < 1.5 ? 1.5 + 1.2 * (1. - q) * (1. - q) : 1. + min(s * .30, max(H - 2.4, .8)) * (1. - sqrt(q)), ouv = smoothstep(di - fw, di + fw, h) * (1. - smoothstep(s - f.x, s + f.x, abs(x)));\n' +
        '    vec3 noir = mix(vec3(.010, .014, .016), vec3(.022, .034, .040) + dCiel * .05, smoothstep(.2, 1., (h - di) / max(H - di, .5))); c = vT.rgb;\n' +
        '    if (ge < .5) c *= (.90 + .12 * creneau(h / .6, .86, f.y / .6)) * (1. + .13 * bande(h - di, -.95, -.05, fw));\n' +
        '    else if (ge > 1.5) c = mix(c, noir, .85 * bande(h, 1.05, di - .8, f.y) * creneau(u / 3.4, .80, f.x / 3.4) * step(abs(x), s));\n' +
        '    c *= .84 + .26 * dBruit(vec2(u, h) * .45); c *= 1. + .20 * bande(h, -.2, .25, f.y) - .34 * bande(h, .25, .55, f.y); c *= .55 + .45 * smoothstep(0., 1.8, H - h);\n' +
        '    c = mix(c, noir, ouv); pLum = (c * .62 * exp(-max(h, 0.) * .10) + vT.rgb * ouv * .16 * exp(-max(h - di, 0.) * .45)) * vec3(1., .66, .34) * dNuit * vB.w; }\n' +
        '  diffuseColor.rgb = c; }',
      fe: 'totalEmissiveRadiance += pLum;' }));
    me.frustumCulled = false; me.matrixAutoUpdate = false; me.receiveShadow = true; me.name = 'ponts d’Europe'; me.visible = false; A.ajouter(me);

    var aVoir = [], fait = { x: 1e9, z: 1e9, t: -1e9 }, quoi = new Map();
    function caler() { var t = me.matrix.elements; t[12] = X0 - O.x; t[14] = Z0 - O.z; me.matrixWorld.copy(me.matrix); me.matrixWorldNeedsUpdate = true; }
    function livrer() {
      var n = 0; X0 = Math.floor(fait.x / 512) * 512; Z0 = Math.floor(fait.z / 512) * 512; api.liste = [];
      quoi.forEach(function (l) { l.forEach(function (p) { if (n >= CAPP) return; api.liste.push(p); p1.set([p.X - X0, p.Z - Z0, p.ya, p.yb], n * 4); p2.set([p.L, p.l, p.f, p.eau - 3], n * 4); p3.set([p.dx, p.dz, p.n * 4 + p.genre, p.ton], n * 4); p4.set([p.ne, p.ville ? 1 : 0], n * 2); n++; }); });
      api.total = g.instanceCount = n; me.visible = n > 0; if (n) { A.envoi(g.attributes.iP, n * 4); A.envoi(g.attributes.iQ, n * 4); A.envoi(g.attributes.iR, n * 4); A.envoi(g.attributes.iN, n * 2); } caler();
    }
    /* un quartier par image ; tout le tour est refait quand la caméra a avancé de 400 m, et toutes les deux secondes au cas où un sol plus fin serait arrivé */
    api.maj = function (vite) {
      var X = A.cam.x + O.x, Z = A.cam.z + O.z, r = uLoin.value, p, i, j, k, l; uHeure.value = A.t; presse = !!vite;
      if (!aVoir.length && (Math.abs(X - fait.x) + Math.abs(Z - fait.z) > 400 || A.t - fait.t > 2 || A.t < fait.t || vite)) {
        fait.x = X; fait.z = Z; fait.t = A.t; quoi.clear(); p = plier(X, Z); X = p.x; Z = p.z;
        for (j = Math.floor((Z - r) / COTE); j <= Math.floor((Z + r) / COTE); j++) for (i = Math.floor((X - r) / COTE); i <= Math.floor((X + r) / COTE); i++) aVoir.push([i, j, Math.abs((i + .5) * COTE - X) + Math.abs((j + .5) * COTE - Z)]);
        aVoir.sort(function (a, b) { return b[2] - a[2]; });
      }
      for (k = 0; aVoir.length && (vite || k < 12); k++) { p = aVoir.pop(); i = calculs; l = api.quartier(p[0], p[1]); if (l.length) quoi.set(p[0] + '/' + p[1], l); if (calculs !== i) k += 12; if (!aVoir.length) livrer(); }
      api.reste = aVoir.length;
    };
    api.deplacer = caler;
    /* une sphère contre le tablier, ses parapets et ses piles : d’en haut comme de côté, un pont est plein */
    var touche = { type: 'immeuble', haut: 0 };
    api.obstacle = function (x, y, z, r) {
      var i, p, l = api.liste, X = x + O.x, Z = z + O.z, u, w;
      for (i = 0; i < l.length; i++) {
        p = l[i]; if (Math.abs(X - p.X) + Math.abs(Z - p.Z) > p.L + r * 2 + 30) continue; placeSur(p, X, Z); if (Math.abs(SUR.u) > p.L / 2 + r || Math.abs(SUR.w) > p.l / 2 + r) continue;
        u = borne(SUR.u, -p.L / 2, p.L / 2); w = Math.max(0, Math.abs(SUR.w) - p.l / 2); w = r * r - (SUR.u - u) * (SUR.u - u) - w * w; if (w <= 0) continue;
        touche.haut = tablier(p, u) + (Math.abs(SUR.w) > p.l / 2 - .6 ? 1.05 : 0); if (y - Math.sqrt(w) <= touche.haut) return touche;
      }
      return null;
    };
    api.detruire = function () { A.groupe.remove(me); g.dispose(); base.dispose(); };
    return api;
  }

  /* ================================================================== 10. les monuments : ce qui fait reconnaître une ville du premier coup d’œil
     Formes simples et originales, à leur vraie place et à leur vraie taille, montées quand on approche et rendues quand on s’éloigne ; aucune maison dessus.
     Une ligne : forme, longitude, latitude, cap (° ; vers le chœur, le long du tablier…), rayon laissé libre (m), hauteur (m), puis ce que veut la forme. */
  var MONUMENTS = [
    /* Paris et la France */
    ['eiffel', 2.29448, 48.85826, 45, 85, 330], ['arc', 2.29503, 48.87379, 116, 115, 50, 45, 22, 29, 14.6, '#cfc2a4', 1], ['arc', 2.2358, 48.8927, 121, 85, 110, 108, 112, 92, 70, '#e2e5e8'],
    ['dome', 2.31256, 48.85497, 0, 90, 107, 13.5, '#c9a23c', '#d8cdb4', 60, 0], ['dome', 2.34306, 48.8867, 0, 60, 83, 8, '#ece9e0', '#ece9e0', 50, 4], ['eglise', 2.3499, 48.853, 116, 75, 69, 128, 40, 43, 2, 0, 96, '#cdbf9f', '#6d7a80'],
    ['stade', 2.36009, 48.92446, 100, 190, 46, 274, 232, '#d9dcdf', 0, 18], ['palais', 2.1204, 48.8048, 113, 260, 30, 410, 70, '#d9c49a', '#5d6770', 0, 1],
    ['eglise', 7.7508, 48.5818, 58, 70, 142, 111, 44, 40, 1, 1, 0, '#a8695a', '#5c7d6e'], ['eglise', 4.034, 49.2538, 58, 80, 81, 139, 35, 45, 2, 0, 0, '#cbbd9e', '#5b646b'], ['eglise', 1.4878, 48.4478, 48, 80, 113, 130, 33, 45, 2, 1, 0, '#c4b797', '#6f8d82'],
    ['eglise', 1.095, 49.4402, 80, 75, 82, 137, 34, 40, 2, 0, 151, '#c8bda3', '#59626a'], ['eglise', 2.3023, 49.8946, 108, 80, 66, 145, 40, 48, 2, 0, 112, '#cbbf9f', '#59626a'],
    ['dome', 4.8226, 45.7623, 0, 50, 48, 0, '#e4ded0', '#e4ded0', 38, 4], ['mat', 4.8217, 45.7639, 0, 15, 86, 50, 3, 0], ['garde', 5.3712, 43.284, 80, 54, 60, 149], ['stade', 5.3959, 43.2699, 95, 175, 60, 262, 226, '#eceeef', 0], ['stade', 4.9821, 45.7653, 170, 175, 45, 260, 226, '#eceeef', 0],
    ['cite', 2.364, 43.2064, 192, 262, 40], ['mont', -1.5114, 48.636, 90, 190, 157], ['pont', 3.0231, 44.0801, 0, 0, 87, 3.0249, 44.0685, 3.0212, 44.0917, -1, [.083, .222, .361, .5, .639, .778, .917], 11, 32, '#eef0f1', '#dfe3e6'],
    ['pont', .2741, 49.43373, 0, 0, 150, .27545, 49.42413, .27275, 49.44333, 56, [.256, .656], 23, 23, '#d9d8d3', '#d9d8d3'],
    /* Royaume-Uni, Irlande, Islande */
    ['westminster', -.12463, 51.50073, 189, 0, 96], ['roue', -.11954, 51.5033, 8, 60, 135], ['pontLevis', -.0754, 51.5055, 201, 0, 65], ['dome', -.09835, 51.51385, 78, 70, 111, 17, '#8f9aa0', '#cdc7b8', 78, 0], ['stade', -.27963, 51.55602, 100, 200, 52, 300, 280, '#e3e5e6', 133],
    ['toile', .00305, 51.50302, 0, 215, 100], ['mat', -.1389, 51.5215, 0, 25, 189, 130, 9, 1], ['stade', -2.2914, 53.4631, 100, 150, 45, 230, 200, '#d7d9da', 0], ['eglise', -1.7975, 51.0648, 90, 90, 123, 135, 32, 26, 0, 0, 123, '#c9bf9f', '#6d747a'],
    ['cantilever', -3.3886, 56.0004, 343, 0, 104], ['pont', -.44983, 53.70614, 0, 0, 125, -.44888, 53.69626, -.45077, 53.71603, 30, [.239, .874], 0, 28, '#d5d3cc', '#c9c7c0', 0, 1], ['orgue', -21.9266, 64.1419, 133, 45, 74.5],
    /* péninsule Ibérique */
    ['sagrada', 2.17436, 41.40363, 315, 75, 172], ['mat', 2.1143, 41.4174, 0, 40, 288, 160, 14, 0], ['obus', 2.1895, 41.4034, 0, 60, 144, 19.5], ['stade', 2.1228, 41.3809, 145, 175, 48, 270, 240, '#d3cfc6', 0], ['stade', -3.68835, 40.45306, 0, 150, 57, 230, 190, '#c3c8cd', 0],
    ['campanile', -5.9924, 37.3862, 0, 70, 104, 14, 70, '#c9a574', '#8d9a9c', 1], ['christ', -9.1712, 38.6784, 0, 45, 110], ['pont', -9.17741, 38.69256, 0, 0, 120, -9.18056, 38.70637, -9.17425, 38.67874, 70, [.51, .832], 0, 24, '#a8402f', '#a8402f', .356, .986],
    ['stade', -9.1847, 38.7527, 120, 160, 43, 230, 200, '#d9dcdf', 0], ['campanile', -8.6146, 41.1458, 0, 30, 75, 8, 52, '#c9c0ae', '#a9a294', 0], ['stade', -8.5839, 41.1618, 130, 150, 40, 220, 190, '#dfe2e4', 0],
    /* Italie, Grèce, Turquie, Balkans */
    ['colisee', 12.49223, 41.89021, 110, 125, 48], ['saintPierre', 12.4539, 41.90216, 270, 130, 136], ['stade', 12.4547, 41.9341, 0, 185, 30, 310, 250, '#e9eaea', 0], ['pise', 10.3966, 43.72301, 90, 45, 56], ['florence', 11.2559, 43.7731, 100, 100, 114],
    ['campanile', 12.339, 45.43405, 0, 40, 98.6, 12, 62, '#9c5442', '#6f9484', 0], ['eglise', 9.1913, 45.4642, 107, 95, 108, 158, 90, 45, 0, 0, 108, '#e3dcd2', '#d6cfc6'], ['stade', 9.1239, 45.4781, 170, 160, 52, 240, 210, '#a8564a', 0],
    ['parthenon', 23.7266, 37.9715, 77, 120, 14, 156], ['mosquee', 28.9799, 41.00855, 123, 90, 55, 16.5, 4, 60, '#b9836c'], ['mosquee', 28.9768, 41.0054, 135, 85, 43, 13, 6, 64, '#b9b8b2'], ['mat', 29.0665, 41.019, 0, 45, 369, 180, 18, 2],
    ['pont', 29.03467, 41.04534, 0, 0, 105, 29.02883, 41.05077, 29.04051, 41.03992, 64, [.148, .837], 0, 33, '#8b9197', '#8b9197'], ['pont', 29.06174, 41.09122, 0, 0, 45, 29.05281, 41.09068, 29.07067, 41.09176, 64, [.139, .861], 0, 39, '#8b9197', '#8b9197'],
    ['pont', 21.77439, 38.31906, 0, 0, 112, 21.7808, 38.30722, 21.76799, 38.33091, 52, [.235, .429, .624, .818], 23, 27, '#e6e7e6', '#dcdedd', .136, .917], ['dome', 20.469, 44.798, 0, 75, 79, 17.5, '#7f9c90', '#eceae4', 65, 4], ['dome', 23.3328, 42.6958, 0, 60, 53, 7, '#c9a23c', '#e0d8c6', 60, 2], ['palais', 26.0875, 44.4275, 100, 210, 84, 270, 240, '#ded6c3', '#cfc7b4', 0, 2],
    /* Allemagne, Autriche, Suisse */
    ['mat', 13.4094, 52.52082, 0, 50, 368, 213, 16, 1], ['palais', 13.3762, 52.51862, 90, 95, 47, 97, 137, '#bdb29b', '#8c8a84', 20, 0], ['stade', 13.2395, 52.5147, 90, 185, 21, 304, 230, '#cfcabb', 0], ['eglise', 6.9583, 50.9413, 95, 95, 157, 144, 60, 61, 2, 1, 109, '#6f6a62', '#5f6b6a'], ['mat', 6.9319, 50.947, 0, 30, 266, 170, 18, 0],
    ['mat', 11.5537, 48.1745, 0, 40, 291, 185, 15, 0], ['stade', 11.6247, 48.2188, 0, 175, 50, 258, 227, '#eceaee', 1], ['eglise', 11.5737, 48.1386, 95, 75, 99, 109, 40, 37, 2, 2, 0, '#a0624a', '#9b4f3b'], ['mat', 8.6545, 50.1353, 0, 35, 337, 222, 29, 0], ['mat', 9.9767, 53.5631, 0, 35, 279, 130, 20, 0],
    ['mat', 6.7617, 51.2179, 0, 30, 240, 170, 16, 0], ['mat', 9.1902, 48.7558, 0, 25, 217, 150, 8, 0], ['mat', 13.8419, 51.0397, 0, 30, 252, 148, 11, 0], ['stade', 7.4519, 51.4926, 0, 150, 50, 220, 190, '#d8c23a', 0], ['eglise', 9.9924, 48.3985, 90, 80, 161.5, 124, 49, 42, 1, 1, 0, '#b3a78d', '#7b4d3f'],
    ['mat', 16.4101, 48.2403, 0, 35, 252, 165, 15, 0], ['eglise', 16.3731, 48.2085, 118, 65, 136, 107, 39, 38, 1, 1, 0, '#9a8f7c', '#8a9a72'], ['roue', 16.3959, 48.2166, 60, 40, 65], ['mat', 8.492, 47.3514, 0, 20, 186, 60, 4, 0], ['jet', 6.1558, 46.2074, 0, 0, 140],
    /* Benelux, Scandinavie */
    ['atomium', 4.3416, 50.8949, 0, 85, 102], ['eglise', 4.4015, 51.2203, 100, 70, 123, 119, 67, 40, 1, 1, 0, '#c4b89c', '#5d666c'], ['mat', 4.4666, 51.9054, 0, 25, 185, 98, 12, 0], ['pont', 4.48667, 51.90911, 0, 0, 125, 4.49032, 51.9077, 4.48302, 51.91053, 15, [.387], 16, 33, '#e4e9ec', '#e4e9ec', .12, .87], ['stade', 4.9419, 52.3144, 40, 150, 73, 235, 190, '#cfd3d6', 0],
    ['pont', 12.8343, 55.578, 0, 0, 147, 12.8965, 55.5655, 12.772, 55.5905, 57, [.4705, .5295], 10, 30, '#c9c8c2', '#d9d8d3'], ['boule', 18.0832, 59.2936, 0, 95, 85], ['mat', 18.1269, 59.3351, 0, 20, 155, 128, 9, 1], ['dome', 24.9521, 60.1704, 0, 50, 62, 7.5, '#6f9c86', '#ecebe6', 40, 4],
    /* Europe centrale et orientale */
    ['palais', 19.0457, 47.5071, 172, 150, 96, 268, 70, '#d9cdb5', '#7a4a3c', 12, 0], ['eglise', 14.4006, 50.0908, 100, 80, 97, 124, 38, 40, 1, 2, 0, '#8d8371', '#5f7f70'], ['mat', 14.4511, 50.0811, 0, 30, 216, 95, 9, 0], ['gradins', 21.006, 52.2318, 8, 130, 237], ['stade', 21.0455, 52.2394, 0, 175, 50, 290, 250, '#d9d9d9', 0],
    ['mat', 25.2147, 54.6871, 0, 35, 326, 165, 14, 0], ['mat', 24.8875, 59.4712, 0, 35, 314, 175, 13, 0], ['mat', 24.1369, 56.9239, 0, 45, 368, 98, 12, 3], ['mat', 30.4536, 50.4711, 0, 60, 385, 80, 12, 3], ['mat', 37.6117, 55.8197, 0, 50, 540, 337, 10, 0],
    ['dome', 30.3061, 59.9341, 0, 75, 101, 11, '#c9a23c', '#b9ab98', 90, 4], ['stade', 37.5537, 55.7158, 160, 185, 50, 310, 250, '#e4e1d6', 0]
  ];

  /* ---------- ce qui se dessine se heurte : chaque volume range son corps plein, neuf nombres (repère du monument, altitudes vraies une fois bâti) :
     genre, x, z d’un bout, altitudes du bas et du haut, demi-largeur en bas, en haut, x, z de l’autre bout.
     Genre 0 : un profil qui court d’un bout à l’autre, bouts ronds (fût, coupole : les deux bouts confondus) ; 1 : le même, bouts coupés net (mur, toit, tablier) ;
     2 : une poutre en biais, du premier bout, à la première altitude, au second. */
  function heurte(c, j, x, y, z, r) {                                                         // la sphère de rayon r en (x, y, z) touche-t-elle le corps rangé en j ?
    var y0 = c[j + 3], y1 = c[j + 4], dx = c[j + 7] - c[j + 1], dz = c[j + 8] - c[j + 2], dy = y1 - y0, R = c[j + 5], l, t, u, v; x -= c[j + 1]; z -= c[j + 2];
    if (c[j] === 2) { t = borne((x * dx + (y - y0) * dy + z * dz) / (dx * dx + dy * dy + dz * dz || 1), 0, 1); x -= dx * t; y -= y0 + dy * t; z -= dz * t; return x * x + y * y + z * z < (R + r) * (R + r); }
    if (y + r < y0 || y - r > y1) return false;
    R += (c[j + 6] - R) * borne((y - y0) / dy, 0, 1); dy = Math.max(y0 - y, 0, y - y1); l = Math.sqrt(dx * dx + dz * dz) || 1; dx /= l; dz /= l; u = x * dx + z * dz;
    if (c[j]) { v = Math.max(0, Math.abs(z * dx - x * dz) - R); u = Math.max(-u, 0, u - l); return u * u + v * v + dy * dy < r * r; }
    u = borne(u, 0, l); x -= dx * u; z -= dz * u; v = Math.max(0, Math.sqrt(x * x + z * z) - R); return v * v + dy * dy < r * r;
  }
  function heurteMonument(o, X, y, Z, r) {                                                    // (X, Z) absolus ; le corps touché (son rang + 1), 0 si rien
    var c = o.corps, j; X -= o.X; Z -= o.Z; if (!c || Math.abs(X) > o.r + r || Math.abs(Z) > o.r + r) return 0;
    for (j = 0; j < c.length; j += 9) if (heurte(c, j, X, y, Z, r)) return j + 1;
    return 0;
  }

  /* ---------- des volumes de plus pour le modeleur du décor (GG.sim.decor : Maq) */
  function poutre(m, a, b, c, col, lum) {                                                     // section carrée de demi-côté c, entre deux points
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, h = Math.sqrt(dx * dx + dz * dz), ux, uz, vx, vy, vz, i, p = [], q = [], s, t;
    dx /= l; dy /= l; dz /= l; if (h < l * .02) { ux = 0; uz = 1; } else { ux = dz * l / h; uz = -dx * l / h; } vx = dy * uz; vy = dz * ux - dx * uz; vz = -dy * ux;
    for (i = 0; i < 4; i++) { s = (i === 0 || i === 3 ? 1 : -1) * c; t = (i < 2 ? 1 : -1) * c; p.push([a[0] + ux * s + vx * t, a[1] + vy * t, a[2] + uz * s + vz * t]); q.push([b[0] + ux * s + vx * t, b[1] + vy * t, b[2] + uz * s + vz * t]); }
    for (i = 0; i < 4; i++) m.face(p[i], p[(i + 1) % 4], q[(i + 1) % 4], q[i], col, lum);
    if (!m.muet) m.corps(2, a[0], a[2], a[1], b[1], c * 1.1, 0, b[0], b[2]);
  }
  function ruban(m, a, b, w, n, col, lum) {                                                   // un plat de largeur w, dans le plan de normale n
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], x = dy * n[2] - dz * n[1], y = dz * n[0] - dx * n[2], z = dx * n[1] - dy * n[0], l = w / 2 / (Math.sqrt(x * x + y * y + z * z) || 1); x *= l; y *= l; z *= l;
    m.face([a[0] - x, a[1] - y, a[2] - z], [b[0] - x, b[1] - y, b[2] - z], [b[0] + x, b[1] + y, b[2] + z], [a[0] + x, a[1] + y, a[2] + z], col, lum);
  }
  function tronc(m, x, z, y0, y1, L0, l0, L1, l1, col, lum) {                                 // tronc de pyramide
    var i, a = [], b = [], s, t; for (i = 0; i < 4; i++) { s = i === 1 || i === 2 ? .5 : -.5; t = i < 2 ? .5 : -.5; a.push([x + s * L0, y0, z + t * l0]); b.push([x + s * L1, y1, z + t * l1]); }
    for (i = 0; i < 4; i++) m.face(a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i], col, lum); m.face(b[0], b[1], b[2], b[3], col, 0);
    for (s = L0 - L1 > 3 ? 3 : 1, i = 0; i < s; i++) { t = (L0 + (L1 - L0) * (i + .5) / s) / 2; m.corps(1, x - t, z, y0 + (y1 - y0) * i / s, y0 + (y1 - y0) * (i + 1) / s, (l0 + (l1 - l0) * i / s) / 2, (l0 + (l1 - l0) * (i + 1) / s) / 2, x + t, z); }
  }
  /* rocher à pans coupés : plateau de demi-axes rx et rz à la hauteur y, paroi, puis talus jusqu’au sol ; chaque pan a sa pente et sa teinte */
  function rocher(m, x, z, rx, rz, y, n, talus) {
    var i, j, t, c, d, k = Math.min(rx, rz), a = [], b = [], e = [], r = function (i, f, g) { return .5 + .5 * Math.sin((i % n) * f + g); }, teinte = function (R, V, B, q) { return [R * q, V * q, B * q]; };
    for (i = 0; i <= n; i++) {
      t = (i % n + .3 * r(i, 7.1, 0)) / n * 2 * Math.PI; c = Math.cos(t) * rx * (.88 + .14 * r(i, 4.7, 2)); d = Math.sin(t) * rz * (.88 + .14 * r(i, 4.7, 2)); j = 1.05 + (talus - 1.05) * (.55 + .45 * r(i, 3.1, 1));
      a.push([x + c, y, z + d]); e.push([x + c * j, Math.min(y - 3, m.sol(x + c * j, z + d * j) - 1.5), z + d * j]); t = .42 + .3 * r(i, 5.9, 4); b.push([x + c * 1.04, y + (e[i][1] - y) * t, z + d * 1.04]);
    }
    for (i = 0; i < n; i++) {
      m.face([x, y, z], a[i + 1], a[i], null, teinte(.40, .36, .28, .94 + .12 * r(i, 2.3, 0)), .1);
      m.face(b[i + 1], b[i], a[i], a[i + 1], teinte(.40, .34, .24, .72 + .4 * r(i, 6.3, 1)), .16); m.face(e[i + 1], e[i], b[i], b[i + 1], teinte(.24, .23, .13, .8 + .35 * r(i, 8.7, 3)), .06);
    }
    m.corps(0, x - rx + k, z - rz + k, y - 9, y, k * talus, k, x + rx - k, z + rz - k); m.assis = m.k;      // le rocher vient d’abord dans sa forme, déjà posé sur le sol
  }
  function faitage(m, x, z, y, h, L, l, col, mur, lum) {                                       // toit à deux pans, faîte le long de x
    var a = x - L / 2, b = x + L / 2, c = z - l / 2, d = z + l / 2; m.face([a, y, d], [b, y, d], [b, y + h, z], [a, y + h, z], col); m.face([b, y, c], [a, y, c], [a, y + h, z], [b, y + h, z], col);
    m.face([b, y, d], [b, y, c], [b, y + h, z], null, mur, lum); m.face([a, y, c], [a, y, d], [a, y + h, z], null, mur, lum);
    m.corps(1, a, z, y, y + h, l / 2, 0, b, z);
  }
  function sphere(m, x, y, z, r, col, lum, bas) { var l = [], i; for (i = bas || 0; i <= 8; i++) l.push([-Math.cos(i * Math.PI / 8) * r, Math.max(.02, Math.sin(i * Math.PI / 8) * r), 0, lum]); m.muet = true; m.tour(x, y, z, l, 14, 'y', col); m.muet = false; m.corps(2, x, z, y, y, r, 0, x, z); }
  function coupole(m, x, y, z, r, h, col, lum, n) { var l = [], i, a; for (i = 0; i <= 5; i++) { a = i * Math.PI / 10; l.push([Math.sin(a) * h, Math.max(.05, Math.cos(a) * r), 0, lum]); } m.tour(x, y, z, l, n || 14, 'y', col); }
  function minaret(m, x, z, h, col) { m.tour(x, -3, z, [[0, 2.3, 0, .3], [h * .62, 1.9, 0, .3], [h * .63, 2.9, 0, .5], [h * .65, 2.9, 0, .5], [h * .66, 1.6, 0, .3], [h * .84, 1.4, 0, .3], [h * .85, 1.7, '#6c757c'], [h + 3, .05, '#6c757c']], 9, 'y', col); }

  function tribune(m, a, b, u, v, l) {                                                        // corps d’un secteur d’anneau ovale (demi-axes a, b), de l’angle u à v ; l : tranches [bas, haut, bord intérieur, bord extérieur] (parts des demi-axes)
    var x = (Math.cos(u) + Math.cos(v)) / 2 * a, z = (Math.sin(u) + Math.sin(v)) / 2 * b, dx = (Math.cos(v) - Math.cos(u)) / 2 * a, dz = (Math.sin(v) - Math.sin(u)) / 2 * b, d = Math.abs(x * dz - z * dx) / Math.sqrt(dx * dx + dz * dz) / 2;
    l.forEach(function (t) { var k = (t[2] + t[3]) / 2, e = (t[3] - t[2]) * d; m.corps(1, x * k - dx, z * k - dz, t[0], t[1], e, e, x * k + dx, z * k + dz); });
  }

  /* ---------- les formes : m, le modeleur posé au pied du monument (x vers le cap, z à sa droite) ; p, la ligne de la table */
  var FORMES = {
    eiffel: function (m, p) {                                                              // quatre pieds en treillis qui se rejoignent, trois étages, une flèche ; dorée la nuit
      var co = '#5f4c3b', H = [0, 14, 28, 43, 57, 76, 96, 115, 140, 170, 205, 240, 276], W = [62.5, 52.5, 44, 37.5, 33, 27.5, 23.5, 20, 15.5, 11.6, 8.6, 6.6, 5.2], E = [26, 22.5, 19.5, 17, 15, 13, 11.5, 10.5], N = [[0, 0, 1], [1, 0, 0], [0, 0, 1], [1, 0, 0]], i, j, k, s, t, a, b, x, y;
      function pied(i) { var o = W[i], n = i < 8 && k < 4 ? o - E[i] : -o; return [[s * o, H[i], t * o], [s * n, H[i], t * o], [s * n, H[i], t * n], [s * o, H[i], t * n]]; }
      function corpsPied(f) { var g = function (q) { return a[q[0]][q[1]] + (b[q[0]][q[1]] - a[q[0]][q[1]]) * f; }, e = Math.abs(g([0, 0]) - g([2, 0])) / 2, X = (g([0, 0]) + g([2, 0])) / 2, Z = (g([0, 2]) + g([2, 2])) / 2, h = H[i + 1] - H[i]; m.corps(1, X - e, Z, H[i] + h * (f - .25), H[i] + h * (f + .25), e, e, X + e, Z); }
      for (m.muet = true, k = 0; k < 5; k++) {
        s = k & 1 ? 1 : -1; t = k & 2 ? 1 : -1;
        for (i = k < 4 ? 0 : 7; i < (k < 4 ? 7 : 12); i++) {
          a = pied(i); b = pied(i + 1); x = (a[0][0] + a[2][0]) / 2; y = (a[0][2] + a[2][2]) / 2;
          for (j = 0; j < 4; j++) { poutre(m, a[j], b[j], k < 4 ? 1.1 : .8, co, .55); ruban(m, a[j], b[(j + 1) % 4], .9, N[j], co, .5); ruban(m, a[(j + 1) % 4], b[j], .9, N[j], co, .5); }
          poutre(m, [x, H[i], y], [(b[0][0] + b[2][0]) / 2, H[i + 1], (b[0][2] + b[2][2]) / 2], Math.abs(a[0][0] - a[2][0]) * .2, co, .3); for (j = 0; j < 2; j++) corpsPied(.25 + j / 2);
        }
        if (k < 4) for (i = 0; i < 8; i++) {                                                  // les arches
          a = (i / 4 - 1) * 37; b = ((i + 1) / 4 - 1) * 37; x = 13 + 39 * Math.sqrt(Math.max(0, 1 - a * a / 1369)); y = 13 + 39 * Math.sqrt(Math.max(0, 1 - b * b / 1369)); j = function (h) { return (62 - h * .52) * (k & 1 ? 1 : -1); };
          if (k & 2) { ruban(m, [a, x, j(x)], [b, y, j(y)], 3.4, [0, 0, 1], co, .6); m.corps(2, a, j(x), x, y, 1.7, 0, b, j(y)); } else { ruban(m, [j(x), x, a], [j(y), y, b], 3.4, [1, 0, 0], co, .6); m.corps(2, j(x), a, x, y, 1.7, 0, j(y), b); }
        }
      }
      m.muet = false; for (k = 0; k < 4; k++) m.boite(k & 1 ? 49.5 : -49.5, -4, k & 2 ? 49.5 : -49.5, 29, 5, 29, '#a89f8c', .2); m.boite(0, 55, 0, 71, 6, 71, '#7d6850', .55); m.boite(0, 113, 0, 41, 5, 41, '#7d6850', .55); m.boite(0, 273, 0, 17, 8, 17, '#7d6850', .7); m.tour(0, 281, 0, [[0, 6], [9, 5, 0, .8], [16, 1.6, 0, .8]], 8, 'y', co); poutre(m, [0, 296, 0], [0, 330, 0], .9, co, .6);
    },
    arc: function (m, p) {                                                                 // une arche : largeur en travers de l’axe, profondeur, haut et large de l’ouverture, couleur ; 1 : voûtée, à corniche
      var H = p[5], L = p[6], l = p[7], h = p[8], o = p[9], w = (L - o) / 2, i; for (i = -1; i < 2; i += 2) { m.boite(0, -4, i * (o + w) / 2, l, h + 4, w, p[10], .28); } m.boite(0, h, 0, l, H - h, L, p[10], .32);
      if (!p[11]) return; m.boite(0, H * .74, 0, l + 2.4, 1.6, L + 2.4, '#b9ab8b', .42); m.boite(0, H * .95, 0, l + 1.4, 1.2, L + 1.4, '#b9ab8b', .42);
      for (i = 0; i < 8; i++) {
        o = p[9] / 2; w = [-Math.cos(i * Math.PI / 8) * o, h - o + Math.sin(i * Math.PI / 8) * o]; o = [-Math.cos((i + 1) * Math.PI / 8) * o, h - o + Math.sin((i + 1) * Math.PI / 8) * o];
        [-l / 2, l / 2].forEach(function (x) { m.face([x, w[1], w[0]], [x, o[1], o[0]], [x, h, o[0]], [x, h, w[0]], p[10], .3); }); m.face([-l / 2, w[1], w[0]], [l / 2, w[1], w[0]], [l / 2, o[1], o[0]], [-l / 2, o[1], o[0]], '#a89b7e', .7);
      }
    },
    dome: function (m, p) {                                                                // rayon et couleur de la coupole, couleur des murs, côté du corps, nombre de petites coupoles
      var H = p[5], r = p[6], L = p[9], h = r ? H - r * 3.6 : H * .62, i, a, q = [[1, 1], [-1, -1], [1, -1], [-1, 1]]; m.boite(0, -5, 0, L, h * .55 + 5, L * .8, p[8], .22); m.boite(0, h * .5, 0, L * .62, h * .18, L * .62, p[8], .26);
      if (r) { m.tour(0, h * .6, 0, [[0, r * 1.06, 0, .3], [h * .4 + r * .35, r * 1.02, 0, .34]], 16, 'y', p[8]); coupole(m, 0, h + r * .35, 0, r, r * 1.45, p[7], .42, 18); m.tour(0, h + r * 1.75, 0, [[0, r * .2, 0, .5], [r * .75, r * .16, 0, .5], [r * 1.85, .1, 0, .4]], 8, 'y', p[8]); }
      for (i = 0; i < p[10]; i++) { a = r ? r * .45 : 3.4; m.tour(q[i][0] * L * .32, 0, q[i][1] * L * .27, [[0, a * 1.1, 0, .25], [h * (r ? .92 : 1.45), a, 0, .3]], 10, 'y', p[8]); if (r) coupole(m, q[i][0] * L * .32, h * .92, q[i][1] * L * .27, a, a * 1.7, p[7], .4, 10); }
    },
    eglise: function (m, p) {                                                              // longueur, largeur, faîte de la nef, tours de façade, leur coiffe (0 plate, 1 flèche, 2 bulbe), flèche de croisée, pierre, toit
      var H = p[5], L = p[6], l = p[7], h = p[8] * .72, g = p[8] - h, n = p[9], t = p[10], w = l * (n > 1 ? .36 : .42), x = -L / 2 + w / 2, i, z, y = t === 1 ? H * .56 : t ? H * .86 : H;
      m.boite(0, -4, 0, L * .92, h * .62 + 4, l, p[12], .2); m.boite(0, h * .6, 0, L * .9, h * .4, l * .5, p[12], .26); faitage(m, 0, 0, h, g, L * .9, l * .52, p[13], p[12], .2); m.boite(L * .14, -4, 0, l * .5, h + 4, l * 1.55, p[12], .22);
      m.face([L * .14 - l * .26, h, l * .78], [L * .14 + l * .26, h, l * .78], [L * .14, h + g, l * .78], null, p[12]); m.face([L * .14 - l * .26, h, l * .78], [L * .14, h + g, l * .78], [L * .14, h + g, -l * .78], [L * .14 - l * .26, h, -l * .78], p[13]); m.face([L * .14 + l * .26, h, -l * .78], [L * .14, h + g, -l * .78], [L * .14, h + g, l * .78], [L * .14 + l * .26, h, l * .78], p[13]); m.corps(1, L * .14, -l * .78, h, h + g, l * .26, 0, L * .14, l * .78);
      for (i = 0; i < n; i++) {
        z = n > 1 ? (i ? 1 : -1) * (l - w) / 2 : 0; m.boite(x, -4, z, w, y + 4, w, p[12], .3); if (t === 1) m.tour(x, y, z, [[0, w * .5, 0, .36], [H - y, .15, 0, .36]], 8, 'y', p[12]); else if (t) coupole(m, x, y, z, w * .48, H - y, '#6f9484', .3, 10);
      }
      if (p[11]) { m.boite(L * .14, h, 0, l * .2, g + (p[11] - h) * .22, l * .2, p[12], .3); m.tour(L * .14, h + g + (p[11] - h) * .2, 0, [[0, l * .12, 0, .35], [(p[11] - h) * .8 - g, .1, 0, .35]], 8, 'y', p[13]); }
    },
    campanile: function (m, p) {                                                           // côté, haut du fût, brique, coiffe, 1 : lanterne étagée plutôt que pyramide
      var H = p[5], w = p[6], h = p[7], f = (H - h) * .42; m.boite(0, -4, 0, w, h + 4, w, p[8], .3); m.boite(0, h, 0, w * .92, f, w * .92, '#e2dccd', .5); if (p[10]) { m.boite(0, h + f, 0, w * .55, f * .6, w * .55, p[8], .4); m.tour(0, h + f * 1.6, 0, [[0, w * .2], [H - h - f * 1.6, .2]], 8, 'y', p[9]); } else tronc(m, 0, 0, h + f, H, w * .95, w * .95, .4, .4, p[9], .25);
    },
    garde: function (m, p) {                                                               // Notre-Dame de la Garde : le rocher et son fort, la nef rayée, le dôme, le clocher et sa Vierge dorée ; illuminée toute la nuit
      var g = '#e6dfcf', v = '#8d9a86', i; rocher(m, 0, 0, 60, 37, -6, 13, 1.4); m.boite(2, -8, 0, 92, 9, 40, '#cfc4ac', .30);
      m.boite(6, 0, 0, 46, 19, 17, g, .62); m.boite(6, 6, 0, 46.4, 1.6, 17.4, v, .5); m.boite(6, 12, 0, 46.4, 1.6, 17.4, v, .5); faitage(m, 6, 0, 19, 4, 46, 17, '#7d8f8c', g, .5); m.boite(18, 0, 0, 13, 21, 25, g, .62);
      m.tour(18, 20, 0, [[0, 6.6, 0, .7], [9, 6.4, 0, .7]], 12, 'y', g); coupole(m, 18, 29, 0, 6.4, 7.5, '#7d8f8c', .6, 12); m.boite(-22, 0, 0, 11.5, 41, 11.5, g, .72); for (i = 1; i < 6; i++) m.boite(-22, i * 6.8, 0, 11.9, 1.5, 11.9, v, .5);
      m.tour(-22, 41, 0, [[0, 4.4, 0, .8], [8, 3.9, 0, .8], [8.4, 2.4, '#c9a23c', .95], [14, 1.9, '#d8b13f', 1], [18.5, .4, '#d8b13f', 1]], 9, 'y', g);
    },
    mat: function (m, p) {                                                                 // tour de télévision : hauteur de la nacelle, son rayon ; 0 galette, 1 boule ou tambour, 2 longue goutte, 3 trépied
      var H = p[5], h = p[6], R = p[7], b = Math.max(3.2, Math.min(H * .035, h * .055)), t = Math.max(2, b * .42), g = '#c9c6bf', v = '#39434c', y = h + 9, i, a;
      if (p[8] === 3) { for (i = 0; i < 3; i++) { a = i * 2.094; poutre(m, [Math.cos(a) * h * .42, -4, Math.sin(a) * h * .42], [0, h * 1.05, 0], 3.4, g, .25); } m.tour(0, h * .9, 0, [[0, 5], [H * .42, 3.6]], 8, 'y', g); m.boite(0, h, 0, R, 9, R, v, .45); m.boite(0, h + 95, 0, R * .8, 8, R * .8, v, .45); y = h + H * .4; t = 3.6; }
      else {
        m.tour(0, -4, 0, [[0, b * 1.5], [h * .16, b, 0, .12], [h - (p[8] === 2 ? h * .4 : p[8] ? 0 : 9), t * 1.1, 0, .12]], 12, 'y', g);
        if (p[8] === 1) sphere(m, 0, h, 0, R, '#aab2b8', .35); else if (p[8] === 2) m.tour(0, h * .58, 0, [[0, t], [h * .16, R * .75, v, .35], [h * .34, R, v, .35], [h * .62, R * .8, v, .35], [h * .8, t, g]], 14, 'y', g);
        else m.tour(0, h - 10, 0, [[0, t], [5, R * .72], [8, R, v, .55], [13, R, v, .55], [14, R * .98], [18, R * .7, v, .5], [21, R * .66], [24, t * .8]], 16, 'y', g);
        y = p[8] === 2 ? h * 1.38 : h + (p[8] ? R : 13);
      }
      for (i = 0; i < 5; i++) { a = (H - y) / 5; m.tour(0, y + a * i, 0, [[0, t * (.62 - .11 * i)], [a, t * (.55 - .11 * i)]], 6, 'y', i & 1 ? '#e9e6de' : '#b03a2c'); }
      m.boite(0, H - 1, 0, 2.4, 2.4, 2.4, [1, .02, .01], 1);
    },
    stade: function (m, p) {                                                               // long, large, couleur du toit ; arche (m), 1 : coque gonflée, lumineuse la nuit ; nombre de mâts au-dessus du toit
      var H = p[5], a = p[6] / 2, b = p[7] / 2, n = 28, i, j, u, v, x, y, l, q, s, c = p[8], d = parseInt(c.slice(1), 16) - 0x0D0D0D;      // d : un pan de toit sur deux, un peu plus sombre
      function pt(w, h, r) { return [Math.cos(w) * a * r, h, Math.sin(w) * b * r]; }
      d = '#' + (d | 1 << 24).toString(16).slice(-6);
      if (p[9] === 1) { m.muet = true; m.tour(0, -4, 0, [[0, .95, '#8f918f', .1], [H * .72 + 4, 1, c, .8], [H + 4, .985, c, .8], [H + 6, .64, c, .8], [H + 1, .64, '#5e6266', .4], [6, .5, '#6d3a3c', .5], [4.6, .45, '#7b7f80', .4]], n, 'y', c, a, b); m.muet = false; }
      else for (l = [[-4, .95], [H * .6, .965, '#7f8f9c', '#93a1ac', .07], [H * .64, .99, '#e3e5e6', '#e3e5e6', .16], [H * .66, .93, '#8c9296', '#8c9296', .1], [H * .86, .93, '#38424b', '#454f57', .5], [H * .92, 1.05, '#9aa1a6', '#a4abb0', .16], [H, 1.055, c, c, .12], [H + 4, .64, c, d, .045], [H + 1, .635, '#9db0bc', '#9db0bc', .5], [H * .84, .87, '#4b5156', '#555b60', .4], [H * .8, .87, '#4b5156', '#4b5156', .4],
        [H * .44, .735, '#7d3d3f', '#8d4a4a', .5], [H * .36, .725, '#dcdedf', '#dcdedf', .8], [5, .5, '#8a4245', '#804143', .5], [.6, .47, '#d2d5d6', '#d2d5d6', .7], [.6, 0, '#5d6b52', '#5d6b52', .4]], i = 0; i < n; i++) {
        u = i * 2 * Math.PI / n; v = (i + 1) * 2 * Math.PI / n;
        for (j = 1; j < l.length; j++) { q = l[j - 1]; s = l[j]; m.face(pt(v, q[0], q[1]), pt(u, q[0], q[1]), pt(u, s[0], s[1]), s[1] ? pt(v, s[0], s[1]) : null, s[i & 1 ? 3 : 2], s[4]); }      // façade vitrée, galerie en retrait, toit posé comme un disque, deux volées de gradins
        m.muet = true; poutre(m, pt(u, -4, .97), pt(u, H * .93, 1.03), .6, '#d9dcde', .12); m.muet = false;
      }
      for (i = 0; i < 8; i++) m.face([i * 13.5 - 54, 1.2, 35], [i * 13.5 - 40.5, 1.2, 35], [i * 13.5 - 40.5, 1.2, -35], [i * 13.5 - 54, 1.2, -35], i & 1 ? '#3f7a2f' : '#4c8a39', .75);
      for (i = 0; i < (p[10] || 0); i++) { u = (i + .5) * 2 * Math.PI / p[10]; poutre(m, pt(u, H, .86), pt(u, H + 14, .92), .55, '#eceeef', .5); }
      if (p[9] > 1) for (i = 0; i < 16; i++) { u = i * Math.PI / 16; v = (i + 1) * Math.PI / 16; x = -Math.cos(u) * 157; y = -Math.cos(v) * 157; poutre(m, [x, Math.sin(u) * p[9], -b * .5 - Math.sin(u) * 22], [y, Math.sin(v) * p[9], -b * .5 - Math.sin(v) * 22], 3.2, '#eceeef', .8); }
      l = p[9] === 1 ? [[-4, H * .3, .5, .97], [H * .3, H * .6, .54, .99], [H * .6, H, .59, 1], [H, H + 6, .64, 1]] : [[-4, H * .2, .5, .985], [H * .2, H * .42, .6, 1], [H * .42, H * .62, .735, 1.01], [H * .62, H * .84, .8, 1.03], [H * .84, H * .94, .78, 1.055], [H * .94, H + 4, .635, 1.055]];
      for (i = 0; i < n; i++) tribune(m, a, b, i * 2 * Math.PI / n, (i + 1) * 2 * Math.PI / n, l);
    },
    palais: function (m, p) {                                                              // long, large, pierre, toit, rayon de la coupole ; 1 : ailes en U et cour, 2 : gradins
      var H = p[5], L = p[6], l = p[7], h = p[10] ? Math.min(29, H * .6) : H, i, k = p[11];
      if (k === 1) { m.boite(-20, -4, 0, 45, h * .8 + 4, L, p[8], .3, p[9]); for (i = -1; i < 2; i += 2) { m.boite(60, -4, i * 62, 130, h * .75 + 4, 26, p[8], .3, p[9]); m.boite(-20, -4, i * L * .33, 46, h * .8 + 4, L * .3, p[8], .3, p[9]); } }
      else if (k === 2) { m.boite(0, -6, 0, l, H * .42 + 6, L, p[8], .3, p[9]); m.boite(0, H * .42, 0, l * .72, H * .28, L * .74, p[8], .36, p[9]); m.boite(0, H * .7, 0, l * .38, H * .3, L * .4, p[8], .44, p[9]); }
      else { i = Math.min(L, l) / 2; m.boite(0, -4, 0, L, h * .8 + 4, l, p[8], .3, p[9]); faitage(m, 0, 0, h * .8, h * .3, L * .98, l * .8, p[9], p[8], .2); for (i = 0; i < 4; i++) { m.boite((i & 1 ? .47 : -.47) * L, 0, (i & 2 ? .42 : -.42) * l, 9, h * 1.35, 9, p[8], .36); tronc(m, (i & 1 ? .47 : -.47) * L, (i & 2 ? .42 : -.42) * l, h * 1.35, h * 1.75, 9, 9, .3, .3, p[9], .2); } }
      if (p[10]) { m.tour(0, h * .8, 0, [[0, p[10] * 1.1, 0, .4], [H * .72 - h * .8, p[10], 0, .4]], 12, 'y', p[8]); coupole(m, 0, H * .72, 0, p[10], H * .17, p[9], .35, 12); m.tour(0, H * .88, 0, [[0, p[10] * .22, 0, .4], [H * .12, .1]], 6, 'y', p[9]); }
    },
    gradins: function (m, p) {                                                             // gratte-ciel à étages et à flèche
      var g = '#c8b795'; m.boite(0, -4, 0, 130, 34, 110, g, .3); m.boite(0, 30, 0, 62, 24, 62, g, .34); m.boite(0, 54, 0, 40, 96, 40, g, .4); m.boite(0, 150, 0, 29, 24, 29, g, .5); m.tour(0, 174, 0, [[0, 11, 0, .6], [18, 8, 0, .6], [63, .3, 0, .5]], 8, 'y', g);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (q) { m.boite(q[0] * 23, 30, q[1] * 23, 13, 42, 13, g, .36); tronc(m, q[0] * 23, q[1] * 23, 72, 84, 13, 13, 2, 2, g, .3); });
    },
    roue: function (m, p) {                                                                // grande roue, dans le plan du cap
      var R = p[5] * .445, y = p[5] - R, n = 28, i, a, b, e = R > 40 ? '#e9ecef' : '#7c4a3c'; function q(a, r) { return [Math.cos(a) * r, y + Math.sin(a) * r, 0]; }
      for (i = 0; i < n; i++) { a = i / n * 6.2832; b = (i + 1) / n * 6.2832; poutre(m, q(a, R), q(b, R), .9, e, .9); if (!(i & 1)) poutre(m, q(a, 0), q(a, R), .16, e, .5); m.boite(Math.cos(a) * (R + 2.4), y + Math.sin(a) * (R + 2.4) - 1.8, 0, 3.6, 3.6, 5.6, '#cfe0e8', .7); }
      poutre(m, [-R * .32, -2, 14 + R * .2], [0, y, 3], 1.3, e, .4); poutre(m, [R * .32, -2, 14 + R * .2], [0, y, 3], 1.3, e, .4); poutre(m, [0, y, -4], [0, y, 6], 2, e, .4);
    },
    westminster: function (m, p) {                                                         // tour de l’horloge et ses quatre cadrans, palais à clochetons le long du fleuve, tour carrée au bout
      var g = '#bca988', r = '#5c6468', i; m.boite(0, -4, 0, 12, 66, 12, g, .42); m.boite(0, 55, 0, 13.5, 13, 13.5, '#cfc09a', .7); tronc(m, 0, 0, 68, 88, 13, 13, 3.2, 3.2, r, .2); m.tour(0, 88, 0, [[0, 1.6], [8, .1]], 6, 'y', '#c9a23c');
      function cadran(u, v) { function c(s, y) { return [u * 6.9 - v * s, 61.5 + y, v * 6.9 + u * s]; } m.face(c(3.7, -1.5), c(-3.7, -1.5), c(-3.7, 1.5), c(3.7, 1.5), '#f3efe2', 1); [-1, 1].forEach(function (k) { m.face(c(3.7 * k, 1.5 * k), c(-3.7 * k, 1.5 * k), c(-1.5 * k, 3.7 * k), c(1.5 * k, 3.7 * k), '#f3efe2', 1); }); }
      cadran(1, 0); cadran(-1, 0); cadran(0, 1); cadran(0, -1); for (i = 0; i < 22; i++) m.tour(28 + (i >> 1) * 23.4, 8, i & 1 ? 7 : -35, [[0, 1.8, 0, .4], [18, 1.5, 0, .4], [25, .1]], 5, 'y', g);
      m.boite(150, -4, -14, 262, 25, 42, g, .32, r); m.boite(150, 20, -14, 250, 5, 16, r); m.boite(272, -4, 6, 23, 86, 23, g, .42); for (i = 0; i < 4; i++) m.tour(272 + (i & 1 ? 10.5 : -10.5), 78, 6 + (i & 2 ? 10.5 : -10.5), [[0, 2.4], [20, .2]], 6, 'y', g); m.tour(142, 24, -14, [[0, 9, 0, .3], [30, 8, 0, .3], [68, .3]], 8, 'y', g);
    },
    pontLevis: function (m, p) {                                                           // deux tours gothiques, passerelles, travées suspendues
      var g = '#b3ab98', b = '#5b93bd', i, k, x; for (i = -1; i < 2; i += 2) {
        x = i * 40; m.boite(x, -10, 0, 21, 16, 34, '#a39c8c'); m.boite(x, 6, 0, 13, 41, 18, g, .4); tronc(m, x, 0, 47, 65, 11, 14, 1.4, 3, '#59636a', .2); for (k = 0; k < 4; k++) m.tour(x + (k & 1 ? 6.5 : -6.5), 6, k & 2 ? 9 : -9, [[0, 1.9, 0, .4], [43, 1.7, 0, .4], [54, .1, '#59636a']], 7, 'y', g);
        m.boite(i * 88, 7.5, 0, 82, 1.6, 18, '#8b9aa3', .1); m.boite(i * 134, -10, 0, 9, 32, 20, g, .3); for (k = -1; k < 2; k += 2) { poutre(m, [i * 47, 43, k * 8], [i * 100, 14, k * 8], .9, b, .5); poutre(m, [i * 100, 14, k * 8], [i * 130, 21, k * 8], .9, b, .5); }
      }
      m.boite(0, 7.5, 0, 62, 1.6, 15, '#8b9aa3', .1); for (k = -1; k < 2; k += 2) m.boite(0, 41, k * 6, 68, 4, 3.4, b, .5);
    },
    toile: function (m, p) {                                                               // grande tente blanche et ses mâts jaunes
      var i, a; m.tour(0, -2, 0, [[0, 183, 0, .15], [12, 181, 0, .3], [27, 150, 0, .34], [39, 105, 0, .36], [48, 55, 0, .36], [53, .1, 0, .36]], 36, 'y', '#e4e4df'); for (i = 0; i < 12; i++) { a = i * .5236 + .26; poutre(m, [Math.cos(a) * 104, 34, Math.sin(a) * 104], [Math.cos(a) * 124, 100, Math.sin(a) * 124], 1.5, '#e2ad1f', .7); }
    },
    boule: function (m, p) { sphere(m, 0, 30, 0, 55, '#e9eaec', .5, 1); },
    obus: function (m, p) { var r = p[6], l = [[0, r * .92, '#8a3b46', .7], [40, r, '#7c4660', .7], [80, r * .97, '#4f5f86', .7], [112, r * .8, '#5d7f9c', .7], [132, r * .5, '#87a7b8', .7], [144, .1, '#a9c0cb', .7]]; m.tour(0, -2, 0, l, 16, 'y', '#6b5a78'); },
    jet: function (m, p) { m.muet = true; m.tour(0, 0, 0, [[0, .4, 0, .9], [70, 1.6, 0, .9], [118, 3.4, 0, .9], [136, 5, 0, .8], [140, 1, 0, .8]], 8, 'y', '#f2f6f8'); m.tour(9, 40, 3, [[0, 7, '#dfe8ec', .3], [50, 6, '#e8eef1', .5], [92, 3, '#f2f6f8', .7]], 7, 'y', '#e8eef1'); m.muet = false; },
    christ: function (m, p) {                                                              // quatre piliers, une statue aux bras ouverts
      var g = '#cfc8b9', i; for (i = 0; i < 4; i++) poutre(m, [i & 1 ? 10 : -10, -3, i & 2 ? 9 : -9], [i & 1 ? 5.5 : -5.5, 78, i & 2 ? 5.5 : -5.5], 2.4, g, .35); m.boite(0, 76, 0, 16, 6, 16, g, .4); tronc(m, 0, 0, 82, 104, 6.4, 6.4, 5, 6.4, '#e2dccf', .6); m.boite(0, 99, 0, 3.4, 3.2, 28, '#e2dccf', .6); m.boite(0, 104.5, 0, 3.2, 4.4, 3, '#e2dccf', .6);
    },
    orgue: function (m, p) {                                                               // façade en orgues de basalte, longue nef
      var g = '#d6d2c8', i, k; m.boite(-22, -3, 0, 9, 62, 9, g, .5); tronc(m, -22, 0, 59, 74.5, 9, 9, .6, .6, g, .5); for (i = 1; i < 11; i++) for (k = -1; k < 2; k += 2) m.boite(-22 + i * .5, -3, k * (3.6 + i * 2.3), 5, 3 + 58 * Math.pow(1 - i / 12, 1.7), 2.1, g, .5);
      m.boite(8, -3, 0, 50, 24, 17, g, .3); faitage(m, 8, 0, 21, 8, 50, 17, '#9da3a5', g, .2);
    },
    sagrada: function (m, p) {                                                             // forêt de flèches de grès autour d’une nef
      var g = '#bb9f77', s = '#d8c7a4', l = [[22, 0, 172, 11], [22, 16, 135, 7.5], [22, -16, 135, 7.5], [8, 12, 135, 7.5], [8, -12, 135, 7.5], [44, 0, 138, 9]], i, k;
      for (k = -1; k < 2; k += 2) for (i = 0; i < 4; i++) l.push([4 + i * 11, k * 42, i === 1 || i === 2 ? 112 : 98, 4.6]); m.boite(0, -4, 0, 95, 46, 46, g, .28); m.boite(20, -4, 0, 44, 50, 86, g, .28); faitage(m, 0, 0, 42, 14, 95, 40, '#a3917a', g, .2); m.boite(20, 45.9, 0, 44, .3, 86, '#a3917a', .16);
      l.forEach(function (q) { var H = q[2], r = q[3]; m.tour(q[0], 0, q[1], [[0, r, 0, .3], [H * .45, r * .94, 0, .34], [H * .72, r * .66, 0, .4], [H * .9, r * .3, s, .55], [H * .93, r * .34, s, .8], [H, .2, s, .8]], 9, 'y', g); });
    },
    colisee: function (m, p) {                                                             // l’anneau, plus haut d’un côté, et ses trois rangs d’arcades
      var n = 40, i, k, a, b, g = '#c2a67e', h, r; function q(a, y, f) { return [Math.cos(a) * 94 * f, y, Math.sin(a) * 78 * f]; }
      for (i = 0; i < n; i++) {
        a = i / n * 6.2832; b = (i + 1) / n * 6.2832; h = i > n * .52 && i < n * .98 ? 48 : 27; r = h > 30 ? 4 : 2; m.face(q(b, -3, 1), q(a, -3, 1), q(a, h, 1), q(b, h, 1), g, .3); m.face(q(a, h, 1), q(b, h, 1), q(b, 27, .84), q(a, 27, .84), '#ab9069'); m.face(q(a, 27, .84), q(b, 27, .84), q(b, 3, .5), q(a, 3, .5), '#94805f', .15); m.face(q(a, 27, .84), q(a, h, 1), q(b, h, 1), q(b, 27, .84), g);
        for (k = 0; k < r; k++) m.face(q(a + (b - a) * .74, 2 + k * 12, 1.004), q(a + (b - a) * .26, 2 + k * 12, 1.004), q(a + (b - a) * .26, 9.5 + k * 12, 1.004), q(a + (b - a) * .74, 9.5 + k * 12, 1.004), '#2e261d', k < 3 ? .5 : 0); tribune(m, 94, 78, a, b, [[-3, 9, .53, 1], [9, 15, .62, 1], [15, 21, .71, 1], [21, 27, .8, 1]].concat(h > 27 ? [[27, 37, .88, 1], [37, 48, .96, 1]] : []));
      }
      m.muet = true; m.tour(0, 0, 0, [[2.4, .5], [2.5, .001]], 20, 'y', '#a08a67', 94, 78); m.muet = false;
    },
    saintPierre: function (m, p) {                                                         // coupole côtelée, longue nef, façade, deux bras de colonnes autour de la place
      var g = '#d8ccb2', i, a, k; m.boite(-60, -5, 0, 125, 50, 58, g, .28, '#8f8d86'); m.boite(0, -5, 0, 60, 50, 137, g, .26, '#8f8d86'); m.boite(30, -5, 0, 40, 48, 50, g, .26, '#8f8d86'); m.boite(-124, -5, 0, 14, 53, 115, g, .5); m.tour(0, 44, 0, [[0, 25, 0, .4], [28, 24, 0, .44]], 20, 'y', g); coupole(m, 0, 72, 0, 23.5, 34, '#8f9ea3', .35, 20); m.tour(0, 105, 0, [[0, 4.6, 0, .6], [14, 4, 0, .6], [31, .2, '#c9a23c']], 8, 'y', g);
      for (i = -1; i < 2; i += 2) { m.tour(-6, 44, i * 30, [[0, 7], [8, 6.6]], 10, 'y', g); coupole(m, -6, 52, i * 30, 6.6, 9, '#8f9ea3', .3, 10); for (k = 0; k < 12; k++) { a = -1.25 + k * .227; m.boite(-272 - Math.sin(a) * 66, -3, i * (60 + Math.cos(a) * 52), 17, 20, 15, '#d9cfb9', .42); } }
      poutre(m, [-272, -2, 0], [-272, 40, 0], 1.6, '#b08a72', .3);
    },
    florence: function (m, p) {                                                            // coupole de briques à huit pans, campanile de marbre
      var g = '#e2d8c6', b = '#a4543a'; m.boite(-46, -4, 0, 92, 34, 40, g, .3, b); faitage(m, -46, 0, 30, 9, 92, 22, b, g, .2); m.tour(12, -4, 0, [[0, 38], [32, 37, 0, .3], [36, 26, 0, .3], [58, 25, 0, .36]], 8, 'y', g); coupole(m, 12, 54, 0, 24.5, 35, b, .3, 8); m.tour(12, 88, 0, [[0, 4.4, 0, .6], [16, 3.6, 0, .6], [26, .2, '#c9a23c']], 8, 'y', g); m.boite(-86, -4, 34, 14.5, 89, 14.5, g, .4);
    },
    pise: function (m, p) {                                                                // (x à l’est) huit étages d’arcades, et l’aplomb qui manque, vers le sud ; à l’ouest, la cathédrale et le baptistère
      var i, d, g = '#e6e1d4'; for (i = 0; i < 8; i++) { d = i * 6.7 * .07; m.tour(d * .3, i * 6.7, d, [[0, i > 6 ? 6 : 7.7, '#8f8a7e', .3], [4.6, i > 6 ? 6 : 7.7, '#a9a496', .4], [4.7, i > 6 ? 6.2 : 8, g, .5], [6.7, i > 6 ? 6.2 : 8, g, .5]], 14, 'y', g); } m.tour(1.1, 53.6, 3.7, [[0, 6], [.3, .1]], 12, 'y', g);
      m.boite(-83, -3, -28, 95, 23, 32, g, .35, '#8d8f8e'); m.boite(-62, -3, -28, 18, 23, 66, g, .35, '#8d8f8e'); faitage(m, -83, -28, 20, 13, 95, 15, '#8d8f8e', g, .3); coupole(m, -62, 24, -28, 9, 21, '#9a9c9a', .3, 12); m.tour(-200, -3, -26, [[0, 17.5, 0, .35], [28, 17.5, 0, .35]], 20, 'y', g); coupole(m, -200, 25, -26, 17.5, 28, '#b0705a', .3, 16);
    },
    parthenon: function (m, p) {                                                           // un temple et ses colonnes, sur le rocher de l’Acropole
      var g = '#d9c7a2', i; rocher(m, -8, 0, 142, 78, -.4, 19, 1.14); m.boite(0, -3, 0, 72.5, 4.6, 34, g, .4); for (i = 0; i < 17; i++) [-1, 1].forEach(function (k) { m.tour(-32.8 + i * 4.1, 1.5, k * 14.4, [[0, .95, 0, .5], [10.4, .74, 0, .6]], 6, 'y', g); if (i < 8) m.tour(k * 33.6, 1.5, -14.4 + i * 4.11, [[0, .95, 0, .5], [10.4, .74, 0, .6]], 6, 'y', g); });
      m.boite(0, 1.5, 0, 44, 9, 17, '#c4b08b', .3); [-1, 1].forEach(function (k) { m.boite(0, 11.8, k * 14.4, 69.5, 2.6, 2.4, g, .5); m.boite(k * 33.6, 11.8, 0, 2.4, 2.6, 31, g, .5); m.face([k * 33.6, 14.4, 15], [k * 33.6, 14.4, -15], [k * 33.6, 17.6, 0], null, g, .5); });
    },
    mosquee: function (m, p) {                                                             // rayon de la coupole, minarets (nombre, hauteur), couleur des murs
      var H = p[5], r = p[6], g = p[9], z = '#8b969c', i, k, L = r * 4.4, h = H - r * 1.35; m.boite(0, -4, 0, L, h * .55 + 4, L * .95, g, .32, z); m.boite(0, h * .5, 0, r * 2.5, h * .5, r * 2.5, g, .36, z); m.tour(0, h, 0, [[0, r * 1.04, 0, .5], [r * .3, r, 0, .5]], 18, 'y', g); coupole(m, 0, h + r * .3, 0, r, r * .95, z, .36, 18); poutre(m, [0, H, 0], [0, H + 4, 0], .3, '#c9a23c', .5);
      for (i = 0; i < 4; i++) { coupole(m, i < 2 ? (i ? 1 : -1) * r * 1.2 : 0, h * .72, i < 2 ? 0 : (i & 1 ? 1 : -1) * r * 1.2, r * .86, r * .62, z, .3, 14); coupole(m, (i & 1 ? 1 : -1) * L * .38, h * .55, (i & 2 ? 1 : -1) * L * .36, r * .34, r * .3, z, .3, 10); }
      for (i = 0; i < p[7]; i++) { k = i > 3 ? -1.35 : (i & 2 ? .54 : -.54); minaret(m, k * L, (i & 1 ? .52 : -.52) * L, p[8] - (i > 3 ? 8 : 0), '#d8d4c9'); } if (p[7] > 4) m.boite(-L * .95, -4, 0, L * .86, 12, L, g, .3, z);
    },
    atomium: function (m, p) {                                                             // un cube debout sur un sommet : neuf boules et vingt tubes
      var q = [[0, 0]], S = [], e = 48.5, i, k, a, g = '#c3c9ce'; S.push([0, 9, 0]); for (i = 0; i < 3; i++) { a = i * 2.0944; S.push([Math.cos(a) * e * .8165, 9 + e * .577, Math.sin(a) * e * .8165]); } for (i = 0; i < 3; i++) { a = i * 2.0944 + 1.0472; S.push([Math.cos(a) * e * .8165, 9 + e * 1.1547, Math.sin(a) * e * .8165]); } S.push([0, 9 + e * 1.732, 0]); S.push([0, 9 + e * .866, 0]);
      S.forEach(function (s) { sphere(m, s[0], s[1], s[2], 9, g, .3); }); for (i = 0; i < 8; i++) for (k = i + 1; k < 9; k++) { a = Math.pow(S[i][0] - S[k][0], 2) + Math.pow(S[i][1] - S[k][1], 2) + Math.pow(S[i][2] - S[k][2], 2); if (a < e * e * (k === 8 ? .8 : 1.05)) poutre(m, S[i], S[k], 1.5, g, .3); }
      for (i = 1; i < 4; i++) poutre(m, [S[i][0] * 1.15, -3, S[i][2] * 1.15], S[i], 1.6, g, .2); q.length = 0;
    },
    cite: function (m, p) {                                                                // cité médiévale sur sa colline, chaque mur à la hauteur de son sol : enceinte à tours coiffées, château, église, toits serrés
      var n = 26, i, a, b, g = '#b5a384', t = '#5b626a', u = '#a5563c', r, s; function q(a) { return [Math.cos(a) * 232, Math.sin(a) * 118]; }
      for (i = 0; i < n; i++) { a = q(i / n * 6.2832); b = q((i + 1) / n * 6.2832); s = m.sol(a[0], a[1]); r = 4.4 + (i * 7 % 3) * .5; m.tour(a[0], s - 8, a[1], [[0, r, 0, .34], [25, r, 0, .38], [25.2, r * 1.15, t], [34, .1, t]], 9, 'y', g); poutre(m, [a[0], s + 3.5, a[1]], [b[0], m.sol(b[0], b[1]) + 3.5, b[1]], 5.2, g, .36); }
      for (i = 0; i < 44; i++) { r = .28 + .52 * ((i * 37 % 44) / 44); a = q(i * 2.4); a = [a[0] * r, a[1] * r]; b = 12 + i * 5 % 9; if (Math.abs(a[0] + 20) < 58 && a[1] > 48) continue; s = m.sol(a[0], a[1]); m.boite(a[0], s - 5, a[1], b, 12 + i % 4, 9, '#d8c7a3', .22); faitage(m, a[0], a[1], s + 7 + i % 4, 2.4, b + .6, 9.6, u, '#d8c7a3', .1); }
      s = m.sol(-20, 82); m.boite(-20, s - 6, 82, 84, 24, 32, g, .4, '#9a8a6c'); for (i = 0; i < 6; i++) m.tour(-60 + (i % 3) * 40, s - 6, i > 2 ? 66 : 98, [[0, 5, 0, .4], [31, 5, 0, .4], [40, .1, t]], 9, 'y', g);
      s = m.sol(160, 20); m.boite(160, s - 5, 20, 54, 24, 16, g, .4); faitage(m, 160, 20, s + 19, 6, 54, 17, u, g, .2); m.tour(134, s, 20, [[0, 4], [34, 4, 0, .4], [42, .1, t]], 8, 'y', g);
    },
    mont: function (m, p) {                                                                // un rocher dans la baie (x à l’est) : remparts au pied, un village de pignons à l’est et au sud, un bois au nord, l’abbaye sur ses hauts murs, sa flèche
      var g = '#b8aa8f', t = '#596169', n = 28, H = [-4, 7, 20, 36, 50, 59, 63], W = [160, 156, 139, 114, 90, 70, 52], i, k, a, b, r, h, c;
      function q(k, i) { var a = i % n / n * 6.2832, h = mele(i % n, k + 50), e = W[k] * (1 + (k > 1 && k < 6 ? (part(h, 0) - .5) * .08 : 0)); return [Math.cos(a) * e, H[k] + (k > 1 && k < 6 ? (part(h, 1) - .5) * 5 : 0), Math.sin(a) * e * .88]; }
      function batisse(x, z, a, y0, y1, L, l, toit, mur, vitres) {                            // quatre murs, un toit à deux pans dont le faîte suit la direction a, des fenêtres sur le pignon du bout
        var u = Math.cos(a), v = Math.sin(a), f = y1 + toit; function c(s, t, y) { return [x + (u * s * L - v * t * l) / 2, y, z + (v * s * L + u * t * l) / 2]; }
        [[-1, 1, 1, 1], [1, -1, -1, -1], [1, 1, 1, -1], [-1, -1, -1, 1]].forEach(function (k) { m.face(c(k[0], k[1], y0), c(k[2], k[3], y0), c(k[2], k[3], y1), c(k[0], k[1], y1), mur, .34); });
        m.face(c(-1, 1, y1), c(1, 1, y1), c(1, 0, f), c(-1, 0, f), t); m.face(c(1, -1, y1), c(-1, -1, y1), c(-1, 0, f), c(1, 0, f), t); m.face(c(1, 1, y1), c(1, -1, y1), c(1, 0, f), null, mur, .34); m.face(c(-1, -1, y1), c(-1, 1, y1), c(-1, 0, f), null, mur, .34);
        for (k = -1; k < 2 && vitres; k += 2) m.face(c(1.02, k * .45 + .17, y1 - 3.6), c(1.02, k * .45 - .17, y1 - 3.6), c(1.02, k * .45 - .17, y1 - 1.4), c(1.02, k * .45 + .17, y1 - 1.4), '#2e261d', .5);
        m.corps(1, x - u * L / 2, z - v * L / 2, y0, y1, l / 2, l / 2, x + u * L / 2, z + v * L / 2); m.corps(1, x - u * L / 2, z - v * L / 2, y1, f, l / 2, 0, x + u * L / 2, z + v * L / 2);
      }
      for (k = 0; k < 6; k++) {
        for (i = 0; i < n; i++) { c = k < 1 ? ['#8b8470', '#7f7966', '#958d78'] : k > 4 ? ['#9c917a', '#8f866f', '#a59a82'] : i > 14 && i < 26 ? ['#46542f', '#4d5b35', '#414f2c'] : i > 10 && i < 15 ? ['#7a7a5c', '#717550', '#837f64'] : ['#74765a', '#7f7b64', '#6d7251']; m.face(q(k, i + 1), q(k, i), q(k + 1, i), q(k + 1, i + 1), c[mele(i, k) % 3], .1); }
        a = (W[k] + W[k + 1]) * .06; m.corps(0, -a, 0, H[k], H[k + 1] + (k ? 2 : 0), W[k] * .91, W[k + 1] * .91, a, 0);
      }
      for (i = -4; i < 12; i++) {                                                             // les remparts et leurs tours
        a = i / n * 6.2832; b = a + 6.2832 / n; a = [Math.cos(a) * 163, Math.sin(a) * 144]; b = [Math.cos(b) * 163, Math.sin(b) * 144];
        if (i < 11) { m.face([b[0], -4, b[1]], [a[0], -4, a[1]], [a[0], 13, a[1]], [b[0], 13, b[1]], g, .42); m.face([a[0], 13, a[1]], [a[0] * .93, 13, a[1] * .93], [b[0] * .93, 13, b[1] * .93], [b[0], 13, b[1]], '#9b907b', .1); m.corps(1, a[0] * .965, a[1] * .965, -4, 13, 5.7, 5.7, b[0] * .965, b[1] * .965); }
        if (!(i % 3) || i === -4 || i === 11) m.tour(a[0], -4, a[1], [[0, 8, 0, .38], [20, 7, 0, .42], [20.1, 7.7, 0, .42], [23, 7.7, 0, .42], [i % 2 ? 31 : 23.1, .1, i % 2 ? t : '#8f8570']], 9, 'y', g);
      }
      for (i = 0; i < 55; i++) {                                                              // le village, sur quatre rangs
        k = i < 21 ? 0 : i < 38 ? 1 : i < 49 ? 2 : 3; h = mele(i, 77); a = [-.72, -.62, -.45, .85][k] + (i - [0, 21, 38, 49][k]) * [.131, .152, .18, .17][k] + (part(h, 0) - .5) * .03; r = [142, 125, 109, 97][k]; b = [13, 26, 36, 44][k];
        batisse(Math.cos(a) * r, Math.sin(a) * r * .88, a, b - 9, b + 7 + part(h, 1) * 4, 11 + part(h, 2) * 3, 8.4 + part(h, 3) * 2.6, 6.2, ['#cbbfa5', '#b5a78c', '#d8cfbb', '#a99b82'][h % 4], 1);
      }
      for (i = 0; i < 22; i++) { h = mele(i, 91); a = 3.5 + i % 11 * .2 + part(h, 0) * .12; r = i < 11 ? 124 : 104; k = .8 + part(h, 1) * .5; m.tour(Math.cos(a) * r, i < 11 ? 26 : 38, Math.sin(a) * r * .88, [[0, 3.4 * k], [5 * k, 6.4 * k], [11 * k, 3.6 * k, '#5c6a3e'], [13.5 * k, .1, '#5c6a3e']], 6, 'y', ['#42502d', '#4c5a34'][i & 1]); }
      /* l’abbaye : ses murs, les logis au sud, la grande bâtisse à trois étages au nord, puis l’église, du portail au chœur, et sa tour */
      m.boite(0, 46, 0, 92, 33, 54, g, .4, '#9b907b'); batisse(4, 33, 0, 40, 72, 78, 13, 7, '#c0b298'); batisse(12, -36, 0, 36, 82, 74, 19, 9, '#aea087'); batisse(-38, 14, 1.5708, 44, 80, 34, 12, 7, '#c0b298');
      for (i = 0; i < 9; i++) { m.boite(-32 + i * 9, 40, 40.5, 2, 27, 2.6, g, .42); m.boite(-22 + i * 8.6, 36, -46.6, 2.2, 38, 3, '#a4967d', .3); }
      for (i = 0; i < 2; i++) m.tour(49, 44, -20 + i * 11, [[0, 4], [32, 4, 0, .44], [32.1, 4.6, t], [42, .1, t]], 9, 'y', g);
      batisse(-22, 0, 0, 78, 91, 36, 13, 7, g); m.boite(-22, 78, 0, 36, 7, 24, g, .44, t); batisse(0, 0, 1.5708, 78, 91, 40, 12, 7, g); batisse(20, 0, 0, 78, 97, 28, 12, 8, '#c4b79d'); m.boite(20, 78, 0, 26, 9, 25, g, .44, t); m.tour(34, 78, 0, [[0, 6, 0, .4], [19, 6, 0, .5], [27, .1, t]], 8, 'y', '#c4b79d');
      for (i = 0; i < 10; i++) { a = i < 8 ? [9 + (i >> 1) * 7.4, i & 1 ? 12.5 : -12.5] : [38, i & 1 ? 8 : -8]; m.tour(a[0], 78, a[1], [[0, 1.5], [17, 1.1, 0, .5], [23, .05]], 5, 'y', g); }
      m.boite(0, 90, 0, 11.5, 27, 11.5, g, .6); m.tour(0, 117, 0, [[0, 6, 0, .6], [3, 5.4, t, .5], [35, .5, t, .6], [40, .35, '#c9a23c', 1]], 8, 'y', t);
    },
    cantilever: function (m, p) {                                                          // pont de chemin de fer rouge : trois losanges de poutrelles
      var g = '#8f3d30', i, k, s, x, t, a, b; m.boite(0, 44, 0, 2467, 4, 9, g, .12); for (i = -11; i < 12; i++) if (Math.abs(i) > 7) m.boite(i * 107, -12, 0, 8, 56, 12, '#a39a8a', .1);
      for (i = -1; i < 2; i++) for (k = -1; k < 2; k += 2) {
        x = i * 582; t = i ? 24 : 42; poutre(m, [x - t, 5, k * 17], [x - t, 106, k * 5], 2, g, .2); poutre(m, [x + t, 5, k * 17], [x + t, 106, k * 5], 2, g, .2); poutre(m, [x - t, 106, k * 5], [x + t, 106, k * 5], 1.6, g, .2); poutre(m, [x - t, 5, k * 17], [x + t, 106, k * 5], 1.2, g, .15); poutre(m, [x + t, 5, k * 17], [x - t, 106, k * 5], 1.2, g, .15);
        for (s = -1; s < 2; s += 2) for (b = 0; b < 4; b++) { a = function (u, h) { return [x + s * (t + 207 * u), h ? 106 - 52 * u : 5 + 38 * Math.pow(u, .8), k * (h ? 5 + 0 * u : 17 - 12 * u)]; }; poutre(m, a(b / 4, 1), a(b / 4 + .25, 1), 1.6, g, .2); poutre(m, a(b / 4, 0), a(b / 4 + .25, 0), 2, g, .2); poutre(m, a(b / 4, 0), a(b / 4 + .25, 1), 1, g, .15); poutre(m, a(b / 4, 1), a(b / 4 + .25, 0), 1, g, .15); }
      }
    }
  };
  /* pont à haubans (n câbles de chaque côté du pylône) ou suspendu (n = 0) : p[5] hauteur des pylônes au-dessus du tablier ; de (lon, lat) à (lon, lat) ; altitude du tablier
     (−1 : droit d’une rive à l’autre) ; place des pylônes ; n ; largeur ; couleurs ; d’où à où les câbles portent (au-delà, des piles). y(t) : altitude du sol sous le pont, bouts compris. Repère : x le long, 0 au milieu. */
  function pont(m, p, L, y) {
    var h = p[5], n = p[12], w = p[13], P2 = p[11], c0 = p[16] || 0, c1 = p[17] || 1, ya = y(0) + 2, yb = y(1) + 2, plat = p[10], i, j, k, t, u, x, z, pas = 60, N = Math.ceil(L / pas), a, b, f, r = P2[0], q = P2[P2.length - 1], g;
    function alt(t) {                                                                         // les rampes montent jusque dans la grande travée
      if (plat < 0) return ya + (yb - ya) * t;
      return (t < .5 ? ya + (plat - ya) * lisse(0, Math.min(r * 1.5, .5), t) : yb + (plat - yb) * lisse(1, 1 - Math.min((1 - q) * 1.5, .5), t)) + (t > r && t < q ? 4 * Math.sin(Math.PI * (t - r) / (q - r)) : 0);
    }
    for (i = 0; i < N; i++) {                                                                 // tablier, garde-corps clairs, piles des travées d’accès
      t = i / N; u = (i + 1) / N; a = [(t - .5) * L, alt(t) - 1.6, 0]; b = [(u - .5) * L, alt(u) - 1.6, 0]; m.face([a[0], a[1] + 1.6, w / 2], [b[0], b[1] + 1.6, w / 2], [b[0], b[1] + 1.6, -w / 2], [a[0], a[1] + 1.6, -w / 2], '#6a6d70', .12);
      for (k = -1; k < 2; k += 2) m.face([a[0], a[1] - 2.4, k * w * .42], [b[0], b[1] - 2.4, k * w * .42], [b[0], b[1] + 2.4, k * w * .5], [a[0], a[1] + 2.4, k * w * .5], p[14], .3); m.face([a[0], a[1] - 2.4, -w * .42], [b[0], b[1] - 2.4, -w * .42], [b[0], b[1] - 2.4, w * .42], [a[0], a[1] - 2.4, w * .42], p[14], .1);
      m.corps(1, a[0], 0, Math.min(a[1], b[1]) - 2.4, Math.max(a[1], b[1]) + 2.4, w / 2, w / 2, b[0], 0); g = y(t); if (plat >= 0 && !(i & 1) && i && (p[17] ? t < c0 || t > c1 : t < r - .03 || t > q + .03) && a[1] - g > 6) m.boite(a[0], g - 4, 0, 4, a[1] - g + 3, w * .5, p[14], .1);
    }
    for (j = 0; j < P2.length; j++) {
      t = P2[j]; x = (t - .5) * L; z = alt(t); g = Math.min(y(t), z - 8); tronc(m, x, 0, g - 6, z - 3, n && P2.length > 4 ? 17 : 13, n && P2.length > 4 ? 24 : w * .9, 9, n && P2.length > 4 ? 13 : w * .8, p[14], .14);
      if (n) {                                                                                // haubans : une nappe en éventail au milieu, ou de chaque bord
        if (P2.length > 4) { poutre(m, [x - 8, z, 0], [x, z + h * .42, 0], 1.6, p[15], .5); poutre(m, [x + 8, z, 0], [x, z + h * .42, 0], 1.6, p[15], .5); poutre(m, [x, z + h * .4, 0], [x, z + h, 0], 1.7, p[15], .6); } else { a = P2.length > 1 ? 0 : -38; for (k = -1; k < 2; k += 2) poutre(m, [x, z - 4, k * w * .56], [x + a, z + h * .72, k * 2.5], 2.6, p[15], .5); poutre(m, [x + a, z + h * .7, 0], [x + a * 1.3, z + h, 0], 3, p[15], .55); }
        f = P2.length > 1 ? Math.min(L * (P2[1] - P2[0]), L * .42) / 2 * .94 : 0; if (P2.length === 2) f = Math.min(L * (P2[1] - P2[0]) / 2, L * Math.min(r, 1 - q) * 1.35) * .96;
        for (i = 1; i <= Math.min(n, 12); i++) for (u = -1; u < 2; u += 2) for (k = P2.length > 4 ? 0 : -1; k < 2; k += 2) {
          b = u * f * i / Math.min(n, 12); g = .5 + .45 * i / Math.min(n, 12); if (P2.length < 2) { if (u < 0 && i < 9) continue; b = u < 0 ? -L * .16 - i * 2 : L * .47 * i / 12; }
          poutre(m, [x + b, alt(t + b / L), k * w * .48], [x + (P2.length > 1 ? 0 : a * (g < .71 ? g / .71 : 1 + (g - .71))), z + h * g, 0], P2.length < 2 && u < 0 ? .7 : .32, p[15], .5);
        }
      } else for (k = -1; k < 2; k += 2) {                                                    // suspendu : deux montants, traverses, câble porteur et suspentes
        poutre(m, [x, z - 6, k * w * .52], [x, z + h, k * w * .46], 2.6, p[15], .5); if (k > 0) for (i = 1; i < 4; i++) poutre(m, [x, z + h * i / 3 - 2, -w * .48], [x, z + h * i / 3 - 2, w * .48], 1.6, p[15], .5);
        u = j + 1 < P2.length ? P2[j + 1] : c1; for (i = 0; i < 16; i++) { b = function (v) { var s = t + (u - t) * v, y0 = alt(s), H0 = j + 1 < P2.length ? h * Math.pow(2 * v - 1, 2) + 3 * (1 - Math.pow(2 * v - 1, 2)) : h * Math.pow(1 - v, 1.35); return [(s - .5) * L, y0 + H0, k * w * .47]; }; a = b(i / 16); poutre(m, a, b((i + 1) / 16), .75, p[15], .35); if (i) poutre(m, [a[0], alt(a[0] / L + .5), a[2]], a, .16, p[15], .2); }
        if (!j) for (i = 0; i < 8; i++) { b = function (v) { var s = t + (c0 - t) * v; return [(s - .5) * L, alt(s) + h * Math.pow(1 - v, 1.35), k * w * .47]; }; a = b(i / 8); poutre(m, a, b((i + 1) / 8), .75, p[15], .35); if (i) poutre(m, [a[0], alt(a[0] / L + .5), a[2]], a, .16, p[15], .2); }
      }
    }
  }

  /* la table en absolu, rangée par pavés de 32 km ; et les places sans maison : un disque par monument, une file de disques le long d’un monument tout en longueur ou des rampes d’un pont, jusqu’à ses pylônes */
  var pavesM = null, places = {}, LONGS = { westminster: [0, 270, -16, 60], pise: [-196, -30, -26, 58], saintPierre: [-235, 20, 0, 150], parthenon: [-90, 74, 0, 84], garde: [-36, 36, 0, 54] };      // d’où à où, à quelle distance de l’axe, rayon
  function ranger() {
    var E = GG.sim.europe; pavesM = {}; places = {}; if (!E || !E.versMonde) return;
    function dans(l, o) { var k = Math.floor(o.X / 32768) + '/' + Math.floor(o.Z / 32768); if (Math.abs(o.X) > ZONE_X || Math.abs(o.Z) > ZONE_Z) (l[k] = l[k] || []).push(o); }
    MONUMENTS.forEach(function (p) {
      var q = E.versMonde(p[1], p[2]), h = Math.max(p[5], p[0] === 'eglise' ? p[11] : p[0] === 'stade' ? p[9] : p[0] === 'mosquee' ? p[8] : 0), c = LONGS[p[0]], a, b, d, t, r, n, k, l = p[0] === 'cantilever' ? 1233 : p[0] === 'pontLevis' ? 122 : 0, t0 = c ? 1 : l > 1000 ? .18 : .5, t1 = 1 - t0;
      function bout(x, z) { var c = Math.cos((p[3] - 90) * Math.PI / 180), s = Math.sin((p[3] - 90) * Math.PI / 180); return { x: q.x + x * c - z * s, z: q.z + x * s + z * c }; }
      dans(pavesM, { X: q.x, Z: q.z, libre: p[4], p: p, h: h }); if (p[4]) dans(places, { X: q.x, Z: q.z, libre: p[4], p: p, h: h });
      if (c) { a = bout(c[0], c[2]); b = bout(c[1], c[2]); r = c[3]; }
      else if (l) { a = bout(-l, 0); b = bout(l, 0); r = 15; }
      else if (p[0] === 'pont') { a = E.versMonde(p[6], p[7]); b = E.versMonde(p[8], p[9]); r = p[13] / 2 + 8; t0 = p[11][0]; t1 = p[11][p[11].length - 1]; } else return;
      d = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z)); n = Math.ceil(d / r / (c ? 1.56 : 1.3));
      for (k = 0; k <= n; k++) { t = k / n; if (t <= t0 || t >= t1) dans(places, { X: a.x + (b.x - a.x) * t, Z: a.z + (b.z - a.z) * t, libre: r, p: p, h: h, rampe: !c }); }
    });
  }
  function monuments(cle) { if (!pavesM) ranger(); return pavesM[cle] || null; }
  /* les places sans maison qui peuvent toucher le carré de demi-côté r autour de (X, Z) */
  function placesPres(X, Z, r) {
    var l = [], i, j, k, q; if (!pavesM) ranger();
    for (j = Math.floor((Z - r - 400) / 32768); j <= Math.floor((Z + r + 400) / 32768); j++) for (i = Math.floor((X - r - 400) / 32768); i <= Math.floor((X + r + 400) / 32768); i++) for (q = places[i + '/' + j] || [], k = 0; k < q.length; k++) if (Math.abs(q[k].X - X) < r + q[k].libre && Math.abs(q[k].Z - Z) < r + q[k].libre) l.push(q[k]);
    return l;
  }
  /* pour le sol : celles qu’il aménage en esplanade ; sous un pont, autour d’un rocher, il reste comme il est */
  function monumentsPres(X, Z, r) { return placesPres(X, Z, r).filter(function (o) { return !o.rampe && !HAUTS[o.p[0]]; }); }
  function surMonument(l, X, Z, marge) { for (var i = 0; i < l.length; i++) if ((X - l[i].X) * (X - l[i].X) + (Z - l[i].Z) * (Z - l[i].Z) < (l[i].libre + marge) * (l[i].libre + marge)) return true; return false; }

  /* perchés sur leur rocher, que la maille du relief arase : p[6] est l’altitude vraie de son sommet */
  var HAUTS = { parthenon: 1, garde: 1 };
  /* altitude du pied : la médiane du sol au centre et autour (le relief vu du ciel porte parfois déjà le bâtiment) */
  function assise(o, sol) {
    var p = o.p, l = [], i, r = p[4] * .75; if (p[0] === 'mont' || p[0] === 'pont') return 0; if (!r) return sol(o.X, o.Z);
    for (i = 0; i < 9; i++) l.push(sol(o.X + (i ? Math.cos(i * Math.PI / 4) * r : 0), o.Z + (i ? Math.sin(i * Math.PI / 4) * r : 0)));
    r = l.sort(function (a, b) { return a - b; })[4]; return HAUTS[p[0]] ? Math.max(r, p[6]) : r;
  }
  /* bâtit le monument o dans le modeleur m, repère posé en (X0, Z0) ; sol(X, Z) : altitude. Range dans o son altitude y, ses corps pleins et leur demi-étendue r. */
  function batir(m, o, sol, X0, Z0) {
    var p = o.p, E, a, b, L, y = assise(o, sol), k0 = m.k, cap = (p[3] - 90) * Math.PI / 180, ca, sa, l = [], ux, uz, boite = m.boite, tour = m.tour; o.y = y;
    m.muet = false; m.assis = k0; m.sol = function (x, z) { return sol(o.X + x * ca - z * sa, o.Z + x * sa + z * ca) - y; };
    m.corps = function (g, x, z, y0, y1, r0, r1, x2, z2) { if (g < 2 && y0 < -1) y0 -= 60; l.push(g, x * ca - z * sa, x * sa + z * ca, y0 + y, y1 + y, r0, r1, x2 * ca - z2 * sa, x2 * sa + z2 * ca); };
    m.boite = function (x, by, z, lx, h, lz) { if (!m.muet) m.corps(1, x - lx / 2, z, by, by + h, lz / 2, lz / 2, x + lx / 2, z); return boite.apply(m, arguments); };
    m.tour = function (x, by, z, an, n, axe, col, ex, ez) {                                    // un tronc de cône par anneau qui monte ; de plan ovale, il court le long du grand axe
      for (var i = 1, e = ex || 1, f = ez || 1, k = Math.min(e, f), s; i < an.length && !m.muet; i++) if (an[i][0] > an[i - 1][0] + .02) { s = (an[i][1] + an[i - 1][1]) / 2; m.corps(0, x - (e - k) * s, z - (f - k) * s, by + an[i - 1][0], by + an[i][0], an[i - 1][1] * k, an[i][1] * k, x + (e - k) * s, z + (f - k) * s); }
      return tour.apply(m, arguments);
    };
    if (p[0] === 'pont') {
      E = GG.sim.europe; a = E.versMonde(p[6], p[7]); b = E.versMonde(p[8], p[9]); ux = b.x - a.x; uz = b.z - a.z; L = Math.sqrt(ux * ux + uz * uz); cap = Math.atan2(uz, ux); o.X = (a.x + b.x) / 2; o.Z = (a.z + b.z) / 2; o.bouts = [a.x, a.z, b.x, b.z]; ca = Math.cos(cap); sa = Math.sin(cap);
      m.poser(o.X - X0, 0, o.Z - Z0, cap * 180 / Math.PI); pont(m, p, L, function (t) { return sol(a.x + ux * t, a.z + uz * t); });
    } else { ca = Math.cos(cap); sa = Math.sin(cap); m.poser(o.X - X0, y, o.Z - Z0, p[3] - 90); FORMES[p[0]](m, p); }
    for (a = m.assis * 3; a < m.p.length; a += 3) if (m.p[a + 1] < y - 1) m.p[a + 1] = Math.min(m.p[a + 1], sol(m.p[a] + X0, m.p[a + 2] + Z0) - 1.5);      // sur une pente, les murs descendent jusqu’au sol
    m.boite = boite; m.tour = tour; o.corps = new Float32Array(l);
    for (o.r = 0, a = 0; a < l.length; a += 9) o.r = Math.max(o.r, Math.max(Math.abs(l[a + 1]), Math.abs(l[a + 2]), Math.abs(l[a + 7]), Math.abs(l[a + 8])) + Math.max(l[a + 5], l[a + 6]));
  }

  /* un maillage par pavé de 32 km, monté à l’approche, un monument par image ; repris si le sol s’est précisé */
  function Monuments(A) {
    var THREE = A.THREE, M = A.monde, O = A.origine, paves = {}, vu = 0, mat = null, chantier = null, api = { octets: 0 };
    function sol(X, Z) { return Math.max(0, M.hauteur(X - O.x, Z - O.z)); }
    function niveau(X, Z) { var n = M.niveau(X - O.x, Z - O.z); return n < 0 ? 9 : n; }
    function finesse(o) { return !M.niveau ? 0 : o.bouts ? Math.max(niveau(o.bouts[0], o.bouts[1]), niveau(o.bouts[2], o.bouts[3])) : o.p[0] === 'cite' || HAUTS[o.p[0]] ? niveau(o.X, o.Z) : 0; }      // la cité suit son terrain mur par mur, un rocher descend jusqu’au sien, un pont se cale sur ses deux rives
    function geometrie(m) {                                                                   // normales et couleurs sur un octet : 20 octets par sommet
      var g = new THREE.BufferGeometry(), n = new Int8Array(m.k * 4), c = new Uint8Array(m.k * 4), i;
      for (i = 0; i < m.k * 4; i++) { if (i % 4 < 3) n[i] = Math.round(m.n[(i >> 2) * 3 + i % 4] * 127); c[i] = Math.round(borne(m.c[i], 0, 1) * 255); }
      A.attributs(g, [['position', new Float32Array(m.p), 3], ['normal', n, 4, false, true], ['aCo', c, 4, false, true]]); g.setIndex(m.ix); g.computeBoundingSphere(); return g;
    }
    function rendre(g, tout) { if (g.me) { api.octets -= g.octets; A.groupe.remove(g.me); g.me.geometry.dispose(); g.me = null; } if (tout) g.l.forEach(function (o) { o.corps = null; }); }
    function caler(g) { if (g.me) { g.me.position.set(g.X0 - O.x, 0, g.Z0 - O.z); g.me.updateMatrix(); g.me.updateMatrixWorld(true); } }
    api.maj = function (vite) {
      var X = A.cam.x + O.x, Z = A.cam.z + O.z, i, j, k, l, g, d, I = Math.floor(X / 32768), J = Math.floor(Z / 32768);
      if (chantier) {
        g = chantier; do { l = g.l[g.k++]; batir(g.m, l, sol, g.X0, g.Z0); l.niv = finesse(l); } while (vite && g.k < g.l.length); if (g.k < g.l.length) return;
        rendre(g); mat = mat || A.outils.matMaq(A, false, {}, { double: true, cle: '-monument' }); g.me = new THREE.Mesh(geometrie(g.m), mat); g.octets = g.l.reduce(function (n, o) { return n + o.corps.byteLength; }, g.m.k * 20 + g.m.ix.length * (g.m.k > 65535 ? 4 : 2)); api.octets += g.octets; g.m = null; g.me.name = 'monuments'; g.me.matrixAutoUpdate = false; A.ajouter(g.me); caler(g); chantier = null; return;
      }
      if (!vite && A.t - vu < .7) return; vu = A.t;
      for (j = J - 1; j <= J + 1; j++) for (i = I - 1; i <= I + 1; i++) {
        k = i + '/' + j; l = monuments(k); if (!l) continue; g = paves[k] = paves[k] || { l: l, X0: (i + .5) * 32768, Z0: (j + .5) * 32768, me: null, k: 0 };
        for (d = 1e9, k = 0; k < l.length; k++) d = Math.min(d, Math.max(0, Math.sqrt((l[k].X - X) * (l[k].X - X) + (l[k].Z - Z) * (l[k].Z - Z)) - l[k].h * 40)); if (g.me) g.me.visible = d < 13000;
        if (chantier || d > 11500 || g.me && !l.some(function (o) { return Math.abs(assise(o, sol) - o.y) > .5 || finesse(o) < o.niv; })) continue; g.k = 0; g.m = new A.outils.Maq(); chantier = g;
      }
      for (k in paves) { g = paves[k]; if (g !== chantier && (Math.abs(g.X0 - X) > 56000 || Math.abs(g.Z0 - Z) > 56000)) { rendre(g, true); delete paves[k]; } }
    };
    api.ombres = function (X, Z, R, f) {
      for (var k in paves) if (paves[k].me && paves[k].l.some(function (o) { return Math.abs(o.X - X) < R + o.r + 600 && Math.abs(o.Z - Z) < R + o.r + 600; })) f(paves[k].me.geometry, false, paves[k].X0 - O.x, paves[k].Z0 - O.z);
    };
    api.deplacer = function () { for (var k in paves) caler(paves[k]); };
    var touche = { type: 'tour', haut: 0 };
    api.obstacle = function (x, y, z, r) {
      var k, i, j, l, c; for (k in paves) for (l = paves[k].me ? paves[k].l : [], i = 0; i < l.length; i++) {
        j = heurteMonument(l[i], x + O.x, y, z + O.z, r); if (!j) continue;
        c = l[i].corps; touche.haut = c[j - 1] === 2 ? Math.max(c[j + 2], c[j + 3]) + c[j + 4] : c[j + 3]; return touche;
      }
      return null;
    };
    api.detruire = function () { for (var k in paves) rendre(paves[k], true); paves = {}; chantier = null; };
    return api;
  }
  GG.sim.decorQuartiers = { rues: RUES, toits: toitsDe, creer: creer, outils: { Semeur: Semeur, parcours: parcours, ilotSuivant: ilotSuivant, parKm2: parKm2, Rive: Rive, MONUMENTS: MONUMENTS, monumentsPres: monumentsPres, batir: batir, heurteMonument: heurteMonument } };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.decorQuartiers;
})(typeof self !== 'undefined' ? self : globalThis);
