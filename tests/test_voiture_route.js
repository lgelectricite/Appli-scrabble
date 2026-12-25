/*
 * Corniche — les routes : le lecteur js/sim/voiture-route.js sur le réseau d’essai, puis, si data/corniche/ est là,
 * tous les contrôles bloquants du cahier (docs/JEU-VOITURE.md §2.4) sur les vraies données, tronçon par tronçon.
 *
 *   node tests/test_voiture_route.js [essai]
 */
'use strict';
var fs = require('fs'), path = require('path');
var RACINE = path.join(__dirname, '..');
var O = require('../js/sim/outils.js');
var Route = require('../js/sim/voiture-route.js');
var E = require('./outils/corniche-essai.js');

var ok = 0, rates = [];
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail ? '  (' + detail + ')' : '')); }
}
function rond(v, n) { var p = Math.pow(10, n === undefined ? 2 : n); return Math.round(v * p) / p; }
function ecartAngle(a, b) { var d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
/* temps de calcul de ce processus, en millisecondes : l’horloge du mur compte aussi le travail des voisins */
function calcul() { var u = process.cpuUsage(); return (u.user + u.system) / 1000; }
function norme(s) { return Math.sqrt(s.tx * s.tx + s.ty * s.ty + s.tz * s.tz); }

/* ================================================================== contrôles communs aux deux réseaux */
function continuite(r, titre) {
  var NT = r.stats().troncons, t, i, h, saut = 0, tour = 0, unit = 0, L, a = r.nouveau(), b = r.nouveau(), ou = '';
  for (t = 0; t < NT; t++) {
    L = r.troncon(t); h = L.pas;
    for (i = 1; i < L.nb - 1; i++) {                            // de part et d’autre de chaque point
      r.lire(t, i * h - 1e-5, a); r.lire(t, i * h + 1e-5, b);
      saut = Math.max(saut, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      var c = ecartAngle(a.cap, b.cap) + Math.abs(a.pente - b.pente) * 57;
      if (c > tour) { tour = c; ou = t + ' à ' + rond(i * h, 0) + ' m'; }
      unit = Math.max(unit, Math.abs(norme(a) - 1));
    }
  }
  verifie(saut < 1e-3, titre + ' : aucun saut le long de l’axe', rond(saut * 1000, 3) + ' mm');
  verifie(tour < 0.5, titre + ' : la tangente ne casse nulle part', rond(tour, 3) + '° ' + ou);
  verifie(unit < 1e-6, titre + ' : tangentes unitaires');
  /* d’un tronçon au suivant */
  var S = r.brut.suite, sy = 0, sp = 0, sa = 0, sl = 0, n = 0, d1, d2, e1, e2;
  for (i = 0; i < NT * 2; i++) {
    if (S[i] < i) continue;
    n++;
    e1 = i & 1; e2 = S[i] & 1;
    r.lire(i >> 1, e1 ? 1e9 : 0, a); r.lire(S[i] >> 1, e2 ? 1e9 : 0, b);
    sp = Math.max(sp, Math.hypot(a.x - b.x, a.z - b.z)); sy = Math.max(sy, Math.abs(a.y - b.y));
    var inverse = e1 === e2;
    var ca = ecartAngle(a.cap, inverse ? b.cap + 180 : b.cap) + 57 * Math.abs(a.pente - (inverse ? -b.pente : b.pente));
    if (ca > sa) { sa = ca; ou = (i >> 1) + ' > ' + (S[i] >> 1); }
    d1 = a.devers; d2 = inverse ? -b.devers : b.devers; sy = Math.max(sy, Math.abs(d1 - d2) * 3);
    sl = Math.max(sl, Math.abs(a.lg - (inverse ? b.ld : b.lg)), Math.abs(a.ld - (inverse ? b.lg : b.ld)));
  }
  verifie(sp < 0.02 && sy < 0.02, titre + ' : aucune marche entre deux tronçons qui se suivent', n + ' raccords, ' + rond(sp * 100, 2) + ' cm en plan, ' + rond(sy * 100, 2) + ' cm en hauteur');
  /* 2° : l’angle de deux cordes d’un mètre dans un rond-point de 6 m de rayon ; ailleurs, bien moins */
  verifie(sa < 2, titre + ' : pas de cassure de direction entre eux', rond(sa, 2) + '° ' + ou);
  verifie(sl < 0.35, titre + ' : la largeur se suit', rond(sl, 2) + ' m');
}

/* sol et proche d’accord, normales justes, aucun trou d’un bord à l’autre */
/* admis : { points, haut } de recouvrement au bord d’une ouverture de terre-plein, où deux chaussées à pentes croisées se touchent */
function sols(r, titre, pasU, admis) {
  admis = admis || { points: 0, haut: 0.03 };
  var NT = r.stats().troncons, t, u, d, L, a = r.nouveau(), b = r.nouveau(), s = {}, s2 = {}, k = {}, pire = 0, faux = 0, n = 0, pn = 0, ou = '', perdu = 0, trop = 0, x, z, y;
  for (t = 0; t < NT; t++) {
    L = r.troncon(t); k = {};
    for (u = 0.5; u < L.long - 0.4; u += pasU) {
      r.lire(t, u, a);
      for (d = -0.9; d < 1; d += 0.45) {
        var e = d < 0 ? d * a.lg : d * a.ld, l = Math.hypot(a.tx, a.tz);
        x = a.x - a.tz / l * e; z = a.z + a.tx / l * e; y = a.y + e * a.devers;
        if (Math.abs(e * a.courbure) > 0.8 && e * a.courbure > 0) continue;
        n++;
        r.sol(x, z, y + 0.3, s, k);
        if (s.noeud >= 0 || (s.t !== t && s.type !== 'chaussee' && s.type !== 'marquage' && s.type !== 'paves' && s.type !== 'beton')) { if (s.type !== 'chaussee') faux++; continue; }
        if (Math.abs(s.y - y) > 0.03) trop++;
        if (Math.abs(s.y - y) > pire) { pire = Math.abs(s.y - y); ou = t + ' à ' + rond(u, 0) + ' m'; }
        if (!r.proche(x, z, y, b, null)) { perdu++; continue; }
        /* normale : comparée à la pente mesurée sur 20 cm */
        if (d > -0.5 && d < 0.5 && Math.abs(e) < 2) {
          r.sol(x + 0.1, z, y + 0.3, s2, null); var gx = s2.y; r.sol(x - 0.1, z, y + 0.3, s2, null); gx = (gx - s2.y) / 0.2;
          pn = Math.max(pn, Math.abs(gx + s.nx / s.ny));
        }
      }
    }
  }
  verifie(pire < admis.haut && trop <= admis.points, titre + ' : « sol » rend bien l’axe plus le dévers', n + ' points, ' + trop + ' au-delà de 3 cm, pire ' + rond(pire * 100, 1) + ' cm ' + ou);
  verifie(faux === 0, titre + ' : jamais de trou sur une chaussée', faux + ' points');
  verifie(perdu === 0, titre + ' : « proche » retrouve toujours la route');
  verifie(pn < 0.06, titre + ' : la normale suit la surface', 'écart de pente ' + rond(pn, 3));
}

function vitesse(r, P, titre) {
  var s = {}, k = {}, q = 0, i, t0, a = r.nouveau(), X = [], Z = [], Y = [], n = 4000, N = 1000000;
  for (i = 0; i < n; i++) { q = P.long * i / n; P.lire(q, a); X.push(a.x + Math.sin(i) * 2); Z.push(a.z + Math.cos(i) * 2); Y.push(a.y); }
  for (i = 0; i < 200000; i++) r.sol(X[i % n], Z[i % n], Y[i % n] + 0.3, s, k);
  var avec = 1e9, essai3;
  for (essai3 = 0; essai3 < 3; essai3++) { t0 = calcul(); for (i = 0; i < N; i++) { q = (i >> 2) % n; r.sol(X[q], Z[q], Y[q] + 0.3, s, k); } avec = Math.min(avec, calcul() - t0); }
  t0 = Date.now();
  for (i = 0; i < 100000; i++) { q = i * 7 % n; r.sol(X[q], Z[q], Y[q] + 0.3, s, null); }
  var sans = (Date.now() - t0) / 100;
  var l = []; t0 = Date.now();
  for (i = 0; i < 50000; i++) { q = i * 3 % n; r.contacts(X[q], Z[q], Y[q], 4, l); }
  verifie(avec < 3000, titre + ' : un million d’appels à « sol »', rond(avec, 0) + ' ms de calcul avec mémoire ; sans mémoire ' + rond(sans) + ' µs l’un ; « contacts » ' + rond((Date.now() - t0) / 50) + ' µs');
}

/* ================================================================== 1. le réseau d’essai */
function essai() {
  console.log('Réseau d’essai');
  var r = Route.creer(E.reseau, E.index), c, i, s = {}, a = r.nouveau(), b = r.nouveau(), T = E.T, l, n, P;
  for (c in E.secteurs) r.poser(c, E.secteurs[c].s, E.secteurs[c].b);
  verifie(r.pose('1_2') && !r.pose('5_4'), 'secteurs posés');
  continuite(r, 'essai');
  sols(r, 'essai', 1.7);

  /* pentes et virages annoncés */
  var montee = 0, epingle = 0;
  for (i = 0; i < r.troncon(T.montagne).long; i++) { r.lire(T.montagne, i, a); montee = Math.max(montee, a.pente); epingle = Math.max(epingle, Math.abs(a.courbure)); }
  verifie(montee > 0.145 && montee < 0.165, 'une montée de 15 %', rond(montee * 100, 1) + ' %');
  verifie(1 / epingle > 8.5 && 1 / epingle < 9.8, 'une épingle de 9 m', rond(1 / epingle, 1) + ' m');
  r.lire(T.droite1, 100, a);
  verifie(Math.abs(a.cap - 90) < 0.1 && Math.abs(a.courbure) < 1e-3, 'cap 90 vers l’est, droite sans courbure');
  r.lire(T.montagne, 60, a);
  verifie(a.courbure < -0.01 && a.devers > 0.02, 'courbe à gauche : courbure négative, dévers vers l’intérieur', 'dévers ' + rond(a.devers, 3));

  /* d > 0 à droite */
  r.proche(8400, -6998, 20, a);
  verifie(a.t === T.droite1 && Math.abs(a.d - 2) < 0.01 && Math.abs(a.u - 100) < 0.05, '2 m au sud d’une route vers l’est : d = +2', 'd ' + rond(a.d, 3));

  /* deux niveaux : le pont passe au-dessus de la ligne droite */
  var pont = E.index.lieux.filter(function (o) { return o.id === 'pont'; })[0], xp, haut, dessous;
  r.proche(pont.x, -7000, 45, a); xp = a.x;
  haut = r.sol(xp, -7000, 45, {}, null); dessous = r.sol(xp, -7000, 21, {}, null);
  verifie(haut.pont && haut.t === T.montagne && haut.y > 40, 'sur le pont, on roule sur le pont', rond(haut.y, 1) + ' m');
  verifie(!dessous.pont && dessous.t === T.droite2 && Math.abs(dessous.y - 20) < 0.05, 'dessous, on roule sur la route du dessous', rond(dessous.y, 2) + ' m');
  /* le tunnel : dessous la route, dessus la colline */
  r.proche(9100, -7117, 50, a);
  s = r.sol(a.x, a.z, a.y + 0.3, {}, null); c = r.sol(a.x, a.z, 200, {}, null);
  verifie(s.tunnel && Math.abs(s.y - a.y) < 0.1 && !c.tunnel && c.y > a.y + 5, 'tunnel : la route dessous, la colline dessus', rond(s.y, 1) + ' et ' + rond(c.y, 1) + ' m');

  /* trottoir, bordure, accotement, terrain : pas de trou, pas de marche infranchissable */
  var marche = 0, avant = null, types = {}, d;
  r.lire(T.liaison, 105.5, a); l = Math.hypot(a.tx, a.tz);
  for (d = -9; d < 9; d += 0.02) {
    s = r.sol(a.x - a.tz / l * d, a.z + a.tx / l * d, a.y + 1, {}, null); types[s.type] = 1;
    if (avant !== null) marche = Math.max(marche, Math.abs(s.y - avant));
    avant = s.y;
  }
  verifie(marche < 0.05, 'd’un mur à l’autre d’une rue : aucune marche franche', rond(marche * 100, 1) + ' cm sur 2 cm ; ' + Object.keys(types).join(', '));
  verifie(types.trottoir && types.chaussee && types.marquage, 'chaussée, marquage et trottoir reconnus');

  /* contacts */
  l = [];
  r.lire(T.montagne, 300, a);
  n = r.contacts(a.x, a.z, a.y, 5, l);
  var g = 0, dr = 0, bons = 0;
  for (i = 0; i < n; i++) {
    var mx = (l[i].ax + l[i].bx) / 2 - a.x, mz = (l[i].az + l[i].bz) / 2 - a.z, cote = -mx * a.tz + mz * a.tx;
    if (cote < 0) g++; else dr++;
    if (mx * l[i].nx + mz * l[i].nz < 0) bons++;
  }
  verifie(g > 1 && dr > 1 && bons === n, 'des obstacles des deux côtés, normales tournées vers la route', n + ' segments : ' + l[0].type);
  r.lire(T.impasse, 23, a); n = r.contacts(a.x, a.z, a.y, 4, l);
  for (i = 0, g = 0; i < n; i++) if (l[i].type === 'barriere') g++;
  verifie(g === 1, 'l’impasse est fermée par une barrière');
  r.lire(T.liaison, 60, a); n = r.contacts(a.x + 3, a.z, a.y, 16, l);
  for (i = 0, g = 0; i < n; i++) if (l[i].type === 'batiment') g++;
  verifie(g >= 3, 'les murs des maisons comptent', g + ' murs');
  /* un tour complet d’obstacles : en sortant de la chaussée n’importe où sur la montagne, on en rencontre un avant le vide */
  var libre = 0;
  for (i = 110; i < 620; i += 3) {
    r.lire(T.montagne, i, a); l = Math.hypot(a.tx, a.tz);
    [-1, 1].forEach(function (c2) {
      if ((c2 < 0 ? a.bg : a.bd) < 3) return;
      var w = c2 < 0 ? -a.lg - a.ag : a.ld + a.ad, lst = [], m = r.contacts(a.x - a.tz / l * w, a.z + a.tx / l * w, a.y, 0.4, lst);
      if (!m) libre++;
    });
  }
  verifie(libre === 0, 'le long de la montagne, aucun trou dans les bords');

  /* itinéraires */
  P = r.itineraire('essai');
  var saut = 0, tour = 0, prev = null, ps = null, q;
  for (q = 0; q <= P.long; q += 0.25) {
    P.lire(q, a);
    if (prev !== null) { saut = Math.max(saut, Math.abs(Math.hypot(a.x - ps.x, a.z - ps.z) - 0.25)); tour = Math.max(tour, ecartAngle(a.cap, ps.cap)); }
    prev = q; ps = { x: a.x, z: a.z, cap: a.cap };
  }
  verifie(saut < 0.03 && tour < 4, 'la boucle d’essai se parcourt sans saut', rond(P.long, 0) + ' m, pas irrégulier de ' + rond(saut * 100, 1) + ' cm au pire, ' + rond(tour, 2) + '° par 25 cm');
  var aller = r.itineraire('montagne', 900, 1500), retour = r.itineraire('montagne', 900, 1500, -1);
  aller.lire(aller.long, a); retour.lire(0, b);
  verifie(Math.hypot(a.x - b.x, a.z - b.z) < 0.6 && ecartAngle(a.cap, b.cap + 180) < 1 && Math.abs(a.devers + b.devers) < 0.002, 'le retour part d’où finit l’aller, dans l’autre sens');
  verifie(Math.abs(aller.long - 600) < 0.5 && Math.abs(retour.long - 600) < 1, 'un morceau d’itinéraire a la longueur demandée', rond(aller.long, 1) + ' et ' + rond(retour.long, 1) + ' m');
  P.lire(700, a); l = Math.hypot(a.tx, a.tz);
  s = P.proche(a.x - a.tz / l * 1.5, a.z + a.tx / l * 1.5, a.y, b, {});
  verifie(Math.abs(s.q - 700) < 0.05 && Math.abs(s.d - 1.5) < 0.02, 'P.proche retrouve abscisse et écart', 'q ' + rond(s.q, 2) + ', d ' + rond(s.d, 2));
  /* conseil : ralentit avant l’épingle, jamais plus de 3,5 m/s² demandés */
  var v1 = P.conseil(1218, 0.9, 0.5), v0 = P.conseil(1130, 0.9, 0.5), pireD = 0, vq = P.conseil(0, 0.9, 0.5);
  vq = Math.min(36, vq);
  for (q = 1; q < P.long; q++) { var w2 = Math.min(36, P.conseil(q, 0.9, 0.5)); if (w2 < vq) pireD = Math.max(pireD, (vq * vq - w2 * w2) / 2); vq = w2; }
  verifie(v1 < 8.2 && v0 > 18, 'vitesse conseillée : 29 km/h au plus dans l’épingle, rapide avant', rond(v1 * 3.6, 0) + ' et ' + rond(v0 * 3.6, 0) + ' km/h');
  verifie(pireD < 4.5, 'ralentissement conseillé doux', rond(pireD, 2) + ' m/s² au plus');
  var an = P.annonce(1000);
  verifie(an.genre === 'epingle-g' && an.distance > 150 && an.distance < 230, 'annonce : épingle à gauche', rond(an.distance, 0) + ' m');
  an = P.annonce(1500); an = P.annonce(1500 + an.distance + 3);
  verifie(P.evenements.some(function (e2) { return e2.genre === 'tunnel'; }) && P.evenements.some(function (e2) { return e2.genre === 'giratoire' && e2.sortie === 2; }), 'annonce : tunnel, puis giratoire, 2e sortie');
  verifie(P.annonce(P.long - 1).genre === 'arrivee', 'annonce : arrivée');
  /* voies : on roule à droite */
  var v = r.voie(T.droite1, 1, 0, 100, {}), w3 = r.voie(T.droite1, -1, 0, 100, {}), v3 = r.voie(T.retour, 1, 0, 100, {});
  verifie(v.d > 1.4 && v.d < 1.9 && w3.d < -1.4 && Math.abs(v3.d) < 0.3, 'voies : à droite dans chaque sens, au milieu en sens unique', rond(v.d) + ' ; ' + rond(w3.d) + ' ; ' + rond(v3.d));

  /* sorties et chemins */
  var so = r.sorties(E.N.te, T.droite1 * 2).map(function (o) { return [o.code, Math.round(o.angle), o.classe]; });
  verifie(so.length === 2 && so[0][0] === T.droite2 * 2 && so[1][0] === T.liaison * 2 && so[1][1] > 80 && so[1][1] < 100, 'sorties du T : tout droit, puis à droite', JSON.stringify(so));
  so = r.sorties(E.N.nord, T.liaison * 2).map(function (o) { return o.code; });
  verifie(so.length === 1 && so[0] === T.anneau2 * 2, 'au giratoire, on n’entre que dans le bon sens', JSON.stringify(so));
  P = r.chemin('depart', 'village');
  verifie(P && P.codes.join() === [T.droite1 * 2, T.liaison * 2].join(), 'chemin direct par le T');
  P = r.chemin('village', 'depart');
  verifie(P && P.codes.indexOf(T.retour * 2 + 1) < 0 && P.codes.every(function (c3) { return r.permis(c3); }), 'chemin du retour : sens uniques respectés', P && P.codes.join());
  P = r.chemin({ t: T.montagne, u: 1100, sens: 1 }, { t: T.droite1, u: 10, sens: 1 });
  verifie(P && P.codes.join() === [T.montagne * 2, T.anneau1 * 2, T.anneau2 * 2, T.retour * 2, T.droite1 * 2].join(), 'par le giratoire et le sens unique', P && P.codes.join());
  P = r.chemin({ t: T.montagne, u: 1100, sens: 1 }, 'village', { eviter: [T.liaison] });
  verifie(P !== null, 'le but peut être sur une route évitée');
  P = r.chemin('te', { t: T.impasse, u: 10 });
  verifie(P && P.codes[P.codes.length - 1] === T.impasse * 2, 'on peut viser une impasse de classe C');
  l = [];
  verifie(r.secteurs(8300, -7000, 300, l) === 2 && l.indexOf('0_2') >= 0 && l.indexOf('1_2') >= 0 && r.secteurs(8900, -7000, 100, l) === 1, 'secteurs à garder en mémoire');
  r.retirer('1_2'); r.repli = function () { return 7; };
  s = r.sol(9000, -6850, 50, {}, null);
  verifie(s.y === 7 && s.t < 0, 'secteur retiré : on retombe sur le relief du socle');
  s = r.sol(9000, -7000, 21, {}, null);
  verifie(Math.abs(s.y - 20) < 0.05, 'et la route reste là');
  for (c in E.secteurs) r.poser(c, E.secteurs[c].s, E.secteurs[c].b);
  vitesse(r, r.itineraire('essai'), 'essai');
}

/* ================================================================== 2. les vraies routes, de Nice à Monaco */
function vraies() {
  console.log('\nVraies routes');
  var D = path.join(RACINE, 'data/corniche'), ix = JSON.parse(fs.readFileSync(path.join(D, 'corniche.json'), 'utf8')), c, i, j, t, u, L;
  function lire(n) { var b = fs.readFileSync(path.join(D, n)); return O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
  var res = lire('reseau.bin'), t0, creer = 1e9, r, S = {}, B = {}, a, b;
  for (i = 0; i < 3; i++) { t0 = calcul(); r = Route.creer(lire('reseau.bin'), ix); creer = Math.min(creer, calcul() - t0); }
  a = r.nouveau(); b = r.nouveau();
  for (c in ix.secteurs) { S[c] = lire('s/' + c + '.bin'); B[c] = lire('b/' + c + '.bin'); }
  t0 = Date.now(); i = 0;
  for (c in S) { r.poser(c, S[c], B[c]); i++; }
  var st = r.stats();
  verifie(creer < 4000, 'réseau prêt', rond(creer, 0) + ' ms de calcul, ' + st.points + ' points, ' + st.troncons + ' tronçons ; un secteur se pose en ' + rond((Date.now() - t0) / i, 0) + ' ms ; ' + rond(st.octets / 1e6, 1) + ' Mo');

  /* fichiers et poids */
  var total = fs.statSync(path.join(D, 'corniche.json')).size, faux = [], n = 0;
  for (c in ix.fichiers) { var p = path.join(D, c); if (!fs.existsSync(p) || fs.statSync(p).size !== ix.fichiers[c]) faux.push(c); total += ix.fichiers[c]; n++; }
  verifie(faux.length === 0, 'tous les fichiers annoncés sont là, à la bonne taille', n + ' fichiers' + (faux.length ? ' ; ' + faux.slice(0, 4) : ''));
  verifie(total <= 25e6, 'poids total sous 25 Mo', rond(total / 1e6) + ' Mo');

  continuite(r, 'réel');
  sols(r, 'réel', 9, { points: 6, haut: 0.08 });
  /* les routes à épingles repassent près d’elles-mêmes, plus haut ou plus bas : on les relit serrées, sans mémoire */
  var ne = 0, trous = 0, epi = 0, ae = r.nouveau(), se = {}, te, ue, de, Le, le, ke, ce;
  for (te = 0; te < r.stats().troncons; te++) {
    Le = r.troncon(te); ce = 0;
    for (ke = Le.debut; ke < Le.debut + Le.nb; ke++) ce = Math.max(ce, Math.abs(r.brut.courbure[ke]));
    if (ce < 1 / 25 || Le.long < 40) continue;
    epi++;
    for (ue = 0.3; ue < Le.long - 0.3; ue += 0.7) {
      r.lire(te, ue, ae); le = Math.hypot(ae.tx, ae.tz);
      for (de = -0.96; de < 1; de += 0.48) {
        var ec = de < 0 ? de * ae.lg : de * ae.ld, ye = ae.y + ec * ae.devers;
        if (ec * ae.courbure > 0.9) continue;
        ne++; r.sol(ae.x - ae.tz / le * ec, ae.z + ae.tx / le * ec, ye + 0.3, se, null);
        if (Math.abs(se.y - ye) > 0.5) trous++;
      }
    }
  }
  verifie(trous === 0, 'épingles : aucun trou, même sans mémoire', ne + ' points sur ' + epi + ' tronçons, ' + trous + ' trous');

  /* contrôles bloquants du §2.4 */
  var NT = st.troncons, pente = 0, rayon = 1e9, petit = 1e9, vert = 1e9, vertC = 1e9, large = 1e9, ouvert = 0, vide = 0, longVide = 0, longTot = 0, ou = {}, giro = {};
  for (t = 0; t < NT; t++) if (res.ng[res.na[t]] === 2 || res.ng[res.nz[t]] === 2) giro[t] = 1;
  var B0 = r.brut, k;
  for (t = 0; t < NT; t++) {
    L = r.troncon(t); var h = B0.pas[t], d0 = B0.debut[t], AB = res.cl[t] < 2;
    longTot += L.long;
    for (i = 0; i < L.nb; i++) {
      k = d0 + i;
      if (Math.abs(B0.pente[k]) > pente) { pente = Math.abs(B0.pente[k]); ou.pente = t; }
      var R1 = 1 / Math.max(1e-6, Math.abs(B0.courbure[k]));
      if (R1 < petit) { petit = R1; ou.petit = t; }
      if (R1 < rayon && !giro[t] && AB) { rayon = R1; ou.rayon = t + ' en ' + rond(B0.x[k], 0) + ',' + rond(B0.z[k], 0); }
      if (i && i < L.nb - 1) {
        var y2 = Math.abs(B0.y[k + 1] + B0.y[k - 1] - 2 * B0.y[k]) / h / h, Rv = 1 / Math.max(1e-6, y2 - 0.02 / h / h);
        if (AB && Rv < vert) { vert = Rv; ou.vert = t; } if (!AB && Rv < vertC) { vertC = Rv; ou.vertC = t; }
      }
      large = Math.min(large, (res.lg[k] + res.ld[k]) * 0.05);
      if (res.dr[k] & 1 && i < L.nb - 1) for (j = 0; j < 2; j++) { var bo = (j ? res.bd : res.bg)[k]; if (bo < 3 && bo !== 0) ouvert++; }
      if (AB && i < L.nb - 1 && !(res.dr[k] & 1)) for (j = 0; j < 2; j++) if ((j ? res.bd : res.bg)[k] < 3 && ((j ? res.hd : res.hg)[k] - 128) * 0.25 < -3) { vide++; longVide += h; }
    }
  }
  verifie(pente <= 0.2, 'pente de 20 % au plus', rond(pente * 100, 1) + ' %, tronçon ' + ou.pente);
  verifie(rayon >= 6.9 && petit >= 5.9, 'rayon de l’axe : 7 m au moins, 6 m dans les petits giratoires et les amorces', rond(rayon, 1) + ' m (' + ou.rayon + ') et ' + rond(petit, 1) + ' m');
  verifie(vert >= 118, 'rayon vertical : 120 m au moins sur les routes', rond(vert, 0) + ' m, tronçon ' + ou.vert + ' ; amorces de rues fermées : ' + rond(vertC, 0) + ' m');
  verifie(large >= 2.99, 'bitume : 3 m de large au moins', rond(large) + ' m');
  verifie(ouvert === 0, 'aucun tunnel ouvert sur le vide');
  verifie(longVide < longTot * 0.004, 'un bord ouvert ne donne presque jamais sur un vide de 3 m', rond(longVide, 0) + ' m de bord sur ' + rond(longTot * 2 / 1000, 0) + ' km');

  /* itinéraires, dans les deux sens */
  ix.itineraires.forEach(function (o) {
    [1, -1].forEach(function (sens) {
      var P = r.itineraire(o.id, undefined, undefined, sens), q, saut = 0, dy = 0, tour = 0, ps = null, inter = 0, w, bas = 1e9;
      if (!P) { verifie(false, o.nom + (sens < 0 ? ', retour' : '')); return; }
      P.codes.forEach(function (c2) { if (!r.permis(c2)) inter++; });
      for (q = 0; q <= P.long; q += 0.5) {
        P.lire(q, a);
        if (ps) { saut = Math.max(saut, Math.abs(Math.hypot(a.x - ps.x, a.z - ps.z) - Math.min(0.5, 0.5))); dy = Math.max(dy, Math.abs(a.y - ps.y)); }
        if (a.noeud < 0) bas = Math.min(bas, a.lg + a.ld);
        ps = { x: a.x, y: a.y, z: a.z };
      }
      verifie(saut < 0.12 && dy < 0.125 && !inter, o.nom + (sens < 0 ? ', retour' : '') + ' : continu, sens uniques respectés', rond(P.long / 1000, 1) + ' km, ' + P.evenements.length + ' annonces, marche ' + rond(dy * 100, 0) + ' cm par 50 cm');
    });
  });

  /* le sol fin sous la route, les bords de tuiles */
  var dessus = 0, creux = 0, m = 0, exemples = [], bouche = {};
  /* à la bouche d’un tunnel, la dernière maille de relief monte forcément au-dessus de la route : elle appartient au tympan (§2.4) */
  for (k = 0; k < st.points; k++) if (res.dr[k] & 1) for (i = -1; i < 2; i++) for (j = -1; j < 2; j++) bouche[(Math.round(B0.x[k] / 4) + i) + '_' + (Math.round(B0.z[k] / 4) + j)] = 1;
  for (t = 0; t < NT; t++) {
    L = r.troncon(t);
    for (u = 1; u < L.long; u += 3) {
      r.lire(t, u, a);
      if (a.dr & 3 || bouche[Math.round(a.x / 4) + '_' + Math.round(a.z / 4)]) continue;
      var l = Math.hypot(a.tx, a.tz);
      [-a.lg - Math.min(a.ag, 1.5), -a.lg * 0.6, 0, a.ld * 0.6, a.ld + Math.min(a.ad, 1.5)].forEach(function (d) {
        var y = r.terrain(a.x - a.tz / l * d, a.z + a.tx / l * d); m++;
        if (!(y === y)) return;
        if (y > a.y + d * a.devers + 0.02) { dessus++; if (exemples.length < 5) exemples.push(t + '@' + rond(u, 0) + ' d' + rond(d, 1) + ' +' + rond(y - a.y - d * a.devers)); }
        if (y < a.y + d * a.devers - 3) creux++;
      });
    }
  }
  verifie(dessus < m * 0.0005, 'le relief ne perce pas la chaussée', dessus + ' points sur ' + m + ' ' + exemples.join(' ; '));
  verifie(creux < m * 0.002, 'le relief suit la chaussée par-dessous', creux + ' points à plus de 3 m');
  var tu = {}, couture = 0, nc = 0;
  for (c in ix.secteurs) ix.secteurs[c].forEach(function (cle, q) { tu[cle] = [S[c].h, q * 257 * 257]; });
  for (c in tu) {
    var ij = c.split('_').map(Number), e = tu[(ij[0] + 1) + '_' + ij[1]], f = tu[ij[0] + '_' + (ij[1] + 1)];
    for (i = 0; i < 257; i++) {
      if (e) { nc++; if (tu[c][0][tu[c][1] + i * 257 + 256] !== e[0][e[1] + i * 257]) couture++; }
      if (f) { nc++; if (tu[c][0][tu[c][1] + 256 * 257 + i] !== f[0][f[1] + i]) couture++; }
    }
  }
  verifie(couture === 0, 'deux tuiles voisines ont le même bord', nc + ' points communs, ' + couture + ' différents');

  /* rien de planté sur la route */
  var arbre = 0, na = 0, mur = 0, nm = 0, objet = 0, no = 0, s = {};
  function bitume(x, z, marge) { var y = r.proche(x, z, null, b, null); return y && !(b.dr & 1) && b.dist < 40 && b.d > -b.lg + marge && b.d < b.ld - marge && Math.abs(b.dist - Math.abs(b.d)) < 0.4; }
  for (c in B) {
    var g = c.split('_'), ox = ix.zone.x0 + g[0] * 2048, oz = ix.zone.z0 + g[1] * 2048, K = B[c];
    for (i = 0; i < K.ax.length; i++) { na++; if (bitume(ox + K.ax[i] / 32, oz + K.az[i] / 32, 0)) arbre++; }
    for (i = 0; i < K.ox.length; i++) if (K.ot[i] !== 16 && K.ot[i] < 18 && K.ot[i] !== 9 && K.ot[i] !== 8 && K.ot[i] !== 6 && K.ot[i] !== 7) { no++; if (bitume(ox + K.ox[i] / 32, oz + K.oz[i] / 32, 0)) objet++; }
    for (i = 0, j = 0; i < K.ns.length; i++) {
      var x = ox + K.bx[i] / 32, z = oz + K.bz[i] / 32;
      for (k = 0; k < K.ns[i]; k++) { nm++; if (bitume(x, z, 0.1)) mur++; if (k < K.ns[i] - 1) { x += K.dx[j] / 32; z += K.dz[j] / 32; j++; } }
    }
  }
  verifie(arbre === 0, 'aucun arbre sur la chaussée', arbre + ' sur ' + na);
  verifie(objet === 0, 'aucun objet sur la chaussée', objet + ' sur ' + no);
  verifie(mur <= nm * 0.0005, 'aucun mur de maison sur la chaussée', mur + ' coins sur ' + nm);

  /* lieux */
  var ids = {}, mal = [], belv = 0;
  ix.lieux.forEach(function (o) {
    ids[o.id] = o; if (o.genre === 'belvedere') belv++;
    r.lire(o.t, o.u, a);
    r.sol(o.x, o.z, o.y + 0.3, s, null);
    if (o.genre !== 'quai' && (Math.hypot(a.x - o.x, a.z - o.z) > 12 || Math.abs(s.y - o.y) > 0.08 || s.t < 0)) mal.push(o.id);
    if (/'/.test(o.nom)) mal.push(o.id + ' (apostrophe)');
  });
  var manque = 'port-nice riquier observatoire quatre-chemins col-eze eze-village eze-gare turbie col-villefranche villefranche-darse marinieres beaulieu-gare beaulieu-fourmis saint-jean-port phare-ferrat capdail-gare mala fontvieille port-hercule place-casino jardin-exotique quai-nice'.split(' ').filter(function (q) { return !ids[q]; });
  verifie(!manque.length && !mal.length, 'lieux des missions, posés sur la route', ix.lieux.length + ' lieux ' + manque.concat(mal).join(', '));
  verifie(belv >= 12, 'au moins 12 belvédères', belv + '');
  verifie(!ix.rues.concat(ix.tunnels.map(function (o) { return o.nom; })).some(function (o) { return /'/.test(o); }), 'noms de rues : apostrophes typographiques', ix.rues.length + ' noms');
  /* on peut aller de partout à partout */
  var perdu = [], P0, k0;
  ix.lieux.forEach(function (o) { if (o.genre === 'quai' || o.id === 'port-nice') return; P0 = r.chemin('port-nice', o.id); if (!P0) perdu.push('vers ' + o.id); P0 = r.chemin(o.id, 'port-nice'); if (!P0) perdu.push('depuis ' + o.id); });
  verifie(!perdu.length, 'du port de Nice à chaque lieu, et retour', perdu.join(', '));
  /* entre le bitume d’un carrefour et le mur de son coin, le sol reste plat : sinon une roue grimpe au talus et la voiture se retourne */
  var arete = 0, haut = 0, o5, pire5 = 0;
  function pied(o5, a5, b5) {
    var ya = (o5.sommets[a5 * 3 + 1] + o5.sommets[b5 * 3 + 1]) / 2, dx = o5.sommets[b5 * 3] - o5.sommets[a5 * 3], dz = o5.sommets[b5 * 3 + 2] - o5.sommets[a5 * 3 + 2], l5 = Math.hypot(dx, dz) || 1, e5, s5;
    arete++;
    for (e5 = 0.3; e5 < 0.9; e5 += 0.27) {
      s5 = r.sol((o5.sommets[a5 * 3] + o5.sommets[b5 * 3]) / 2 + dz / l5 * e5, (o5.sommets[a5 * 3 + 2] + o5.sommets[b5 * 3 + 2]) / 2 - dx / l5 * e5, ya + 0.6, {}, null);
      pire5 = Math.max(pire5, Math.abs(s5.y - ya)); if (Math.abs(s5.y - ya) > 0.35) haut++;
    }
  }
  for (k0 = 0; k0 < res.ng.length; k0++) { o5 = r.carrefour(k0); o5.contours.forEach(function (c5) { c5.forEach(function (v5, i5) { if (o5.bords[v5] > 2) pied(o5, v5, c5[(i5 + 1) % c5.length]); }); }); }
  verifie(arete > 2000 && haut < 15 && pire5 < 0.8, 'au pied des murs de carrefour, le sol est au niveau de la chaussée', arete + ' arêtes, ' + haut + ' écarts, pire ' + pire5.toFixed(2) + ' m');
  /* contre la paroi d’un tunnel, une roue reste au niveau de la chaussée : ni remontée à la surface, ni tombée dans le vide d’à côté */
  var paroi = 0, faux6 = 0, a6 = {}, s6 = {}, t6, u6, c6, w6;
  for (t6 = 0; t6 < res.nb.length; t6++) for (u6 = 1; u6 < r.troncon(t6).long; u6 += 7) {
    r.lire(t6, u6, a6); if (!(a6.dr & 1)) continue;
    for (c6 = -1; c6 < 2; c6 += 2) { w6 = c6 > 0 ? a6.ld + a6.ad + 0.4 : -(a6.lg + a6.ag + 0.4); paroi++; r.sol(a6.x - a6.tz * w6, a6.z + a6.tx * w6, a6.y + 0.5, s6, null); if (Math.abs(s6.y - a6.y) > 0.8) faux6++; }
  }
  verifie(paroi > 1000 && faux6 < 6, 'contre la paroi d’un tunnel, le sol reste celui du tunnel', paroi + ' points, ' + faux6 + ' écarts');
  /* une boucle par des lieux de passage : jamais de demi-tour sur place, et l’on revient au départ */
  P0 = r.chemin('quatre-chemins', 'quatre-chemins', { par: ['eze-village', 'col-villefranche', 'beaulieu-gare'] });
  var demi = 0, m0 = {}, s0 = r.nouveau(), q0, saute = 0;
  if (P0) for (k0 = 1; k0 < P0.codes.length; k0++) if (P0.codes[k0] === (P0.codes[k0 - 1] ^ 1)) demi++;
  verifie(P0 && !demi && P0.long > 18000 && P0.long < 32000, 'boucle Quatre Chemins, Èze, Villefranche, Beaulieu : sans demi-tour', P0 ? (P0.long / 1000).toFixed(1) + ' km, ' + demi + ' demi-tour' : 'aucune');
  verifie(P0 && Math.abs(r.parcours(P0.codes).long - P0.long) < 2 * 2200 && r.parcours([P0.codes[0]]).long > 5, 'un parcours sans abscisses va d’un bout à l’autre');
  /* le cap Ferrat repasse au même endroit au retour : la mémoire, ou « vers » après une remise sur la route, garde le bon passage */
  P0 = r.itineraire('ferrat');
  for (q0 = 5; q0 < P0.long; q0 += 45) { P0.lire(q0, s0); if (Math.abs(P0.proche(s0.x, s0.z, s0.y, s0, { vers: q0 + 12 }).q - q0) > 3) saute++; }
  for (q0 = 5; q0 < P0.long; q0 += 3) { P0.lire(q0, s0); if (Math.abs(P0.proche(s0.x, s0.z, s0.y, s0, m0).q - q0) > 3) saute++; }
  verifie(!saute, 'une route parcourue deux fois : on reste sur le bon passage', saute + ' erreurs');
  /* le conseil laisse à la main le temps de passer d’un côté à l’autre, et de la place dans une rue juste */
  var S7 = [], J7 = [], L7 = [];
  function moyen(l) { return l.reduce(function (n7, x7) { return n7 + x7; }, 0) / Math.max(1, l.length); }
  for (t6 = 0; t6 < res.nb.length; t6++) for (c6 = 0; c6 < 2; c6++) {
    if (r.troncon(t6).long < 30 || res.ng[r.fin(t6 * 2 + c6)] === 2) continue;
    r.sorties(r.fin(t6 * 2 + c6), t6 * 2 + c6).forEach(function (o7) {
      var P7 = r.parcours([t6 * 2 + c6, o7.code]), m7 = P7.bornes[1], K7 = [], q7, i7, j7, k7, x7, autre; if (P7.long - m7 < 24) return;
      for (q7 = m7 - 22; q7 < m7 + 22; q7++) K7.push(P7.voie(q7, 0).courbure);
      for (i7 = 1; i7 < K7.length - 1; i7++) {
        k7 = Math.abs(K7[i7]); if (k7 < 0.07 || k7 < Math.abs(K7[i7 - 1]) || k7 < Math.abs(K7[i7 + 1])) continue;                       // le plus serré du virage
        for (j7 = i7 - 1, autre = 0; j7 >= 0 && i7 - j7 < 11; j7--) if (K7[j7] * K7[i7] < 0) autre = Math.max(autre, Math.abs(K7[j7]));
        q7 = m7 - 22 + i7; P7.lire(q7, s0); x7 = P7.conseil(q7, 0.9, 0.3) / Math.sqrt(9.81 * 0.27 / k7);                                // 1 : ce que permettrait ce virage, seul et au large
        if (autre > 0.12 && k7 > 0.12) S7.push(x7); else if (s0.lg + s0.ld < 3.6) J7.push(x7); else if (s0.lg + s0.ld > 4.8 && autre < 0.03) L7.push(x7);
      }
    });
  }
  verifie(L7.length > 200 && moyen(L7) > 0.9, 'un virage seul, au large : le conseil est celui de sa courbure', L7.length + ' virages, ' + rond(moyen(L7) * 100, 0) + ' %');
  verifie(S7.length > 10 && moyen(S7) < 0.75, 'à gauche puis aussitôt à droite : il ralentit davantage', S7.length + ' endroits, ' + rond(moyen(S7) * 100, 0) + ' %');
  verifie(J7.length > 50 && moyen(J7) < 0.8, 'un virage dans une rue juste aussi', J7.length + ' endroits, ' + rond(moyen(J7) * 100, 0) + ' %');
  /* deux rues larges qui se suivent presque tout droit, où l’on se croise : la voie ne coupe pas par celle d’en face */
  var P9 = r.parcours([278, 250]), m9 = 9, q9; for (q9 = P9.bornes[1] - 14; q9 < P9.bornes[1] + 14; q9 += 0.5) m9 = Math.min(m9, P9.voie(q9, 0).d);
  verifie(m9 > 0.4, 'à un raccord presque droit, la voie ne mord pas sur celle d’en face', rond(m9, 2) + ' m du milieu au plus près');
  vitesse(r, r.itineraire('basse'), 'réel');
  voies(r, ix);
  roule(r, ix);
}

/* ------------------------------------------------------------------ la voie que l’on suit, d’un bout à l’autre de chaque itinéraire */
function voies(r, ix) {
  var a = r.nouveau(), s = r.nouveau(), L = [], sauts = 0, biais = 0, hors = 0, obst = 0, marche = 0, serre = 0, n = 0, ou = [], lim = {}, km = 0, q0;
  /* au dehors d’une épingle on avance plus vite que l’axe ; un vrai saut, lui, reste entier quand on le regarde de près */
  function casse(P, q) {
    var e, w, l, x, z, x9, z9, m = 0;
    for (e = q - 0.5; e <= q + 1e-9; e += 0.02) { P.lire(e, a); w = P.voie(e, 0).d; l = Math.hypot(a.tx, a.tz); x = a.x - a.tz / l * w; z = a.z + a.tx / l * w; if (e > q - 0.5) m = Math.max(m, Math.hypot(x - x9, z - z9)); x9 = x; z9 = z; }
    P.lire(q, a);
    return m > 0.08;
  }
  ix.itineraires.forEach(function (o) {
    [1, -1].forEach(function (sens) {
      var P = r.itineraire(o.id, undefined, undefined, sens), q, w, d, l, x, z, px, pz, py = null, no = o.id + (sens < 0 ? ' retour ' : ' '), v, m = 0;
      lim[no.trim()] = {};
      for (q = 1; q < P.long - 1; q += 0.5) {
        P.lire(q, a); w = P.voie(q, 0); d = w.d; l = Math.hypot(a.tx, a.tz); n++;
        x = a.x - a.tz / l * d; z = a.z + a.tx / l * d;
        v = Math.round(P.limite(q) * 3.6); lim[no.trim()][v] = (lim[no.trim()][v] || 0) + 0.5; m += 0.5;
        r.sol(x, z, a.y + d * a.devers + 0.5, s, null);
        if (s.type !== 'chaussee' && s.type !== 'paves' && s.type !== 'marquage' && s.type !== 'beton' && s.type !== 'plaque') { hors++; if (ou.length < 6) ou.push(no + Math.round(q) + ' ' + s.type); }
        if (py !== null) {
          if (Math.hypot(x - px, z - pz) > 0.6 && casse(P, q)) { sauts++; if (ou.length < 6) ou.push(no + Math.round(q) + ' saut ' + rond(Math.hypot(x - px, z - pz))); }
          if (Math.abs(s.y - py) > 0.16) { marche++; if (ou.length < 6) ou.push(no + Math.round(q) + ' marche ' + rond(s.y - py)); }
        }
        if (Math.abs(w.biais || 0) > biais) biais = Math.abs(w.biais);
        if (Math.abs(w.courbure) > 1 / 4) serre++;
        if (r.contacts(x, z, s.y + 0.5, 0.8, L)) { obst++; if (ou.length < 6) ou.push(no + Math.round(q) + ' ' + L[0].type); }
        px = x; pz = z; py = s.y;
      }
      km += P.long / 1000;
    });
  });
  var bcl = ix.itineraires.filter(function (o) { return [1, -1].some(function (se) { var P = r.itineraire(o.id, undefined, undefined, se), w = P.voie(2, 0).d, l; P.lire(2, a); l = Math.hypot(a.tx, a.tz); return P.proche(a.x - a.tz / l * w, a.z + a.tx / l * w, a.y, s, {}).q > 20; }); });
  verifie(!bcl.length, 'au départ de chaque itinéraire, boucles comprises, on est bien au départ', bcl.map(function (o) { return o.id; }).join(', '));
  verifie(sauts === 0, 'la voie suivie ne saute jamais, carrefours compris', n + ' points sur ' + rond(km, 0) + ' km');
  verifie(hors <= 40, 'elle reste sur le bitume', hors + ' points dehors');
  verifie(obst <= 6, 'aucun mur, poteau, îlot à moins de 80 cm de son milieu', obst + ' points ' + ou.join(' ; '));
  verifie(marche <= 8, 'aucune marche de plus de 16 cm en 50 cm', marche + '');
  verifie(serre < n * 0.002, 'presque nulle part plus serrée que 4 m de rayon', serre + ' points');
  /* un bout de rue à 30 au départ ne doit pas ralentir toute la corniche */
  function part(id, v) { var t = 0, c; for (c in lim[id]) t += lim[id][c]; return (lim[id][v] || 0) / t; }
  verifie(part('grande', 30) < 0.05 && part('moyenne', 30) < 0.05 && part('basse', 30) < 0.15 && part('grande', 70) > 0.5, 'limites : 50 et 70 sur les corniches, 30 seulement dans les rues qui le sont', 'grande ' + JSON.stringify(lim.grande));
  /* les panneaux cèdent, et disparaissent des obstacles quand le jeu les a couchés */
  var P = r.itineraire('grande'), pan = null, i, nb;
  for (q0 = 0; q0 < P.long && !pan; q0 += 5) { P.lire(q0, a); nb = r.contacts(a.x, a.z, a.y + 0.5, 9, L); for (i = 0; i < nb; i++) if (L[i].leger) pan = { id: L[i].objet, x: L[i].ax, z: L[i].az, y: a.y + 0.5, kg: L[i].leger, sorte: L[i].sorte }; }
  function la() { var m = r.contacts(pan.x, pan.z, pan.y, 1, L), j, c = 0; for (j = 0; j < m; j++) if (L[j].objet === pan.id) c++; return c; }
  var c0 = la(), c1, c2; r.renverser(pan.id); c1 = la(); r.relever(); c2 = la();
  verifie(/^\d+_\d+:\d+$/.test(pan.id) && c0 === 4 && c1 === 0 && c2 === 4 && !r.renverse(pan.id), 'un objet léger couché n’est plus un obstacle, relevé il le redevient', JSON.stringify(pan));
  /* les raccourcis de calcul ne perdent rien : chaque triangle de carrefour se retrouve sous la roue, et un mur proche se trouve quel que soit le rayon demandé */
  var g, t2, S3, T3, cx, cz, cy, k2, perdus = 0, vus = 0, manque = 0, comptes = 0, px2, pz2, L2 = [], dg = 1, hz = function () { dg = (dg * 1103515245 + 12345) & 0x7fffffff; return dg / 0x7fffffff; };
  for (g = 0; g < r.reseau.np.length; g++) {
    if (!r.reseau.np[g]) continue; t2 = r.carrefour(g); S3 = t2.sommets; T3 = t2.triangles;
    for (i = 0; i < T3.length; i += 3) {
      cx = (S3[T3[i] * 3] + S3[T3[i + 1] * 3] + S3[T3[i + 2] * 3]) / 3; cy = (S3[T3[i] * 3 + 1] + S3[T3[i + 1] * 3 + 1] + S3[T3[i + 2] * 3 + 1]) / 3; cz = (S3[T3[i] * 3 + 2] + S3[T3[i + 1] * 3 + 2] + S3[T3[i + 2] * 3 + 2]) / 3;
      for (k2 = 0; k2 < 3; k2++) { vus++; r.sol(cx + (S3[T3[i + k2] * 3] - cx) * 0.97, cz + (S3[T3[i + k2] * 3 + 2] - cz) * 0.97, cy + (S3[T3[i + k2] * 3 + 1] - cy) * 0.97 + 0.4, s, null); if (!/^(chaussee|marquage|paves|beton|plaque)$/.test(s.type)) perdus++; }
    }
  }
  verifie(vus > 20000 && perdus < vus * 0.001, 'carrefours : le bitume se retrouve sous la roue jusque dans les coins de chaque triangle', perdus + ' sur ' + vus);
  function ecart(o, x, z) { var ax = o.bx - o.ax, az = o.bz - o.az, l = ax * ax + az * az, f = l ? Math.max(0, Math.min(1, ((x - o.ax) * ax + (z - o.az) * az) / l)) : 0; return Math.hypot(o.ax + ax * f - x, o.az + az * f - z); }
  for (g = 0; g < 30000; g++) {
    k2 = Math.floor(hz() * r.brut.x.length); px2 = r.brut.x[k2] + (hz() - 0.5) * 20; pz2 = r.brut.z[k2] + (hz() - 0.5) * 20; cy = r.brut.y[k2] + 0.5; nb = r.contacts(px2, pz2, cy, 1.5, L); i = r.contacts(px2, pz2, cy, 14, L2); c1 = 0;
    for (k2 = 0; k2 < i; k2++) if (ecart(L2[k2], px2, pz2) < 1.5) c1++;
    comptes += c1; if (c1 !== nb) manque++;
  }
  verifie(comptes > 5000 && !manque, 'murs et objets : le même compte à moins de 1,5 m, que l’on cherche à 1,5 ou à 14 m, maisons à cheval sur deux secteurs comprises', manque + ' points en désaccord, ' + comptes + ' murs');
  verifie(r.evases > 1000, 'glissières et murets : leurs bouts s’écartent de la chaussée', r.evases + ' bouts, ' + r.raccords + ' murs raccordés, ' + r.pointes + ' pointes émoussées');
  tourner(r);
}

/*
 * En tournant là où deux rues se mordent, ce que sentent les roues : tous les mouvements permis de ces carrefours, la voie du jeu, quatre traces, un point tous
 * les 20 cm. Une marche, c’est une hauteur qui change de 5 cm de plus que ne le disent les pentes.
 */
function tourner(r) {
  var s = r.nouveau(), S = r.nouveau(), route = /chaussee|marquage/, haute = 0, ou = '', marches = 0, mouvements = 0, durs = {}, b;
  [249, 431, 216, 98, 978, 92, 642, 107, 500, 22, 637, 90].forEach(function (n) { durs[n] = true; });
  function pire(P, m) {
    var avant = [], k = [], w = 0, q, d, l;
    function trace(e, i) {
      var x = S.x - S.tz / l * (d + e), z = S.z + S.tx / l * (d + e), a = avant[i]; k[i] = k[i] || { t: -1, i: 0 }; r.sol(x, z, S.y + 1, s, k[i]);
      if (a && route.test(a.type) && route.test(s.type)) w = Math.max(w, Math.abs(s.y - a.y + (s.nx / s.ny + a.gx) / 2 * (x - a.x) + (s.nz / s.ny + a.gz) / 2 * (z - a.z)));
      avant[i] = { x: x, z: z, y: s.y, gx: s.nx / s.ny, gz: s.nz / s.ny, type: s.type };
    }
    for (q = Math.max(0.2, m - 14); q < Math.min(P.long - 0.2, m + 14); q += 0.2) { d = P.voie(q, 0).d; P.lire(q, S); l = Math.hypot(S.tx, S.tz) || 1; [-1.5, -0.8, 0.8, 1.5].forEach(trace); }
    return w;
  }
  for (b = 0; b < r.brut.suite.length; b++) if (durs[r.fin(b)]) r.sorties(r.fin(b), b).forEach(function (o) {
    var P = r.parcours([b, o.code]), h = pire(P, P.bornes[1]); mouvements++;
    if (h > 0.05) marches++; if (h > haute) { haute = h; ou = 'n' + r.fin(b) + ', de t' + (b >> 1) + ' à t' + (o.code >> 1); }
  });
  verifie(mouvements > 80 && haute < 0.15 && marches < mouvements * 0.1, 'carrefours où deux rues se mordent : les roues tournent sans sauter de marche', marches + ' marches de plus de 5 cm en ' + mouvements + ' mouvements, la plus haute ' + rond(haute * 100, 0) + ' cm (' + ou + ')');
}

/* ------------------------------------------------------------------ une vraie voiture, un conducteur maladroit : il arrive, sans rester coincé */
function roule(r, ix) {
  var C = require('../js/sim/voiture-conduite.js'), PV = require('./outils/pilote-voiture.js'), I = require('../js/sim/inclinaison.js');
  [['moyenne', 1, 'pitchoun', 0, 4000], ['m46', 1, 'bastidon', 0, 1700], ['ferrat', -1, 'farandole', 0, 3500], ['monaco', 1, 'nacre', 0, 3500], ['basse', -1, 'girelle', 0, 3000]].forEach(function (c) {
    var P = r.itineraire(c[0], undefined, undefined, c[1]), fin = Math.min(P.long - 5, c[4]), passe = false, b, vmax = 0;
    b = PV.rouler({ conduite: C, id: c[2], route: { parcours: P, milieu: { sol: r.sol, contacts: r.contacts, mouille: 0, t: 0 }, long: P.long }, pilote: 'debutant', graine: 7,
      reglages: { niveau: 'assiste', autoGaz: true }, inclinaison: I, replacer: true, duree: 700,
      chaque: function (v, t, j, or, s) { vmax = Math.max(vmax, v.vitesse); if (s.q > fin) { passe = true; return false; } } });
    verifie((passe || b.fini) && b.temps > 100 && b.replaces <= 2 && b.bloques <= 1, 'débutant assisté, ' + c[2] + ', ' + c[0] + (c[1] < 0 ? ' retour' : '') + ' : ' + rond(fin / 1000, 1) + ' km sans rester coincé',
      rond(b.temps, 0) + ' s, ' + rond(vmax * 3.6, 0) + ' km/h au plus, ' + b.chocs + ' frottements, ' + b.replaces + ' remises');
  });
}

essai();
if (process.argv[2] !== 'essai' && fs.existsSync(path.join(RACINE, 'data/corniche/corniche.json'))) vraies();
console.log('\n' + ok + ' contrôles réussis, ' + rates.length + ' ratés' + (rates.length ? ' :\n - ' + rates.join('\n - ') : ''));
process.exit(rates.length ? 1 : 0);
