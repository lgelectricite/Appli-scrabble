/*
 * Crampons : la conduite des quads et des buggys (js/sim/quad-physique.js), sur le sol d’essai de js/sim/quad-sol.js.
 * Ce que le cahier exige (docs/JEU-QUAD.md, § 5.3), et tout ce qui trahirait une simulation bâclée : un véhicule qui tremble à l’arrêt, de l’énergie qui
 * sort de nulle part, une roue qui traverse une marche, un différentiel qui aide sans raison, un résultat qui dépend de la cadence des images.
 * Puis les aides : un joueur brutal, gaz à fond et guidon d’une butée à l’autre, tient-il sur ses roues ?
 *   node tests/test_quad_physique.js            tout (deux minutes de calcul)
 *   node tests/test_quad_physique.js marche     une seule partie
 */
'use strict';
var path = require('path'), fs = require('fs'), vm = require('vm');
var racine = path.join(__dirname, '..');
var QS = require(path.join(racine, 'js/sim/quad-sol.js')), QP = require(path.join(racine, 'js/sim/quad-physique.js'));

var rates = 0, faits = 0, seule = process.argv[2] || '';
function check(n, c, e) { faits++; if (!c) rates++; console.log((c ? '  OK  ' : '  FAIL ') + n + (e !== undefined ? ' : ' + e : '')); }
function calcul() { var u = process.cpuUsage(); return (u.user + u.system) / 1e6; }                               /* secondes de processeur : la machine peut avoir autre chose à faire */
/* Vitesse : ces essais gardent l’entrée de la mise en ligne, et les machines de GitHub ne sont ni aussi rapides ni aussi calmes que la nôtre. On vise un temps, on le dit s’il est
   dépassé ; on ne refuse que ce qui trahirait une vraie faute (plusieurs fois le temps visé). */
function lent(x, vise) { return x < vise ? '' : ' ; LENT : ' + vise + ' visé'; }
function partie(nom, f) { if (seule && nom.indexOf(seule) !== 0) return; var t = calcul(); console.log('\n' + nom); f(); console.log('  (' + (calcul() - t).toFixed(1) + ' s de calcul)'); }
function f(x, d) { return typeof x === 'number' ? x.toFixed(d === undefined ? 1 : d) : String(x); }
var N = QS.N, IDS = Object.keys(QP.VEHICULES), DT = 1 / 60, G = 9.81, RAD = Math.PI / 180;
function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
function tangente(pente) { return Math.tan(pente * RAD); }
function montee(pente) { var t = tangente(pente); return function (x, z) { return -z * t; }; }                  /* on monte vers le nord */
function devers(pente) { var t = tangente(pente); return function (x) { return -x * t; }; }                       /* l’aval est à droite */
function terrain(nature, hauteur, o) { var r = { nature: nature, hauteur: hauteur }, k; for (k in o || {}) r[k] = o[k]; return QS.essai(r); }
function ordres(o) {
  var r = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: false }, k;
  for (k in o || {}) r[k] = o[k];
  if (r.mode === 'bloque' && !(o && o.blocageAr === false)) r.blocageAr = true;
  return r;
}
/* o : des ordres, ou une fonction qui les donne ; chaque(v, t) rend false pour arrêter. Rend le temps passé */
function rouler(v, o, duree, chaque, ips) {
  var n = Math.round(duree * (ips || 60)), dt = 1 / (ips || 60), i;
  for (i = 0; i < n; i++) { QP.pas(v, typeof o === 'function' ? o(v, i * dt) : o, dt); if (chaque && chaque(v, (i + 1) * dt) === false) return (i + 1) * dt; }
  return n * dt;
}
function cap(v) { return v.cap > 180 ? v.cap - 360 : v.cap; }
function allure(v) { return Math.sqrt(v.v.x * v.v.x + v.v.y * v.v.y + v.v.z * v.v.z); }
function agite(v) { return allure(v) + Math.sqrt(v.w.x * v.w.x + v.w.y * v.w.y + v.w.z * v.w.z); }
function quatre(id) { return QP.VEHICULES[id].motrices === '4'; }
function note(l) { return function (v) { v.evenements.forEach(function (e) { l.push(e.t); }); }; }
function fini(v) {
  var l = [v.x, v.y, v.z, v.q.x, v.q.y, v.q.z, v.q.w, v.v.x, v.v.y, v.v.z, v.w.x, v.w.y, v.w.z, v.vitesse, v.cap, v.tangage, v.roulis, v.auSol, v.air, v.retourne, v.effort, v.moteur.tours, v.moteur.regime, v.moteur.charge, v.moteur.noye, v.boite.ratio, v.pilote.avant, v.pilote.cote, v.pilote.apied || 0, v.eau.profondeur, v.eau.flotte, v.allure, v.racle];
  v.roues.forEach(function (r) { l.push(r.x, r.y, r.z, r.course, r.braquage, r.angle, r.omega, r.charge, r.glisse, r.derive, r.enfonce, r.moteur, r.patine, r.nx, r.ny, r.nz, r.eau); });
  return l.every(function (x) { return typeof x === 'number' && isFinite(x); });
}
/* un conducteur posé : il tient une allure au pas, dose ses gaz, retient au frein tant que le moteur ne porte pas, rend la main quand le nez se lève */
function auPas(id, vc) {
  var F = QP.VEHICULES[id], R = F.axe[1], poids = (F.masse + F.pilote) * G, cumul = 0.12;
  return function (v, o) {
    var r = v.roues, w = Math.max(r[2].omega, r[3].omega, o.mode === '2rm' ? -99 : Math.max(r[0].omega, r[1].omega)) * R, e = borne(vc - w, -2, 0.8), c = r[0].moteur + r[1].moteur + r[2].moteur + r[3].moteur;
    cumul = borne(cumul + e * 0.35 * DT, 0, 1); o.gaz = borne(cumul + 0.22 * e, 0, 1);
    if (v.w.x > 0.10 && r[0].charge + r[1].charge < 0.06 * poids) { o.gaz *= Math.max(0, 1 - v.w.x * 2.5); cumul = Math.max(0, cumul - 0.6 * DT); }
    o.freins = v.vitesse < 0.03 && v.vitesse > -3 && o.gaz < 0.95 && c < R * poids * Math.sin(Math.max(0, v.tangage) * RAD) ? 1 : 0;
    return o;
  };
}
/* il garde sa ligne, x = 0 et cap au nord */
function droit(v, o) { o.direction = borne(-0.5 * v.x - 0.05 * cap(v), -1, 1); return o; }

