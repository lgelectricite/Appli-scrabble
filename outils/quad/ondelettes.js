/*
 * Crampons : codeur du relief laser (Node). Le décodeur est js/sim/quad-relief.js ; les contextes viennent de lui, il n’y a qu’un modèle.
 *
 *   node outils/quad/ondelettes.js coder <hauteurs.f32> <n> <classes.u8 | -> <sortie.bin> '{"pas":[0.08,0.16,0.3,0.3], "unite":0.01, …}'
 *        hauteurs.f32 : n × n nombres Float32 petit-boutistes ; classes.u8 : une case de 16 m par octet (0 = le plus fin … 3)
 *   node outils/quad/ondelettes.js decoder <fichier.bin> <sortie.f32>
 *
 * Options : pas (m, par classe), unite (m), niveaux, biais (retrait du centre des cases), gain (pas relatif par niveau), lambda (prix d’un bit, en carrés
 * de pas : un petit coefficient isolé, cher à dire et presque sans effet, est mis à zéro ; 0 : arrondi simple à zone morte, « zoneMorte »).
 */
'use strict';
var fs = require('fs'), path = require('path');
var QR = require(path.join(__dirname, '..', '..', 'js', 'sim', 'quad-relief.js')), P = QR._pour;
var AL = P.K[0], BE = P.K[1], GA = P.K[2], DE = P.K[3], KA = P.K[4];

/* ------------------------------------------------------------------ transformation directe, sur place */
function vertical(F, n, m, s, e, w) {
  var j, x, p, i = s * n, b, c;
  for (j = e; j < m; j += 2) {
    p = j * i; b = j === 0 ? p + i : p - i; c = j === m - 1 ? p - i : p + i;
    for (x = 0; x < n; x += s) F[p + x] += w * (F[b + x] + F[c + x]);
  }
}
function horizontal(F, n, m, s) {
  var j, x, p, f, d = 2 * s;
  for (j = 0; j < m; j++) {
    p = j * s * n; f = p + (m - 1) * s;
    for (x = p + s; x < f; x += d) F[x] += AL * (F[x - s] + F[x + s]);
    F[p] += 2 * BE * F[p + s]; F[f] += 2 * BE * F[f - s]; for (x = p + d; x < f; x += d) F[x] += BE * (F[x - s] + F[x + s]);
    for (x = p + s; x < f; x += d) F[x] += GA * (F[x - s] + F[x + s]);
    F[p] += 2 * DE * F[p + s]; F[f] += 2 * DE * F[f - s]; for (x = p + d; x < f; x += d) F[x] += DE * (F[x - s] + F[x + s]);
    for (x = p; x <= f; x += d) F[x] *= KA;
    for (x = p + s; x < f; x += d) F[x] /= KA;
  }
}
function directe(F, n, niveaux) {
  var l, s, m, j, x, w;
  for (l = 0; l < niveaux; l++) {
    s = 1 << l; m = ((n - 1) >> l) + 1;
    horizontal(F, n, m, s);
    vertical(F, n, m, s, 1, AL); vertical(F, n, m, s, 0, BE); vertical(F, n, m, s, 1, GA); vertical(F, n, m, s, 0, DE);
    for (j = 0; j < m; j++) { w = j & 1 ? 1 / KA : KA; for (x = 0; x < n; x += s) F[j * s * n + x] *= w; }
  }
}

