/*
 * Corniche — le paysage au bord des routes : tout ce que js/sim/voiture-paysage.js calcule avant de dessiner.
 * Pas d’écran ici : on vérifie la géométrie bâtie sur les vraies routes (aucun trou, rien sur la chaussée, le sol fin sous le bitume, les tunnels couverts).
 *
 *   node tests/test_voiture_paysage.js          avec « tout » : le gabarit de la voiture sur tout le réseau, et non aux seuls endroits serrés (une minute de plus)
 */
'use strict';
var fs = require('fs'), path = require('path');
var RACINE = path.join(__dirname, '..');
var O = require('../js/sim/outils.js');
var Route = require('../js/sim/voiture-route.js');
var P = require('../js/sim/voiture-paysage.js');

var ok = 0, rates = [], T0 = Date.now();
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail !== undefined ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail !== undefined ? '  (' + detail + ')' : '')); }
}
function rond(v, n) { var p = Math.pow(10, n === undefined ? 2 : n); return Math.round(v * p) / p; }
function bin(f) { var b = fs.readFileSync(path.join(RACINE, 'data', 'corniche', f)); return O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }

/* ================================================================== la réserve de sommets : jamais deux morceaux au même endroit */
console.log('--- Réserve');
(function () {
  var T = P.Tas(10000), occupe = new Uint8Array(10000), l = [], i, k, n, a, graine = 7, conflit = 0, pleins = 0;
  function h() { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine / 0x7fffffff; }
  for (i = 0; i < 20000; i++) {
    if (h() < 0.55 || !l.length) {
      n = 1 + Math.floor(h() * 160); a = T.prendre(n);
      if (a < 0) { pleins++; continue; }
      for (k = a; k < a + n; k++) { if (occupe[k]) conflit++; occupe[k] = 1; }
      l.push([a, n]);
    } else { k = Math.floor(h() * l.length); a = l.splice(k, 1)[0]; for (n = a[0]; n < a[0] + a[1]; n++) occupe[n] = 0; T.rendre(a[0], a[1]); }
  }
  verifie(!conflit, 'aucun recouvrement en 20 000 prises et rendus', pleins + ' refus quand tout est plein');
  while (l.length) { a = l.pop(); T.rendre(a[0], a[1]); }
  verifie(T.pris() === 0 && T.trous() === 1 && T.prendre(10000) === 0, 'tout rendu : un seul trou, de la taille de la réserve');
})();

if (!fs.existsSync(path.join(RACINE, 'data', 'corniche', 'reseau.bin'))) { console.log('data/corniche absent : la suite est passée.'); process.exit(rates.length ? 1 : 0); }
var index = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'corniche', 'corniche.json')));
var r = Route.creer(bin('reseau.bin'), index), S = {}, c0;
for (c0 in index.secteurs) { S[c0] = bin('s/' + c0 + '.bin'); r.poser(c0, S[c0], bin('b/' + c0 + '.bin')); }
var R = r.reseau, B = r.brut, M = P.mailleur(r, {}), E = P.Brouillon(20000), s = r.nouveau(), k0 = { t: -1, i: 0 }, NT = R.nb.length;
var TUNNEL = 1;

/* ================================================================== les morceaux de route */
console.log('--- Morceaux');
function sain(E2) {
  var i, g;
  if (E2.deborde || !E2.n) return 'vide ou plein';
  for (i = 0; i < E2.n * 4; i++) if (!(Math.abs(E2.P[i]) < 3e4)) return 'nombre faux';
  for (g = 0; g < 9; g++) { if (E2.nI[g] % 3) return 'indices'; for (i = 0; i < E2.nI[g]; i++) if (E2.I[g][i] >= E2.n) return 'indice hors du morceau'; }
  return '';
}
function xm(E2, i) { return E2.x0 + E2.Q[i * 4] * 16 + E2.P[i * 4]; }
function zm(E2, i) { return E2.z0 + E2.Q[i * 4 + 1] * 16 + E2.P[i * 4 + 2]; }
var surRoute = {}, nSur = 0, SOL_MAX = 0;
(function () {
  var t, a, m, i, e, mal = [], n = 0, tris = [0, 0, 0], g, l, ecart = 0, z, x, zz, w, y, h, pas = 0, long = 0, retourne = 0, dessus = 0, envers = {}, vus = 0;
  for (t = 0; t < NT; t++) {
    m = R.nb[t] - 1;
    for (a = 0; a < m; a += 16) {
      if ((pas++) % 2) continue;
      M.proche(E, t, a, Math.min(m, a + 16)); n++; e = sain(E); if (e) mal.push(t + '/' + a + ' ' + e);
      long += (Math.min(m, a + 16) - a) * B.pas[t];
      for (l = 0; l < 3; l++) for (g = 0; g < 3; g++) tris[l] += E.nI[g * 3 + l] / 3;
      for (i = 0; i < E.n; i++) {
        z = E.N[i * 4 + 3]; if (z !== 0 && (z < 10 || z === 20)) continue;
        if (z === 0 ? i % 5 : i % 2) continue;
        x = xm(E, i); zz = zm(E, i); y = E.P[i * 4 + 1];
        if (z === 0) { if (r.proche(x, zz, y, s, k0) && s.t === t && Math.abs(s.d) < 9 && s.dist * s.dist - s.d * s.d < 0.004) { vus++; h = Math.abs(y - s.y - s.d * s.devers); if (h > ecart) ecart = h; } continue; }      // passé son bout, le ruban s’enfonce sous l’embouchure
        /* tout ce qui n’est pas à plat : jamais au-dessus d’une chaussée, entre 15 cm et la hauteur d’un camion */
        k0.t = -1; if (!r.proche(x, zz, y, s, k0)) continue;
        w = (s.d < 0 ? s.lg : s.ld) - Math.abs(s.d); h = y - s.y;
        if (w > 0.6 && s.dist * s.dist - s.d * s.d < 0.01 && h > 0.15 && h < 3.6) { nSur++; surRoute[t + '→' + s.t + '@' + Math.round(s.u) + ' (' + z + ')'] = 1; }
      }
      /* le bitume regarde le ciel */
      for (i = 0; i < E.nI[0]; i += 3) {
        var p = E.I[0][i], q = E.I[0][i + 1], v = E.I[0][i + 2];
        if (E.N[p * 4 + 3] || E.N[q * 4 + 3] || E.N[v * 4 + 3]) continue;
        dessus++; if ((zm(E, q) - zm(E, p)) * (xm(E, v) - xm(E, p)) - (xm(E, q) - xm(E, p)) * (zm(E, v) - zm(E, p)) < -0.005) { retourne++; envers[t] = 1; }
      }
    }
  }
  verifie(!mal.length, n + ' morceaux proches sans débord, sans nombre faux, sans indice perdu', mal.slice(0, 3).join(' ; ') || undefined);
  verifie(ecart < 0.03 && vus > 10000, 'le bitume dessiné suit la route de la physique à 3 cm près', rond(ecart * 100, 1) + ' cm au pire, ' + vus + ' points');
  verifie(retourne < dessus * 0.001, 'le bitume regarde le ciel', retourne + ' triangles à l’envers sur ' + dessus + (retourne ? ', tronçons ' + Object.keys(envers).slice(0, 8).join(', ') : ''));
  verifie(tris[0] / n < 1100, 'triangles par morceau de 32 m', tris.map(function (v) { return Math.round(v / n); }).join(' / ') + ' selon la finesse');
  verifie(!nSur, 'rien ne se dresse sur une chaussée', nSur ? nSur + ' points : ' + Object.keys(surRoute).slice(0, 8).join(', ') : undefined);
  for (t = 0, n = 0, mal = []; t < NT; t++) for (m = R.nb[t] - 1, a = 0; a < m; a += 64) { M.loin(E, t, a, Math.min(m, a + 64)); n++; e = sain(E); if (e) mal.push(t + '/' + a + ' ' + e); }
  verifie(!mal.length, n + ' morceaux lointains sains', mal.slice(0, 3).join(' ; ') || undefined);
})();