/* ================================================================== le fichier lui-même */
partie('fichier', function () {
  var s = fs.readFileSync(path.join(racine, 'js/sim/quad-physique.js'), 'utf8'), nu = s.replace(/\/\*[\s\S]*?\*\//g, ''), bac = vm.createContext({});
  check('pur calcul : ni document, ni window, ni tirage au hasard, ni horloge', !/\bdocument\b|\bwindow\b|Math\.random|Date\.now|performance|setTimeout/.test(nu));
  check('ES5 : ni let, ni const, ni flèche, ni Math.hypot', !/\blet\s|\bconst\s|=>|\bclass\s|Math\.(hypot|sign|trunc|imul|cbrt)/.test(nu));
  check('moins de 200 Ko', s.length < 200e3, f(s.length / 1024, 0) + ' Ko');
  vm.runInContext(fs.readFileSync(path.join(racine, 'js/sim/quad-sol.js'), 'utf8'), bac); vm.runInContext(s, bac);
  check('se charge comme une simple balise, sans module', vm.runInContext('var v = GG.sim.quadPhysique.creer("sanglier", GG.sim.quadSol.essai({}), {x: 0, z: 0}); GG.sim.quadPhysique.pas(v, {gaz: 0.5}, 0.1); v.moteur.tours > 1000', bac) === true);
  ['VEHICULES', 'preparer', 'creer', 'aider', 'pas', 'replacer', 'redresser', 'immobiliser', 'accrocher', 'decrocher', 'energie'].forEach(function (k) { if (!QP[k]) check('interface : ' + k, false); });
});

/* ================================================================== les fiches : la table du cahier, et ce que le véhicule posé en fait */
var FICHES = {
  sanglier: { masse: 350, essieux: [-0.650, 0.650], voies: [0.475, 0.465], rayon: [0.330, 0.330], largeur: [0.205, 0.255], jante: 0.305, axe: [0.318, 0.318], gabarit: { l: 2.12, L: 1.20, h: 1.22 }, garde: 0.29, debattement: { av: [0.14, 0.10], ar: [0.15, 0.10] }, vmax: 120, vmaxL: 45, kW: 60, assise: { x: 0, y: 0.90, z: 0.20 }, poignees: { x: 0.36, y: 1.16, z: -0.22 }, pieds: { x: 0.38, y: 0.40, z: 0.02 } },
  grillon: { masse: 200, essieux: [-0.570, 0.570], voies: [0.400, 0.390], rayon: [0.280, 0.278], largeur: [0.180, 0.250], jante: 0.254, axe: [0.270, 0.270], gabarit: { l: 1.78, L: 1.02, h: 1.10 }, garde: 0.21, debattement: { av: [0.09, 0.06], ar: [0.10, 0.06] }, vmax: 80, vmaxL: 0, kW: 27, assise: { x: 0, y: 0.80, z: 0.18 }, poignees: { x: 0.34, y: 1.03, z: -0.20 }, pieds: { x: 0.34, y: 0.33, z: 0.02 } },
  sauterelle: { masse: 178, essieux: [-0.635, 0.635], voies: [0.510, 0.470], rayon: [0.267, 0.254], largeur: [0.180, 0.260], jante: 0.254, axe: [0.258, 0.245], gabarit: { l: 1.85, L: 1.24, h: 1.10 }, garde: 0.25, debattement: { av: [0.16, 0.09], ar: [0.17, 0.10] }, vmax: 130, vmaxL: 0, kW: 48, assise: { x: 0, y: 0.81, z: 0.20 }, poignees: { x: 0.37, y: 1.05, z: -0.24 }, pieds: { x: 0.36, y: 0.32, z: 0.04 } },
  tarasque: { masse: 690, essieux: [-1.145, 1.145], voies: [0.695, 0.690], rayon: [0.381, 0.381], largeur: [0.250, 0.275], jante: 0.356, axe: [0.368, 0.368], gabarit: { l: 3.10, L: 1.66, h: 1.83 }, garde: 0.36, debattement: { av: [0.26, 0.18], ar: [0.28, 0.18] }, vmax: 140, vmaxL: 48, kW: 135, assise: { x: 0.34, y: 0.62, z: 0.22 }, poignees: { x: -0.34, y: 0.95, z: -0.24 }, pieds: { x: -0.34, y: 0.42, z: -0.68 } }
};
partie('fiches', function () {
  check('quatre véhicules', IDS.join() === 'sanglier,grillon,sauterelle,tarasque', IDS.join());
  IDS.forEach(function (id) {
    var F = QP.VEHICULES[id], T = FICHES[id], faux = [], k, v = QP.creer(id, terrain(N.calcaire), { x: 0, z: 0 }), p = 0, kW = 0, ecart = 0;
    for (k in T) if (k !== 'kW' && JSON.stringify(F[k]) !== JSON.stringify(T[k])) faux.push(k + ' ' + JSON.stringify(F[k]));
    check(id + ' : les cotes sont celles du cahier', !faux.length, faux.join(', ') || F.nom);
    F.moteur.couple.forEach(function (c) { kW = Math.max(kW, c[0] * Math.PI / 30 * c[1] / 1000); });
    rouler(v, ordres({ freins: 1 }), 2);
    v.roues.forEach(function (r, i) { p += r.charge; ecart = Math.max(ecart, Math.abs(r.y - T.axe[i >> 1]), Math.abs(r.z - T.essieux[i >> 1]), Math.abs(Math.abs(r.x) - T.voies[i >> 1])); });
    check(id + ' : posé, ses roues tombent où la fiche les met', ecart < 0.004 && Math.abs(v.tangage) < 0.3 && Math.abs(v.roulis) < 0.2, 'à ' + f(ecart * 1000) + ' mm près, tangage ' + f(v.tangage, 2) + '°');
    check(id + ' : il pèse son poids, le moteur a sa puissance', Math.abs(p / G - T.masse - 78) < 1 && Math.abs(kW / T.kW - 1) < 0.08, f(p / G, 0) + ' kg avec le pilote, ' + f(kW, 0) + ' kW, ' + f((v.roues[0].charge + v.roues[1].charge) / p * 100, 0) + ' % sur l’avant');
  });
  /* une pierre sous le ventre, au pas, entre les roues : plus basse que la garde au sol elle passe, plus haute elle touche */
  IDS.forEach(function (id) {
    var g = FICHES[id].garde, r = [g - 0.035, g + 0.045].map(function (h) {
      var v = QP.creer(id, terrain(N.calcaire, null, { objets: [{ genre: 'dome', x: 0, z: -2.5, cap: 0, a: 0.22, b: h, c: 0.22, nature: N.calcaire }] }), { x: 0, z: 0 }), l = [], P = auPas(id, 1), o = ordres({ mode: quatre(id) ? '4rm' : '2rm' }), racle = 0;
      rouler(v, function (v) { return P(v, o); }, 7, function (v) { note(l)(v); racle = Math.max(racle, v.racle); return v.z > -4.5; });
      return l.indexOf('touche') >= 0 || racle > 0.02;
    });
    check(id + ' : garde au sol de ' + f(g * 100, 0) + ' cm', !r[0] && r[1], 'pierre de ' + f(g * 100 - 3.5) + ' cm ' + (r[0] ? 'touchée' : 'passée') + ', de ' + f(g * 100 + 4.5) + ' cm ' + (r[1] ? 'touchée' : 'passée'));
  });
});

/* ================================================================== posé, il ne bouge plus */
partie('repos', function () {
  function tenu(id, nature, h, o, capD, duree) {
    var v = QP.creer(id, terrain(nature, h), { x: 0, z: 0, cap: capD || 0 }), x, y, z, m = 0;
    rouler(v, o, 1); x = v.x; y = v.y; z = v.z;
    rouler(v, o, duree, function (v, t) { if (t > 3) m = Math.max(m, agite(v)); });                /* il se cale sur ses ressorts, puis plus rien */
    return { mm: Math.sqrt((v.x - x) * (v.x - x) + (v.y - y) * (v.y - y) + (v.z - z) * (v.z - z)) * 1000, agite: m, v: v };
  }
  IDS.forEach(function (id) {
    var a = tenu(id, N.terre, null, ordres({ freins: 1 }), 0, id === 'sanglier' ? 10 : 5), b = tenu(id, N.calcaire, null, null, 0, 4);
    check(id + ' : sur le plat, freins serrés, ou laissé seul', a.mm < 1 && b.mm < 1 && a.agite < 0.002 && b.agite < 0.002, 'dérive ' + f(a.mm, 2) + ' et ' + f(b.mm, 2) + ' mm, vitesse la plus forte ' + f(Math.max(a.agite, b.agite) * 1000, 2) + ' mm/s');
  });
  IDS.forEach(function (id) {
    var l = [], ok = true;
    [['nez en haut', montee(30), 0], ['nez en bas', montee(30), 180], ['en travers', devers(30), 0]].forEach(function (c, i) {
      var r; if (i === 2 && !quatre(id)) return;                                  /* les deux petits, hauts et étroits, se couchent avant */
      r = tenu(id, N.terre, c[1], ordres({ freins: 1 }), c[2], i || id !== 'sanglier' ? 5 : 10); if (r.mm >= 10 || r.agite > 0.006 || r.v.retourne) ok = false; l.push(c[0] + ' ' + f(r.mm, 1) + ' mm');
    });
    check(id + ' : frein serré dans une pente de 30°', ok, l.join(', '));
  });
});

/* ================================================================== l’énergie : sans moteur, elle ne monte jamais */
partie('energie', function () {
  function couper(v) { v._s.vivant = false; v._s.relance = 0; }                      /* moteur calé, et qui ne redémarre pas */
  IDS.forEach(function (id) {
    var v = QP.creer(id, terrain(N.calcaire), { x: 0, z: 0 }), S = v._s, E, bas, monte = 0, E0, o = ordres({ neutre: true });
    S.gy += 1; S.vz = -4; S.wx = 0.4; S.wz = 0.3; couper(v); S.wm = 0;
    E0 = bas = QP.energie(v);
    rouler(v, function (v) { couper(v); return o; }, 5, function (v) { E = QP.energie(v); monte = Math.max(monte, E - bas); bas = Math.min(bas, E); });
    check(id + ' : lâché de un mètre, de travers', monte < 15 && E < E0 && Math.abs(v.roulis) < 2, f((E0 - E) / 1000) + ' kJ perdus, pire remontée ' + f(monte) + ' J');
  });
  IDS.forEach(function (id) {
    var v = QP.creer(id, terrain(N.terre), { x: 0, z: 0 }), S = v._s, E, E0, pire = 0;
    S.gy += 80; S.vz = -20; S.wx = 10; S.wy = 6; S.wz = 4; S.pilote = false; couper(v);
    rouler(v, ordres({ neutre: true }), 0.3); E0 = QP.energie(v);
    rouler(v, function (v) { couper(v); return ordres({ neutre: true }); }, 2.5, function (v) { E = QP.energie(v); pire = Math.max(pire, E - E0); });
    check(id + ' : en plein vol, tournoyant à deux tours par seconde', pire < E0 * 0.002, 'écart ' + f(pire, 0) + ' J sur ' + f(E0 / 1000, 0) + ' kJ');
  });
  /* une cuvette : il va, il revient, un peu moins haut à chaque fois ; et il roule, il ne colle pas */
  ['sanglier'].forEach(function (id) {
    var v = QP.creer(id, terrain(N.goudron, function (x, z) { return 0.02 * z * z / (1 + 0.004 * z * z); }), { x: 0, z: -14 }), sommets = [14], avant = v.z, sens = 1, ok = true;
    rouler(v, function (v) { couper(v); return ordres({ neutre: true }); }, 24, function (v) { var d = v.z - avant; if (d * sens < -1e-5) { sommets.push(Math.abs(avant)); sens = -sens; } avant = v.z; });
    sommets.forEach(function (s, i) { if (i && s > sommets[i - 1] + 0.005) ok = false; });
    check(id + ' : au point mort dans une cuvette', ok && sommets[1] > 8 && Math.abs(v.x) < 0.5, 'lâché à 14 m du fond, il remonte à ' + sommets.slice(1, 5).map(function (s) { return f(s); }).join(', ') + ' m');
  });
  /* il dévale en tonneaux : d’un vol au suivant, jamais plus d’énergie */
  IDS.forEach(function (id) {
    var v = QP.creer(id, terrain(N.terre, devers(36)), { x: 0, z: 0, cap: 45, vitesse: 5 }), S = v._s, E, bas = 1e9, pire = 0, vmax = 0, vols = 0, avant = false;
    rouler(v, function (v) { couper(v); return ordres({ neutre: true, direction: -0.6 }); }, 6, function (v) {
      vmax = Math.max(vmax, allure(v)); if (S.auSol || S.appuiC > 0) { avant = false; return; }
      E = QP.energie(v); if (!avant) vols++; avant = true; pire = Math.max(pire, E - bas); bas = Math.min(bas, E);
    });
    check(id + ' : dévalant une pente de 36°', pire < 0.004 * S.K.M * vmax * vmax / 2 + 20, vols + ' vols, jusqu’à ' + f(vmax * 3.6, 0) + ' km/h, pire remontée d’un vol à l’autre ' + f(pire, 0) + ' J sur ' + f(S.K.M * vmax * vmax / 2000, 0) + ' kJ');
  });
});

/* ================================================================== les vitesses de la fiche */
partie('vitesses', function () {
  IDS.forEach(function (id) {
    var F = QP.VEHICULES[id], l = [], ok = true;
    [['H', F.vmax], ['L', F.vmaxL]].forEach(function (c) {
      var v, vm = 0, o = ordres({ gaz: 1, gamme: c[0], mode: c[0] === 'L' ? '4rm' : '2rm' }); if (!c[1]) return;
      v = QP.creer(id, terrain(N.goudron), { x: 0, z: 0, vitesse: c[0] === 'L' ? 0 : 0.95 * c[1] / 3.6 });
      rouler(v, function (v) { return droit(v, o); }, 9, function (v, t) { if (t > 8) vm += v.vitesse * 3.6 * DT; });
      l.push(f(vm, 0) + ' km/h' + (c[0] === 'L' ? ' en courte' : '')); if (Math.abs(vm / c[1] - 1) > 0.06 || Math.abs(v.x) > 2) ok = false;
    });
    check(id + ' : vitesse maximale, ' + F.vmax + (F.vmaxL ? ' et ' + F.vmaxL : '') + ' km/h à 6 % près', ok, l.join(', '));
  });
  function lance(id, mode, nature) {
    var v = QP.creer(id, terrain(nature), { x: 0, z: 0 }), A = null, j = ordres({ mode: mode }), R = { niveau: 'assiste' };
    return rouler(v, function (v, t) { j.gaz = t < 0.5 ? 0 : 1; return (A = QP.aider(v, j, R, DT, A)); }, 12, function (v) { return v.vitesse < 50 / 3.6; }) - 0.5;
  }
  var a = lance('sanglier', '2rm', N.terre), b = lance('sanglier', '4rm', N.terre), c = lance('grillon', '2rm', N.terre), d = lance('tarasque', '4rm', N.terre);
  check('Sanglier, 0 à 50 km/h sur la terre en deux roues motrices : de 2 à 3,2 s', a > 2 && a < 3.2, f(a, 2) + ' s ; en quatre roues motrices ' + f(b, 2) + ' s');
  check('à quatre roues motrices il part plus vite ; le petit quad est derrière, le buggy devant', b < a - 0.04 && c > b + 0.4 && d < b - 0.2, 'Grillon ' + f(c, 2) + ' s, Tarasque ' + f(d, 2) + ' s');
  IDS.forEach(function (id) {
    var v = QP.creer(id, terrain(N.terre), { x: 0, z: 0, vitesse: 50 / 3.6 }), z;
    rouler(v, ordres({ gaz: 0.15 }), 0.3); z = v.z; var v0 = v.vitesse;
    rouler(v, ordres({ freins: 1 }), 8, function (v) { return v.vitesse > 0.05; });
    var m = (z - v.z) * Math.pow(50 / 3.6 / v0, 2);
    check(id + ' : arrêt depuis 50 km/h sur la terre, de 14 à 21 m, tout droit', m > 14 && m < 21 && Math.abs(v.x) < 1 && Math.abs(cap(v)) < 8, f(m) + ' m, cap ' + f(cap(v), 1) + '°');
  });
});

/* ================================================================== les pentes, départ arrêté */
/* il monte de six mètres, à l’une ou l’autre allure ? */
function grimpe(id, nature, angle, o, penche, humidite, gras) {
  var r = { passe: false, retourne: false, loin: 0 };
  [1.2, 3].forEach(function (vc) {
    var v, P, oo = ordres(o), z; if (r.passe) return;
    v = QP.creer(id, terrain(nature, montee(angle), { humidite: humidite || 0, gras: gras }), { x: 0, z: 0 }); P = auPas(id, vc); oo.penche.avant = penche || 0;
    oo.freins = 1; rouler(v, oo, 1.2); z = v.z;
    rouler(v, function (v) { return P(v, oo); }, 10, function () { return z - v.z < 6 && v.retourne < 0.5 && v.tangage < 80; });
    r.passe = z - v.z >= 6; r.loin = Math.max(r.loin, z - v.z); if (v.retourne > 0.4 || v.tangage > 75) r.retourne = true;
  });
  return r;
}
function dit(r) { return r.passe ? 'passe' : r.retourne ? 'se retourne' : 'reste en bas (' + f(r.loin) + ' m)'; }
partie('pentes', function () {
  var a, b;
  a = grimpe('sanglier', N.terre, 32, { mode: '2rm', gamme: 'L' }); b = grimpe('sanglier', N.terre, 40, { mode: '2rm', gamme: 'L' });
  check('Sanglier sur la terre sèche : sa limite est entre 32 et 40°, même en 2RM', a.passe && !b.passe, '32° ' + dit(a) + ', 40° ' + dit(b));
  a = grimpe('sanglier', N.herbe, 20, { mode: '4rm', gamme: 'L' }, 0, 0.8, 1); b = grimpe('sanglier', N.herbe, 20, { mode: '2rm', gamme: 'L' }, 0, 0.8, 1);
  check('sur l’herbe grasse, celle de la leçon, ce sont les quatre roues qui montent : 20° en 4RM, pas en 2RM', a.passe && !b.passe, '4RM ' + dit(a) + ', 2RM ' + dit(b));
  a = grimpe('sanglier', N.calcaire, 38, { mode: 'bloque', gamme: 'L' }, 1); b = grimpe('sanglier', N.calcaire, 50, { mode: 'bloque', gamme: 'L' }, 1);
  check('Sanglier sur la roche, bloqué, pilote penché en avant : 38° passent, et à 50° il se retourne en arrière', a.passe && !b.passe && b.retourne, '38° ' + dit(a) + ', 50° ' + dit(b));
  b = grimpe('sanglier', N.calcaire, 38, { mode: 'bloque', gamme: 'L' }, -1);
  check('la même roche, le pilote pendu en arrière : il se retourne', !b.passe && b.retourne, '38° ' + dit(b));
  a = grimpe('tarasque', N.terre, 40, { mode: '4rm', gamme: 'L' }); check('Tarasque : 40° de terre sèche en quatre roues motrices', a.passe, dit(a));
  a = grimpe('tarasque', N.herbe, 24, { mode: '4rm', gamme: 'L' }, 0, 0.6, 1); b = grimpe('tarasque', N.herbe, 24, { mode: '2rm', gamme: 'L' }, 0, 0.6, 1);
  check('Tarasque, sur l’herbe grasse : 24° en quatre roues motrices, pas en deux', a.passe && !b.passe, '4RM ' + dit(a) + ', 2RM ' + dit(b));
  a = grimpe('grillon', N.terre, 28, {}); b = grimpe('sauterelle', N.terre, 28, {});
  check('les deux roues motrices montent 28° sur la terre', a.passe && b.passe, 'Grillon ' + dit(a) + ', Sauterelle ' + dit(b));
});
/* ce que le joueur en sent : assisté, sans toucher à rien d’autre, il appuie, et ça monte */
partie('pousse', function () {
  var l = [], lents = 0, mous = 0;
  IDS.forEach(function (id) { [N.herbe, N.terre, N.pierrier].forEach(function (n) {
    var p = n === N.pierrier ? 24 : 30, r = jouer(id, terrain(n, montee(p)), { x: 0, z: 0 }, 'assiste', function (j, t) { j.gaz = t < 0.5 ? 0 : 1; }, 10, function (v) { return v.z > -12; });
    lents = Math.max(lents, r.t); if (r.v.z > -12 || r.l.indexOf('ejecte') >= 0) l.push(id + ' ' + QS.NATURES[n].id + ' ' + p + '° : ' + f(-r.v.z) + ' m');
  }); });
  check('arrêté dans une côte de 30° d’herbe ou de terre, de 24° de cailloux, gaz à fond : les quatre machines montent, sans un réglage', !l.length, l.length ? l.join(' ; ') : 'douze mètres en ' + f(lents) + ' s au plus');
  IDS.forEach(function (id) { var r = jouer(id, terrain(N.terre), { x: 0, z: 0 }, 'assiste', function (j, t) { j.gaz = t < 0.5 ? 0 : 1; }, 6, function (v) { return v.vitesse < 30 / 3.6; }); mous = Math.max(mous, r.t - 0.5); });
  check('à plat, 30 km/h en moins de 2,2 s, toutes', mous < 2.2, f(mous, 2) + ' s au plus');
});

/* ================================================================== la table basculante */
partie('bascule', function () {
  function table(id, cote, depart) {
    var a = depart, v = QP.creer(id, terrain(N.calcaire, function (x) { return -x * tangente(a); }), { x: 0, z: 0 }), o = ordres({ freins: 1, penche: { avant: 0, cote: cote } });
    rouler(v, o, 1.5); rouler(v, o, 60, function (v) { a += 0.6 * DT; return v.roulis < a + 18 && Math.abs(v.x) < 1; });
    return Math.abs(v.x) < 1 ? a : 0;
  }
  var d = table('sanglier', 0, 26), h = table('sanglier', -1, 28), b = table('sanglier', 1, 24), t = table('tarasque', 0, 32);
  check('Sanglier : il bascule sur le côté entre 33 et 42°', d > 33 && d < 42, f(d) + '°');
  check('plus tard si le pilote se penche vers l’amont, plus tôt vers l’aval', h > d + 1.5 && b && b < d - 1.5, f(h) + '° et ' + f(b) + '°');
  check('Tarasque, large et bas : plus tard encore', t > d + 2, f(t) + '°');
});

/* ================================================================== le croisement de ponts */
partie('ponts', function () {
  /* bosses alternées, une à gauche, une à droite, de 35 cm, tous les 1,3 m, sur une montée de 8° d’herbe trempée : au sec, trois roues suffisent */
  function bosses(x, z) {
    var h = -z * tangente(8), i, u, c = borne((Math.abs(x) - 0.14) / 0.14, 0, 1);
    for (i = 0; i < 6; i++) { u = Math.abs(z + 4 + 1.3 * i) / 1.1; if (u < 1 && (x > 0) === (i % 2 === 1)) h += 0.35 * c * c * (3 - 2 * c) * (0.5 + 0.5 * Math.cos(Math.PI * u)); }
    return h;
  }
  var r = ['2rm', '4rm', 'bloque'].map(function (mode) {
    var v = QP.creer('sanglier', terrain(N.herbe, bosses, { humidite: 0.8, gras: 1 }), { x: 0, z: 0 }), P = auPas('sanglier', 1.1), o = ordres({ mode: mode, gamme: 'L' }), ecart = 0, vide = 0;
    rouler(v, function (v) { return droit(v, P(v, o)); }, 18, function (v) {
      ecart = Math.max(ecart, Math.abs(v.roues[0].omega - v.roues[1].omega)); if (v.roues[0].charge < 1 || v.roues[1].charge < 1 || v.roues[2].charge < 1 || v.roues[3].charge < 1) vide++;
      return v.z > -11 && v.retourne < 0.5;
    });
    return { z: -v.z, ecart: ecart, vide: vide * DT, passe: v.z <= -11 };
  });
  check('en 2RM il reste en croix', !r[0].passe, 'arrêté à ' + f(r[0].z) + ' m, une roue en l’air pendant ' + f(r[0].vide) + ' s');
  check('en 4RM aussi, différentiel avant ouvert : la roue en l’air prend tout', !r[1].passe && r[1].ecart > 8, 'arrêté à ' + f(r[1].z) + ' m, ' + f(r[1].ecart, 0) + ' rad/s d’écart entre les roues avant');
  check('train avant bloqué, il passe : les deux roues tournent ensemble', r[2].passe && r[2].ecart < 0.05, 'écart ' + f(r[2].ecart, 3) + ' rad/s');
});

/* ================================================================== la marche */
partie('marche', function () {
  function marche(id, h, mode, duree) {
    var v = QP.creer(id, terrain(N.terre, null, { objets: [{ genre: 'bloc', x: 0, z: -6, cap: 0, a: 8, b: h, c: 8, nature: N.calcaire }] }), { x: 0, z: 0 }), P = auPas(id, 0.8), o = ordres({ mode: mode, gamme: 'L' }), dedans = 0;
    rouler(v, function (v) { return P(v, o); }, duree, function (v) {
      v.roues.forEach(function (w) { if (w.z < -2.02 && w.z > -9.98) dedans = Math.max(dedans, h - (w.y - QP.VEHICULES[id].rayon[0])); });       /* de combien une roue entre dans la pierre */
      return v.z > -4 && v.retourne < 0.5;
    });
    return { passe: v.z <= -4, avant: v.roues[0].y - QP.VEHICULES[id].rayon[0] > h - 0.06, dedans: dedans };
  }
  var a = marche('tarasque', 0.35, '2rm', 14), b = marche('tarasque', 0.35, '4rm', 14), d = 0, l = [];
  check('Tarasque, 35 cm au pas, en 2RM : non', !a.passe, 'les roues avant ' + (a.avant ? 'montées, l’arrière reste en bas' : 'au pied'));
  check('Tarasque, 35 cm au pas, en 4RM : oui', b.passe); b = marche('sanglier', 0.25, '4rm', 14);
  check('Sanglier, 25 cm au pas, en 4RM : oui', b.passe);
  [['sanglier', '2rm'], ['sanglier', '4rm'], ['sanglier', 'bloque'], ['tarasque', 'bloque']].forEach(function (c) { var r = marche(c[0], 0.60, c[1], 8); if (r.passe) l.push(c.join(' ')); d = Math.max(d, r.dedans); });
  check('60 cm : personne', !l.length, l.join(', ') || undefined);
  check('aucune roue n’entre dans la pierre, au plus sa gomme s’écrase', b.dedans < 0.09, f(b.dedans * 100) + ' cm');
  d = marche('sanglier', 0.10, '2rm', 12); a = marche('grillon', 0.10, '2rm', 12); b = marche('sauterelle', 0.10, '2rm', 12);
  check('10 cm : un trottoir ne gêne aucun quad, même en 2RM', d.passe && a.passe && b.passe);
  /* arrivé au pas, au niveau normal, les gaz presque à fond en courte dès qu’il bute : l’avant bondit, il se cabre, retombe sur la pierre et monte */
  l = [35, 40, 50].map(function (h) {
    var v = QP.creer('sanglier', terrain(N.terre, null, { objets: [{ genre: 'bloc', x: 0, z: -7, cap: 0, a: 60, b: h / 100, c: 8, nature: N.calcaire }] }), { x: 0, z: 0 }), j = ordres({ mode: '4rm', gamme: 'L' }), o = null, i, c = 0;
    for (i = 0; i < 480 && v.z > -5 && !v.pilote.ejecte && v.retourne < 0.3; i++) { j.gaz = v.vitesse < 1.2 ? 0.8 : v.vitesse < 2 ? 0.2 : 0; o = QP.aider(v, j, { niveau: 'normal' }, DT, o); QP.pas(v, o, DT); c = Math.max(c, v.tangage); }
    return { ok: v.z <= -5 && v.y > 0.6 * h / 100, dit: h + ' cm : ' + (v.z <= -5 ? 'monté' : 'non') + ', nez à ' + f(c, 0) + '°' };
  });
  check('niveau normal, un pouce généreux sur une marche de 35 à 50 cm : il se cabre, retombe et monte', l.every(function (r) { return r.ok; }), l.map(function (r) { return r.dit; }).join(' ; '));
});

/* ================================================================== la boue : la mare ordinaire, qui ralentit ; la fosse profonde, qui retient ; puis le treuil */
/* une mare en travers, de z = 2 à z = −L ; fond : l’épaisseur de vase, 0 pour celle d’une mare ordinaire (24 cm) */
function mare(L, fond, hauteur, o) { var q = { vase: fond || 0 }, k; for (k in o || {}) q[k] = o[k]; return terrain(function (x, z) { return z < 2 && z > -L ? N.boue : N.terre; }, hauteur || null, q); }
partie('boue', function () {
  var l = [], pire = 0, n = 0, mini = 99;
  /* arrêté au beau milieu, le pouce à fond et rien d’autre : c’est ce que fait un joueur */
  IDS.forEach(function (id) { ['assiste', 'normal'].forEach(function (niveau) { [0, 6].forEach(function (p) {
    var r = jouer(id, mare(5, 0, montee(p)), { x: 0, z: 0 }, niveau, function (j, t) { j.gaz = t < 0.5 ? 0 : 1; }, 15, function (v) { return v.z > -7; }); n++; pire = Math.max(pire, r.t);
    if (r.v.z > -7 || r.t > (niveau === 'assiste' ? 7 : 12) || r.l.indexOf('ejecte') >= 0) l.push(id + ' ' + niveau + ' ' + p + '° : ' + (r.v.z > -7 ? 'resté' : f(r.t) + ' s'));
  }); }); });
  check('arrêté au milieu d’une mare de boue, gaz à fond et rien d’autre : on en sort toujours', !l.length, l.length ? l.join(' ; ') : n + ' essais, en ' + f(pire) + ' s au plus');
  /* lancé, à dix comme à quarante à l’heure : la boue ralentit, elle n’arrête pas et ne renverse pas */
  l = []; n = 0;
  IDS.forEach(function (id) { [10, 25, 40].forEach(function (k) {
    var bas = 99, r = jouer(id, mare(6), { x: 0, z: 3.6, vitesse: k / 3.6 }, 'assiste', function (j, t, v) { j.gaz = 1; j.direction = borne(-0.4 * v.x - 0.05 * cap(v), -1, 1); }, 9, function (v) { if (v.z < 2) bas = Math.min(bas, v.vitesse); return v.z > -9; }); n++; mini = Math.min(mini, bas);
    if (r.v.z > -9 || bas < 1.2 || r.l.indexOf('ejecte') >= 0) l.push(id + ' à ' + k + ' km/h : ' + (r.v.z > -9 ? 'resté' : 'au plus bas ' + f(bas * 3.6) + ' km/h'));
  }); });
  check('lancé, gaz ouverts, il traverse sans s’arrêter ni se coucher', !l.length, l.length ? l.join(' ; ') : n + ' passages, jamais sous ' + f(mini * 3.6, 0) + ' km/h');
  /* arrêté dedans, plus personne aux commandes : rien ne tremble. À six secondes, la Tarasque finit parfois de s’enfoncer (trois tirages sur 120) */
  l = []; pire = 0;
  IDS.forEach(function (id) { ['assiste', 'realiste'].forEach(function (niveau) {
    var a = 0, r = jouer(id, mare(5), { x: 0, z: 0 }, niveau, function (j, t) { j.gaz = t < 1 ? 0.5 : 0; j.freins = t < 1 ? 0 : t < 2.5 ? 1 : 0; }, 12, function (v, t) { if (t > 10) a = Math.max(a, agite(v)); }); pire = Math.max(pire, a); if (a > 0.02) l.push(id + ' ' + niveau + ' ' + f(a * 1000, 0) + ' mm/s');
  }); });
  check('arrêté dans la boue, il se tait : rien ne tremble', !l.length, l.length ? l.join(' ; ') : f(pire * 1000, 1) + ' mm/s au plus');
});
partie('bourbier', function () {
  var plante = null;
  function traverse(mode, gamme, fond, vase, duree) {
    var sol = terrain(function (x, z) { return z < -3 && z > -13 ? N.boue : N.terre; }, null, { vase: vase }), v = QP.creer('sanglier', sol, { x: 0, z: 0 }), P = auPas('sanglier', 1.4), o = ordres({ mode: mode, gamme: gamme }), l = [], prof = 0;
    var t = rouler(v, function (v) { P(v, o); if (fond && v.z < -5) { o.gaz = 1; o.freins = 0; } return droit(v, o); }, duree, function (v) { note(l)(v); v.roues.forEach(function (w) { prof = Math.max(prof, sol.profondeur(w.px, w.pz)); }); return v.z > -15.5; });
    return { passe: v.z <= -15.5, z: v.z, prof: prof, t: t, l: l, v: v, sol: sol };
  }
  var a = traverse('2rm', 'L', false, 0.6, 20), b = traverse('4rm', 'H', true, 0.6, 20), c = traverse('4rm', 'L', false, 0.6, 20);
  check('dix mètres de boue profonde (60 cm) en 2RM, au pas : planté', !a.passe && a.l.indexOf('plante') >= 0 && a.prof > 0.35, 'à ' + f(-a.v.z - 3) + ' m, ornière de ' + f(a.prof * 100, 0) + ' cm');
  check('en 4RM, gaz ouverts : les crampons brassent, il traverse, et creuse bien moins', b.passe && b.prof < a.prof - 0.1, f(b.t) + ' s, ornière de ' + f(b.prof * 100, 0) + ' cm');
  check('en courte, sans hâte mais sans s’arrêter : il passe aussi, plus lentement', c.passe && c.t > b.t + 1, f(c.t) + ' s, ornière de ' + f(c.prof * 100, 0) + ' cm');
  /* arrêté au milieu d’une fosse profonde, avec les aides de tous les jours, les deux lourds s’enterrent : ni les gaz, ni la marche arrière, ni le blocage. Il reste le câble.
     Sans elles, le Sanglier s’en arrache souvent aux gaz, selon le millimètre où il s’est arrêté : on ne l’essaie donc pas ici */
  ['sanglier', 'tarasque'].forEach(function (id) {
    var sol = terrain(function (x, z) { return z < 4 && z > -9 ? N.boue : N.terre; }, null, { vase: 0.6 }), v = QP.creer(id, sol, { x: 0, z: 0 }), l = [], prof = 0, fmax = 0, A = null, loin, pris, z0, t;
    function aide(o) { return function (v, t) { return (A = QP.aider(v, ordres(typeof o === 'function' ? o(t) : o), { niveau: 'assiste' }, DT, A)); }; }
    rouler(v, aide(function (t) { return t < 5 ? { mode: '4rm', gaz: 1 } : t < 9 ? { mode: '4rm', gaz: 1, arriere: true } : { mode: 'bloque', gamme: 'L', gaz: 0.7 }; }), 14, function (v) { note(l)(v); v.roues.forEach(function (w) { prof = Math.max(prof, sol.profondeur(w.px, w.pz)); }); });
    check(id + ' : arrêté au milieu d’une fosse profonde, gaz à fond, on s’enterre, et il le dit', Math.abs(v.z) < 1.5 && l.indexOf('plante') >= 0 && prof > 0.35, 'à ' + f(Math.abs(v.z)) + ' m de là, ornière de ' + f(prof * 100, 0) + ' cm');
    rouler(v, aide({ mode: '4rm', gamme: 'L' }), 1);
    loin = QP.accrocher(v, { x: 0.4, y: 0.6, z: -40 }); pris = QP.accrocher(v, { x: 0.4, y: 0.6, z: -13 }); z0 = v.z;
    t = rouler(v, aide({ mode: '4rm', gamme: 'L', treuil: 1, gaz: 0.15 }), 110, function (v) { if (v.treuil) fmax = Math.max(fmax, v.treuil.force); return v.z > -10.3; });
    check(id + ' : le treuil refuse une ancre à plus de quinze mètres, prend celle qui est à portée, et le sort de là, au pas', loin === false && pris === true && v.z <= -10.3 && fmax > 300 && fmax < 17500 && (z0 + 10.3) / t < 0.6 && t < 45, 'en ' + f(t, 0) + ' s, à ' + f((z0 + 10.3) / t * 100, 0) + ' cm/s, câble tendu jusqu’à ' + f(fmax / 1000) + ' kN');
    QP.decrocher(v); rouler(v, aide({ gaz: 0.3, mode: '4rm' }), 3);
    check(id + ' : décroché, il repart', v.treuil === null && v.vitesse > 1.5, f(v.vitesse * 3.6, 0) + ' km/h');
  });
});
partie('treuil', function () {
  /* le câble tire les deux véhicules : le buggy, freins serrés, sort le petit quad de la boue */
  var sol = terrain(function (x, z) { return z > 6 ? N.boue : N.terre; }), w = QP.creer('tarasque', sol, { x: 0, z: 0, cap: 180 }), v = QP.creer('grillon', sol, { x: 0, z: 9.5, cap: 0 }), i, x0, z0, n = 0, F = 0;
  for (i = 0; i < 60; i++) { QP.pas(v, ordres(), DT); QP.pas(w, ordres({ freins: 1 }), DT); }
  x0 = w.z; z0 = v.z; var pris = QP.accrocher(w, { vehicule: v });
  for (i = 0; i < 60 * 45 && v.z > 5.2; i++) { QP.pas(w, ordres({ freins: 1, treuil: 1 }), DT); QP.pas(v, ordres({ gaz: 0 }), DT); if (w.treuil) F = Math.max(F, w.treuil.force); n++; }
  check('le buggy tire le petit quad hors de la boue', pris === true && v.z <= 5.21 && F > 300 && Math.abs(w.z - x0) < 0.3, 'de ' + f(z0) + ' à ' + f(v.z) + ' m en ' + f(n * DT, 0) + ' s, ' + f(F / 1000) + ' kN ; le buggy a bougé de ' + f(Math.abs(w.z - x0) * 100, 0) + ' cm');
  /* une pente que les roues ne montent pas : le treuil la monte, et le câble ne pousse jamais */
  var s = terrain(N.terre, montee(42)), u = QP.creer('sanglier', s, { x: 0, z: 0 }), mou = 0;
  QP.accrocher(u, { x: 0, y: 9 * tangente(42) + 0.5, z: -9 }); F = 0;
  rouler(u, ordres({ treuil: 1, mode: '4rm', gamme: 'L', gaz: 0.1 }), 40, function (v) { F = Math.max(F, v.treuil.force); if (!v.treuil.tendu && v.treuil.force > 1) mou++; return v.z > -2; });
  check('il se hisse dans une pente de 42°, et un câble détendu ne tire pas', u.z < -1.9 && !mou, f(-u.z / Math.cos(42 * RAD)) + ' m, ' + f(F / 1000) + ' kN');
});

/* ================================================================== le gué */
partie('gue', function () {
  function gue(id, prof, courant) {
    function fond(x, z) { var u = -z - 4, a; if (u < 0 || u > 18) return 0; a = u < 4 ? u / 4 : u > 14 ? (18 - u) / 4 : 1; return -prof * a * a * (3 - 2 * a); }
    var sol = terrain(function (x, z) { return z < -4 && z > -22 ? N.galets : N.terre; }, fond, { eau: 0, courant: courant ? { x: courant, z: 0 } : null }), v, l = [], P = auPas(id, 1.8), o = ordres({ mode: quatre(id) ? '4rm' : '2rm', gamme: 'L' }), haut = 0, flotte = 0;
    sol.eau = function (x, z) { return fond(x, z) < -0.001 ? 0 : -1e9; };
    v = QP.creer(id, sol, { x: 0, z: 0 });
    var t = rouler(v, function (v) { return droit(v, P(v, o)); }, 24, function (v) { note(l)(v); haut = Math.max(haut, v.eau.profondeur); flotte = Math.max(flotte, v.eau.flotte); return v.z > -23; });
    return { passe: v.z <= -23, z: v.z, t: t, noye: l.indexOf('noye') >= 0, marche: v.moteur.marche, flotte: flotte, haut: haut, v: v, sol: sol };
  }
  var a = gue('sanglier', 0.6), b = gue('sanglier', 1.1), c = gue('sanglier', 0.5, 1.5);
  check('gué de 60 cm : il passe', a.passe && !a.noye, f(a.t) + ' s, il porte ' + f(a.flotte * 100, 0) + ' % de son poids sur l’eau');
  check('1,1 m : le moteur se noie, et il le dit', !b.passe && b.noye && !b.marche, 'arrêté à ' + f(-b.z - 4) + ' m de la rive');
  check('un courant de 1,5 m/s à 50 cm : il tient sa ligne', c.passe && Math.abs(c.v.x) < 1.5);
  function sec(v) { return v.eau.profondeur === 0 && v.eau.flotte === 0 && v.roues.every(function (r) { return r.eau === 0; }); }
  rouler(a.v, ordres({ gaz: 0.3 }), 2); QP.replacer(b.v, { x: 0, z: 4, cap: 180 });
  check('sorti de l’eau, ou replacé ailleurs, il est sec', sec(a.v) && sec(b.v), 'eau ' + f(a.v.eau.profondeur, 3) + ' et ' + f(b.v.eau.profondeur, 3) + ' m');
  rouler(b.v, ordres({ gaz: 0.4 }), 3); check('et le moteur noyé repart', b.v.moteur.marche && b.v.vitesse > 1);
  /* « Trop profond : reculez » : dit avant que le moteur boive, jamais dans un gué que la machine passe */
  function entre(id, prof, gaz) {
    function fond(x, z) { var u = -z - 6; return u < 0 ? 0 : -prof * Math.min(1, u / 9); }
    var sol = terrain(function (x, z) { return z < -6 ? N.galets : N.terre; }, fond, { eau: 0 }), v, j = ordres(), o = null, R = { niveau: 'assiste', boite: 'auto' }, i, dit = 0, noye = 0, vu = 0, recule = 0;
    sol.eau = function (x, z) { return fond(x, z) < -0.001 ? 0 : -1e9; };
    v = QP.creer(id, sol, { x: 0, z: 0, vitesse: 3 }); j.mode = quatre(id) ? '4rm' : '2rm';
    for (i = 0; i < 16 * 60 && !noye; i++) {
      j.gaz = recule ? 0 : gaz; j.freins = recule ? 1 : 0; o = QP.aider(v, j, R, DT, o); QP.pas(v, o, DT); vu = Math.max(vu, v.eau.profondeur);
      if (v.conseil === 'profond' && !dit) dit = i * DT; if (dit && i * DT > dit + 1) recule = 1; if (!v.moteur.marche && i > 60) noye = i * DT;
    }
    return { dit: dit, noye: noye, vu: vu, z: v.z };
  }
  var tot = [], ok = true; IDS.forEach(function (id) { [0.35, 1].forEach(function (g) { var e = entre(id, 2.2, g); ok = ok && e.dit > 0 && !e.noye; tot.push(id + ' ' + (g < 1 ? 'doux' : 'à fond') + ' : ' + (e.dit ? 'dit à ' + f(e.dit) + ' s' : 'muet') + (e.noye ? ', NOYÉ à ' + f(e.noye) + ' s' : ', eau ' + f(e.vu * 100, 0) + ' cm au plus')); }); });
  check('l’eau devient trop profonde : on le dit à temps, il recule et le moteur vit', ok, tot.join(' ; '));
  tot = []; IDS.forEach(function (id) { var e = entre(id, id === 'tarasque' ? 0.6 : 0.46, 0.6); if (e.dit) tot.push(id + ' à ' + f(e.dit) + ' s'); });
  check('… et dans un gué ordinaire, pas un mot là-dessus', !tot.length, tot.join(', ') || undefined);
});

/* ================================================================== le tonneau */
partie('tonneau', function () {
  /* dévers de roche à 28°, un replat en bas ; à 40 km/h il braque vers l’amont, plus ou moins fort : comment il finit tient du hasard, mais il finit */
  var t28 = tangente(28), dit = [], ok = true, couche = null, v;
  [-0.4, -0.5, -0.6].forEach(function (dir) {
    var l = [], tours = 0, calme = 0; v = QP.creer('sanglier', terrain(N.calcaire, function (x) { return -Math.min(x, 22) * t28; }), { x: 0, z: 0, vitesse: 40 / 3.6 });
    rouler(v, function (v, t) { return ordres({ direction: t < 1.6 ? dir : 0, gaz: t < 1 ? 0.3 : 0 }); }, 25, function (v) {
      note(l)(v); tours += v.w.z * DT / 2 / Math.PI;
      calme = agite(v) < 0.02 ? calme + DT : 0; return calme < 1.2;
    });
    if (l.indexOf('ejecte') < 0 || Math.abs(tours) < 1 || !v.pilote.ejecte || calme < 1.2 || Math.abs(v.roulis) > 60 !== v.retourne > 1) ok = false;
    if (v.retourne > 1) couche = v; dit.push(f(Math.abs(tours)) + ' tours, ' + (v.retourne > 1 ? 'couché à ' + f(v.roulis, 0) + '°' : 'retombé sur ses roues'));
  });
  check('à 40 km/h dans un dévers il part en tonneau, éjecte son pilote, finit immobile, et le dit', ok && couche, dit.join(' ; '));
  v = couche || v;
  QP.redresser(v); rouler(v, ordres({ gaz: 0.3 }), 3);
  check('redressé, le pilote en selle, il repart', !v.pilote.ejecte && v.retourne === 0 && Math.abs(v.roulis) < 40 && v.vitesse > 1, f(v.vitesse * 3.6, 0) + ' km/h');
});

/* ================================================================== le même résultat partout */
function vallon(x, z) { return 0.10 * Math.sin(x * 1.3) * Math.cos(z * 1.1) + 0.04 * Math.sin(z * 3.3 + x); }
partie('cadence', function () {
  /* mêmes ordres, donnés aux mêmes instants : à 30, 60 ou 120 images par seconde, la même trajectoire */
  function trajet(id, ips) {
    var v = QP.creer(id, terrain(N.terre, vallon), { x: 0, z: 0 }), i, n = 8 * ips, t, o;
    for (i = 0; i < n; i++) {
      t = Math.floor(i * 30 / ips + 1e-6) / 30;
      o = ordres({ gaz: t < 4 ? 0.6 : t < 6 ? 0.25 : 0, freins: t > 6.5 ? 0.6 : 0, direction: t > 1.5 && t < 3 ? 0.4 : t > 4 && t < 5.5 ? -0.5 : 0, mode: '4rm' }); QP.pas(v, o, 1 / ips);
    }
    return [v.x, v.y, v.z, v.cap, v.tangage, v.roulis, v.vitesse, v.roues[2].angle];
  }
  ['sanglier', 'sauterelle', 'tarasque'].forEach(function (id) {
    var a = trajet(id, 30), b = trajet(id, 60), c = trajet(id, 120), pire = 0;
    a.forEach(function (x, i) { pire = Math.max(pire, Math.abs(x - b[i]), Math.abs(x - c[i])); });
    check(id + ' : à 30, 60 ou 120 images par seconde, la même trajectoire', pire < 1e-6, 'après ' + f(Math.sqrt(a[0] * a[0] + a[2] * a[2]), 0) + ' m de bosses et de virages, écart ' + f(pire * 1e6, 3) + ' µm');
  });
  var a = trajet('sanglier', 60), b = trajet('sanglier', 60);
  check('mêmes ordres, même trajectoire, au bit près', a.join() === b.join());
  /* entre deux sous-pas, l’image est interpolée : à vitesse constante, des pas égaux, même à une cadence qui ne tombe pas juste */
  var v = QP.creer('sanglier', terrain(N.goudron), { x: 0, z: 0, vitesse: 10 }), z, d, mini = 9, maxi = 0; rouler(v, ordres({ gaz: 0.12 }), 1);
  rouler(v, ordres({ gaz: 0.12 }), 1, function (v) { if (z !== undefined) { d = (z - v.z) / v.vitesse; mini = Math.min(mini, d); maxi = Math.max(maxi, d); } z = v.z; }, 77);
  check('à 77 images par seconde, aucune image ne saute', maxi / mini < 1.01, 'pas égaux à ' + f((maxi / mini - 1) * 100, 2) + ' % près');
});
partie('absurde', function () {
  var sol = terrain(N.terre), v = QP.creer('sanglier', sol, { x: 0, z: 0 }), S = v._s, ok = true, i, l = [];
  [{}, null, undefined, 'oui', { gaz: NaN, freins: 'x', direction: Infinity, mode: 'zorro', gamme: 7, penche: null }, { gaz: 9, freins: -4, direction: -99, penche: { avant: NaN, cote: 1e9 }, debout: 'oui', treuil: NaN, mode: '4rm', arriere: 'non' }].forEach(function (o) {
    for (i = 0; i < 40; i++) QP.pas(v, o, DT);
    QP.pas(v, o, NaN); QP.pas(v, o, 0); QP.pas(v, o, -1); QP.pas(v, o, 1e9); QP.pas(v, o);
    if (!fini(v) || Math.abs(v.y) > 0.6) ok = false;
  });
  check('ordres et durées insensés : tout reste fini', ok);
  ['gx', 'vy', 'wx', 'qw', 'wm'].forEach(function (k) { S[k] = NaN; QP.pas(v, ordres({ gaz: 0.5 }), DT); QP.pas(v, ordres({ gaz: 0.5 }), DT); if (!fini(v) || Math.abs(v.y) > 0.6) l.push(k); });
  ['s', 'om', 'zx', 'e'].forEach(function (k) { S[k][1] = NaN; QP.pas(v, ordres({ gaz: 0.5 }), DT); QP.pas(v, ordres({ gaz: 0.5 }), DT); if (!fini(v)) l.push(k); });
  rouler(v, ordres({ gaz: 0.3 }), 3);
  check('un état détruit se répare, et il repart', !l.length && v.vitesse > 1 && Math.abs(v.roulis) < 5, l.join(', ') || undefined);
  v = QP.creer('sanglier', sol, { x: NaN, z: 'a', cap: Infinity, vitesse: null, pression: 'zut', charge: -5 }); rouler(v, null, 0.5);
  check('créé n’importe comment, il se pose quand même', fini(v) && Math.abs(v.y) < 0.05);
  l = ''; try { QP.creer('charrette', sol, {}); } catch (e) { l = e.message; }
  check('un véhicule inconnu est refusé', /inconnu/.test(l), l);
  var r = QP.aider(v, { direction: NaN, gaz: 'x' }, null, NaN, null); QP.aider(v, null, { niveau: 'assiste' }, DT, r); rouler(v, r, 0.2);
  check('aider aussi supporte tout', fini(v) && typeof r.direction === 'number' && r.direction === r.direction && r.gaz === r.gaz);
});

/* ================================================================== la transmission */
partie('transmission', function () {
  /* moitié gauche de goudron, moitié droite de boue : ouvert, la roue qui patine emporte tout ; bloqué, une fois le crabot engagé, elles tournent ensemble */
  function moitie(id, mode, blocageAr, gaz) {
    var v = QP.creer(id, terrain(function (x) { return x > 0 ? N.boue : N.goudron; }, null, { creusable: false }), { x: 0, z: 0 }), av = 0, ar = 0;
    rouler(v, ordres({ mode: mode, blocageAr: blocageAr, gaz: gaz || 0.45, gamme: 'L' }), 2.2, function (v, t) { if (t < 0.5) return; av = Math.max(av, Math.abs(v.roues[0].omega - v.roues[1].omega)); ar = Math.max(ar, Math.abs(v.roues[2].omega - v.roues[3].omega)); });
    return { av: av, ar: ar, v: v };
  }
  var a = moitie('tarasque', '4rm', false), b = moitie('tarasque', 'bloque', false), c = moitie('tarasque', 'bloque', true), q = moitie('sanglier', '4rm', false, 0.8), d, g, h, l = [], m;
  check('Tarasque : différentiels ouverts, puis blocage avant, puis les deux', a.av > 3 && a.ar > 3 && b.av < 0.05 && b.ar > 3 && c.av < 0.05 && c.ar < 0.05 && c.v.transmission.avant && c.v.transmission.arriere && !a.v.transmission.avant, 'écarts entre roues ' + [a, b, c].map(function (r) { return f(r.av) + '/' + f(r.ar); }).join(', ') + ' rad/s');
  check('Sanglier : pont arrière rigide, toujours solidaire ; à l’avant, un vrai différentiel', q.ar < 0.05 && q.av > 2, f(q.av) + ' rad/s d’écart à l’avant');
  /* 2RM : rien n’arrive aux roues avant ; 4RM en ligne droite : avant et arrière tournent ensemble */
  a = QP.creer('sanglier', terrain(N.terre), { x: 0, z: 0 }); rouler(a, ordres({ gaz: 0.6 }), 2); b = QP.creer('sanglier', terrain(N.terre), { x: 0, z: 0 }); rouler(b, ordres({ gaz: 0.6, mode: '4rm' }), 2);
  check('2RM : l’avant ne tire pas ; 4RM : avant et arrière liés par l’arbre', Math.abs(a.roues[0].moteur) + Math.abs(a.roues[1].moteur) < 1 && b.roues[0].moteur > 20 && Math.abs(b.roues[0].omega + b.roues[1].omega - b.roues[2].omega - b.roues[3].omega) < 0.1 && b.vitesse > a.vitesse);
  /* blocage avant : le guidon devient lourd, il élargit */
  function virage(mode) { var v = QP.creer('sanglier', terrain(N.terre), { x: 0, z: 0, vitesse: 3 }), P = auPas('sanglier', 3), o = ordres({ mode: mode, direction: 0.8 }); rouler(v, function (v) { return P(v, o); }, 4); return Math.abs(v.w.y) / v.vitesse; }
  a = virage('4rm'); b = virage('bloque'); check('le train avant bloqué élargit les virages', b < a * 0.93, 'courbure ' + f(a, 3) + ' puis ' + f(b, 3) + ' 1/m');
  /* la courte : plus lente, plus forte ; et le moteur retient dans la descente */
  function descente(gamme, mode) { var v = QP.creer('sanglier', terrain(N.terre, montee(20)), { x: 0, z: 0, cap: 180 }), o = ordres({ gamme: gamme, mode: mode, freins: 1 }); rouler(v, o, 1); o.freins = 0; rouler(v, o, 7); return v.vitesse * 3.6; }
  a = descente('L', '4rm'); b = descente('H', '4rm'); check('dans une descente de 20°, sans toucher à rien : la courte retient au pas, la longue s’emballe', a > 3 && a < 9 && b > 2.5 * a, f(a) + ' et ' + f(b) + ' km/h');
  /* P, N, R */
  a = QP.creer('sanglier', terrain(N.terre, montee(15)), { x: 0, z: 0 }); rouler(a, ordres({ parking: true }), 1); c = a.z; rouler(a, ordres({ parking: true }), 4); b = a.boite.rapport; d = Math.abs(a.z - c);
  rouler(a, ordres({ neutre: true }), 2.5); g = a.z - c;
  check('« P » le retient dans la pente, « N » le laisse filer', b === 'P' && d < 0.01 && g > 1 && a.boite.rapport === 'N', 'P : ' + f(d * 1000, 1) + ' mm ; N : ' + f(g) + ' m');
  IDS.forEach(function (id) { var v = QP.creer(id, terrain(N.terre), { x: 0, z: 0 }); rouler(v, ordres({ arriere: true, gaz: 0.5 }), 3); if (v.vitesse > -1 || v.boite.rapport !== 'R' || v.z < 0) h = id; });
  check('la marche arrière recule, sur les quatre', !h, h);
  /* cinq rapports, automatiques ou au pied */
  a = QP.creer('sauterelle', terrain(N.goudron), { x: 0, z: 0 });
  rouler(a, function (v, t) { return ordres({ gaz: Math.min(1, 0.3 + t * 0.06) }); }, 18, function (v) { m = v.boite.rapport; if (l[l.length - 1] !== m) l.push(m); }); b = l.join(''); l = [];
  rouler(a, ordres({ freins: 0.4 }), 9, function (v) { m = v.boite.rapport; if (l[l.length - 1] !== m) l.push(m); });
  check('Sauterelle : elle monte et descend ses cinq rapports, un par un, sans hésiter', b === '12345' && l.join('') === '54321', b + ' puis ' + l.join(''));
  a = QP.creer('sauterelle', terrain(N.goudron), { x: 0, z: 0 }); l = [];
  rouler(a, function (v, t) { return ordres({ boite: 'manuelle', gaz: t < 5 ? 0.45 : 0, monter: t > 2 && t < 2.2 || t > 3.5 && t < 3.6, descendre: t > 6 && t < 6.1 }); }, 7, function (v) { m = v.boite.rapport; if (l[l.length - 1] !== m) l.push(m); });
  check('boîte manuelle : un appui, un rapport, même tenu', l.join('') === '1232', l.join(''));
});

/* ================================================================== le pilote : le quart du poids d’un quad */
partie('pilote', function () {
  function appuis(o, nature, h, vit) { var v = QP.creer('sanglier', terrain(nature === undefined ? N.terre : nature, h), { x: 0, z: 0, vitesse: vit || 0 }), r; o.freins = vit ? 0 : 1; rouler(v, o, 4); r = v.roues; return { gauche: r[0].charge + r[2].charge, droite: r[1].charge + r[3].charge, avant: r[0].charge + r[1].charge, arriere: r[2].charge + r[3].charge, v: v }; }
  var o = appuis(ordres()), a = appuis(ordres({ penche: { avant: 1, cote: 0 } })), b = appuis(ordres({ penche: { avant: -1, cote: 0 } })), d = appuis(ordres({ penche: { avant: 0, cote: 1 } })), g = appuis(ordres({ penche: { avant: 0, cote: -1 } })), l = [], h;
  check('penché en avant il charge l’avant, en arrière l’arrière', a.avant > o.avant + 120 && b.arriere > o.arriere + 120, 'avant ' + [b, o, a].map(function (x) { return f(x.avant / G, 0); }).join(', ') + ' kg');
  check('penché à droite il charge la droite, à gauche la gauche', d.droite > o.droite + 150 && Math.abs(d.droite - g.gauche) < 5, f((d.droite - o.droite) / G, 0) + ' kg');
  /* debout, ses jambes amortissent : sur la même tôle ondulée, le pilote est moins secoué */
  function secoue(debout) {
    var v = QP.creer('sanglier', terrain(N.terre, function (x, z) { return 0.06 * Math.sin(z * 4); }), { x: 0, z: 0, vitesse: 8 }), S = v._s, s = 0, n = 0, P = auPas('sanglier', 8), o = ordres({ debout: debout }), avant = 0;
    rouler(v, function (v) { P(v, o); o.freins = 0; return droit(v, o); }, 5, function (v, t) { var w = S.vy + S.prv; if (t > 1.5) { s += Math.pow((w - avant) / DT / G, 2); n++; } avant = w; });
    return Math.sqrt(s / n);
  }
  a = secoue(false); b = secoue(true); check('debout dans les bosses, le pilote est moins secoué qu’assis', b < a * 0.85, f(a, 2) + ' puis ' + f(b, 2) + ' g');
  /* éjecté : il manque 78 kg ; redressé : il est là */
  h = QP.creer('grillon', terrain(N.calcaire, function (x) { return x < 0 ? 0 : -x * tangente(40); }), { x: 1, z: 0 }); rouler(h, ordres({ freins: 1 }), 3, note(l));
  check('un petit quad en travers d’une roche à 40° se couche, son pilote tombe', l.indexOf('retourne') >= 0 && l.indexOf('ejecte') >= 0 && h.pilote.ejecte);
  QP.replacer(h, { x: -4, z: 0, cap: 0 }); rouler(h, ordres({ freins: 1 }), 1);
  check('replacé en haut, le pilote est en selle et il tient', !h.pilote.ejecte && h.retourne === 0 && allure(h) < 0.01);
  var t = QP.creer('tarasque', terrain(N.terre), { x: 0, z: 0 }); t._s.gy += 0.9; t._s.qz = -Math.sin(50 * RAD); t._s.qw = Math.cos(50 * RAD); l = []; rouler(t, ordres({ freins: 1 }), 5, note(l));      /* lâché sur le côté */
  check('dans le buggy couché, il est attaché', l.indexOf('retourne') >= 0 && l.indexOf('ejecte') < 0 && !t.pilote.ejecte && agite(t) < 0.05, 'roulis ' + f(t.roulis, 0) + '°');
});

/* ================================================================== ce qui arrête un véhicule */
partie('obstacles', function () {
  var mur = [{ x: 0, z: -12, l: 40, L: 0.5, cap: 0, y0: -1, y1: 3 }], tronc = [{ x: 0.1, z: -12, r: 0.18, h: 12, essence: 2 }];
  function lance(id, kmh, o, dep) { var l = [], v = QP.creer(id, terrain(N.terre, null, o), dep || { x: 0, z: 0, vitesse: kmh / 3.6 }), z = 0, force = 0; rouler(v, ordres({ gaz: 0.2 }), 5, function (v) { v.roues.forEach(function (w, i) { var a = v.cap * RAD + w.braquage; z = Math.min(z, w.z - QP.VEHICULES[id].rayon[i >> 1] * Math.abs(Math.cos(a)) - QP.VEHICULES[id].largeur[i >> 1] / 2 * Math.abs(Math.sin(a))); }); v.evenements.forEach(function (e) { if (e.t === 'choc') { l.push(e.t); force = Math.max(force, e.force); } }); }); return { z: z, chocs: l.length, force: force, v: v }; }
  ['sanglier', 'tarasque'].forEach(function (id) {
    var a = lance(id, 30, { murs: mur }), b = lance(id, 90, { murs: mur }), c = lance(id, 25, { troncs: tronc });
    check(id + ' : un mur l’arrête, à 30 comme à 90 km/h, sans qu’une roue le traverse', a.z > -11.75 - 0.06 && b.z > -11.75 - 0.12 && a.chocs && b.force > a.force * 1.5, 'choc de ' + f(a.force) + ' puis ' + f(b.force) + ' m/s ; le pneu s’écrase de ' + f(Math.max(0, -11.75 - a.z) * 100) + ' puis ' + f(Math.max(0, -11.75 - b.z) * 100) + ' cm');
    check(id + ' : un tronc aussi', c.v.z > -11.4 && c.chocs > 0, 'choc de ' + f(c.force) + ' m/s');
  });
  /* un tronc mince, abordé de biais : il se glissait entre le corps et la roue, jusqu’au milieu du quad ; vu du ciel, son centre ne doit plus passer le pare-chocs ni les marchepieds */
  IDS.forEach(function (id) {
    var F = QP.VEHICULES[id], l = F.gabarit.l / 2 - 0.15, L = F.genre === 'buggy' ? 0.34 : 0.42, pire = -9, ou = 0;
    [0, 0.1, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5].forEach(function (dec) {
      var T = { x: dec, z: -8, r: 0.067, h: 6, essence: 4 }, v = QP.creer(id, terrain(N.terre, null, { troncs: [T] }), { x: 0, z: 0, vitesse: 15 / 3.6 }, { niveau: 'assiste', boite: 'auto' });
      rouler(v, ordres({ gaz: 0.5 }), 5, function () { var a = v.cap * RAD, dx = T.x - v.x, dz = T.z - v.z, p = Math.min(L - Math.abs(dx * Math.cos(a) + dz * Math.sin(a)), l - Math.abs(dx * Math.sin(a) - dz * Math.cos(a))); if (p > pire) { pire = p; ou = dec; } });
    });
    check(id + ' : un tronc mince n’entre pas dans la machine, d’où qu’elle l’aborde', pire < 0, 'au pire à ' + f(-pire * 100, 0) + ' cm du bord, abordé à ' + f(ou, 2) + ' m de l’axe');
  });
  /* un buisson plie et retient */
  function maquis(plein) {
    var sol = terrain(N.terre), n = plein ? 40 : 0, P = { n: n, x: new Float32Array(40), y: new Float32Array(40), z: new Float32Array(40), h: new Float32Array(40), r: new Float32Array(40), essence: new Uint8Array(40) }, i, v;
    for (i = 0; i < 40; i++) { P.x[i] = i % 2 ? 0.6 : -0.6; P.z[i] = -8 - i * 0.6; P.h[i] = 1.2; P.r[i] = 0.7; P.essence[i] = 9; }
    sol.plantesDe = function (a, b) { return a === 31 && b === 30 || a === 31 && b === 31 ? P : null; };
    v = QP.creer('sanglier', sol, { x: 0, z: 0, vitesse: 8 }); rouler(v, ordres({ gaz: 0.2 }), 2.5); return v;
  }
  var a = maquis(false), b = maquis(true);
  check('un maquis freine, sans arrêter', b.vitesse < a.vitesse * 0.8 && b.vitesse > 1 && b.z < -10, f(a.vitesse * 3.6, 0) + ' km/h sans, ' + f(b.vitesse * 3.6, 0) + ' avec');
});

/* ================================================================== en l’air */
partie('sauts', function () {
  /* tremplin de 5 m qui se redresse, 1,1 m de haut, puis le vide */
  function saut(id, kmh, en) {
    var v = QP.creer(id, terrain(N.terre, function (x, z) { var u = -z - 15; return u > 0 && u < 7 ? (u < 4 ? u * u / 4 * 0.12 + u * 0.04 : 0.64 + (u - 4) * 0.28) : 0; }), { x: 0, z: 0, vitesse: kmh / 3.6 }), l = {}, haut = 0, T = null, tang = null;
    rouler(v, function (v) { return ordres(v.air > 0.04 ? en : { gaz: 0.25 }); }, 4, function (v) { if (v.air > 0) { haut = Math.max(haut, v.y); if (!l.reception) tang = v.tangage; } v.evenements.forEach(function (e) { if (!l[e.t]) l[e.t] = { force: e.force, duree: e.duree }; T = e; }); });
    return { l: l, haut: haut, v: v, tang: tang, T: T };
  }
  IDS.forEach(function (id) {
    var r = saut(id, 50, {}), d = r.l.reception ? r.l.reception.duree : 0;
    check(id + ' : tremplin à 50 km/h, il vole, le dit, et retombe sur ses roues', r.l.saut && r.l.reception && d > 0.35 && d < 1.8 && r.l.reception.force > 1 && r.v.auSol >= 2 && Math.abs(r.v.roulis) < 15 && !r.v.pilote.ejecte, f(d, 2) + ' s en l’air, reçu à ' + f(r.l.reception ? r.l.reception.force : 0) + ' m/s');
  });
  var g = saut('sauterelle', 50, { gaz: 1 }), n = saut('sauterelle', 50, {}), b = saut('sauterelle', 50, { freins: 1 });
  check('en l’air, les gaz lèvent le nez et le frein le baisse : la réaction des roues', g.tang > n.tang + 3 && b.tang < n.tang - 3, 'à la réception ' + [g, n, b].map(function (r) { return f(r.tang, 0) + '°'; }).join(', '));
});

/* ================================================================== pression, charge, passager, détail léger */
partie('reglages', function () {
  function enfonce(p, nature) { var v = QP.creer('sanglier', terrain(nature), { x: 0, z: 0, pression: p }); rouler(v, ordres({ freins: 1 }), 1); return { e: v.roues[2].enfonce, v: v }; }
  var a = QP.creer('sanglier', terrain(N.calcaire), { x: 0, z: 0 }), b = QP.creer('sanglier', terrain(N.calcaire), { x: 0, z: 0, pression: 'basse' }), c, d;
  rouler(a, ordres({ freins: 1 }), 1); rouler(b, ordres({ freins: 1 }), 1); c = enfonce('normale', N.sable); d = enfonce('basse', N.sable);
  check('à basse pression le pneu s’écrase davantage, et s’enfonce moins dans le sable', b.roues[0].y < a.roues[0].y - 0.003 && d.e < c.e * 0.95, 'écrasement ' + f((0.33 - a.roues[0].y) * 1000, 0) + ' puis ' + f((0.33 - b.roues[0].y) * 1000, 0) + ' mm ; ornière ' + f(c.e * 100) + ' puis ' + f(d.e * 100) + ' cm');
  a = grimpe('sanglier', N.sable, 33, { mode: '4rm', gamme: 'L' }); b = QP.creer('sanglier', terrain(N.sable, montee(33)), { x: 0, z: 0, pression: 'basse' }); c = auPas('sanglier', 1.2); d = ordres({ mode: '4rm', gamme: 'L', freins: 1 }); rouler(b, d, 1); rouler(b, function (v) { return c(v, d); }, 10, function (v) { return v.z > -6; });
  check('il grimpe alors une dune qui l’arrêtait', !a.passe && b.z <= -6, 'normale ' + dit(a) + ', basse ' + (b.z <= -6 ? 'passe' : 'reste à ' + f(-b.z) + ' m'));
  a = QP.creer('sanglier', terrain(N.terre), { x: 0, z: 0 }); b = QP.creer('sanglier', terrain(N.terre), { x: 0, z: 0, charge: 60 }); c = QP.creer('tarasque', terrain(N.terre), { x: 0, z: 0, passager: true }); d = QP.creer('tarasque', terrain(N.terre), { x: 0, z: 0 });
  [a, b, c, d].forEach(function (v) { rouler(v, ordres({ freins: 1 }), 1); }); function poids(v) { return (v.roues[0].charge + v.roues[1].charge + v.roues[2].charge + v.roues[3].charge) / G; }
  check('une charge de 60 kg, un passager : ils pèsent, les ressorts s’affaissent', Math.abs(poids(b) - poids(a) - 60) < 1 && b.y < a.y - 0.005 && Math.abs(poids(c) - poids(d) - 75) < 8 && Math.abs(c.roulis) < 1.5, '+' + f(poids(b) - poids(a), 0) + ' kg, ' + f((a.y - b.y) * 1000, 0) + ' mm plus bas ; passager +' + f(poids(c) - poids(d), 0) + ' kg');
  /* le détail léger, pour les autres véhicules : voisin, et bien moins cher */
  ['sanglier', 'tarasque'].forEach(function (id) {
    function un(detail) {
      var v = QP.creer(id, terrain(N.terre, vallon), { x: 0, z: 0, detail: detail }), T = [], t0, i; t0 = process.cpuUsage();
      rouler(v, function (v, t) { return ordres({ mode: '4rm', gaz: t < 5 ? 0.3 : 0, freins: t > 6 ? 0.6 : 0, direction: t > 2 && t < 3 ? 0.3 : 0 }); }, 9, function (v, t) { if (Math.abs(t - 5) < 0.001) T.push(v.vitesse); });
      t0 = process.cpuUsage(t0); i = (t0.user + t0.system) / 1000 / 540; return { v: v, vit: T[0], ms: i, d: Math.sqrt(v.x * v.x + v.z * v.z) };
    }
    var n = un(), l = un('leger');
    check(id + ' : en détail léger, la même conduite à peu de chose près', Math.abs(l.vit / n.vit - 1) < 0.10 && Math.abs(l.d / n.d - 1) < 0.12 && fini(l.v), 'à 5 s ' + f(n.vit * 3.6, 0) + ' et ' + f(l.vit * 3.6, 0) + ' km/h, ' + f(n.d, 0) + ' et ' + f(l.d, 0) + ' m parcourus, ' + f(n.ms, 2) + ' et ' + f(l.ms, 2) + ' ms par image');
  });
});

/* ================================================================== les aides : elles ne changent que des ordres */
/* fj(j, t, v) règle ce que font les doigts ; niveau : son nom, ou tous les réglages ; rend ce que l’on a vu */
function jouer(id, sol, depart, niveau, fj, duree, chaque) {
  var v = QP.creer(id, sol, depart), j = ordres(), R = typeof niveau === 'string' ? { niveau: niveau, boite: 'auto' } : niveau, o = null, m = { v: v, l: [], beta: 0, roulis: 0, vmax: 0, conseils: [], fini: true }, dernier = null, i, t, n = Math.round(duree * 60), b, c;
  for (i = 0; i < n; i++) {
    t = i * DT; fj(j, t, v); o = QP.aider(v, j, R, DT, o); QP.pas(v, o, DT); note(m.l)(v);
    c = v.cap * RAD; b = v.vitesse > 2 ? Math.abs(Math.atan2(v.v.x * Math.cos(c) + v.v.z * Math.sin(c), v.vitesse)) / RAD : 0;
    m.beta = Math.max(m.beta, b); m.roulis = Math.max(m.roulis, Math.abs(v.roulis)); m.vmax = Math.max(m.vmax, v.vitesse);
    if (v.conseil !== dernier) { if (v.conseil) m.conseils.push(v.conseil); dernier = v.conseil; }
    if (chaque && chaque(v, t, o) === false) break;
  }
  m.t = t; m.o = o; return m;
}
partie('aides', function () {
  /* un joueur brutal : gaz à fond, guidon d’une butée à l’autre, puis braqué à fond */
  var pire = 0, l = [], n = 0, r2 = 0, r3 = 0;
  IDS.forEach(function (id) { [[N.terre, 'zigzag'], [N.terre, 'virage'], [N.gravier, 'virage']].forEach(function (c) {
    var nature = c[0], jeu = c[1], r = jouer(id, terrain(nature), { x: 0, z: 0 }, 'assiste', function (j, t) { j.mode = '2rm'; j.gaz = 1; j.direction = jeu === 'zigzag' ? (Math.sin(t * 2.2) > 0 ? 1 : -1) : t < 4 ? 0 : 1; }, 7.5);
    n++; pire = Math.max(pire, r.beta); if (r.beta > 30 || r.l.indexOf('ejecte') >= 0 || r.l.indexOf('retourne') >= 0) l.push(id + ' ' + QS.NATURES[nature].id + ' ' + jeu + ' ' + f(r.beta, 0) + '°');
  }); });
  check('assisté, gaz à fond et guidon d’une butée à l’autre : personne ne part en tête-à-queue ni ne se couche', !l.length, l.join(', ') || n + ' essais, dérive la plus forte ' + f(pire, 0) + '°');
  /* un sol bosselé, au pas de course, le guidon jeté d’une butée à l’autre toutes les huit dixièmes de seconde : haut et étroit, le petit quad se coucherait */
  function bosses(g) {
    function p(i, j) { var a = Math.sin(i * 127.1 + j * 311.7 + g) * 43758.5453; return a - Math.floor(a) - 0.5; }
    function n(x, z) { var i = Math.floor(x), j = Math.floor(z), u = x - i, w = z - j; u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w); return (p(i, j) * (1 - u) + p(i + 1, j) * u) * (1 - w) + (p(i, j + 1) * (1 - u) + p(i + 1, j + 1) * u) * w; }
    return function (x, z) { return 0.10 * n(x / 0.9, z / 0.9) + 0.14 * n(x / 2.3, z / 2.3); };
  }
  l = []; pire = 0; [0, 2, 3, 4, 7, 9, 11].forEach(function (g) {
    var r = jouer('grillon', terrain(N.terre, bosses(g)), { x: 0, z: 0, vitesse: 3.3 }, 'assiste', function (j, t, v) { j.direction = Math.floor(t / 0.8) % 2 ? -1 : 1; j.gaz = v.vitesse < 3.3 ? 0.8 : 0; }, 6.5);
    pire = Math.max(pire, r.roulis); if (r.l.indexOf('ejecte') >= 0 || r.l.indexOf('retourne') >= 0) l.push('n° ' + g);
  });
  check('assisté, le Grillon jeté d’un côté à l’autre à 12 km/h dans les bosses : il ne se couche pas', l.length < 2, (l.length ? 'couché : ' + l.join(', ') + ' ; ' : '') + 'penché de ' + f(pire, 0) + '° au plus');
  var brut = jouer('sanglier', terrain(N.terre), { x: 0, z: 0 }, 'realiste', function (j, t) { j.gaz = 1; j.direction = t < 4 ? 0 : 1; }, 9);
  check('sans aides, le même geste le met en travers : la physique, elle, ne change pas', brut.beta > 45, f(brut.beta, 0) + '°');
  /* sans assistance, le guidon tourne d’autant moins que l’on va vite : un tiers de guidon est un virage, le guidon à fond une faute, et au pas on a toute la butée */
  function guidon(id, kmh, d, niveau) { return jouer(id, terrain(N.terre), { x: 0, z: 0, vitesse: kmh / 3.6 }, niveau || 'normal', function (j, t, v) { j.mode = quatre(id) ? '4rm' : '2rm'; j.gaz = v.vitesse < kmh / 3.6 ? 0.4 : 0; j.direction = t < 0.2 ? 0 : d; }, 2.7); }
  l = []; IDS.forEach(function (id) { var r = guidon(id, 40, 1 / 3); if (r.beta > 10 || r.roulis > 15 || r.v.cap < 22 || r.v.cap > 120) l.push(id + ' ' + f(r.v.cap, 0) + '°, dérive ' + f(r.beta, 0) + '°, roulis ' + f(r.roulis, 0) + '°'); });
  check('au niveau normal, un tiers de guidon à 40 km/h : un virage net, sur quatre roues', !l.length, l.join(', ') || undefined);
  l = []; r3 = 0; IDS.forEach(function (id) { var r = guidon(id, 40, 1); r3 = Math.max(r3, r.beta); if (r.beta > 25 || r.v.cap < 60 || r.l.indexOf('ejecte') >= 0) l.push(id + ' ' + f(r.beta, 0) + '° de travers, cap ' + f(r.v.cap, 0) + '°'); });
  check('et à fond il glisse, sans partir en tête-à-queue d’un coup de pouce', !l.length, l.join(', ') || 'dérive la plus forte ' + f(r3, 0) + '°');
  brut = guidon('sauterelle', 40, 1, 'realiste'); r2 = guidon('sanglier', 6, 1).v.roues[1].braquage / RAD;
  check('réaliste, guidon à fond, on dépasse la limite ; et au pas il va en butée', brut.beta > 40 && r2 > 34, f(brut.beta, 0) + '° de travers ; ' + f(r2, 0) + '° au pas');
  /* et pourtant il tourne : assisté ne veut pas dire mou */
  var r = jouer('sanglier', terrain(N.terre), { x: 0, z: 0, vitesse: 3.5 }, 'assiste', function (j, t, v) { j.mode = '4rm'; j.gaz = v.vitesse < 3.5 ? 0.18 : 0; j.direction = 1; }, 6, function (v) { return v.cap < 180; });
  check('assisté, il fait demi-tour court au pas de course', r.v.x < 8 && r.t < 4.5, f(r.v.x) + ' m de large en ' + f(r.t) + ' s');
  r = jouer('sanglier', terrain(N.terre), { x: 0, z: 0, vitesse: 11 }, 'assiste', function (j, t, v) { j.mode = '4rm'; j.gaz = v.vitesse < 11 ? 0.6 : 0; j.direction = t < 0.5 ? 0 : t < 2 ? 1 : 0; }, 5, function (v, t) { if (t < 0.8) r2 = v.cap; if (t < 2.5) r3 = v.cap; });
  check('à 40 km/h il répond tout de suite, et se remet droit quand on lâche', r2 > 1.5 && r2 < 90 && Math.abs(r.v.w.y) < 0.03 && Math.abs(r.v.cap - r3) < 12, 'cap ' + f(r2) + '° trois dixièmes après le geste');
  /* lancé le long d’un versant de 22°, pouce enfoncé, guidon à fond vers l’amont : tourner à cette allure le coucherait, et la Tarasque glissait trois secondes sans obéir, le Sanglier ne remontait jamais. On ralentit pour lui, et il
     remonte. Quarante degrés de cap gagnés, départs à 6, 7 et 8 m/s */
  l = IDS.map(function (id) { return [6, 7, 8].reduce(function (m, v0) {
    var v = QP.creer(id, terrain(N.terre, devers(22)), { x: 0, z: 0, vitesse: v0 }), j = ordres({ gaz: 1, mode: quatre(id) ? '4rm' : '2rm' }), o = null, i; for (i = 0; i < 400; i++) { j.direction = i < 60 ? 0 : -1; o = QP.aider(v, j, { niveau: 'assiste' }, DT, o); QP.pas(v, o, DT); if (v.pilote.ejecte || i > 60 && (540 - v.cap) % 360 - 180 > 40) break; }
    return Math.max(m, v.pilote.ejecte ? 99 : (i - 60) * DT); }, 0); });
  check('dans un dévers, guidon poussé vers l’amont : il ralentit, et il remonte, sans se coucher', l.every(function (t, i) { return t < (IDS[i] === 'sanglier' ? 4.5 : 2.6); }), IDS.map(function (id, i) { return id + ' ' + f(l[i]) + ' s'; }).join(', '));
});
partie('pente', function () {
  /* maintien : gaz lâchés dans une côte de 20°, il ne recule pas ; et il repart sans reculer */
  ['assiste', 'normal'].forEach(function (niveau) {
    var bas = -99, haut = 99, z0 = null, r = jouer('sanglier', terrain(N.terre, montee(20)), { x: 0, z: 0 }, niveau, function (j, t) { j.mode = '4rm'; j.gamme = 'L'; j.gaz = t < 2.5 ? 0.6 : t < 6 ? 0 : 0.6; }, 10, function (v, t) { if (t > 3.2 && z0 === null) z0 = v.z; if (t > 3.2 && t < 8) bas = Math.max(bas, v.z); haut = v.z; });
    check(niveau + ' : gaz lâchés dans une côte de 20°, il tient ; puis il repart sans reculer', bas - z0 < 0.08 && haut < z0 - 2, 'recul ' + f((bas - z0) * 100) + ' cm');
    if (r.l.length > 9) check('sans bruit', false);
  });
  var r = jouer('sanglier', terrain(N.terre, montee(20)), { x: 0, z: 0 }, 'realiste', function (j) { j.mode = '4rm'; j.gaz = 0; }, 3);
  check('réaliste : il recule', r.v.z > 0.3, f(r.v.z) + ' m');
  /* il pousse trop : assisté, il ne se retourne pas en arrière */
  ['sanglier', 'sauterelle', 'tarasque'].forEach(function (id) {
    var raide = jouer(id, terrain(N.calcaire, montee(37)), { x: 0, z: 0 }, 'assiste', function (j) { j.mode = 'bloque'; j.blocageAr = true; j.gamme = 'L'; j.gaz = 1; }, 7);
    check(id + ' : gaz à fond dans une roche à 37°, assisté, il reste sur ses roues', raide.v.retourne === 0 && raide.v.tangage < 75 && raide.l.indexOf('ejecte') < 0, 'arrivé à ' + f(-raide.v.z) + ' m');
  });
  /* guidon à fond, au pas, dans une côte : assisté, il braque encore. La pente ne prend au guidon que ce qu’elle prend aux pneus, sinon les épingles des pistes ne passent plus */
  ['sanglier', 'grillon'].forEach(function (id) {
    var l = [0, 20].map(function (p) {
      var v = QP.creer(id, terrain(N.gravier, montee(p)), { x: 0, z: 0, vitesse: 2.8 }), j = ordres({ mode: quatre(id) ? '4rm' : '2rm' }), o = null, i, a, x0 = 0, z0 = 0;
      for (i = 0; i < 600 && cap(v) < 90; i++) { if (i < 30) { x0 = v.x; z0 = v.z; } else j.direction = 1; a = Math.sqrt(v.v.x * v.v.x + v.v.z * v.v.z); j.gaz = borne(0.15 + 0.02 * Math.max(0, v.tangage) + (2.8 - a) * 0.6, 0, 1); o = QP.aider(v, j, { niveau: 'assiste' }, DT, o); QP.pas(v, o, DT); }
      return cap(v) < 90 || v.pilote.ejecte ? 99 : Math.sqrt((v.x - x0) * (v.x - x0) + (v.z - z0) * (v.z - z0));
    });
    check(id + ' : assisté, guidon à fond dans une côte de 20°, il tourne : il lui faut moins de deux fois la place qu’à plat', l[0] < 4.5 && l[1] < 8.2, 'un quart de tour en ' + f(l[1]) + ' m ; à plat ' + f(l[0]));
  });
  /* marche arrière au frein */
  ['assiste', 'normal', 'realiste'].forEach(function (niveau) {
    var tAr = null, tAv = null, r = jouer('sanglier', terrain(N.terre), { x: 0, z: 0 }, niveau, function (j, t) { j.gaz = t < 1.5 ? 0.6 : t > 7 ? 0.6 : 0; j.freins = t > 1.5 && t < 3.5 ? 0.8 : t > 3.8 && t < 7 ? 0.6 : 0; }, 10, function (v, t, o) { if (o.arriere && tAr === null) tAr = t; if (t > 7 && v.vitesse > 0.4 && tAv === null) tAv = t; });
    check(niveau + ' : frein relâché puis tenu une demi-seconde, il recule ; les gaz, il repart', tAr > 4.2 && tAr < 4.5 && tAv > 7 && tAv < 9 && r.v.vitesse > 0.4, 'arrière à ' + f(tAr, 2) + ' s');
  });
  ['assiste', 'realiste'].forEach(function (niveau) {
    var tAr = null; jouer('sanglier', terrain(N.boue, null, { vase: 0.6 }), { x: 0, z: 0 }, niveau, function (j, t) { j.gaz = t < 5 ? 1 : 0; j.freins = t < 5 ? 0 : 1; }, 6, function (v, t, o) { if (o.arriere && tAr === null) tAr = t; });
    check(niveau + ' : planté dans la boue profonde, elle passe aussitôt, pour balancer', tAr > 5 && tAr < 5.3, tAr === null ? 'jamais' : 'en ' + f(tAr - 5, 2) + ' s');
  });
  var arr = 0; jouer('sanglier', terrain(N.terre), { x: 0, z: 0, vitesse: 8 }, 'assiste', function (j) { j.gaz = 0; j.freins = 1; }, 5, function (v, t, o) { if (o.arriere) arr++; });
  check('un freinage que l’on garde ne passe jamais la marche arrière', arr === 0);
});
partie('posture', function () {
  function posture(id, sol, dep, vit, dir, joueur, niveau) { var a = 0, c = 0, d = 0, n = 0; jouer(id, sol, dep, niveau || 'assiste', function (j, t, v) { j.mode = '4rm'; j.gaz = v.vitesse < vit ? 0.5 : 0; j.direction = dir || 0; if (joueur) j.penche = joueur; }, 3, function (v, t, o) { if (t > 1) { a += o.penche.avant; c += o.penche.cote; d += +o.debout; n++; } }); return [a / n, c / n, d / n]; }
  var S = 'sanglier', T = N.terre, a = posture(S, terrain(T, montee(20)), { x: 0, z: 0, vitesse: 3 }, 3), b = posture(S, terrain(T, montee(20)), { x: 0, z: 0, cap: 180, vitesse: 3 }, 3), c = posture(S, terrain(T, devers(18)), { x: 0, z: 0, vitesse: 3 }, 3), d = posture(S, terrain(T), { x: 0, z: 0, vitesse: 8 }, 8, 0.8), e = posture(S, terrain(T, function (x, z) { return 0.10 * Math.sin(z * 2.2); }), { x: 0, z: 0, vitesse: 6 }, 6), p = posture(S, terrain(T), { x: 0, z: 0, vitesse: 5 }, 5);
  check('il se penche en avant dans la montée, en arrière dans la descente', a[0] > 0.6 && b[0] < -0.5, f(a[0], 2) + ' et ' + f(b[0], 2));
  check('vers l’amont dans un dévers, vers l’intérieur dans un virage', c[1] < -0.4 && d[1] > 0.4, f(c[1], 2) + ' (aval à droite) et ' + f(d[1], 2) + ' (virage à droite)');
  check('debout dans les bosses, assis sur le plat', e[2] > 0.5 && p[2] < 0.15 && Math.abs(p[1]) < 0.1, f(e[2], 2) + ' et ' + f(p[2], 2));
  a = posture(S, terrain(T, montee(20)), { x: 0, z: 0, vitesse: 3 }, 3, 0, { avant: -0.7, cote: 0.5 }, 'realiste');
  check('le joueur prend la main : le pilote obéit', Math.abs(a[0] + 0.7) < 0.05 && Math.abs(a[1] - 0.5) < 0.05);
});
partie('conseils', function () {
  var SEUL = { niveau: 'assiste', boite: 'auto', seul: true }, FOSSE = { vase: 0.6 };      /* seul : les ponts sont l’affaire du joueur, comme dans les leçons */
  function conseil(id, sol, dep, fj, duree, niveau) { return jouer(id, sol, dep, niveau || 'assiste', fj, duree).conseils; }
  function suit(base) { var tc = 0, dernier = null, mode = base.mode, gamme = base.gamme; return function (j, t, v) { j.gaz = base.gaz; j.mode = mode; j.gamme = gamme; j.blocageAr = mode === 'bloque'; if (v.conseil !== dernier) { dernier = v.conseil; tc = t; } if (dernier && t - tc > 1) { if (/4rm|bloque|2rm/.test(dernier)) mode = dernier; if (/^[LH]$/.test(dernier)) gamme = dernier; } }; }
  var a = conseil('sanglier', terrain(N.terre), { x: 0, z: 0 }, function (j, t, v) { j.gaz = v.vitesse < 10 ? 0.6 : 0.2; }, 15);
  check('sur une piste plate, pas un mot', !a.length, a.join() || undefined);
  a = conseil('sanglier', terrain(N.boue, null, FOSSE), { x: 0, z: 0 }, function (j) { j.gaz = 1; }, 12, SEUL);
  check('livré à lui-même dans la boue en 2RM : « 4RM », et sans clignoter', a[0] === '4rm' && a.length <= 3, a.join(', '));
  a = conseil('sanglier', terrain(N.herbe, montee(18), { humidite: 0.8, gras: 1 }), { x: 0, z: 0 }, suit({ gaz: 1, mode: '2rm', gamme: 'H' }), 16, SEUL);
  check('et dans une côte trempée de 18°, en 2RM et en longue : les quatre roues d’abord', a[0] === '4rm' && a.length <= 4, a.join(', '));
  /* sinon, en assisté, la machine engage ses ponts elle-même : elle le montre, et n’en parle pas */
  var ponts = [], dits = []; ['sanglier', 'tarasque'].forEach(function (id) { [terrain(N.boue, null, FOSSE), terrain(N.herbe, montee(18), { humidite: 0.8, gras: 1 })].forEach(function (sol) {
    var auto = 0, m = jouer(id, sol, { x: 0, z: 0 }, 'assiste', function (j) { j.gaz = 1; }, 8, function (v, t, o) { if (v.transmission.auto && o.mode !== '2rm') auto++; }); ponts.push(auto); dits = dits.concat(m.conseils);
  }); });
  check('assisté, ça patine : les quatre roues puis les blocages s’engagent d’eux-mêmes, et aucun conseil ne les réclame', Math.min.apply(null, ponts) > 60 && !dits.some(function (c) { return /^(4rm|bloque|L)$/.test(c); }), 'engagés de ' + ponts.map(function (n) { return f(n * DT); }).join(', ') + ' s ; dits : ' + dits.join(', '));
  /* bloqué, le pouce toujours enfoncé : il y a toujours une phrase à l’écran, au plus tard après quatre secondes et demie, et elle y reste */
  var muets = []; IDS.forEach(function (id) { [['fosse', N.boue, 0, FOSSE], ['herbe 20°', N.herbe, 20, { humidite: 0.8, gras: 1 }], ['herbe 26°', N.herbe, 26, { humidite: 0.8, gras: 1 }]].forEach(function (c) {
    var tait = 0, coince = 0, x = 0, z = 0; jouer(id, terrain(c[1], montee(c[2]), c[3]), { x: 0, z: 0 }, 'assiste', function (j) { j.gaz = 1; }, 20, function (v) {
      if ((v.x - x) * (v.x - x) + (v.z - z) * (v.z - z) > 1) { x = v.x; z = v.z; coince = 0; } coince += DT; if (coince > 4.5 && !v.conseil) tait += DT;
    }); if (tait > 1.5) muets.push(id + ' ' + c[0] + ' : ' + f(tait) + ' s');
  }); });
  check('bloqué, le pouce enfoncé : on lui dit toujours quoi faire', !muets.length, muets.join(' ; ') || undefined);
  a = conseil('sanglier', terrain(N.terre), { x: 0, z: 0 }, function (j) { j.gaz = 1; j.mode = '4rm'; j.gamme = 'L'; }, 12);
  check('en courte, à fond sur du plat : « H »', a[0] === 'H' && a.length <= 2, a.join(', '));
  /* se balancer, une seconde en arrière, une seconde en avant : dans la mare ordinaire cela sort aussi, sans rien engager */
  var r = jouer('sanglier', terrain(N.boue), { x: 0, z: 0 }, SEUL, function (j, t) { var q = t % 2 < 1; j.mode = '4rm'; j.gaz = q ? 0 : 1; j.freins = q ? 1 : 0; }, 20, function (v) { return Math.abs(v.z) < 2.5; });
  check('arrêté dans la mare, il en sort aussi en se balançant d’avant en arrière', Math.abs(r.v.z) >= 2.5 && r.t < 16, 'en ' + f(r.t, 0) + ' s');
  /* un arbre ou un mur devant : ni les quatre roues, ni la courte, ni le blocage n’y feront rien. On le dit, et devant quoi */
  function contre(quoi, mode, dos, niveau) {
    var o = {}, v, j = ordres({ gaz: dos ? 0 : niveau ? 0.35 : 0.7, mode: mode }), R = { niveau: niveau || 'assiste', boite: 'auto' }, i, c = [], bute = '', o2 = null, z = dos ? 6 : -6; o[quoi === 'arbre' ? 'troncs' : 'murs'] = quoi === 'arbre' ? [{ x: 0.1, z: z, r: 0.18, h: 12, essence: 2 }] : [{ x: 0, z: z, l: 40, L: 0.5, cap: 0, y0: -1, y1: 3 }];
    v = QP.creer('sanglier', terrain(N.terre, null, o), { x: 0, z: 0 });
    for (i = 0; i < 600; i++) { if (dos && i > 20) j.freins = 1; o2 = QP.aider(v, j, R, DT, o2); QP.pas(v, o2, DT); if (v.conseil && c[c.length - 1] !== v.conseil) c.push(v.conseil); bute = v.bute || bute; }
    return { c: c, bute: bute };
  }
  a = contre('arbre', '4rm'); r = contre('mur', '2rm');
  check('arrêté par un arbre, ou par un mur : « reculez », et rien d’autre', a.c.join() === 'recule' && a.bute === 'arbre' && r.c.join() === 'recule' && r.bute === 'mur', a.c.join(', ') + ' (' + a.bute + ') ; ' + r.c.join(', ') + ' (' + r.bute + ')');
  a = contre('arbre', '4rm', true); r = contre('mur', '2rm', true);
  check('le même arbre dans le dos, en reculant : « avancez », jamais « reculez »', a.c.join() === 'avance' && a.bute === 'arbre' && r.c.join() === 'avance' && r.bute === 'mur', a.c.join(', ') + ' (' + a.bute + ') ; ' + r.c.join(', ') + ' (' + r.bute + ')');
  /* sans assistance, rien n’est soufflé à qui roule ; planté, l’écran parle à tout le monde */
  a = []; ['normal', 'realiste'].forEach(function (niv) {
    var m = contre('arbre', '4rm', false, niv), n = contre('mur', '2rm', true, niv), l = conseil('sanglier', terrain(N.terre), { x: 0, z: 0 }, function (j, t) { j.gaz = 1; j.mode = '4rm'; j.gamme = 'L'; j.direction = 0.3 * Math.sin(t); }, 12, niv);
    if (m.c.join() !== 'recule' || n.c.join() !== 'avance' || l.length) a.push(niv + ' : ' + m.c.join('+') + ' ; ' + n.c.join('+') + ' ; ' + l.join('+'));
  });
  check('sans assistance non plus, planté n’est pas muet ; et rien à qui roule', !a.length, a.join(' | ') || undefined);
  /* l’arbre pris de travers : gaz ouverts, la machine pivote autour du tronc et s’y cale plus loin, plus d’un mètre à côté. Elle n’a pas reculé : « reculez » reste affiché */
  a = []; [['sanglier', 0.6, 0, -1], ['sanglier', 0.75, 20, 0], ['tarasque', 0.6, 12, 1]].forEach(function (q) {
    var p = Math.tan(q[2] * Math.PI / 180), v = QP.creer(q[0], terrain(N.litiere, function (x, z) { return -z * p + 0.06 * Math.sin(x * 1.7) * Math.cos(z * 1.3); }, { troncs: [{ x: q[1], z: -7, r: 0.12, h: 9, essence: 2 }] }), { x: 0, z: 0 }), j = ordres({}), o = null, i, tait = 0, pire = 0;
    for (i = 0; i < 900; i++) { j.gaz = i > 20 ? 1 : 0; j.direction = v.z < -5 ? q[3] : 0; o = QP.aider(v, j, { niveau: 'assiste', boite: 'auto' }, DT, o); QP.pas(v, o, DT); if (v.conseil || Math.abs(v.vitesse) > 1) tait = 0; else if (i > 90 && Math.abs(v.vitesse) < 0.3) pire = Math.max(pire, tait += DT); } a.push(pire);
  });
  check('l’arbre pris de travers : elle pivote autour et s’y cale plus loin, et l’écran ne se tait pas', Math.max.apply(null, a) < 2.6, 'muet ' + a.map(function (x) { return f(x); }).join(', ') + ' s au plus');
  /* on vient de lui dire de reculer : il écrase le frein et le garde. Pas besoin de le relâcher pour que la marche arrière passe */
  r = (function () { var v = QP.creer('sanglier', terrain(N.terre, null, { troncs: [{ x: 0.1, z: -6, r: 0.18, h: 12, essence: 2 }] }), { x: 0, z: 0 }), j = ordres({ gaz: 0.7, mode: '4rm' }), o = null, i, dit = 0, loin = 0; for (i = 0; i < 900 && loin < 1.5; i++) { if (v.conseil === 'recule' && !dit) dit = i * DT; if (dit && i * DT > dit + 1) { j.gaz = 0; j.freins = 1; } o = QP.aider(v, j, { niveau: 'assiste', boite: 'auto' }, DT, o); QP.pas(v, o, DT); if (j.freins) loin = Math.max(loin, v.z + 4.6); } return [dit, i * DT, loin]; })();
  check('« reculez » : tenir le frein suffit', r[0] > 0 && r[2] >= 1.5 && r[1] < r[0] + 5, 'dit à ' + f(r[0]) + ' s, dégagé d’un mètre et demi à ' + f(r[1]) + ' s');
  a = conseil('sanglier', terrain(N.boue, null, FOSSE), { x: 0, z: 0 }, function (j) { j.freins = 1; }, 12, SEUL);
  check('en marche arrière dans la boue : rien sur la boîte ni sur les ponts', !a.some(function (c) { return /^(4rm|2rm|bloque|L|H)$/.test(c); }), a.join(', ') || undefined);
  a = conseil('sanglier', terrain(N.terre, montee(16)), { x: 0, z: 0, vitesse: 4 }, function (j) { j.gaz = 1; j.mode = '4rm'; }, 8);
  check('il monte bien, en longue : on ne lui parle pas de la courte', a.indexOf('L') < 0, a.join(', ') || undefined);
});

