/* ============================================================
   GGgames — Corniche : la rue. Bâtiments, arbres, mobilier, voie ferrée, objets des missions. GG.sim.rue

   Rien n’est rangé d’avance : data/corniche/b/ donne des contours, des hauteurs, des essences, des points ; tout le reste est bâti
   ici, à la demande, quand on s’en approche.
   - Bâtiment : ses vrais murs, une grille de travées et d’étages (volets, baies, vitrines, portes), un toit de tuiles à débord ou une
     terrasse, des balcons, puis de près les volets, appuis, descentes et climatiseurs en relief. Au loin, une boîte de dix triangles.
   - Arbre : un tronc, des branches et des grappes de feuillage bâtis en volume ; au loin, sa silhouette, cuite au démarrage d’après ce même modèle.
   - Tout le reste (bancs, panneaux, lampadaires, voie ferrée, cônes…) partage la même réserve de sommets : deux appels de dessin en tout.

   Repères : x est, z sud, y haut ; cap 0 = nord, 90 = est. Les contours tournent dans le sens des aiguilles vus du ciel.
   Les parties qui se calculent sans écran sont dans GG.sim.rue.calcul et vérifiées par tests/test_voiture_rue.js.
   ============================================================ */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var PAY = GG.sim.paysage || (typeof require === 'function' ? require('./voiture-paysage.js') : null), Tas = PAY.Tas;
  var TUNNEL = 1, VILLE = 4;
  /* zones du nuanceur des volumes */
  var Z_MUR = 1, Z_AVEUGLE = 2, Z_TUILE = 3, Z_TERRASSE = 4, Z_SOUS = 5, Z_PIERRE = 6, Z_ELEMENT = 7, Z_GENOISE = 8, Z_UNI = 9, Z_METAL = 10, Z_ENSEIGNE = 11, Z_STORE = 12, Z_GRILLE = 13, Z_VERRE = 14, Z_PANNEAU = 15, Z_BOIS = 16,
    Z_LAMPE = 17, Z_BALLAST = 18, Z_HERBE = 19, Z_CLIM = 20, Z_ACROTERE = 21, Z_FEU = 22, Z_PAILLE = 23, Z_ECRAN = 24, Z_FIL = 25;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  /* entre deux tranches de calcul : js/sim/charge.js, à défaut (essais) une minuterie */
  function ceder(f) { var c = GG.sim.charge; if (c && c.ceder) c.ceder(f); else setTimeout(f, 0); }
  function lisse(a, b, v) { v = (v - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); }
  function hache(a, b, c) {
    var h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function tirage(graine) { var g = (graine * 2654435761 + 12345) >>> 0 || 1; return function () { g ^= g << 13; g >>>= 0; g ^= g >>> 17; g ^= g << 5; g >>>= 0; return g / 4294967296; }; }

  /* ================================================================== 1. le brouillon : un objet s’y écrit avant d’aller dans la réserve */
  function Brouillon(cap) {
    return { cap: cap, n: 0, ni: 0, deborde: false, P: new Float32Array(cap * 4), V: new Int16Array(cap * 4), N: new Int8Array(cap * 4), C: new Uint8Array(cap * 4), D: new Uint8Array(cap * 4), I: new Uint32Array(cap * 3),
      r: 255, v: 255, b: 255, s: 0, m: 0, ec: 0, jour: 255, f: 0, ao: 255, nL: 0, L: new Float64Array(64) };
  }
  function vider(E) { E.n = E.ni = 0; E.deborde = false; E.r = E.v = E.b = 255; E.s = E.m = E.ec = E.f = 0; E.jour = E.ao = 255; E.nL = 0; }
  function teinte(E, r, v, b) { E.r = r; E.v = v; E.b = b; }
  /* lumière des lampadaires voisins, 0..255 = 0..2 fois l’éclairement au pied d’un mât (même loi que la route) */
  function eclat(E, x, y, z, nx, ny, nz) {
    var i, s = 0, dx, dy, dz, d2, L = E.L;
    for (i = 0; i < E.nL; i++) {
      dx = L[i * 4] - x; dy = L[i * 4 + 1] - y; dz = L[i * 4 + 2] - z; d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 1600) continue;
      s += L[i * 4 + 3] * Math.max(0.10, (nx * dx + ny * dy + nz * dz) / Math.sqrt(d2)) * 49 / (d2 + 6) * (dy > 0 ? Math.max(0.15, dy / Math.sqrt(d2)) : 0.06);
    }
    return Math.min(255, Math.round(s * 127));
  }
  /* u, v en mètres ; w hauteur au-dessus du sol ; k : mur, élément ou variante */
  function som(E, x, y, z, nx, ny, nz, zone, u, v, w, k) {
    var i = E.n, o = i * 4;
    if (i >= E.cap) { E.deborde = true; return 0; }
    E.n++;
    E.P[o] = x; E.P[o + 1] = y; E.P[o + 2] = z; E.P[o + 3] = u;
    E.V[o] = borne(Math.round(v * 256), -32767, 32767); E.V[o + 1] = borne(Math.round(w * 256), -32767, 32767); E.V[o + 2] = k; E.V[o + 3] = E.m;
    E.N[o] = Math.round(nx * 127); E.N[o + 1] = Math.round(ny * 127); E.N[o + 2] = Math.round(nz * 127); E.N[o + 3] = zone;
    E.C[o] = E.r; E.C[o + 1] = E.v; E.C[o + 2] = E.b; E.C[o + 3] = E.s;
    E.D[o] = E.nL ? eclat(E, x, y, z, nx, ny, nz) : E.ec; E.D[o + 1] = E.jour; E.D[o + 2] = E.f; E.D[o + 3] = E.ao;
    return i;
  }
  function tri(E, a, b, c) { var n = E.ni; if (n + 3 > E.I.length) { E.deborde = true; return; } E.I[n] = a; E.I[n + 1] = b; E.I[n + 2] = c; E.ni = n + 3; }
  /* rectangle : coin o, côtés a (u) et b (v), normale n ; (u0, v0) à (u1, v1) */
  function rect(E, ox, oy, oz, ax, ay, az, bx, by, bz, nx, ny, nz, zone, u0, v0, u1, v1, w0, w1, k) {
    var i = som(E, ox, oy, oz, nx, ny, nz, zone, u0, v0, w0, k);
    som(E, ox + ax, oy + ay, oz + az, nx, ny, nz, zone, u1, v0, w0, k);
    som(E, ox + ax + bx, oy + ay + by, oz + az + bz, nx, ny, nz, zone, u1, v1, w1, k);
    som(E, ox + bx, oy + by, oz + bz, nx, ny, nz, zone, u0, v1, w1, k);
    if ((ay * bz - az * by) * nx + (az * bx - ax * bz) * ny + (ax * by - ay * bx) * nz > 0) { tri(E, i, i + 1, i + 2); tri(E, i, i + 2, i + 3); } else { tri(E, i, i + 2, i + 1); tri(E, i, i + 3, i + 2); }
    return i;
  }
  /* pavé : centre au sol (x, y, z), T = (tx, tz) le long, largeur l, hauteur h, profondeur p ; faces : 1 devant (N = T tourné), 2 dos, 4 gauche, 8 droite, 16 dessus, 32 dessous */
  function pave(E, x, y, z, tx, tz, l, h, p, zone, k, faces, w) {
    var nx = -tz, nz = tx, a = l / 2, b = p / 2; w = w || 0; if (faces === undefined) faces = 31;
    if (faces & 1) rect(E, x - tx * a + nx * b, y, z - tz * a + nz * b, tx * l, 0, tz * l, 0, h, 0, nx, 0, nz, zone, 0, 0, l, h, w, w + h, k);
    if (faces & 2) rect(E, x + tx * a - nx * b, y, z + tz * a - nz * b, -tx * l, 0, -tz * l, 0, h, 0, -nx, 0, -nz, zone, 0, 0, l, h, w, w + h, k);
    if (faces & 4) rect(E, x - tx * a - nx * b, y, z - tz * a - nz * b, nx * p, 0, nz * p, 0, h, 0, -tx, 0, -tz, zone, 0, 0, p, h, w, w + h, k);
    if (faces & 8) rect(E, x + tx * a + nx * b, y, z + tz * a + nz * b, -nx * p, 0, -nz * p, 0, h, 0, tx, 0, tz, zone, 0, 0, p, h, w, w + h, k);
    if (faces & 16) rect(E, x - tx * a + nx * b, y + h, z - tz * a + nz * b, tx * l, 0, tz * l, -nx * p, 0, -nz * p, 0, 1, 0, zone, 0, 0, l, p, w + h, w + h, k);
    if (faces & 32) rect(E, x - tx * a + nx * b, y, z - tz * a + nz * b, tx * l, 0, tz * l, -nx * p, 0, -nz * p, 0, -1, 0, zone, 0, 0, l, p, w, w, k);
  }
  /* tube ou cône : de (x0, y0, z0) rayon r0 à (x1, y1, z1) rayon r1, n côtés, chapeaux facultatifs */
  function tube(E, x0, y0, z0, r0, x1, y1, z1, r1, n, zone, k, chapeau, w) {
    var ax = x1 - x0, ay = y1 - y0, az = z1 - z0, l = Math.sqrt(ax * ax + ay * ay + az * az) || 1, px, py, pz, qx, qy, qz, i, a, c, s, nx, ny, nz, m, d = E.n, pente = (r0 - r1) / l;
    ax /= l; ay /= l; az /= l; w = w || 0;
    if (Math.abs(ay) > 0.9) { px = 1; py = 0; pz = 0; } else { px = 0; py = 1; pz = 0; }
    qx = ay * pz - az * py; qy = az * px - ax * pz; qz = ax * py - ay * px; m = Math.sqrt(qx * qx + qy * qy + qz * qz); qx /= m; qy /= m; qz /= m;
    px = qy * az - qz * ay; py = qz * ax - qx * az; pz = qx * ay - qy * ax;
    for (i = 0; i <= n; i++) {
      a = i / n * Math.PI * 2; c = Math.cos(a); s = Math.sin(a); nx = px * c + qx * s; ny = py * c + qy * s; nz = pz * c + qz * s;
      som(E, x0 + nx * r0, y0 + ny * r0, z0 + nz * r0, borne(nx + ax * pente, -1, 1), borne(ny + ay * pente, -1, 1), borne(nz + az * pente, -1, 1), zone, a * (r0 + r1) * 0.5, 0, w, k);
      som(E, x1 + nx * r1, y1 + ny * r1, z1 + nz * r1, borne(nx + ax * pente, -1, 1), borne(ny + ay * pente, -1, 1), borne(nz + az * pente, -1, 1), zone, a * (r0 + r1) * 0.5, l, w + y1 - y0, k);
      if (i) { m = d + i * 2; tri(E, m - 2, m - 1, m + 1); tri(E, m - 2, m + 1, m); }
    }
    if (chapeau) {
      if (chapeau & 1) { m = E.n; for (i = 0; i < n; i++) { a = i / n * Math.PI * 2; c = Math.cos(a); s = Math.sin(a); som(E, x1 + (px * c + qx * s) * r1, y1 + (py * c + qy * s) * r1, z1 + (pz * c + qz * s) * r1, ax, ay, az, zone, c * r1, s * r1, w + y1 - y0, k); if (i > 1) tri(E, m, m + i, m + i - 1); } }
      if (chapeau & 2) { m = E.n; for (i = 0; i < n; i++) { a = i / n * Math.PI * 2; c = Math.cos(a); s = Math.sin(a); som(E, x0 + (px * c + qx * s) * r0, y0 + (py * c + qy * s) * r0, z0 + (pz * c + qz * s) * r0, -ax, -ay, -az, zone, c * r0, s * r0, w, k); if (i > 1) tri(E, m, m + i - 1, m + i); } }
    }
  }
  /* surface de révolution autour d’un axe vertical : profil [rayon, hauteur, …] */
  function tour(E, x, y, z, prof, n, zone, k, w) {
    var m = prof.length / 2, i, j, a, c, s, d = E.n, dr, dy, l; w = w || 0;
    for (j = 0; j < m; j++) {
      dr = (j < m - 1 ? prof[j * 2 + 2] : prof[j * 2]) - (j ? prof[j * 2 - 2] : prof[j * 2]); dy = (j < m - 1 ? prof[j * 2 + 3] : prof[j * 2 + 1]) - (j ? prof[j * 2 - 1] : prof[j * 2 + 1]); l = Math.sqrt(dr * dr + dy * dy) || 1;
      for (i = 0; i <= n; i++) { a = i / n * Math.PI * 2; c = Math.cos(a); s = Math.sin(a); som(E, x + c * prof[j * 2], y + prof[j * 2 + 1], z + s * prof[j * 2], c * dy / l, -dr / l, s * dy / l, zone, a * prof[j * 2], prof[j * 2 + 1], w + prof[j * 2 + 1], k); }
      if (j) for (i = 0; i < n; i++) { a = d + (j - 1) * (n + 1) + i; tri(E, a, a + n + 1, a + n + 2); tri(E, a, a + n + 2, a + 1); }
    }
  }

  /* ================================================================== 2. géométrie des contours */
  function aire(X, Z) { var a = 0, i, j, n = X.length; for (i = 0; i < n; i++) { j = (i + 1) % n; a += X[i] * Z[j] - X[j] * Z[i]; } return a / 2; }
  function dedans(X, Z, x, z) { var c = false, i, j, n = X.length; for (i = 0, j = n - 1; i < n; j = i++) if ((Z[i] > z) !== (Z[j] > z) && x < (X[j] - X[i]) * (z - Z[i]) / (Z[j] - Z[i]) + X[i]) c = !c; return c; }
  /* retire les points presque alignés ou trop proches ; rend { x, z } */
  function simplifier(X, Z, tol) {
    var x = X.slice(), z = Z.slice(), i, a, b, n, best, bi, dx, dz, l, d;
    while (x.length > 3) {
      n = x.length; best = tol; bi = -1;
      for (i = 0; i < n; i++) {
        a = (i + n - 1) % n; b = (i + 1) % n; dx = x[b] - x[a]; dz = z[b] - z[a]; l = Math.sqrt(dx * dx + dz * dz);
        d = l < 1e-6 ? 0 : Math.abs((x[i] - x[a]) * dz - (z[i] - z[a]) * dx) / l;
        if (d < best) { best = d; bi = i; }
      }
      if (bi < 0) break;
      x.splice(bi, 1); z.splice(bi, 1);
    }
    return { x: x, z: z };
  }
  /* triangulation par oreilles : indices, dans le sens du contour (aire positive) */
  function oreilles(X, Z) {
    var n = X.length, V = [], T = [], i, j, a, b, c, ok, garde = 0;
    for (i = 0; i < n; i++) V.push(i);
    if (aire(X, Z) < 0) V.reverse();
    function k(p, q, r2) { return (X[q] - X[p]) * (Z[r2] - Z[p]) - (Z[q] - Z[p]) * (X[r2] - X[p]); }
    i = 0;
    while (V.length > 3 && garde < V.length + 1) {
      n = V.length; a = V[(i + n - 1) % n]; b = V[i % n]; c = V[(i + 1) % n]; ok = k(a, b, c) > 1e-9;
      if (ok) for (j = 0; j < n; j++) { var p = V[j]; if (p === a || p === b || p === c) continue; if (k(a, b, p) >= 0 && k(b, c, p) >= 0 && k(c, a, p) >= 0) { ok = false; break; } }
      if (ok || (garde === n && k(a, b, c) > -1e-6)) { if (ok) T.push(a, b, c); V.splice(i % n, 1); garde = 0; i = i % n; if (i >= V.length) i = 0; } else { i = (i + 1) % n; garde++; }
    }
    if (V.length === 3) T.push(V[0], V[1], V[2]);
    return T;
  }
  /* polygone convexe {x, z, o} (o : arête du contour ou −1) coupé par a·x + b·z + c ≥ 0 */
  function couper(Q, a, b, c, marque) {
    var n = Q.x.length, x = [], z = [], o = [], i, j, d0, d1, t;
    for (i = 0; i < n; i++) {
      j = (i + 1) % n; d0 = a * Q.x[i] + b * Q.z[i] + c; d1 = a * Q.x[j] + b * Q.z[j] + c;
      if (d0 >= 0) { x.push(Q.x[i]); z.push(Q.z[i]); o.push(Q.o[i]); if (d1 < 0) { t = d0 / (d0 - d1); x.push(Q.x[i] + (Q.x[j] - Q.x[i]) * t); z.push(Q.z[i] + (Q.z[j] - Q.z[i]) * t); o.push(marque); } }
      else if (d1 >= 0) { t = d0 / (d0 - d1); x.push(Q.x[i] + (Q.x[j] - Q.x[i]) * t); z.push(Q.z[i] + (Q.z[j] - Q.z[i]) * t); o.push(Q.o[i]); }
    }
    return { x: x, z: z, o: o };
  }
  function net(Q) {                                             // retire les arêtes minuscules
    var i, j, x = [], z = [], o = [];
    for (i = 0; i < Q.x.length; i++) { j = (i + 1) % Q.x.length; if (Math.abs(Q.x[i] - Q.x[j]) + Math.abs(Q.z[i] - Q.z[j]) > 0.02) { x.push(Q.x[i]); z.push(Q.z[i]); o.push(Q.o[i]); } }
    return { x: x, z: z, o: o };
  }
  /*
   * Découpe un contour en morceaux convexes. En L, les deux grands rectangles se recouvrent : leurs toits se croisent et la noue se dessine
   * d’elle-même. Sinon, simple partage : l’arête de coupe (o = −1) reçoit un pignon.
   */
  function convexes(Q, prof) {
    var n = Q.x.length, i, a, b, k, pire = -1e-3, pi = -1, A, B2, gA, pA, gB, pB, ok, j;
    prof = prof || 0;
    for (i = 0; i < n; i++) {
      a = (i + n - 1) % n; b = (i + 1) % n; var ux = Q.x[i] - Q.x[a], uz = Q.z[i] - Q.z[a], vx = Q.x[b] - Q.x[i], vz = Q.z[b] - Q.z[i];
      k = (ux * vz - uz * vx) / (Math.sqrt((ux * ux + uz * uz) * (vx * vx + vz * vz)) || 1);
      if (k < -0.05 && k < pire) { pire = k; pi = i; }
    }
    if (pi < 0 || prof > 9) return [Q];
    function fendre(dx, dz) {                                   // rayon depuis le sommet rentrant : partage en deux
      var t, tm = 1e9, e = -1, q, q2, ex, ez, d, s, x0 = Q.x[pi], z0 = Q.z[pi], g = { x: [], z: [], o: [] }, h = { x: [], z: [], o: [] };
      for (q = 0; q < n; q++) {
        q2 = (q + 1) % n; if (q === pi || q2 === pi) continue;
        ex = Q.x[q2] - Q.x[q]; ez = Q.z[q2] - Q.z[q]; d = dx * ez - dz * ex; if (Math.abs(d) < 1e-9) continue;
        t = ((Q.x[q] - x0) * ez - (Q.z[q] - z0) * ex) / d; s = ((Q.x[q] - x0) * dz - (Q.z[q] - z0) * dx) / d;
        if (t > 0.01 && t < tm && s >= -1e-6 && s <= 1 + 1e-6) { tm = t; e = q; }
      }
      if (e < 0) return null;
      var X = x0 + dx * tm, Z = z0 + dz * tm;
      for (q = pi; ; q = (q + 1) % n) { g.x.push(Q.x[q]); g.z.push(Q.z[q]); g.o.push(Q.o[q]); if (q === e) break; }
      g.x.push(X); g.z.push(Z); g.o.push(-1);
      h.x.push(X); h.z.push(Z); h.o.push(Q.o[e]);
      for (q = (e + 1) % n; q !== pi; q = (q + 1) % n) { h.x.push(Q.x[q]); h.z.push(Q.z[q]); h.o.push(Q.o[q]); }
      h.x.push(x0); h.z.push(z0); h.o.push(-1);
      g = net(g); h = net(h); if (g.x.length < 3 || h.x.length < 3) return null;
      return [g, h];
    }
    a = (pi + n - 1) % n; b = (pi + 1) % n;
    A = fendre(Q.x[pi] - Q.x[a], Q.z[pi] - Q.z[a]); B2 = fendre(Q.x[pi] - Q.x[b], Q.z[pi] - Q.z[b]);
    if (!A && !B2) return [Q];
    if (A && B2) {
      gA = aire(A[0].x, A[0].z) > aire(A[1].x, A[1].z) ? 0 : 1; pA = A[1 - gA]; gA = A[gA];
      gB = aire(B2[0].x, B2[0].z) > aire(B2[1].x, B2[1].z) ? 0 : 1; pB = B2[1 - gB]; gB = B2[gB];
      if (convexe(gA) && convexe(gB)) {
        ok = true;
        for (j = 0; j < pA.x.length && ok; j++) ok = distDedans(gB, pA.x[j], pA.z[j]) > -0.05;
        if (ok) return [gA, gB];
      }
      if (aire(pA.x, pA.z) < aire(pB.x, pB.z)) A = B2;
    }
    A = A || B2;
    return convexes(A[0], prof + 1).concat(convexes(A[1], prof + 1));
  }
  function convexe(Q) { var n = Q.x.length, i, a, b, ux, uz, vx, vz; for (i = 0; i < n; i++) { a = (i + n - 1) % n; b = (i + 1) % n; ux = Q.x[i] - Q.x[a]; uz = Q.z[i] - Q.z[a]; vx = Q.x[b] - Q.x[i]; vz = Q.z[b] - Q.z[i]; if ((ux * vz - uz * vx) / (Math.sqrt((ux * ux + uz * uz) * (vx * vx + vz * vz)) || 1) < -0.05) return false; } return true; }
  function distDedans(Q, x, z) { var m = 1e9, i, j, n = Q.x.length, dx, dz, l; for (i = 0; i < n; i++) { j = (i + 1) % n; dx = Q.x[j] - Q.x[i]; dz = Q.z[j] - Q.z[i]; l = Math.sqrt(dx * dx + dz * dz) || 1; m = Math.min(m, ((z - Q.z[i]) * dx - (x - Q.x[i]) * dz) / l); } return m; }

  /* rectangle orienté le plus serré : { x, z, a, b (demi-côtés, a ≥ b), c, s } */
  function boiteOrientee(X, Z) {
    var n = X.length, i, j, k, best = null, dx, dz, l, u, v, u0, u1, v0, v1, S;
    for (i = 0; i < n; i++) {
      j = (i + 1) % n; dx = X[j] - X[i]; dz = Z[j] - Z[i]; l = Math.sqrt(dx * dx + dz * dz); if (l < 0.3) continue; dx /= l; dz /= l;
      u0 = v0 = 1e9; u1 = v1 = -1e9;
      for (k = 0; k < n; k++) { u = X[k] * dx + Z[k] * dz; v = -X[k] * dz + Z[k] * dx; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
      S = (u1 - u0) * (v1 - v0);
      if (!best || S < best.S) best = { S: S, x: (u0 + u1) / 2 * dx - (v0 + v1) / 2 * dz, z: (u0 + u1) / 2 * dz + (v0 + v1) / 2 * dx, a: (u1 - u0) / 2, b: (v1 - v0) / 2, c: dx, s: dz };
    }
    if (!best) return { x: X[0], z: Z[0], a: 1, b: 1, c: 1, s: 0, S: 4 };
    if (best.a < best.b) { u = best.a; best.a = best.b; best.b = u; u = best.c; best.c = -best.s; best.s = u; }
    return best;
  }

  /* ================================================================== 3. le programme d’une façade */
  /*
   * Éléments de façade : image, largeur, hauteur, allège (m), découpe dans l’image (u0, v0, u1, v1), ouverture dans l’élément (x0, haut, x1, bas), profondeur du tableau (m)
   * et reliefs posés de près : [x0, haut, x1, bas, saillie (m), genre 0 volet 1 appui].
   */
  var ELEMENTS = [null,
    ['fenetre-ouverte', 2.24, 1.90, 0.72, [0, 0, 1, 1], [0.288, 0.066, 0.71, 0.915], 0.20, [[0.047, 0.066, 0.272, 0.92, 0.045, 0], [0.735, 0.066, 0.953, 0.92, 0.045, 0], [0.247, 0.915, 0.763, 0.965, 0.09, 1]]],
    ['fenetre-fermee', 1.20, 1.90, 0.72, [0, 0, 1, 1], [0, 0, 0, 0], 0, [[0.08, 0.066, 0.92, 0.915, 0.045, 0], [0.03, 0.925, 0.97, 0.965, 0.09, 1]]],
    ['fenetre-nicoise', 1.20, 1.90, 0.72, [0, 0, 1, 1], [0, 0, 0, 0], 0, [[0.08, 0.066, 0.92, 0.915, 0.045, 0], [0.03, 0.925, 0.97, 0.965, 0.09, 1]]],
    ['fenetre-tiree', 2.24, 1.90, 0.72, [0, 0, 1, 1], [0.385, 0.066, 0.612, 0.915], 0.20, [[0.262, 0.066, 0.378, 0.915, 0.06, 0], [0.625, 0.066, 0.738, 0.915, 0.06, 0], [0.247, 0.915, 0.763, 0.965, 0.09, 1]]],
    ['porte-fenetre', 2.40, 2.84, 0.00, [0, 0, 1, 1], [0, 0, 0, 0], 0, []],
    ['fenetre-ouverte', 2.24, 2.46, 0.04, [0, 0, 1, 0.918], [0.288, 0.072, 0.71, 0.995], 0.20, [[0.047, 0.072, 0.272, 1, 0.045, 0], [0.735, 0.072, 0.953, 1, 0.045, 0]]],
    ['baie', 2.60, 2.32, 0.04, [0, 0, 1, 1], [0.035, 0.30, 0.965, 0.965], 0.16, []],
    ['loggia', 3.00, 2.70, 0.05, [0, 0, 1, 1], [0.02, 0.012, 0.98, 0.515], 1.0, []],
    ['petite', 0.80, 0.98, 1.35, [0, 0, 1, 1], [0.17, 0.16, 0.83, 0.87], 0.18, [[0.02, 0.865, 0.98, 0.93, 0.07, 1]]],
    ['oeil', 0.90, 0.90, 1.30, [0, 0, 1, 1], [0, 0, 0, 0], 0, []],
    ['vitrine', 3.20, 2.94, 0.00, [0, 0, 1, 1], [0.055, 0.235, 0.945, 0.835], 0.45, []],
    ['cafe', 3.20, 2.94, 0.00, [0, 0, 1, 1], [0.055, 0.215, 0.945, 0.985], 0.80, []],
    ['garage', 2.70, 2.32, 0.00, [0, 0, 1, 1], [0.03, 0.06, 0.965, 0.985], 0.14, []],
    ['immeuble', 2.10, 3.02, 0.00, [0, 0, 1, 1], [0.183, 0.33, 0.817, 0.985], 0.16, []],
    ['porche', 2.40, 2.96, 0.00, [0, 0, 1, 1], [0.135, 0.38, 0.885, 0.99], 0.70, []],
    ['villa', 1.36, 2.56, 0.00, [0, 0, 1, 1], [0.145, 0.165, 0.855, 0.985], 0.16, []],
    ['baie', 1.70, 1.25, 1.00, [0, 0.285, 1, 1], [0.035, 0.03, 0.965, 0.95], 0.16, [[0, 0.95, 1, 1.0, 0.07, 1]]],
    ['fenetre-ouverte', 1.08, 1.78, 0.78, [0.260, 0.045, 0.740, 0.975], [0.058, 0.025, 0.938, 0.935], 0.20, [[-0.03, 0.935, 1.03, 0.985, 0.09, 1]]]
  ];
  var F_OUV = 1, F_FER = 2, F_NIC = 3, F_TIR = 4, F_PF = 5, F_HAUTE = 6, F_BAIE = 7, F_LOGGIA = 8, F_PETITE = 9, F_OEIL = 10, F_VITRINE = 11, F_CAFE = 12, F_GARAGE = 13, F_IMMEUBLE = 14, F_PORCHE = 15, F_VILLA = 16, F_PBAIE = 17, F_SEULE = 18;
  var IMAGES = ['fenetre-ouverte', 'fenetre-fermee', 'fenetre-nicoise', 'fenetre-tiree', 'porte-fenetre', 'baie', 'loggia', 'petite', 'oeil', 'vitrine', 'cafe', 'garage', 'immeuble', 'porche', 'villa', 'garde-corps', 'balustrade', 'genoise', 'store', 'corniche', 'grille'];
  var ENSEIGNES = ['Boulangerie', 'Glaces', 'Presse', 'Fleurs', 'Primeurs', 'Chez Lucette', 'Coiffure', 'Épicerie', 'Le Petit Port', 'Librairie', 'Pizzeria', 'Chez Marius', 'Savonnerie', 'Bazar', 'Quincaillerie', 'Fromagerie',
    'Café de la Place', 'Poissonnerie', 'Galerie', 'Chez Nine', 'Socca', 'Cordonnerie', 'Photo', 'Pâtisserie'];
  /* volets et boiseries : verts, gris-bleu, bruns, blancs du pays (sRVB) */
  var VOLETS = [[96, 122, 104], [70, 98, 86], [122, 146, 150], [142, 160, 152], [120, 92, 68], [92, 66, 50], [214, 208, 194], [206, 200, 188], [96, 116, 130], [150, 74, 58], [168, 178, 160], [58, 82, 78]];
  function rvb565(c) { return [Math.round((c >> 11) * 255 / 31), Math.round(((c >> 5) & 63) * 255 / 63), Math.round((c & 31) * 255 / 31)]; }

  /*
   * Un bâtiment prêt à bâtir. src : { X, Z (contour, sens des aiguilles vu du ciel), pied, haut, st, tt, rz, ct, cf, gr }
   * ctx : { sol(x, z) → altitude, route(x, z, y) → { x, z } ou null, voisin(x, z) → altitude du toit voisin ou −1e9, plancher → altitude mini du pied des murs (tunnel dessous) }
   */
  function programme(src, ctx) {
    var S = simplifier(src.X, src.Z, 0.06), X = S.x, Z = S.z, n = X.length, h = tirage(src.gr * 7919 + 13 + n), cx = 0, cz = 0, i, j, k, g, A = aire(X, Z), st = src.st, B;
    for (i = 0; i < n; i++) { cx += X[i] / n; cz += Z[i] / n; }
    B = { X: X, Z: Z, cx: cx, cz: cz, aire: A, st: st, tt: src.tt, rz: src.rz, gr: src.gr, pied: src.pied, haut: src.haut, murs: [], g1: h(), g2: h(), g3: h(), g4: h(), mur: rvb565(src.cf), toit: rvb565(src.ct), anciens: st === 1 || st === 0 || (st === 3 && src.tt !== 0) || st === 5 };
    B.volet = VOLETS[Math.floor(B.g3 * VOLETS.length) % VOLETS.length];
    if (ctx.plancher !== undefined && ctx.plancher > B.pied) { B.haut -= ctx.plancher - B.pied; B.pied = ctx.plancher; if (B.haut < 1.5) return null; }
    var sommet = B.pied + B.haut;
    /* murs, du point de vue de qui les regarde : u croît vers sa droite */
    for (i = 0; i < n; i++) {
      j = (i + 1) % n; var dx = X[j] - X[i], dz = Z[j] - Z[i], L = Math.sqrt(dx * dx + dz * dz); if (L < 0.05) continue; dx /= L; dz /= L;
      var M = { x: X[j], z: Z[j], tx: -dx, tz: -dz, nx: dz, nz: -dx, L: L, a: i, rue: 0, mit: -1e9, n: 0, nf: 0, nb: 0, m: 0, w: 1, v0: 0, he: 3, hr: 3, cases: null, sa: 0, sb: 0, zone: Z_AVEUGLE, el: 9, hl: -1e9 };
      M.sa = ctx.sol(M.x + M.nx * 0.4 + M.tx * 0.2, M.z + M.nz * 0.4 + M.tz * 0.2); M.sb = ctx.sol(X[i] + M.nx * 0.4 - M.tx * 0.2, Z[i] + M.nz * 0.4 - M.tz * 0.2);
      if (!(M.sa > -100)) M.sa = B.pied + 0.3; if (!(M.sb > -100)) M.sb = B.pied + 0.3;
      if (ctx.libre) { g = ctx.libre(M.x, M.z, X[i], Z[i], M.nx, M.nz, Math.max(M.sa, M.sb), sommet); M.el = g.e; M.hl = g.y; }      // rien n’en sort de plus de « el » au-dessous de l’altitude « hl » : une chaussée passe là
      if (ctx.voisin && L > 1.2) M.mit = Math.min(ctx.voisin(M.x + M.tx * L * 0.25 + M.nx * 0.5, M.z + M.tz * L * 0.25 + M.nz * 0.5), ctx.voisin(M.x + M.tx * L * 0.75 + M.nx * 0.5, M.z + M.tz * L * 0.75 + M.nz * 0.5));
      B.murs.push(M);
    }
    B.libre = ctx.libre;
    if (!B.murs.length) return null;
    /* un coin au-dessus du sol fin : le mur descend jusqu’à lui (sauf maison en pont au-dessus d’une rue) */
    if (ctx.plancher === undefined) {
      j = 1e9; B.murs.forEach(function (m) { var y = ctx.sol(m.x + m.tx * m.L / 2 + m.nx * 0.2, m.z + m.tz * m.L / 2 + m.nz * 0.2); j = Math.min(j, m.sa, m.sb, y > -100 ? y : 1e9); }); j = B.pied - j + 0.15;
      if (j > 0.15 && !(src.rz === 0 && j > 2) && j < 9) { B.pied -= j; B.haut += j; }
    }
    /* côté rue */
    var rt = ctx.route ? ctx.route(cx, cz, B.pied) : null, best = 0, facade = null;
    B.murs.forEach(function (m) {
      var mx = m.x + m.tx * m.L / 2, mz = m.z + m.tz * m.L / 2, d, s;
      if (rt) { d = Math.sqrt((rt.x - mx) * (rt.x - mx) + (rt.z - mz) * (rt.z - mz)) || 1; s = ((rt.x - mx) * m.nx + (rt.z - mz) * m.nz) / d; m.rue = s > 0.45 ? s * Math.min(1, m.L / 6) * (d < 40 ? 1 : 0.5) : 0; } else m.rue = m.L * 0.01;
      if (m.mit > B.pied + 2.2) m.rue *= 0.1;
      if (m.rue > best) { best = m.rue; facade = m; }
    });
    B.facade = facade;
    /* étages : communs à tous les murs */
    var sols = B.murs.map(function (m) { return (m.sa + m.sb) / 2; }).sort(function (a, b) { return a - b; }), ySol = facade ? (facade.sa + facade.sb) / 2 : sols[sols.length >> 1];
    if (src.rz === 0 && B.pied > sols[0] + 2) ySol = B.pied;    // étage en pont au-dessus d’une rue
    ySol = Math.min(ySol, sommet - Math.min(2.3, B.haut * 0.8)); ySol = Math.max(ySol, B.pied); B.ySol = ySol;
    var he = st === 1 ? 3.15 : st === 3 ? 3.3 : 2.85, hr = st === 1 ? 3.6 : st === 3 ? 3.9 : st === 2 ? 3.1 : 2.95, vit = (src.rz & 1) && facade, corn = src.tt ? 0.30 : st === 4 ? 0.15 : 0.55, usage = sommet - ySol - corn, ne, nb;
    if (vit) hr = Math.max(hr, 3.6);
    ne = usage < hr + he * 0.72 ? 1 : 1 + Math.max(1, Math.round((usage - hr) / he));
    if (ne > 1) { k = usage / (hr + he * (ne - 1)); k = borne(k, 0.86, 1.22); hr *= k; he *= k; } else hr = Math.max(1.6, Math.min(hr * 1.15, usage));
    if (he < 2.66) { he = 2.66; hr = Math.max(2.66, usage - he * (ne - 1)); if (hr > 5) hr = 5; }
    nb = Math.max(0, Math.floor((ySol - B.pied - 0.2) / he)); B.nb = nb; B.ne = ne; B.he = he; B.hr = hr; B.v0 = ySol - B.pied - nb * he; B.nf = nb + ne;
    /* parti pris du bâtiment */
    var bal = st === 2 && ne > 1 ? (B.g1 < 0.42 ? 2 : B.g1 < 0.70 ? 1 : 0) : (st === 1 && ne > 2 && B.g1 < 0.62) || (st === 0 && ne > 1 && B.g1 < 0.45) ? 3 : 0;   // 1 loggias, 2 balcons filants, 3 quelques balcons
    B.balcons = bal; B.garde = st === 2 ? (B.g4 < 0.35 ? 2 : B.g4 < 0.6 ? 1 : B.g4 < 0.8 ? 0 : 3) : B.g4 < 0.22 && st === 0 ? 3 : 0;     // 0 fer forgé, 1 plein, 2 verre, 3 balustres
    B.murs.forEach(function (m, im) {
      var deRue = m === facade || m.rue > best * 0.8, v = vit && deRue && m.L > 3.7, f = m.L, pas, marge, a, b2, c, y, sol, u, r1, ligne, e, q;
      if (st === 6 || f < 1.5 || B.haut < 2.1) return;
      if (m.mit > sommet - 1.6) return;
      if (st === 5) { pas = 5.5; marge = 1.6; } else if (st === 4) { pas = 3.3; marge = 0.35; } else if (v) { pas = 3.55; marge = 0.25; } else if (st === 1) { pas = 2.75; marge = 0.5; } else if (st === 2) { pas = bal === 1 ? 3.2 : 3.1; marge = 0.35; } else { pas = 3.3; marge = 0.45; }
      if (f - 2 * marge < pas) { if (f < 2.4) { marge = 0.12; pas = 1.25; } else { marge = 0.15; pas = 2.3; } }
      m.n = Math.max(1, Math.min(60, Math.floor((f - 2 * marge) / pas + 1e-6))); m.w = Math.min((f - 2 * marge) / m.n, pas * 1.35); m.m = (f - m.w * m.n) / 2;
      m.nf = B.nf; m.nb = nb; m.v0 = B.v0; m.he = he; m.hr = hr; m.zone = Z_MUR; m.cases = new Uint8Array(m.n * m.nf);
      var large = m.w >= 2.3, porte = -1, pg = -1;
      if (deRue || (facade === null && im === 0)) { porte = m.n < 3 ? m.n - 1 : Math.floor(h() * m.n * 0.999); if (src.rz & 2) { pg = m.n > 1 ? (porte + 1 + Math.floor(h() * (m.n - 1))) % m.n : 0; if (m.n === 1) porte = -1; } }
      for (b2 = 0; b2 < m.nf; b2++) {
        y = b2 <= nb ? B.v0 + b2 * he : B.v0 + nb * he + hr + (b2 - nb - 1) * he; r1 = b2 === nb; ligne = h(); e = r1 ? hr : he;
        for (a = 0; a < m.n; a++) {
          u = m.m + (a + 0.5) * m.w; sol = m.sa + (m.sb - m.sa) * u / f - B.pied; q = h(); c = 0;
          if (B.pied + y + e < m.mit + 0.6) { m.cases[b2 * m.n + a] = 0; continue; }
          if (st === 5) { if (r1 && deRue && a === (m.n >> 1)) c = F_PORCHE; else if (b2 === m.nf - 1 && ne > 1) c = F_OEIL; }
          else if (st === 4) {
            if (r1 && a === pg && large && hr > 2.4) c = F_GARAGE; else if (r1 && a === porte && hr > 2.55) c = F_VILLA; else if (q < 0.30 && e > 2.35) c = F_PETITE;
          } else if (r1) {
            if (v) c = m.w > 3.3 ? (a === porte && m.n > 2 && B.g2 < 0.75 ? F_IMMEUBLE : (B.g2 * 7 + a) % 1 < 0.3 ? F_CAFE : F_VITRINE) : F_IMMEUBLE;
            else if (a === pg && m.w > 2.75) c = F_GARAGE;
            else if (a === porte) c = st === 0 ? (hr > 2.6 ? F_VILLA : 0) : hr > 3.05 && m.w > 2.15 ? (st === 2 || B.g2 < 0.6 ? F_IMMEUBLE : F_PORCHE) : hr > 2.6 ? F_VILLA : 0;
            else if (st === 2) c = large ? (q < 0.55 ? F_BAIE : q < 0.85 ? F_PBAIE : 0) : F_PETITE;
            else if (st === 0) c = !large ? (q < 0.6 ? F_PETITE : 0) : q < 0.26 && hr > 2.45 && m.w > 2.65 ? F_BAIE : q < 0.62 ? F_OUV : q < 0.74 ? F_FER : q < 0.84 ? F_PETITE : 0;
            else c = !large ? F_FER : q < 0.4 ? F_OUV : q < 0.6 ? F_FER : q < 0.72 ? F_NIC : q < 0.85 ? F_PETITE : F_OUV;
          } else if (st === 2 || st === 3) {
            if (!large) c = m.w > 1.75 && q < 0.8 ? F_PBAIE : F_PETITE;
            else if (bal === 1 && m.w >= 3.05 && (m.rue > 0.2 || f > 8)) c = F_LOGGIA;
            else if (bal === 2 && (deRue || f > 9)) c = (a + Math.floor(B.g2 * 3)) % 3 === 2 ? F_PBAIE : m.w > 2.65 ? F_BAIE : F_HAUTE;
            else c = B.g2 < 0.45 ? (m.w > 2.65 && q < 0.35 ? F_BAIE : F_PBAIE) : q < 0.62 ? F_OUV : q < 0.86 ? F_FER : F_SEULE;
          } else {
            if (!large) c = m.w > 1.22 ? (q < 0.45 ? F_FER : q < 0.65 ? F_NIC : q < 0.85 ? F_SEULE : F_PETITE) : 0;
            else c = q < 0.50 ? F_OUV : q < 0.66 ? F_TIR : q < 0.80 ? F_NIC : F_FER;
            if (st === 0 && ligne > 0.4 && h() < 0.16) c = 0;
            if (bal === 3 && large && b2 > nb && e > 2.6 && (st === 1 ? (B.g2 < 0.5 ? a === (m.n >> 1) || a === ((m.n - 1) >> 1) : b2 === nb + 1) : deRue && (a + Math.floor(B.g2 * 3)) % 3 === 0)) c = F_HAUTE;
          }
          if (c) {                                              // rien de noyé dans la pente, rien qui dépasse de l’étage
            k = ELEMENTS[c]; if (k[1] > m.w + 0.02 && c !== F_OUV && c !== F_TIR) c = c === F_BAIE || c === F_LOGGIA ? F_PBAIE : c === F_HAUTE ? F_FER : c === F_PBAIE ? F_PETITE : c;
            k = ELEMENTS[c]; if (k[1] > m.w + 0.02) c = m.w > 1.22 ? F_FER : 0;
            if (c) { k = ELEMENTS[c]; if (k[3] + k[2] > e - 0.02) c = e > 2.36 ? F_PETITE : 0; }
            if (c) { k = ELEMENTS[c]; q = y + k[3] - sol; if (q < (k[3] < 0.1 ? -0.55 : 0.15)) c = q > -0.9 && y + 1.35 - sol > 0.2 && k[3] < 0.1 && !r1 && e > 2.4 ? F_PETITE : 0; else if (r1 && q > 1.4 && k[3] === 0) c = c === F_GARAGE || c === F_VITRINE || c === F_CAFE || c === F_PORCHE ? 0 : F_SEULE; }
          }
          m.cases[b2 * m.n + a] = c;
        }
      }
    });
    return B;
  }
  function hauteurEtage(m, j) { return j <= m.nb ? m.v0 + j * m.he : m.v0 + m.nb * m.he + m.hr + (j - m.nb - 1) * m.he; }

  /* seize nombres par mur, lus par le nuanceur : grille des travées, puis les deux lampadaires qui l’éclairent le mieux */
  function decrire(m, casesA, L, nL, F, o, y0) {
    var i, a = -1, b = -1, fa = 0, fb = 0, dx, dy, dz, d, s, mx = m.x + m.tx * m.L / 2, mz = m.z + m.tz * m.L / 2, t;
    F[o] = m.m; F[o + 1] = m.w; F[o + 2] = m.v0; F[o + 3] = m.he; F[o + 4] = m.n + 64 * m.nf; F[o + 5] = casesA; F[o + 6] = m.nb; F[o + 7] = m.hr;
    for (i = 8; i < 16; i++) F[o + i] = 0;
    for (i = 0; i < nL; i++) {
      dx = L[i * 4] - m.x; dz = L[i * 4 + 2] - m.z; if (dx * m.nx + dz * m.nz < 0.1) continue;
      t = borne(dx * m.tx + dz * m.tz, 0, m.L); dx = L[i * 4] - m.x - m.tx * t; dz = L[i * 4 + 2] - m.z - m.tz * t; dy = L[i * 4 + 1] - y0 - 2; d = dx * dx + dy * dy + dz * dz + 4; s = L[i * 4 + 3] * (dx * m.nx + dz * m.nz + 0.6) / (d * Math.sqrt(d));
      if (s > fa) { b = a; fb = fa; a = i; fa = s; } else if (s > fb) { b = i; fb = s; }
    }
    if (a >= 0) for (i = 0; i < 4; i++) F[o + 8 + i] = L[a * 4 + i];
    if (b >= 0) for (i = 0; i < 4; i++) F[o + 12 + i] = L[b * 4 + i];
  }

  /* ================================================================== 4. bâtir les volumes */
  function murVers(E, m, u, v, e) { return [m.x + m.tx * u + m.nx * e, v, m.z + m.tz * u + m.nz * e]; }
  /* un pavé contre un mur : u0..u1 le long, y0..y1, e0..e1 en saillie ; faces : 1 devant, 2 gauche, 4 droite, 8 dessus, 16 dessous */
  function saillie(E, m, u0, u1, y0, y1, e0, e1, zone, k, faces, zd, kd, sol) {
    if (y0 < m.hl && e1 > m.el) { e1 = Math.max(0.01, m.el); e0 = Math.min(e0, e1 - 0.01); }
    var x = m.x + m.tx * u0, z = m.z + m.tz * u0, l = u1 - u0, h = y1 - y0, p = e1 - e0, w = y0 - (sol === undefined ? y0 : sol);
    if (faces & 1) rect(E, x + m.nx * e1, y0, z + m.nz * e1, m.tx * l, 0, m.tz * l, 0, h, 0, m.nx, 0, m.nz, zd === undefined ? zone : zd, 0, 0, l, h, w, w + h, kd === undefined ? k : kd);
    if (faces & 2) rect(E, x + m.nx * e0, y0, z + m.nz * e0, m.nx * p, 0, m.nz * p, 0, h, 0, -m.tx, 0, -m.tz, zone, 0, 0, p, h, w, w + h, k);
    if (faces & 4) rect(E, x + m.tx * l + m.nx * e1, y0, z + m.tz * l + m.nz * e1, -m.nx * p, 0, -m.nz * p, 0, h, 0, m.tx, 0, m.tz, zone, 0, 0, p, h, w, w + h, k);
    if (faces & 8) rect(E, x + m.nx * e1, y1, z + m.nz * e1, m.tx * l, 0, m.tz * l, -m.nx * p, 0, -m.nz * p, 0, 1, 0, zone, 0, 0, l, p, w + h, w + h, k);
    if (faces & 16) rect(E, x + m.nx * e1, y0, z + m.nz * e1, m.tx * l, 0, m.tz * l, -m.nx * p, 0, -m.nz * p, 0, -1, 0, zone, 0, 0, l, p, w, w, k);
  }
  /* toit de tuiles d’un morceau convexe ; yE : altitude de l’égout au droit du mur */
  function toitTuiles(E, B, Q, yE, pente, o, pignons, pied) {
    var n = Q.x.length, i, j, k, d, R = { x: Q.x.slice(), z: Q.z.slice(), o: Q.o.slice() }, A = [], S = [], dx, dz, l, F, t, u, haut = 0, P0, P1, pres;
    /* arêtes décalées vers l’extérieur : débord */
    for (i = 0; i < n; i++) {
      j = (i + 1) % n; dx = Q.x[j] - Q.x[i]; dz = Q.z[j] - Q.z[i]; l = Math.sqrt(dx * dx + dz * dz) || 1; dx /= l; dz /= l;
      k = Q.o[i] < 0 && pignons !== 2 ? 0 : pignons === 1 && Q.pignon && Q.pignon[i] ? 0.16 : o;
      pres = false; if (k && B.libre) { d = B.libre(Q.x[i], Q.z[i], Q.x[j], Q.z[j], dz, -dx, pied, yE); if (d.e < 9 && yE - k * pente - 0.47 < d.y) { pres = true; k = Math.min(k, d.e); } }
      A.push({ a: -dz, b: dx, c: dz * Q.x[i] - dx * Q.z[i] + k, dx: dx, dz: dz, l: l, k: k, s: !(Q.o[i] < 0) && !(Q.pignon && Q.pignon[i]), pres: pres });
    }
    /* au coin, deux débords s’avancent ensemble plus loin que chacun d’eux : près d’une chaussée, on les retient l’un et l’autre */
    for (i = 0; i < n; i++) {
      P0 = A[(i + n - 1) % n]; P1 = A[i]; d = P0.a * P1.b - P0.b * P1.a; if (!(P0.pres || P1.pres) || Math.abs(d) < 1e-3) continue;
      dx = (P0.b * P1.k - P1.b * P0.k) / d; dz = (P1.a * P0.k - P0.a * P1.k) / d; l = Math.sqrt(dx * dx + dz * dz); if (l < 0.05 || l > 3) continue;
      t = B.libre(Q.x[i], Q.z[i], Q.x[i], Q.z[i], dx / l, dz / l, pied, yE); if (!(t.e < l && yE - 0.8 < t.y)) continue;
      u = t.e / l; P0.c -= P0.k * (1 - u); P0.k *= u; P1.c -= P1.k * (1 - u); P1.k *= u;
    }
    for (i = 0; i < n; i++) if (A[i].s) S.push(A[i]);
    if (!S.length) { S = A; }
    /* le contour décalé : intersection des arêtes voisines */
    for (i = 0; i < n; i++) {
      P0 = A[(i + n - 1) % n]; P1 = A[i]; d = P0.a * P1.b - P0.b * P1.a;
      if (Math.abs(d) < 1e-3) { R.x[i] = Q.x[i] - P1.a * P1.k; R.z[i] = Q.z[i] - P1.b * P1.k; }
      else { R.x[i] = (-P0.c * P1.b + P1.c * P0.b) / d; R.z[i] = (-P1.c * P0.a + P0.c * P1.a) / d; }
      if (Math.abs(R.x[i] - Q.x[i]) + Math.abs(R.z[i] - Q.z[i]) > 3) { R.x[i] = Q.x[i]; R.z[i] = Q.z[i]; }
    }
    /* versants : chaque arête garde ce qui est plus près d’elle que des autres */
    var faces = [];
    for (i = 0; i < S.length; i++) {
      F = { x: R.x, z: R.z, o: R.o };
      for (j = 0; j < S.length && F.x.length > 2; j++) if (j !== i) F = couper(F, S[j].a - S[i].a, S[j].b - S[i].b, S[j].c - S[j].k - S[i].c + S[i].k, -2);
      F = net(F); if (F.x.length < 3) continue;
      var nl = Math.sqrt(1 + pente * pente), nx = -S[i].a * pente / nl, nz = -S[i].b * pente / nl, ny = 1 / nl, base = E.n;
      for (k = 0; k < F.x.length; k++) {
        t = S[i].a * F.x[k] + S[i].b * F.z[k] + S[i].c; u = F.x[k] * S[i].dx + F.z[k] * S[i].dz; haut = Math.max(haut, t - S[i].k);
        som(E, F.x[k], yE + (t - S[i].k) * pente, F.z[k], nx, ny, nz, Z_TUILE, u, t * nl, 4 + t, 0);
      }
      for (k = 2; k < F.x.length; k++) tri(E, base, base + k, base + k - 1);
      faces.push(F, S[i]);
    }
    /* pignons : mur triangulaire sous les versants, au droit du contour */
    for (i = 0; i < n; i++) {
      if (A[i].s || !S.length || S === A) continue;
      var T = [], a = A[i], pt = [], y; var qx = Q.x[i], qz = Q.z[i];
      var env = function (x, z) { var q, m = 1e9; for (q = 0; q < S.length; q++) m = Math.min(m, S[q].a * x + S[q].b * z + S[q].c - S[q].k); return yE + m * pente; };
      T.push(0, a.l);
      for (j = 0; j < S.length; j++) for (k = j + 1; k < S.length; k++) { var ga = (S[j].a - S[k].a) * a.dx + (S[j].b - S[k].b) * a.dz, gc = (S[j].a - S[k].a) * qx + (S[j].b - S[k].b) * qz + S[j].c - S[j].k - S[k].c + S[k].k; if (Math.abs(ga) > 1e-6) { t = -gc / ga; if (t > 0.05 && t < a.l - 0.05) T.push(t); } }
      T.sort(function (p, q) { return p - q; });
      for (k = 0; k < T.length; k++) { y = env(qx + a.dx * T[k], qz + a.dz * T[k]) - 0.03; pt.push(y); }
      base = E.n; nx = a.dz; nz = -a.dx;
      for (k = 0; k < T.length; k++) { som(E, qx + a.dx * T[k], yE, qz + a.dz * T[k], nx, 0, nz, Z_AVEUGLE, T[k], yE - pied, 6, -1); som(E, qx + a.dx * T[k], Math.max(yE, pt[k]), qz + a.dz * T[k], nx, 0, nz, Z_AVEUGLE, T[k], Math.max(yE, pt[k]) - pied, 6, -1); if (k) { j = base + k * 2; tri(E, j - 2, j, j + 1); tri(E, j - 2, j + 1, j - 1); } }
      /* rive : chant du toit au-dessus du pignon */
      if (Q.o[i] >= 0) for (k = 1; k < T.length; k++) {
        var x0 = qx + a.dx * T[k - 1], z0 = qz + a.dz * T[k - 1], x1 = qx + a.dx * T[k], z1 = qz + a.dz * T[k], e = a.k + 0.005, r8 = E.r, v8 = E.v, b8 = E.b;
        rect(E, x1 + nx * e, pt[k] - 0.10, z1 + nz * e, x0 - x1, pt[k - 1] - pt[k], z0 - z1, 0, 0.13, 0, nx, 0, nz, Z_GENOISE, 0, 0, T[k] - T[k - 1], 0.10, 6, 6, 1);
        rect(E, x1, pt[k] - 0.10, z1, x0 - x1, pt[k - 1] - pt[k], z0 - z1, nx * e, 0, nz * e, 0, -1, 0, Z_SOUS, 0, 0, T[k] - T[k - 1], e, 6, 6, 0); E.r = r8; E.v = v8; E.b = b8;
      }
    }
    /* égout : tranche des tuiles, gouttière, génoise ou sous-face */
    for (i = 0; i < n; i++) {
      if (!A[i].s) continue;
      j = (i + 1) % n; a = A[i]; nx = a.dz; nz = -a.dx; var ye = yE - a.k * pente, lg = Math.sqrt((R.x[j] - R.x[i]) * (R.x[j] - R.x[i]) + (R.z[j] - R.z[i]) * (R.z[j] - R.z[i])), gen = B.st === 1 || B.st === 5 || (B.st !== 2 && B.g2 < 0.6);
      if (lg < 0.1) continue;
      rect(E, R.x[j], ye - 0.13, R.z[j], R.x[i] - R.x[j], 0, R.z[i] - R.z[j], 0, 0.14, 0, nx, 0, nz, Z_GENOISE, 0, 0, lg, 0.14, 5, 5, 1);
      if (gen) rect(E, Q.x[j], ye - 0.47, Q.z[j], Q.x[i] - Q.x[j], 0, Q.z[i] - Q.z[j], R.x[i] - Q.x[i], 0.34, R.z[i] - Q.z[i], nx * 0.65, -0.76, nz * 0.65, Z_GENOISE, 0, 0, lg, 0.40, 5, 5, 0);
      else rect(E, Q.x[j], ye - 0.13, Q.z[j], Q.x[i] - Q.x[j], 0, Q.z[i] - Q.z[j], R.x[i] - Q.x[i], 0, R.z[i] - Q.z[i], 0, -1, 0, Z_SOUS, 0, 0, lg, a.k, 5, 5, 0);
    }
    return haut * pente;
  }

  function decaler(X, Z, d) {                                    // contour rentré de d (positif : vers l’intérieur)
    var n = X.length, x = [], z = [], i, a, b;
    for (i = 0; i < n; i++) {
      a = (i + n - 1) % n; b = (i + 1) % n; var ux = X[i] - X[a], uz = Z[i] - Z[a], vx = X[b] - X[i], vz = Z[b] - Z[i], l = Math.sqrt(ux * ux + uz * uz) || 1, m = Math.sqrt(vx * vx + vz * vz) || 1;
      var px = -uz / l, pz = ux / l, qx = -vz / m, qz = vx / m, k = 1 + px * qx + pz * qz; k = Math.max(k, 0.35);
      x.push(X[i] + (px + qx) / k * d); z.push(Z[i] + (pz + qz) / k * d);
    }
    return { x: x, z: z };
  }

  /* volume de base : murs, toit, balcons. Rend le nombre d’indices sans les balcons (qui s’effacent de loin) */
  function batirBase(E, B) {
    if (B.tt === TT_PHARE) { phare(E, B); return E.ni; }
    var i, j, k, m, n = B.X.length, sommet = B.pied + B.haut, tuile = B.tt !== 0 && B.st !== 6, yE = sommet, h = tirage(B.gr * 31 + 5), S, Qs, q, o, pente, pl, acro = 0, T, sain, mu = B.mur, to = B.toit, ni1;
    E.s = B.gr & 255; E.f = 0;
    /* le toit d’abord : il décide de la hauteur des murs */
    if (tuile) {
      S = simplifier(B.X, B.Z, 0.45); k = boiteOrientee(S.x, S.z);
      if (S.x.length < 3 || S.x.length > 22 || k.b * 2 > 24 || B.aire < 6) tuile = false;
      else { Qs = convexes({ x: S.x, z: S.z, o: S.x.map(function (x, i2) { return i2; }) }); if (Qs.length > 7) tuile = false; else for (i = 0; i < Qs.length; i++) if (!convexe(Qs[i])) tuile = false; }
    }
    if (tuile) {
      pente = 0.30 + 0.09 * B.g3; o = B.st === 4 ? 0.18 : B.st === 1 ? 0.45 : 0.40;
      teinte(E, to[0], to[1], to[2]);
      for (i = 0; i < Qs.length; i++) {
        q = Qs[i]; q.pignon = null;
        if (B.tt === 1 && q.x.length === 4) {                   // deux pans : les petits côtés montent en pignon
          var l0 = Math.abs(q.x[1] - q.x[0]) + Math.abs(q.z[1] - q.z[0]), l1 = Math.abs(q.x[2] - q.x[1]) + Math.abs(q.z[2] - q.z[1]), l2 = Math.abs(q.x[3] - q.x[2]) + Math.abs(q.z[3] - q.z[2]), l3 = Math.abs(q.x[0] - q.x[3]) + Math.abs(q.z[0] - q.z[3]);
          q.pignon = l0 + l2 > l1 + l3 ? [0, 1, 0, 1] : [1, 0, 1, 0];
        }
        teinte(E, to[0], to[1], to[2]);
        toitTuiles(E, B, q, yE, pente, o, 1, B.pied);
      }
      /* les murs triangulaires et génoises prennent l’enduit */
      for (i = 0; i < E.n; i++) if (E.N[i * 4 + 3] === Z_AVEUGLE || E.N[i * 4 + 3] === Z_SOUS) { E.C[i * 4] = mu[0]; E.C[i * 4 + 1] = mu[1]; E.C[i * 4 + 2] = mu[2]; }
    }
    teinte(E, mu[0], mu[1], mu[2]);
    if (!tuile) {
      acro = B.st === 4 ? 0.22 : B.st === 6 ? 0 : B.aire < 30 ? 0.3 : 0.45 + 0.5 * B.g4; if (B.haut < 3) acro = Math.min(acro, 0.2);
      T = oreilles(B.X, B.Z); k = E.n; teinte(E, B.st === 2 || B.st === 3 ? 176 : to[0], B.st === 2 || B.st === 3 ? 170 : to[1], B.st === 2 || B.st === 3 ? 160 : to[2]);
      for (i = 0; i < n; i++) som(E, B.X[i], sommet - acro, B.Z[i], 0, 1, 0, Z_TERRASSE, B.X[i] - B.cx, B.Z[i] - B.cz, 5, B.gr & 255);
      for (i = 0; i < T.length; i += 3) tri(E, k + T[i], k + T[i + 2], k + T[i + 1]);
      teinte(E, mu[0], mu[1], mu[2]);
      if (acro > 0.1 && B.aire > 0) {                           // acrotère : chant et face intérieure
        pl = decaler(B.X, B.Z, 0.2); sain = aire(pl.x, pl.z) > 0.5 * B.aire;
        if (sain) for (i = 0; i < n; i++) {
          j = (i + 1) % n; var ax = B.X[i], az = B.Z[i], bx = B.X[j], bz = B.Z[j], l = Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az)); if (l < 0.05) continue;
          k = som(E, ax, sommet, az, 0, 1, 0, Z_ACROTERE, 0, 0, 5, 0); som(E, bx, sommet, bz, 0, 1, 0, Z_ACROTERE, l, 0, 5, 0); som(E, pl.x[j], sommet, pl.z[j], 0, 1, 0, Z_ACROTERE, l, 0.2, 5, 0); som(E, pl.x[i], sommet, pl.z[i], 0, 1, 0, Z_ACROTERE, 0, 0.2, 5, 0);
          tri(E, k, k + 2, k + 1); tri(E, k, k + 3, k + 2);
          if (B.aire > 24) rect(E, pl.x[i], sommet - acro, pl.z[i], pl.x[j] - pl.x[i], 0, pl.z[j] - pl.z[i], 0, acro, 0, -(bz - az) / l, 0, (bx - ax) / l, Z_ACROTERE, 0, 0, l, acro, 5, 5, 0);
        }
      }
    }
    /* murs */
    for (i = 0; i < B.murs.length; i++) {
      m = B.murs[i]; k = som(E, m.x, B.pied, m.z, m.nx, 0, m.nz, m.zone, 0, 0, B.pied - m.sa, i);
      som(E, m.x + m.tx * m.L, B.pied, m.z + m.tz * m.L, m.nx, 0, m.nz, m.zone, m.L, 0, B.pied - m.sb, i);
      som(E, m.x + m.tx * m.L, sommet, m.z + m.tz * m.L, m.nx, 0, m.nz, m.zone, m.L, B.haut, sommet - m.sb, i);
      som(E, m.x, sommet, m.z, m.nx, 0, m.nz, m.zone, 0, B.haut, sommet - m.sa, i);
      tri(E, k, k + 1, k + 2); tri(E, k, k + 2, k + 3);
    }
    if (B.pied > B.ySol + 2 || B.rz === 0) { T = oreilles(B.X, B.Z); k = E.n; for (i = 0; i < n; i++) som(E, B.X[i], B.pied, B.Z[i], 0, -1, 0, Z_SOUS, B.X[i] - B.cx, B.Z[i] - B.cz, 3, 0); for (i = 0; i < T.length; i += 3) tri(E, k + T[i], k + T[i + 1], k + T[i + 2]); }
    surToit(E, B, h, tuile, sommet, acro);
    ni1 = E.ni;
    balcons(E, B, h, sommet);
    return ni1;
  }

  /* Le phare : un socle au contour du bâtiment, une tour blanche à huit pans qui s’affine, sa galerie, sa lanterne et un toit de cuivre vert. Tout se mesure depuis le sommet. */
  function phare(E, B) {
    var x = B.cx, z = B.cz, s = B.pied + B.haut, R = Math.sqrt((B.X[0] - x) * (B.X[0] - x) + (B.Z[0] - z) * (B.Z[0] - z)), T = Math.PI / 4, bas = B.ySol, g = s - 7.1, i, y, a, c, d;
    B.murs.forEach(function (m) { bas = Math.max(bas, m.sa + 0.4, m.sb + 0.4); });
    E.s = B.gr & 255; E.f = 0;
    /* huit pans à arêtes vives, du rayon r0 à l’altitude y0 au rayon r1 à l’altitude y1 ; à plat, r0 > r1 regarde le ciel ; sens −1 : vus du dedans */
    function pans(r0, y0, r1, y1, zone, sens) {
      var l = Math.sqrt((r1 - r0) * (r1 - r0) + (y1 - y0) * (y1 - y0)), nh = (y1 - y0) / l * (sens || 1), nv = (r0 - r1) / l, verre = zone === Z_LAMPE, p, k, q, e, f;
      for (p = 0; p < 8; p++) for (k = 0; k < 4; k++) {
        q = (p + (k === 1 || k === 2 ? 0.5 : -0.5)) * T; e = k < 2 ? r0 : r1; f = k < 2 ? y0 : y1;
        q = som(E, x + Math.cos(q) * e, f, z + Math.sin(q) * e, Math.cos(p * T) * nh, nv, Math.sin(p * T) * nh, zone, verre ? (k === 1 || k === 2 ? 1 : 0) : (k === 1 || k === 2 ? 0.383 : -0.383) * e, verre ? (k < 2 ? 0 : 1) : k < 2 ? 0 : l, f - bas + 0.6, verre ? 1 : -1);
        if (k === 3) { tri(E, q - 3, q - 2, q - 1); tri(E, q - 3, q - 1, q); }
      }
    }
    function ouverture(p, y, l, h, k) { a = p * T; c = Math.cos(a); d = Math.sin(a); y -= bas; i = (R * 0.9 + (2.15 - R * 0.9) * y / (g - 1 - bas)) * 0.924 + 0.04; rect(E, x + c * i - d * l / 2, bas + y, z + d * i + c * l / 2, d * l, 0, -c * l, 0, h, 0, c, 0, d, Z_ELEMENT, 0, 0, 1, 1, y + 1, y + 1 + h, k); }
    teinte(E, 206, 200, 186); pans(R, B.pied, R, bas, Z_PIERRE); pans(R, bas, R * 0.9, bas, Z_PIERRE);
    teinte(E, B.mur[0], B.mur[1], B.mur[2]); pans(R * 0.9, bas, 2.15, g - 1, Z_AVEUGLE); pans(2.15, g - 1, 2.95, g - 0.1, Z_AVEUGLE);
    pans(2.95, g - 0.1, 2.95, g + 1, Z_AVEUGLE); pans(2.95, g + 1, 2.75, g + 1, Z_AVEUGLE); pans(2.75, g + 1, 2.75, g, Z_AVEUGLE); pans(2.75, g, 1.5, g, Z_AVEUGLE);
    pans(1.5, g, 1.5, g + 2.2, Z_AVEUGLE); pans(1.5, g + 2.2, 1.8, g + 2.35, Z_AVEUGLE); pans(1.8, g + 2.35, 1.8, g + 2.5, Z_AVEUGLE); pans(1.8, g + 2.5, 1.25, g + 2.5, Z_AVEUGLE);
    teinte(E, 255, 255, 255); E.m = 0; pans(1.25, g + 2.5, 1.25, s - 2.1, Z_LAMPE);
    teinte(E, B.toit[0], B.toit[1], B.toit[2]); pans(1.25, s - 2.1, 1.6, s - 2.1, Z_UNI); tour(E, x, s - 2.1, z, [1.6, 0, 1.55, 0.2, 1.2, 0.95, 0.65, 1.5, 0.25, 1.8, 0.25, 2, 0, 2.1], 12, Z_UNI, 0, 30); tube(E, x, s - 0.1, z, 0.05, x, s + 1.4, z, 0.02, 4, Z_METAL, 0, 0, 32);
    teinte(E, 255, 255, 255); ouverture(7, bas, 1.36, 2.56, F_VILLA); for (y = bas + 5.5; y < g - 4; y += 5) { ouverture(7, y, 0.8, 0.98, F_PETITE); ouverture(3, y + 2, 0.8, 0.98, F_PETITE); }
  }

  /* cheminées, édicules d’ascenseur, machines, clocher */
  function surToit(E, B, h, tuile, sommet, acro) {
    var i, k, x, z, a, f = B.facade || B.murs[0], tx = f.tx, tz = f.tz, nb, b, H, mu = B.mur;
    if (tuile && B.st !== 4 && B.st !== 5) {
      nb = B.aire > 160 ? 3 : B.aire > 60 ? 2 : 1;
      for (i = 0; i < nb; i++) {
        k = B.murs[Math.floor(h() * B.murs.length) % B.murs.length]; if (k.L < 2.5) continue; a = (0.2 + 0.6 * h()) * k.L; b = 0.9 + h() * 1.2; x = k.x + k.tx * a - k.nx * b; z = k.z + k.tz * a - k.nz * b;
        if (!dedans(B.X, B.Z, x, z)) continue;
        teinte(E, mu[0], mu[1], mu[2]); H = 0.35 * b + 0.8 + h() * 0.5; pave(E, x, sommet - 0.1, z, k.tx, k.tz, 0.85, H, 0.5, Z_AVEUGLE, -1, 15, 6);
        teinte(E, B.toit[0], B.toit[1], B.toit[2]); pave(E, x, sommet - 0.1 + H, z, k.tx, k.tz, 1.0, 0.09, 0.64, Z_UNI, 0, 63, 7);
      }
    }
    if (!tuile && (B.st === 2 || B.st === 3 || B.st === 1) && B.haut > 7 && B.aire > 70 && dedans(B.X, B.Z, B.cx, B.cz)) {
      teinte(E, mu[0], mu[1], mu[2]); a = 2.6 + 2 * h(); x = B.cx + (h() - 0.5) * 2; z = B.cz + (h() - 0.5) * 2;
      pave(E, x, sommet - acro, z, tx, tz, a, 2.3, 2.5, Z_AVEUGLE, -1, 31, 6);
      nb = Math.min(4, Math.floor(B.aire / 130) + 1);
      for (i = 0; i < nb; i++) { x = B.cx + (h() - 0.5) * Math.sqrt(B.aire) * 0.6; z = B.cz + (h() - 0.5) * Math.sqrt(B.aire) * 0.6; if (dedans(B.X, B.Z, x, z)) { teinte(E, 168, 170, 168); pave(E, x, sommet - acro + 0.1, z, tx, tz, 1.1 + h(), 0.8 + 0.5 * h(), 0.9, Z_CLIM, 0, 31, 6); } }
    }
    if (B.st === 5 && B.aire > 90 && f) {                        // clocher carré, chambre des cloches ouverte, petit toit de tuiles
      a = 1.9; x = f.x + f.tx * (a + 0.15) - f.nx * (a + 0.15); z = f.z + f.tz * (a + 0.15) - f.nz * (a + 0.15);
      if (!dedans(B.X, B.Z, x, z)) return;
      H = Math.max(6, B.haut * 0.75); teinte(E, mu[0], mu[1], mu[2]); pave(E, x, sommet - 1, z, tx, tz, a * 2, H, a * 2, Z_AVEUGLE, -1, 15, 5);
      E.f = 1; pave(E, x, sommet - 1 + H * 0.56, z, tx, tz, a * 2 + 0.24, 0.22, a * 2 + 0.24, Z_PIERRE, 0, 63, 8); pave(E, x, sommet - 1 + H, z, tx, tz, a * 2 + 0.5, 0.35, a * 2 + 0.5, Z_PIERRE, 0, 63, 8); E.f = 0;
      for (i = 0; i < 4; i++) { var c = i === 0 ? [tx, tz] : i === 1 ? [-tz, tx] : i === 2 ? [-tx, -tz] : [tz, -tx], nx = -c[1], nz = c[0]; rect(E, x + nx * (a + 0.03) - c[0] * 0.75, sommet - 1 + H * 0.62, z + nz * (a + 0.03) - c[1] * 0.75, c[0] * 1.5, 0, c[1] * 1.5, 0, H * 0.30, 0, nx, 0, nz, Z_ELEMENT, 0, 0, 1, 1, 9, 9, F_PORCHE); }
      teinte(E, B.toit[0], B.toit[1], B.toit[2]); var y = sommet - 1 + H + 0.35, s = a + 0.35, ht = 1.7;
      for (i = 0; i < 4; i++) { c = i === 0 ? [tx, tz] : i === 1 ? [-tz, tx] : i === 2 ? [-tx, -tz] : [tz, -tx]; nx = -c[1]; nz = c[0]; k = som(E, x - c[0] * s + nx * s, y, z - c[1] * s + nz * s, nx * 0.66, 0.75, nz * 0.66, Z_TUILE, 0, 0, 9, 0); som(E, x + c[0] * s + nx * s, y, z + c[1] * s + nz * s, nx * 0.66, 0.75, nz * 0.66, Z_TUILE, s * 2, 0, 9, 0); som(E, x, y + ht, z, nx * 0.66, 0.75, nz * 0.66, Z_TUILE, s, s * 1.3, 9, 0); tri(E, k, k + 2, k + 1); }
      teinte(E, 60, 60, 62); tube(E, x, y + ht - 0.1, z, 0.04, x, y + ht + 1.4, z, 0.02, 4, Z_METAL, 0, 0, 9); pave(E, x, y + ht + 0.85, z, tx, tz, 0.7, 0.07, 0.05, Z_METAL, 0, 31, 9);
    }
  }

  /* dalle de balcon, garde-corps, console ; u0..u1 le long du mur, y altitude du plancher */
  function balcon(E, B, m, u0, u1, y, p, sol) {
    if (y - 0.2 < m.hl && p > m.el) { p = m.el; if (p < 0.5) return; }
    var g = B.garde, mu = B.mur, hg = 1.0, l = u1 - u0, x, z, ep = B.st === 2 ? 0.20 : 0.13;
    teinte(E, B.st === 2 ? Math.min(255, mu[0] + 14) : 206, B.st === 2 ? Math.min(255, mu[1] + 14) : 198, B.st === 2 ? Math.min(255, mu[2] + 14) : 182);
    saillie(E, m, u0, u1, y - ep, y, 0, p, Z_UNI, 0, 31, undefined, undefined, sol);
    x = m.x + m.tx * u0 + m.nx * (p - 0.05); z = m.z + m.tz * u0 + m.nz * (p - 0.05);
    if (g === 1) { teinte(E, mu[0], mu[1], mu[2]); saillie(E, m, u0, u1, y, y + hg, p - 0.12, p, Z_UNI, 0, 9, undefined, undefined, sol); saillie(E, m, u0, u0 + 0.1, y, y + hg, 0, p, Z_UNI, 0, 10, undefined, undefined, sol); saillie(E, m, u1 - 0.1, u1, y, y + hg, 0, p, Z_UNI, 0, 12, undefined, undefined, sol); return; }
    var zg = g === 2 ? Z_VERRE : Z_GRILLE, kg = g === 3 ? 16 : 15; if (g !== 2) teinte(E, 255, 255, 255); else teinte(E, 120, 134, 132);
    rect(E, x, y, z, m.tx * l, 0, m.tz * l, 0, hg, 0, m.nx, 0, m.nz, zg, 0, 0, l, hg, 5, 6, kg);
    rect(E, m.x + m.tx * (u0 + 0.03), y, m.z + m.tz * (u0 + 0.03), m.nx * (p - 0.05), 0, m.nz * (p - 0.05), 0, hg, 0, -m.tx, 0, -m.tz, zg, 0, 0, p - 0.05, hg, 5, 6, kg);
    rect(E, m.x + m.tx * (u1 - 0.03), y, m.z + m.tz * (u1 - 0.03), m.nx * (p - 0.05), 0, m.nz * (p - 0.05), 0, hg, 0, m.tx, 0, m.tz, zg, 0, 0, p - 0.05, hg, 5, 6, kg);
    if (g === 2) { teinte(E, 190, 192, 192); saillie(E, m, u0, u1, y + hg - 0.02, y + hg + 0.03, p - 0.08, p - 0.02, Z_METAL, 0, 25, undefined, undefined, sol); }
  }
  function balcons(E, B, h, sommet) {
    var i, j, a, m, y, c, u, s, p = 1.15 + 0.5 * B.g3, dernier;
    if (!B.balcons || B.balcons === 1) return;
    for (i = 0; i < B.murs.length; i++) {
      m = B.murs[i]; if (!m.cases) continue;
      for (j = m.nb + 1; j < m.nf; j++) {
        y = B.pied + hauteurEtage(m, j); if (y < m.mit + 0.4) continue;
        s = (m.sa + m.sb) / 2; if (y < Math.max(m.sa, m.sb) + 2.2) continue;
        if (B.balcons === 2 && (m === B.facade || m.L > 9)) {
          for (a = 0, c = 0; a < m.n; a++) if (m.cases[j * m.n + a]) c++;
          if (c === m.n && m.L > 4.5) balcon(E, B, m, m.m + 0.05, m.L - m.m - 0.05, y, p, s);
        } else if (B.balcons === 3) {
          for (a = 0; a < m.n; a++) if (m.cases[j * m.n + a] === F_HAUTE) {
            dernier = a; while (dernier + 1 < m.n && m.cases[j * m.n + dernier + 1] === F_HAUTE && dernier - a < 3) dernier++;
            u = m.m + a * m.w; balcon(E, B, m, u + Math.max(0.04, (m.w - 2.5) / 2), m.m + (dernier + 1) * m.w - Math.max(0.04, (m.w - 2.5) / 2), y, B.st === 0 ? 1.1 : 0.75, s); a = dernier;
          }
        }
      }
    }
  }

  /* ce qui ne se voit que de près : volets, appuis, stores, enseignes, descentes d’eau, climatiseurs, seuils */
  function batirDetails(E, B) {
    var i, j, a, q, m, c, el, x0, x1, y, yb, yh, h = tirage(B.gr * 131 + 7), v = B.volet, s, u, sommet = B.pied + B.haut, l, k, w;
    E.s = B.gr & 255; E.f = 0;
    for (i = 0; i < B.murs.length; i++) {
      m = B.murs[i]; s = (m.sa + m.sb) / 2;
      if (m.cases) for (j = 0; j < m.nf; j++) for (a = 0; a < m.n; a++) {
        c = m.cases[j * m.n + a]; if (!c) continue;
        el = ELEMENTS[c]; x0 = m.m + (a + 0.5) * m.w - el[1] / 2; y = B.pied + hauteurEtage(m, j) + el[3];
        for (q = 0; q < el[7].length; q++) {
          k = el[7][q]; yh = y + el[2] * (1 - k[1]); yb = y + el[2] * (1 - k[3]); u = x0 + el[1] * k[0]; x1 = x0 + el[1] * k[2];
          if (k[5]) { teinte(E, 205, 198, 184); saillie(E, m, u, x1, yb, yh, 0, k[4], Z_UNI, 0, 31, undefined, undefined, s); }
          else {                                               // le devant d’un volet reprend son image, les chants sa couleur
            teinte(E, v[0], v[1], v[2]); w = yb < m.hl ? Math.min(k[4], Math.max(0.01, m.el)) : k[4];
            rect(E, m.x + m.tx * u + m.nx * w, yb, m.z + m.tz * u + m.nz * w, m.tx * (x1 - u), 0, m.tz * (x1 - u), 0, yh - yb, 0, m.nx, 0, m.nz, Z_ELEMENT, k[0], 1 - k[3], k[2], 1 - k[1], yb - s, yh - s, c);
            saillie(E, m, u, x1, yb, yh, 0, k[4], Z_UNI, 0, 30, undefined, undefined, s);
          }
        }
        if ((c === F_VITRINE || c === F_CAFE)) {
          k = Math.floor(hache(B.gr, i * 64 + a, 77) * ENSEIGNES.length); u = m.m + (a + 0.5) * m.w;
          teinte(E, 255, 255, 255); rect(E, m.x + m.tx * (u - 1.45) + m.nx * 0.05, y + 2.56, m.z + m.tz * (u - 1.45) + m.nz * 0.05, m.tx * 2.9, 0, m.tz * 2.9, 0, 0.46, 0, m.nx, 0, m.nz, Z_ENSEIGNE, 0, 0, 1, 1, 2.6, 3.0, k);
          teinte(E, 90, 88, 84); saillie(E, m, u - 1.47, u + 1.47, y + 2.54, y + 3.04, 0, 0.045, Z_UNI, 0, 30, undefined, undefined, s);
          if (((B.rz & 16) || hache(B.gr, a, 5) < 0.5) && (m.el > 1.1 || y + 1.9 > m.hl)) {         // store de toile
            l = 1.05; k = VOLETS[Math.floor(hache(B.gr, 3, 9) * VOLETS.length)]; if (hache(B.gr, 1, 8) < 0.6) k = [[176, 52, 44], [40, 92, 74], [40, 74, 120], [196, 140, 52], [120, 36, 48]][Math.floor(hache(B.gr, 2, 8) * 5)];
            teinte(E, k[0], k[1], k[2]); w = Math.sqrt(l * l + 0.18);
            var sx = m.x + m.tx * (u - 1.55), sz = m.z + m.tz * (u - 1.55), yh2 = y + 2.52;
            rect(E, sx + m.nx * l, yh2 - 0.42, sz + m.nz * l, m.tx * 3.1, 0, m.tz * 3.1, -m.nx * l, 0.42, -m.nz * l, m.nx * 0.5, 0.86, m.nz * 0.5, Z_STORE, 0, 0, 3.1, w, 3, 3, 0);
            rect(E, sx + m.nx * l, yh2 - 0.42, sz + m.nz * l, m.tx * 3.1, 0, m.tz * 3.1, -m.nx * l, 0.42, -m.nz * l, -m.nx * 0.5, -0.86, -m.nz * 0.5, Z_STORE, 0, 0, 3.1, w, 3, 3, 1);
            rect(E, sx + m.nx * l, yh2 - 0.62, sz + m.nz * l, m.tx * 3.1, 0, m.tz * 3.1, 0, 0.20, 0, m.nx, 0, m.nz, Z_STORE, 0, -0.2, 3.1, 0, 3, 3, 2);
          }
        }
        if (c === F_VILLA || c === F_IMMEUBLE) { teinte(E, 186, 178, 164); u = m.m + (a + 0.5) * m.w; saillie(E, m, u - el[1] / 2, u + el[1] / 2, y - 0.6, y + 0.02, 0, 0.32, Z_UNI, 0, 15, undefined, undefined, s); }
        if (B.st === 1 || B.st === 2) if (hache(B.gr, j * 97 + a, i) < 0.07 && j > m.nb && c !== F_HAUTE && c !== F_LOGGIA && !(B.balcons === 2)) { teinte(E, 226, 226, 220); u = m.m + (a + 0.5) * m.w; saillie(E, m, u - 0.42, u + 0.42, y - 0.72, y - 0.12, 0.05, 0.36, Z_UNI, 0, 31, Z_CLIM, 1, s); }
      }
      /* descente d’eau pluviale au bout du mur */
      if (B.tt && m.L > 3.5 && m.el > 0.15 && m.mit < B.pied + 1 && hache(B.gr, i, 21) < 0.6) { teinte(E, 150, 132, 112); u = hache(B.gr, i, 22) < 0.5 ? 0.18 : m.L - 0.18; y = u < 1 ? m.sa : m.sb; tube(E, m.x + m.tx * u + m.nx * 0.09, Math.max(B.pied, y - 0.1), m.z + m.tz * u + m.nz * 0.09, 0.05, m.x + m.tx * u + m.nx * 0.09, sommet - 0.35, m.z + m.tz * u + m.nz * 0.09, 0.05, 5, Z_METAL, 0, 0, 0); }
      /* antenne, lampe de porte : de petites choses qui font vrai */
    }
  }

  /* ================================================================== 5. les arbres, en volume */
  var ESSENCES = ['parasol', 'alep', 'cypres', 'palmier', 'olivier', 'platane', 'laurier', 'bougain', 'agave', 'agrume', 'buisson'];
  var PLAFOND = [14, 13, 9, 11, 5.5, 14, 3, 3, 1.6, 3.2, 2.6];      // au-delà, la hauteur relevée (souvent celle d’un voisin plus grand) ne compte plus qu’à moitié
  var PARASOL = 0, ALEP = 1, CYPRES = 2, PALMIER = 3, OLIVIER = 4, PLATANE = 5, LAURIER = 6, BOUGAIN = 7, AGAVE = 8, AGRUME = 9, BUISSON = 10;
  /* images de feuillage composées au démarrage à partir des rameaux de data/corniche/mat/arbres.webp */
  var GRAPPES = ['r-pin', 'r-pin', 'r-cypres', 'r-palme', 'r-olivier', 'r-platane', 'r-laurier', 'r-bougain', 'r-agrume', 'r-buisson'];
  var G_DE = [1, 0, 2, 3, 4, 5, 6, 7, 3, 8, 9];                  // grappe de chaque essence
  /* variantes et vues cuites de chaque essence ; hauteur type du modèle (m) */
  var VARIANTES = [2, 3, 1, 1, 2, 1, 1, 1, 1, 1, 2], VUES = [4, 5, 2, 3, 4, 4, 2, 2, 1, 2, 2], HTYPE = [11, 9, 9, 8, 5, 11, 2.4, 3.2, 1.2, 3.4, 1.5];
  var ECORCES = [[0.34, 0.215, 0.145], [0.30, 0.235, 0.185], [0.25, 0.19, 0.14], [0.27, 0.21, 0.15], [0.24, 0.215, 0.18], [0.42, 0.40, 0.32], [0.2, 0.16, 0.12], [0.2, 0.15, 0.11], [0.2, 0.2, 0.15], [0.23, 0.18, 0.13], [0.2, 0.16, 0.12]];
  var Z_ECORCE = 0, Z_FEUILLE = 1, Z_PALME = 2, Z_AGAVE = 3;

  /*
   * Modèle d’arbre, à sa hauteur type : { n, P (x, y, z), N, U (u, v), K (zone, grappe), W (souplesse), A (creux 0..1), I, haut, rayon }.
   * Une grappe est faite de deux ou trois plans croisés ; leurs normales suivent la motte et la couronne, jamais le plan : c’est ce qui leur ôte l’air de carton.
   */
  function modeleArbre(e, graine) {
    var h = tirage(graine * 977 + e * 131 + 3), M = { P: [], N: [], U: [], K: [], W: [], A: [], I: [], haut: HTYPE[e], rayon: 1 }, H = HTYPE[e], CC = [0, H * 0.7, 0], CR = [1, 1, 1], G = G_DE[e];
    function s(x, y, z, nx, ny, nz, u, v, zone, g, w, a) { var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; M.P.push(x, y, z); M.N.push(nx / l, ny / l, nz / l); M.U.push(u, v); M.K.push(zone, g); M.W.push(w); M.A.push(borne(a, 0, 1)); return M.W.length - 1; }
    /* branche : une ligne brisée de points [x, y, z, r], n côtés */
    function branche(L, n, w0, w1, bas) {
      var i, j, k, d = M.W.length, t, dx, dy, dz, l, px, pz, py, qx, qy, qz, a, c, si, lon = 0, nx, ny, nz;
      for (i = 0; i < L.length; i++) {
        a = L[Math.max(0, i - 1)]; c = L[Math.min(L.length - 1, i + 1)]; dx = c[0] - a[0]; dy = c[1] - a[1]; dz = c[2] - a[2]; l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; dx /= l; dy /= l; dz /= l;
        /* repère peu tordu : on part toujours de l’axe x ou z du monde */
        px = 1 - dx * dx; py = -dx * dy; pz = -dx * dz; l = Math.sqrt(px * px + py * py + pz * pz); if (l < 0.2) { px = -dz * dx; py = -dz * dy; pz = 1 - dz * dz; l = Math.sqrt(px * px + py * py + pz * pz) || 1; } px /= l; py /= l; pz /= l;
        qx = dy * pz - dz * py; qy = dz * px - dx * pz; qz = dx * py - dy * px; t = i / (L.length - 1);
        if (i) lon += Math.sqrt(Math.pow(L[i][0] - L[i - 1][0], 2) + Math.pow(L[i][1] - L[i - 1][1], 2) + Math.pow(L[i][2] - L[i - 1][2], 2));
        for (j = 0; j <= n; j++) {
          a = j / n * Math.PI * 2; k = Math.cos(a); si = Math.sin(a); nx = px * k + qx * si; ny = py * k + qy * si; nz = pz * k + qz * si; var r = L[i][3] * (bas && i === 0 ? 1 + 0.35 * Math.pow(Math.abs(Math.sin(a * 2.5 + graine)), 2) : 1);
          s(L[i][0] + nx * r, L[i][1] + ny * r, L[i][2] + nz * r, nx, ny, nz, j / n * Math.max(1, Math.round(L[0][3] * 6.28 / 0.5)) * 0.5, lon, Z_ECORCE, e, w0 + (w1 - w0) * t, bas ? 1 : 0.55 + 0.3 * (1 - t));
          if (i && j) { k = d + i * (n + 1) + j; M.I.push(k - n - 2, k - 1, k, k - n - 2, k, k - n - 1); }
        }
      }
    }
    /* une grappe : cartes croisées, en (x, y, z), de côté t ; plat : nombre de cartes couchées */
    function motte(x, y, z, t, dressees, couchees, ax, ay, az, etire) {
      var i, q, a, c2, s2, ux, uy, uz, vx, vy, vz, cx = x - CC[0], cy = (y - CC[1]) / CR[1] * CR[0], cz = z - CC[2], cl = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1, prof = cl / CR[0], a0 = h() * 3.14, w = 0.35 + 0.5 * y / H; etire = etire || 1;
      var ao = borne(0.22 + 0.62 * prof * prof + 0.22 * (cy / CR[0]), 0.16, 1);
      for (i = 0; i < dressees + couchees; i++) {
        a = a0 + i * 3.14159 / Math.max(1, dressees) + (h() - 0.5) * 0.7; c2 = Math.cos(a); s2 = Math.sin(a);
        if (i < dressees) { var pen = (h() - 0.5) * 0.9; ux = c2; uy = 0; uz = s2; vx = -s2 * Math.sin(pen); vy = Math.cos(pen); vz = c2 * Math.sin(pen); }
        else { a = h() * 6.28; c2 = Math.cos(a); s2 = Math.sin(a); var p2 = 0.25 + 0.5 * h(); ux = c2; uy = 0; uz = s2; vx = -s2 * Math.cos(p2); vy = Math.sin(p2); vz = c2 * Math.cos(p2); }
        if (ax !== undefined) { ux += ax * 0.35; vx += ax * 0.35; vy += ay * 0.35; vz += az * 0.35; }
        var d = M.W.length, k = t * (0.82 + 0.36 * h()) * 0.5, mi = h() < 0.5 ? 1 : 0;
        for (q = 0; q < 4; q++) {
          var su = q === 1 || q === 2 ? 1 : -1, sv = q > 1 ? 1 : -1, ox = (ux * su + vx * sv * etire) * k, oy = (uy * su + vy * sv * etire) * k, oz = (uz * su + vz * sv * etire) * k, ol = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
          s(x + ox, y + oy, z + oz, cx / cl * 0.9 + ox / ol * 0.75, cy / cl * 0.9 + oy / ol * 0.75 + 0.25, cz / cl * 0.9 + oz / ol * 0.75, (su > 0) === (mi === 1) ? 1 : 0, sv > 0 ? 1 : 0, Z_FEUILLE, G, w + 0.25 * sv, ao + 0.10 * sv);
        }
        M.I.push(d, d + 1, d + 2, d, d + 2, d + 3);
      }
    }
    var i, j, a, b, c, r, x, y, z, L, T, n, px, pz, k, dx, dz;
    function troncCourbe(haut, r0, r1, n2, ecart, dev) { var l = [], t, q, a1 = h() * 6.28, a2 = h() * 6.28; for (q = 0; q <= n2; q++) { t = q / n2; l.push([Math.cos(a1) * dev * t * t + Math.sin(t * 5 + a2) * ecart * t, haut * t - (q ? 0 : 0.35), Math.sin(a1) * dev * t * t + Math.cos(t * 4 + a2) * ecart * t, r0 + (r1 - r0) * Math.pow(t, 0.8)]); } return l; }
    function sur(l, t) { var q = Math.min(l.length - 2, Math.floor(t * (l.length - 1))), f = t * (l.length - 1) - q; return [l[q][0] + (l[q + 1][0] - l[q][0]) * f, l[q][1] + (l[q + 1][1] - l[q][1]) * f, l[q][2] + (l[q + 1][2] - l[q][2]) * f, l[q][3] + (l[q + 1][3] - l[q][3]) * f]; }
    if (e === ALEP) {                                           // houppier ouvert, irrégulier : des plateaux de feuillage clair au bout de branches qui se voient
      T = troncCourbe(H * 0.86, 0.19, 0.05, 6, 0.32, (h() - 0.3) * 2.2); branche(T, 7, 0, 0.35, true);
      CC = [T[5][0] * 0.8, H * 0.66, T[5][2] * 0.8]; CR = [H * 0.36, H * 0.36, H * 0.36]; n = 11; a = h() * 6.28;
      for (i = 0; i < n; i++) {
        b = 0.34 + 0.62 * i / (n - 1); a += 2.1 + h() * 0.9; c = sur(T, Math.min(0.98, b)); r = H * (0.36 - 0.24 * Math.pow(i / (n - 1), 1.4)) * (0.65 + 0.6 * h()); dx = Math.cos(a); dz = Math.sin(a);
        L = [[c[0], c[1], c[2], 0.035 + c[3] * 0.42], [c[0] + dx * r * 0.45, c[1] + r * (0.12 + 0.15 * h()), c[2] + dz * r * 0.45, 0.045], [c[0] + dx * r, c[1] + r * (0.30 + 0.28 * h()), c[2] + dz * r, 0.018]]; branche(L, 4, 0.2, 0.6);
        k = 3 + (i < n - 3 ? 1 : 0);
        for (j = 0; j < k; j++) { b = 0.52 + 0.56 * j / (k - 1); px = (h() - 0.5) * r * 0.62; x = c[0] + dx * r * b - dz * px; z = c[2] + dz * r * b + dx * px; motte(x, c[1] + (L[2][1] - c[1]) * b + 0.12 + 0.25 * h(), z, 1.45 + 0.55 * h(), 2, 1); }
      }
      motte(T[6][0], H * 0.90, T[6][2], 1.6, 2, 1); motte(T[6][0] + 0.4, H * 0.82, T[6][2] - 0.3, 1.5, 2, 1);
    } else if (e === PARASOL) {                                 // fût nu, charpentières en éventail, large dôme aplati
      T = troncCourbe(H * 0.60, 0.27, 0.17, 5, 0.22, (h() - 0.5) * 2.0); branche(T, 8, 0, 0.12, true);
      var S2 = T[5]; CC = [S2[0], H * 0.80, S2[2]]; r = H * 0.40; CR = [r, H * 0.17, r]; n = 8; a = h() * 6.28;
      for (i = 0; i < n; i++) { a += 6.283 / n + (h() - 0.5) * 0.35; b = r * (0.55 + 0.35 * h()); dx = Math.cos(a); dz = Math.sin(a); L = [[S2[0], S2[1] - 0.25 - 0.5 * h(), S2[2], 0.12], [S2[0] + dx * b * 0.45, S2[1] + H * 0.10, S2[2] + dz * b * 0.45, 0.075], [S2[0] + dx * b, H * (0.78 + 0.03 * h()), S2[2] + dz * b, 0.03]]; branche(L, 5, 0.1, 0.35); }
      n = 46; for (i = 0; i < n; i++) { b = Math.sqrt((i + 0.5) / n); a = i * 2.39996 + h() * 0.4; k = r * b * (0.94 + 0.12 * h()); y = H * 0.79 + H * 0.16 * Math.sqrt(Math.max(0, 1 - b * b * 0.94)) - 0.35 * h(); motte(CC[0] + Math.cos(a) * k, y, CC[2] + Math.sin(a) * k, 1.95 + 0.5 * h(), 1, 1); }
      for (i = 0; i < 14; i++) { a = i * 2.39996 + 1; k = r * (0.35 + 0.55 * h()); motte(CC[0] + Math.cos(a) * k, H * 0.785, CC[2] + Math.sin(a) * k, 1.7, 1, 0); }
    } else if (e === OLIVIER) {                                 // tronc court et noueux, houppier argenté, léger
      T = [[0, -0.3, 0, 0.36], [0.10, 0.35, 0.05, 0.27], [-0.05 + 0.3 * h(), 0.95, 0.12, 0.23], [0.1, 1.45, -0.05, 0.20]]; branche(T, 8, 0, 0.08, true); CC = [0.1, H * 0.62, 0]; r = H * 0.44; CR = [r, H * 0.36, r]; n = 6; a = h() * 6.28;
      for (i = 0; i < n; i++) { a += 6.283 / n + (h() - 0.5) * 0.5; b = r * (0.5 + 0.35 * h()); dx = Math.cos(a); dz = Math.sin(a); L = [[0.1, 1.25, -0.05, 0.13], [0.1 + dx * b * 0.5, 1.25 + H * 0.16, dz * b * 0.5, 0.075], [0.1 + dx * b, H * (0.55 + 0.25 * h()), dz * b, 0.022]]; branche(L, 5, 0.1, 0.45); }
      n = 40; for (i = 0; i < n; i++) { y = 1 - 1.75 * (i + 0.5) / n; a = i * 2.39996; b = Math.sqrt(Math.max(0, 1 - y * y)); k = 0.68 + 0.36 * h(); motte(CC[0] + Math.cos(a) * b * r * k, CC[1] + y * CR[1] * k, CC[2] + Math.sin(a) * b * r * k, 1.02 + 0.42 * h(), 2, i % 3 === 0 ? 1 : 0); }
    } else if (e === PLATANE) {
      T = troncCourbe(H * 0.42, 0.30, 0.20, 4, 0.10, 0.5); branche(T, 8, 0, 0.08, true); CC = [T[4][0], H * 0.66, T[4][2]]; r = H * 0.36; CR = [r, H * 0.33, r]; n = 7; a = h() * 6.28;
      for (i = 0; i < n; i++) { a += 6.283 / n + (h() - 0.5) * 0.5; b = r * (0.55 + 0.3 * h()); dx = Math.cos(a); dz = Math.sin(a); L = [[T[4][0], T[4][1] - 0.4 * h(), T[4][2], 0.13], [T[4][0] + dx * b * 0.45, H * 0.55, T[4][2] + dz * b * 0.45, 0.08], [T[4][0] + dx * b, H * (0.66 + 0.2 * h()), T[4][2] + dz * b, 0.025]]; branche(L, 5, 0.1, 0.45); }
      n = 52; for (i = 0; i < n; i++) { y = 1 - 1.85 * (i + 0.5) / n; a = i * 2.39996; b = Math.sqrt(Math.max(0, 1 - y * y)); k = 0.72 + 0.32 * h(); motte(CC[0] + Math.cos(a) * b * r * k, CC[1] + y * CR[1] * k, CC[2] + Math.sin(a) * b * r * k, 2.1 + 0.7 * h(), 2, i % 4 === 0 ? 1 : 0); }
    } else if (e === CYPRES) {                                  // fuseau serré, sombre, pointe souple
      T = [[0, -0.3, 0, 0.16], [0, H * 0.3, 0, 0.12], [0, H * 0.85, 0, 0.03]]; branche(T, 6, 0, 0.2, true); CC = [0, H * 0.5, 0]; CR = [H * 0.085, H * 0.5, H * 0.085]; n = 34;
      for (i = 0; i < n; i++) { b = (i + 0.5) / n; y = H * (0.05 + 0.90 * b); a = i * 2.39996; k = H * 0.085 * Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, 0.10 + 0.88 * b), 0.72)), 0.8); motte(Math.cos(a) * k * 0.62, y, Math.sin(a) * k * 0.62, Math.max(0.35, k * 1.75), 2, 0, undefined, 0, 0, 1.45); }
    } else if (e === PALMIER) {                                 // stipe, palmes arquées en V, jupe de palmes basses
      T = troncCourbe(H * 0.74, 0.27, 0.21, 5, 0.05, (h() - 0.5) * 0.8); T[5][3] = 0.30; branche(T, 9, 0, 0.12, true); var S3 = T[5]; CC = [S3[0], S3[1], S3[2]]; CR = [H * 0.3, H * 0.3, H * 0.3]; n = 34;
      for (i = 0; i < n; i++) {
        a = i * 2.39996 + 0.3 * h(); b = 1.25 - 1.95 * Math.pow(i / n, 0.9); r = H * (0.31 + 0.05 * h()) * (i < 5 ? 0.75 : 1); dx = Math.cos(a); dz = Math.sin(a); L = [];
        x = S3[0] + dx * 0.16; y = S3[1] + 0.05; z = S3[2] + dz * 0.16; var pe = b, dl = r / 5, la = 0.44 + 0.1 * h();
        for (j = 0; j <= 5; j++) { L.push([x, y, z, pe]); x += dx * Math.cos(pe) * dl; z += dz * Math.cos(pe) * dl; y += Math.sin(pe) * dl; pe -= 0.20 + 0.16 * j * (0.6 + 0.5 * h()); }
        for (k = 0; k < 2; k++) { var sg = k ? 1 : -1, d0 = M.W.length; for (j = 0; j <= 5; j++) { c = j / 5; var la2 = la, tb = 0.42; px = -dz * sg; pz = dx * sg; var up = Math.cos(L[j][3]), ah = -Math.sin(L[j][3]); s(L[j][0], L[j][1], L[j][2], px * 0.35 + dx * ah, up + 0.15, pz * 0.35 + dz * ah, 0.5, c, Z_PALME, 3, 0.1 + 0.9 * c, i > n - 9 ? 0.42 : 0.55 + 0.45 * c); s(L[j][0] + px * la2 * Math.cos(tb) + dx * ah * la2 * Math.sin(tb), L[j][1] + up * la2 * Math.sin(tb), L[j][2] + pz * la2 * Math.cos(tb) + dz * ah * la2 * Math.sin(tb), -px * 0.4 + dx * ah, up + 0.1, -pz * 0.4 + dz * ah, sg > 0 ? 1 : 0, c, Z_PALME, 3, 0.15 + 0.95 * c, i > n - 9 ? 0.42 : 0.6 + 0.4 * c); if (j) { b = d0 + j * 2; M.I.push(b - 2, b - 1, b + 1, b - 2, b + 1, b); } } }
      }
    } else if (e === AGAVE) {
      CC = [0, 0.1, 0]; CR = [0.9, 0.9, 0.9]; n = 26;
      for (i = 0; i < n; i++) {
        a = i * 2.39996; b = 1.25 - 1.05 * i / n; r = 0.75 + 0.4 * i / n; dx = Math.cos(a); dz = Math.sin(a); x = dx * 0.06; y = 0.04; z = dz * 0.06; d0 = M.W.length;
        for (j = 0; j <= 4; j++) { c = j / 4; la = 0.115 * Math.pow(Math.max(0, 1 - Math.pow(c, 2.4)), 0.8) * (0.75 + c * 0.6); s(x + dz * la, y + la * 0.45, z - dx * la, dx * -Math.sin(b) + dz * 0.5, Math.cos(b), dz * -Math.sin(b) - dx * 0.5, 0, c, Z_AGAVE, 3, 0.05, 0.45 + 0.55 * c); s(x, y, z, -dx * Math.sin(b), Math.cos(b), -dz * Math.sin(b), 0.5, c, Z_AGAVE, 3, 0.05, 0.4 + 0.5 * c); s(x - dz * la, y + la * 0.45, z + dx * la, dx * -Math.sin(b) - dz * 0.5, Math.cos(b), dz * -Math.sin(b) + dx * 0.5, 1, c, Z_AGAVE, 3, 0.05, 0.45 + 0.55 * c); if (j) { k = d0 + j * 3; M.I.push(k - 3, k - 2, k + 1, k - 3, k + 1, k, k - 2, k - 1, k + 2, k - 2, k + 2, k + 1); } x += dx * Math.cos(b) * r / 4; z += dz * Math.cos(b) * r / 4; y += Math.sin(b) * r / 4; b -= 0.10; }
      }
    } else if (e === AGRUME) {
      T = [[0, -0.2, 0, 0.09], [0.03, 0.6, 0, 0.075], [0, 1.3, 0.03, 0.06]]; branche(T, 6, 0, 0.1, true); r = H * 0.33; CC = [0, H * 0.66, 0]; CR = [r, r, r]; n = 26;
      for (i = 0; i < n; i++) { y = 1 - 1.9 * (i + 0.5) / n; a = i * 2.39996; b = Math.sqrt(Math.max(0, 1 - y * y)); k = 0.72 + 0.2 * h(); motte(Math.cos(a) * b * r * k, CC[1] + y * r * k, Math.sin(a) * b * r * k, 0.95 + 0.2 * h(), 2, 0); }
    } else {                                                    // laurier, bougainvillée, buisson : une masse qui part du sol
      r = H * (e === LAURIER ? 0.52 : e === BOUGAIN ? 0.62 : 0.72); CC = [0, H * 0.42, 0]; CR = [r, H * 0.56, r]; n = e === BOUGAIN ? 34 : 26;
      for (i = 0; i < 5; i++) { a = i * 1.257 + h(); branche([[Math.cos(a) * 0.1, -0.15, Math.sin(a) * 0.1, 0.03], [Math.cos(a) * r * 0.5, H * 0.55, Math.sin(a) * r * 0.5, 0.012]], 3, 0, 0.3); }
      for (i = 0; i < n; i++) { y = 1 - 1.62 * (i + 0.5) / n; a = i * 2.39996; b = Math.sqrt(Math.max(0, 1 - y * y)); k = 0.66 + 0.34 * h(); motte(Math.cos(a) * b * r * k, Math.max(H * 0.14, CC[1] + y * CR[1] * k), Math.sin(a) * b * r * k, H * (e === BUISSON ? 0.52 : 0.42) * (0.8 + 0.4 * h()), 2, i % 3 === 0 ? 1 : 0); }
    }
    n = M.W.length; M.n = n; r = 0; y = 0; z = 1e9; for (i = 0; i < n; i++) { r = Math.max(r, Math.sqrt(M.P[i * 3] * M.P[i * 3] + M.P[i * 3 + 2] * M.P[i * 3 + 2])); y = Math.max(y, M.P[i * 3 + 1]); }
    M.rayon = r; M.cime = y; M.essence = e;
    return M;
  }

  /* écrit l’arbre dans le brouillon : pose, taille, rotation, teinte propre */
  function planter(E, M, x, y, z, haut, rot, graine, saute) {
    var k = haut / M.haut, c = Math.cos(rot), s = Math.sin(rot), i, n = M.n, d = E.n, t = hache(graine, 3, 1), t2 = hache(graine, 5, 2), px, pz, py, g = 0.88 + 0.24 * t, w;
    if (d + n > E.cap) { E.deborde = true; return; }
    /* le pied suit la pente : on enfonce un peu les gros arbres */
    for (i = 0; i < n; i++) {
      px = M.P[i * 3] * k; py = M.P[i * 3 + 1] * k; pz = M.P[i * 3 + 2] * k; w = d + i;
      var o = w * 4, nx = M.N[i * 3], nz = M.N[i * 3 + 2];
      E.P[o] = x + px * c - pz * s; E.P[o + 1] = y + py; E.P[o + 2] = z + px * s + pz * c; E.P[o + 3] = M.U[i * 2];
      E.V[o] = Math.round(M.U[i * 2 + 1] * 256); E.V[o + 1] = Math.round(M.W[i] * haut / 10 * 256); E.V[o + 2] = M.K[i * 2 + 1]; E.V[o + 3] = Math.round(borne(py, -20, 100) * 256);
      E.N[o] = Math.round((nx * c - nz * s) * 127); E.N[o + 1] = Math.round(M.N[i * 3 + 1] * 127); E.N[o + 2] = Math.round((nx * s + nz * c) * 127); E.N[o + 3] = M.K[i * 2];
      E.C[o] = Math.round(borne(128 * g * (1 + 0.10 * (t2 - 0.5)), 0, 255)); E.C[o + 1] = Math.round(borne(128 * g, 0, 255)); E.C[o + 2] = Math.round(borne(128 * g * (1 - 0.16 * (t2 - 0.5)), 0, 255)); E.C[o + 3] = graine & 255;
      E.D[o] = E.nL ? eclat(E, E.P[o], E.P[o + 1], E.P[o + 2], 0, 0.6, 0) : 0; E.D[o + 1] = 255; E.D[o + 2] = M.essence; E.D[o + 3] = Math.round(M.A[i] * 255);
    }
    E.n += n; for (i = 0; i < M.I.length; i++) E.I[E.ni++] = M.I[i] + d;
  }

  /* ================================================================== 6. le mobilier : chaque objet se bâtit face à +z, à l’origine */
  var O_LAMPE = 0, O_PANNEAU = 1, O_FEU = 2, O_BANC = 3, O_POUBELLE = 4, O_ABRI = 5, O_BORNE = 6, O_PLOT = 7, O_BARRIERE = 8, O_PORTAIL = 9, O_HORO = 10, O_BOITE = 11, O_TABLE = 12, O_JARDIN = 13, O_FONTAINE = 14, O_ARMOIRE = 15, O_AUTO = 16, O_SCOOTER = 17, O_ILOT = 18, O_BOUEE = 19, O_TRANSAT = 20, O_BITTE = 21;
  /* objets des missions, à la suite */
  var MISSIONS = { cone: 30, plot: 31, ligne: 32, porte: 33, place: 34, garee: 35, gravier: 36, marque: 37, rocher: 38, pneus: 39, barriere: 40, paille: 41, quai: 42, arche: 33 };
  /* matières unies (aV.w) : 0 mat, 1 peinture brillante, 2 acier, 3 plastique, 4 bois, 5 rétroréfléchissant, 6 caoutchouc, 7 fonte, 8 pierre */
  var MAT = 0, LAQUE = 1, ACIER = 2, PLASTIQUE = 3, BOIS = 4, RETRO = 5, GOMME = 6, FONTE = 7, PIERRE = 8;
  /* pavé droit simple : centre (x, z), base y */
  function bloc(E, x, y, z, l, h, p, m, faces) { E.m = m; pave(E, x, y, z, 1, 0, l, h, p, Z_UNI, 0, faces === undefined ? 31 : faces, y); }
  function baton(E, x0, y0, z0, x1, y1, z1, r, m, n, ch) { E.m = m; tube(E, x0, y0, z0, r, x1, y1, z1, r, n || 6, Z_UNI, 0, ch || 0, y0); }

  var SOUS = 1.6;                         // m : de combien le pied d’un mât descend sous son sol, pour ne jamais rester en l’air au bord d’un talus
  function objet(E, t, v, o) {
    var i, a, h, l, c, s, k;
    E.m = 0; o = o || {};
    if (t === O_LAMPE) {
      if (!v) {                                                 // mât galvanisé à crosse, feu à diodes
        teinte(E, 150, 153, 155); E.m = ACIER; tour(E, 0, 0, 0, [0.13, -SOUS, 0.13, 0.03, 0.095, 0.05, 0.095, 0.9, 0.075, 1.0, 0.046, 7.35], 8, Z_UNI, 0, 0);
        tube(E, 0, 7.3, 0, 0.045, 0, 7.62, 0.25, 0.04, 6, Z_UNI, 0, 0, 7.3); tube(E, 0, 7.62, 0.25, 0.04, 0, 7.72, 1.25, 0.034, 6, Z_UNI, 0, 0, 7.6);
        teinte(E, 78, 82, 86); bloc(E, 0, 7.66, 1.55, 0.26, 0.09, 0.66, LAQUE, 31); E.m = 0; teinte(E, 255, 255, 255); rect(E, -0.10, 7.655, 1.26, 0.20, 0, 0, 0, 0, 0.56, 0, -1, 0, Z_LAMPE, 0, 0, 1, 1, 7, 7, 0); rect(E, -0.13, 7.66, 1.22, 0.26, 0, 0, 0, 0, 0.66, 0, -1, 0, Z_UNI, 0, 0, 1, 1, 7, 7, 0);
      } else if (v === 2) {                                     // lanterne d’applique, sur la façade
        teinte(E, 34, 44, 40); bloc(E, 0, 3.42, 0.015, 0.09, 0.62, 0.03, FONTE, 31); E.m = FONTE; tube(E, 0, 3.98, 0.02, 0.018, 0, 3.98, 0.5, 0.018, 5, Z_UNI, 0, 0, 3.9); tube(E, 0, 3.50, 0.02, 0.014, 0, 3.80, 0.20, 0.013, 5, Z_UNI, 0, 0, 3.5); tube(E, 0, 3.80, 0.20, 0.013, 0, 3.97, 0.42, 0.012, 5, Z_UNI, 0, 0, 3.8);
        lanterne(E, 0, 3.96, 0.5);
      } else {                                                  // candélabre de fonte, lanterne à quatre vitres
        teinte(E, 34, 44, 40); E.m = FONTE; tour(E, 0, 0, 0, [0.17, -SOUS, 0.17, 0.14, 0.12, 0.20, 0.10, 0.62, 0.125, 0.68, 0.06, 0.82, 0.05, 2.2, 0.07, 2.25, 0.045, 2.32, 0.036, 3.75, 0.055, 3.8, 0.02, 3.95], 10, Z_UNI, 0, 0);
        tube(E, 0, 3.55, 0, 0.022, 0, 3.98, 0.26, 0.02, 5, Z_UNI, 0, 0, 3.5); tube(E, 0, 3.98, 0.26, 0.02, 0, 3.98, 0.5, 0.02, 5, Z_UNI, 0, 0, 3.9);
        lanterne(E, 0, 3.96, 0.5);
      }
    } else if (t === O_PANNEAU) {
      if (v > 31) {                                             // en potence : le poteau dans le mur, la plaque à quatre mètres au-dessus de la chaussée
        a = v < 64 ? 1 : -1; v &= 31; h = v === 8 || v === 9 ? 0.85 : v === 6 ? 0.80 : v > 2 && v < 12 ? 0.95 : 0.72; l = v === 8 || v === 9 ? 1.7 : h; s = a * (v === 8 || v === 9 ? 0.98 : v === 6 ? 0.53 : v > 2 && v < 12 ? 0.60 : 0.49);
        teinte(E, 150, 153, 155); baton(E, s, -2.2, -0.035, s, 1.77 + h / 2, -0.035, 0.035, ACIER, 7, 1); baton(E, 0, 1.60, -0.035, s, 1.60, -0.035, 0.022, ACIER, 5); baton(E, 0, 1.94, -0.035, s, 1.94, -0.035, 0.022, ACIER, 5); plaque(E, 0, 1.77, l, h, v);
        if (o.nom && v === 8 || o.nom && v === 9) { E.m = 0; teinte(E, 255, 255, 255); rect(E, -0.72, 1.58, 0.012, 1.44, 0, 0, 0, 0.36, 0, 0, 0, 1, Z_ENSEIGNE, 0, 0, 1, 1, 2, 2, 24 + o.nom - 1); }
      }
      else if (v === 15) { teinte(E, 150, 153, 155); baton(E, -0.2, -0.6, -0.03, -0.2, 1.35, -0.03, 0.03, ACIER, 6, 1); baton(E, 0.2, -0.6, -0.03, 0.2, 1.35, -0.03, 0.03, ACIER, 6, 1); plaque(E, 0, 0.98, 0.72, 0.72, v); }
      else if (v === 8 || v === 9) { l = 1.7; teinte(E, 150, 153, 155); baton(E, -0.55, -0.6, -0.03, -0.55, 2.35, -0.03, 0.035, ACIER, 6, 1); baton(E, 0.55, -0.6, -0.03, 0.55, 2.35, -0.03, 0.035, ACIER, 6, 1); plaque(E, 0, 1.95, l, 0.85, v); if (o.nom) { E.m = 0; teinte(E, 255, 255, 255); rect(E, -0.72, 1.76, 0.012, 1.44, 0, 0, 0, 0.36, 0, 0, 0, 1, Z_ENSEIGNE, 0, 0, 1, 1, 2, 2, 24 + o.nom - 1); } }
      else { h = v === 3 || v === 4 || v === 5 || v === 7 || v === 10 || v === 11 ? 0.95 : v === 6 ? 0.80 : 0.72; teinte(E, 150, 153, 155); baton(E, 0, -0.6, -0.035, 0, 2.62, -0.035, 0.031, ACIER, 7, 1); plaque(E, 0, 2.28, h, h, v); }
    } else if (t === O_FEU) {
      teinte(E, 40, 43, 44); E.m = LAQUE; tour(E, 0, 0, -0.16, [0.12, -0.6, 0.12, 0.05, 0.075, 0.1, 0.06, 0.5, 0.055, 3.35, 0.0, 3.4], 8, Z_UNI, 0, 0);
      boitier(E, 0, 2.35, 0.0, 0.30, 0.98, o.etat || 0, 0.105); boitier(E, 0, 1.35, -0.02, 0.17, 0.52, o.etat || 0, 0.052);
    } else if (t === O_BANC) {
      teinte(E, 116, 78, 48); for (i = 0; i < 4; i++) bloc(E, 0, 0.43, 0.20 - i * 0.115, 1.8, 0.035, 0.095, BOIS, 63);
      for (i = 0; i < 3; i++) bloc(E, 0, 0.53 + i * 0.125, -0.235 - i * 0.03, 1.8, 0.095, 0.03, BOIS, 63);
      teinte(E, 36, 46, 42); for (i = -1; i < 2; i += 2) { bloc(E, i * 0.72, 0, 0.19, 0.05, 0.43, 0.05, FONTE, 15); bloc(E, i * 0.72, 0, -0.20, 0.05, 0.88, 0.05, FONTE, 31); bloc(E, i * 0.72, 0.39, 0, 0.05, 0.05, 0.42, FONTE, 63); }
    } else if (t === O_POUBELLE) {
      if (v & 1) { teinte(E, 46, 74, 58); E.m = PLASTIQUE; pave(E, 0, 0.12, 0, 1, 0, 0.58, 0.86, 0.62, Z_UNI, 0, 31, 0.1); teinte(E, 60, 92, 72); bloc(E, 0, 0.98, 0.03, 0.62, 0.07, 0.70, PLASTIQUE, 63); teinte(E, 24, 24, 26); baton(E, -0.28, 0.1, -0.26, -0.22, 0.1, -0.26, 0.1, GOMME, 8, 3); baton(E, 0.22, 0.1, -0.26, 0.28, 0.1, -0.26, 0.1, GOMME, 8, 3); }
      else { teinte(E, 70, 82, 76); E.m = LAQUE; tour(E, 0, 0, 0, [0.17, 0.02, 0.21, 0.05, 0.21, 0.78, 0.23, 0.80, 0.23, 0.84, 0.18, 0.86], 10, Z_UNI, 0, 0); teinte(E, 20, 20, 20); tour(E, 0, 0.80, 0, [0.18, 0.06, 0.0, 0.0], 8, Z_UNI, 0, 1); }
    } else if (t === O_ABRI) {
      teinte(E, 70, 74, 78); for (i = -1; i < 2; i += 2) { bloc(E, i * 1.75, 0, -0.62, 0.08, 2.35, 0.08, LAQUE, 15); bloc(E, i * 1.75, 0, 0.55, 0.08, 2.35, 0.08, LAQUE, 15); }
      bloc(E, 0, 2.35, -0.02, 3.9, 0.10, 1.65, LAQUE, 63); teinte(E, 150, 165, 165); E.m = 0; vitre(E, -1.71, 0.25, -0.62, 3.42, 0, 1.95); vitre(E, -1.75, 0.25, -0.58, 0, 1.0, 1.95);
      teinte(E, 122, 84, 54); bloc(E, 0.1, 0.46, -0.38, 2.4, 0.05, 0.36, BOIS, 63); teinte(E, 70, 74, 78); bloc(E, -0.8, 0, -0.38, 0.06, 0.46, 0.3, LAQUE, 15); bloc(E, 1.0, 0, -0.38, 0.06, 0.46, 0.3, LAQUE, 15);
      teinte(E, 60, 64, 68); bloc(E, 1.75, 0.25, 0.0, 0.14, 1.95, 1.18, LAQUE, 63); teinte(E, 255, 255, 255); E.m = 0; rect(E, 1.675, 0.40, -0.5, 0, 0, 1.0, 0, 1.65, 0, -1, 0, 0, Z_PANNEAU, 0, 0, 1, 1, 0.4, 2, 20 + (v % 3)); rect(E, 1.825, 0.40, 0.5, 0, 0, -1.0, 0, 1.65, 0, 1, 0, 0, Z_PANNEAU, 0, 0, 1, 1, 0.4, 2, 20 + ((v + 1) % 3));
    } else if (t === O_BORNE) {
      if (v & 1) { teinte(E, 208, 200, 184); E.m = PIERRE; tour(E, 0, 0, 0, [0.17, 0, 0.15, 0.55, 0.13, 0.62, 0.0, 0.68], 9, Z_UNI, 0, 0); }
      else { teinte(E, 60, 64, 66); E.m = FONTE; tour(E, 0, 0, 0, [0.065, 0, 0.055, 0.86, 0.075, 0.90, 0.06, 0.98, 0.0, 1.0], 9, Z_UNI, 0, 0); teinte(E, 235, 235, 230); E.m = RETRO; tour(E, 0, 0, 0, [0.060, 0.72, 0.060, 0.80], 9, Z_UNI, 0, 0); }
    } else if (t === O_PLOT || t === MISSIONS.plot) {
      teinte(E, 46, 120, 74); if (t !== O_PLOT) teinte(E, 214, 74, 26); E.m = PLASTIQUE; tour(E, 0, 0, 0, [0.10, 0, 0.09, 0.03, 0.04, 0.05, 0.04, 0.74, 0.0, 0.77], 9, Z_UNI, 0, 0); teinte(E, 240, 240, 236); E.m = RETRO; tour(E, 0, 0, 0, [0.043, 0.44, 0.043, 0.52], 9, Z_UNI, 0, 0); tour(E, 0, 0, 0, [0.043, 0.60, 0.043, 0.68], 9, Z_UNI, 0, 0);
    } else if (t === O_BARRIERE) {                              // barrière fixe de trottoir ou de jardin
      l = Math.max(1.2, (v || 15) * 0.1); teinte(E, 52, 72, 62); baton(E, -l / 2, 0, 0, -l / 2, 0.98, 0, 0.025, LAQUE, 6, 1); baton(E, l / 2, 0, 0, l / 2, 0.98, 0, 0.025, LAQUE, 6, 1); baton(E, -l / 2, 0.95, 0, l / 2, 0.95, 0, 0.022, LAQUE, 6); baton(E, -l / 2, 0.50, 0, l / 2, 0.50, 0, 0.018, LAQUE, 5); k = Math.max(1, Math.round(l / 1.6)); for (i = 1; i < k; i++) baton(E, -l / 2 + l * i / k, 0, 0, -l / 2 + l * i / k, 0.95, 0, 0.02, LAQUE, 5);
    } else if (t === O_PORTAIL) {
      l = Math.max(1.6, v * 0.1); teinte(E, 214, 200, 172); E.m = PIERRE; for (i = -1; i < 2; i += 2) { pave(E, i * (l / 2 + 0.22), -0.3, 0, 1, 0, 0.44, 2.2, 0.44, Z_PIERRE, 0, 15, 0); bloc(E, i * (l / 2 + 0.22), 1.9, 0, 0.56, 0.10, 0.56, PIERRE, 63); teinte(E, 196, 150, 118); tour(E, i * (l / 2 + 0.22), 2.0, 0, [0.12, 0, 0.12, 0.03, 0.06, 0.06, 0.13, 0.16, 0.10, 0.27, 0.0, 0.32], 8, Z_UNI, 0, 2); teinte(E, 214, 200, 172); }
      E.m = 0; teinte(E, 255, 255, 255); rect(E, -l / 2, 0.04, 0, l, 0, 0, 0, 1.85, 0, 0, 0, 1, Z_ELEMENT, 0, 0, 1, 1, 0, 2, 20); rect(E, l / 2, 0.04, -0.03, -l, 0, 0, 0, 1.85, 0, 0, 0, -1, Z_ELEMENT, 0, 0, 1, 1, 0, 2, 20);
    } else if (t === O_HORO) {
      teinte(E, 58, 66, 74); bloc(E, 0, 0, 0, 0.30, 1.42, 0.24, LAQUE, 15); bloc(E, 0, 1.42, 0, 0.36, 0.20, 0.30, LAQUE, 63); teinte(E, 120, 150, 140); rect(E, -0.10, 1.10, 0.122, 0.20, 0, 0, 0, 0.14, 0, 0, 0, 1, Z_ECRAN, 0, 0, 1, 1, 1, 1, 0); teinte(E, 150, 153, 155); bloc(E, 0, 0.80, 0.115, 0.16, 0.10, 0.02, ACIER, 31); teinte(E, 40, 80, 150); bloc(E, 0, 1.62, 0, 0.26, 0.26, 0.03, LAQUE, 63);
    } else if (t === O_BOITE) {
      teinte(E, 212, 160, 30); baton(E, 0, 0, 0, 0, 0.72, 0, 0.05, LAQUE, 7); bloc(E, 0, 0.70, 0, 0.44, 0.62, 0.32, LAQUE, 63); teinte(E, 30, 30, 34); bloc(E, 0, 1.12, 0.155, 0.28, 0.035, 0.012, LAQUE, 31); teinte(E, 236, 232, 220); bloc(E, 0, 0.84, 0.155, 0.22, 0.16, 0.01, LAQUE, 31);
    } else if (t === O_TABLE) {
      tableEtParasol(E, v);
    } else if (t === O_JARDIN) {
      teinte(E, 190, 120, 84); E.m = PIERRE; bloc(E, 0, 0, 0, 1.0, 0.46, 0.46, PIERRE, 15); bloc(E, 0, 0.42, 0, 1.08, 0.07, 0.54, PIERRE, 63); buissonnet(E, 0, 0.40, 0, 0.92, 0.42, 0.40, v);
    } else if (t === O_FONTAINE) {
      teinte(E, 214, 204, 184); E.m = PIERRE; tour(E, 0, 0, 0, [1.75, 0, 1.75, 0.12, 1.55, 0.16, 1.50, 0.62, 1.62, 0.68, 1.62, 0.76, 1.34, 0.76, 1.32, 0.40], 20, Z_UNI, 0, 0); tour(E, 0, 0.3, 0, [0.30, 0, 0.22, 0.25, 0.18, 0.9, 0.26, 1.0, 0.70, 1.16, 0.74, 1.22, 0.60, 1.22, 0.16, 1.10, 0.12, 1.5, 0.05, 1.66, 0.0, 1.70], 14, Z_UNI, 0, 0);
      teinte(E, 90, 120, 120); E.m = 9; tour(E, 0, 0.60, 0, [1.36, 0, 0.0, 0.001], 20, Z_UNI, 0, 1); tour(E, 0, 1.49, 0, [0.62, 0, 0.0, 0.001], 14, Z_UNI, 0, 1);
    } else if (t === O_ARMOIRE) {
      teinte(E, 176, 180, 172); bloc(E, 0, 0.08, 0, v & 1 ? 1.15 : 0.75, 1.15, 0.36, PLASTIQUE, 31); teinte(E, 150, 148, 142); bloc(E, 0, 0, 0, v & 1 ? 1.2 : 0.8, 0.09, 0.40, PIERRE, 31); teinte(E, 120, 122, 118); bloc(E, 0, 0.14, 0.183, 0.012, 1.0, 0.004, PLASTIQUE, 1); bloc(E, 0.12, 0.62, 0.19, 0.03, 0.12, 0.02, ACIER, 31);
    } else if (t === O_SCOOTER) {
      scooter(E, v);
    } else if (t === O_ILOT) {                                  // îlot de giratoire : bordure, pavés inclinés, gazon bombé, massif
      l = Math.max(0.8, v * 0.1); teinte(E, 206, 200, 188); E.m = PIERRE; tour(E, 0, -0.1, 0, [l, 0, l, 0.22, l - 0.03, 0.25, l - 0.20, 0.25], 28, Z_UNI, 0, 0); teinte(E, 200, 190, 170); tour(E, 0, 0.13, 0, [l - 0.2, 0, l * 0.80, 0.10], 28, Z_PIERRE, 1, 0);
      teinte(E, 128, 128, 128); tour(E, 0, 0.23, 0, [l * 0.80, 0, l * 0.55, 0.22 + l * 0.03, l * 0.28, 0.32 + l * 0.05, 0, 0.36 + l * 0.05], 24, Z_HERBE, 0, 0);
      if (l > 3) for (i = 0; i < 9; i++) { a = i * 0.698; buissonnet(E, Math.cos(a) * l * 0.44, 0.40, Math.sin(a) * l * 0.44, 0.9, 0.45, 0.9, i); }
    } else if (t === O_BOUEE) {
      teinte(E, v & 1 ? 220 : 40, v & 1 ? 150 : 130, v & 1 ? 30 : 70); E.m = PLASTIQUE; tour(E, 0, -0.35, 0, [0.0, 0, 0.36, 0.08, 0.46, 0.32, 0.36, 0.62, 0.10, 0.76, 0.07, 0.95, 0.0, 0.97], 12, Z_UNI, 0, 0);
    } else if (t === O_TRANSAT) {
      c = [[36, 84, 130], [220, 214, 200], [186, 66, 52]][v % 3]; teinte(E, 224, 222, 214); for (i = -1; i < 2; i += 2) { bloc(E, i * 0.31, 0.26, 0.25, 0.045, 0.05, 1.35, PLASTIQUE, 63); bloc(E, i * 0.31, 0, 0.8, 0.045, 0.26, 0.045, PLASTIQUE, 15); bloc(E, i * 0.31, 0, -0.3, 0.045, 0.26, 0.045, PLASTIQUE, 15); }
      teinte(E, c[0], c[1], c[2]); E.m = MAT; bloc(E, 0, 0.31, 0.28, 0.58, 0.06, 1.28, MAT, 31); rect(E, -0.29, 0.35, -0.36, 0.58, 0, 0, 0, 0.52, -0.48, 0, 0.68, 0.73, Z_UNI, 0, 0, 1, 1, 0.3, 0.8, 0); rect(E, 0.29, 0.33, -0.40, -0.58, 0, 0, 0, 0.52, -0.48, 0, -0.68, -0.73, Z_UNI, 0, 0, 1, 1, 0.3, 0.8, 0);
    } else if (t === O_BITTE) {
      teinte(E, 40, 42, 44); E.m = FONTE; tour(E, 0, 0, 0, [0.24, 0, 0.24, 0.05, 0.15, 0.10, 0.13, 0.32, 0.20, 0.40, 0.19, 0.48, 0.0, 0.52], 12, Z_UNI, 0, 0);
    } else if (t === MISSIONS.cone) {
      teinte(E, 30, 30, 32); bloc(E, 0, 0, 0, 0.40, 0.035, 0.40, GOMME, 31); teinte(E, 232, 78, 22); E.m = PLASTIQUE; tour(E, 0, 0.03, 0, [0.155, 0, 0.135, 0.03, 0.108, 0.20], 14, Z_UNI, 0, 0); tour(E, 0, 0.03, 0, [0.078, 0.38, 0.055, 0.50], 14, Z_UNI, 0, 0); tour(E, 0, 0.03, 0, [0.040, 0.60, 0.024, 0.69, 0.018, 0.70, 0.016, 0.60], 14, Z_UNI, 0, 0);
      teinte(E, 244, 244, 240); E.m = RETRO; tour(E, 0, 0.03, 0, [0.108, 0.20, 0.078, 0.38], 14, Z_UNI, 0, 0); tour(E, 0, 0.03, 0, [0.055, 0.50, 0.040, 0.60], 14, Z_UNI, 0, 0);
    } else if (t === MISSIONS.ligne || t === MISSIONS.marque) {  // peinture au sol : la voie (large) en travers, l’épaisseur (long) dans le sens de la marche
      l = o.large || 3; h = o.long || 0.4; teinte(E, 244, 244, 240); E.m = RETRO; if (h < 0.7 && t === MISSIONS.ligne) { rect(E, -l / 2, 0.02, h / 2, l, 0, 0, 0, 0, -h, 0, 1, 0, Z_UNI, 0, 0, l, h, 0, 0, 0); }
      else { a = 0.12; rect(E, -l / 2, 0.02, h / 2, l, 0, 0, 0, 0, -a, 0, 1, 0, Z_UNI, 0, 0, l, a, 0, 0, 0); rect(E, -l / 2, 0.02, -h / 2 + a, l, 0, 0, 0, 0, -a, 0, 1, 0, Z_UNI, 0, 0, l, a, 0, 0, 0); rect(E, -l / 2, 0.02, h / 2, a, 0, 0, 0, 0, -h, 0, 1, 0, Z_UNI, 0, 0, a, h, 0, 0, 0); rect(E, l / 2 - a, 0.02, h / 2, a, 0, 0, 0, 0, -h, 0, 1, 0, Z_UNI, 0, 0, a, h, 0, 0, 0); }
    } else if (t === MISSIONS.place) {
      l = o.large || 2.2; h = o.long || 5.4; a = 0.10; c = o.etat ? [70, 190, 110] : [60, 150, 230]; teinte(E, c[0], c[1], c[2]); E.m = RETRO;
      if (o.forme !== 'libre') { rect(E, -l / 2, 0.021, h / 2, a, 0, 0, 0, 0, -h, 0, 1, 0, Z_UNI, 0, 0, a, h, 0, 0, 0); rect(E, l / 2 - a, 0.021, h / 2, a, 0, 0, 0, 0, -h, 0, 1, 0, Z_UNI, 0, 0, a, h, 0, 0, 0); rect(E, -l / 2, 0.021, h / 2, l, 0, 0, 0, 0, -a, 0, 1, 0, Z_UNI, 0, 0, l, a, 0, 0, 0); rect(E, -l / 2, 0.021, -h / 2 + a, l, 0, 0, 0, 0, -a, 0, 1, 0, Z_UNI, 0, 0, l, a, 0, 0, 0); }
      E.m = 10; rect(E, -l / 2 + a, 0.019, h / 2 - a, l - 2 * a, 0, 0, 0, 0, -h + 2 * a, 0, 1, 0, Z_UNI, 0, 0, l, h, 0, 0, 0); E.m = 0;
    } else if (t === MISSIONS.porte && o.large && o.large < 2) { // livraison : une enseigne de bois entre deux poteaux, deux pots fleuris ; verte une fois servie
      l = 1.06; h = 2.35; c = o.etat ? [70, 122, 84] : [232, 218, 186];
      for (i = -1; i < 2; i += 2) { teinte(E, 122, 84, 52); bloc(E, i * l, 0, 0, 0.085, h + 0.10, 0.085, BOIS, 31); teinte(E, 186, 106, 70); E.m = PIERRE; tour(E, i * (l + 0.02), 0, 0.02, [0.17, 0, 0.23, 0.30, 0.25, 0.30, 0.25, 0.36, 0.20, 0.36], 10, Z_UNI, 0, 0); buissonnet(E, i * (l + 0.02), 0.32, 0.02, 0.58, 0.40, 0.58, i + 2); }
      teinte(E, 122, 84, 52); bloc(E, 0, h - 0.50, 0, l * 2 - 0.05, 0.05, 0.07, BOIS, 63); bloc(E, 0, h + 0.01, 0, l * 2 - 0.05, 0.05, 0.07, BOIS, 63);
      teinte(E, c[0], c[1], c[2]); bloc(E, 0, h - 0.45, 0, l * 2 - 0.07, 0.46, 0.04, BOIS, 63); teinte(E, 176, 74, 44); bloc(E, 0, h - 0.43, 0, l * 2 - 0.13, 0.018, 0.046, MAT, 3); bloc(E, 0, h - 0.028, 0, l * 2 - 0.13, 0.018, 0.046, MAT, 3);
      if (o.nom) { E.m = 0; if (o.etat) teinte(E, 250, 246, 232); else teinte(E, 74, 44, 30); rect(E, -0.98, h - 0.39, 0.027, 1.96, 0, 0, 0, 0.342, 0, 0, 0, 1, Z_ENSEIGNE, 0, 0, 1, 1, 3, 3, 32 + o.nom - 1); rect(E, 0.98, h - 0.39, -0.027, -1.96, 0, 0, 0, 0.342, 0, 0, 0, -1, Z_ENSEIGNE, 0, 0, 1, 1, 3, 3, 32 + o.nom - 1); }
    } else if (t === MISSIONS.porte) {                          // portique de livraison ou d’arrivée : deux mâts, une toile à nom
      l = (o.large || 4.5) / 2 + 0.25; h = o.haut && o.haut > 2 ? o.haut : 3.4; c = o.etat ? [58, 150, 92] : [214, 92, 40];
      for (i = -1; i < 2; i += 2) { teinte(E, 62, 66, 70); bloc(E, i * l, 0, 0, 0.62, 0.10, 0.62, FONTE, 31); teinte(E, 236, 234, 226); baton(E, i * l, 0.1, 0, i * l, h + 0.05, 0, 0.045, LAQUE, 9, 1); teinte(E, c[0], c[1], c[2]); E.m = MAT; rect(E, i * l - (i > 0 ? 0.62 : 0), 0.45, 0.02, 0.62, 0, 0, 0, h - 1.15, 0, 0, 0, 1, Z_STORE, 0, 0, 0.62, h - 1.15, 0.5, h, 3); rect(E, i * l + (i > 0 ? 0 : 0.62), 0.45, -0.02, -0.62, 0, 0, 0, h - 1.15, 0, 0, 0, -1, Z_STORE, 0, 0, 0.62, h - 1.15, 0.5, h, 3); }
      teinte(E, c[0], c[1], c[2]); bloc(E, 0, h - 0.62, 0, l * 2 + 0.1, 0.62, 0.05, MAT, 63);
      if (o.nom) { E.m = 0; teinte(E, 255, 255, 255); rect(E, -1.55, h - 0.58, 0.032, 3.1, 0, 0, 0, 0.54, 0, 0, 0, 1, Z_ENSEIGNE, 0, 0, 1, 1, 3, 3, 32 + o.nom - 1); rect(E, 1.55, h - 0.58, -0.032, -3.1, 0, 0, 0, 0.54, 0, 0, 0, -1, Z_ENSEIGNE, 0, 0, 1, 1, 3, 3, 32 + o.nom - 1); }
    } else if (t === MISSIONS.gravier) {
      l = o.large || 5; h = o.long || 30; teinte(E, 200, 188, 164); E.m = 0; k = Math.max(2, Math.round(h / 3)); for (i = 0; i < k; i++) { rect(E, -l / 2, 0.05 + 0.03 * (i & 1), h / 2 - i * h / k, l, 0, 0, 0, 0.03 * (i & 1 ? -1 : 1), -h / k, 0, 1, 0, Z_BALLAST, 0, i * h / k, l, (i + 1) * h / k, 0, 0, 1); }
      teinte(E, 214, 74, 40); for (i = -1; i < 2; i += 2) for (k = 0; k <= 6; k++) bloc(E, i * (l / 2 + 0.2), 0, h / 2 - k * h / 6, 0.12, 0.7, 0.12, RETRO, 31);
    } else if (t === MISSIONS.rocher) {
      rocher(E, (o.long || 1) / 2, (o.haut || 0.8), (o.large || 1) / 2, v || 1);
    } else if (t === MISSIONS.pneus) {
      for (i = 0; i < 3; i++) for (k = 0; k < 3; k++) { teinte(E, (i + k) % 3 === 0 ? 208 : 26, (i + k) % 3 === 0 ? 206 : 26, (i + k) % 3 === 0 ? 198 : 28); E.m = GOMME; tour(E, (i - 1) * 0.62, k * 0.19, 0, [0.18, 0.02, 0.26, 0, 0.31, 0.04, 0.31, 0.15, 0.26, 0.19, 0.18, 0.17, 0.17, 0.04], 11, Z_UNI, 0, k * 0.19); }
    } else if (t === MISSIONS.barriere) {                        // barrière de chantier à bandes
      l = o.large || 2; teinte(E, 214, 84, 32); for (i = -1; i < 2; i += 2) { bloc(E, i * (l / 2 - 0.15), 0, 0, 0.06, 1.0, 0.05, ACIER, 31); teinte(E, 60, 62, 64); bloc(E, i * (l / 2 - 0.15), 0, 0, 0.12, 0.08, 0.7, GOMME, 31); teinte(E, 214, 84, 32); }
      k = Math.max(4, Math.round(l / 0.25)); for (i = 0; i < k; i++) for (c = 0; c < 2; c++) { if ((i + c) & 1) teinte(E, 240, 240, 236); else teinte(E, 208, 40, 30); bloc(E, -l / 2 + (i + 0.5) * l / k, 0.45 + c * 0.36, 0, l / k, 0.2, 0.045, RETRO, 19 | (i === 0 ? 4 : 0) | (i === k - 1 ? 8 : 0) | 32); }
    } else if (t === MISSIONS.paille) {
      l = o.long && o.long > 0.6 ? o.long : 1.2; h = o.haut && o.haut > 0.3 ? o.haut : 0.62; teinte(E, 214, 178, 96); E.m = 0; pave(E, 0, 0, 0, 1, 0, l, h, o.large && o.large > 0.4 ? o.large : 0.62, Z_PAILLE, 0, 31, 0);
    } else if (t === MISSIONS.quai) {                            // quai de livraison : dalle, nez à bandes, butoirs, porte sectionnelle
      l = o.large || 3.6; teinte(E, 176, 172, 162); bloc(E, 0, -0.2, -1.6, l + 1.2, 1.25, 2.4, PIERRE, 31); for (i = 0; i < 12; i++) { if (i & 1) teinte(E, 34, 34, 34); else teinte(E, 226, 178, 30); bloc(E, -l / 2 - 0.6 + (i + 0.5) * (l + 1.2) / 12, 0.83, -0.395, (l + 1.2) / 12, 0.2, 0.012, RETRO, 1); } teinte(E, 26, 26, 28); for (i = -1; i < 2; i += 2) bloc(E, i * l * 0.35, 0.35, -0.33, 0.18, 0.5, 0.14, GOMME, 31);
    } else if (t === MISSIONS.garee || t === O_AUTO) { bacheAuto(E, v, o); }
  }
  function plaque(E, x, y, l, h, v) {                            // tôle peinte devant, grise au dos, à bord tombé
    teinte(E, 255, 255, 255); E.m = 5; rect(E, x - l / 2, y - h / 2, 0.008, l, 0, 0, 0, h, 0, 0, 0, 1, Z_PANNEAU, 0, 0, 1, 1, y - h / 2, y + h / 2, v);
    teinte(E, 138, 141, 143); E.m = ACIER; rect(E, x + l / 2, y - h / 2, 0.0, -l, 0, 0, 0, h, 0, 0, 0, -1, Z_PANNEAU, 1, 0, 0, 1, y - h / 2, y + h / 2, v + 32);
    bloc(E, x, y - 0.03, -0.012, Math.min(l * 0.6, 0.5), 0.05, 0.02, ACIER, 63);
  }
  function vitre(E, x, y, z, dx, dz, h) { var l = Math.sqrt(dx * dx + dz * dz), nx = -dz / l, nz = dx / l; rect(E, x, y, z, dx, 0, dz, 0, h, 0, nx, 0, nz, Z_VERRE, 0, 0, l, h, 0.3, 2, 1); rect(E, x + dx, y, z + dz, -dx, 0, -dz, 0, h, 0, -nx, 0, -nz, Z_VERRE, 0, 0, l, h, 0.3, 2, 1); }
  function lanterne(E, x, y, z) {
    var i, a, b = 0.10, t = 0.17, h = 0.36, c, d, k;
    y -= 0.02; teinte(E, 255, 255, 255); E.m = 0;
    for (i = 0; i < 4; i++) { a = i * Math.PI / 2; c = Math.cos(a); d = Math.sin(a); k = som(E, x + c * b - d * b, y - h, z + d * b + c * b, c * 0.97, -0.2, d * 0.97, Z_LAMPE, 0, 0, 3.6, 1); som(E, x + c * b + d * b, y - h, z + d * b - c * b, c * 0.97, -0.2, d * 0.97, Z_LAMPE, 1, 0, 3.6, 1); som(E, x + c * t + d * t, y, z + d * t - c * t, c * 0.97, -0.2, d * 0.97, Z_LAMPE, 1, 1, 4, 1); som(E, x + c * t - d * t, y, z + d * t + c * t, c * 0.97, -0.2, d * 0.97, Z_LAMPE, 0, 1, 4, 1); tri(E, k, k + 2, k + 1); tri(E, k, k + 3, k + 2); }
    teinte(E, 34, 44, 40); E.m = FONTE; tour(E, x, y, z, [0.27, 0, 0.27, 0.025, 0.12, 0.14, 0.07, 0.16, 0.05, 0.22, 0.0, 0.26], 8, Z_UNI, 0, 4); bloc(E, x, y - h - 0.03, z, b * 2 + 0.04, 0.03, b * 2 + 0.04, FONTE, 63);
  }
  function boitier(E, x, y, z, l, h, etat, r) {                  // feu tricolore : caisson noir, trois lentilles sous visière
    var i, yy; teinte(E, 22, 24, 25); bloc(E, x, y, z, l, h, l * 0.62, LAQUE, 63);
    for (i = 0; i < 3; i++) { yy = y + h * (0.82 - i * 0.32); teinte(E, i === 0 ? 255 : i === 1 ? 255 : 40, i === 0 ? 30 : i === 1 ? 150 : 255, i === 0 ? 20 : i === 1 ? 20 : 120); E.m = etat === i ? 1 : 0; rect(E, x - r, yy - r, z + l * 0.31 + 0.004, 2 * r, 0, 0, 0, 2 * r, 0, 0, 0, 1, Z_FEU, -1, -1, 1, 1, yy, yy, i); teinte(E, 18, 19, 20); E.m = LAQUE; rect(E, x - r * 1.05, yy + r * 1.02, z + l * 0.31, 2.1 * r, 0, 0, 0, -r * 0.25, r * 1.7, 0, 1, 0.1, Z_UNI, 0, 0, 1, 1, yy, yy, 0); rect(E, x - r * 1.05, yy + r * 1.0, z + l * 0.31, 2.1 * r, 0, 0, 0, -r * 0.25, r * 1.7, 0, -1, -0.1, Z_UNI, 0, 0, 1, 1, yy, yy, 0); }
  }
  function tableEtParasol(E, v) {
    var i, a, c = [[196, 60, 46], [232, 222, 196], [44, 104, 92], [40, 78, 128], [214, 156, 62]][v % 5], x, z, k, q;
    teinte(E, 190, 192, 190); baton(E, 0, 0, 0, 0, 0.72, 0, 0.03, ACIER, 6); E.m = ACIER; tour(E, 0, 0, 0, [0.24, 0, 0.22, 0.02, 0.03, 0.05], 10, Z_UNI, 0, 0); teinte(E, 224, 220, 208); E.m = LAQUE; tour(E, 0, 0.70, 0, [0.0, 0, 0.36, 0, 0.37, 0.015, 0.36, 0.03, 0.0, 0.031], 14, Z_UNI, 0, 0.7);
    for (i = 0; i < 3; i++) {                                    // chaises : assise tressée, dossier, quatre pieds
      a = i * 2.094 + v; x = Math.sin(a) * 0.72; z = Math.cos(a) * 0.72; k = E.n; teinte(E, 150, 108, 66); bloc(E, 0, 0.44, 0, 0.42, 0.035, 0.42, BOIS, 63); bloc(E, 0, 0.56, 0.20, 0.42, 0.32, 0.03, BOIS, 63); teinte(E, 52, 54, 56); for (q = 0; q < 4; q++) baton(E, (q & 1 ? 0.18 : -0.18), 0, (q & 2 ? 0.19 : -0.18), (q & 1 ? 0.18 : -0.18), q & 2 ? 0.86 : 0.44, (q & 2 ? 0.20 : -0.18), 0.012, ACIER, 4); tourner(E, k, x, 0, z, a);
    }
    if (v % 3 !== 2) { teinte(E, 170, 140, 100); baton(E, 0.62, 0, -0.45, 0.62, 2.45, -0.45, 0.024, BOIS, 6); teinte(E, 120, 118, 112); bloc(E, 0.62, 0, -0.45, 0.44, 0.07, 0.44, PIERRE, 31); teinte(E, c[0], c[1], c[2]); E.m = 0; k = E.n; for (i = 0; i <= 8; i++) { a = i / 8 * 6.2832; som(E, 0.62 + Math.cos(a) * 1.35, 2.05, -0.45 + Math.sin(a) * 1.35, Math.cos(a) * 0.35, 0.93, Math.sin(a) * 0.35, Z_STORE, i * 1.06, 1.4, 2, 4); som(E, 0.62, 2.50, -0.45, Math.cos(a) * 0.35, 0.93, Math.sin(a) * 0.35, Z_STORE, i * 1.06, 0, 2.4, 4); if (i) { q = k + i * 2; tri(E, q - 2, q - 1, q); tri(E, q - 2, q, q - 1); } } }
  }
  /* tourne et pose ce qui a été écrit depuis le sommet d : cap en radians autour de y, face +z → (sin a, cos a) */
  function tourner(E, d, x, y, z, a) { var c = Math.cos(a), s = Math.sin(a), i, o, px, pz; for (i = d; i < E.n; i++) { o = i * 4; px = E.P[o]; pz = E.P[o + 2]; E.P[o] = x + px * c + pz * s; E.P[o + 1] += y; E.P[o + 2] = z - px * s + pz * c; px = E.N[o]; pz = E.N[o + 2]; E.N[o] = Math.round(px * c + pz * s); E.N[o + 2] = Math.round(-px * s + pz * c); } }
  function buissonnet(E, x, y, z, l, h, p, v) {                  // petit massif : boule basse à surface végétale, un rien fleurie
    var i, j, a, k = E.n, r, yy, c, s; teinte(E, 128, 128, 128); E.m = v % 4;
    for (j = 0; j < 4; j++) { r = [1, 0.96, 0.66, 0][j]; yy = [0, 0.55, 0.88, 1][j]; for (i = 0; i <= 8; i++) { a = i / 8 * 6.2832; c = Math.cos(a); s = Math.sin(a); som(E, x + c * r * l / 2, y + yy * h, z + s * r * p / 2, c * (1 - yy * 0.7), 0.25 + yy * 0.75, s * (1 - yy * 0.7), Z_HERBE, a * l / 2, yy * h, y + yy * h, 1); if (j && i) { a = k + j * 9 + i; tri(E, a - 10, a - 1, a); tri(E, a - 10, a, a - 9); } } }
  }
  function scooter(E, v) {
    var c = [[190, 44, 38], [230, 226, 214], [40, 90, 130], [36, 38, 42], [120, 160, 140]][v % 5];
    teinte(E, 24, 24, 26); baton(E, -0.05, 0.23, 0.62, 0.05, 0.23, 0.62, 0.23, GOMME, 12, 3); baton(E, -0.055, 0.23, -0.60, 0.055, 0.23, -0.60, 0.23, GOMME, 12, 3); teinte(E, 170, 172, 174); baton(E, -0.057, 0.23, 0.62, 0.057, 0.23, 0.62, 0.11, ACIER, 10, 3);
    teinte(E, c[0], c[1], c[2]); bloc(E, 0, 0.22, 0.02, 0.32, 0.07, 0.62, LAQUE, 63); E.m = LAQUE;
    tube(E, 0, 0.28, 0.36, 0.17, 0, 0.86, 0.30, 0.13, 8, Z_UNI, 0, 1, 0.3); tube(E, 0, 0.42, -0.86, 0.10, 0, 0.50, -0.20, 0.19, 9, Z_UNI, 0, 3, 0.4); tube(E, 0, 0.40, 0.72, 0.09, 0, 0.55, 0.42, 0.12, 8, Z_UNI, 0, 3, 0.4);
    teinte(E, 34, 32, 32); bloc(E, 0, 0.66, -0.46, 0.27, 0.10, 0.72, GOMME, 63); teinte(E, 40, 42, 44); baton(E, 0, 0.8, 0.31, 0, 1.02, 0.22, 0.03, ACIER, 6); baton(E, -0.33, 1.02, 0.18, 0.33, 1.02, 0.18, 0.018, GOMME, 6, 3); teinte(E, 230, 232, 228); baton(E, 0, 0.93, 0.32, 0, 0.93, 0.38, 0.07, LAQUE, 10, 1); teinte(E, 190, 30, 24); bloc(E, 0, 0.60, -0.87, 0.14, 0.05, 0.03, RETRO, 63);
    teinte(E, 60, 62, 64); baton(E, -0.12, 0.02, -0.12, -0.05, 0.25, -0.05, 0.012, ACIER, 4);
  }
  function rocher(E, a, h, b, graine) {                          // bloc de calcaire : boule entamée par des plans au hasard, comme une pierre éclatée ; ses éclats autour
    var g = tirage(graine * 17 + 3), i; E.m = 0;
    function pierre(ox, oz, a2, h2, b2, n, m, nc) {
      var PL = [], V = [], T = [], i2, j2, k, t, p, r, x, y, z, d, q, gris = 0.90 + 0.12 * g();
      for (k = 0; k < nc; k++) { t = (k + 0.7 * g()) / nc * 6.2832 * 3; y = k < 2 ? 0.80 + 0.2 * g() : -0.35 + 1.15 * g(); r = Math.sqrt(Math.max(0, 1 - y * y)); PL.push([r * Math.cos(t), y, r * Math.sin(t), 0.66 + 0.24 * g(), 0.84 + 0.26 * g()]); }
      for (j2 = 0; j2 <= m; j2++) for (i2 = 0; i2 < n; i2++) {
        t = (i2 + (j2 & 1) * 0.5) / n * 6.2832; p = j2 / m * Math.PI; x = Math.sin(p) * Math.cos(t); y = -Math.cos(p); z = Math.sin(p) * Math.sin(t); r = 1; q = 1;
        for (k = 0; k < nc; k++) { d = x * PL[k][0] + y * PL[k][1] + z * PL[k][2]; if (d > 0.05 && PL[k][3] / d < r) { r = PL[k][3] / d; q = PL[k][4]; } }
        if (j2 && j2 < m) r *= 0.975 + 0.05 * g();
        V.push([ox + x * r * a2 * 1.12, Math.max(-0.12, h2 * (0.40 + 0.68 * y * r)), oz + z * r * b2 * 1.12]); T.push(q);
      }
      function face(A, B, C) {
        var P1 = V[A], P2 = V[B], P3 = V[C], ux = P2[0] - P1[0], uy = P2[1] - P1[1], uz = P2[2] - P1[2], vx = P3[0] - P1[0], vy = P3[1] - P1[1], vz = P3[2] - P1[2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz), e, c, k2, Q; if (l < 1e-6) return; nx /= l; ny /= l; nz /= l;
        c = (T[A] + T[B] + T[C]) / 3 * gris;                    // cassure fraîche plus claire, vieille face plus grise ; le pied reste sale
        for (e = 0; e < 3; e++) { Q = e === 0 ? P1 : e === 1 ? P2 : P3; l = c * (0.52 + 0.48 * Math.min(1, Math.max(0, Q[1] / (h2 * 0.55)))); teinte(E, Math.min(255, 186 * l), Math.min(255, 178 * l), Math.min(255, 163 * l)); k2 = Math.abs(ny) > 0.62 ? som(E, Q[0], Q[1], Q[2], nx, ny, nz, Z_PIERRE, Q[0], Q[2], Q[1], 3) : Math.abs(nx) > Math.abs(nz) ? som(E, Q[0], Q[1], Q[2], nx, ny, nz, Z_PIERRE, Q[2], Q[1], Q[1], 3) : som(E, Q[0], Q[1], Q[2], nx, ny, nz, Z_PIERRE, Q[0], Q[1], Q[1], 3); }
        tri(E, k2 - 2, k2 - 1, k2);
      }
      for (j2 = 0; j2 < m; j2++) for (i2 = 0; i2 < n; i2++) { q = (i2 + 1) % n; k = j2 * n; if (j2 & 1) { face(k + i2, k + n + i2, k + n + q); face(k + i2, k + n + q, k + q); } else { face(k + i2, k + n + i2, k + q); face(k + q, k + n + i2, k + n + q); } }
    }
    pierre(0, 0, a, h, b, 14, 7, 11);
    for (i = 0; i < 5; i++) { var t = i * 1.257 + g(), u = 0.07 + 0.09 * g(); pierre(Math.cos(t) * a * (1.08 + 0.22 * g()), Math.sin(t) * b * (1.08 + 0.22 * g()), u * 1.3, u * 1.4, u, 5, 3, 4); }
  }
  /* voiture sous housse : sert quand le module des voitures n’est pas branché */
  function bacheAuto(E, v, o) {
    var i, j, k = E.n, P = [[-2.0, 0.35, 0.78], [-1.85, 0.72, 0.82], [-1.2, 0.95, 0.80], [-0.55, 1.38, 0.66], [0.55, 1.44, 0.64], [1.35, 1.05, 0.78], [1.85, 0.92, 0.80], [2.0, 0.40, 0.76]], f = (o.long || 3.9) / 4.0, c = [[176, 178, 176], [120, 130, 140], [196, 190, 176]][(v || 0) % 3], n = P.length, x, y, w; teinte(E, c[0], c[1], c[2]); E.m = MAT;
    for (i = 0; i < n; i++) { x = P[i][0] * f; y = P[i][1]; w = P[i][2]; som(E, w, 0.12, x, 0.95, 0.1, 0, Z_UNI, 0, x, 0, 0); som(E, w * 0.97, y * 0.72, x, 0.9, 0.35, 0, Z_UNI, 0.5, x, 0.5, 0); som(E, w * 0.72, y, x, 0.25, 0.95, 0, Z_UNI, 1, x, 1, 0); som(E, -w * 0.72, y, x, -0.25, 0.95, 0, Z_UNI, 2, x, 1, 0); som(E, -w * 0.97, y * 0.72, x, -0.9, 0.35, 0, Z_UNI, 2.5, x, 0.5, 0); som(E, -w, 0.12, x, -0.95, 0.1, 0, Z_UNI, 3, x, 0, 0); if (i) for (j = 0; j < 5; j++) { w = k + (i - 1) * 6 + j; tri(E, w, w + 7, w + 6); tri(E, w, w + 1, w + 7); } }
    rect(E, -P[0][2], 0.12, -2 * f, 2 * P[0][2], 0, 0, 0, 0.3, 0, 0, 0, -1, Z_UNI, 0, 0, 1, 1, 0, 0.4, 0); rect(E, -P[7][2], 0.12, 2 * f, 2 * P[7][2], 0, 0, 0, 0.3, 0, 0, 0, 1, Z_UNI, 0, 0, 1, 1, 0, 0.4, 0);
  }
  /*
   * Pose dans le monde ce qui a été écrit depuis le sommet d. cap (rad, 0 nord) : direction du devant ; puis bascule de b radians vers (bx, bz), autour du pied.
   */
  function poserObjet(E, d, x, y, z, cap, b, bx, bz) {
    var c = Math.cos(cap), s = Math.sin(cap), i, o, px, py, pz, q, cb = Math.cos(b || 0), sb = Math.sin(b || 0), h;
    for (i = d; i < E.n; i++) {
      o = i * 4;
      for (q = 0; q < 2; q++) {
        if (q) { px = E.N[o]; py = E.N[o + 1]; pz = E.N[o + 2]; } else { px = E.P[o]; py = E.P[o + 1]; pz = E.P[o + 2]; }
        h = -c * px + s * pz; pz = -s * px - c * pz; px = h;
        if (b) { h = px * bx + pz * bz; var h2 = h * cb + py * sb; py = py * cb - h * sb; px += bx * (h2 - h); pz += bz * (h2 - h); }
        if (q) { E.N[o] = Math.round(px); E.N[o + 1] = Math.round(py); E.N[o + 2] = Math.round(pz); } else { E.P[o] = x + px; E.P[o + 1] = y + py; E.P[o + 2] = z + pz; }
      }
      if (E.nL) E.D[o] = eclat(E, E.P[o], E.P[o + 1], E.P[o + 2], E.N[o] / 127, E.N[o + 1] / 127, E.N[o + 2] / 127);
    }
  }

  /* ================================================================== 7. la voie ferrée du littoral, de Riquier à Monaco (BD TOPO, IGN) */
  /* en écarts : x, z (décimètres depuis le coin de la zone), altitude du rail (centimètres, recalée sur le sol à 2 m), nature du tronçon qui y arrive (−1 souterrain, 0 au sol, 1 pont) */
  var RAIL = [
    1265,62882,2335,1,72,15,7,1,144,21,7,0,144,20,7,0,144,23,8,0,143,22,9,0,144,23,10,0,143,22,10,0,144,23,8,0,158,25,7,0,157,25,5,0,158,25,3,0,157,24,2,0,158,25,1,0,157,25,1,1,158,25,0,1,157,25,-1,1,158,25,-2,1,157,24,-5,1,158,25,-7,1,157,
    25,-11,1,131,28,-12,0,175,43,-15,0,174,42,-17,0,138,47,-20,0,139,46,-21,0,196,79,-22,0,72,33,-21,1,136,67,-19,0,166,88,-15,0,126,81,-13,0,125,80,-13,0,126,81,-16,0,164,132,-21,0,99,87,-28,0,99,86,-33,0,136,135,-34,0,111,118,-28,0,112,
    118,-18,1,111,118,-7,1,100,103,4,1,100,103,8,0,101,103,10,0,100,103,6,0,119,123,1,0,119,123,-4,0,120,123,-8,0,119,123,-9,0,119,123,-9,0,119,123,-9,0,99,103,-7,1,99,102,-5,1,103,108,-5,1,104,107,-5,0,103,108,-5,0,103,107,-6,0,119,123,-7,
    0,119,122,-8,0,120,123,-9,0,119,122,-9,0,119,123,-8,0,123,101,-9,0,122,100,-8,0,122,101,-9,0,123,102,-8,0,114,80,-8,1,115,80,-7,1,152,83,-6,0,127,68,-7,0,128,69,-7,0,130,59,-9,0,130,59,-12,0,119,49,-14,0,118,49,-17,0,207,71,-16,0,99,40,
    -13,1,192,65,-10,0,148,29,-6,0,147,27,-3,0,147,27,-1,0,147,26,1,0,148,27,1,0,156,8,0,0,154,7,1,0,154,5,0,0,36,-2,970,-1,812,-127,-120,-1,2766,-619,-240,-1,5800,-1346,-660,-1,5447,-1272,-840,-1,159,-42,77,-1,160,-42,76,-1,159,-41,77,-1,
    160,-40,77,-1,160,-40,76,-1,160,-41,116,0,153,-34,1,0,153,-35,1,0,154,-35,1,0,128,-19,1,0,128,-17,0,0,157,-7,1,0,157,-6,0,0,196,6,0,0,195,7,0,0,126,19,0,0,207,29,416,-1,245,51,-50,-1,206,52,-50,-1,231,85,-100,-1,137,60,-190,-1,136,60,
    -19,0,209,91,1,0,131,69,2,0,130,69,3,0,130,68,4,0,158,88,5,0,157,89,5,0,126,97,6,0,126,97,6,0,125,97,7,0,142,122,6,0,142,121,7,0,122,116,7,0,123,116,7,0,123,115,6,0,122,116,6,0,122,116,5,0,121,117,6,0,120,118,4,0,120,120,5,0,93,120,4,0,
    93,120,5,0,93,121,4,0,99,156,4,0,63,112,4,0,64,112,3,0,75,146,4,0,75,146,4,0,75,146,5,0,75,145,7,0,76,146,8,0,61,104,11,0,105,169,12,0,106,168,12,0,90,119,11,0,90,119,8,0,125,119,6,0,125,118,3,0,125,117,2,0,141,108,0,0,141,108,0,0,142,
    108,0,0,136,76,0,0,136,76,0,0,124,53,0,0,123,52,1,0,124,53,2,0,135,42,3,0,135,41,4,0,135,42,4,0,174,28,6,0,173,27,6,0,174,28,6,0,122,5,6,0,123,6,6,0,127,-1,5,0,127,-1,6,0,231,-24,5,0,134,-23,4,0,135,-23,5,0,135,-25,4,0,131,-29,4,0,147,
    -60,4,0,147,-59,4,0,121,-57,4,0,121,-55,5,0,200,-103,5,0,168,-94,6,0,167,-94,5,0,128,-95,5,0,127,-95,6,0,110,-104,5,0,110,-103,5,0,83,-96,5,0,83,-95,6,0,110,-146,6,0,110,-147,7,0,70,-118,6,0,69,-117,7,0,70,-118,7,0,27,-58,7,0,51,-105,8,
    1,68,-141,7,1,67,-140,9,0,68,-141,8,0,67,-141,8,0,64,-136,8,0,65,-136,7,0,64,-136,6,0,64,-136,5,0,64,-136,4,0,64,-136,3,0,65,-136,3,0,36,-72,3,1,8,-13,5,0,59,-120,6,0,58,-121,9,0,58,-120,11,0,29,-81,13,1,77,-181,14,0,78,-182,15,0,54,
    -146,14,0,54,-146,12,0,53,-147,11,0,53,-146,8,0,54,-182,7,0,55,-182,6,0,40,-138,5,1,55,-187,4,0,45,-155,4,0,44,-155,3,0,44,-155,2,0,45,-155,1,0,44,-154,1,0,45,-155,0,0,44,-155,0,0,45,-155,-2,0,44,-154,-3,0,44,-155,-5,0,45,-155,-5,0,43,
    -155,-6,0,44,-155,-6,0,43,-155,-6,0,30,-110,-6,1,45,-159,-6,1,45,-159,-7,1,46,-158,-8,0,45,-158,-9,0,45,-159,-11,0,55,-162,-10,0,55,-162,-9,0,55,-162,-7,0,58,-145,-5,0,58,-145,-3,0,75,-165,-2,0,75,-164,0,0,30,-55,0,1,100,-211,0,0,87,
    -145,1,0,87,-144,1,0,104,-156,0,0,104,-156,1,0,106,-129,0,0,106,-128,0,0,106,-128,-1,0,107,-128,-2,0,42,-55,-2,1,106,-100,-2,1,107,-98,-2,0,107,-99,-2,0,107,-99,-1,0,54,-49,-1,1,8,-8,0,0,123,-106,0,0,124,-106,0,0,123,-105,0,0,124,-106,
    0,0,124,-106,1,0,123,-106,0,0,123,-106,0,0,123,-107,0,0,123,-106,0,0,123,-107,0,0,123,-106,0,0,122,-107,-1,0,123,-107,0,0,128,-95,-1,0,129,-96,-1,0,128,-96,-1,0,129,-96,-2,0,121,-69,-2,0,121,-68,-2,0,122,-68,-2,0,137,-65,-3,0,137,-65,
    -4,0,83,-36,-4,1,145,-48,-5,1,145,-47,-6,0,146,-47,-6,0,145,-45,-7,0,159,-44,-7,0,158,-44,-7,0,158,-44,-6,0,157,-42,-5,0,156,-42,-5,0,156,-45,-4,0,156,-45,-4,0,156,-47,-4,0,155,-47,-3,0,155,-48,-3,0,155,-48,-2,0,156,-47,-2,0,172,-35,-2,
    0,173,-34,-1,0,158,-21,0,0,158,-20,0,0,158,-20,0,0,159,-19,2,0,158,-19,2,0,158,-17,4,0,177,-30,4,0,176,-31,5,0,177,-31,5,0,164,-45,5,0,163,-44,5,0,164,-45,3,0,123,-46,2,0,123,-47,1,0,189,-109,1,-1,883,-558,100,-1,461,-326,100,-1,405,
    -342,100,-1,720,-799,100,-1,458,-581,100,-1,76,-172,-389,0,57,-81,0,0,66,-141,-1,0,65,-141,0,0,65,-141,-1,0,65,-142,-1,0,64,-141,-1,0,65,-141,-1,0,65,-142,-1,0,65,-141,0,0,66,-142,-1,0,68,-115,0,0,68,-113,-1,0,38,-63,-2,1,53,-82,-2,1,
    77,-111,-3,1,77,-111,-4,0,77,-111,-4,0,93,-116,-5,0,93,-116,-3,0,93,-117,-4,0,115,-125,-2,0,115,-126,-3,0,116,-111,-2,0,115,-111,-3,0,116,-111,-2,0,114,-112,-3,0,115,-112,-3,0,115,-111,-2,0,115,-112,-2,0,116,-110,-2,0,115,-100,-1,0,116,
    -100,-1,0,116,-98,0,0,116,-105,-1,0,115,-105,0,0,114,-106,-1,0,114,-106,0,0,114,-107,0,0,113,-107,0,0,113,-108,0,0,116,-114,0,0,117,-115,-1,0,116,-115,0,0,116,-115,0,0,115,-116,0,0,115,-116,-1,0,115,-116,-1,0,115,-115,-2,0,116,-116,-2,
    0,97,-86,-2,0,97,-87,-2,0,185,-144,-2,0,165,-120,-2,0,142,-91,-2,0,142,-92,0,0,147,-81,-1,0,147,-81,0,0,147,-82,0,0,147,-81,1,0,134,-66,1,0,134,-66,0,0,135,-64,1,0,139,-58,-1,0,140,-57,-2,0,139,-57,-3,0,130,-37,-4,0,143,-29,-4,0,143,
    -31,-3,0,142,-31,-3,0,139,-19,-1,0,139,-20,1,0,125,-9,5,0,125,-11,8,0,158,-1,13,0,158,-3,17,0,164,2,18,0,164,1,17,0,165,2,14,0,164,1,10,0,164,2,6,0,164,4,4,0,165,4,1,0,164,4,1,0,164,6,-1,0,165,6,-3,0,54,-1,-5,0,190,7,-8,0,190,9,-13,0,
    141,12,-17,0,142,14,-20,0,140,12,-22,0,166,34,-20,0,169,31,-16,0,167,30,-13,0,213,62,-9,0,146,56,-5,0,147,57,-4,0,145,56,-2,0,137,76,-1,0,138,76,-1,0,108,72,0,0,109,70,0,0,135,105,0,0,136,105,0,0,128,113,1,0,127,115,1,0,126,116,1,0,114,
    110,2,0,115,110,2,0,118,110,2,0,112,89,2,0,112,87,2,0,114,88,1,0,144,94,0,0,145,93,1,0,132,65,0,0,131,64,1,0,132,64,0,0,184,69,0,0,183,70,0,0,164,47,0,0,164,48,0,0,144,30,0,0,144,30,0,0,144,31,0,0,144,32,0,0,161,41,0,0,161,41,0,0,141,
    37,-123,-1,167,43,10,-1,732,112,30,-1,583,14,10,-1,950,-38,10,-1,928,-59,30,-1,889,-135,10,-1,337,-80,10,-1,376,-127,10,-1,234,-114,10,-1,137,-84,10,-1,137,-85,45,0,117,-86,0,0,118,-87,-1,0,117,-87,0,0,127,-103,-1,0,127,-103,-1,0,128,
    -102,-2,0,128,-103,-1,0,128,-101,-1,0,128,-102,-1,0,120,-100,-1,0,120,-100,0,0,119,-101,0,0,107,-106,0,0,107,-105,1,0,106,-106,0,0,107,-105,1,0,106,-106,0,0,107,-105,0,0,106,-106,1,0,110,-115,66,-1,111,-116,25,-1,110,-115,25,-1,110,
    -115,25,-1,126,-114,-55,-1,126,-114,-40,0,115,-93,0,0,115,-92,-1,0,115,-93,-1,0,138,-93,-2,0,137,-94,-2,0,151,-79,-2,0,15,-5,-1,1,113,-51,0,1,166,-90,-1,0,182,-73,1225,-1,2367,-976,0,-1,862,-204,0,-1,388,-67,0,-1,423,-4,0,-1,646,45,0,
    -1,532,81,0,-1,456,150,0,-1,307,157,0,-1,171,95,-350,-1,171,94,-393,0,152,107,2,0,154,106,3,0,96,79,7,0,107,101,13,0,106,102,19,0,104,104,26,0,103,117,30,0,102,118,30,0,103,116,28,0,103,116,21,0,109,130,14,0,110,131,6,0,88,106,-261,-1,
    88,106,25,-1,111,130,30,-1,395,372,90,-1,592,451,90,-1,129,77,-40,0,171,78,0,0,170,78,1,0,131,53,1,1,217,78,1,0,142,39,2,0,142,40,2,0,214,52,2,0,218,35,3,0,160,17,1,0,161,17,1,0,155,6,1,0,155,6,0,0,141,-9,0,0,141,-9,0,0,237,-32,0,0,192,
    -39,0,0,191,-40,0,0,136,-40,-60,-1,136,-40,-5,-1,513,-196,-50,-1,1207,-622,-120,-1,9,-4,-2,0,138,-63,0,0,136,-64,1,0,136,-65,0,0,136,-66,1,0,142,-53,2,0,142,-50,2,0,141,-38,3,0,140,-36,3,0,139,-27,2,0,138,-26,2,0,139,-26,1,0,138,-27,1,0
  ];
  function voieFerree(X0, Z0) {
    var n = RAIL.length / 4, X = new Float64Array(n), Z = new Float64Array(n), Y = new Float64Array(n), S = new Float64Array(n), F = new Int8Array(n), i, j, k, a = 0, b = 0, c = 0, t;
    for (i = 0; i < n; i++) { a += RAIL[i * 4]; b += RAIL[i * 4 + 1]; c += RAIL[i * 4 + 2]; X[i] = X0 + a / 10; Z[i] = Z0 + b / 10; Y[i] = c / 100; F[i] = RAIL[i * 4 + 3]; if (i) S[i] = S[i - 1] + Math.sqrt((X[i] - X[i - 1]) * (X[i] - X[i - 1]) + (Z[i] - Z[i - 1]) * (Z[i] - Z[i - 1])); }
    /* sous terre, l’altitude relevée est celle du sol : on relie les deux têtes ; ailleurs on adoucit, un train ne monte pas à plus de 2 % */
    for (i = 1; i < n; i++) if (F[i] < 0) { j = i; while (j < n - 1 && F[j + 1] < 0) j++; for (k = i; k < j; k++) { t = (S[k] - S[i - 1]) / (S[j] - S[i - 1]); Y[k] = Y[i - 1] + (Y[j] - Y[i - 1]) * t; } i = j; }
    for (k = 0; k < 6; k++) for (i = 1; i < n - 1; i++) { t = (S[i] - S[i - 1]) / Math.max(0.1, S[i + 1] - S[i - 1]); Y[i] += (Y[i - 1] + (Y[i + 1] - Y[i - 1]) * t - Y[i]) * 0.4; }
    var v = { n: n, X: X, Y: Y, Z: Z, S: S, F: F, long: S[n - 1] };
    v.lire = function (s, o) {
      var g = 0, d = n - 1, m; s = borne(s, 0, v.long); while (d - g > 1) { m = (g + d) >> 1; if (S[m] <= s) g = m; else d = m; }
      var u = (s - S[g]) / Math.max(1e-6, S[g + 1] - S[g]), l = Math.max(1e-6, S[g + 1] - S[g]); o.x = X[g] + (X[g + 1] - X[g]) * u; o.y = Y[g] + (Y[g + 1] - Y[g]) * u; o.z = Z[g] + (Z[g + 1] - Z[g]) * u; o.tx = (X[g + 1] - X[g]) / l; o.tz = (Z[g + 1] - Z[g]) / l; o.p = (Y[g + 1] - Y[g]) / l; o.f = F[g + 1]; return o;
    };
    return v;
  }
  /* un bout de voie de s0 à s1 : ballast, quatre rails, poteaux et fils ; sol(x, z) pour les flancs */
  function batirVoie(E, V, s0, s1, sol) {
    var o = {}, i, n = Math.max(1, Math.round((s1 - s0) / 9)), P = [], q, k, x, y, z, a, b, nx, nz, e, p, l;
    for (i = 0; i <= n; i++) { V.lire(s0 + (s1 - s0) * i / n, o); P.push({ x: o.x, y: o.y, z: o.z, nx: -o.tz, nz: o.tx, tx: o.tx, tz: o.tz, s: s0 + (s1 - s0) * i / n, f: o.f }); }
    function bande(e0, y0, e1, y1, ux, uy, zone, k2, u0, u1, prof0, prof1) {       // ruban entre deux lignes parallèles à la voie ; (ux, uy) normale dans la section
      var j, d = E.n, A, ya, yb;
      for (j = 0; j <= n; j++) {
        A = P[j]; ya = A.y + y0; yb = A.y + y1; if (prof0) ya = Math.min(ya, sol(A.x + A.nx * e0, A.z + A.nz * e0) - 0.3); if (prof1) yb = Math.min(yb, sol(A.x + A.nx * e1, A.z + A.nz * e1) - 0.3);
        som(E, A.x + A.nx * e0, ya, A.z + A.nz * e0, A.nx * ux, uy, A.nz * ux, zone, u0, A.s - s0, 1, k2); som(E, A.x + A.nx * e1, yb, A.z + A.nz * e1, A.nx * ux, uy, A.nz * ux, zone, u1, A.s - s0, 1, k2);
        if (j) { q = d + j * 2; tri(E, q - 2, q - 1, q + 1); tri(E, q - 2, q + 1, q); }
      }
    }
    var pont = P[n >> 1].f === 1; E.m = 0; teinte(E, 150, 138, 124);      // tablier mince entre ses deux poutres : la rue passe dessous avec trois mètres cinquante
    bande(-4.1, -0.18, 4.1, -0.18, 0, 1, Z_BALLAST, 0, -4.1, 4.1);
    if (pont) { teinte(E, 176, 170, 158); for (k = -1; k < 2; k += 2) { bande(k * 4.4, -0.88, k * 4.4, 0.75, k, 0, Z_UNI, 0, 0, 2.2); bande(k * 4.1, -0.3, k * 4.1, 0.75, -k, 0, Z_UNI, 0, 0, 1); bande(k * 4.1, 0.75, k * 4.4, 0.75, 0, 1, Z_UNI, 0, 0, 0.3); } bande(-4.4, -0.88, 4.4, -0.88, 0, -1, Z_SOUS, 0, -4.4, 4.4); }
    else { bande(-4.1, -0.18, -6.2, -1.5, -0.55, 0.83, Z_BALLAST, 0, 0, 2.6, false, true); bande(4.1, -0.18, 6.2, -1.5, 0.55, 0.83, Z_BALLAST, 0, 0, 2.6, false, true); }
    for (k = -1; k < 2; k += 2) for (i = -1; i < 2; i += 2) { e = k * 1.95 + i * 0.7175; teinte(E, 168, 166, 162); E.m = ACIER; bande(e - 0.035, 0, e + 0.035, 0, 0, 1, Z_UNI, 0, 0, 0.07); teinte(E, 96, 66, 48); E.m = MAT; bande(e - 0.035, -0.17, e - 0.035, 0, -1, 0, Z_UNI, 0, 0, 0.15); bande(e + 0.035, -0.17, e + 0.035, 0, 1, 0, Z_UNI, 0, 0, 0.15); }
    /* caténaires : un poteau de chaque côté tous les 45 m */
    a = Math.ceil(s0 / 45) * 45; teinte(E, 128, 134, 134);
    if (a < s1) { V.lire(a, o); nx = -o.tz; nz = o.tx; for (k = -1; k < 2; k += 2) { x = o.x + nx * k * 4.75; z = o.z + nz * k * 4.75; E.m = ACIER; pave(E, x, o.y - 1.2, z, o.tx, o.tz, 0.22, 8.6, 0.20, Z_UNI, 0, 31, 0); tube(E, x, o.y + 6.6, z, 0.035, x - nx * k * 2.9, o.y + 6.4, z - nz * k * 2.9, 0.03, 5, Z_UNI, 0, 0, 6); tube(E, x, o.y + 5.6, z, 0.03, x - nx * k * 2.6, o.y + 6.35, z - nz * k * 2.6, 0.025, 5, Z_UNI, 0, 0, 6); } }
    teinte(E, 52, 48, 46); E.m = 0;
    for (k = -1; k < 2; k += 2) for (i = 0; i < n; i++) for (q = 0; q < 2; q++) {      // fil de contact et porteur, en chaînette entre les poteaux
      var A = P[i], B2 = P[i + 1], h0 = q ? 6.35 - 1.0 * fleche(A.s) : 5.35, h1 = q ? 6.35 - 1.0 * fleche(B2.s) : 5.35; fil(E, A.x + A.nx * k * 1.95, A.y + h0, A.z + A.nz * k * 1.95, B2.x + B2.nx * k * 1.95, B2.y + h1, B2.z + B2.nz * k * 1.95, 0.007);
    }
    function fleche(s) { var t = (s % 45) / 45; return 0.75 * 4 * t * (1 - t); }
  }
  function fil(E, x0, y0, z0, x1, y1, z1, r) {                    // ruban que le nuanceur élargit à un pixel
    var i = E.n, dx = x1 - x0, dz = z1 - z0, l = Math.sqrt(dx * dx + dz * dz) || 1, k = Math.round(r * 10000);
    som(E, x0, y0, z0, 0, 1, 0, Z_FIL, 0, -1, 5, k); som(E, x1, y1, z1, 0, 1, 0, Z_FIL, l, -1, 5, k); som(E, x1, y1, z1, 0, 1, 0, Z_FIL, l, 1, 5, k); som(E, x0, y0, z0, 0, 1, 0, Z_FIL, 0, 1, 5, k);
    tri(E, i, i + 1, i + 2); tri(E, i, i + 2, i + 3); tri(E, i, i + 2, i + 1); tri(E, i, i + 3, i + 2);
  }
  /* une voiture de train, de l’abscisse s (milieu) ; sens ±1 ; tete : −1 arrière, 0 milieu, 1 avant */
  var CAISSE = [[1.05, -0.75], [1.38, -0.55], [1.42, 0.35], [1.42, 1.75], [1.36, 2.25], [1.05, 2.72], [0.55, 2.92], [0, 2.95]];
  function batirTrain(E, V, s, sens, voie, tete, sol) {
    var o = {}, L = 12.6, i, j, k, q, g, d, m = CAISSE.length, st, tx, tz, nx, nz, x, y, z, r, a, b;
    V.lire(s - 8.5, o); x = o.x; y = o.y; z = o.z; V.lire(s + 8.5, o); tx = o.x - x; tz = o.z - z; g = Math.sqrt(tx * tx + tz * tz) || 1; var py = (o.y - y) / g; tx /= g; tz /= g; x = (x + o.x) / 2; y = (y + o.y) / 2 + 1.35; z = (z + o.z) / 2; nx = -tz; nz = tx; x += nx * voie; z += nz * voie;
    var T = tete > 0 ? [-L, -11.9, 9.4, 11.6, 12.6] : tete < 0 ? [-12.6, -11.6, -9.4, 11.9, L] : [-L, -11.9, 11.9, L], K = tete > 0 ? [1, 1, 1, 0.86, 0.50] : tete < 0 ? [0.50, 0.86, 1, 1, 1] : [0.96, 1, 1, 0.96];
    for (st = -1; st < 2; st += 2) for (i = 0; i < T.length - 1; i++) for (j = 0; j < m - 1; j++) {
      k = E.n; a = CAISSE[j]; b = CAISSE[j + 1]; var nu = b[1] - a[1], nv = a[0] - b[0], nl = Math.sqrt(nu * nu + nv * nv) || 1; nu /= nl; nv /= nl; var nez = i === 0 && tete < 0 || i === T.length - 2 && tete > 0 ? 0.6 : 0, vers2 = i === 0 ? -1 : 1;
      for (q = 0; q < 4; q++) {
        var t = T[q === 0 || q === 3 ? i : i + 1], c = K[q === 0 || q === 3 ? i : i + 1], p = q < 2 ? a : b, w = p[0] * (c < 0.9 ? 0.55 + 0.45 * c : 1), h = p[1] > 1.0 ? 1.0 + (p[1] - 1.0) * c : p[1];
        som(E, x + tx * t + nx * st * w, y + py * t + h, z + tz * t + nz * st * w, nx * st * nu + tx * nez * vers2, nv, nz * st * nu + tz * nez * vers2, Z_ECRAN, t, p[1], h, tete * 2 * (st > 0 ? 1 : 1) + 5);
      }
      tri(E, k, k + 1, k + 2); tri(E, k, k + 2, k + 3);
    }
    /* bouts, bogies, dessous */
    for (q = -1; q < 2; q += 2) { a = q < 0 ? T[0] : T[T.length - 1]; b = q < 0 ? K[0] : K[K.length - 1]; if (b > 0.9) { E.m = GOMME; teinte(E, 34, 34, 36); rect(E, x + tx * a - nx * 1.2, y - 0.6, z + tz * a - nz * 1.2, nx * 2.4, 0, nz * 2.4, 0, 3.2, 0, tx * q, 0, tz * q, Z_UNI, 0, 0, 1, 1, 1, 4, 0); } else { E.m = 0; teinte(E, 255, 255, 255); rect(E, x + tx * a - nx * 1.12, y - 0.6 + py * a, z + tz * a - nz * 1.12, nx * 2.24, 0, nz * 2.24, 0, 2.35, 0, tx * q, 0.2, tz * q, Z_ECRAN, -1.12, -0.6, 1.12, 1.6, 1, 3, tete * 2 + 6); } }
    teinte(E, 40, 40, 42); E.m = MAT; for (q = -1; q < 2; q += 2) pave(E, x + tx * 8.6 * q, y - 1.33 + py * 8.6 * q, z + tz * 8.6 * q, tx, tz, 2.9, 0.75, 2.3, Z_UNI, 0, 15, 0); pave(E, x, y - 1.05, z, tx, tz, 12, 0.5, 2.5, Z_UNI, 0, 47, 0);
    return [x, y, z];
  }

  /* chaque triangle regarde du côté de ses normales */
  function redresser(E, i0) {
    var i, a, b, c, P = E.P, N = E.N, ux, uy, uz, vx, vy, vz, I = E.I, t;
    for (i = i0 || 0; i < E.ni; i += 3) {
      a = I[i] * 4; b = I[i + 1] * 4; c = I[i + 2] * 4; if (N[a + 3] === Z_FIL) continue;
      ux = P[b] - P[a]; uy = P[b + 1] - P[a + 1]; uz = P[b + 2] - P[a + 2]; vx = P[c] - P[a]; vy = P[c + 1] - P[a + 1]; vz = P[c + 2] - P[a + 2];
      if ((uy * vz - uz * vy) * (N[a] + N[b] + N[c]) + (uz * vx - ux * vz) * (N[a + 1] + N[b + 1] + N[c + 1]) + (ux * vy - uy * vx) * (N[a + 2] + N[b + 2] + N[c + 2]) < 0) { t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
    }
  }

  /* ================================================================== 8. nuanceurs */
  var NE = 25;                                                   // éléments de façade et images seules
  /*
   * Jamais de « flat » dans les dessins de la réserve (murs, arbres) : voir RESERVE_V dans js/sim/voiture-paysage.js. Les entiers voyagent donc en valeurs
   * ordinaires, arrondies à l’arrivée. Sur un long mur qui passe au ras de l’œil, l’interpolation peut se tromper de trois millièmes : aucun ne dépasse 255,
   * et les trois grands (travées et étages ; case ; rez-de-chaussée, volets et style) partent en huit morceaux.
   */
  var ENVOI = [
    'varying vec4 vFl;', 'varying vec4 vGl;', 'varying vec4 vGm;',
    'void envoie( const in vec4 g ) {',
    '  vGl = vec4( mod( g.x, 64.0 ), mod( g.y, 128.0 ), mod( g.z, 64.0 ), g.w );',
    '  vGm = vec4( floor( g.x / 64.0 ), mod( floor( g.y / 128.0 ), 64.0 ), mod( floor( g.z / 64.0 ), 64.0 ), floor( g.y / 8192.0 ) ); vFl.w = floor( g.z / 4096.0 );',
    '}'
  ].join('\n');
  var RECU = [
    'varying vec4 vFl;', 'varying vec4 vGl;', 'varying vec4 vGm;', 'vec4 vF, vG2;',
    'void recoit() {',
    '  vec3 g = floor( vGl.xyz + 0.5 ); vec4 h = floor( vGm + 0.5 ); vF = floor( vFl + 0.5 );',
    '  vG2 = vec4( g.x + 64.0 * h.x, g.y + 128.0 * h.y + 8192.0 * h.w, g.z + 64.0 * h.z + 4096.0 * vF.w, vGl.w );',
    '}'
  ].join('\n');
  var BATI_V = [
    'attribute vec4 aP, aV, aN, aC, aD;', 'uniform vec4 uOrigine;', 'uniform float uCamY;', 'uniform float uPixel;', 'uniform highp sampler2D uMurs;', 'uniform vec4 uBouge;',
    'varying vec3 vRel;', 'varying vec3 vNor;', 'varying vec4 vUV;', 'varying vec4 vC;', 'varying vec2 vJ;', 'varying vec4 vG1;', 'varying vec4 vL1;', 'varying vec4 vL2;', ENVOI,
    'vec4 lampe( const in vec4 l ) { return vec4( l.x - uOrigine.x - uOrigine.z, l.y - uCamY, l.z - uOrigine.y - uOrigine.w, l.w ); }',
    'void main() {',
    '  vRel = vec3( aP.x - uOrigine.x - uOrigine.z, aP.y - uCamY, aP.z - uOrigine.y - uOrigine.w ); vNor = aN.xyz; vUV = vec4( aP.w, aV.xy / 256.0, aD.x * 2.0 ); vC = aC; vJ = vec2( aD.y, aD.w );',
    '  float z = floor( aN.w * 127.0 + 0.5 ); vFl = vec4( z, aV.z, aV.w, 0.0 ); vG1 = vGl = vGm = vL1 = vL2 = vec4( 0.0 );',
    '  if ( z < 2.5 && aV.z >= 0.0 ) { int i = int( aV.z ); ivec2 q = ivec2( ( i & 255 ) * 4, i >> 8 ); vG1 = texelFetch( uMurs, q, 0 ); envoie( texelFetch( uMurs, q + ivec2( 1, 0 ), 0 ) ); vL1 = lampe( texelFetch( uMurs, q + ivec2( 2, 0 ), 0 ) ); vL2 = lampe( texelFetch( uMurs, q + ivec2( 3, 0 ), 0 ) ); }',
    /* un fil : jamais plus mince qu’un pixel ; vUV.w dit alors combien il en couvre */
    '  if ( z == 25.0 ) { float r = aV.z * 0.0001, l = max( r, length( vRel ) * uPixel * 0.6 ); vRel.y += vUV.y * l; vUV.w = r / l; }',
    '  vec4 worldPosition = vec4( vRel + cameraPosition, 1.0 ); vec3 transformedNormal = mat3( viewMatrix ) * aN.xyz;',
    '  #include <shadowmap_vertex>',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '}'
  ].join('\n');

  /*
   * Altitude du relief lointain tel qu’il est dessiné d’ici : mêmes mailles, mêmes triangles, même passage d’une finesse à la suivante que SOL_V dans js/sim/monde.js.
   * Il reste sous le sol fin, de dix-sept mètres en moyenne au bord des routes : là où le sol fin n’est plus dessiné, maisons, arbres et lampes y descendent, au lieu de flotter.
   */
  var RELIEF = [
    '#ifdef RELIEF', 'uniform highp sampler2D uHaut;', 'uniform vec4 mZone;', 'uniform vec4 uGrille;',
    'float noeud( const in ivec2 p ) { return texelFetch( uHaut, clamp( p, ivec2( 0 ), ivec2( uGrille.xy ) ), 0 ).r; }',
    'float maille( const in vec2 c, const in int s ) {',
    '  vec2 g = ( c - mZone.xy ) / ( uGrille.z * float( s ) ), f = fract( g ); ivec2 i = ivec2( floor( g ) ) * s; bool so = f.y >= f.x; float h0 = noeud( i ), h1 = noeud( i + ( so ? ivec2( 0, s ) : ivec2( s, 0 ) ) ), h2 = noeud( i + s );',
    '  return so ? h0 + ( h1 - h0 ) * f.y + ( h2 - h1 ) * f.x : h0 + ( h1 - h0 ) * f.x + ( h2 - h1 ) * f.y;',
    '}',
    'float relief( const in vec2 c, const in float d ) {',
    '  int s = 1; float k = 0.0; for ( int n = 0; n < 3; n ++ ) { k = clamp( ( d / ( uGrille.w * float( s ) ) - 0.72 ) / 0.26, 0.0, 1.0 ); if ( k < 1.0 ) break; s *= 2; k = 0.0; }',
    '  float h = maille( c, s ); if ( k > 0.0 ) h = mix( h, maille( c, s * 2 ), k ); return max( h, 0.0 );',
    '}', '#endif'
  ].join('\n');
  /* bâtiments lointains : une boîte par exemplaire, dont on ne dessine que les deux murs vus et le toit */
  var LOIN_V = [
    'attribute vec4 aCoin;', 'attribute float aNum;', 'uniform vec4 uOrigine;', 'uniform float uCamY;', 'uniform highp sampler2D uBoites;', RELIEF,
    'varying vec3 vRel;', 'varying vec3 vNor;', 'varying vec4 vUV;', 'varying vec4 vC;', 'varying vec2 vJ;', 'varying vec4 vG1;', 'varying vec4 vL1;', 'varying vec4 vL2;', ENVOI,
    'vec3 deballer( const in float c ) { return vec3( floor( c / 65536.0 ), mod( floor( c / 256.0 ), 256.0 ), mod( c, 256.0 ) ) / 255.0; }',
    'void main() {',
    '  int n = int( aNum + 0.5 ); bool bas = n > 16383; n &= 16383; ivec2 q = ivec2( ( n & 255 ) * 3, n >> 8 ); vec4 A = texelFetch( uBoites, q, 0 ), B = texelFetch( uBoites, q + ivec2( 1, 0 ), 0 ), C = texelFetch( uBoites, q + ivec2( 2, 0 ), 0 );',
    '  vec3 o = vec3( A.x - uOrigine.x - uOrigine.z, A.y - uCamY, A.z - uOrigine.y - uOrigine.w ); float H = A.w, a = B.x, b = B.y, co = B.z, si = B.w, st = floor( C.z / 1024.0 ), tt = floor( mod( C.z, 1024.0 ) / 256.0 ), gr = mod( C.z, 256.0 );',
    /* le phare garde sa cime : c’est sa tour qui s’allonge */
    '#ifdef RELIEF', '  if ( bas ) { float e = max( o.y + uCamY + 0.12 * ( a + b ) - relief( o.xz + cameraPosition.xz, length( o ) ), 0.0 ); o.y -= e; if ( tt > 2.5 ) H += e; }', '#endif',
    '  vec3 T = vec3( co, 0.0, si ), N = vec3( - si, 0.0, co ); float genre = aCoin.x, L = 0.0; vL1 = vL2 = vec4( 0.0 ); vJ = vec2( 1.0 ); vG1 = vGl = vGm = vFl = vec4( 0.0 );',
    '  if ( genre < 1.5 ) {',
    '    vec3 n0 = genre < 0.5 ? N : T; n0 *= dot( n0, o ) < 0.0 ? 1.0 : - 1.0; float d = genre < 0.5 ? b : a, h = genre < 0.5 ? a : b; vec3 t = vec3( n0.z, 0.0, - n0.x ); L = 2.0 * h;',
    '    vRel = o + n0 * d + t * ( h * aCoin.y ) + vec3( 0.0, H * aCoin.z, 0.0 ); vNor = n0; vUV = vec4( ( aCoin.y * 0.5 + 0.5 ) * L, H * aCoin.z, H * aCoin.z - 0.3, 0.0 ); vC = vec4( deballer( C.x ), gr / 255.0 );',
    '    float he = st == 1.0 ? 3.15 : 2.95, hr = 3.3, nf = 1.0 + max( 0.0, floor( ( H - 0.8 - hr ) / he + 0.4 ) ), k = clamp( ( H - 0.8 ) / ( hr + he * ( nf - 1.0 ) ), 0.8, 1.25 ), pas = st == 0.0 ? 4.0 : 3.1, nt = max( 1.0, floor( ( L - 0.6 ) / pas ) );',
    '    if ( nf < 1.5 ) k = 1.0; vG1 = vec4( 0.3, ( L - 0.6 ) / nt, 0.3, he * k ); envoie( vec4( nt + 64.0 * nf, float( n * 7 + int( genre ) * 3 ), 64.0 * floor( fract( gr * 0.37 ) * 12.0 ), hr * k ) );',
    '    vFl.xy = vec2( L < 2.0 || H < 2.4 || st == 6.0 ? 2.0 : 1.0, st );',
    '  } else {',
    '    float de = tt > 0.5 ? 0.35 : 0.0, pe = tt > 0.5 ? 0.34 : 0.0, rh = ( b + de ) * pe, ry = tt > 1.5 ? max( a - b, 0.0 ) : a + de, y = H - de * pe; float s = aCoin.y; vec3 p;',
    '    if ( genre < 2.5 ) { bool f = aCoin.w > 0.5; p = N * ( f ? 0.0 : s * ( b + de ) ) + T * ( f ? aCoin.z * ry : aCoin.z * ( a + de ) ); p.y = f ? y + rh : y; vNor = normalize( N * s * pe + vec3( 0.0, 1.0, 0.0 ) ); vUV = vec4( aCoin.z * a, f ? b * 1.06 : 0.0, 5.0, 0.0 ); }',
    '    else { bool f = aCoin.w > 0.5; p = T * ( f ? s * ry : s * ( a + de ) ) + N * ( f ? 0.0 : aCoin.z * ( b + de ) ); p.y = f ? y + rh : y; vNor = normalize( T * s * ( tt > 1.5 ? pe : 6.0 * pe ) + vec3( 0.0, 1.0, 0.0 ) ); vUV = vec4( aCoin.z * b, f ? b : 0.0, 5.0, 0.0 ); }',
    '    vRel = o + p; vC = vec4( deballer( tt > 0.5 || st < 1.5 || st == 4.0 ? C.y : 11577248.0 ), gr / 255.0 ); if ( genre > 2.5 && tt > 0.5 && tt < 1.5 ) vC = vec4( deballer( C.x ), gr / 255.0 );',
    '    vFl.xy = vec2( tt > 0.5 ? ( genre > 2.5 && tt < 1.5 ? 2.0 : 3.0 ) : 4.0, gr ); if ( tt < 0.5 ) vUV.xy = vec2( dot( p, T ), dot( p, N ) );',
    '  }',
    '  vec4 worldPosition = vec4( vRel + cameraPosition, 1.0 ); vec3 transformedNormal = mat3( viewMatrix ) * vNor;',
    '  #include <shadowmap_vertex>',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '}'
  ].join('\n');

  var BATI_F = [
    'varying vec3 vRel;', 'varying vec3 vNor;', 'varying vec4 vUV;', 'varying vec4 vC;', 'varying vec2 vJ;', 'varying vec4 vG1;', 'varying vec4 vL1;', 'varying vec4 vL2;', RECU,
    'uniform sampler2DArray uFacC;', 'uniform sampler2DArray uFacN;', 'uniform vec4 uEl[ ' + NE * 3 + ' ];', 'uniform vec3 uVolets[ 12 ];', 'uniform float uHeure;',
    '#ifndef LOIN', 'uniform highp usampler2D uCases;', 'uniform sampler2D uObjets;', 'uniform sampler2D uTextes;', 'uniform vec4 uPan[ 24 ];', '#endif',
    'vec3 lin( const in vec3 c ) { return c * ( c * ( c * 0.305306011 + 0.682171111 ) + 0.012522878 ); }',
    'vec3 warmTeinte( const in float h ) { return h < 0.12 ? vec3( 0.62, 0.78, 1.0 ) : mix( vec3( 1.0, 0.56, 0.22 ), vec3( 1.0, 0.76, 0.46 ), fract( h * 7.3 ) ); }',
    /* éclairement d’un lampadaire, en un point du mur (même loi que la route) */
    'float mat_( const in vec4 l, const in vec3 N ) { if ( l.w <= 0.0 ) return 0.0; vec3 q = l.xyz - vRel; float d2 = dot( q, q ), d = sqrt( d2 ); return l.w * max( 0.10, dot( N, q ) / d ) * 49.0 / ( d2 + 6.0 ) * ( q.y > 0.0 ? max( 0.15, q.y / d ) : 0.06 ); }',
    'float allumee( const in vec2 h ) { float t = uHeure < 12.0 ? uHeure + 24.0 : uHeure, a = 17.3 + 3.4 * h.x, b = 20.6 + 4.8 * h.y * h.y + 1.2 * h.x; float v = step( a, t ) * step( t, b ) * step( fract( h.x * 13.7 + h.y * 5.1 ), 0.60 ); return max( v, step( fract( h.x * 31.0 ), 0.025 ) ) * smoothstep( 0.05, 0.45, uNuit ); }',
    'vec4 image( const in float c, const in vec2 uv, const in vec2 dx, const in vec2 dy ) { return textureGrad( uFacC, vec3( uv, c ), dx, dy ); }',
    'void main() {',
    '  recoit();',
    '  mxDx = dFdx( vRel ); mxDy = dFdy( vRel ); float dist = length( vRel ), px = dist * uPixel; vec3 P = cameraPosition + vRel, Ng = normalize( vNor ), N = Ng, V = vRel / dist;',
    '  float zone = vF.x, u = vUV.x, v = vUV.y, w = vUV.z, jour = vJ.x, graine = floor( vC.a * 255.0 + 0.5 ); vec2 d1 = dFdx( vUV.xy ), d2 = dFdy( vUV.xy ); float fu = length( vec2( d1.x, d2.x ) ), fv = length( vec2( d1.y, d2.y ) );',
    '  float so = vSoleil( P ) * getShadowMask(); vec3 T = abs( Ng.y ) < 0.95 ? normalize( vec3( Ng.z, 0.0, - Ng.x ) ) : vec3( 1.0, 0.0, 0.0 ), B = cross( Ng, T ), te = lin( vC.rgb );',
    '  vec3 alb = te, c, r = vec3( 0.0, 0.0, 0.9 ), lam = vec3( 0.0 ), emi = vec3( 0.0 ); float rug = 0.9, f0 = 0.035, ao = vJ.y, couv = 1.0, retro = 0.0, fn = 0.0, hor = - 0.15; vec3 pres = vec3( 0.16, 0.15, 0.12 );',
    '  vec4 g1 = texture2D( mGrain, vec2( u, v * 1.3 ) / 5.7 + vC.a * 3.0 ); float ec = vUV.w;',
    '  if ( zone < 2.5 ) {',
    /* ------------------------------------------------------------ mur enduit */
    '    float cou = texture2D( mGrain, vec2( u / 2.1 + vC.a * 7.0, v / 31.0 ) ).a; vec4 g2 = texture2D( mGrain, vec2( u, v ) / 23.0 + vC.a * 5.0 ); vMatiere1( 6, vec2( u, - v ), c, r ); fn = 0.55;',
    '    vec3 gra = mix( vec3( 1.0 ), vGrain( 6, c ), 0.75 * ( 1.0 - smoothstep( 25.0, 90.0, dist ) ) ); float anc = fract( graine * 0.6180 );',
    '    alb = te * gra * ( 0.86 + 0.26 * g1.a ) * mix( 0.90, 1.06, g2.a ); alb = mix( alb, alb * vec3( 1.06, 0.98, 0.86 ), g2.g * 0.6 );',
    '    alb *= 1.0 - 0.30 * smoothstep( 0.50, 0.86, cou ) * smoothstep( 0.10, 0.55, anc ); float pied = 1.0 - smoothstep( 0.05, 0.75, w + ( g1.g - 0.5 ) * 0.5 ); alb = mix( alb, vec3( 0.20, 0.18, 0.14 ), pied * 0.42 ); ao *= mix( 0.62, 1.0, smoothstep( - 0.1, 0.9, w ) );',
    '    float nt = mod( vG2.x, 64.0 ), nf = floor( vG2.x / 64.0 ), L = nt * vG1.y + 2.0 * vG1.x, nb = mod( vG2.z, 64.0 ); int code = 0; vec2 lo = vec2( 0.0 ), id = vec2( 0.0 ); bool rez = false;',
    '#ifdef LOIN', '    float st = vF.y;', '#else', '    float st = floor( vG2.z / 4096.0 );', '#endif',
    '    float vol = floor( mod( vG2.z, 4096.0 ) / 64.0 );',
    '    if ( zone < 1.5 && nf > 0.5 ) {',
    /* étage et travée */
    '      float q = v - vG1.z, he = vG1.w, hb = nb * he, j, y, e = he; if ( q < hb ) { j = floor( q / he ); y = q - j * he; } else if ( q < hb + vG2.w ) { j = nb; y = q - hb; e = vG2.w; rez = true; } else { float s = ( q - hb - vG2.w ) / he; j = nb + 1.0 + floor( s ); y = fract( s ) * he; }',
    '      float ru = u - vG1.x, i = floor( ru / vG1.y ); lo = vec2( ru - ( i + 0.5 ) * vG1.y, y ); id = vec2( i, j );',
    /* décor d’enduit : soubassement, chaînes d’angle, bandeaux d’étage */
    '      if ( st == 1.0 && anc > 0.25 ) {',
    '        float an = min( u, L - u ), ch = vBande( an, 0.0, 0.26 + 0.20 * step( 0.5, fract( v / 0.72 ) ), fu ) * step( 0.55, fract( graine * 0.37 ) ), ba = vBande( abs( q - hb - vG2.w ), 0.0, 0.10, fv ) + 0.7 * vBande( abs( y ), 0.0, 0.05, fv ) * step( nb + 1.5, j ); vec3 cl = mix( te, vec3( 0.80, 0.76, 0.66 ), 0.72 ) * gra * ( 0.88 + 0.2 * g1.a );',
    '        alb = mix( alb, cl, clamp( max( ch, ba ), 0.0, 1.0 ) ); alb *= 1.0 - 0.30 * vBande( q - hb - vG2.w, - 0.17, - 0.10, fv + 0.02 ); if ( rez && fract( graine * 0.23 ) < 0.45 ) { float jo = max( vCreneau( q / 0.42, 0.045, fv / 0.42 ), vCreneau( u / 0.95 + 0.5 * floor( q / 0.42 ), 0.018, fu / 0.95 ) ); alb = mix( alb, cl * 0.94, 0.8 ) * ( 1.0 - 0.42 * jo ); }',
    '      }',
    '      if ( w < 0.75 && st != 2.0 && anc > 0.4 && ! rez == false ) alb = mix( alb, vec3( 0.42, 0.38, 0.31 ) * gra * ( 0.7 + 0.5 * g1.a ), 0.65 * ( 1.0 - smoothstep( 0.70, 0.70 + fv + 0.02, w ) ) );',
    '      if ( i >= 0.0 && i < nt && j >= 0.0 && j < nf ) {',
    '#ifdef LOIN',
    '        vec2 h = vH2( id * vec2( 1.0, 7.0 ) + vG2.y ); if ( v + 3.0 < vG1.z + hb + vG2.w + he * ( nf - 1.0 ) + 3.2 ) { if ( st == 2.0 ) code = fract( graine * 0.71 ) < 0.4 ? 8 : h.x < 0.6 ? 7 : 17; else if ( st == 4.0 ) code = h.x < 0.2 ? 9 : 0; else if ( rez && st == 3.0 ) code = h.x < 0.7 ? 11 : 14; else if ( st == 5.0 ) code = h.x < 0.3 ? 10 : 0; else code = h.x < 0.55 ? 1 : h.x < 0.7 ? 2 : h.x < 0.82 ? 3 : st == 0.0 ? 0 : 4; }',
    '#else',
    '        int k = int( vG2.y + j * nt + i ); code = int( texelFetch( uCases, ivec2( k & 1023, k >> 10 ), 0 ).r );',
    '#endif',
    '      }',
    '    }',
    '    if ( code > 0 ) {',
    /* élément : image, couleur des volets, tableau en profondeur, ombre portée, vitre */
    '      vec4 A = uEl[ code * 3 ], C = uEl[ code * 3 + 1 ], O = uEl[ code * 3 + 2 ]; float couche = floor( A.w ), prof = fract( A.w ) * 2.0; vec2 q = vec2( lo.x / A.x + 0.5, ( lo.y - A.z ) / A.y ), gx = d1 / A.xy, gy = d2 / A.xy, e = C.zw - C.xy; gx *= e; gy *= e;',
    '      float bo = vBande( q.x, 0.0, 1.0, fu / A.x ) * vBande( q.y, 0.0, 1.0, fv / A.y ); vec3 S = vec3( dot( uLumDir, T ), uLumDir.y, dot( uLumDir, Ng ) ); vec2 hv = vH2( id + vG2.y * 0.37 + graine );',
    '      if ( dist < 110.0 && bo < 0.999 || true ) { vec2 qs = q + ( S.z > 0.02 ? S.xy / max( S.z, 0.15 ) : vec2( 0.0 ) ) * 0.055 / A.xy; float os = 0.0; if ( all( greaterThan( qs, vec2( 0.0 ) ) ) && all( lessThan( qs, vec2( 1.0 ) ) ) ) os = image( couche, C.xy + qs * e, gx, gy ).a; float ab = textureLod( uFacC, vec3( C.xy + clamp( q, 0.0, 1.0 ) * e, couche ), 4.0 ).a * step( max( abs( q.x - 0.5 ), abs( q.y - 0.5 ) ), 0.62 );',
    '        float pr = 1.0 - smoothstep( 60.0, 160.0, dist ); so *= 1.0 - os * pr; ao *= 1.0 - 0.32 * ab * pr; }',
    '      if ( bo > 0.0 ) {',
    '        vec4 im = image( couche, C.xy + q * e, gx, gy ); vec3 nm = textureGrad( uFacN, vec3( C.xy + q * e, couche ), gx, gy ).rgb; float al = im.a * bo; vec3 co = im.rgb, Ne = Ng; float vit = smoothstep( 0.7, 0.95, nm.b ), tei = smoothstep( 0.25, 0.45, nm.b ) * ( 1.0 - smoothstep( 0.60, 0.80, nm.b ) ), re = 0.0, fond = 0.0, aoe = 1.0;',
    '        bool dans = prof > 0.0 && q.x > O.x && q.x < O.z && q.y > O.y && q.y < O.w; float sod = 1.0;',
    '        if ( dans ) {',
    '          float d = prof * ( 1.0 - smoothstep( 80.0, 150.0, dist ) ); vec3 Vl = vec3( dot( V, T ), V.y, max( - dot( V, Ng ), 0.05 ) ); vec2 sh = Vl.xy / Vl.z * d / A.xy, p = q + sh; fond = 1.0;',
    '          vec2 lim = vec2( sh.x > 0.0 ? O.z : O.x, sh.y > 0.0 ? O.w : O.y ), t = vec2( abs( sh.x ) > 1e-5 ? ( lim.x - q.x ) / sh.x : 9.0, abs( sh.y ) > 1e-5 ? ( lim.y - q.y ) / sh.y : 9.0 ); float k = min( t.x, t.y );',
    '          if ( k < 1.0 ) {',                                                             // un joue du tableau
    '            vec2 m = q + sh * k; bool lat = t.x < t.y; re = 1.0; Ne = lat ? - sign( sh.x ) * T : vec3( 0.0, - sign( sh.y ), 0.0 ); co = mix( te, vec3( 0.72, 0.68, 0.60 ), 0.45 ) * 0.92; if ( code == 11 || code == 12 || code == 15 ) co = vec3( 0.20, 0.16, 0.12 ); aoe = mix( 0.80, 0.42, k ); tei = 0.0; vit = 0.0;',
    '            float z = k * d; vec2 ms = m + S.xy / max( S.z, 0.05 ) * z / A.xy; sod = S.z > 0.0 && ms.x > O.x && ms.x < O.z && ms.y > O.y && ms.y < O.w ? 1.0 : 0.0;',
    '          } else {',
    '            im = image( couche, C.xy + p * e, gx, gy ); nm = textureGrad( uFacN, vec3( C.xy + p * e, couche ), gx, gy ).rgb; co = im.rgb; vit = smoothstep( 0.7, 0.95, nm.b ); tei = smoothstep( 0.25, 0.45, nm.b ) * ( 1.0 - smoothstep( 0.60, 0.80, nm.b ) );',
    '            vec2 ms = p + S.xy / max( S.z, 0.05 ) * d / A.xy; vec2 fl = vec2( fu, fv ) / A.xy * 1.5 + 0.006; sod = S.z > 0.0 ? vBande( ms.x, O.x, O.z, fl.x ) * vBande( ms.y, O.y, O.w, fl.y ) : 0.0; vec2 bd = min( p - O.xy, O.zw - p ) * A.xy; aoe = mix( 1.0, 0.62 + 0.38 * smoothstep( 0.0, 0.22, min( bd.x, bd.y ) ), step( 0.01, d ) );',
    '          }',
    '          al = max( al, 1.0 );',
    '        }',
    '        vec3 pe = uVolets[ int( vol ) ]; if ( code == 11 || code == 12 ) { float hb2 = fract( graine * 0.317 + floor( id.x ) * 0.0 ); pe = hb2 < 0.2 ? vec3( 0.03, 0.09, 0.07 ) : hb2 < 0.4 ? vec3( 0.20, 0.02, 0.025 ) : hb2 < 0.6 ? vec3( 0.025, 0.05, 0.12 ) : hb2 < 0.8 ? vec3( 0.55, 0.50, 0.40 ) : vec3( 0.05 ); } else if ( code == 13 ) pe = mix( pe, vec3( 0.55 ), 0.6 );',
    '        if ( re < 0.5 ) co = mix( co, co * pe * 1.35, tei );',
    '        float fv2 = code == 11 || code == 12 ? 0.8 : 1.0; vec3 Nt = Ng; Nt = normalize( Ng + ( T * ( nm.r * 2.0 - 1.0 ) + B * ( nm.g * 2.0 - 1.0 ) ) * ( 1.0 - smoothstep( 30.0, 90.0, dist ) ) * 0.9 * ( 1.0 - re ) * ( 1.0 - vit ) );',
    '        if ( re > 0.5 ) Nt = Ne;',
    '        float a1 = allumee( hv ), a2 = 0.0; if ( code == 11 || code == 12 ) { float tt = uHeure < 12.0 ? uHeure + 24.0 : uHeure; a1 = smoothstep( 0.05, 0.45, uNuit ) * ( step( tt, code == 12 ? 25.0 : 19.8 + 1.5 * hv.x ) + 0.10 ); a2 = 1.0; }',
    '        if ( dans && a1 > 0.0 && code != 13 && code != 14 && code != 16 && code != 15 ) { float lum = dot( im.rgb, vec3( 0.333 ) ); vec3 ct = a2 > 0.5 ? vec3( 1.0, 0.80, 0.52 ) : warmTeinte( hv.y ); float haut = mix( 0.65, 1.15, clamp( ( q.y - O.y ) / ( O.w - O.y ), 0.0, 1.0 ) ); if ( a2 < 0.5 && re < 0.5 ) { vec2 wi = clamp( ( q - O.xy ) / ( O.zw - O.xy ), 0.0, 1.0 ), wl = ( wi - vec2( 0.2 + 0.6 * hv.x, 0.88 ) ) * vec2( 1.5, 1.1 ); haut *= 0.42 + 0.95 * exp( - dot( wl, wl ) * 2.2 ); if ( hv.x + hv.y > 0.85 ) haut *= 1.0 - 0.22 * ( 1.0 - smoothstep( 0.02, 0.10, fu ) ) * ( 0.5 + 0.5 * sin( wi.x * 46.0 + 3.0 * sin( wi.x * 9.0 ) ) ); else haut *= 1.0 - 0.55 * ( 1.0 - smoothstep( 0.22, 0.30, wi.y + 0.12 * step( 0.5, fract( wi.x * 1.7 + hv.x ) ) ) ); } emi += ct * a1 * al * haut * ( re > 0.5 ? 0.20 : a2 > 0.5 ? 0.10 + lum * 2.6 : mix( lum > 0.35 ? 0.05 : 0.45, 0.62 + 0.4 * hv.x, vit ) ) * 0.95; vit *= 1.0 - 0.6 * a1; }',
    '        alb = mix( alb, co * mix( 1.0, 0.80 + 0.3 * g1.a, 1.0 - vit ), al ); N = normalize( mix( N, Nt, al ) ); fn *= 1.0 - al; so *= mix( 1.0, sod, fond * al ); ao = mix( ao, aoe * vJ.y, al * fond );',
    '        if ( vit > 0.02 ) { rug = mix( rug, 0.05, vit * al ); f0 = mix( f0, 0.075, vit * al ); hor = mix( hor, 0.06, vit ); pres = mix( pres, vec3( 0.20, 0.18, 0.15 ), vit ); N = normalize( N + ( T * ( hv.x - 0.5 ) + B * ( hv.y - 0.5 ) ) * 0.035 * vit ); ao = mix( ao, 1.0, vit * 0.5 ); }',
    '        if ( tei > 0.0 && re < 0.5 ) rug = mix( rug, 0.55, tei * al );',
    '      }',
    '    }',
    '    if ( vF.y >= 0.0 ) ec = 0.0;',
    '#ifndef LOIN',
    '    lam = vec3( 1.0, 0.72, 0.42 ) * ( ( mat_( vL1, N ) + mat_( vL2, N ) ) * uNuit * 5.5 );',
    '#else', '    lam = vec3( 1.0, 0.72, 0.42 ) * uNuit * ( 0.20 * exp( - w * 0.16 ) + 0.02 );', '#endif',
    '  } else if ( zone < 3.5 ) {',
    /* ------------------------------------------------------------ tuiles canal */
    '    vMatiere( 10, vec2( u, - v ), vec2( 1.0 ), c, r ); vec4 g2 = texture2D( mGrain, P.xz / 17.0 ); vec3 gr = vGrain( 10, c ); alb = te * mix( vec3( 1.0 ), gr, 1.0 ) * ( 0.72 + 0.42 * g1.a ) * 1.05; alb = mix( alb, alb * vec3( 0.62, 0.60, 0.55 ), smoothstep( 0.45, 0.85, g2.a ) * 0.55 ); alb = mix( alb, vec3( 0.30, 0.27, 0.17 ), smoothstep( 0.62, 0.85, g2.g ) * 0.35 ); fn = 1.35; ao *= mix( 0.62, 1.0, smoothstep( 0.35, 0.95, dot( gr, vec3( 0.333 ) ) ) ); ao = mix( ao, 1.0, smoothstep( 60.0, 200.0, dist ) );',
    '  } else if ( zone < 4.5 ) {',
    /* terrasse : gravier, dalles, étanchéité grise, tomettes */
    '    float g = fract( vF.y * 0.171 ); if ( g < 0.35 ) { vMatiere1( 2, vec2( u, v ), c, r ); alb = c * vec3( 0.95, 0.95, 0.93 ); fn = 1.0; } else if ( g < 0.6 ) { vMatiere1( 9, vec2( u, v ), c, r ); alb = c * 1.05; float jo = max( vCreneau( u / 0.5, 0.02, fu / 0.5 ), vCreneau( v / 0.5, 0.02, fv / 0.5 ) ); alb *= 1.0 - 0.4 * jo; fn = 0.5; } else if ( g < 0.8 ) { vMatiere1( 9, vec2( u, v ), c, r ); alb = vec3( 0.36, 0.36, 0.35 ) * vGrain( 9, c ) * ( 0.75 + 0.4 * g1.a ); alb *= 1.0 - 0.25 * vCreneau( u / 1.0, 0.03, fu ); } else { vMatiere1( 9, vec2( u, v ), c, r ); alb = vec3( 0.40, 0.21, 0.13 ) * vGrain( 9, c ) * ( 0.7 + 0.5 * vH( floor( vec2( u, v ) / 0.3 ) ) ); float jo = max( vCreneau( u / 0.3, 0.04, fu / 0.3 ), vCreneau( v / 0.3, 0.04, fv / 0.3 ) ); alb = mix( alb, vec3( 0.4, 0.37, 0.32 ), 0.5 * jo ); }',
    '    alb *= 0.80 + 0.35 * g1.a; ao *= 0.92;',
    '  } else if ( zone < 5.5 ) { vMatiere1( 6, vec2( u, v ), c, r ); alb = mix( te, vec3( 0.62, 0.59, 0.53 ), 0.35 ) * vGrain( 6, c ); ao *= 0.55; fn = 0.4;',
    '  } else if ( zone < 6.5 ) { int q = vF.y == 3.0 ? 5 : vF.y == 1.0 ? 11 : 3; vMatiere( q, vec2( u, - v ), vec2( 1.0, 0.0 ), c, r ); alb = mix( c, te * vGrain( q, c ), 0.45 ) * ( 0.85 + 0.3 * g1.a ); fn = 1.0;',
    '#ifndef LOIN',
    '  } else if ( zone < 7.5 || zone == 13.0 || zone == 8.0 ) {',
    /* ------------------------------------------------------------ images seules : volets en relief, grilles, génoises */
    '    int k = int( vF.y ); vec2 q = vec2( u, v ), gx = d1, gy = d2; if ( zone == 13.0 ) { vec2 m = k == 21 ? vec2( 2.56, 0.94 ) : vec2( 2.56, 0.99 ); if ( k == 16 ) { m = vec2( 2.56, 0.94 ); k = 21; } else if ( k == 15 ) k = 19; q = vec2( fract( u / m.x ), clamp( v / m.y, 0.0, 1.0 ) ); gx /= m; gy /= m; } if ( zone == 8.0 ) { q = vec2( fract( u / 2.56 ), v / 0.40 ); gx = d1 / vec2( 2.56, 0.40 ); gy = d2 / vec2( 2.56, 0.40 ); k = 22; }',
    '    if ( zone == 8.0 && vF.y == 1.0 ) {',                                               // tranche de l’égout : bouts de tuiles rondes, gouttière
    '      float x = fract( u / 0.21 ) - 0.5, y = v / 0.14, ro = 1.0 - smoothstep( 0.0, 0.25 + fu * 3.0, abs( length( vec2( x * 0.9, ( y - 0.15 ) * 0.62 ) ) - 0.40 ) ), l = 1.0 - smoothstep( 0.02, 0.12, fu ); alb = vec3( 0.40, 0.19, 0.11 ) * mix( 0.62, mix( 0.35, 1.1, ro ), l ) * ( 0.8 + 0.4 * g1.a ); N = normalize( Ng + T * x * 1.4 * l ); rug = 0.85;',
    '    } else {',
    '      vec4 A = uEl[ k * 3 ], C = uEl[ k * 3 + 1 ]; vec2 e = C.zw - C.xy; float co2 = floor( A.w ); vec4 im = image( co2, C.xy + q * e, gx * e, gy * e ); vec3 nm = textureGrad( uFacN, vec3( C.xy + q * e, co2 ), gx * e, gy * e ).rgb; float tei = smoothstep( 0.25, 0.45, nm.b ) * ( 1.0 - smoothstep( 0.60, 0.80, nm.b ) );',
    '      alb = im.rgb * mix( vec3( 1.0 ), te * 1.35, tei ) * ( 0.85 + 0.25 * g1.a ); couv = im.a; if ( zone == 8.0 ) { alb = mix( lin( vC.rgb ) * 0.95, im.rgb, im.a ); couv = 1.0; ao *= 0.68; } else if ( zone == 13.0 && k == 19 ) { alb = vec3( 0.030, 0.034, 0.036 ); rug = 0.45; f0 = 0.05; couv = clamp( im.a * ( 1.0 + 0.6 * smoothstep( 0.004, 0.03, px ) ), 0.0, 1.0 ); } else if ( zone < 7.5 && k < 19 ) couv = 1.0;',
    '      N = normalize( Ng + ( T * ( nm.r * 2.0 - 1.0 ) + B * ( nm.g * 2.0 - 1.0 ) ) * ( 1.0 - smoothstep( 25.0, 70.0, dist ) ) * 0.9 ); if ( zone < 7.5 ) rug = 0.55;',
    '    }',
    '  } else if ( zone < 9.5 ) {',
    /* ------------------------------------------------------------ peintures, métaux, bois, pierre… */
    '    float m = vF.z; vec4 g3 = dist < 30.0 ? texture2D( mGrain, ( abs( Ng.y ) > 0.5 ? P.xz : vec2( dot( P.xz, T.xz ), P.y ) ) / 1.1 ) : vec4( 0.5 );',
    '    if ( m < 0.5 ) { alb *= 0.84 + 0.30 * g1.a; rug = 0.85; } else if ( m < 1.5 ) { alb *= 0.90 + 0.18 * g3.a; rug = 0.38; f0 = 0.045; } else if ( m < 2.5 ) { alb = te * ( 0.62 + 0.35 * g3.a ); rug = 0.52; f0 = 0.16; } else if ( m < 3.5 ) { alb *= 0.92 + 0.14 * g3.a; rug = 0.50; } else if ( m < 4.5 ) { float fi = texture2D( mGrain, vec2( u * 0.45, v * 6.0 ) ).a; alb *= 0.62 + 0.75 * fi; rug = 0.62; } else if ( m < 5.5 ) { alb *= 0.94; retro = 0.9; rug = 0.5; } else if ( m < 6.5 ) { alb *= 0.8 + 0.4 * g3.a; rug = 0.75; } else if ( m < 7.5 ) { alb *= 0.75 + 0.5 * g3.a; rug = 0.50; f0 = 0.06; } else if ( m < 8.5 ) { vMatiere1( 9, vec2( u, v ) * 1.3, c, r ); alb *= mix( vec3( 1.0 ), vGrain( 9, c ), 0.8 ) * ( 0.80 + 0.36 * g3.a ); rug = 0.85; }',
    '    else if ( m < 9.5 ) { alb = vec3( 0.03, 0.06, 0.06 ); rug = 0.06; f0 = 0.05; vec2 g = vGouttes( P.xz * 0.35, uTemps ) * 0.05; N = normalize( vec3( g.x, 1.0, g.y ) ); } else { couv = 0.20 + 0.08 * sin( uTemps * 2.2 ); retro = 0.5; }',
    '  } else if ( zone < 10.5 ) { alb = te * ( 0.70 + 0.4 * g1.a ); rug = 0.40; f0 = 0.20;',
    '  } else if ( zone < 11.5 ) {',
    /* enseigne ou nom de lieu : trente-deux lignes de deux cases… */
    '    float k = vF.y; vec2 q = ( vec2( mod( k, 4.0 ), floor( k / 4.0 ) ) + vec2( u, 1.0 - v ) ) / vec2( 4.0, 16.0 ); vec4 im = textureGrad( uTextes, q, vec2( d1.x, - d1.y ) / vec2( 4.0, 16.0 ), vec2( d2.x, - d2.y ) / vec2( 4.0, 16.0 ) );',
    '    alb = im.rgb / max( im.a, 0.01 ); couv = im.a; rug = 0.5; retro = k > 23.5 ? 0.6 : 0.0; if ( k < 23.5 ) emi = alb * uNuit * 0.10;',
    '  } else if ( zone < 12.5 ) {',
    /* toile rayée : store, lambrequin, fanion, parasol */
    '    float k = vF.y, ra = k > 3.5 ? step( 0.5, fract( u / 2.12 ) ) : k > 2.5 ? 0.0 : clamp( ( fract( u / 0.44 ) < 0.5 ? 1.0 : 0.0 ) + 0.0, 0.0, 1.0 ); if ( k < 2.5 ) ra = vCreneau( u / 0.44, 0.5, fu / 0.44 ); alb = mix( te, vec3( 0.72, 0.69, 0.60 ), ra * ( k > 3.5 ? 0.55 : 1.0 ) ) * ( 0.86 + 0.22 * g1.a ); rug = 0.9; if ( k > 0.5 && k < 1.5 ) ao *= 0.6; if ( k > 1.5 && k < 2.5 ) { float f = abs( fract( u / 0.22 ) - 0.5 ) * 2.0; couv = smoothstep( - 0.004, 0.004, v + 0.2 - 0.055 * f * f ); }',
    /* la toile laisse passer du soleil */
    '    emi = alb * uLumCoul * so * max( - dot( N, uLumDir ), 0.0 ) * 0.10;',
    '  } else if ( zone < 14.5 ) { alb = te * 0.35; rug = 0.06; f0 = 0.09; couv = vF.y > 0.5 && vF.y < 1.5 ? 0.28 : 0.42; hor = 0.05; float bd = min( v, 9.0 ); couv = max( couv, 0.0 ); N = normalize( N + vec3( 0.0, 0.01, 0.0 ) );',
    '  } else if ( zone < 15.5 ) {',
    /* panneau : l’image devant, la même silhouette en tôle au dos ; la nuit, son film renvoie à la voiture jusqu’au peu de lumière qui passe au-dessus des codes */
    '    int k = int( mod( vF.y, 32.0 ) ); bool dos = vF.y > 31.5; vec4 R = uPan[ k ]; vec2 q = vec2( mix( R.x, R.z, clamp( u, 0.004, 0.996 ) ), mix( R.w, R.y, clamp( v, 0.004, 0.996 ) ) ), e = vec2( R.z - R.x, R.y - R.w ); vec4 im = textureGrad( uObjets, q, d1 * e, d2 * e ); couv = im.a; alb = dos ? vec3( 0.30, 0.31, 0.32 ) * ( 0.8 + 0.3 * g1.a ) : im.rgb; retro = dos || k > 19 ? 0.0 : 0.85 + 6.0 * uNuit; rug = dos ? 0.45 : 0.8; f0 = dos ? 0.09 : 0.02; if ( k > 19 ) emi = im.rgb * uNuit * 0.9;',
    '  } else if ( zone < 16.5 ) { alb = te; } else if ( zone < 17.5 ) {',
    '    float k = vF.y; alb = vec3( 0.5 ); rug = 0.3; if ( k < 0.5 ) emi = vec3( 1.0, 0.74, 0.42 ) * uNuit * 9.0; else { alb = vec3( 0.32, 0.33, 0.30 ); float b = exp( - dot( vec2( u - 0.5, v - 0.35 ), vec2( u - 0.5, v - 0.35 ) ) * 9.0 ); emi = vec3( 1.0, 0.64, 0.30 ) * uNuit * ( 1.2 + 7.0 * b ); float ca = max( step( abs( u - 0.5 ), 0.03 ), step( 0.44, abs( u - 0.5 ) ) ); alb = mix( alb, vec3( 0.03 ), ca ); emi *= 1.0 - 0.9 * ca; rug = 0.1; f0 = 0.08; }',
    '  } else if ( zone < 18.5 ) {',
    /* ballast, traverses entre les rails */
    '    vMatiere( 2, vec2( u, v ), vec2( 1.0 ), c, r ); alb = mix( c, te * vGrain( 2, c ), 0.6 ) * vec3( 0.80, 0.74, 0.68 ); fn = 1.3; if ( vF.y < 0.5 && abs( u ) < 4.2 && Ng.y > 0.9 ) { float a = abs( abs( u ) - 1.95 ), t = vBande( a, 0.0, 1.22, fu ) * vCreneau( v / 0.6, 0.42, fv / 0.6 ), l = 1.0 - smoothstep( 0.8, 2.6, a ); alb = mix( alb, vec3( 0.40, 0.375, 0.33 ) * ( 0.7 + 0.5 * g1.a ), t * 0.9 ); alb *= 1.0 - 0.32 * l * ( 1.0 - t ); alb = mix( alb, alb * vec3( 1.0, 0.72, 0.55 ), l * 0.45 ); fn *= 1.0 - 0.7 * t; }',
    '  } else if ( zone < 19.5 ) {',
    /* gazon et massifs */
    '    if ( vF.y < 0.5 ) { vMatiereP( 8, P.xz, 1.0, c, r ); float n = vBruit( P.xz * 9.0 ), n2 = vBruit( P.xz * 1.1 ); alb = mix( vec3( 0.075, 0.125, 0.032 ), vec3( 0.14, 0.17, 0.055 ), n2 ) * ( 0.72 + 0.6 * n ) * mix( vec3( 1.0 ), vGrain( 8, c ), 0.6 ); fn = 0.8; }',
    '    else { vec2 q = vec2( u, v ) * 9.0; float n = vBruit( q ), n2 = vBruit( q * 2.7 + 9.0 ), n3 = vBruit( q * 0.4 ); alb = mix( vec3( 0.030, 0.060, 0.018 ), vec3( 0.105, 0.155, 0.045 ), n * 0.6 + n2 * 0.4 ); float f = smoothstep( 0.70, 0.78, vBruit( q * 1.6 + 30.0 ) ) * step( 0.30, n3 ); vec3 fl = vF.z < 0.5 ? vec3( 0.55, 0.05, 0.08 ) : vF.z < 1.5 ? vec3( 0.75, 0.70, 0.62 ) : vF.z < 2.5 ? vec3( 0.55, 0.12, 0.32 ) : vec3( 0.75, 0.42, 0.05 ); alb = mix( alb, fl, f * 0.8 ); N = normalize( Ng + T * ( n - 0.5 ) * 1.4 + B * ( n2 - 0.5 ) * 1.4 ); ao *= 0.45 + 0.65 * n2; }',
    '  } else if ( zone < 20.5 ) {',
    /* climatiseur : grille ronde du ventilateur ; ou machinerie de toiture à ailettes */
    '    alb = te * ( 0.82 + 0.25 * g1.a ); rug = 0.55; if ( vF.y > 0.5 ) { float R = length( vec2( u - 0.32, v - 0.30 ) ); float d = 1.0 - smoothstep( 0.24, 0.245 + fu, R ); float a = vCreneau( R / 0.03, 0.4, fu / 0.03 ); alb = mix( alb, vec3( 0.05 ) + 0.35 * a, d ); } else if ( abs( Ng.y ) < 0.5 ) { float a = vCreneau( v / 0.08, 0.45, fv / 0.08 ); alb *= 0.55 + 0.45 * a; }',
    '  } else if ( zone < 21.5 ) { vMatiere1( 6, vec2( u, v ), c, r ); alb = mix( te, vec3( 0.66, 0.63, 0.57 ), 0.4 ) * vGrain( 6, c ) * ( 0.78 + 0.32 * g1.a ); fn = 0.4;',
    '  } else if ( zone < 22.5 ) {',
    '    float R = length( vec2( u, v ) ); couv = 1.0 - smoothstep( 1.0 - fu, 1.0 + fu, R ); float gr = 0.75 + 0.25 * vCreneau( ( u + v ) * 5.0, 0.5, fu * 5.0 ); alb = te * 0.10; rug = 0.25; f0 = 0.06; if ( vF.z > 0.5 ) emi = te * te * ( 5.5 - 2.0 * uNuit ) * gr * ( 1.1 - 0.4 * R );',
    '  } else if ( zone < 23.5 ) { float a = texture2D( mGrain, vec2( u * 0.7, v * 9.0 ) ).a, b = texture2D( mGrain, vec2( u * 7.0, v * 1.3 ) ).g; alb = te * ( 0.42 + 0.7 * a ) * ( 0.75 + 0.5 * b ); alb = mix( alb, vec3( 0.32, 0.10, 0.05 ), vBande( abs( fract( u / 0.42 ) - 0.5 ), 0.0, 0.02, fu / 0.42 ) * step( abs( Ng.y ), 2.0 ) * 0.7 ); N = normalize( Ng + ( T * ( a - 0.5 ) + B * ( b - 0.5 ) ) * 0.9 );',
    '  } else if ( zone < 24.5 ) {',
    '    if ( vF.y < 0.5 ) { alb = vec3( 0.02 ); emi = te * 0.25 * ( 0.4 + 0.6 * step( 0.3, fract( v * 4.0 ) ) ); rug = 0.1; }',
    /* caisse de train : bas gris anthracite, bandeau de vitres, livrée claire à filet bleu et sable (inventée) */
    '    else { float k = vF.y, y = v, vi = vBande( y, 0.55, 1.62, fv ); vec3 bl = vec3( 0.70, 0.71, 0.70 ), bu = vec3( 0.025, 0.13, 0.26 ), sa = vec3( 0.62, 0.42, 0.17 ); bool nez = k > 5.5 && k < 6.5 || mod( k, 2.0 ) < 0.5;',
    '      alb = mix( bl, bu, 1.0 - smoothstep( 0.18, 0.18 + fv, y ) ); alb = mix( alb, sa, vBande( y, 0.20, 0.30, fv ) ); alb = mix( alb, vec3( 0.12 ), 1.0 - smoothstep( - 0.50, - 0.50 + fv, y ) ); alb = mix( alb, vec3( 0.32, 0.33, 0.34 ), smoothstep( 2.45, 2.6, y ) ); rug = 0.32; f0 = 0.05; float po = 0.0, fe = 0.0;',
    '      if ( nez ) { fe = vBande( y, 0.40, 1.35, fv ) * vBande( abs( u ), 0.0, 1.02, fu ); float ph = vBande( abs( abs( u ) - 0.78 ), 0.0, 0.14, fu ) * vBande( y, - 0.12, 0.06, fv ); emi = ( k > 5.0 ? vec3( 1.0, 0.92, 0.78 ) : vec3( 0.9, 0.03, 0.02 ) ) * ph * ( 1.0 + 4.0 * uNuit ); alb = mix( alb, vec3( 0.03 ), fe ); }',
    '      else { float q = mod( u + 12.6, 6.3 ); po = vBande( q, 0.35, 1.65, fu ); fe = vi * ( 1.0 - po ) * vBande( mod( q - 1.95, 1.10 ), 0.06, 1.02, fu ) * step( 1.95, q ); float vp = po * vBande( y, 0.60, 1.66, fv ) * vBande( abs( abs( q - 1.0 ) - 0.33 ), 0.0, 0.24, fu ); alb = mix( alb, vec3( 0.10, 0.11, 0.12 ), vi * ( 1.0 - po ) ); alb = mix( alb, vec3( 0.58, 0.34, 0.08 ), po * vBande( y, - 0.72, 1.90, fv ) * 0.85 ); fe = max( fe, vp ); alb = mix( alb, vec3( 0.02 ), fe ); emi = vec3( 1.0, 0.88, 0.68 ) * fe * uNuit * 0.75; }',
    '      rug = mix( rug, 0.05, fe ); f0 = mix( f0, 0.08, fe ); }',
    '  } else { alb = te * 0.25; couv = vUV.w; rug = 1.0; f0 = 0.0; }',
    '#else', '  }', '#endif',
    '  if ( couv < 0.03 ) discard;',
    '#ifdef ECO', '  vec2 tr = mod( floor( gl_FragCoord.xy ), 2.0 ); if ( couv < 0.99 && couv < 0.16 + 0.5 * abs( tr.x - tr.y ) + 0.25 * tr.x ) discard; couv = 1.0;', '#endif',
    '  if ( fn > 0.0 && dist < 120.0 ) N = vNormale( N, T, B, r.xy, fn * ( 1.0 - smoothstep( 50.0, 120.0, dist ) ) );',
    '  float mo = vEau.y * smoothstep( - 0.6, 0.6, Ng.y + 0.35 ); alb *= mix( 1.0, 0.70, mo * step( 0.3, rug ) ); rug = mix( rug, rug * 0.55, mo );',
    '  lam += vec3( 1.0, 0.72, 0.42 ) * ( ec * uNuit * 5.5 );',
    '  vec3 col = vEclaire( alb, N, rug, f0, ao, retro, vRel, so, jour, lam, hor, pres ) + emi;',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), couv );'
  ].join('\n') + '\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}';

  var OMBRE_B_V = [
    'attribute vec4 aP, aV, aN;', 'uniform vec4 uOrigine;', 'uniform float uCamY;', 'uniform vec3 uCam;', 'varying vec4 vO;',
    'void main() { vec3 rel = vec3( aP.x - uOrigine.x - uOrigine.z, aP.y - uCamY, aP.z - uOrigine.y - uOrigine.w ); vO = vec4( aP.w, aV.x / 256.0, floor( aN.w * 127.0 + 0.5 ), aV.z ); gl_Position = projectionMatrix * viewMatrix * vec4( rel + uCam, 1.0 ); }'
  ].join('\n');
  var OMBRE_B_F = [
    '#include <packing>', 'varying vec4 vO;',
    'void main() { if ( vO.z == 13.0 ) { if ( vO.w > 15.5 ? abs( fract( vO.x / 0.24 ) - 0.5 ) > 0.32 && vO.y < 0.85 : fract( vO.x / 0.125 ) > 0.30 && vO.y < 0.92 ) discard; } if ( vO.z == 25.0 || vO.z == 14.0 ) discard; gl_FragColor = packDepthToRGBA( gl_FragCoord.z ); }'
  ].join('\n');

  /* lumière d’un feuillage : normale douce, contre-jour qui traverse les feuilles */
  var FEUILLAGE = [
    'uniform vec4 uVent;',
    'vec3 feuillage( const in vec3 alb, const in vec3 N, const in float ao, const in float so, const in float jour, const in vec3 lam ) {',
    '  vec3 V = normalize( vRel ); float nl = dot( N, uLumDir ), s2 = so * mix( 0.50, 1.0, ao );',
    /* une feuille reçoit le ciel par ses deux faces et en laisse passer une part : à l’ombre, un arbre est vert sombre, pas noir */
    '  vec3 col = vEclaire( alb, N, 1.0, 0.0, 0.75 + 1.05 * ao, 0.0, vRel, 0.0, jour, lam, - 0.2, vec3( 0.06, 0.08, 0.03 ) );',
    '  float contre = max( - nl, 0.0 ) * 0.35 + pow( max( dot( V, uLumDir ), 0.0 ), 5.0 ) * 0.60; return col + alb * uLumCoul * ( s2 * RECIPROCAL_PI ) * ( max( nl * 0.80 + 0.20, 0.0 ) * 1.15 + vec3( 1.30, 1.35, 0.50 ) * contre * ao );',
    '}'
  ].join('\n');
  var ARBRE_V = [
    'attribute vec4 aP, aV, aN, aC, aD;', 'uniform vec4 uOrigine;', 'uniform float uCamY;', 'uniform vec4 uVent;',
    'varying vec3 vRel;', 'varying vec3 vNor;', 'varying vec4 vUV;', 'varying vec4 vC;', 'varying vec3 vJ;', 'varying vec3 vFl;',
    'void main() {',
    '  vRel = vec3( aP.x - uOrigine.x - uOrigine.z, aP.y - uCamY, aP.z - uOrigine.y - uOrigine.w ); vNor = aN.xyz; float z = floor( aN.w * 127.0 + 0.5 ); vFl = vec3( z, aV.z, floor( aD.z * 255.0 + 0.5 ) ); vUV = vec4( aP.w, aV.x / 256.0, aV.w / 256.0, aD.x * 2.0 );',
    /* le vent : l’arbre entier ploie, chaque rameau tremble */
    '  float s = max( aV.y / 256.0, 0.0 ), ph = dot( floor( aP.xz / 6.0 ), vec2( 0.7, 1.3 ) ), t = uTemps; vec2 b = uVent.xy * ( 0.55 + 0.45 * sin( t * 0.9 + ph ) ) * s * s * 0.16; b += uVent.z * s * 0.035 * vec2( sin( t * 3.1 + aP.x * 1.7 + aP.y ), cos( t * 2.7 + aP.z * 1.9 ) ); vRel.xz += b; vRel.y += uVent.z * s * 0.02 * sin( t * 3.7 + aP.x * 2.3 + aP.z ) * step( 0.5, z );',
    '  vC = vec4( aC.rgb * 2.0, aC.a ); vJ = vec3( aD.y, aD.w, 1.0 );',
    '  vec4 worldPosition = vec4( vRel + cameraPosition, 1.0 ); vec3 transformedNormal = mat3( viewMatrix ) * aN.xyz;',
    '  #include <shadowmap_vertex>',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '}'
  ].join('\n');
  var ARBRE_C = [                                                // couleur et découpe, communes au rendu proche et à la cuisson des silhouettes
    'uniform sampler2DArray uGrappes;', 'uniform vec3 uEcorce[ 11 ];',
    'vec4 matiereArbre( const in float zone, const in float couche, const in vec2 uv, const in float essence, const in vec3 teinte, out float rug ) {',
    '  rug = 0.85; vec4 r = vec4( 1.0 );',
    '  if ( zone < 0.5 ) { vec4 a = texture2D( mGrain, vec2( uv.x * 1.1, uv.y * 0.30 ) ), b = texture2D( mGrain, vec2( uv.x * 0.5, uv.y * 0.9 ) + 0.3 ); vec3 e = uEcorce[ int( essence ) ]; e = e * e * 1.7;',
    '    if ( essence == 3.0 ) r.rgb = e * ( 0.55 + 0.75 * a.a ) * ( 0.70 + 0.45 * smoothstep( 0.15, 0.5, abs( fract( uv.y * 5.5 + 0.12 * sin( uv.x * 25.0 ) ) - 0.5 ) * 2.0 ) ); else if ( essence == 5.0 ) r.rgb = mix( e, vec3( 0.40, 0.40, 0.27 ), smoothstep( 0.45, 0.6, b.a ) ) * ( 0.72 + 0.45 * a.a ); else r.rgb = e * ( 0.30 + 1.30 * smoothstep( 0.25, 0.75, a.a ) ) * ( 0.80 + 0.4 * b.g ); }',
    '  else if ( zone < 2.5 ) { r = texture( uGrappes, vec3( uv.x, 1.0 - uv.y, couche ) ); r.rgb *= teinte * 1.75; rug = 0.7; }',
    '  else { float b = abs( uv.x - 0.5 ) * 2.0; r.rgb = mix( vec3( 0.115, 0.185, 0.150 ), vec3( 0.30, 0.32, 0.18 ), smoothstep( 0.72, 0.95, b ) ) * ( 0.75 + 0.45 * uv.y ); rug = 0.5; }',
    '  return r;',
    '}'
  ].join('\n');
  var ARBRE_F = [
    'uniform vec4 uDegage;', 'varying vec3 vRel;', 'varying vec3 vNor;', 'varying vec4 vUV;', 'varying vec4 vC;', 'varying vec3 vJ;', 'varying vec3 vFl;', '#define vF floor( vFl + 0.5 )', ARBRE_C, FEUILLAGE,
    'void main() {',
    '  float rug, dist = length( vRel ); vec3 FN = cross( dFdx( vRel ), dFdy( vRel ) ); vec4 t = matiereArbre( vF.x, vF.y, vUV.xy, vF.z, vC.rgb, rug ); float a = t.a;',
    '  if ( vF.x > 0.5 && vF.x < 2.5 ) { float n = max( fwidth( a ), 1e-3 ); a = clamp( ( a - 0.44 ) / n + 0.5, 0.0, 1.0 ); if ( vF.x < 1.5 ) { a *= smoothstep( 0.10, 0.34, abs( dot( normalize( FN + 1e-9 ), vRel ) ) / dist );','    vec4 g = texture2D( mGrain, ( cameraPosition.xz + vRel.xz ) * 0.21 + ( cameraPosition.y + vRel.y ) * vec2( 0.17, - 0.13 ) ); t.rgb *= 0.62 + 0.76 * smoothstep( 0.22, 0.78, g.a ) + 0.2 * ( g.g - 0.5 ); } }',
    /* vue de l’extérieur : le feuillage s’efface autour de l’œil et entre l’œil et la voiture, au lieu de boucher l’image */
    '  if ( uDegage.w > 0.0 ) { float lo = dot( vRel, uDegage.xyz ), ec = length( vRel - uDegage.xyz * lo ); a *= min( smoothstep( 2.5, 6.5, dist ), max( smoothstep( 1.5, 2.9, ec ), step( uDegage.w, lo ) ) ); }',
    '  if ( a < 0.06 ) discard;',
    '#ifdef ECO', '  if ( a < 0.5 ) discard; a = 1.0;', '#endif',
    '  vec3 P = cameraPosition + vRel, N = normalize( vNor ), lam = vec3( 1.0, 0.72, 0.42 ) * ( vUV.w * uNuit * 5.5 ), col; float so = vSoleil( P ) * mix( vF.x > 0.5 ? 0.22 : 0.0, 1.0, getShadowMask() ), ao = vJ.y; vec3 alb = t.rgb * ( 1.0 - 0.25 * vEau.y );',
    '  if ( vF.x > 0.5 ) { if ( dot( N, vRel ) > 0.0 ) N = normalize( N - vRel / dist * dot( N, vRel ) / dist * 1.2 ); col = feuillage( alb, N, ao, so, vJ.x, lam ); }',
    '  else { ao *= mix( 0.55, 1.0, smoothstep( 0.0, 0.6, vUV.z ) ); col = vEclaire( alb, N, rug, 0.03, ao, 0.0, vRel, so, vJ.x, lam, - 0.2, vec3( 0.10, 0.10, 0.06 ) ); }',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), a );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');
  var OMBRE_A_V = [
    'attribute vec4 aP, aV, aN;', 'uniform vec4 uOrigine;', 'uniform float uCamY;', 'uniform vec3 uCam;', 'uniform vec4 uVent;', 'uniform float uTemps;', 'varying vec4 vO;',
    'void main() { vec3 rel = vec3( aP.x - uOrigine.x - uOrigine.z, aP.y - uCamY, aP.z - uOrigine.y - uOrigine.w ); float s = max( aV.y / 256.0, 0.0 ), ph = dot( floor( aP.xz / 6.0 ), vec2( 0.7, 1.3 ) ); rel.xz += uVent.xy * ( 0.55 + 0.45 * sin( uTemps * 0.9 + ph ) ) * s * s * 0.16; vO = vec4( aP.w, 1.0 - aV.x / 256.0, aV.z, floor( aN.w * 127.0 + 0.5 ) ); gl_Position = projectionMatrix * viewMatrix * vec4( rel + uCam, 1.0 ); }'
  ].join('\n');
  var OMBRE_A_F = [
    'precision highp sampler2DArray;', '#include <packing>', 'uniform sampler2DArray uGrappes;', 'varying vec4 vO;',
    'void main() { if ( vO.w > 0.5 && vO.w < 2.5 && textureLod( uGrappes, vec3( vO.xyz ), 1.0 ).a < 0.42 ) discard; gl_FragColor = packDepthToRGBA( gl_FragCoord.z ); }'
  ].join('\n');

  /* silhouettes : une carte par arbre, tournée vers l’œil ; l’image est cuite d’après le modèle proche, couleur puis normales */
  var SILH_V = [
    'attribute vec2 aCoin;', 'attribute float aNum;', 'uniform vec4 uOrigine;', 'uniform float uCamY;', 'uniform highp sampler2D uArbres;', 'uniform vec4 uEss[ 22 ];', 'uniform vec4 uVent;', 'uniform vec4 uFondu;',
    'varying vec3 vRel;', 'varying vec3 vUV;', 'varying vec4 vT;', 'varying vec3 vD;', 'varying vec3 vH3;', RELIEF,
    'void main() {',
    '  bool force = aNum < 0.0; int n = force ? int( - aNum - 0.5 ) : int( aNum + 0.5 ); bool bas = n > 65535; n &= 65535; ivec2 q = ivec2( ( n & 511 ) * 2, n >> 9 ); vec4 A = texelFetch( uArbres, q, 0 ), B = texelFetch( uArbres, q + ivec2( 1, 0 ), 0 ); float es = mod( B.y, 16.0 ), va = floor( B.y / 16.0 ); vec4 E = uEss[ int( es ) ], F = uEss[ int( es ) + 11 ];',
    '  vec3 o = vec3( A.x - uOrigine.x - uOrigine.z, A.y - uCamY, A.z - uOrigine.y - uOrigine.w );',
    '#ifdef RELIEF', '  if ( bas ) o.y = min( o.y, relief( o.xz + cameraPosition.xz, length( o ) ) - uCamY - 0.4 );', '#endif',
    '  vec2 d = - o.xz / max( length( o.xz ), 0.01 ); float vue = floor( ( atan( d.y, d.x ) - B.x ) / 6.2831853 * F.y + 0.5 ); vue = vue - F.y * floor( vue / F.y );',
    '  vec3 dr = vec3( d.y, 0.0, - d.x ), D = normalize( - o - vec3( 0.0, A.w * 0.5, 0.0 ) ), ha = normalize( vec3( 0.0, 1.0, 0.0 ) - D * D.y * 0.55 ); float y = mix( E.y, E.z, aCoin.y );',
    '  float t = uTemps, ph = dot( floor( A.xz / 6.0 ), vec2( 0.7, 1.3 ) ); vec3 p = o + dr * ( aCoin.x * E.x * A.w ) + ha * ( y * A.w ); p.xz += uVent.xy * ( 0.55 + 0.45 * sin( t * 0.9 + ph ) ) * y * y * 0.05 * A.w * 0.16;',
    '  vRel = p; vUV = vec3( aCoin.x * 0.5 + 0.5, aCoin.y, F.x + va * F.y + vue ); float g = 0.88 + 0.24 * B.z, h = fract( B.z * 17.0 ); vT = vec4( g * ( 1.0 + 0.10 * ( h - 0.5 ) ), g, g * ( 1.0 - 0.16 * ( h - 0.5 ) ), B.w ); float di = length( o.xz ); vD = vec3( d.x, force ? 1.0 : smoothstep( uFondu.x, uFondu.y, di ), d.y ); vH3 = ha;',
    '  bool absent = A.w <= 0.0 || ( ! force && di < uFondu.x );',
    '  vec4 worldPosition = vec4( p + cameraPosition, 1.0 ); vec3 transformedNormal = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );',
    '  #include <shadowmap_vertex>',
    '  gl_Position = absent ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * vec4( mat3( viewMatrix ) * p, 1.0 );',
    '}'
  ].join('\n');
  var SILH_F = [
    'uniform sampler2DArray uSilC;', 'uniform sampler2DArray uSilN;', 'varying vec3 vRel;', 'varying vec3 vUV;', 'varying vec4 vT;', 'varying vec3 vD;', 'varying vec3 vH3;', FEUILLAGE,
    'void main() {',
    '  vec4 c = texture( uSilC, vUV ); float a = c.a, dist = length( vRel ), px = dist * uPixel; float f = clamp( vD.y * 1.6 - 0.6 * vH( floor( gl_FragCoord.xy ) + 3.0 ), 0.0, 1.0 ); a = clamp( ( a - 0.42 ) / max( fwidth( a ), 0.08 ) + 0.5, 0.0, 1.0 ) * f; if ( a < 0.06 ) discard;',
    '#ifdef ECO', '  if ( a < 0.5 ) discard; a = 1.0;', '#endif',
    '  vec4 n = texture( uSilN, vUV ); vec3 nn = n.rgb / max( c.a, 0.05 ) * 2.0 - 1.0; vec3 dr = vec3( vD.z, 0.0, - vD.x ), de = vec3( vD.x, 0.0, vD.z ), N = normalize( dr * nn.x + vec3( 0.0, 1.0, 0.0 ) * nn.y + de * max( nn.z, 0.05 ) ); float ao = clamp( n.a / max( c.a, 0.05 ), 0.0, 1.0 );',
    '  vec3 P = cameraPosition + vRel, ra = c.rgb / max( c.a, 0.05 ), alb = ra * ra * vT.rgb * ( 1.0 - 0.25 * vEau.y ); float so = vSoleil( P ) * mix( 1.0, getShadowMask(), smoothstep( 46.0, 52.0, dist ) );',
    '  vec3 col = feuillage( alb, N, ao, so, 1.0, vec3( 1.0, 0.72, 0.42 ) * ( vT.w * uNuit * 5.5 ) );',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), a );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');

  /* halos des lampadaires */
  var HALO_V = [
    'attribute vec2 aCoin;', 'attribute vec4 aLampe;', 'uniform vec4 uOrigine;', 'uniform float uCamY;', 'uniform float uPixel;', 'varying vec3 vRel;', 'varying vec3 vUV;', RELIEF,
    'void main() { vec3 o = vec3( aLampe.x - uOrigine.x - uOrigine.z, aLampe.y - uCamY, aLampe.z - uOrigine.y - uOrigine.w );',
    '#ifdef RELIEF', '  if ( aLampe.w < 0.0 ) o.y = min( o.y, relief( o.xz + cameraPosition.xz, length( o ) ) - uCamY + 6.0 );', '#endif',
    '  float d = length( o ), t = max( 0.42 + 0.35 * vEau.x, d * uPixel * 3.2 ); vRel = o * ( 1.0 - min( 0.5, 0.35 / d ) ); vUV = vec3( aCoin, abs( aLampe.w ) * min( 1.0, 0.55 / ( d * uPixel * 3.2 ) + 0.25 ) );',
    '  vec3 v = mat3( viewMatrix ) * vRel; v.xy += aCoin * t; gl_Position = projectionMatrix * vec4( v, 1.0 ); }'
  ].join('\n');
  var HALO_F = [
    'varying vec3 vRel;', 'varying vec3 vUV;',
    'void main() { float r2 = dot( vUV.xy, vUV.xy ); if ( r2 > 1.0 ) discard; float g = exp( - r2 * 9.0 ) * 1.1 + 0.16 * ( 1.0 - r2 ) * ( 1.0 - r2 ); vec3 c = vec3( 1.0, 0.68, 0.34 ) * g * vUV.z * uNuit; float k = clamp( mBrume( vec3( 1.0 ), vRel, cameraPosition.y ).g - mBrume( vec3( 0.0 ), vRel, cameraPosition.y ).g, 0.0, 1.0 ); gl_FragColor = vec4( c * k, 1.0 );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');

  /* cuisson des silhouettes */
  var CUIT_V = 'attribute vec4 aN2;\nattribute vec4 aU2;\nattribute float aE;\nvarying vec3 vNor;\nvarying vec4 vUV;\nvarying float vE;\nvoid main() { vNor = mat3( viewMatrix ) * aN2.xyz; vUV = aU2; vE = aE; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }';
  var CUIT_F = [
    'precision highp sampler2DArray;', '#include <common>', 'uniform sampler2D mGrain;', 'uniform float uPasse;', 'varying vec3 vNor;', 'varying vec4 vUV;', 'varying float vE;', ARBRE_C,
    'void main() { float rug, z = floor( vUV.z / 16.0 + 0.001 ), k = floor( mod( vUV.z, 16.0 ) + 0.5 ); vec4 t = matiereArbre( z, k, vUV.xy, vE, vec3( 1.0 ), rug ); if ( t.a < 0.45 ) discard; vec3 n = normalize( vNor ); n.z = abs( n.z );',
    '  gl_FragColor = uPasse < 0.5 ? vec4( sqrt( t.rgb ), 1.0 ) : vec4( n * 0.5 + 0.5, vUV.w ); }'
  ].join('\n');
  var REDUIT_F = 'uniform sampler2D uImage;\nuniform sampler2D uMasque;\nuniform float uPasse;\nvarying vec2 vUv;\nvoid main() { vec4 s = vec4( 0.0 ); for ( int j = 0; j < 3; j ++ ) for ( int i = 0; i < 3; i ++ ) { ivec2 p = ivec2( gl_FragCoord.xy ) * 3 + ivec2( i, j ); s += texelFetch( uImage, p, 0 ); } gl_FragColor = s / 9.0; }';

  /* ================================================================== 9. la pièce */
  var QUALITES = {
    eco: { sommets: 150000, indices: 330000, base: 230, grand: 420, balcons: 90, details: 46, objets: 0.75, arbres: 20, pres: 32, foret: 900, plein: 150, tri: 30000, triA: 14000, budget: 1.5, sil: 96, silN: 64, facade: 128, facadeN: 64, halos: 160 },
    normale: { sommets: 230000, indices: 500000, base: 330, grand: 620, balcons: 140, details: 70, objets: 1, arbres: 38, pres: 44, foret: 1700, plein: 260, tri: 45000, triA: 24000, budget: 2, sil: 160, silN: 96, facade: 256, facadeN: 128, halos: 600 },
    haute: { sommets: 300000, indices: 660000, base: 430, grand: 800, balcons: 190, details: 95, objets: 1.25, arbres: 60, pres: 54, foret: 2400, plein: 380, tri: 62000, triA: 36000, budget: 2.6, sil: 160, silN: 128, facade: 256, facadeN: 128, halos: 900 }
  };
  var NBAT = 16384, NARB = 65536, NOBJ = 8192, NMUR = 24576, NCASE = 524288, LMAX = 1400, CEL = 128;
  /* portée de chaque sorte d’objet (m) */
  var PORTEE = [260, 170, 210, 75, 65, 150, 65, 65, 90, 130, 60, 60, 95, 75, 160, 60, 170, 80, 340, 220, 95, 60];
  var SORTES = { lampadaire: 0, panneau: 1, feu: 2, banc: 3, poubelle: 4, abri: 5, borne: 6, potelet: 7, barrierefixe: 8, portail: 9, horodateur: 10, boite: 11, table: 12, jardiniere: 13, fontaine: 14, armoire: 15, auto: 16, scooter: 17, ilot: 18, bouee: 19, transat: 20, bitte: 21 };

  /* texture de nombres dont on n’envoie que les lignes changées */
  function plan(renderer, THREE, o) {
    var gl = renderer.getContext(), t = new THREE.DataTexture(null, o.l, o.h), id = gl.createTexture(), p = renderer.properties.get(t), y0 = o.h, y1 = -1, vif = true, T = gl.TEXTURE_2D;
    p.__webglTexture = id; p.__webglInit = true; p.__cacheKey = 'rue';
    function lier() { renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(T, id); }
    lier(); gl.texStorage2D(T, 1, o.interne, o.l, o.h);
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    renderer.state.unbindTexture();
    return {
      tex: t, tab: o.tab, octets: o.l * o.h * o.octets,
      sale: function (i0, i1) { var a = Math.floor(i0 / (o.l * o.comp)), b = Math.floor((i1 - 1) / (o.l * o.comp)); if (a < y0) y0 = a; if (b > y1) y1 = b; },
      envoyer: function () {
        if (y1 < y0 || !vif) return;
        lier(); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texSubImage2D(T, 0, 0, y0, o.l, y1 - y0 + 1, o.format, o.type, o.tab, y0 * o.l * o.comp); renderer.state.unbindTexture(); y0 = o.h; y1 = -1;
      },
      detruire: function () { if (!vif) return; vif = false; gl.deleteTexture(id); renderer.properties.remove(t); }
    };
  }

  /* ---------- images : façades, grappes de feuillage, enseignes */
  function toile(l, h) { var c = document.createElement('canvas'); c.width = l; c.height = h; return c; }
  /* étale les couleurs sous les bords transparents : sans quoi un liseré sombre cerne volets et feuilles */
  function etaler(C, l, h) {
    var x = C.getContext('2d', { willReadFrequently: true }), a = x.getImageData(0, 0, l, h), D = toile(l, h), y = D.getContext('2d', { willReadFrequently: true }), k, q, P = toile(l, h), z = P.getContext('2d'), d, i;
    y.drawImage(C, 0, 0); y.globalCompositeOperation = 'destination-over';
    for (k = 2; k <= 32; k *= 2) { z.clearRect(0, 0, l, h); z.drawImage(D, 0, 0, l / k, h / k); for (q = 0; q < 3; q++) y.drawImage(P, 0, 0, l / k, h / k, 0, 0, l, h); }
    y.fillStyle = 'rgb(90,90,80)'; y.fillRect(0, 0, l, h);
    d = y.getImageData(0, 0, l, h).data; for (i = 0; i < d.length; i += 4) { if (a.data[i + 3] > 200) { d[i] = a.data[i]; d[i + 1] = a.data[i + 1]; d[i + 2] = a.data[i + 2]; } d[i + 3] = a.data[i + 3]; }
    return d;
  }
  function chargerFacades(mx, gl, Q, img, imgN, mat) {
    var n = IMAGES.length, l = Q.facade, m = Q.facadeN, cases = mat.facades.cases, L0 = mat.facades.taille[0], kn = imgN.width / L0, k, c, C, x, i, d, N = [];
    var tc = mx.tableau({ l: l, h: l, n: n, niveaux: l === 256 ? 7 : 6, interne: gl.SRGB8_ALPHA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true, aniso: 4 }), tn = mx.tableau({ l: m, h: m, n: n, niveaux: m === 128 ? 6 : 5, interne: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true, aniso: 2 });
    for (k = 0; k < n; k++) {
      c = cases[IMAGES[k]].case; C = toile(l, l); x = C.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, c[0], c[1], c[2], c[3], 0, 0, l, l); d = etaler(C, l, l); tc.envoyer(k, new Uint8Array(d.buffer), 0);
      C = toile(m, m); x = C.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(imgN, c[0] * kn, c[1] * kn, c[2] * kn, c[3] * kn, 0, 0, m, m); d = x.getImageData(0, 0, m, m).data; for (i = 3; i < d.length; i += 4) d[i] = 255; tn.envoyer(k, new Uint8Array(d.buffer), 0);
    }
    tc.mipmaps(); tn.mipmaps();
    return { c: tc, n: tn };
  }
  /* éléments pour le nuanceur : taille, découpe, ouverture (v compté vers le haut) */
  function tableElements(V4) {
    var t = [], k, e, c;
    for (k = 0; k < NE; k++) {
      e = k < ELEMENTS.length ? ELEMENTS[k] : null; if (e) c = IMAGES.indexOf(e[0]); else c = k === 19 ? 15 : k === 20 ? 20 : k === 21 ? 16 : k === 22 ? 17 : k === 23 ? 18 : k === 24 ? 19 : 0;
      if (!e) { t.push(new V4(1, 1, 0, c), new V4(0, 1, 1, 0), new V4(0, 0, 0, 0)); continue; }
      t.push(new V4(e[1], e[2], e[3], c + Math.min(0.98, e[6] / 2)), new V4(e[4][0], e[4][3], e[4][2], e[4][1]), new V4(e[5][0], 1 - e[5][3], e[5][2], 1 - e[5][1]));
    }
    return t;
  }
  /* une grappe : des rameaux en couronne, du fond vers l’avant, chaque couche plus claire que la précédente */
  /* une motte de feuillage : une couronne de rameaux qui débordent, puis des touffes de plus en plus claires, de moins en moins nombreuses, posées sur du sombre.
     [rameaux de couronne, taille ; touffes, rameaux par touffe, taille ; ombre du fond] */
  var SEMIS = { 'r-pin': [12, 0.44, 8, 6, 0.25, 0.70], 'r-cypres': [11, 0.46, 7, 5, 0.29, 0.60], 'r-olivier': [12, 0.42, 8, 5, 0.25, 0.66], 'r-platane': [12, 0.38, 8, 5, 0.25, 0.70], 'r-laurier': [12, 0.42, 7, 5, 0.29, 0.62], 'r-bougain': [13, 0.38, 8, 5, 0.24, 0.55], 'r-agrume': [12, 0.38, 8, 5, 0.25, 0.66], 'r-buisson': [14, 0.38, 9, 5, 0.23, 0.66] };
  function grappe(img, c, nom, k, l, dessous) {
    var C = toile(l, l), x = C.getContext('2d', { willReadFrequently: true }), h = tirage(k * 71 + 5), p = SEMIS[nom], i, j, a, r, t, q, n, bx, by, V = [];
    x.imageSmoothingQuality = 'high';
    if (nom === 'r-palme') { x.drawImage(img, c[0], c[1], c[2], c[3], 4, 4, l - 8, l - 6); return C; }
    /* le même rameau à six profondeurs d’ombre (sans filtre de toile : Safari n’en a pas) */
    function ombre(q2, f) { var D = toile(q2[2], q2[3]), y = D.getContext('2d'); y.drawImage(img, q2[0], q2[1], q2[2], q2[3], 0, 0, q2[2], q2[3]); y.globalCompositeOperation = 'source-atop'; y.fillStyle = f >= 0 ? 'rgba(6,10,4,' + f + ')' : 'rgba(255,246,190,' + -f + ')'; y.fillRect(0, 0, q2[2], q2[3]); return D; }
    for (i = 0; i < 6; i++) { a = p[5] * (1 - i / 4); if (i === 5) a = -0.09; V.push(ombre(dessous && i < 3 ? dessous : c, a)); }
    function rameau(X, Y, ang, t2, v) { var D = V[Math.max(0, Math.min(5, Math.round(v)))]; x.save(); x.translate(l / 2 + X, l / 2 + Y); x.rotate(ang); x.scale(h() < 0.5 ? -1 : 1, 1); x.drawImage(D, -t2 * D.width / D.height * 0.5, -t2 * 0.62, t2 * D.width / D.height, t2); x.restore(); }
    for (j = 0; j < 2; j++) for (i = 0; i < p[0]; i++) { a = (i + 0.5 * j + (h() - 0.5) * 0.9) / p[0] * 6.2832; t = l * p[1] * (0.72 + 0.5 * h()); r = l * (0.49 - 0.14 * j - 0.16 * h() * h()) - t * 0.62; rameau(Math.sin(a) * r, -Math.cos(a) * r, a + (h() - 0.5) * 0.8, t, j + h()); }
    for (i = 0; i < p[2]; i++) {
      q = i / (p[2] - 1); a = i * 2.39996 + h(); r = l * 0.30 * Math.sqrt(1 - q * 0.80) * (0.75 + 0.3 * h()); bx = Math.sin(a) * r; by = -Math.cos(a) * r; n = p[3];
      for (j = 0; j < n; j++) { a = (j + h() * 0.8) / n * 6.2832; t = l * p[4] * (0.75 + 0.5 * h()); r = t * 0.42 * (j < n - 2 ? 1 : 0.3); rameau(bx + Math.sin(a) * r, by - Math.cos(a) * r * 0.9, a + (h() - 0.5) * 0.7, t, 1.2 + 1.6 * q + 1.9 * (j / n) + (h() - 0.5) * 1.2 - Math.cos(a) * -0.5); }
    }
    return C;
  }
  function chargerGrappes(mx, gl, img, mat) {
    var n = GRAPPES.length, l = 256, k, c, C, d, tg = mx.tableau({ l: l, h: l, n: n, niveaux: 7, interne: gl.SRGB8_ALPHA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true, aniso: 2 });
    for (k = 0; k < n; k++) {
      c = mat.arbres.cases[GRAPPES[k]].vues[0]; C = grappe(img, c, GRAPPES[k], k, l, GRAPPES[k] === 'r-bougain' ? mat.arbres.cases['r-agrume'].vues[0] : null);
      d = etaler(C, l, l); tg.envoyer(k, new Uint8Array(d.buffer), 0);
    }
    tg.mipmaps();
    return tg;
  }
  /* enseignes peintes (24), noms de villages (8), noms des missions (32) : cases de 256 × 40 */
  var FONDS = ['#7a2f22', '#e9dfc8', '#1f3b57', '#335c43', '#f0e6cc', '#8a3b32', '#2c2c30', '#28503c', '#1e4d6b', '#4a3524', '#a83a2a', '#e6d6b0', '#d8c79a', '#c28a2e', '#3a3f45', '#f2ead2', '#5a2a24', '#2a6a86', '#ece7dc', '#7c3a4e', '#d9a23c', '#4d3a2a', '#26313c', '#f0dcd2'];
  function ecrire(x, k, texte, fond, encre, police, taille) {
    var X = (k % 4) * 256, Y = Math.floor(k / 4) * 40, t = taille;
    x.clearRect(X, Y, 256, 40); if (fond) { x.fillStyle = fond; x.fillRect(X, Y, 256, 40); }
    x.fillStyle = encre; x.textAlign = 'center'; x.textBaseline = 'middle';
    do { x.font = police.replace('$', t); t--; } while (x.measureText(texte).width > 240 && t > 8);
    x.save(); x.beginPath(); x.rect(X, Y, 256, 40); x.clip(); x.fillText(texte, X + 128, Y + 21); x.restore();
  }
  function enseignes(THREE, villages) {
    var C = toile(1024, 640), x = C.getContext('2d'), k, f, clair, P = ['italic 600 $px Georgia, "Times New Roman", serif', '700 $px "Avenir Next Condensed", "Arial Narrow", Arial, sans-serif', '600 $px "Gill Sans", "Trebuchet MS", sans-serif', '700 $px Georgia, "Times New Roman", serif'];
    for (k = 0; k < 24; k++) { f = FONDS[k]; clair = parseInt(f.slice(1, 3), 16) + parseInt(f.slice(3, 5), 16) > 330; ecrire(x, k, k % 4 === 1 ? ENSEIGNES[k].toUpperCase() : ENSEIGNES[k], f, clair ? ['#7a2f22', '#1f3b57', '#335c43', '#3a2a20'][k % 4] : ['#f3e6c6', '#ffffff', '#f0d9a0', '#f6efe0'][(k >> 1) % 4], P[(k * 7 + 1) % 4], 27); x.strokeStyle = clair ? 'rgba(60,40,30,.45)' : 'rgba(255,240,205,.45)'; x.lineWidth = 1.5; x.strokeRect((k % 4) * 256 + 4.5, Math.floor(k / 4) * 40 + 4.5, 247, 31); }
    for (k = 0; k < 8; k++) if (villages[k]) ecrire(x, 24 + k, villages[k], null, '#101010', '700 $px "Helvetica Neue", Arial, sans-serif', 28);
    var t = new THREE.CanvasTexture(C); t.flipY = false; t.premultiplyAlpha = true; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true;
    var noms = [], tour2 = 0;
    return { tex: t, village: function (k2) { if (k2 < 8) { ecrire(x, 24 + k2, villages[k2], null, '#101010', '700 $px "Helvetica Neue", Arial, sans-serif', 28); t.needsUpdate = true; } }, nom: function (texte) { var i = noms.indexOf(texte); if (i >= 0) return 32 + i; i = noms.length < 32 ? noms.length : (tour2 = (tour2 + 1) % 32); noms[i] = texte; ecrire(x, 32 + i, texte, null, '#ffffff', '700 $px "Avenir Next", "Trebuchet MS", sans-serif', 30); t.needsUpdate = true; return 32 + i; } };
  }

  /* ---------- silhouettes : chaque modèle photographié sous quelques angles, couleur puis normales et creux */
  function couchesSilh() { var e, n = 0, l = []; for (e = 0; e < ESSENCES.length; e++) { l.push(n); n += VARIANTES[e] * VUES[e]; } l.push(n); return l; }
  function cuire(o) {
    var THREE = o.THREE, R = o.renderer, gl = R.getContext(), Q = o.Q, D = couchesSilh(), n = D[ESSENCES.length], sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100), e, v, w, p, M, g, i, P, N, U, E2;
    var U0 = { mGrain: o.grain, uGrappes: { value: o.grappes.tex }, uEcorce: { value: o.ecorces }, uPasse: { value: 0 } };
    var mat = new THREE.ShaderMaterial({ uniforms: U0, vertexShader: CUIT_V, fragmentShader: CUIT_F, side: THREE.DoubleSide, blending: THREE.NoBlending, toneMapped: false }), mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); mesh.frustumCulled = false; sc.add(mesh);
    var tailles = [Q.sil, Q.silN], tabs = tailles.map(function (t) { return o.mx.tableau({ l: t, h: t, n: n, niveaux: t >= 128 ? 5 : 4, interne: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true, aniso: 2 }); });
    var gros = tailles.map(function (t) { return new THREE.WebGLRenderTarget(t * 3, t * 3, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }); }), petit = tailles.map(function (t) { return new THREE.WebGLRenderTarget(t, t, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: false }); });
    var uI = { value: null }, red = new THREE.ShaderMaterial({ uniforms: { uImage: uI, uPasse: { value: 0 } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: REDUIT_F, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false }), sc2 = new THREE.Scene(), tr = new THREE.BufferGeometry(); tr.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    var plein = new THREE.Mesh(tr, red); plein.frustumCulled = false; sc2.add(plein);
    var avant = R.getRenderTarget(), coul = new THREE.Color(), al = R.getClearAlpha(), auto = R.autoClear, omb = R.shadowMap.autoUpdate, ess = []; R.getClearColor(coul); R.setClearColor(0x000000, 0); R.autoClear = true; R.shadowMap.autoUpdate = false;
    for (e = 0; e < ESSENCES.length; e++) {
      var demi = 0, cime = 0; for (v = 0; v < VARIANTES[e]; v++) { M = o.modeles[e][v]; demi = Math.max(demi, M.rayon / M.haut); cime = Math.max(cime, M.cime / M.haut); }
      demi *= 1.02; cime *= 1.02; ess[e] = [demi, -0.015, cime, D[e], VUES[e]];
      for (v = 0; v < VARIANTES[e]; v++) {
        M = o.modeles[e][v]; g = new THREE.BufferGeometry(); N = new Float32Array(M.n * 4); U = new Float32Array(M.n * 4); E2 = new Float32Array(M.n).fill(e);
        for (i = 0; i < M.n; i++) { N[i * 4] = M.N[i * 3]; N[i * 4 + 1] = M.N[i * 3 + 1]; N[i * 4 + 2] = M.N[i * 3 + 2]; U[i * 4] = M.U[i * 2]; U[i * 4 + 1] = M.U[i * 2 + 1]; U[i * 4 + 2] = M.K[i * 2] * 16 + M.K[i * 2 + 1] * (M.K[i * 2] > 0.5 && M.K[i * 2] < 2.5 ? 1 : 0); U[i * 4 + 3] = M.A[i]; }
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M.P), 3)); g.setAttribute('aN2', new THREE.BufferAttribute(N, 4)); g.setAttribute('aU2', new THREE.BufferAttribute(U, 4)); g.setAttribute('aE', new THREE.BufferAttribute(E2, 1)); g.setIndex(M.I); mesh.geometry = g;
        for (w = 0; w < VUES[e]; w++) {
          i = w / VUES[e] * Math.PI * 2; cam.left = -demi * M.haut; cam.right = demi * M.haut; cam.top = (cime + 0.015) * M.haut / 2; cam.bottom = -cam.top; cam.position.set(Math.cos(i) * 40, (cime - 0.015) * M.haut / 2, Math.sin(i) * 40); cam.up.set(0, 1, 0); cam.lookAt(0, cam.position.y, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
          for (p = 0; p < 2; p++) {
            U0.uPasse.value = p; R.setRenderTarget(gros[p]); R.render(sc, cam); uI.value = gros[p].texture; R.setRenderTarget(petit[p]); R.render(sc2, cam);
            R.state.activeTexture(gl.TEXTURE0); R.state.bindTexture(gl.TEXTURE_2D_ARRAY, R.properties.get(tabs[p].tex).__webglTexture); gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, D[e] + v * VUES[e] + w, 0, 0, tailles[p], tailles[p]); R.state.unbindTexture();
          }
        }
        g.dispose();
      }
    }
    tabs[0].mipmaps(); tabs[1].mipmaps(); R.setRenderTarget(avant); R.setClearColor(coul, al); R.autoClear = auto; R.shadowMap.autoUpdate = omb;
    gros.concat(petit).forEach(function (x) { x.dispose(); }); mat.dispose(); red.dispose(); tr.dispose();
    return { c: tabs[0], n: tabs[1], ess: ess };
  }

  /* ---------- lampadaires des rues de ville
     Le relevé n’en connaît que quelques centaines. completer(cle, H, r, aire) ajoute au paquet du secteur ceux qui manquent, un tous les trente mètres le
     long des rues de ville. À appeler une fois, AVANT que la route, le paysage et la rue ne reçoivent ce paquet : ainsi le mât, sa lumière au sol
     et son choc sont les mêmes pour tous. */
  function rangeeLampes(r) {
    if (r._lampesVille) return r._lampesVille;
    var R = r.reseau, B0 = r.brut, idx = r.index, z0 = idx.zone, SEC = idx.secteur || 2048, l = {}, vus = {}, s = r.nouveau(), s2 = r.nouveau(), t, u, long, pas = 30, k, c, i, j, x, z, y, ok, L, a, w, v, nx, nz, cle, note, best, cote, m2;
    function trop(x2, z2, d) { var p, q, m, g; for (p = Math.floor(z2 / 24) - 1; p <= Math.floor(z2 / 24) + 1; p++) for (q = Math.floor(x2 / 24) - 1; q <= Math.floor(x2 / 24) + 1; q++) { m = vus[q + '_' + p]; if (m) for (g = 0; g < m.length; g += 2) if ((m[g] - x2) * (m[g] - x2) + (m[g + 1] - z2) * (m[g + 1] - z2) < d * d) return true; } return false; }
    for (t = 0; t < R.nb.length; t++) {
      long = (R.nb[t] - 1) * B0.pas[t]; if (long < 22) continue; k = Math.max(1, Math.round((long - 14) / pas));
      for (i = 0; i < k; i++) {
        u = 7 + (long - 14) * (i + 0.5) / k; r.lire(t, u, s); if (!(s.dr & VILLE) || (s.dr & TUNNEL)) continue;
        for (c = 0, best = 0, cote = 0; c < 2; c++) { a = c ? s.ad : s.ag; v = c ? s.bd : s.bg; note = v === 11 || v === 8 ? 0 : a >= 1.0 ? 3 : v === 9 ? 1.2 : v === 7 ? ((c ? s.hd : s.hg) < 3.2 ? 0.8 : 0) : 1.5; if (note && (t & 1) === c) note += 0.4; if (note > best) { best = note; cote = c ? 1 : -1; } }
        if (!cote) continue;
        a = cote > 0 ? s.ad : s.ag; m2 = a >= 1 ? 0 : (cote > 0 ? s.bd : s.bg) === 9 ? 2 : 1; w = (cote > 0 ? s.ld : s.lg) + (m2 === 0 ? 0.5 : m2 === 2 ? a : a + ((cote > 0 ? s.bd : s.bg) === 7 ? 0.6 : 0.35)); L = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1; nx = -s.tz / L * cote; nz = s.tx / L * cote;
        for (j = 0, ok = false; j < 3 && !ok; j++) {            // une porte, un croisement : un peu plus loin
          x = s.x + nx * w; z = s.z + nz * w; ok = !trop(x, z, 19); if (ok && r.proche(x, z, s.y + 0.5, s2)) { a = Math.abs(s2.d) - (s2.d > 0 ? s2.ld : s2.lg); if (a < 0.3) ok = false; }
          if (!ok) { r.lire(t, Math.min(long - 6, u + 4 * (j + 1)), s); a = cote > 0 ? s.ad : s.ag; m2 = a >= 1 ? 0 : (cote > 0 ? s.bd : s.bg) === 9 ? 2 : 1; w = (cote > 0 ? s.ld : s.lg) + (m2 === 0 ? 0.5 : m2 === 2 ? a : a + 0.45); L = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1; nx = -s.tz / L * cote; nz = s.tx / L * cote; }
        }
        if (!ok) continue; a = cote > 0 ? s.ad : s.ag; y = s.y + (a >= 1 ? 0.12 : -0.1);
        r.sol(x, z, s.y + 1, s2); if (s2.y === s2.y && Math.abs(s2.y - s.y) < 1.2) y = s2.y;
        cle = Math.floor((x - z0.x0) / SEC) + '_' + Math.floor((z - z0.z0) / SEC); (l[cle] = l[cle] || []).push(x, y, z, Math.atan2(-nx, nz), m2 === 2 ? 2 : s.lg + s.ld < 5.6 ? 1 : 0);
        j = Math.floor(x / 24) + '_' + Math.floor(z / 24); (vus[j] = vus[j] || []).push(x, z);
      }
    }
    r._lampesVille = l; return l;
  }
  /*
   * Le relevé donne parfois à une cage d’escalier ou à un appentis la hauteur de la falaise ou de l’arbre d’à côté : une tour aveugle de 18 m sur 14 m². Un bâtiment plus élancé que
   * nature (moins de 70 m², plus haut que 1,8 fois son côté) redescend à 1,3 fois son côté, ou au faîte du plus haut voisin qu’il touche. Églises, clochers et tours restent.
   */
  function raccourcir(H) {
    var n = H.ns.length, P = new Float32Array(n * 4), i, j, k, a, o = 0, d0, x, z, u, w, ha, c, h, m, b, touche, nb = 0;
    if (!H.st) return 0;
    for (i = 0; i < n; i++) {
      x = H.bx[i]; z = H.bz[i]; b = i * 4; P[b] = P[b + 1] = x; P[b + 2] = P[b + 3] = z;
      for (j = 1; j < H.ns[i]; j++, o++) { x += H.dx[o]; z += H.dz[o]; if (x < P[b]) P[b] = x; else if (x > P[b + 1]) P[b + 1] = x; if (z < P[b + 2]) P[b + 2] = z; else if (z > P[b + 3]) P[b + 3] = z; }
    }
    for (i = 0, o = 0; i < n; i++) {
      d0 = o; o += H.ns[i] - 1; h = H.bh[i] * 0.1; if (h <= 6 || H.st[i] === 5 || H.st[i] === 6) continue;
      b = i * 4; if ((P[b + 1] - P[b]) * (P[b + 3] - P[b + 2]) > 200 * 1024) continue;
      for (a = 0, x = z = 0, j = d0; j < o; j++) { u = x + H.dx[j]; w = z + H.dz[j]; a += x * w - u * z; x = u; z = w; }
      a = Math.abs(a) / 2048; c = Math.sqrt(a); if (a >= 70 || h <= 1.8 * c) continue;
      for (ha = 0, touche = false, k = 0; k < n; k++) if (k !== i && P[k * 4] < P[b + 1] + 32 && P[k * 4 + 1] > P[b] - 32 && P[k * 4 + 2] < P[b + 3] + 32 && P[k * 4 + 3] > P[b + 2] - 32) { if (H.st[k] === 5 || H.st[k] === 6) touche = true; m = H.bh[k] * 0.1 + (H.bp[k] - H.bp[i]) * 0.05 + 0.3; if (m > ha && (H.ns[k] > 0)) ha = m; }
      if (touche) continue;
      m = Math.max(3.2, 1.3 * c, ha); if (m < h) { H.bh[i] = Math.round(m * 10); nb++; }
    }
    return nb;
  }
  /* Le phare du cap Ferrat, à la pointe, manque au relevé ; une rue, un belvédère et une mission portent son nom. Une tour de 34 m dont le pied est à 36 m, à sa place : aveugle de loin, avec un toit à elle. */
  var TT_PHARE = 3, PHARE = { x: 10172, z: -2318, sol: 36, haut: 34, rayon: 3.2 };
  function ajouterPhare(H, ox, oz, SEC) {
    var X = [], Z = [], i, a, x = PHARE.x - ox, z = PHARE.z - oz; if (x < 8 || z < 8 || x > SEC - 8 || z > SEC - 8) return;
    function plus(c, l) { var t = new H[c].constructor(H[c].length + l.length); t.set(H[c]); t.set(l, H[c].length); H[c] = t; }
    for (i = 0; i < 8; i++) { a = (i + 0.5) * Math.PI / 4; X.push(Math.round((x + Math.cos(a) * PHARE.rayon) * 32)); Z.push(Math.round((z + Math.sin(a) * PHARE.rayon) * 32)); }
    plus('ns', [8]); plus('bx', [X[0]]); plus('bz', [Z[0]]); for (i = 1; i < 8; i++) { plus('dx', [X[i] - X[i - 1]]); plus('dz', [Z[i] - Z[i - 1]]); }
    plus('bp', [(PHARE.sol + 20) * 20]); plus('bh', [PHARE.haut * 10]); plus('cf', [61308]); plus('ct', [19340]); plus('st', [6]); plus('tt', [TT_PHARE]); plus('rz', [4]); plus('gr', [9]);
  }
  /* rend une fonction : de combien une saillie du mur a → b, de normale n, de pied y et de sommet cime, peut s’avancer sans passer au-dessus d’un bitume (e), et jusqu’à quelle altitude il faut s’y tenir (y) */
  function degagement(r, X0, Z0) {
    var L = { e: 9, y: -1e9 }, k = { t: -1, i: 0 }, s = r.nouveau();
    return function (xa, za, xb, zb, nx, nz, y, cime) {
      var l = Math.sqrt((xb - xa) * (xb - xa) + (zb - za) * (zb - za)), n = Math.max(1, Math.ceil(l / 1.5)), i, j, e, x, z, h, vu; L.e = 9; L.y = -1e9; if (!(cime > y)) cime = y;
      for (i = 0; i <= n; i++) {
        x = xa + (xb - xa) * i / n + X0; z = za + (zb - za) * i / n + Z0;
        /* la rue passe parfois bien plus haut que le pied de la maison : on la cherche depuis la cime, puis au-dessous, aussi loin du mur que va la plus grande saillie */
        for (h = cime, j = 0; j < 3 && h > y - 2; j++, h = vu - 3) {
          for (e = 1.8, vu = 1e9; e > 0; e -= 0.9) { k.t = -1; r.sol(x + nx * e, z + nz * e, h + 0.8, s, k); vu = Math.min(vu, s.y); if (s.type === 'chaussee' && !s.tunnel) break; }
          if (e < 0.1) continue; vu = s.y;
          for (e = 0; e < 1.8; e += 0.15) { k.t = -1; r.sol(x + nx * e, z + nz * e, vu + 0.8, s, k); if (s.type === 'chaussee' && !s.tunnel) { L.e = Math.min(L.e, Math.max(0, e - 0.15)); L.y = Math.max(L.y, s.y + 3.75); break; } }
        }
      }
      return L;
    };
  }
  /*
   * Le relevé plante tout panneau à quarante-cinq centimètres du bitume, quoi qu’il y ait là. Quand sa plaque mord sur une chaussée ou
   * s’enfonce dans un mur, on le range : au large du bitume s’il suffit, sinon un peu plus loin sur le même bord, là où il tient et se lit.
   * GLISSE : de combien chaque sorte peut avancer ou reculer (m) ; un chevron sans place disparaît, ses voisins suffisent au virage.
   * Les autres, au ras d’un mur sans nulle part où aller, passent en potence au-dessus du gabarit : sorte + 32 si le mur est à leur gauche, + 64 à leur droite.
   */
  var GLISSE = [40, 40, 40, 30, 30, 30, 12, 12, 70, 70, 20, 30, 20, 40, 20, 3];
  function rangerPanneaux(H, r, ox, oz) {
    var s = r.nouveau(), s2 = r.nouveau(), k = { t: -1, i: 0 }, j, i, p, dm, x, z, y, cote, t, u, e, w, a, b, haut, long, u2, d2, dy, cap, l;
    function libre(x2, z2, y2, c, m) { for (var q = -1; q < 2; q++) { k.t = -1; r.sol(x2 + Math.cos(c) * m * q, z2 + Math.sin(c) * m * q, y2 + 0.6, s2, k); if (s2.type === 'chaussee' && Math.abs(s2.y - y2) < 1.6) return false; } return true; }
    function bord(d) { var g = d > 0; w = g ? s.ld : s.lg; a = g ? s.ad : s.ag; b = g ? s.bd : s.bg; haut = b === 7 || b === 8 || b === 9 || b === 11; }
    for (j = 0; j < H.ox.length; j++) {
      if (H.ot[j] !== O_PANNEAU) continue; p = H.op[j]; dm = p === 8 || p === 9 ? 0.87 : p === 6 ? 0.42 : p > 2 && p < 12 ? 0.49 : 0.38;
      x = ox + H.ox[j] / 32; z = oz + H.oz[j] / 32; y = H.oy[j] * 0.05 - 20; cap = H.oc[j] * Math.PI / 128; k.t = -1;
      if (!r.proche(x, z, y + 1, s, k) || Math.abs(s.y - y) > 1.5) continue;
      bord(s.d); e = Math.abs(s.d) - w; if ((e < 0 || e - dm > -0.03) && libre(x, z, y, cap, dm) && !(haut && e < a + 0.8 && e + dm > a + 0.06)) continue;
      cote = s.d > 0 ? 1 : -1; t = s.t; u = s.u; dy = y - s.y - s.d * s.devers; cap = H.oc[j] - s.cap * 128 / 180; long = (r.reseau.nb[t] - 1) * r.brut.pas[t]; l = GLISSE[p];
      for (i = 0, u2 = 0; i <= l; i++) {
        u2 = u + (i & 1 ? (i + 1) / 2 : -i / 2) * (l > 12 ? 2 : 1); if (u2 < 2 || u2 > long - 2) continue; r.lire(t, u2, s); bord(cote); if ((s.dr & TUNNEL) || a < (haut ? 2 * dm + 0.1 : dm > 0.6 && b > 2 ? 1.55 : 0.25)) continue;
        d2 = cote * (w + dm + 0.06); e = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1; x = s.x - s.tz / e * d2; z = s.z + s.tx / e * d2; y = s.y + d2 * s.devers + dy;
        if (x < ox || z < oz || x > ox + 2047.9 || z > oz + 2047.9 || !libre(x, z, y, (cap + s.cap * 128 / 180) * Math.PI / 128, dm)) continue;
        for (b = 0; b < H.ox.length; b++) if (b !== j && Math.pow(H.ox[b] / 32 + ox - x, 2) + Math.pow(H.oz[b] / 32 + oz - z, 2) < 1.4) break; if (b < H.ox.length) continue;
        break;
      }
      if (i <= l) { H.ox[j] = Math.round((x - ox) * 32); H.oz[j] = Math.round((z - oz) * 32); H.oy[j] = Math.round((y + 20) / 0.05); H.oc[j] = Math.round(cap + s.cap * 128 / 180) & 255; }
      else if (p === 15 || r.lire(t, u, s).dr & TUNNEL) H.oy[j] = 0;
      else {
        r.lire(t, u, s); bord(cote); e = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1; d2 = cote * (haut ? w + a - dm - 0.03 : w + dm + 0.04); H.ox[j] = Math.round((s.x - s.tz / e * d2 - ox) * 32); H.oz[j] = Math.round((s.z + s.tx / e * d2 - oz) * 32);
        if (haut) { cap = H.oc[j] * Math.PI / 128; H.op[j] = p + (cote * (s.tz * Math.cos(cap) - s.tx * Math.sin(cap)) > 0 ? 32 : 64); H.oy[j] = Math.round((s.y + d2 * s.devers + 22.25) / 0.05); }
      }
    }
  }
  /* scooters, tables, bancs et lanternes : ce qui dépasse sur le bitume recule, ce qui entre dans le mur ou la façade avance, au plus près et de deux mètres au plus ; sans la place de se
     tenir de travers, un scooter ou une table fait un quart de tour ; s’il n’y en a pas davantage, il s’efface. Emprise dans leur repère : [gauche, droite, derrière, devant] */
  var EMPRISES = { 0: [-0.27, 0.27, 0, 0.78], 3: [-0.9, 0.9, -0.3, 0.3], 12: [-1, 2, -1.8, 0.9], 17: [-0.34, 0.34, -0.9, 0.9] };
  function ecarterMobilier(H, r, ox, oz) {
    var s = r.nouveau(), s2 = r.nouveau(), k = { t: -1, i: 0 }, pres = [], j, i, g, x, z, y, c, e, nx, nz, quarts, q, libre;
    function gene(px, pz) {                                       // ce point : au-dessus du bitume, ou dans ce qui borde la rue (mur, rocher, façade)
      k.t = -1; r.sol(px, pz, y + 0.6, s2, k); if (s2.type === 'chaussee' && Math.abs(s2.y - y) < 1.6) return true;
      if (H.ot[j] === O_LAMPE || !r.proche(px, pz, y + 0.5, s2) || Math.abs(s2.y - y) > 1.6) return false;
      var b = s2.d > 0 ? s2.bd : s2.bg, m = Math.abs(s2.d) - (s2.d > 0 ? s2.ld + s2.ad : s2.lg + s2.ag); return b > 6 && b < 10 && m > 0.02 && m < 1.9;
    }
    function heurte(px, pz) {                                     // … ou dans l’emprise d’un voisin
      for (var a = 0, b, h, co, si, dx, dz, u, v; a < pres.length; a++) {
        b = pres[a]; h = EMPRISES[H.ot[b]] || EMPRISES[0]; co = Math.cos(H.oc[b] * Math.PI / 128); si = Math.sin(H.oc[b] * Math.PI / 128); dx = px - ox - H.ox[b] / 32; dz = pz - oz - H.oz[b] / 32;
        u = -dx * co - dz * si; v = dx * si - dz * co; if (u > h[0] && u < h[1] && v > h[2] && v < h[3]) return true;
      }
      return false;
    }
    function pris(x2, z2) {
      for (var a = 0, u, v, px, pz; a < 9; a++) {
        u = g[0] + (g[1] - g[0]) * (a % 3) / 2; v = g[2] + (g[3] - g[2]) * Math.floor(a / 3) / 2; px = x2 - Math.cos(c) * u + Math.sin(c) * v; pz = z2 - Math.sin(c) * u - Math.cos(c) * v;
        if (gene(px, pz) || heurte(px, pz)) return true;
      }
      return false;
    }
    for (j = 0; j < H.ox.length; j++) {
      g = EMPRISES[H.ot[j]]; if (!g || (H.ot[j] === O_LAMPE && H.op[j] !== 1)) continue; pres.length = 0;
      x = ox + H.ox[j] / 32; z = oz + H.oz[j] / 32; y = H.oy[j] * 0.05 - 20; c = H.oc[j] * Math.PI / 128; k.t = -1; if (!r.proche(x, z, y + 1, s, k) || !pris(x, z)) continue;
      e = (Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1) * (s.d > 0 ? 1 : -1); nx = -s.tz / e; nz = s.tx / e; quarts = H.ot[j] === O_LAMPE || H.ot[j] === 3 ? 1 : 3;
      for (i = 0; i < H.ox.length; i++) if (i !== j && H.oy[i] && Math.abs(H.ox[i] - H.ox[j]) < 192 && Math.abs(H.oz[i] - H.oz[j]) < 192) pres.push(i);
      for (q = 0, libre = false; q < quarts && !libre; q++) {
        c = (H.oc[j] + (q === 1 ? 64 : q ? -64 : 0)) * Math.PI / 128;
        for (i = 0; i < 27 && !libre; i++) { e = (i & 1 ? 1 : -1) * ((i + 1) >> 1) * 0.15; libre = !pris(x + nx * e, z + nz * e); }
      }
      if (libre) { H.ox[j] = Math.round((x + nx * e - ox) * 32); H.oz[j] = Math.round((z + nz * e - oz) * 32); H.oc[j] = Math.round(c * 128 / Math.PI) & 255; } else H.oy[j] = 0;
    }
  }
  /* tunnels : rien dedans, rien devant les bouches. Calculé une fois par réseau, dans le repère de la zone */
  function sousTerre(r) {
    if (r._sousTerre) return r._sousTerre;
    var R = r.reseau, B0 = r.brut, X0 = r.index.zone.x0, Z0 = r.index.zone.z0, souter = {}, BO = [], s1 = r.nouveau(), ecart = { x: 0, z: 0 };
    (function () {
      var t, a, p, w, q, l = PAY.bouches(r), x, z, tx, tz;
      for (t = 0; t < R.nb.length; t++) for (p = B0.debut[t]; p < B0.debut[t + 1]; p++) if (R.dr[p] & TUNNEL) { r.lire(t, (p - B0.debut[t]) * B0.pas[t], s1); w = Math.max(s1.lg + s1.ag, s1.ld + s1.ad) + 0.9; x = B0.x[p] - X0; z = B0.z[p] - Z0; q = Math.floor(x / 64) + '_' + Math.floor(z / 64); (souter[q] = souter[q] || []).push(x, z, B0.y[p], w); }
      for (a = 0; a < l.length; a++) { p = l[a].i; q = p - B0.debut[l[a].t]; r.lire(l[a].t, q * B0.pas[l[a].t], s1); tx = s1.tx * l[a].s; tz = s1.tz * l[a].s; w = Math.sqrt(tx * tx + tz * tz) || 1; BO.push(B0.x[p] - X0, B0.z[p] - Z0, B0.y[p], tx / w, tz / w, Math.max(s1.lg + s1.ag, s1.ld + s1.ad) + 1.5); }
    })();
    /* dans l’emprise d’une bouche, et jusqu’à « long » mètres devant (26 d’ordinaire) ? */
    function devantBouche(x, z, y, ray, long) { var j, dx, dz, a, c; for (j = 0; j < BO.length; j += 6) { dx = x - BO[j]; dz = z - BO[j + 1]; if (dx * dx + dz * dz > 1600) continue; a = dx * BO[j + 3] + dz * BO[j + 4]; c = Math.abs(dx * BO[j + 4] - dz * BO[j + 3]); if (a > -7 - ray && a < (long || 26) && c < BO[j + 5] + ray && y < BO[j + 2] + 9) return true; } return false; }
    /* une maison ne gêne une bouche que là où se dresse son mur ; plus loin, seulement si elle est sur la route */
    function murDevant(x, z, y) { return devantBouche(x, z, y, 0, 1.5) || (devantBouche(x, z, y, 0) && !!r.proche(x + X0, z + Z0, y + 1, s1) && !(s1.dr & TUNNEL) && Math.abs(s1.d) < (s1.d > 0 ? s1.ld + s1.ad : s1.lg + s1.ag) - 0.3); }
    function plancherDe(X, Z, cx, cz, ray, pied) {               // altitude au-dessous de laquelle ce bâtiment entrerait dans un tunnel
      var a, c, l, j, h = -1e9, d; for (c = Math.floor((cz - ray - 8) / 64); c <= Math.floor((cz + ray + 8) / 64); c++) for (a = Math.floor((cx - ray - 8) / 64); a <= Math.floor((cx + ray + 8) / 64); a++) { l = souter[a + '_' + c]; if (l) for (j = 0; j < l.length; j += 4) { if (pied > l[j + 2] + 6.6) continue; d = pres(X, Z, l[j], l[j + 1]); if (d < l[j + 3] && l[j + 2] + 6.6 > h) h = l[j + 2] + 6.6; } } return h;
    }
    /* un mur mord dans un tunnel sans que la maison soit dessus : on la pousse de côté (quatre mètres au plus) */
    function pousser(c, cx, cz, ray, pied) {
      var fois, a, e, l, j, q, n = c.X.length, d, t, dx, dz, m, px, pz, pi, vx, vz; ecart.x = ecart.z = 0;
      for (fois = 0; fois < 4; fois++) {
        pi = 0.02; vx = vz = 0;
        for (e = Math.floor((cz - ray - 12) / 64); e <= Math.floor((cz + ray + 12) / 64); e++) for (a = Math.floor((cx - ray - 12) / 64); a <= Math.floor((cx + ray + 12) / 64); a++) {
          l = souter[a + '_' + e]; if (l) for (j = 0; j < l.length; j += 4) {
            if (pied > l[j + 2] + 6.6) continue; if (dedans(c.X, c.Z, l[j], l[j + 1])) return false;
            for (q = 0, t = n - 1, m = 1e9; q < n; t = q++) { dx = c.X[q] - c.X[t]; dz = c.Z[q] - c.Z[t]; d = borne(((l[j] - c.X[t]) * dx + (l[j + 1] - c.Z[t]) * dz) / (dx * dx + dz * dz || 1), 0, 1); dx = c.X[t] + dx * d - l[j]; dz = c.Z[t] + dz * d - l[j + 1]; d = dx * dx + dz * dz; if (d < m) { m = d; px = dx; pz = dz; } }
            m = Math.sqrt(m) || 0.01; if (l[j + 3] - m > pi) { pi = l[j + 3] - m; vx = px / m; vz = pz / m; }
          }
        }
        if (pi <= 0.02) return fois > 0;
        pi += 0.05; ecart.x += vx * pi; ecart.z += vz * pi; if (ecart.x * ecart.x + ecart.z * ecart.z > 16) return false;
        for (q = 0; q < n; q++) { c.X[q] += vx * pi; c.Z[q] += vz * pi; }
      }
      return false;
    }
    function pres(X, Z, x, z) { if (dedans(X, Z, x, z)) return 0; var j, q, n = X.length, m = 1e9, dx, dz, t; for (j = 0, q = n - 1; j < n; q = j++) { dx = X[j] - X[q]; dz = Z[j] - Z[q]; t = borne(((x - X[q]) * dx + (z - Z[q]) * dz) / (dx * dx + dz * dz || 1), 0, 1); dx = X[q] + dx * t - x; dz = Z[q] + dz * t - z; m = Math.min(m, dx * dx + dz * dz); } return Math.sqrt(m); }
    /* une galerie passe-t-elle dans la case de ce point, ou dans une case voisine ? */
    function proche(x, z, ray) { for (var c = Math.floor((z - ray) / 64); c <= Math.floor((z + ray) / 64); c++) for (var a = Math.floor((x - ray) / 64); a <= Math.floor((x + ray) / 64); a++) if (souter[a + '_' + c]) return true; return false; }
    return r._sousTerre = { ecart: ecart, proche: proche, devantBouche: devantBouche, murDevant: murDevant, plancherDe: plancherDe, pousser: pousser };
  }
  /* Une maison qui mord à peine dans une galerie est poussée de côté. Celle qu’une galerie traverse, ou qui boucherait une entrée de tunnel, n’est pas dessinée :
     sa hauteur devient nulle, tout en bas, pour que l’on ne heurte pas non plus son mur */
  function rangerMaisons(H, r, ox, oz) {
    var U = sousTerre(r), n = H.ns.length, i, j, k, o = 0, d0, x, z, x0, x1, z0, z1, c, d, ray, pied, haut, h, cache;
    ox -= r.index.zone.x0; oz -= r.index.zone.z0;
    for (i = 0; i < n; i++) {
      d0 = o; x = x0 = x1 = H.bx[i]; z = z0 = z1 = H.bz[i];
      for (j = 1; j < H.ns[i]; j++, o++) { x += H.dx[o]; z += H.dz[o]; if (x < x0) x0 = x; else if (x > x1) x1 = x; if (z < z0) z0 = z; else if (z > z1) z1 = z; }
      ray = Math.sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0)) / 64; if (!U.proche(ox + (x0 + x1) / 64, oz + (z0 + z1) / 64, ray + 40)) continue;
      x = ox + H.bx[i] / 32; z = oz + H.bz[i] / 32; c = { X: [x], Z: [z] }; for (j = d0; j < o; j++) { x += H.dx[j] / 32; z += H.dz[j] / 32; c.X.push(x); c.Z.push(z); }
      x = ox + (x0 + x1) / 64; z = oz + (z0 + z1) / 64; pied = H.bp[i] * 0.05 - 20; haut = H.bh[i] * 0.1;
      d = { X: c.X.slice(), Z: c.Z.slice() };
      if (U.pousser(d, x, z, ray, pied)) { c = d; H.bx[i] = Math.max(0, Math.min(65535, H.bx[i] + Math.round(U.ecart.x * 32))); H.bz[i] = Math.max(0, Math.min(65535, H.bz[i] + Math.round(U.ecart.z * 32))); x += U.ecart.x; z += U.ecart.z; }
      h = U.plancherDe(c.X, c.Z, x, z, ray, pied); cache = h > pied && pied + haut - h < 2.2; if (h > pied) pied = h;
      for (j = 0; j < c.X.length && !cache; j++) { k = (j + 1) % c.X.length; cache = U.murDevant(c.X[j], c.Z[j], pied) || U.murDevant((c.X[j] + c.X[k]) / 2, (c.Z[j] + c.Z[k]) / 2, pied); }
      if (cache) H.bp[i] = H.bh[i] = 0;
    }
  }
  /* la dalle où se joue une mission (aire : x, z, cap, long, large) : la maison qui y mord s’efface de même */
  function degagerAire(H, ox, oz, L) {
    var fx = Math.sin(L.cap * Math.PI / 180), fz = -Math.cos(L.cap * Math.PI / 180), i, j, o = 0, x, z, u, w, u0, u1, w0, w1;
    for (i = 0; i < H.ns.length; i++) {
      x = ox + H.bx[i] / 32 - L.x; z = oz + H.bz[i] / 32 - L.z; u0 = u1 = x * fx + z * fz; w0 = w1 = z * fx - x * fz;
      for (j = 1; j < H.ns[i]; j++, o++) { x += H.dx[o] / 32; z += H.dz[o] / 32; u = x * fx + z * fz; w = z * fx - x * fz; if (u < u0) u0 = u; else if (u > u1) u1 = u; if (w < w0) w0 = w; else if (w > w1) w1 = w; }
      if (u0 < L.long / 2 && u1 > -L.long / 2 && w0 < L.large / 2 && w1 > -L.large / 2) H.bp[i] = H.bh[i] = 0;
    }
  }
  function completer(cle, H, r, aire) {
    if (!H || !H.ox || H.completee) return H; H.completee = true;
    var l = rangeeLampes(r)[cle], q = cle.split('_'), idx = r.index, SEC = idx.secteur || 2048, ox = idx.zone.x0 + q[0] * SEC, oz = idx.zone.z0 + q[1] * SEC, A = [], i, j, k, n, a, X, Z, x, z, d, w, ok, N, ex, ez, nx, px = 0, pz = 0, cp = 0, M = H.ox.length, PO = [];
    if (H.ns && H.bh) { raccourcir(H); rangerMaisons(H, r, ox, oz); if (aire) degagerAire(H, ox, oz, aire); ajouterPhare(H, ox, oz, SEC); }
    rangerPanneaux(H, r, ox, oz); ecarterMobilier(H, r, ox, oz); if (!l) return H;
    /* on ne déplie que les maisons (boîte élargie d’un mètre et demi) et les objets (à vingt mètres) qui touchent une lampe à poser : une grille de 32 m les désigne */
    var G = 32, NG = Math.ceil(SEC / G), pres = new Uint8Array(NG * NG), objets = [], x0, x1, z0, z1, c;
    function case_(v) { return Math.max(0, Math.min(NG - 1, Math.floor(v / G))); }
    function touche(xa, xb, za, zb) { var p, g, e = case_(xb), f = case_(zb); for (p = case_(za); p <= f; p++) for (g = case_(xa); g <= e; g++) if (pres[p * NG + g]) return true; return false; }
    for (i = 0; i < l.length; i += 5) { x = l[i] - ox; z = l[i + 2] - oz; pres[case_(z) * NG + case_(x)] = 1; }
    for (i = 0, a = 0; i < H.ns.length; i++) {
      x = x0 = x1 = H.bx[i]; z = z0 = z1 = H.bz[i]; n = H.ns[i];
      for (j = 1; j < n; j++) { x += H.dx[a + j - 1]; z += H.dz[a + j - 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      if (touche(x0 / 32 - 2.1, x1 / 32 + 2.1, z0 / 32 - 2.1, z1 / 32 + 2.1)) {
        X = [H.bx[i] / 32]; Z = [H.bz[i] / 32]; for (j = 1; j < n; j++) { X.push(X[j - 1] + H.dx[a + j - 1] / 32); Z.push(Z[j - 1] + H.dz[a + j - 1] / 32); }
        PO.push(X, Z, x0 / 32 - 0.6, x1 / 32 + 0.6, z0 / 32 - 0.6, z1 / 32 + 0.6);
      }
      a += n - 1;
    }
    for (j = 0; j < M; j++) { x = H.ox[j] / 32; z = H.oz[j] / 32; if (touche(x - 20, x + 20, z - 20, z + 20)) objets.push(j); }
    for (i = 0; i < l.length; i += 5) {
      x = l[i] - ox; z = l[i + 2] - oz; ok = x > 0 && z > 0 && x < SEC - 0.1 && z < SEC - 0.1;
      for (c = 0; c < objets.length && ok; c++) { j = objets[c]; ex = H.ox[j] / 32 - x; ez = H.oz[j] / 32 - z; d = ex * ex + ez * ez; if (d < 400 && d < (H.ot[j] === O_LAMPE ? 400 : H.ot[j] === O_PORTAIL || H.ot[j] === O_AUTO ? 9 : 0.8)) ok = false; }
      if (ok && l[i + 4] === 2) {                               // applique : plaquée sur la façade la plus proche
        for (j = 0, k = 1.6; j < PO.length; j += 6) if (x > PO[j + 2] - 1.5 && x < PO[j + 3] + 1.5 && z > PO[j + 4] - 1.5 && z < PO[j + 5] + 1.5) for (a = 0, X = PO[j], Z = PO[j + 1]; a < X.length; a++) {
          n = (a + 1) % X.length; ex = X[n] - X[a]; ez = Z[n] - Z[a]; w = ex * ex + ez * ez; if (w < 1.2) continue; w = borne(((x - X[a]) * ex + (z - Z[a]) * ez) / w, 0.15, 0.85); d = Math.sqrt(Math.pow(X[a] + ex * w - x, 2) + Math.pow(Z[a] + ez * w - z, 2));
          if (d < k) { nx = Math.sqrt(ex * ex + ez * ez); if (Math.sin(l[i + 3]) * ez - -Math.cos(l[i + 3]) * ex > 0.5 * nx) { k = d; px = X[a] + ex * w + ez / nx * 0.02; pz = Z[a] + ez * w - ex / nx * 0.02; cp = Math.atan2(ez, ex); } }
        }
        if (k < 1.6) A.push(Math.round(px * 32), Math.round(pz * 32), Math.round((l[i + 1] + 20) / 0.05), Math.round(cp * 128 / Math.PI) & 255, 2); continue;
      }
      for (j = 0; j < PO.length && ok; j += 6) if (x > PO[j + 2] && x < PO[j + 3] && z > PO[j + 4] && z < PO[j + 5]) { if (dedans(PO[j], PO[j + 1], x, z) || dedans(PO[j], PO[j + 1], x + 0.35, z) || dedans(PO[j], PO[j + 1], x - 0.35, z) || dedans(PO[j], PO[j + 1], x, z + 0.35) || dedans(PO[j], PO[j + 1], x, z - 0.35)) ok = false; }
      if (ok) A.push(Math.round(x * 32), Math.round(z * 32), Math.round((l[i + 1] + 20) / 0.05), Math.round(l[i + 3] * 128 / Math.PI) & 255, l[i + 4]);
    }
    n = A.length / 5; N = M + n; if (!n) return H;
    ['ox', 'oz', 'oy', 'oc', 'ot', 'op'].forEach(function (c) { var t = new H[c].constructor(N); t.set(H[c]); for (var g = 0; g < n; g++) t[M + g] = c === 'ox' ? A[g * 5] : c === 'oz' ? A[g * 5 + 1] : c === 'oy' ? A[g * 5 + 2] : c === 'oc' ? A[g * 5 + 3] : c === 'ot' ? O_LAMPE : A[g * 5 + 4]; H[c] = t; });
    return H;
  }

  function creer(o) {
    var lire = o.image; if (!lire) return Promise.reject(new Error('GG.sim.rue.creer : il manque image(chemin)'));
    var json = o.mat ? Promise.resolve(o.mat) : fetch((o.base || 'data/corniche/') + 'mat/mat.json').then(function (r) { return r.json(); });
    /* les images déjà décodées pour les matières ne le sont pas une seconde fois ; dans les deux cas elles sont à nous, et fermées dès qu’elles sont envoyées */
    function image(nom) { var img = o.matieres && o.matieres.prendre ? o.matieres.prendre(nom) : null; return img ? Promise.resolve(img) : lire('mat/' + nom + '.webp'); }
    return Promise.all([json, image('facades'), image('facades-n'), image('arbres'), image('objets')]).then(function (a) {
      try { return construire(o, o.THREE || root.THREE, a); } finally { a.forEach(function (x) { if (x && x.close) x.close(); }); if (o.matieres && o.matieres.fermerImages) o.matieres.fermerImages(); }
    });
  }

  function construire(o, THREE, A) {
    var r = o.route, monde = o.monde, renderer = o.renderer, scene = o.scene, mx = o.matieres, gl = renderer.getContext(), nomQ = QUALITES[o.qualite] ? o.qualite : 'normale', Q = {}, V4 = THREE.Vector4, kq; for (kq in QUALITES[nomQ]) Q[kq] = QUALITES[nomQ][kq];      // copie : alleger() la réduit
    var index = r.index, zone = index.zone, X0 = zone.x0, Z0 = zone.z0, SEC = index.secteur || 2048, NC = SEC / CEL, NC2 = NC * NC, R = r.reseau, B0 = r.brut, MU = monde.uniformes, mort = false, jetables = [], groupe = new THREE.Group(), b = { qualite: nomQ };
    groupe.name = 'rue'; scene.add(groupe);
    function garder(x) { jetables.push(x); return x; }
    function heure() { return (root.performance || Date).now(); }
    function sol(x, z) { var y = r.terrain(x + X0, z + Z0); return y === y ? y : monde.hauteur ? monde.hauteur(x + X0, z + Z0) : 0; }

    /* ---------------------------------------------------------------- images et modèles */
    var fac = chargerFacades(mx, gl, Q, A[1], A[2], A[0]), grappes = chargerGrappes(mx, gl, A[3], A[0]), modeles = [], e, i, k, ecorces = ECORCES.map(function (c) { return new THREE.Vector3(c[0], c[1], c[2]); });
    for (e = 0; e < ESSENCES.length; e++) { modeles[e] = []; for (i = 0; i < VARIANTES[e]; i++) modeles[e].push(modeleArbre(e, i + 1)); }
    var sil = cuire({ THREE: THREE, renderer: renderer, mx: mx, Q: Q, grain: MU.mGrain, grappes: grappes, ecorces: ecorces, modeles: modeles });
    var villages = [], vi; for (vi in (o.villages || {})) villages[+vi - 1] = o.villages[vi];
    var tObjets = garder(new THREE.Texture(A[4])), txt = null, tailleO = A[0].objets.taille, pan = [], nomsP = A[0].objets.panneaux; tObjets.flipY = false; tObjets.premultiplyAlpha = false; tObjets.colorSpace = THREE.SRGBColorSpace; tObjets.minFilter = THREE.LinearMipmapLinearFilter; tObjets.anisotropy = 4; tObjets.needsUpdate = true; renderer.initTexture(tObjets);
    for (i = 0; i < 24; i++) { k = i < 16 ? A[0].objets.cases[nomsP[i]] : i >= 20 && i < 23 ? A[0].objets.cases['affiche-' + (i - 20)] : [0, 0, 1, 1]; pan.push(new V4(k[0] / tailleO[0], k[1] / tailleO[1], (k[0] + k[2]) / tailleO[0], (k[1] + k[3]) / tailleO[1])); }

    /* ---------------------------------------------------------------- la réserve et les tables */
    var E = Brouillon(26000), CV = Q.sommets, CI = Q.indices, tasV = Tas(CV), tasI = Tas(CI), tasM = Tas(NMUR), tasC = Tas(NCASE), tasB = Tas(NBAT), tasA = Tas(NARB), tasO = Tas(NOBJ);
    var FORME = { aP: 'f32', aV: 'i16', aN: 'i8', aC: 'u8', aD: 'u8' };
    function geometrie(res) {
      var g = garder(new THREE.BufferGeometry()), n; g.setAttribute('position', res.attributs.aP); for (n in FORME) g.setAttribute(n, res.attributs[n]);
      g.setIndex(res.indices); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9); return g;
    }
    var res0 = mx.reserve({ sommets: CV, indices: CI, attributs: FORME }), geo = geometrie(res0);
    /* le train change à chaque image : il a sa petite réserve à lui, sinon la puce devrait finir chaque image avant qu’on écrive la suivante */
    var NVT = 2400, NIT = 6000, resT = mx.reserve({ sommets: NVT, indices: NIT, attributs: FORME, vive: true }), geoT = geometrie(resT);
    var pM = plan(renderer, THREE, { l: 1024, h: NMUR / 256, interne: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, comp: 4, octets: 16, tab: new Float32Array(NMUR * 16) }), pC = plan(renderer, THREE, { l: 1024, h: NCASE / 1024, interne: gl.R8UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_BYTE, comp: 1, octets: 1, tab: new Uint8Array(NCASE) });
    var pB = plan(renderer, THREE, { l: 768, h: NBAT / 256, interne: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, comp: 4, octets: 16, tab: new Float32Array(NBAT * 12) }), pA = plan(renderer, THREE, { l: 1024, h: NARB / 512, interne: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, comp: 4, octets: 16, tab: new Float32Array(NARB * 8) });
    var TB = pB.tab, TA = pA.tab;
    /* bâtiments : bE 0 pas encore lu, 1 prêt, 2 écarté ; v0, i0, i1 : place des volumes, puis des détails */
    var bE = new Uint8Array(NBAT), bS = new Int16Array(NBAT), bL = new Int32Array(NBAT), bT = new Float32Array(NBAT), bPl = new Float32Array(NBAT).fill(-1e9), bV = new Int32Array(NBAT).fill(-1), bNv = new Int32Array(NBAT), bI = new Int32Array(NBAT), bN1 = new Int32Array(NBAT), bNi = new Int32Array(NBAT), bM = new Int32Array(NBAT), bNm = new Int32Array(NBAT), bK = new Int32Array(NBAT), bNk = new Int32Array(NBAT), dV = new Int32Array(NBAT).fill(-1), dNv = new Int32Array(NBAT), dI = new Int32Array(NBAT), dNi = new Int32Array(NBAT), prog = {};
    var batis = new Int32Array(4096), nBatis = 0, bAv = new Uint8Array(NBAT);      // bAv : 0 pas de balcon, 1 bâti sans ses balcons, 2 avec
    /* arbres bâtis en volume : quelques places */
    var AMAX = 80, sId = new Int32Array(AMAX).fill(-1), sV = new Int32Array(AMAX), sNv = new Int32Array(AMAX), sI = new Int32Array(AMAX), sNi = new Int32Array(AMAX), aS = new Int8Array(NARB).fill(-1);
    /* objets */
    var oV = new Int32Array(NOBJ).fill(-1), oNv = new Int32Array(NOBJ), oI = new Int32Array(NOBJ), oNi = new Int32Array(NOBJ), oX = new Float32Array(NOBJ), oY = new Float32Array(NOBJ), oZ = new Float32Array(NOBJ), oC = new Float32Array(NOBJ), oT = new Uint8Array(NOBJ), oP = new Uint8Array(NOBJ), oE = new Uint8Array(NOBJ), oNom = new Uint8Array(NOBJ), oFeu = new Uint8Array(NOBJ), oVx = new Float32Array(NOBJ), oVz = new Float32Array(NOBJ), oB = new Float32Array(NOBJ);
    var S = [], secs = {}, pleine = false, serre = 1;

    function ecrireReserve(res, E2, v, i0) {
      var n = E2.n; res.ecrire('aP', v, E2.P, n); res.ecrire('aV', v, E2.V, n); res.ecrire('aN', v, E2.N, n); res.ecrire('aC', v, E2.C, n); res.ecrire('aD', v, E2.D, n);
      if (i0 >= 0) res.indicer(i0, E2.I, E2.ni, v);
    }
    var posV = -1, posI = -1;
    function ranger(E2) { posV = tasV.prendre(E2.n); posI = posV < 0 ? -1 : tasI.prendre(E2.ni); if (posI < 0) { if (posV >= 0) tasV.rendre(posV, E2.n); pleine = true; return false; } ecrireReserve(res0, E2, posV, posI); return true; }

    /* ---------------------------------------------------------------- lampadaires (repère de la zone) */
    var LA = new Float32Array(NOBJ * 4), nLA = 0;                    // x, y, z, force
    function lireLampes() {
      var s, j, id, c; nLA = 0;
      for (s = 0; s < S.length; s++) if (S[s]) for (j = 0; j < S[s].no; j++) { id = S[s].o0 + j; if (oT[id] !== 0 || nLA * 4 + 4 > LA.length) continue; c = oC[id]; LA[nLA * 4] = oX[id] + Math.sin(c) * (oP[id] ? 0.5 : 1.55); LA[nLA * 4 + 1] = oY[id] + (oP[id] ? 3.75 : 7.6); LA[nLA * 4 + 2] = oZ[id] - Math.cos(c) * (oP[id] ? 0.5 : 1.55); LA[nLA * 4 + 3] = oP[id] ? 0.55 : 1; nLA++; }
    }
    function eclairer(E2, x, z, ray) {                          // les seize lampes les plus proches
      var j, d, n = 0, q, k2, pire, L = E2.L;
      for (j = 0; j < nLA; j++) {
        d = (LA[j * 4] - x) * (LA[j * 4] - x) + (LA[j * 4 + 2] - z) * (LA[j * 4 + 2] - z); if (d >= ray * ray) continue;
        if (n < 16) k2 = n++; else { for (q = 0, k2 = -1, pire = d; q < 16; q++) { d = (L[q * 4] - x) * (L[q * 4] - x) + (L[q * 4 + 2] - z) * (L[q * 4 + 2] - z); if (d > pire) { pire = d; k2 = q; } } if (k2 < 0) continue; }
        for (q = 0; q < 4; q++) L[k2 * 4 + q] = LA[j * 4 + q];
      }
      E2.nL = n;
    }

    var sous = sousTerre(r), s1 = r.nouveau();

    /* ---------------------------------------------------------------- secteurs : classés par carré de 128 m, le plus gros d’abord */
    function classer(n, X, Z, note) {
      var K = new Float64Array(n), j, deb = new Int32Array(NC2 + 1), l = new Int32Array(n), c;
      for (j = 0; j < n; j++) { c = Math.min(NC - 1, Math.floor(Z[j] / 32 / CEL)) * NC + Math.min(NC - 1, Math.floor(X[j] / 32 / CEL)); K[j] = (c * 65536 + 65535 - Math.min(65535, Math.max(0, Math.round(note(j))))) * 16384 + j; }
      K.sort(); for (j = 0; j < n; j++) { l[j] = K[j] % 16384; c = Math.floor(K[j] / 16384 / 65536); deb[c + 1]++; } for (c = 0; c < NC2; c++) deb[c + 1] += deb[c]; return { l: l, deb: deb };
    }
    b.poser = function (cle, H) {
      if (!H || mort) return; if (secs[cle] !== undefined) b.retirer(cle);
      var q = cle.split('_'), n = H.ns ? H.ns.length : 0, na = H.ax ? H.ax.length : 0, no = H.ox ? H.ox.length : 0, s = { cle: cle, H: H, ox: q[0] * SEC, oz: q[1] * SEC, nb: n, na: na, no: no, b0: n ? tasB.prendre(n) : 0, a0: na ? tasA.prendre(na) : 0, o0: no ? tasO.prendre(no) : 0, fb: 0, fa: 0, y0: new Float32Array(NC2).fill(1e9), y1: new Float32Array(NC2).fill(-1e9) }, j, id, d = new Int32Array(n + 1), rang;
      if (s.b0 < 0 || s.a0 < 0 || s.o0 < 0) return;
      if (H.meta && H.meta.villages) for (j in H.meta.villages) if (villages.indexOf(H.meta.villages[j]) < 0) { villages.push(H.meta.villages[j]); txt.village(villages.length - 1); }
      for (j = 0; j < n; j++) d[j + 1] = d[j] + H.ns[j] - 1; s.deb = d;
      s.cb = classer(n, H.bx || [], H.bz || [], function (k2) { return Math.max(H.bh[k2] * 0.1, H.ns[k2] * 0.8) * 100 * (H.st[k2] === 4 ? 0.5 : 1); });
      s.ca = classer(na, H.ax || [], H.az || [], function (k2) { return H.ah[k2] * 0.1 * (0.55 + 0.9 * hache(k2, H.ax[k2], 7)) * 1500; });
      rang = S.indexOf(null); if (rang < 0) { rang = S.length; S.push(s); } else S[rang] = s; secs[cle] = rang; s.rang = rang;
      for (j = 0; j < n; j++) { id = s.b0 + j; bE[id] = 0; bS[id] = rang; bL[id] = s.cb.l[j]; bV[id] = dV[id] = -1; }
      for (j = 0; j < no; j++) {
        id = s.o0 + j; oX[id] = s.ox + H.ox[j] / 32; oZ[id] = s.oz + H.oz[j] / 32; oY[id] = H.oy[j] * 0.05 - 20; oC[id] = H.oc[j] * Math.PI / 128; oT[id] = H.ot[j]; oP[id] = H.op[j]; oV[id] = -1; oB[id] = 0; oFeu[id] = 0; oNom[id] = 0;
        oE[id] = H.ot[j] === O_ILOT && H.op[j] <= 26 ? 2 : 1;
        if (H.ot[j] === O_PANNEAU && ((H.op[j] & 31) === 8 || (H.op[j] & 31) === 9) && H.meta.villages && H.meta.villages[j]) oNom[id] = 1 + villages.indexOf(H.meta.villages[j]);
        if (H.ot[j] === O_BARRIERE || H.ot[j] < 22) { if (r.renverse && r.renverse(cle + ':' + j)) oB[id] = 1.5; }
      }
      lireLampes(); choixT = 1e9; reste = true;
    };
    b.retirer = function (cle) {
      var k2 = secs[cle], s, j; if (k2 === undefined) return; s = S[k2];
      for (j = 0; j < s.nb; j++) { libererB(s.b0 + j); bE[s.b0 + j] = 0; }
      for (j = 0; j < AMAX; j++) if (sId[j] >= s.a0 && sId[j] < s.a0 + s.na) libererA(j);
      for (j = 0; j < s.no; j++) libererO(s.o0 + j);
      if (s.na) { TA.fill(0, s.a0 * 8, (s.a0 + s.na) * 8); pA.sale(s.a0 * 8, (s.a0 + s.na) * 8); tasA.rendre(s.a0, s.na); } if (s.nb) tasB.rendre(s.b0, s.nb); if (s.no) tasO.rendre(s.o0, s.no);
      S[k2] = null; delete secs[cle]; lireLampes(); choixT = 1e9;
    };
    /* contour, dans le repère de la zone */
    function contour(id) { var s = S[bS[id]], j = bL[id], a = s.deb[j], n = s.H.ns[j], X = new Array(n), Z = new Array(n), q; X[0] = s.ox + s.H.bx[j] / 32 ; Z[0] = s.oz + s.H.bz[j] / 32; for (q = 1; q < n; q++) { X[q] = X[q - 1] + s.H.dx[a + q - 1] / 32; Z[q] = Z[q - 1] + s.H.dz[a + q - 1] / 32; } return { X: X, Z: Z }; }
    function lireBatiment(s, j) {
      var id = s.b0 + j, q = bL[id], H = s.H, c = contour(id), m = simplifier(c.X, c.Z, 0.2), g = boiteOrientee(m.x, m.z), a = Math.abs(aire(m.x, m.z)), k2, pied = H.bp[q] * 0.05 - 20, haut = H.bh[q] * 0.1, o2 = id * 12, ray = 0, f, h, ce;
      for (f = 0; f < c.X.length; f++) ray = Math.max(ray, Math.sqrt((c.X[f] - g.x) * (c.X[f] - g.x) + (c.Z[f] - g.z) * (c.Z[f] - g.z)));
      bE[id] = 1; bPl[id] = -1e9;
      if (!haut) bE[id] = 2; else { h = sous.plancherDe(c.X, c.Z, g.x, g.z, ray, pied); if (h > pied) { bPl[id] = h; haut -= h - pied; pied = h; } }
      k2 = Math.pow(borne(a / Math.max(1, 4 * g.a * g.b), 0.2, 1), 0.4); bT[id] = Math.max(ray, haut);
      if (bE[id] === 2) { TB.fill(0, o2, o2 + 12); pB.sale(o2, o2 + 12); return; }
      f = rvb565(H.cf[q]); h = rvb565(H.ct[q]);
      TB[o2] = g.x; TB[o2 + 1] = pied; TB[o2 + 2] = g.z; TB[o2 + 3] = haut; TB[o2 + 4] = g.a * k2; TB[o2 + 5] = g.b * k2; TB[o2 + 6] = g.c; TB[o2 + 7] = g.s; TB[o2 + 8] = f[0] * 65536 + f[1] * 256 + f[2]; TB[o2 + 9] = h[0] * 65536 + h[1] * 256 + h[2]; TB[o2 + 10] = H.st[q] * 1024 + H.tt[q] * 256 + (H.gr[q] & 255); TB[o2 + 11] = ray; pB.sale(o2, o2 + 12);
      ce = Math.min(NC - 1, Math.floor((H.bz[q] / 32) / CEL)) * NC + Math.min(NC - 1, Math.floor((H.bx[q] / 32) / CEL)); s.y0[ce] = Math.min(s.y0[ce], pied); s.y1[ce] = Math.max(s.y1[ce], pied + haut + 3);
    }
    var BASSES = { 6: 1, 7: 1, 8: 1, 10: 1 };
    var railsPres = null;
    function surVoie(x, z) {                                      // à moins de cinq mètres de l’axe de la voie ferrée, à ciel ouvert
      var i, t, n, X = VF.X, Z = VF.Z, c, l, k; if (!railsPres) { railsPres = {}; for (i = 1; i < VF.n; i++) { if (VF.F[i] < 0) continue; n = Math.max(1, Math.ceil((VF.S[i] - VF.S[i - 1]) / 4)); for (t = 0; t < n; t++) { k = X[i - 1] + (X[i] - X[i - 1]) * t / n; l = Z[i - 1] + (Z[i] - Z[i - 1]) * t / n; c = Math.floor(k / 32) * 4096 + Math.floor(l / 32); (railsPres[c] = railsPres[c] || []).push(k, l); } } }
      for (i = -1; i < 2; i++) for (n = -1; n < 2; n++) { l = railsPres[(Math.floor(x / 32) + i) * 4096 + Math.floor(z / 32) + n]; if (l) for (t = 0; t < l.length; t += 2) if ((l[t] - x) * (l[t] - x) + (l[t + 1] - z) * (l[t + 1] - z) < 27) return true; }
      return false;
    }
    function surAire(x, z, m) {                                   // b.libre : le parking, le quai ou le plateau d’une mission, où rien ne pousse
      var L = b.libre, cx, cz, u, w; if (!L) return false;
      cx = x + X0 - L.x; cz = z + Z0 - L.z; u = Math.sin(L.cap * Math.PI / 180); w = -Math.cos(L.cap * Math.PI / 180);
      return Math.abs(cx * u + cz * w) < L.long / 2 + m && Math.abs(cz * u - cx * w) < L.large / 2 + m;
    }
    /* le tronc à moins de soixante centimètres de l’embouchure d’un carrefour */
    var sB = r.nouveau();
    function auBord(x, z, y) { for (var a = 0; a < 6; a++) { kL.t = -1; r.sol(x + X0 + Math.cos(a * 1.0472) * 0.6, z + Z0 + Math.sin(a * 1.0472) * 0.6, y, sB, kL); if (sB.type === 'chaussee' && !sB.tunnel) return true; } return false; }
    function lireArbre(s, j) {
      var id = s.a0 + j, q = s.ca.l[j], H = s.H, x = s.ox + H.ax[q] / 32, z = s.oz + H.az[q] / 32, y = sol(x, z), h = H.ah[q] * 0.1, es = H.ae[q], o2 = id * 8, garde = true, d, ce, hz;
      if (es > 10) es = 10; d = PLAFOND[es]; if (h > d) h = d + (h - d) * 0.4;
      hz = hache(H.ax[q], H.az[q], 91);          // tiré du lieu, pas du rang : l’arbre est le même à chaque passage
     
      if (r.proche(x + X0, z + Z0, y + 0.5, s1)) {
        d = Math.abs(s1.d) - (s1.d > 0 ? s1.ld : s1.lg);
        if (s1.dr & TUNNEL) { if (d < 3.5 && y < s1.y + 6.8) garde = false; }
        else if (d < 0.35 && Math.abs(y - s1.y) < 5) garde = false; else if (d < 9 && Math.abs(y - s1.y) < 3 && auBord(x, z, y + 3)) garde = false; else if (BASSES[es] && d < 1.0 && Math.abs(y - s1.y) < 3) garde = false;
        else { ce = s1.d > 0 ? s1.bd : s1.bg; if ((ce === 7 || ce === 8) && d > 0 && d < 2.6 + (s1.d > 0 ? s1.ad : s1.ag)) garde = false; }
      }
      if (garde) { kL.t = -1; r.sol(x + X0, z + Z0, y + h, s1, kL); if (s1.type === 'chaussee' && !s1.tunnel) { if (s1.y > y + 4.5) h = Math.min(h, s1.y - y - 1.6); else garde = false; } }      // au milieu d’un carrefour, ou sous un pont : pas plus haut que son tablier
      if (garde && (sous.devantBouche(x, z, y, BASSES[es] ? 0.6 : 1.6) || surVoie(x, z) || surAire(x, z, BASSES[es] ? 0.8 : 2.5))) garde = false;
      if (garde) {                                              // une falaise ne porte que des touffes basses, et quelques pins accrochés
        d = Math.max(Math.abs(sol(x + 1.6, z) - sol(x - 1.6, z)), Math.abs(sol(x, z + 1.6) - sol(x, z - 1.6))) / 3.2;
        if (d > 1.15) { if (es === ALEP || BASSES[es]) { if (hz > (d > 1.8 ? 0.12 : 0.45)) garde = false; else h *= 0.55; } else garde = false; }
      }
      if (y < 0.3 && es !== PALMIER) garde = garde && y > -0.5;
      if (!garde) { TA.fill(0, o2, o2 + 8); }
      else {
        TA[o2] = x; TA[o2 + 1] = y - 0.06 * Math.min(1, h * 0.2); TA[o2 + 2] = z; TA[o2 + 3] = Math.max(0.7, h * (0.92 + 0.16 * hz)); TA[o2 + 4] = H.ar[q] / 256 * 6.2831853; TA[o2 + 5] = es + 16 * Math.floor(hz * 7.99 % VARIANTES[es]); TA[o2 + 6] = hz; E.L[0] = 0; eclairer(E, x, z, 30); TA[o2 + 7] = E.nL ? eclat(E, x, y + h * 0.6, z, 0, 0.6, 0) / 127 : 0; E.nL = 0;
        ce = Math.min(NC - 1, Math.floor(H.az[q] / 32 / CEL)) * NC + Math.min(NC - 1, Math.floor(H.ax[q] / 32 / CEL)); s.y0[ce] = Math.min(s.y0[ce], y); s.y1[ce] = Math.max(s.y1[ce], y + h);
      }
      pA.sale(o2, o2 + 8);
    }

    /* ---------------------------------------------------------------- bâtir, libérer */
    function libererD(id) { if (dV[id] >= 0) { tasV.rendre(dV[id], dNv[id]); tasI.rendre(dI[id], dNi[id]); dV[id] = -1; } }
    function libererB(id) {
      var j; libererD(id); if (bV[id] < 0) return; tasV.rendre(bV[id], bNv[id]); tasI.rendre(bI[id], bNi[id]); if (bNm[id]) tasM.rendre(bM[id], bNm[id]); if (bNk[id]) tasC.rendre(bK[id], bNk[id]); bV[id] = -1; delete prog[id];
      for (j = 0; j < nBatis; j++) if (batis[j] === id) { batis[j] = batis[--nBatis]; break; }
    }
    var kL = { t: -1, i: 0 }, degager = degagement(r, X0, Z0);
    var ctx = { sol: sol, libre: null, route: function (x, z, y) { if (!r.proche(x + X0, z + Z0, y + 1, s1) || s1.dist > 60) return null; return { x: s1.x - X0, z: s1.z - Z0 }; }, voisin: null, plancher: undefined }, vois = [], voisI = [];
    ctx.voisin = function (x, z) { var j, h = -1e9, t; for (j = 0; j < vois.length; j++) { t = TB[voisI[j] * 12 + 1] + TB[voisI[j] * 12 + 3]; if (t > h && dedans(vois[j].X, vois[j].Z, x, z)) h = t; } return h; };
    function voisinage(id) {
      var x = TB[id * 12], z = TB[id * 12 + 2], ray = TB[id * 12 + 11] + 1, s, c, a, cc, j, k2, d, id2, l = 0, lx, lz; vois.length = voisI.length = 0;
      for (s = 0; s < S.length; s++) {
        if (!S[s]) continue; lx = x - S[s].ox; lz = z - S[s].oz; if (lx < -90 || lz < -90 || lx > SEC + 90 || lz > SEC + 90) continue;
        for (c = Math.max(0, Math.floor((lz - ray - 45) / CEL)); c <= Math.min(NC - 1, Math.floor((lz + ray + 45) / CEL)); c++) for (a = Math.max(0, Math.floor((lx - ray - 45) / CEL)); a <= Math.min(NC - 1, Math.floor((lx + ray + 45) / CEL)); a++) {
          cc = c * NC + a; for (j = S[s].cb.deb[cc]; j < S[s].cb.deb[cc + 1]; j++) { id2 = S[s].b0 + j; if (id2 === id || bE[id2] !== 1) continue; k2 = id2 * 12; d = (TB[k2] - x) * (TB[k2] - x) + (TB[k2 + 2] - z) * (TB[k2 + 2] - z); if (d < (ray + TB[k2 + 11]) * (ray + TB[k2 + 11])) { vois.push(contour(id2)); voisI.push(id2); if (++l > 24) return; } }
        }
      }
    }
    var F16 = pM.tab, nb0 = 0;
    function batirB(id, avec) {
      var s = S[bS[id]], q = bL[id], H = s.H, c = contour(id), B, m, j, t = 0, ni1, z0, o2;
      voisinage(id); ctx.plancher = bPl[id] > -1e8 ? bPl[id] : undefined;
      o2 = id * 12; ctx.libre = null;                             // loin de toute route, rien à dégager
      for (z0 = H.bp[q] * 0.05 - 18; !ctx.libre && z0 < H.bp[q] * 0.05 - 15 + H.bh[q] * 0.1; z0 += 5) { kL.t = -1; if (r.proche(TB[o2] + X0, TB[o2 + 2] + Z0, z0, s1, kL) && s1.dist - Math.max(s1.ld, s1.lg) < TB[o2 + 11] + 12) ctx.libre = degager; }
      B = programme({ X: c.X, Z: c.Z, pied: H.bp[q] * 0.05 - 20, haut: H.bh[q] * 0.1, st: H.st[q], tt: H.tt[q], rz: H.rz[q], ct: H.ct[q], cf: H.cf[q], gr: H.gr[q] + q * 256 }, ctx);
      if (!B) { bE[id] = 2; return true; }
      vider(E); eclairer(E, B.cx, B.cz, TB[id * 12 + 11] + 34); ni1 = batirBase(E, B); redresser(E, 0); if (!avec && ni1 < E.ni) { for (j = 0, t = 0; j < ni1; j++) if (E.I[j] > t) t = E.I[j]; E.n = t + 1; E.ni = ni1; t = 0; bAv[id] = 1; } else bAv[id] = ni1 < E.ni ? 2 : 0;
      if (E.deborde || !E.n) { bE[id] = 2; return true; }
      for (j = 0; j < B.murs.length; j++) if (B.murs[j].cases) t += B.murs[j].cases.length;
      bNm[id] = B.murs.length; bM[id] = tasM.prendre(bNm[id]); if (bM[id] < 0) { pleine = true; return false; }
      bNk[id] = t; bK[id] = t ? tasC.prendre(t) : 0; if (bK[id] < 0) { tasM.rendre(bM[id], bNm[id]); pleine = true; return false; }
      for (j = 0; j < E.n; j++) { z0 = E.N[j * 4 + 3]; if (z0 === Z_MUR || z0 === Z_AVEUGLE) { if (E.V[j * 4 + 2] >= 0) E.V[j * 4 + 2] += bM[id]; } }
      if (!ranger(E)) { tasM.rendre(bM[id], bNm[id]); if (t) tasC.rendre(bK[id], t); return false; }
      bV[id] = posV; bNv[id] = E.n; bI[id] = posI; bN1[id] = ni1; bNi[id] = E.ni; batis[nBatis++] = id; prog[id] = B; nb0++;
      for (j = 0, t = bK[id]; j < B.murs.length; j++) { m = B.murs[j]; o2 = (bM[id] + j) * 16; decrire(m, t, E.L, E.nL, F16, o2, B.ySol); F16[o2 + 6] += 64 * (Math.floor(B.g3 * VOLETS.length) % VOLETS.length) + 4096 * B.st; if (m.cases) { pC.tab.set(m.cases, t); t += m.cases.length; } }
      pM.sale(bM[id] * 16, (bM[id] + bNm[id]) * 16); if (bNk[id]) pC.sale(bK[id], bK[id] + bNk[id]);
      return true;
    }
    function batirD(id) {
      var B = prog[id]; if (!B || dV[id] >= 0) return true; vider(E); eclairer(E, B.cx, B.cz, TB[id * 12 + 11] + 34); batirDetails(E, B); redresser(E, 0); if (E.deborde || !E.n) { B.nu = true; return true; }
      if (!ranger(E)) return false; dV[id] = posV; dNv[id] = E.n; dI[id] = posI; dNi[id] = E.ni; return true;
    }
    function libererA(j) { if (sId[j] < 0) return; tasV.rendre(sV[j], sNv[j]); tasI.rendre(sI[j], sNi[j]); aS[sId[j]] = -1; sId[j] = -1; }
    /* le long des routes, on taille : ni rameau ni branche à moins de quatre mètres trente au-dessus d’un bitume. EL : son altitude, par case de 0,4 m ; EH : la hauteur à dégager (huit mètres dans un tunnel à flanc de talus) */
    var EL = new Float32Array(32 * 32), EH = new Float32Array(32 * 32), ELV = new Uint8Array(8192);
    function elaguer(x, pied, z, haut, ray) {
      var i, n, m, o3, c, a, q, u, w, cime = pied + haut, voute = 1e9; kL.t = -1; if (!r.proche(x + X0, z + Z0, cime, s1, kL) || s1.dist - Math.max(s1.ld, s1.lg) > ray + 7 || E.n > ELV.length) return;
      if (s1.dr & TUNNEL && pied < s1.y + 7) voute = s1.y;
      EL.fill(-1e9); ray = 0.4 * Math.max(1, ray / 6.2);
      for (i = 0, m = 0; i < E.n; i++) {
        o3 = i * 4; ELV[i] = 0; a = Math.floor((E.P[o3] - x) / ray) + 16; c = Math.floor((E.P[o3 + 2] - z) / ray) + 16; if (a < 0 || c < 0 || a > 31 || c > 31) continue; q = c * 32 + a;
        if (EL[q] === -1e9) {
          u = x + X0 + (a - 15.5) * ray; w = z + Z0 + (c - 15.5) * ray; kL.t = -1;
          if (voute < 1e8 && r.proche(u, w, voute, s1, kL) && s1.dr & TUNNEL && s1.dist < (s1.d > 0 ? s1.ld + s1.ad : s1.lg + s1.ag) + 0.4) { EL[q] = s1.y; EH[q] = 8; }
          else { kL.t = -1; r.sol(u, w, cime, s1, kL); EH[q] = 4.3; EL[q] = !s1.tunnel && (s1.type === 'chaussee' || (s1.noeud < 0 && s1.t >= 0 && Math.abs(s1.d) < (s1.d > 0 ? s1.ld : s1.lg) + 0.35)) ? s1.y : 1e9; }
        }
        if (EL[q] < 1e8 && E.P[o3 + 1] > EL[q] - 0.5 && E.P[o3 + 1] < EL[q] + EH[q]) ELV[i] = m = 1;
      }
      if (!m) return;
      for (i = 0, n = 0; i < E.ni; i += 3) if (!(ELV[E.I[i]] || ELV[E.I[i + 1]] || ELV[E.I[i + 2]])) { E.I[n] = E.I[i]; E.I[n + 1] = E.I[i + 1]; E.I[n + 2] = E.I[i + 2]; n += 3; }
      E.ni = n;
    }
    function batirA(id) {
      var j, o2 = id * 8, es, M; if (aS[id] >= 0 || !TA[o2 + 3]) return true; for (j = 0; j < Q.arbres && sId[j] >= 0; j++) ; if (j >= Q.arbres) return true;
      es = TA[o2 + 5] % 16; M = modeles[es][Math.floor(TA[o2 + 5] / 16)]; vider(E); eclairer(E, TA[o2], TA[o2 + 2], 34); planter(E, M, TA[o2], TA[o2 + 1], TA[o2 + 2], TA[o2 + 3], TA[o2 + 4], Math.floor(TA[o2 + 6] * 255)); elaguer(TA[o2], TA[o2 + 1], TA[o2 + 2], TA[o2 + 3], M.rayon * TA[o2 + 3] / M.haut); if (!ranger(E)) return false;
      sId[j] = id; sV[j] = posV; sNv[j] = E.n; sI[j] = posI; sNi[j] = E.ni; aS[id] = j; return true;
    }
    function libererO(id) { if (oV[id] < 0) return; tasV.rendre(oV[id], oNv[id]); tasI.rendre(oI[id], oNi[id]); oV[id] = -1; }
    var optO = { etat: 0, nom: 0, large: 0, long: 0, haut: 0, forme: '' };
    function batirO(id) {
      if (oE[id] !== 1) return true; if (oT[id] === O_AUTO && b.autosAilleurs) return true; libererO(id); vider(E); optO.etat = oFeu[id]; optO.nom = oNom[id]; objet(E, oT[id], oP[id], optO); if (!E.n) { oE[id] = 2; return true; }
      redresser(E, 0); eclairer(E, oX[id], oZ[id], 34); poserObjet(E, 0, oX[id], oY[id], oZ[id], oC[id], oB[id], oVx[id], oVz[id]); if (!ranger(E)) return false; oV[id] = posV; oNv[id] = E.n; oI[id] = posI; oNi[id] = E.ni; return true;
    }

    /* ---------------------------------------------------------------- voie ferrée : morceaux de quarante mètres hors tunnel */
    var VF = voieFerree(0, 0), RA = [], ET = Brouillon(4000), pt = {};
    (function () { var j = 1, a, s0, s2, n, q; while (j < VF.n) { a = j; while (j < VF.n - 1 && VF.F[j + 1] === VF.F[a]) j++; if (VF.F[a] >= 0) { s0 = VF.S[a - 1]; s2 = VF.S[j]; n = Math.max(1, Math.round((s2 - s0) / 42)); for (q = 0; q < n; q++) { VF.lire(s0 + (s2 - s0) * (q + 0.5) / n, pt); RA.push({ s0: s0 + (s2 - s0) * q / n, s1: s0 + (s2 - s0) * (q + 1) / n, x: pt.x, y: pt.y, z: pt.z, v: -1, nv: 0, i: 0, ni: 0, r: 26 + (s2 - s0) / n / 2 }); } } j++; } })();
    function libererR(q) { if (q.v >= 0) { tasV.rendre(q.v, q.nv); tasI.rendre(q.i, q.ni); q.v = -1; } }
    function batirR(j) { var q = RA[j]; if (q.v >= 0) return true; vider(E); batirVoie(E, VF, q.s0, q.s1, sol); redresser(E, 0); if (!ranger(E)) return false; q.v = posV; q.nv = E.n; q.i = posI; q.ni = E.ni; return true; }
    var TR = { actif: false, s: 0, sens: 1, vit: 19, attente: 40, n: 0, ni: 0, x: 0, y: 0, z: 0, vu: false, force: false };
    b.train = function (q) { TR.actif = true; TR.sens = q && q.sens < 0 ? -1 : 1; TR.s = q && q.s !== undefined ? q.s : TR.sens > 0 ? 0 : VF.long; if (q && q.vit !== undefined) TR.vit = q.vit; return TR; };
    b.etatTrain = function () { return TR; }; b.voie = VF;
    function majTrain(dt) {
      var q, i0, d, c; TR.vu = false;
      if (!TR.actif) { TR.attente -= dt; if (TR.attente < 0) { TR.actif = true; TR.sens = TR.sens > 0 ? -1 : 1; TR.s = TR.sens > 0 ? 0 : VF.long; TR.attente = 300 + 240 * hache(Math.floor(MU.uTemps.value), 3, 5); } return; }
      TR.s += TR.vit * TR.sens * dt; if (TR.s < -60 || TR.s > VF.long + 60) { TR.actif = false; return; }
      VF.lire(TR.s, pt); TR.x = pt.x + X0; TR.y = pt.y; TR.z = pt.z + Z0; d = (pt.x - cx) * (pt.x - cx) + (pt.z - cz) * (pt.z - cz); if (d > 1.7e6 || d > 3600 && !boule(pt.x - cx, pt.y - cy, pt.z - cz, 45)) return;
      vider(ET); for (q = -1; q < 2; q++) { d = TR.s + q * 25.9 * TR.sens; if (d < 14 || d > VF.long - 14) continue; VF.lire(d, pt); if (pt.f < 0) { VF.lire(d + 13, pt); c = pt.f; VF.lire(d - 13, pt); if (c < 0 && pt.f < 0) continue; } i0 = ET.ni; batirTrain(ET, VF, d, TR.sens, TR.sens * 1.95, q, sol); redresser(ET, i0); }
      if (!ET.n || ET.n > NVT || ET.ni > NIT) return; ecrireReserve(resT, ET, 0, 0); TR.ni = ET.ni; TR.vu = true;
    }

    /* ---------------------------------------------------------------- objets posés par le jeu */
    var OM = [], MI = [], MIobj = [];
    function batirM(q) {
      if (q.v >= 0) { tasV.rendre(q.v, q.nv); tasI.rendre(q.i, q.ni); q.v = -1; } if (q.mort) return;
      vider(E); optO.etat = q.etat; optO.nom = q.nom; optO.large = q.large; optO.long = q.long; optO.haut = q.haut; optO.forme = q.forme; objet(E, q.type, q.variante, optO); optO.etat = optO.nom = optO.large = optO.long = optO.haut = 0; if (!E.n) return;
      redresser(E, 0); eclairer(E, q.x - X0, q.z - Z0, 34); poserObjet(E, 0, q.x - X0, q.y, q.z - Z0, q.cap * Math.PI / 180, q.b, q.bx, q.bz); if (!ranger(E)) return; q.v = posV; q.nv = E.n; q.i = posI; q.ni = E.ni; q.neuf = false;
    }
    b.objet = function (d) {
      var t = typeof d.type === 'number' ? d.type : MISSIONS[d.type] !== undefined ? MISSIONS[d.type] : SORTES[d.type], q = { type: t, variante: d.variante || 0, x: d.x, z: d.z, y: d.y, cap: d.cap || 0, etat: d.etat || 0, nom: d.nom ? txtNom(d.nom) + (t === O_PANNEAU && typeof d.nom !== 'number' ? 8 : 0) : 0, large: d.large || 0, long: d.long || 0, haut: d.haut || 0, forme: d.forme || '', b: 0, bx: 0, bz: 0, vb: 0, v: -1, nv: 0, i: 0, ni: 0, neuf: true, mort: false };
      if (t === undefined) throw new Error('GG.sim.rue : objet inconnu « ' + d.type + ' »');
      if (q.y === undefined) { r.sol(q.x, q.z, undefined, s1); q.y = s1.y === s1.y && s1.y > -100 ? s1.y : sol(q.x - X0, q.z - Z0); }
      q.pose = function (p) { var k2; if (p) { for (k2 in p) q[k2] = k2 === 'nom' ? txtNom(p[k2]) : p[k2]; q.neuf = true; } return q; };
      q.renverser = function (vx, vz) { var l = Math.sqrt(vx * vx + vz * vz) || 1; if (q.b > 0.1) return q; q.bx = vx / l; q.bz = vz / l; q.vb = 3.2 + Math.min(6, l * 0.5); q.gx = vx * 0.35; q.gz = vz * 0.35; return q; };
      q.retirer = function () { q.mort = true; }; OM.push(q); return q;
    };
    function txtNom(n) { return typeof n === 'number' ? n : txt ? txt.nom(String(n)) - 32 + 1 : 0; }
    function majObjets(dt) {
      var j, q, fin; for (j = 0; j < OM.length; j++) {
        q = OM[j]; if (q.vb) { fin = 1.45; q.b += q.vb * dt; q.vb += 6 * dt; q.x += q.gx * dt; q.z += q.gz * dt; q.gx *= 1 - Math.min(1, 3 * dt); q.gz *= 1 - Math.min(1, 3 * dt); if (q.b >= fin) { q.b = fin; q.vb = q.vb > 2.5 && !q.rebond ? -1.6 : 0; q.rebond = 1; } else if (q.vb < 0 && q.b < 1.2) q.vb = 1; q.neuf = true; }
        if (q.mort) { batirM(q); OM[j] = OM[OM.length - 1]; OM.pop(); j--; continue; }
        if (q.neuf) batirM(q);
      }
      for (j = 0; j < chutes.length; j++) { q = chutes[j]; oB[q.id] += q.v * dt; q.v += 7 * dt; if (oB[q.id] >= 1.5) { oB[q.id] = 1.5; chutes.splice(j--, 1); } if (oV[q.id] >= 0) batirO(q.id); }
    }
    var chutes = [];
    /* un objet léger du mobilier que la voiture vient de coucher : { objet: 'c_r:rang', vx, vz } */
    b.renverser = function (id, vx, vz) { var a = String(id).split(':'), s = secs[a[0]], j, l = Math.sqrt((vx || 0) * (vx || 0) + (vz || 0) * (vz || 0)) || 1; if (s === undefined) return; j = S[s].o0 + (+a[1]); if (oB[j] > 0) return; oVx[j] = vx ? vx / l : 1; oVz[j] = vz ? vz / l : 0; oB[j] = 0.02; chutes.push({ id: j, v: 2.5 + Math.min(6, l * 0.4) }); };
    b.relever = function () { var s, j; for (s = 0; s < S.length; s++) if (S[s]) for (j = 0; j < S[s].no; j++) if (oB[S[s].o0 + j] > 0) { oB[S[s].o0 + j] = 0; libererO(S[s].o0 + j); } chutes.length = 0; choixT = 1e9; };
    /* les objets d’une mission : le tableau g.objets tel quel, relu à chaque image */
    b.mission = function (liste) {
      var j, q, m, t; liste = liste || [];
      for (j = 0; j < Math.max(MI.length, liste.length); j++) {
        q = liste[j]; m = MI[j];
        if (!q || MIobj[j] !== q) { if (m) m.retirer(); MI[j] = null; MIobj[j] = q || null; if (!q) continue; t = MISSIONS[q.genre]; if (t === undefined && SORTES[q.genre] === undefined || q.genre === 'garee' && b.autosAilleurs) continue; m = MI[j] = b.objet({ type: q.genre, x: q.x, y: q.y, z: q.z, cap: q.cap, etat: q.etat, nom: q.nom, large: q.large, long: q.long, haut: q.haut, forme: q.forme, variante: q.variante || j }); if (q.etat && (q.genre === 'cone' || q.genre === 'plot')) { m.b = 1.45; m.bx = 1; } }
        else if (m && m.etat !== q.etat) { m.etat = q.etat; if (q.genre === 'cone' || q.genre === 'plot') { if (q.etat) m.renverser(q.vx || Math.sin((q.cap || 0) * 0.01745) * 4, q.vz || -Math.cos((q.cap || 0) * 0.01745) * 4); else { m.b = 0; m.vb = 0; m.x = q.x; m.z = q.z; m.neuf = true; } } else m.neuf = true; }
      }
      MI.length = MIobj.length = liste.length;
    };

    /* ---------------------------------------------------------------- matériaux et dessins */
    txt = enseignes(THREE, villages);
    var U = { uOrigine: { value: new V4() }, uCamY: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBouge: { value: new V4() }, uMurs: { value: pM.tex }, uCases: { value: pC.tex }, uBoites: { value: pB.tex }, uArbres: { value: pA.tex }, uFacC: { value: fac.c.tex }, uFacN: { value: fac.n.tex }, uEl: { value: tableElements(V4) }, uHeure: { value: 12 }, uObjets: { value: tObjets }, uTextes: { value: txt.tex }, uPan: { value: pan },
      uVolets: { value: VOLETS.map(function (c) { return new THREE.Vector3(Math.pow(c[0] / 255, 2.2), Math.pow(c[1] / 255, 2.2), Math.pow(c[2] / 255, 2.2)); }) }, uGrappes: { value: grappes.tex }, uEcorce: { value: ecorces }, uVent: { value: new V4() }, uFondu: { value: new V4(Q.pres - 6, Q.pres, 0, 0) }, uSilC: { value: sil.c.tex }, uSilN: { value: sil.n.tex }, uEss: { value: [] }, uTemps: MU.uTemps, uDegage: { value: new V4() } };
    for (i = 0; i < 22; i++) { k = sil.ess[i % 11]; U.uEss.value.push(i < 11 ? new V4(k[0], k[1], k[2], 0) : new V4(k[3], k[4], 0, 0)); }
    function pris() { var u = {}, j; for (j = 0; j < arguments.length; j++) u[arguments[j]] = U[arguments[j]]; return u; }
    var DEF = nomQ === 'eco' ? { ECO: 1 } : {}, eco = nomQ === 'eco', drape = MU.uHaut && MU.uGrille && MU.mZone ? { RELIEF: 1 } : {}, GR = { uHaut: MU.uHaut, uGrille: MU.uGrille };
    var mBati = mx.nuanceur({ sommets: BATI_V, fragments: BATI_F, uniformes: pris('uOrigine', 'uCamY', 'uBouge', 'uMurs', 'uCases', 'uFacC', 'uFacN', 'uEl', 'uVolets', 'uHeure', 'uObjets', 'uTextes', 'uPan'), defines: DEF, couverture: !eco });
    var mLoin = mx.nuanceur({ sommets: LOIN_V, fragments: BATI_F, uniformes: Object.assign(pris('uOrigine', 'uCamY', 'uBoites', 'uFacC', 'uFacN', 'uEl', 'uVolets', 'uHeure'), GR), defines: Object.assign({ LOIN: 1 }, drape, DEF) });
    var mArbre = mx.nuanceur({ sommets: ARBRE_V, fragments: ARBRE_F, uniformes: pris('uOrigine', 'uCamY', 'uVent', 'uGrappes', 'uEcorce', 'uDegage'), defines: DEF, couverture: !eco, cote: THREE.DoubleSide });
    var mSilh = mx.nuanceur({ sommets: SILH_V, fragments: SILH_F, uniformes: Object.assign(pris('uOrigine', 'uCamY', 'uVent', 'uArbres', 'uEss', 'uFondu', 'uSilC', 'uSilN'), GR), defines: Object.assign({}, drape, DEF), couverture: !eco, cote: THREE.DoubleSide });
    var mHalo = mx.nuanceur({ sommets: HALO_V, fragments: HALO_F, uniformes: Object.assign(pris('uOrigine', 'uCamY'), GR), defines: drape, transparent: true, profondeur: false, melange: THREE.AdditiveBlending, lumieres: false });
    var oBati = garder(new THREE.ShaderMaterial({ uniforms: pris('uOrigine', 'uCamY', 'uCam'), vertexShader: OMBRE_B_V, fragmentShader: OMBRE_B_F })), oArbre = garder(new THREE.ShaderMaterial({ uniforms: pris('uOrigine', 'uCamY', 'uCam', 'uVent', 'uTemps', 'uGrappes'), vertexShader: OMBRE_A_V, fragmentShader: OMBRE_A_F, side: THREE.DoubleSide }));
    function nappe(g, mat, ombre, ordre, nom) {
      var m = new THREE.Mesh(g, mat), l = { mesh: m, deb: new Int32Array(LMAX), nb: new Int32Array(LMAX), n: 0, od: new Int32Array(LMAX), on: new Int32Array(LMAX), no: 0 };
      m.isBatchedMesh = true; m._matricesTexture = null; m._multiDrawStarts = l.deb; m._multiDrawCounts = l.nb; m._multiDrawCount = 0; m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = !eco; m.castShadow = !eco && !!ombre; if (ombre) m.customDepthMaterial = ombre; m.renderOrder = ordre; m.name = nom; groupe.add(m);
      m.onBeforeShadow = function () { m._multiDrawStarts = l.od; m._multiDrawCounts = l.on; m._multiDrawCount = l.no; }; m.onAfterShadow = function () { m._multiDrawStarts = l.deb; m._multiDrawCounts = l.nb; m._multiDrawCount = l.n; };
      l.ajouter = function (d, n) { if (l.n < LMAX && n) { l.deb[l.n] = d * 4; l.nb[l.n++] = n; } }; l.ombrer = function (d, n) { if (l.no < LMAX && n) { l.od[l.no] = d * 4; l.on[l.no++] = n; } };
      l.fermer = function () { m._multiDrawCount = l.n; m.visible = l.n > 0 || l.no > 0; };
      return l;
    }
    var nB = nappe(geo, mBati, oBati, 0, 'rue.volumes'), nA = nappe(geo, mArbre, oArbre, 2, 'rue.arbres'), nT = nappe(geoT, mBati, null, 0, 'rue.train');
    function instances(coins, ind, max, mat, ordre, nom, taille, attr) {
      var g = garder(new THREE.InstancedBufferGeometry()), a = new THREE.InstancedBufferAttribute(new Float32Array(max * (attr || 1)), attr || 1), m; a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(coins.length / taille * 3), 3)); g.setAttribute('aCoin', new THREE.BufferAttribute(new Float32Array(coins), taille)); g.setAttribute(attr ? 'aLampe' : 'aNum', a); g.setIndex(ind); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
      m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = !eco; m.renderOrder = ordre; m.visible = false; m.name = nom; groupe.add(m); return { mesh: m, g: g, a: a, t: a.array, n: 0, max: max, tri: ind.length / 3, fermer: function () { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) { this.a._updateRange.count = this.n * (attr || 1); this.a.needsUpdate = true; } } };
    }
    /* boîte : deux murs (genre 0, 1), deux longs pans (2, s = ±1), deux bouts (3) */
    var COI = [], IND = [];
    (function () {
      var g, s, q; for (g = 0; g < 2; g++) { q = COI.length / 4; COI.push(g, -1, 0, 0, g, 1, 0, 0, g, 1, 1, 0, g, -1, 1, 0); IND.push(q, q + 1, q + 2, q, q + 2, q + 3); }
      for (s = -1; s < 2; s += 2) { q = COI.length / 4; COI.push(2, s, -1, 0, 2, s, 1, 0, 2, s, 1, 1, 2, s, -1, 1); if (s > 0) IND.push(q, q + 1, q + 2, q, q + 2, q + 3); else IND.push(q, q + 2, q + 1, q, q + 3, q + 2); }
      for (s = -1; s < 2; s += 2) { q = COI.length / 4; COI.push(3, s, -1, 0, 3, s, 1, 0, 3, s, 0, 1); if (s > 0) IND.push(q, q + 2, q + 1); else IND.push(q, q + 1, q + 2); }
    })();
    mLoin.side = THREE.DoubleSide;
    var iB = instances(COI, IND, 9000, mLoin, 1, 'rue.loin', 4), iA = instances([-1, 0, 1, 0, 1, 1, -1, 1], [0, 1, 2, 0, 2, 3], 16000, mSilh, 5, 'rue.silhouettes', 2), iH = instances([-1, -1, 1, -1, 1, 1, -1, 1], [0, 1, 2, 0, 2, 3], Q.halos, mHalo, 8, 'rue.halos', 2, 4);

    /* ---------------------------------------------------------------- ce qui est vu */
    var plans = new Float64Array(12), cx = 0, cy = 0, cz = 0, aiseB = 1, aiseA = 1, aiseO = 1, triB = 0, triO = 0, triA = 0, triL = 0;
    function lirePlans(camera) {
      var m = camera.projectionMatrix.elements, w = camera.matrixWorldInverse.elements, q, c, j, s, a, b2, d, n;
      for (q = 0; q < 4; q++) { j = q >> 1; s = q & 1 ? -1 : 1; a = m[3] + s * m[j]; b2 = m[7] + s * m[4 + j]; d = m[11] + s * m[8 + j]; for (c = 0; c < 3; c++) plans[q * 3 + c] = a * w[c * 4] + b2 * w[c * 4 + 1] + d * w[c * 4 + 2]; n = Math.sqrt(plans[q * 3] * plans[q * 3] + plans[q * 3 + 1] * plans[q * 3 + 1] + plans[q * 3 + 2] * plans[q * 3 + 2]) || 1; for (c = 0; c < 3; c++) plans[q * 3 + c] /= n; }
    }
    function boule(x, y, z, ray) { for (var q = 0; q < 12; q += 3) if (plans[q] * x + plans[q + 1] * y + plans[q + 2] * z < -ray) return false; return true; }
    /* liste triée par distance : seaux, comme pour la route */
    var VM = 3000, vD = new Float32Array(VM), vA = new Int32Array(VM), vN = new Int32Array(VM), vO = new Int32Array(VM), seaux = new Int32Array(66), nV = 0;
    function voirBloc(d, a, n) { if (nV < VM && n > 0) { vD[nV] = d; vA[nV] = a; vN[nV++] = n; } }
    b.voir = function (camera, sujet) {
      if (mort) return;
      var m = camera.matrixWorld.elements, s, c, j, k2, d, dx, dz, id, o2, a, fin, y0, y1, ray, ax, az, sx, sz, seuil, ln = lampesAllumees(), gr = Q.grand * serre, ba = Q.base * serre * aiseB, det = Q.details * Math.max(0.6, aiseB), bal = Q.balcons * aiseB, dessus, bas;
      cx = m[12] - X0; cy = m[13]; cz = m[14] - Z0; lirePlans(camera); ax = Math.floor(cx / 16) * 16; az = Math.floor(cz / 16) * 16;
      U.uOrigine.value.set(ax, az, cx - ax, cz - az); U.uCamY.value = cy; U.uCam.value.set(m[12], cy, m[14]); sx = sujet ? sujet.x - X0 : cx; sz = sujet ? sujet.z - Z0 : cz;
      dx = sx - cx; dz = sz - cz; d = sujet ? sujet.y + 0.8 - cy : 0; s = Math.sqrt(dx * dx + d * d + dz * dz); if (s > 2.6 && s < 30) U.uDegage.value.set(dx / s, d / s, dz / s, s); else U.uDegage.value.w = 0;
      nV = 0; iB.n = iA.n = iH.n = 0; nB.no = nA.no = nA.n = nT.n = 0; triB = triO = triA = triL = 0;
      seuil = 0.0032 / Math.max(0.35, aiseB) * (eco ? 1.6 : 1);
      for (s = 0; s < S.length; s++) {
        k2 = S[s]; if (!k2) continue;
        dx = Math.max(k2.ox - cx, 0, cx - k2.ox - SEC); dz = Math.max(k2.oz - cz, 0, cz - k2.oz - SEC); if (dx * dx + dz * dz > 6.4e7) continue;
        for (c = 0; c < NC2; c++) {
          y0 = k2.y0[c]; y1 = k2.y1[c]; if (y1 < y0) continue; dx = k2.ox + (c % NC + 0.5) * CEL - cx; dz = k2.oz + (Math.floor(c / NC) + 0.5) * CEL - cz; ray = 98 + (y1 - y0) / 2; d = Math.sqrt(dx * dx + dz * dz);
          if (!boule(dx, (y0 + y1) / 2 - cy, dz, ray)) { if (d > 170 || eco) continue; dessus = false; } else dessus = true;
          bas = d > 200 && r.solFin && !r.solFin(dx + m[12], dz + m[14]) ? 1 : 0;      // hors du sol fin, le nuanceur pose la case sur le relief du lointain
          /* bâtiments */
          j = k2.b0 + k2.cb.deb[c]; fin = k2.b0 + k2.cb.deb[c + 1]; d = Math.max(0, d - 91);
          if (d > gr + 40) { if (dessus) for (; j < fin; j++) { if (bT[j] < seuil * d) continue; if (iB.n < iB.max && bE[j] === 1) iB.t[iB.n++] = j + bas * 16384; } }
          else for (; j < fin; j++) {
            if (bE[j] !== 1) continue; o2 = j * 12; dx = TB[o2] - cx; dz = TB[o2 + 2] - cz; ray = TB[o2 + 11]; d = Math.max(0, Math.sqrt(dx * dx + dz * dz) - ray); a = Math.max(ray, TB[o2 + 3] * 0.6) + 2;
            var vu = boule(dx, TB[o2 + 1] + TB[o2 + 3] / 2 - cy, dz, a + ray * 0.3), pr = bV[j] >= 0 && d < (bT[j] > 24 ? gr : ba);
            if (vu) { if (pr) { voirBloc(d, bI[j], d < bal ? bNi[j] : bN1[j]); triB += (d < bal ? bNi[j] : bN1[j]) / 3; if (dV[j] >= 0 && d < det) { voirBloc(d + 1, dI[j], dNi[j]); triB += dNi[j] / 3; } } else if (iB.n < iB.max && bT[j] > seuil * d) iB.t[iB.n++] = j + bas * 16384; }
            if (!eco && bV[j] >= 0) { dx = TB[o2] - sx; dz = TB[o2 + 2] - sz; if (Math.sqrt(dx * dx + dz * dz) - ray < 60) { nB.ombrer(bI[j], bNi[j]); triO += bNi[j] / 3; } }
          }
          /* arbres */
          if (!dessus) continue; j = k2.a0 + k2.ca.deb[c]; fin = k2.a0 + k2.ca.deb[c + 1]; if (j === fin) continue; dx = k2.ox + (c % NC + 0.5) * CEL - cx; dz = k2.oz + (Math.floor(c / NC) + 0.5) * CEL - cz; d = Math.max(0, Math.sqrt(dx * dx + dz * dz) - 91);
          if (d > Q.foret) continue;
          if (d < Q.pres + 2) { for (; j < fin; j++) { o2 = j * 8; if (!TA[o2 + 3]) continue; dx = TA[o2] - cx; dz = TA[o2 + 2] - cz; if (!boule(dx, TA[o2 + 1] + TA[o2 + 3] * 0.5 - cy, dz, TA[o2 + 3] * 0.75)) continue; d = Math.sqrt(dx * dx + dz * dz); if (iA.n < iA.max && (d > Q.pres - 8 || aS[j] < 0)) iA.t[iA.n++] = aS[j] < 0 ? -j - 1 : j; } }
          else { a = Q.plein * aiseA; if (d > a) fin = j + Math.ceil((fin - j) * Math.max(0.10, a / d) * lisse(Q.foret, Q.foret * 0.75, d)); for (; j < fin && iA.n < iA.max; j++) iA.t[iA.n++] = j + bas * 65536; }
        }
      }
      /* arbres en volume */
      for (j = 0; j < AMAX; j++) if (sId[j] >= 0) { o2 = sId[j] * 8; dx = TA[o2] - cx; dz = TA[o2 + 2] - cz; d = Math.sqrt(dx * dx + dz * dz); a = TA[o2 + 3]; if (d < Q.pres + 1 && boule(dx, TA[o2 + 1] + a * 0.5 - cy, dz, a * 0.75)) { nA.ajouter(sI[j], sNi[j]); triA += sNi[j] / 3; } if (!eco) { dx = TA[o2] - sx; dz = TA[o2 + 2] - sz; if (dx * dx + dz * dz < 3000) { nA.ombrer(sI[j], sNi[j]); triO += sNi[j] / 3; } } }
      /* mobilier, voie ferrée, missions */
      for (s = 0; s < S.length; s++) {
        k2 = S[s]; if (!k2 || !k2.no) continue; dx = Math.max(k2.ox - cx, 0, cx - k2.ox - SEC); dz = Math.max(k2.oz - cz, 0, cz - k2.oz - SEC); if (dx * dx + dz * dz > 160000) continue;
        for (j = k2.o0; j < k2.o0 + k2.no; j++) { if (oV[j] < 0) continue; dx = oX[j] - cx; dz = oZ[j] - cz; d = Math.sqrt(dx * dx + dz * dz); a = oT[j] === 0 ? 8 : oT[j] === O_ILOT ? oP[j] * 0.1 + 1 : 3; if (d < PORTEE[oT[j]] * Q.objets * (oT[j] ? aiseO : 1) && boule(dx, oY[j] + 1 - cy, dz, a)) { voirBloc(d, oI[j], oNi[j]); triL += oNi[j] / 3; } if (!eco && d < 60) { nB.ombrer(oI[j], oNi[j]); triO += oNi[j] / 3; } }
      }
      for (j = 0; j < RA.length; j++) { k2 = RA[j]; if (k2.v < 0) continue; dx = k2.x - cx; dz = k2.z - cz; if (boule(dx, k2.y - cy + 3, dz, k2.r)) { voirBloc(Math.max(0, Math.sqrt(dx * dx + dz * dz) - 20), k2.i, k2.ni); triL += k2.ni / 3; } }
      if (TR.vu) { nT.ajouter(0, TR.ni); triL += TR.ni / 3; }
      for (j = 0; j < OM.length; j++) { k2 = OM[j]; if (k2.v < 0) continue; dx = k2.x - X0 - cx; dz = k2.z - Z0 - cz; d = Math.sqrt(dx * dx + dz * dz); if (d < 260 && boule(dx, k2.y + 1 - cy, dz, 4 + Math.max(k2.large, k2.long))) { voirBloc(d, k2.i, k2.ni); triL += k2.ni / 3; if (!eco && d < 60) { nB.ombrer(k2.i, k2.ni); triO += k2.ni / 3; } } }
      /* halos des lampes */
      if (ln) for (j = 0; j < nLA && iH.n < iH.max; j++) { o2 = j * 4; dx = LA[o2] - cx; dz = LA[o2 + 2] - cz; d = dx * dx + dz * dz; if (d > 4e6 || !boule(dx, LA[o2 + 1] - cy, dz, 2)) continue; a = iH.n++ * 4; iH.t[a] = LA[o2]; iH.t[a + 1] = LA[o2 + 1] - 0.1; iH.t[a + 2] = LA[o2 + 2]; iH.t[a + 3] = d > 4e4 && r.solFin && !r.solFin(dx + m[12], dz + m[14]) ? -LA[o2 + 3] : LA[o2 + 3]; }
      seaux.fill(0); for (j = 0; j < nV; j++) { a = Math.min(63, Math.floor(Math.sqrt(vD[j]) * 2.4)); seaux[a + 1]++; } for (j = 0; j < 64; j++) seaux[j + 1] += seaux[j]; for (j = 0; j < nV; j++) { a = Math.min(63, Math.floor(Math.sqrt(vD[j]) * 2.4)); vO[seaux[a]++] = j; }
      nB.n = 0; for (j = 0; j < nV; j++) nB.ajouter(vA[vO[j]], vN[vO[j]]);
      nB.fermer(); nA.fermer(); nT.fermer(); iB.fermer(); iA.fermer(); iH.fermer(); pM.envoyer(); pC.envoyer(); pB.envoyer(); pA.envoyer();
      d = triB + iB.n * 10 * 0.5; if (d > Q.tri * 1.02) aiseB = Math.max(0.35, aiseB - 0.02); else if (d < Q.tri * 0.82 && aiseB < 1) aiseB = Math.min(1, aiseB + 0.004);
      if (triL > (eco ? 7000 : 9500)) aiseO = Math.max(0.4, aiseO - 0.02); else if (triL < (eco ? 5500 : 7600) && aiseO < 1) aiseO = Math.min(1, aiseO + 0.004);
      d = triA + iA.n * 2; if (d > Q.triA) aiseA = Math.max(0.25, aiseA - 0.03); else if (d < Q.triA * 0.8 && aiseA < 1) aiseA = Math.min(1, aiseA + 0.006);
    };
    function lampesAllumees() { return (monde.nuit || 0) > 0.05; }

    /* ---------------------------------------------------------------- choisir, travailler */
    var FM = 512, fG = new Uint8Array(FM), fI = new Int32Array(FM), fD = new Float32Array(FM), nF = 0, tF = 0, choixT = 1e9, choixX = 1e9, choixZ = 1e9, reste = false, tFeux = 0;
    function demander(g, id, d) { var a; if (nF === FM) { if (d >= fD[FM - 1]) return; nF--; } for (a = nF; a > 0 && fD[a - 1] > d; a--) { fD[a] = fD[a - 1]; fI[a] = fI[a - 1]; fG[a] = fG[a - 1]; } fD[a] = d; fI[a] = id; fG[a] = g; nF++; }
    function choisir(x, z) {
      var s, c, k2, j, d, dx, dz, fin, o2, L, n = 0, nRefaits = 0, loin2 = Q.grand * serre + 60; nF = 0; choixX = x; choixZ = z; choixT = 0;
      if (pleine) { pleine = false; serre = Math.max(0.35, serre * 0.88); loin2 = Q.grand * serre + 60; } else if (serre < 1 && tasV.pris() < CV * 0.6) serre = Math.min(1, serre * 1.03);
      for (j = nBatis - 1; j >= 0; j--) { k2 = batis[j]; o2 = k2 * 12; d = Math.sqrt((TB[o2] - x) * (TB[o2] - x) + (TB[o2 + 2] - z) * (TB[o2 + 2] - z)) - TB[o2 + 11]; L = (bT[k2] > 24 ? Q.grand : Q.base) * serre; if (d > L + 90 || (bAv[k2] === 2 && d > Q.balcons + 55) || (bAv[k2] === 1 && d < Q.balcons + 6 && ++nRefaits < 4)) { if (d < L) { libererB(k2); if (batirB(k2, d < Q.balcons + 20)) continue; } else libererB(k2); } else if (dV[k2] >= 0 && d > Q.details + 26) libererD(k2); }
      for (j = 0; j < AMAX; j++) if (sId[j] >= 0) { o2 = sId[j] * 8; d = Math.sqrt((TA[o2] - x) * (TA[o2] - x) + (TA[o2 + 2] - z) * (TA[o2 + 2] - z)); if (d > Q.pres + 9) libererA(j); else n++; }
      for (s = 0; s < S.length; s++) {
        k2 = S[s]; if (!k2) continue; dx = Math.max(k2.ox - x, 0, x - k2.ox - SEC); dz = Math.max(k2.oz - z, 0, z - k2.oz - SEC); if (dx * dx + dz * dz > loin2 * loin2) continue;
        for (c = 0; c < NC2; c++) {
          dx = k2.ox + (c % NC + 0.5) * CEL - x; dz = k2.oz + (Math.floor(c / NC) + 0.5) * CEL - z; d = Math.sqrt(dx * dx + dz * dz) - 91; if (d > loin2) continue;
          for (j = k2.b0 + k2.cb.deb[c], fin = k2.b0 + k2.cb.deb[c + 1]; j < fin; j++) { if (bE[j] !== 1) continue; o2 = j * 12; d = Math.max(0, Math.sqrt((TB[o2] - x) * (TB[o2] - x) + (TB[o2 + 2] - z) * (TB[o2 + 2] - z)) - TB[o2 + 11]); L = (bT[j] > 24 ? Q.grand : Q.base) * serre; if (bV[j] < 0) { if (d < L + 30) demander(0, j, d); } else if (dV[j] < 0 && d < Q.details + 8 && !prog[j].nu) demander(1, j, d + 25); }
          if (dx * dx + dz * dz < (Q.pres + 100) * (Q.pres + 100)) for (j = k2.a0 + k2.ca.deb[c], fin = k2.a0 + k2.ca.deb[c + 1]; j < fin; j++) { o2 = j * 8; if (!TA[o2 + 3] || aS[j] >= 0) continue; d = Math.sqrt((TA[o2] - x) * (TA[o2] - x) + (TA[o2 + 2] - z) * (TA[o2 + 2] - z)); if (d < Q.pres + 3) demander(2, j, d * 0.7 + (TA[o2 + 3] < 2 ? 12 : 0)); }
        }
        for (j = k2.o0; j < k2.o0 + k2.no; j++) { d = Math.sqrt((oX[j] - x) * (oX[j] - x) + (oZ[j] - z) * (oZ[j] - z)); L = PORTEE[oT[j]] * Q.objets; if (oV[j] >= 0) { if (d > L + 40) libererO(j); } else if (oE[j] === 1 && d < L + 12 && !(oT[j] === O_AUTO && b.autosAilleurs)) demander(3, j, d); }
      }
      for (j = 0; j < RA.length; j++) { k2 = RA[j]; d = Math.sqrt((k2.x - x) * (k2.x - x) + (k2.z - z) * (k2.z - z)); if (k2.v >= 0) { if (d > 640) libererR(k2); } else if (d < 540) demander(4, j, d + 20); }
      /* trop d’arbres en volume pour les places : les plus lointains cèdent la leur aux plus proches, jusqu’à huit d’un coup (un seul, et les arbres du bord restaient plats dès 30 km/h) */
      if (n >= Q.arbres) for (s = 0, c = 0; c < nF && s < 8; c++) if (fG[c] === 2) {
        var pire = -1, pd = 0; for (j = 0; j < AMAX; j++) if (sId[j] >= 0) { o2 = sId[j] * 8; d = Math.sqrt((TA[o2] - x) * (TA[o2] - x) + (TA[o2 + 2] - z) * (TA[o2 + 2] - z)); if (d > pd) { pd = d; pire = j; } }
        if (pire < 0 || fD[c] / 0.7 >= pd - 5) break; libererA(pire); s++;
      }
    }
    function distB(id, x, z) { var o2 = id * 12; return Math.sqrt((TB[o2] - x) * (TB[o2] - x) + (TB[o2 + 2] - z) * (TB[o2 + 2] - z)) - TB[o2 + 11]; }
    /* un peu de travail ; vrai s’il en reste */
    function travailler(ms, x, z) {
      var fin = heure() + ms, s, k2, j, d, best, bs, ok; tF = 0;
      while (heure() < fin) {
        if (reste) {                                            // lecture des secteurs : le plus proche d’abord
          best = 1e18; bs = null; for (s = 0; s < S.length; s++) { k2 = S[s]; if (!k2 || (k2.fb >= k2.nb && k2.fa >= k2.na)) continue; d = Math.pow(k2.ox + SEC / 2 - x, 2) + Math.pow(k2.oz + SEC / 2 - z, 2); if (d < best) { best = d; bs = k2; } }
          if (!bs) { reste = false; choixT = 1e9; if (S.length) choisir(x, z); continue; }
          for (j = 0; j < 12; j++) { if (bs.fb < bs.nb) lireBatiment(bs, bs.fb++); else if (bs.fa < bs.na) lireArbre(bs, bs.fa++); }
          if (bs.fb >= bs.nb && bs.fa >= bs.na) choixT = 1e9;
          if (!(tF++ & 3) || !nF) continue;
        }
        if (!nF) break;
        ok = fG[0]; d = fI[0]; for (j = 1; j < nF; j++) { fD[j - 1] = fD[j]; fI[j - 1] = fI[j]; fG[j - 1] = fG[j]; } nF--;
        ok = ok === 0 ? (bE[d] === 1 && bV[d] < 0 ? batirB(d, distB(d, x, z) < Q.balcons + 20) : true) : ok === 1 ? (bV[d] >= 0 ? batirD(d) : true) : ok === 2 ? batirA(d) : ok === 3 ? (oV[d] < 0 ? batirO(d) : true) : batirR(d);
        if (!ok) { nF = 0; choixT = 1e9; break; }
      }
      return reste || nF > 0;
    }
    function majFeux() {                                        // la couleur vient de la circulation ; sinon un cycle de secours
      var s, j, k2, c, n; for (s = 0; s < S.length; s++) { k2 = S[s]; if (!k2) continue; for (j = k2.o0; j < k2.o0 + k2.no; j++) { if (oT[j] !== O_FEU || oV[j] < 0) continue; c = b.feuEn ? b.feuEn(oX[j] + X0, oZ[j] + Z0, oC[j] * 180 / Math.PI) : null; if (!c) { n = (MU.uTemps.value + (Math.abs(Math.sin(oC[j])) > 0.7 ? 20 : 0)) % 40; c = n < 16 ? 'vert' : n < 19 ? 'orange' : 'rouge'; } n = c === 'vert' ? 2 : c === 'orange' ? 1 : 0; if (n !== oFeu[j]) { oFeu[j] = n; batirO(j); } } }
    }
    b.maj = function (dt, camera, sujet) {
      if (mort) return; dt = dt || 0; camera.updateMatrixWorld(); var m = camera.matrixWorld.elements, x = m[12] - X0, z = m[14] - Z0, v; cx = x; cy = m[13]; cz = z; choixT += dt;
      if (Math.abs(x - choixX) + Math.abs(z - choixZ) > 7 || choixT > 0.6) choisir(x, z);
      travailler(Q.budget, x, z); majObjets(dt); majTrain(dt); tFeux += dt; if (tFeux > 0.2) { tFeux = 0; majFeux(); }
      U.uHeure.value = monde.heureActuelle === undefined ? monde.heure() : monde.heureActuelle; v = monde.meteo().vent; var f = Math.min(16, v.force * (1 + 0.3 * (v.rafales || 0))), a = (v.de + 180) * Math.PI / 180; U.uVent.value.set(Math.sin(a) * f * 0.16, -Math.cos(a) * f * 0.16, 0.3 + f * 0.11, 0);
      b.voir(camera, sujet);
    };
    b.preparer = function (x, z) {
      return new Promise(function (ok) { choisir(x - X0, z - Z0); (function suite() { if (mort) { ok(); return; } if (!nF && choixT > 1e8) choisir(x - X0, z - Z0); if (travailler(24, x - X0, z - Z0)) { if (!nF && !reste) choisir(x - X0, z - Z0); ceder(suite); } else { choisir(x - X0, z - Z0); if (nF && (b._tour | 0) < 6) { b._tour = (b._tour | 0) + 1; ceder(suite); } else { b._tour = 0; ok(); } } })(); });
    };
    b.heure = b.meteo = function () {};                          // tout est lu dans le socle à chaque image
    b.feuEn = null; b.autosAilleurs = !!o.autosAilleurs; b.libre = null;
    b.feu = function (n) { return b.feuDe ? b.feuDe(n) : 'vert'; };
    /* voitures en stationnement du relevé, à passer au module qui dessine la circulation */
    b.garees = function (x, z, rayon, liste) { var s, j, k2, n = 0, d; liste = liste || []; for (s = 0; s < S.length; s++) { k2 = S[s]; if (k2) for (j = k2.o0; j < k2.o0 + k2.no; j++) if (oT[j] === O_AUTO) { d = Math.pow(oX[j] + X0 - x, 2) + Math.pow(oZ[j] + Z0 - z, 2); if (d < rayon * rayon) { liste[n] = liste[n] || {}; liste[n].x = oX[j] + X0; liste[n].y = oY[j]; liste[n].z = oZ[j] + Z0; liste[n].cap = oC[j] * 180 / Math.PI; liste[n].variante = oP[j]; liste[n].d2 = d; n++; } } } liste.length = n; return liste; };

    /* ---------------------------------------------------------------- bilan */
    /* téléphone à la peine : maisons, détails, objets et arbres s’arrêtent plus tôt. Rend faux quand il n’y a plus rien à ôter. */
    var allege = 0;
    b.alleger = function () {
      if (allege >= 2) return false;
      allege++; Q.grand *= 0.72; Q.base *= 0.75; Q.balcons *= 0.7; Q.details *= 0.7; Q.objets *= 0.75; Q.foret *= 0.72; Q.plein *= 0.7; Q.arbres = Math.round(Q.arbres * 0.5); Q.tri *= 0.7; Q.triA *= 0.7; choixX = 1e9;
      return true;
    };
    b.stats = function () {
      return { appels: (nB.n ? 1 : 0) + (nA.n ? 1 : 0) + (nT.n ? 1 : 0) + (iB.n ? 1 : 0) + (iA.n ? 1 : 0) + (iH.n ? 1 : 0), triangles: Math.round(triB + iB.n * 10 + triL + triA + iA.n * 2 + iH.n * 2), batiments: Math.round(triB), loin: iB.n * 10, boites: iB.n, mobilier: Math.round(triL), arbres: Math.round(triA), silhouettes: iA.n, ombre: Math.round(triO), morceaux: nB.n, batis: nBatis, aFaire: nF, reste: reste, serre: +serre.toFixed(2), aise: [+aiseB.toFixed(2), +aiseA.toFixed(2)], sommets: tasV.pris(), indices: tasI.pris(), murs: tasM.pris(), cases: tasC.pris(), reserve: [CV, CI],
        octets: CV * 36 + CI * 4 + resT.octets + fac.c.octets + fac.n.octets + grappes.octets + sil.c.octets + sil.n.octets + pM.octets + pC.octets + pB.octets + pA.octets + Math.round(1024 * 640 * 4 * 1.333 + tailleO[0] * tailleO[1] * 4 * 1.333), octetsGeometrie: CV * 36 + CI * 4 + resT.octets, octetsImages: fac.c.octets + fac.n.octets + grappes.octets + sil.c.octets + sil.n.octets + Math.round(1024 * 640 * 4 * 1.333 + tailleO[0] * tailleO[1] * 4 * 1.333) };
    };
    b.detruire = function () { if (mort) return; mort = true; scene.remove(groupe); [fac.c, fac.n, grappes, sil.c, sil.n, pM, pC, pB, pA].forEach(function (x) { x.detruire(); }); if (txt) txt.tex.dispose(); jetables.forEach(function (x) { x.dispose(); }); jetables.length = 0; [mBati, mLoin, mArbre, mSilh, mHalo].forEach(function (x) { x.dispose(); }); A.forEach(function (x) { if (x && x.close) x.close(); }); };
    b.groupe = groupe; b.interne = { nappes: [nB, nA, nT], loin: iB, silh: iA, halos: iH, sil: sil, U: U, S: S, TA: TA, TB: TB, bE: bE, prog: prog, RA: RA, OM: OM, travailler: travailler };
    return b;
  }

  GG.sim.rue = { creer: creer, completer: completer, SORTES: SORTES, MISSIONS: MISSIONS, calcul: { degagement: degagement, EMPRISES: EMPRISES, grappe: grappe, GRAPPES: GRAPPES, Brouillon: Brouillon, vider: vider, programme: programme, batirBase: batirBase, raccourcir: raccourcir, batirDetails: batirDetails, redresser: redresser, decrire: decrire, hauteurEtage: hauteurEtage, modeleArbre: modeleArbre, planter: planter, objet: objet, poserObjet: poserObjet, voieFerree: voieFerree, batirVoie: batirVoie, batirTrain: batirTrain, oreilles: oreilles, convexes: convexes, convexe: convexe, aire: aire, dedans: dedans, simplifier: simplifier, boiteOrientee: boiteOrientee, ELEMENTS: ELEMENTS, ESSENCES: ESSENCES, VARIANTES: VARIANTES, VUES: VUES, HTYPE: HTYPE, IMAGES: IMAGES, ENSEIGNES: ENSEIGNES } };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.rue;
})(typeof self !== 'undefined' ? self : globalThis);
