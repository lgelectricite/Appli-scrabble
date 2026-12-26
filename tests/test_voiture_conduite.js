/*
 * Corniche : la conduite (js/sim/voiture-conduite.js), voiture par voiture.
 * Les chiffres des fiches, le comportement (sous-virer, survirer, glisser, se retenir en pente), les chocs, les aides, et surtout : un débutant qui
 * incline son téléphone (retard, tremblement, main imprécise) tient-il la route ? un bon joueur s’en sort-il sans aucune aide ?
 *   node tests/test_voiture_conduite.js            tout (une à deux minutes)
 *   node tests/test_voiture_conduite.js rapide     les mêmes contrôles, un seul tirage par conducteur simulé : pour la publication
 *   node tests/test_voiture_conduite.js pilotes    une seule partie, avec le détail
 */
'use strict';
var path = require('path'), fs = require('fs');
var racine = path.join(__dirname, '..');
var C = require(path.join(racine, 'js/sim/voiture-conduite.js')), I = require(path.join(racine, 'js/sim/inclinaison.js')), PV = require('./outils/pilote-voiture.js');

var rates = 0, faits = 0, vite = process.argv[2] === 'rapide', seule = vite ? '' : process.argv[2] || '';
function check(n, c, e) { faits++; if (!c) rates++; console.log((c ? '  OK  ' : '  FAIL ') + n + (e !== undefined ? ' : ' + e : '')); }
function partie(nom, f) { if (seule && nom.indexOf(seule) !== 0) return; var t = Date.now(); console.log('\n' + nom); f(); console.log('  (' + ((Date.now() - t) / 1000).toFixed(1) + ' s)'); }
function f(x, d) { return x.toFixed(d === undefined ? 1 : d); }
var IDS = Object.keys(C.VOITURES), G = 9.81, DT = 1 / 60;

/* un sol sans fin : pente (montée vers le nord), dévers, adhérence, revêtement, murs [ax, az, bx, bz] */
function sol(o) {
  o = o || {};
  var p = o.pente || 0, dv = o.devers || 0, n = Math.sqrt(1 + p * p + dv * dv);
  return {
    sol: function (x, z, y, s) {
      s.y = -p * z - dv * x; s.nx = dv / n; s.ny = 1 / n; s.nz = p / n;
      s.type = o.type || 'chaussee'; s.adherence = o.adherence || 1; s.roulement = o.roulement || 0.012; s.grain = o.grain || 0; s.flaque = o.flaque || 0;
      s.t = 0; s.u = -z; s.d = x; s.noeud = -1;
      if (o.marche && z < o.marche[0] && z > o.marche[1]) s.y += 0.12;
      return s;
    },
    contacts: function (x, z, y, r, l) {
      (o.murs || []).forEach(function (m, i) { l[i] = { ax: m[0], az: m[1], bx: m[2], bz: m[3], bas: -1, haut: 3, type: 'muret', mou: m[4] || 0 }; if (m[5]) { l[i].nx = m[5]; l[i].nz = 0; } });      /* m[5] : le côté de la route, quand le mur n'en a qu'un */
      return (o.murs || []).length;
    },
    mouille: o.mouille || 0, t: 0
  };
}
function ordres(o) { var r = { direction: 0, gaz: 0, freins: 0, freinMain: 0, boite: 'auto', abs: true, asr: true, esp: true }, c; for (c in o || {}) r[c] = o[c]; return r; }
function rouler(v, o, m, duree, dt, chaque) {
  var t = 0, i = 0;
  dt = dt || DT;
  for (; t < duree - 1e-9; t += dt, i++) { m.t = t; if (chaque && chaque(t, i) === false) break; C.pas(v, typeof o === 'function' ? o(t) : o, m, dt); }
  return t;
}
function fini(v) {
  var l = [v.x, v.y, v.z, v.q.x, v.q.y, v.q.z, v.q.w, v.v.x, v.v.y, v.v.z, v.w.x, v.w.y, v.w.z, v.vitesse, v.cap, v.tangage, v.roulis, v.regime, v.rapport, v.embraye, v.volant, v.alat, v.along, v.derive, v.distance, v.carburant, v.energie, v.conso, v.frein.usure];
  v.roues.forEach(function (r) { l.push(r.charge, r.tasse, r.rot, r.vrot, r.braquage, r.kappa, r.alpha, r.glisse, r.temp, r.x, r.y, r.z); });
  return l.every(function (x) { return typeof x === 'number' && isFinite(x); });
}

/* ================================================================== les fiches */
var FICHES = { pitchoun: [13.2, 165, 41], farandole: [11.5, 165, 48], girelle: [5.2, 285, 36], nacre: [5.1, 200, 39], bastidon: [13.7, 165, 44] };

partie('fiches', function () {
  check('cinq voitures', IDS.join() === 'pitchoun,farandole,girelle,nacre,bastidon', IDS.join());
  IDS.forEach(function (id) {
    var F = FICHES[id], v = C.creer(id, { x: 12, y: 0, z: -7, cap: 30 }), m = sol(), t100 = 0, vm, d, best, p;
    rouler(v, ordres(), m, 3);
    check(id + ' au repos', Math.abs(v.y) < 0.001 && Math.abs(v.tangage) < 0.02 && Math.abs(v.roulis) < 0.02 && Math.abs(v.x - 12) < 0.001 && Math.abs(v.z + 7) < 0.001 && Math.abs(v.cap - 30) < 0.01, 'y ' + f(v.y * 1000, 2) + ' mm, tangage ' + f(v.tangage, 3) + '°');
    v = C.creer(id); rouler(v, ordres({ gaz: 1 }), m, 100, DT, function (t) { if (!t100 && v.vitesse >= 100 / 3.6) t100 = t; });
    vm = v.vitesse * 3.6;
    check(id + ' 0 à 100 km/h', Math.abs(t100 / F[0] - 1) <= 0.08, f(t100, 2) + ' s (fiche ' + F[0] + ')');
    check(id + ' vitesse de pointe', Math.abs(vm / F[1] - 1) <= 0.03, f(vm, 0) + ' km/h (fiche ' + F[1] + ')');
    function freiner(pied) { var w = C.creer(id, { vitesse: 100 / 3.6 }); rouler(w, ordres({ freins: pied, abs: C.VOITURES[id].abs }), m, 12, DT, function () { return w.vitesse > 0.05; }); return w; }
    v = freiner(1); d = -v.z;
    if (!C.VOITURES[id].abs) {
      check(id + ' 100 à 0, roues bloquées (sans antiblocage)', d > F[2] * 1.12 && d < 66, f(d) + ' m');
      best = d; for (p = 0.6; p < 1; p += 0.01) best = Math.min(best, -freiner(p).z); d = best;
    }
    check(id + ' 100 à 0 km/h', Math.abs(d / F[2] - 1) <= 0.06, f(d) + ' m (fiche ' + F[2] + ')');
    check(id + ' freine droit', Math.abs(v.x) < 0.15 && Math.abs(v.cap > 180 ? v.cap - 360 : v.cap) < 0.6, 'écart ' + f(Math.abs(v.x) * 100, 0) + ' cm');
  });
});

/* ================================================================== le comportement */