/* ================================================================== la roche : une face arrête, une arête porte, une roue n’entre jamais dedans */
partie('roche', function () {
  /* un ressaut de h mètres à six mètres devant : lancé, personne aux gaz, freins serrés au contact */
  function contre(id, h, vit) {
    var F = QP.VEHICULES[id], v = QP.creer(id, terrain(N.calcaire, function (x, z) { return z < -6 ? h : 0; }), { x: 0, z: -4.4 + F.essieux[1], vitesse: vit }), o = ordres(), y0 = v.y, r = { haut: 0, entre: -9, couche: false, ejecte: false, choc: 0 };
    rouler(v, function (v) { if (v.vitesse < vit - 0.5) o.freins = 1; return o; }, 2.2, function (v) {
      r.haut = Math.max(r.haut, v.y - y0 - (v.z < -6.3 ? h : 0));
      v.roues.forEach(function (w) { if (w.y < h && w.z > -7.5) r.entre = Math.max(r.entre, -6 - w.z); });                    /* le moyeu ; à ras, il est à un rayon devant la face */
      v.evenements.forEach(function (e) { if (e.t === 'choc') r.choc = Math.max(r.choc, e.force); }); r.ejecte = r.ejecte || v.pilote.ejecte;
    });
    r.couche = v.retourne > 0; return r;
  }
  var n = 0, l = [], haut = 0, entre = -9, best = 0;
  IDS.forEach(function (id) { [[1, 4], [1, 7], [2, 4], [2, 7], [2, 17]].forEach(function (c) { var r = contre(id, c[0], c[1]); n++; if (r.couche && c[1] < 9) l.push(id + ' ' + c.join(' m, ') + ' m/s'); haut = Math.max(haut, r.haut); entre = Math.max(entre, r.entre); }); });
  check('une paroi d’un ou deux mètres, à 14 ou 25 km/h : elle arrête, elle ne retourne personne', !l.length, n + ' chocs' + (l.length ? ', couchés : ' + l.join(' ; ') : ''));
  check('elle ne catapulte pas, même à 60 km/h', haut < 0.6, 'la caisse monte de ' + f(haut, 2) + ' m au plus');
  IDS.forEach(function (id) { [0.6, 1.2].forEach(function (h) { entre = Math.max(entre, contre(id, h, 13).entre); }); });
  check('aucun moyeu n’entre dans la roche, jusqu’à 60 km/h', entre < -0.02, 'au plus près, le moyeu reste à ' + f(-entre * 100) + ' cm devant la face');
  /* une corniche que l’on longe au pas, et qui se rapproche : la roue de droite n’a plus que la moitié, puis le quart de sa bande sur la roche */
  l = [];
  IDS.forEach(function (id) { [0.25, 0.45, 0.70].forEach(function (h) {
    var F = QP.VEHICULES[id], W = F.largeur[0], v = QP.creer(id, terrain(N.calcaire, function (x, z) { return x > F.voies[0] + W * (0.55 + 0.25 * z) ? -h : 0; }), { x: 0, z: 0 }), y0 = v.roues[1].y, P = auPas(id, 1.3), o = ordres({ mode: quatre(id) ? '4rm' : '2rm', gamme: 'L' }), part = 1;
    rouler(v, function (v) { return droit(v, P(v, o)); }, 6, function (v) { var w = v.roues[1]; if (y0 - w.y > 0.06) return false; part = 0.5 + (F.voies[0] + W * (0.55 + 0.25 * w.z) - w.x) / W; });
    if (!(part < 0.25)) l.push(id + ' ' + h * 100 + ' cm, à ' + f(part * 100, 0) + ' %'); best = Math.max(best, part);
  }); });
  check('au bord d’une corniche de 25, 45 ou 70 cm, une roue à moitié dans le vide porte encore', !l.length, l.length ? 'tombées : ' + l.join(' ; ') : 'elle lâche à ' + f(best * 100, 0) + ' % de sa bande sur la roche, au plus tôt');
});

