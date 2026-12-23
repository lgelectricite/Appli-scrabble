/*
 * Corniche — la circulation et les passants (js/sim/voiture-trafic.js, docs/JEU-VOITURE.md § 6.1 et 6.2), sur les vraies routes.
 *
 *   node tests/test_voiture_trafic.js [voies|foule|joueur|feux|personnes|trottoir|chocs|etroit|roles|evenements|cout]
 */
'use strict';
var fs = require('fs'), path = require('path');
var RACINE = path.join(__dirname, '..'), D = process.env.DONNEES || path.join(RACINE, 'data/corniche');
var O = require('../js/sim/outils.js');
var Route = require('../js/sim/voiture-route.js');
var Conduite = require('../js/sim/voiture-conduite.js');
var Trafic = require('../js/sim/voiture-trafic.js');
var RAD = Math.PI / 180, SEUL = process.argv[2] || '';

var ok = 0, rates = [], depart = Date.now();
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail ? '  (' + detail + ')' : '')); } else { rates.push(nom); console.log('  RATE ' + nom + (detail ? '  (' + detail + ')' : '')); }
}
function rond(v, n) { var p = Math.pow(10, n === undefined ? 2 : n); return Math.round(v * p) / p; }
function hasard(g) { var a = g >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

if (!fs.existsSync(path.join(D, 'corniche.json'))) { console.log('  passé : data/corniche/ n’est pas là'); process.exit(0); }
function bin(f) { var b = fs.readFileSync(path.join(D, f)); return O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
var index = JSON.parse(fs.readFileSync(path.join(D, 'corniche.json'), 'utf8'));
var r = Route.creer(bin('reseau.bin'), index);

/* ================================================================== outils */
function rect(a) { var c = a.cap * RAD; return { x: a.x, y: a.y, z: a.z, fx: Math.sin(c), fz: -Math.cos(c), l: a.long / 2, d: a.large / 2 }; }
/* recouvrement de deux rectangles, rétrécis de m */
function recouvre(A, B, m) {
  var ex = B.x - A.x, ez = B.z - A.z, cs, sn, al = A.l - m, ad = A.d - m;
  if (Math.abs(A.y - B.y) > 2.2 || ex * ex + ez * ez > Math.pow(A.l + B.l + 3, 2)) return false;
  cs = Math.abs(A.fx * B.fx + A.fz * B.fz); sn = Math.abs(A.fx * B.fz - A.fz * B.fx);
  return !(Math.abs(ex * A.fx + ez * A.fz) > al + B.l * cs + B.d * sn || Math.abs(ez * A.fx - ex * A.fz) > ad + B.l * sn + B.d * cs ||
    Math.abs(ex * B.fx + ez * B.fz) > B.l + al * cs + ad * sn || Math.abs(ez * B.fx - ex * B.fz) > B.d + al * sn + ad * cs);
}
function point(A, x, z) { var dx = x - A.x, dz = z - A.z, a = Math.abs(dx * A.fx + dz * A.fz) - A.l, b = Math.abs(dz * A.fx - dx * A.fz) - A.d; return a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b); }
/* une voiture du joueur sans physique : une pose et une vitesse, comme la conduite les rend */
function voiture(x, y, z, cap, vit) { var v = { id: 'pitchoun', x: x, y: y, z: z, cap: cap, vitesse: vit, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 } }; regle(v); return v; }
function regle(v) { v.v.x = Math.sin(v.cap * RAD) * v.vitesse; v.v.z = -Math.cos(v.cap * RAD) * v.vitesse; }
function roule(v, dt, lacet) { v.cap += lacet * dt; v.w.y = -lacet * RAD; regle(v); v.x += v.v.x * dt; v.z += v.v.z * dt; }
function corpsJ(c, v) { var J = c._joueur; return { x: J.x, y: J.y, z: J.z, fx: J.fx, fz: J.fz, l: J.long / 2, d: J.large / 2 }; }
/* un joueur sage : il suit sa voie, respecte limites, feux et priorités, et freine derrière les autres */
function sage(id, q) {
  var P = r.itineraire(id), s = r.nouveau(), v = voiture(0, 0, 0, 0, 0);
  v.q = q; v.P = P;
  v.pose = function (dt) {
    P.lire(v.q, s); var w = P.voie(v.q, 0), h = Math.sqrt(s.tx * s.tx + s.tz * s.tz), c0 = v.cap;
    v.x = s.x - s.tz / h * w.d; v.z = s.z + s.tx / h * w.d; v.y = s.y; v.cap = s.cap;
    if (dt) v.w.y = -(((v.cap - c0 + 540) % 360) - 180) * RAD / dt;
    regle(v);
  };
  v.pose(0);
  v.avance = function (dt, c) {
    var but = Math.min(P.limite(v.q), P.conseil(v.q, 0.9, 0.3)), d = c.devant(v, 80), e, J = c._joueur, f;
    if (d) { e = d.distance - 3 - v.vitesse * 0.6; but = Math.min(but, e > 0 ? Math.sqrt(d.vitesse * d.vitesse + 5 * e) : d.vitesse * 0.6); }
    if (J.noeud >= 0 && J.dist < 60) { f = c.feu(J.noeud, J.code); if (f !== 'vert' && J.dist > 2) but = Math.min(but, Math.sqrt(4 * Math.max(0, J.dist - 3.5))); }
    v.vitesse += Math.max(-6 * dt, Math.min(2.2 * dt, but - v.vitesse)); if (v.vitesse < 0.05 && but < 0.05) v.vitesse = 0;
    v.q = Math.min(P.long, v.q + v.vitesse * dt); v.pose(dt);
  };
  return v;
}
function partie(nom, f) { if (SEUL && nom !== SEUL) return; var t = Date.now(); console.log('\n' + nom); f(); console.log('       ' + rond((Date.now() - t) / 1000, 1) + ' s'); }

