/*
 * Corniche — le paysage au bord des routes : tout ce que js/sim/voiture-paysage.js calcule avant de dessiner.
 * Pas d’écran ici : on vérifie la géométrie bâtie sur les vraies routes (aucun trou, rien sur la chaussée, le sol fin sous le bitume, les tunnels couverts).
 *
 *   node tests/test_voiture_paysage.js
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
        if (z === 0) { if (r.proche(x, zz, y, s, k0) && s.t === t && Math.abs(s.d) < 9) { vus++; h = Math.abs(y - s.y - s.d * s.devers); if (h > ecart) ecart = h; } continue; }
        /* tout ce qui n’est pas à plat : jamais au-dessus d’une chaussée, entre 15 cm et la hauteur d’un camion */
        k0.t = -1; if (!r.proche(x, zz, y, s, k0)) continue;
        w = (s.d < 0 ? s.lg : s.ld) - Math.abs(s.d); h = y - s.y;
        if (w > 0.6 && s.dist < 12 && h > 0.15 && h < 3.6) { nSur++; surRoute[t + '→' + s.t] = 1; }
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
  verifie(nSur < 60 && Object.keys(surRoute).length <= 10, 'rien ne se dresse sur une chaussée', nSur + ' points sur ' + Object.keys(surRoute).join(', '));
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
(function () {
  var n, q = 0, mal = [], e;
  for (n = 0; n < R.nxm.length; n++) if (R.np[n]) { M.carrefour(E, n); q++; e = sain(E); if (e) mal.push(n + ' ' + e); }
  verifie(!mal.length, q + ' carrefours sains', mal.slice(0, 3).join(' ; ') || undefined);
  var b = P.bouches(r), o = P.ouvrages(r), nt = 0; mal = [];
  b.forEach(function (x, i) { M.bouche(E, x); e = sain(E); if (e) mal.push('bouche ' + i + ' ' + e); });
  o.forEach(function (x, i) { if (M.ouvrage(E, x)) { nt++; e = sain(E); if (e) mal.push('ouvrage ' + i + ' ' + e); } });
  verifie(!mal.length && b.length > 40 && nt > 0, b.length + ' bouches de tunnel, ' + nt + ' ouvrages', mal.slice(0, 3).join(' ; ') || undefined);
  M.barrage(E, 100, 20); verifie(!sain(E), 'barrage de déviation');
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
Promise.all([]).then(function () { return matieres('normale'); }).then(function (n) {
  return matieres('eco').then(function (e) { return matieres('haute').then(function (h) {
    verifie(n.mo < 21.5 && e.mo < 9 && h.mo < 34, 'poids des matières tenu', [e.mo, n.mo, h.mo].map(function (x) { return rond(x, 1); }).join(' / ') + ' Mo en eco, normale, haute');
    verifie([n, e, h].every(function (q) { return q.fermees === q.images && !q.toiles && q.niveaux; }), 'chaque image est refermée, chaque toile rendue, jusqu’au dernier niveau de réduction', n.fermees + ' images sur ' + n.images);
  }); });
}).catch(function (e) { verifie(false, 'matières', e && e.stack); }).then(function () {
  console.log('\n' + ok + ' contrôles réussis, ' + rates.length + ' ratés, ' + rond((Date.now() - T0) / 1000, 1) + ' s');
  if (rates.length) { console.log('RATÉS : ' + rates.join(' ; ')); process.exit(1); }
});