/* ================================================================== le même choc, la même chute, quel que soit l’obstacle */
partie('chute', function () {
  function choc(id, genre, vit) {
    var o = genre === 'roche' ? {} : genre === 'mur' ? { murs: [{ x: 0, z: -6.4, l: 6, L: 0.8, y0: 0, y1: 1.8, cap: 0, nature: N.calcaire }] } : { troncs: [{ x: 0, z: -6.2, r: 0.2, h: 12, essence: 1 }] };
    var v = QP.creer(id, terrain(N.terre, genre === 'roche' ? function (x, z) { return z < -6 ? 1.8 : 0; } : null, o), { x: 0, z: 0, vitesse: vit }), r = { ej: false, choc: 0 };
    rouler(v, ordres(), 2.5, function (v) { v.evenements.forEach(function (e) { if (e.t === 'choc') r.choc = Math.max(r.choc, e.force); if (e.t === 'ejecte') r.ej = true; }); });
    return r;
  }
  ['sanglier', 'sauterelle'].forEach(function (id) {
    var l = [3.5, 9].map(function (vit) { return ['roche', 'mur', 'tronc'].map(function (g) { return choc(id, g, vit); }); });
    check(id + ' : à 13 km/h il reste en selle, à 32 il est éjecté, et le choc annoncé est le même contre la roche, un mur ou un tronc', l[0].every(function (r) { return !r.ej; }) && l[1].every(function (r) { return r.ej && r.choc > 6.5 && r.choc < 12; }), l.map(function (m) { return m.map(function (r) { return f(r.choc) + (r.ej ? ' éjecté' : ''); }).join(', '); }).join(' ; '));
  });
  /* une culbute à 60 km/h en sous-bois, contre un talus raide : la tôle plie, la terre se tasse, et l’arceau ou le guidon s’arrête là */
  var pire = 0, qui = '';
  ['sanglier', 'grillon', 'tarasque'].forEach(function (id) {
    var S = terrain(N.litiere, function (x, z) { return z < -12 ? Math.min(1.1, (-12 - z) * 1.2) : 0; }), v = QP.creer(id, S, { x: 0, z: 0, vitesse: 60 / 3.6 }), K = v._s.K;
    rouler(v, ordres(), 3.5, function (v) {
      var q = v.q, i, a, b, c, x, y, z, e;
      for (i = 0; i < K.np; i++) {                                              /* les points durs de la caisse, sauf le casque */
        if (i === K.casque) continue;
        a = K.cx[i] + K.xc; b = K.cy[i] + K.yc; c = K.cz[i] + K.zc; x = 2 * (q.y * c - q.z * b); y = 2 * (q.z * a - q.x * c); z = 2 * (q.x * b - q.y * a);
        e = S.hauteur(v.x + a + q.w * x + q.y * z - q.z * y, v.z + c + q.w * z + q.x * y - q.y * x) - (v.y + b + q.w * y + q.z * x - q.x * z); if (e > pire) { pire = e; qui = id; }
      }
    });
  });
  check('une culbute à 60 km/h en sous-bois : la caisse ne plonge pas dans le sol', pire < 0.24, f(pire * 100, 0) + ' cm au plus (' + qui + ')');
});

