/*
 * Crampons : codeur de la haute finesse du sol (Node) : relief à 50 cm et natures à 1 m, data/quad/cartes/<id>-fin.bin (docs/JEU-QUAD.md, § 3.4).
 * Le décodeur est js/sim/quad-relief.js (§ 5) ; les contextes viennent de lui.
 *
 *   node outils/quad/relief-fin.js coder <hauteurs50.f32> <base-relief.bin> <classes.u8> <natures.u8> <sortie.bin> '{"pas":[[0,0,0],[2,2,3], …], "unite":0.01, "lambda":0.12}'
 *        hauteurs50.f32 : 5 121² nombres Float32 petit-boutistes, un nœud tous les 50 cm ; classes.u8 : une case de 8 m par octet (321²) ; natures.u8 : 2 561² nœuds à 1 m
 *        pas : pour chacune des huit classes, le pas des nœuds pairs, celui des nœuds intercalés, celui des centres, en unités (0 : la prévision suffit ; classe 0 : rien)
 *   node outils/quad/relief-fin.js decoder <base-relief.bin> <fin.bin> <hauteurs50.f32> [<natures.u8>]
 *
 * Ce que l’on code est l’écart entre les hauteurs voulues et la prévision tirée de la base DÉCODÉE : l’erreur de la base ne s’ajoute pas.
 */
'use strict';
var fs = require('fs'), path = require('path');
var DEPOT = process.env.QUAD_RELIEF || path.join(__dirname, '..', '..', 'js', 'sim', 'quad-relief.js');
var QR = require(DEPOT), F = QR._fin, OND = require(path.join(__dirname, 'ondelettes.js'));
var CAS = F.CAS, CTX = F.CTX, SYMB = F.SYMB, FORT = F.FORT, ACT = F.ACT, ECH = SYMB - 1;
var RG = new Uint8Array(256);
(function () { for (var i = 0, k = 0; i < 256; i++) { while (k < ACT.length && i >= ACT[k]) k++; RG[i] = k; } })();

/* prévision du § 3.4 : les nœuds de la base, puis (−1, 9, 9, −1) / 16 entre eux, axe par axe, bords recopiés ; h en Float32Array m × m → n × n */
function monter(h, m) {
  var n = 2 * m - 1, H = new Float32Array(n * n), i, j, p, a, b, c, d;
  for (j = 0; j < m; j++) {
    p = 2 * j * n;
    for (i = 0; i < m; i++) H[p + 2 * i] = h[j * m + i];
    for (i = 0; i < m - 1; i++) { a = h[j * m + (i ? i - 1 : 0)]; b = h[j * m + i]; c = h[j * m + i + 1]; d = h[j * m + (i + 2 < m ? i + 2 : m - 1)]; H[p + 2 * i + 1] = (9 * (b + c) - a - d) / 16; }
  }
  for (j = 0; j < m - 1; j++) {
    a = 2 * (j ? j - 1 : 0) * n; b = 2 * j * n; c = b + 2 * n; d = 2 * (j + 2 < m ? j + 2 : m - 1) * n; p = b + n;
    for (i = 0; i < n; i++) H[p + i] = (9 * (H[b + i] + H[c + i]) - H[a + i] - H[d + i]) / 16;
  }
  return H;
}
function hauteurs(r) { var f = new Float32Array(r.h.length), i; for (i = 0; i < f.length; i++) f[i] = r.zero + r.h[i] * r.unite; return f; }

/*
 * Parcourt les nœuds dans l’ordre du décodeur et choisit chaque valeur au meilleur rapport entre l’écart et le prix. X : écart voulu, en unités (Float32Array n × n) ;
 * prix : bits par contexte et par symbole (null : arrondi simple) ; dire(contexte × SYMB + symbole, valeur brute ou −1) ; e : valeurs rendues (Int8Array), ou null.
 */