/* les murs se dressent là où on les heurte : r.murs donne le pied, le dessin doit y être */
(function () {
  if (!r.murs) return;
  var t, a, m, i, c, p, b, n = 0, loin2 = 0, W = r.murs, ex, ez, d, g, ou = {};
  for (t = 0; t < NT; t += 3) for (m = R.nb[t] - 1, a = 0; a < m; a += 16) {
    M.proche(E, t, a, Math.min(m, a + 16));
    var L = []; for (i = 0; i < E.n; i++) if (E.N[i * 4 + 3] >= 10 && E.N[i * 4 + 3] < 30 && E.N[i * 4 + 3] !== 20) L.push(xm(E, i), zm(E, i), E.P[i * 4 + 1]);
    for (i = a + 2; i < Math.min(m, a + 16) - 1; i += 2) for (c = 0; c < 2; c++) {
      p = B.debut[t] + i; b = c ? R.bd[p] : R.bg[p]; if (b < 3 || b === 11 || b === 9 || (c ? R.bd[p - 1] : R.bg[p - 1]) !== b || (R.dr[p] & TUNNEL)) continue;
      ex = (c ? W.dx : W.gx)[p] + W.ox; ez = (c ? W.dz : W.gz)[p] + W.oz; d = 1e9;
      for (g = 0; g < L.length; g += 3) if (Math.abs(L[g + 2] - B.y[p]) < 4) d = Math.min(d, Math.hypot(L[g] - ex, L[g + 1] - ez));
      n++; if (d > 0.4) { loin2++; ou[b] = (ou[b] || 0) + 1; }
    }
  }
  verifie(n > 5000 && loin2 < n * 0.01, 'les murs sont dessinés là où on les heurte', loin2 + ' écarts de plus de 40 cm sur ' + n + ' ' + JSON.stringify(ou));
})();

/* deux morceaux voisins se touchent : même profil de bitume au raccord */
(function () {
  var t, a, m, pire = 0, n = 0, ou = '';
  function bout(u) {                                              // points du bitume à l’abscisse u du tronçon
    var l = [], i; for (i = 0; i < E.n; i++) if (E.N[i * 4 + 3] === 0) { r.lire(TT, u, s); var x = xm(E, i), z = zm(E, i); if (Math.abs((x - s.x) * s.tx + (z - s.z) * s.tz) < 0.02 && Math.abs((z - s.z) * s.tx - (x - s.x) * s.tz) < 12) l.push([x, E.P[i * 4 + 1], z]); } return l;
  }
  var TT;
  for (t = 0; t < NT; t += 7) {
    TT = t; m = R.nb[t] - 1;
    for (a = 16; a < m; a += 48) {
      M.proche(E, t, a - 16, a); var A = bout(a * B.pas[t]); M.proche(E, t, a, Math.min(m, a + 16)); var C = bout(a * B.pas[t]);
      A.forEach(function (p) { var d = 1e9; C.forEach(function (q) { d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); }); n++; if (d > pire) { pire = d; ou = t + '/' + a; } });
    }
  }
  verifie(pire < 0.01 && n > 400, 'raccord entre morceaux voisins', rond(pire * 1000, 1) + ' mm au pire (' + ou + '), ' + n + ' points');
})();
/* la terre du bord de route prend la lumière de sa pente jusqu’à sa lisière : la jupe cachée qui la prolonge sous le sol n’y tire pas de trait sombre */
(function () {
  var t, a, m, g, I, N, j, k, o, p, u, ax, ay, az, bx, by, bz, nx, ny, nz, l, n = 0, faux = 0;
  for (t = 0; t < NT; t += 12) for (m = R.nb[t] - 1, a = 0; a < m; a += 16) {
    M.proche(E, t, a, Math.min(m, a + 16));
    for (g = 0; g < 9; g += 3) for (I = E.I[g], N = E.nI[g], j = 0; j < N; j += 3) {
      o = I[j]; p = I[j + 1]; u = I[j + 2]; if (E.N[o * 4 + 3] !== 30 || E.N[p * 4 + 3] !== 30 || E.N[u * 4 + 3] !== 30) continue;
      ax = xm(E, p) - xm(E, o); ay = E.P[p * 4 + 1] - E.P[o * 4 + 1]; az = zm(E, p) - zm(E, o); bx = xm(E, u) - xm(E, o); by = E.P[u * 4 + 1] - E.P[o * 4 + 1]; bz = zm(E, u) - zm(E, o);
      nx = ay * bz - az * by; ny = az * bx - ax * bz; nz = ax * by - ay * bx; l = Math.sqrt(nx * nx + ny * ny + nz * nz); if (ny < l * 0.5 || l < 0.1) continue; n++;
      for (k = 0; k < 3; k++) { o = I[j + k] * 4; if ((E.N[o] * nx + E.N[o + 1] * ny + E.N[o + 2] * nz) / Math.hypot(E.N[o], E.N[o + 1], E.N[o + 2]) < l * 0.7) { faux++; break; } }
    }
  }
  verifie(n > 20000 && faux < n * 0.03, 'talus et bas-côtés éclairés selon leur pente, jusqu’à la lisière', rond(faux / n * 100, 1) + ' % de travers sur ' + n + ' triangles');
})();
(function () {
  var n, q = 0, mal = [], e;
  for (n = 0; n < R.nxm.length; n++) if (R.np[n]) { M.carrefour(E, n); q++; e = sain(E); if (e) mal.push(n + ' ' + e); }
  verifie(!mal.length, q + ' carrefours sains', mal.slice(0, 3).join(' ; ') || undefined);
  /* sous terre, l’embouchure reçoit le même jour et les mêmes lampes que les galeries qui y arrivent (celles du plus grand nombre) : sinon le sol change de ton d’un pas à l’autre */
  var E2 = P.Brouillon(20000), nj = 0, faux = [], i, j, c, k, t, g, x, z, L;
  for (n = 0; n < R.nxm.length; n++) if (R.np[n]) {
    c = r.noeud(n).codes; L = c.map(function (k2) { var q2 = R.tu[k2 >> 1]; return q2 ? index.tunnels[q2 - 1].lampes : ''; }); if (!L.some(Boolean)) continue; M.carrefour(E, n);
    for (k = 0; k < c.length; k++) {
      if (L.filter(function (l) { return l === L[k]; }).length * 2 < L.filter(Boolean).length) continue;
      t = c[k] >> 1; g = (c[k] & 1) ? R.nb[t] - 1 : 0; M.proche(E2, t, Math.max(0, g - 8), Math.min(R.nb[t] - 1, g + 8));
      for (i = 0; i < E.n; i++) if (E.N[i * 4 + 3] === 1 && E.B[i * 4 + 2] & 1) for (x = xm(E, i), z = zm(E, i), j = 0; j < E2.n; j++) if (E2.N[j * 4 + 3] === 0 && E2.B[j * 4 + 2] & 1 && Math.abs(xm(E2, j) - x) < 0.1 && Math.abs(zm(E2, j) - z) < 0.1) {
        nj++; if (Math.abs(E.B[i * 4] - E2.B[j * 4]) > 40 || (E.B[i * 4 + 2] ^ E2.B[j * 4 + 2]) & 8) faux.push('nœud ' + n + ' tronçon ' + t); break;
      }
    }
  }
  verifie(nj > 40 && !faux.length, 'un carrefour souterrain est éclairé comme ses galeries', faux.length + ' raccords faux sur ' + nj + (faux.length ? ' : ' + faux.slice(0, 5).join(', ') : ''));
  var b = P.bouches(r), o = P.ouvrages(r), nt = 0; mal = [];
  b.forEach(function (x, i) { M.bouche(E, x); e = sain(E); if (e) mal.push('bouche ' + i + ' ' + e); });
  o.forEach(function (x, i) { if (M.ouvrage(E, x)) { nt++; e = sain(E); if (e) mal.push('ouvrage ' + i + ' ' + e); } });
  verifie(!mal.length && b.length > 40 && nt > 0, b.length + ' bouches de tunnel, ' + nt + ' ouvrages', mal.slice(0, 3).join(' ; ') || undefined);
  M.barrage(E, 100, 20); verifie(!sain(E), 'barrage de déviation');
})();
/*
 * Le gabarit : là où deux parties couvertes, deux murs de coin, un talus et une route se touchent de plus près, aucun triangle (dalle, voûte, mur, haie, garde-corps, talus)
 * n’entre dans le passage de la voiture : toute la chaussée, à douze centimètres de ses bords, de 35 cm à 2,60 m de haut ; dans un carrefour, au-dessus de chaque triangle de son bitume.
 * Le mètre et demi que ferme la barrière d’une rue coupée ne compte pas. Sur tout le réseau, il reste la rue 1165, un lacet qui se chevauche lui-même dans les données.
 */