/* ================================================================== le sol meuble : on y patine, on s’y enterre, on en ressort */
partie('meuble', function () {
  var l = [], pire = 99, mou = ['sable', 'labour', 'herbe', 'litiere'], R = { niveau: 'normal' }, d, dd, v, i, o, j, S, t, r;
  /* départs gaz à fond sur du plat sec, en deux roues motrices, sans l’antipatinage du débutant */
  IDS.forEach(function (id) { mou.forEach(function (n) {
    v = QP.creer(id, terrain(N[n]), { x: 0, z: 0 }); j = ordres({ gaz: 1 }); o = null; for (i = 0; i < 200; i++) { o = QP.aider(v, j, R, DT, o); QP.pas(v, o, DT); }
    pire = Math.min(pire, -v.z); if (-v.z < 7) l.push(id + ' ' + n + ' ' + f(-v.z) + ' m');
  }); });
  check('à plat et au sec, gaz à fond en deux roues motrices, personne ne s’enterre sur place', !l.length, l.length ? l.join(' ; ') : f(pire, 0) + ' m au moins en trois secondes');
  /* trois secondes de gaz contre un mur, sur la terre sèche : il gratte, puis il ressort en marche arrière */
  l = [];
  IDS.forEach(function (id) {
    S = terrain(N.terre, null, { murs: [{ x: 0, z: -3.2, l: 8, L: 0.6, y0: 0, y1: 1.8, cap: 0, nature: N.calcaire }] }); v = QP.creer(id, S, { x: 0, z: 0 }); j = ordres({ gaz: 1 }); o = null; d = 0;
    for (i = 0; i < 270; i++) { o = QP.aider(v, j, R, DT, o); QP.pas(v, o, DT); } v.roues.forEach(function (w) { d = Math.max(d, S.profondeur(w.x, w.z)); });
    j.gaz = 0.4; j.arriere = true; r = v.z; t = 0; for (i = 0; i < 360 && v.z - r < 1.5; i++) { o = QP.aider(v, j, R, DT, o); QP.pas(v, o, DT); t += DT; }
    if (!(d < 0.09 && v.z - r >= 1.5)) l.push(id + ' trou de ' + f(d * 100, 0) + ' cm, recule de ' + f(v.z - r) + ' m'); pire = Math.max(pire > 9 ? 0 : pire, t);
  });
  check('bloqué contre un mur sur la terre sèche, il gratte sans s’enterrer, et repart en marche arrière', !l.length, l.length ? l.join(' ; ') : 'en ' + f(pire) + ' s au plus');
  /* dans la boue : la profondeur annoncée est la vraie, la roue est au fond de son trou ou le ventre porte. On ne regarde que les machines restées sur place, et leurs roues qui portent : la Sauterelle, elle,
     fait vingt-cinq mètres en rebondissant, et une roue en l’air ne s’enfonce dans rien. Comptées, elles faisaient échouer l’essai une fois sur cinq, pour un départ décalé d’un millième de millimètre */
  l = []; d = 0; r = 0;
  IDS.forEach(function (id) {
    S = terrain(N.boue, null, { humidite: 0.4, vase: 0.6 }); v = QP.creer(id, S, { x: 0, z: 0 }); rouler(v, ordres({ gaz: 1, mode: quatre(id) ? '4rm' : '2rm' }), 5); var F = QP.VEHICULES[id], poids = 0; if (v.x * v.x + v.z * v.z > 1) return; r++;
    v.roues.forEach(function (w, i) { poids += w.charge; var bas = Math.max(0, F.rayon[i > 1 ? 1 : 0] * Math.cos(v.roulis * RAD) - w.y); dd = Math.abs(w.enfonce - bas); if (dd > 0.04 && w.charge > 0) l.push(id + ' : annoncé ' + f(w.enfonce * 100, 0) + ' cm, vrai ' + f(bas * 100, 0)); d = Math.max(d, w.enfonce); });
    poids = 1 - poids / ((F.masse + F.pilote) * G); v.roues.forEach(function (w, i) { var vide = S.profondeur(w.x, w.z) - (F.rayon[i > 1 ? 1 : 0] - w.y); if (vide > 0.07 && poids < 0.1) l.push(id + ' : ' + f(vide * 100, 0) + ' cm de vide sous une roue'); });
  });
  check('planté dans la boue : l’enfoncement annoncé est le vrai, et la roue touche le fond, ou le ventre porte', !l.length && d > 0.2 && r > 1, (l.length ? l.join(' ; ') : 'jusqu’à ' + f(d * 100, 0) + ' cm') + ' ; ' + r + ' machines plantées');
  /* tirer demande de patiner : au pas dans le sable, glissement des roues arrière dans 4 puis 10° */
  l = [4, 10].map(function (a) {
    v = QP.creer('sanglier', terrain(N.sable, montee(a)), { x: 0, z: 0 }); var P = auPas('sanglier', 1.5), o = ordres({ mode: '4rm', gamme: 'L' }), s = 0, n = 0;
    rouler(v, function (v) { return droit(v, P(v, o)); }, 5, function (v, t) { if (t > 2.5) { s += v.roues[2].glisse + v.roues[0].glisse; n += 2; } }); return s / n;
  });
  check('dans le sable, tirer demande de patiner, et tirer plus fort patiner davantage', l[0] > 0.012 && l[1] > 1.8 * l[0] && l[1] < 0.3, 'glissement ' + f(l[0] * 100) + ' % dans 4°, ' + f(l[1] * 100) + ' % dans 10°');
});