/* cercle de 40 m tenu en montant doucement la vitesse ; rend l’accélération latérale la plus forte et ce qui lâche */
function cercle(id, m, rayon, jusque) {
  var v = C.creer(id, { vitesse: 9, rapport: 2 }), K = C.preparer(id), o = ordres({ asr: false, esp: false, abs: C.VOITURES[id].abs }), r = rayon, k = { max: 0, v: v, o: o, cede: '' }, I0 = 0;
  rouler(v, o, m, 90, DT, function (t) {
    var dx = v.x - r, dz = v.z, d = Math.sqrt(dx * dx + dz * dz), e = d - r, cap = (v.cap + v.derive) * Math.PI / 180, ec = Math.atan2(-dz / d, -dx / d) - cap, a;
    ec = Math.atan2(Math.sin(ec), Math.cos(ec)); I0 = Math.max(-0.6, Math.min(0.6, I0 + e * DT * 0.05));
    o.direction = Math.max(-1, Math.min(1, Math.atan(K.L * (1 / r + 0.03 * e + 0.16 * ec + I0 * 0.10)) / K.lock));
    o.gaz = Math.max(0, Math.min(1, 0.25 + (9 + t * 0.35 - v.vitesse) * 0.8));
    a = v.vitesse * v.vitesse / d / G;
    if (t > 3 && Math.abs(e) < 1.5) k.max = Math.max(k.max, a);
    k.a = a;
    if (jusque && a >= jusque) return false;
    if (Math.abs(v.derive) > 20) { k.cede = 'arriere'; return false; }
    if (e > 4) { k.cede = 'avant'; return false; }
  });
  return k;
}
partie('virages', function () {
  var alat = {}, sensations = {};
  IDS.forEach(function (id) {
    var F = C.VOITURES[id], c = cercle(id, sol(), 40), mu = F.pneu.mu;
    alat[id] = c.max;
    check(id + ' tient ' + f(mu, 2) + ' g à 8 % près sur un cercle de 40 m', Math.abs(c.max / mu - 1) <= 0.08, f(c.max, 3) + ' g');
    if (id === 'pitchoun' || id === 'bastidon') check(id + ' sous-vire à la limite', c.cede === 'avant' && Math.abs(c.v.derive) < 6, 'l’avant élargit, dérive ' + f(c.v.derive) + '°');
  });
  /* lever de pied au milieu du virage, volant immobile : la courbe se resserre */
  IDS.forEach(function (id) {
    var c = cercle(id, sol(), 40, 0.90 * C.VOITURES[id].pneu.mu), v = c.v, k0 = -v.w.y / v.vitesse, kmax = 0, d0 = v.derive, dmax = 0;
    c.o.gaz = 0;
    rouler(v, c.o, sol(), 1.6, DT, function () { kmax = Math.max(kmax, -v.w.y / Math.max(3, v.vitesse) / k0); dmax = Math.max(dmax, d0 - v.derive); });
    sensations[id] = [kmax, dmax];
  });
  console.log('       au lever de pied : ' + IDS.map(function (id) { return id + ' ×' + f(sensations[id][0], 2) + ' (l’arrière sort de ' + f(sensations[id][1]) + '° de plus)'; }).join(', '));
  check('la Farandole survire au lever de pied, nettement plus que les autres', IDS.every(function (id) { return id === 'farandole' || sensations.farandole[1] > 1.35 * sensations[id][1] && sensations.farandole[0] > sensations[id][0] + 0.1; }));
  check('la Pitchoun se resserre un peu sans partir', sensations.pitchoun[1] < 5 && sensations.pitchoun[0] > 1);
  /* roulis : le Bastidon penche, la Girelle non */
  var r = {};
  IDS.forEach(function (id) { r[id] = Math.abs(cercle(id, sol(), 40, 0.5).v.roulis); });
  check('roulis à 0,5 g : le Bastidon penche deux fois plus que la Girelle', r.bastidon > 2 * r.girelle && r.bastidon < 6, IDS.map(function (id) { return id + ' ' + f(r[id]) + '°'; }).join(', '));
  /* sous la pluie */
  IDS.forEach(function (id) { var c = cercle(id, sol({ mouille: 1 }), 40), x = c.max / alat[id]; check(id + ' sous la pluie garde environ 72 % de son appui', x > 0.62 && x < 0.80, f(x * 100, 0) + ' %'); });
  /* frein à main : demi-tour */
  IDS.forEach(function (id) {
    var v = C.creer(id, { vitesse: 14, rapport: 2 }), o = ordres({ esp: false }), dm = 0, tour = 0, cap = 0, a;
    rouler(v, o, sol({ mouille: 0.6 }), 4, DT, function (t) { o.direction = t < 1.2 ? 0.5 : 0; o.freinMain = t > 0.25 && t < 1.3 ? 1 : 0; dm = Math.max(dm, Math.abs(v.derive)); a = v.cap - cap; if (a > 180) a -= 360; if (a < -180) a += 360; tour += a; cap = v.cap; });
    check(id + ' part au frein à main', dm > 25 && Math.abs(v.roulis) < 10, 'dérive ' + f(dm, 0) + '°, tourne de ' + f(tour, 0) + '°');
  });
  /* antipatinage, propulsion : gaz à fond sur route mouillée */
  var sans = C.creer('girelle', { vitesse: 4 }), avec = C.creer('girelle', { vitesse: 4 }), g0 = 0, g1 = 0;
  rouler(sans, ordres({ gaz: 1, asr: false }), sol({ mouille: 1 }), 2.5, DT, function () { g0 = Math.max(g0, sans.roues[2].glisse); });
  rouler(avec, ordres({ gaz: 1 }), sol({ mouille: 1 }), 2.5, DT, function (t) { if (t > 0.5) g1 = Math.max(g1, avec.roues[2].glisse); });
  check('antipatinage : la Girelle ne patine plus, sans rien perdre', g0 > 0.9 && g1 < 0.4 && avec.vitesse > 0.95 * sans.vitesse && Math.abs(avec.x) < 0.1, 'glisse ' + f(g0, 2) + ' → ' + f(g1, 2) + ', ' + f(sans.vitesse * 3.6, 0) + ' → ' + f(avec.vitesse * 3.6, 0) + ' km/h');
  /* stabilité : coup de volant à 100 km/h */
  function ecart(id, esp) { var v = C.creer(id, { vitesse: 100 / 3.6 }), o = ordres({ esp: esp, gaz: 0.2 }), d = 0; rouler(v, o, sol(), 4, DT, function (t) { o.direction = t < 0.7 ? 0.22 : t < 1.5 ? -0.22 : 0; d = Math.max(d, Math.abs(v.derive)); }); return d; }
  ['girelle', 'nacre'].forEach(function (id) { var a = ecart(id, false), b = ecart(id, true); check(id + ' : la stabilité rattrape un écart brusque à 100 km/h', b < 12 && b < a, 'dérive ' + f(a, 0) + '° → ' + f(b, 0) + '°'); });
});

/* ================================================================== pentes, freins, énergie, boîte */
partie('pentes', function () {
  IDS.forEach(function (id) {
    var v = C.creer(id), m = sol({ pente: 0.18 }), x, y, z, d1, w = C.creer(id, { cap: 90 });
    rouler(v, ordres({ freins: 0.5 }), m, 3); x = v.x; y = v.y; z = v.z;
    rouler(v, ordres({ freins: 0.5 }), m, 60); d1 = Math.sqrt((v.x - x) * (v.x - x) + (v.y - y) * (v.y - y) + (v.z - z) * (v.z - z));
    check(id + ' ne bouge pas en pente de 18 %, 60 s', d1 < 0.001, f(d1 * 1000, 3) + ' mm, tangage ' + f(v.tangage) + '°');
    rouler(w, ordres({ freinMain: 1 }), m, 3); x = w.x; z = w.z; rouler(w, ordres({ freinMain: 1 }), m, 20);
    check(id + ' ne bouge pas en travers de la pente, au frein à main', Math.abs(w.x - x) + Math.abs(w.z - z) < 0.001, f((Math.abs(w.x - x) + Math.abs(w.z - z)) * 1000, 3) + ' mm');
    v = C.creer(id, { charge: C.VOITURES[id].chargeMax || 0 }); rouler(v, ordres({ gaz: 1 }), m, 6);
    check(id + ' démarre en côte de 18 %' + (C.VOITURES[id].chargeMax ? ' chargée' : ''), v.vitesse > 4 && v.moteur, f(v.vitesse * 3.6, 0) + ' km/h en 6 s');
  });
  /* frein moteur : pied levé en descente de 7 % */
  var v2 = C.creer('pitchoun', { vitesse: 12, rapport: 2 }), v4 = C.creer('pitchoun', { vitesse: 12, rapport: 4 }), D = sol({ pente: -0.07 });
  rouler(v2, ordres({ boite: 'manuelle' }), D, 12); rouler(v4, ordres({ boite: 'manuelle' }), D, 12);
  check('frein moteur : en deuxième, la descente se tient ; en quatrième, non', v2.vitesse < 13.5 && v4.vitesse > v2.vitesse + 2, 'deuxième ' + f(v2.vitesse * 3.6, 0) + ' km/h, quatrième ' + f(v4.vitesse * 3.6, 0) + ' km/h');
  /* freins qui chauffent : 400 m de dénivelé, pied sur la pédale, au point mort ou presque */
  function descendre(o) { var w = C.creer('bastidon', { charge: 400, vitesse: 16, rapport: o.rapport }), p = ordres({ boite: 'manuelle' }), mx = 0; rouler(w, p, sol({ pente: -0.09 }), 500, DT, function () { p.freins = Math.max(0, Math.min(1, 0.10 + (w.vitesse - 16) * 0.3)); mx = Math.max(mx, w.roues[0].temp); return w.y > -(o.bas || 400); }); return [mx, w]; }
  var a = descendre({ rapport: 5 }), b = descendre({ rapport: 2 });
  check('descendre 400 m pied sur le frein surchauffe ; en deuxième, non', a[0] > 430 && b[0] < a[0] - 150, 'freins à ' + f(a[0], 0) + ' °C en cinquième, ' + f(b[0], 0) + ' °C en deuxième');
  check('la surchauffe se signale', a[1].evenements.some(function (e) { return e.t === 'surchauffe'; }));
  function arret(w) { var z0; w.evenements.length = 0; rouler(w, ordres({ gaz: 0 }), sol({ pente: -0.09 }), 0.1); z0 = w.z; var v0 = w.vitesse; rouler(w, ordres({ freins: 0.45 }), sol({ pente: -0.09 }), 20, DT, function () { return w.vitesse > 0.1; }); return Math.abs(w.z - z0) / (v0 * v0); }
  var chaud = arret(descendre({ rapport: 5, bas: 650 })[1]), froid = arret(C.creer('bastidon', { charge: 400, vitesse: 16, rapport: 5 }));
  check('650 m pied sur le frein : l’arrêt à mi-pédale s’allonge', chaud > 1.08 * froid, '+' + f((chaud / froid - 1) * 100, 0) + ' %');
  /* la Nacre rend le courant */
  var n = C.creer('nacre', { vitesse: 14, carburant: 0.6 }), o = ordres();
  rouler(n, o, sol({ pente: -0.055 }), 700, DT, function () { var e = 14 - n.vitesse; o.gaz = Math.max(0, Math.min(1, 0.055 + 0.04 * e)); o.freins = e < -1.5 ? -e * 0.03 : 0; return n.distance < 7400; });
  check('la Nacre remplit sa batterie en descendant 405 m sur 7,4 km', n.energie < -0.9 && n.carburant > 0.6, f(-n.energie, 2) + ' kWh rendus');
  var ville = C.creer('pitchoun', { vitesse: 14 }), oo = ordres(); rouler(ville, oo, sol(), 200, DT, function () { oo.gaz = Math.max(0, Math.min(1, 0.1 + (14 - ville.vitesse) * 0.4)); });
  check('consommation raisonnable à 50 km/h', ville.conso > 2 && ville.conso < 7, f(ville.conso) + ' l aux 100');
  /* panne sèche */
  var s = C.creer('pitchoun', { carburant: 0.0002, vitesse: 20 }); rouler(s, ordres({ gaz: 1 }), sol(), 60);
  check('réservoir vide : le moteur s’arrête, une seule annonce', !s.moteur && s.carburant === 0 && s.evenements.filter(function (e) { return e.t === 'panne-seche'; }).length === 1 && fini(s));
  function sec(pente) { var w = C.creer('pitchoun', { carburant: 0.00002, vitesse: 14 }); rouler(w, ordres({ gaz: 0.5 }), sol({ pente: pente }), 150); return w; }
  a = sec(0); b = sec(-0.025);
  check('… puis elle finit en roue libre : à plat elle s’arrête, en descente elle roule', !a.moteur && !b.moteur && Math.abs(a.vitesse) < 0.3 && a.distance > 450 && b.vitesse > 10, 'à plat ' + f(a.distance, 0) + ' m, descente de 2,5 % ' + f(b.vitesse * 3.6, 0) + ' km/h');
});