var DIFFICILES = [[17160, -9350], [17003, -8894], [17109, -9443], [17821, -10617], [17191, -9285], [16804, -8494], [16643, -8915], [17234, -9684], [13879, -7555], [17494, -9076], [17097, -8995], [17793, -10445],
  [15645, -10385], [6827, -4646], [17076, -9611], [6848, -4873], [17707, -9668], [7449, -6378], [10117, -4635], [17770, -10744], [9541, -6241], [10333, -5955], [10602, -4021], [10688, -3903], [14372, -8271], [8777, -5744]];
(function () {
  var A = new Float64Array(48), C = new Float64Array(48), nA = 0, CASE = 6, BAS = 0.35, HAUT = 2.6, JEU = 0.12, somme = 0, nT = 0, mal = {}, bouches = P.bouches(r), ouvrages = P.ouvrages(r), l;
  var TOUT = process.argv[2] === 'tout', barre = {}; r.fermees().forEach(function (f) { barre[f.t] = f.u; });
  /* les carrés de 52 m où passe une route */
  function partout() { var l = [], vu = {}, i, a, c; for (i = 0; i < B.x.length; i++) { a = Math.floor(B.x[i] / 52); c = Math.floor(B.z[i] / 52); if (!vu[a + '_' + c]) { vu[a + '_' + c] = true; l.push([a * 52 + 26, c * 52 + 26]); } } return l; }
  function couper(a, b, c, w) {                                   // garde la part du polygone où a·x + b·y + c·z + w ≥ 0
    var i, j, k, m = 0, d0, d1, f, T;
    for (i = 0; i < nA; i++) {
      j = (i + 1) % nA; d0 = A[i * 3] * a + A[i * 3 + 1] * b + A[i * 3 + 2] * c + w; d1 = A[j * 3] * a + A[j * 3 + 1] * b + A[j * 3 + 2] * c + w;
      if (d0 >= 0) { for (k = 0; k < 3; k++) C[m * 3 + k] = A[i * 3 + k]; m++; }
      if ((d0 >= 0) !== (d1 >= 0)) { f = d0 / (d0 - d1); for (k = 0; k < 3; k++) C[m * 3 + k] = A[i * 3 + k] + (A[j * 3 + k] - A[i * 3 + k]) * f; m++; }
    }
    T = A; A = C; C = T; nA = m; return m > 2;
  }
  function aire() { var i, x = 0, y = 0, z = 0, a, b, c, d, e, f; for (i = 1; i < nA - 1; i++) { a = A[i * 3] - A[0]; b = A[i * 3 + 1] - A[1]; c = A[i * 3 + 2] - A[2]; d = A[i * 3 + 3] - A[0]; e = A[i * 3 + 4] - A[1]; f = A[i * 3 + 5] - A[2]; x += b * f - c * e; y += c * d - a * f; z += a * e - b * d; } return Math.sqrt(x * x + y * y + z * z) / 2; }
  (TOUT ? partout() : DIFFICILES).forEach(function (L) {
    var G = {}, V = [], t, i, k, n, c, m, l, p, X, Y, Z, e, f, g, D;
    function pres(x, z, ray) { return Math.abs(x - L[0]) < ray && Math.abs(z - L[1]) < ray; }
    function volume(v, x0, x1, z0, z1) { v.vu = -1; V.push(v); for (var a = Math.floor(x0 / CASE); a <= Math.floor(x1 / CASE); a++) for (var b = Math.floor(z0 / CASE); b <= Math.floor(z1 / CASE); b++) (G[a + '_' + b] = G[a + '_' + b] || []).push(v); }
    /* un volume : ses plans (vers l’intérieur) */
    for (t = 0; t < NT; t++) for (i = 0; i < R.nb[t] - 1; i++) {
      p = B.debut[t] + i; if (!pres(B.x[p], B.z[p], 26)) continue; r.lire(t, (i + 0.5) * B.pas[t], s); l = Math.hypot(s.tx, s.tz); m = B.pas[t] / 2; if (barre[t] > (R.nb[t] - 1) * m ? s.u > barre[t] : s.u < barre[t]) continue; X = s.tx / l; Z = s.tz / l; g = -s.lg + JEU; e = s.ld - JEU; D = Math.max(s.lg, s.ld) + 1;
      /* au-dessus du bitume : y − y0 − pente·long − devers·travers */
      f = [-s.pente * X + s.devers * Z, 1, -s.pente * Z - s.devers * X]; f.push(-(f[0] * s.x + s.y + f[2] * s.z));
      volume({ n: t + '@' + Math.round(s.u), y0: s.y - 1, y1: s.y + HAUT + 1, p: [X, 0, Z, m - X * s.x - Z * s.z, -X, 0, -Z, m + X * s.x + Z * s.z, -Z, 0, X, Z * s.x - X * s.z - g, Z, 0, -X, -Z * s.x + X * s.z + e, f[0], 1, f[2], f[3] - BAS, -f[0], -1, -f[2], HAUT - f[3]] }, s.x - D, s.x + D, s.z - D, s.z + D);
    }
    for (n = 0; n < R.nxm.length; n++) {
      if (!R.np[n]) continue; c = r.noeud(n); if (!pres(c.x, c.z, TOUT ? 26 : 40)) continue; c = r.carrefour(n);
      for (i = 0; i < c.triangles.length; i += 3) {
        X = []; Y = []; Z = []; for (k = 0; k < 3; k++) { p = c.triangles[i + k] * 3; X.push(c.sommets[p]); Y.push(c.sommets[p + 1]); Z.push(c.sommets[p + 2]); }
        D = (X[1] - X[0]) * (Z[2] - Z[0]) - (X[2] - X[0]) * (Z[1] - Z[0]); if (Math.abs(D) < 0.02) continue;
        e = ((Y[1] - Y[0]) * (Z[2] - Z[0]) - (Y[2] - Y[0]) * (Z[1] - Z[0])) / D; f = ((X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0])) / D; if (Math.abs(e) > 0.4 || Math.abs(f) > 0.4) continue;
        p = []; for (k = 0; k < 3; k++) { g = (k + 1) % 3; l = Math.hypot(X[g] - X[k], Z[g] - Z[k]) * (D > 0 ? 1 : -1); p.push(-(Z[g] - Z[k]) / l, 0, (X[g] - X[k]) / l, ((Z[g] - Z[k]) * X[k] - (X[g] - X[k]) * Z[k]) / l - JEU); }
        g = Y[0] - e * X[0] - f * Z[0]; p.push(-e, 1, -f, -g - BAS, e, -1, f, g + HAUT);
        volume({ n: 'n' + n, y0: Math.min(Y[0], Y[1], Y[2]), y1: Math.max(Y[0], Y[1], Y[2]) + HAUT, p: p }, Math.min(X[0], X[1], X[2]), Math.max(X[0], X[1], X[2]), Math.min(Z[0], Z[1], Z[2]), Math.max(Z[0], Z[1], Z[2]));
      }
    }
    function essayer(quoi) {
      var g, i, I, a, b, c, q, v, k, x0, x1, z0, z1, y0, y1, T = [], h;
      for (g = 0; g < 3; g++) for (I = E.I[g * 3], i = 0; i < E.nI[g * 3]; i += 3) {
        for (k = 0; k < 3; k++) { q = I[i + k]; T[k * 3] = xm(E, q); T[k * 3 + 1] = E.P[q * 4 + 1]; T[k * 3 + 2] = zm(E, q); }
        x0 = Math.min(T[0], T[3], T[6]); x1 = Math.max(T[0], T[3], T[6]); z0 = Math.min(T[2], T[5], T[8]); z1 = Math.max(T[2], T[5], T[8]); if (x1 < L[0] - 30 || x0 > L[0] + 30 || z1 < L[1] - 30 || z0 > L[1] + 30) continue;
        y0 = Math.min(T[1], T[4], T[7]); y1 = Math.max(T[1], T[4], T[7]); nT++;
        for (a = Math.floor(x0 / CASE); a <= Math.floor(x1 / CASE); a++) for (b = Math.floor(z0 / CASE); b <= Math.floor(z1 / CASE); b++) {
          v = G[a + '_' + b]; if (v) for (c = 0; c < v.length; c++) {
            q = v[c]; if (q.vu === nT || y1 < q.y0 || y0 > q.y1) continue; q.vu = nT; for (k = 0; k < 9; k++) A[k] = T[k]; nA = 3;
            for (k = 0; k < q.p.length && couper(q.p[k], q.p[k + 1], q.p[k + 2], q.p[k + 3]); k += 4) ;
            if (k < q.p.length) continue; h = aire(); if (h < 0.002) continue; somme += h; h = quoi + ' (matière ' + E.N[I[i] * 4 + 3] + ') → ' + q.n; mal[h] = (mal[h] || 0) + 1;
          }
        }
      }
    }
    for (t = 0; t < NT; t++) for (m = R.nb[t] - 1, i = 0; i < m; i += 16) { p = B.debut[t] + Math.min(m, i + 8); if (pres(B.x[p], B.z[p], 50)) { M.proche(E, t, i, Math.min(m, i + 16)); essayer('route ' + t); } }
    for (n = 0; n < R.nxm.length; n++) if (R.np[n]) { c = r.noeud(n); if (pres(c.x, c.z, 50) && M.carrefour(E, n)) essayer('carrefour ' + n); }
    bouches.forEach(function (b) { if (pres(B.x[b.i], B.z[b.i], 50) && M.bouche(E, b)) essayer('bouche ' + b.t); });
    ouvrages.forEach(function (o) { p = B.debut[o.t] + o.i0; if (pres(B.x[p], B.z[p], 160) && M.ouvrage(E, o)) essayer('ouvrage ' + o.t); });
  });
  l = Object.keys(mal).sort(function (a, b) { return mal[b] - mal[a]; });
  verifie(nT > 100000 && somme < (TOUT ? 0.3 : 0.02), 'rien n’entre dans le passage de la voiture ' + (TOUT ? 'sur tout le réseau' : 'aux ' + DIFFICILES.length + ' endroits les plus serrés'), rond(somme, 2) + ' m² sur ' + nT + ' triangles' + (l.length ? ' ; ' + l.slice(0, 6).join(', ') : ''));
  /* et ce que l’on heurte se voit : à moins de 1,60 m du trait que la physique donne à un muret, un parapet, une glissière, un garde-corps, un mur ou un rocher, quelque chose est dessiné entre 20 et 90 cm de haut */
  var nus = {}, nP = 0;
  [[11107.8, -8699.1], [11559.5, -7959.5], [11926.9, -9235.8], [12297.9, -8446.7], [7514.7, -3959.3], [14705.0, -9077.8], [12431.1, -7746.8], [10094.3, -7323.8], [8134.4, -5495.1], [16356.7, -8518.7]].forEach(function (L) {
    var Q = [], t, i, c, v, n, K, f, k, p, m, D0 = 0, w = r.murs;
    function pres(x, z, ray) { return Math.abs(x - L[0]) < ray && Math.abs(z - L[1]) < ray; }
    function point(x, y, z, ou) { if (pres(x, z, 30)) Q.push({ x: x, y: y, z: z, ou: ou, vu: 0 }); }
    for (t = 0; t < NT; t++) for (i = 0; i < R.nb[t] - 1; i++) {
      p = B.debut[t] + i; if (!pres(B.x[p], B.z[p], 45)) continue; r.lire(t, (i + 0.5) * B.pas[t], s);
      for (c = 0; c < 2; c++) { v = (c ? R.bd : R.bg)[p]; if (v < 3 || v > 10 || v === 9) continue; f = c ? s.ld + s.ad : -s.lg - s.ag; k = c ? w.dx : w.gx; m = c ? w.dz : w.gz; point((k[p] + k[p + 1]) / 2 + w.ox, s.y + s.devers * f, (m[p] + m[p + 1]) / 2 + w.oz, 'route ' + t); }
    }
    for (n = 0; n < R.nxm.length; D0 += R.np[n++]) if (R.np[n]) {
      K = r.noeud(n); if (!pres(K.x, K.z, 60)) continue; K = r.carrefour(n);
      K.contours.forEach(function (C) { C.forEach(function (a, q) { var b = C[(q + 1) % C.length], x0 = w.nx[D0 + a], z0 = w.nz[D0 + a], x1 = w.nx[D0 + b], z1 = w.nz[D0 + b], e, g; v = K.bords[a]; if (v < 3 || v > 10 || v === 9) return; g = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5)); for (e = 0.5; e < g; e++) point(x0 + (x1 - x0) * e / g, K.sommets[a * 3 + 1] + (K.sommets[b * 3 + 1] - K.sommets[a * 3 + 1]) * e / g, z0 + (z1 - z0) * e / g, 'carrefour ' + n); }); });
    }
    function chercher() {
      var g, i, j, k, q, I, T = [];
      for (g = 0; g < 3; g++) for (I = E.I[g * 3], i = 0; i < E.nI[g * 3]; i += 3) {
        for (k = 0; k < 3; k++) { q = I[i + k]; T[k * 3] = xm(E, q); T[k * 3 + 1] = E.P[q * 4 + 1]; T[k * 3 + 2] = zm(E, q); }
        for (j = 0; j < Q.length; j++) {
          q = Q[j]; if (q.vu || Math.min(T[0], T[3], T[6]) > q.x + 1.6 || Math.max(T[0], T[3], T[6]) < q.x - 1.6 || Math.min(T[2], T[5], T[8]) > q.z + 1.6 || Math.max(T[2], T[5], T[8]) < q.z - 1.6 || Math.max(T[1], T[4], T[7]) < q.y + 0.2 || Math.min(T[1], T[4], T[7]) > q.y + 0.9) continue;
          for (k = 0; k < 9; k++) A[k] = T[k]; nA = 3; if (couper(1, 0, 0, 1.6 - q.x) && couper(-1, 0, 0, 1.6 + q.x) && couper(0, 0, 1, 1.6 - q.z) && couper(0, 0, -1, 1.6 + q.z) && couper(0, 1, 0, -q.y - 0.2) && couper(0, -1, 0, q.y + 0.9)) q.vu = 1;
        }
      }
    }
    for (t = 0; t < NT; t++) for (m = R.nb[t] - 1, i = 0; i < m; i += 16) { p = B.debut[t] + Math.min(m, i + 8); if (pres(B.x[p], B.z[p], 60)) { M.proche(E, t, i, Math.min(m, i + 16)); chercher(); } }
    for (n = 0; n < R.nxm.length; n++) if (R.np[n]) { K = r.noeud(n); if (pres(K.x, K.z, 60) && M.carrefour(E, n)) chercher(); }
    bouches.forEach(function (b) { if (pres(B.x[b.i], B.z[b.i], 60) && M.bouche(E, b)) chercher(); });
    ouvrages.forEach(function (o) { p = B.debut[o.t] + o.i0; if (pres(B.x[p], B.z[p], 160) && M.ouvrage(E, o)) chercher(); });
    nP += Q.length; Q.forEach(function (q) { if (!q.vu) nus[q.ou] = (nus[q.ou] || 0) + 1; });
  });
  l = Object.keys(nus); verifie(nP > 200 && !l.length, 'ce que l’on heurte au bord de la route se voit', nP + ' points de mur' + (l.length ? ' ; rien de dessiné : ' + l.map(function (k) { return k + ' ' + nus[k]; }).join(', ') : ''));
})();
/* petits giratoires : l’îlot bombé est dessiné à la hauteur où la voiture le franchit */
(function () {
  var c, b, q, i, k, x, z, y, n = 0, pire2 = 0, mal = [], S = r.nouveau(), e, d;
  for (c in r.index.secteurs) {
    b = bin('b/' + c + '.bin'); q = c.split('_');
    for (i = 0; i < b.ot.length; i++) if (b.ot[i] === 18 && b.op[i] <= 26) {
      x = 6144 + q[0] * 2048 + b.ox[i] / 32; z = -12288 + q[1] * 2048 + b.oz[i] / 32; y = b.oy[i] * 0.05 - 20; n++;
      M.ilot(E, x, z, y, b.op[i] * 0.1); e = sain(E); if (e) mal.push(c + ':' + i + ' ' + e);
      for (k = 0; k < E.n; k++) { if (E.N[k * 4 + 3] === 1) continue; r.sol(xm(E, k), zm(E, k), y + 0.8, S, {}); d = Math.abs(S.y - E.P[k * 4 + 1]); if (d > pire2) pire2 = d; }
    }
  }
  verifie(n >= 8 && !mal.length && pire2 < 0.04, n + ' petits îlots bombés, dessinés là où on les franchit', 'à ' + rond(pire2 * 100, 1) + ' cm près');
})();