/* ================================================================== arrêté, il se tait ; secoué, il se rattrape */
partie('calme', function () {
  function cahot(x, z) {                                                     /* des pierres de 28 cm, au hasard mais toujours les mêmes, tous les 70 cm */
    function p(i, j) { var a = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return (a - Math.floor(a)) * 0.28; }
    x /= 0.7; z /= 0.7; var i = Math.floor(x), j = Math.floor(z), u = x - i, w = z - j; u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w);
    return (p(i, j) * (1 - u) + p(i + 1, j) * u) * (1 - w) + (p(i, j + 1) * (1 - u) + p(i + 1, j + 1) * u) * w;
  }
  var l = [], n = 0, pire = 0, sol = terrain(N.calcaire, cahot), R = { niveau: 'assiste' };
  ['sanglier', 'grillon', 'sauterelle'].forEach(function (id) { for (var k = 0; k < 5; k += 2) {
    var v = QP.creer(id, sol, { x: (k * 7.3) % 9, z: -k * 3.7, cap: k * 77 }), j = ordres({ mode: '4rm' }), o = null, i, a = 99, b = -99, x0 = v.x, z0 = v.z, d;
    for (i = 0; i < 420; i++) { o = QP.aider(v, j, R, DT, o); QP.pas(v, o, DT); if (i > 300) { a = Math.min(a, v.roulis); b = Math.max(b, v.roulis); } }
    d = Math.sqrt((v.x - x0) * (v.x - x0) + (v.z - z0) * (v.z - z0)); n++; pire = Math.max(pire, b - a); if (b - a > 0.4 || d > 0.10) l.push(id + ' n° ' + k + ' : ' + f(b - a) + '°, ' + f(d * 100, 0) + ' cm');
  } });
  check('arrêté dans les pierres, en assisté, sans que personne ne touche à rien : il ne se balance pas', !l.length, l.length ? l.join(' ; ') : n + ' endroits, ' + f(pire, 2) + '° au plus');
  /* garé dans une pente, il reçoit un coup de 0,7 m/s vers le bas */
  l = []; pire = 0;
  ['assiste', 'normal'].forEach(function (niv) { [['sanglier', 0], ['sanglier', 180], ['grillon', 0], ['grillon', 180]].forEach(function (c) {
    var v = QP.creer(c[0], terrain(N.herbe, montee(20)), { x: 0, z: 0, cap: c[1] }), j = ordres(), o = null, i, z0;
    for (i = 0; i < 240; i++) { if (i === 90) { z0 = v.z; v._s.jz += v._s.K.M * 0.7 * Math.cos(20 * RAD); v._s.jy -= v._s.K.M * 0.7 * Math.sin(20 * RAD); } o = QP.aider(v, j, { niveau: niv }, DT, o); QP.pas(v, o, DT); }
    pire = Math.max(pire, v.z - z0); if (v.z - z0 > 0.4 || allure(v) > 0.02) l.push(c[0] + ' ' + niv + ' ' + c[1] + '° : ' + f(v.z - z0) + ' m');
  }); });
  check('garé dans une pente de 20°, une bourrade le fait à peine bouger, il se retient', !l.length, l.length ? l.join(' ; ') : f(pire * 100, 0) + ' cm au plus');
  /* un chemin en tôle ondulée : des secousses, mais pas une rafale de chocs */
  l = ['sanglier', 'tarasque'].map(function (id) {
    var v = QP.creer(id, terrain(N.gravier, function (x, z) { return 0.05 * Math.sin(z * 2 * Math.PI / 1.1); }), { x: 0, z: 0, vitesse: 9 }), n = 0;
    rouler(v, function (v) { return ordres({ gaz: v.vitesse < 10 ? 0.5 : 0.1 }); }, 5, function (v) { v.evenements.forEach(function (e) { if (e.t === 'choc') n++; }); }); return n / 5;
  });
  check('sur la tôle ondulée, pas de chocs en rafale', Math.max(l[0], l[1]) < 3.6, l.map(function (x) { return f(x); }).join(' et ') + ' par seconde');
});

/* ================================================================== le débutant freine quand il a peur, change d’avis, se plante, recule */
partie('manoeuvres', function () {
  var R = { niveau: 'assiste' }, l = [], pire = 0;
  function joue(v, j, duree, chaque, niveau) { var o = null, i, r = niveau || R; for (i = 0; i < duree * 60; i++) { if (chaque && chaque(v, i * DT, j) === false) break; o = QP.aider(v, j, r, DT, o); QP.pas(v, o, DT); } return i * DT; }
  /* un tremplin d’un mètre, à 45 km/h, le frein écrasé du bord jusqu’à terre */
  IDS.forEach(function (id) { if (id === 'tarasque') return;
    var v = QP.creer(id, terrain(N.terre, function (x, z) { var d = -z - 12; return d < 0 ? 0 : d < 5 ? d * d / 25 : d < 14 ? 1 - (d - 5) / 9 : 0; }), { x: 0, z: 0, vitesse: 12.5 }), ev = [], bas = 0, vol = false;
    joue(v, ordres({ mode: quatre(id) ? '4rm' : '2rm' }), 3.5, function (v, t, j) { note(ev)(v); if (!v.auSol && v.z < -14) vol = true; if (v.air > 0 && v.auSol === 0) bas = Math.min(bas, v.tangage); j.freins = v.z < -16 && !(vol && v.auSol) ? 1 : 0; j.gaz = v.z > -16 ? borne(0.4 + 0.3 * (12.5 - v.vitesse), 0, 1) : 0; });
    pire = Math.min(pire, bas); if (!vol || ev.indexOf('ejecte') >= 0 || v.retourne > 0) l.push(id);
  });
  check('assisté, il écrase le frein du bord d’un tremplin jusqu’à terre : il retombe sur ses roues', !l.length, (l.length ? 'tombés : ' + l.join(', ') + ' ; ' : '') + 'nez en bas de ' + f(-pire, 0) + '° au plus');
  /* gaz à fond, l’antipatinage ne coupe pas trop : la vitesse ne redescend jamais */
  l = []; pire = 0;
  ['sanglier', 'tarasque'].forEach(function (id) { ['terre', 'herbe'].forEach(function (n) {
    var h = [], creux = 0; joue(QP.creer(id, terrain(N[n]), { x: 0, z: 0 }), ordres({ gaz: 1 }), 8, function (v) { h.push(v.vitesse); var k = h.length; if (k > 60) creux = Math.min(creux, (h[k - 1] - h[k - 13]) / 0.2); });
    pire = Math.min(pire, creux); if (creux < -1.2) l.push(id + ' ' + n + ' ' + f(creux));
  }); });
  check('gaz à fond sur la terre et l’herbe, il accélère sans hoquet', !l.length, l.length ? l.join(' ; ') : 'au pire ' + f(pire) + ' m/s²');
  /* la marche arrière demandée en roulant, gaz ouverts : il s’arrête, puis il recule ; et l’inverse */
  l = []; pire = 0;
  IDS.forEach(function (id) { ['assiste', 'realiste'].forEach(function (niv) { [4, -3].forEach(function (vit) {
    var v = QP.creer(id, terrain(N.terre), { x: 0, z: 0, vitesse: vit }), t = joue(v, ordres({ gaz: 0.6, arriere: vit > 0 }), 6, function (v) { return vit > 0 ? v.vitesse > -0.5 : v.vitesse < 0.5; }, { niveau: niv });
    pire = Math.max(pire, t); if (t > 3) l.push(id + ' ' + niv + ' à ' + vit + ' m/s : ' + f(t) + ' s');
  }); }); });
  check('changer de sens en roulant, gaz ouverts : il obéit', !l.length, l.length ? l.join(' ; ') : 'en ' + f(pire) + ' s au plus');
  l = IDS.map(function (id) { var v = QP.creer(id, terrain(N.terre), { x: 0, z: 0 }); joue(v, ordres({ gaz: 1, arriere: true }), 8, null, { niveau: 'realiste' }); return -v.vitesse * 3.6; });
  check('en marche arrière, un limiteur vers 22 km/h, comme sur les vrais', Math.min.apply(null, l) > 14 && Math.max.apply(null, l) < 25, l.map(function (x) { return f(x, 0); }).join(', ') + ' km/h');
  /* une côte d’herbe de 25° manquée en deux roues motrices : le conseil vient, on le suit, il monte */
  function suivre(id, sol, duree, but, h) {
    var v = QP.creer(id, sol, { x: 0, z: 0 }), j = ordres({ gaz: 1 }), dits = [], recule = 0, t;
    t = joue(v, j, duree, function (v, t, j) {
      var c = v.conseil; if (c && dits[dits.length - 1] !== c) dits.push(c);
      if (c === '4rm') j.mode = '4rm'; else if (c === 'bloque') { j.mode = 'bloque'; j.blocageAr = true; } else if (c === 'L') j.gamme = 'L'; else if (c === 'recule' && recule <= 0) recule = 3; else if (c === 'treuil' || c === 'balancer') return dits.push('…') && false;
      recule -= DT; j.arriere = recule > 0; j.gaz = recule > 0 ? 0.5 : 1; return !but(v);
    }); return { v: v, dits: dits, t: t, ok: but(v) };
  }
  var trempe = { humidite: 0.8, gras: 1 }, a = suivre('sanglier', terrain(N.herbe, function (x, z) { return z > -3 ? 0 : (-z - 3) * tangente(25); }), 20, function (v) { return v.z < -25; }), b = suivre('tarasque', terrain(N.terre, montee(27)), 20, function (v) { return v.z < -12; });
  check('une côte d’herbe de 25°, une de terre de 27°, prises de l’arrêt : elles se montent du premier coup, sans un mot', a.ok && b.ok && !a.dits.length && !b.dits.length, f(a.t, 0) + ' et ' + f(b.t, 0) + ' s' + (a.dits.length + b.dits.length ? ' ; ' + a.dits.concat(b.dits).join(', ') : ''));
  a = suivre('sanglier', terrain(N.herbe, function (x, z) { return z > 3 ? 0 : (3 - z) * tangente(22); }, trempe), 60, function (v) { return v.z < -12; });
  check('une côte trempée de 22° manquée : « reculez », on reprend de l’élan, on la monte, et le treuil n’est pas le premier', a.ok && a.dits[0] === 'recule', a.dits.join(', ') + ' (' + f(a.t, 0) + ' s)');
  /* sans treuil dans la même côte : reculer, puis descendre de la selle et pousser */
  var gl = QP.creer('grillon', terrain(N.herbe, montee(18), trempe), { x: 0, z: 0 }), jl = ordres({ gaz: 1 }), dl = []; a = joue(gl, jl, 60, function (v, t, j) { var c = v.conseil; if (c && dl[dl.length - 1] !== c) dl.push(c); if (c === 'pousser') j.pousser = true; j.arriere = !j.pousser && c === 'recule'; j.gaz = j.pousser || j.arriere ? 0.4 : 1; return v.z > -12; });
  check('le petit quad, sans treuil, dans une côte trempée de 18° : « reculez », puis « poussez », et il la monte', gl.z <= -12 && dl.indexOf('recule') >= 0 && dl.indexOf('pousser') >= 0, dl.join(', ') + ' (' + f(a, 0) + ' s)');
  /* le petit quad planté dans une fosse de boue qui remonte, sans treuil : le pilote descend et pousse */
  var FOND = { vase: 0.6 };
  var g = QP.creer('grillon', terrain(function (x, z) { return z < 2 && z > -5 ? N.boue : N.terre; }, montee(4), FOND), { x: 0, z: 0 }), dit = false, pied = 0, sorti;
  sorti = joue(g, ordres({ gaz: 1 }), 60, function (v, t, j) { if (v.conseil === 'pousser') dit = true; j.pousser = dit && v.z > -6; j.gaz = dit ? 0.35 : 1; pied = Math.max(pied, v.pilote.apied); return v.z > -7; });
  check('planté dans la boue et sans treuil : « descendre et pousser », et il en sort', dit && pied > 0.9 && g.z <= -7 && sorti < 25, 'en ' + f(sorti, 0) + ' s'); joue(g, ordres(), 2);
  check('puis il remonte en selle', g.pilote.apied < 0.05 && !g.pilote.ejecte);
  /* remis sur ses roues : sur du ferme s’il était pris dans la boue, et dans le sens de la pente si elle est forte */
  var w = QP.creer('sauterelle', terrain(function (x, z) { return z < -3 ? N.boue : N.terre; }, null, FOND), { x: 0, z: 0 }), pris; joue(w, ordres({ gaz: 1 }), 5, function (v) { return v.z > -4.6; }); pris = w.z; QP.redresser(w);
  var e = QP.creer('sanglier', terrain(N.terre, devers(34)), { x: 0, z: 0 }); QP.redresser(e); rouler(e, ordres({ freins: 1 }), 2);
  check('redresser : hors de la boue, et debout même en travers d’une pente de 34°', pris < -4 && w.z > -2.5 && e.retourne === 0 && !e.pilote.ejecte && Math.abs(e.roulis) < 34, 'pris à ' + f(-3 - pris) + ' m du bord, reposé ' + f(w.z + 3) + ' m avant ; dans la pente, roulis ' + f(e.roulis, 0) + '°');
  /* au niveau normal, un pouce tout ou rien : le quad sport se cabre, il ne se retourne pas */
  l = ['goudron', 'terre'].map(function (n) { var v = QP.creer('sauterelle', terrain(N[n]), { x: 0, z: 0 }), m = 0, t = joue(v, ordres({ gaz: 1 }), 6, function (v) { m = Math.max(m, v.tangage); return !v.pilote.ejecte && v.vitesse < 50 / 3.6; }, { niveau: 'normal' }); return { ok: v.vitesse >= 50 / 3.6, t: t, m: m }; });
  check('normal, gaz à fond d’un coup : la Sauterelle lève les roues et garde son pilote', l[0].ok && l[1].ok, l.map(function (r) { return '50 km/h en ' + f(r.t) + ' s, ' + f(r.m, 0) + '°'; }).join(' ; '));
});

/* ================================================================== sur deux roues : assisté, la machine se remet d’elle-même ; en réaliste, elle tombe */
partie('rattrape', function () {
  function penche(id, roulis, niveau, tours) {                                 /* lâché en équilibre sur deux roues, de tant de degrés, personne aux gaz */
    var v = QP.creer(id, terrain(N.terre), { x: 0, z: 0, vitesse: 3 }), S = v._s, a = roulis * RAD, o = null, j = ordres(), i, m = { l: [] };
    S.qx = S.qy = 0; S.qz = -Math.sin(a / 2); S.qw = Math.cos(a / 2); S.gy += QP.VEHICULES[id].voies[0] * Math.sin(Math.abs(a)); S.wz = -(tours || 0) * Math.sign(roulis);
    for (i = 0; i < 180; i++) { o = QP.aider(v, j, { niveau: niveau }, DT, o); QP.pas(v, o, DT); note(m.l)(v); } m.v = v; return m;
  }
  var l = [], n = 0, tombe = 0; Math.sign = Math.sign || function (x) { return x < 0 ? -1 : 1; };
  IDS.forEach(function (id) { [-1, 1].forEach(function (c) { var r = penche(id, c * 46, 'assiste', 0.8); n++; if (Math.abs(r.v.roulis) > 5 || r.v.retourne || r.l.indexOf('ejecte') >= 0) l.push(id + ' ' + f(r.v.roulis, 0) + '°'); }); });
  check('assisté, sur deux roues à 46° et basculant encore : il retombe sur ses quatre roues, pilote en selle, et ne se dandine pas', !l.length, l.length ? l.join(' ; ') : n + ' fois sur ' + n);
  ['sanglier', 'grillon', 'sauterelle'].forEach(function (id) { var r = penche(id, 46, 'realiste', 0.8); if (r.v.retourne > 0 || r.l.indexOf('ejecte') >= 0) tombe++; });
  check('réaliste, le même geste le couche : la physique, elle, ne triche pas', tombe === 3, tombe + ' sur 3');
  /* une côte trop raide, il cale, il recule : le frein ne le fait plus passer par-dessus */
  l = []; n = 0;
  IDS.forEach(function (id) { ['assiste', 'normal'].forEach(function (niv) { [34, 40].forEach(function (p) {
    var v = QP.creer(id, terrain(N.herbe, function (x, z) { return z > -4 ? 0 : Math.min(-z - 4, 9) * tangente(p); }, { humidite: 0.4 }), { x: 0, z: 0 }), j = ordres(), o = null, ev = [], i;
    for (i = 0; i < 600; i++) { j.gaz = i < 150 ? 1 : 0; j.freins = i > 170 ? 1 : 0; o = QP.aider(v, j, { niveau: niv }, DT, o); QP.pas(v, o, DT); note(ev)(v); } n++; if (v.retourne > 0 || ev.indexOf('ejecte') >= 0) l.push(id + ' ' + niv + ' ' + p + '°');
  }); }); });
  check('une côte d’herbe de 34 ou 40° que l’on rate, puis le frein à fond : personne ne passe par-dessus', !l.length, l.length ? l.join(' ; ') : n + ' essais');
});

/* ================================================================== au pas, le pilote se penche sans courir après sa machine : une secousse s'éteint, elle ne l'entretient pas */
partie('dandine', function () {
  var l = [], pire = 0, n = 0;
  ['grillon', 'sauterelle', 'sanglier'].forEach(function (id) { ['assiste', 'normal', 'realiste'].forEach(function (niv) { [1, 2, 3, 4.5].forEach(function (vit) {
    var v = QP.creer(id, terrain(N.terre), { x: 0, z: 0, vitesse: vit }), S = v._s, a = 20 * RAD, o = null, j = ordres(), i, m = 0;
    S.qx = S.qy = 0; S.qz = -Math.sin(a / 2); S.qw = Math.cos(a / 2); S.gy += QP.VEHICULES[id].voies[0] * Math.sin(a);
    for (i = 0; i < 240; i++) { j.gaz = v.vitesse < vit ? 0.25 : 0.02; o = QP.aider(v, j, { niveau: niv }, DT, o); QP.pas(v, o, DT); if (i > 180) m = Math.max(m, Math.abs(v.roulis)); }
    n++; pire = Math.max(pire, m); if (m > 1.5) l.push(id + ' ' + niv + ' à ' + vit + ' m/s ' + f(m) + '°');
  }); }); });
  check('au pas, une secousse de 20° s’éteint en trois secondes : le pilote ne fait pas danser sa machine', !l.length, l.length ? l.join(' ; ') : n + ' essais, ' + f(pire) + '° au plus ensuite');
});

/* ================================================================== une piste : le pouce enfoncé, les aides la tiennent */
/* un chemin fabriqué : suite de [rayon (> 0 : à droite ; 0 : tout droit), longueur], un point par mètre, avec les mêmes questions que sur une vraie carte */
function chemin(virages, largeur, o) {
  var pts = [], x = 0, z = 0, c = 0, sol, n;
  virages.forEach(function (w) { for (var k = 0; k < w[1]; k++) { pts.push([x, z]); if (w[0]) c += 1 / w[0]; x += Math.sin(c); z -= Math.cos(c); } });
  n = pts.length; sol = terrain(o.nature, o.hauteur, o);
  function en(k, t, q) { var a = pts[k], b = pts[k + 1]; q.piste = 0; q.s = k + t; q.x = a[0] + (b[0] - a[0]) * t; q.z = a[1] + (b[1] - a[1]) * t; q.cap = (Math.atan2(b[0] - a[0], a[1] - b[1]) / RAD + 360) % 360; q.largeur = largeur; q.nature = o.nature; return q; }
  sol.pistes = [{ nom: 'essai', nature: o.nature, largeur: largeur, longueur: n - 1, pts: pts }];
  sol.surPiste = function (p, s, q) { s = borne(s, 0, n - 1.001); q = en(Math.floor(s), s - Math.floor(s), q || {}); q.ecart = 0; return q; };
  sol.pistePres = function (x, z, r, q) {
    var k, m = -1, mt = 0, d = r * r, ux, uz, dx, dz, t; q = q || {};
    for (k = 0; k < n - 1; k++) { dx = x - pts[k][0]; dz = z - pts[k][1]; if (dx * dx + dz * dz > (r + 1) * (r + 1)) continue; ux = pts[k + 1][0] - pts[k][0]; uz = pts[k + 1][1] - pts[k][1]; t = borne(dx * ux + dz * uz, 0, 1); dx -= t * ux; dz -= t * uz; if (dx * dx + dz * dz < d) { d = dx * dx + dz * dz; m = k; mt = t; } }
    if (m < 0) return null; en(m, mt, q); q.ecart = (x - q.x) * Math.cos(q.cap * RAD) + (z - q.z) * Math.sin(q.cap * RAD); return q;
  };
  return sol;
}
/* un débutant : il vise la piste un peu plus loin, avec un quart de seconde de retard, la main qui tremble, les gaz à fond ou rien. pouce : jamais il ne le relève */
function conduire(S, id, D, graine, duree, pouce) {
  if (S.fenetre) S.fenetre.suivre(D.x, D.z, 1e9);
  var v = QP.creer(id, S, { x: D.x, z: D.z, cap: D.cap }), K = v._s.K, j = ordres({ mode: quatre(id) ? '4rm' : '2rm' }), reg = { niveau: 'assiste' }, o = null, file = [], P = {}, Q = {}, sens = 0, i, a, b, c, e, x, lon, L, u, us = 0, bruit = 0, g = graine, r = { v: v, ok: true, dehors: 0, dist: 0, loin: 0, bout: 99, lent: 99, va: 0, trop: 0, l: [] }, fr = 0;
  for (i = 0; i < 60 * duree; i++) {
    if (S.fenetre) S.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z);
    a = S.pistePres(v.x, v.z, 15, P); x = [0, 0, 0.4];
    if (a) {
      if (!sens) { e = ((v.cap - a.cap) % 360 + 540) % 360 - 180; sens = Math.abs(e) < 90 ? 1 : -1; }
      L = Math.max(3.5, v.vitesse * 0.9); lon = S.pistes[a.piste].longueur; b = S.surPiste(a.piste, borne(a.s + sens * L, 0, lon), Q); r.reste = sens > 0 ? lon - a.s : a.s;
      e = ((Math.atan2(b.x - v.x, v.z - b.z) / RAD - v.cap) % 360 + 540) % 360 - 180;
      c = Math.min(K.braquage, Math.atan(K.L * 4.2 / (v.vitesse * v.vitesse + 0.8)) + 3 * RAD * Math.min(1, v.vitesse / 6));
      x[0] = borne((e < 0 ? -1 : 1) * Math.pow(Math.abs(e) * RAD * 2.4 * K.L / L / c, 0.8), -1, 1);
      x[1] = v.vitesse < Math.min(10, v.allure || 10) ? 1 : 0; x[2] = v.vitesse > Math.min(11, (v.allure || 11) * 1.1) || r.reste < 12 ? 0.5 : 0;
      e = Math.abs(a.ecart) - a.largeur / 2; r.loin = Math.max(r.loin, e); if (e > 0.5) r.dehors++;
      if (r.reste < 5) { r.bout = Math.min(r.bout, v.vitesse); if (pouce) break; }
    } else { r.dehors++; r.loin = 15; }
    if (pouce) { x[1] = 1; x[2] = 0; }
    g = g * 16807 % 2147483647; bruit += (g / 2147483647 - 0.5) * 0.1 - bruit * 0.06; x[0] = borne(x[0] + bruit, -1, 1);
    file.push(x); if (file.length > 15) { x = file.shift(); j.direction = x[0]; j.gaz = x[1]; j.freins = x[2]; }
    u = process.cpuUsage(); o = QP.aider(v, j, reg, DT, o); QP.pas(v, o, DT); u = process.cpuUsage(u); r.va += Math.abs(o.freins - fr); fr = o.freins; if (v.allure > 0 && v.vitesse > 1.15 * v.allure) r.trop++; us += u.user + u.system; note(r.l)(v); if (v.allure > 0) r.lent = Math.min(r.lent, v.allure); r.dist += Math.abs(v.vitesse) * DT; if (!fini(v)) r.ok = false;
  }
  r.dehors /= i; r.va *= 3600 / i; r.trop /= i; r.t = i / 60; r.ms = us / i / 1000; r.chute = r.l.indexOf('ejecte') >= 0 || r.l.indexOf('retourne') >= 0; return r;
}
/*
 * Un virage d’une vraie piste, de quarante mètres avant à trente-six mètres après, le pouce enfoncé d’un bout à l’autre. s : où il commence, compté dans le sens où l’on roule. On suit le débutant le long de
 * SA piste (pistePres prendrait le lacet d’à côté), sur un sol neuf, comme un joueur : les ornières des essais d’avant le guidaient. Rend le plus grand écart à l’axe, dès douze mètres avant
 */
