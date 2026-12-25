/*
 * Corniche — la rue : tout ce que js/sim/voiture-rue.js calcule avant de dessiner.
 * Pas d’écran ici : on bâtit chaque maison, chaque arbre, chaque objet, la voie ferrée et le train, sur les vraies données.
 *
 *   node tests/test_voiture_rue.js
 */
'use strict';
var fs = require('fs'), path = require('path');
var RACINE = path.join(__dirname, '..');
var O = require('../js/sim/outils.js');
var Route = require('../js/sim/voiture-route.js');
var RUE = require('../js/sim/voiture-rue.js'), C = RUE.calcul;

var ok = 0, rates = [], T0 = Date.now();
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail !== undefined ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail !== undefined ? '  (' + detail + ')' : '')); }
}
function rond(v, n) { var p = Math.pow(10, n === undefined ? 2 : n); return Math.round(v * p) / p; }
function bin(f) { var b = fs.readFileSync(path.join(RACINE, 'data', 'corniche', f)); return O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
/* un brouillon sain : aucun nombre faux, aucun indice hors du morceau */
function sain(E) {
  var i; if (E.deborde) return 'plein'; if (!E.n || !E.ni) return 'vide'; if (E.ni % 3) return 'triangles incomplets';
  for (i = 0; i < E.n * 4; i++) if (!(Math.abs(E.P[i]) < 3e4)) return 'nombre faux';
  for (i = 0; i < E.ni; i++) if (E.I[i] >= E.n) return 'indice hors du morceau';
  return '';
}
function bornes(E) { var i, b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 }; for (i = 0; i < E.n; i++) { b.x0 = Math.min(b.x0, E.P[i * 4]); b.x1 = Math.max(b.x1, E.P[i * 4]); b.y0 = Math.min(b.y0, E.P[i * 4 + 1]); b.y1 = Math.max(b.y1, E.P[i * 4 + 1]); b.z0 = Math.min(b.z0, E.P[i * 4 + 2]); b.z1 = Math.max(b.z1, E.P[i * 4 + 2]); } return b; }
var E = C.Brouillon(26000);

/* ================================================================== les contours */
console.log('--- Contours');
(function () {
  var formes = { carre: [[0, 10, 10, 0], [0, 0, 8, 8]], L: [[0, 20, 20, 8, 8, 0], [0, 0, 7, 7, 18, 18]], T: [[0, 24, 24, 16, 16, 8, 8, 0], [0, 0, 6, 6, 20, 20, 6, 6]] }, k, X, Z, l, s, i, t, a;
  for (k in formes) {
    X = formes[k][0]; Z = formes[k][1]; l = C.oreilles(X, Z); s = 0;
    for (i = 0; i < l.length; i += 3) { t = [l[i], l[i + 1], l[i + 2]]; a = (X[t[1]] - X[t[0]]) * (Z[t[2]] - Z[t[0]]) - (X[t[2]] - X[t[0]]) * (Z[t[1]] - Z[t[0]]); s += Math.abs(a) / 2; }
    verifie(l.length === (X.length - 2) * 3 && Math.abs(s - Math.abs(C.aire(X, Z))) < 1e-6, 'plan « ' + k + ' » découpé sans trou ni recouvrement', rond(s) + ' m²');
  }
  verifie(C.dedans(formes.L[0], formes.L[1], 4, 12) && !C.dedans(formes.L[0], formes.L[1], 14, 12), 'dedans, dehors : le creux du L est dehors');
})();

/* ================================================================== les arbres */
console.log('--- Arbres');
(function () {
  var e, v, M, mal = [], i, tri = 0, n = 0, haut = [];
  for (e = 0; e < C.ESSENCES.length; e++) for (v = 0; v < C.VARIANTES[e]; v++) {
    M = C.modeleArbre(e, v + 1); n++; tri = Math.max(tri, M.I.length / 3);
    for (i = 0; i < M.n * 3; i++) if (!(Math.abs(M.P[i]) < 60)) { mal.push(C.ESSENCES[e] + ' : nombre faux'); break; }
    for (i = 0; i < M.I.length; i++) if (M.I[i] >= M.n) { mal.push(C.ESSENCES[e] + ' : indice'); break; }
    if (Math.abs(M.cime - M.haut) > M.haut * 0.35 + 0.3) mal.push(C.ESSENCES[e] + ' : cime à ' + rond(M.cime) + ' m pour ' + M.haut);
    haut.push(M.haut);
    C.vider(E); C.planter(E, M, 100, 20, -50, M.haut, 1, 0.4); if (sain(E)) mal.push(C.ESSENCES[e] + ' planté : ' + sain(E));
  }
  verifie(!mal.length, n + ' modèles d’arbres sains, à leur hauteur', mal.slice(0, 4).join(' ; ') || undefined);
  verifie(tri <= 800, 'aucun arbre au-dessus de 800 triangles (la végétation entière est tenue à 24 000)', tri);
})();