function parcours(X, n, cl, nb, pas, lambda, prix, dire, e) {
  var m = (n + 1) >> 1, L = m + 4, nouvelle = function () { return new Int32Array(L); }, P = [nouvelle(), nouvelle(), nouvelle(), nouvelle()], H = [nouvelle(), nouvelle(), nouvelle()], V;
  var aP = [nouvelle(), nouvelle()], aH = [nouvelle(), nouvelle(), nouvelle()], aV = nouvelle(), aD = nouvelle(), r, k, i, c, q, lb, o, y, v, g, h, u, w, z, vv, dd, mag = 0;
  function borne(v) { return v > 127 ? 127 : v < -127 ? -127 : v; }
  function cout(ctx, d) { var s = d === 0 ? 0 : d > 0 ? 2 * d - 1 : -2 * d; return s >= ECH ? prix[ctx * SYMB + ECH] + 8 : prix[ctx * SYMB + s]; }
  function noeud(x, pr, q, ctx) {
    var a = (x - pr) / q, haut = Math.min(127, Math.floor((127 - pr) / q)), bas = Math.max(-128, Math.ceil((-127 - pr) / q)), d = Math.round(a), mieux, t, j, s, but;
    if (d > haut) d = haut; if (d < bas) d = bas;
    if (!prix) { if (Math.abs(a) < .6) d = 0; }
    else {
      mieux = d; but = (a - d) * (a - d) + lambda * cout(ctx, d);
      for (j = 0; j < 2 && d !== 0; j++) { t = j ? 0 : d > 0 ? d - 1 : d + 1; s = (a - t) * (a - t) + lambda * cout(ctx, t); if (s < but) { but = s; mieux = t; } }
      d = mieux;
    }
    s = d === 0 ? 0 : d > 0 ? 2 * d - 1 : -2 * d;
    if (s >= ECH) dire(ctx * SYMB + ECH, d + 128); else dire(ctx * SYMB + s, -1);
    mag = d < 0 ? -d : d; if (mag > FORT) mag = FORT;
    return pr + d * q;
  }
  for (r = 0; r < n + 2; r += 2) {
    P.push(P.shift()); H.push(H.shift()); aP.push(aP.shift()); aH.push(aH.shift());
    if (r < n) {
      u = P[3]; v = P[2]; w = aP[1]; z = aP[0]; lb = (r >> 4) * nb; o = r * n; w.fill(0); u.fill(0); u[1] = v[2];
      for (k = 0; k < m; k++) {
        c = cl[lb + (k >> 3)]; if (!c) continue; i = k + 2;
        u[i] = noeud(X[o + 2 * k], (5 * (u[i - 1] + v[i]) - v[i - 1] + 8) >> 4, pas[c][0], RG[3 * (w[i - 1] + z[i]) + z[i - 1] + z[i + 1] + w[i - 2]]); w[i] = mag;
      }
      u[1] = u[0] = u[2]; u[m + 2] = u[m + 3] = u[m + 1];
      if (r === 0) { P[0].set(u); P[1].set(u); P[2].set(u); }
      h = H[2]; g = aH[2]; z = aH[1]; h.fill(0); g.fill(0);
      for (k = 0; k < m - 1; k++) {
        c = cl[lb + (k >> 3)]; if (!c) continue; i = k + 2; q = pas[c][1];
        h[i] = borne((9 * (u[i] + u[i + 1]) - u[i - 1] - u[i + 2] + 8) >> 4);
        if (q) { h[i] = noeud(X[o + 2 * k + 1], h[i], q, CAS + RG[w[i] + w[i + 1] + 3 * (g[i - 1] + z[i]) + z[i - 1] + z[i + 1]]); g[i] = mag; }
      }
      if (e) for (k = 0; k < m; k++) { e[o + 2 * k] = u[k + 2]; if (k < m - 1) e[o + 2 * k + 1] = h[k + 2]; }
      if (r === 0) { H[0].set(h); H[1].set(h); }
    } else P[3].set(P[2]);
    if (r < 4) continue;
    y = r - 3; o = y * n; lb = (y >> 4) * nb; V = nouvelle(); vv = nouvelle(); dd = nouvelle();
    for (k = 0; k < m; k++) {
      c = cl[lb + (k >> 3)]; if (!c) continue; i = k + 2; q = pas[c][1];
      V[i] = borne((9 * (P[1][i] + P[2][i]) - P[0][i] - P[3][i] + 8) >> 4);
      if (q) { V[i] = noeud(X[o + 2 * k], V[i], q, 2 * CAS + RG[aH[0][i - 1] + aH[0][i] + aH[1][i - 1] + aH[1][i] + 3 * vv[i - 1] + 2 * aV[i]]); vv[i] = mag; }
    }
    for (k = 0; k < m - 1; k++) {
      c = cl[lb + (k >> 3)]; if (!c) continue; i = k + 2; q = pas[c][2];
      v = borne((7 * (V[i] + V[i + 1] + H[0][i] + H[1][i]) - 3 * (P[1][i] + P[1][i + 1] + P[2][i] + P[2][i + 1]) + 8) >> 4);
      if (q) { v = noeud(X[o + 2 * k + 1], v, q, 3 * CAS + RG[2 * (vv[i] + vv[i + 1] + aH[0][i] + aH[1][i] + dd[i - 1] + aD[i])]); dd[i] = mag; }
      if (e) e[o + 2 * k + 1] = v;
    }
    if (e) for (k = 0; k < m; k++) e[o + 2 * k] = V[k + 2];
    aV = vv; aD = dd;
  }
}