function epingle(S, nom, s, rebours, id) {
  var q = 0, L, P = {}, D, v, K, j = ordres({ mode: quatre(id) ? '4rm' : '2rm' }), o = null, file = [], ici = s - 40, i, k, a, b, c, e, g = 7, bruit = 0, r = { ecart: 0, ok: false };
  while (S.pistes[q].nom !== nom || S.pistes[q].longueur < s + 40) q++; L = S.pistes[q].longueur;
  function en(d) { var w = S.surPiste(q, rebours ? L - d : d, P); return { x: w.x, z: w.z, cap: rebours ? w.cap + 180 : w.cap }; }
  D = en(ici); S.fenetre.suivre(D.x, D.z, 1e9); if (S.neuf) S.neuf(); v = QP.creer(id, S, { x: D.x, z: D.z, cap: D.cap }); K = v._s.K;
  for (i = 0; i < 1800 && ici < s + 36 && !v.pilote.ejecte && v.retourne < 0.8; i++) {
    S.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z);
    for (k = 0; k < 6; k++) { a = en(ici); e = (v.x - a.x) * Math.sin(a.cap * RAD) - (v.z - a.z) * Math.cos(a.cap * RAD); if (e < 0.15) break; ici += Math.min(e, 1); }
    if (ici > s - 12) r.ecart = Math.max(r.ecart, Math.abs((v.x - a.x) * Math.cos(a.cap * RAD) + (v.z - a.z) * Math.sin(a.cap * RAD)));
    k = Math.max(3.5, v.vitesse * 0.9); b = en(ici + k); e = ((Math.atan2(b.x - v.x, v.z - b.z) / RAD - v.cap) % 360 + 540) % 360 - 180; c = Math.min(K.braquage, Math.atan(K.L * 4.2 / (v.vitesse * v.vitesse + 0.8)) + 3 * RAD * Math.min(1, v.vitesse / 6));
    g = g * 16807 % 2147483647; bruit += (g / 2147483647 - 0.5) * 0.1 - bruit * 0.06; file.push(borne(borne((e < 0 ? -1 : 1) * Math.pow(Math.abs(e) * RAD * 2.4 * K.L / k / c, 0.8), -1, 1) + bruit, -1, 1));
    if (file.length > 15) { j.direction = file.shift(); j.gaz = 1; }
    o = QP.aider(v, j, { niveau: 'assiste' }, DT, o); QP.pas(v, o, DT);
  }
  r.ok = ici >= s + 36; return r;
}
partie('piste', function () {
  /* à flanc de coteau : des virages de 40 à 9 m de rayon, les uns relevés, les autres qui penchent vers l’extérieur ; puis plus rien */
  function flanc(x, z) { return 0.16 * x + 0.05 * Math.sin(1.9 * z) * Math.sin(1.7 * x); }
  var S = chemin([[0, 35], [40, 30], [-25, 30], [0, 15], [16, 22], [-12, 22], [0, 12], [9, 14], [-30, 40], [0, 25]], 3.6, { nature: N.terre, hauteur: flanc }), l = [], ok = true, dit = [], fin = [], bout = 0, va = 0, trop = 0;
  IDS.forEach(function (id, k) { var r = conduire(S, id, { x: 0, z: -2, cap: 0 }, 77 * k + 5, 45, true); va = Math.max(va, r.va); trop = Math.max(trop, r.trop); ok = ok && r.ok; bout = Math.max(bout, r.bout); fin.push(f(r.bout * 3.6, 0)); dit.push(id + ' ' + f(r.dist / r.t * 3.6, 0) + ' km/h, ' + f(Math.max(0, r.loin)) + ' m'); if (r.chute || r.loin > (id === 'grillon' ? 2.5 : 1) || r.reste > 5) l.push(id + (r.chute ? ' tombe' : ' à ' + f(r.loin) + ' m du bord') + (r.reste > 5 ? ', reste ' + f(r.reste, 0) + ' m' : '')); });
  /* à un millimètre près, le petit quad mord jusqu’à 1,9 m dehors, une fois sur quatre, sans jamais tomber (110 tirages) ; les trois autres, 0,2 m au plus */
  check('le pouce enfoncé du départ à l’arrivée, assisté : il lève pour les virages et reste sur la piste', !l.length, (l.length ? l.join(' ; ') + ' | ' : 'moyenne et plus grand débord : ') + dit.join(' ; '));
  check('au bout d’une piste qui ne va nulle part, il arrive au pas', bout < 7, fin.join(', ') + ' km/h à cinq mètres du bout, en descente');
  check('l’allure conseillée ne tremble pas, et il la tient sans pomper sur les freins', va < 40 && trop < 0.2, 'au plus ' + f(va, 0) + ' courses du frein par minute, 15 % trop vite ' + f(trop * 100, 0) + ' % du temps');
  /* secoué, et penché vers l’extérieur : ce qui tient dans le virage peut devenir moins que rien */
  var R = conduire(chemin([[0, 20], [15, 24], [-15, 30], [15, 24]], 3.6, { nature: N.terre, hauteur: function (x, z) { return 0.26 * x + 0.09 * Math.sin(2.6 * z + x) * Math.sin(2.3 * x); } }), 'sanglier', { x: 0, z: -2, cap: 0 }, 3, 14, true);
  check('l’allure conseillée est toujours un nombre, même dans un virage secoué qui penche du mauvais côté', ok && R.ok && R.lent > 2, 'au plus bas ' + f(R.lent * 3.6, 0) + ' km/h');
  /* tout droit, le pouce enfoncé, de « de » à « a » : sur un chemin défoncé, il ralentit ; une marche en travers se voit venir ; un tremplin posé là, c’est fait pour sauter */
  function tout(id, de, a, h, objets) {
    var T = chemin([[0, a + 60]], 4, { nature: N.terre, objets: objets || [], hauteur: h }), v = QP.creer(id, T, { x: 0, z: -de, vitesse: 5 }), j = ordres({ gaz: 1, mode: quatre(id) ? '4rm' : '2rm' }), o = null, i, r = { debout: true, v: 0 }, m = (de + a) / 2, t = 0;
    for (i = 0; i < 1500 && v.z > -a && r.debout; i++) {
      j.direction = borne(-0.3 * v.x - 0.05 * cap(v), -1, 1); o = QP.aider(v, j, { niveau: 'assiste' }, DT, o); QP.pas(v, o, DT);
      if (v.retourne > 0 || v.pilote.ejecte) r.debout = false; if (v.z < -m) t += DT; r.fin = v.vitesse * 3.6;
    }
    if (r.debout && v.z <= -a) r.v = (a - m) / t * 3.6; return r;
  }
  l = []; dit = ['grillon', 'tarasque'].map(function (id) {
    var r = tout(id, 4, 80, function (x, z) { return 0.06 * borne(-z / 10 - 1, 0, 1) * (Math.sin(2.3 * z + 0.7 * x) + Math.sin(1.37 * z - 1.1 * x)); });
    if (!(r.v > 8 && r.v < 45)) l.push(id); return id + ' ' + (r.debout ? f(r.v, 0) + ' km/h' : 'tombe');
  });
  check('sur un chemin défoncé, bosses de ±12 cm, le pouce enfoncé : il ralentit, et reste sur ses roues', !l.length, dit.join(', '));
  dit = [0, 0.21].map(function (p) { return tout('sanglier', 4, 59, function (x, z) { return p * z - 0.25 * borne(-2 * z - 120, 0, 1); }).fin; });
  check('une marche de 25 cm en travers de la piste, à plat et en descente : il l’a vue venir', dit[0] < 45 && dit[1] < 45, dit.map(function (x) { return f(x, 0); }).join(' et ') + ' km/h');
  l = tout('sanglier', 4, 200, function () { return 0; }, [70, 130].map(function (z) { return { genre: 'rampe', x: 0, z: -z, y: 0, cap: 0, a: 4, b: 0.6, c: 5, nature: N.terre }; }));
  check('des tremplins posés par le jeu : il ne ralentit pas pour eux', l.v > 65, f(l.v, 0) + ' km/h');
});

/* ================================================================== à plusieurs, et sur un pont */
partie('ensemble', function () {
  /* ce que l’on sait d’un véhicule lointain : son état publié, vieux de quelques images */
  function copie(v, w) { w = w || { q: {}, v: {}, w: {}, present: 1, roues: [{}, {}, {}, {}] }; w.id = v.id; v.roues.forEach(function (r, i) { w.roues[i].x = r.x; w.roues[i].y = r.y; w.roues[i].z = r.z; w.roues[i].braquage = r.braquage; }); w.x = v.x; w.y = v.y; w.z = v.z; ['x', 'y', 'z'].forEach(function (k) { w.q[k] = v.q[k]; w.v[k] = v.v[k]; w.w[k] = v.w[k]; }); w.q.w = v.q.w; return w; }
  function deux(ida, idb, a, b, oa, ob, duree) {
    var S = terrain(N.terre), v = QP.creer(ida, S, a), w = QP.creer(idb, S, b), cv = copie(v), cw = copie(w), i, r = { pres: 99, vite: 0, ej: false, ok: true };
    for (i = 0; i < duree * 60; i++) {
      copie(v, cv); copie(w, cw); QP.toucher(v, cw); QP.toucher(w, cv); QP.pas(v, oa, DT); QP.pas(w, ob, DT);
      r.pres = Math.min(r.pres, Math.sqrt((v.x - w.x) * (v.x - w.x) + (v.z - w.z) * (v.z - w.z))); r.vite = Math.max(r.vite, allure(v), allure(w)); r.ej = r.ej || v.pilote.ejecte || w.pilote.ejecte; r.ok = r.ok && fini(v) && fini(w);
    } r.v = v; r.w = w; return r;
  }
  var L = QP.VEHICULES.sanglier.gabarit.l, a = deux('sanglier', 'sanglier', { x: 0, z: 0, vitesse: 5.5 }, { x: 0.1, z: -9, cap: 180, vitesse: 5.5 }, ordres(), ordres(), 3), e = deux('grillon', 'tarasque', { x: 0, z: 0, vitesse: 11 }, { x: 0.1, z: -14, cap: 180, vitesse: 11 }, ordres(), ordres(), 3), b = deux('grillon', 'tarasque', { x: 0, z: 0 }, { x: 0.3, z: -0.2, cap: 40 }, ordres(), ordres(), 4);
  check('deux quads se heurtent de face à 20 km/h : ils se repoussent, et chacun reste en selle', a.ok && !a.ej && a.pres > 0.72 * L && allure(a.v) < 1, f(a.pres) + ' m d’un centre à l’autre au plus près, ' + f(L) + ' m de long');
  check('de face à 40 km/h chacun : ils s’arrêtent l’un sur l’autre, ils ne se traversent pas', e.pres > 1, f(e.pres) + ' m d’un centre à l’autre au plus près');
  check('deux véhicules posés l’un dans l’autre s’écartent doucement', b.ok && !b.ej && b.vite < 2.2 && b.pres < 0.5, 'à ' + f(b.vite * 3.6) + ' km/h au plus');
  var v = QP.creer('sanglier', terrain(N.terre), { x: 0, z: 0 }), w = copie(v), x0 = v.x; w.x = 0.9; w.present = 0; QP.toucher(v, w); QP.toucher(v, null); w.present = 1; w.x = NaN; QP.toucher(v, w); w.x = 0.9; w.q.w = NaN; QP.toucher(v, w); QP.toucher(v, v); rouler(v, ordres({ freins: 1 }), 0.5);
  check('un véhicule absent, ou des nombres insensés : rien ne se passe', fini(v) && Math.abs(v.x - x0) < 0.001);
  /* le même câble, calculé des deux côtés : chaque téléphone n’a que son véhicule, et l’image de l’autre */
  function boue(x, z) { return z > -3 ? N.boue : N.terre; }
  var FOSSE = { vase: 0.6 }, A = QP.creer('tarasque', terrain(boue, null, FOSSE), { x: 0, z: -9 }), B = QP.creer('grillon', terrain(boue, null, FOSSE), { x: 0.3, z: 0 }), ca = copie(A), cb = copie(B), i, pa, pb, za, zb, fm = 0;
  rouler(B, ordres({ gaz: 1 }), 1.2); rouler(B, ordres({ freins: 1 }), 1); copie(B, cb);      /* enfoncé jusqu’aux essieux, moteur au point mort */ za = A.z; zb = B.z; pa = QP.accrocher(A, { vehicule: cb }); pb = QP.accrocher(B, { vehicule: ca, parLui: true }); ca.treuil = A.treuil;
  for (i = 0; i < 60 * 30; i++) { copie(A, ca); copie(B, cb); QP.pas(A, ordres({ freins: 1, treuil: 1 }), DT); QP.pas(B, ordres({ neutre: true }), DT); if (A.treuil) fm = Math.max(fm, A.treuil.force); }
  check('le treuil d’un ami, d’un téléphone à l’autre : le câble ramène le petit quad, sans emporter le buggy', pa === true && pb === true && zb - B.z > 1.5 && Math.abs(A.z - za) < 0.3 && fini(A) && fini(B), f(zb - B.z) + ' m en 30 s, ' + f(fm / 1000) + ' kN ; le buggy a bougé de ' + f(Math.abs(A.z - za) * 100, 0) + ' cm');
  check('une ancre insensée est refusée', QP.accrocher(A, { x: NaN, y: 0, z: 0 }) === false && QP.accrocher(A, { x: 0, y: NaN, z: -14 }) === false && QP.accrocher(A, { vehicule: { x: NaN } }) === false && QP.accrocher(A, null) === false);
  QP.decrocher(A); QP.decrocher(B);
  /* un tablier à deux mètres et demi au-dessus d’un ravin : on passe dessus, on passe dessous */
  function pont() {
    var pile = { x: 0, z: -16.5, cap: 0, l: 4, L: 1, y0: -9, y1: -0.9 }, bord = [-1, 1].map(function (k) { return { x: k * 1.9, z: -13, cap: 0, l: 0.2, L: 14, y0: -0.3, y1: 0.6 }; });
    var S = terrain(N.goudron, function (x, z) { return z < -6 && z > -20 ? -2.5 : 0; }, { murs: [pile].concat(bord), troncs: [{ x: 0.2, z: -9.5, r: 0.12, h: 1.6, essence: 1 }] }), s0 = S.sonde; S.ponts = [{}]; S.sonde = function (x, z, r, y) { s0(x, z, r); if (y !== undefined && z <= -5.9 && z >= -20.1 && Math.abs(x) < 2 && y > -0.6) { r.h = 0; r.t = N.goudron; r.objet = -1; r.tasse = 0; } return r; }; return S; }
  var P = pont(), d = QP.creer('sanglier', P, { x: 0, z: 0 }), bas = 9, h = QP.creer('sanglier', P, { x: -6, z: -13, cap: 90, y: -2.5 }), haut = -9, o = null, j = ordres({ gaz: 0.5 });
  rouler(d, function (v) { return droit(v, ordres({ gaz: v.vitesse < 6 ? 0.5 : 0 })); }, 5, function (v) { bas = Math.min(bas, v.y); return v.z > -24; });
  for (i = 0; i < 240 && h.x < 6; i++) { o = QP.aider(h, j, { niveau: 'assiste' }, DT, o); QP.pas(h, o, DT); haut = Math.max(haut, h.y); }
  check('un pont : on roule dessus, et on passe dessous', d.z < -20 && bas > -0.12 && h.x >= 6 && haut < -2.3 && h.retourne === 0, 'dessus, au plus bas ' + f(bas, 2) + ' m ; dessous, au plus haut ' + f(haut, 2) + ' m');
  QP.replacer(d, { x: 0, z: -13, y: 0 }); a = d.y; QP.replacer(d, { x: 0, z: -13, y: -2.4 });
  b = d.y; QP.replacer(d, { x: 0.5, z: -12, cap: 20 }); haut = d.y; QP.replacer(d, { x: 0, z: -12, y: 0.2 }); QP.replacer(d, { x: 0.3, z: -13 });
  check('replacé sur le pont, ou dessous ; et sans dire la hauteur, du côté où il est', Math.abs(a) < 0.1 && Math.abs(b + 2.5) < 0.1 && Math.abs(haut + 2.5) < 0.1 && Math.abs(d.y) < 0.1, [a, b, haut, d.y].map(function (x) { return f(x, 2); }).join(', ') + ' m');
  QP.replacer(d, { x: 0.1, z: -16.4, y: 0 }); QP.redresser(d);
  check('redressé sur le pont, au droit d’une pile et entre les parapets : il y reste', Math.abs(d.y) < 0.1 && Math.abs(d.x - 0.1) < 0.1 && Math.abs(d.z + 16.4) < 0.1, 'à ' + f(d.x) + ', ' + f(d.z) + ', ' + f(d.y, 2) + ' m de la chaussée');
});

/* ================================================================== le téléphone verrouillé en roulant : au retour, la machine est là où les autres l’ont vue s’arrêter, sans élan */
partie('immobile', function () {
  var tremplin = function (x, z) { return z < -40 && z > -50 ? (-40 - z) * 0.18 : 0; }, mal = [], dit = [], haut = 0;
  [['à plat, en virage', undefined, 9, 0.4], ['dans un dévers', devers(14), 8, 0], ['en montée', montee(15), 6, 0], ['en marche arrière', undefined, -4, 0], ['en plein saut', tremplin, 14, 0]].forEach(function (c) {
    IDS.forEach(function (id) {
      var v = QP.creer(id, terrain(N.terre, c[1]), { x: 0, z: 0 }), ou = id + ' ' + c[0] + ' : ', l = [], a, b, x, z, y, saut = c[1] === tremplin, o = null; QP.replacer(v, { x: 0, z: 0, cap: 0, vitesse: c[2] });
      rouler(v, function () { return o = QP.aider(v, ordres({ gaz: Math.abs(v.vitesse) < Math.abs(c[2]) ? 0.6 : 0.1, arriere: c[2] < 0, direction: c[3] }), { niveau: 'assiste' }, DT, o); }, saut ? 20 : 1.5, function () { return !(saut && v.air > 0.12 && v.z < -48); });
      if (Math.abs(v.vitesse) < 0.5 * Math.abs(c[2])) mal.push(ou + 'roulait trop doucement pour prouver quoi que ce soit'); if (saut) { if (v.air < 0.12) mal.push(ou + 'ne volait pas'); haut = Math.max(haut, v.y); }
      x = v.x; y = v.y; z = v.z; a = v.vitesse; QP.immobiliser(v);
      if (allure(v) > 1e-9 || v.roues.some(function (r) { return r.omega !== 0; }) || Math.abs(v.x - x) + Math.abs(v.y - y) + Math.abs(v.z - z) > 0.1 || !fini(v)) mal.push(ou + 'encore de l’élan');      /* la conduite a toujours une fraction de pas d’avance sur l’image : quelques centimètres */
      rouler(v, function () { return Math.abs(v.vitesse) > 0.5 ? ordres({ freins: 0.8 }) : ordres({ parking: true }); }, 3, note(l)); b = Math.sqrt((v.x - x) * (v.x - x) + (v.z - z) * (v.z - z));
      if (b > 0.6) mal.push(ou + 'a glissé de ' + f(b, 2) + ' m'); if (v.retourne || v.pilote.ejecte || !v.moteur.marche || l.indexOf('chute') >= 0) mal.push(ou + 'couchée, ou moteur calé');
      x = v.x; z = v.z; rouler(v, ordres({ gaz: 0.6, mode: '4rm' }), 3); b = Math.sqrt((v.x - x) * (v.x - x) + (v.z - z) * (v.z - z)); if (b < 1.5) mal.push(ou + 'ne repart pas (' + f(b) + ' m)'); dit.push(f(a, 0));
    });
  });
  check('arrêtée net : plus une vitesse, sur place, sur ses roues, moteur en marche ; et elle repart', !mal.length, mal.length ? mal.slice(0, 5).join(' ; ') : dit.length + ' fois ; en plein saut, jusqu’à ' + f(haut) + ' m de haut');
});