/* ================================================================== le mobilier et les missions */
console.log('--- Objets');
(function () {
  var t, v, mal = [], n = 0, tri = 0, b, k, m, src, genres = {}, inconnus = [];
  for (k in RUE.SORTES) { t = RUE.SORTES[k]; for (v = 0; v < (t === 1 ? 24 : 3); v++) {
    C.vider(E); C.objet(E, t, t === 18 ? 40 : v, {}); if (!E.n) { if (!v) mal.push(k + ' vide'); continue; }
    n++; tri = Math.max(tri, E.ni / 3); m = sain(E); b = bornes(E); if (m) mal.push(k + ' ' + v + ' ' + m); if (b.y0 < (t ? -0.7 : -1.7) || b.y1 > 13 || b.x1 - b.x0 > 13 || b.z1 - b.z0 > 13) mal.push(k + ' ' + v + ' de ' + [b.x0, b.x1, b.y0, b.y1, b.z0, b.z1].map(function (q) { return rond(q, 1); }).join(' '));
  } }
  for (k in RUE.MISSIONS) { C.vider(E); C.objet(E, RUE.MISSIONS[k], 1, { large: 3, long: 5, haut: 1 }); n++; m = sain(E); if (m) mal.push(k + ' ' + m); tri = Math.max(tri, E.ni / 3); }
  verifie(!mal.length, n + ' objets sains, à leur taille', mal.slice(0, 5).join(' ; ') || undefined);
  verifie(tri <= 1300, 'aucun objet trop lourd', tri + ' triangles au plus');
  /* chaque genre d’objet que posent les missions a son dessin */
  src = path.join(RACINE, 'js', 'sim', 'voiture-missions.js');
  if (fs.existsSync(src)) {
    fs.readFileSync(src, 'utf8').replace(/\bobjet\('([a-z-]+)'/g, function (a, g) { genres[g] = true; return a; });
    for (k in genres) if (RUE.MISSIONS[k] === undefined && RUE.SORTES[k] === undefined) inconnus.push(k);
    verifie(!inconnus.length && Object.keys(genres).length > 4, 'tous les objets des missions sont connus de la rue', inconnus.join(' ') || Object.keys(genres).join(' '));
  }
  /* poser : le devant regarde le cap, le pied reste au sol, une chute couche l’objet */
  C.vider(E); C.objet(E, RUE.MISSIONS.cone, 0, {}); b = bornes(E); var h = b.y1; C.poserObjet(E, 0, 50, 10, 60, 0, 0, 0, 0); b = bornes(E);
  verifie(Math.abs(b.y0 - 10) < 0.05 && Math.abs(b.y1 - 10 - h) < 0.01 && Math.abs((b.x0 + b.x1) / 2 - 50) < 0.05, 'un cône posé tient debout', rond(h) + ' m');
  C.vider(E); C.objet(E, RUE.MISSIONS.cone, 0, {}); C.poserObjet(E, 0, 50, 10, 60, 0, 1.45, 1, 0); b = bornes(E);
  verifie(b.y1 - 10 < h * 0.75 && b.x1 - 50 > h * 0.7, 'renversé vers l’est, il est couché vers l’est');
})();

if (!fs.existsSync(path.join(RACINE, 'data', 'corniche', 'reseau.bin'))) { console.log('data/corniche absent : la suite est passée.'); process.exit(rates.length ? 1 : 0); }
var index = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'corniche', 'corniche.json')));
var r = Route.creer(bin('reseau.bin'), index), S = {}, H = {}, c0, X0 = index.zone.x0, Z0 = index.zone.z0, SEC = index.secteur || 2048, s = r.nouveau();
for (c0 in index.secteurs) { S[c0] = bin('s/' + c0 + '.bin'); H[c0] = bin('b/' + c0 + '.bin'); }