/* ================================================================== le sol fin */
console.log('--- Sol');
(function () {
  var parTuile = P.routesParTuile(r), faites = {}, zone = index.zone, T = index.tuile || 512, perce = 0, pire = 0, couvert = 0, decouvert = 0, n = 0, mal = 0, etape = 0, nT = 0, ms = 0;
  ['2_2', '5_0'].forEach(function (cle) {
    S[cle].meta.tuiles.forEach(function (nom, k) {
      if (nT >= 16) return; nT++;
      var ij = nom.split('_').map(Number), w = P.relever(r, parTuile, ij[0], ij[1], S[cle], k, 15, null);
      w.etapes.forEach(function (f) { var a = process.cpuUsage().user; f(); a = (process.cpuUsage().user - a) / 1000; ms += a; if (a > etape) etape = a; });
      faites[nom] = w;
    });
  });
  function haut(w, i, j, x, z) {                                  // la même interpolation que le maillage : diagonale du haut à gauche vers le bas à droite
    var gx = (x - zone.x0 - i * T) / 2, gz = (z - zone.z0 - j * T) / 2, a = Math.min(255, Math.floor(gx)), c = Math.min(255, Math.floor(gz)), fx = gx - a, fz = gz - c, H = w.niv[0], p = c * 257 + a;
    return fx >= fz ? H[p] * (1 - fx) + H[p + 1] * (fx - fz) + H[p + 258] * fz : H[p] * (1 - fz) + H[p + 257] * (fz - fx) + H[p + 258] * fx;
  }
  var t, i, d, y, x, z, a, w, ij, h, ou2 = [];
  for (t = 0; t < NT; t++) for (i = 0; i < R.nb[t]; i++) {
    a = B.debut[t] + i;
    for (d = -1; d <= 1; d++) {
      w = d < 0 ? -R.lg[a] * 0.05 : d * R.ld[a] * 0.05;
      x = B.x[a] - B.tz[a] * w; z = B.z[a] + B.tx[a] * w; y = B.y[a] + w * (R.dv[a] - 128) / 1000;
      ij = [Math.floor((x - zone.x0) / T), Math.floor((z - zone.z0) / T)]; var tu = faites[ij[0] + '_' + ij[1]]; if (!tu) continue;
      h = haut(tu, ij[0], ij[1], x, z); if (!(h === h)) { mal++; continue; }
      if (R.dr[a] & TUNNEL) { if (d === 0 && i > 6 && i < R.nb[t] - 7) { if (h > y + 4.8 || tu.trous) couvert++; else decouvert++; } continue; }
      if ((i > 1 && (R.dr[a - 2] & TUNNEL)) || (i && (R.dr[a - 1] & TUNNEL)) || (i < R.nb[t] - 2 && (R.dr[a + 2] & TUNNEL))) continue;   // contre une bouche, le terrain passe derrière son mur
      n++; if (h > y - 0.01) { perce++; ou2.push(t + '@' + i + '/' + d + ' ' + rond(h - y)); if (h - y > pire) pire = h - y; }
    }
  }
  verifie(!mal && n > 3000, 'hauteurs lisibles partout', n + ' points');
  verifie(perce === 0, 'le sol fin ne perce jamais la chaussée', perce + ' points ' + ou2.slice(0, 6).join(', '));
  /* … ni les embouchures : douze points par triangle de chaque carrefour ; et le plafond des carrefours souterrains */
  var c0, F, K, q, u, v, g, nc = 0, pc = 0, oc = [], sou = P.souterrains(r);
  for (t = 0; t < R.nxm.length; t++) {
    if (!R.np[t] || sou[t]) continue; c0 = r.carrefour(t); F = c0.triangles; K = c0.sommets;
    for (q = 0; q < F.length; q += 3) for (g = 0; g < 12; g++) {
      u = ((g * 0.618) % 1); v = ((g * 0.414) % 1); if (u + v > 1) { u = 1 - u; v = 1 - v; } w = 1 - u - v;
      x = K[F[q] * 3] * u + K[F[q + 1] * 3] * v + K[F[q + 2] * 3] * w; y = K[F[q] * 3 + 1] * u + K[F[q + 1] * 3 + 1] * v + K[F[q + 2] * 3 + 1] * w; z = K[F[q] * 3 + 2] * u + K[F[q + 1] * 3 + 2] * v + K[F[q + 2] * 3 + 2] * w;
      ij = [Math.floor((x - zone.x0) / T), Math.floor((z - zone.z0) / T)]; tu = faites[ij[0] + '_' + ij[1]]; if (!tu) continue;
      nc++; h = haut(tu, ij[0], ij[1], x, z); if (h > y - 0.01) { pc++; if (oc.indexOf(t) < 0) oc.push(t); }
    }
  }
  verifie(nc > 1000 && pc < nc * 0.002, 'ni les embouchures des carrefours', pc + ' points sur ' + nc + ' ' + oc.slice(0, 6).join(', '));
  verifie(!decouvert, 'les tunnels sont recouverts, ou leur sol percé', couvert + ' points');
  /* … ni la peau des murs amont et des rochers : cinq centimètres devant le milieu de chacune de leurs faces (les murs aval, en béton, ont le pied dans la pente) */
  var nf = 0, pf = 0, of = [], m, o1, o2, o3, nx, nz, l;
  for (t = 0; t < NT; t++) for (m = R.nb[t] - 1, a = 0; a < m; a += 16) {
    i = B.debut[t] + Math.min(m, a + 8); if ((R.dr[i] & TUNNEL) || !faites[Math.floor((B.x[i] - zone.x0) / T) + '_' + Math.floor((B.z[i] - zone.z0) / T)]) continue;
    M.proche(E, t, a, Math.min(m, a + 16));
    for (q = 0; q < E.nI[3]; q += 3) {
      o1 = E.I[3][q]; o2 = E.I[3][q + 1]; o3 = E.I[3][q + 2]; g = E.N[o1 * 4 + 3]; if (g !== 10 && g !== 11 && g !== 14) continue;
      nx = E.N[o1 * 4]; nz = E.N[o1 * 4 + 2]; l = Math.sqrt(nx * nx + nz * nz); if (l < 45) continue;
      x = (xm(E, o1) + xm(E, o2) + xm(E, o3)) / 3 + nx / l * 0.05; z = (zm(E, o1) + zm(E, o2) + zm(E, o3)) / 3 + nz / l * 0.05; y = (E.P[o1 * 4 + 1] + E.P[o2 * 4 + 1] + E.P[o3 * 4 + 1]) / 3;
      ij = [Math.floor((x - zone.x0) / T), Math.floor((z - zone.z0) / T)]; tu = faites[ij[0] + '_' + ij[1]]; if (!tu || y < B.y[i] - 1.5 || y > B.y[i] + 4) continue;
      nf++; h = haut(tu, ij[0], ij[1], x, z); if (h > y + 0.25 && h < y + 4) { pf++; if (of.indexOf(t) < 0) of.push(t); }
    }
  }
  verifie(nf > 5000 && pf < nf * 0.002, 'ni les murs et les rochers qui bordent la route', pf + ' faces sur ' + nf + (pf ? ', tronçons ' + of.slice(0, 6).join(', ') : ''));
  /* deux tuiles voisines ont le même bord */
  var ecart = 0, nb = 0, nom, v, q, rab = 0; for (nom in faites) rab += faites[nom].rabattus || 0;
  for (nom in faites) {
    ij = nom.split('_').map(Number); v = faites[(ij[0] + 1) + '_' + ij[1]]; if (v) for (q = 0; q < 257; q++) { nb++; ecart = Math.max(ecart, Math.abs(faites[nom].niv[0][q * 257 + 256] - v.niv[0][q * 257])); }
    v = faites[ij[0] + '_' + (ij[1] + 1)]; if (v) for (q = 0; q < 257; q++) { nb++; ecart = Math.max(ecart, Math.abs(faites[nom].niv[0][256 * 257 + q] - v.niv[0][q])); }
  }
  verifie(nb > 500 && ecart < 0.03, 'pas de marche entre deux tuiles', rond(ecart * 100, 1) + ' cm au pire, ' + nb + ' points');
  verifie(rab < nT * 60, 'peu de nœuds à rabattre au bord des chaussées', rab + ' sur ' + nT + ' tuiles');
  verifie(ms / nT < 120, 'une tuile se calcule par petites étapes', rond(ms / nT, 1) + ' ms par tuile, étape la plus longue ' + rond(etape, 1) + ' ms');
})();