/* ================================================================== */
partie('voies', function () {
  var t = Date.now(), c = Trafic.creer({ route: r, graine: 1 }), G = c._voies, n = 0, seul = 0, hors = 0, pts = 0, s = r.nouveau(), mou = 0, sauts = 0;
  verifie(G.km > 150, 'la circulation connaît presque toutes les rues', rond(G.km, 0) + ' km de voies, ' + G.carrefours.length + ' carrefours, ' + G.feux.length + ' groupes de feux, ' + (Date.now() - t) + ' ms');
  G.suites.forEach(function (S, code) {
    if (!S) return;
    n++; if (!S.length) seul++;
    S.forEach(function (M) {
      var k, A = G.arcs[M.c], B = G.arcs[M.d], K = M.K;
      if (!r.permis(M.d)) mou++;
      if (!K) { if (Math.hypot(A.x[A.n - 1] - B.x[0], A.z[A.n - 1] - B.z[0]) > 0.02) sauts++; return; }
      for (k = 1; k < K.n - 1; k++) { pts++; r.sol(K.x[k], K.z[k], K.y[k] + 0.6, s, null); if (s.type !== 'chaussee' && s.type !== 'marquage' && s.type !== 'paves' && s.type !== 'beton') hors++; }
    });
  });
  verifie(seul < 12, 'on ne reste presque jamais au fond d’une impasse', seul + ' rues sans suite sur ' + n);
  verifie(mou === 0, 'aucun sens interdit');
  verifie(sauts === 0, 'aucune marche entre deux rues qui se suivent');
  verifie(hors / pts < 0.01, 'les virages aux carrefours restent sur la chaussée', hors + ' points dehors sur ' + pts);
  ['basse', 'moyenne', 'grande', 'm45', 'monaco'].forEach(function (id) {
    var P = r.itineraire(id), a = 0, b = 0;
    P.codes.forEach(function (x) { var l = G.T[x >> 1].long; a += l; if (G.suites[x] || G.suites[x ^ 1]) b += l; });
    verifie(b / a > 0.97, id + ' : du monde sur tout le parcours', rond(100 * b / a, 0) + ' %');
  });
});