/* ================================================================== les tours aveugles du relevé */
console.log('--- Tours');
(function () {
  /* une maison de 10 × 10 m et 8 m de haut, une cage de 4 × 4 m et 18 m collée à elle, la même isolée, un clocher */
  function carre(c) { return [c * 32, 0, 0, c * 32, -c * 32, 0]; }
  var q = [[0, 0, 10, 80, 0], [320, 0, 4, 185, 4], [1600, 0, 4, 185, 4], [3200, 0, 4, 185, 5], [4800, 0, 9, 200, 2]], F = { ns: [], bx: [], bz: [], bh: [], bp: [], st: [], dx: [], dz: [] }, c, n, i, a, h, o, x, z, u, w, forts = 0, t;
  q.forEach(function (b) { var l = carre(b[2]); F.ns.push(4); F.bx.push(b[0]); F.bz.push(b[1]); F.bh.push(b[3]); F.bp.push(400); F.st.push(b[4]); for (i = 0; i < 6; i += 2) { F.dx.push(l[i]); F.dz.push(l[i + 1]); } });
  n = C.raccourcir(F); verifie(n === 2 && F.bh[0] === 80 && F.bh[1] === 83 && F.bh[2] === 52 && F.bh[3] === 185 && F.bh[4] === 200, 'une tour de 16 m² redescend au toit voisin, ou à sa taille si elle est seule ; clocher et immeuble restent', F.bh.join(' '));
  verifie(C.raccourcir(F) === 0, 'une seconde passe ne change rien');
  function hautes() { var forts = 0; for (c in H) for (i = 0, o = 0; i < H[c].ns.length; i++) { a = x = z = 0; for (w = 1; w < H[c].ns[i]; w++, o++) { u = x + H[c].dx[o]; h = z + H[c].dz[o]; a += x * h - u * z; x = u; z = h; } a = Math.abs(a) / 2048; if (a < 20 && H[c].bh[i] > 120 && H[c].st[i] < 5) forts++; } return forts; }
  var avant = hautes(); n = 0; t = process.cpuUsage().user; for (c in H) n += C.raccourcir(H[c]); t = (process.cpuUsage().user - t) / 1000; forts = hautes();
  verifie(n > 300 && n < 1500 && forts < avant * 0.65, 'vraies données : il ne reste de tours fines que contre un voisin aussi haut', n + ' raccourcies ; de moins de 20 m² et plus de 12 m : ' + avant + ' avant, ' + forts + ' après, ' + rond(t, 0) + ' ms');
})();