/* ================================================================== coût, et rien de créé en roulant */
partie('cout', function () {
  /* le même parcours, de bosse en bosse, refait huit fois ; coupé en tranches de vingt images dont on garde la plus rapide : la machine peut avoir autre chose à faire */
  function image(id, detail, nature) {
    var v = QP.creer(id, terrain(nature, vallon), { x: 0, z: 0, detail: detail }), j = ordres({ gaz: 0.6, mode: '4rm' }), R = { niveau: 'assiste' }, o = null, best = [], k, i, n, t;
    for (k = 0; k < 8; k++) {
      QP.replacer(v, { x: 0, z: 0, cap: 0, vitesse: 8 });
      for (n = i = 0; n < 6; n++) { t = process.cpuUsage(); for (; i < n * 20 + 20; i++) { j.direction = Math.sin(i / 40) * 0.5; o = QP.aider(v, j, R, DT, o); QP.pas(v, o, DT); } t = process.cpuUsage(t); best[n] = Math.min(best[n] || 1e9, (t.user + t.system) / 20000); }
    }
    return best.reduce(function (a, b) { return a + b; }) / best.length;
  }
  var a = IDS.map(function (id) { return image(id, undefined, N.terre); }), b = image('sanglier', undefined, N.calcaire), c = image('sanglier', 'leger', N.terre);
  check('une image (16,7 ms de jeu, sol et aides compris) coûte peu de calcul', Math.max.apply(null, a) < 3 && b < 3, IDS.map(function (id, i) { return id + ' ' + f(a[i], 2); }).join(', ') + ' ; sur la roche ' + f(b, 2) + ' ms' + lent(Math.max(b, Math.max.apply(null, a)), 0.6));
  /* deux mesures prises à dix secondes l’une de l’autre ne se comparent que si la machine d’essai est aussi libre aux deux moments : si le compte n’y est pas, on les reprend côte à côte, deux fois au plus */
  var k, e = a[0]; for (k = 0; k < 2 && c >= e / 1.2; k++) { e = image('sanglier', undefined, N.terre); c = image('sanglier', 'leger', N.terre); }
  check('en détail léger, bien moins', c < e / 1.2, f(c, 2) + ' ms au lieu de ' + f(e, 2));
  /* un champ ajouté après coup à l’état interne suffit au moteur de JavaScript pour le ranger autrement : tout devient un tiers plus lent */
  var rapide = null; try { require('v8').setFlagsFromString('--allow-natives-syntax'); rapide = new Function('o', 'return %HasFastProperties(o);')(QP.creer('sanglier', terrain(N.terre), { x: 0, z: 0 })._s); } catch (e) { /* un autre moteur */ }
  check('l’état interne est complet dès sa création', rapide !== false);
  /* rien n’est créé dans la boucle : les objets publiés, les événements et les ordres sont toujours les mêmes */
  var v = QP.creer('sanglier', terrain(N.terre, tremplins), { x: 0, z: 0 }), o = QP.aider(v, ordres(), { niveau: 'assiste' }, DT, null), l = [v.roues, v.roues[0], v.roues[3], v.moteur, v.boite, v.pilote, v.eau, v.transmission, v.q, v.v, v.w, v.evenements], vus = [], j = ordres({ gaz: 1, mode: '4rm' }), i, p, n = 0;
  function tremplins(x, z) { var u = ((-z % 30) + 30) % 30; return u < 6 ? 0.3 * u : 0; }      /* 1,8 m de montée sur six, tous les trente mètres : il en tombe, et cogne */
  for (i = 0; i < 900; i++) { if (i % 150 === 0) QP.replacer(v, { x: 0, z: v.z, cap: 0, vitesse: 12 }); p = QP.aider(v, j, { niveau: 'assiste' }, DT, o); QP.pas(v, p, DT); v.evenements.forEach(function (e) { n++; if (vus.indexOf(e) < 0) vus.push(e); }); }
  check('les objets publiés sont réutilisés, d’une image à l’autre', p === o && [v.roues, v.roues[0], v.roues[3], v.moteur, v.boite, v.pilote, v.eau, v.transmission, v.q, v.v, v.w, v.evenements].every(function (x, k) { return x === l[k]; }) && n > 5 && vus.length < 8, vus.length + ' objets pour ' + n + ' événements, en quinze secondes de tremplins');
});

/* ================================================================== sur une vraie carte, un débutant assisté */
function carte() {
  var R = path.join(racine, 'data/quad/cartes'), sol, debut = calcul();
  function tampon(nom) { var b = fs.readFileSync(path.join(R, nom)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  if (seule && 'carte'.indexOf(seule) !== 0) return Promise.resolve();
  console.log('\ncarte');
  if (!fs.existsSync(path.join(R, 'esterel-relief.bin'))) { console.log('  (carte absente : partie sautée)'); return Promise.resolve(); }
  require(path.join(racine, 'js/sim/outils.js')); require(path.join(racine, 'js/sim/quad-relief.js'));
  return QS.decoder({ relief: tampon('esterel-relief.bin'), sol: tampon('esterel-sol.bin'), fin: fs.existsSync(path.join(R, 'esterel-fin.bin')) ? tampon('esterel-fin.bin') : undefined, id: 'esterel' }, {}).then(function (c) {      /* avec son relief à 50 cm, comme dans le jeu */
    sol = QS.creer(c, { graine: 1, humidite: 0.2, detail: true });
    /* au repos dix secondes à un départ, personne aux commandes ; puis un débutant ; puis le pouce enfoncé, jamais relevé */
    var l = [], n = 0, pouce = [], ms = [], reg = { niveau: 'assiste' };
    IDS.forEach(function (id, k) {
      sol.departs.forEach(function (D, i) {
        if (i !== [3, 5, 6, 1][k]) return; sol.fenetre.suivre(D.x, D.z, 1e9); var v = QP.creer(id, sol, { x: D.x, z: D.z, cap: D.cap }), o = null, j = ordres(), x = v.x, z = v.z, t = v.tangage, r = v.roulis, a = 0, m;
        for (m = 0; m < 600; m++) { o = QP.aider(v, j, reg, DT, o); QP.pas(v, o, DT); if (m > 60) a = Math.max(a, Math.abs(v.tangage - t), Math.abs(v.roulis - r)); }
        n++; m = Math.sqrt((v.x - x) * (v.x - x) + (v.z - z) * (v.z - z)); if (m > 0.05 || a > 0.6) l.push(id + ' ' + D.nom + ' : ' + f(m * 100) + ' cm, ' + f(a) + '°');
      });
    });
    check('posé à un départ, il y reste sans bouger', !l.length, l.join(' ; ') || n + ' essais');
    IDS.forEach(function (id) {
      var n = 0, hors = 0, chutes = 0, dist = 0, ok = true;
      (id === 'sanglier' ? [0, 3] : [3]).forEach(function (i) { var r = conduire(sol, id, sol.departs[i], 77 * i + 5, 10); n++; hors += r.dehors; chutes += r.chute ? 1 : 0; ms.push(r.ms); dist += r.dist; ok = ok && r.ok; });
      check(id + ' : un débutant, aidé, sur une vraie piste : il reste dessus', ok && !chutes && hors / n < 0.12 && dist / n > 50, f(dist / n, 0) + ' m chacune, ' + f(hors / n * 100, 0) + ' % hors piste');
      if (id === 'sanglier' || id === 'sauterelle') { var r = conduire(sol, id, sol.departs[0], 9, 11, true); r.id = id; pouce.push(r); ms.push(r.ms); }
    });
    check('le pouce enfoncé, jamais relevé : il ne tombe pas et ne quitte pas la piste', pouce.every(function (r) { return r.ok && !r.chute && r.loin < 1.2; }), pouce.map(function (r) { return r.id + ' ' + f(r.dist, 0) + ' m, au plus ' + f(Math.max(0, r.loin)) + ' m du bord'; }).join(' ; '));
    ms.sort(function (a, b) { return a - b; }); check('sur une vraie carte aussi, une image coûte peu de calcul', ms[0] < 3, f(ms[0], 2) + ' à ' + f(ms[ms.length - 1], 2) + ' ms' + lent(ms[0], 0.6));
    epingles(sol, 'Chemin de Maure Vieil', 157, false, 1.4, ['sanglier', 'grillon', 'sauterelle']);
    return QS.decoder({ relief: tampon('barnabe-relief.bin'), sol: tampon('barnabe-sol.bin'), fin: fs.existsSync(path.join(R, 'barnabe-fin.bin')) ? tampon('barnabe-fin.bin') : undefined, id: 'barnabe' }, {});
  }).then(function (c) {
    sol = QS.creer(c, { graine: 1, humidite: 0.2, detail: true }); epingles(sol, 'Montée de l’Adrech', 331, false, 1.8, ['sanglier', 'grillon']); epingles(sol, 'Montée de l’Adrech', 423, true, 1.8, ['sanglier', 'grillon']); talus(sol); sol = null; talus(QS.creer(c, { graine: 1, humidite: 0.85, detail: true }), true);
    return QS.decoder({ relief: tampon('esteron-relief.bin'), sol: tampon('esteron-sol.bin'), fin: fs.existsSync(path.join(R, 'esteron-fin.bin')) ? tampon('esteron-fin.bin') : undefined, id: 'esteron' }, {});
  }).then(function (c) {
    /*
     * Une piste de montagne, à quinze pour cent, vingt-quatre par endroits, le vide d’un côté. Le petit quad y passait par-dessus bord 23 fois sur 30 : trop vite, et l’aide qui le remettait sur ses roues
     * tournait vers le vide. Il en reste 2 sur 30 : le débutant tremble, on en permet donc deux sur neuf.
     * Les trois autres machines partent du départ « germaine » d’une sortie libre, qui donne droit dedans : trois cents mètres, et le Sanglier y sortait quatre fois sur seize
     */
    var q = 0, D = {}, l; sol = QS.creer(c, { graine: 1, humidite: 0.05, detail: true });
    while (sol.pistes[q].nom !== 'Chemin de la Germaine' || sol.pistes[q].longueur < 380) q++; sol.surPiste(q, sol.pistes[q].longueur - 6, D); D.cap += 180;
    l = ['grillon', 'grillon', 'grillon', 'grillon', 'grillon', 'grillon', 'sanglier', 'sauterelle', 'tarasque'].map(function (id, i) {
      sol.neuf(); var r = conduire(sol, id, i < 6 ? D : sol.departs.filter(function (d) { return d.id === 'germaine'; })[0], 991 * (i === 6 ? 6 : i % 6 + 1) + 5, 45, true); r.id = id; r.sorti = !r.ok || r.chute || r.loin > 1.5; return r;
    });
    check('une piste de montagne qui descend, le vide d’un côté, le pouce enfoncé : on ralentit pour lui, et il reste dessus', l.filter(function (r) { return r.sorti; }).length < 3 && !l.slice(6).some(function (r) { return r.sorti; }) && l.every(function (r) { return r.sorti || r.dist > 250; }),
      l.map(function (r) { return r.id + ' ' + f(r.dist, 0) + ' m' + (r.chute ? ', tombé' : '') + ', à ' + f(Math.max(0, r.loin)) + ' m du bord'; }).join(' ; '));
    routes(sol);
    console.log('  (' + (calcul() - debut).toFixed(1) + ' s de calcul)');
  });
  /*
   * L’aide protège, elle ne bride pas. Une route large, droite et plate au bord d’un vide : on y roule. Un fossé dont le talus remonte aussitôt n’est pas un vide. Et les deux ponts de l’Estéron, dont aucune piste
   * ne couvre le tablier : ni freiné pour rien en y entrant, ni laissé à cent à l’heure devant le virage de la sortie. ici, sens : d’où l’on part sur la piste, et vers où ; loin : jusqu’où (m)
   */
  function routes(sol) {
    function trouve(nom, long) { var q = 0; while (sol.pistes[q].nom !== nom || sol.pistes[q].longueur < long) q++; return q; }
    function roule(q, ici, sens, loin, id, graine) {
      var D = sol.surPiste(q, ici, {}), r = { pointe: 0, bas: 99, ok: true, ecart: 0 }, v, K, P = {}, o = null, j = ordres({ mode: quatre(id) ? '4rm' : '2rm', gaz: 1 }), i, a, b, e, k, d = 0; D.cap += sens > 0 ? 0 : 180;
      sol.neuf(); sol.fenetre.suivre(D.x, D.z, 1e9); v = QP.creer(id, sol, { x: D.x + 0.01 * graine, z: D.z, cap: D.cap, vitesse: 8 }); K = v._s.K;
      for (i = 0; i < 1800 && d < loin && r.ok; i++) {
        sol.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z);
        for (k = 0; k < 6; k++) { a = sol.surPiste(q, ici + sens * d, P); e = ((v.x - a.x) * Math.sin(a.cap * RAD) - (v.z - a.z) * Math.cos(a.cap * RAD)) * sens; if (e < 0.15) break; d += Math.min(e, 1); }
        r.ecart = Math.max(r.ecart, Math.abs((v.x - a.x) * Math.cos(a.cap * RAD) + (v.z - a.z) * Math.sin(a.cap * RAD)) - a.largeur / 2); k = Math.max(3.5, v.vitesse * 0.9); b = sol.surPiste(q, ici + sens * (d + k), {});
        e = ((Math.atan2(b.x - v.x, v.z - b.z) / RAD - v.cap) % 360 + 540) % 360 - 180; j.direction = borne(e / 14, -1, 1);
        o = QP.aider(v, j, { niveau: 'assiste' }, DT, o); QP.pas(v, o, DT); r.pointe = Math.max(r.pointe, v.vitesse * 3.6); if (d > 25) r.bas = Math.min(r.bas, v.vitesse * 3.6); r.ok = !v.pilote.ejecte && v.retourne < 0.5;
      }
      return r;
    }
    /* du milieu d’un pont à soixante mètres plus loin, si la route qui le suit est assez longue : l’écart au bord de cette route, et l’allure en quittant le tablier */
    function sortie(p, sens, id, graine) {
      var x1 = sens > 0 ? p.x1 : p.x2, z1 = sens > 0 ? p.z1 : p.z2, x2 = sens > 0 ? p.x2 : p.x1, z2 = sens > 0 ? p.z2 : p.z1, l = Math.sqrt((x2 - x1) * (x2 - x1) + (z2 - z1) * (z2 - z1)), ux = (x2 - x1) / l, uz = (z2 - z1) / l, m = null, r = { ecart: 0, bout: 0, ok: true }, d = 0, W = {}, v, o = null, i, k, t, e, w, cx, cz, j = ordres({ mode: quatre(id) ? '4rm' : '2rm', gaz: 1 }), file = [];
      sol.pistes.forEach(function (q, n) { [0, q.longueur].forEach(function (s) { var a = sol.surPiste(n, s, {}), e = Math.sqrt((a.x - x2) * (a.x - x2) + (a.z - z2) * (a.z - z2)); if (e < 12 && q.longueur > 30 && (!m || e < m.e)) m = { n: n, s: s, e: e, sens: s ? -1 : 1, loin: Math.min(60, q.longueur - 5) }; }); });
      if (!m) return null; function en(d) { var w = sol.surPiste(m.n, m.s + m.sens * d, W); w.vers = (w.cap + (m.sens < 0 ? 180 : 0)) * RAD; return w; }
      sol.neuf(); sol.fenetre.suivre(x1 + ux * 3, z1 + uz * 3, 1e9); v = QP.creer(id, sol, { x: x1 + ux * 3 + 0.01 * graine, z: z1 + uz * 3, cap: Math.atan2(ux, -uz) / RAD, vitesse: 5 });
      for (i = 0; i < 1800 && d < m.loin && r.ok; i++) {
        sol.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z); t = (v.x - x1) * ux + (v.z - z1) * uz; k = Math.max(4, v.vitesse * 0.9);
        if (t > l - 2) {
          if (!r.bout) r.bout = v.vitesse * 3.6; for (e = 0; e < 6; e++) { w = en(d); cx = (v.x - w.x) * Math.sin(w.vers) - (v.z - w.z) * Math.cos(w.vers); if (cx < 0.15) break; d += Math.min(cx, 1); }
          w = en(d); r.ecart = Math.max(r.ecart, Math.abs((v.x - w.x) * Math.cos(w.vers) + (v.z - w.z) * Math.sin(w.vers)) - w.largeur / 2);
        }
        if (t + k < l) { cx = x1 + ux * (t + k); cz = z1 + uz * (t + k); } else { w = en(r.bout ? d + k : t + k - l); cx = w.x; cz = w.z; }
        file.push(borne((((Math.atan2(cx - v.x, v.z - cz) / RAD - v.cap) % 360 + 540) % 360 - 180) / 14, -1, 1)); if (file.length > 15) j.direction = file.shift();
        o = QP.aider(v, j, { niveau: 'assiste' }, DT, o); QP.pas(v, o, DT); r.ok = !v.pilote.ejecte && v.retourne < 0.5;
      }
      r.ok = r.ok && d >= m.loin && r.ecart < 3; return r;
    }
    var lac = trouve('Route du Lac', 900), fosse = trouve('', 900), l;
    l = ['sanglier', 'sauterelle'].map(function (id) { var r = roule(lac, 660, 1, 200, id, 1); r.id = id; return r; });
    check('une route droite et plate au bord d’un vide : on y roule, l’aide ne bride pas', l.every(function (r) { return r.ok && r.ecart < 1.5 && r.pointe > 90; }), l.map(function (r) { return r.id + ' ' + f(r.pointe, 0) + ' km/h' + (r.ok ? '' : ', tombé'); }).join(' ; '));
    l = roule(fosse, 150, -1, 90, 'sanglier', 1);
    check('un fossé dont le talus remonte aussitôt n’est pas un vide', l.ok && l.ecart < 1.5 && l.pointe > 46, 'au plus ' + f(l.pointe, 0) + ' km/h');
    l = []; IDS.forEach(function (id) { sol.ponts.forEach(function (p) { [1, -1].forEach(function (s) { var r = sortie(p, s, id, 1); if (r) { r.nom = id + ', ' + p.nom + (s > 0 ? '' : ' (retour)'); l.push(r); } }); }); });
    check('au bout des ponts, le pouce enfoncé : il prend la route qui suit', l.length > 15 && l.every(function (r) { return r.ok; }), l.length + ' sorties ; ' + (l.filter(function (r) { return !r.ok; }).map(function (r) { return r.nom + ' à ' + f(r.bout, 0) + ' km/h'; }).join(' ; ') || 'au plus à ' + f(Math.max.apply(0, l.map(function (r) { return r.bout; })), 0) + ' km/h'));
  }
  /*
   * De vrais talus d’herbe, de terre et de sous-bois, au bord des pistes : dix-huit à vingt-huit degrés, et par endroits, sur trente centimètres, jusqu’à quarante-huit. Arrêté au pied, gaz à
   * fond, sans un réglage, on fait huit mètres en huit secondes. Le premier est celui où le petit quad restait planté, nez en l’air. Une pente lisse n’en dit rien : les machines d’avant en montaient vingt, et
   * aucun de ces talus, sauf le Sanglier, six.
   * Et douze départs sur du presque plat, bosselé, où des machines plus fortes passaient par-dessus leur roue arrière en « Réaliste » : le pilote pèse sur le guidon, elles se cabrent et retombent.
   * Le nez se lit jusqu’à la chute, pas après : couchée sur le côté, la machine roule sur elle-même, et son nez passe aussi par la verticale. Vingt tirages à un millimètre près : jamais en « Normal »,
   * trois fois au plus en « Réaliste » ; à un centimètre près, le Grillon y passe encore en « Normal », une fois ou deux, trois tirages sur vingt. D’où une fois permise, et quatre. Sans le poids du pilote : neuf.
   */
  function talus(sol, pluie) {
    var T = [[1599.4, 984.8, 18], [576.6, 370.4, 27], [1440.8, 580.6, 103], [1363, 1008.1, 47], [1425.8, 654, 58], [2092.5, 473.2, 218], [1366.4, 669.9, 339], [1007.5, 578.8, 19], [1920.2, 489.6, 194], [1869.7, 358.8, 190], [1754.2, 244.8, 264], [602.6, 491.2, 323], [2066.4, 223.4, 44]],
      P = [[2237, 2244, 264], [1339, 246, 221], [1415, 1977, 235], [379, 1809, 292], [549, 1522, 358], [1410, 287, 28], [756, 286, 131], [1130, 2154, 110], [312, 1961, 294], [1375, 353, 264], [345, 695, 9], [621, 2084, 11]];
    function monte(id, q, niveau, loin) {
      var x = sol.x0 + q[0], z = sol.z0 + q[1], a = q[2] * RAD, d = 0, o = null, j = ordres({ mode: quatre(id) ? '4rm' : '2rm', freins: 1 }), nez = 0, i, v;
      sol.fenetre.suivre(x, z, 1e9); if (sol.neuf) sol.neuf(); v = QP.creer(id, sol, { x: x, z: z, cap: q[2] });
      for (i = 0; i < 510 && d < loin; i++) {
        if (i === 30) { j.gaz = 1; j.freins = 0; } j.direction = borne(((q[2] - v.cap + 540) % 360 - 180) / 22, -1, 1); sol.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z);
        o = QP.aider(v, j, { niveau: niveau }, DT, o); QP.pas(v, o, DT); d = (v.x - x) * Math.sin(a) - (v.z - z) * Math.cos(a); if (!v.pilote.ejecte && !v.retourne) nez = Math.max(nez, v.tangage);
      }
      return d >= loin ? 1 : !v.pilote.ejecte && v.retourne <= 0.5 ? 0 : nez > 55 ? -2 : -1;
    }
    /* sous la pluie, l’herbe se dérobe et les petites en ratent, mais l’eau ne noie plus leurs crampons : avant, elles n’en montaient aucun, et les grandes la moitié */
    if (pluie) return IDS.forEach(function (id) {
      var n = T.filter(function (q) { return monte(id, q, 'assiste', 8) > 0; }).length; check(id + ' : les mêmes talus, sous la pluie', n >= (quatre(id) ? 11 : 6), n + ' montés sur ' + T.length);
    });
    IDS.forEach(function (id) {
      var n = ['assiste', 'normal', 'realiste'].map(function (g) { var l = T.map(function (q) { return monte(id, q, g, 8); }); return { haut: l.filter(function (k) { return k > 0; }).length, chutes: l.filter(function (k) { return k < 0; }).length, un: l[0] }; }), t = T.length;
      check(id + ' : arrêté au pied d’un vrai talus, gaz à fond, il monte', n[0].un > 0 && n[0].haut >= t - 1 && !n[0].chutes && n[1].haut >= t - 3 && n[2].haut >= t - 6, 'sur ' + t + ' : assisté ' + n[0].haut + ', normal ' + n[1].haut + ', réaliste ' + n[2].haut + ' ; chutes ' + n[0].chutes + ', ' + n[1].chutes + ', ' + n[2].chutes);
    });
    IDS.slice(0, 3).forEach(function (id) {
      var n = ['normal', 'realiste'].map(function (g) { return P.filter(function (q) { return monte(id, q, g, 16) === -2; }).length; });
      check(id + ' : sur du presque plat bosselé, gaz à fond d’un coup, il ne passe pas par-dessus sa roue arrière', n[0] < 2 && n[1] < 5, 'retourné, sur ' + P.length + ' : normal ' + n[0] + ', réaliste ' + n[1]);
    });
  }
  /* de vraies épingles en pente, là où l’aide laissait les quads tout droit, jusqu’à 5 m de l’axe. Le débutant tremble, chaque départ est un tirage : sur 240, décalés de quelques millimètres, 1,5 m au plus. vise : en moyenne */
  function epingles(sol, nom, s, rebours, vise, ids) {
    var l = ids.map(function (id) { return epingle(sol, nom, s, rebours, id); }), m = l.reduce(function (a, r) { return a + r.ecart; }, 0) / l.length;
    check(nom + (rebours ? ', en descendant' : '') + ' : une épingle en pente, le pouce enfoncé, les quads la prennent', m < vise && l.every(function (r) { return r.ok && r.ecart < 2.5; }), ids.map(function (id, i) { return id + ' à ' + f(l[i].ecart) + ' m de l’axe' + (l[i].ok ? '' : ', arrêté'); }).join(' ; '));
  }
}

function fin() {
  console.log('\n' + (rates ? rates + ' ÉCHEC' + (rates > 1 ? 'S' : '') + ' sur ' : 'Tout est bon : ') + faits + ' contrôles, ' + f(calcul(), 0) + ' s de calcul');
  process.exit(rates ? 1 : 0);
}
carte().then(fin, function (e) { check('carte', false, e && e.stack || e); fin(); });
