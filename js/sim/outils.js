/*
 * GGgames — jeux 3D : outils communs (sans DOM ni WebGL, testables dans Node).
 *
 *   GG.sim.outils.degonfle(Uint8Array, tailleSortie) → Uint8Array (zlib / deflate)
 *   GG.sim.outils.lirePaquet(ArrayBuffer) → { meta, <section>: TypedArray… }
 *   GG.sim.outils.hasard(graine) → fonction () → [0, 1[  (reproductible)
 *   GG.sim.outils.borne, melange (interpolation), lisse (smoothstep), angle180, angle360
 *
 * Un « paquet » est fabriqué par outils/cote-azur/fabriquer.py :
 *   4 octets « GGP1 », longueur de l'en-tête (uint32 petit-boutiste), en-tête JSON
 *   { meta: {...}, sections: [{nom, type:'u8'|'u16'|'i16', n, pas, debut, taille}] },
 *   puis les sections compressées. Les valeurs sont stockées en différences
 *   (chaque valeur moins la précédente, modulo la taille du type ; « pas » =
 *   longueur d'une ligne : la première valeur d'une ligne se compare à celle du
 *   dessus), octets de poids faible d'abord, puis octets de poids fort.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* ---------- décompression (RFC 1950/1951), sans dépendance ---------- */
  var LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var ORDRE = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  /* table directe : index = bits lus (à l'envers), valeur = symbole << 4 | longueur */
  function table(longueurs, n) {
    var max = 0, i, compte = new Uint16Array(16), suite = new Uint16Array(17), code = 0;
    for (i = 0; i < n; i++) { compte[longueurs[i]]++; if (longueurs[i] > max) max = longueurs[i]; }
    if (!max) max = 1;
    compte[0] = 0;
    for (i = 1; i <= 15; i++) { code = (code + compte[i - 1]) << 1; suite[i] = code; }
    var t = new Uint32Array(1 << max);
    for (i = 0; i < n; i++) {
      var l = longueurs[i];
      if (!l) continue;
      var c = suite[l]++, r = 0, k;
      for (k = 0; k < l; k++) { r = (r << 1) | (c & 1); c >>= 1; }
      for (k = r; k < t.length; k += (1 << l)) t[k] = (i << 4) | l;
    }
    return { t: t, bits: max };
  }
  var fixeL = null, fixeD = null;
  function degonfle(src, taille) {
    var out = new Uint8Array(taille), o = 0, p = 2, tampon = 0, nb = 0, fin = 0;
    function bits(n) {
      while (nb < n) { tampon |= src[p++] << nb; nb += 8; }
      var v = tampon & ((1 << n) - 1);
      tampon >>>= n; nb -= n;
      return v;
    }
    function symbole(h) {
      while (nb < h.bits && p < src.length) { tampon |= src[p++] << nb; nb += 8; }
      var e = h.t[tampon & ((1 << h.bits) - 1)], l = e & 15;
      if (!l || l > nb) throw new Error('données abîmées');
      tampon >>>= l; nb -= l;
      return e >> 4;
    }
    while (!fin) {
      fin = bits(1);
      var type = bits(2), hl, hd, i;
      if (type === 0) {
        p -= nb >> 3; tampon = 0; nb = 0;
        var len = src[p] | (src[p + 1] << 8);
        p += 4;
        if (o + len > taille || p + len > src.length) throw new Error('données abîmées');
        out.set(src.subarray(p, p + len), o);
        p += len; o += len;
        continue;
      }
      if (type === 3) throw new Error('données abîmées');
      if (type === 1) {
        if (!fixeL) {
          var fl = new Uint8Array(288);
          for (i = 0; i < 288; i++) fl[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
          var fd = new Uint8Array(30);
          for (i = 0; i < 30; i++) fd[i] = 5;
          fixeL = table(fl, 288); fixeD = table(fd, 30);
        }
        hl = fixeL; hd = fixeD;
      } else {
        var nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4;
        var lc = new Uint8Array(19), l = new Uint8Array(320);
        for (i = 0; i < nc; i++) lc[ORDRE[i]] = bits(3);
        var hc = table(lc, 19);
        for (i = 0; i < nl + nd;) {
          var s = symbole(hc), rep, val = 0;
          if (s < 16) { l[i++] = s; continue; }
          if (s === 16) { val = l[i - 1]; rep = 3 + bits(2); }
          else if (s === 17) rep = 3 + bits(3);
          else rep = 11 + bits(7);
          while (rep--) l[i++] = val;
        }
        hl = table(l, nl); hd = table(l.subarray(nl, nl + nd), nd);
      }
      for (;;) {
        var sy = symbole(hl);
        if (sy === 256) break;
        if (sy < 256) { if (o >= taille) throw new Error('données abîmées'); out[o++] = sy; continue; }
        sy -= 257;
        var long = LBASE[sy] + bits(LEXT[sy]);
        var ds = symbole(hd), dist = DBASE[ds] + bits(DEXT[ds]), de = o - dist;
        if (de < 0 || o + long > taille) throw new Error('données abîmées');
        while (long--) out[o++] = out[de++];
      }
    }
    if (o !== taille) throw new Error('données incomplètes');
    var a = 1, b = 0, i = 0, k;                       // la somme de contrôle (adler-32) qui ferme le flux : un octet faux passe rarement inaperçu, mais il passe
    while (i < taille) { for (k = Math.min(i + 3800, taille); i < k; i++) { a += out[i]; b += a; } a %= 65521; b %= 65521; }
    p -= nb >> 3;
    if ((b * 65536 + a) !== src[p] * 16777216 + src[p + 1] * 65536 + src[p + 2] * 256 + src[p + 3]) throw new Error('données abîmées');
    return out;
  }

  function texte(octets) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(octets);
    var s = '';
    for (var i = 0; i < octets.length; i++) s += String.fromCharCode(octets[i]);
    return decodeURIComponent(escape(s));
  }

  function lirePaquet(tampon) {
    var u8 = new Uint8Array(tampon);
    if (u8[0] !== 71 || u8[1] !== 71 || u8[2] !== 80 || u8[3] !== 49) throw new Error('fichier de décor illisible');
    var lg = new DataView(tampon).getUint32(4, true);
    var tete = JSON.parse(texte(u8.subarray(8, 8 + lg)));
    var base = 8 + lg, res = { meta: tete.meta };
    tete.sections.forEach(function (s) {
      var large = s.type === 'u8' ? 1 : 2, n = s.n, pas = s.pas || n, i, x, v = 0;
      var brut = degonfle(u8.subarray(base + s.debut, base + s.debut + s.taille), n * large);
      var a;
      if (large === 1) {
        a = brut;
        for (i = 0; i < n; i += pas) {
          v = i ? a[i - pas] : 0;
          for (x = i; x < i + pas && x < n; x++) { v = (v + a[x]) & 255; a[x] = v; }
        }
      } else {
        a = s.type === 'i16' ? new Int16Array(n) : new Uint16Array(n);
        for (i = 0; i < n; i += pas) {
          v = i ? a[i - pas] : 0;
          for (x = i; x < i + pas && x < n; x++) { v = (v + brut[x] + (brut[n + x] << 8)) & 65535; a[x] = v; }
        }
      }
      res[s.nom] = a;
    });
    return res;
  }

  /* altitude d'une piste d'Europe à t mètres du seuil a, vers b : pente exacte sur toute la chaussée (et 60 m au-delà), constante ensuite */
  function altPiste(q, t) {
    var l = q.longueur, av = q.avant || [0, 0], d = -(av[0] || 0) - 60, f = l + (av[1] || 0) + 60;
    return q.a.y + (q.b.y - q.a.y) * (t < d ? d : t > f ? f : t) / l;
  }

  function hasard(graine) {
    var a = graine >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function melange(a, b, t) { return a + (b - a) * t; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function angle360(d) { d = d % 360; return d < 0 ? d + 360 : d; }
  function angle180(d) { d = angle360(d); return d > 180 ? d - 360 : d; }

  GG.sim.outils = {
    degonfle: degonfle, lirePaquet: lirePaquet, altPiste: altPiste, hasard: hasard,
    borne: borne, melange: melange, lisse: lisse, angle360: angle360, angle180: angle180
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.outils;
})(typeof self !== 'undefined' ? self : globalThis);