/* 24 véhicules, six cyclistes, aux quatre coins de la carte : une demi-heure de circulation */
partie('foule', function () {
  var lieux = ['port-nice', 'place-casino', 'eze-village', 'villefranche-darse', 'beaulieu-gare', 'turbie', 'saint-jean-port', 'fontvieille', 'capdail-gare', 'bv-lacets'], dt = 1 / 20;
  var chev = 0, vite = 0, n = 0, bloc = 0, blocMax = 0, forces = 0, chaussee = 0, np = 0, moy = 0, saut = 0, minutes = 0, sP = r.nouveau(), rouge = 0, passages = 0;
  lieux.forEach(function (id, i) {
    var L = r.lieu(id); if (!L) return;
    var c = Trafic.creer({ route: r, graine: 40 + i, densite: 1, pietons: 1, cyclistes: 1, heure: 18 }), cam = { camera: { x: L.x, z: L.z, y: L.y, dx: 1, dz: 0 } }, t, k, j, A, avant = {}, img = 0;
    for (t = 0; t < 180; t += dt) {
      c.maj(dt, null, cam); img++; A = c.autos.concat(c.cyclistes).filter(function (a) { return a.actif && a.fondu > 0.3; });
      for (k = 0; k < A.length; k++) {
        n++; moy += A[k].v; blocMax = Math.max(blocMax, A[k].bloque); if (A[k].bloque > 25) bloc++;
        if (A[k].v > A[k].pa[A[k].ip].lim * 1.06 + 0.4) vite++;
        if (avant[A[k].id] && Math.hypot(avant[A[k].id].x - A[k].x, avant[A[k].id].z - A[k].z) > 25 * dt + 0.3) saut++;
        avant[A[k].id] = { x: A[k].x, z: A[k].z };
        for (j = k + 1; j < A.length; j++) if (Math.abs(A[j].x - A[k].x) + Math.abs(A[j].z - A[k].z) < 16 && recouvre(rect(A[k]), rect(A[j]), 0.03)) chev++;
      }
      if (img % 10 === 0) for (k = 0; k < 24; k++) if (c.pietons[k].actif) { np++; r.sol(c.pietons[k].x, c.pietons[k].z, c.pietons[k].y + 0.8, sP, null); if (sP.type === 'chaussee' || sP.type === 'marquage' || sP.type === 'paves' || sP.type === 'eau') chaussee++; }
    }
    minutes += 3; forces += c.stats().forces;
  });
  console.log('       ' + minutes + ' minutes, ' + rond(n / minutes / 1200, 1) + ' véhicules en moyenne, ' + rond(moy / n * 3.6, 0) + ' km/h');
  verifie(n / minutes / 1200 > 20, 'il y a du monde');
  verifie(chev === 0, 'jamais deux véhicules l’un dans l’autre', n + ' observations');
  verifie(saut === 0, 'personne ne saute d’un endroit à l’autre');
  verifie(vite / n < 0.0005, 'les limitations sont respectées', vite + ' fois');
  verifie(blocMax < 31, 'aucun bouchon qui dure', 'au plus ' + rond(blocMax, 0) + ' s à l’arrêt sans raison, ' + forces + ' effacements de secours');
  verifie(forces <= 14, 'l’effacement de secours reste rare, même à l’heure de pointe', forces + ' en ' + minutes + ' min');
  verifie(np > 1000 && chaussee === 0, 'jamais un piéton sur la chaussée', np + ' observations');
});

/* le joueur se promène au milieu de tout cela, en conducteur raisonnable */
partie('joueur', function () {
  var chev = 0, n = 0, dt = 1 / 30, lent = [], gene = 0, km = 0;
  [['basse', 300, 1], ['basse', 9000, 2], ['ferrat', 1500, 3], ['monaco', 2500, 4], ['m33', 100, 5], ['grande', 7000, 6]].forEach(function (p) {
    var v = sage(p[0], p[1]), c = Trafic.creer({ route: r, graine: p[2], densite: 0.9, pietons: 1, cyclistes: 1, heure: 11 }), t, k, V, q0 = v.q, J;
    for (t = 0; t < 100; t += dt) {
      v.avance(dt, c); c.maj(dt, v, {}); J = corpsJ(c, v);
      for (k = 0; k < 30; k++) { V = k < 24 ? c.autos[k] : c.cyclistes[k - 24]; if (V.actif && V.fondu > 0.3) { n++; if (recouvre(J, rect(V), 0.05)) chev++; } }
      c.evenements.forEach(function (e) { if (e.t === 'gene') gene++; }); c.evenements.length = 0;
    }
    km += (v.q - q0) / 1000; if (v.q - q0 < 350) lent.push(p[0] + ' ' + rond(v.q - q0, 0) + ' m');
  });
  verifie(chev / n < 0.0004, 'personne ne rentre dans un joueur prudent', chev + ' images de contact sur ' + n);
  verifie(!lent.length, 'la circulation ne l’arrête jamais pour de bon', rond(km, 1) + ' km en 10 min' + (lent.length ? ', coincé : ' + lent.join(', ') : ''));
});