/* ================================================================== le décor lointain passe dessous */
console.log('--- Raccord avec le décor');
(function () {
  var pass = P.passages(r); verifie(pass.length > 20 && pass.every(function (p) { return p.t >= 0; }), 'passages au-dessus et au-dessous', pass.length);
  var f = path.join(RACINE, 'data', 'cote-azur', 'relief.bin'); if (!fs.existsSync(f) || !fs.existsSync(path.join(RACINE, 'data', 'corniche', 'relief32.bin'))) { console.log('  (relief du socle absent)'); return; }
  function av(n) { var b = fs.readFileSync(path.join(RACINE, 'data', 'cote-azur', n)); return O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
  var don = { monde: JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'cote-azur', 'monde.json'))), relief: av('relief.bin') }, avant = new Uint16Array(don.relief.y), d = P.retailler(don, { route: r, index: index, relief32: bin('relief32.bin') });
  var m = don.relief.meta, i, haut2 = 0, bas = 0, unite = m.unite || 0.25;
  for (i = 0; i < avant.length; i++) { if (avant[i] !== don.relief.y[i]) haut2++; if (d.relief.y[i] !== avant[i]) bas++; }
  verifie(!haut2, 'les données du socle ne sont pas modifiées sur place'); verifie(d.relief.jetable === true && d.pays && d.pays.x0 <= index.zone.x0 && d.pays.x1 >= index.zone.x0 + index.zone.l && !don.relief.jetable && !don.pays, 'le relief repris est jetable et la zone du jeu connue du socle ; les données de l’avion restent telles quelles'); verifie(bas > 100 && bas < avant.length * 0.25, 'nœuds du terrain lointain repris', bas + ' sur ' + avant.length);
  var perce = 0, n = 0, Z = don.monde.zone, a, x, z, gx, gz, c, e, h, L = m.l;
  for (i = 0; i < B.x.length; i += 2) {
    if (!(R.dr[i] & TUNNEL)) continue;
    gx = (B.x[i] - Z.x0) / m.pas; gz = (B.z[i] - Z.z0) / m.pas; a = Math.floor(gx); c = Math.floor(gz); x = gx - a; z = gz - c; e = c * L + a;
    h = (x >= z ? d.relief.y[e] * (1 - x) + d.relief.y[e + 1] * (x - z) + d.relief.y[e + L + 1] * z : d.relief.y[e] * (1 - z) + d.relief.y[e + L] * (z - x) + d.relief.y[e + L + 1] * x) * unite + (m.y0 || 0);
    n++; if (h > B.y[i] - 0.15 && h < B.y[i] + 6) perce++;
  }
  verifie(perce === 0, 'le terrain lointain ne traverse aucun tunnel', perce + ' sur ' + n);
  /* le rivage à 32 m au lieu de 16 : quatre fois moins lourd, sans perdre les digues */
  var fin = av('rivage.bin'), D16 = fin.d, l6 = fin.meta.l, d2 = { monde: don.monde, rivage: fin }, d3 = P.retailler(d2, { route: r, index: index }), V = d3.rivage, l3 = V.meta.l, zx = index.zone, mince = 0, tenu = 0, terre = 0, perdue = 0, mer = 0, noyee = 0, s1, e1, b1, b2, j;
  function lu32(X, Y) { var g = X / 2 - 0.25, f = Y / 2 - 0.25, a = Math.floor(g), b = Math.floor(f), q = b * l3 + a; g -= a; f -= b; return (V.d[q] * (1 - g) + V.d[q + 1] * g) * (1 - f) + (V.d[q + l3] * (1 - g) + V.d[q + l3 + 1] * g) * f - 128; }
  for (j = Math.round((zx.z0 - Z.z0) / 16); j < (zx.z0 + zx.h - Z.z0) / 16; j++) for (i = Math.round((zx.x0 - Z.x0) / 16); i < (zx.x0 + zx.l - Z.x0) / 16; i++) {
    a = j * l6 + i; if (D16[a] > 128) { terre++; if (lu32(i, j) <= 0) perdue++; } else if (D16[a] < 128) { mer++; if (lu32(i, j) >= 0) noyee++; continue; } else continue;
    for (s1 = 0, b1 = false; s1 < 4 && !b1; s1++) { e1 = [1, l6, l6 + 1, l6 - 1][s1]; b1 = (D16[a - e1] < 128 || D16[a - 2 * e1] < 128) && (D16[a + e1] < 128 || D16[a + 2 * e1] < 128); }
    if (b1) { mince++; if (lu32(i, j) > 0) tenu++; }
  }
  verifie(V.meta.pas === 32 && V.d.length === D16.length / 4 && d2.rivage === V && P.retailler(d2, { route: r, index: index }).rivage === V, 'rivage : un point sur 32 m, rangé à la place du premier, une seule fois', rond(D16.length / 1048576, 1) + ' → ' + rond(V.d.length / 1048576, 1) + ' Mo');
  verifie(mince > 200 && tenu > mince * 0.95 && perdue < terre * 0.002 && noyee < mer * 0.01, 'rivage : digues et jetées restent de la terre, le trait de côte ne bouge pas', tenu + ' points de digue sur ' + mince + ', terre perdue ' + perdue + ' sur ' + terre + ', mer perdue ' + noyee + ' sur ' + mer);
})();