/* ------------------------------------------------------------------ codeur arithmétique (retenue différée) */
function Codeur(contextes) {
  this.a = new Uint16Array(contextes).fill(32768); this.b = new Uint16Array(contextes).fill(32768);
  this.r = 0x7FFFFFFF; this.bas = 0; this.reserve = -1; this.attente = 0; this.s = Buffer.alloc(1 << 20); this.n = 0; this.cout = 0;
}
Codeur.prototype.sort = function (o) { if (this.n === this.s.length) this.s = Buffer.concat([this.s, Buffer.alloc(this.s.length)]); this.s[this.n++] = o & 255; };
Codeur.prototype.decale = function () {
  var ret = this.bas >= 0x80000000 ? 1 : 0;
  if (this.bas < 0x7F800000 || ret) {
    if (this.reserve >= 0) this.sort(this.reserve + ret);
    for (; this.attente > 0; this.attente--) this.sort(255 + ret);
    this.reserve = (this.bas >>> 23) & 255;
  } else this.attente++;
  this.bas = (this.bas & 0x7FFFFF) * 256;
};
Codeur.prototype.bit = function (i, v) {
  var a = this.a[i], b = this.b[i], g = (this.r >>> 15) * (((a + b) >>> 2) || 1);
  if (!v) { this.r = g; this.a[i] = a + ((65535 - a) >> 4); this.b[i] = b + ((65535 - b) >> 7); }
  else { this.bas += g; this.r -= g; this.a[i] = a - (a >> 4); this.b[i] = b - (b >> 7); }
  while (this.r < 0x800000) { this.r = this.r * 256; this.decale(); }
  return v;
};
Codeur.prototype.fin = function () {
  var k, o, av = 0;
  for (k = 0; k < 5; k++) this.decale();
  o = Buffer.alloc(this.n + 1);
  for (k = 0; k < this.n; k++) { o[k] = ((av & 1) << 7) | (this.s[k] >> 1); av = this.s[k]; }      /* un zéro en tête : le lecteur tient en 31 bits */
  o[k] = (av & 1) << 7;
  while (o.length > 4 && o[o.length - 1] === 0) o = o.subarray(0, o.length - 1);
  return o;
};

/* ------------------------------------------------------------------ arrondi au meilleur rapport entre l’écart et le prix */
function entropies(Q, n, niveaux, prix) {
  /* prix en bits de 0, 1, 2, 3, 4 et de chaque pas au-delà, par groupe de bandes et par rang d’activité, d’après les valeurs déjà rangées dans Q */
  var N = P.CASES, c = new Float64Array(12 * N * 5).fill(0.4), t = new Float64Array(12 * N).fill(2), g, k, s, i;
  explorer(Q, n, niveaux, function (b, u) { t[b]++; c[b * 5 + (u > 4 ? 4 : u)]++; });
  for (g = 0; g < 12 * N; g++) {
    s = t[g];
    for (k = 0; k < 5; k++) prix[g * 5 + k] = -Math.log(c[g * 5 + k] / s) / Math.LN2 + (k ? 1 : 0);
    for (i = 1; i < 5; i++) if (prix[g * 5 + i] < prix[g * 5 + i - 1] && i > 1) prix[g * 5 + i] = Math.min(prix[g * 5 + i], prix[g * 5 + i - 1]);
  }
}
/* parcourt les coefficients dans l’ordre du codeur ; voir(case, valeur absolue, position, niveau) peut changer Q[position] */
function explorer(Q, n, niveaux, voir) {
  var lv, o, i, j, A = Math.abs, N = P.CASES;
  for (lv = niveaux - 1; lv >= 0; lv--) for (o = 0; o < 3; o++) {
    var s = 1 << lv, k = (n - 1) >> (lv + 1), l = o === 1 ? k + 1 : k, h = o === 0 ? k + 1 : k, w = P.POIDS[lv > 2 ? 2 : lv][o], d = 2 * s, D = d * n, pa = lv < niveaux - 1;
    var kp = k >> 1, lp = o === 1 ? kp + 1 : kp, hp = o === 0 ? kp + 1 : kp, base = ((lv > 3 ? 3 : lv) * 3 + o) * N;
    for (j = 0; j < h; j++) for (i = 0; i < l; i++) {
      var y = (o === 0 ? 2 * j : 2 * j + 1) * s, x = (o === 1 ? 2 * i : 2 * i + 1) * s, p = y * n + x, e = 0;
      if (i > 0) e += w[0] * A(Q[p - d]);
      if (i > 1) e += w[4] * A(Q[p - 2 * d]);
      if (j > 0) { e += w[1] * A(Q[p - D]); if (i > 0) e += w[2] * A(Q[p - D - d]); if (i < l - 1) e += w[3] * A(Q[p - D + d]); if (j > 1) e += w[5] * A(Q[p - 2 * D]); }
      if (pa) {
        var ip = i >> 1, jp = j >> 1, q = (o === 0 ? 2 * jp : 2 * jp + 1) * d * n + (o === 1 ? 2 * ip : 2 * ip + 1) * d;
        if (ip < lp && jp < hp) e += w[6] * A(Q[q]);
        if (jp < hp) { if (ip > 0) e += w[7] * A(Q[q - 2 * d]); if (ip < lp - 1) e += w[7] * A(Q[q + 2 * d]); }
        if (ip < lp) { if (jp > 0) e += w[7] * A(Q[q - 2 * D]); if (jp < hp - 1) e += w[7] * A(Q[q + 2 * D]); }
      }
      if (o > 0 && i < k) e += w[8] * A(Q[2 * j * D / 2 + (2 * i + 1) * s]);
      if (o > 1) e += w[9] * A(Q[(2 * j + 1) * s * n + 2 * i * s]);
      voir(base + P.RANG[e > 2047 ? 2047 : e], A(Q[p]), p, lv);
    }
  }
}

