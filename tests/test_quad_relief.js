/*
 * Crampons — les trois cartes telles qu’elles sont livrées (data/quad/cartes) : le décodeur js/sim/quad-relief.js, puis ce que contient chaque paquet
 * de sol (docs/JEU-QUAD.md, § 3.2) et la haute finesse (relief à 50 cm et natures à 1 m, § 3.4). Rien n’est comparé aux tableaux de fabrication : seulement au
 * relevé laser, en quelques points notés ici.
 *
 *   node tests/test_quad_relief.js [carte]
 */
'use strict';
var fs = require('fs'), path = require('path');
var RACINE = path.join(__dirname, '..'), DATA = path.join(RACINE, 'data', 'quad');
var O = require('../js/sim/outils.js');
var Relief = require('../js/sim/quad-relief.js');

var ok = 0, rates = [];
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail ? '  (' + detail + ')' : '')); }
}
function rond(v, n) { var p = Math.pow(10, n === undefined ? 2 : n); return Math.round(v * p) / p; }
/* temps de calcul du processus, en ms : la machine peut être très occupée par ailleurs */
function calcul() { var u = process.cpuUsage(); return (u.user + u.system) / 1000; }
/* Vitesse : ces essais gardent l’entrée de la mise en ligne, et les machines de GitHub ne sont ni aussi rapides ni aussi calmes que la nôtre. On vise un temps, on le dit s’il est
   dépassé ; on ne refuse que ce qui trahirait une vraie faute (plusieurs fois le temps visé). */