/* fréquences entières de somme 2048 ; au moins 1 pour ce qui se rencontre, au plus 2047 */
function frequences(h) {
  var s = 0, t = 0, f = new Int32Array(SYMB), k, a;
  for (k = 0; k < SYMB; k++) s += h[k];
  if (!s) { f[0] = 2047; f[1] = 1; return f; }
  for (k = 0; k < SYMB; k++) if (h[k]) { f[k] = Math.max(1, Math.round(h[k] / s * 2048)); t += f[k]; }
  while (t !== 2048) { for (a = 0, k = 1; k < SYMB; k++) if (f[k] > f[a]) a = k; f[a] += t < 2048 ? 1 : -1; t += t < 2048 ? 1 : -1; }
  for (a = 0; a < SYMB; a++) if (f[a] === 2048) { f[a]--; f[a ? 0 : 1]++; }
  return f;
}

/* rANS : on code à l’envers, le décodeur lit à l’endroit */
function intervalles(suite, bruts, f) {
  var cum = new Int32Array(CTX * SYMB), c, k, t, i, s, j = bruts.length, x = 32768, mots = [];
  for (c = 0; c < CTX; c++) for (k = 0, t = 0; k < SYMB; k++) { cum[c * SYMB + k] = t; t += f[c * SYMB + k]; }
  for (i = suite.length - 1; i >= 0; i--) {
    s = suite[i];
    if (s % SYMB === ECH) { if (x >= 0x800000) { mots.push(x & 65535); x = Math.floor(x / 65536); } x = x * 256 + bruts[--j]; }
    if (x >= f[s] * 0x100000) { mots.push(x & 65535); x = Math.floor(x / 65536); }
    x = Math.floor(x / f[s]) * 2048 + x % f[s] + cum[s];
  }
  mots.push(Math.floor(x / 65536), x & 65535);
  return Uint16Array.from(mots.reverse());
}