/* ------------------------------------------------------------------ un fichier */
function coder(h, n, cl, o) {
  var niveaux = o.niveaux || 9, biais = o.biais === undefined ? -0.04 : o.biais, zm = o.zoneMorte === undefined ? 0.62 : o.zoneMorte, gain = o.gain || [];
  var F = new Float32Array(h), i, j, k, l, s = 1 << niveaux, mn = 1e9, mx = -1e9;
  for (i = 0; i < h.length; i++) { if (h[i] < mn) mn = h[i]; if (h[i] > mx) mx = h[i]; }
  directe(F, n, niveaux);
  var pas = new Float64Array(niveaux * 8);
  for (l = 0; l < niveaux; l++) for (j = 0; j < 4; j++) pas[l * 8 + j] = Math.fround((l < 3 ? o.pas[j] : o.pas[0]) * (gain[l] || 1));
  k = ((n - 1) >> niveaux) + 1;
  var gros = new Int32Array(k * k), qg = pas[(niveaux - 1) * 8], moyB = 0;
  for (j = 0; j < k; j++) for (i = 0; i < k; i++) moyB += F[(j * n + i) * s] / k / k;
  moyB = Math.fround(moyB);
  for (j = 0; j < k; j++) for (i = 0; i < k; i++) gros[j * k + i] = Math.round((F[(j * n + i) * s] - moyB) / qg);
  var nc = ((n - 1) >> 4) + 1;
  cl = cl || new Uint8Array(nc * nc);
  var Q = new Int32Array(n * n);
  for (l = 0; l < niveaux; l++) {
    var S = 1 << l, y, x, q, v, u;
    for (y = 0; y < n; y += S) for (x = 0; x < n; x += S) {
      if (!((x / S) & 1) && !((y / S) & 1)) continue;
      q = pas[l * 8 + (l < 3 ? cl[(y >> 4) * nc + (x >> 4)] : 0)]; v = F[y * n + x]; u = Math.floor(Math.abs(v) / q + 1 - zm);
      Q[y * n + x] = v < 0 ? -u : u;
    }
  }
  if (o.lambda) {
    var prix = new Float64Array(12 * P.CASES * 5), tour, L = o.lambda, m1 = 0, n1 = 0;
    for (tour = 0; tour < 2; tour++) {
      entropies(Q, n, niveaux, prix);
      m1 = n1 = 0;
      explorer(Q, n, niveaux, function (b, avant, p, lv) {
        var yy = (p / n) | 0, xx = p - yy * n, q = pas[lv * 8 + (lv < 3 ? cl[(yy >> 4) * nc + (xx >> 4)] : 0)], r = Math.abs(F[p]) / q, t = Math.floor(r + 0.5 + biais), mieux = 0, c, m = 1e9, u;
        for (u = t > 0 ? t - 1 : 0; u <= t; u++) {
          c = r - (u ? u - biais : 0); c = c * c + L * (u < 5 ? prix[b * 5 + u] : prix[b * 5 + 4] + (u - 4) * 0.7);
          if (c < m) { m = c; mieux = u; }
        }
        if (t > 1 && L * prix[b * 5] + r * r < m) mieux = 0;
        if (mieux) { m1 += r - mieux; n1++; }
        Q[p] = F[p] < 0 ? -mieux : mieux;
      });
      biais = Math.fround(-m1 / Math.max(1, n1));
    }
  }
  var T = { n: n, niveaux: niveaux, classes: cl, nc: nc, pas: pas, biais: biais }, C = new Codeur(P.NCTX);
  P.classes(C, P.NCTX - 64, nc, cl);
  var pc = new P.Parcours(C, T, null, Q);
  while (pc.rangee());
  var flux = C.fin();
  /* en-tête */
  var unite = Math.fround(o.unite || 0.01), zero = Math.fround((mn + mx) / 2);
  var t = Buffer.alloc(4 + 4 + 16 + niveaux * 16 + k * k * 4 + 4), p = 0;
  t.write('GQR1', 0, 'latin1'); t.writeUInt16LE(n, 4); t.writeUInt8(niveaux, 6); t.writeUInt8(4, 7); p = 8;
  t.writeFloatLE(unite, p); t.writeFloatLE(zero, p + 4); t.writeFloatLE(biais, p + 8); t.writeFloatLE(moyB, p + 12); p += 16;
  for (l = 0; l < niveaux; l++) for (j = 0; j < 4; j++, p += 4) t.writeFloatLE(pas[l * 8 + j], p);
  for (i = 0; i < k * k; i++, p += 4) t.writeInt32LE(gros[i], p);
  /* la somme de contrôle est celle de ce que le décodeur rend : on décode donc une première fois */
  var b = Buffer.concat([t, flux]);
  b.writeUInt32LE(P.brut(versTampon(b)).somme, p);
  return b;
}
function versTampon(b) { return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
module.exports = { coder: coder, versTampon: versTampon, directe: directe, Codeur: Codeur };

if (require.main === module) {
  var a = process.argv, f32 = function (f) { var b = fs.readFileSync(f); return new Float32Array(versTampon(b)); }, r, i;
  if (a[2] === 'coder') {
    var h = f32(a[3]), n = +a[4], cl = a[5] === '-' ? null : new Uint8Array(fs.readFileSync(a[5])), o = JSON.parse(a[7] || '{}'), t0 = Date.now();
    var b = coder(h, n, cl, o), t1 = Date.now();
    fs.writeFileSync(a[6], b);
    r = QR.toutDeSuite(versTampon(b));
    var t2 = Date.now(), e, s = 0, m = 0;
    for (i = 0; i < h.length; i++) { e = r.zero + r.h[i] * r.unite - h[i]; s += e * e; if (Math.abs(e) > m) m = Math.abs(e); }
    console.log(JSON.stringify({ octets: b.length, ecart: +(Math.sqrt(s / h.length) * 100).toFixed(2), max: +(m * 100).toFixed(1), codage: t1 - t0, decodage: t2 - t1 }));
  } else if (a[2] === 'decoder') {
    r = QR.toutDeSuite(versTampon(fs.readFileSync(a[3])));
    var f = new Float32Array(r.h.length);
    for (i = 0; i < f.length; i++) f[i] = r.zero + r.h[i] * r.unite;
    fs.writeFileSync(a[4], Buffer.from(f.buffer));
    console.log(JSON.stringify({ n: r.n, unite: r.unite, zero: r.zero }));
  }
}
