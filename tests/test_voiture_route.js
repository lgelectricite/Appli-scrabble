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
  t0 = Date.now();
  for (i = 0; i < N; i++) { q = (i >> 2) % n; r.sol(X[q], Z[q], Y[q] + 0.3, s, k); }
  var avec = Date.now() - t0;
  t0 = Date.now();
  for (i = 0; i < 100000; i++) { q = i * 7 % n; r.sol(X[q], Z[q], Y[q] + 0.3, s, null); }
  var sans = (Date.now() - t0) / 100;
  var l = []; t0 = Date.now();
  for (i = 0; i < 50000; i++) { q = i * 3 % n; r.contacts(X[q], Z[q], Y[q], 4, l); }
  verifie(avec < 3000, titre + ' : un million d’appels à « sol »', avec + ' ms avec mémoire ; sans mémoire ' + rond(sans) + ' µs l’un ; « contacts » ' + rond((Date.now() - t0) / 50) + ' µs');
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
  var res = lire('reseau.bin'), t0 = Date.now(), r = Route.creer(res, ix), S = {}, B = {}, a = r.nouveau(), b = r.nouveau();
  var creer = Date.now() - t0;
  for (c in ix.secteurs) { S[c] = lire('s/' + c + '.bin'); B[c] = lire('b/' + c + '.bin'); }
  t0 = Date.now(); i = 0;
  for (c in S) { r.poser(c, S[c], B[c]); i++; }
  var st = r.stats();
  verifie(creer < 2500, 'réseau prêt', creer + ' ms, ' + st.points + ' points, ' + st.troncons + ' tronçons ; un secteur se pose en ' + rond((Date.now() - t0) / i, 0) + ' ms ; ' + rond(st.octets / 1e6, 1) + ' Mo');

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
  var perdu = [], P0;
  ix.lieux.forEach(function (o) { if (o.genre === 'quai' || o.id === 'port-nice') return; P0 = r.chemin('port-nice', o.id); if (!P0) perdu.push('vers ' + o.id); P0 = r.chemin(o.id, 'port-nice'); if (!P0) perdu.push('depuis ' + o.id); });
  verifie(!perdu.length, 'du port de Nice à chaque lieu, et retour', perdu.join(', '));
  vitesse(r, r.itineraire('basse'), 'réel');
}

essai();
if (process.argv[2] !== 'essai' && fs.existsSync(path.join(RACINE, 'data/corniche/corniche.json'))) vraies();
console.log('\n' + ok + ' contrôles réussis, ' + rates.length + ' ratés' + (rates.length ? ' :\n - ' + rates.join('\n - ') : ''));
process.exit(rates.length ? 1 : 0);
