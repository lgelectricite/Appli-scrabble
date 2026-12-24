/*
 * GGgames — Crampons (quads et buggys) : décodeur du relief laser (pur calcul, sans DOM ni WebGL, testé dans Node).
 * Cahier : docs/JEU-QUAD.md, § 3.2 et 3.4. Fabrication : outils/quad/ondelettes.js (la base) et outils/quad/relief-fin.js (la haute finesse), qui se servent d’ici pour coder.
 *
 *   GG.sim.quadRelief.decoder(tampon, {surPart(0..1), tranche (ms), fin}) → Promise<{n, pas:1, unite, zero, h:Int16Array, fin}>
 *                                                      hauteur (m) = zero + h × unite ; rangée par rangée, du nord au sud, d’ouest en est
 *        fin : tampon de « <carte>-fin.bin » ; la carte porte alors « fin = {n:5121, unite, e:Int8Array, nature:Uint8Array} » (§ 5 plus bas)
 *   GG.sim.quadRelief.toutDeSuite(tampon, tamponFin) → le même objet, sans rendre la main (essais, ouvrier)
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

  /* ================================================================== 5. la haute finesse : relief à 50 cm et natures à 1 m */
  /*
   * Hauteur au nœud (i, j), tous les 50 cm : prévision + e[j·n + i] × unite. Prévision : le nœud de la base quand i et j sont pairs ; sinon l’interpolation
   * (−1, 9, 9, −1) / 16 des nœuds de la base, axe par axe, bords recopiés. e est donc surtout ce que la base a dû laisser tomber, et un peu de vrai demi-mètre.
   *
   * Par rangées, du nord au sud. Quatre sortes de nœuds : P (i et j pairs), devinés d’après l’ouest et le nord ; H (entre deux P d’une rangée), V (entre deux P d’une
   * colonne), par la même interpolation que la prévision ; D (au milieu), d’après ses deux H et ses deux V. Ce qui reste est divisé par un pas et codé.
   * Carrés de 8 m (16 × 16 nœuds) de huit classes : 0, rien n’est dit (e = 0) ; sinon trois pas (P, H et V, D), en unités ; un pas nul : la prévision suffit.
   *
   * Codage par intervalles à tables (rANS, 11 bits) : dans chaque contexte, l’activité des voisins déjà lus, un tableau dit d’un coup la valeur et la suite. C’est ce qui
   * permet de lire vingt millions de nœuds en un quart de seconde.
   *
   * « GQF1 », n u16, 0 u16, unite f32, somme de la base u32, somme de la suite u32, nombre de mots u32, octets des natures u32, puis : pas u8 × (8 × 3),
   * fréquences u16 × (CTX × SYMB), mots u16 du relief, enfin les classes et les natures (codage binaire du § 1).
   */
  var ACT = [1, 2, 3, 4, 6, 8, 11, 15, 20, 28, 40], CAS = ACT.length + 1, CTX = 4 * CAS, SYMB = 18, FORT = 9, SAUT = 99, TETE = 28, CORPS = TETE + 24 + CTX * SYMB * 2;
  var RG = [0, 1, 2, 3].map(function (g) { var t = new Int32Array(128), i, k = 0; for (i = 0; i < 128; i++) { while (k < ACT.length && i >= ACT[k]) k++; t[i] = (g * CAS + k) << 11; } return t; });

  /* une somme sur des mots de 32 bits : un seul mot changé la change toujours */
  function somme(octets, a, b, s) {
    for (; a + 4 <= b; a += 4) { s = Math.imul(s ^ (octets[a] | (octets[a + 1] << 8) | (octets[a + 2] << 16) | (octets[a + 3] << 24)), 0x9E3779B1); s ^= s >>> 15; }
    for (; a < b; a++) { s = Math.imul(s ^ octets[a], 0x9E3779B1); s ^= s >>> 15; }
    return s;
  }
  /* tableau de lecture : par contexte et par case (11 bits), valeur (10 bits signés), fréquence (11), rang dans l’intervalle (11) */
  function tableau(f) {
    var T = new Int32Array(CTX * 2048), c, k, p, i, v, w, t;
    for (c = 0; c < CTX; c++) {
      p = c * 2048; t = 0;
      for (k = 0; k < SYMB; k++) {
        w = f[c * SYMB + k]; v = k === 17 ? SAUT : k & 1 ? (k + 1) >> 1 : -(k >> 1); t += w;
        if (w > 2047 || t > 2048) throw new Error('relief fin illisible');
        for (i = 0; i < w; i++) T[p++] = (v << 22) | (w << 11) | i;
      }
      if (t !== 2048) throw new Error('relief fin illisible');
    }
    return T;
  }

  function Fin(tampon, sommeBase) {
    var d = new DataView(tampon), o = this.o = new Uint8Array(tampon), n, i, mots, nat;
    if (tampon.byteLength < CORPS + 8 || d.getUint32(0, false) !== 0x47514631) throw new Error('relief fin illisible');
    n = this.n = d.getUint16(4, true); this.unite = d.getFloat32(8, true);
    mots = d.getUint32(20, true); nat = d.getUint32(24, true);
    if ((n & 15) !== 1 || CORPS + 2 * mots + nat !== o.length) throw new Error('relief fin abîmé');
    if (d.getUint32(12, true) !== sommeBase) throw new Error('ce relief fin ne va pas avec cette base');
    this.attendu = d.getUint32(16, true) | 0; this.s = 0; this.lu = 20;                                   /* d’abord la somme : un fichier abîmé est refusé avant d’être lu */
    this.pas3 = o.subarray(TETE, TETE + 24); this.freq = new Uint16Array(tampon, TETE + 24, CTX * SYMB); this.w = new Uint16Array(tampon, CORPS, mots); this.dn = CORPS + 2 * mots;
    this.m = (n + 1) >> 1; this.nb = ((n - 1) >> 4) + 1; this.r = 0; this.j = 0; this.e = null; this.nature = null;
    var L = this.m + 6, ligne = function () { return new Int16Array(L); }, petite = function () { return new Uint8Array(L); };
    this.P = [ligne(), ligne(), ligne(), ligne()]; this.H = [ligne(), ligne(), ligne()];
    this.V = ligne(); this.aP = [petite(), petite()]; this.aH = [petite(), petite(), petite()]; this.aV = [petite(), petite()]; this.aD = [petite(), petite()];
    this.x = 0; this.p = 0; this.T = null; this.C = null; this.N = null; this.cl = null;
  }
  Fin.prototype.pas = function () {
    var a, i;
    if (this.lu < this.o.length) {
      a = Math.min(this.o.length, this.lu + 262144); this.s = somme(this.o, this.lu, a, this.s); this.lu = a;
      if (a === this.o.length && this.s !== this.attendu) throw new Error('relief fin abîmé');
      return true;
    }
    if (!this.e) {
      this.T = tableau(this.freq); this.e = new Int8Array(this.n * this.n); this.cl = new Uint8Array(this.nb * this.nb);
      this.x = (this.w[1] << 16) | this.w[0]; this.p = 2;
      this.C = new Lecteur(this.o, this.dn, NAT); carres(this.C, this.nb, this.cl);
      return true;
    }
    if (this.r < this.n + 2) { this.rangees(); this.r += 2; if (this.r >= this.n + 2 && this.x !== 32768) throw new Error('relief fin abîmé'); return true; }
    if (!this.nature) { this.T = null; this.nature = new Uint8Array(this.m * this.m); this.N = new Natures(this.C, this.m, null); return true; }
    for (i = 0; i < 4 && this.j < this.m; i++) this.N.rangee(this.j++, this.nature);
    return i > 0;
  };
  Fin.prototype.part = function () { return 0.8 * Math.min(1, this.r / (this.n + 2)) + 0.2 * this.j / this.m; };
  Fin.prototype.fin = function () { return { n: this.n, unite: this.unite, e: this.e, nature: this.nature }; };

  /* lit la rangée paire r (P puis H), puis la rangée impaire r − 3 (V puis D), dont les quatre rangées paires voisines sont alors connues */
  Fin.prototype.rangees = function () {
    var r = this.r, n = this.n, m = this.m, nb = this.nb, e = this.e, w = this.w, T = this.T, cl = this.cl, pas = this.pas3, x = this.x, p = this.p;
    var A = this.P, B = this.H, a0 = A[0], a1 = A[1], a2 = A[2], a3 = A[3], h0 = B[0], h1 = B[1], h2 = B[2], b, c, k, f, i, t, d, q, v, o, lb, R;
    var P = this.aP, H = this.aH, V = this.aV, D = this.aD, ap = P[0], ac, hp, hc, vp, vc, dp, dc, L = m + 1;
    A[0] = a1; A[1] = a2; A[2] = a3; A[3] = a0; B[0] = h1; B[1] = h2; B[2] = h0;
    if (r < n) {
      /* P */
      ac = P[1]; P[0] = ac; P[1] = ap; lb = (r >> 4) * nb; R = RG[0]; a0[1] = a3[2];
      for (b = 0; b < nb; b++) {
        c = cl[lb + b]; i = (b << 3) + 2; f = i + 8; if (f > L) f = L + 1;
        if (!c) { for (; i < f; i++) { a0[i] = 0; ac[i] = 0; } continue; }
        q = pas[c * 3];
        for (; i < f; i++) {
          t = T[R[3 * (ac[i - 1] + ap[i]) + ap[i - 1] + ap[i + 1] + ac[i - 2]] + (x & 2047)];
          x = Math.imul((t >> 11) & 2047, x >>> 11) + (t & 2047); if (x < 32768) x = (x << 16) | w[p++];
          d = t >> 22; if (d === SAUT) { d = (x & 255) - 128; x >>>= 8; if (x < 32768) x = (x << 16) | w[p++]; }
          a0[i] = ((5 * (a0[i - 1] + a3[i]) - a3[i - 1] + 8) >> 4) + d * q;
          d = d < 0 ? -d : d; ac[i] = d > FORT ? FORT : d;
        }
      }
      a0[1] = a0[0] = a0[2]; a0[L + 1] = a0[L + 2] = a0[L];
      if (r === 0) { a1.set(a0); a2.set(a0); a3.set(a0); }
      /* H */
      hp = H[2]; hc = H[0]; H[0] = H[1]; H[1] = hp; H[2] = hc; R = RG[1]; o = r * n;
      for (b = 0; b < nb; b++) {
        c = cl[lb + b]; i = (b << 3) + 2; f = i + 8; if (f > L) f = L;
        if (!c) { for (; i < f; i++) { h0[i] = 0; hc[i] = 0; } continue; }
        q = pas[c * 3 + 1]; k = o + (b << 4);
        for (; i < f; i++) {
          v = (9 * (a0[i] + a0[i + 1]) - a0[i - 1] - a0[i + 2] + 8) >> 4; v = v > 127 ? 127 : v < -127 ? -127 : v;
          if (q) {
            t = T[R[ac[i] + ac[i + 1] + 3 * (hc[i - 1] + hp[i]) + hp[i - 1] + hp[i + 1]] + (x & 2047)];
            x = Math.imul((t >> 11) & 2047, x >>> 11) + (t & 2047); if (x < 32768) x = (x << 16) | w[p++];
            d = t >> 22; if (d === SAUT) { d = (x & 255) - 128; x >>>= 8; if (x < 32768) x = (x << 16) | w[p++]; }
            v += d * q; d = d < 0 ? -d : d; hc[i] = d > FORT ? FORT : d;
          } else hc[i] = 0;
          h0[i] = v; e[k] = a0[i]; e[k + 1] = v; k += 2;
        }
      }
      if (cl[lb + nb - 1]) e[o + n - 1] = a0[L];
      if (r === 0) { h1.set(h0); h2.set(h0); }
    } else { a0.set(a3); H.push(H.shift()); }                                                        /* sous le bord sud, la dernière rangée recopiée */
    if (r >= 4) {
      /* les quatre rangées paires autour de y : r − 6, r − 4, r − 2, r */
      var y = r - 3, l0 = a1, l1 = a2, l2 = a3, l3 = a0, u1 = h1, u2 = h2, g1 = H[0], g2 = H[1], z = this.V;
      vp = V[0]; vc = V[1]; V[0] = vc; V[1] = vp; dp = D[0]; dc = D[1]; D[0] = dc; D[1] = dp; o = y * n; lb = (y >> 4) * nb; R = RG[2];
      for (b = 0; b < nb; b++) {
        c = cl[lb + b]; i = (b << 3) + 2; f = i + 8; if (f > L) f = L + 1;
        if (!c) { for (; i < f; i++) { z[i] = 0; vc[i] = 0; } continue; }
        q = pas[c * 3 + 1];
        for (; i < f; i++) {
          v = (9 * (l1[i] + l2[i]) - l0[i] - l3[i] + 8) >> 4; v = v > 127 ? 127 : v < -127 ? -127 : v;
          if (q) {
            t = T[R[g1[i - 1] + g1[i] + g2[i - 1] + g2[i] + 3 * vc[i - 1] + 2 * vp[i]] + (x & 2047)];
            x = Math.imul((t >> 11) & 2047, x >>> 11) + (t & 2047); if (x < 32768) x = (x << 16) | w[p++];
            d = t >> 22; if (d === SAUT) { d = (x & 255) - 128; x >>>= 8; if (x < 32768) x = (x << 16) | w[p++]; }
            v += d * q; d = d < 0 ? -d : d; vc[i] = d > FORT ? FORT : d;
          } else vc[i] = 0;
          z[i] = v;
        }
      }
      R = RG[3];
      for (b = 0; b < nb; b++) {
        c = cl[lb + b]; i = (b << 3) + 2; f = i + 8; if (f > L) f = L;
        if (!c) { for (; i < f; i++) dc[i] = 0; continue; }
        q = pas[c * 3 + 2]; k = o + (b << 4);
        for (; i < f; i++) {
          v = (7 * (z[i] + z[i + 1] + u1[i] + u2[i]) - 3 * (l1[i] + l1[i + 1] + l2[i] + l2[i + 1]) + 8) >> 4; v = v > 127 ? 127 : v < -127 ? -127 : v;
          if (q) {
            t = T[R[2 * (vc[i] + vc[i + 1] + g1[i] + g2[i] + dc[i - 1] + dp[i])] + (x & 2047)];
            x = Math.imul((t >> 11) & 2047, x >>> 11) + (t & 2047); if (x < 32768) x = (x << 16) | w[p++];
            d = t >> 22; if (d === SAUT) { d = (x & 255) - 128; x >>>= 8; if (x < 32768) x = (x << 16) | w[p++]; }
            v += d * q; d = d < 0 ? -d : d; dc[i] = d > FORT ? FORT : d;
          } else dc[i] = 0;
          e[k] = z[i]; e[k + 1] = v; k += 2;
        }
      }
      if (cl[lb + nb - 1]) e[o + n - 1] = z[L];
    }
    this.x = x; this.p = p;
  };

  /* contextes du codage binaire : même nature qu’à l’ouest (512), sinon celle d’un voisin (64 + 8), carreaux unis (8), nature en toutes lettres (14 × 16), classes (73) */
  var AUTRE = 512, TIERS = 576, UNI = 584, LETTRES = 592, CARRE = 816, NAT = 896;

  /* classes des carrés de 8 m : comme à l’ouest, sinon comme au nord, sinon en toutes lettres */
  function carres(C, nb, cl) {
    var i, j, k = 0, w, u, v;
    for (j = 0; j < nb; j++) for (i = 0; i < nb; i++, k++) {
      u = j ? cl[k - nb] : 0; w = i ? cl[k - 1] : u; v = cl[k];
      if (!C.bit(CARRE + w * 8 + u, v !== w ? 1 : 0)) { cl[k] = w; continue; }
      if (u !== w && !C.bit(CARRE + 64, v !== u ? 1 : 0)) { cl[k] = u; continue; }
      w = C.bit(CARRE + 65, (v >> 2) & 1); w = w * 2 + C.bit(CARRE + 66 + w, (v >> 1) & 1); cl[k] = w * 2 + C.bit(CARRE + 68 + w, v & 1);
    }
  }
  /*
   * Natures à 1 m, une rangée par appel. Un carreau de 8 × 8 nœuds tout entier de la nature qui le précède ne coûte qu’un bit ; ailleurs, neuf voisins déjà lus disent si la
   * tache continue. C : lecteur, ou codeur avec Q (les natures à coder).
   */
  function Natures(C, m, Q) {
    this.C = C; this.m = m; this.Q = Q; this.nb = ((m - 1) >> 3) + 1; this.U = new Uint8Array(this.nb + 1);
    this.l = [0, 1, 2].map(function () { return new Uint8Array(m + 4).fill(8); });
  }
  Natures.prototype.uni = function (j, t) {
    var Q = this.Q, m = this.m, i0 = t << 3, i1 = Math.min(i0 + 8, m), j1 = Math.min(j + 8, m), v = t ? Q[j * m + i0 - 1] : j ? Q[(j - 1) * m] : 8, i;
    for (; j < j1; j++) for (i = i0; i < i1; i++) if (Q[j * m + i] !== v) return 0;
    return 1;
  };
  Natures.prototype.rangee = function (j, nat) {
    var C = this.C, m = this.m, Q = this.Q, U = this.U, l = this.l, a = l[1], b = l[2], c = l[0], t, i, f, v = 8, w, ww, n, x, y, g, z = j * m - 2, haut = (j & 7) === 0;      /* a : deux rangées plus haut, b : celle du dessus, c : celle-ci */
    l[0] = a; l[1] = b; l[2] = c;
    if (haut) for (t = 0; t < this.nb; t++) U[t] = C.bit(UNI + (t ? U[t - 1] : 1) + 2 * U[t] + 4 * U[t + 1], Q ? this.uni(j, t) : 0);
    c[0] = c[1] = b[2];
    for (t = 0; t < this.nb; t++) {
      i = (t << 3) + 2; f = i + 8 > m + 2 ? m + 2 : i + 8; w = c[i - 1];
      if (U[t]) { if (haut) for (; i < f; i++) c[i] = w; else for (; i < f; i++) c[i] = b[i]; continue; }
      ww = c[i - 2];
      for (; i < f; i++) {
        n = b[i]; x = b[i + 1]; y = b[i - 1];
        g = (n === w ? 1 : 0) | (x === w ? 2 : 0) | (y === w ? 4 : 0) | (ww === w ? 8 : 0) | (a[i] === w ? 16 : 0) | (b[i + 2] === w ? 32 : 0) | (b[i - 2] === w ? 64 : 0) | (a[i + 1] === w ? 128 : 0) | (a[i - 1] === w ? 256 : 0);
        if (Q) v = Q[z + i];
        ww = w;
        if (C.bit(g, v !== w ? 1 : 0)) w = this.autre(g, w, n, x, y, v);
        c[i] = w;
      }
    }
    c[m + 2] = c[m + 3] = c[m + 1];
    if (nat) nat.set(c.subarray(2, m + 2), j * m);
  };
  /* autre nature que l’ouest : celle du nord, du nord-est ou du nord-ouest, sinon en toutes lettres */
  Natures.prototype.autre = function (g, w, n, x, y, v) {
    var C = this.C, p = n !== w ? n : x !== w ? x : y !== w ? y : -1, s, k, q;
    if (p >= 0 && !C.bit(AUTRE + (g & 63), v !== p ? 1 : 0)) return p;
    s = x !== w && x !== p ? x : y !== w && y !== p ? y : -1;
    if (s >= 0 && !C.bit(TIERS + (g & 7), v !== s ? 1 : 0)) return s;
    for (k = 1, q = 3; q >= 0; q--) k = k * 2 + C.bit(LETTRES + (w > 13 ? 13 : w) * 16 + k, (v >> q) & 1);
    return k & 15;
  };

  function maintenant() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
  /* rendre la main sans attendre : un message à soi-même (setTimeout imposerait 4 ms à chaque fois) */
  function ceder(f) {
    if (typeof setImmediate === 'function') { setImmediate(f); return; }
    if (typeof MessageChannel === 'function') { var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0); return; }
    setTimeout(f, 0);
  }

  /* la base, puis la haute finesse quand il y en a une : « partBase » de la durée pour la première */
  function decoder(tampon, options) {
    var o = options || {}, tranche = o.tranche || 8, partBase = o.fin ? 0.55 : 1;
    return new Promise(function (ok, non) {
      var W, F, carte;
      function avance() {
        var t = maintenant(), k = 0;
        try {
          if (!W) W = new Travail(tampon);
          if (!carte) {
            while (W.pas()) if ((++k & 1) === 0 && maintenant() - t > tranche) { if (o.surPart) o.surPart(partBase * W.part()); ceder(avance); return; }
            carte = W.fin();
            if (o.fin) { F = new Fin(o.fin, W.T.somme); if (o.surPart) o.surPart(partBase); ceder(avance); return; }
          }
          if (F) {
            while (F.pas()) if ((++k & 1) === 0 && maintenant() - t > tranche) { if (o.surPart) o.surPart(partBase + (1 - partBase) * F.part()); ceder(avance); return; }
            carte.fin = F.fin();
          }
          if (o.surPart) o.surPart(1);
          ok(carte);
        } catch (e) { non(e); }
      }
      avance();
    });
  }
  function toutDeSuite(tampon, tamponFin) {
    var W = new Travail(tampon), r, F;
    while (W.pas());
    r = W.fin();
    if (tamponFin) { F = new Fin(tamponFin, W.T.somme); while (F.pas()); r.fin = F.fin(); }
    return r;
  }
  function brut(tampon) { var W = new Travail(tampon); while (W.pas()); return { h: W.h, somme: ((W.b << 16) | W.a) >>> 0 }; }      /* pour le codeur : sans contrôle */

  var MOD = GG.sim.quadRelief = { decoder: decoder, toutDeSuite: toutDeSuite,
    _pour: { Parcours: Parcours, classes: classes, NCTX: NCTX, POIDS: POIDS, RANG: RANG, CASES: CASES, K: [AL, BE, GA, DE, KA], entete: entete, brut: brut },
    _fin: { ACT: ACT, CAS: CAS, CTX: CTX, SYMB: SYMB, FORT: FORT, TETE: TETE, CORPS: CORPS, NAT: NAT, somme: somme, carres: carres, Natures: Natures, Fin: Fin } };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