function lent(x, vise) { return x < vise ? '' : ' ; LENT : ' + vise + ' visé'; }
/* un décodage par tranches de 8 ms : combien de tranches, et combien dure une longue ; leur nombre dépend de la machine (moins elle va vite, plus il y en a) */
function gardeLaMain(long) {
  var tout = 0, haut; long.sort(function (x, y) { return x - y; }); long.forEach(function (x) { tout += x; }); haut = long[Math.floor(long.length * 0.95)];
  verifie(long.length >= Math.min(20, tout / 40) && haut <= 60 && long[long.length - 1] < Math.max(150, 0.3 * tout), 'la page garde la main', long.length + ' tranches, 95 % sous ' + rond(haut, 1) + ' ms, la pire ' + rond(long[long.length - 1], 1) + ' ms' + lent(haut, 14));
}
function tampon(f) { var b = fs.readFileSync(path.join(DATA, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }

/* altitudes du relevé laser de l’IGN : [x, z] en mètres depuis le coin nord-ouest, altitude en mètres (loin des petits ponts et des buses, que le jeu remblaie) */
var RELEVE = {
  barnabe: {
    pistes: [[2430, 2090, 971.02], [1032, 2012, 938.30], [1427, 1766, 939.66], [1045, 2423, 948.31], [1848, 1280, 969.31], [212, 2493, 947.03], [2119, 1726, 966.94], [1078, 590, 1094.47]],
    terrain: [[1938, 762, 1139.32], [942, 1355, 1002.06], [106, 2107, 957.94], [685, 486, 1044.06], [952, 826, 1031.29], [149, 880, 980.55]]
  },
  esterel: {
    pistes: [[1529, 1160, 197.20], [919, 586, 73.82], [2362, 2251, 70.89], [542, 176, 114.56], [909, 1780, 163.42], [2373, 1599, 133.55], [1736, 173, 34.13], [519, 2204, 191.53]],
    terrain: [[1731, 838, 247.74], [771, 1276, 102.78], [1725, 1964, 283.60], [1810, 590, 217.23], [1896, 1503, 114.34], [1134, 990, 136.79]]
  },
  esteron: {
    pistes: [[2174, 1628, 114.24], [2343, 2343, 101.55], [1747, 652, 130.63], [1533, 375, 125.85], [206, 1852, 562.41], [898, 1285, 380.09], [72, 950, 354.76], [1958, 1228, 115.06]],
    terrain: [[567, 1107, 380.44], [560, 1866, 482.11], [529, 2442, 514.57], [363, 249, 341.06], [1964, 2007, 98.09], [643, 567, 381.95]]
  }
};
/* et tous les 50 cm, entre les nœuds de la base : sur les pistes, puis là où le terrain est le plus rude (barres, marches, lapiaz, ravines) */
var FIN = {
  barnabe: {
    pistes: [[233.5, 2256, 947.39], [85.5, 765.5, 987.87], [1544.5, 2014.5, 943.09], [1524, 1191.5, 976.57], [2418.5, 2205, 967.49], [767, 230.5, 1126.08], [858.5, 2137.5, 940.76], [853.5, 80.5, 1135.08]],
    rude: [[188.5, 1545.5, 1004.41], [477, 2211.5, 939.91], [65.5, 505, 1014.64], [1512.5, 1172.5, 983.84], [1742.5, 1860.5, 956.1], [1535.5, 238.5, 1157.12], [273.5, 2395.5, 949.19], [2025.5, 1079.5, 1021.67], [1575.5, 2029.5, 947.86], [2379.5, 760.5, 1132.92]]
  },
  esterel: {
    pistes: [[1695.5, 1759, 229.62], [365.5, 2337, 208.37], [2002.5, 1643, 171.62], [865.5, 1854, 153.67], [1120.5, 979, 137.16], [620, 260.5, 104.72], [319.5, 671.5, 45.22], [569.5, 1954.5, 146.28]],
    rude: [[1144.5, 194.5, 132.74], [2253, 914.5, 157.47], [1912.5, 599.5, 234.11], [209.5, 1470.5, 247.61], [1682.5, 526.5, 157.14], [1700.5, 1705, 226.05], [1527.5, 876.5, 230.61], [2154.5, 1197.5, 133.99], [1651, 151.5, 53.1], [731, 2319.5, 252.36]]
  },
  esteron: {
    pistes: [[422.5, 2237, 540.78], [2327.5, 2247, 101.66], [480, 2473.5, 530.17], [1928.5, 1554, 114.95], [1734.5, 970.5, 117.67], [427.5, 995.5, 396.96], [1984.5, 1016, 125.05], [106.5, 773, 367.35]],
    rude: [[1909, 1004.5, 112.36], [2366.5, 1880.5, 105.07], [2483.5, 2477, 99.01], [1881.5, 1246.5, 115.38], [2115.5, 1426.5, 109.85], [466.5, 1819.5, 500.65], [1006, 433.5, 286.37], [416.5, 828.5, 430.12], [486.5, 2478.5, 527.82], [273.5, 977.5, 382.69]]
  }
};
/* départs promis par le cahier (§ 8.2), les premiers de chaque liste */
var PROMIS = {
  barnabe: { hameau: [1762, 1256], lune: [702, 1208], martine: [1774, 572], eynesi: [524, 626] },
  esterel: { monges: [1579, 2142], trayas: [1184, 2344], californie: [1523, 1047], 'maure-vieil': [414, 640] },
  esteron: { iscles: [1761, 1003], gravieres: [1983, 1887], plan: [740, 519], germaine: [878, 1325] }
};
var CLASSES = ['route', 'piste', 'chemin', 'sentier'];
/* le nombre de bouts de pistes, et la largeur au moins de chaque classe (m ; piste empierrée : 4,2 hors de Saint-Barnabé) */
var NOMBRE = { barnabe: 92, esterel: 75, esteron: 85 }, PLANCHER = { route: 3.4, piste: 2.6, chemin: 2, sentier: 1.5 };
/* gués de l’Estéron : un point au milieu de l’eau, d’amont en aval */
var GUES = [[1239, 156], [1607, 660], [1733, 879], [1872, 1071], [1992, 1219], [2241, 1521], [2372, 1669], [2436, 1803]];

function dansPolygone(P, x, z) {
  var d = false, i, j;
  for (i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) d = !d;
  return d;
}

/* l’axe d’une piste, un point par mètre environ, comme js/sim/quad-sol.js le trace : une courbe de Catmull-Rom → [[x, z, largeur], …] en mètres depuis le coin */
function axe(T, np, p) {
  var r = [], i, k, n, t, A = [];
  for (i = 0; i < p.n; i++) A.push([T[p.debut + i] / 20, T[np + p.debut + i] / 20, T[2 * np + p.debut + i] / 20]);
  for (i = 0; i < A.length - 1; i++) {
    var a = A[Math.max(0, i - 1)], b = A[i], c = A[i + 1], d = A[Math.min(A.length - 1, i + 2)];
    n = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1])));
    for (k = 0; k < n; k++) { t = k / n; r.push([0, 1].map(function (j) { return b[j] + 0.5 * t * (c[j] - a[j] + t * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j] + t * (3 * (b[j] - c[j]) + d[j] - a[j]))); }).concat([b[2] + (c[2] - b[2]) * t])); }
  }
  if (A.length) r.push(A[A.length - 1]);
  return r;
}

