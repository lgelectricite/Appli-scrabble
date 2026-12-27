/*
 * GGgames — Crampons : la photo aérienne à 20 cm et le relief à 50 cm, dans l’image du sol (docs/JEU-QUAD.md, § 3.4 et 6).
 *
 *   var F = GG.sim.quadPhoto.creer({ THREE, renderer, paquet, x0, z0, qualite, relief })      null si ce téléphone ne sait pas : le sol garde alors la photo de base
 *        paquet : quadImages.lireBlob('cartes/<id>-photo-hd.bin') ; x0, z0 : coin nord-ouest du carré, dans le monde ; relief : carte.relief (facultatif ; .fin : ses écarts à 50 cm)
 *   F.texture      tableau de trois couches carrées (20, 40 et 80 cm par point), chacune en tore de carreaux de 256²
 *   F.uniformes    { uPhF, uPhN, uPhC, uPhR }      F.glsl { sommet, sol } : à insérer dans le nuanceur du sol (voir plus bas)
 *   F.maj(x, z, vx, vz, ms, dt)      à chaque image : x, z (monde) et vitesse ; un carreau envoyé, deux au plus ; ms : ce que le relief peut prendre au processeur
 *   F.pret(x, z) → Promise           après un saut : tout ce qui se voit de près est là (sept secondes au plus)
 *   F.stats() → { octets, photo, relief, places, attente, enVol, envois, mode, msMax }      F.detruire()
 *
 * LA PHOTO. Le paquet reste sur le téléphone ; on n’en lit que les carreaux d’alentour. Un ouvrier les déplie, leur donne les retouches de la photo de base (quad-decor.js, CLARTE_F et TEINTE_F), fait leurs
 * réductions et les serre en ETC2 : quatre bits par point, que la carte graphique lit tels quels. Trois couches de 2 048² tiennent ainsi en huit mégaoctets, au lieu de soixante-quatre. Sans ouvrier, le même
 * travail se fait ici, par petites tranches ; sans ETC2, il n’y a pas de photo fine du tout.
 *
 * SANS COUTURE. Chaque couche est une fenêtre de huit carreaux sur huit qui suit le véhicule, un peu en avance ; un carreau qui sort laisse sa place à celui qui entre à l’opposé. Aux nœuds du quadrillage, un
 * poids : zéro si l’un des quatre carreaux voisins manque, et toujours zéro au bord de la fenêtre. Entre les nœuds, il varie doucement : une couche s’efface donc dans la suivante, et la dernière dans la photo de
 * base, sans que l’on voie jamais le bord d’un carreau. Ces poids se calculent aux sommets du sol ; chaque point de l’écran ne lit que la couche la plus fine qu’il a, et la suivante là où l’une cède à l’autre.
 *
 * LE RELIEF. Ce que les mesures à 50 cm disent de plus que la maille du sol et que la photo : l’écart de pente avec un relief adouci à un mètre près, et ce qui dépasse ou se creuse. Un tore de 1 024² points à
 * 16 bits (512 m de côté), calculé par carreaux de 32 m, un par image. Une valeur neutre partout ailleurs : rien à raccorder.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var T = 256, NIV = 7, OCTETS = 43688;                                    /* un carreau : sept tailles, de 256² à 4², huit octets par bloc de 4 × 4 */
  var COUCHES = ['photo20', 'photo40', 'photo80'];
  /* par : carreaux par côté de fenêtre ; portees : où chaque couche cède à la suivante (m) ; tore : points du relief fin */
  var NIVEAUX = {
    eco: { par: 4, aniso: 4, portees: [30, 75, 80, 150, 180, 300], tore: 512 },
    normale: { par: 8, aniso: 8, portees: [90, 145, 200, 285, 400, 590], tore: 1024 },
    haute: { par: 8, aniso: 8, portees: [100, 155, 210, 295, 420, 600], tore: 1024 }
  };

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function maintenant() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }

  /* ================================================================== 1. l’atelier : d’un carreau déplié à ses blocs */
  /* D’un seul tenant, et sans rien prendre au-dehors : son texte part tel quel dans l’ouvrier. */
  function atelier() {
    var T = 256, PAS = [2, 8, 5, 17, 9, 29, 13, 42, 18, 60, 24, 80, 33, 106, 47, 183];
    var S = new Float64Array(12), A = new Float64Array(16), M5 = new Float64Array(32), M4 = new Float64Array(16), LEVE = new Float64Array(1021), SOMBRE = new Float64Array(1021), R = [], i, v;
    function lisse(a, b, x) { x = (x - a) / (b - a); x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }
    for (i = 0; i < 32; i++) M5[i] = i << 3 | i >> 2;
    for (i = 0; i < 16; i++) M4[i] = i * 17;
    for (i = 0; i <= 1020; i++) { v = i / 1020; LEVE[i] = 0.07 * 255 * (1 - lisse(0.10, 0.30, v)); SOMBRE[i] = 1 - lisse(0.16, 0.34, v); }
    for (i = T >> 1; i > 3; i >>= 1) R.push(new Uint8ClampedArray(i * i * 4));

    /*
     * Les retouches de la photo de base, au même endroit de la chaîne, pour que l’on passe de l’une à l’autre sans rien voir : les ombres un peu relevées, le vert rendu aux prés, l’olive des feuillages dans les tons
     * sombres. Et comme elle, un peu ravivée : pierres et touffes s’y détachent. La clarté garde tous ses points ; la teinte, elle, se lisse sur des pavés de 80 cm : au point près, l’image compressée n’y a que des
     * taches roses et vertes. pas : mètres par point
     */
    var W = new Int16Array(T * T), P1 = new Float32Array(130 * 130 * 2), P2 = new Float32Array(130 * 130 * 2), nP = 0, cP = 0;
    function peser(d, pas) {
      var c = pas < 0.3 ? 4 : 2, n = T / c, l = n + 2, i, j, k = 0, p, q, y, h, v, s, f = 1 / (c * c); nP = l; cP = c; P1.fill(0); P2.fill(0);
      for (j = 0, q = 0; j < T; j++) for (i = 0; i < T; i++, k += 4, q++) { y = W[q] = d[k] + 2 * d[k + 1] + d[k + 2]; p = (((j / c | 0) + 1) * l + (i / c | 0) + 1) * 2; P1[p] += d[k] - d[k + 2]; P1[p + 1] += d[k + 1] - y * 0.25; P2[p] += y; }
      for (j = 1; j <= n; j++) for (i = 1; i <= n; i++) { p = (j * l + i) * 2; P1[p] *= 0.5 * f; P1[p + 1] *= f; }
      function bords(A) { for (var u, i = 1, t = l * 2; i <= n; i++) for (u = 0; u < 2; u++) { A[i * t + u] = A[i * t + 2 + u]; A[i * t + (n + 1) * 2 + u] = A[i * t + n * 2 + u]; } for (i = 0; i < t; i++) { A[i] = A[t + i]; A[(n + 1) * t + i] = A[n * t + i]; } }
      bords(P1);
      for (j = 1; j <= n; j++) {
        for (i = 1; i <= n; i++) {
          p = (j * l + i) * 2; y = P2[p] * f; v = l * 2;
          h = (4 * P1[p] + 2 * (P1[p - 2] + P1[p + 2] + P1[p - v] + P1[p + v]) + P1[p - v - 2] + P1[p - v + 2] + P1[p + v - 2] + P1[p + v + 2]) * 0.0625; p++;
          v = (4 * P1[p] + 2 * (P1[p - 2] + P1[p + 2] + P1[p - v] + P1[p + v]) + P1[p - v - 2] + P1[p - v + 2] + P1[p + v - 2] + P1[p + v + 2]) * 0.0625; s = SOMBRE[y | 0];
          if (v > 5.1 && h > -20.4 && h < 0.6 * v) h += (0.6 * v - h) * lisse(5.1, 12.24, v) * lisse(-20.4, -11.475, h);
          if (s > 0) { if (h < 3.58) h += (3.58 - h) * s; if (v < 2.56) v += (2.56 - v) * s; }
          P2[p - 1] = h; P2[p] = v;
        }
      }
      bords(P2);
    }
    function tons(d, j0, j1) {
      var i, j, k = j0 * T * 4, n = j0 * T, y, h, l, w, e, o, p, q, a, b, f, g, t = nP * 2, u = 1 / cP;
      for (j = j0; j < j1; j++) {
        o = j ? -T : 0; p = j < T - 1 ? T : 0; b = (j + 0.5) * u + 0.5; q = (b | 0) * t; g = b - (b | 0);
        for (i = 0; i < T; i++, k += 4, n++) {
          w = W[n]; e = (4 * w - W[n + o] - W[n + p] - W[i ? n - 1 : n] - W[i < T - 1 ? n + 1 : n]) * 0.0375; y = w * 0.25 + (e > 26 ? 26 : e < -26 ? -26 : e); w = y * 4; y += LEVE[w < 0 ? 0 : w > 1020 ? 1020 : w | 0];
          a = (i + 0.5) * u + 0.5; f = a - (a | 0); a = q + (a | 0) * 2;
          h = (P2[a] * (1 - f) + P2[a + 2] * f) * (1 - g) + (P2[a + t] * (1 - f) + P2[a + t + 2] * f) * g; a++; l = (P2[a] * (1 - f) + P2[a + 2] * f) * (1 - g) + (P2[a + t] * (1 - f) + P2[a + t + 2] * f) * g;
          d[k] = y - l + h; d[k + 1] = y + l; d[k + 2] = y - l - h;
        }
      }
    }
    function moitie(a, l, b) {
      var i, j, k = 0, p = 0, n = l * 4;
      for (j = 0; j < l; j += 2, p += n) for (i = 0; i < l; i += 2, p += 8, k += 4) {
        b[k] = (a[p] + a[p + 4] + a[p + n] + a[p + n + 4]) * 0.25; b[k + 1] = (a[p + 1] + a[p + 5] + a[p + n + 1] + a[p + n + 5]) * 0.25; b[k + 2] = (a[p + 2] + a[p + 6] + a[p + n + 2] + a[p + n + 6]) * 0.25;
      }
    }
    /*
     * Une couleur ramenée à quelques pas (31 ou 15) par canal : on arrondit les trois du même côté autant que l’on peut. Une erreur de clarté se rattrape point par point ; une erreur de teinte, non : le calcaire gris
     * devenait rose ou vert, un pâté sur deux. Ce qui reste d’erreur passe au pâté suivant (E0, E1 : rouge et bleu, contre le vert) : à deux pas, la teinte est juste. k : premier canal dans C ; M : ce que vaut chaque pas.
     */
    var C = new Int32Array(6), E0 = 0, E1 = 0;
    function arrondir(r, g, b, u, k, M) {
      r = r - E0; b = b - E1; r = r < 0 ? 0 : r > 255 ? 255 : r; b = b < 0 ? 0 : b > 255 ? 255 : b;
      var x = r * u, y = g * u, z = b * u, i, h, p, q, s, d, best = 1e9, fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z); x -= fx; y -= fy; z -= fz;
      for (i = 0; i < 4; i++) {                                             /* seuils : au-dessus de tout, puis chacune des trois parties */
        h = i === 0 ? 1 : i === 1 ? x : i === 2 ? y : z; p = x >= h ? 1 - x : -x; q = y >= h ? 1 - y : -y; s = z >= h ? 1 - z : -z;
        d = Math.abs(p - q) + Math.abs(s - q) + 0.35 * Math.abs(p * 0.3 + q * 0.59 + s * 0.11); if (d < best) { best = d; C[k] = fx + (x >= h ? 1 : 0); C[k + 1] = fy + (y >= h ? 1 : 0); C[k + 2] = fz + (z >= h ? 1 : 0); }
      }
      h = u < 0.1 ? 15 : 31; for (i = k; i < k + 3; i++) if (C[i] > h) C[i] = h;
      y = M[C[k + 1]] - g; E0 = 0.9 * (M[C[k]] - r - y); E1 = 0.9 * (M[C[k + 2]] - b - y);
    }
    /*
     * Seize points → huit octets (ETC1, que toute carte ETC2 lit) : deux moitiés, chacune d’une seule couleur, et pour chaque point un pas de clarté parmi quatre. La coupe, debout ou couchée, est celle qui sépare
     * le mieux ; la table des pas, celle qui serre au plus près les écarts de clarté. Trente-cinq décibels sur ces photos, cinq millièmes de seconde par carreau.
     */
    function bloc(a, o, l, d, p) {
      var x, y, k, q, f, s, t, w, e, m, r, g, b, i0, i1, h, best, bt, seuil, hi = 0, lo = 0, ta = 0, m0 = 0, m1 = 0, dif, c0, c1, c2, c3, c4, c5, r0, g0, b0, r1, g1, b1, L0, L1;
      for (q = 0; q < 12; q++) S[q] = 0;
      for (y = 0; y < 4; y++) for (x = 0, k = o + y * l * 4; x < 4; x++, k += 4) { q = ((y >> 1) * 2 + (x >> 1)) * 3; S[q] += a[k]; S[q + 1] += a[k + 1]; S[q + 2] += a[k + 2]; }
      r = S[0] + S[6] - S[3] - S[9]; g = S[1] + S[7] - S[4] - S[10]; b = S[2] + S[8] - S[5] - S[11]; e = r * r * 0.3 + g * g * 0.59 + b * b * 0.11;
      r = S[0] + S[3] - S[6] - S[9]; g = S[1] + S[4] - S[7] - S[10]; b = S[2] + S[5] - S[8] - S[11];
      f = r * r * 0.3 + g * g * 0.59 + b * b * 0.11 > e ? 1 : 0; i0 = f ? 3 : 6; i1 = f ? 6 : 3;
      r0 = (S[0] + S[i0]) / 8; g0 = (S[1] + S[i0 + 1]) / 8; b0 = (S[2] + S[i0 + 2]) / 8; r1 = (S[i1] + S[9]) / 8; g1 = (S[i1 + 1] + S[10]) / 8; b1 = (S[i1 + 2] + S[11]) / 8;
      e = E0; t = E1; arrondir(r0, g0, b0, 31 / 255, 0, M5); arrondir(r1, g1, b1, 31 / 255, 3, M5); c0 = C[0]; c1 = C[1]; c2 = C[2]; c3 = C[3]; c4 = C[4]; c5 = C[5];
      dif = c3 - c0 > -5 && c3 - c0 < 4 && c4 - c1 > -5 && c4 - c1 < 4 && c5 - c2 > -5 && c5 - c2 < 4;
      if (dif) { d[p] = c0 << 3 | c3 - c0 & 7; d[p + 1] = c1 << 3 | c4 - c1 & 7; d[p + 2] = c2 << 3 | c5 - c2 & 7; r0 = M5[c0]; g0 = M5[c1]; b0 = M5[c2]; r1 = M5[c3]; g1 = M5[c4]; b1 = M5[c5]; }
      else {
        E0 = e; E1 = t; arrondir(r0, g0, b0, 1 / 17, 0, M4); arrondir(r1, g1, b1, 1 / 17, 3, M4); c0 = C[0]; c1 = C[1]; c2 = C[2]; c3 = C[3]; c4 = C[4]; c5 = C[5];
        d[p] = c0 << 4 | c3; d[p + 1] = c1 << 4 | c4; d[p + 2] = c2 << 4 | c5; r0 = M4[c0]; g0 = M4[c1]; b0 = M4[c2]; r1 = M4[c3]; g1 = M4[c4]; b1 = M4[c5];
      }
      L0 = r0 * 0.3 + g0 * 0.59 + b0 * 0.11; L1 = r1 * 0.3 + g1 * 0.59 + b1 * 0.11;
      /* l’écart de clarté de chaque point à la couleur de sa moitié, par colonnes */
      for (y = 0; y < 4; y++) for (x = 0, k = o + y * l * 4; x < 4; x++, k += 4) {
        s = f ? y >> 1 : x >> 1; h = a[k] * 0.3 + a[k + 1] * 0.59 + a[k + 2] * 0.11 - (s ? L1 : L0); A[x * 4 + y] = h; if (h < 0) h = -h; if (s) { if (h > m1) m1 = h; } else if (h > m0) m0 = h;
      }
      for (s = 0; s < 2; s++) {
        m = (s ? m1 : m0) * 0.92; best = 1e18; bt = 0; for (t = 0; t < 7 && PAS[t * 2 + 1] < m; t++);
        for (w = t < 7 ? t + 1 : 7, t = t > 1 ? t - 2 : 0; w >= t; w--) {
          i0 = PAS[w * 2]; i1 = PAS[w * 2 + 1]; seuil = (i0 + i1) / 2; e = 0;
          for (q = 0; q < 8; q++) { h = A[f ? (q >> 1) * 4 + s * 2 + (q & 1) : s * 8 + q]; if (h < 0) h = -h; h -= h < seuil ? i0 : i1; e += h * h; }
          if (e < best) { best = e; bt = w; }
        }
        seuil = (PAS[bt * 2] + PAS[bt * 2 + 1]) / 2; ta |= bt << (s ? 2 : 5);
        for (q = 0; q < 8; q++) { k = f ? (q >> 1) * 4 + s * 2 + (q & 1) : s * 8 + q; h = A[k]; if (h < 0) { hi |= 1 << k; h = -h; } if (h >= seuil) lo |= 1 << k; }
      }
      d[p + 3] = ta | (dif ? 2 : 0) | f; d[p + 4] = hi >> 8; d[p + 5] = hi & 255; d[p + 6] = lo >> 8; d[p + 7] = lo & 255;
    }
    /* le carreau tel que le montre un miroir debout (m = 1), couché (2), ou les deux (3) */
    function plier(px, m) {
      var a = new Uint32Array(px.buffer, px.byteOffset, T * T), i, j, k, n = 0, t;
      for (j = 0; j < T; j++) for (i = 0; i < T; i++, n++) { k = (m & 2 ? T - 1 - j : j) * T + (m & 1 ? T - 1 - i : i); if (k > n) { t = a[n]; a[n] = a[k]; a[k] = t; } }
    }
    /* tout un carreau, par étapes d’une fraction de milliseconde : rend une fonction à rappeler tant qu’elle ne dit pas vrai */
    function tache(px, sortie, pas, miroir) {
      var e = 0, n = 0, l = T, a = px, k = 0, p = 0; if (miroir) plier(px, miroir);
      return function () {
        var i, m;
        if (e === 0) { peser(px, pas); e++; return false; }
        if (e < 9) { tons(px, e * 32 - 32, e * 32); e++; return false; }
        if (e === 9) { for (i = 0, m = T; i < R.length; i++, m >>= 1) moitie(i ? R[i - 1] : px, m, R[i]); e++; return false; }
        for (i = 0; i < 256; i++) {
          m = l >> 2; if (k % m === 0) E0 = E1 = 0; bloc(a, ((k / m | 0) * l + k % m) * 16, l, sortie, p); p += 8;
          if (++k === m * m) { k = 0; if (l === 4) return true; a = R[n++]; l >>= 1; }
        }
        return false;
      };
    }
    return { tache: tache, tons: tons, bloc: bloc };
  }
  /* dans l’ouvrier : une demande à la fois, dans l’ordre où elles arrivent */
  function ouvrage(A) {
    var self_ = self, toile = null, g = null, file = [], libre = true, O = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
    try { toile = new OffscreenCanvas(256, 256); g = toile.getContext('2d', { willReadFrequently: true }); if (!g || typeof createImageBitmap !== 'function') toile = null; } catch (e) { toile = null; }
    function rend(m, px) { var o = new Uint8Array(m.t), f = A.tache(px, o, m.pas, m.mi); while (!f()); self_.postMessage({ n: m.n, t: m.t }, [m.t]); }
    function rate(m, e) { self_.postMessage({ n: m.n, t: m.t, e: String(e && e.message || e) }, [m.t]); }
    function suite() {
      var m = file.shift(); if (!m) { libre = true; return; } libre = false;
      if (m.px) { try { rend(m, new Uint8ClampedArray(m.px)); } catch (e) { rate(m, e); } suite(); return; }
      createImageBitmap(m.b, O).then(null, function () { return createImageBitmap(m.b); }).then(function (i) { g.drawImage(i, 0, 0); if (i.close) i.close(); rend(m, g.getImageData(0, 0, 256, 256).data); }).then(null, function (e) { rate(m, e); }).then(suite);
    }
    self_.onmessage = function (e) { file.push(e.data); if (libre) suite(); };
    self_.postMessage({ pret: true, seul: !!toile });
  }

  /* ================================================================== 2. nuanceurs */
  function glsl(Q, avecRelief) {
    var N2 = Q.par * Q.par, D = Q.portees.map(function (v) { return v.toFixed(1); }), E = [0.2, 0.4, 0.8].map(function (pas) { return (1 / (pas * T * Q.par)).toFixed(9); });
    return {
      /* au sommet : vPh = poids des trois couches, puis du relief fin ; vPhM = le ton moyen du lieu, à un mètre et demi près, déjà pesé. qPhoto(p, d, raide) : p depuis le coin du carré (m), d distance à l’œil ; raide : 0 à plat, 1 sur une paroi, où photo et relief fins s’effacent (vus d’en haut, ils n’y feraient que des coulures) ; vPhP le redit au point */
      sommet: [
        'uniform vec4 uPhN[ ' + (3 * N2 >> 2) + ' ]; uniform vec4 uPhC[ 4 ]; uniform mediump sampler2DArray uPhF; varying vec4 vPh; varying vec3 vPhM; varying float vPhP;',      // uPhC : milieu de la fenêtre (m), demi-côté, côté d’un carreau ; la quatrième est celle du relief
        'float qPhN( const in int c, const in ivec2 n ) { int k = c * ' + N2 + ' + ( n.y & ' + (Q.par - 1) + ' ) * ' + Q.par + ' + ( n.x & ' + (Q.par - 1) + ' ); return uPhN[ k >> 2 ][ k & 3 ]; }',
        'float qPhP( const in int c, const in vec2 p ) {',
        '  vec4 C = uPhC[ c ]; vec2 d = abs( p - C.xy ); if ( max( d.x, d.y ) >= C.z ) return 0.0;',
        '  vec2 g = p / C.w, b = floor( g ), f = g - b; ivec2 n = ivec2( b );',
        '  return smoothstep( 0.0, 0.6, mix( mix( qPhN( c, n ), qPhN( c, n + ivec2( 1, 0 ) ), f.x ), mix( qPhN( c, n + ivec2( 0, 1 ) ), qPhN( c, n + 1 ), f.x ), f.y ) );',
        '}',
        'vec4 qPhoto( const in vec2 p, const in float d, const in float raide ) {',
        '  vPhP = raide;',
        '  vec4 w = vec4( d < ' + D[1] + ' ? qPhP( 0, p ) * ( 1.0 - smoothstep( ' + D[0] + ', ' + D[1] + ', d ) ) : 0.0, d < ' + D[3] + ' ? qPhP( 1, p ) * ( 1.0 - smoothstep( ' + D[2] + ', ' + D[3] + ', d ) ) : 0.0,',
        '    d < ' + D[5] + ' ? qPhP( 2, p ) * ( 1.0 - smoothstep( ' + D[4] + ', ' + D[5] + ', d ) ) : 0.0, 0.0 );',
        '  vec2 e = abs( p - uPhC[ 3 ].xy ) / uPhC[ 3 ].z; w.w = uPhC[ 3 ].w * ( 1.0 - smoothstep( 0.80, 0.94, max( e.x, e.y ) ) ); w *= 1.0 - raide;',
        '  float r = 1.0 - w.x; vPhM = vec3( 0.0 );',
        '  if ( w.x > 0.004 ) vPhM = textureLod( uPhF, vec3( p * ' + E[0] + ', 0.0 ), 3.0 ).rgb * w.x;',
        '  if ( w.y * r > 0.004 ) vPhM += textureLod( uPhF, vec3( p * ' + E[1] + ', 1.0 ), 2.0 ).rgb * ( w.y * r ); r *= 1.0 - w.y;',
        '  if ( w.z * r > 0.004 ) vPhM += textureLod( uPhF, vec3( p * ' + E[2] + ', 2.0 ), 1.0 ).rgb * ( w.z * r );',
        '  return w;',
        '}'
      ].join('\n'),
      /*
       * Au point. qPhotoFine rend la photo (lumière linéaire) déjà pesée, et ce qui reste à la photo de base. qPhotoPente : ce que la clarté laisse deviner du relief, en pente vers « l » (le soleil) ; une lecture de plus.
       * qReliefFin : pente à ajouter à la normale (x, z), puis ce qui dépasse (au-dessus de 0) ou se creuse.
       */
      sol: [
        'uniform mediump sampler2DArray uPhF; varying vec4 vPh; varying vec3 vPhM; varying float vPhP; float qPhL = - 1.0, qPhY = 0.0;',              // la couche la plus fine que ce point a lue, et sa clarté
        'const vec3 qPhE = vec3( ' + E.join(', ') + ' );',
        'vec3 qPhLit( const in vec2 p, const in vec2 dx, const in vec2 dy, const in float c, const in float e ) {',
        '  vec3 t = textureGrad( uPhF, vec3( p * e, c ), dx * e, dy * e ).rgb; if ( qPhL < 0.0 ) { qPhL = c; qPhY = dot( t, vec3( 0.2126, 0.7152, 0.0722 ) ); } return t;',
        '}',
        'vec3 qPhotoFine( const in vec2 p, const in vec2 dx, const in vec2 dy, out float reste ) {',
        '  vec3 c = vec3( 0.0 ); reste = 1.0;',
        '  if ( vPh.x > 0.004 ) { c = qPhLit( p, dx, dy, 0.0, qPhE.x ) * vPh.x; reste -= vPh.x; }',
        '  float a = vPh.y * reste; if ( a > 0.004 ) { c += qPhLit( p, dx, dy, 1.0, qPhE.y ) * a; reste -= a; }',
        '  a = vPh.z * reste; if ( a > 0.004 ) { c += qPhLit( p, dx, dy, 2.0, qPhE.z ) * a; reste -= a; }',
        '  return c;',
        '}',
        'float qPhotoPente( const in vec2 p, const in vec2 l, const in vec2 dx, const in vec2 dy ) {',
        '  if ( qPhL < 0.0 || qPhL > 1.5 ) return 0.0; float e = qPhL < 0.5 ? qPhE.x : qPhE.y, d = qPhL < 0.5 ? 0.30 : 0.50;',
        '  vec3 t = textureGrad( uPhF, vec3( ( p + normalize( l + 1e-4 ) * d ) * e, qPhL ), dx * e, dy * e ).rgb;',
        '  return clamp( ( dot( t, vec3( 0.2126, 0.7152, 0.0722 ) ) - qPhY ) * 1.5, - 0.30, 0.30 );',
        '}',
        avecRelief ? 'uniform mediump sampler2D uPhR;' : '',
        'vec3 qReliefFin( const in vec2 p, const in vec2 dx, const in vec2 dy ) {',
        avecRelief ? '  vec3 r = ( textureGrad( uPhR, ( p + 0.25 ) * ' + (2 / Q.tore).toFixed(9) + ', dx * ' + (2 / Q.tore).toFixed(9) + ', dy * ' + (2 / Q.tore).toFixed(9) + ' ).rgb - vec3( 16.0 / 31.0, 32.0 / 63.0, 16.0 / 31.0 ) ) * 2.0; return vec3( r.xy * abs( r.xy ), r.z );' : '  return vec3( 0.0 );',
        '}'
      ].join('\n')
    };
  }

  /* ================================================================== 3. le relief fin : un tore de pentes et de creux */
  /*
   * Un point tous les 50 cm, sur les nœuds du laser. Rouge et vert : l’écart de pente (x, z) avec le relief adouci à un mètre près, racine carrée gardant son signe (fin près de zéro, un pour un au plus) ; bleu : ce
   * qui dépasse de ses voisins (un mètre, puis deux mètres et demi à la ronde) ou se creuse. 16, 32 et 16 : rien.
   */
  function Relief(gl, renderer, THREE, rel, cote) {
    var C = 64, M = 12, B = C + 2 * M, n = cote / C, me = { octets: 0, faits: 0, msMax: 0, U: null }, F = rel.fin || null, E = F ? F.e : null, NF = 2 * (rel.n - 1) + 1, N1 = rel.n, H = rel.h, UB = rel.unite, UF = F ? F.unite : 0;
    var a = new Int32Array(n * n).fill(-1), ci = 1e9, cj = 1e9, reste = 0, h = new Float32Array(B * B), l1 = new Float32Array(B * B), l2 = new Float32Array(B * B), tmp = new Float32Array(B * B), ligne = new Float32Array(B + 8), px = [], d16 = new Uint16Array(5461), g = gl.createTexture(), k, t, niv = 7, ani;
    for (k = C; k >= 1; k >>= 1) px.push(new Float32Array(k * k * 3));
    renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, g); gl.texStorage2D(gl.TEXTURE_2D, niv, gl.RGB565, cote, cote);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    ani = gl.getExtension('EXT_texture_filter_anisotropic'); if (ani) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, renderer.capabilities.getMaxAnisotropy()));
    d16.fill(16 << 11 | 32 << 5 | 16); reglages(); for (k = 0; k < n * n; k++) envoyer(k); renderer.state.unbindTexture();
    t = me.texture = new THREE.DataTexture(null, cote, cote); renderer.properties.get(t).__webglTexture = g;                         /* le moteur la prend telle quelle : sa version reste à zéro */
    for (k = 0; k < niv; k++) me.octets += (cote >> k) * (cote >> k) * 2;
    function reglages() { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2); }
    function envoyer(s) { var X = s % n, Z = s / n | 0, k, c = C, p = 0; for (k = 0; k < niv; k++, c >>= 1) { gl.texSubImage2D(gl.TEXTURE_2D, k, X * c, Z * c, c, c, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, d16, p); p += c * c; } }
    /* deux moyennes glissantes de 2r + 1 points, en long puis en travers : presque une cloche */
    function adoucir(de, vers, r) {
      var q, x, y, s, p, f = 1 / (2 * r + 1), u = de, v = tmp, w;
      for (q = 0; q < 4; q++) {
        for (y = 0; y < B; y++) {                                          /* chaque passe rend l’image couchée : la suivante la relève */
          p = y * B; s = u[p] * (r + 1); for (x = 1; x <= r; x++) s += u[p + x];
          for (x = 0; x < B; x++) { v[x * B + y] = s * f; s += u[p + (x + r + 1 < B ? x + r + 1 : B - 1)] - u[p + (x > r ? x - r : 0)]; }
        }
        w = q ? u : vers; u = v; v = w;
      }
      if (u !== vers) vers.set(u);
    }
    function carreau(i, j) {
      var I = i * C - M, J = j * C - M, x, y, q, r, r0, r1, r2, r3, w, p, o, c, k, s, z, b, m = 0, A, D;
      for (y = 0; y < B; y++) {
        q = borne(J + y, 0, NF - 1); r = q >> 1; w = q & 1; r1 = r * N1; r2 = Math.min(N1 - 1, r + 1) * N1; r0 = Math.max(0, r - 1) * N1; r3 = Math.min(N1 - 1, r + 2) * N1; o = (I >> 1) - 1;
        for (x = 0; x < (B >> 1) + 4; x++) { p = borne(o + x, 0, N1 - 1); ligne[x] = w ? (9 * (H[r1 + p] + H[r2 + p]) - H[r0 + p] - H[r3 + p]) * 0.0625 : H[r1 + p]; }
        for (x = 0, p = y * B; x < B; x++, p++) {
          c = (x >> 1) + 1; h[p] = (x & 1 ? (9 * (ligne[c] + ligne[c + 1]) - ligne[c - 1] - ligne[c + 2]) * 0.0625 : ligne[c]) * UB;
          if (E) h[p] += E[q * NF + borne(I + x, 0, NF - 1)] * UF;
        }
      }
      adoucir(h, l1, 2); adoucir(h, l2, 5);
      A = px[0];
      for (y = 0, k = 0; y < C; y++) for (x = 0, p = (y + M) * B + M; x < C; x++, p++, k += 3) {
        A[k] = h[p - 1] - h[p + 1] - l1[p - 1] + l1[p + 1]; A[k + 1] = h[p - B] - h[p + B] - l1[p - B] + l1[p + B]; A[k + 2] = 1.3 * (h[p] - l1[p]) + 0.6 * (h[p] - l2[p]);
      }
      for (q = 0, c = C; q < niv; q++, c >>= 1) {
        A = px[q];
        if (q) { D = px[q - 1]; r = c * 6; for (y = 0, k = 0; y < c; y++) for (x = 0, p = y * 2 * r; x < c; x++, p += 6, k += 3) for (s = 0; s < 3; s++) A[k + s] = (D[p + s] + D[p + 3 + s] + D[p + r + s] + D[p + r + 3 + s]) * 0.25; }
        for (k = 0; k < c * c * 3; k += 3) {
          s = A[k]; z = A[k + 1]; b = A[k + 2]; s = s < 0 ? -Math.sqrt(-s) : Math.sqrt(s); z = z < 0 ? -Math.sqrt(-z) : Math.sqrt(z);
          d16[m++] = borne(16.5 + 15 * s, 1, 31) << 11 | borne(32.5 + 31 * z, 1, 63) << 5 | borne(16.5 + 15.5 * b, 0, 31);
        }
      }
    }
    /* la fenêtre suit ; ce qui manque se calcule au plus près d’abord. tout : jusqu’au bout, sans regarder l’heure ; rend ce qui reste à faire */
    me.maj = function (x, z, ms, tout) {
      var c = C / 2, i, j, s, u, v, w, best, bi, bj, t0 = maintenant(), t1, un = false;
      if (Math.abs(x / c - ci) > 0.7 || Math.abs(z / c - cj) > 0.7) { ci = Math.round(x / c); cj = Math.round(z / c); reste = 1; me.U.set(ci * c, cj * c, n * c / 2, me.U.w); }
      if (!reste || ms <= 0) return reste;
      do {
        best = 1e9; reste = 0;
        for (j = cj - n / 2; j < cj + n / 2; j++) for (i = ci - n / 2; i < ci + n / 2; i++) {
          s = (j & n - 1) * n + (i & n - 1); v = (j + 4096) * 8192 + i + 4096; if (a[s] === v) continue;
          reste++; u = Math.abs((i + 0.5) * c - x); w = Math.abs((j + 0.5) * c - z); if (w > u) u = w; if (u < best) { best = u; bi = i; bj = j; }
        }
        if (!reste) break;
        t1 = maintenant(); carreau(bi, bj); s = (bj & n - 1) * n + (bi & n - 1); a[s] = (bj + 4096) * 8192 + bi + 4096; reste--; me.faits++;
        renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, g); reglages(); envoyer(s); un = true;
        t1 = maintenant() - t1; if (t1 > me.msMax) me.msMax = t1;
      } while (reste && (tout || maintenant() - t0 + t1 < ms));
      if (un) renderer.state.unbindTexture();
      return reste;
    };
    me.detruire = function () { t.dispose(); gl.deleteTexture(g); H = E = null; };
    return me;
  }

  /* ================================================================== 4. la photo : trois tores de carreaux */
  function creer(o) {
    var THREE = o.THREE, renderer = o.renderer, gl = renderer.getContext(), P = o.paquet, nomQ = String(o.qualite || 'normale').replace(/^quad-/, ''), Q = NIVEAUX[nomQ] || NIVEAUX.normale;
    var x = renderer.capabilities.isWebGL2 ? gl.getExtension('WEBGL_compressed_texture_etc') : null, par = Q.par, N2 = par * par, cote = par * T, FORMAT, A = gl.TEXTURE_2D_ARRAY, g = null, texture, ani, k;
    var MO = P && COUCHES.map(function (n) { return P.fiche.mosaiques[n]; });
    if (!x || !MO || MO.some(function (m) { return !m || m.cote !== T; })) return null;
    FORMAT = x.COMPRESSED_SRGB8_ETC2;
    g = gl.createTexture(); renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(A, g); gl.texStorage3D(A, NIV, FORMAT, cote, cote, 3);
    gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(A, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(A, gl.TEXTURE_WRAP_T, gl.REPEAT);
    ani = gl.getExtension('EXT_texture_filter_anisotropic'); if (ani) gl.texParameterf(A, ani.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy()));
    renderer.state.unbindTexture();
    texture = new THREE.DataArrayTexture(null, cote, cote, 3); renderer.properties.get(texture).__webglTexture = g;                   /* comme le relief : le moteur n’y touche pas */
    if (!lit()) { texture.dispose(); gl.deleteTexture(g); return null; }

    var U = { uPhF: { value: texture }, uPhN: { value: [] }, uPhC: { value: [] }, uPhR: { value: null } }, rel = null, mort = false;
    for (k = 0; k < 3 * N2 >> 2; k++) U.uPhN.value.push(new THREE.Vector4());
    for (k = 0; k < 4; k++) U.uPhC.value.push(new THREE.Vector4(-1e6, -1e6, k < 3 ? par * T * MO[k].pas / 2 : 1, k < 3 ? T * MO[k].pas : 0));
    if (o.relief && o.relief.h) { rel = Relief(gl, renderer, THREE, o.relief, Q.tore); rel.U = U.uPhC.value[3]; rel.U.w = 1; U.uPhR.value = rel.texture; }

    /* voulu : le numéro du carreau attendu dans chaque case, −1 s’il n’y en a pas (voir carreauDe) ; ici : celui qu’elle contient ; etat : 0 rien à y mettre, 1 à demander, 2 demandé, 3 en place ; fondu : 0 à 1 */
    var voulu = new Int32Array(3 * N2).fill(-1), ici = new Int32Array(3 * N2).fill(-1), etat = new Uint8Array(3 * N2), fondu = new Float32Array(3 * N2), caseI = new Int32Array(3 * N2), caseJ = new Int32Array(3 * N2), ci = [1e9, 1e9, 1e9], cj = [1e9, 1e9, 1e9], sale = true, aFaire = 0;
    var X = 0, Z = 0, arrivees = [], tampons = [], enVol = {}, nVol = 0, numero = 0, envois = 0, rates = 0, msMax = 0, moyen = -1, silence = 0, W = null, adresse = null, at = null, seule = null, toile = null, encre = null;

    /* un bloc d’un seul ton, posé dans la plus petite taille, peint sur un point puis relu : dire « je connais ce format » ne suffit pas */
    function lit() {
      var avant = renderer.getRenderTarget(), efface = renderer.autoClear, cible = null, geo = null, mat = null, m, lu = new Uint8Array(4), oui = false;
      try {
        renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(A, g);
        gl.compressedTexSubImage3D(A, NIV - 1, 0, 0, 1, 4, 4, 1, FORMAT, new Uint8Array([24 << 3, 12 << 3, 6 << 3, 2, 0, 0, 0, 0])); renderer.state.unbindTexture();
        cible = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }); geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
        mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: texture } }, depthTest: false, depthWrite: false, vertexShader: 'in vec3 position; void main() { gl_Position = vec4( position, 1.0 ); }',
          fragmentShader: 'precision highp float; precision highp sampler2DArray; uniform sampler2DArray t; out vec4 c; void main() { c = vec4( sqrt( textureLod( t, vec3( ' + (2 / (cote >> NIV - 1)).toFixed(6) + ', ' + (2 / (cote >> NIV - 1)).toFixed(6) + ', 1.0 ), ' + (NIV - 1) + '.0 ).rgb ), 1.0 ); }' });
        m = new THREE.Mesh(geo, mat); m.frustumCulled = false; renderer.autoClear = true; renderer.setRenderTarget(cible); renderer.render(m, new THREE.Camera()); renderer.readRenderTargetPixels(cible, 0, 0, 1, 1, lu);
        /* 198, 99 et 49, plus deux, rendus en lumière linéaire, puis leur racine */
        oui = Math.abs(lu[0] - 195) < 9 && Math.abs(lu[1] - 92) < 9 && Math.abs(lu[2] - 47) < 9;
      } catch (e) { oui = false; }
      renderer.autoClear = efface; renderer.setRenderTarget(avant); if (cible) cible.dispose(); if (geo) geo.dispose(); if (mat) mat.dispose();
      return oui;
    }

    /* ---------- qui serre les carreaux : 2, l’ouvrier fait tout ; 1, l’image se déplie ici ; 0, tout se fait ici, par tranches */
    (function embaucher() {
      try {
        if (o.sansOuvrier || typeof Worker === 'undefined' || !URL.createObjectURL) throw 0;
        adresse = URL.createObjectURL(new Blob(['(' + ouvrage.toString() + ')((' + atelier.toString() + ')());'], { type: 'text/javascript' })); W = new Worker(adresse);
        W.onmessage = function (e) {
          var m = e.data, v; silence = 0;
          if (m.pret) { moyen = m.seul && !o.sansToile ? 2 : 1; return; }
          v = enVol[m.n]; if (!v) return; delete enVol[m.n]; nVol--;
          if (m.e) { rates++; tampons.push(m.t); perdre(v); return; }
          v.t = m.t; arrivees.push(v);
        };
        W.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); renvoyer(); };
      } catch (e) { renvoyer(); }
    })();
    /* l’ouvrier a failli, ou ne répond plus depuis huit secondes de jeu : on fait sans, et ses demandes repartent à zéro */
    function renvoyer() {
      var n; if (W) W.terminate(); W = null; if (adresse) URL.revokeObjectURL(adresse); adresse = null; moyen = 0;
      if (mort) return; for (n in enVol) if (etat[enVol[n].c] === 2) { etat[enVol[n].c] = 1; aFaire++; } enVol = {}; nVol = 0;
    }
    /* un carreau illisible : sa case attendra qu’on revienne */
    function perdre(v) { if (voulu[v.c] === v.id) { etat[v.c] = 0; sale = true; } }
    function demander() {
      var l, c, id, m, d, e, best = 1e9, bc = -1, v, b;
      for (c = 0; c < 3 * N2; c++) {
        if (etat[c] !== 1) continue; l = c / N2 | 0; b = T * MO[l].pas;
        d = Math.abs((caseI[c] + 0.5) * b - X); e = Math.abs((caseJ[c] + 0.5) * b - Z); if (e > d) d = e; d /= Q.portees[l * 2 + 1]; if (d < best) { best = d; bc = c; }
      }
      if (bc < 0) { aFaire = 0; return false; }
      l = bc / N2 | 0; id = voulu[bc]; m = MO[l]; c = id % (m.nx * m.ny); b = P.morceau(m.debuts[c], m.poids[c], m.type); v = { c: bc, id: id, l: l, t: null, n: ++numero, pas: m.pas, mi: id / (m.nx * m.ny) | 0 };
      etat[bc] = 2; aFaire--; enVol[v.n] = v; nVol++;
      if (moyen === 2) { W.postMessage({ n: v.n, b: b, pas: v.pas, mi: v.mi, t: d = tampons.pop() || new ArrayBuffer(OCTETS) }, [d]); return true; }
      createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then(null, function () { return createImageBitmap(b); }).then(function (i) {
        if (mort || enVol[v.n] !== v) { if (i.close) i.close(); return; }
        if (!toile) { toile = document.createElement('canvas'); toile.width = toile.height = T; encre = toile.getContext('2d', { willReadFrequently: true }); }
        encre.drawImage(i, 0, 0); if (i.close) i.close(); var px = encre.getImageData(0, 0, T, T).data, t = tampons.pop() || new ArrayBuffer(OCTETS);
        if (W) { W.postMessage({ n: v.n, px: px.buffer, pas: v.pas, mi: v.mi, t: t }, [px.buffer, t]); return; }
        v.t = t; at = at || atelier(); v.f = at.tache(px, new Uint8Array(t), v.pas, v.mi); seule = v;
      }).then(null, function () { if (enVol[v.n] === v) { delete enVol[v.n]; nVol--; rates++; perdre(v); } });
      return true;
    }
    /* sans ouvrier : une tranche de ce que l’on serre ; un seul carreau à la fois, l’atelier n’a qu’un établi */
    function travailler(ms) {
      var t0, v = seule; if (!v) return; t0 = maintenant();
      do { if (v.f()) { seule = null; v.f = null; if (enVol[v.n] === v) { delete enVol[v.n]; nVol--; arrivees.push(v); } else tampons.push(v.t); return; } } while (maintenant() - t0 < ms);
    }
    /* n carreaux au plus vont dans la carte graphique, avec toutes leurs tailles */
    function poser(n, net) {
      var v, d, X_, Z_, k, c, p, q, lie = false, t0 = maintenant();
      while (n > 0 && arrivees.length) {
        v = arrivees.shift();
        if (voulu[v.c] === v.id) {
          if (!lie) { renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(A, g); lie = true; }
          d = new Uint8Array(v.t); q = v.c % N2; X_ = q % par; Z_ = q / par | 0;
          for (k = 0, c = T, p = 0; k < NIV; k++, c >>= 1) { gl.compressedTexSubImage3D(A, k, X_ * c, Z_ * c, v.l, c, c, 1, FORMAT, d, p, c * c >> 1); p += c * c >> 1; }
          ici[v.c] = v.id; etat[v.c] = 3; fondu[v.c] = net ? 1 : 0.001; sale = true; envois++; n--;
        }
        if (tampons.length < 4) tampons.push(v.t);
      }
      if (lie) { renderer.state.unbindTexture(); d = maintenant() - t0; if (d > msMax) msMax = d; }
    }
    /*
     * Le carreau de la case (i, j). Au-delà du bord de la carte, le terrain est plié (quad-decor.js, creerOurlet) : c’est celui d’en face, dans un miroir (tache) ; son numéro porte alors, en plus, de quel miroir. Sans lui la case
     * restait vide, et la photo fine s’effaçait dans les cinquante à deux cents derniers mètres de la carte.
     */
    function carreauDe(m, i, j) {
      var n = Math.round(2 * MO[0].nx * MO[0].pas / m.pas) - 1, a = i < 0 ? -1 - i : Math.min(i, n - i), b = j < 0 ? -1 - j : Math.min(j, n - j);
      return a >= 0 && b >= 0 && a < m.nx && b < m.ny && m.poids[b * m.nx + a] ? b * m.nx + a + m.nx * m.ny * ((a !== i ? 1 : 0) + (b !== j ? 2 : 0)) : -1;
    }
    /* la fenêtre de la couche l, autour de (x, z), depuis le coin */
    function centrer(l, x, z) {
      var m = MO[l], b = T * m.pas, i, j, c, id, r;
      if (Math.abs(x / b - ci[l]) < 0.65 && Math.abs(z / b - cj[l]) < 0.65) return;
      ci[l] = Math.round(x / b); cj[l] = Math.round(z / b); U.uPhC.value[l].x = ci[l] * b; U.uPhC.value[l].y = cj[l] * b;
      for (r = 0; r < N2; r++) {
        i = ci[l] - par / 2 + r % par; j = cj[l] - par / 2 + (r / par | 0); c = l * N2 + (j & par - 1) * par + (i & par - 1); id = carreauDe(m, i, j); caseI[c] = i; caseJ[c] = j;
        if (voulu[c] === id) continue;
        voulu[c] = id; fondu[c] = 0; etat[c] = id < 0 ? 0 : ici[c] === id ? 3 : 1; if (etat[c] === 3) fondu[c] = 0.001;
      }
      aFaire = 0; for (c = 0; c < 3 * N2; c++) if (etat[c] === 1) aFaire++;
      sale = true;
    }
    /* les poids : à chaque nœud, le moindre de ses quatre carreaux ; au bord de la fenêtre, zéro */
    function peser() {
      var l, i, j, a, b, c, d, p = par - 1, N = U.uPhN.value, q, v, w;
      for (l = 0; l < 3; l++) for (j = 0; j < par; j++) for (i = 0; i < par; i++) {
        v = 0;
        if (i !== (ci[l] - par / 2 & p) && j !== (cj[l] - par / 2 & p)) {
          a = fondu[l * N2 + j * par + i]; b = fondu[l * N2 + j * par + (i - 1 & p)]; c = fondu[l * N2 + (j - 1 & p) * par + i]; d = fondu[l * N2 + (j - 1 & p) * par + (i - 1 & p)]; v = Math.min(a, b, c, d); v = v * v * (3 - 2 * v);
        }
        q = l * N2 + j * par + i; w = N[q >> 2]; q &= 3; if (q === 0) w.x = v; else if (q === 1) w.y = v; else if (q === 2) w.z = v; else w.w = v;
      }
    }
    function maj(x, z, vx, vz, ms, dt) {
      var l, b, c, f; if (mort) return; x -= o.x0; z -= o.z0; dt = dt === undefined ? 1 / 60 : dt; vx = vx || 0; vz = vz || 0;
      X = x + borne(vx * 1.5, -40, 40); Z = z + borne(vz * 1.5, -40, 40);
      for (l = 0; l < 3; l++) { b = T * MO[l].pas * 0.8; centrer(l, x + borne(vx * 1.5, -b, b), z + borne(vz * 1.5, -b, b)); }
      if (W && (nVol || moyen < 0) && (silence += dt) > 8) renvoyer();
      if (!W && moyen === 0) travailler(Math.max(ms || 0, 1));
      poser(arrivees.length > 3 ? 2 : 1, false);
      if (moyen >= 0) while (aFaire > 0 && nVol + arrivees.length < (moyen ? 4 : 1) && demander());
      f = dt / 0.7; for (c = 0; c < 3 * N2; c++) if (fondu[c] > 0 && fondu[c] < 1) { fondu[c] = Math.min(1, fondu[c] + f); sale = true; }
      if (sale) { sale = false; peser(); }
      if (rel) rel.maj(X, Z, ms || 1);
    }
    /* combien de carreaux manquent encore à moins de r fois la portée de leur couche */
    function manque(r) {
      var c, l, b, n = 0, d, e; for (c = 0; c < 3 * N2; c++) {
        if (etat[c] !== 1 && etat[c] !== 2) continue; l = c / N2 | 0; b = T * MO[l].pas; d = Math.abs((caseI[c] + 0.5) * b - X) - b / 2; e = Math.abs((caseJ[c] + 0.5) * b - Z) - b / 2; if (Math.max(d, e) < r * Q.portees[l * 2 + 1]) n++;
      }
      return n;
    }
    var sauts = 0;
    function pret(x, z) {
      var fin = maintenant() + 7000, moi = ++sauts; x -= o.x0; z -= o.z0;
      return new Promise(function (ok) {
        (function tour() {
          if (mort || moi !== sauts) { ok(); return; }
          var l, c, r; X = x; Z = z; for (l = 0; l < 3; l++) centrer(l, x, z);
          if (!W && moyen === 0) travailler(12);
          poser(12, true); if (moyen >= 0) while (aFaire > 0 && nVol + arrivees.length < (moyen ? 6 : 1) && demander());
          r = rel ? rel.maj(x, z, 8) : 0; if (moyen < 0 && maintenant() > fin - 3500) renvoyer();
          if ((r || manque(0.7)) && maintenant() < fin) { setTimeout(tour, 3); return; }
          for (c = 0; c < 3 * N2; c++) if (etat[c] === 3) fondu[c] = 1; peser(); ok();
        })();
      });
    }
    function stats() {
      var c, n = 0, a = 0; for (c = 0; c < 3 * N2; c++) { if (etat[c] === 3) n++; if (etat[c] === 1 || etat[c] === 2) a++; }
      return { octets: octets + (rel ? rel.octets : 0), photo: octets, relief: rel ? rel.octets : 0, places: n, attente: a, enVol: nVol, envois: envois, rates: rates, mode: moyen, msMax: Math.round(msMax * 100) / 100, reliefFaits: rel ? rel.faits : 0, reliefMsMax: rel ? Math.round(rel.msMax * 100) / 100 : 0 };
    }
    function detruire() {
      if (mort) return; mort = true; renvoyer(); enVol = {}; arrivees.length = tampons.length = 0; seule = null; if (toile) toile.width = 1; toile = encre = null;
      texture.dispose(); gl.deleteTexture(g); if (rel) rel.detruire(); rel = null; P = null;
    }
    var octets = 0; for (k = 0; k < NIV; k++) octets += 3 * (cote >> k) * (cote >> k) / 2;
    return { texture: texture, uniformes: U, glsl: glsl(Q, !!rel), maj: maj, pret: pret, stats: stats, detruire: detruire };
  }

  GG.sim.quadPhoto = { creer: creer, atelier: atelier, NIVEAUX: NIVEAUX };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadPhoto;
})(typeof self !== 'undefined' ? self : globalThis);