partie('boite', function () {
  IDS.forEach(function (id) {
    if (id === 'nacre') return;
    var v = C.creer(id), n = C.VOITURES[id].boite.rapports.length, r = [], o = ordres({ gaz: 1 }), chasse = 0, d = 0;
    rouler(v, o, sol(), 45, DT, function () { o.gaz = 0.45; if (v.rapport !== d) { if (r.length > 1 && v.rapport === r[r.length - 2]) chasse++; r.push(v.rapport); d = v.rapport; } });
    check(id + ' : la boîte monte ses rapports sans hésiter', r[r.length - 1] >= n - 1 && chasse === 0, r.join(' '));
    rouler(v, ordres({ freins: 0.4 }), sol(), 25);
    check(id + ' : arrêt en première, moteur au ralenti', v.rapport === 1 && v.moteur && Math.abs(v.regime - C.VOITURES[id].moteur.ralenti) < 60 && Math.abs(v.vitesse) < 0.01, f(v.regime, 0) + ' tr/min');
  });
  /* un vrai pouce : 0, 60 % ou à fond, lâché et repris une à deux fois par seconde pour tenir une vitesse qui change. Une boîte qui hésite s'entend : elle monte pied levé, et redescend
     au premier appui (jusqu'à la version 73 : douze retours au rapport d'avant par minute, sept en moins d'une seconde et demie) */
  function pouce(id, g, vmin, vmax, pente) {
    var h = g * 9301 + 49297, v = C.creer(id, { vitesse: 8, rapport: 2 }), o = ordres(), but = 0, tBut = 0, tPied = 0, pied = 0, vu = v.rapport, l = [], n = 0, court = 0;
    function r() { h = (h * 9301 + 49297) % 233280; return h / 233280; }
    rouler(v, o, sol({ pente: pente }), 60, DT, function (t) {
      var V = v.vitesse * 3.6;
      if ((tBut -= DT) <= 0) { but = vmin + (vmax - vmin) * r(); tBut = 4 + 6 * r(); }
      if ((tPied -= DT) <= 0) { tPied = 0.35 + 0.5 * r(); pied = V < but - 12 ? 1 : V < but - 2.5 ? 0.6 : V > but + 2.5 ? 0 : pied && r() < 0.55 ? 0.6 : 0; o.freins = V > but + 14 ? 0.5 : 0; }
      o.gaz = pied > o.gaz ? Math.min(pied, o.gaz + DT / 0.12) : Math.max(pied, o.gaz - DT / 0.1);
      if (v.rapport !== vu) { if (l.length && l[l.length - 1][1] === v.rapport && t - l[l.length - 1][0] < 3) { n++; if (t - l[l.length - 1][0] < 1.5) court++; } l.push([t, vu]); vu = v.rapport; }
    });
    return [n, court, l.length];
  }
  IDS.forEach(function (id) {
    if (id === 'nacre') return;
    var s = [0, 0, 0], k = 0, g;
    for (g = 1; g <= (vite ? 3 : 8); g++) [[25, 52, 0], [32, 72, 0.04], [32, 72, -0.03], [60, 105, 0]].forEach(function (q) { var x = pouce(id, g, q[0], q[1], q[2]); k++; s = s.map(function (y, i) { return y + x[i]; }); });
    check(id + ' : le pouce lâche et reprend les gaz, la boîte n’hésite pas', s[0] / k < 5 && s[1] / k < 2.2 && s[2] / k > 3, f(s[0] / k) + ' retours par minute, dont ' + f(s[1] / k) + ' en moins de 1,5 s, pour ' + f(s[2] / k) + ' passages');
  });
  /* manuelle : passer, rétrograder, caler */
  var v = C.creer('farandole'), j = { gaz: 0.7, monter: false }, r = { niveau: 'realiste', boite: 'manuelle' }, m = sol(), i, vu = {};
  for (i = 0; i < 900; i++) { j.monter = i === 180 || i === 420; j.descendre = i === 700; C.pas(v, C.aider(v, j, m, r), m, DT); vu[v.rapport] = 1; }
  check('boîte manuelle : 1, 2, 3 puis 2', v.rapport === 2 && vu[3] === 1, 'vu ' + Object.keys(vu).join(' '));
  r.embrayage = true; v = C.creer('farandole'); j = { gaz: 0, embrayage: 0 };
  for (i = 0; i < 180; i++) C.pas(v, C.aider(v, j, m, r), m, DT);
  check('embrayage au pied : lâché à l’arrêt sans gaz, elle cale', !v.moteur && v.evenements.some(function (e) { return e.t === 'cale'; }), f(v.regime, 0) + ' tr/min');
  j.embrayage = 1; for (i = 0; i < 90; i++) C.pas(v, C.aider(v, j, m, r), m, DT);
  j.gaz = 0.45; for (i = 0; i < 240; i++) { j.embrayage = Math.max(0, 1 - i / 100); C.pas(v, C.aider(v, j, m, r), m, DT); }
  check('elle redémarre à l’embrayage, et part en patinant', v.moteur && v.vitesse > 3, f(v.vitesse * 3.6, 0) + ' km/h');
});

/* ================================================================== régularité */
partie('regularite', function () {
  /* une même minute de conduite, quelle que soit la cadence : les ordres changent aux mêmes instants (multiples de 0,1 s) */
  function minute(id, dt) {
    var v = C.creer(id, { graine: 3 }), n = Math.round(60 / dt), i, t, p, m = sol({ grain: 0.004 });
    for (i = 0; i < n; i++) { t = i * dt; p = Math.floor(t * 10 + 1e-6) / 10; C.pas(v, ordres({ direction: 0.10 * Math.sin(p * 0.9) * (p % 9 < 6 ? 1 : 0.3), gaz: p % 14 < 9 ? 0.55 : 0, freins: p % 14 > 11 ? 0.45 : 0 }), m, dt); v.evenements.length = 0; }
    return v;
  }
  IDS.forEach(function (id) {
    var a = minute(id, 1 / 60), d = [1 / 30, 1 / 120, 0.1].map(function (dt) { var b = minute(id, dt); return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z)); }), b = minute(id, 1 / 60);
    check(id + ' : même trajet à 30, 60, 120 images/s et à 0,1 s', Math.max.apply(null, d) < 0.3, d.map(function (x) { return f(x * 100, 1) + ' cm'; }).join(', ') + ' après ' + f(a.distance, 0) + ' m');
    check(id + ' : deux fois le même trajet, au bit près', JSON.stringify(a) === JSON.stringify(b));
  });
  /* image irrégulière : aucun à-coup dans la position affichée */
  var v = C.creer('nacre', { vitesse: 25 }), H = PV_hasard(5), i, dt, x, pire = 0, z;
  for (i = 0; i < 600; i++) { dt = 0.008 + 0.017 * H(); z = v.z; C.pas(v, ordres({ gaz: 0.25 }), sol(), dt); x = Math.abs((z - v.z) / dt - v.vitesse); if (i > 5) pire = Math.max(pire, x); }
  check('à cadence irrégulière, l’image avance sans à-coup', pire < 0.15, 'pire écart ' + f(pire, 3) + ' m/s à 90 km/h');
  check('dt nul, négatif ou absurde sans effet', (function () { var w = C.creer('pitchoun', { vitesse: 10 }), z1; C.pas(w, ordres(), sol(), DT); z1 = w.z; C.pas(w, ordres(), sol(), 0); C.pas(w, ordres(), sol(), -1); C.pas(w, ordres(), sol(), NaN); return Math.abs(w.z - z1) < 0.02 && fini(w); })());
  /* n’importe quoi, dix minutes */
  IDS.forEach(function (id, k) {
    var v = C.creer(id, { charge: k === 4 ? 300 : 0, dommages: true }), H = PV_hasard(77 + k), m = sol({ grain: 0.02, murs: [[-40, -60, 40, -60], [40, -60, 40, 60], [40, 60, -40, 60], [-40, 60, -40, -60], [5, 5, 9, 5]] }), o = ordres(), i, bon = true, dehors = 0, n = 36000, h = 0, bas = 0, gi = 0;
    m.vent = function (x, y, z, t, s) { s.x = 8 * Math.sin(t); s.y = 0; s.z = 5; return s; };
    for (i = 0; i < n; i++) {
      if (i % 20 === 0) { o.direction = H() < 0.05 ? NaN : 2.4 * H() - 1.2; o.gaz = H() < 0.7 ? H() * 1.2 : 0; o.freins = H() < 0.25 ? H() : 0; o.freinMain = H() < 0.1 ? 1 : 0; o.arriere = H() < 0.2; o.monter = H() < 0.1; o.boite = H() < 0.5 ? 'auto' : 'manuelle'; m.mouille = H() < 0.5 ? 0 : H(); v.effets.pneus[2] = H() < 0.1 ? 0 : 1; v.effets.moteur = H() < 0.1 ? 0.3 : 1; }
      C.pas(v, o, m, i % 50 === 0 ? 0.1 : DT); gi = Math.max(gi, Math.abs(v.roulis));
      if (i % 30 === 0) { v.evenements.length = 0; if (!fini(v)) { bon = false; break; } if (Math.abs(v.x) > 40.3 || Math.abs(v.z) > 60.3) dehors++; h = Math.max(h, v.y); bas = Math.min(bas, v.y); }
    }
    check(id + ' : dix minutes d’ordres au hasard entre quatre murs', bon && !dehors && h < 0.6 && bas > -0.3 && gi < 25, v.dommages.chocs + ' chocs, gîte ' + f(gi, 0) + '° au plus, hauteur ' + f(bas, 2) + ' à ' + f(h, 2) + ' m, ' + f(v.distance / 1000) + ' km');
  });
});
function PV_hasard(a) { return function () { a = (a * 1103515245 + 12345) & 0x7fffffff; return (a >>> 8) / 8388608; }; }