/* ================================================================== les réglages du socle, vus d’une voiture */
(function () {
  var M = require('../js/sim/monde.js').qualites, avant = JSON.stringify(M.normale), n = P.qualitesSocle('normale'), h = P.qualitesSocle('haute'), a = M[n.monde], b = M[h.monde];
  verifie(a && b && n.monde !== 'normale' && JSON.stringify(M.normale) === avant && a.portee < M.normale.portee, 'réglages du décor lointain : la voiture a les siens, ceux de l’avion ne bougent pas', n.monde + ', ' + h.monde);
  verifie(a.loin === 1024 && a.dpres === 0 && b.loin === M.haute.loin && b.dpres === M.haute.dpres && P.qualitesSocle('eco').monde === 'eco', 'hors haute, les photos du lointain restent petites : 10,7 Mo que le socle ne reprend pas');
})();

/* ================================================================== les arbres du décor commun */
console.log('--- Arbres du décor');
/* le semis du décor commun évite les cases bouchées d’une grille de quatre mètres : toutes celles de nos chaussées à l’air libre le sont, et pas plus loin que leurs abords */
(function () {
  var TC = 512, N = 128, pas = TC / N, X0 = index.zone.x0, Z0 = index.zone.z0, faire = P.chaussees(r), C = {}, t, p, k, d, n = 0, nus = [], loin = 0, trop = 0, tmp = process.cpuUsage().user, m = 0;
  function carre(a, b) {
    var c = new Uint8Array(N * N), ox = X0 + a * TC, oz = Z0 + b * TC; m++;
    faire(ox, oz, TC, function (x, z, L, l, an) {
      var ca = Math.cos(an), sa = Math.sin(an), ex = Math.abs(ca) * L + Math.abs(sa) * l, ez = Math.abs(sa) * L + Math.abs(ca) * l, i, j, u, w;
      for (j = Math.max(0, Math.floor((z - ez - oz) / pas)); j <= Math.min(N - 1, Math.floor((z + ez - oz) / pas)); j++) for (i = Math.max(0, Math.floor((x - ex - ox) / pas)); i <= Math.min(N - 1, Math.floor((x + ex - ox) / pas)); i++) {
        u = ox + (i + 0.5) * pas - x; w = oz + (j + 0.5) * pas - z; if (Math.abs(u * ca - w * sa) < L && Math.abs(u * sa + w * ca) < l) c[j * N + i] = 1;
      }
    });
    return c;
  }
  function bouche(x, z) { var a = Math.floor((x - X0) / TC), b = Math.floor((z - Z0) / TC), c = C[a + '_' + b] || (C[a + '_' + b] = carre(a, b)); return c[Math.floor((z - Z0 - b * TC) / pas) * N + Math.floor((x - X0 - a * TC) / pas)]; }
  for (t = 0; t < NT; t++) for (p = B.debut[t]; p < B.debut[t + 1]; p += 3) {
    if (R.dr[p] & TUNNEL) continue;
    for (k = -2; k < 3; k++) { d = k * (k < 0 ? R.lg[p] : R.ld[p]) * 0.025; n++; if (!bouche(B.x[p] - B.tz[p] * d, B.z[p] + B.tx[p] * d)) nus.push(t + ':' + (p - B.debut[t]) + ' ' + rond(d, 1)); }
    for (k = -1; k < 2; k += 2) { d = k * ((k < 0 ? R.lg[p] : R.ld[p]) * 0.05 + 9); c0 = r.terrain(B.x[p] - B.tz[p] * d, B.z[p] + B.tx[p] * d); if (c0 !== c0 || r.proche(B.x[p] - B.tz[p] * d, B.z[p] + B.tx[p] * d, 1e6, s) && Math.abs(s.d) - (s.d > 0 ? s.ld : s.lg) < 8.5) continue; loin++; if (bouche(B.x[p] - B.tz[p] * d, B.z[p] + B.tx[p] * d)) trop++; }
  }
  verifie(typeof P.retailler({}, { route: r, index: index }).chaussees === 'function' && /A\.donnees\.chaussees\(ox, oz, TC, boucher\)/.test(fs.readFileSync(path.join(RACINE, 'js', 'sim', 'decor.js'), 'utf8')), 'le décor commun reçoit nos chaussées, et ferme son masque avec');
  verifie(n > 80000 && !nus.length, 'aucun arbre du décor ne peut pousser sur nos chaussées', n + ' points, ' + nus.length + ' libres' + (nus.length ? ' : ' + nus.slice(0, 5).join(', ') : ''));
  /* le milieu des carrefours n’est à aucun tronçon : on le parcourt triangle par triangle ; sous terre, la colline garde ses arbres */
  var sous = P.souterrains(r), T, V, q, i, j, a, b, c, libres = [], dessous = 0; n = 0;
  for (k = 0; k < sous.length; k++) {
    if (!R.np[k]) continue; if (sous[k]) { dessous++; continue; }
    d = r.carrefour(k); T = d.triangles; V = d.sommets;
    for (q = 0; q < T.length; q += 3) for (i = 0; i <= 12; i++) for (j = 0; j <= 12 - i; j++) {
      a = T[q] * 3; b = T[q + 1] * 3; c = T[q + 2] * 3; n++;
      if (!bouche((V[a] * (12 - i - j) + V[b] * i + V[c] * j) / 12, (V[a + 2] * (12 - i - j) + V[b + 2] * i + V[c + 2] * j) / 12) && libres[libres.length - 1] !== k) libres.push(k);
    }
  }
  verifie(n > 100000 && dessous > 0 && !libres.length, '… ni au milieu d’un carrefour', n + ' points, ' + libres.length + ' carrefour(s) ouvert(s)' + (libres.length ? ' : ' + libres.slice(0, 8).join(', ') : '') + ', ' + dessous + ' sous terre');
  verifie(loin > 1000 && trop < loin * 0.02, 'à neuf mètres du bord, il garde ses arbres', trop + ' case(s) bouchée(s) sur ' + loin + ', ' + rond((process.cpuUsage().user - tmp) / 1000 / m, 1) + ' ms par carré de 512 m, contrôle compris');
})();