/* ================================================================== les lampadaires ajoutés */
console.log('--- Éclairage public');
(function () {
  var c, q, avant = {}, k, i, x, z, sur = 0, n = 0, max = 0, t = process.cpuUsage().user, mal = 0, pres = 0, L = [], j;
  for (c in H) avant[c] = H[c].ox ? H[c].ox.length : 0;
  for (c in H) RUE.completer(c, H[c], r);
  t = (process.cpuUsage().user - t) / 1000;
  for (c in H) {
    k = H[c].ox ? H[c].ox.length : 0; max = Math.max(max, k); q = c.split('_');
    ['oz', 'oy', 'oc', 'ot', 'op'].forEach(function (f) { if (k && H[c][f].length !== k) mal++; });
    for (i = avant[c]; i < k; i++) { n++; x = X0 + q[0] * SEC + H[c].ox[i] / 32; z = Z0 + q[1] * SEC + H[c].oz[i] / 32; if (H[c].ot[i] !== 0) mal++; L.push(x, z); if (r.proche(x, z, H[c].oy[i] * 0.05 - 20 + 0.5, s) && Math.abs(s.d) < (s.d > 0 ? s.ld : s.lg) - 0.1) sur++; }
  }
  for (i = 0; i < L.length; i += 2) for (j = i + 2; j < L.length; j += 2) if (Math.abs(L[i] - L[j]) < 6 && Math.abs(L[i + 1] - L[j + 1]) < 6) pres++;
  verifie(n > 400 && !mal, 'lampadaires ajoutés le long des rues', n + ', ' + max + ' objets au plus par secteur, ' + rond(t, 0) + ' ms');
  verifie(sur === 0, 'aucun sur la chaussée', sur);
  verifie(pres < n * 0.03, 'presque jamais deux au même endroit', pres);
  k = {}; for (c in H) k[c] = H[c].ox ? H[c].ox.length : 0; for (c in H) RUE.completer(c, H[c], r); for (c in H) if ((H[c].ox ? H[c].ox.length : 0) !== k[c]) mal++;
  verifie(!mal, 'compléter deux fois n’ajoute rien');
})();
/* le relevé plante panneaux, scooters, tables et bancs au bord du bitume, parfois dessus : « completer » les range hors du passage */
(function () {
  var c, q, H2, i, a, g, x, z, y, t, p, m, u, v, k = { t: -1, i: 0 }, n = 0, sur = [], murs = [], potence = 0, caches = 0, P = RUE.SORTES;
  function chaussee(x2, z2, y2) { k.t = -1; r.sol(x2, z2, y2 + 0.6, s, k); return s.type === 'chaussee' && Math.abs(s.y - y2) < 1.6; }
  /* de combien ce point entre dans ce qui borde la rue : mur, rocher ou façade (bords 7 à 9) */
  function dansMur(x2, z2, y2) { if (!r.proche(x2, z2, y2 + 0.5, s) || Math.abs(s.y - y2) > 1.6) return 0; var b = s.d > 0 ? s.bd : s.bg, m = Math.abs(s.d) - (s.d > 0 ? s.ld + s.ad : s.lg + s.ag); return b > 6 && b < 10 && m < 1.9 ? m : 0; }
  for (c in H) {
    H2 = H[c]; q = c.split('_');
    for (i = 0; H2.ot && i < H2.ot.length; i++) {
      t = H2.ot[i]; p = H2.op[i]; g = C.EMPRISES[t]; if ((t !== P.panneau && !g) || t === P.lampadaire) continue;
      x = X0 + q[0] * SEC + H2.ox[i] / 32; z = Z0 + q[1] * SEC + H2.oz[i] / 32; y = H2.oy[i] * 0.05 - 20; a = H2.oc[i] * Math.PI / 128; if (y < -15) { caches++; continue; } n++;
      if (t === P.panneau) {
        if (p > 31) { potence++; k.t = -1; r.sol(x, z, y - 1.6, s, k); if (y + 1.5 - s.y < 3.4) sur.push(c + ':' + i + ' trop basse'); continue; }      // en potence : le bas de sa plaque au-dessus du gabarit
        m = p === 8 || p === 9 ? 0.85 : p === 6 ? 0.40 : p > 2 && p < 12 ? 0.47 : 0.36; for (u = -1; u < 2; u++) if (chaussee(x + Math.cos(a) * m * u, z + Math.sin(a) * m * u, y)) { sur.push(c + ':' + i + ' panneau ' + p); break; }
      } else for (u = 0; u < 4; u++) { v = g[2 + (u >> 1)] * 0.95; m = g[u & 1] * 0.95; if (chaussee(x - Math.cos(a) * m + Math.sin(a) * v, z - Math.sin(a) * m - Math.cos(a) * v, y)) { sur.push(c + ':' + i + ' sorte ' + t); break; } }
      if (t !== P.panneau) for (u = 0; u < 4; u++) { v = g[2 + (u >> 1)]; m = g[u & 1]; if (dansMur(x - Math.cos(a) * m + Math.sin(a) * v, z - Math.sin(a) * m - Math.cos(a) * v, y) > 0.1) { murs.push(c + ':' + i + ' sorte ' + t); break; } }
    }
  }
  verifie(!murs.length, 'ni scooter, ni table, ni banc encastré dans un mur ou une façade', murs.length + (murs.length ? ' : ' + murs.slice(0, 5).join(', ') : ''));
  verifie(n > 1500 && !sur.length && caches < 120, 'panneaux, scooters, tables et bancs hors du passage des voitures', n + ' posés, dont ' + potence + ' panneaux en potence, ' + caches + ' sans place' + (sur.length ? ' ; ' + sur.length + ' dessus : ' + sur.slice(0, 5).join(', ') : ''));
})();
/* la dalle du quai (missions 16 et 17) : la maison que le relevé pose en travers s’efface, et elle seule */
(function () {
  var L = index.lieux.filter(function (l) { return l.id === 'quai-nice'; })[0], a = L.cap * Math.PI / 180, A = { x: L.x + 6 * Math.cos(a), z: L.z + 6 * Math.sin(a), cap: L.cap, long: 124, large: 36 }, l = [];
  ['0_2', '0_3', '1_3'].forEach(function (c) { var h = bin('b/' + c + '.bin'), g = bin('b/' + c + '.bin'), i; RUE.completer(c, h, r); RUE.completer(c, g, r, A); for (i = 0; i < h.bh.length; i++) if (h.bh[i] !== g.bh[i]) l.push(c + '/' + i + (g.bh[i] ? ' changée' : '')); });
  verifie(l.join() === '0_3/1942', 'rien n’est bâti sur la dalle du quai, et tout le reste demeure', l.join(' '));
})();
for (c0 in S) r.poser(c0, S[c0], H[c0]);