/* ================================================================== chocs */
partie('chocs', function () {
  IDS.forEach(function (id) {
    var bilan = [90, 35, 8].map(function (angle) {
      /* un mur en travers à 60 m, frappé à 90 km/h sous cet angle */
      var a = angle * Math.PI / 180, dx = Math.cos(Math.PI / 2 - a), dz = 0, c = Math.cos(Math.PI / 2 - a), s = Math.sin(Math.PI / 2 - a), L = 60, mur = [-L * c, -30 + L * s, L * c, -30 - L * s], v = C.creer(id, { vitesse: 25 }), m = sol({ murs: [mur] }), pire = 1e9, apres = -1, ch = 0, force = 0, tour = 0;
      rouler(v, ordres({ gaz: 0.2 }), m, 6, DT, function (t) {
        var d = (v.x * (mur[3] - mur[1]) - (v.z + 30) * (mur[2] - mur[0])) / (2 * L);               /* côté du mur : ne doit jamais changer de signe */
        pire = Math.min(pire, d * (angle === 90 ? 1 : 1)); tour = Math.max(tour, Math.abs(v.roulis));
        v.evenements.forEach(function (e) { if (e.t === 'choc') { ch++; force = Math.max(force, e.force); if (apres < 0) apres = t; } }); v.evenements.length = 0;
        if (apres >= 0 && t > apres + 0.3) return false;
      });
      return { angle: angle, v: Math.sqrt(v.v.x * v.v.x + v.v.z * v.v.z) * 3.6, force: force, ch: ch, traverse: cotes(v, mur), roulis: tour };
    });
    check(id + ' : mur de face à 90 km/h', bilan[0].v < 12 && !bilan[0].traverse && bilan[0].force > 20, 'reste ' + f(bilan[0].v) + ' km/h, force ' + f(bilan[0].force));
    check(id + ' : muret pris en biais (35°, 8°) : jamais traversé, jamais accroché', !bilan[1].traverse && !bilan[2].traverse && bilan[2].v > 60 && bilan[1].v > 15 && bilan[2].roulis < 12, 'il reste ' + f(bilan[1].v, 0) + ' et ' + f(bilan[2].v, 0) + ' km/h');
  });
  function cotes(v, mur) { var d = (v.x - mur[0]) * (mur[3] - mur[1]) - (v.z - mur[1]) * (mur[2] - mur[0]); d /= Math.sqrt((mur[2] - mur[0]) * (mur[2] - mur[0]) + (mur[3] - mur[1]) * (mur[3] - mur[1])); var d0 = (0 - mur[0]) * (mur[3] - mur[1]) - (0 - mur[1]) * (mur[2] - mur[0]); return d * d0 <= 0; }
  /* mur en petits morceaux : on le longe sans s’accrocher aux raccords */
  var l = [], i, v = C.creer('pitchoun', { vitesse: 15, cap: 4 }), m, vmin = 1e9;
  for (i = 0; i < 60; i++) l.push([1.6 + (i % 2) * 0.01, -i * 2, 1.6 + ((i + 1) % 2) * 0.01, -i * 2 - 2]);
  m = sol({ murs: l }); rouler(v, ordres({ gaz: 0.3, direction: 0.02 }), m, 5, DT, function () { vmin = Math.min(vmin, v.vitesse); return v.z > -110; });
  check('longer un muret en frottant ne bloque pas', vmin > 9 && Math.abs(v.cap > 180 ? v.cap - 360 : v.cap) < 8, 'au plus lent ' + f(vmin * 3.6, 0) + ' km/h');
  /* deux routes qui se rejoignent : la glissière de l’une croise celle de l’autre, dos à dos. Prise là, la voiture n’avance plus, et le compteur le dit : sans quoi personne ne viendrait la chercher */
  function file(l, cote) { return l.slice(1).map(function (p, i) { return [l[i][0], l[i][1], p[0], p[1], 0.4, cote]; }); }
  m = sol({ murs: file([[0.58, -2.56], [0.71, -4.52], [0.85, -6.48], [0.96, -8.43], [1.05, -10.4], [1.34, -12.36], [1.48, -14.35], [1.66, -18.34]], 1).concat(file([[0.64, -2.54], [0.85, -4.58], [1.11, -6.63], [1.31, -8.71], [1.49, -10.8], [1.47, -12.9], [1.53, -14.98], [1.58, -19.1]], -1)) });
  var ment = 0, bouge = 0; vmin = 0;
  [[4, 0], [6, 0], [9, 0], [4, 4], [6, 4]].forEach(function (c) {
    var z8 = 0; v = C.creer('farandole', { vitesse: c[0], cap: c[1] });
    rouler(v, ordres({ gaz: 1, direction: 0.4 }), m, 8, DT, function (t) { if (t < 6) z8 = v.z; else { ment = Math.max(ment, Math.abs(v.vitesse)); bouge = Math.max(bouge, Math.abs(v.z - z8)); } });
  });
  check('prise entre deux glissières, gaz à fond : immobile, et le compteur ne prétend pas le contraire', bouge < 0.1 && ment < 0.25, 'elle bouge de ' + f(bouge * 100, 0) + ' cm en deux secondes, le compteur dit ' + f(ment, 2) + ' m/s');
  v = C.creer('farandole', { vitesse: 6, cap: 1.5 }); i = C.preparer('farandole').demi + 0.04;
  rouler(v, ordres({ gaz: 0.6, direction: 0.04 }), sol({ murs: [[-i, 5, -i, -90, 0.4, 1], [i, -90, i, 5, 0.4, -1]] }), 6, DT, function () { vmin = Math.max(vmin, -v.z); return v.z > -80; });
  check('un passage à peine plus large qu’elle ne la retient pas', vmin > 45, f(vmin, 0) + ' m en six secondes');
  /* à fond contre un mur : elle n’y entre pas, elle ne grimpe pas */
  v = C.creer('girelle', { z: -20 }); rouler(v, ordres({ gaz: 1 }), sol({ murs: [[-20, -30, 20, -30]] }), 15);
  check('pousser un mur à fond quinze secondes', v.z > -30 + C.preparer('girelle').avant - 0.12 && Math.abs(v.y) < 0.1 && fini(v), 'nez à ' + f((v.z + 30 - C.preparer('girelle').avant) * 100, 0) + ' cm du mur');
  /* une autre voiture */
  var autre = { x: 0, z: -40, y: 0, cap: 0, long: 4.2, large: 1.7, haut: 1.5, vx: 0, vz: 0, masse: 1200, dvx: 0, dvz: 0, dlacet: 0 };
  m = sol(); m.mobiles = function (x, z, y, r, liste) { liste[0] = autre; return Math.abs(autre.z - z) < r + 6 ? 1 : 0; };
  v = C.creer('nacre', { vitesse: 12 }); var p0 = 1965 * 12, vz;
  rouler(v, ordres(), m, 4, DT, function () { autre.vx += autre.dvx || 0; autre.vz += autre.dvz || 0; autre.dvx = autre.dvz = autre.dlacet = 0; autre.x += autre.vx * DT; autre.z += autre.vz * DT; if (autre.vz < -1 && vz === undefined) vz = -v.v.z; });
  check('pousser une voiture à l’arrêt : elle part, on ralentit, personne ne traverse', autre.vz < -4 && vz < 10.5 && vz > 3 && Math.abs(v.z - autre.z) > 3.9, 'elle prend ' + f(-autre.vz * 3.6, 0) + ' km/h, il en reste ' + f((vz || 0) * 3.6, 0) + ' (élan ' + f((1965 * vz + 1200 * -autre.vz) / p0 * 100, 0) + ' %)');
  /* un panneau, une poubelle, un scooter garé cèdent ; un lampadaire, non */
  function poteau(kg, kmh, duree, gaz) {
    var v = C.creer('pitchoun', { vitesse: kmh / 3.6 }), e = [], m = sol(), c = [[0.05, 0.05], [-0.05, 0.05], [-0.05, -0.05], [0.05, -0.05]];
    m.contacts = function (x, z, y, r, l) {
      if (Math.hypot(x - 0.4, z + 12) > r + 0.1) return 0;
      for (var i = 0; i < 4; i++) l[i] = { ax: 0.4 + c[i][0], az: -12 + c[i][1], bx: 0.4 + c[(i + 1) & 3][0], bz: -12 + c[(i + 1) & 3][1], bas: -1, haut: 3, nx: x - 0.4, nz: z + 12, type: 'objet', mou: 0.3, objet: kg ? 'essai:1' : '', leger: kg, sorte: 1 };
      return 4;
    };
    rouler(v, ordres({ gaz: gaz || 0 }), m, duree, DT, function () { e = e.concat(v.evenements.filter(function (q) { return q.t === 'renverse' || q.t === 'choc'; })); v.evenements.length = 0; });
    return { v: v, e: e, t: e.map(function (q) { return q.t; }).join() };
  }
  var p1 = poteau(22, 60, 2), p2 = poteau(110, 60, 2), p3 = poteau(0, 60, 2), p4 = poteau(22, 2, 16, 0.2);
  check('panneau heurté à 60 km/h : couché une seule fois, la voiture passe', p1.t === 'renverse' && p1.e[0].objet === 'essai:1' && p1.e[0].sorte === 1 && p1.v.z < -25 && p1.e[0].force > 0.1 && p1.e[0].force < 1.2 && fini(p1.v), 'perd ' + f(p1.e[0] ? p1.e[0].force * 3.6 : 0) + ' km/h');
  check('scooter garé heurté à 60 km/h : il part, elle ralentit davantage', p2.t === 'renverse' && p2.e[0].force > 2 * p1.e[0].force && p2.v.vitesse > 9, 'perd ' + f(p2.e[0] ? p2.e[0].force * 3.6 : 0) + ' km/h');
  check('un lampadaire, lui, arrête', p3.t.indexOf('choc') === 0 && p3.t.indexOf('renverse') < 0 && p3.v.z > -12, p3.t);
  check('panneau touché au pas : il plie, on ne reste pas coincé derrière', p4.t.indexOf('renverse') >= 0 && p4.v.z < -14, p4.t + ', ' + f(-12 - p4.v.z) + ' m plus loin');
  /* trottoir */
  IDS.forEach(function (id) { var v = C.creer(id, { vitesse: 8 }), b = 0, h = 0; rouler(v, ordres({ gaz: 0.2 }), sol({ marche: [-10, -30] }), 7, DT, function () { h = Math.max(h, Math.abs(v.tangage)); }); b = v.evenements.filter(function (e) { return e.t === 'bordure'; }).length; check(id + ' monte un trottoir de 12 cm à 29 km/h et en redescend', b >= 2 && h < 9 && v.z < -34 && Math.abs(v.y) < 0.02, b + ' bordures, tangage ' + f(h) + '°'); });
  /* un sol qui monte d’un coup de 70 cm (talus, route en contre-haut) : elle grimpe ou elle racle, elle ne s’envole ni ne se retourne */
  var plat = sol(), haut7 = {}, c7, pire7 = 0, vol7 = 0, qui7 = '';
  for (c7 in plat) haut7[c7] = plat[c7];
  haut7.sol = function (x, z, y, s7, k7) { s7 = plat.sol(x, z, y, s7, k7); if (Math.abs(z) > 10) s7.y += 0.7; return s7; };
  IDS.forEach(function (id) { [-4.5, 5, 14, 22].forEach(function (V7) {
    var v = C.creer(id, { vitesse: V7, rapport: V7 < 0 ? -1 : undefined });
    rouler(v, ordres({ gaz: 0.3 }), haut7, 6, DT, function () { var g7 = Math.max(Math.abs(v.tangage), Math.abs(v.roulis)); if (g7 > pire7) { pire7 = g7; qui7 = id + ' à ' + f(V7 * 3.6, 0) + ' km/h'; } vol7 = Math.max(vol7, v.y - 0.7); });
  }); });
  check('un ressaut de 70 cm ne la catapulte pas', pire7 < 45 && vol7 < 1.2, 'au pire ' + f(pire7, 0) + '° (' + qui7 + '), ' + f(vol7, 2) + ' m au-dessus');
  /* dommages légers */
  v = C.creer('pitchoun', { vitesse: 14, dommages: true }); rouler(v, ordres(), sol({ murs: [[-20, -20, 20, -20]] }), 3);
  check('dommages légers : abîmée devant, elle roule encore', v.dommages.av > 0.05 && v.dommages.ar === 0 && v.dommages.total < 1 && v.moteur, 'avant ' + f(v.dommages.av, 2));
  C.replacer(v, { x: 5, y: 0, z: 5, cap: 90, cause: 'mur' }); rouler(v, ordres(), sol(), 1);
  check('replacer : droite, à l’arrêt, sans à-coup', Math.abs(v.x - 5) < 0.001 && Math.abs(v.cap - 90) < 0.01 && Math.abs(v.vitesse) < 0.001 && Math.abs(v.roulis) < 0.02 && v.evenements.some(function (e) { return e.t === 'replace' && e.cause === 'mur'; }));
});