partie('feux', function () {
  var c = Trafic.creer({ route: r, graine: 5, densite: 0 }), G = c._voies, deux = 0, t, vus = {}, faux = 0, essais = 0, cotes = 0;
  for (t = 0; t < 70; t += 0.25) {
    c.maj(0.25, null, null);
    G.feux.forEach(function (m, i) {
      var v = {}; m.arrivees.forEach(function (a) { var f = c.feu(a.noeud, a.code); vus[f] = 1; if (f !== 'rouge') v[a.axe] = 1; }); if (v[0] && v[1]) deux++;
      if (t < 3) m.arrivees.forEach(function (a) { essais++; if (c.feuEn(a.x + Math.cos(a.cap * RAD) * 4, a.z + Math.sin(a.cap * RAD) * 4, (a.cap + 180) % 360) !== c.feu(a.noeud, a.code)) faux++; });
    });
  }
  verifie(vus.vert && vus.orange && vus.rouge, 'les trois couleurs passent');
  verifie(deux === 0, 'jamais deux axes ouverts en même temps', G.feux.length + ' carrefours à feux');
  verifie(faux / essais < 0.1, 'le poteau planté au bord de la rue montre la bonne couleur', faux + ' écarts sur ' + essais);
  /* personne ne passe au rouge */
  var L = r.lieu('port-nice'), passe = 0, brule = 0, k, V, avant = [], dt = 1 / 20, f;
  c = Trafic.creer({ route: r, graine: 6, densite: 1, pietons: 0, cyclistes: 0, heure: 18 }); G = c._voies;
  for (t = 0; t < 240; t += dt) {
    for (k = 0; k < 24; k++) { V = c.autos[k]; avant[k] = V.actif && V.np ? V.pa[V.ip].code : -9; }
    f = {}; G.feux.forEach(function (m) { m.arrivees.forEach(function (a) { f[a.code] = c.feu(a.noeud, a.code); }); });
    c.maj(dt, null, { camera: { x: L.x, z: L.z, y: L.y, dx: 1, dz: 0 } });
    for (k = 0; k < 24; k++) { V = c.autos[k]; if (V.actif && avant[k] >= 0 && f[avant[k]] && V.pa[V.ip].code !== avant[k]) { passe++; if (f[avant[k]] === 'rouge' && V.v > 3) brule++; } }
  }
  verifie(passe > 8 && brule === 0, 'personne ne brûle un feu', passe + ' passages');
});

/* dix mille tirages : on vise quelqu’un, à toute allure, avec un coup de volant au dernier moment */
partie('personnes', function () {
  var H = hasard(2024), lieux = ['port-nice', 'place-casino', 'beaulieu-gare', 'villefranche-darse', 'saint-jean-port', 'port-hercule'], tirages = 0, touche = 0, pire = 9, effaces = 0, recules = 0, velos = 0, essais = 10000, i, k, c = null, L, cam, exemples = [];
  while (tirages < essais) {
    if (tirages % 250 === 0) {
      L = r.lieu(lieux[(tirages / 250) % lieux.length]) || r.lieu('port-nice'); cam = { camera: { x: L.x, z: L.z, y: L.y, dx: 1, dz: 0 } };
      c = Trafic.creer({ route: r, graine: tirages + 7, densite: 0, pietons: 1, cyclistes: 1, heure: 11 }); for (i = 0; i < 30; i++) c.maj(0.05, null, cam);
    }
    var p = null, a, d, vit, v, dt = H() < 0.25 ? 1 / 60 : 1 / 30, t, volant, J, e, velo = H() < 0.3, liste = velo ? c.cyclistes : c.pietons, T1, peur = false, ef = false, coup, w;
    k = Math.floor(H() * liste.length); for (i = 0; i < liste.length && !p; i++) { a = liste[(k + i) % liste.length]; if (a.actif && a.fondu > 0.9 && !a.efface) p = a; }
    if (!p) { for (i = 0; i < 10; i++) c.maj(0.05, null, cam); if (velo) tirages++; continue; }
    tirages++; if (velo) velos++;
    a = H() * 360; d = 3 + 30 * H() * H(); vit = 1 + 39 * H() * H(); if (H() < 0.1) vit = -vit * 0.3;
    v = voiture(p.x - Math.sin(a * RAD) * d * (vit < 0 ? -1 : 1), p.y, p.z + Math.cos(a * RAD) * d * (vit < 0 ? -1 : 1), a + (H() - 0.5) * 8, vit);
    coup = H() < 0.5 ? H() * d / Math.abs(vit) : 9; w = (H() - 0.5) * 160; T1 = Math.min(1.5, d / Math.abs(vit) + 0.2);
    for (t = 0; t < T1; t += dt) {
      /* il corrige sans cesse pour viser la personne : personne ne conduit ainsi, c’est exprès */
      volant = ((Math.atan2(p.x - v.x, v.z - p.z) / RAD + (vit < 0 ? 180 : 0) - v.cap) % 360 + 540) % 360 - 180; volant = Math.max(-60, Math.min(60, volant * 4)); if (t > coup) volant = w;
      if (t) roule(v, dt, volant);
      c.maj(dt, v, cam); J = corpsJ(c, v);
      for (i = 0; i < 24; i++) { e = c.pietons[i]; if (!e.actif || e.fondu <= 0) continue; if (e.efface) ef = true; if (e.pose === 'recule') peur = true; if (Math.abs(e.y - v.y) > 3) continue; e = point(J, e.x, e.z); pire = Math.min(pire, e); if (e < 0.2) { touche++; if (exemples.length < 6) exemples.push('piéton t ' + rond(t) + ' v ' + rond(vit, 1) + ' d ' + rond(d, 1) + ' écart ' + rond(e)); } }
      for (i = 0; i < 6; i++) { e = c.cyclistes[i]; if (!e.actif || e.fondu <= 0 || Math.abs(e.y - v.y) > 3) continue; if (e.efface) ef = true; if (recouvre(J, rect(e), 0)) { touche++; if (exemples.length < 6) exemples.push('cycliste t ' + rond(t) + ' v ' + rond(vit, 1) + ' vélo ' + rond(e.v, 1) + ' d ' + rond(d, 1) + ' fondu ' + rond(e.fondu)); } }
      if (!p.actif) break;
    }
    if (ef) effaces++; if (peur) recules++;
    c.evenements.length = 0; for (i = 0; i < 2; i++) c.maj(0.05, null, cam);
  }
  verifie(touche === 0, 'personne n’est jamais touché', tirages + ' tirages dont ' + velos + ' vers un cycliste ; ' + effaces + ' effacements, ' + recules + ' fois ils ont reculé ; au plus près ' + rond(pire) + ' m' + (exemples.length ? ' ; ' + exemples.join(' | ') : ''));
});