/* ================================================================== le sol de ville */
console.log('--- Sol de ville');
(function () {
  var parTuile = P.routesParTuile(r), c, nT = 0, n7 = 0, tv = 0, faux = 0, garde = 0, loin = 0, avant, m, w, ij, k, i, t = process.cpuUsage().user, pire = 0, tt, NT2 = 4096, E1 = {}, a1, a2, dif = 0, q;
  for (c in index.secteurs) for (k = 0; k < index.secteurs[c].length; k++) {
    ij = index.secteurs[c][k].split('_').map(Number); m = S[c].m.subarray(k * NT2, k * NT2 + NT2); avant = m.slice(); tt = process.cpuUsage().user; w = P.natures(r, parTuile, ij[0], ij[1], m); pire = Math.max(pire, process.cpuUsage().user - tt); nT++;
    if (P.natures.ville) tv++; n7 += P.natures.ville || 0;
    for (i = 0; i < NT2; i++) { if (m[i] !== avant[i]) garde++; if (w[i] !== m[i] && (w[i] !== 7 || (m[i] & 15) < 1 || (m[i] & 15) > 3)) faux++; }
  }
  t = (process.cpuUsage().user - t) / 1000;
  verifie(!garde && !faux, 'seules la terre et l’herbe deviennent du sol urbain ; le relevé, où se lit l’adhérence, ne bouge pas', garde + ' et ' + faux);
  verifie(tv > 20 && tv < nT * 0.8 && n7 * 64 / 1e6 > 0.2 && n7 * 64 / 1e6 < 6, 'du sol urbain au pied des façades, pas dans la campagne', rond(n7 * 64 / 1e6, 2) + ' km² sur ' + tv + ' tuiles de ' + nT + ', ' + rond(t / nT, 1) + ' ms par tuile');
  /* le tablier de travail réutilisé d’une tuile à l’autre rend le même relief */
  for (c in index.secteurs) { for (k = 0; k < Math.min(3, index.secteurs[c].length); k++) { ij = index.secteurs[c][k].split('_').map(Number); a1 = P.relever(r, parTuile, ij[0], ij[1], S[c], k, 15, null); a2 = P.relever(r, parTuile, ij[0], ij[1], S[c], k, 15, null, E1); for (q in a1) if (a1[q] && a1[q].length && a1[q].BYTES_PER_ELEMENT) for (i = 0; i < a1[q].length; i++) if (a1[q][i] !== a2[q][i]) dif++; } }
  verifie(!dif && Object.keys(E1).length > 3, 'relief d’une tuile : mêmes nombres avec les tableaux réutilisés', Object.keys(E1).length + ' tableaux gardés');
})();

