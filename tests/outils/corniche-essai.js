/*
 * Corniche — petit réseau d’essai, fabriqué dans le même format que data/corniche/ (docs/JEU-VOITURE.md §2.4 à §2.6).
 *
 *   var E = require('./outils/corniche-essai.js');      { reseau, index, secteurs: { 'c_r': { s, b } }, lieux utiles }
 *   var r = GG.sim.route.creer(E.reseau, E.index);
 *   for (var c in E.secteurs) r.poser(c, E.secteurs[c].s, E.secteurs[c].b);
 *
 * Itinéraire « essai » (boucle à sens unique, 2,1 km) : ligne droite de 1 km avec un carrefour en T au milieu, courbe de 60 m,
 * épingle de 9 m à 12 %, montée de 15 %, tunnel de 200 m, pont qui repasse au-dessus de la ligne droite, descente, giratoire, retour.
 * Tronçons (E.T) : droite1, droite2, montagne, liaison (T → giratoire), anneau1..3, retour (sens unique), impasse (classe C, 25 m).
 */
(function () {
  'use strict';
  var O = require('../../js/sim/outils.js');
  var X0 = 6144, Z0 = -12288, SEC = 2048, TUI = 512, SPEC = Math.PI / 180;

  /* ------------------------------------------------------------ tracés */
  /* suite de morceaux { l: longueur, k: courbure visée (1/rayon, > 0 à droite), p: pente visée, m: marques } ; courbure et pente glissent en douceur */
  function tortue(x, y, z, cap, morceaux) {
    var pas = 0.1, out = [], K = [], P = [], M = [], i, n, a = cap * SPEC;
    morceaux.forEach(function (m) { n = Math.round(m.l / pas); for (i = 0; i < n; i++) { K.push(m.k || 0); P.push(m.p || 0); M.push(m); } });
    function lisse(A, r) {                                    // moyenne glissante, deux fois
      for (var tour = 0; tour < 2; tour++) {
        var c = [0], b = [], j;
        for (j = 0; j < A.length; j++) c.push(c[j] + A[j]);
        for (j = 0; j < A.length; j++) { var g = Math.min(r, j, A.length - 1 - j); b.push((c[j + g + 1] - c[j - g]) / (2 * g + 1)); }
        A = b;
      }
      return A;
    }
    K = lisse(K, 25); P = lisse(P, 60);
    for (i = 0; i <= K.length; i++) {
      out.push({ x: x, y: y, z: z, k: K[Math.min(i, K.length - 1)], m: M[Math.min(i, M.length - 1)] });
      if (i === K.length) break;
      a += K[i] * pas / 2; x += Math.sin(a) * pas; z -= Math.cos(a) * pas; a += K[i] * pas / 2; y += P[i] * pas;
    }
    out.cap = a / SPEC;
    return out;
  }
  /* courbe douce entre deux points et deux caps */
  function liaison(a, capA, b, capB, tension) {
    var d = Math.hypot(b.x - a.x, b.z - a.z) * (tension || 0.4), n = 2000, out = [], i, u, v;
    var ax = Math.sin(capA * SPEC) * d, az = -Math.cos(capA * SPEC) * d, bx = Math.sin(capB * SPEC) * d, bz = -Math.cos(capB * SPEC) * d;
    for (i = 0; i <= n; i++) {
      u = i / n; v = 1 - u;
      out.push({ x: v * v * v * a.x + 3 * v * v * u * (a.x + ax) + 3 * v * u * u * (b.x - bx) + u * u * u * b.x,
        z: v * v * v * a.z + 3 * v * v * u * (a.z + az) + 3 * v * u * u * (b.z - bz) + u * u * u * b.z,
        y: a.y + (b.y - a.y) * (3 * u * u - 2 * u * u * u), k: 0, m: {} });
    }
    return out;
  }
  function abscisses(l) { var s = [0], i; for (i = 1; i < l.length; i++) s.push(s[i - 1] + Math.hypot(l[i].x - l[i - 1].x, l[i].z - l[i - 1].z)); return s; }
  function couper(l, a, b) { var s = abscisses(l); return l.filter(function (p, i) { return s[i] >= a - 1e-6 && s[i] <= b + 1e-6; }); }
  /* points tous les 2 m, à pas constant */
  function regulier(l) {
    var s = abscisses(l), L = s[s.length - 1], n = Math.max(3, Math.round(L / 2) + 1), out = [], i, j = 0, q, f, a, b;
    for (i = 0; i < n; i++) {
      q = L * i / (n - 1);
      while (j < l.length - 2 && s[j + 1] < q) j++;
      a = l[j]; b = l[j + 1]; f = Math.min(1, Math.max(0, (q - s[j]) / ((s[j + 1] - s[j]) || 1)));
      out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, k: a.k + (b.k - a.k) * f, m: f < 0.5 ? a.m : b.m });
    }
    out.long = L;
    return out;
  }

  var noeuds = [], troncons = [];
  function noeud(p, genre) { noeuds.push({ x: p.x, y: p.y, z: p.z, g: genre || 0, s: [], t: [] }); return noeuds.length - 1; }
  /* o : { na, nz, cl, vd, vi, vm, mq, ru, nu, tu, im, w: demi-largeur, a: accotement, bg, bd, dr } ; un point peut changer bg, bd, dr par sa marque m */
  function troncon(nom, trace, o) {
    var p = regulier(trace);
    p.forEach(function (q) {
      var m = q.m || {};
      q.dv = Math.max(-0.06, Math.min(0.06, -q.k * Math.pow(o.vm / 3.6, 2) / 9.81));
      q.lg = m.lg || o.w; q.ld = m.ld || o.w; q.ag = m.a === undefined ? o.a : m.a; q.ad = q.ag;
      q.bg = m.bg === undefined ? o.bg : m.bg; q.bd = m.bd === undefined ? o.bd : m.bd; q.dr = m.dr === undefined ? o.dr || 0 : m.dr;
      q.hg = m.hg || 0; q.hd = m.hd || 0;
    });
    /* le dévers s’installe en 25 m */
    for (var tour = 0; tour < 2; tour++) p.map(function (q, i) { var g = Math.min(4, i, p.length - 1 - i), v = 0, j; for (j = i - g; j <= i + g; j++) v += p[j].dv; return v / (2 * g + 1); }).forEach(function (v, i) { p[i].dv = v; });
    o.nom = nom; o.p = p; o.long = p.long;
    troncons.push(o);
    return troncons.length - 1;
  }

  /* ---- la ligne droite : 1 km vers l’est, le carrefour en T au milieu ---- */
  var A = { x: 8300, y: 20, z: -7000 }, NA = noeud(A), droite = tortue(A.x, A.y, A.z, 90, [{ l: 1000 }]);
  var milieu = droite[5000], NT = noeud(milieu, 1), bout = droite[10000], NB = noeud(bout, 1);
  /* ---- la montagne : courbe de 60 m, épingle de 9 m, montée, tunnel, pont, descente ---- */
  var PONTB = { bg: 4, bd: 4, dr: 2, a: 1, hg: -14, hd: -14 }, TUN = { l: 200, p: -0.03, bg: 11, bd: 11, dr: 1 | 8, a: 0.8 };
  var montagne = tortue(bout.x, bout.y, bout.z, 90, [
    { l: 12, bg: 1, bd: 5 }, { l: 94.2, k: -1 / 60, bd: 5, hd: -4 }, { l: 110, bd: 5, hd: -4 },
    { l: 28.3, k: -1 / 9, p: 0.12, bg: 3, bd: 7, hd: 6 }, { l: 22, p: 0.12, bg: 3, bd: 7 }, { l: 47.1, k: 1 / 30, p: 0.12, bg: 3, bd: 8, hd: 7 },
    { l: 130, p: 0.15, bg: 5, bd: 8, hg: -8, hd: 7 }, TUN, { l: 62.8, k: -1 / 40, p: -0.02, bg: 3, bd: 3 }, { l: 60, bg: 3, bd: 3 }, { l: 80, bg: 4, bd: 4, dr: 2, a: 1, hg: -14, hd: -14 },
    { l: 60, p: -0.06, bg: 3, bd: 5, hd: -6 }, { l: 94.2, k: 1 / 60, p: -0.06, bg: 5, bd: 3 }
  ]);
  PONTB = null;
  var bas = montagne[montagne.length - 1];
  /* ---- le giratoire : axe de 14 m de rayon, chaussée de 7 m, sens inverse des aiguilles d’une montre ---- */
  var C = { x: 8700, y: 14, z: -6700 }, RG = 14, DG = 3.5;
  function surAnneau(deg) { return { x: C.x + RG * Math.sin(deg * SPEC), y: C.y, z: C.z - RG * Math.cos(deg * SPEC), k: -1 / RG, m: {} }; }
  function arc(de, a) { var l = [], i; for (i = 0; i <= 400; i++) l.push(surAnneau(de + (a - de) * i / 400)); return l; }      // cap décroissant = vers la gauche
  var DE = 78, DN = 10, DO = 268, NE = noeud(surAnneau(DE), 2), NN = noeud(surAnneau(DN), 2), NO = noeud(surAnneau(DO), 2);

  var W = 3.25, T = {};
  T.droite1 = troncon('droite1', droite.slice(0, 5001), { na: NA, nz: NT, cl: 0, vd: 1, vi: 1, vm: 80, mq: 1, ru: 0, nu: 1, tu: 0, im: 2, w: W, a: 1, bg: 1, bd: 5 });
  T.droite2 = troncon('droite2', droite.slice(5000), { na: NT, nz: NB, cl: 0, vd: 1, vi: 1, vm: 80, mq: 1, ru: 0, nu: 1, tu: 0, im: 2, w: W, a: 1, bg: 1, bd: 5 });

  /* un tronçon qui rejoint une route : il commence au bord de la chaussée, plus un rayon de raccord */
  var RAC = 5;
  var vers = liaison({ x: milieu.x, y: 20, z: milieu.z }, 180, { x: surAnneau(DN).x, y: 14, z: surAnneau(DN).z }, 190, 0.35);
  vers.forEach(function (p) { p.y = 20 - 6 * Math.max(0, Math.min(1, (p.z - milieu.z - 25) / 230)); });
  var Lv = abscisses(vers).pop();
  T.liaison = troncon('liaison', couper(vers, W + RAC, Lv - DG - RAC), { na: NT, nz: NN, cl: 1, vd: 1, vi: 1, vm: 50, mq: 1, ru: 1, nu: 0, tu: 0, im: 4, w: 3, a: 1.5, bg: 2, bd: 9, dr: 4 | 8 });
  var arr = liaison(bas, montagne.cap, surAnneau(DE), 262, 0.45), La = abscisses(arr).pop(), tout = montagne.concat(arr.slice(1));
  tout = couper(tout, 0, abscisses(montagne).pop() + La - DG - RAC);
  T.montagne = troncon('montagne', tout, { na: NB, nz: NE, cl: 0, vd: 1, vi: 1, vm: 50, mq: 2, ru: 0, nu: 1, tu: 1, im: 2, w: 3, a: 0.8, bg: 1, bd: 5 });
  T.anneau1 = troncon('anneau1', arc(DE, DN), { na: NE, nz: NN, cl: 1, vd: 1, vi: 0, vm: 30, mq: 0, ru: 2, nu: 0, tu: 0, im: 3, w: DG, a: 1.5, bg: 2, bd: 2, dr: 4 | 8 });
  T.anneau2 = troncon('anneau2', arc(DN, DO - 360), { na: NN, nz: NO, cl: 1, vd: 1, vi: 0, vm: 30, mq: 0, ru: 2, nu: 0, tu: 0, im: 3, w: DG, a: 1.5, bg: 2, bd: 2, dr: 4 | 8 });
  T.anneau3 = troncon('anneau3', arc(DO, DE), { na: NO, nz: NE, cl: 1, vd: 1, vi: 0, vm: 30, mq: 0, ru: 2, nu: 0, tu: 0, im: 3, w: DG, a: 1.5, bg: 2, bd: 2, dr: 4 | 8 });
  var ret = liaison(surAnneau(DO), 268, A, 90, 0.75);
  ret.forEach(function (p, i) { var u = Math.min(1, i / 1700); p.y = 14 + 6 * (3 * u * u - 2 * u * u * u); });
  T.retour = troncon('retour', couper(ret, DG + RAC, 1e9), { na: NO, nz: NA, cl: 1, vd: 1, vi: 0, vm: 50, mq: 0, ru: 1, nu: 0, tu: 0, im: 4, w: 2.2, a: 1, bg: 3, bd: 1 });
  /* il s’élargit pour retrouver la ligne droite */
  troncons[T.retour].p.forEach(function (p, i, l) { var f = Math.max(0, 1 - (l.length - 1 - i) / 10); p.lg = p.ld = 2.2 + (W - 2.2) * f; });
  /* impasse fermée au bout de la ligne droite */
  var imp = tortue(bout.x, 20, bout.z, 180, [{ l: W + RAC + 25 }]), NF = noeud(imp[imp.length - 1], 5);
  T.impasse = troncon('impasse', couper(imp, W + RAC, 1e9), { na: NB, nz: NF, cl: 2, vd: 1, vi: 1, vm: 30, mq: 0, ru: 3, nu: 0, tu: 0, im: 5, w: 2.5, a: 0.5, bg: 9, bd: 9, dr: 4 });

  /* ------------------------------------------------------------ embouchures : du bord de la route qui passe au début de la rue */
  function cote(p, q, d) {                                    // point à d mètres à droite de p (direction p → q)
    var dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz);
    return { x: p.x - dz / l * d, z: p.z + dx / l * d, y: p.y + d * p.dv };
  }
  function borde(t, i, d) { var p = troncons[t].p, q = p[Math.min(i + 1, p.length - 1)], o = p[i]; if (q === o) { q = p[i - 1]; return cote(o, { x: 2 * o.x - q.x, z: 2 * o.z - q.z }, d); } return cote(o, q, d); }
  /* bord : suite de points du bord de la route qui passe, dans le sens horaire de l’embouchure ; g, d : coins de la rue */
  function embouchure(n, bord, a, b, mur) {
    var N = noeuds[n], base = N.s.length, s = bord.slice(), i, u, v, p0 = bord[bord.length - 1], p1 = bord[0], m1, m2, k = Math.floor(bord.length / 2);
    function coin(p, q, vise) { for (i = 1; i < 4; i++) { u = i / 4; v = 1 - u; s.push({ x: v * v * p.x + 2 * u * v * vise.x + u * u * q.x, z: v * v * p.z + 2 * u * v * vise.z + u * u * q.z, y: p.y + (q.y - p.y) * u }); } }
    function pied(p) {                                        // projection du coin de la rue sur la corde du bord
      var dx = p1.x - p0.x, dz = p1.z - p0.z, l = dx * dx + dz * dz, f = ((p.x - p0.x) * dx + (p.z - p0.z) * dz) / l; return { x: p0.x + dx * f, z: p0.z + dz * f };
    }
    m1 = pied(a); m2 = pied(b);
    var i0 = s.length - 1; coin(p0, a, m1); var i1 = s.length; s.push(a, b); coin(b, p1, m2);
    s.forEach(function (p, j) { p.b = (j >= i0 && j < i1) || j > i1 ? mur : 0; });
    s[s.length - 1].fin = true;
    N.s = N.s.concat(s);
    for (i = 0; i < s.length; i++) { var j = (i + 1) % s.length; if (i !== k && j !== k) N.t.push(base + k, base + i, base + j); }
  }
  (function () {
    var n1 = troncons[T.droite1].p.length - 1, l = [], i;
    /* vu du ciel, sens horaire : le bord sud de la route se parcourt d’ouest en est */
    for (i = 4; i > 0; i--) l.push(borde(T.droite1, n1 - i, W));
    for (i = 0; i <= 4; i++) l.push(borde(T.droite2, i, W));
    embouchure(NT, l, borde(T.liaison, 0, -3), borde(T.liaison, 0, 3), 9);
    n1 = troncons[T.droite2].p.length - 1; l = [];
    for (i = 4; i > 0; i--) l.push(borde(T.droite2, n1 - i, W));
    for (i = 0; i <= 4; i++) l.push(borde(T.montagne, i, 3));
    embouchure(NB, l, borde(T.impasse, 0, -2.5), borde(T.impasse, 0, 2.5), 9);
    function anneau(n, t1, t2, rue, debut, w) {
      var a = troncons[t1].p.length - 1, e = [], z = troncons[rue].p.length - 1;
      for (i = 3; i > 0; i--) e.push(borde(t1, a - i, DG));
      for (i = 0; i <= 3; i++) e.push(borde(t2, i, DG));
      if (debut) embouchure(n, e, borde(rue, 0, -w), borde(rue, 0, w), 2); else embouchure(n, e, borde(rue, z, w), borde(rue, z, -w), 2);
    }
    anneau(NE, T.anneau3, T.anneau1, T.montagne, false, 3);
    anneau(NN, T.anneau1, T.anneau2, T.liaison, false, 3);
    anneau(NO, T.anneau2, T.anneau3, T.retour, true, 2.2);
  })();
  /* aucun bord là où débouche une rue, et l’accotement s’efface */
  function ouvrir(t, fin, n, droite2) {
    var p = troncons[t].p, i, q;
    for (i = 0; i < n; i++) { q = p[fin ? p.length - 1 - i : i]; if (droite2) { q.bd = 0; q.ad = 0; } else { q.bg = 0; q.ag = 0; } }
  }
  ouvrir(T.droite1, 1, 6, 1); ouvrir(T.droite2, 0, 5, 1); ouvrir(T.droite2, 1, 6, 1); ouvrir(T.montagne, 0, 5, 1);
  [T.anneau1, T.anneau2, T.anneau3].forEach(function (t) { ouvrir(t, 0, 4, 1); ouvrir(t, 1, 5, 1); });

  /* ------------------------------------------------------------ mise au format */
  function u8(v) { return Math.max(0, Math.min(255, Math.round(v))); }
  function coder() {
    var NP = 0, i = 0, R = { meta: { essai: true } }, champs8 = ['xf', 'zf', 'dv', 'lg', 'ld', 'ag', 'ad', 'bg', 'bd', 'hg', 'hd', 'dr'];
    troncons.forEach(function (t) { NP += t.p.length; });
    ['xm', 'zm', 'y'].forEach(function (c) { R[c] = new Uint16Array(NP); });
    champs8.forEach(function (c) { R[c] = new Uint8Array(NP); });
    function plan(v, base, M, F, j) { var q = Math.round((v - base) * 256); M[j] = q >> 8; F[j] = q & 255; }
    troncons.forEach(function (t) {
      t.p.forEach(function (p) {
        plan(p.x, X0, R.xm, R.xf, i); plan(p.z, Z0, R.zm, R.zf, i);
        R.y[i] = Math.round((p.y + 10) * 100); R.dv[i] = u8(p.dv * 1000 + 128);
        R.lg[i] = u8(p.lg * 20); R.ld[i] = u8(p.ld * 20); R.ag[i] = u8(p.ag * 20); R.ad[i] = u8(p.ad * 20);
        R.bg[i] = p.bg; R.bd[i] = p.bd; R.hg[i] = u8(p.hg * 4 + 128); R.hd[i] = u8(p.hd * 4 + 128); R.dr[i] = p.dr;
        i++;
      });
    });
    function col(T2, f) { return T2.from(troncons, f); }
    R.nb = col(Uint16Array, function (t) { return t.p.length; }); R.na = col(Uint16Array, function (t) { return t.na; }); R.nz = col(Uint16Array, function (t) { return t.nz; });
    R.lo = col(Uint16Array, function (t) { return Math.round(t.long * 20); }); R.ru = col(Uint16Array, function (t) { return t.ru; });
    ['im', 'cl', 'vd', 'vi', 'vm', 'mq', 'nu', 'tu'].forEach(function (c) { R[c] = col(Uint8Array, function (t) { return t[c]; }); });
    R.rv = new Uint8Array(troncons.length); R.rv[T.retour] = 1; R.rv[T.anneau1] = R.rv[T.anneau2] = R.rv[T.anneau3] = 3;
    var NN2 = noeuds.length, ns = 0, nt = 0;
    noeuds.forEach(function (n) { ns += n.s.length; nt += n.t.length; });
    R.nxm = new Uint16Array(NN2); R.nzm = new Uint16Array(NN2); R.nxf = new Uint8Array(NN2); R.nzf = new Uint8Array(NN2); R.ny = new Uint16Array(NN2);
    R.ng = new Uint8Array(NN2); R.np = new Uint8Array(NN2); R.nt = new Uint8Array(NN2);
    R.px = new Int16Array(ns); R.pz = new Int16Array(ns); R.py = new Int16Array(ns); R.pb = new Uint8Array(ns); R.pi = new Uint8Array(nt);
    ns = nt = 0;
    noeuds.forEach(function (n, k) {
      plan(n.x, X0, R.nxm, R.nxf, k); plan(n.z, Z0, R.nzm, R.nzf, k); R.ny[k] = Math.round((n.y + 10) * 100); R.ng[k] = n.g; R.np[k] = n.s.length; R.nt[k] = n.t.length / 3;
      n.s.forEach(function (p) { R.px[ns] = Math.round((p.x - n.x) * 20); R.pz[ns] = Math.round((p.z - n.z) * 20); R.py[ns] = Math.round((p.y - n.y) * 100); R.pb[ns] = p.b | (p.fin ? 128 : 0); ns++; });
      n.t.forEach(function (q) { R.pi[nt++] = q; });
    });
    return R;
  }
  var reseau = coder();

  /* ------------------------------------------------------------ relief fin : terrain naturel recousu à la route */
  function naturel(x, z) {
    var h = 17 + 2.5 * Math.sin(x / 170) * Math.cos(z / 140);
    h += 48 * Math.exp(-Math.pow((x - 9090) / 150, 2) - Math.pow((z + 7125) / 70, 2));      // la colline du tunnel
    h -= 8 * Math.exp(-Math.pow((x - 8700) / 260, 2) - Math.pow((z + 6640) / 200, 2));
    return Math.max(2, h);
  }
  function relief() {
    var G = {}, tuiles = {}, secteurs = {}, pasG = 2, i, j, k;
    /* distance à la plate-forme la plus proche, sur la grille de 2 m */
    troncons.forEach(function (t) {
      t.p.forEach(function (p, idx) {
        var a = Math.round((p.x - X0) / pasG), c = Math.round((p.z - Z0) / pasG), q = t.p[Math.min(idx + 1, t.p.length - 1)], o = t.p[Math.max(idx - 1, 0)];
        for (j = -10; j <= 10; j++) for (i = -10; i <= 10; i++) {
          var x = X0 + (a + i) * pasG, z = Z0 + (c + j) * pasG, dx = q.x - o.x, dz = q.z - o.z, l = Math.hypot(dx, dz), rx = x - p.x, rz = z - p.z;
          var d = (-rx * dz + rz * dx) / l, e = (rx * dx + rz * dz) / l, w = d < 0 ? p.lg + p.ag : p.ld + p.ad, h = Math.hypot(Math.max(0, Math.abs(d) - w), Math.max(0, Math.abs(e) - 1.1));
          var cle = (c + j) * 8192 + a + i;
          if (!(p.dr & 3) && (!G[cle] || h < G[cle].h)) G[cle] = { h: h, y: p.y + Math.max(-w, Math.min(w, d)) * p.dv };
        }
        for (j = -1; j <= 1; j++) for (i = -1; i <= 1; i++) tuiles[Math.floor((p.x + i * 110 - X0) / TUI) + '_' + Math.floor((p.z + j * 110 - Z0) / TUI)] = 1;
      });
    });
    Object.keys(tuiles).sort().forEach(function (c) { var p = c.split('_'), s = (p[0] >> 2) + '_' + (p[1] >> 2); (secteurs[s] = secteurs[s] || []).push(c); });
    var out = {};
    Object.keys(secteurs).forEach(function (s) {
      var l = secteurs[s], H = new Uint16Array(l.length * 257 * 257), M = new Uint8Array(l.length * 4096).fill(1 | (6 << 4));
      l.forEach(function (c, n) {
        var p = c.split('_'), a0 = p[0] * 256, c0 = p[1] * 256, y, g, e;
        for (j = 0; j < 257; j++) for (i = 0; i < 257; i++) {
          y = naturel(X0 + (a0 + i) * pasG, Z0 + (c0 + j) * pasG); g = G[(c0 + j) * 8192 + a0 + i];
          if (g) { e = Math.max(0, Math.min(1, (g.h - 3) / 6)); e = e * e * (3 - 2 * e); y = (g.y - 0.35) * (1 - e) + y * e; }
          H[n * 257 * 257 + j * 257 + i] = Math.round((y + 20) * 20);
        }
        k = n;
      });
      out[s] = { s: { meta: { tuiles: l }, h: H, m: M }, b: null };
    });
    return { secteurs: out, liste: secteurs };
  }
  var sol = relief();

  /* ------------------------------------------------------------ quelques maisons le long de la liaison */
  (function () {
    var cle = '1_2', o = sol.secteurs[cle];
    if (!o) return;
    var ox = X0 + SEC, oz = Z0 + 2 * SEC, maisons = [], t = troncons[T.liaison].p, i;
    for (i = 14; i < t.length - 12; i += 14) { var c = borde(T.liaison, i, 10.5); maisons.push(c); }
    var n = maisons.length, B = { meta: {}, ns: new Uint8Array(n).fill(4), bx: new Uint16Array(n), bz: new Uint16Array(n), dx: new Int16Array(n * 3), dz: new Int16Array(n * 3), bp: new Uint16Array(n), bh: new Uint16Array(n).fill(78),
      ct: new Uint16Array(n).fill(0xC44A), cf: new Uint16Array(n).fill(0xEE94), st: new Uint8Array(n).fill(1), tt: new Uint8Array(n).fill(1), rz: new Uint8Array(n).fill(4), gr: new Uint8Array(n),
      ax: new Uint16Array(n), az: new Uint16Array(n), ae: new Uint8Array(n), ah: new Uint8Array(n).fill(70), ar: new Uint8Array(n),
      ox: new Uint16Array(n), oz: new Uint16Array(n), oy: new Uint16Array(n), oc: new Uint8Array(n), ot: new Uint8Array(n), op: new Uint8Array(n) };
    maisons.forEach(function (c, k) {
      B.bx[k] = Math.round((c.x - 4 - ox) * 32); B.bz[k] = Math.round((c.z - 5 - oz) * 32);
      B.dx.set([256, 0, -256], k * 3); B.dz.set([0, 320, 0], k * 3); B.bp[k] = Math.round((c.y - 0.3 + 20) * 20); B.gr[k] = 37 * k % 256;
      var g = borde(T.liaison, 14 + 14 * k, -5.5); B.ax[k] = Math.round((g.x - ox) * 32); B.az[k] = Math.round((g.z - oz) * 32); B.ae[k] = k % 5;
      g = borde(T.liaison, 20 + 14 * k, -4.2); B.ox[k] = Math.round((g.x - ox) * 32); B.oz[k] = Math.round((g.z - oz) * 32); B.oy[k] = Math.round((g.y + 20) * 20);
    });
    o.b = B;
  })();

  function code(nom, envers) { return T[nom] * 2 + (envers ? 1 : 0); }
  var boucle = [code('droite1'), code('droite2'), code('montagne'), code('anneau1'), code('anneau2'), code('retour')];
  function longueur(l) { return Math.round(l.reduce(function (s, c) { return s + troncons[c >> 1].long; }, 0) * 10) / 10; }
  function lieu(id, nom, genre, t, u) {
    var L = troncons[T[t]], i = Math.min(L.p.length - 2, Math.round(u / L.long * (L.p.length - 1))), p = L.p[i], q = L.p[i + 1];
    return { id: id, nom: nom, genre: genre, x: p.x, y: p.y, z: p.z, cap: Math.round((Math.atan2(q.x - p.x, p.z - q.z) / SPEC + 360) % 360), t: T[t], u: i * L.long / (L.p.length - 1) };
  }
  var index = {
    version: 0, zone: { x0: X0, z0: Z0, l: 12288, h: 10240 }, secteur: SEC, tuile: TUI, marge: 4, secteurs: sol.liste,
    rues: ['Route d’essai', 'Chemin du Giratoire', 'Place Ronde', 'Impasse du Mur'], numeros: ['', 'M999'], tunnels: [{ nom: 'Tunnel d’essai', long: 200, lampes: 'sodium', gabarit: 4.3 }],
    itineraires: [{ id: 'essai', nom: 'La boucle d’essai', sens: 1, troncons: boucle, long: longueur(boucle) },
      { id: 'montagne', nom: 'La montagne d’essai', sens: 0, troncons: [code('droite1'), code('droite2'), code('montagne')], retour: [code('montagne', 1), code('droite2', 1), code('droite1', 1)], long: longueur(boucle.slice(0, 3)) }],
    lieux: [lieu('depart', 'Départ', 'depart', 'droite1', 20), lieu('te', 'Le carrefour', 'place', 'droite1', 470), lieu('epingle', 'L’épingle', 'belvedere', 'montagne', 218),
      lieu('tunnel', 'Entrée du tunnel', 'place', 'montagne', 425), lieu('pont', 'Le pont', 'belvedere', 'montagne', 800), lieu('village', 'Le village d’essai', 'village', 'liaison', 120)],
    fichiers: {}
  };
  var E = { reseau: reseau, index: index, secteurs: sol.secteurs, T: T, N: { depart: NA, te: NT, bout: NB, est: NE, nord: NN, ouest: NO, impasse: NF }, naturel: naturel };
  void O;
  module.exports = E;
})();
