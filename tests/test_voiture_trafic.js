/*
 * Corniche — la circulation et les passants (js/sim/voiture-trafic.js, docs/JEU-VOITURE.md § 6.1 et 6.2), sur les vraies routes.
 *
 *   node tests/test_voiture_trafic.js [voies|foule|joueur|feux|giratoires|place|personnes|trottoir|chocs|etroit|roles|flanc|arret|noce|bouchons|devant|evenements|cout]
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
partie('giratoires', function () {
  var c = Trafic.creer({ route: r, graine: 3, densite: 0, pietons: 0, cyclistes: 0 }), G = c._voies, s = {}, n = 0, tours = 0, entrees = 0;
  function anneau(M) { return G.arcs[M.d].anneau; }
  function ailleurs(code) { var d = code, k, M, l; for (k = 0; k < 16; k++) { l = G.suites[d] || []; if (k && l.some(function (Z) { return !anneau(Z) && Z.d !== (code ^ 1) && G.passe[1][Z.d] && Z.poids > 0.2; })) return true; M = l.filter(anneau)[0]; if (!M) return false; d = M.d; } return false; }      // peut-on en sortir par une autre rue que la sienne ?
  G.arcs.forEach(function (A, code) {
    var k, i, V, v, dans, sortie; if (!A || A.anneau || A.long < 14 || !G.suites[code] || !G.suites[code].some(anneau) || !ailleurs(code)) return;
    entrees++; G.pose(A, 2, s); v = voiture(s.x + 30 * s.tz, s.y, s.z - 30 * s.tx, 0, 0);
    for (i = 0; i < 8; i++) {
      V = c._naitre('compacte', code, A.long - 7); if (!V) continue; c.maj(1 / 30, v, null);
      for (k = V.ip, dans = false, sortie = -1; k < V.np && sortie < 0; k++) if (V.pa[k].anneau) dans = true; else if (dans && V.pa[k].code >= 0) sortie = V.pa[k].code;
      V.actif = false; if (sortie >= 0) { n++; if (sortie === (code ^ 1)) tours++; }
    }
  });
  verifie(entrees > 20 && n > 150 && tours / n < 0.04, 'aux giratoires, presque personne n’en fait le tour pour repartir d’où il vient', tours + ' sur ' + n + ', ' + entrees + ' entrées');
});

partie('foule', function () {
  var lieux = ['port-nice', 'place-casino', 'eze-village', 'villefranche-darse', 'beaulieu-gare', 'turbie', 'saint-jean-port', 'fontvieille', 'capdail-gare', 'bv-lacets'], dt = 1 / 20;
  var chev = 0, vite = 0, n = 0, bloc = 0, blocMax = 0, forces = 0, chaussee = 0, np = 0, moy = 0, saut = 0, volte = 0, minutes = 0, sP = r.nouveau(), rouge = 0, passages = 0;
  lieux.forEach(function (id, i) {
    var L = r.lieu(id); if (!L) return;
    var c = Trafic.creer({ route: r, graine: 40 + i, densite: 1, pietons: 1, cyclistes: 1, heure: 18 }), cam = { camera: { x: L.x, z: L.z, y: L.y, dx: 1, dz: 0 } }, t, k, j, A, avant = {}, img = 0;
    for (t = 0; t < 180; t += dt) {
      c.maj(dt, null, cam); img++; A = c.autos.concat(c.cyclistes).filter(function (a) { return a.actif && a.fondu > 0.3; });
      for (k = 0; k < A.length; k++) {
        n++; moy += A[k].v; blocMax = Math.max(blocMax, A[k].bloque); if (A[k].bloque > 25) bloc++;
        if (A[k].v > A[k].pa[A[k].ip].lim * 1.06 + 0.4) vite++;
        j = avant[A[k].id];
        if (j) { if (Math.hypot(j.x - A[k].x, j.z - A[k].z) > (Math.max(A[k].v, j.v) + 1) * dt + 0.25) saut++; if (Math.abs((A[k].cap - j.cap + 540) % 360 - 180) > 12) volte++; }
        avant[A[k].id] = { x: A[k].x, z: A[k].z, v: Math.abs(A[k].v), cap: A[k].cap };
        for (j = k + 1; j < A.length; j++) if (Math.abs(A[j].x - A[k].x) + Math.abs(A[j].z - A[k].z) < 16 && recouvre(rect(A[k]), rect(A[j]), 0.03)) chev++;
      }
      if (img % 10 === 0) for (k = 0; k < 24; k++) if (c.pietons[k].actif) { np++; r.sol(c.pietons[k].x, c.pietons[k].z, c.pietons[k].y + 0.8, sP, null); if (sP.type === 'chaussee' || sP.type === 'marquage' || sP.type === 'paves' || sP.type === 'eau') chaussee++; }
    }
    minutes += 3; forces += c.stats().forces;
  });
  console.log('       ' + minutes + ' minutes, ' + rond(n / minutes / 1200, 1) + ' véhicules en moyenne, ' + rond(moy / n * 3.6, 0) + ' km/h');
  verifie(n / minutes / 1200 > 20, 'il y a du monde');
  verifie(chev === 0, 'jamais deux véhicules l’un dans l’autre', n + ' observations');
  verifie(saut === 0 && volte === 0, 'personne ne saute d’un endroit à l’autre, ni ne se retourne d’un coup', saut + ' bonds, ' + volte + ' volte-face');
  verifie(vite / n < 0.0005, 'les limitations sont respectées', vite + ' fois');
  verifie(blocMax < 31, 'aucun bouchon qui dure', 'au plus ' + rond(blocMax, 0) + ' s à l’arrêt sans raison, ' + forces + ' effacements de secours');
  verifie(forces <= 14, 'l’effacement de secours reste rare, même à l’heure de pointe', forces + ' en ' + minutes + ' min');
  verifie(np > 1000 && chaussee === 0, 'jamais un piéton sur la chaussée', np + ' observations');
});

/* le joueur se promène au milieu de tout cela, en conducteur raisonnable */
partie('joueur', function () {
  var chev = 0, n = 0, dt = 1 / 30, lent = [], gene = 0, km = 0, k;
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
  /* une auto suit un cycliste, et le joueur arrive en face à 70 km/h : elle double après lui, ou assez tôt pour être rangée quand il arrive */
  function double(d0) {
    var c = Trafic.creer({ route: r, graine: 5, densite: 0, pietons: 0, cyclistes: 0 }), G = c._voies, code, A, B, i, d, S0 = 0, m = 0, s = {}, S, v, V, L, t, x = { face: 0, passe: 0 };
    G.arcs.forEach(function (Z, z) { if (!Z || !Z.deux || Z.lim < 19 || !G.arcs[z ^ 1]) return; for (i = d = 0; i < Z.n; i++) if (Z.v[i] < Z.lim - 0.5) d = i + 1; else if ((i - d) * Z.pas > m) { m = (i - d) * Z.pas; code = z; S0 = d * Z.pas + 4; } });      // la plus longue ligne droite limitée à 70
    A = G.arcs[code]; B = G.arcs[code ^ 1]; S = A.long - S0 - d0; G.pose(B, S, s); v = voiture(s.x, s.y, s.z, Math.atan2(s.tx, -s.tz) / RAD, 19.4);
    V = c._naitre('petite', code, S0); L = c._naitre('velo', code, S0 + 13); L.fondu = V.fondu = 1; L.v = V.v = 5.5;
    for (t = 0; t < 30 && !x.passe; t += dt) {
      S += 19.4 * dt; if (S < B.long - 4) { G.pose(B, S, s); v.x = s.x; v.y = s.y; v.z = s.z; v.cap = Math.atan2(s.tx, -s.tz) / RAD; } else v.vitesse = 0;
      regle(v); d = Math.hypot(V.x - v.x, V.z - v.z); c.maj(dt, v, { camera: { x: v.x, y: v.y + 2, z: v.z, dx: (V.x - v.x) / d, dz: (V.z - v.z) / d } }); d = A.long - S - V.S; if (S < B.long - 4 && d > 0 && d < 50 && V.e < -0.8) x.face += dt; if (V.S > L.S + 5) x.passe = t;
    }
    return x;
  }
  k = [100, 115, 130, 145, 160, 190, 220, 250].map(double);
  verifie(k.every(function (x) { return !x.face; }), 'qui double un cycliste n’est jamais en face du joueur', k.map(function (x) { return rond(x.face, 1); }).join(', ') + ' s sur sa voie à moins de 50 m');
  verifie(k.every(function (x) { return x.passe; }), '… et le double quand même', 'à ' + k.map(function (x) { return rond(x.passe, 0); }).join(', ') + ' s');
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
  /* la traversée de Monaco : à la sortie du tunnel et boulevard du Jardin exotique, une petite rue rejoint la grande. Le vert long reste à la grande, sinon on y attend une demi-minute */
  var I = r.itineraire('monaco', null, null, 1), miens = [], courts;
  I.codes.forEach(function (code, j) { if (G.feux.some(function (m) { return m.arrivees.some(function (a) { return a.code === code && a.axe < 2; }); })) miens.push({ code: code, noeud: r.fin(code), q: Math.round(I.bornes[j + 1]), vert: 0 }); });
  for (t = 0; t < 32; t += 0.25) { c.maj(0.25, null, null); miens.forEach(function (F) { if (c.feu(F.noeud, F.code) === 'vert') F.vert += 0.25; }); }      // un cycle entier
  courts = miens.filter(function (F) { return F.vert < 12; });
  verifie(miens.length > 2 && courts.length <= 1, 'en traversant Monaco, on a le vert long à tous les feux sauf un', miens.map(function (F) { return F.q + ' m : ' + F.vert + ' s'; }).join(', '));
  /* personne ne passe la ligne au rouge */
  var L = r.lieu('port-nice'), passe = 0, brule = 0, k, V, M, d, reste = {}, dt = 1 / 20;
  c = Trafic.creer({ route: r, graine: 6, densite: 1, pietons: 0, cyclistes: 0, heure: 18 });
  for (t = 0; t < 240; t += dt) {
    c.maj(dt, null, { camera: { x: L.x, z: L.z, y: L.y, dx: 1, dz: 0 } });
    for (k = 0; k < 24; k++) {
      V = c.autos[k]; M = V.actif && V.np ? V.pm[V.ip] : null; if (!M || !M.J || !M.J.feu) continue;
      d = V.pc[V.ip + 1] + (M.K ? M.K.ea : 0) - M.ligne - V.S - V.long / 2 + 0.4;      // ce qui reste au pare-chocs avant, à 40 cm près
      if (reste[V.id + '>' + M.d] > 0 && d <= 0) { passe++; if (c.feu(r.fin(M.c), M.c) === 'rouge') brule++; }
      reste[V.id + '>' + M.d] = d;
    }
  }
  verifie(passe > 8 && brule === 0, 'personne ne brûle un feu', passe + ' passages');
  /* un carrefour fait de deux nœuds tout proches : ses petites rues intérieures ne retiennent pas ce que l’autre feu vient de lâcher */
  var doubles = G.feux.filter(function (m) { return m.arrivees.some(function (a) { return a.noeud !== m.arrivees[0].noeud; }); }), jamais = 0, voies = 0, pire = 0, vus2 = 0, blocs = 0;
  function dedans(m, code) { var n = r.fin(code ^ 1); return m.arrivees.some(function (a) { return a.code === code; }) && m.arrivees.some(function (a) { return a.noeud === n; }); }
  doubles.forEach(function (m) {
    m.arrivees.forEach(function (a) {                               // on ne peut entrer que dans une rue trop courte pour y attendre ? il faut un instant où les deux feux sont verts
      var S2 = (G.suites[a.code] || []).filter(function (M) { return M.J; }), ici = false, u;
      if (!S2.length || !S2.every(function (M) { return dedans(m, M.d) && G.arcs[M.d].long < 14; })) return;
      voies++; for (u = 0; u < 34 && !ici; u += 0.25) { c.maj(0.25, null, null); if (c.feu(a.noeud, a.code) === 'vert' && S2.every(function (M) { return c.feu(r.fin(M.d), M.d) === 'vert'; })) ici = true; }
      if (!ici) jamais++;
    });
    var n = r.noeud(m.arrivees[0].noeud), c2 = Trafic.creer({ route: r, graine: 2, densite: 0.9, pietons: 0, cyclistes: 1, heure: 18 }), att = {}, u;
    for (u = 0; u < 200; u += dt) {
      c2.maj(dt, null, { camera: { x: n.x, z: n.z, y: n.y, dx: 1, dz: 0 } }); c2.evenements.length = 0;
      c2.autos.forEach(function (V2) { if (!V2.actif || Math.abs(V2.x - n.x) + Math.abs(V2.z - n.z) > 90) return; if (att[V2.id] === undefined) { att[V2.id] = 0; vus2++; } att[V2.id] = V2.v < 0.3 ? att[V2.id] + dt : 0; if (att[V2.id] > pire) pire = att[V2.id]; if (att[V2.id] > 60 && att[V2.id] <= 60 + dt) blocs++; });
    }
  });
  verifie(doubles.length && voies && jamais === 0, 'deux feux à quelques mètres l’un de l’autre passent au vert ensemble', voies + ' rues dans ' + doubles.length + ' carrefours doubles, ' + jamais + ' sans issue');
  verifie(blocs === 0 && vus2 > 35, 'et leurs files s’écoulent', vus2 + ' voitures, attente la plus longue ' + rond(pire, 0) + ' s');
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
  /* du simple contact au vrai choc : la route ne parle de constat que pour ce que le bilan compte, un mètre par seconde encaissé ou plus */
  var dits = 0, comptes = 0, ecarts = [], legers = 0, d, n, x;
  [0.5, 1, 1.5, 2, 2.5, 3, 4, 6].forEach(function (dv) {
    c = Trafic.creer({ route: r, graine: 21, densite: 1, pietons: 0, cyclistes: 0, heure: 18 }); V = null; d = n = x = 0;
    for (t = 0; t < 8; t += 0.05) c.maj(0.05, null, { camera: { x: L.x, z: L.z, y: L.y, dx: 1, dz: 0 } });
    for (k = 0; k < 24; k++) if (c.autos[k].actif && c.autos[k].v > 7 && c.autos[k].genre !== 'bus' && !(c.autos[k].lead)) { V = c.autos[k]; break; }
    v = Conduite.creer('pitchoun', { x: V.x - V.fx * 4.6, y: V.y + 0.3, z: V.z - V.fz * 4.6, cap: V.cap, vitesse: V.v + dv }); m = { sol: r.sol, contacts: r.contacts, mouille: 0, t: 0, mobiles: c.mobiles };
    for (t = 0; t < 4; t += dt) {
      m.t = t; Conduite.pas(v, { direction: 0, gaz: 0, freins: x ? 1 : 0, freinMain: 0, boite: 'auto', abs: true }, m, dt); c.maj(dt, v, null);
      for (j = 0; j < v.evenements.length; j++) if (v.evenements[j].t === 'choc' && v.evenements[j].type === 'voiture') { x++; if (v.evenements[j].force >= 1) n++; } v.evenements.length = 0;
      for (j = 0; j < c.evenements.length; j++) if (c.evenements[j].t === 'accrochage') d++; c.evenements.length = 0;
    }
    dits += d; comptes += n; if (x && !n) legers++; if (d !== n) ecarts.push('+' + dv + ' m/s : ' + d + ' dit, ' + n + ' compté');
  });
  verifie(!ecarts.length && legers > 1 && comptes > 1, 'un constat n’est dit que pour un choc que le bilan compte', dits + ' dits, ' + comptes + ' comptés, ' + legers + ' simples contacts' + (ecarts.length ? ' ; ' + ecarts.join(', ') : ''));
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

/* le joueur s’est arrêté de biais en travers de la rue : celui qui arrive contre sa portière recule, puis passe s’il en a la place, ou l’attend plus loin. Il ne disparaît pas sous ses yeux. Un joueur dans sa voie, lui, se fait suivre */
partie('flanc', function () {
  function arrive(genre, biais, n0) {
    var c = Trafic.creer({ route: r, graine: 7, densite: 0, pietons: 0, cyclistes: 0 }), G = c._voies, code = -1, A, k, i, V, v, t, dt = 1 / 30, s = {}, n = 0, x = { recule: 0, passe: 0, efface: false, colle: 0 };
    for (k = 0; k < G.arcs.length && code < 0; k++) { A = G.arcs[k]; if (!A || !G.suites[k] || A.long < 170 || !A.deux) continue; for (i = 0, code = k; i < A.n; i++) if (A.v[i] < A.lim - 0.5) { code = -1; break; } if (code >= 0 && n++ < n0) code = -1; }
    A = G.arcs[code]; G.pose(A, 100, s); v = voiture(s.x, s.y, s.z, Math.atan2(s.tx, -s.tz) / RAD + biais, 0); V = c._naitre(genre, code, 55); V.fondu = 1;
    for (t = 0; t < 75 && !x.passe && !x.efface; t += dt) {
      c.maj(dt, v, null); if (recouvre(corpsJ(c, v), rect(V), 0.03)) x.colle++;
      if (V.recule > 0 && !x.recule) x.recule = t; if (V.S > 110) x.passe = t; if (V.efface) x.efface = true;
    }
    return x;
  }
  var L = [['compacte', 75, 0], ['petite', -70, 1], ['camionnette', 60, 0], ['velo', 40, 0], ['velo', -50, 2]].map(function (x) { return arrive(x[0], x[1], x[2]); }), droit = arrive('compacte', 0, 0);
  verifie(L.every(function (x) { return !x.efface && (x.recule && x.recule < 25 || x.passe); }), 'contre la portière du joueur, il recule ou passe, sans disparaître sous ses yeux', L.map(function (x) { return (x.recule ? 'recule à ' + rond(x.recule, 0) + ' s' : '') + (x.recule && x.passe ? ', ' : '') + (x.passe ? 'passe à ' + rond(x.passe, 0) + ' s' : '') + (x.efface ? 's’efface' : ''); }).join(' ; '));
  verifie(L.slice(0, 3).every(function (x) { return x.passe; }), 'une auto qui a la place finit par passer');
  verifie(L.every(function (x) { return !x.colle; }), 'sans l’avoir touché', L.map(function (x) { return x.colle; }).join(', ') + ' images de contact');
  verifie(droit.passe && !droit.recule && !droit.efface, 'un joueur arrêté dans sa voie se contourne sans manœuvre');
});

/* le joueur s’arrête en pleine voie et n’en bouge plus : ceux qui le suivaient le contournent un par un, sans venir au contact, sans pivoter sur place, et sans boucher la voie d’en face */
partie('arret', function () {
  function scene(genres, face, rang) {
    var c = Trafic.creer({ route: r, graine: 5, densite: 0, pietons: 0, cyclistes: 0 }), G = c._voies, code = -1, A, k, i, v, t, dt = 1 / 30, s = {}, S = 110, n = 0, L = [], av = [], x = { passes: 0, dernier: 0, colle: 0, pivote: 0, efface: 0, arret: 0, face: 0 };
    for (k = 0; k < G.arcs.length && code < 0; k++) {               // une rue à double sens, droite, de largeur courante, de 70 à 215 m
      A = G.arcs[k]; if (!A || !G.suites[k] || !G.suites[k ^ 1] || A.long < 370 || !A.deux) continue;
      for (i = Math.round(70 / A.pas), code = k; i * A.pas < 215; i++) if (A.v[i] < A.lim - 0.5 || A.mg[i] < 3.7 || A.mg[i] > 5.3) { code = -1; break; }
      if (code >= 0 && n++ < rang) code = -1;
    }
    A = G.arcs[code]; G.pose(A, S, s); v = voiture(s.x, s.y, s.z, Math.atan2(s.tx, -s.tz) / RAD, 8);
    genres.forEach(function (g, q) { var V = c._naitre(g, code, S - 13 * (q + 1)); V.fondu = 1; V.v = g === 'velo' ? 5 : 8; L.push(V); });
    for (t = 0; t < 150; t += dt) {
      v.vitesse = S < 142 ? 8 : Math.max(0, v.vitesse - 4 * dt); S += v.vitesse * dt; G.pose(A, S, s); v.x = s.x; v.y = s.y; v.z = s.z; regle(v);
      if (face && Math.floor(t / face) !== Math.floor((t - dt) / face)) { k = c._naitre('compacte', code ^ 1, A.long - 260); if (k) { k.fondu = 1; k.v = 10; } }
      c.maj(dt, v, null);
      c.autos.concat(c.cyclistes).forEach(function (V, q) {
        var b = av[q], d; if (!V.actif) { av[q] = null; return; }
        d = b && b.id === V.id ? Math.abs(((V.cap - b.cap) % 360 + 540) % 360 - 180) : 0; if (Math.abs(V.v) < 0.05 && d > 0.3) x.pivote++;
        if (V.garde > 0 && V.touche && V.touche.joueur) x.colle++; if (V.efface) x.efface++;
        k = b && b.id === V.id && V.v < 0.3 && L.indexOf(V) < 0 ? b.t + dt : 0; if (k > x.arret) x.arret = k; av[q] = { id: V.id, cap: V.cap, t: k };
      });
      L.forEach(function (V) { if (!V.ici && V.S > S + 6) { V.ici = true; x.passes++; x.dernier = t; } });
    }
    x.n = genres.length; return x;
  }
  var file = scene(['petite', 'break', 'camionnette'], 0, 0), velo = scene(['velo', 'compacte'], 0, 1), monde = [0, 1, 2, 3].map(function (g) { return scene(['compacte', 'petite'], 8 + 2 * g, g); }), T = [file, velo].concat(monde), x;
  verifie(file.passes === 3 && file.dernier < 90, 'la file qui le suivait le contourne, l’un après l’autre', file.passes + ' passés, le dernier à ' + rond(file.dernier, 0) + ' s');
  verifie(velo.passes === 2, 'un cycliste arrêté derrière lui le contourne aussi, et ne retient personne', velo.passes + ' passés, le dernier à ' + rond(velo.dernier, 0) + ' s');
  verifie(monde.every(function (x) { return x.passes === 2; }), 'avec du monde en face, chacun finit par trouver son tour', monde.map(function (x) { return x.passes + ' à ' + rond(x.dernier, 0) + ' s'; }).join(', '));
  verifie(T.every(function (x) { return !x.colle && !x.efface; }), 'personne ne vient au contact, personne ne disparaît', T.map(function (x) { return x.colle + '/' + x.efface; }).join(', '));
  verifie(T.every(function (x) { return !x.pivote; }), 'à l’arrêt, une voiture ne pivote pas sur place', T.map(function (x) { return x.pivote; }).join(', ') + ' images');
  verifie(monde.every(function (x) { return x.arret < 12; }), 'la voie d’en face ne se bouche pas', 'au plus ' + rond(Math.max.apply(null, monde.map(function (x) { return x.arret; })), 0) + ' s d’arrêt');
  /* il l’a laissée dans un virage serré, puis à quelques mètres d’un carrefour : après une longue attente, on passe quand même, au pas et si personne ne vient */
  function laissee(it, q, cote, genre) {
    var c = Trafic.creer({ route: r, graine: 3, densite: 0, pietons: 0, cyclistes: 0 }), G = c._voies, F = r.itineraire(it), s = r.nouveau(), code, S, d, v, L, t, dt = 1 / 30, x = { passes: 0, dernier: 0, colle: 0, efface: 0 };
    F.lire(q, s); code = 2 * s.t + (s.sens < 0 ? 1 : 0); S = s.sens < 0 ? G.arcs[code].long - s.u : s.u; d = F.voie(q, 0).d + (cote || 0); v = voiture(s.x - s.tz * d, s.y, s.z + s.tx * d, s.cap, 0);
    for (t = 0; t < 6; t += dt) c.maj(dt, v, null);
    L = [16, 28].map(function (e) { var V = null, k = code, l = S - e; if (l < 6) { F.lire(q - e, s); k = 2 * s.t + (s.sens < 0 ? 1 : 0); l = s.sens < 0 ? G.arcs[k].long - s.u : s.u; } V = c._naitre(genre || 'petite', k, l); if (V) { V.fondu = 1; V.v = 3; } return V; }).filter(Boolean);
    for (t = 0; t < 100; t += dt) {
      c.maj(dt, v, null);
      L.forEach(function (V) { var a = (V.x - v.x) * Math.sin(v.cap * RAD) - (V.z - v.z) * Math.cos(v.cap * RAD); if (V.garde > 0 && V.touche && V.touche.joueur) x.colle++; if (V.efface && !V.ici) x.efface++; if (!V.ici && a > 5) { V.ici = true; x.passes++; x.dernier = t; } });
    }
    x.n = L.length; return x;
  }
  var L2 = [laissee('monaco', 3000), laissee('moyenne', 5700)];
  verifie(L2.every(function (x) { return x.n > 0 && x.passes === x.n && !x.colle && !x.efface; }), 'laissée dans un virage serré, ou contre un carrefour, on finit par la contourner, sans la toucher', L2.map(function (x) { return x.passes + ' sur ' + x.n + ', le dernier à ' + rond(x.dernier, 0) + ' s'; }).join(' ; '));
  x = laissee('moyenne', 9000, 2.05, 'velo');
  verifie(x.n === 2 && x.passes === 2 && !x.colle && !x.efface, 'garée au bord, un cycliste qui roulait au bord la contourne', x.passes + ' sur ' + x.n + ', le dernier à ' + rond(x.dernier, 0) + ' s');
});

/* une noce : le joueur, et ses quatre voitures derrière lui. Personne ne se glisse entre elles à un carrefour, ne vient à leur rencontre là où l’on ne se croise pas, ni ne naît sur leur chemin à vélo */
partie('noce', function () {
  var P = r.parcours([452, 642]), s = r.nouveau();
  function cortege(q, w, c) {
    var L = [1, 2, 3, 4].map(function () { return { actif: true, role: 'convoi', genre: 'berline', v: w, long: 4.4, large: 1.8 }; }), v = voiture(0, 0, 0, 0, w), x = { v: v, q: q, L: L };
    function pose(o, l) { P.lire(Math.max(1, l), s); var d = P.voie(Math.max(1, l), 0).d; o.x = s.x - s.tz * d; o.y = s.y; o.z = s.z + s.tx * d; o.cap = s.cap; }
    x.pas = function (dt) { x.q = Math.min(P.long - 2, x.q + w * dt); pose(v, x.q); regle(v); L.forEach(function (a, k) { pose(a, x.q - 14 * (k + 1)); a.actif = x.q - 14 * (k + 1) > 3; }); c.maj(dt, v, { autres: L, parcours: P }); };
    x.touche = function (V, m) { return L.some(function (a) { return a.actif && recouvre(rect(V), rect(a), m); }) || recouvre(rect(V), corpsJ(c, v), m); };
    return x;
  }
  function scene(code, s0, q, w, graine, vit) {
    var c = Trafic.creer({ route: r, graine: graine, densite: 1, plafond: 1, pietons: 0, cyclistes: 0 }), x = cortege(q, w, c), V, t, dt = 1 / 30, y = { touche: 0, recule: 0, passe: 0 }, S1;
    x.pas(dt); c.vider(); V = c._naitre('compacte', code, s0); V.fondu = 1; if (vit) V.v = vit; S1 = c._voies.arcs[code].long;
    for (t = 0; t < 90 && !y.passe && V.actif; t += dt) { x.pas(dt); if (V.fondu > 0.5 && x.touche(V, 0.05)) y.touche++; if (V.v < -0.3) y.recule = 1; if (!y.sort && x.q > 312) y.sort = V.S; if (V.S > S1 + 8) y.passe = t; }
    y.parti = !V.actif; return y;
  }
  var A = [], B = [], i, j, c, c0 = Trafic.creer({ route: r, graine: 1, densite: 0, pietons: 0, cyclistes: 0 }), x, t, n, dt = 1 / 30, bas, velos, face, vus;
  for (i = 0; i < 8; i++) for (j = 640; j < 644; j += 3) A.push(scene(j, r.troncon(j >> 1).long - 44 - 12 * i, 690, 5, 3 + i));
  verifie(A.every(function (y) { return !y.touche; }), 'au carrefour, personne ne coupe la noce', A.map(function (y) { return y.touche; }).join(', ') + ' images dans une voiture');
  verifie(A.every(function (y) { return y.passe || y.parti; }), '… et chacun passe ensuite', 'à ' + A.map(function (y) { return rond(y.passe, 0); }).join(', ') + ' s');
  /* le même carrefour est une épingle : celui qui n’arrive qu’une fois le joueur passé sur l’autre branche voit encore la noce */
  function tard(l) {
    var c = Trafic.creer({ route: r, graine: 3, densite: 0, pietons: 0, cyclistes: 0 }), q0 = P.bornes[1], x = cortege(q0 - 45, 5, c), V = null, t, dt = 1 / 30, n = 0, S1 = c._voies.arcs[640].long;
    x.pas(dt); c.vider(); c._naitre('compacte', 640, S1 - 20).fondu = 1;
    for (t = 0; t < 60 && !(V && V.S > S1 + 8); t += dt) { x.pas(dt); if (!V && x.q > q0 - 16) c.vider(); if (!V && x.q > q0 + 22) { c.vider(); V = c._naitre('compacte', 640, S1 - l); V.fondu = 1; V.v = 7; } if (V && x.touche(V, 0.05)) n++; }
    return n;
  }
  bas = [16, 20, 24, 28].map(tard); verifie(bas.every(function (n) { return !n; }), '… même si le joueur est déjà loin sur l’autre branche de l’épingle', bas.join(', ') + ' images dans une voiture');
  for (i = 0; i < 5; i++) B.push(scene(453, 290 + 16 * i, 170, 6, 3 + i));
  verifie(B.every(function (y) { return !y.touche; }), 'devant un passage étroit, on attend que la dernière en soit sortie', B.map(function (y) { return y.touche; }).join(', ') + ' images dans une voiture');
  x = scene(453, 382, 235, 4, 3, 8);
  t = c0._voies.arcs[453].etr[0]; verifie(x.recule && x.sort > 0 && x.sort < t.a - t.pres - 0.5, 'arrêté trop loin, à l’endroit où l’autre doit sortir, il recule jusqu’à sa place', 'le nez à ' + rond(t.a - x.sort - 2, 1) + ' m du rétrécissement quand la noce en sort');
  for (i = 0, velos = face = n = 0; i < 4; i++) {
    c = Trafic.creer({ route: r, graine: 11 + i, densite: 1, pietons: 0, cyclistes: 1 }); x = cortege(120, 6, c); vus = {};
    for (t = 0; t < 75; t += dt) { x.pas(dt); c.autos.concat(c.cyclistes).forEach(function (V) { if (!V.actif || vus[V.id]) return; vus[V.id] = 1; n++; bas = V.pa[V.ip].code; if (V.velo && (bas === 452 || bas === 642)) velos++; if (!V.velo && bas === 453) face++; }); }
  }
  verifie(n > 40 && velos + face === 0, 'personne ne naît en face dans une rue juste, ni à vélo devant la noce', n + ' nés, ' + face + ' en face, ' + velos + ' à vélo');
});

/* chacun attend quelqu’un qui l’attend : personne ne reste là pour toujours */
partie('bouchons', function () {
  var dt = 1 / 30, G = Trafic.creer({ route: r, graine: 1, densite: 0, pietons: 0, cyclistes: 0 })._voies;
  function vide(ou) { var c = Trafic.creer({ route: r, graine: 3, densite: 0, pietons: 0, cyclistes: 0 }); c.ici = { camera: { x: ou.x, y: ou.y, z: ou.z, dx: 1, dz: 0 } }; c.pas = function (d) { c.maj(d || dt, null, c.ici); c.evenements.length = 0; }; return c; }
  /* un autobus entre dans le carrefour en Y, et bute sur l’aile de celui qui attend à la ligne de l’autre rue */
  var rues = [], bloques = 0, cas = 0, pire = 0, ph, t, c, V, W, X, A, B, fini;
  G.feux.forEach(function (f) { f.arrivees.forEach(function (a) { f.arrivees.forEach(function (b) { if (a !== b && a.noeud === b.noeud && G.suites[a.code] && G.suites[b.code] && G.arcs[a.code].long > 48 && Math.abs(((a.cap - b.cap) % 360 + 540) % 360 - 180) < 12) rues.push([a.code, b.code]); }); }); });
  rues.forEach(function (L) { for (ph = 0; ph < 32; ph += 8) [8, 30].forEach(function (da) {
    A = G.arcs[L[0]]; B = G.arcs[L[1]];
    c = vide({ x: A.x[A.n - 1], y: A.y[A.n - 1], z: A.z[A.n - 1] }); for (t = 0; t < ph; t += 0.25) c.pas(0.25);
    V = c._naitre('compacte', L[0], A.long - da); W = c._naitre('petite', L[0], A.long - da - 9); X = c._naitre('bus', L[1], B.long - 24); [V, W, X].forEach(function (x) { x.fondu = 1; x.v = 0; }); X.v = 6;
    for (t = 0, fini = false; t < 100 && !fini && !V.efface && !W.efface && !X.efface; t += dt) { c.pas(); fini = W.S > A.long + 9 && X.S > B.long + X.long; }
    cas++; if (!fini) bloques++; pire = Math.max(pire, t);
  }); });
  verifie(cas > 20 && bloques === 0, 'là où deux rues se rejoignent en Y, l’autobus et la file d’à côté ne s’attendent pas l’un l’autre', cas + ' tirages, ' + bloques + ' sans issue, ' + rond(pire, 0) + ' s au plus');

  /* elle tourne à droite, un cycliste arrêté contre son aile arrière */
  var L = [], k, i, colles = 0, disparus = 0, touches = 0, T = [];
  for (k = 0; k < G.arcs.length && L.length < 14; k++) { A = G.arcs[k]; if (!A || !G.suites[k] || A.long < 48 || A.etr && A.etr.length) continue; for (i = Math.ceil(16 / A.pas); i < A.n - Math.ceil(16 / A.pas); i++) if (A.md[i] > 2.05 && (((Math.atan2(A.z[i + 3] - A.z[i], A.x[i + 3] - A.x[i]) - Math.atan2(A.z[i] - A.z[i - 3], A.x[i] - A.x[i - 3])) / RAD) + 540) % 360 - 180 < -9) { L.push([k, i * A.pas]); break; } }
  L.forEach(function (o) { [1, 1.45, 1.9].forEach(function (recul) {
    A = G.arcs[o[0]]; c = vide({ x: A.x[Math.round(o[1] / A.pas)], y: A.y[Math.round(o[1] / A.pas)], z: A.z[Math.round(o[1] / A.pas)] });
    V = c._naitre('break', o[0], o[1]); W = c._naitre('velo', o[0], o[1] - recul); V.fondu = W.fondu = 1; V.v = W.v = 0; W.e = W.ev = W.eb = 1.23;
    for (t = 0; t < 40 && V.S < o[1] + 9 && !V.efface && !W.efface; t += dt) { c.pas(); if (recouvre(rect(V), rect(W), 0.12)) touches++; }
    if (V.efface || W.efface) disparus++; else if (t >= 40) colles++; T.push(t);
  }); });
  verifie(T.length > 30 && colles + disparus === 0, 'un cycliste arrêté contre l’aile d’une voiture qui tourne : ils se dégagent sans que l’un disparaisse', T.length + ' cas, ' + colles + ' collés, ' + disparus + ' effacés, ' + rond(Math.max.apply(null, T), 0) + ' s au plus');

  /* au vert, il guette un trou pour tourner à gauche, et il en vient toujours un en face */
  var attentes = [];
  G.carrefours.forEach(function (J) {
    function axe(code) { return J.feu.arrivees.filter(function (x) { return x.code === code; })[0].axe; }
    if (J.feu) J.mvts.forEach(function (M) {
      var N = M.rang === 1 && J.mvts.filter(function (x) { return x.c !== M.c && x.rang > 1 && (x.bit & M.conf) && axe(x.c) === axe(M.c) && G.arcs[x.c].long > 40; })[0], n = 0, k = 0, vert = 0, t, u; A = G.arcs[M.c]; if (!N) return; B = G.arcs[N.c];
      c = vide({ x: J.x, y: r.noeud(J.n).y, z: J.z }); function flot(t) { if (t >= k * 2.2) { X = c._naitre('compacte', N.c, Math.max(4, B.long - 75)); if (X) { X.fondu = 1; X.v = Math.min(11, B.lim); } k++; } c.pas(); }
      for (t = 0; t < 14 || c.feu(J.n, M.c) !== 'rouge' && t < 54; t += dt) flot(t);
      for (k = 0, V = null; n < 60 && (!V || V.pm[0] !== M); n++) { if (V) V.actif = false; V = c._naitre('petite', M.c, Math.max(3, A.long - 9)); V.fondu = 1; V.v = 0; }
      for (u = 0; u < 90 && V.pm[0] === M && V.en.indexOf(M) < 0; u += dt) { flot(u); if (c.feu(J.n, M.c) === 'vert' && V.v < 0.3) vert += dt; }
      if (V.pm[0] === M) attentes.push(u >= 90 ? 99 : vert);
    });
  });
  verifie(attentes.length > 5 && Math.max.apply(null, attentes) < 12, 'au vert, celui qui guette un trou pour tourner finit par avoir le sien', 'secondes de vert perdues : ' + attentes.map(function (x) { return rond(x, 0); }).join(', '));

  /* le joueur attend dans la file : un bouchon où il n’est pour rien se dégage quand même ; garé, ceux qu’il gêne patientent sans disparaître */
  function devant(repos) {
    var c = Trafic.creer({ route: r, graine: 7, densite: 0, pietons: 0, cyclistes: 0 }), s = {}, v, V1, V2, V3, t; for (k = 0; k < G.arcs.length; k++) if (G.arcs[k] && G.suites[k] && G.arcs[k].long > 300 && !G.arcs[k].etr) break;
    G.pose(G.arcs[k], 120, s); v = voiture(s.x, s.y, s.z, Math.atan2(s.tx, -s.tz) / RAD, 0); for (t = 0; t < 30; t += 0.1) c.maj(0.1, v, { repos: repos });
    V1 = c._naitre('break', k, 160); V2 = c._naitre('break', k, 113); V3 = c._naitre('break', k, 106); [V1, V2, V3].forEach(function (x) { x.fondu = 1; x.v = 0; });
    c.maj(dt, v, { repos: repos }); [V1, V2, V3].forEach(function (x) { x.v = 0; x.bloque = 41; }); c.maj(dt, v, { repos: repos }); return [V1.efface, V2.efface, V3.efface].map(Boolean);
  }
  var gare = devant(30), file = devant(0), sans = devant(undefined);
  verifie(gare[0] && sans[0] && file[0], 'un bouchon où le joueur n’est pour rien se dégage, même s’il attend depuis longtemps', [gare, sans, file].map(function (x) { return x.join(' '); }).join(' | '));
  verifie(!gare[1] && !gare[2] && !sans[2], 'garé, il ne fait disparaître personne derrière lui');

  /* à l’arrêt, une voiture qui le contourne de près ne lui vaut pas un « C’était juste » */
  function frole(vit) {
    var c = Trafic.creer({ route: r, graine: 7, densite: 0, pietons: 0, cyclistes: 0 }), s = {}, v, V, t, n = 0; for (k = 0; k < G.arcs.length; k++) if (G.arcs[k] && G.suites[k] && G.suites[k ^ 1] && G.arcs[k].long > 300 && !G.arcs[k].etr) break;
    A = G.arcs[k]; V = c._naitre('break', k ^ 1, A.long - 170); V.fondu = 1; V.v = 8;
    for (t = 0; t < 12; t += dt) { G.pose(A, 100 + vit * t, s); v = v || voiture(0, 0, 0, 0, vit); v.x = s.x; v.y = s.y; v.z = s.z; v.cap = Math.atan2(s.tx, -s.tz) / RAD; i = (V.x - v.x) * s.tx + (V.z - v.z) * s.tz; if (Math.abs(i) < 9) { v.x = V.x - s.tx * i + V.fz * -((V.large + 1.62) / 2 + 0.16); v.z = V.z - s.tz * i + V.fx * ((V.large + 1.62) / 2 + 0.16); } regle(v); c.maj(dt, v, null); c.evenements.forEach(function (e) { if (e.t === 'frole') n++; }); c.evenements.length = 0; }
    return n;
  }
  i = [frole(0), frole(6)]; verifie(i[0] === 0 && i[1] > 0, '« C’était juste » se dit à qui roule, pas à qui est arrêté', i.join(' à l’arrêt, ') + ' en roulant');
});

/* on laisse au joueur la place de passer, et personne ne disparaît devant lui parce qu’il attend */
partie('place', function () {
  var dt = 1 / 30, G = Trafic.creer({ route: r, graine: 1, densite: 0, pietons: 0, cyclistes: 0 })._voies, c, T = [], s = {}, gr = [], n = 0, x, y;
  function monde() { c = Trafic.creer({ route: r, graine: 7, densite: 0, pietons: 0, cyclistes: 0 }); return c; }
  function pas(v, P) { c.maj(dt, v, { parcours: P }); c.evenements.length = 0; }
  function auto(genre, code, S, vit) { var V = c._naitre(genre, code, S); if (V) { V.fondu = 1; V.v = vit || 0; } return V; }
  function vers(genre, M, S) { for (var k = 0, V = null; k < 80 && !(V && V.pm[0] === M); k++) { if (V) V.actif = false; V = auto(genre, M.c, S); if (!V) return null; } if (V.pm[0] !== M) { V.actif = false; return null; } return V; }
  function surArc(code, S, e, vit) { G.pose(G.arcs[code], S, s); return voiture(s.x - s.tz * (e || 0), s.y, s.z + s.tx * (e || 0), Math.atan2(s.tx, -s.tz) / RAD, vit || 0); }
  function large(code, S) { var A = G.arcs[code], j = Math.max(0, Math.min(A.n - 1, Math.round(S / A.pas))); return A.md[j] + A.mg[j]; }

  /* sans feu, au bout d’une rue où l’on cède le passage : ce n’est pas le joueur arrêté derrière soi que l’on attend */
  G.carrefours.forEach(function (J) {
    if (!J.feu) J.mvts.forEach(function (M, i) {
      var A = G.arcs[M.c], v, V, t; if (!A || A.long < 40 || M.rang < 1 || J.mvts.some(function (Z, j) { return Z.c === M.c && j < i; })) return;
      monde(); v = surArc(M.c, A.long - 10.2); pas(v); V = auto('petite', M.c, A.long - 4); if (!V) return;
      for (t = 0; t < 14 && V.S < A.long + 3; t += dt) pas(v); T.push(t);
    });
  });
  verifie(T.length > 50 && Math.max.apply(null, T) < 6, 'au bout d’une rue, la voiture de devant n’attend pas le joueur arrêté derrière elle', T.length + ' carrefours, partie au bout de ' + rond(Math.max.apply(null, T), 1) + ' s au plus');

  /* un passage étroit de plusieurs rues, le joueur arrêté dans l’une d’elles : celui qui arrive par l’autre bout reste dehors */
  G.arcs.forEach(function (A, k) { if (A && A.etr) A.etr.forEach(function (e) { var o = gr.filter(function (q) { return q.g === e.g; })[0]; if (!o) gr.push(o = { g: e.g, l: [[], []] }); o.l[e.dir].push({ k: k, e: e }); }); });
  T = [];
  gr.forEach(function (o) { [0, 1].forEach(function (d) { o.l[d].forEach(function (a) { o.l[1 - d].forEach(function (b) {
    var S = a.e.a - a.e.att, v, V, t; if (o.l[0].length < 2 || (a.k ^ 1) === b.k || S < 9) return;
    monde(); v = surArc(b.k, (b.e.a + b.e.b) / 2); pas(v); V = auto('compacte', a.k, Math.max(4, S - 30), 5); if (!V) return;
    for (t = 0; t < 12; t += dt) pas(v); T.push(V.S - V.long / 2 - S);
  }); }); }); });
  verifie(T.length > 8 && Math.max.apply(null, T) < 1, 'un passage étroit long de plusieurs rues : tant que le joueur est dedans, personne n’y entre en face', T.length + ' cas, le nez à ' + rond(Math.max.apply(null, T), 1) + ' m de l’entrée au plus');

  /* le joueur sort d’un virage au pas, à cent cinquante mètres d’un passage étroit, et accélère : celui d’en face compte avec, il n’est pas dedans quand le joueur arrive */
  T = []; n = 0;
  G.arcs.forEach(function (A, k) {
    var e = A && A.etr && A.etr[0], v, V, t, S, u; if (!e || !A.deux || e.b - e.a < 20 || e.b - e.a > 90 || e.a - e.att < 45 || A.long - e.b < 60) return;
    monde(); u = Math.min(150, A.long - e.b - 5); S = A.long - e.b - u; v = surArc(k ^ 1, S, 0, 5.6); pas(v); V = auto('compacte', k, e.a - e.att - 28, 10); if (!V) return;
    for (t = 0; S < A.long - e.b - 4 && t < 20; t += dt) { v = surArc(k ^ 1, S += Math.min(22, 5.6 + 2.5 * t) * dt, 0, Math.min(22, 5.6 + 2.5 * t)); pas(v); }
    n++; if (V.S + V.long / 2 > e.a && V.S - V.long / 2 < e.b) T.push(k);
  });
  verifie(n > 5 && !T.length, 'le joueur sort d’un virage au pas et accélère vers un passage étroit : personne n’y est quand il arrive', T.length + ' dedans sur ' + n);

  /* le joueur suit une voiture vers un passage étroit, quelqu’un attend en face depuis huit secondes : elle ne s’arrête pas au ras du passage pour lui céder son tour, le joueur, derrière elle, n’aurait plus de quoi le laisser sortir */
  T = []; n = 0;
  G.arcs.forEach(function (A, k) {
    var e = A && A.etr && A.etr[0], f = e && G.arcs[k ^ 1] && G.arcs[k ^ 1].etr[A.etr.length - 1], v, V, W, t, S, w = 9; if (!e || !A.deux || e.b - e.a > 90 || e.a - e.att < 66 || f.a - f.att < 12) return;
    monde(); S = e.a - e.att - 60; v = surArc(k, S, 0, 8); pas(v); W = auto('compacte', k ^ 1, f.a - f.att - 2.6, 0); V = auto('compacte', k, S + 16, 8); if (!V || !W) return;
    e.g.vu[f.dir] = c.temps; e.g.depuis[f.dir] = c.temps - 8;
    for (t = 0; t < 30 && V.S < e.a; t += dt) { S = Math.min(S + 8 * dt, Math.max(S, V.S - 14)); v = surArc(k, S, 0, V.S - S > 14.5 ? 8 : V.v); pas(v); w = Math.min(w, V.v); }
    n++; if (w < 0.5) T.push(k);
  });
  verifie(n > 5 && T.length < 3, 'celle que le joueur suit ne s’arrête pas à l’entrée d’un passage étroit pour quelqu’un qui attend en face, sauf s’il a tout le temps de passer', T.length + ' arrêtées sur ' + n);

  /* au bord d’un carrefour, un cycliste s’est arrêté contre la portière du joueur, à droite ou à gauche ; le joueur repart, par n’importe quelle rue : aucun n’attend l’autre pour toujours */
  T = []; n = 0; y = 12345;
  gr = []; G.arcs.forEach(function (A, k) { if (A && A.long > 40 && G.suites[k] && G.suites[k].length && !A.anneau) gr.push(k); });
  function sort(m) { y = (y * 1103515245 + 12345) & 0x7fffffff; return y / 0x7fffffff * m; }
  while (n < 300) (function () {
    var k = gr[Math.floor(sort(gr.length))], A = G.arcs[k], L = G.suites[k], P = r.parcours([k, L[Math.floor(sort(L.length))].d]), p = r.nouveau(), dq = 1 + sort(11), ds = sort(2.2) - 1.6, g = 0.94 + sort(0.42), cote = sort(1) < 0.6 ? 1 : -1, v = voiture(0, 0, 0, 0, 0), q, q0, w = 0, t, V;
    if (!P || P.bornes.length < 2 || (cote > 0 ? large(k, A.long - dq) - A.mg[Math.round((A.long - dq) / A.pas)] : A.mg[Math.round((A.long - dq) / A.pas)]) < g + 0.75) return;
    function pose() { var d; P.lire(q, p); d = P.voie(q, 0).d; v.x = p.x - p.tz * d; v.y = p.y; v.z = p.z + p.tx * d; v.cap = p.cap; v.vitesse = w; regle(v); }
    q = q0 = P.bornes[1] - dq; monde(); pose(); pas(v, P); V = auto('velo', k, Math.min(A.long - 0.3, A.long - dq + ds), 0); if (!V) return; V.e = V.ev = V.eb = cote * (g + V.large / 2);
    for (t = 0; t < 40 && q < q0 + dq + 8; t += dt) { if (t > 0.5) { V = c.devant(v, 40); w = V && V.distance < 2.5 + w ? Math.max(0, w - 5 * dt) : Math.min(5, w + 1.5 * dt); q += w * dt; } pose(); pas(v, P); }
    n++; if (q < q0 + dq + 8) T.push(k);
  })();
  verifie(!T.length, 'un cycliste arrêté contre la portière du joueur ne l’empêche pas de repartir', T.length + ' fois bloqués tous deux sur ' + n + (T.length ? ', rues ' + T.slice(0, 8).join(' ') : ''));

  /* le joueur sort d’un passage étroit à 45 km/h, bien dans sa voie, et une file attend son tour en face : elle est assez loin pour qu’il ait repris sa droite avant de la croiser */
  T = [];
  G.arcs.forEach(function (A, k) { if (A && A.etr && G.arcs[k ^ 1]) A.etr.forEach(function (e) {
    var B = G.arcs[k ^ 1], q = Math.max(2, A.long - e.b - 25), w = Math.min(12.5, B.lim * 0.95), l = [], v = surArc(k ^ 1, q, 0, w), V, t, m = 9, j;
    if (e.a < 12.5 || A.long - e.b < 20) return;
    monde(); pas(v); for (j = 2.6; j < 17; j += 6.6) if (e.a - e.att - j > 3 && (V = auto('compacte', k, e.a - e.att - j, 0))) l.push(V);
    for (t = 0; t < 11 && q < B.long - 3; t += dt) { q += w * dt; v = surArc(k ^ 1, q, 0, w); pas(v); j = corpsJ(c, v); l.forEach(function (V) { if (V.actif) for (var i = -1; i <= 1; i++) m = Math.min(m, point(j, V.x + V.fx * i * (V.long - V.large) / 2, V.z + V.fz * i * (V.long - V.large) / 2) - V.large / 2); }); }
    if (l.length) T.push(m);
  }); });
  T.sort(function (a, b) { return a - b; });
  verifie(T.length > 50 && T[T.length >> 1] > 0.5, 'à la sortie d’un passage étroit, la file qui attend en face laisse au joueur le temps de reprendre sa droite', T.length + ' passages, ' + rond(T[T.length >> 1], 2) + ' m entre eux dans la moitié des cas ; se touchent dans ' + T.filter(function (x) { return x < 0; }).length);

  /* une épingle où sa voie prend toute la rue : celui d’en face attend avant, ou il a fini de passer */
  T = [0, 10, 20, 30, 40, 50].map(function (av) {
    var P = r.parcours([168, 627]), q = P.bornes[1] - 75, L = G.arcs[626].long, w = 6, p = r.nouveau(), v = voiture(0, 0, 0, 0, w), V, t, contact = 0;
    function pose() { P.lire(q, p); var d = P.voie(q, 0).d; v.x = p.x - p.tz * d; v.y = p.y; v.z = p.z + p.tx * d; v.cap = p.cap; v.vitesse = w; regle(v); }
    monde(); pose(); pas(v, P); V = auto('compacte', 626, L - 75 - av, 9);
    for (t = 0; t < 40 && q < P.bornes[1] + 90; t += dt) { w = Math.max(4, Math.min(8, w + (Math.abs(q - P.bornes[1]) < 22 ? -2.5 : 1.5) * dt)); q += w * dt; pose(); pas(v, P); if (V.actif && recouvre(rect(V), corpsJ(c, v), 0.05)) contact++; }
    return contact;
  });
  verifie(T.every(function (k) { return !k; }), 'dans une épingle serrée, celui d’en face laisse au joueur toute la largeur', T.join(', ') + ' images de contact');

  /* deux autos nez à nez au coin d’une rue juste, l’une suivie par le joueur, l’autre par une troisième : l’une recule, les autres lui font la place */
  T = []; n = 0;
  G.carrefours.forEach(function (J) { if (!J.feu) J.mvts.forEach(function (M) { J.mvts.forEach(function (N) {
    var A = G.arcs[M.c], B = G.arcs[N.c], v, V, W, X, t; if (M.d !== (N.c ^ 1) || M.c === N.c || !G.suites[M.c] || !G.suites[N.c] || A.long < 20 || B.long < 24 || Math.min(large(N.c, B.long - 2), large(N.c, B.long - 4), large(N.c, B.long - 6)) > 5.2) return;
    monde(); v = surArc(M.c, A.long - 8.7); pas(v); V = vers('break', M, A.long - 2.5); W = V && vers('break', N, B.long - 3); X = W && vers('break', N, B.long - 9.8); if (!X) return;
    for (t = 0; t < 60 && V.S < A.long + 9 && !V.efface && !W.efface && !X.efface; t += dt) pas(v);
    if (V.efface || W.efface || X.efface) n++; T.push(t);
  }); }); });
  verifie(T.length > 20 && n === 0 && Math.max.apply(null, T) < 28, 'deux autos nez à nez, suivies de près : l’une recule, aucune ne disparaît', T.length + ' coins, ' + n + ' effacées, ' + rond(Math.max.apply(null, T), 0) + ' s au plus');

  /* la partie demande qu’une auto dégage : on n’obéit pas si elle roule, ou si elle va le faire */
  for (x = 0; x < G.arcs.length && !(G.arcs[x] && G.suites[x] && G.arcs[x].long > 300 && !G.arcs[x].etr); x++) {}
  function demande(vit, fois) { var V, v = surArc(x, 100), k, t; monde(); pas(v); V = auto('break', x, 130, vit); if (!vit) { V.choc = 0; V.arret = 0; } for (k = 0; k < fois; k++) { V.efface = true; for (t = 0; t < 0.3; t += dt) { if (!vit) V.v = 0; pas(v); } } return !V.actif || V.efface; }
  verifie(!demande(8, 5) && !demande(0, 1) && demande(0, 4), 'une auto qui roule ne disparaît pas parce que le joueur s’impatiente ; celle qui bouche finit par le faire');

  /* nez à nez avec le joueur dans une rue juste, l’autre recule ; le joueur s’avance un peu, puis hésite : l’autre ne revient pas lui barrer le passage */
  T = []; n = 0;
  G.arcs.forEach(function (A, k) {
    var v, V, t, u, S, m; if (!A || !A.deux || A.anneau || A.long < 90 || A.mini > 4.4 || A.mini < 3.2) return;
    S = A.long / 2; monde(); v = surArc(k, S); pas(v); V = auto('compacte', k ^ 1, A.long - S - 22, 4); if (!V) return;
    for (t = 0; t < 14 && !(V.recule > 0); t += dt) pas(v);
    if (!(V.recule > 0)) return;
    while (V.recule > 0) pas(v);
    m = V.S; for (u = 0; u < 6; u += dt) { if (u < 1.5) S += 1.5 * dt; pas(surArc(k, S, 0, u < 1.5 ? 1.5 : 0)); }
    T.push(V.S - m); if (!V.actif || V.efface) n++;
  });
  verifie(T.length > 5 && !n && Math.max.apply(null, T) < 2, 'qui a reculé pour le joueur l’attend (au plus près, à l’entrée du passage étroit), au lieu de revenir sous son nez', T.length + ' rues, avancé de ' + rond(Math.max.apply(null, T), 1) + ' m au plus, ' + n + ' disparus');

  /* un cycliste mène une file où est le joueur, et la partie demande que cela avance : il se range, les deux autos le doublent */
  T = []; n = y = 0;
  G.arcs.forEach(function (A, k) {
    var v, V, W, L, t, S = 35, z; if (!A || !A.deux || A.anneau || A.long < 230 || A.long > 900 || A.mini < 6 || k % 5) return;
    monde(); v = surArc(k, S, 0, 4); pas(v); W = auto('break', k, 48, 4); V = auto('petite', k, 58, 4); L = auto('velo', k, 68, 4); if (!L || !V || !W) return;
    L.efface = true;
    for (t = 0; t < 40 && L.actif && (t < 0.1 || !L.efface) && Math.min(V.S, W.S) < L.S + 5; t += dt) {      // le joueur suit, à treize mètres du dernier
      z = Math.max(S, Math.min(V.S, W.S, L.S) - 13); v = surArc(k, z, 0, (z - S) / dt); S = z; pas(v);
    }
    if (!L.actif || L.efface) n++; else if (t < 40) T.push(t); else y++;
  });
  verifie(T.length > 5 && !n && y <= T.length / 5, 'le cycliste qui mène une file se range et la laisse passer, au lieu de disparaître', T.length + ' files passées en ' + rond(Math.max.apply(null, T), 0) + ' s au plus, ' + y + ' restées derrière, ' + n + ' cyclistes disparus');

  /* le joueur s’est arrêté dans une rue juste, un cycliste vient d’en face et se glisse contre sa portière */
  (function () {
    var v = surArc(x, 100), L = G.arcs[x].long, V, t, m = 9, vu = true, q = {}, e; G.pose(G.arcs[x ^ 1], L - 100, q); e = Math.sqrt((q.x - v.x) * (q.x - v.x) + (q.z - v.z) * (q.z - v.z)) - 1.33;
    monde(); pas(v); V = auto('velo', x ^ 1, L - 112, 3);
    for (t = 0; t < 12 && vu && V.S < L - 94; t += dt) { V.e = V.ev = V.eb = -e; pas(v); vu = V.actif && !V.efface; m = Math.min(m, point(corpsJ(c, v), V.x, V.z)); }
    verifie(vu && V.S >= L - 94 && m > 0.36 && m < 0.6, 'le long de la voiture arrêtée du joueur, un cycliste se glisse sans disparaître', 'à ' + rond(m, 2) + ' m de la portière');
  })();
});

/* ce que dit devant() : de combien l’obstacle mord sur la trajectoire. Et une route fermée n’a plus de feux */
partie('devant', function () {
  var c = Trafic.creer({ route: r, graine: 7, densite: 0, pietons: 0, cyclistes: 0 }), G = c._voies, code = -1, A, k, i, V, v, s = {}, l = [];
  for (k = 0; k < G.arcs.length && code < 0; k++) { A = G.arcs[k]; if (!A || !G.suites[k] || A.long < 170 || !A.deux) continue; for (i = 0, code = k; i < A.n; i++) if (A.v[i] < A.lim - 0.5) { code = -1; break; } }
  A = G.arcs[code]; G.pose(A, 40, s); V = c._naitre('compacte', code, 58); V.fondu = 1; V.v = 0;
  [0, 0.8, 1.5].forEach(function (e) { var d; v = voiture(s.x - s.tz * e, s.y, s.z + s.tx * e, Math.atan2(s.tx, -s.tz) / RAD, 0); c.maj(1e-4, v, null); d = c.devant(v, 40); l.push(d ? d.bord : -1); });
  verifie(l[0] > 1.4 && l[1] < l[0] && l[1] > 0.5 && l[2] < l[1], 'devant() dit de combien la voiture mord sur la route du joueur', l.map(function (x) { return rond(x); }).join(', ') + ' m');
  /* arrêté à gauche, en face d’une voiture bien rangée, arrêtée elle aussi : il a la place de revenir dans sa voie. En plein sur elle, ou lancé, non */
  function enFace(e, vit) { var c = Trafic.creer({ route: r, graine: 7, densite: 0, pietons: 0, cyclistes: 0 }), W, v; G.pose(A, 40, s); v = voiture(s.x + s.tz * e, s.y, s.z - s.tx * e, Math.atan2(s.tx, -s.tz) / RAD, vit); c.maj(1e-4, v, null); W = c._naitre('compacte', code ^ 1, A.long - 54); W.fondu = 1; W.v = 0; c.maj(1e-4, v, null); W = c.devant(v, 40); return W ? W.bord : 0; }
  k = [enFace(0.9, 0), enFace(3, 0), enFace(3.8, 0), enFace(3, 8)]; verifie(k[0] === 0 && k[1] === 0 && k[2] > 1 && k[3] > 0.5, 'une voiture d’en face, bien rangée, ne retient pas un joueur arrêté qui n’a qu’à revenir dans sa voie', k.map(function (x) { return rond(x); }).join(', ') + ' m');
  function rouges(ferme) {
    var n = 0;
    G.feux.slice(0, 40).forEach(function (m, q) {
      var a = m.arrivees[0], A = G.arcs[a.code], c2, v, t, s = {}, S; if (!A || A.long < 45 || n > 2) return;
      c2 = Trafic.creer({ route: r, graine: 1 + q, densite: 0, pietons: 0, cyclistes: 0 }); if (ferme) c2.fermer(true);
      for (t = 0; t < 40 && c2.feu(a.noeud, a.code) !== 'rouge'; t += 0.1) c2.maj(0.1, null, null);
      G.pose(A, S = A.long - 30, s); v = voiture(s.x, s.y, s.z, Math.atan2(s.tx, -s.tz) / RAD, 9);
      for (t = 0; t < 5 && S < A.long; t += 1 / 30) { S += 9 / 30; G.pose(A, Math.min(S, A.long), s); v.x = s.x; v.y = s.y; v.z = s.z; v.cap = Math.atan2(s.tx, -s.tz) / RAD; regle(v); c2.maj(1 / 30, v, null); c2.evenements.forEach(function (e) { if (e.t === 'rouge') n++; }); c2.evenements.length = 0; }
    });
    return n;
  }
  k = rouges(false); i = rouges(true); verifie(k > 0 && i === 0, 'route fermée : passer au rouge n’est plus une faute', k + ' sur route ouverte, ' + i + ' fermée');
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