function coder(vrai, tamponBase, cl, nat, o) {
  var base = QR.toutDeSuite(tamponBase), m = base.n, n = 2 * m - 1, nb = ((n - 1) >> 4) + 1, unite = Math.fround(o.unite || 0.01), pas = o.pas, i, k, c, t, H = null, prix = null, f, tour, suite, bruts, ns;
  if (vrai.length !== n * n || cl.length !== nb * nb || nat.length !== m * m) throw new Error('tailles');
  var X = monter(hauteurs(base), m), borne = 0;
  for (i = 0; i < X.length; i++) { X[i] = (vrai[i] - X[i]) / unite; if (Math.abs(X[i]) > 127) borne++; }
  for (tour = 0; tour < 4; tour++) {
    H = new Float64Array(CTX * SYMB);
    if (tour < 3) parcours(X, n, cl, nb, pas, o.lambda || 0, prix, function (s) { H[s]++; }, null);
    else {
      /* dernier tour : les fréquences sont celles du tour d’avant, au moins 1 partout où elles pourraient servir */
      suite = new Uint16Array(n * n); bruts = []; ns = 0;
      var e = new Int8Array(n * n);
      parcours(X, n, cl, nb, pas, o.lambda || 0, prix, function (s, b) { suite[ns++] = s; H[s]++; if (b >= 0) bruts.push(b); }, e);
      suite = suite.subarray(0, ns);
    }
    f = new Uint16Array(CTX * SYMB); prix = new Float64Array(CTX * SYMB);
    for (c = 0; c < CTX; c++) {
      t = frequences(H.subarray(c * SYMB, c * SYMB + SYMB)); f.set(t, c * SYMB);
      for (k = 0; k < SYMB; k++) prix[c * SYMB + k] = t[k] ? -Math.log(t[k] / 2048) / Math.LN2 : 13;
    }
  }
  X = null;
  var mots = intervalles(suite, bruts, f);
  /* classes et natures : codeur binaire, mêmes contextes que le lecteur */
  var C = new OND.Codeur(F.NAT), N, ng;
  F.carres(C, nb, Uint8Array.from(cl)); k = C.n;
  N = new F.Natures(C, m, nat);
  for (i = 0; i < m; i++) N.rangee(i, null);
  ng = C.fin();
  /* le fichier */
  var b = Buffer.alloc(F.CORPS + 2 * mots.length + ng.length), p = F.TETE;
  b.write('GQF1', 0, 'latin1'); b.writeUInt16LE(n, 4); b.writeFloatLE(unite, 8); b.writeUInt32LE(QR._pour.entete(tamponBase).somme, 12);
  b.writeUInt32LE(mots.length, 20); b.writeUInt32LE(ng.length, 24);
  for (c = 0; c < 8; c++) for (k = 0; k < 3; k++) b[p++] = (pas[c] || [0, 0, 0])[k];
  for (i = 0; i < f.length; i++, p += 2) b.writeUInt16LE(f[i], p);
  for (i = 0; i < mots.length; i++, p += 2) b.writeUInt16LE(mots[i], p);
  ng.copy(b, p);
  b.writeUInt32LE(F.somme(b, 20, b.length, 0) >>> 0, 16);
  return { octets: b, e: e, detail: { mots: mots.length * 2, classes: k, natures: ng.length - k, symboles: ns, bruts: bruts.length, tropLoin: borne } };
}

module.exports = { coder: coder, monter: monter, hauteurs: hauteurs };

if (require.main === module) {
  var a = process.argv, lis = function (q) { return OND.versTampon(fs.readFileSync(q)); };
  if (a[2] === 'coder') {
    var vrai = new Float32Array(lis(a[3])), tb = lis(a[4]), cl = new Uint8Array(lis(a[5])), nat = new Uint8Array(lis(a[6])), opt = JSON.parse(a[8] || '{}'), t0 = Date.now(), r = coder(vrai, tb, cl, nat, opt), t1 = Date.now(), i;
    var T = OND.versTampon(r.octets), d = new F.Fin(T, QR._pour.entete(tb).somme), t2 = process.cpuUsage(), z;
    while (d.pas());
    t2 = process.cpuUsage(t2); z = d.fin();
    for (i = 0; i < z.e.length; i++) if (z.e[i] !== r.e[i]) throw new Error('le décodeur ne rend pas ce que l’on a codé : nœud ' + i % z.n + ', ' + Math.floor(i / z.n));
    for (i = 0; i < nat.length; i++) if (z.nature[i] !== nat[i]) throw new Error('nature ' + i);
    fs.writeFileSync(a[7], r.octets);
    console.log(JSON.stringify({ octets: r.octets.length, detail: r.detail, codage: t1 - t0, decodage: Math.round((t2.user + t2.system) / 1000) }));
  } else if (a[2] === 'decoder') {
    var q = QR.toutDeSuite(lis(a[3]), lis(a[4])), h = monter(hauteurs(q), q.n), j;
    for (j = 0; j < h.length; j++) h[j] += q.fin.e[j] * q.fin.unite;
    fs.writeFileSync(a[5], Buffer.from(h.buffer));
    if (a[6]) fs.writeFileSync(a[6], Buffer.from(q.fin.nature));
  }
}