/* rouler normalement ne dérange personne ; monter sur le trottoir, si */
partie('trottoir', function () {
  var c, v = sage('basse', 0), t, k, p, dt = 1 / 30, reculs = 0, effaces = 0, n = 0, vus = {}, pres = 0, faux = 0, d, q0;
  k = r.lieu('villefranche-darse'); k = v.P.proche(k.x, k.z, undefined, r.nouveau(), {}); v.q = Math.max(0, (k ? k.q : 6000) - 500); v.pose(0);
  c = Trafic.creer({ route: r, graine: 12, densite: 0, pietons: 1, cyclistes: 0, heure: 12 }); q0 = v.q;
  for (t = 0; t < 90; t += dt) {
    v.avance(dt, c); c.maj(dt, v, {}); d = c.devant(v, 60); if (d && d.genre === 'pieton') faux++;
    for (k = 0; k < 24; k++) { p = c.pietons[k]; if (!p.actif) continue; n++; if (Math.hypot(p.x - v.x, p.z - v.z) < 6 && !vus[p.id]) { vus[p.id] = 1; pres++; } if (p.efface) effaces++; if (p.pose === 'recule') reculs++; }
  }
  verifie(n > 5000 && pres > 3, 'on longe des passants', pres + ' à moins de 6 m en ' + rond((v.q - q0) / 1000, 1) + ' km');
  verifie(effaces === 0 && reculs / n < 0.006, 'une conduite normale ne les fait presque jamais reculer, et jamais disparaître', reculs + ' images de recul sur ' + n);
  verifie(faux === 0, 'et le freinage de secours ne se déclenche pas pour eux');
  /* on vise quelqu’un, à 30 km/h : l’aide au freinage le voit, il recule ; et le trottoir est signalé */
  var vu = 0, essais = 0, sign = 0, trot = 0, H = hasard(5), sg, h, P2, s = r.nouveau(), ev;
  for (k = 0; k < 40; k++) {
    p = c.pietons[Math.floor(H() * 24)]; if (!p.actif || p.fondu < 0.9 || p.pose === 'assis' || !p.P) { for (t = 0; t < 1; t += 0.05) c.maj(0.05, null, null); continue; }
    r.lire(p.P.t, p.P.u0 + p.s, s); h = Math.sqrt(s.tx * s.tx + s.tz * s.tz); sg = p.P.cote; essais++;
    P2 = Math.atan2(p.x - (s.x - s.tx / h * 14), -(p.z - (s.z - s.tz / h * 14))) / RAD;
    v = voiture(s.x - s.tx / h * 14, s.y, s.z - s.tz / h * 14, P2, 8.3); ev = false;
    for (t = 0; t < 1.7; t += dt) { if (t) roule(v, dt, 0); c.maj(dt, v, null); d = c.devant(v, 60); if (d && d.genre === 'pieton' && d.distance > 5) ev = true; }
    c.evenements.forEach(function (e) { if (e.t === 'trottoir') sign++; }); c.evenements.length = 0; if (ev) vu++;
  }
  verifie(essais > 12 && vu / essais > 0.9, 'qui fonce vers un passant est freiné', vu + ' fois sur ' + essais);
  verifie(sign > 0, 'rouler sur un trottoir occupé est signalé', sign + ' fois');
});