/* ================================================================== les feux tricolores, menés par la circulation */
(function () {
  var f = path.join(RACINE, 'js', 'sim', 'voiture-trafic.js'), T, c, k, i, q, L = [], t, cam = { camera: { x: 17600, z: -9300, y: 30, dx: 1, dz: 0 } }, vus, n;
  if (!fs.existsSync(f)) return;
  console.log('--- Feux'); T = require(f); c = T.creer({ route: r, graine: 5, densite: 0 });
  for (k in H) { q = k.split('_'); for (i = 0; H[k].ot && i < H[k].ot.length; i++) if (H[k].ot[i] === RUE.SORTES.feu) L.push([X0 + q[0] * SEC + H[k].ox[i] / 32, Z0 + q[1] * SEC + H[k].oz[i] / 32, H[k].oc[i] * 360 / 256, {}]); }
  for (t = 0; t < 400; t++) { c.maj(0.25, null, cam); if (t % 4 === 0) for (i = 0; i < L.length; i++) L[i][3][c.feuEn(L[i][0], L[i][1], L[i][2])] = 1; }
  n = L.filter(function (l) { return Object.keys(l[3]).length === 3; }).length;
  verifie(L.length > 40 && n === L.length, 'chaque poteau de feu passe au vert, à l’orange et au rouge avec la circulation', n + ' sur ' + L.length);
})();