/* ================================================================== les matières : leur poids en texture, et ce qu’on rend en route */
console.log('--- Matières');
var MX = require('../js/sim/voiture-matieres.js'), THREE = require('../vendor/three.min.js');
function matieres(qualite) {
  var envois = {}, fermees = 0, toiles = [], etats = {}, num = 1, ici = 0;
  var gl = new Proxy({}, { get: function (o, k) {
    if (typeof k !== 'string') return undefined; if (k === k.toUpperCase()) return k;
    return function () { var a = arguments; if (k === 'createTexture') return num++; if (k === 'texStorage3D') etats[ici] = [a[3], a[5], a[1]]; if (k === 'texSubImage3D') { envois[ici] = (envois[ici] || 0) + 1; if (a[5] !== etats[ici][0] || a[10].width !== etats[ici][0]) throw new Error('image de travers : ' + a[10].width); } return null; };
  } });
  var renderer = { getContext: function () { return gl; }, capabilities: { getMaxAnisotropy: function () { return 4; } }, properties: { get: function () { return {}; }, remove: function () {} }, state: { activeTexture: function () {}, bindTexture: function (T, id) { ici = id; }, unbindTexture: function () {} } };
  globalThis.document = { createElement: function () { var c = { width: 0, height: 0, getContext: function () { return { drawImage: function () {} }; } }; toiles.push(c); return c; } };
  return MX.creer({ THREE: THREE, renderer: renderer, monde: { uniformes: {}, glsl: {} }, qualite: qualite, image: function () { return Promise.resolve({ width: 512, height: 512, close: function () { fermees++; } }); } }).then(function (mx) {
    delete globalThis.document;
    return { mo: mx.octets() / 1e6, fermees: fermees, images: MX.NOMS.length * 2, envois: envois, toiles: toiles.filter(function (c) { return c.width || c.height; }).length, niveaux: Object.keys(etats).every(function (k) { return etats[k][2] === Math.log(etats[k][0]) / Math.LN2 + 1; }) };
  });
}
/* La vraie pièce, arrêtée au plus dense de Monaco, sur une réserve factice qui compte. Pleine, elle rend et réécrit sans fin les mêmes morceaux : le jeu attend la carte graphique presque à chaque image */
function arret(qualite, x, z, rayon, image, suite) {             // image : la photo du sol demandée ; suite(p, tour) : ce que l’on regarde encore avant de tout rendre
  function rien() {}
  var ecrits = 0, unis = new Proxy({}, { get: function (o, k) { if (!o[k]) { o[k] = { value: new THREE.Vector4(0, 0, 0, 1) }; o[k].value.r = o[k].value.g = o[k].value.b = 0; } return o[k]; } });
  var pinceau = new Proxy(rien, { get: function () { return pinceau; }, apply: function () { return pinceau; }, set: function () { return true; } });
  var mx = { nuanceur: function () { return new THREE.ShaderMaterial(); }, maj: rien, tunnel: rien, octets: function () { return 0; }, uniformes: unis, eau: {}, tableau: function () { return { tex: { dispose: rien }, octets: 0, envoyer: rien, detruire: rien }; },
    reserve: function (p) { var R2 = { attributs: {}, indices: new THREE.BufferAttribute(new Uint32Array(3), 1), octets: 0, ecrire: function () { ecrits++; }, indicer: rien }, k; for (k in p.attributs) R2.attributs[k] = new THREE.BufferAttribute(new Float32Array(4), 4); return R2; } };
  var renderer = { getContext: function () { return new Proxy({}, { get: function (o, k) { return typeof k === 'string' && k !== k.toUpperCase() ? rien : k; } }); }, capabilities: { getMaxAnisotropy: function () { return 4; } }, info: { render: { frame: 0 } }, properties: { get: function () { return {}; } }, state: { bindTexture: rien } };
  globalThis.document = { createElement: function () { return { width: 0, height: 0, getContext: function () { return pinceau; } }; } };
  return Promise.resolve(P.creer({ THREE: THREE, route: r, renderer: renderer, scene: new THREE.Scene(), monde: { uniformes: unis, glsl: {}, hauteur: function () { return 0; } }, qualite: qualite, matieres: mx, image: image || function () { return Promise.reject(new Error('pas de photo ici')); } })).then(function (p) {
    var page = globalThis.document; delete globalThis.document;
    var cam = new THREE.PerspectiveCamera(60, 844 / 390, 0.2, 6000), lu = r.nouveau(), i;
    Object.keys(S).forEach(function (c) { p.poser(c, S[c]); });
    r.proche(x, z, 1e3, lu, { t: -1, i: 0 }); cam.position.set(x, lu.y + 1.4, z);
    return p.preparer(x, z, lu.y).then(function () {
      for (i = 0; i < 120; i++) p.maj(1 / 60, cam, lu, 0);
      ecrits = 0; for (i = 0; i < 240; i++) p.maj(1 / 60, cam, lu, 0);
      var e = p.stats(), absentes = p.interne.manque(x, z, rayon) % 100;            // les tuiles du sol comptent par cent
      function rend() { delete globalThis.document; p.detruire(); }
      if (suite) { globalThis.document = page; return suite(p, function () { p.maj(1 / 60, cam, lu, 0); }).then(function (v) { rend(); return v; }, function (err) { rend(); throw err; }); }
      rend();
      return { ecrits: ecrits, absentes: absentes, dit: qualite + ' : ' + e.sommets + ' sommets sur ' + e.reserve[0] + ', ' + ecrits + ' écritures en 4 s, ' + absentes + ' routes absentes à moins de ' + rayon + ' m' };
    });
  });
}
Promise.all([]).then(function () { return matieres('normale'); }).then(function (n) {
  return matieres('eco').then(function (e) { return matieres('haute').then(function (h) {
    verifie(n.mo < 21.5 && e.mo < 9 && h.mo < 34, 'poids des matières tenu', [e.mo, n.mo, h.mo].map(function (x) { return rond(x, 1); }).join(' / ') + ' Mo en eco, normale, haute');
    verifie([n, e, h].every(function (q) { return q.fermees === q.images && !q.toiles && q.niveaux; }), 'chaque image est refermée, chaque toile rendue, jusqu’au dernier niveau de réduction', n.fermees + ' images sur ' + n.images);
  }); });
}).catch(function (e) { verifie(false, 'matières', e && e.stack); }).then(function () {
  console.log('--- Place en mémoire, au plus dense de Monaco');
  return arret('normale', 17258, -9394, 1350);
}).then(function (n) {
  return arret('haute', 17157, -9338, 1350).then(function (h) { return arret('eco', 17404, -9550, 700).then(function (e) {
    verifie(!n.ecrits && !n.absentes && !h.ecrits && !h.absentes, 'à l’arrêt, tout ce qui se voit tient dans la réserve : plus rien à réécrire', n.dit + ' ; ' + h.dit);
    verifie(!e.ecrits && !e.absentes, 'en « eco », seules les routes du lointain manquent', e.dit);
  }); });
}).catch(function (e) { verifie(false, 'réserve de sommets', e && e.stack); }).then(function () {
  console.log('--- Une photo du sol que le réseau refuse');
  var demandes = 0, venues = 0, coupe = true, avance = 0, vraie = performance.now;
  performance.now = function () { return vraie.call(performance) + avance; };
  return arret('eco', 17404, -9550, 700, function () { demandes++; return coupe ? Promise.reject(new Error('réseau coupé')) : Promise.resolve({ width: 512, height: 512, close: function () { venues++; } }); }, function (p, tour) {
    function images(n) { return n ? new Promise(function (oui) { tour(); setImmediate(oui); }).then(function () { return images(n - 1); }) : Promise.resolve(); }
    var n = [];
    return images(150).then(function () { n.push(demandes); return images(60); }).then(function () { n.push(demandes); avance += 21000; return images(60); }).then(function () { n.push(demandes); return images(60); })
      .then(function () { n.push(demandes); coupe = false; avance += 21000; return images(400); }).then(function () { n.push(demandes, venues); return n; });
  }).then(function (n) {
    var tuiles = n[2] - n[1];                                      // une demande par morceau de sol, vingt secondes après
    verifie(n[0] > 0 && n[1] === n[0], 'refusée quatre fois : on ne la redemande pas à chaque image', n[0] + ' demandes, puis ' + (n[1] - n[0]));
    verifie(tuiles > 0 && n[0] === 4 * tuiles && n[3] === n[2], '… mais une fois toutes les vingt secondes', tuiles + ' morceaux de sol, ' + (n[3] - n[2]) + ' demande de trop');
    verifie(n[4] - n[3] === tuiles && n[5] === tuiles, '… et le réseau revenu, le sol retrouve ses photos', n[5] + ' photos sur ' + tuiles);
  });
}).catch(function (e) { verifie(false, 'photo du sol redemandée', e && e.stack); }).then(function () {
  /* elle est venue, mais ne va pas (abîmée, d’une autre version, absente du site) : la redemander toutes les vingt secondes coûterait trois mégaoctets par minute */
  var demandes = 0, avance = 0, vraie = performance.now;
  performance.now = function () { return vraie.call(performance) + avance; };
  return arret('eco', 17404, -9550, 700, function () { demandes++; var e = new Error('illisible'); e.code = ['abime', 'change', 'absent'][demandes % 3]; return Promise.reject(e); }, function (p, tour) {
    function images(n) { return n ? new Promise(function (oui) { tour(); setImmediate(oui); }).then(function () { return images(n - 1); }) : Promise.resolve(); }
    var n = [];
    return images(150).then(function () { n.push(demandes); avance += 21000; return images(60); }).then(function () { avance += 21000; return images(60); }).then(function () { n.push(demandes); return n; });
  }).then(function (n) { performance.now = vraie; verifie(n[0] > 0 && n[1] === n[0], 'une photo du sol qui arrive mauvaise : quatre essais, puis plus rien', n.join(' puis ')); });
}).catch(function (e) { verifie(false, 'photo du sol mauvaise', e && e.stack); }).then(function () {
  console.log('\n' + ok + ' contrôles réussis, ' + rates.length + ' ratés, ' + rond((Date.now() - T0) / 1000, 1) + ' s');
  if (rates.length) { console.log('RATÉS : ' + rates.join(' ; ')); process.exit(1); }
});