/* la vraie voiture du joueur dans l’arrière d’une auto arrêtée : elle encaisse, s’arrête, warnings, repart */
partie('chocs', function () {
  var c = Trafic.creer({ route: r, graine: 21, densite: 1, pietons: 0, cyclistes: 0, heure: 18 }), L = r.lieu('bv-lacets') || r.lieu('turbie'), V = null, k, t, dt = 1 / 60, j, v, m, ordres, acc = 0, force = 0, dep, x0, z0, warn = false, chev = 0, repart = false, vMax = 0;
  for (t = 0; t < 8; t += 0.05) c.maj(0.05, null, { camera: { x: L.x, z: L.z, y: L.y, dx: 1, dz: 0 } });
  for (k = 0; k < 24; k++) if (c.autos[k].actif && c.autos[k].v > 7 && c.autos[k].genre !== 'bus' && !(c.autos[k].lead)) { V = c.autos[k]; break; }
  if (!V) { verifie(false, 'il y a quelqu’un à percuter'); return; }
  v = Conduite.creer('pitchoun', { x: V.x - V.fx * 9, y: V.y + 0.3, z: V.z - V.fz * 9, cap: V.cap, vitesse: V.v + 7 });
  r.poser && Object.keys(index.secteurs).forEach(function (q) { var b = index.secteurs[q], w = q.split('_'), S = index.secteur, cx = index.zone.x0 + w[0] * S, cz = index.zone.z0 + w[1] * S; if (b && V.x > cx - 200 && V.x < cx + S + 200 && V.z > cz - 200 && V.z < cz + S + 200) r.poser(q, bin('s/' + q + '.bin'), bin('b/' + q + '.bin')); });
  m = { sol: r.sol, contacts: r.contacts, mouille: 0, t: 0, mobiles: c.mobiles };
  x0 = V.x; z0 = V.z;
  for (t = 0; t < 16; t += dt) {
    ordres = { direction: 0, gaz: 0, freins: acc ? 1 : 0, freinMain: 0, boite: 'auto', abs: true }; m.t = t;
    Conduite.pas(v, ordres, m, dt); c.maj(dt, v, null);
    for (j = 0; j < c.evenements.length; j++) if (c.evenements[j].t === 'accrochage') { acc++; force = c.evenements[j].force; } c.evenements.length = 0;
    if (acc) { if (V.warnings) warn = true; vMax = Math.max(vMax, Math.hypot(V.x - x0, V.z - z0)); if (V.actif && V.v > 2 && t > 4) repart = true; }
    for (j = 0; j < 24; j++) if (c.autos[j].actif && c.autos[j] !== V && recouvre(rect(V), rect(c.autos[j]), 0.05)) chev++;
  }
  verifie(acc >= 1 && acc < 4 && force > 0.5, 'le choc est reçu et dit une fois', acc + ' accrochage(s), ' + rond(force, 1) + ' m/s');
  verifie(warn && repart, 'warnings, un temps d’arrêt, puis elle repart');
  verifie(chev === 0, 'le choc ne la pousse dans personne');
  verifie(V.dvx === 0 && V.dvz === 0 && V.dlacet === 0, 'la secousse est remise à zéro');
});

/* passage où l’on ne se croise pas : le joueur arrêté dedans, puis nez à nez */
partie('etroit', function () {
  var c = Trafic.creer({ route: r, graine: 3, densite: 0 }), G = c._voies, cas = 0, entre = 0, recule = 0, passe = 0, s = r.nouveau(), code, A, e;
  for (code = 0; code < G.arcs.length && cas < 6; code++) {
    A = G.arcs[code]; if (!A || !G.suites[code] || !A.etr || A.long < 90) continue;
    e = A.etr.filter(function (x) { return x.b - x.a > 14 && x.b - x.a < 90 && x.a > 45 && x.b < A.long - 12; })[0]; if (!e) continue;
    cas++;
    /* le joueur arrive d’en face, au pas, et tient sa droite ; l’autre vient vers lui */
    var c2 = Trafic.creer({ route: r, graine: cas, densite: 0, pietons: 0, cyclistes: 0 }), P = { long: 0 }, u, sens = (code & 1) ? 1 : -1, v, t, dt = 1 / 30, V, w, h, contact = 0, avance = 0, arc2;
    u = (code & 1) ? A.long - e.b - 4 : e.b + 4; r.lire(code >> 1, u, s); h = Math.sqrt(s.tx * s.tx + s.tz * s.tz);
    v = voiture(s.x, s.y, s.z, sens > 0 ? s.cap : s.cap + 180, 4); v.u = u;
    c2._naitre('compacte', code, e.a - 40); V = c2.autos.filter(function (a) { return a.actif; })[0]; if (!V) { cas--; continue; }
    for (t = 0; t < 40; t += dt) {
      r.lire(code >> 1, v.u, s); h = Math.sqrt(s.tx * s.tx + s.tz * s.tz); w = sens > 0 ? s.ld : s.lg; w = Math.max(0, w - 0.81 - 0.15) * sens;
      v.x = s.x - s.tz / h * w; v.z = s.z + s.tx / h * w; v.y = s.y; v.cap = sens > 0 ? s.cap : s.cap + 180; regle(v);
      c2.maj(dt, v, null);
      if (!V.actif || !G.arcs[V.pa[V.ip].code]) break;
      var d = c2.devant(v, 40), but = 4; if (d) but = d.distance < 1.2 ? 0 : Math.min(4, (d.distance - 1) * 1.2);
      v.vitesse += Math.max(-5 * dt, Math.min(1.5 * dt, but - v.vitesse)); v.u += sens * v.vitesse * dt; avance += v.vitesse * dt;
      if (V.recule > 0) recule++; if (recouvre(corpsJ(c2, v), rect(V), 0.04)) contact++;
      if ((sens > 0 ? v.u : A.long - v.u) > A.long - 3 || v.u < 3 || v.u > A.long - 3) break;
    }
    if (contact > 2) entre++; if (avance > 25) passe++;
  }
  verifie(cas >= 4 && entre === 0, 'dans un passage étroit, on ne se touche pas', cas + ' passages');
  verifie(passe >= cas - 1, 'et le joueur finit toujours par passer', passe + ' sur ' + cas + (recule ? ', l’autre a reculé' : ''));
});