/* ================================================================== toutes les maisons */
console.log('--- Bâtiments');
(function () {
  var c, q, b, k = 0, i, j, X, Z, pied, haut, B, n = 0, nul = 0, mal = {}, plein = 0, tB = 0, tD = 0, pire = 0, t = process.cpuUsage().user, m, bo, bas = 0, trop = 0, dehors = 0, surChaussee = 0, essayes = 0, contrebas = 0, surRue = 0, cachees = 0, debout = 0, s2 = r.nouveau(), ouvertures = 0, x0, x1, z0, z1, ex = [];
  function note(nom) { mal[nom] = (mal[nom] || 0) + 1; }
  function sol(x, z) { return r.terrain(x + ctx0, z + ctx1); }
  var ctx0 = 0, ctx1 = 0, libre, grilles = 0;
  for (c in H) {
    b = H[c]; if (!b.ns) continue; q = c.split('_'); ctx0 = X0 + q[0] * SEC; ctx1 = Z0 + q[1] * SEC; libre = C.degagement(r, ctx0, ctx1); k = 0;
    for (i = 0; i < b.ns.length; i++) {
      X = [b.bx[i] / 32]; Z = [b.bz[i] / 32]; for (j = 1; j < b.ns[i]; j++) { X.push(X[j - 1] + b.dx[k + j - 1] / 32); Z.push(Z[j - 1] + b.dz[k + j - 1] / 32); } k += b.ns[i] - 1;
      if (!b.bh[i]) { cachees++; if (b.bp[i]) debout++; continue; }
      pied = b.bp[i] * 0.05 - 20; haut = b.bh[i] * 0.1; n++;
      B = C.programme({ X: X, Z: Z, pied: pied, haut: haut, st: b.st[i], tt: b.tt[i], rz: b.rz[i], ct: b.ct[i], cf: b.cf[i], gr: b.gr[i] + i * 256 }, { sol: sol, libre: libre, route: function (x, z, y) { return r.proche(x + ctx0, z + ctx1, y + 1, s) && s.dist < 60 ? { x: s.x - ctx0, z: s.z - ctx1 } : null; }, voisin: function () { return -1e9; } });
      if (!B) { nul++; continue; }
      C.vider(E); C.batirBase(E, B); C.redresser(E, 0); m = sain(E); if (m === 'plein') plein++; else if (m) note('murs et toit : ' + m);
      tB += E.ni / 3; pire = Math.max(pire, E.ni / 3); bo = bornes(E);
      x0 = Math.min.apply(null, X); x1 = Math.max.apply(null, X); z0 = Math.min.apply(null, Z); z1 = Math.max.apply(null, Z);
      if (bo.y1 > pied + haut + 9 + Math.min(x1 - x0, z1 - z0) * 0.4) { trop++; }
      if (bo.x0 < x0 - 2.6 || bo.x1 > x1 + 2.6 || bo.z0 < z0 - 2.6 || bo.z1 > z1 + 2.6) dehors++;
      for (j = 0; j < B.murs.length; j++) { m = B.murs[j]; if (m.sa > -50 && B.pied > Math.min(m.sa, m.sb) + 0.2 && b.rz[i]) { bas++; break; } }
      /* la rue passe à mi-hauteur d’une maison en contrebas : ni son balcon ni son avant-toit ne s’avancent au-dessus du bitume */
      if (r.proche(B.cx + ctx0, B.cz + ctx1, pied + haut + 1, s) && s.y > pied + 1.5 && s.dist < 20) { contrebas++; for (j = 0; j < E.n; j++) if (E.P[j * 4 + 1] - s.y > -1 && r.proche(E.P[j * 4] + ctx0, E.P[j * 4 + 2] + ctx1, E.P[j * 4 + 1], s2) && s2.dist * s2.dist - s2.d * s2.d < 0.01 && Math.abs(s2.d) < (s2.d > 0 ? s2.ld : s2.lg) - 0.15 && E.P[j * 4 + 1] - s2.y < 3.2 && E.P[j * 4 + 1] - s2.y > 0.3) { surRue++; if (ex.length < 6) ex.push(c + ':' + i); break; } }
      ouvertures += B.murs.reduce(function (a, w) { return a + (w.cases ? w.n : 0); }, 0);
      if (i % 3 === 0) {
        C.vider(E); C.batirDetails(E, B); C.redresser(E, 0); m = E.n ? sain(E) : ''; if (m === 'plein') plein++; else if (m) note('détails : ' + m); tD += E.ni / 3; essayes++; for (j = 0; j < E.n; j++) if (E.N[j * 4 + 3] === 20) grilles += 0.25;
        /* rien de ce qui dépasse d’une façade ne gêne une voiture : au moins 3,2 m au-dessus de la chaussée */
        for (j = 0; j < E.n; j += 7) if (r.proche(E.P[j * 4] + ctx0, E.P[j * 4 + 2] + ctx1, E.P[j * 4 + 1], s) && s.dist * s.dist - s.d * s.d < 0.01 && Math.abs(s.d) < (s.d > 0 ? s.ld : s.lg) - 0.3 && E.P[j * 4 + 1] - s.y < 3.2 && E.P[j * 4 + 1] - s.y > 0.3) { surChaussee++; if (ex.length < 6) ex.push(c + ':' + i); break; }
      }
    }
  }
  t = (process.cpuUsage().user - t) / 1000;
  verifie(!Object.keys(mal).length, n + ' maisons bâties, aucun nombre faux', JSON.stringify(mal));
  verifie(cachees > 10 && cachees < 40 && !debout, 'celles qu’une galerie traverse ou qui bouchent son entrée ne laissent pas de mur que l’on heurterait sans le voir', cachees + ' effacées');
  verifie(nul < n * 0.01 && plein < 30, 'presque aucune refusée ou trop grande pour le brouillon', nul + ' et ' + plein);
  verifie(bas < n * 0.004, 'les murs descendent jusqu’au sol', bas + ' en l’air');
  verifie(trop < 25 && dehors === 0, 'toits et corniches restent près des murs', trop + ' toits hauts, ' + dehors + ' débords');
  verifie(!surChaussee, 'stores, balcons et volets ne descendent pas sur la chaussée', surChaussee + ' sur ' + essayes + (ex.length ? ' : ' + ex.join(' ') : ''));
  verifie(contrebas > 100 && !surRue, 'ni l’avant-toit ni le balcon d’une maison en contrebas', surRue + ' sur ' + contrebas + (ex.length ? ' : ' + ex.join(' ') : ''));
  verifie(ouvertures > n * 6, 'les façades ont leurs fenêtres', rond(ouvertures / n, 1) + ' travées par maison');
  verifie(grilles > 500, 'les climatiseurs accrochés aux façades ont leur grille', grilles);
  verifie(tB / n < 160 && tD / essayes < 750, 'poids moyen d’une maison', rond(tB / n, 0) + ' triangles, ' + rond(tD / essayes, 0) + ' de détails, ' + rond(pire, 0) + ' au pire');
  verifie(t / n < 3, 'temps de calcul', rond(t / n, 2) + ' ms par maison, vérifications comprises');
})();