/* ================================================================== les aides */
partie('aides', function () {
  var m = sol(), v, i, j, r, o, w, d, dv;
  function jouer(v, j, m, r, s, chaque) { var i, n = Math.round(s * 60); for (i = 0; i < n; i++) { if (chaque && chaque(i / 60) === false) break; C.pas(v, C.aider(v, j, m, r), m, DT); } }
  /* le volant et la vitesse */
  v = C.creer('pitchoun', { vitesse: 25 }); C.pas(v, ordres(), m, DT); j = { direction: 1, gaz: 0.3 };
  jouer(v, j, m, { niveau: 'assiste' }, 1.2);
  check('à fond à 90 km/h, l’assisté reste sur ses roues', Math.abs(v.derive) < 6 && v.alat > 0.6 && v.alat < 1, f(v.alat, 2) + ' g, dérive ' + f(v.derive) + '°');
  v = C.creer('pitchoun', { vitesse: 2.5 }); C.pas(v, ordres(), m, DT); check('au pas, il braque en butée', Math.abs(C.braquageMax(v, 'assiste') * 180 / Math.PI - 33) < 0.1, f(C.braquageMax(v, 'assiste') * 180 / Math.PI) + '°');
  /* marche arrière */
  v = C.creer('pitchoun', { vitesse: 8 }); j = { freins: 1 }; r = { niveau: 'normal' }; jouer(v, j, m, r, 6);
  check('garder le frein à l’arrêt ne recule pas', Math.abs(v.vitesse) < 0.02 && v.rapport === 1, f(v.vitesse, 3) + ' m/s');
  j.freins = 0; jouer(v, j, m, r, 0.3); j.freins = 1; jouer(v, j, m, r, 2.5);
  check('relâcher puis reprendre le frein : elle recule', v.vitesse < -1 && v.rapport === -1 && v.aides.marche === -1, f(v.vitesse * 3.6) + ' km/h');
  j.freins = 0; j.gaz = 1; jouer(v, j, m, r, 3); check('l’accélérateur l’arrête puis la fait repartir', v.vitesse > 2 && v.rapport >= 1, f(v.vitesse * 3.6) + ' km/h');
  /* arrêt en côte sans pédale : elle attend */
  v = C.creer('bastidon', { charge: 400 }); w = sol({ pente: 0.15 }); jouer(v, {}, w, { niveau: 'assiste' }, 8); check('en côte, sans pédale, elle ne recule pas', Math.abs(v.z) < 0.02, f(Math.abs(v.z) * 1000) + ' mm');
  /* départ en côte : du premier filet de gaz au pied franc, elle attend ou elle monte ; en « Réaliste », c’est au conducteur de tenir le frein */
  function cote(id, niv, gaz) {
    var v = C.creer(id), z0, pire = 0, w = sol({ pente: 0.13 });
    jouer(v, {}, w, { niveau: niv }, 1); z0 = v.z; jouer(v, { gaz: gaz }, w, { niveau: niv }, 4, function () { pire = Math.max(pire, v.z - z0); });
    return { recul: pire, monte: z0 - v.z };
  }
  d = 0; dv = 1e9; o = '';
  IDS.forEach(function (id) { ['assiste', 'normal'].forEach(function (niv) { [0.05, 0.1, 0.17, 0.32, 0.6].forEach(function (g) { var c = cote(id, niv, g); if (c.recul > d) { d = c.recul; o = id + ', ' + niv + ', gaz ' + g; } if (g === 0.6) dv = Math.min(dv, c.monte); }); }); });
  check('départ dans une côte de 13 % : jamais un pas en arrière, et du gaz la fait monter', d < 0.05 && dv > 6, 'au pire ' + f(d * 100, 0) + ' cm (' + (o || 'aucune') + '), ' + f(dv) + ' m gagnés en 4 s');
  check('en « Réaliste », la côte se prend au frein', cote('pitchoun', 'realiste', 0.05).recul > 0.3, f(cote('pitchoun', 'realiste', 0.05).recul, 2) + ' m');
  /* « Je ne fais que tourner » : le frein tenu la fait reculer ; lâché, elle s’arrête et repart d’elle-même */
  w = PV.route([{ l: 400 }], {}); v = C.creer('pitchoun', { x: 0, y: w.axe(120, {}).y, z: -120 }); r = { niveau: 'assiste', autoGaz: true, parcours: w.parcours, vitesse: 0.01 };
  jouer(v, {}, w.milieu, r, 1); r.vitesse = 0; j = { freins: 1 }; jouer(v, j, w.milieu, r, 3); d = v.vitesse; j.freins = 0; jouer(v, j, w.milieu, r, 5);
  check('sans pédales : elle recule tant qu’on tient le frein, puis repart toute seule', d < -1 && v.vitesse > 3 && v.aides.marche === 1, f(d * 3.6) + ' puis ' + f(v.vitesse * 3.6) + ' km/h');
  /* « Je ne fais que tourner », le nez contre un mur en pleine descente : un filet de gaz ne dirait rien ; elle appuie de plus en plus, et la partie comprend qu’elle est coincée. Le mur ôté, elle repart sans bondir */
  function bute(pente) {
    var R = PV.route([{ l: 400, p: pente }], {}), v = C.creer('nacre', { x: 0, y: R.axe(60, {}).y, z: -60 }), mur = true, r = { niveau: 'assiste', autoGaz: true, parcours: R.parcours }, g = [], z, bond = 0;
    R.milieu.contacts = function (x, z, y, rayon, l) { var o = l[0] || (l[0] = {}); if (!mur || Math.abs(z + 68) > rayon) return 0; o.ax = -4; o.bx = 4; o.az = o.bz = -68; o.nx = 0; o.nz = 1; o.bas = y - 3; o.haut = y + 3; o.type = 'mur'; o.leger = 0; return 1; };
    jouer(v, {}, R.milieu, r, 5, null); z = v.z; g.push(v.gaz); jouer(v, {}, R.milieu, r, 3, null); g.push(v.gaz); z = Math.abs(v.z - z); mur = false;
    jouer(v, {}, R.milieu, r, 4, function () { bond = Math.max(bond, v.along); }); return { gaz: g, bouge: z, v: v.vitesse, bond: bond };
  }
  o = bute(-0.09); check('sans pédales, le nez contre un mur en descente : elle appuie de plus en plus, puis repart sans bondir', o.gaz[1] > 0.55 && o.bouge < 0.3 && o.v > 4 && o.bond < 0.55, 'gaz ' + f(o.gaz[0], 2) + ' puis ' + f(o.gaz[1], 2) + ' ; ensuite ' + f(o.v * 3.6, 0) + ' km/h, ' + f(o.bond, 2) + ' g');
  /* un chargement fragile : la voiture qui tient ses pédales tourne plus doucement ; aider() dit aussi si l’on est en « Assistée » */
  function virage(doux) {
    var R = PV.route([{ l: 90 }, { r: 26, a: 100 }, { l: 60 }], {}), v = C.creer('nacre', { x: 0, y: R.axe(0, {}).y, z: 0 }), g = 0; R.parcours.doux = doux;
    jouer(v, {}, R.milieu, { niveau: 'assiste', autoGaz: true, parcours: R.parcours }, 22, function () { g = Math.max(g, Math.abs(v.alat)); }); return { g: g, q: v.distance, a: v.aides.assiste };
  }
  o = virage(0); w = virage(0.24); check('chargement fragile : elle prend le virage bien plus doucement', w.g < 0.30 && w.g < 0.75 * o.g && w.q > 90, f(w.g, 2) + ' g au lieu de ' + f(o.g, 2));
  v = C.creer('pitchoun'); C.aider(v, {}, m, { niveau: 'normal' }); check('aider() dit si l’on roule en « Assistée »', o.a === true && v.aides.assiste === false);
  /* des freins qui lâchent, dans une descente : elle ralentit de plus loin, et s’aide du frein à main */
  function descente(freins) {
    var R = PV.route([{ l: 260, p: -0.07 }, { r: 16, a: 110, p: -0.04 }, { l: 60 }], {}), P = R.parcours, v = C.creer('farandole', { x: 0, y: R.axe(0, {}).y, z: 0, vitesse: 11 }), s = {}, k = {}, pire = 0; v.effets.freins = freins;
    jouer(v, {}, R.milieu, { niveau: 'assiste', autoGaz: true, parcours: P }, 60, function () { P.proche(v.x, v.z, v.y, s, k); if (s.q > 200) pire = Math.max(pire, Math.abs(s.d - P.voie(s.q).d)); return s.q < P.long - 20; }); return { d: pire, q: s.q };      /* passé la ligne droite : elle part un mètre à côté de sa voie */
  }
  o = descente(1); w = descente(0.12); check('freins presque morts : sans pédales, elle passe quand même le virage, dans sa voie', w.d < o.d && w.q > 300, 'écart ' + f(w.d, 2) + ' m, contre ' + f(o.d, 2) + ' freins neufs');
  /* un parcours qui repasse au même endroit : après une remise sur la route, l’aide garde le bon passage */
  var bou = PV.route([{ l: 800 }], {}), P1 = bou.parcours, P2 = {}, vus = [], c;
  for (c in P1) P2[c] = P1[c];
  P2.proche = function (x, z, y, s2, k) { vus.push(k.j === undefined ? k.vers : 'suivi'); k.j = 5; s2 = P1.proche(x, z, y, s2, {}); s2.q = 640; s2.d = 0; return s2; };
  v = C.creer('pitchoun', { vitesse: 5 }); r = { niveau: 'assiste', parcours: P2 }; jouer(v, {}, m, r, 0.1);
  C.replacer(v, { cause: 'jeu' }); jouer(v, {}, m, r, 1 / 60); i = vus[vus.length - 1];
  C.replacer(v, { q: 70 }); jouer(v, {}, m, r, 1 / 60); j = vus[vus.length - 1];
  check('remise sur la route : l’aide cherche autour du dernier point, ou de celui qu’on lui donne', vus[0] === undefined && i === 640 && j === 70, vus[0] + ', ' + i + ', ' + j);
  /* quelqu’un devant : jamais, à aucun niveau */
  ['assiste', 'normal', 'realiste'].forEach(function (niv) {
    var pire = 1e9, qui = '';
    IDS.forEach(function (id) {
      [30, 50, 70, 90].forEach(function (km) {
        [0, 1].forEach(function (pluie) {
          var v = C.creer(id, { vitesse: km / 3.6 }), m = sol({ mouille: pluie }), K = C.preparer(id), x = 1.35 * km / 3.6 * km / 3.6 / (2 * G * K.muMoy * (pluie ? 0.62 : 0.9)) + 6 + km / 3.6 * 0.3 + K.avant, r = { niveau: niv, devant: { distance: 0, vitesse: 0, genre: 'pieton' } }, j = { gaz: 1 };
          jouer(v, j, m, r, 14, function () { r.devant.distance = x + v.z - K.avant; if (r.devant.distance < pire) { pire = r.devant.distance; qui = id + ' à ' + km + (pluie ? ' sous la pluie' : ''); } });
        });
      });
    });
    check(niv + ' : gaz à fond vers un piéton, elle s’arrête seule avant lui', pire > 0.5, 'au plus près ' + f(pire, 2) + ' m (' + qui + ')');
  });
  v = C.creer('pitchoun', { vitesse: 14 }); r = { niveau: 'assiste', devant: { distance: 60, vitesse: 8 } }; d = 60; dv = 60;
  jouer(v, { gaz: 1 }, m, r, 25, function (t) { d = 60 + 8 * t + v.z; r.devant.distance = d; dv = Math.min(dv, d); });
  check('assisté : elle suit la voiture de devant sans la toucher', dv > 3 && Math.abs(v.vitesse - 8) < 1, 'au plus près ' + f(dv) + ' m, ' + f(v.vitesse * 3.6, 0) + ' km/h');
  /* une tôle que l’on ne ferait que frôler, dans une rue juste : pas de freinage de secours ; en plein devant, si. Ni pour une image ou deux, quand la trajectoire balaie une voiture */
  function devant(bord, eclair) {
    var v = C.creer('pitchoun', { vitesse: 11 }), D = { distance: 0, vitesse: 0, genre: 'auto', bord: bord }, r = { niveau: 'normal', devant: D }, n = 0, i = 0;
    jouer(v, { gaz: 0.3 }, m, r, 4, function () { var d = 22 + v.z; i++; if (eclair) { r.devant = i % 40 < 3 ? D : null; D.distance = 4; } else { D.distance = Math.max(0, d); if (d < -1) r.devant = null; } if (v.aides.urgence) n++; }); return { v: v.vitesse, n: n, reste: 22 + v.z };
  }
  o = devant(0.04); w = devant(0.9); d = devant(0.9, true);
  check('frôler n’est pas heurter : elle ne pile que si la voiture est vraiment sur sa route', o.v > 8 && w.reste > 0.3 && w.v < 1, 'frôlée : ' + f(o.v * 3.6, 0) + ' km/h ; en plein devant : arrêtée à ' + f(w.reste) + ' m');
  /* le doute d’un dixième de seconde ne se paie qu’à bonne allure : gaz tenus vers une auto arrêtée, sur le plat, on ne la pousse pas */
  [5, 11].forEach(function (V0) {
    var pire = 0, qui = '', touche = 0;
    IDS.forEach(function (id) {
      ['assiste', 'normal'].forEach(function (niv) {
        [0.3, 1].forEach(function (gaz) {
          var v = C.creer(id, { vitesse: V0 }), d0 = V0 * 0.4 + V0 * V0 / 11 + 6, D = { distance: 0, vitesse: 0, genre: 'auto', bord: 0.9 }, x = 0;
          jouer(v, { gaz: gaz }, m, { niveau: niv, devant: D }, 20, function () { D.distance = Math.max(0, d0 + v.z); if (d0 + v.z <= 0) { x = v.vitesse * 3.6; touche++; return false; } });
          if (x > pire) { pire = x; qui = id + ' en ' + niv; }
        });
      });
    });
    check('gaz tenus à ' + f(V0 * 3.6, 0) + ' km/h vers une auto arrêtée : elle s’arrête, et ne la pousse pas', pire < 1 && touche <= 4, touche + ' contacts sur 20, au pire à ' + f(pire) + ' km/h (' + qui + ')');
  });
  check('une voiture balayée une image ou deux par la trajectoire ne fait pas piler', d.n === 0 && d.v > 9, f(d.v * 3.6, 0) + ' km/h, ' + d.n + ' freinages');
  /* en réaliste, rien n’empêche de rentrer dans un mur : c’est le joueur qui conduit */
  v = C.creer('pitchoun', { vitesse: 14 }); r = { niveau: 'realiste', devant: { distance: 60, vitesse: 0, genre: 'auto' } }; jouer(v, { gaz: 1 }, m, r, 3, function () { r.devant.distance = Math.max(0, 60 + v.z); }); check('réaliste : seules les personnes déclenchent le freinage d’urgence', v.vitesse > 14 && !v.aides.urgence);
});