partie('roles', function () {
  var P = r.itineraire('basse'), v = sage('basse', 9000), c = Trafic.creer({ route: r, graine: 8, densite: 0.4, pietons: 0, cyclistes: 0, heure: 10 }), o, a, dt = 1 / 30, t, k, s1 = [], conv = [], g, ecO = [], ecC = [], chev = 0, J;
  o = c.ajouter({ genre: 'camionnette', role: 'ouvreur', parcours: P, q: 9060, vitesse: 5, ecart: 40 });
  for (k = 0; k < 3; k++) conv.push(c.ajouter({ genre: 'vieille', role: 'convoi', parcours: P, q: 8985 - 9 * k, vitesse: 4, ecart: -6 - 9 * k }));
  verifie(o && conv[2] && o.role === 'ouvreur' && o.P === P, 'un ouvreur et trois voitures de cortège');
  for (t = 0; t < 70; t += dt) {
    v.avance(dt, c); c.maj(dt, v, { parcours: P }); J = corpsJ(c, v);
    if (t > 25 && v.vitesse > 3) { ecO.push(o.q - v.q); ecC.push(v.q - conv[2].q); }
    for (k = 0; k < 3; k++) if (recouvre(J, rect(conv[k]), 0.03) || (k && recouvre(rect(conv[k]), rect(conv[k - 1]), 0.03))) chev++;
  }
  ecO.sort(function (x, y) { return x - y; }); ecC.sort(function (x, y) { return x - y; });
  verifie(ecO.length > 200 && ecO[ecO.length >> 1] > 15 && ecO[ecO.length >> 1] < 65, 'l’ouvreur reste devant', 'milieu ' + rond(ecO[ecO.length >> 1], 0) + ' m, de ' + rond(ecO[0], 0) + ' à ' + rond(ecO[ecO.length - 1], 0));
  verifie(ecC[ecC.length >> 1] > 18 && ecC[ecC.length >> 1] < 90 && ecC[ecC.length - 1] < 120, 'le cortège suit', 'le dernier à ' + rond(ecC[ecC.length >> 1], 0) + ' m, au plus ' + rond(ecC[ecC.length - 1], 0));
  verifie(chev === 0, 'sans se toucher');
  o.garer(); for (t = 0; t < 8; t += dt) c.maj(dt, null, { camera: { x: o.x, z: o.z, y: o.y, dx: 1, dz: 0 } }); verifie(o.v < 0.1 && o.warnings, 'garer() : il se range et s’arrête');
  o.repartir(); o.vise(9); for (t = 0; t < 8; t += dt) c.maj(dt, null, { camera: { x: o.x, z: o.z, y: o.y, dx: 1, dz: 0 } }); verifie(o.v > 3, 'vise(9) : il repart', rond(o.v, 1) + ' m/s');
  o.retirer(); for (t = 0; t < 3; t += dt) c.maj(dt, null, { camera: { x: o.x + 900, z: o.z, y: o.y, dx: 1, dz: 0 } }); verifie(!o.actif, 'retirer() : il s’en va hors de vue');
  /* route fermée : plus personne ; vider : on repart de zéro */
  c.fermer(true); for (t = 0; t < 60; t += 0.05) { v.avance(0.05, c); c.maj(0.05, v, null); }
  verifie(c.autos.filter(function (x) { return x.actif && !x.P; }).length < 3 && c.cyclistes.filter(function (x) { return x.actif; }).length === 0, 'route fermée : la circulation s’en va');
  /* une personne fixe : jamais sur la chaussée */
  k = r.lieu('beaulieu-gare'); c = Trafic.creer({ route: r, graine: 9, densite: 1, pietons: 1, cyclistes: 0, heure: 12 }); for (t = 0; t < 2; t += 0.05) c.maj(0.05, null, { camera: { x: k.x, z: k.z, y: k.y, dx: 1, dz: 0 } });
  r.lire(P.codes[0] >> 1, 5, s1 = r.nouveau()); verifie(c.personne({ x: s1.x, z: s1.z, y: s1.y }) === null, 'personne() refuse la chaussée');
  g = c.pietons.filter(function (p) { return p.actif && p.P; })[0]; a = g && c.personne({ x: g.x, z: g.z, y: g.y, cap: 90, pose: 'arret' }); verifie(!!a && a.fixe && a.pose === 'arret', 'personne() pose quelqu’un sur un trottoir'); if (a) { a.retirer(); verifie(!a.actif, 'et le retire'); }
  a = c.autos.filter(function (x) { return x.actif; })[0]; verifie(!a || !c.libre(a.x, a.z, a.y, 2), 'libre() voit les véhicules');
});