function relief(id, fin) {
  var b = tampon('cartes/' + id + '-relief.bin'), t0 = calcul(), D = Relief.toutDeSuite(b), t1 = calcul(), R = RELEVE[id], n = D.n;
  console.log('--- ' + id + ' : relief');
  verifie(n === 2561 && D.pas === 1 && D.h.length === n * n, '2 561 × 2 561 nœuds au mètre');
  verifie(t1 - t0 < 6000, 'décodé sans faire attendre', Math.round(t1 - t0) + ' ms de calcul' + lent(t1 - t0, 1500));
  function h(x, z) { return D.zero + D.h[z * n + x] * D.unite; }
  function ecart(l) { var s = 0, m = 0, i, e; for (i = 0; i < l.length; i++) { e = Math.abs(h(l[i][0], l[i][1]) - l[i][2]); s += e * e; m = Math.max(m, e); } return [Math.sqrt(s / l.length), m]; }
  var p = ecart(R.pistes), q = ecart(R.terrain);
  verifie(p[0] < 0.045 && p[1] < 0.12, 'fidèle au laser sur les pistes', 'écart type ' + rond(p[0] * 100, 1) + ' cm, au plus ' + rond(p[1] * 100, 1));
  verifie(q[0] < 0.08 && q[1] < 0.20, 'fidèle au laser ailleurs', 'écart type ' + rond(q[0] * 100, 1) + ' cm, au plus ' + rond(q[1] * 100, 1));
  /* par tranches : le même résultat, sans jamais garder la main longtemps */
  var long = [], t = 0, parts = 0, derniere = 0, vivant = true;
  function battre() { var k = calcul(); if (t) long.push(k - t); t = k; if (vivant) setImmediate(battre); }
  battre();
  Relief.decoder(b, { surPart: function (v) { parts++; if (v < derniere) derniere = 9; else if (derniere < 9) derniere = v; } }).then(function (E) {
    var i, d = 0;
    vivant = false;
    for (i = 0; i < E.h.length; i++) if (E.h[i] !== D.h[i]) d++;
    verifie(d === 0 && E.unite === D.unite && E.zero === D.zero, 'par tranches : exactement le même relief');
    gardeLaMain(long);
    verifie(parts > 20 && derniere === 1, 'l’avancement monte jusqu’au bout');
    /* un octet abîmé se voit */
    var c = new Uint8Array(b.slice(0)), leve = false;
    c[c.length >> 1] ^= 64;
    try { Relief.toutDeSuite(c.buffer); } catch (e) { leve = true; }
    verifie(leve, 'un fichier abîmé est refusé');
    fin(D);
  }).catch(function (e) { vivant = false; verifie(false, 'décodage par tranches', String(e)); fin(D); });
}