/* ================================================================== les routes */
var ROUTES = {
  epingles: [[{ l: 120 }, { r: -9, a: 170, p: 0.08 }, { l: 90 }, { r: 9.5, a: 170 }, { l: 60 }, { r: -10, a: 175 }, { l: 80 }, { r: 12, a: 160 }, { l: 60 }], { adoucir: 3 }],
  enchainements: [[{ l: 120 }, { r: 80, a: 60 }, { l: 60 }, { r: -70, a: 80 }, { l: 50 }, { r: 60, a: 90 }, { l: 80 }, { r: -45, a: 100 }, { l: 100 }], {}],
  descente: [[{ l: 100, p: -0.09 }, { r: 40, a: 80 }, { l: 40 }, { r: -30, a: 110 }, { l: 70 }, { r: 25, a: 90 }, { l: 20 }, { r: -25, a: 90 }, { l: 120 }, { r: -10, a: 170 }, { l: 80 }, { r: 50, a: 60 }, { l: 60 }], { adoucir: 4 }]
};
function faire(n, plus) { var o = {}, c; for (c in ROUTES[n][1]) o[c] = ROUTES[n][1][c]; for (c in plus || {}) o[c] = plus[c]; return PV.route(ROUTES[n][0], o); }
var gite = { max: 0, ou: '' };
function essais(ids, noms, graines, o) {
  if (vite) graines = graines.slice(0, 1);
  var b = { n: 0, finis: 0, chocs: 0, pire: 0, dehors: 0, ecart: 0, angle: 0, temps: 0, note: '' }, x, c, q;
  ids.forEach(function (id) { noms.forEach(function (n) { var R = faire(n, o.route); graines.forEach(function (g) {
    q = { conduite: C, id: id, route: R, pilote: o.pilote, graine: g, inclinaison: I, reglages: {}, duree: 260 };
    for (c in o.reglages) q.reglages[c] = o.reglages[c];
    x = PV.rouler(q); b.n++; if (x.fini) b.finis++; else b.note += ' ' + id + '/' + n + '/' + g + ' arrêté à ' + f(x.q, 0) + ' m';
    b.chocs += x.chocs; if (x.pire > b.pire) { b.pire = x.pire; b.ou = id + ', ' + n; } if (x.giteMax > gite.max) { gite.max = x.giteMax; gite.ou = id + ', ' + n + ', ' + o.pilote; } b.dehors += x.dehors; b.ecart += x.ecart; b.angle += x.effort.angle; b.temps += x.temps;
    if (seule) console.log('       ' + [id, n, g, x.fini ? 'fini' : 'NON', f(x.temps) + ' s', x.chocs + ' chocs (' + f(x.pire) + ')', 'dehors ' + f(x.dehors) + ' s', 'écart ' + f(x.ecart, 2), f(x.vmax * 3.6, 0) + ' km/h', f(x.alatMax, 2) + ' g', 'dérive ' + f(x.deriveMax, 0) + '°'].join('  '));
  }); }); });
  b.ecart /= b.n; b.angle /= b.n; b.par = b.chocs / b.n;
  b.dit = b.finis + '/' + b.n + ' finis, ' + f(b.par) + ' frottement par route (le plus fort ' + f(b.pire) + ' m/s' + (b.ou ? ', ' + b.ou : '') + '), ' + f(b.dehors) + ' s hors chaussée, écart moyen ' + f(b.ecart, 2) + ' m, main à ' + f(b.angle, 0) + '°' + b.note;
  return b;
}
partie('pilotes', function () {
  var noms = Object.keys(ROUTES), b, c;
  b = essais(IDS, noms, [1, 2, 3], { pilote: 'debutant', reglages: { niveau: 'assiste' } });
  check('débutant, assisté : il finit partout, et tient sa voie', b.finis === b.n && b.par < 1.5 && b.pire < 3 && b.dehors < 0.02 * b.temps && b.ecart < 0.4, b.dit);
  c = essais(IDS, noms, [1, 2], { pilote: 'debutant', reglages: { niveau: 'normal' } });
  check('l’assistance sert à quelque chose : le même débutant en « normal » touche bien plus', c.par > 2 * b.par && c.finis === c.n, c.dit);
  b = essais(IDS, noms, [1, 2, 3], { pilote: 'enfant', reglages: { niveau: 'assiste' } });
  check('enfant, pouce à fond, assisté : il finit partout', b.finis === b.n && b.pire < 4.5 && b.ecart < 0.5, b.dit);
  b = essais(IDS, noms, [1, 2], { pilote: 'enfant', reglages: { niveau: 'assiste', autoGaz: true } });
  check('enfant, « Je ne fais que tourner » : il finit partout', b.finis === b.n && b.pire < 4.5 && b.ecart < 0.5, b.dit);
  b = essais(IDS, noms, [1, 2, 3], { pilote: 'bon', reglages: { niveau: 'realiste' } });
  check('bon joueur, réaliste : les cinq voitures restent pilotables', b.finis >= b.n - 1 && b.par < 5, b.dit);
  b = essais(IDS, noms, [1, 2], { pilote: 'moyen', reglages: { niveau: 'normal' } });
  check('joueur moyen, normal', b.finis >= b.n - 1 && b.par < 7, b.dit);
  b = essais(IDS, ['enchainements', 'descente'], [1, 2], { pilote: 'debutant', reglages: { niveau: 'assiste' }, route: { mouille: 1 } });
  check('débutant, assisté, sous la pluie', b.finis === b.n && b.par < 2 && b.pire < 3.5, b.dit);
  /* suiveur naïf, gaz à fond : l’épingle de 9 m */
  IDS.forEach(function (id) {
    var R = PV.route([{ l: 150 }, { r: -9, a: 180 }, { l: 80 }], { adoucir: 3, demi: 3 }), P = R.parcours, s = {}, k = {}, a = {}, ch = 0, v = PV.rouler({ conduite: C, id: id, route: R, pilote: 'bon', reglages: { niveau: 'assiste' }, duree: 90, joueur: function (v, t, j) {
      P.proche(v.x, v.z, v.y, s, k); P.lire(Math.min(P.long, s.q + 3 + v.vitesse * 0.7), a); var x = a.x - a.tz * 1.5 - v.x, z = a.z + a.tx * 1.5 - v.z, e = Math.atan2(x, -z) - v.cap * Math.PI / 180; e = Math.atan2(Math.sin(e), Math.cos(e));
      return { direction: Math.max(-1, Math.min(1, e * 2.2)), gaz: 1 };
    } });
    check(id + ' : l’épingle de 9 m, gaz à fond, suiveur naïf', v.fini && v.pire < 1.0, v.chocs + ' choc, ' + f(v.temps) + ' s');
  });
  check('sur aucune de ces routes, aucune voiture ne se couche, même la fourgonnette contre un muret', gite.max < 20, 'gîte la plus forte ' + f(gite.max, 0) + '° (' + gite.ou + ')');
});

