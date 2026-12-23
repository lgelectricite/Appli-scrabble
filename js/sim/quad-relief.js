/*
 * GGgames — Crampons (quads et buggys) : décodeur du relief laser (pur calcul, sans DOM ni WebGL, testé dans Node).
 * Cahier : docs/JEU-QUAD.md, § 3.2. Fabrication : outils/quad/ondelettes.js, qui se sert d’ici pour coder.
 *
 *   GG.sim.quadRelief.decoder(tampon, {surPart(0..1), tranche (ms)}) → Promise<{n, pas:1, unite, zero, h:Int16Array}>
 *                                                      hauteur (m) = zero + h × unite ; rangée par rangée, du nord au sud, d’ouest en est
 *   GG.sim.quadRelief.toutDeSuite(tampon) → le même objet, sans rendre la main (essais, ouvrier)
 *
 * Idées directrices :
 *   — une seule transformation pour toute la carte (2 561 = 5 × 2⁹ + 1 nœuds) : aucun carreau, donc aucun raccord ;
 *   — ondelettes 9/7 par relèvement, faites sur place : un coefficient reste là où il agit (pas 2^niveau), rien n’est recopié ;
 *   — finesse selon le lieu : une petite grille de classes (16 m) dit au décodeur avec quel pas chaque coefficient a été arrondi ;
 *   — codage arithmétique binaire : chaque décision a sa probabilité, tirée des voisins déjà lus, de la bande plus grossière
 *     et des bandes sœurs ; deux mémoires (une vive, une lente) par contexte ;
 *   — toujours le même résultat : seulement des additions et des multiplications en double précision, rangées en Float32Array
 *     (la norme de JavaScript en fixe chaque bit), puis un arrondi ; une somme de contrôle le vérifie ;
 *   — le travail avance rangée par rangée : après chaque tranche de quelques millisecondes, la page reprend la main.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* ================================================================== 1. décodeur arithmétique (31 bits : tout tient dans un entier du moteur) */
  function Lecteur(octets, debut, contextes) {
    this.s = octets; this.p = debut + 4; this.r = 0x7FFFFFFF;
    this.c = (octets[debut] << 24) | (octets[debut + 1] << 16) | (octets[debut + 2] << 8) | octets[debut + 3];
    this.a = new Uint16Array(contextes).fill(32768); this.b = new Uint16Array(contextes).fill(32768);
  }
  Lecteur.prototype.bit = function (i) {
    var a = this.a[i], b = this.b[i], r = this.r, c = this.c, g = (r >>> 15) * (((a + b) >>> 2) || 1), v;
    if (c < g) { r = g; v = 0; this.a[i] = a + ((65535 - a) >> 4); this.b[i] = b + ((65535 - b) >> 7); }
    else { c -= g; r -= g; v = 1; this.a[i] = a - (a >> 4); this.b[i] = b - (b >> 7); }
    while (r < 0x800000) { r <<= 8; c = (c << 8) | this.s[this.p++]; }
    this.r = r; this.c = c;
    return v;
  };

  /* ================================================================== 2. contextes, communs au codeur et au décodeur */
  /* poids (sur 64) des grandeurs voisines : ouest, nord, nord-ouest, nord-est, 2 ouest, 2 nord, parent, voisins du parent, bande sœur 1, bande sœur 2 */
  var POIDS = [
    [[16, 8, 1, 4, 0, 1, 2, 1, 0, 0], [8, 15, 0, 3, 2, 0, 2, 1, 4, 0], [6, 5, 1, 3, 0, 0, 1, 0, 1, 1]],
    [[14, 10, 2, 6, 0, 2, 3, 1, 0, 0], [12, 13, 1, 4, 4, 0, 3, 1, 5, 0], [6, 6, 3, 5, 2, 1, 2, 1, 5, 5]],
    [[11, 11, 2, 6, 1, 3, 4, 2, 0, 0], [13, 10, 3, 5, 5, 0, 3, 2, 3, 0], [7, 6, 4, 6, 1, 1, 3, 1, 5, 5]]
  ];
  var SEUILS = [2, 3, 5, 7, 10, 13, 17, 22, 28, 36, 46, 60, 80, 108, 145, 195, 270, 385, 580];
  var CASES = SEUILS.length + 1, RANG = new Uint8Array(2048);
  (function () { for (var i = 0, k = 0; i < 2048; i++) { while (k < SEUILS.length && i >= SEUILS[k]) k++; RANG[i] = k; } })();
  /* plan des contextes : par groupe de niveaux (4) et par bande (3) : nul ? signe, puis « encore plus grand ? » jusqu’à 14, puis la queue */
  var UNS = 14, PAR_BANDE = CASES + 9 + CASES * 4 + UNS + 32, NCTX = 12 * PAR_BANDE + 64;

  function Bande(l, h) { this.l = l; this.h = h; this.st = l + 4; this.m = new Uint8Array((l + 4) * (h + 4)); this.sg = new Int8Array(l + 4); }

  /*
   * Parcourt tous les coefficients, du plus grossier au plus fin, une rangée par appel de « rangee ». C : lecteur ou codeur (même méthode « bit »).
   * T = {n, niveaux, classes, nc, pas (niveau × classe), biais} ; F : coefficients en place (Float32Array) ; Q : valeurs entières à coder, ou null.
   */
  function Parcours(C, T, F, Q) {
    this.C = C; this.T = T; this.F = F; this.Q = Q;
    this.niveau = T.niveaux - 1; this.o = 0; this.j = 0; this.parents = null; this.bandes = [];
    this.fait = 0; this.total = T.n * T.n;
  }
  Parcours.prototype.rangee = function () {
    var T = this.T, C = this.C, F = this.F, Q = this.Q, n = T.n, lv = this.niveau, o = this.o, j = this.j;
    if (lv < 0) return false;
    var s = 1 << lv, k = (n - 1) >> (lv + 1), l = o === 1 ? k + 1 : k, h = o === 0 ? k + 1 : k;
    if (j === 0) this.bandes[o] = new Bande(l, h);
    var B = this.bandes[o], st = B.st, m = B.m, sg = B.sg, pa = this.parents ? this.parents[o] : null, pm = pa ? pa.m : null, ps = pa ? pa.st : 0;
    var x1 = o > 0 ? this.bandes[0] : null, m1 = x1 ? x1.m : null, s1 = x1 ? x1.st : 0, x2 = o > 1 ? this.bandes[1] : null, m2 = x2 ? x2.m : null, s2 = x2 ? x2.st : 0;
    var w = POIDS[lv > 2 ? 2 : lv][o], w0 = w[0], w1 = w[1], w2 = w[2], w3 = w[3], w4 = w[4], w5 = w[5], w6 = w[6], w7 = w[7], w8 = w[8], w9 = w[9];
    var base = ((lv > 3 ? 3 : lv) * 3 + o) * PAR_BANDE, bS = base + CASES, bG = bS + 9, bU = bG + CASES * 4, bQ = bU + UNS;
    var y = (o === 0 ? 2 * j : 2 * j + 1) * s, x = o === 1 ? 0 : s, ligne = y * n, dx = 2 * s;
    var fin = lv < 3, cl = T.classes, lc = (y >> 4) * T.nc, pas = T.pas, bq = lv * 8, q = pas[bq], biais = T.biais;
    var i, a = (j + 2) * st + 2, b, c, e, v, g, u, t, z, sw = 0, sn;
    for (i = 0; i < l; i++, a++, x += dx) {
      b = a - st;
      e = w0 * m[a - 1] + w1 * m[b] + w2 * m[b - 1] + w3 * m[b + 1] + w4 * m[a - 2] + w5 * m[b - st];
      if (pm) { c = ((j >> 1) + 2) * ps + 2 + (i >> 1); e += w6 * pm[c] + w7 * (pm[c - 1] + pm[c + 1] + pm[c - ps] + pm[c + ps]); }
      if (m1) e += w8 * m1[(j + 2) * s1 + 2 + i];
      if (m2) e += w9 * m2[(j + 2) * s2 + 2 + i];
      g = RANG[e > 2047 ? 2047 : e];
      v = Q ? Q[ligne + x] : 0; u = v < 0 ? -v : v;
      sn = sg[i];
      if (C.bit(base + g, u ? 1 : 0)) {
        z = C.bit(bS + (sw + 1) * 3 + sn + 1, v < 0 ? 1 : 0);
        t = 1;
        if (C.bit(bG + g * 4, u > 1 ? 1 : 0)) {
          t = 2;
          if (C.bit(bG + g * 4 + 1, u > 2 ? 1 : 0)) {
            t = 3;
            if (C.bit(bG + g * 4 + 2, u > 3 ? 1 : 0)) {
              t = 4;
              if (C.bit(bG + g * 4 + 3, u > 4 ? 1 : 0)) { t = 5; while (t < 5 + UNS && C.bit(bU + t - 5, u > t ? 1 : 0)) t++; if (t === 5 + UNS) t += this.queue(bQ, u - t); }
            }
          }
        }
        m[a] = t > 255 ? 255 : t;
        if (F) { if (fin) q = pas[bq + cl[lc + (x >> 4)]]; F[ligne + x] = z ? -(t - biais) * q : (t - biais) * q; }
        sw = sg[i] = z ? -1 : 1;
      } else { sw = sg[i] = 0; }
    }
    this.fait += l;
    if (++this.j >= h) {
      this.j = 0;
      if (++this.o > 2) { this.o = 0; this.parents = this.bandes; this.bandes = []; this.niveau--; }
    }
    return true;
  };
  /* grandes valeurs : longueur en unaire, puis les bits (Elias) */
  Parcours.prototype.queue = function (b, v) {
    var C = this.C, n = 0, k, r = 1;
    v++;
    while (C.bit(b + n, (v >> (n + 1)) > 0 ? 1 : 0)) n++;
    for (k = n - 1; k >= 0; k--) r = (r << 1) | C.bit(b + 20 + (k > 10 ? 10 : k), (v >> k) & 1);
    return r - 1;
  };
  /* petite grille de classes : chaque case se devine d’après ses voisines */
  function classes(C, b, nc, cl) {
    var i, j, k, w, nn, ref, v;
    for (j = 0; j < nc; j++) for (i = 0; i < nc; i++) {
      k = j * nc + i; w = i ? cl[k - 1] : j ? cl[k - nc] : 0; nn = j ? cl[k - nc] : w; ref = (w > 3 ? 3 : w) * 4 + (nn > 3 ? 3 : nn); v = cl[k];
      if (C.bit(b + ref, v !== w ? 1 : 0)) {
        if (nn !== w) { if (!C.bit(b + 16, v !== nn ? 1 : 0)) { cl[k] = nn; continue; } }
        cl[k] = C.bit(b + 17, v & 1) | (C.bit(b + 18, (v >> 1) & 1) << 1);
      } else cl[k] = w;
    }
  }

  /* ================================================================== 3. transformation inverse, sur place, une rangée à la fois */
  var AL = -1.586134342059924, BE = -0.052980118572961, GA = 0.882911075530934, DE = 0.443506852043971, KA = 1.149604398860241;

  /* une rangée (pas s) : échelles puis quatre relèvements */
  function horizontal(F, p, m, s) {
    var d = 2 * s, f = p + (m - 1) * s, x, k = 1 / KA;
    for (x = p; x <= f; x += d) F[x] = F[x] * k;
    for (x = p + s; x < f; x += d) F[x] = F[x] * KA;
    F[p] = F[p] - DE * (F[p + s] + F[p + s]); F[f] = F[f] - DE * (F[f - s] + F[f - s]);
    for (x = p + d; x < f; x += d) F[x] = F[x] - DE * (F[x - s] + F[x + s]);
    for (x = p + s; x < f; x += d) F[x] = F[x] - GA * (F[x - s] + F[x + s]);
    F[p] = F[p] - BE * (F[p + s] + F[p + s]); F[f] = F[f] - BE * (F[f - s] + F[f - s]);
    for (x = p + d; x < f; x += d) F[x] = F[x] - BE * (F[x - s] + F[x + s]);
    for (x = p + s; x < f; x += d) F[x] = F[x] - AL * (F[x - s] + F[x + s]);
  }
  function rangees(F, a, b, c, fin, s, w) { for (; a < fin; a += s, b += s, c += s) F[a] = F[a] - w * (F[b] + F[c]); }
  function echelle(F, a, fin, s, w) { for (; a < fin; a += s) F[a] = F[a] * w; }

  function Inverse(F, n, niveaux) { this.F = F; this.n = n; this.l = niveaux - 1; this.e = 0; this.j = 0; this.fait = 0; this.total = 0; for (var l = 0; l < niveaux; l++) this.total += 6 * (((n - 1) >> l) + 1); }
  /* étapes d’un niveau : 0 échelles verticales, 1 à 4 relèvements verticaux (−δ, −γ, −β, −α), 5 toutes les rangées à l’horizontale */
  Inverse.prototype.rangee = function () {
    var F = this.F, n = this.n, l = this.l;
    if (l < 0) return false;
    var s = 1 << l, m = ((n - 1) >> l) + 1, e = this.e, j = this.j, p = j * s * n, fin = p + n, i = s * n, w;
    if (e === 0) { echelle(F, p, fin, s, j & 1 ? KA : 1 / KA); j++; }
    else if (e === 5) { horizontal(F, p, m, s); j++; }
    else {
      if (j === 0 && (e === 2 || e === 4)) { j = 1; p = i; fin = p + n; }
      w = e === 1 ? DE : e === 2 ? GA : e === 3 ? BE : AL;
      rangees(F, p, j === 0 ? p + i : p - i, j === m - 1 ? p - i : p + i, fin, s, w);
      j += 2;
    }
    this.fait++;
    if (j >= m) { this.j = 0; if (++this.e > 5) { this.e = 0; this.l--; } } else this.j = j;
    return true;
  };

  /* ================================================================== 4. le fichier */
  /*
   * « GQR1 », n u16, niveaux u8, taille des cases de classe (2^x) u8, unite f32, zero f32, biais f32, pas f32 × (niveaux × 4), moyenne f32,
   * nœuds les plus grossiers i32 × (k × k) (au pas de pas[niveaux − 1][0]), somme u32, puis le flux arithmétique.
   */
  function entete(tampon) {
    var d = new DataView(tampon), p = 4, i, j, T = {}, k;
    if (d.getUint32(0, false) !== 0x47515231) throw new Error('relief illisible');
    T.n = d.getUint16(p, true); T.niveaux = d.getUint8(p + 2); p += 4;
    T.unite = d.getFloat32(p, true); T.zero = d.getFloat32(p + 4, true); T.biais = d.getFloat32(p + 8, true); T.moyenne = d.getFloat32(p + 12, true); p += 16;
    T.pas = new Float64Array(T.niveaux * 8);
    for (i = 0; i < T.niveaux; i++) for (j = 0; j < 4; j++, p += 4) T.pas[i * 8 + j] = d.getFloat32(p, true);
    T.nc = ((T.n - 1) >> 4) + 1; T.classes = new Uint8Array(T.nc * T.nc);
    k = ((T.n - 1) >> T.niveaux) + 1; T.k = k; T.gros = new Int32Array(k * k);
    for (i = 0; i < k * k; i++, p += 4) T.gros[i] = d.getInt32(p, true);
    T.somme = d.getUint32(p, true); T.debut = p + 4;
    return T;
  }

  function Travail(tampon) {
    var T = this.T = entete(tampon), n = T.n, i, j, s = 1 << T.niveaux;
    this.F = new Float32Array(n * n); this.C = new Lecteur(new Uint8Array(tampon), T.debut, NCTX);
    classes(this.C, NCTX - 64, T.nc, T.classes);
    for (j = 0; j < T.k; j++) for (i = 0; i < T.k; i++) this.F[(j * n + i) * s] = T.gros[j * T.k + i] * T.pas[(T.niveaux - 1) * 8] + T.moyenne;
    this.P = new Parcours(this.C, T, this.F, null); this.I = null; this.h = null; this.j = 0; this.a = 1; this.b = 0;
  }
  /* un petit pas ; faux quand tout est fini */
  Travail.prototype.pas = function () {
    if (this.P) { if (!this.P.rangee()) { this.P = null; this.C = null; this.I = new Inverse(this.F, this.T.n, this.T.niveaux); } return true; }
    if (this.I) { if (!this.I.rangee()) { this.I = null; this.h = new Int16Array(this.T.n * this.T.n); } return true; }
    var n = this.T.n, F = this.F, h = this.h, k = this.j * n, f = k + n, z = this.T.zero, u = 1 / this.T.unite, a = this.a, b = this.b, v;
    if (this.j >= n) return false;
    for (; k < f; k++) { v = Math.floor((F[k] - z) * u + 0.5); v = v < -32768 ? -32768 : v > 32767 ? 32767 : v; h[k] = v; a = (a + (v & 65535)) % 65521; b = (b + a) % 65521; }
    this.a = a; this.b = b; this.j++;
    return true;
  };
  Travail.prototype.part = function () { return this.P ? 0.72 * this.P.fait / this.P.total : this.I ? 0.72 + 0.2 * this.I.fait / this.I.total : 0.92 + 0.08 * this.j / this.T.n; };
  Travail.prototype.fin = function () {
    var T = this.T;
    if ((((this.b << 16) | this.a) >>> 0) !== T.somme) throw new Error('relief abîmé');
    this.F = null;
    return { n: T.n, pas: 1, unite: T.unite, zero: T.zero, h: this.h };
  };

  function maintenant() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
  /* rendre la main sans attendre : un message à soi-même (setTimeout imposerait 4 ms à chaque fois) */
  function ceder(f) {
    if (typeof setImmediate === 'function') { setImmediate(f); return; }
    if (typeof MessageChannel === 'function') { var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0); return; }
    setTimeout(f, 0);
  }

  function decoder(tampon, options) {
    var o = options || {}, tranche = o.tranche || 8;
    return new Promise(function (ok, non) {
      var W;
      function avance() {
        var t = maintenant(), k = 0;
        try {
          if (!W) W = new Travail(tampon);
          while (W.pas()) if ((++k & 1) === 0 && maintenant() - t > tranche) { if (o.surPart) o.surPart(W.part()); ceder(avance); return; }
          if (o.surPart) o.surPart(1);
          ok(W.fin());
        } catch (e) { non(e); }
      }
      avance();
    });
  }
  function toutDeSuite(tampon) { var W = new Travail(tampon); while (W.pas()); return W.fin(); }
  function brut(tampon) { var W = new Travail(tampon); while (W.pas()); return { h: W.h, somme: ((W.b << 16) | W.a) >>> 0 }; }      /* pour le codeur : sans contrôle */

  var MOD = GG.sim.quadRelief = { decoder: decoder, toutDeSuite: toutDeSuite,
    _pour: { Parcours: Parcours, classes: classes, NCTX: NCTX, POIDS: POIDS, RANG: RANG, CASES: CASES, K: [AL, BE, GA, DE, KA], entete: entete, brut: brut } };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
