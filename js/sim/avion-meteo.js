/*
 * GGgames — Ciel d’Azur : le temps qu’il fait (docs/JEUX-3D.md, § 11.3). Pur calcul, plus une lecture réseau facultative.
 *
 *   var t = GG.sim.meteo.creer({ graine, type, options, monde })
 *        type     voir GG.sim.meteo.TYPES ; sans type, il se déduit des options (une météo de mission suffit : { nuages, base, vent… })
 *        options  { nuages, base, visibilite, vent:{de, force, rafales}, pluie, houle        remplacent les valeurs du type
 *                   temperature (°C au sol), iso0 (m), humidite 0..1,
 *                   piste:{x, z, cap}                                      seuil d’atterrissage : repère des rafales ci-dessous
 *                   rafales:[{ avant (m avant le seuil) | x, z ; cote, force (m/s), rayon (m), debut, duree (s), route (deg), vitesse }]
 *                   inversion:{ y, epaisseur, de, force }                  de, force : ce que le vent gagne au-dessus
 *                   front:{ x, z, debut, vitesse, force }                  front de rafales qui s’étale depuis ce point
 *                   cellules: nombre | [{ x, z, route, vitesse, rayon, force 0..1, debut, duree }]
 *                   brume:{ vers (deg), position (m), vitesse, haut, visibilite }                 brume de mer qui avance
 *                   remous: 0..2 (1), relief: false, calmes:[[x1, z1, x2, z2, marge]] }      turbulences ; pas d’ondes ; couloirs que les orages évitent
 *        monde    facultatif : hauteur(x, z), distRivage(x, z) (GG.sim.monde ou sa partie physique), pour les effets du relief
 *
 *   t.vent(x, y, z, temps, sortie)      ce qui s’AJOUTE au vent du monde (monde.vent : vent moyen, gradient de sol, rafales
 *                                       ordinaires, pentes). sortie est remplie, pas additionnée.
 *   t.ajouter(x, y, z, temps, sortie)   le même, additionné à sortie
 *   t.brancher(ventDuMonde)             → fonction (x, y, z, t, s) toute prête pour milieu.vent
 *   t.maj(dt, sujet, dansNuage)         sujet : état de vol (son horloge « temps » fait foi) ou {x, y, z} ; dansNuage 0..1
 *                                       facultatif, en vue à bord seulement (monde.decor.dansNuage)
 *   t.caler(temps)                      « Recommencer », reprise au point de passage : même horloge que l’avion
 *   t.monde, t.versionMonde             à donner à monde.meteo() quand le numéro change (jamais à chaque image)
 *   t.givrage(x, y, z), t.pluie(x, z), t.grele(x, y, z), t.nuage(x, y, z), t.brume(x, y, z), t.remous(x, y, z)  0..1
 *   t.visibilite(x, y, z) m ; t.temperature(y) °C
 *   t.eclairs                           file à vider par le jeu : {t:'eclair', x, y, z, sol, energie, distance, delai (tonnerre, s)}
 *   t.lueur                             éclat des éclairs en cours, 0..1
 *   t.radar(x, z, cap, portee, taille)  → Uint8Array (avion en bas au milieu, nez vers le haut) ; t.balayage −1..1
 *   t.cisaillement(a)                   → {alerte, force (facteur F), phase:'devant'|'dedans'|null, preavis s, distance m, texte}
 *   t.bulletin({unites, depuis})        → {titre, texte, lignes, avis}
 *   GG.sim.meteo.reelle()               → Promise<options>, jamais rejetée (voir § 7)
 *
 * Principe
 * --------
 * Tous les champs de vent sont écrits à partir d’une fonction de courant : l’air qui descend ressort sur les côtés, au centième
 * près. Rien n’est posé « à la main ». Un avion qui traverse une rafale descendante rencontre donc, dans cet ordre et sans aucun
 * cas particulier, le vent de face qui le gonfle, la descendante, puis le vent arrière qui lui retire sa vitesse.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, KT = 0.514444, G = 9.80665;
  var exp = Math.exp, sqrt = Math.sqrt, abs = Math.abs, max = Math.max, min = Math.min, sin = Math.sin, cos = Math.cos, floor = Math.floor;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mel(a, b, t) { return a + (b - a) * t; }
  function fini(v) { return typeof v === 'number' && v - v === 0; }
  function nb(v, d) { return fini(v) ? v : d; }
  function hyp(a, b) { return sqrt(a * a + b * b); }
  function cap360(d) { return ((d % 360) + 360) % 360; }
  function hasard(graine) {
    var a = graine >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ================================================================== 1. le catalogue */

  /* Nice : centre de l’aéroport et seuil 04R, dans le repère du monde */
  var NICE = { x: 800, z: 0 }, SEUIL = { x: 326, z: 1379, cap: 41.89 };
  /* couloirs tenus à l’écart des cellules orageuses : axes de Nice dans les deux sens, Cannes */
  var CALMES = [[326, 1379, -7020, 9567, 3600], [2302, -825, 8300, -7500, 2600], [-19200, 13400, -19200, 13401, 5200]];

  /*
   * Chaque type rend un temps complet, varié d’une graine à l’autre. r : hasard reproductible. Force du vent en m/s.
   * « beau » à « givre » sont sans piège : on peut les donner à n’importe quelle mission. « rafale », « inversion » et « brume »
   * sont des épreuves, à annoncer dans le briefing.
   */
  var TYPES = {
    beau: { nom: 'Grand beau', ic: '☀️', f: function (r) { return { nuages: 0.08 + 0.2 * r(), base: 1600 + 600 * r(), visibilite: 34000 + 12000 * r(), vent: v(150 + 70 * r(), 1.5 + 2.5 * r(), 0), pluie: 0, houle: 0.12 + 0.12 * r(), temperature: 22 + 5 * r(), humidite: 0.55 }; } },
    voile: { nom: 'Ciel voilé', ic: '🌤️', f: function (r) { return { nuages: 0.44 + 0.12 * r(), base: 3000 + 500 * r(), visibilite: 20000 + 8000 * r(), vent: v(90 + 60 * r(), 2 + 2.5 * r(), 1), pluie: 0, houle: 0.2 + 0.1 * r(), temperature: 17 + 4 * r(), humidite: 0.65 }; } },
    couvert: { nom: 'Ciel couvert', ic: '☁️', f: function (r) { return { nuages: 0.86 + 0.1 * r(), base: 700 + 400 * r(), visibilite: 11000 + 5000 * r(), vent: v(70 + 60 * r(), 3 + 3 * r(), 1.5), pluie: 0, houle: 0.3 + 0.1 * r(), temperature: 13 + 4 * r(), humidite: 0.82 }; } },
    brouillard: { nom: 'Brouillard', ic: '🌫️', f: function (r) { return { nuages: 1, base: 80 + 30 * r(), visibilite: 900 + 500 * r(), vent: v(40 + 60 * r(), 0.8 + 1.2 * r(), 0), pluie: 0.05, houle: 0.1, temperature: 11 + 3 * r(), humidite: 0.99 }; } },
    pluie: { nom: 'Pluie', ic: '🌧️', f: function (r) { return { nuages: 0.92 + 0.08 * r(), base: 450 + 250 * r(), visibilite: 5000 + 3000 * r(), vent: v(90 + 50 * r(), 5 + 3 * r(), 3), pluie: 0.42 + 0.23 * r(), houle: 0.5 + 0.15 * r(), temperature: 12 + 4 * r(), humidite: 0.94 }; } },
    orage: { nom: 'Orage', ic: '⛈️', f: function (r) { return { nuages: 0.72 + 0.08 * r(), base: 900 + 300 * r(), visibilite: 11000 + 4000 * r(), vent: v(200 + 60 * r(), 5 + 3 * r(), 4), pluie: 0, houle: 0.4 + 0.15 * r(), temperature: 22 + 5 * r(), humidite: 0.85, cellules: 3 + floor(2.99 * r()), front: {} }; } },
    mistral: { nom: 'Mistral', ic: '💨', f: function (r) { return { nuages: 0.08 + 0.1 * r(), base: 2400 + 300 * r(), visibilite: 55000 + 15000 * r(), vent: v(300 + 25 * r(), 11 + 3 * r(), 4 + 2 * r()), pluie: 0, houle: 0.5 + 0.15 * r(), temperature: 12 + 5 * r(), humidite: 0.35 }; } },
    givre: { nom: 'Froid et givre', ic: '❄️', f: function (r) { return { nuages: 0.9 + 0.1 * r(), base: 800 + 300 * r(), visibilite: 7000 + 3000 * r(), vent: v(30 + 50 * r(), 4 + 3 * r(), 1.5), pluie: 0.16 + 0.1 * r(), houle: 0.35, temperature: 3 + 1.5 * r(), iso0: 420 + 180 * r(), humidite: 0.95 }; } },
    averses: { nom: 'Averses', ic: '🌦️', f: function (r) { return { nuages: 0.5 + 0.1 * r(), base: 1000 + 300 * r(), visibilite: 22000 + 8000 * r(), vent: v(220 + 50 * r(), 5 + 3 * r(), 3), pluie: 0, houle: 0.35, temperature: 16 + 4 * r(), humidite: 0.75, cellules: 4, averses: true }; } },
    levante: { nom: 'Coup d’est', ic: '🌊', f: function (r) { return { nuages: 0.86 + 0.08 * r(), base: 550 + 200 * r(), visibilite: 8000 + 3000 * r(), vent: v(85 + 30 * r(), 10 + 3 * r(), 4 + 1.5 * r()), pluie: 0.18 + 0.12 * r(), houle: 0.8 + 0.15 * r(), temperature: 14 + 3 * r(), humidite: 0.88 }; } },
    rafale: { nom: 'Rafale descendante', ic: '⚠️', epreuve: true, f: function (r) { return { nuages: 0.6, base: 1100 + 200 * r(), visibilite: 14000 + 5000 * r(), vent: v(30 + 30 * r(), 3 + 2 * r(), 1.5), pluie: 0, houle: 0.3, temperature: 27 + 4 * r(), humidite: 0.6, rafales: [{ avant: 2100 + 900 * r(), cote: 300 * (r() - 0.5), force: 15 + 3 * r(), rayon: 850 + 200 * r(), debut: -150, duree: 900, vitesse: 1 + r() }] }; } },
    inversion: { nom: 'Cisaillement d’altitude', ic: '⚠️', epreuve: true, f: function (r) { return { nuages: 0.12, base: 2200, visibilite: 9000 + 5000 * r(), vent: v(20 + 30 * r(), 1.5 + r(), 0), pluie: 0, houle: 0.1, temperature: 6 + 3 * r(), humidite: 0.8, inversion: { y: 150 + 60 * r(), epaisseur: 55 + 25 * r(), de: 15 + 40 * r(), force: 9 + 3 * r() } }; } },
    brume: { nom: 'Brume de mer', ic: '🌁', epreuve: true, f: function (r) { return { nuages: 0.15, base: 1900, visibilite: 24000 + 6000 * r(), vent: v(170 + 40 * r(), 2 + 1.5 * r(), 0), pluie: 0, houle: 0.15, temperature: 16 + 3 * r(), humidite: 0.9, brume: {} }; } }
  };
  function v(de, force, rafales) { return { de: de, force: force, rafales: rafales }; }

  /* ================================================================== 2. les briques du vent (sans divergence) */

  /*
   * Profil vertical d’un courant à symétrie de révolution, de fonction de courant ψ = V(r)·r·G(h) :
   *     vent horizontal  = V(r)·G′(h)            vent vertical = −(1/r)·d(r·V)/dr·G(h)
   * d’où une divergence nulle quel que soit G. Pour une rafale descendante, G′ part de zéro au sol (frottement), culmine vers
   * 50 m, décroît, change de signe au cœur de l’anneau (vers 700 m) : au-dessus, l’air est aspiré vers le centre.
   *   genre 0 : rafale descendante ; 1 : descendante large d’un orage ; 2 : colonne ascendante ; 3 : front de rafales
   */
  var PA = [500, 650, 0, 900], PB = [14, 18, 0, 12], PH = [1400, 2200, 4500, 900], PN = [1, 1, 1, 1], GP = new Float64Array(2);
  function profil(genre, h) {
    if (h <= 0) { GP[0] = GP[1] = 0; return; }
    var H = PH[genre], T, P, ea, eb;
    if (genre === 2) { ea = h / H; eb = ea * exp(2 * (1 - ea)); GP[0] = -ea * eb; GP[1] = -2 * (1 - ea) * eb / H; return; }
    ea = exp(-h / PA[genre]); eb = exp(-h / PB[genre]); T = exp(-(h * h) / (H * H)) * PN[genre]; P = PA[genre] * (1 - ea) - PB[genre] * (1 - eb);
    GP[0] = P * T; GP[1] = T * (ea - eb - 2 * P * h / (H * H));
  }
  (function () {          /* G′ vaut 1 à son maximum : « force » est alors le plus fort vent horizontal */
    [0, 1, 3].forEach(function (g) { var m = 0, h; for (h = 1; h < 500; h++) { profil(g, h); m = max(m, GP[1]); } PN[g] = 1 / m; });
  })();

  /*
   * Remous : rotationnel d’un potentiel aléatoire lissé (degré 5), donc lui aussi sans divergence. Vitesse efficace ≈ 1 par axe.
   * Une seule lecture de la maille donne les trois composantes et leurs dérivées.
   */
  var RE = new Float64Array(6);          /* résultat (cumulé) ; 3 à 5 : point à lire — passer des nombres par un tableau évite d’en semer dans le tas */
  function remousBrut(k) {
    var x = RE[3], y = RE[4], z = RE[5];
    var ix = floor(x), iy = floor(y), iz = floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
    var px = 30 * fx * fx * (fx - 1) * (fx - 1), py = 30 * fy * fy * (fy - 1) * (fy - 1), pz = 30 * fz * fz * (fz - 1) * (fz - 1);
    fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10); fz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    var u = 0, v = 0, w = 0, i, h, X, Y, Z, dx, dy, dz, a, b, c;
    for (i = 0; i < 8; i++) {
      h = Math.imul(ix + (i & 1), 0x27d4eb2d) ^ Math.imul(iy + ((i >> 1) & 1), 0x165667b1) ^ Math.imul(iz + (i >> 2), 0x5bd1e995);
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
      if (i & 1) { X = fx; dx = px; } else { X = 1 - fx; dx = -px; }
      if (i & 2) { Y = fy; dy = py; } else { Y = 1 - fy; dy = -py; }
      if (i & 4) { Z = fz; dz = pz; } else { Z = 1 - fz; dz = -pz; }
      dx *= Y * Z; dy *= X * Z; dz *= X * Y;
      a = (h & 1023) / 511.5 - 1; b = ((h >>> 10) & 1023) / 511.5 - 1; c = ((h >>> 20) & 1023) / 511.5 - 1;
      u += c * dy - b * dz; v += a * dz - c * dx; w += b * dx - a * dy;
    }
    k *= 1.25; RE[0] += u * k; RE[1] += v * k; RE[2] += w * k;
  }
  /* bruit simple à deux dimensions, −1..1 : grain de la pluie, bord de la brume, amas de nuages */
  function bruit2(x, z) {
    var ix = floor(x), iz = floor(z), fx = x - ix, fz = z - iz, s = 0, i, h;
    fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
    for (i = 0; i < 4; i++) {
      h = Math.imul(ix + (i & 1), 0x27d4eb2d) ^ Math.imul(iz + (i >> 1), 0x5bd1e995); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 13;
      s += (i & 1 ? fx : 1 - fx) * (i & 2 ? fz : 1 - fz) * ((h & 1023) / 511.5 - 1);
    }
    return s;
  }
  /* distance d’un point à un segment */
  function aSegment(x, z, s) {
    var dx = s[2] - s[0], dz = s[3] - s[1], t = borne(((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return hyp(x - s[0] - t * dx, z - s[1] - t * dz);
  }

  /*
   * Ondes de relief : par vent fort, l’air qui a franchi les crêtes continue d’onduler sous le vent, jusqu’au-dessus de la mer. Les
   * rabattants sont la partie descendante de cette onde. On lisse le relief à 1 km, on retire la forme générale, on le fait
   * résonner dans le sens du vent (grille calculée une fois), et l’on en tire un courant sans divergence.
   */
  var RX0 = -44000, RZ0 = -36000, RP = 1000, RN = 89, RM = 73;
  function ondes(monde, de, U, forceMax) {
    var n = RN * RM, h = new Float32Array(n), l = new Float32Array(n), g = new Float32Array(n), i, j, k, a, b, s, c, x, z, d = -sin(de * RAD), e = cos(de * RAD);
    for (j = 0; j < RM; j++) for (i = 0; i < RN; i++) {
      x = RX0 + i * RP; z = RZ0 + j * RP; s = 0;
      for (k = 0; k < 4; k++) s += monde.hauteur(x + (k & 1 ? 250 : -250), z + (k & 2 ? 250 : -250));
      h[j * RN + i] = s / 4;
    }
    var tm = new Float32Array(n);
    function moyenne(src, but, r) {          /* carré de côté 2r + 1, en deux passes */
      for (j = 0; j < RM; j++) for (i = 0; i < RN; i++) { s = c = 0; for (a = max(0, i - r); a <= min(RN - 1, i + r); a++) { s += src[j * RN + a]; c++; } tm[j * RN + i] = s / c; }
      for (j = 0; j < RM; j++) for (i = 0; i < RN; i++) { s = c = 0; for (b = max(0, j - r); b <= min(RM - 1, j + r); b++) { s += tm[b * RN + i]; c++; } but[j * RN + i] = s / c; }
    }
    moyenne(h, l, 1); moyenne(l, g, 6);
    for (k = 0; k < n; k++) h[k] = l[k] - g[k];
    function lu(gx, gz) {
      if (gx < 0 || gz < 0 || gx >= RN - 1 || gz >= RM - 1) return 0;
      var p = gx | 0, q = gz | 0, fx = gx - p, fz = gz - q, o = q * RN + p;
      return (h[o] * (1 - fx) + h[o + 1] * fx) * (1 - fz) + (h[o + RN] * (1 - fx) + h[o + RN + 1] * fx) * fz;
    }
    var onde = borne(560 * U, 5000, 10500), pas = onde / 14;
    for (j = 0; j < RM; j++) for (i = 0; i < RN; i++) {
      for (s = 0, k = 1; k <= 24; k++) s += lu(i - d * k * pas / RP, j - e * k * pas / RP) * exp(-k * pas / (1.1 * onde)) * sin(2 * PI * k / 14);
      g[j * RN + i] = s * lisse(0, 5, min(i, j, RN - 1 - i, RM - 1 - j));
    }
    moyenne(g, l, 1);
    /* mise à l’échelle : la plus forte descendante (à très peu de points près) vaut forceMax */
    var t = [];
    for (j = 1; j < RM - 1; j++) for (i = 1; i < RN - 1; i++) { k = j * RN + i; t.push(abs((l[k + 1] - l[k - 1]) * d + (l[k + RN] - l[k - RN]) * e) / (2 * RP)); }
    t.sort(function (p, q) { return p - q; });
    s = t[floor(t.length * 0.99)];
    if (!(s > 1e-6)) return null;
    for (k = 0; k < n; k++) l[k] *= forceMax / s;
    return { g: l, dx: d, dz: e, h: 1500, force: forceMax };
  }

  /* ================================================================== 3. création */

  var PAS = 16, NSRC = 18, NCEL = 6;          /* une source de vent : x0 z0 vx vz t0 durée r0 force genre sol0 sol1 | cx cz rayon k sol */
  var SC = 1.25;                               /* le radar trace un rayon tous les 1,25° */

  function creer(o) {
    o = o || {};
    var opt = o.options || {}, graine = (nb(o.graine, nb(opt.graine, 1)) | 0) >>> 0, M = o.monde || opt.monde || null, type = o.type, i, k;
    if (type === 'reelle') { if (!fini(opt.nuages) && !opt.vent) opt = {}; type = opt.fond; }
    if (!TYPES[type]) type = deduire(opt);
    var r = hasard(Math.imul(graine ^ 0x5F3759DF, 0x2C1B3C6D) >>> 0), C = TYPES[type].f(r), vo = opt.vent || {};
    ['nuages', 'base', 'visibilite', 'pluie', 'houle', 'temperature', 'iso0', 'humidite'].forEach(function (n) { if (fini(opt[n])) C[n] = opt[n]; });
    C.vent = { de: cap360(nb(vo.de, C.vent.de)), force: max(0, nb(vo.force, C.vent.force)), rafales: max(0, nb(vo.rafales, C.vent.rafales)) };
    ['rafales', 'inversion', 'front', 'cellules', 'brume', 'averses'].forEach(function (n) { if (opt[n] !== undefined) C[n] = opt[n]; });
    if (!fini(C.iso0) || (fini(opt.temperature) && !fini(opt.iso0))) C.iso0 = max(-500, C.temperature / 0.0065);
    C.remous = borne(nb(opt.remous, 1), 0, 2);
    var PI0 = opt.piste && fini(opt.piste.x) ? opt.piste : SEUIL, calmes = opt.calmes || CALMES;

    var W = C.vent, wx = -sin(W.de * RAD), wz = cos(W.de * RAD), SR = new Float64Array(NSRC * PAS), nS = 0;
    var CE = new Float64Array(NCEL * 6), cellules = [], front = null, inversion = null, brume = null, onde = null;

    var t = {
      type: o.type === 'reelle' ? 'reelle' : type, fond: type, nom: opt.nom || TYPES[type].nom, ic: opt.ic || TYPES[type].ic, graine: graine, temps: nb(o.temps, 0), config: C, reelle: o.type === 'reelle' ? opt : null,
      monde: { nom: '', nuages: C.nuages, base: C.base, visibilite: C.visibilite, vent: { de: W.de, force: W.force, rafales: W.rafales }, pluie: C.pluie, houle: C.houle }, versionMonde: 1,
      sujet: { x: NICE.x, y: 300, z: NICE.z }, eclairs: [], lueur: 0, balayage: -1, cellules: cellules, rafales: [], front: null, inversion: null, bancDeBrume: null
    };
    t.monde.nom = t.nom;

    function hauteur(x, z) { return M && M.hauteur ? max(0, M.hauteur(x, z)) : 0; }
    function source(x, z, vx, vz, t0, duree, rayon, force, genre) {
      if (nS >= NSRC) return;
      var q = nS++ * PAS;
      SR[q] = x; SR[q + 1] = z; SR[q + 2] = vx; SR[q + 3] = vz; SR[q + 4] = t0; SR[q + 5] = max(60, duree); SR[q + 6] = rayon; SR[q + 7] = force; SR[q + 8] = genre;
      /* le pied de la colonne suit le relief en pente douce, de l’endroit où elle naît à celui où elle meurt */
      SR[q + 9] = hauteur(x, z); SR[q + 10] = hauteur(x + vx * duree, z + vz * duree);
    }

    /* --- cellules orageuses et averses : loin des couloirs d’approche pendant toute leur vie --- */
    (function () {
      var l = C.cellules, n = Array.isArray(l) ? l.length : l | 0, j, m, e, q, dir = W.de + 180 + 15;
      n = min(n, NCEL);
      for (i = 0; i < n; i++) {
        if (Array.isArray(l)) {
          q = l[i];
          e = { x: +q.x || 0, z: +q.z || 0, route: nb(q.route, dir), vitesse: nb(q.vitesse, 8), rayon: nb(q.rayon, 2200), force: borne(nb(q.force, 0.8), 0.1, 1), debut: nb(q.debut, -600), duree: nb(q.duree, 2700) };
        } else {
          var mieux = -1e9, but = null;
          for (j = 0; j < 60; j++) {
            q = r() * 2 * PI; m = 9500 + 14500 * sqrt(r());
            e = { x: NICE.x + sin(q) * m, z: NICE.z - cos(q) * m, route: dir + 30 * (r() - 0.5), vitesse: (C.averses ? 7 : 5) + 4 * r(), rayon: C.averses ? 1100 + 700 * r() : 1900 + 900 * r(), force: C.averses ? 0.35 + 0.2 * r() : 0.68 + 0.32 * r(), debut: -700 * r() - 100, duree: 2400 + 900 * r() };
            var pire = 1e9, u, cx, cz;
            for (u = -300; u <= 1200; u += 100) {
              cx = e.x + sin(e.route * RAD) * e.vitesse * u; cz = e.z - cos(e.route * RAD) * e.vitesse * u;
              for (k = 0; k < calmes.length; k++) pire = min(pire, aSegment(cx, cz, calmes[k]) - calmes[k][4] - e.rayon * 1.3);
              for (k = 0; k < cellules.length; k++) pire = min(pire, hyp(cx - cellules[k].x - sin(cellules[k].route * RAD) * cellules[k].vitesse * u, cz - cellules[k].z + cos(cellules[k].route * RAD) * cellules[k].vitesse * u) - 1.5 * (e.rayon + cellules[k].rayon));
            }
            if (pire > mieux) { mieux = pire; but = e; }
            if (pire > 0) break;
          }
          e = but;
          if (mieux < -e.rayon) continue;                       /* pas de place sûre : une cellule de moins */
        }
        e.vx = sin(e.route * RAD) * e.vitesse; e.vz = -cos(e.route * RAD) * e.vitesse;
        e.sommet = C.averses ? 3500 + 2500 * e.force : 7000 + 5000 * e.force; e.grele = !C.averses && e.force > 0.75; e.cx = e.x; e.cz = e.z; e.vie = 0;
        e.r = hasard(Math.imul(graine + 101 * (i + 1), 0x27d4eb2d) >>> 0); e.cadence = C.averses ? 0 : 1.5 + 9 * e.force * e.force; e.suivant = 0;
        cellules.push(e);
        var av = 0.95 * e.rayon, ux = sin(e.route * RAD), uz = -cos(e.route * RAD);
        source(e.x + ux * av, e.z + uz * av, e.vx, e.vz, e.debut, e.duree, 1.05 * e.rayon, (C.averses ? 5 : 19) * e.force, 2);
        source(e.x, e.z, e.vx, e.vz, e.debut, e.duree, 0.8 * e.rayon, (C.averses ? 5 : 10) * e.force, 1);
      }
    })();

    /* --- rafales descendantes --- */
    (C.rafales || []).forEach(function (q) {
      var x = q.x, z = q.z, ux = sin(PI0.cap * RAD), uz = -cos(PI0.cap * RAD), av = nb(q.avant, 2400), co = nb(q.cote, 0), ro = nb(q.route, W.de + 180) * RAD, vi = nb(q.vitesse, 2);
      var e = { force: borne(nb(q.force, 15), 3, 26), rayon: borne(nb(q.rayon, 900), 400, 2500), debut: nb(q.debut, 0), duree: borne(nb(q.duree, 600), 120, 1800) };
      e.vx = sin(ro) * vi; e.vz = -cos(ro) * vi;
      if (!fini(x) || !fini(z)) {
        /* la rafale passe au point voulu au milieu de sa pleine force, quelle que soit sa dérive */
        x = PI0.x - ux * av - uz * co - e.vx * (e.debut + 0.4 * e.duree); z = PI0.z - uz * av + ux * co - e.vz * (e.debut + 0.4 * e.duree);
      }
      e.x = x; e.z = z; t.rafales.push(e);
      source(x, z, e.vx, e.vz, e.debut, e.duree, e.rayon, e.force, 0);
    });

    /* --- front de rafales : l’air froid craché par l’orage s’étale en cercle --- */
    if (C.front) {
      var cf = cellules[0] || { x: NICE.x - 9000, z: NICE.z + 12000 }, fr = C.front;
      front = t.front = { x: nb(fr.x, cf.x), z: nb(fr.z, cf.z), debut: nb(fr.debut, 0), vitesse: nb(fr.vitesse, 11 + 2 * r()), force: borne(nb(fr.force, 9 + 3 * r()), 0, 20), rayon0: 1800, rayon: 0, k: 0 };
      /* sans date imposée, il est déjà en route et balaie l’aéroport entre la cinquième et la dixième minute */
      if (!fini(fr.debut)) front.debut = 300 + 300 * r() - max(0, hyp(front.x - NICE.x, front.z - NICE.z) - front.rayon0) / front.vitesse;
    }
    /* --- inversion : au-dessus, un autre vent --- */
    if (C.inversion) {
      var iv = C.inversion, fi = borne(nb(iv.force, 10), 0, 25), di = nb(iv.de, W.de) * RAD;
      inversion = t.inversion = { y: nb(iv.y, 180), epaisseur: borne(nb(iv.epaisseur, 70), 25, 600), de: cap360(di / RAD), force: fi, ux: -sin(di) * fi, uz: cos(di) * fi, dx: -sin(di), dz: cos(di), creux: 9, k: 2 * PI / 950, c: 0.5 * fi };
    }
    /* --- brume de mer : un banc bas qui remonte vers la terre --- */
    if (C.brume) {
      var br = C.brume, vb = nb(br.vers, W.de + 180) * RAD;
      brume = t.bancDeBrume = { dx: sin(vb), dz: -cos(vb), p: 0, vitesse: nb(br.vitesse, 4 + 2 * r()), haut: nb(br.haut, 150 + 60 * r()), visibilite: borne(nb(br.visibilite, 420 + 180 * r()), 150, 4000) };
      /* position : distance qui sépare le bord du banc du milieu de l’aéroport, au début (positive : il n’est pas encore là) */
      brume.p0 = (NICE.x * brume.dx + NICE.z * brume.dz) - nb(br.position, 3200 + 1500 * r());
    }
    /* --- ondes sous le vent des reliefs --- */
    if (M && M.hauteur && opt.relief !== false && W.force >= 5) onde = ondes(M, W.de, 1.35 * W.force, borne(0.030 * W.force * W.force, 0, 6.5));
    t.ondes = onde;

    /* ---------------------------------------------------------------- 4. les champs */
    var A = new Float64Array(5);          /* cumul x, y, z ; 3 : force des remous ; 4 : instant où l’on a placé les sources */
    A[4] = NaN;

    /* où en sont sources, cellules et front à l’instant « temps » */
    function placer(temps) {
      A[4] = temps;
      var q, j, u, e, dt;
      for (j = 0; j < nS; j++) {
        q = j * PAS; dt = temps - SR[q + 4]; u = dt / SR[q + 5];
        if (u <= 0 || u >= 1) { SR[q + 14] = 0; continue; }
        SR[q + 11] = SR[q] + SR[q + 2] * dt; SR[q + 12] = SR[q + 1] + SR[q + 3] * dt; SR[q + 15] = mel(SR[q + 9], SR[q + 10], u);
        if (SR[q + 8] === 0) {          /* la rafale grandit en s’affaiblissant */
          SR[q + 13] = SR[q + 6] * (0.78 + 0.55 * u); SR[q + 14] = SR[q + 7] * lisse(0, 0.2, u) * (1 - lisse(0.6, 1, u)) * 1.2840254 / SR[q + 13];
        } else {
          SR[q + 13] = SR[q + 6]; e = lisse(0, 0.18, u) * (1 - lisse(0.72, 1, u));
          SR[q + 14] = SR[q + 8] === 2 ? 0.5 * SR[q + 7] * e : SR[q + 7] * e * 1.2840254 / SR[q + 13];
        }
      }
      for (j = 0; j < cellules.length; j++) {
        e = cellules[j]; dt = temps - e.debut; u = dt / e.duree; q = j * 6;
        CE[q] = e.x + e.vx * dt; CE[q + 1] = e.z + e.vz * dt; CE[q + 2] = e.rayon; CE[q + 3] = u <= 0 || u >= 1 ? 0 : e.force * lisse(0, 0.18, u) * (1 - lisse(0.72, 1, u)); CE[q + 4] = e.sommet; CE[q + 5] = e.grele ? 1 : 0;
      }
      if (front) {
        dt = temps - front.debut; front.rayon = front.rayon0 + front.vitesse * max(0, dt);
        front.k = front.force * lisse(0, 150, dt) * (1 - lisse(1900, 2700, dt)) * sqrt(sqrt(front.rayon0 / front.rayon));
      }
      if (brume) brume.p = brume.p0 + brume.vitesse * temps;
    }

    /* rafales, courants des orages, front : résultat ajouté à A */
    function souffles(x, y, z, fines) {
      var j, q, dx, dz, r2, R, a, f, k, g;
      for (j = 0; j < nS; j++) {
        q = j * PAS; k = SR[q + 14]; if (k < 1e-6) continue;
        g = SR[q + 8]; if (fines && g > 1) continue;
        dx = x - SR[q + 11]; dz = z - SR[q + 12]; r2 = dx * dx + dz * dz; R = SR[q + 13]; a = r2 / (R * R);
        if (a > 7.3) continue;
        a *= a; f = k * exp(-0.25 * a); profil(g, y - SR[q + 15]);
        A[0] += dx * f * GP[1]; A[2] += dz * f * GP[1]; A[1] -= 2 * f * (1 - 0.5 * a) * GP[0];
        if (g < 2) A[3] += 0.09 * k * R * exp(-0.25 * a);
      }
      if (front && front.k > 0.01) {
        dx = x - front.x; dz = z - front.z; r2 = sqrt(dx * dx + dz * dz) + 1e-6; a = front.rayon - r2;
        if (a > -900 && a < 11000) {
          var E = exp(-a / 2600), D = 1 / (1 + exp(-a / 95)), c = exp(-r2 * r2 / 2.25e6), V = front.k * E * D * (1 - c);
          var dV = V * (1 / 2600 - (1 - D) / 95) + front.k * E * D * c * 2 * r2 / 2.25e6;
          profil(3, y);
          A[0] += dx / r2 * V * GP[1]; A[2] += dz / r2 * V * GP[1]; A[1] -= (dV + V / r2) * GP[0];
          A[3] += 0.9 * front.k * exp(-(a - 350) * (a - 350) / 5e5) * exp(-y / 900) * 0.18;
        }
      }
    }

    function champ(x, y, z, temps) {
      var p, q, a, b, s, c, h, u;
      if (temps !== A[4]) placer(temps);
      A[0] = A[1] = A[2] = A[3] = 0;
      if (nS || front) souffles(x, y, z, false);
      if (inversion) {
        /* surface d’inversion ondulée : l’air glisse en suivant ses vagues, ce qui ajoute la petite composante verticale */
        q = inversion; u = (x * q.dx + z * q.dz - q.c * temps) * q.k; b = q.creux * sin(u);
        a = borne((y - b - q.y) / q.epaisseur + 0.5, 0, 1);
        if (a > 0) {
          s = a * a * (3 - 2 * a) * (1 - 0.45 * lisse(q.y + 700, q.y + 2600, y));
          A[0] += q.ux * s; A[2] += q.uz * s; A[1] += q.force * s * q.creux * q.k * cos(u);
          if (a < 1) A[3] += 0.35 * q.force * a * (1 - a);
        }
      }
      if (onde) {
        a = (x - RX0) / RP; b = (z - RZ0) / RP;
        if (a > 1 && b > 1 && a < RN - 2 && b < RM - 2 && y > 0) {
          /* parabole-spline : surface à pente continue, dérivée exacte */
          p = floor(a + 0.5); q = floor(b + 0.5); a -= p; b -= q;
          var w0 = 0.5 * (0.5 - a) * (0.5 - a), w1 = 0.75 - a * a, w2 = 0.5 * (0.5 + a) * (0.5 + a), g = onde.g, o = (q - 1) * RN + p - 1;
          var l0 = g[o] * w0 + g[o + 1] * w1 + g[o + 2] * w2, d0 = g[o] * (a - 0.5) - g[o + 1] * 2 * a + g[o + 2] * (a + 0.5); o += RN;
          var l1 = g[o] * w0 + g[o + 1] * w1 + g[o + 2] * w2, d1 = g[o] * (a - 0.5) - g[o + 1] * 2 * a + g[o + 2] * (a + 0.5); o += RN;
          var l2 = g[o] * w0 + g[o + 1] * w1 + g[o + 2] * w2, d2 = g[o] * (a - 0.5) - g[o + 1] * 2 * a + g[o + 2] * (a + 0.5);
          var v0 = 0.5 * (0.5 - b) * (0.5 - b), v1 = 0.75 - b * b, v2 = 0.5 * (0.5 + b) * (0.5 + b);
          s = l0 * v0 + l1 * v1 + l2 * v2;
          c = ((d0 * v0 + d1 * v1 + d2 * v2) * onde.dx + (l0 * (b - 0.5) - l1 * 2 * b + l2 * (b + 0.5)) * onde.dz) / RP;
          /* près du sol, la pente est déjà dans le vent du monde (même loi en exp(−h/380)) : on prend le relais au-dessus. Seul endroit
             où ce champ, pris seul, n’est pas exactement conservatif : c’est la somme des deux qui compte */
          h = 1 - exp(-max(0, y - hauteur(x, z)) / 380); u = y / onde.h; a = u * exp(2 * (1 - u));
          A[1] += h * c * u * a; b = -h * s * 2 * (1 - u) * a / onde.h; A[0] += b * onde.dx; A[2] += b * onde.dz;
          A[3] += 0.10 * onde.force * h * lisse(0.3, 1, abs(c) / onde.force) * exp(-y / 2500);
        }
      }
      for (p = 0; p < cellules.length; p++) {
        q = p * 6; if (CE[q + 3] < 0.01) continue;
        a = x - CE[q]; b = z - CE[q + 1]; c = (a * a + b * b) / (CE[q + 2] * CE[q + 2]);
        if (c < 5 && y < CE[q + 4] + 800) A[3] += (C.averses ? 2.5 : 6.5) * CE[q + 3] * exp(-c) * (0.35 + 0.65 * lisse(C.base - 500, C.base + 400, y)) * (1 - lisse(CE[q + 4], CE[q + 4] + 800, y));
      }
      if (A[3] > 0.04) {
        s = A[3] * C.remous * lisse(-4, 25, y); a = x - wx * W.force * 0.9 * temps; b = z - wz * W.force * 0.9 * temps;
        RE[0] = RE[1] = RE[2] = 0;
        
        RE[3] = a / 380; RE[4] = y / 380 + temps * 0.011; RE[5] = b / 380; remousBrut(0.62);
        RE[3] = a / 130 + 41; RE[4] = y / 130 + temps * 0.03; RE[5] = b / 130; remousBrut(0.38);
        RE[3] = a / 47; RE[4] = y / 47 + 9 + temps * 0.08; RE[5] = b / 47; remousBrut(0.20);
        A[0] += s * RE[0]; A[1] += s * RE[1] * min(1, y / 40); A[2] += s * RE[2];
      }
    }
    t.vent = function (x, y, z, temps, s) {
      s = s || { x: 0, y: 0, z: 0 };
      champ(x, y, z, temps === undefined ? t.temps : temps);
      s.x = A[0]; s.y = A[1]; s.z = A[2];
      return s;
    };
    t.ajouter = function (x, y, z, temps, s) {
      champ(x, y, z, temps === undefined ? t.temps : temps);
      s.x += A[0]; s.y += A[1]; s.z += A[2];
      return s;
    };
    t.brancher = function (vent) { return function (x, y, z, temps, s) { return t.ajouter(x, y, z, temps, vent(x, y, z, temps, s)); }; };
    /* force des remous (m/s efficaces), pour le bruit de la cellule, les verres qui tremblent, l’étiquette « turbulences » */
    t.remous = function (x, y, z) { champ(x, y, z, t.temps); return A[3]; };

    /* ---------------------------------------------------------------- pluie, grêle, nuages, brume, température, givre */
    function cel(x, z, large) {          /* averse d’une cellule, 0..1 : contour déchiqueté, noyaux multiples */
      var p, q, a, b, c, s = 1, R;
      for (p = 0; p < cellules.length; p++) {
        q = p * 6; if (CE[q + 3] < 0.01) continue;
        a = x - CE[q]; b = z - CE[q + 1]; R = CE[q + 2]; c = (a * a + b * b) / (R * R * large);
        if (c > 9) continue;
        c *= 1 + 0.75 * bruit2(a / (0.95 * R) + 13 * p + 3, b / (0.95 * R)) + 0.35 * bruit2(a / (0.36 * R) + 13 * p, b / (0.36 * R) + 5);
        s *= 1 - min(0.99, 1.12 * CE[q + 3] * exp(-c) * (1 + 0.25 * bruit2(a / (0.5 * R) + 31, b / (0.5 * R) + 7 * p)));
      }
      return 1 - s;
    }
    function pluie(x, z) {
      var p = C.pluie, c = cellules.length ? cel(x, z, 0.72) : 0, g;
      if (p + c < 0.004) return 0;
      g = bruit2((x - wx * W.force * t.temps) / 1500, (z - wz * W.force * t.temps) / 1500);
      return 1 - (1 - borne(p * (1 + 0.28 * g), 0, 1)) * (1 - borne(c * (1 + 0.16 * g), 0, 1));
    }
    t.pluie = function (x, z) { if (A[4] !== t.temps) placer(t.temps); return pluie(x, z); };
    t.grele = function (x, y, z) {
      var p, q, a, b, s = 0;
      if (A[4] !== t.temps) placer(t.temps);
      for (p = 0; p < cellules.length; p++) {
        q = p * 6; if (!CE[q + 5] || CE[q + 3] < 0.5) continue;
        a = x - CE[q]; b = z - CE[q + 1];
        s = max(s, CE[q + 3] * exp(-(a * a + b * b) / (0.14 * CE[q + 2] * CE[q + 2])) * (1 - lisse(CE[q + 4] - 2500, CE[q + 4], y)) * lisse(0.68, 0.95, CE[q + 3]) * 1.3);
      }
      return min(1, s);
    };
    var EPAIS = 320;                           /* couche continue : la même épaisseur que celle que dessine decor.js */
    function nuage(x, y, z) {
      var n = C.nuages, st = lisse(0.62, 0.80, n), s = 0, p, q, a, b;
      if (y > C.base - 60 && y < C.base + EPAIS + 60) s = st * lisse(C.base - 50, C.base + 50, y) * (1 - lisse(C.base + EPAIS - 60, C.base + EPAIS + 40, y));
      if (st < 1 && n > 0.03 && y > C.base - 60 && y < C.base + 620) {
        a = 0.5 + 0.5 * bruit2((x - wx * W.force * 1.4 * t.temps) / 1100 + 7, (z - wz * W.force * 1.4 * t.temps) / 1100);
        s = max(s, (1 - st) * lisse(1 - n, 1.12 - n, a) * lisse(C.base - 40, C.base + 60, y) * (1 - lisse(C.base + 300, C.base + 600, y)));
      }
      for (p = 0; p < cellules.length; p++) {
        q = p * 6; if (CE[q + 3] < 0.05) continue;
        a = x - CE[q]; b = z - CE[q + 1]; a = sqrt(a * a + b * b) / CE[q + 2];
        s = max(s, (1 - lisse(0.95, 1.3, a)) * lisse(0.05, 0.3, CE[q + 3]) * lisse(C.base - 60, C.base + 40, y) * (1 - lisse(CE[q + 4] - 300, CE[q + 4] + 200, y)));
      }
      return s;
    }
    var vu = -1;                               /* « dans un nuage » vu par le décor, prioritaire autour de l’avion */
    t.nuage = function (x, y, z) {
      if (A[4] !== t.temps) placer(t.temps);
      if (vu >= 0 && abs(x - t.sujet.x) + abs(y - t.sujet.y) + abs(z - t.sujet.z) < 400) return vu;
      return nuage(x, y, z);
    };
    t.temperature = function (y) {
      var T0 = C.temperature, T;
      T = y < C.iso0 && C.iso0 > 50 ? T0 * (1 - y / C.iso0) : (C.iso0 > 50 ? 0 : T0) - 0.0065 * (y - (C.iso0 > 50 ? C.iso0 : 0));
      if (inversion) T += 5 * lisse(inversion.y - inversion.epaisseur, inversion.y + inversion.epaisseur, y) * (1 - lisse(inversion.y + 300, inversion.y + 1800, y));
      return T;
    };
    /*
     * Givre : il faut de l’eau encore liquide (nuage, bruine) au-dessous de zéro. Le pire se situe entre −2 et −12 °C ; plus froid,
     * tout est déjà glace et rebondit sur l’avion.
     */
    t.givrage = function (x, y, z) {
      var T = t.temperature(y), f = lisse(1, -2.5, T) * (1 - lisse(-13, -26, T)), n, p;
      if (f < 0.005) return 0;
      n = t.nuage(x, y, z); p = pluie(x, z) * (y < C.base + EPAIS || cellules.length ? 1 : 0);
      return min(1, f * max(n * (0.45 + 0.55 * C.humidite) * (C.nuages > 0.6 ? 1 : 0.7), 1.5 * p));
    };
    t.brume = function (x, y, z) {
      if (!brume) return 0;
      if (A[4] !== t.temps) placer(t.temps);
      var B = brume, l = -x * B.dz + z * B.dx, s = B.p + 420 * bruit2(l / 1900, t.temps / 400) + 130 * bruit2(l / 520 + 9, t.temps / 160) - (x * B.dx + z * B.dz);
      if (s <= 0) return 0;
      /* elle s’effiloche en entrant dans les terres et ne grimpe pas les collines */
      return lisse(0, 750, s) * (1 - lisse(B.haut * 0.75, B.haut * 1.2, y)) * (1 - lisse(B.haut * 0.35, B.haut * 0.9, hauteur(x, z)));
    };
    t.visibilite = function (x, y, z) {
      if (A[4] !== t.temps) placer(t.temps);
      var c = cellules.length ? cel(x, z, 0.72) : 0, i = 1 / C.visibilite;
      if (c > 0.02) i += c * sqrt(c) / 1700;
      if (brume) i += t.brume(x, y, z) / brume.visibilite;
      return borne(1 / i, 60, 90000);
    };

    /* ---------------------------------------------------------------- 5. l’horloge : éclairs, temps local */
    var FL = new Float64Array(5 * 4), nF = 0, tLocal = 0, tVersion = -1e9, L = { n: C.nuages, v: C.visibilite, p: C.pluie }, D = { n: C.nuages, v: C.visibilite, p: C.pluie }, POOL = [], iP = 0, neuf = true;
    for (i = 0; i < 24; i++) POOL.push({ t: 'eclair', temps: 0, x: 0, y: 0, z: 0, sol: false, ySol: 0, energie: 0, distance: 0, delai: 0, graine: 0 });

    function amorcer() {
      cellules.forEach(function (e, j) { e.r = hasard(Math.imul(graine + 101 * (j + 1), 0x27d4eb2d) >>> 0); e.suivant = e.cadence ? -Math.log(1 - e.r()) * 60 / e.cadence : 1e12; });
    }
    /* tirages en nombre fixe par éclair : la suite est la même à 20 ou 120 images par seconde */
    function foudre(e, muet) {
      var a = e.r() * 2 * PI, d = e.rayon * 0.8 * sqrt(e.r()), u = e.r(), s = e.r(), h = e.r(), x, z, q;
      var part = lisse(0, 0.18, (e.suivant - e.debut) / e.duree) * (1 - lisse(0.72, 1, (e.suivant - e.debut) / e.duree));
      if (!muet && u < part) {
        x = e.x + e.vx * (e.suivant - e.debut) + sin(a) * d; z = e.z + e.vz * (e.suivant - e.debut) - cos(a) * d;
        q = POOL[iP = (iP + 1) % POOL.length];
        q.temps = e.suivant; q.x = x; q.z = z; q.ySol = hauteur(x, z); q.sol = s < 0.35; q.y = q.sol ? C.base + 250 : C.base + 900 + 2600 * h; q.energie = borne(0.35 + 0.65 * h * h + (q.sol ? 0.15 : 0), 0, 1); q.graine = floor(h * 65535);
        var S = t.sujet, dy = q.sol ? max(0, S.y - q.y) + max(0, q.ySol - S.y) : q.y - S.y;          /* un éclair au sol : on entend son point le plus proche */
        q.distance = sqrt((x - S.x) * (x - S.x) + (z - S.z) * (z - S.z) + dy * dy); q.delai = q.distance / 340;
        if (t.eclairs.length >= 12) t.eclairs.shift(); t.eclairs.push(q);
        d = nF++ % 5 * 4; FL[d] = e.suivant; FL[d + 1] = q.energie / (1 + q.distance * q.distance / 1.4e8); FL[d + 2] = 0.05 + 0.05 * s; FL[d + 3] = 0.13 + 0.12 * h;
      }
      e.suivant += -Math.log(1 - e.r()) * 60 / e.cadence;
    }
    function lueur(temps) {
      var s = 0, j, d, k, f;
      for (j = 0; j < 5; j++) {          /* trois décharges de plus en plus faibles par éclair */
        k = j * 4; d = temps - FL[k]; if (d < 0 || d > 1.2 || !FL[k + 1]) continue;
        f = exp(-d / 0.055); if (d > FL[k + 2]) f = max(f, 0.75 * exp(-(d - FL[k + 2]) / 0.05)); if (d > FL[k + 3]) f = max(f, 0.55 * exp(-(d - FL[k + 3]) / 0.16));
        s = max(s, f * FL[k + 1]);
      }
      return min(1, s);
    }
    function publier() {
      var m = t.monde; m.nuages = Math.round(L.n * 500) / 500; m.visibilite = Math.round(L.v); m.pluie = Math.round(L.p * 500) / 500;
      D.n = L.n; D.v = L.v; D.p = L.p; tVersion = t.temps; t.versionMonde++;
    }
    /* temps « local », celui que l’image doit montrer à l’avion : brume et averses s’épaississent en y entrant */
    function local(pas) {
      var S = t.sujet, k = neuf ? 1 : 1 - exp(-pas / 2.5), n = C.nuages, v = C.visibilite, p = C.pluie, c, q, j, a;
      if (cellules.length) {
        c = cel(S.x, S.z, 0.72); p = 1 - (1 - p) * (1 - c * (1 - lisse(C.base + 300, C.base + 1500, S.y)));
        for (j = 0, a = 0; j < cellules.length; j++) { q = j * 6; a = max(a, lisse(2.2, 1.1, hyp(S.x - CE[q], S.z - CE[q + 1]) / CE[q + 2]) * lisse(0.05, 0.4, CE[q + 3])); }
        n = mel(n, max(n, C.averses ? 0.85 : 0.97), a);
      }
      if (cellules.length || brume) v = t.visibilite(S.x, S.y, S.z);
      if (v < 500) v = 500;                                              /* plancher de monde.js */
      L.n += (n - L.n) * k; L.p += (p - L.p) * k; L.v = 1 / (1 / L.v + (1 / v - 1 / L.v) * k); neuf = false;
      /* refaire le ciel coûte cher au téléphone : seulement si cela se voit, et jamais plus d’une fois toutes les deux secondes */
      if (t.temps - tVersion > 2 && (abs(L.n - D.n) > 0.03 || abs(L.p - D.p) > 0.05 || abs(Math.log(L.v / D.v)) > 0.09)) publier();
    }
    t.maj = function (dt, sujet, dansNuage) {
      var j, e, T;
      /* l’état de vol porte sa propre horloge, celle que reçoit milieu.vent : on la suit, sauts compris (« Recommencer ») */
      T = sujet && fini(sujet.temps) ? sujet.temps : t.temps + borne(nb(dt, 0), 0, 5);
      if (T < t.temps - 1e-6 || T > t.temps + 30) t.caler(T);
      dt = T - t.temps; t.temps = T;
      if (sujet) { t.sujet.x = nb(sujet.x, t.sujet.x); t.sujet.y = nb(sujet.y, t.sujet.y); t.sujet.z = nb(sujet.z, t.sujet.z); }
      vu = fini(dansNuage) ? borne(dansNuage, 0, 1) : -1;
      placer(t.temps);
      for (j = 0; j < cellules.length; j++) { e = cellules[j]; e.cx = CE[j * 6]; e.cz = CE[j * 6 + 1]; e.vie = CE[j * 6 + 3]; }
      for (;;) {          /* dans l’ordre du temps, quelle que soit la cellule */
        for (e = null, j = 0; j < cellules.length; j++) if (cellules[j].suivant <= t.temps && (!e || cellules[j].suivant < e.suivant)) e = cellules[j];
        if (!e) break;
        foudre(e, false);
      }
      t.lueur = nF ? lueur(t.temps) : 0;
      tLocal += dt; if (tLocal > 0.25 || neuf) { local(neuf ? 0.25 : tLocal); tLocal = 0; }
      return t;
    };
    t.caler = function (temps) {
      t.temps = nb(temps, 0); t.eclairs.length = 0; nF = 0; FL.fill(0); t.lueur = 0; amorcer();
      cellules.forEach(function (e) { while (e.suivant <= t.temps) foudre(e, true); });
      placer(t.temps); neuf = true; tVersion = -1e9; local(0.25); AL.jusqua = -1; AGE.fill(-1e9); R.t = -1e9;
      return t;
    };

    /* ---------------------------------------------------------------- radar météo */
    /*
     * Une antenne balaie ± 60° en quatre secondes. Les échos sont rangés par direction vraie (un rayon tous les 1,25°) : quand
     * l’avion vire, l’image tourne et les échos restent à leur place. Le long de chaque rayon, la pluie traversée mange une
     * part de l’onde (bande X) : derrière un cœur violent, l’écran est vide. Ce noir n’est pas du beau temps.
     */
    var RAYONS = 288, BINS = 72, PO = new Uint8Array(RAYONS * BINS), AGE = new Float64Array(RAYONS).fill(-1e9), IM = null, TAZ = null, TR = null, R = { taille: 0, portee: 0, t: -1e9, angle: -60, sens: 1 };
    function preparerImage(taille) {
      var i, j, x, y, d, a, q; R.taille = taille; IM = new Uint8Array(taille * taille); TAZ = new Int16Array(taille * taille); TR = new Uint8Array(taille * taille);
      for (j = 0; j < taille; j++) for (i = 0; i < taille; i++) {
        x = i + 0.5 - taille / 2; y = taille - j - 0.5; d = hyp(x, y) / taille; a = Math.atan2(x, y) / RAD; q = j * taille + i;
        TR[q] = d < 1 && abs(a) <= 60 ? floor(d * BINS) : 255; TAZ[q] = Math.round(a / SC);
      }
    }
    function cisaille(x, z, ux, uz) {          /* facteur F qu’y rencontrerait un avion en approche dans la direction du rayon */
      var a, b, w, y = hauteur(x, z) + 110, V = 72;
      A[0] = A[1] = A[2] = 0; souffles(x - ux * 260, y, z - uz * 260, true); a = A[0] * ux + A[2] * uz; w = A[1];
      A[0] = A[1] = A[2] = 0; souffles(x + ux * 260, y, z + uz * 260, true); b = A[0] * ux + A[2] * uz; w = 0.5 * (w + A[1]);
      return V / G * (b - a) / 520 - w / V;
    }
    function rayonner(n, x, z, portee, pres) {
      var an = n * SC * RAD, ux = sin(an), uz = -cos(an), pas = portee / BINS, i, p, d, px, pz, m, dbz, perte = 0, o = n * BINS;
      for (i = 0; i < BINS; i++) {
        d = (i + 0.5) * pas; px = x + ux * d; pz = z + uz * d; p = pluie(px, pz);
        m = 4 * p / (1.02 - p);                                                     /* pluie en mm/h */
        dbz = m > 0.01 ? 23 + 6.9487 * Math.log(m) - perte : 0; perte += 0.02 * exp(1.21 * Math.log(m + 1e-6)) * pas / 1000;
        PO[o + i] = dbz >= 40 ? 3 : dbz >= 30 ? 2 : dbz >= 20 ? 1 : 0;
        if (pres && d < 9300 && d > 400 && cisaille(px, pz, ux, uz) > 0.10) PO[o + i] = 4;
      }
      AGE[n] = t.temps;
    }
    t.radar = function (x, z, cap, portee, taille) {
      taille = borne(taille | 0 || 96, 16, 512); portee = borne(nb(portee, 20000), 2000, 120000);
      if (R.taille !== taille) preparerImage(taille);
      if (A[4] !== t.temps) placer(t.temps);
      var tout = R.portee !== portee || t.temps < R.t || t.temps - R.t > 8, dt = t.temps - R.t, i, n, q, a0, a1, pres = nS > 0 && t.sujet.y < 1000, base = Math.round(cap / SC), j;
      R.portee = portee; R.t = t.temps;
      if (pres) { for (j = 0, pres = false; j < nS; j++) { q = j * PAS; if (SR[q + 8] < 2 && SR[q + 14] > 1e-3 && hyp(SR[q + 11] - x, SR[q + 12] - z) < 13000) pres = true; } }
      if (tout) { AGE.fill(-1e9); for (i = -48; i <= 48; i++) rayonner(((base + i) % RAYONS + RAYONS) % RAYONS, x, z, portee, pres); } else {
        a0 = R.angle; a1 = a0 + R.sens * 30 * dt; n = Math.ceil(abs(a1 - a0) / SC);
        for (i = 0; i < n; i++) { R.angle += R.sens * SC; if (abs(R.angle) > 60) { R.sens = -R.sens; R.angle = borne(R.angle, -60, 60); } rayonner(((base + Math.round(R.angle / SC)) % RAYONS + RAYONS) % RAYONS, x, z, portee, pres); }
      }
      t.balayage = R.angle / 60;
      for (q = 0, n = taille * taille; q < n; q++) {
        i = TR[q]; if (i === 255) { IM[q] = 0; continue; }
        j = base + TAZ[q]; j = ((j % RAYONS) + RAYONS) % RAYONS;
        IM[q] = t.temps - AGE[j] < 12 ? PO[j * BINS + i] : 0;
      }
      return IM;
    };

    /* ---------------------------------------------------------------- cisaillement devant l’avion */
    /*
     * Le facteur F mesure ce que le vent retire à la capacité de monter : variation du vent de face le long de la route, plus la
     * descendante. F = 0,1 coûte autant que perdre un dixième du poids en poussée ; un biréacteur chargé plein gaz dispose de
     * 0,15 à 0,2. Comme sur les vrais appareils, on moyenne sur un kilomètre et l’on alerte au-dessus de 0,105.
     */
    var NE = 56, VT = new Float64Array(NE + 1), VW = new Float64Array(NE + 1), CI = { alerte: false, force: 0, phase: null, preavis: 0, distance: 0, texte: '', ici: 0 }, AL = { jusqua: -1 };
    t.cisaillement = function (a) {
      var vs = nb(a.vsol, hyp(a.v ? a.v.x : 0, a.v ? a.v.z : 0)), V = max(30, nb(a.vv, vs)), ux, uz, tg, pas, i, x, y, z, s, f, pire = 0, ou = 0, haut = nb(a.hauteur, a.y), H = 0, m;
      CI.alerte = false; CI.force = CI.preavis = CI.distance = CI.ici = 0; CI.phase = null; CI.texte = '';
      if (a.auSol && vs < 15 || haut > 650 || a.casse || !(nS || front || inversion)) return CI;
      if (vs > 5 && a.v) { ux = a.v.x / vs; uz = a.v.z / vs; tg = borne(a.v.y / vs, -0.16, 0.2); } else { ux = sin((a.cap || 0) * RAD); uz = -cos((a.cap || 0) * RAD); tg = 0; }
      if (t.temps !== A[4]) placer(t.temps);
      pas = borne(vs * 45, 1500, 3700) / (NE - 10);
      for (i = 0; i <= NE; i++) {
        s = (i - 5) * pas; x = a.x + ux * s; z = a.z + uz * s; y = max(hauteur(x, z) + 25, a.y + tg * s); if (a.auSol) y = max(y, hauteur(x, z) + 25 + max(0, s - 900) * 0.09);
        A[0] = A[1] = A[2] = 0; if (nS || front) souffles(x, y, z, true);
        if (inversion) { m = lisse(inversion.y - inversion.epaisseur / 2, inversion.y + inversion.epaisseur / 2, y); A[0] += inversion.ux * m; A[2] += inversion.uz * m; }
        VT[i] = A[0] * ux + A[2] * uz; VW[i] = A[1];
      }
      m = max(2, Math.round(1000 / pas));                                          /* fenêtre d’un kilomètre */
      for (i = 0; i + m <= NE; i++) {
        for (s = 0, H = i; H <= i + m; H++) s += VW[H]; s /= m + 1;
        f = V / G * (VT[i + m] - VT[i]) / (m * pas) - s / V;
        if (f > pire) { pire = f; ou = i; }
        if (i === 5) CI.ici = f;
      }
      CI.force = pire; CI.distance = max(0, (ou - 5) * pas); CI.preavis = vs > 1 ? CI.distance / vs : 0;
      /* l’alerte tient tant que le danger dépasse 0,06, et au moins quatre secondes : une voix qui bégaie n’aide personne */
      if (pire > 0.105) AL.jusqua = t.temps + 4; else if (t.temps < AL.jusqua && pire > 0.06) AL.jusqua = max(AL.jusqua, t.temps + 0.5);
      CI.alerte = t.temps < AL.jusqua;
      if (CI.alerte) { CI.phase = ou <= 5 ? 'dedans' : 'devant'; CI.texte = CI.phase === 'devant' ? 'Cisaillement devant' : 'Cisaillement de vent'; }
      return CI;
    };

    t.bulletin = function (q) { return bulletin(t, q || {}); };
    t.detruire = function () { cellules.length = 0; t.eclairs.length = 0; IM = null; };
    amorcer(); cellules.forEach(function (e) { while (e.suivant <= t.temps) foudre(e, true); }); placer(t.temps);
    return t;
  }

  /* quel temps est-ce ? (options venues d’une mission ou du ciel réel, sans type) */
  function deduire(p) {
    var f = p.vent ? nb(p.vent.force, 0) : 0, de = p.vent ? cap360(nb(p.vent.de, 0)) : 0, n = nb(p.nuages, 0.2);
    if (p.orage > 0.3) return 'orage';
    if (nb(p.visibilite, 40000) < 2500) return 'brouillard';
    if (nb(p.temperature, 15) < 4 && n > 0.6) return 'givre';
    if (nb(p.pluie, 0) > 0.12) return de > 60 && de < 140 && f > 8.5 ? 'levante' : 'pluie';
    if (f >= 8.5 && (de >= 280 || de <= 20)) return 'mistral';
    return n > 0.72 ? 'couvert' : n > 0.42 ? 'voile' : 'beau';
  }

  /* ================================================================== 6. le bulletin */

  var ESP = '\u00a0', OU = ['au nord', 'au nord-est', 'à l’est', 'au sud-est', 'au sud', 'au sud-ouest', 'à l’ouest', 'au nord-ouest'];
  function milliers(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ESP); }
  function rond(v, p) { return Math.round(v / p) * p; }
  function txtVitesse(v, av) { return av ? Math.round(v / KT) + ESP + 'nœuds' : Math.round(v * 3.6) + ESP + 'km/h'; }
  function txtHaut(h, av) { return av ? milliers(rond(h / 0.3048, 100)) + ESP + 'pieds' : milliers(rond(h, h < 200 ? 10 : 50)) + ESP + 'm'; }
  function txtLoin(d, av) { return av ? Math.max(1, Math.round(d / 1852)) + ESP + 'milles' : d < 1000 ? milliers(rond(d, 50)) + ESP + 'm' : (d < 9500 ? String(Math.round(d / 100) / 10).replace('.', ',') : Math.round(d / 1000)) + ESP + 'km'; }
  function txtVent(w, av) {
    if (w.force < 0.8) return 'vent calme';
    var c = rond(w.de, 10) % 360 || 360;
    return 'vent ' + c + '° ' + txtVitesse(w.force, av) + (w.rafales > 2 ? ', rafales ' + txtVitesse(w.force + w.rafales, av) : '');
  }
  function majuscule(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function bulletin(t, q) {
    var av = q.unites === 'aviation', C = t.config, P = q.depuis || NICE, l = [], avis = [], titre = t.nom, i, e, d, b = null, bd = 1e9, vis = C.visibilite, T;
    for (i = 0; i < t.cellules.length; i++) { e = t.cellules[i]; d = hyp(e.cx - P.x, e.cz - P.z); if (d < bd && (e.vie > 0.1 || t.temps < e.debut + e.duree * 0.5)) { bd = d; b = e; } }
    if (b) {
      var ou = OU[Math.round(cap360(Math.atan2(b.cx - P.x, P.z - b.cz) / RAD) / 45) % 8], averse = !!C.averses;
      titre = (averse ? 'Averses ' : 'Orage ') + ou;
      l.push(majuscule(averse ? 'averses ' : 'orage ') + ou + ' à ' + txtLoin(bd, av));
      if (!averse) { avis.push('Contournez les cœurs rouges du radar d’au moins ' + txtLoin(av ? 9260 : 10000, av)); if (b.grele) avis.push('Grêle au cœur de l’orage'); }
    } else if (t.fond === 'brouillard') l.push('Brouillard'); else if (C.pluie > 0.6) l.push('Forte pluie'); else if (C.pluie > 0.3) l.push('Pluie'); else if (C.pluie > 0.08) l.push(t.fond === 'givre' ? 'Bruine verglaçante' : 'Bruine');
    l.push(l.length ? txtVent(C.vent, av) : majuscule(txtVent(C.vent, av)));
    var phrase = l.join(', ') + '.', suite = [phrase];
    if (t.bancDeBrume) { suite.push('Banc de brume sur la mer, il avance vers la côte.'); avis.push('Visibilité ' + txtLoin(t.bancDeBrume.visibilite, false) + ' dans la brume, plafond ' + txtHaut(t.bancDeBrume.haut, av)); }
    suite.push('Visibilité ' + (vis >= 10000 ? 'supérieure à 10' + ESP + 'km' : txtLoin(vis, false)) + '.');
    suite.push(C.nuages < 0.12 ? 'Pas de nuage gênant.' : (C.nuages > 0.72 ? 'Couche de nuages à ' : C.nuages > 0.42 ? 'Nuages nombreux à ' : 'Quelques nuages à ') + txtHaut(C.base, av) + '.');
    T = Math.round(C.temperature); suite.push('Température ' + (T < 0 ? '−' : '') + abs(T) + ESP + '°C.');
    if (C.iso0 < C.base + (t.cellules.length ? 1500 : 320) && C.nuages > 0.5) avis.push('Givrage au-dessus de ' + txtHaut(max(0, C.iso0), av) + ', dans les nuages');
    if (t.rafales.length) avis.push('Rafales descendantes signalées en approche');
    if (t.front && t.front.force > 0) avis.push('Front de rafales attendu, le vent tournera d’un coup');
    if (t.inversion) avis.push('Le vent change vers ' + txtHaut(t.inversion.y, av) + ESP + ': gardez une marge de vitesse');
    if (t.ondes && t.ondes.force > 2.5) avis.push('Rabattants sous le vent des reliefs');
    if (C.vent.force > 9 && C.vent.rafales > 3) avis.push('Turbulences près du sol');
    if (C.vent.force > 14) avis.push('Vent très fort, à réserver aux pilotes aguerris');
    return { titre: titre, texte: suite.join(' '), lignes: suite, avis: avis, source: t.reelle && t.reelle.source || '' };
  }

  /* ================================================================== 7. la météo réelle de Nice */
  /*
   * Une seule requête, à un service météo ouvert et gratuit, sans compte ni clé. Elle ne contient que les coordonnées FIXES de
   * l’aéroport de Nice : ni la position du joueur, ni aucune information sur lui. La réponse est gardée 30 minutes. Hors ligne, on
   * reprend la dernière météo connue ; à défaut, un temps de saison. La Promise n’est jamais rejetée.
   * À afficher à côté : GG.sim.meteo.SOURCE.texte (licence CC BY 4.0).
   */
  var SOURCE = { texte: 'Météo' + ESP + ': Open-Meteo.com (CC BY 4.0)', url: 'https://open-meteo.com/' };
  var ADRESSE = 'https://api.open-meteo.com/v1/forecast?latitude=43.66&longitude=7.21' +
    '&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
    '&hourly=visibility,cloud_cover_low,cloud_cover_mid,cloud_cover_high,freezing_level_height&forecast_hours=1&wind_speed_unit=ms&timezone=Europe%2FParis';
  var CLE = 'gggames-meteo-nice', GARDE = 30 * 60000, enCours = null;

  function entre(o, cle, a, b) { var v = o ? o[cle] : undefined; if (Array.isArray(v)) v = v[0]; return fini(v) && v >= a && v <= b ? v : null; }

  /* réponse du service → options pour creer() ; null si elle n’a pas la forme attendue */
  function interpreter(j, maintenant) {
    if (!j || typeof j !== 'object' || j.error || !j.current || typeof j.current !== 'object') return null;
    var c = j.current, h = j.hourly && typeof j.hourly === 'object' ? j.hourly : {};
    var T = entre(c, 'temperature_2m', -30, 50), de = entre(c, 'wind_direction_10m', 0, 360), f = entre(c, 'wind_speed_10m', 0, 70);
    if (T === null || de === null || f === null) return null;
    var raf = entre(c, 'wind_gusts_10m', 0, 100), hu = entre(c, 'relative_humidity_2m', 0, 100), code = entre(c, 'weather_code', 0, 99), tot = entre(c, 'cloud_cover', 0, 100), pl = entre(c, 'precipitation', 0, 200);
    var bas = entre(h, 'cloud_cover_low', 0, 100), moy = entre(h, 'cloud_cover_mid', 0, 100), hau = entre(h, 'cloud_cover_high', 0, 100), vis = entre(h, 'visibility', 0, 200000), iso = entre(h, 'freezing_level_height', -500, 8000);
    if (hu === null) hu = 60; if (code === null) code = 0; if (tot === null) tot = code > 2 ? 90 : code * 30; if (pl === null) pl = 0;
    if (bas === null) bas = tot * 0.7; if (moy === null) moy = tot * 0.5; if (hau === null) hau = 0;
    var iv = entre(c, 'interval', 60, 7200) || 900, mmh = pl * 3600 / iv, brouillard = code === 45 || code === 48, orage = code >= 95 ? (code >= 96 ? 1 : 0.7) : 0;
    /* base des cumulus : 125 m par degré d’écart entre la température et le point de rosée (formule de Magnus) */
    var ga = Math.log(max(hu, 5) / 100) + 17.62 * T / (243.12 + T), rosee = 243.12 * ga / (17.62 - ga);
    var o = {
      type: 'reelle', nuages: borne(max(0.92 * bas, 0.62 * moy, 0.34 * hau, bas + moy > 20 ? 0.55 * tot : 0) / 100, 0.03, 1), base: borne(rond(125 * (T - rosee), 50), 250, 2600), visibilite: vis === null ? 25000 : borne(vis, 700, 60000),
      vent: { de: Math.round(de) % 360, force: borne(f, 0, 21), rafales: 0 }, pluie: 0, houle: 0, temperature: Math.round(T * 10) / 10, humidite: hu / 100, orage: orage, code: code
    };
    if (bas < 25 && moy > 40) o.base = 2600;
    o.vent.rafales = raf === null ? 0 : borne(raf - f, 0, 12); if (o.vent.rafales < 2.5) o.vent.rafales = 0;
    o.vent.force = Math.round(o.vent.force * 10) / 10; o.vent.rafales = Math.round(o.vent.rafales * 10) / 10;
    if (iso !== null) o.iso0 = T <= 0 ? 0 : max(iso, 100);
    if (code >= 51) { o.pluie = max(mmh > 0 ? 1 - exp(-mmh / 5) : 0, code === 65 || code === 82 || code === 67 ? 0.7 : code === 63 || code === 81 ? 0.4 : code >= 95 ? 0.3 : 0.16); o.nuages = max(o.nuages, 0.8); }
    else if (mmh > 0.2) { o.pluie = 1 - exp(-mmh / 5); o.nuages = max(o.nuages, 0.8); }
    o.pluie = Math.round(borne(o.pluie, 0, 0.9) * 100) / 100; o.nuages = Math.round(o.nuages * 100) / 100;
    if (o.pluie > 0.12) o.visibilite = min(o.visibilite, mel(15000, 3500, o.pluie));
    if (brouillard) { o.nuages = 1; o.base = 90; o.visibilite = borne(vis === null ? 1100 : vis, 700, 1500); o.vent.force = min(o.vent.force, 4); o.vent.rafales = 0; }
    if (orage) { o.cellules = orage === 1 ? 4 : 3; o.front = {}; o.pluie = min(o.pluie, 0.25); o.nuages = borne(o.nuages, 0.75, 0.85); o.base = borne(o.base, 700, 1300); }
    o.houle = Math.round(borne(0.08 + 0.045 * o.vent.force, 0.1, 0.9) * 100) / 100;
    o.fond = deduire(o); if (o.fond === 'orage' && !orage) o.fond = 'pluie';
    var hr = /T(\d\d):(\d\d)/.exec(typeof c.time === 'string' ? c.time : '');
    o.heure = hr ? borne(+hr[1] + hr[2] / 60, 0, 23.99) : null; o.releve = hr ? +hr[1] + ESP + 'h' + ESP + hr[2] : '';
    o.date = maintenant; o.nom = orage ? 'Orage' : brouillard ? 'Brouillard' : TYPES[o.fond].nom; o.ic = TYPES[o.fond].ic; o.source = SOURCE.texte; o.url = SOURCE.url;
    return o;
  }
  /* temps de saison à Nice, quand on n’a rien d’autre */
  function saison(ms) {
    var m = new Date(ms).getMonth(), ete = 0.5 - 0.5 * cos((m - 0.5) / 12 * 2 * PI);
    return { type: 'reelle', fond: 'beau', nom: 'Temps de saison', ic: TYPES.beau.ic, nuages: mel(0.35, 0.15, ete), base: mel(1200, 1900, ete), visibilite: mel(30000, 24000, ete), vent: { de: ete > 0.5 ? 170 : 330, force: 3, rafales: 0 }, pluie: 0, houle: 0.2, temperature: Math.round(mel(9, 26, ete)), humidite: 0.65, orage: 0, date: ms, heure: null, releve: '', source: '', url: '', etat: 'defaut' };
  }
  function relire(st, ms) {
    try {
      var g = JSON.parse(st.getItem(CLE) || 'null'), o = g && g.v === 1 ? g.o : null;
      if (!o || !fini(g.t) || g.t > ms + 60000 || !o.vent || !fini(o.vent.de) || !fini(o.vent.force) || !fini(o.nuages) || !fini(o.base) || !fini(o.visibilite) || !fini(o.temperature) || !TYPES[o.fond]) return null;
      o.date = g.t; return o;
    } catch (e) { return null; }
  }
  /*
   * q (facultatif) : { forcer, delai (ms, 4 000), fetch, stockage, maintenant } — les trois derniers pour les tests.
   * Résultat : options de creer(), plus etat 'direct' | 'cache' | 'ancienne' | 'defaut', date (ms), heure (locale, 0..24), releve ('18 h 45'),
   * source et url à afficher (vides pour 'defaut').
   */
  function reelle(q) {
    q = q || {};
    var ms = q.maintenant ? q.maintenant() : Date.now(), st = q.stockage, va = q.fetch || (root.fetch ? function (u, p) { return root.fetch(u, p); } : null), garde;
    if (!st) { try { st = root.localStorage; } catch (e) { st = null; } }
    garde = st ? relire(st, ms) : null;
    if (garde && !q.forcer && ms - garde.date < GARDE) { garde.etat = 'cache'; return Promise.resolve(garde); }
    function repli() { if (garde) { garde.etat = 'ancienne'; return garde; } return saison(ms); }
    if (!va || (!q.fetch && root.navigator && root.navigator.onLine === false)) return Promise.resolve(repli());
    if (enCours && !q.fetch) return enCours;
    var fini_ = false, p = new Promise(function (ok) {
      var arret = null, minuteur = null;
      function rendre(o) { if (fini_) return; fini_ = true; clearTimeout(minuteur); if (enCours === p) enCours = null; ok(o); }
      minuteur = setTimeout(function () { rendre(repli()); if (arret) { try { arret.abort(); } catch (e) { /* rien */ } } }, nb(q.delai, 4000));
      try {
        if (typeof AbortController !== 'undefined') arret = new AbortController();
        var pr = { method: 'GET', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' };
        if (arret) pr.signal = arret.signal;
        va(ADRESSE, pr).then(function (r) { if (!r || !r.ok) throw new Error('météo indisponible'); return r.json(); }).then(function (j) {
          var o = interpreter(j, ms);
          if (!o) throw new Error('réponse inattendue');
          o.etat = 'direct';
          try { if (st) st.setItem(CLE, JSON.stringify({ v: 1, t: ms, o: o })); } catch (e) { /* mémoire pleine ou fermée : tant pis */ }
          rendre(o);
        })['catch'](function () { rendre(repli()); });
      } catch (e) { rendre(repli()); }
    });
    if (!q.fetch && !fini_) enCours = p;
    return p;
  }

  GG.sim.meteo = {
    creer: creer, reelle: reelle, TYPES: TYPES, SOURCE: SOURCE, deduire: deduire,
    _interpreter: interpreter, _adresse: ADRESSE, _cle: CLE, _profil: function (g, h) { profil(g, h); return [GP[0], GP[1]]; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.meteo;
})(typeof self !== 'undefined' ? self : globalThis);