/* doubler un cycliste : au large, c’est propre ; de près, non ; le coller, le gêner, le frôler se savent */
partie('evenements', function () {
  function double(large) {
    var c = Trafic.creer({ route: r, graine: 31, densite: 0, pietons: 0, cyclistes: 0 }), G = c._voies, code = -1, A, k, i, W, v, t, dt = 1 / 30, res = null, s = { x: 0, y: 0, z: 0, tx: 0, tz: 0 };
    for (k = 0; k < G.arcs.length && code < 0; k++) { A = G.arcs[k]; if (!A || !G.suites[k] || A.long < 160 || !A.deux) continue; for (i = 0, code = k; i < A.n; i++) if (A.mg[i] < 4.2 || A.v[i] < A.lim - 0.5) { code = -1; break; } }
    if (code < 0) return null;
    A = G.arcs[code]; c._naitre('velo', code, 45); W = c.cyclistes.filter(function (x) { return x.actif; })[0]; W.fondu = 1; v = voiture(0, 0, 0, 0, 10); v.s = 14;
    for (t = 0; t < 14 && v.s < A.long - 6; t += dt) {
      G.pose(A, v.s, s); i = W.S - v.s; k = i < 22 && i > -9 ? 1 : 0; v.e = (v.e || 0) + Math.max(-1.6 * dt, Math.min(1.6 * dt, (k ? W.e - 0.3 - 0.81 - large : 0) - (v.e || 0)));
      v.x = s.x - s.tz * v.e; v.z = s.z + s.tx * v.e; v.y = s.y; v.cap = Math.atan2(s.tx, -s.tz) / RAD; regle(v); c.maj(dt, v, null); v.s += v.vitesse * dt;
      c.evenements.forEach(function (e) { if (e.t === 'depasse') res = { propre: e.propre, ecart: e.ecart, genre: e.genre }; }); c.evenements.length = 0;
    }
    return res;
  }
  var a = double(1.8), b = double(0.45);
  verifie(a && a.propre && a.genre === 'velo' && a.ecart > 1.4, 'doubler un cycliste au large : dépassement propre', a ? rond(a.ecart) + ' m' : 'rien');
  verifie(b && !b.propre, 'le doubler de trop près ne l’est pas', b ? rond(b.ecart) + ' m' : 'rien');
});

partie('cout', function () {
  var c = Trafic.creer({ route: r, graine: 3, densite: 1, pietons: 1, cyclistes: 1, heure: 18 }), v = sage('monaco', 900), t, dt = 1 / 60, b = 1e9, k, n, q, l = [], a;
  for (t = 0; t < 4; t += dt) { v.avance(dt, c); c.maj(dt, v, null); }
  a = [c.autos, c.cyclistes, c.pietons, c.autos[0], c.pietons[0]];
  for (k = 0; k < 6; k++) { q = process.cpuUsage(); for (n = 0; n < 240; n++) { v.avance(dt, c); c.maj(dt, v, null); c.mobiles(v.x, v.z, v.y, 8, l); c.evenements.length = 0; } q = process.cpuUsage(q); b = Math.min(b, (q.user + q.system) / 1000 / 240); }
  verifie(b < 1.2, 'budget de temps', rond(b, 2) + ' ms par image (24 autos, 6 cyclistes, 24 passants)');
  verifie(a[0] === c.autos && a[1] === c.cyclistes && a[2] === c.pietons && a[3] === c.autos[0] && a[4] === c.pietons[0] && c.autos.length === 24 && c.cyclistes.length === 6 && c.pietons.length === 24, 'tableaux fixes, objets réutilisés');
});

if (rates.length) { console.log('\n' + rates.length + ' contrôle(s) raté(s) : ' + rates.join(' ; ')); process.exit(1); }
console.log('\nTout est bon : ' + ok + ' contrôles, ' + rond((Date.now() - depart) / 1000, 1) + ' s.');