partie('Le guide de voie laisse la main', function () {
  /* un geste tenu trois secondes, au volant d'une petite voiture en « Assistée » : le déport par rapport au milieu de la voie, image par image */
  function tient(dir, rayon, kmh) {
    var R = PV.route(rayon ? [{ l: 60 }, { l: 200, r: rayon }] : [{ l: 900 }], { demi: 3, bord: 0.8, murs: false, limite: 130 }), P = R.parcours, q = rayon ? 75 : 30, d = P.lire(q, {}), w = P.voie(q).d, L = [], S = {}, k = {}, t,
      v = C.creer('pitchoun', { x: d.x - d.tz * w, y: d.y, z: d.z + d.tx * w, cap: d.cap, vitesse: kmh / 3.6, graine: 1 }), r = { niveau: 'assiste', parcours: P, autoGaz: true, vitesse: kmh / 3.6, limite: false, boite: 'auto' }, j = { direction: 0, gaz: 0, freins: 0 };
    for (t = 0; t < 3; t += DT) { j.direction = dir * Math.min(1, t / 0.25); C.pas(v, C.aider(v, j, R.milieu, r), R.milieu, DT); P.proche(v.x, v.z, v.y, S, k); L.push(S.d - w); }
    return L;
  }
  var A = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5].map(function (d) { return tient(d, 0, 50); }), F = A.map(function (l) { return l[l.length - 1]; }), petit = 9, grand = 0, i;
  for (i = 1; i < F.length; i++) { petit = Math.min(petit, F[i] - F[i - 1]); grand = Math.max(grand, F[i] - F[i - 1]); }
  check('chaque degré de plus compte : ni palier, ni marche', petit > 0.08 && grand < 1.5, F.map(function (x) { return f(x, 2); }).join(' '));
  check('un geste discret décale la voiture d’un demi-mètre, et elle y reste', F[2] > 0.25 && F[4] > 0.45 && F[4] < 1, f(F[2], 2) + ' et ' + f(F[4], 2) + ' m');
  check('la voiture part tout de suite du côté où l’on penche, et n’en revient pas', A.slice(1).every(function (l) { return l.slice(24).every(function (x) { return x > 0; }); }));
  F = [-0.7, -0.5, -0.3, -0.15, 0, 0.15, 0.3, 0.5, 0.7].map(function (d) { var l = tient(d, 60, 40); return l[l.length - 1]; });
  check('en virage aussi, d’un côté comme de l’autre', F.every(function (x, i) { return !i || x - F[i - 1] > 0.1; }) && Math.abs(F[4]) < 0.3 && F[1] < -1.5 && F[7] > 1.5, F.map(function (x) { return f(x, 2); }).join(' '));
});