function sol(id, D, T) {
  var P = O.lirePaquet(tampon('cartes/' + id + '-sol.bin')), m = P.meta, c = T.cartes[id], n2 = 1281, n4 = 641, n = D.n, i, j, k, x, z, v;
  function h(x, z) {
    var a = Math.max(0, Math.min(n - 2, Math.floor(x))), b = Math.max(0, Math.min(n - 2, Math.floor(z))), u = x - a, w = z - b, o = b * n + a, H = D.h;
    return D.zero + D.unite * ((H[o] * (1 - u) + H[o + 1] * u) * (1 - w) + (H[o + n] * (1 - u) + H[o + n + 1] * u) * w);
  }
  console.log('--- ' + id + ' : sol');
  verifie(P.nature.length === n2 * n2 && P.humide.length === n4 * n4 && P.arbres.length === n4 * n4 && P.famille.length === n4 * n4 && P.eau.length === n4 * n4 && P.courant.length === 2 * n4 * n4, 'toutes les grilles, à leur taille');
  var np = P.pistes.length / 3, NAT = new Int32Array(16), bon = true, bon2 = true;
  for (i = 0; i < P.nature.length; i++) NAT[P.nature[i]]++;
  for (i = 14; i < 16; i++) if (NAT[i]) bon = false;
  for (i = 0; i < P.famille.length; i++) if (P.famille[i] > 13 || (P.famille[i] > 0) !== (P.arbres[i] > 0)) bon2 = false;
  verifie(bon, 'natures de 0 à 13', Array.prototype.map.call(NAT, function (q, i) { return q ? i + ' : ' + rond(100 * q / P.nature.length, 1) + ' %' : ''; }).filter(Boolean).join(', '));
  verifie(bon2, 'une essence partout où il y a une plante, et nulle part ailleurs');
  if (P.affleure) {                                                        /* section facultative : part de roche nue, puis de verdure, un nœud tous les 8 m */
    var rocher = 0, mesure = 0, ailleurs = 0, np8 = 321 * 321;
    for (j = 0; j < 321; j++) for (i = 0; i < 321; i++) {
      bon2 = false;
      for (k = 0; k < 81 && !bon2; k++) bon2 = P.nature[Math.max(0, Math.min(1280, j * 4 + (k % 9) - 4)) * n2 + Math.max(0, Math.min(1280, i * 4 + Math.floor(k / 9) - 4))] < 3;
      v = P.affleure[j * 321 + i] || P.affleure[np8 + j * 321 + i];
      if (bon2) { rocher++; if (v) mesure++; } else if (v) ailleurs++;
    }
    verifie(P.affleure.length === 2 * np8 && mesure > 0.5 * rocher && !ailleurs, 'roche à nu mesurée autour des rochers et des pierriers', rond(100 * mesure / rocher, 0) + ' % des nœuds, aucun ailleurs');
  }
  /* pistes */
  var somme = 0, saut = 0, etroit = 9, large = 0, haies = 0, tot = 0, sec = 0, km = 0;
  m.pistes.forEach(function (p) {
    if (p.debut !== somme) bon = false;
    somme += p.n;
    for (k = p.debut; k < p.debut + p.n; k++) {
      x = P.pistes[k] / 20; z = P.pistes[np + k] / 20; v = P.pistes[2 * np + k] / 20; etroit = Math.min(etroit, v); large = Math.max(large, v);
      if (k > p.debut) { var d = Math.hypot(x - P.pistes[k - 1] / 20, z - P.pistes[np + k - 1] / 20); saut = Math.max(saut, d); km += d / 1000; }
      i = Math.round(z / 4) * n4 + Math.round(x / 4); tot++;
      if (P.arbres[i] > 16) haies++;
      j = P.nature[Math.round(z / 2) * n2 + Math.round(x / 2)];
      if (j === p.nature || P.eau[i] > -32768) sec++;
    }
  });
  verifie(bon && somme === np, 'les pistes se suivent dans la section', m.pistes.length + ' bouts, ' + rond(km, 1) + ' km');
  verifie(saut < 12 && etroit >= 0.85 && large <= 18.6, 'points serrés, largeurs plausibles (18,5 m : la culée du pont Louis Nucéra)', 'pas ≤ ' + rond(saut, 1) + ' m, de ' + rond(etroit, 1) + ' à ' + rond(large, 1) + ' m de large');
  verifie(m.pistes.length === NOMBRE[id], 'autant de bouts qu’avant : leurs numéros servent ailleurs', String(m.pistes.length));
  /* la largeur est celle que l’on voit rouler sur la photo, avec un plancher jouable */
  var parClasse = {}, etroite = '';
  m.pistes.forEach(function (p, r) {
    for (k = p.debut; k < p.debut + p.n; k++) {
      v = P.pistes[2 * np + k] / 20; (parClasse[p.classe] = parClasse[p.classe] || []).push(v);
      if (v < (p.classe === 'piste' && id !== 'barnabe' ? 4.2 : PLANCHER[p.classe]) - 0.03) etroite = (p.nom || 'piste ' + r) + ', ' + rond(v, 1) + ' m';
    }
  });
  var medianes = CLASSES.map(function (q) { return parClasse[q].sort(function (x, y) { return x - y; })[parClasse[q].length >> 1]; });
  verifie(!etroite, 'aucune piste plus étroite que le jeu ne le permet', etroite);
  verifie(medianes[0] < 5.6 && medianes[1] < 4.6 && medianes[2] < 3.4 && medianes[3] < 2.3, 'ni avenue ni autoroute : largeurs médianes', CLASSES.map(function (q, i) { return q + ' ' + rond(medianes[i], 1) + ' m'; }).join(', '));
  verifie(haies / tot < 0.02, 'pas d’arbre au milieu des pistes', rond(100 * haies / tot, 2) + ' %');
  verifie(sec / tot > 0.85, 'la carte des natures connaît les pistes', rond(100 * sec / tot, 1) + ' %');
  /* classes : une route, une piste ou un chemin se montent partout où l’on a le droit d’aller ; les ravins et les marches sont l’affaire des sentiers */
  var AXES = m.pistes.map(function (p) { return axe(P.pistes, np, p); }), nb = {}, pire = 0, ou = '', penche = 0, lieu = '', serre = 0, coin = '', loin, nm = m.nMurs, M = P.murs;
  bon = true;
  m.pistes.forEach(function (p) { nb[p.classe] = (nb[p.classe] || 0) + 1; if (CLASSES.indexOf(p.classe) < 0 || !(p.difficulte >= (p.classe === 'sentier' ? 3 : 1) && p.difficulte <= 5)) bon = false; });
  verifie(bon && nb.piste > 3 && nb.chemin > 3 && nb.sentier > 3, 'chaque piste a sa classe et sa difficulté', CLASSES.map(function (q) { return q + ' ' + (nb[q] || 0); }).join(', '));
  var L = m.limite.map(function (q) { return [q[0] - c.x0, q[1] - c.z0]; });
  m.pistes.forEach(function (p, r) {
    if (p.classe === 'sentier') return;
    var A = AXES[r], y = [], tv = [], dd = [], q, w, a, b, e;
    for (k = 0; k < A.length; k++) {
      a = A[Math.max(0, k - 1)]; b = A[Math.min(A.length - 1, k + 1)]; e = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; x = -(b[1] - a[1]) / e * 0.55; z = (b[0] - a[0]) / e * 0.55;
      w = h(A[k][0] + x, A[k][1] + z); q = h(A[k][0] - x, A[k][1] - z); y.push((w + q) / 2); tv.push((w - q) / 1.1);
      dd.push(dansPolygone(L, A[k][0], A[k][1]));
    }
    for (k = 1; k < A.length - 1; k++) {
      if (!dd[k]) continue;
      q = Math.abs(y[k + 1] - y[k - 1]) / Math.hypot(A[k + 1][0] - A[k - 1][0], A[k + 1][1] - A[k - 1][1]);
      if (q > pire) { pire = q; ou = (p.nom || 'piste ' + r) + ' en ' + Math.round(A[k][0]) + ', ' + Math.round(A[k][1]); }
      q = Math.abs(tv[k - 1] + tv[k] + tv[k + 1]) / 3;                     /* le dévers sous les roues, sur trois mètres */
      if (q > penche) { penche = q; lieu = (p.nom || 'piste ' + r) + ' en ' + Math.round(A[k][0]) + ', ' + Math.round(A[k][1]); }
      for (i = 0; i < nm; i++) {                                           /* de combien (m) une boîte mord sur la voie */
        x = A[k][0] - M[i] / 20; z = A[k][1] - M[nm + i] / 20;
        if (x * x + z * z > 2500) continue;
        a = M[2 * nm + i] * Math.PI / 18000; w = A[k][2] / 2 - Math.hypot(Math.max(0, Math.abs(x * Math.sin(a) - z * Math.cos(a)) - M[4 * nm + i] / 40), Math.max(0, Math.abs(x * Math.cos(a) + z * Math.sin(a)) - M[3 * nm + i] / 40));
        if (w > serre) { serre = w; coin = (p.nom || 'piste ' + r) + ' en ' + Math.round(A[k][0]) + ', ' + Math.round(A[k][1]); }
      }
    }
  });
  verifie(pire < 0.45, 'routes, pistes et chemins : moins de 45 % sur deux mètres', rond(100 * pire, 0) + ' % au pire, ' + ou);
  verifie(penche < 0.45, 'et moins de 45 % de dévers', rond(100 * penche, 0) + ' % au pire, ' + lieu);
  verifie(serre < 0.35, 'aucune maison ne mord sur une voie', serre > 0 ? rond(serre) + ' m, ' + coin : 'toutes au large');
  /* ponts : le sol arrive à hauteur du tablier, à chaque culée */
  pire = 0;
  (m.ponts || []).forEach(function (q) {
    var d = Math.hypot(q.x2 - q.x1, q.z2 - q.z1), u = (q.x2 - q.x1) / d, w = (q.z2 - q.z1) / d;
    pire = Math.max(pire, Math.abs(h(q.x1 - c.x0 - u, q.z1 - c.z0 - w) - q.y1), Math.abs(h(q.x2 - c.x0 + u, q.z2 - c.z0 + w) - q.y2));
  });
  verifie(pire < 0.3 && (id !== 'esteron' || m.ponts.length === 2), 'ponts : le tablier touche le sol aux deux bouts', (m.ponts || []).length + ' pont(s), ' + rond(100 * pire, 0) + ' cm au plus');
  /* départs et limite */
  var dedans = true;
  L.forEach(function (q) { if (q[0] < 40 || q[1] < 40 || q[0] > 2520 || q[1] > 2520) dedans = false; });
  verifie(L.length > 12 && dedans, 'limite à 40 m au moins du bord', L.length + ' points');
  verifie(m.lieux.length >= 6 && m.lieux.length <= 12 && m.departs.length >= 6 && m.departs.length <= 8, 'lieux et départs', m.lieux.length + ' et ' + m.departs.length);
  Object.keys(PROMIS[id]).forEach(function (q, r) {
    var d = m.departs[r], p = PROMIS[id][q];
    verifie(d && d.id === q && Math.hypot(d.x - c.x0 - p[0], d.z - c.z0 - p[1]) < 32, 'départ promis : ' + q, d ? d.nom : 'absent');
  });
  var dehors = 0, mouille = 0, menteur = [];
  pire = loin = 0; ou = '';
  m.departs.forEach(function (d) {
    x = d.x - c.x0; z = d.z - c.z0;
    var p = Math.atan(Math.hypot(h(x + 1.5, z) - h(x - 1.5, z), h(x, z + 1.5) - h(x, z - 1.5)) / 3) * 57.3, q = 1e9;
    if (p > pire) { pire = p; ou = d.id; }
    m.pistes.forEach(function (p, r) { if (p.classe !== 'sentier') AXES[r].forEach(function (a) { q = Math.min(q, Math.hypot(a[0] - x, a[1] - z)); }); });
    loin = Math.max(loin, q);
    m.lieux.forEach(function (l) { if (l.nom === d.nom && Math.hypot(l.x - d.x, l.z - d.z) > 150) menteur.push(d.nom); });
    if (!dansPolygone(L, x, z)) dehors++;
    if (P.eau[Math.round(z / 4) * n4 + Math.round(x / 4)] > -32768) mouille++;
  });
  verifie(pire < 9, 'départs presque plats', rond(pire, 1) + '° (' + ou + ')');
  verifie(loin < 2 && !dehors && !mouille, 'départs sur une piste (jamais un sentier), dans la limite, au sec', rond(loin, 1) + ' m');
  verifie(!menteur.length, 'un départ qui porte le nom d’un lieu en est à moins de 150 m', menteur.join(', '));
  /* murs */
  var droit = true, sur = 0;
  for (i = 0; i < nm; i++) {
    x = M[i] / 20; z = M[nm + i] / 20; v = M[2 * nm + i] / 100;
    if (!(v >= 0 && v < 180.01) || M[6 * nm + i] <= M[5 * nm + i] || Math.abs(M[5 * nm + i] / 20 - h(x, z)) > 12) droit = false;
    var a = v * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a);
    for (k = 0; k < np; k += 2) {
      var ex = P.pistes[k] / 20 - x, ez = P.pistes[np + k] / 20 - z;
      if (Math.abs(ex * dx + ez * dz) < M[4 * nm + i] / 40 && Math.abs(ex * dz - ez * dx) < M[3 * nm + i] / 40 && dansPolygone(L, P.pistes[k] / 20, P.pistes[np + k] / 20)) { sur++; break; }
    }
  }
  verifie(M.length === Math.max(1, 7 * nm) && droit, 'murs : boîtes posées sur le sol', nm + ' boîtes');
  verifie(m.nMaisons <= nm && P.toits.length === nm - m.nMaisons && m.caches.length <= m.nMaisons, 'maisons du décor commun, puis les autres avec la couleur de leur toit', m.nMaisons + ' et ' + P.toits.length);
  verifie(sur === 0, 'aucune maison en travers d’une piste', sur + ' sur la voie');
  /* eau */
  var sous = 0, eaux = 0, vit = 0, creux = 0;
  for (j = 1; j < n4 - 1; j++) for (i = 1; i < n4 - 1; i++) {
    k = j * n4 + i;
    if (P.eau[k] === -32768) continue;
    v = P.eau[k] * 0.05 - h(i * 4, j * 4);
    if (v > 0.02) { eaux++; creux = Math.max(creux, v); }
    vit = Math.max(vit, Math.hypot(P.courant[k] - 128, P.courant[n4 * n4 + k] - 128) / 10);
    if (v > 0.10 && P.arbres[k] > 8) sous++;
  }
  console.log('       eau : ' + rond(eaux * 16 / 1e4, 1) + ' ha, ' + rond(creux, 2) + ' m au plus profond, courant ' + rond(vit, 1) + ' m/s au plus');
  verifie(sous === 0 && vit < 2 && creux < 5, 'rien ne pousse dans l’eau, courant et profondeur plausibles');
  if (id === 'esterel') {                                                  /* la mare au pied du mont Saint-Martin */
    k = 185 * n4 + 34;
    verifie(Math.abs(P.eau[k] * 0.05 - 59.1) < 0.11 && P.eau[k] * 0.05 - h(136, 740) > 0.3, 'la mare du mont Saint-Martin est en eau', rond(P.eau[k] * 0.05 - h(136, 740)) + ' m de fond');
  }
  if (id !== 'esteron') return;
  /* la rivière : la surface descend de gué en gué, et l’on y passe à pied sec ou presque */
  var avant = 1e9, descend = true, prof = [], sens = 0;
  GUES.forEach(function (g, r) {
    var s = 0, w = 0, bas = 1e9, a, b;
    for (b = -2; b <= 2; b++) for (a = -2; a <= 2; a++) { k = (Math.round(g[1] / 4) + b) * n4 + Math.round(g[0] / 4) + a; if (P.eau[k] > -32768 && P.eau[k] * 0.05 > h(4 * (Math.round(g[0] / 4) + a), 4 * (Math.round(g[1] / 4) + b)) + 0.05) { s += P.eau[k] * 0.05; w++; bas = Math.min(bas, P.eau[k] * 0.05); } }
    if (!w || s / w >= avant) descend = false;
    avant = s / w;
    prof.push(rond(s / w - h(g[0], g[1]), 2));
    k = Math.round(g[1] / 4) * n4 + Math.round(g[0] / 4);
    var q = GUES[Math.min(r + 1, GUES.length - 1)], p = GUES[r === GUES.length - 1 ? r - 1 : r];
    if ((P.courant[k] - 128) * (q[0] - p[0]) + (P.courant[n4 * n4 + k] - 128) * (q[1] - p[1]) > 0) sens++;
  });
  verifie(descend, 'd’un gué au suivant, l’eau descend');
  verifie(Math.min.apply(null, prof) > 0.1 && Math.max.apply(null, prof) < 0.6, 'gués de 0,1 à 0,6 m', prof.join(' '));
  verifie(sens === GUES.length, 'le courant va vers l’aval', sens + ' sur ' + GUES.length);
}

