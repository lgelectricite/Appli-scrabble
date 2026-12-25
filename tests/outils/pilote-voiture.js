/*
 * Corniche : un conducteur d’essai, et des routes de synthèse pour l’essayer. Il ne voit que ce que voit un joueur (la route devant lui,
 * sa vitesse, sa place dans la voie), avec un retard, et n’agit que par les commandes du joueur : une main qui incline le téléphone, deux pouces.
 * Il sert à régler la conduite (tests/test_voiture_conduite.js) et à prouver que chaque mission se finit (tests/test_voiture_missions.js).
 *
 *   var PV = require('./outils/pilote-voiture.js');            (dans une page : window.PiloteVoiture)
 *   var p = PV.creer({ conduite: GG.sim.conduite, parcours: P, profil: 'enfant'|'debutant'|'moyen'|'bon', graine,
 *                      reglages: ceux que l’on donne à GG.sim.conduite.aider (niveau, autoGaz, limite…),
 *                      inclinaison: GG.sim.inclinaison (facultatif : la vraie chaîne du capteur ; sinon la même courbe, sans filtre),
 *                      allure: part de l’adhérence qu’il accepte en virage (facultatif), vitesse: m/s ou fonction (q) (plafond facultatif),
 *                      respect: true = jamais plus que la limite, arret: abscisse où s’arrêter (facultatif), decale: m, à droite du milieu de la voie })
 *   joueur = p.maj(v, dt, devant)            une fois par image, avant aider() ; devant = {distance, vitesse, genre} | null
 *   p.q, p.d (abscisse, écart à l’axe)       p.effort() → {angle, vitesse} : degrés de téléphone en moyenne, degrés par seconde
 *   parcours : celui de GG.sim.route (lire, proche, conseil, voie, limite, long), ou une simple fonction axe(q, s) → s {x, z, courbure…}
 *              accompagnée de « long » : PV.parcours(axe, long, options) en fait un parcours complet.
 *
 *   var R = PV.route(morceaux, options) → { parcours, milieu: {sol, contacts, mouille, t}, long, axe }
 *        morceaux : [{l: 200} ligne droite, {r: 60, a: 90} virage à droite de 60 m sur 90° (r < 0 : à gauche)…], chacun avec p: pente facultative
 *        options  : {demi: 2.75, bord: 0.6, murs: true, adherence, devers: true, limite (km/h), type, x, y, z, cap, mouille, adoucir (m)}
 *   PV.rouler({conduite, id | v, route | parcours + milieu, pilote, reglages, duree, dt, vitesse, chaque}) → bilan
 */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180, DEG = 180 / Math.PI, G = 9.81;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function hasard(graine) {
    var a = graine >>> 0, f;
    f = function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    f.g = function () { var s = 0, i; for (i = 0; i < 6; i++) s += f(); return (s - 3) * Math.SQRT2; };          /* à peu près gaussien, variance 1 */
    return f;
  }

  /* ================================================================== des routes de synthèse */

  function route(morceaux, o) {
    o = o || {};
    var pas = 0.5, K = [], Pe = [], i, n, a = nb(o.cap, 0) * RAD, x = nb(o.x, 0), y = nb(o.y, 100), z = nb(o.z, 0), pe = 0;
    morceaux.forEach(function (m) {
      var l = m.r ? Math.abs(m.r) * m.a * RAD : m.l, k = m.r ? 1 / m.r : 0;
      if (m.p !== undefined) pe = m.p;
      n = Math.max(1, Math.round(l / pas));
      for (i = 0; i < n; i++) { K.push(k); Pe.push(pe); }
    });
    function moyenne(A, r) {                                                  /* glissante, deux fois : courbure et pente arrivent en douceur */
      var tour, c, b, j, g, d;
      for (tour = 0; tour < 2; tour++) {
        c = [0]; b = [];
        for (j = 0; j < A.length; j++) c.push(c[j] + A[j]);
        for (j = 0; j < A.length; j++) { g = Math.max(0, j - r); d = Math.min(A.length - 1, j + r); b.push((c[d + 1] - c[g]) / (d - g + 1)); }
        A = b;
      }
      return A;
    }
    K = moyenne(K, Math.round(nb(o.adoucir, 5) / pas)); Pe = moyenne(Pe, Math.round(12 / pas));
    n = K.length + 1;
    var X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n), C = new Float64Array(n), DV = new Float64Array(n);
    for (i = 0; i < n; i++) {
      var k0 = K[Math.min(i, n - 2)];
      X[i] = x; Y[i] = y; Z[i] = z; C[i] = a;
      DV[i] = o.devers === false ? 0 : -borne(k0 * 1.0, -0.05, 0.05);                       /* relevé vers l’extérieur : d·devers */
      if (i === n - 1) break;
      a += k0 * pas / 2; x += Math.sin(a) * pas; z -= Math.cos(a) * pas; a += k0 * pas / 2; y += Pe[i] * pas;
    }
    var long = (n - 1) * pas, demi = nb(o.demi, 2.75), bord = nb(o.bord, 0.6), adh = nb(o.adherence, 1), type = o.type || 'chaussee', S0 = {}, vus = { i: 0 };

    /* projection sur l’axe : on repart du dernier point trouvé */
    function cale(px, pz, k) {
      var j = k && k.i >= 0 ? k.i : -1, d, m, b, f, tour;
      if (j >= 0) {
        for (tour = 0; tour < 400; tour++) {
          d = (px - X[j]) * Math.sin(C[j]) - (pz - Z[j]) * Math.cos(C[j]);
          if (d > pas && j < n - 2) j += Math.max(1, Math.min(20, d / pas / 2 | 0)); else if (d < 0 && j > 0) j -= Math.max(1, Math.min(20, -d / pas / 2 | 0)); else break;
          j = borne(j, 0, n - 2);
        }
        if ((px - X[j]) * (px - X[j]) + (pz - Z[j]) * (pz - Z[j]) > 900) j = -1;
      }
      if (j < 0) { m = 1e18; for (b = 0; b < n - 1; b += 4) { d = (px - X[b]) * (px - X[b]) + (pz - Z[b]) * (pz - Z[b]); if (d < m) { m = d; j = b; } } }
      f = ((px - X[j]) * Math.sin(C[j]) - (pz - Z[j]) * Math.cos(C[j])) / pas;
      if (k) k.i = j;
      cale.f = f; cale.d = (px - X[j]) * Math.cos(C[j] + (C[Math.min(n - 1, j + 1)] - C[j]) * borne(f, 0, 1)) + (pz - Z[j]) * Math.sin(C[j] + (C[Math.min(n - 1, j + 1)] - C[j]) * borne(f, 0, 1));
      return j;
    }
    function lire(q, s) {
      s = s || S0; q = borne(q, 0, long);
      var j = Math.min(n - 2, Math.floor(q / pas)), f = q / pas - j, c = C[j] + (C[j + 1] - C[j]) * f;
      s.x = X[j] + (X[j + 1] - X[j]) * f; s.y = Y[j] + (Y[j + 1] - Y[j]) * f; s.z = Z[j] + (Z[j + 1] - Z[j]) * f;
      s.tx = Math.sin(c); s.tz = -Math.cos(c); s.ty = 0; s.cap = ((c * DEG) % 360 + 360) % 360; s.pente = (Y[j + 1] - Y[j]) / pas; s.courbure = K[j]; s.devers = DV[j] + (DV[j + 1] - DV[j]) * f;
      s.lg = s.ld = demi; s.ag = s.ad = bord; s.bg = s.bd = o.murs === false ? 1 : 3; s.t = 0; s.u = q; s.q = q; s.d = 0;
      return s;
    }
    function proche(px, pz, py, s, k) {
      var j = cale(px, pz, k), d = cale.d, q = borne((j + cale.f) * pas, 0, long);
      s = lire(q, s); s.d = d; s.q = q; s.dist = Math.abs(d);
      return s;
    }
    function sol(px, pz, py, s, k) {
      var j = cale(px, pz, k), d = cale.d, f = borne(cale.f, 0, 1), dv = DV[j] + (DV[j + 1] - DV[j]) * f, e = Math.abs(d), sc = Math.sin(C[j]), cc = Math.cos(C[j]), p = (Y[j + 1] - Y[j]) / pas, l;
      s.y = Y[j] + (Y[j + 1] - Y[j]) * f + d * dv;
      if (e > demi) s.y -= 0.03 * (e - demi);
      var gx = p * sc + dv * cc, gz = -p * cc + dv * sc;                                     /* pente le long de l’axe, dévers en travers */
      l = 1 / Math.sqrt(1 + gx * gx + gz * gz);
      s.nx = -gx * l; s.ny = l; s.nz = -gz * l;
      if (e < demi) { s.type = type; s.adherence = adh; s.roulement = 0.012; s.grain = nb(o.grain, 0.004); } else if (e < demi + bord + 0.8) { s.type = 'accotement'; s.adherence = 0.62; s.roulement = 0.045; s.grain = 0.02; } else { s.type = 'herbe'; s.adherence = 0.45; s.roulement = 0.08; s.grain = 0.02; }
      s.t = 0; s.u = (j + f) * pas; s.d = d; s.noeud = -1; s.tunnel = false; s.pont = false;
      return s;
    }
    function contacts(px, pz, py, rayon, liste) {
      if (o.murs === false) return 0;
      var j = cale(px, pz, vus), m = 0, i2, cote, w = demi + bord, g = Math.ceil((rayon + 2) / pas), a0 = Math.max(0, Math.floor((j - g) / 4) * 4), a1 = Math.min(n - 5, j + g), e, u, ax, az, bx, bz, qx, qz, l2, h;
      for (i2 = a0; i2 <= a1; i2 += 4) for (cote = -1; cote <= 1; cote += 2) {
        e = i2 + 4; ax = X[i2] + Math.cos(C[i2]) * w * cote; az = Z[i2] + Math.sin(C[i2]) * w * cote; bx = X[e] + Math.cos(C[e]) * w * cote; bz = Z[e] + Math.sin(C[e]) * w * cote;
        if (K[i2] * cote * w > 0.98) continue;
        qx = bx - ax; qz = bz - az; l2 = qx * qx + qz * qz; if (l2 < 0.0004) continue;
        h = borne(((px - ax) * qx + (pz - az) * qz) / l2, 0, 1); u = ax + qx * h - px; h = az + qz * h - pz;
        if (u * u + h * h > rayon * rayon) continue;
        l2 = liste[m] || (liste[m] = {}); m++;
        l2.ax = ax; l2.az = az; l2.bx = bx; l2.bz = bz; l2.bas = Y[i2] - 1; l2.haut = Y[i2] + 3; l2.nx = -Math.cos(C[i2]) * cote; l2.nz = -Math.sin(C[i2]) * cote; l2.type = 'muret'; l2.mou = nb(o.mou, 0);
      }
      return m;
    }
    var P = {
      long: long, lire: lire, proche: proche, boucle: false,
      limite: function () { return nb(o.limite, 90) / 3.6; },
      voie: function () { V.d = o.sensUnique ? 0 : demi / 2; V.largeur = o.sensUnique ? 2 * demi : demi; return V; },
      conseil: function (q, adherence, confort, frein) { return conseil(K, pas, n - 1, q, adherence, confort, frein); },
      annonce: function (q) { return { distance: Math.max(0, long - q), genre: 'arrivee', sortie: 0, rue: '' }; }
    }, V = { d: 0, largeur: 0 };
    return { parcours: P, long: long, axe: lire, milieu: { sol: sol, contacts: contacts, mouille: nb(o.mouille, 0), t: 0 } };
  }
  /* la même règle que GG.sim.route : assez lent pour le pire des 200 m qui viennent, en freinant à 3,5 m/s² (ou à « frein ») */
  function conseil(K, pas, n, q, adherence, confort, frein) {
    var j = Math.max(0, Math.floor(q / pas)), fin = Math.min(n, j + Math.round(200 / pas)), a2 = G * nb(adherence, 1) * nb(confort, 0.4), m = 8100, i, c, w;
    for (i = j; i < fin; i++) { c = Math.abs(K[i]); if (c < 0.0008) continue; w = a2 / c + 2 * nb(frein, 3.5) * (i - j) * pas; if (w < m) m = w; }
    return Math.sqrt(m);
  }
  /* un parcours complet à partir d’une simple fonction axe(q, s) → {x, z[, y, tx, tz, courbure]} */
  function parcours(axe, long, o) {
    o = o || {};
    var pas = 1, n = Math.floor(long / pas), K = new Float64Array(n + 1), a = {}, b = {}, i, S1 = {}, c0, c1, demi = nb(o.demi, 2.75);
    function cap(q) { axe(Math.max(0, q - 0.5), a); axe(Math.min(long, q + 0.5), b); return Math.atan2(b.x - a.x, a.z - b.z); }
    c0 = cap(0);
    for (i = 0; i <= n; i++) { c1 = cap(Math.min(long, i + 1)); K[i] = Math.atan2(Math.sin(c1 - c0), Math.cos(c1 - c0)) / pas; c0 = c1; }
    function lire(q, s) { s = s || S1; q = borne(q, 0, long); var c = cap(q); axe(q, s); s.tx = Math.sin(c); s.tz = -Math.cos(c); s.cap = c * DEG; s.courbure = K[Math.min(n, Math.floor(q))]; s.lg = nb(s.lg, demi); s.ld = nb(s.ld, demi); s.q = q; s.d = 0; return s; }
    function proche(x, z, y, s, k) {
      var q = k && k.q >= 0 ? k.q : -1, t, m, d, e;
      s = s || S1;
      if (q < 0) { m = 1e18; for (t = 0; t <= long; t += 2) { axe(t, a); d = (a.x - x) * (a.x - x) + (a.z - z) * (a.z - z); if (d < m) { m = d; q = t; } } }
      for (t = 0; t < 12; t++) { lire(q, s); e = (x - s.x) * s.tx + (z - s.z) * s.tz; q = borne(q + e, 0, long); if (Math.abs(e) < 0.01) break; }
      lire(q, s); s.d = -(x - s.x) * s.tz + (z - s.z) * s.tx; s.dist = Math.abs(s.d); if (k) k.q = q;
      return s;
    }
    return { long: long, lire: lire, proche: proche, boucle: !!o.boucle, limite: function () { return nb(o.limite, 90) / 3.6; }, conseil: function (q, ad, co, fr) { return conseil(K, pas, n, q, ad, co, fr); } };
  }

  /* ================================================================== le conducteur */

  /*
   * retard    s entre ce qui se passe et ce qu’il voit et comprend        decide    s entre deux décisions
   * erreur    il connaît sa commande à tant près (gain, toujours le même)   main      Hz, vivacité de la main
   * tremble   degrés à 9 Hz ; hesite : degrés, errance lente ; fatigue : degrés, dérive très lente du neutre
   * oeil      s, de combien il devance le virage ; suit : rad/s, vivacité à se recentrer dans la voie ; limite : part de la course qu’il ose ; allure : part de l’adhérence acceptée en virage ; contre : vivacité à contre-braquer ; appui : au plus, part de l’adhérence demandée au volant
   * pieds     'fond' : pouce à fond, jamais le frein ; 'prudent' : lève et freine avant les virages ; 'juste' : dose
   */
  var PROFILS = {
    enfant: { retard: 0.32, decide: 0.10, erreur: 0.28, main: 1.1, tremble: 0.25, hesite: 1.6, fatigue: 2.0, oeil: 0.62, suit: 0.80, limite: 0.85, allure: 0.45, contre: 0, appui: 1.2, pieds: 'fond' },
    debutant: { retard: 0.27, decide: 0.07, erreur: 0.20, main: 1.4, tremble: 0.12, hesite: 0.9, fatigue: 1.2, oeil: 0.58, suit: 0.95, limite: 0.80, allure: 0.48, contre: 0.1, appui: 1.0, pieds: 'prudent' },
    moyen: { retard: 0.21, decide: 0.05, erreur: 0.12, main: 1.8, tremble: 0.09, hesite: 0.5, fatigue: 0.8, oeil: 0.46, suit: 1.15, limite: 0.95, allure: 0.62, contre: 0.25, appui: 0.95, pieds: 'juste' },
    bon: { retard: 0.17, decide: 0.033, erreur: 0.06, main: 2.4, tremble: 0.07, hesite: 0.25, fatigue: 0.4, oeil: 0.36, suit: 1.45, limite: 1, allure: 0.74, contre: 0.40, appui: 0.93, pieds: 'juste' }
  };
  var COURSES = { assiste: [38, 0.45], normal: [38, 0.45], realiste: [45, 0.40] };                     /* GG.sim.inclinaison, type voiture : course en degrés, douceur */

  /* la courbe du volant incliné, et son inverse */
  function ordreDe(deg, c) {
    var x = Math.abs(deg) / c[0], z = 1.5 / c[0], a, y;
    if (x <= z) return 0;
    a = Math.min(1, (x < 2 * z ? (x - z) * (x - z) / (2 * z) : x - 1.5 * z) / (1 - 1.5 * z)); y = a * (1 - c[1] + c[1] * a * a);
    return deg < 0 ? -y : y;
  }
  function degresDe(o, c) { var a = 0, b = c[0], i, m, v = Math.min(1, Math.abs(o)); for (i = 0; i < 24; i++) { m = (a + b) / 2; if (ordreDe(m, c) < v) a = m; else b = m; } return o < 0 ? -b : b; }

  /* téléphone tenu à 45°, tourné de « roulis » degrés comme un volant → beta et gamma du capteur, image en paysage (90°) */
  function capteur(roulis, s) {
    var t = 45 * RAD, r = roulis * RAD, h = Math.cos(t), p = Math.sin(t), ax = 0.5 * t, ky = -Math.sin(t - ax), kz = Math.cos(t - ax);
    /* haut du monde : (0, h, p) tourné de r autour de l’axe k = (0, ky, kz) du volant */
    var d = (ky * h + kz * p) * (1 - Math.cos(r)), c = Math.cos(r), q = Math.sin(r);
    var X = (ky * p - kz * h) * q, Y = h * c + ky * d, Z = p * c + kz * d, b, g;
    var x = Y, y = borne(-X, -1, 1);                                                       /* repère image → repère du téléphone, image tournée de 90° */
    b = Math.asin(y);
    if (Z > 0) g = Math.atan2(-x, Z); else { b = -b; b += b >= 0 ? -Math.PI : Math.PI; g = Math.atan2(x, -Z); }
    s.beta = b * DEG; s.gamma = g * DEG;
    return s;
  }

  function creer(o) {
    var C = o.conduite, P = o.parcours, F = PROFILS[o.profil] || PROFILS.moyen, r = o.reglages || {}, niveau = r.niveau || 'assiste', H = hasard((nb(o.graine, 1) * 7919 + 13) >>> 0);
    var c = COURSES[niveau] || COURSES.assiste, n = null, gain = 1 + F.erreur * borne(H.g(), -1.4, 1.4), wn = 2 * Math.PI * F.main, ph = H() * 6, E = { beta: 0, gamma: 0 }, L = { roulis: 0, tangage: 0, direction: 0, brut: null };
    var m = { t: 0, vise: 0, a: 0, va: 0, hes: 0, fat: 0, tD: 0, tM: 0, gaz: 0, freins: 0, vg: 0, vf: 0, attente: [], a2: 0, vit: 0, nb: 0, trim: 0, bloque: 0, recule: 0, juge: 0, tempo: 1 + 0.25 * F.erreur / 0.2 * borne(H.g(), -1.5, 1.5) }, vus = [], S = {}, k = {}, W = {}, allure = nb(o.allure, F.allure);
    var j = { direction: 0, gaz: 0, freins: 0, freinMain: 0, monter: false, descendre: false, arriere: false, embrayage: 0 }, p;
    if (o.inclinaison) { n = o.inclinaison.creer({ type: 'voiture', reglages: { avion: 'voiture', assistance: niveau === 'realiste' ? 'realiste' : 'assiste' } }); }

    function decide(v, devant) {
      /* ce qu’il voit date un peu ; sa tête prolonge le mouvement, à moitié */
      var a = vus[0], dt = m.t - a.t, cap = a.cap + a.lacet * dt * 0.5, x = a.x + a.vx * dt * 0.7, z = a.z + a.vz * dt * 0.7, V = Math.max(1.5, a.vitesse), s, w, d, f, l, q, u, cb, del, i;
      s = P.proche(x, z, a.y, S, k); q = nb(s.q, 0); p.q = q; p.d = nb(s.d, 0);
      u = P.voie ? P.voie(q, 0) : null; f = u ? nb(u.biais, 0) : 0; w = u ? nb(u.d, 0) : s.lg + s.ld < 4.6 ? (s.ld - s.lg) / 2 : s.ld / 2; var biais = Math.atan(f), kv;
      w += nb(o.decale, 0);
      f = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1;
      d = borne(p.d - w, -1.5, 1.5);
      l = Math.asin(borne((Math.sin((cap + a.derive) * RAD) * -s.tz - Math.cos((cap + a.derive) * RAD) * s.tx) / f, -1, 1));            /* son travers par rapport à la route */
      if (Math.sin(cap * RAD) * s.tx - Math.cos(cap * RAD) * s.tz < 0) l = l < 0 ? -1.5 : 1.5;                                         /* à l’envers : il fait demi-tour */
      l -= biais;
      /* deux regards : la courbure de la route un peu plus loin (il anticipe son propre retard, plus ou moins bien), et sa place dans la voie */
      u = borne(q + V * F.oeil * m.tempo * (0.55 + 0.45 * lisse(6, 14, V)) + 0.6, 0, P.long);                                     /* au pas, au coin d’une rue, il attend d’y être */
      s = P.lire(u, S);
      kv = P.voie ? P.voie(u, 0).courbure : undefined;                                                                                 /* la courbe de sa voie, quand la route la donne */
      m.juge += (H.g() * F.erreur - m.juge) * 0.35 * Math.sqrt(F.decide);
      cb = nb(s.courbure, 0); cb = nb(kv, cb / Math.max(0.35, 1 - cb * w)) * (1 + borne(m.juge, -0.5, 0.5));
      i = Math.max(4, V);
      cb -= (F.suit * F.suit * d + 1.7 * F.suit * i * Math.sin(l)) / (i * i);
      /* il sait ce que la voiture accepte : jamais beaucoup plus d’appui qu’il n’en prend d’habitude */
      f = Math.min(0.22, G * nb(v._s ? v._s.adh : 0, 0.9) * F.appui / (i * i));
      cb = borne(cb, -f, f);
      /* de la courbure voulue au volant : il a appris que « à fond » tourne de tant, à son erreur près, et insiste si ça ne suffit pas */
      f = C.preparer(v.id); del = Math.atan(f.L * cb) + cb * V * V / G * 0.010;
      m.trim = borne(m.trim + (cb * V - a.lacet * RAD) * 0.10 * F.decide, -0.04, 0.04) * (Math.abs(cb) < 0.002 ? 0.9 : 1 - F.decide / 3);          /* en trois secondes il a oublié */
      i = borne((del + m.trim) / C.braquageMax(v, niveau), -1, 1);
      /* contre-braquage : quand l’arrière part, il ramène le volant vers là où va la voiture */
      if (Math.abs(a.derive) > 5) i = borne(i + (a.derive - (a.derive > 0 ? 5 : -5)) * RAD * F.contre / Math.max(0.10, C.braquageMax(v, niveau)), -1, 1);
      m.vise = borne(degresDe(i, c) * gain, -F.limite * c[0], F.limite * c[0]);

      /* les pouces */
      var but = P.conseil ? P.conseil(Math.min(P.long, q + V * F.retard * m.tempo), nb(v._s ? v._s.adh : 0, 0.9), allure) : 14, e, lim = o.vitesse === undefined ? 1e3 : typeof o.vitesse === 'function' ? o.vitesse(q) : o.vitesse, g = 0, b = 0;
      if (o.respect && P.limite) lim = Math.min(lim, P.limite(q) - 0.4);
      if (o.arret !== undefined) lim = Math.min(lim, Math.sqrt(2 * 2.0 * Math.max(0, o.arret - q - 0.3 * V)));
      if (devant && devant.distance < 200 && F.pieds !== 'fond') { e = devant.distance - 4 - 0.8 * V; lim = Math.min(lim, e > 0 ? Math.sqrt(devant.vitesse * devant.vitesse + 2 * 2.5 * e) : devant.vitesse * 0.7); }
      but = Math.min(but, lim);
      e = but - V;
      if (F.pieds === 'fond') { g = lim > V ? 1 : 0; b = V > lim + 1 ? 0.5 : 0; }
      else if (F.pieds === 'prudent') { g = e > 1.2 ? 0.8 : e > 0.2 ? 0.3 : 0; b = e < -1.2 ? borne(-e * 0.11, 0.15, 0.7) : 0; }
      else { g = borne(0.18 + e * 0.35, 0, 1); if (e < 0) g = borne(0.18 + e * 0.5, 0, 1); b = e < -0.3 ? borne(0.12 - e * 0.20, 0.05, niveau === 'assiste' ? 1 : C.VOITURES[v.id].abs ? 0.8 : 0.52) * Math.sqrt(Math.max(0.05, 1 - Math.pow(a.alat / 0.9, 2))) : 0; if (Math.abs(a.derive) > 7) { g *= 0.4; b *= 0.4; } if (a.patine > 0.5) g *= 0.6; }
      if (o.arret !== undefined && q > o.arret - 0.6 && V < 2) { g = 0; b = 0.6; }
      /* coincé contre un mur, ou à l’envers : il recule en braquant de l’autre côté, puis repart */
      if (Math.abs(v.vitesse) < 0.6 && lim > 1 && m.recule <= 0) { m.bloque += j.gaz > 0.3 ? F.decide : 0; if (m.bloque > 2.4) { m.recule = 1.8 + H(); m.bloque = 0; } } else if (m.recule <= 0) m.bloque = 0;
      if (m.recule > 0) { m.recule -= F.decide; g = 0.7; b = 0; m.vise = -m.vise; if (m.recule <= 0) g = 0; }
      j.arriere = m.recule > 0;
      m.vg = g; m.vf = b;
    }

    p = {
      q: 0, d: 0, joueur: j, profil: F,
      maj: function (v, dt, devant) {
        var i, h = dt / 4, tr, d;
        vus.push({ t: m.t, x: v.x, y: v.y, z: v.z, vx: v.v.x, vz: v.v.z, cap: v.cap, lacet: -v.w.y * DEG, vitesse: v.vitesse, derive: v.derive, alat: v.alat, patine: Math.max(v.roues[2].glisse, v.roues[3].glisse, v.roues[0].glisse) });
        while (vus.length > 1 && vus[1].t <= m.t - F.retard) vus.shift();
        m.tD -= dt;
        if (m.tD <= 0) { m.tD += F.decide; if (m.tD < 0) m.tD = 0; decide(v, devant || null); }
        for (i = 0; i < 4; i++) {
          m.t += h;
          m.va += (wn * wn * (m.vise - m.a) - 1.6 * wn * m.va) * h; m.a += m.va * h;
          d = Math.sqrt(2 * h);
          m.hes += -m.hes * h / 0.8 + F.hesite * d / Math.sqrt(0.8) * H.g() * 0.7; m.fat += -m.fat * h / 15 + F.fatigue * d / Math.sqrt(15) * H.g() * 0.7;
          m.a2 += m.a * m.a; m.vit += Math.abs(m.va); m.nb++;
          tr = m.a + m.hes + m.fat + F.tremble * Math.sin(56 * m.t + ph);
          if (n && m.t >= m.tM) { m.tM = m.t + 1 / 60 * (0.9 + 0.2 * H()); capteur(m.t < 0.5 ? 0 : tr, E); m.attente.push(m.t + 0.015, E.beta, E.gamma); }
        }
        if (n) {
          while (m.attente.length && m.attente[0] <= m.t) { n.mesure(m.attente[1], m.attente[2], 90, m.attente[0]); m.attente.splice(0, 3); }
          n.lire(m.t, L); j.direction = L.direction;
        } else j.direction = ordreDe(tr, c);
        /* les pouces : une course de 0,15 à 0,25 s */
        d = 1 - Math.exp(-dt / (F.pieds === 'juste' ? 0.07 : 0.12));
        m.gaz += (m.vg - m.gaz) * d; m.freins += (m.vf - m.freins) * d;
        j.gaz = m.gaz < 0.02 ? 0 : borne(m.gaz, 0, 1); j.freins = m.freins < 0.02 ? 0 : borne(m.freins, 0, 1);
        return j;
      },
      /* après un replacement : ce qu’il voyait n’a plus cours */
      oublier: function (q) { vus.length = 0; k = q >= 0 ? { vers: q } : {}; m.bloque = m.recule = m.trim = 0; j.arriere = false; },
      /* un autre chemin, la même main : le retard, l’erreur et le tremblement continuent */
      suivre: function (P2) { P = P2; k = {}; m.recule = 0; j.arriere = false; },
      effort: function () { return { angle: Math.sqrt(m.a2 / Math.max(1, m.nb)), vitesse: m.vit / Math.max(1, m.nb) }; }
    };
    return p;
  }

  /*
   * Un trajet complet. replacer: true remet la voiture sur la route comme le jeu (§ 5.6 du cahier : loin de la route 2 s, ou coincée 4 s). Rend { fini, temps, q, replaces, dont bloques (20 s sans avancer), chocs, pire (m/s), dehors (s hors chaussée), ecart (m, écart moyen au milieu de la voie), pireEcart,
   * vmoy, vmax, alatMax, deriveMax, giteMax (degrés), v, effort, evenements }. chaque(v, t, joueur, ordres) à chaque image ; rend false pour arrêter.
   */
  function rouler(o) {
    var C = o.conduite, R = o.route || { parcours: o.parcours, milieu: o.milieu, long: o.parcours.long }, P = R.parcours, m = R.milieu, r = o.reglages || {}, s = P.lire(nb(o.depart, 2), {}), dt = o.dt || 1 / 60, loinQ = -9, stagne = 0, w, v, b, p, t, j, k = {}, S = {}, d, i, or, n = 0, large, loin = 0, colle = 0;
    r.parcours = r.parcours === undefined ? P : r.parcours;
    w = P.voie ? P.voie(nb(o.depart, 2), 0).d : s.ld / 2;
    v = o.v || C.creer(o.id, { x: s.x - s.tz * w, y: s.y, z: s.z + s.tx * w, cap: s.cap, vitesse: nb(o.vitesse, 0), charge: o.charge, graine: o.graine, carburant: o.carburant });
    p = o.pilote && o.pilote.maj ? o.pilote : creer({ conduite: C, parcours: P, profil: o.pilote || 'moyen', graine: o.graine, reglages: r, inclinaison: o.inclinaison, allure: o.allure, vitesse: o.plafond, respect: o.respect, arret: o.arret, decale: o.decale });
    b = { fini: false, temps: 0, q: 0, replaces: 0, bloques: 0, chocs: 0, pire: 0, dehors: 0, ecart: 0, pireEcart: 0, vmoy: 0, vmax: 0, alatMax: 0, deriveMax: 0, giteMax: 0, esp: 0, v: v, pilote: p, evenements: {} };
    for (t = 0; t < (o.duree || 600); t += dt) {
      m.t = t;
      j = p.maj(v, dt, o.devant ? o.devant(v, t) : null);
      if (o.joueur) j = o.joueur(v, t, j) || j;
      if (o.devant) r.devant = o.devant(v, t);
      or = C.aider(v, j, m, r);
      C.pas(v, or, m, dt);
      for (i = 0; i < v.evenements.length; i++) { d = v.evenements[i]; b.evenements[d.t] = (b.evenements[d.t] || 0) + 1; if (d.t === 'choc') { b.chocs++; b.pire = Math.max(b.pire, d.force); if (o.dit) o.dit(d, v, t); } else if (d.t === 'renverse' && o.dit) o.dit(d, v, t); }
      v.evenements.length = 0;
      s = P.proche(v.x, v.z, v.y, S, k); b.q = s.q;
      w = P.voie ? P.voie(s.q, 0) : null; large = w ? w.largeur : s.ld; w = w ? w.d : s.ld / 2;
      d = Math.abs(s.d - w); b.ecart += d; b.pireEcart = Math.max(b.pireEcart, d); n++;
      if (Math.abs(s.d) > (s.d > 0 ? s.ld : s.lg) - 0.2) b.dehors += dt;
      b.vmax = Math.max(b.vmax, v.vitesse); b.alatMax = Math.max(b.alatMax, Math.abs(v.alat)); b.deriveMax = Math.max(b.deriveMax, Math.abs(v.derive)); b.giteMax = Math.max(b.giteMax, Math.abs(v.roulis)); if (v.aides.esp) b.esp += dt;
      if (o.replacer) {
        loin = s.d > s.ld + 6 || s.d < -s.lg - 6 ? loin + dt : 0; colle = Math.abs(v.vitesse) < 0.5 && t > 3 ? colle + dt : 0;
        /* il avance, recule, avance… et n’en sort pas : au bout de 20 s, on le remet un peu plus loin, et on le note */
        if (s.q > loinQ + 4) { loinQ = s.q; stagne = 0; } else stagne += dt;
        if (loin > 2 || colle > 8 || stagne > 20) {
          d = Math.max(2, s.q - 15); if (stagne > 20) { d = Math.min(P.long - 4, loinQ + 12); b.bloques++; if (o.dit) o.dit({ t: 'bloque', type: 'bloque', force: 0 }, v, t); }
          loin = colle = stagne = 0; b.replaces++; s = P.lire(d, S); w = P.voie ? P.voie(d, 0).d : s.ld / 2; C.replacer(v, { x: s.x - s.tz * w, y: s.y, z: s.z + s.tx * w, cap: s.cap, q: d, cause: 'pilote' }); k = { vers: d }; p.oublier(d);
        }
      }
      if (o.chaque && o.chaque(v, t, j, or, s) === false) break;
      if (s.q > P.long - nb(o.marge, 8)) { b.fini = true; break; }
    }
    b.temps = t; b.ecart /= Math.max(1, n); b.vmoy = v.distance / Math.max(0.1, t); b.effort = p.effort();
    return b;
  }

  var PV = { creer: creer, route: route, parcours: parcours, rouler: rouler, PROFILS: PROFILS, ordreDe: ordreDe, degresDe: degresDe, capteur: capteur, COURSES: COURSES };
  root.PiloteVoiture = PV;
  if (typeof module !== 'undefined' && module.exports) module.exports = PV;
})(typeof self !== 'undefined' ? self : globalThis);