partie('Le neutre du téléphone après une pause', function () {
  /* la main tourne le volant de a degrés pendant s secondes */
  function main(n, t0, s, a) { var E = {}, L = {}, t; for (t = t0; t < t0 + s; t += DT) { PV.capteur(a, E); n.mesure(E.beta, E.gamma, 90, t); n.lire(t, L); } return { t: t, d: L.direction }; }
  function neuf() { return I.creer({ type: 'voiture', reglages: { avion: 'voiture', assistance: 'assiste', sensibilite: 1 } }); }
  var n = neuf(), x = main(n, 0, 2, 0), y;
  x = main(n, x.t, 2, 24); n.garder(35); y = main(n, x.t + 5, 2, 24);
  check('pause en plein virage : la main n’a pas bougé, l’ordre non plus', x.d > 0.3 && Math.abs(y.d - x.d) < 0.03, f(x.d, 2) + ' puis ' + f(y.d, 2));
  y = main(n, y.t, 2, 0); check('et la main droite redonne tout droit', Math.abs(y.d) < 0.03, f(y.d, 2));
  n = neuf(); x = main(n, 0, 2, 0); x = main(n, x.t, 2, 24); n.reprendre(); y = main(n, x.t + 5, 2, 24);
  check('sans cela, le virage deviendrait le tout droit', Math.abs(y.d) < 0.05, f(y.d, 2));
  n = neuf(); x = main(n, 0, 2, 0); n.garder(35); y = main(n, x.t + 5, 3, 50);
  check('téléphone repris d’une tout autre façon : nouveau neutre', Math.abs(y.d) < 0.05, f(y.d, 2));
});

/* ================================================================== le secteur d’essai, sur les vraies routes de GG.sim.route */
partie('corniche', function () {
  var E, Rt, r, P, m, R;
  try { E = require('./outils/corniche-essai.js'); Rt = require(path.join(racine, 'js/sim/voiture-route.js')); Rt = Rt && Rt.creer ? Rt : (globalThis.GG && globalThis.GG.sim && globalThis.GG.sim.route); r = Rt.creer(E.reseau, E.index); Object.keys(E.secteurs).forEach(function (c) { r.poser(c, E.secteurs[c].s, E.secteurs[c].b); }); P = r.itineraire('essai'); } catch (e) { console.log('  (jeu d’essai ou GG.sim.route absents : partie sautée — ' + e.message + ')'); return; }
  m = { sol: r.sol, contacts: r.contacts, mouille: 0, t: 0 }; R = { parcours: P, milieu: m, long: P.long };
  IDS.forEach(function (id) {
    var b = PV.rouler({ conduite: C, id: id, route: R, pilote: 'enfant', graine: 2, inclinaison: I, reglages: { niveau: 'assiste', autoGaz: true }, duree: 900, joueur: function (v, t, j) { j.gaz = 0; j.freins = 0; return j; } });
    check(id + ' : le parcours d’essai entier sans toucher aux pédales', b.fini && b.pire < 3, f(b.temps, 0) + ' s, ' + b.chocs + ' frottements (' + f(b.pire) + ')' + (b.fini ? '' : ', arrêté à ' + f(b.q, 0) + ' sur ' + f(P.long, 0) + ' m'));
  });
  IDS.forEach(function (id) {
    var b = PV.rouler({ conduite: C, id: id, route: R, pilote: 'bon', graine: 1, inclinaison: I, reglages: { niveau: 'realiste' }, duree: 900, replacer: true });
    check(id + ' : le bon joueur finit en réaliste', b.fini && b.replaces < 3, b.replaces + ' remise sur la route, ' + f(b.temps, 0) + ' s, ' + f(b.vmoy * 3.6, 0) + ' km/h de moyenne, ' + b.chocs + ' frottements (' + f(b.pire) + ')');
  });
  /* 130 km/h : ni tonneau, ni envol */
  IDS.forEach(function (id) {
    var roul = 0, haut = 0, n = 0, s = {}, bon = true;
    [0.05, 0.3, 0.55, 0.8].forEach(function (part) {
      var a = P.lire(part * P.long, {}), v = C.creer(id, { x: a.x - a.tz * 1.5, y: a.y, z: a.z + a.tx * 1.5, cap: a.cap, vitesse: 130 / 3.6 }), i;
      for (i = 0; i < 480; i++) { C.pas(v, C.aider(v, { gaz: 1, direction: 0 }, m, { niveau: 'normal' }), m, DT); v.evenements.length = 0; r.sol(v.x, v.z, v.y + 1, s, { }); roul = Math.max(roul, Math.abs(v.roulis)); haut = Math.max(haut, v.y - s.y); if (!fini(v)) bon = false; n++; }
    });
    check(id + ' : à 130 km/h dans le décor, ni tonneau ni envol', bon && roul < 50 && haut < 4, 'roulis ' + f(roul, 0) + '°, hauteur ' + f(haut) + ' m');
  });
});

/* ================================================================== coût */
partie('cout', function () {
  var R = faire('enchainements'), v = C.creer('nacre', { x: 1.4, z: -2, y: 100, vitesse: 12 }), best = 1e9, k, i, t, j = { direction: 0, gaz: 0.5 }, r = { niveau: 'assiste', parcours: R.parcours };
  for (k = 0; k < 8; k++) { C.replacer(v, { x: 1.4, y: 100, z: -2, cap: 0, vitesse: 12 }); t = process.hrtime(); for (i = 0; i < 600; i++) { C.pas(v, C.aider(v, j, R.milieu, r), R.milieu, DT); v.evenements.length = 0; } t = process.hrtime(t); best = Math.min(best, (t[0] * 1000 + t[1] / 1e6) / 600); }
  check('calcul d’une image (16,7 ms de jeu, sol et murs compris)', best < 0.6, f(best, 3) + ' ms');
});

/* ================================================================== le fichier lui-même */
partie('fichier', function () {
  var s = fs.readFileSync(path.join(racine, 'js/sim/voiture-conduite.js'), 'utf8'), nu = s.replace(/\/\*[\s\S]*?\*\//g, '');
  check('pur calcul : ni document, ni window, ni tirage au hasard, ni horloge', !/\bdocument\b|\bwindow\b|Math\.random|Date\.now|performance/.test(nu));
  check('ES5 : ni let, ni const, ni flèche, ni Math.hypot', !/\blet\s|\bconst\s|=>|Math\.(hypot|sign|trunc|imul)/.test(nu));
});

console.log('\n' + (rates ? rates + ' ÉCHEC' + (rates > 1 ? 'S' : '') + ' sur ' : 'Tout est bon : ') + faits + ' contrôles');
process.exit(rates ? 1 : 0);