/* la haute finesse : relief à 50 cm et natures à 1 m */
function fin(id, D, suite) {
  var b = tampon('cartes/' + id + '-relief.bin'), f = tampon('cartes/' + id + '-fin.bin'), t0 = calcul(), E = Relief.toutDeSuite(b), t1 = calcul(), G = Relief.toutDeSuite(b, f), t2 = calcul(), F = G.fin, n = 5121, m = 2561, i, j, k, d = 0;
  console.log('--- ' + id + ' : haute finesse');
  verifie(F.n === n && F.e instanceof Int8Array && F.e.length === n * n && F.nature instanceof Uint8Array && F.nature.length === m * m && F.unite > 0.004 && F.unite < 0.021, '5 121² nœuds à 50 cm, 2 561² natures à 1 m', 'unité ' + rond(F.unite * 100, 2) + ' cm');
  for (i = 0; i < D.h.length; i++) if (G.h[i] !== D.h[i] || E.h[i] !== D.h[i]) d++;
  verifie(!d && G.zero === D.zero && E.fin === undefined, 'la base ne change pas, et se passe du reste');
  verifie(t2 - t1 - (t1 - t0) < 6000, 'décodée sans faire attendre (0,7 s de plus, au calme)', Math.round(t2 - t1 - (t1 - t0)) + ' ms de calcul' + lent(t2 - t1 - (t1 - t0), 1500));
  verifie(F.e.byteLength + F.nature.byteLength < 35e6, 'en moins de 35 Mo', rond((F.e.byteLength + F.nature.byteLength) / 1e6, 1) + ' Mo rendus');
  /* hauteur au nœud (i, j) du demi-mètre : la règle du cahier */
  function b1(i, j) { return D.h[Math.max(0, Math.min(m - 1, j)) * m + Math.max(0, Math.min(m - 1, i))]; }
  function ligne(i, j) { return i & 1 ? (9 * (b1(i >> 1, j) + b1((i >> 1) + 1, j)) - b1((i >> 1) - 1, j) - b1((i >> 1) + 2, j)) / 16 : b1(i >> 1, j); }
  function h(x, z) { var i = Math.round(2 * x), j = Math.round(2 * z), v = j & 1 ? (9 * (ligne(i, j >> 1) + ligne(i, (j >> 1) + 1)) - ligne(i, (j >> 1) - 1) - ligne(i, (j >> 1) + 2)) / 16 : ligne(i, j >> 1); return D.zero + v * D.unite + F.e[j * n + i] * F.unite; }
  function ecart(l) { var s = 0, q = 0, i, e; for (i = 0; i < l.length; i++) { e = Math.abs(h(l[i][0], l[i][1]) - l[i][2]); s += e * e; q = Math.max(q, e); } return [Math.sqrt(s / l.length), q]; }
  var p = ecart(FIN[id].pistes), q = ecart(FIN[id].rude);
  verifie(p[0] < 0.015 && p[1] < 0.03, 'fidèle au laser sur les pistes', 'écart type ' + rond(p[0] * 100, 1) + ' cm, au plus ' + rond(p[1] * 100, 1));
  verifie(q[0] < 0.03 && q[1] < 0.08, 'fidèle au laser là où le terrain est rude', 'écart type ' + rond(q[0] * 100, 1) + ' cm, au plus ' + rond(q[1] * 100, 1));
  /* aux nœuds communs, la haute finesse ne fait que corriger la base : de quelques centimètres */
  var s = 0, w = 0;
  for (j = 0; j < n; j += 2) for (i = 0; i < n; i += 2) { k = F.e[j * n + i] * F.unite; s += k * k; w++; }
  s = Math.sqrt(s / w);
  verifie(s > 0.005 && s < 0.06, 'aux nœuds communs, elle s’accorde avec la base', rond(s * 100, 1) + ' cm d’écart type');
  /* natures */
  var P = O.lirePaquet(tampon('cartes/' + id + '-sol.bin')), np = P.pistes.length / 3, mauvaises = 0, seules = 0, pareil = 0, sur = 0, tot = 0, large = 0, voulu = 0, noye = 0, eaux = 0, N = F.nature, x, z, u, v;
  for (i = 0; i < N.length; i++) if (N[i] > 13) mauvaises++;
  verifie(!mauvaises, 'natures de 0 à 13');
  for (j = 1; j < m - 1; j++) for (i = 1; i < m - 1; i++) { k = j * m + i; v = N[k]; if (v !== N[k - 1] && v !== N[k + 1] && v !== N[k - m] && v !== N[k + m]) seules++; }
  verifie(seules / N.length < 0.002, 'ni poivre ni sel : presque aucun nœud seul de sa nature', rond(100 * seules / N.length, 3) + ' %');
  for (j = 0; j < 1281; j++) for (i = 0; i < 1281; i++) if (P.nature[j * 1281 + i] === N[2 * j * m + 2 * i]) pareil++;
  pareil /= 1281 * 1281;
  verifie(id === 'barnabe' ? pareil > 0.5 && pareil < 0.8 : pareil > 0.95, id === 'barnabe' ? 'dans le lapiaz, l’herbe et la terre reprennent leur place entre les dalles' : 'd’accord avec les natures à 2 m', rond(100 * pareil, 1) + ' % de nœuds pareils');
  P.meta.pistes.forEach(function (p) {
    for (k = p.debut; k < p.debut + p.n - 1; k++) {
      x = P.pistes[k] / 20; z = P.pistes[np + k] / 20; i = Math.round(z / 4) * 641 + Math.round(x / 4);
      if (P.eau[i] > -32768) continue;
      tot++; if (N[Math.round(z) * m + Math.round(x)] === p.nature) sur++;
      if (p.nature !== 10) continue;                                       /* la chaussée a sa vraie largeur : on compte, en travers, ce qui est du goudron */
      u = P.pistes[k + 1] / 20 - x; v = P.pistes[np + k + 1] / 20 - z; d = Math.hypot(u, v) || 1; voulu += Math.max(1.5, P.pistes[2 * np + k] / 20);
      for (i = -40; i <= 40; i++) if (N[Math.min(m - 1, Math.max(0, Math.round(z + u / d * i / 5))) * m + Math.min(m - 1, Math.max(0, Math.round(x - v / d * i / 5)))] === 10) large += 0.2;
    }
  });
  verifie(sur / tot > 0.97, 'elles connaissent les pistes', rond(100 * sur / tot, 1) + ' %');
  verifie(large / voulu > 0.9 && large / voulu < 1.35, 'le goudron a la largeur de sa chaussée', rond(large / voulu) + ' fois');
  for (j = 0; j < 641; j++) for (i = 0; i < 641; i++) { k = j * 641 + i; if (P.eau[k] === -32768 || P.eau[k] * 0.05 - h(4 * i, 4 * j) < 0.15) continue; eaux++; v = N[4 * j * m + 4 * i]; if (v === 7 || v === 8 || v === 10) noye++; }
  verifie(noye <= 0.01 * eaux, 'ni herbe ni litière sous l’eau', noye + ' nœuds sur ' + eaux);
  /* un fichier abîmé, tronqué, ou celui d’une autre carte : refusé */
  function refuse(t, base) { try { Relief.toutDeSuite(base || b, t); return false; } catch (e) { return true; } }
  function gate(o, bit) { var c = new Uint8Array(f.slice(0)); c[o] ^= bit; return c.buffer; }
  verifie(refuse(gate(f.byteLength >> 1, 64)) && refuse(gate(f.byteLength - 3, 1)) && refuse(gate(60, 2)) && refuse(gate(6000, 128)), 'un octet abîmé, où qu’il soit : refusé');
  verifie(refuse(f.slice(0, f.byteLength - 1000)) && refuse(f.slice(0, 40)) && refuse(new ArrayBuffer(0 + 4)), 'un fichier tronqué : refusé');
  verifie(refuse(f, tampon('cartes/' + (id === 'barnabe' ? 'esterel' : 'barnabe') + '-relief.bin')), 'la haute finesse d’une autre base : refusée');
  /* par tranches */
  var long = [], t = 0, vivant = true, derniere = 0, parts = 0;
  function battre() { var k = calcul(); if (t) long.push(k - t); t = k; if (vivant) setImmediate(battre); }
  battre();
  Relief.decoder(b, { fin: f, surPart: function (v) { parts++; if (v < derniere) derniere = 9; else if (derniere < 9) derniere = v; } }).then(function (H) {
    var i, d = 0, A = H.fin.e, B = F.e;
    vivant = false;
    for (i = 0; i < A.length; i++) if (A[i] !== B[i]) d++;
    for (i = 0; i < N.length; i++) if (H.fin.nature[i] !== N[i]) d++;
    verifie(!d, 'par tranches : exactement le même sol');
    gardeLaMain(long);
    verifie(parts > 20 && derniere === 1, 'l’avancement monte jusqu’au bout', parts + ' pas, dernier ' + derniere);
    suite();
  }).catch(function (e) { vivant = false; verifie(false, 'décodage par tranches', String(e && e.stack || e)); suite(); });
}