/* ================================================================== le phare du cap Ferrat, ajouté au relevé, et son belvédère */
(function () {
  var c, i, j, k, n = 0, b, q, B, x, z, m, bo, lieu = index.lieux.filter(function (l) { return l.id === 'phare-ferrat'; })[0], cache = 0, d, p, y, oeil, X, Z, maisons = 0, pans = 0, faces = 0;
  for (c in H) for (b = H[c], q = c.split('_'), i = 0, k = 0; b.ns && i < b.ns.length; i++) {
    if (b.tt[i] === 3) { n++; X = [b.bx[i] / 32]; Z = [b.bz[i] / 32]; for (j = 1; j < b.ns[i]; j++) { X.push(X[j - 1] + b.dx[k + j - 1] / 32); Z.push(Z[j - 1] + b.dz[k + j - 1] / 32); } x = X0 + q[0] * SEC; z = Z0 + q[1] * SEC; B = C.programme({ X: X, Z: Z, pied: b.bp[i] * 0.05 - 20, haut: b.bh[i] * 0.1, st: b.st[i], tt: 3, rz: b.rz[i], ct: b.ct[i], cf: b.cf[i], gr: b.gr[i] }, { sol: function (u, v) { return r.terrain(u + x, v + z); } }); }
    k += b.ns[i] - 1;
  }
  verifie(n === 1 && B, 'un phare, et un seul', n); if (!B) return;
  C.vider(E); C.batirBase(E, B); C.redresser(E, 0); m = sain(E); bo = bornes(E); x += B.cx; z += B.cz; n = E.ni / 3; C.vider(E); C.batirDetails(E, B);
  verifie(!m && !E.n && n < 900 && B.pied < r.terrain(x, z) && Math.abs(bo.y1 - 71.4) < 0.1 && bo.x1 - bo.x0 < 8, 'il est debout sur son rocher, à sa hauteur', m || rond(bo.y1 - r.terrain(x, z), 1) + ' m au-dessus du sol, ' + n + ' triangles');
  if (!lieu) return;
  r.lire(lieu.t, lieu.u, s); oeil = s.y + 3.4; d = Math.hypot(x - s.x, z - s.z); for (p = 5; p < d - 5; p += 2) { y = r.terrain(s.x + (x - s.x) * p / d, s.z + (z - s.z) * p / d); if (y > oeil + (71 - 7 - oeil) * p / d) cache++; }
  verifie(!cache && Math.abs(((Math.atan2(x - s.x, s.z - z) * 180 / Math.PI - lieu.vue + 540) % 360) - 180) < 12, 'du belvédère qui porte son nom, le relief ne cache pas sa lanterne, et la vue est tournée vers lui', rond(d, 0) + ' m');
})();

/* ================================================================== vues de loin, les maisons du décor ne flottent pas */
console.log('--- Lointain');
(function () {
  var A = path.join(RACINE, 'data', 'cote-azur'), P, d, n, R, L, u, Z, b, q, i, k = 0, x, z, a, c, f, g, y, fin, tot = 0, haut = 0, z1 = index.zone;
  function lire(nom) { var t = fs.readFileSync(path.join(A, nom)); return O.lirePaquet(t.buffer.slice(t.byteOffset, t.byteOffset + t.length)); }
  if (!fs.existsSync(path.join(A, 'batiments.bin'))) return;
  P = require('../js/sim/voiture-paysage.js'); d = { monde: JSON.parse(fs.readFileSync(path.join(A, 'monde.json'))), relief: lire('relief.bin'), batiments: lire('batiments.bin') };
  n = P.retailler(d, { relief32: bin('relief32.bin'), index: index, route: r, secteurs: H }); R = n.relief; L = R.meta.l; u = R.meta.unite || 0.25; Z = d.monde.zone; b = n.batiments;
  for (q = 0; q < b.nb.length; q++) for (i = 0; i < b.nb[q]; i++, k++) {
    x = Z.x0 + (q % b.meta.nx) * b.meta.carre + b.x[k] / 8; z = Z.z0 + Math.floor(q / b.meta.nx) * b.meta.carre + b.z[k] / 8;
    if (x < z1.x0 || z < z1.z0 || x > z1.x0 + z1.l || z > z1.z0 + z1.h) continue; fin = r.terrain(x, z); if (fin !== fin) continue;
    a = (x - Z.x0) / R.meta.pas; c = (z - Z.z0) / R.meta.pas; f = a - Math.floor(a); g = c - Math.floor(c); a = Math.floor(a); c = Math.floor(c);
    y = ((R.y[c * L + a] * (1 - f) + R.y[c * L + a + 1] * f) * (1 - g) + (R.y[(c + 1) * L + a] * (1 - f) + R.y[(c + 1) * L + a + 1] * f) * g) * u; tot++; if (fin - y > 15) haut++;
  }
  verifie(tot > 2000 && haut < tot * 0.06, 'le relief lointain porte ses maisons', haut + ' à plus de 15 m au-dessus, sur ' + tot);
})();
/* nos maisons, nos arbres et nos lampes descendent sur ce relief là où le sol fin n’est plus dessiné : la carte graphique le relit, il faut donc la même règle des deux côtés */
(function () {
  function regle(f) { var m = /uGrille\.w \* float\( s \) \) - ([\d.]+) \) \/ ([\d.]+), 0\.0, 1\.0 \)/.exec(fs.readFileSync(path.join(RACINE, 'js', 'sim', f), 'utf8')); return m ? m[1] + ' ' + m[2] : f; }
  var a = regle('monde.js'), b = regle('voiture-rue.js'); verifie(a === b, 'au loin, tout se pose sur le relief tel que le décor le dessine', b);
})();