function photo(id) {
  var b = fs.readFileSync(path.join(DATA, 'cartes', id + '-photo.webp')), t = b.toString('latin1', 12, 16), l = 0, h = 0;
  if (t === 'VP8 ') { l = b.readUInt16LE(26) & 16383; h = b.readUInt16LE(28) & 16383; }
  else if (t === 'VP8X') { l = 1 + b.readUIntLE(24, 3); h = 1 + b.readUIntLE(27, 3); }
  verifie(t === 'VP8 ' && l === 2048 && h === 2048 && b.length <= 520000, 'photo 2 048², sans couche alpha', Math.round(b.length / 1000) + ' Ko');
}

(function () {
  var T = JSON.parse(fs.readFileSync(path.join(DATA, 'quad.json'), 'utf8')), ids = process.argv[2] ? [process.argv[2]] : Object.keys(RELEVE), poids = 0, lourd = 0, faux = [];
  console.log('--- table des matières');
  Object.keys(T.fichiers).forEach(function (f) {
    var q = path.join(DATA, f);
    if (!fs.existsSync(q) || fs.statSync(q).size !== T.fichiers[f]) faux.push(f);
    if (/^cartes\/.*-fin\.bin$/.test(f)) lourd = Math.max(lourd, T.fichiers[f]);
    else if (f.indexOf('cartes/') === 0 && !/-hd\.bin$/.test(f)) poids += T.fichiers[f];
  });
  verifie(!faux.length, 'quad.json pèse juste', faux.length ? 'à refaire (outils/quad/table.py) : ' + faux.join(', ') : Object.keys(T.fichiers).length + ' fichiers');
  verifie(poids <= 4.4e6, 'la base des trois cartes en 4,4 Mo au plus', rond(poids / 1e6, 2) + ' Mo');
  verifie(lourd > 0 && lourd <= 3.5e6, 'et chaque relief fin en 3,5 Mo au plus', rond(lourd / 1e6, 2) + ' Mo pour le plus lourd');
  (function suivant() {
    var id = ids.shift();
    if (!id) {
      console.log(rates.length ? '\n' + rates.length + ' ÉCHEC(S) : ' + rates.join(' ; ') : '\nCartes de Crampons OK (' + ok + ' vérifications).');
      process.exit(rates.length ? 1 : 0);
    }
    relief(id, function (D) {
      try { sol(id, D, T); photo(id); fin(id, D, suivant); } catch (e) { verifie(false, id + ' : lecture du sol', String(e && e.stack || e)); suivant(); }
    });
  })();
})();