/* ================================================================== la voie ferrée et le train */
console.log('--- Voie ferrée');
(function () {
  var V = C.voieFerree(X0, Z0), i, dx, dz, d, pas = 0, pente = 0, n = 0, mal = '', a, k = 0, o = {}, p = {}, b, sur = 0, lon;
  verifie(V.long > 10000 && V.long < 14000, 'la ligne traverse la zone', rond(V.long / 1000, 1) + ' km');
  for (a = 20; a < V.long - 20; a += 5) { V.lire(a, o); V.lire(a + 5, p); dx = p.x - o.x; dz = p.z - o.z; d = Math.sqrt(dx * dx + dz * dz); pas = Math.max(pas, Math.abs(d - 5)); if (!o.f && !p.f) pente = Math.max(pente, Math.abs(p.y - o.y) / 5); n++; if (Math.abs(o.tx * o.tx + o.tz * o.tz - 1) > 0.02) k++; }
  verifie(pas < 0.25 && !k, 'abscisse régulière, direction unitaire', rond(pas, 3) + ' m');
  verifie(pente < 0.045, 'une pente de chemin de fer', rond(pente * 100, 1) + ' %');
  for (a = 100; a < V.long - 100; a += 400) { V.lire(a, o); if (o.f) continue; C.vider(E); C.batirVoie(E, V, a, a + 42, function () { return o.y - 1; }); if (E.n) { b = sain(E); if (b) mal = b; } }
  verifie(!mal, 'ballast, rails, poteaux et fils sains', mal || undefined);
  var vus = 0, sous = 0, route = 0;
  for (a = 10; a < V.long - 10; a += 6) { V.lire(a, o); if (o.f) continue; b = r.terrain(o.x, o.z); if (b !== b) continue; vus++; if (b - o.y > 0.3) sous++; if (r.proche(o.x, o.z, o.y, s) && Math.abs(s.y - o.y) < 2 && !(s.dr & 3) && Math.abs(s.d) < (s.d > 0 ? s.ld : s.lg) + 1) route++; }
  verifie(vus > 800 && sous < vus * 0.12, 'la voie est posée sur le sol, pas dessous', sous + ' points enterrés sur ' + vus);
  verifie(route < vus * 0.01, 'elle ne passe sur aucune chaussée de plain-pied', route);
  mal = ''; for (a = 200; a < V.long - 200; a += 700) { C.vider(E); C.batirTrain(E, V, a, 1, 1.95, 1, function () { return 10; }); b = sain(E); if (b) mal = b; else { b = bornes(E); V.lire(a, o); lon = Math.sqrt(Math.pow(b.x1 - b.x0, 2) + Math.pow(b.z1 - b.z0, 2)); if (lon > 34 || b.y1 - o.y > 5.6 || Math.abs((b.x0 + b.x1) / 2 - o.x) > 8) mal = 'taille ' + rond(lon) + ' m'; } }
  verifie(!mal, 'le train tient sur sa voie, à sa taille', mal || undefined);
})();

console.log('\n' + ok + ' contrôles réussis, ' + rates.length + ' ratés, ' + rond((Date.now() - T0) / 1000, 1) + ' s');
if (rates.length) { console.log('RATÉS : ' + rates.join(' ; ')); process.exit(1); }
