/*
 * Ciel d’Azur dans toute l’Europe : les règles du vol (js/sim/avion-jeu.js), sans image, sur la vraie base et le vrai relief (docs/EUROPE.md, § 5.9).
 *
 *   L’origine glisse sans que rien ne bouge ; l’ILS est reçu de loin, là où l’on va ; un plan de vol se suit et se termine ; un vol interrompu se
 *   reprend ailleurs, au même endroit ; on se pose, on repart ; la carte a des bords. Et sans `europe`, rien de tout cela ne s’éveille.
 *
 *   node tests/test_avion_europe.js [--detail]
 */
'use strict';
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
require(ROOT + '/js/games/registry.js'); require(ROOT + '/js/sim/outils.js');
['vol', 'systemes', 'meteo', 'pilote', 'urgences'].forEach(n => require(ROOT + '/js/sim/avion-' + n + '.js'));
const { monde, base } = require('./aide_europe.js'), N = require(ROOT + '/js/sim/navigation.js'), J = require(ROOT + '/js/sim/avion-jeu.js');
const B = base(), detail = process.argv.includes('--detail'), T0 = Date.now();

let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); } }
function hasard(g) { return () => { g = (g * 1103515245 + 12345) & 0x7fffffff; return g / 0x7fffffff; }; }
/* le juge de l’atterrissage, que la partie garde pour elle : on le prend au passage */
let juge = null; const jugeVrai = GG.sim.urgences.juge; GG.sim.urgences.juge = P => (juge = jugeVrai(P));
const hyp = Math.hypot, BEAU = { nuages: 0.2, base: 1800, visibilite: 40000, vent: { de: 250, force: 5, rafales: 1 } };

/* la mission comme le menu la donne : un plan, ce que la navigation en a fait */
function mission(plan, avion, plus) {
  const meteo = (plus && plus.meteo) || BEAU, n = N.preparer({ plan: Object.assign({ de: '', deP: '', vers: '', versP: '', par: [], debut: 'piste' }, plan), avion, vent: meteo.vent, base: B });
  if (n.refus) throw new Error(n.refus);
  return Object.assign({ libre: true, europe: true, id: 'libre', nom: 'Vol libre', avion, heure: 11, meteo, plan, navigation: n, etapes: [], etoiles: [] }, plus);
}
const GLISSE = { x: 0, z: 0 };
/*
 * Un vol. o : {duree, dt, glisse: null | 'jeu' (comme dans l’appli) | 'hasard' (n’importe quand, n’importe où) | 'temoin' (aux mêmes instants, sans glisser),
 * mains(P, k, t), vu(P, M, t), fin(P, t)}
 * Rend {P, M, t, n: glissements, loin: |x| local le plus grand, dits, suite: les positions absolues, reperes: où sont, juste après, les choses que la partie montre}
 */
function reperes(P, O) { const l = [P.limites.x0 + O.x, P.limites.x1 + O.x, P.limites.z0 + O.z, P.limites.z1 + O.z]; [P.cible, P.visee, P.contact, P.pisteDepart, P.piste && P.piste.s].concat(P.eaux, P.colis, P.passages, P.passages.map(q => q.op)).forEach(o => { if (o && typeof o.x === 'number') l.push(o.x + O.x, o.z + O.z); }); return l; }
function vole(m, lieu, o) {
  const M = o.M || monde(lieu, { rayon: 12000 }), O = M.origine, r = hasard(o.graine || 7), dt = o.dt || 0.05;
  const P = J.partie({ mission: m, reglages: { assistance: o.assistance || 'assiste' }, monde: M });
  const k = { tangage: 0, roulis: 0, lacet: 0, gaz: P.c.gaz, gazTenus: !o.mains, freins: 0, actions: [] }, V = { P, M, juge, t: 0, n: 0, loin: 0, dits: [], suite: [], reperes: [] };
  let prochain = 3;
  M.reglerVent(m.meteo.vent);          // comme l’image le fait dans l’appli
  if (o.avant) o.avant(P, M);
  for (; V.t < o.duree && !(o.fin && o.fin(P, V.t)); V.t += dt) {
    if (o.mains) o.mains(P, k, V.t); else k.gaz = P.c.gaz;
    P.pas(dt, k); k.actions.length = 0;
    while (P.evenements.length) { const e = P.evenements.shift(); if (e.t === 'touche' && !V.touche) V.touche = e; V.dits.push(V.t.toFixed(1) + ' ' + e.t + (e.quoi ? ' ' + e.quoi : '') + (e.ou ? ' ' + e.ou : '') + (e.txt ? ' ' + e.txt : '')); if (detail && !/point/.test(e.quoi)) console.log('      ' + V.dits[V.dits.length - 1]); }
    const a = P.a;
    V.loin = Math.max(V.loin, Math.abs(a.x), Math.abs(a.z));
    let dx = 0, dz = 0;
    if (o.glisse === 'jeu') { J._origineDe(a.x + O.x, a.z + O.z, O, GLISSE); dx = GLISSE.x - O.x; dz = GLISSE.z - O.z; }
    else if (o.glisse && V.t > prochain) { prochain = V.t + 2 + r() * 14; dx = 4096 * Math.round(r() * 8 - 4); dz = 4096 * Math.round(r() * 8 - 4); }
    if (dx || dz) { if (o.glisse !== 'temoin') { M.deplacer(dx, dz); P.deplacer(dx, dz); V.n++; } if (o.glisse !== 'jeu') V.reperes.push(...reperes(P, O)); }
    M.suivre(a.x, a.z);
    V.suite.push(a.x + O.x, a.y, a.z + O.z);
    if (o.vu) o.vu(P, M, V.t);
    if (P.phase !== 'vol') break;
  }
  return V;
}
function ecart(A, C) { let m = 0; ['suite', 'reperes'].forEach(q => { const a = A[q], c = C[q]; if (a.length !== c.length) m = 1e9; for (let i = 0; i < Math.min(a.length, c.length); i++) m = Math.max(m, Math.abs(a[i] - c[i])); }); return m; }
/* le pilote automatique d’un bout à l’autre : la manette des gaz suit toute seule */
function automate(P, k, t) { k.gazTenus = true; k.gaz = P.c.gaz; if (t === 0) k.actions.push('pilote'); }
/* décoller à la main, puis rendre la main au pilote automatique */
function decolle(P, k) {
  const a = P.a, v = P.fiche.vitesses;
  if (k.rendu) { k.gaz = P.c.gaz; return; }
  k.gaz = 1; k.tangage = a.vi > 1.02 * v.vr ? (a.auSol ? 0.4 : 0.12) : 0;
  if (a.hauteur > 250) { k.rendu = true; k.tangage = 0; k.gazTenus = true; k.gaz = P.c.gaz; k.actions.push('pilote'); }
}

/* à d mètres du seuil, dans l’axe et sur la pente de trois degrés, déjà tourné vers la piste */
function auLarge(avion, ref, d, plus, cote) {
  const [idp, nom] = ref.split('/'), q = B.piste(idp), s = q.noms.indexOf(nom), t = s ? q.b : q.a, cap = q.cap + 180 * s, ux = Math.sin(cap * Math.PI / 180), uz = -Math.cos(cap * Math.PI / 180), c = cote || 0;
  const x = t.x - ux * d - uz * c, z = t.z - uz * d + ux * c;
  return Object.assign({ libre: true, europe: true, id: 'libre', nom: 'Vol libre', avion, heure: 11, meteo: BEAU, plan: null, etapes: [], etoiles: [], navigation: { vol: null, destination: null, piste: null, alertes: [], depart: { x, y: t.y + Math.max(120, d * Math.tan(3 * Math.PI / 180)), z, cap: (cap + 360) % 360, vitesse: avion === 'cigale' ? 55 : 120, pente: 0, gaz: 0.5, volets: 0, train: false, carburant: 900 } } }, plus);
}
function partie(m, lieu, reglages) { const M = lieu.origine ? lieu : monde(lieu, { rayon: 6000 }); return { M, P: J.partie({ mission: m, reglages: reglages || { assistance: 'assiste' }, monde: M }) }; }
function avance(P, s, k) { k = k || { tangage: 0, roulis: 0, lacet: 0, gaz: P.c.gaz, gazTenus: true, freins: 0, actions: [] }; for (let i = 0; i < s * 20; i++) { P.pas(0.05, k); k.actions.length = 0; } return P; }
const dits = P => P.evenements.splice(0).map(e => e.t + (e.quoi ? ' ' + e.quoi : '') + (e.ou ? ' ' + e.ou : ''));

module.exports = { vole, mission, monde, base, J, N, B, ecart, decolle, automate, hasard, BEAU, auLarge, partie, avance };
if (require.main !== module) return;

console.log('--- Rien ne bouge quand l’origine glisse ---');
let posee = null, escale = null;                                      // l’approche d’Innsbruck et l’arrivée à Rome, reprises plus bas
{
  const mains = g => { const r = hasard(g); let suite = 0; return (P, k) => { if ((suite -= 0.05) < 0) { suite = 0.4 + r() * 2; const bas = P.a.hauteur < 160; k.tangage = bas ? 0.5 : r() * 1.2 - 0.5; k.roulis = bas ? 0 : r() * 1.6 - 0.8; k.gaz = 0.6 + 0.4 * r(); if (r() < 0.3) k.actions.push(['action', 'volets+', 'volets-', 'train'][Math.floor(r() * 4)]); } }; };
  /* dix secondes de tonneaux et de virages serrés, dix pour se remettre à plat et remonter */
  const voltige = g => { const r = hasard(g); let suite = 0; return (P, k, t) => {
    const a = P.a, droit = t % 20 < 10 || a.hauteur < 500;
    if ((suite -= 0.05) < 0) { suite = 0.6 + r() * 2; k.roulis = r() * 2 - 1; }
    if (droit) k.roulis = Math.max(-1, Math.min(1, -a.roulis / 25));
    k.gaz = a.vi > 75 ? 0.2 : 1; k.tangage = Math.abs(a.roulis) > 70 ? 0.05 : a.pente < 12 ? 0.35 : -0.1;
  }; };
  const orage = { type: 'orage', nuages: 0.8, base: 900, visibilite: 9000, vent: { de: 210, force: 11, rafales: 6 } };
  const cas = [
    ['ligne, du départ à la croisière', mission({ de: 'LFPG', vers: 'LFLL' }, 'comete'), { aero: 'LFPG' }, { duree: 700, mains: () => decolle }],
    ['à la main sous l’orage, au ras des Alpes', mission({ de: 'LOWI', debut: 'vol' }, 'cigale', { meteo: orage }), { aero: 'LOWI' }, { duree: 240, mains: () => mains(3) }],
    ['bombardier d’eau, largages sur largages', mission({ de: 'LSGG', debut: 'vol' }, 'pelican'), { aero: 'LSGG' }, { duree: 240, mains: () => mains(5), vu: P => { if (P.a.eau < 300) P.a.eau = 3000; } }],
    ['voltige en réaliste', mission({ de: 'LFLJ', debut: 'vol' }, 'mistral'), { aero: 'LFLJ' }, { duree: 180, mains: () => voltige(8), assistance: 'realiste' }],
    ['approche ILS jusqu’à l’arrêt', mission({ vers: 'LOWI', versP: '26L', debut: 'approche' }, 'comete'), { aero: 'LOWI' }, { duree: 500, mains: () => automate, fin: P => P.a.auSol && P.a.vsol < 0.3 }]
  ];
  cas.forEach(([nom, m, lieu, o]) => {
    const A = vole(m, lieu, Object.assign({}, o, { mains: o.mains(), glisse: 'temoin' })), C = vole(m, lieu, Object.assign({}, o, { mains: o.mains(), glisse: 'hasard' }));
    check(nom, ecart(A, C) < 1e-4 && JSON.stringify(A.dits) === JSON.stringify(C.dits) && C.n > 8, ecart(A, C).toExponential(1) + ' m, ' + C.n + ' glissements, ' + A.t.toFixed(0) + ' s, ' + A.dits.length + ' évènements, ' + (A.P.cause || A.P.phase));
    if (o.fin) posee = C;
    if (o.fin) check('la distance d’arrêt que le juge a mesurée est la même', Math.abs(A.juge.arret.distance - C.juge.arret.distance) < 1e-6 && A.juge.arret.distance > 300, C.juge.arret.distance.toFixed(1) + ' m');
  });
  /* la liste des environs change juste avant un glissement : la piste en vue et celle que l’on juge suivent quand même */
  const m = auLarge('comete', 'LFPG-09L-27R/27R', 8000), V = partie(m, { x: m.navigation.depart.x, z: m.navigation.depart.z }); avance(V.P, 1);
  juge.piste = V.P.surPasse({ id: 'LFPG-08L-26R' })[1]; const O = V.M.origine, deux = [V.P.piste.s, juge.piste], ou = () => deux.map(s => [s.x + O.x, s.z + O.z].map(v => v.toFixed(4)).join()).join(' '), la = ou();
  V.M.pistes.length = 0; V.M.deplacer(4096, -8192); V.P.deplacer(4096, -8192);
  check('une piste sortie des environs suit tant que l’on s’en sert', ou() === la && deux[0].id !== deux[1].id, deux.map(s => s.id + '/' + s.nom).join(', '));
}

console.log('--- L’œil ne saute pas non plus ---');
{
  const muet = console.warn; console.warn = () => {}; const T = require(ROOT + '/vendor/three.min.js'); console.warn = muet;
  const CAM = { poursuite: { recul: 40, haut: 9 }, pilote: { x: -0.5, y: 1.6, z: -15, fov: 66, tangage: -3 }, aile: { x: -13, y: 2, z: 6, vers: { x: 0, y: 0, z: -9 } }, tour: { x: 38, y: 6, z: -140 } }, VUES = ['poursuite', 'tour', 'aile', 'pilote'];
  const oeil = (glisse, sans) => {
    const l = []; let K = null, n = 0, prochain = 2; const r = hasard(5);
    const M = monde({ aero: 'LFPG' }, { rayon: 6000 }), P = partie(mission({ de: 'LFPG', debut: 'vol' }, 'cigale'), M).P, k = { tangage: 0.05, roulis: 0, lacet: 0, gaz: 0.7, freins: 0, actions: [] };
    M.precision = () => ({ proche: 1, loin: 420000 }); K = J._camera(T, P, M, { camera: CAM, vue() {} }, { l: 844, h: 390 });
    for (let i = 0; i < 80 * 30; i++) {
      const t = i / 30, q = VUES[Math.floor(t / 20)]; if (K.nom !== q) K.choisir(q);
      k.roulis = Math.sin(t / 4) * 0.5; P.pas(1 / 30, k); P.evenements.length = 0;
      if (t > prochain) { prochain = t + 1 + r() * 3; const dx = 4096 * Math.round(r() * 6 - 3), dz = 4096 * Math.round(r() * 6 - 3); if (glisse && (dx || dz)) { M.deplacer(dx, dz); P.deplacer(dx, dz); if (!sans) K.deplacer(dx, dz); n++; } }
      K.maj(1 / 30); const c = K.cam; l.push([c.position.x + M.origine.x, c.position.y, c.position.z + M.origine.z, c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w, c.fov]);
    }
    return { l, n };
  };
  const A = oeil(false), saut = C => { let m = 0; A.l.forEach((a, i) => a.forEach((x, j) => { m = Math.max(m, Math.abs(x - C.l[i][j])); })); return m; }, C = oeil(true), sans = saut(oeil(true, true));
  check('dehors, de la tour, sur l’aile et au poste : la même image, glissement ou non', saut(C) < 1e-6 && C.n > 15 && sans > 1, saut(C).toExponential(1) + ' m, ' + C.n + ' glissements ; sans K.deplacer, ' + sans.toFixed(0) + ' m');
  { /* changer de vue dans les premières secondes : la caméra d’ouverture ne finissait jamais, et le tableau, le pilote automatique et les conseils restaient cachés tout le vol */
    const M = monde({ aero: 'LFPG' }, { rayon: 3000 }), P = partie(mission({ de: 'LFPG', debut: 'vol' }, 'cigale'), M).P, reste = q => { const K = J._camera(T, P, M, { camera: CAM, vue() {} }, { l: 844, h: 390 }); K.intro = 1; K.maj(1 / 30); const avant = K.intro; K.choisir(q); K.maj(1 / 30); K.choisir('poursuite'); K.maj(1 / 30); return [avant, K.intro]; };
    M.precision = () => ({ proche: 1, loin: 420000 }); const l = ['pilote', 'aile', 'tour'].map(reste); check('changer de vue pendant l’ouverture la termine : le tableau et les conseils reviennent', l.every(q => q[0] > 0.9 && q[1] === 0), JSON.stringify(l));
  }
  const nord = monde({ aero: 'UUEE' }, { rayon: 1000 }).nord();
  check('le cap affiché : celui du quadrillage chez nous, corrigé du nord à Moscou', J._capVu(350, { nord: 0 }) === 350 && J._capVu(350, {}) === 350 && Math.abs(nord - 15.7) < 0.2 && Math.abs(J._capVu(350, { nord }) - (nord - 10)) < 1e-9, '+' + nord.toFixed(1) + '°');
}

console.log('--- Paris → Rome au pilote automatique, d’un décollage à la main jusqu’à l’arrêt ---');
{
  const m = mission({ de: 'LFPG', vers: 'LIRF' }, 'comete'), but = m.navigation.vol.approche, vu = { recu: 0, montre: 0, piste: -1, noms: [], partA: 1, partF: 0 };
  let k = 0;
  const V = vole(m, { aero: 'LFPG' }, { duree: 9000, dt: 0.05, glisse: 'jeu', mains: decolle, fin: P => P.escale, vu: (P, M, t) => {
    if (!vu.recu && P.enVol > 60 && P.ils.actif) vu.recu = P.ils.distance;
    if (!vu.montre && P.enVol > 60 && P.ils.montre) vu.montre = P.ils.distance;
    if (vu.piste < 0 && M.pistes.some(q => but.indexOf(q.id + '/') === 0)) vu.piste = t;
    if (P.suivi && P.suivi.nom !== vu.noms[vu.noms.length - 1]) vu.noms.push(P.suivi.nom);
    if (P.meteo && P.meteo.part !== undefined) { if (t < 60) vu.partA = P.meteo.part; vu.partF = P.meteo.part; }
  } });
  const P = V.P, a = P.a, n = P.noteAtterrissage(), q = B.piste(but.split('/')[0]), X = a.x + V.M.origine.x, Z = a.z + V.M.origine.z;
  const long = hyp(q.b.x - q.a.x, q.b.z - q.a.z), sur = Math.abs((X - q.a.x) * (q.b.z - q.a.z) - (Z - q.a.z) * (q.b.x - q.a.x)) / long;
  check(m.navigation.vol.nom + ' : ' + (m.navigation.vol.longueur / 1000).toFixed(0) + ' km, posé et arrêté sur la piste prévue', a.auSol && a.vsol < 0.3 && sur < 5 && hyp(X - q.a.x, Z - q.a.z) < long && hyp(X - q.b.x, Z - q.b.z) < long, V.t.toFixed(0) + ' s, à ' + sur.toFixed(1) + ' m de l’axe');
  check('l’origine a glissé, l’avion n’a jamais été loin d’elle', V.n > 15 && V.loin < 32768 + 60, V.n + ' glissements, ' + V.loin.toFixed(0) + ' m au plus');
  check('la piste d’arrivée n’était pas là au départ, elle est venue en route', vu.piste > 600, vu.piste.toFixed(0) + ' s');
  check('son ILS est reçu dès 46 km, et montré', vu.recu > 40000 && vu.recu < 46500 && vu.montre > 10000, vu.recu.toFixed(0) + ' m, montré à ' + vu.montre.toFixed(0) + ' m');
  check('le toucher est noté, et l’on est accueilli', !!n && n.total >= 80 && /arrive/.test(V.dits.join()), n && n.total + ' sur 100');
  check('le prochain point du plan avance tout le long', vu.noms.length >= 4, vu.noms.join(' > '));
  check('le temps de l’arrivée remplace celui du départ', vu.partA < 0.05 && vu.partF > 0.95, vu.partA + ' → ' + vu.partF);
  check('points de reprise : le départ et les six derniers, un toutes les trois minutes de vol tranquille', P.passages.length === 7 && P.passages[6].t - P.passages[5].t >= 180 && P.passages[6].t - P.passages[1].t < 1500, P.passages.map(q => q.t.toFixed(0)).join(' '));
  check('arrivé : plus de plan, c’est l’escale', P.escale === 'LIRF' && !P.vol && !P.destination && P.enVol === 0, P.escale);
  escale = { P, M: V.M };
}

console.log('--- L’escale ---');
{
  const { P, M } = escale, h = P.h, kg = P.a.carburant, conseils = [], C = [];
  const lent = P.preparer('LIRU-16-34/34'), n = P.preparer('LIRN-06-24/24');
  check('piste trop courte pour cet avion : le refus dit pourquoi', /m/.test(lent.refus || ''), lent.refus);
  check('le vol suivant se prépare comme au menu', !n.refus && n.vol.vers === 'LIRN' && B.piste(n.depart.piste).terrain === 'LIRF', n.refus || n.vol.nom + ', piste ' + n.depart.sens);
  P.repartir(n);
  const q = B.piste(n.depart.piste), t = q.noms[1] === n.depart.sens ? q.b : q.a, a = P.a;
  check('le plein est fait, l’avion attend au seuil, l’heure continue', a.auSol && hyp(a.x + M.origine.x - t.x, a.z + M.origine.z - t.z) < 80 && a.carburant > kg + 1000 && Math.abs(P.h - h) < 1e-9 && P.destination.piste + '/' + P.destination.sens === 'LIRN-06-24/24', kg.toFixed(0) + ' → ' + a.carburant.toFixed(0) + ' kg');
  const suite = (Q, l) => { const k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [] }; for (let i = 0; i < 1400; i++) { if (i > 160) decolle(Q, k); Q.pas(0.05, k); k.actions.length = 0; Q.evenements.length = 0; const c = Q.conseil && Q.conseil.id; if (c && c !== l[l.length - 1]) l.push(c); } };
  suite(P, C); const X = partie(mission({ de: 'LIRF', vers: 'LIRN' }, 'comete'), { aero: 'LIRF' }); suite(X.P, conseils);
  check('au second décollage, les conseils du premier', C.length > 1 && JSON.stringify(C) === JSON.stringify(conseils), C.join(' > ') + (JSON.stringify(C) === JSON.stringify(conseils) ? '' : ' / ' + conseils.join(' > ')));
  P.recommencer(); check('« Recommencer » revient au départ de l’escale, pas à celui du voyage', P.a.auSol && Math.abs(P.h - h) < 1e-9 && P.destination.piste === 'LIRN-06-24', P.h.toFixed(0) + ' s');
}

console.log('--- L’approche et la note ---');
{
  const P = posee.P, n = P.noteAtterrissage(), q = posee.touche;
  check('Innsbruck 26L au pilote automatique, au fond de la vallée : posé en douceur, dans l’axe', P.a.auSol && q.vz < 1.5 && q.zone > 100 && q.zone < 900 && Math.abs(q.axe) < 3 && n && n.total >= 85, n && n.total + ' sur 100, ' + q.vz.toFixed(2) + ' m/s, ' + q.zone.toFixed(0) + ' m après le seuil, à ' + Math.abs(q.axe).toFixed(1) + ' m de l’axe');
}
{ // l’altiport, à la main puis au pilote : un avion léger, deux pistes que tout sépare
  const m = mission({ de: 'LFLJ', vers: 'LFLB' }, 'cigale'), but = m.navigation.vol.approche, vu = { rang: -1, recul: 0, main: null, mot: '', depuis: 0, long: 0 };
  const V = vole(m, { aero: 'LFLJ' }, { duree: 3600, glisse: 'jeu', mains: decolle, fin: P => P.escale, vu: (P, M, t) => {
    const mot = P.conseil && P.conseil.id === 'pilote' ? P.conseil.txt : '';
    if (mot !== vu.mot) { vu.mot = mot; vu.depuis = t; }
    if (/reprend sa route/.test(mot)) vu.long = Math.max(vu.long, t - vu.depuis);
    if (P.suivi) { if (P.suivi.i < vu.rang) vu.recul++; vu.rang = P.suivi.i; if (P.enVol > 60 && !P.pilote.etat.engage && t > 600 && !vu.main) vu.main = P.suivi.nom + ', ' + Math.round(P.suivi.reste) + ' m'; }
  } }), P = V.P, n = P.noteAtterrissage();
  check('Courchevel → Chambéry en Cigale', P.escale === 'LFLB' && P.phase === 'vol' && n && n.total >= 70, m.navigation.vol.nom + ', ' + but + ', ' + V.t.toFixed(0) + ' s, ' + (P.cause || '') + (n ? n.total + ' sur 100, ' + V.touche.vz.toFixed(2) + ' m/s' : 'pas de note'));
  check('le plan ne recule jamais, même quand la main revient au joueur juste avant la piste', vu.recul === 0 && vu.rang === m.navigation.vol.points.length && /^Piste /.test(vu.main || ''), vu.main);
  check('ce que le pilote automatique a fini de faire ne reste pas affiché', vu.long > 5 && vu.long < 31, vu.long.toFixed(0) + ' s');
}

/* 'LFPG', '27R' → 'LFPG-09L-27R/27R' */
const bout = (icao, nom) => B.pistes(B.aeroport(icao)).find(q => q.noms.includes(nom)).id + '/' + nom;
/* une partie en l’air, à d mètres d’une piste, une seconde après le début */
function large(avion, ref, d, cote, plus) { const m = auLarge(avion, ref, d, plus, cote), a = m.navigation.depart; return partie(m, { x: a.x, z: a.z }); }

console.log('--- L’ILS de chaque piste, en vol libre ---');
{
  const ref = bout('LFPG', '27R'), nom = P => [P.ils.nom, P.ils.freq, P.ils.aero].join(' ');
  let P = avance(large('comete', ref, 12000).P, 1);
  check('sans avoir rien choisi, à 12 km de la piste : rien', !P.ils.actif && !P.ils.montre);
  P = avance(large('comete', ref, 8000).P, 1);
  check('à 8 km dans l’axe : reçu et montré, avec son nom, sa fréquence et sa distance', P.ils.actif && P.ils.montre && P.ils.glisse && P.ils.id === ref && /^1[01]\d,\d\d$/.test(P.ils.freq) && Math.abs(P.ils.distance - 7900) < 300 && Math.abs(P.ils.loc) < 0.05, nom(P) + ', ' + P.ils.distance.toFixed(0) + ' m, écart ' + P.ils.loc.toFixed(3));
  P = large('comete', ref, 40000).P; check('réglé à la main, il est reçu à 40 km, sans plan de descente', P.choisirIls(ref) && avance(P, 1) && P.ils.actif && P.ils.montre && !P.ils.glisse && P.ils.pente === 0, P.ils.distance.toFixed(0) + ' m');
  P = large('comete', ref, 17500).P; P.choisirIls(ref); avance(P, 1); check('le plan de descente vient à 18,5 km', P.ils.actif && P.ils.glisse, P.ils.distance.toFixed(0) + ' m');
  P = large('comete', ref, 50000).P; P.choisirIls(ref); avance(P, 1); check('à 50 km, pas encore reçu : on sait déjà lequel, et où il est', !P.ils.actif && !P.ils.montre && P.ils.id === ref && !!P.ils.freq && Math.abs(P.ils.dme - 50000) < 500, nom(P) + ', ' + P.ils.dme.toFixed(0) + ' m');
  P = large('comete', ref, 30000, 24000).P; P.choisirIls(ref); avance(P, 1); check('à 39° de l’axe, il se tait', !P.ils.actif);
  check('choisirIls(null) revient au choix automatique', P.choisirIls(null) && P.ilsChoisi === null && P.voulue() === null);
  /* les pistes d’à côté suivent aussi l’origine, et celles que l’on a quittées ne reviennent pas de travers */
  const L = large('comete', bout('LFPG', '26L'), 8000), glisse = (dx, dz) => { L.M.deplacer(dx, dz); L.P.deplacer(dx, dz); L.M.suivre(L.P.a.x, L.P.a.z); avance(L.P, 0.2); }, porte = r => { const a = L.P.a, d = auLarge('comete', r, 8000).navigation.depart; a.x = d.x - L.M.origine.x; a.y = d.y; a.z = d.z - L.M.origine.z; };
  avance(L.P, 1); const un = L.P.ils.nom; glisse(8192, -4096); porte(ref); avance(L.P, 1.2); const deux = L.P.ils.nom, loc = L.P.ils.loc;
  check('l’origine glisse, puis on change de piste : la bonne, et dans l’axe', un === '26L' && deux === '27R' && Math.abs(loc) < 0.05, un + ' puis ' + deux + ', écart ' + loc.toFixed(3));
  L.P.a.x += 299008; glisse(299008, 0); const loin = L.M.pistes.some(q => ref.indexOf(q.id) === 0); glisse(4096, 0); L.P.a.x -= 299008; glisse(-303104, 0); porte(ref); avance(L.P, 1.2);
  check('trois cents kilomètres plus loin et retour : la même piste, à sa place', !loin && L.P.ils.nom === '27R' && Math.abs(L.P.ils.loc) < 0.05 && Math.abs(L.P.ils.distance - 7900) < 300, L.P.ils.nom + ', ' + L.P.ils.distance.toFixed(0) + ' m, écart ' + L.P.ils.loc.toFixed(3));
  /* un sens que le relief barre */
  let barre = null; for (const A of ['LFLJ', 'LOWI', 'LFKC', 'LFHM']) { const a = B.aeroport(A); if (a) B.pistes(a).forEach(q => [0, 1].forEach(s => { if (q.pentes && !q.pentes[s] && !barre) barre = { ref: q.id + '/' + q.noms[s], A }; })); }
  P = partie(mission({ de: barre.A, debut: 'vol' }, 'cigale'), { aero: barre.A }).P;
  check('relief dans l’axe : pas d’ILS, et le refus le dit', P.choisirIls(barre.ref) === false && /^Relief dans l’axe/.test(P.approcher(barre.ref)) && P.ilsChoisi === null, barre.ref + ' : ' + P.approcher(barre.ref));
  /* Innsbruck par l’ouest : l’axe n’est dégagé que sur huit kilomètres, plus loin la montagne dépasse le plan de descente. Où mène l’aiguille de pente, à chaque distance ? */
  const ouest = bout('LOWI', '08R'), q8 = B.piste(ouest.split('/')[0]), s8 = q8.noms.indexOf('08R'), port = q8.portees[s8], E = large('cigale', ouest, 17500), reste = [], c8 = (q8.cap + 180 * s8) * Math.PI / 180, t8 = s8 ? q8.b : q8.a; E.P.choisirIls(ouest);
  const centre = d => {          // l’altitude où l’aiguille est au milieu, à d mètres du seuil
    const e = E.P.a, x = t8.x - Math.sin(c8) * d - E.M.origine.x, z = t8.z + Math.cos(c8) * d - E.M.origine.z, sol = E.M.hauteur(x, z); let bas = sol + 3, haut = sol + 3000;
    for (let i = 0; i < 24; i++) { e.x = x; e.z = z; e.y = (bas + haut) / 2; E.P.temps += 2; E.P.pas(0.001, { tangage: 0, roulis: 0, lacet: 0, gaz: 0.5, freins: 0, actions: [] }); E.P.evenements.length = 0; if (E.P.ils.pente > 0) bas = e.y; else haut = e.y; }
    return { y: haut, sol };
  };
  for (let d = 17500; d > port; d -= 500) { const u = centre(d); reste.push(u.y - u.sol); }
  const pres = centre(port - 1200), plan8 = t8.y + (port - 1200 + 300) * Math.tan(q8.pentes[s8] * Math.PI / 180);
  check('la montagne avant la partie dégagée de l’axe : l’aiguille mène au-dessus, puis rejoint le plan', E.P.phase === 'vol' && Math.min(...reste) > 25 && Math.abs(pres.y - plan8) < 25, 'au plus près ' + Math.min(...reste).toFixed(0) + ' m du sol, puis à ' + (pres.y - plan8).toFixed(0) + ' m du plan');
  check('le pilote automatique sait si l’autre bout convient à cet avion', E.P.pilote.convient(ouest.split('/')[0], '26L') && !E.P.pilote.convient(barre.ref.split('/')[0], barre.ref.split('/')[1]) && !E.P.pilote.convient('ZZZZ-01-19', '01'), barre.ref);
  const ligne = large('zenith', bout('LOWI', '26L'), 9000).P.pilote, ailleurs = ligne.ailleurs && ligne.ailleurs('LSZS-03-21');
  check('… et un avion de ligne, le bout où il arriverait trop haut entre les montagnes, et l’aéroport d’à côté où il se pose', ligne.convient('URKG-01-19', '01') && !ligne.convient('URKG-01-19', '19') && E.P.pilote.convient('URKG-01-19', '19') && ailleurs === 'Bergame', ailleurs);
  check('une piste inconnue ne fait rien planter', P.choisirIls('ZZZZ-01-19/01') === false && typeof P.approcher('ZZZZ-01-19/01') === 'string' && typeof P.approcher('') === 'string');
}

{ /* des pistes côte à côte */
  const faux = []; let vus = 0;
  [['LFML', ['31R', '31L', '13L', '13R']], ['LFPG', ['08R', '08L', '27L', '26R']], ['LTAC', ['03L', '21R']]].forEach(([icao, noms]) => {
    const A = B.aeroport(icao), V = partie(auLarge('comete', bout(icao, noms[0]), 12000), monde({ x: A.x, z: A.z }, { rayon: 12000 })), a = V.P.a, O = V.M.origine;
    noms.forEach(nom => { let la = 0; { const q = auLarge('comete', bout(icao, nom), 13000).navigation.depart; GG.sim.vol.replacer(a, { x: q.x - O.x, y: q.y, z: q.z - O.z, cap: q.cap, vitesse: 80, pente: -3, gaz: 0.3, volets: 0, train: false, carburant: 900 }); avance(V.P, 1); } for (let d = 12000; d > 400; d -= 200) { const q = auLarge('comete', bout(icao, nom), d).navigation.depart; GG.sim.vol.replacer(a, { x: q.x - O.x, y: q.y, z: q.z - O.z, cap: q.cap, vitesse: 80, pente: -3, gaz: 0.3, volets: 0, train: false, carburant: 900 }); avance(V.P, 0.1); V.P.evenements.length = 0; if (V.P.ils.montre) { vus++; if (V.P.ils.nom !== nom) faux.push(nom + ' : ' + V.P.ils.nom + ' à ' + d + ' m'); else la = la || d; } } if (!(la >= 8000)) faux.push(icao + ' ' + nom + ' vu de ' + la); });
  });
  check('deux pistes côte à côte : l’ILS de celle dans l’axe de laquelle on arrive, dès neuf kilomètres, jamais celui de sa voisine', !faux.length && vus > 300, vus + ' relevés ; ' + faux.slice(0, 4).join(', '));
}

console.log('--- La piste d’arrivée suit le vent de là-bas ---');
{
  const nord = { vent: { de: 340, force: 9, rafales: 2 }, nuages: 0.4, base: 1500, visibilite: 20000 };
  let P = partie(mission({ de: 'LFPG', vers: 'LIRF', par: [{ aero: 'LFLL' }] }, 'comete'), { aero: 'LFPG' }).P;
  const avant = P.voulue(); P.evenements.length = 0; P.tempsLaBas('LIRF', nord);
  const l = P.evenements.filter(e => e.t === 'tourne');
  check('vent dans le dos à l’arrivée : l’autre sens, dit une fois, et l’étape de Lyon est gardée', /\/16/.test(avant) && /\/34/.test(P.voulue()) && l.length === 1 && l[0].nom === 'Rome' && P.vol.points.some(p => p.nom === 'Lyon') && P.vol.nom === 'De Paris à Rome', avant + ' → ' + P.voulue());
  P.evenements.length = 0; P.tempsLaBas('LIRF', nord); check('la même nouvelle ne se répète pas', P.evenements.length === 0);
  P.recommencer(); check('« Recommencer » garde ce sens : le vent de là-bas est connu', /\/34/.test(P.voulue()) && P.a.auSol && P.vol.points.some(p => p.nom === 'Lyon'), P.voulue());
  P = partie(mission({ de: 'LFPG', vers: 'LIRF', versP: '16L' }, 'comete'), { aero: 'LFPG' }).P; P.tempsLaBas('LIRF', nord);
  check('la piste que le joueur a choisie au menu ne change pas', /\/16L$/.test(P.voulue()), P.voulue());
  /* le vent a tourné sans qu’on le sache : en finale, le pilote automatique renonce et se présente à l’autre bout ; l’arrivée, l’ILS et le trait de la carte l’y suivent */
  let vu = null; const est = { nuages: 0.2, base: 1800, visibilite: 40000, vent: { de: 90, force: 9, rafales: 1 } };
  const V = vole(mission({ de: 'LFPG', vers: 'LFPG', versP: '27R', debut: 'approche' }, 'comete', { meteo: est }), { aero: 'LFPG' }, { duree: 900, glisse: 'jeu', mains: automate, fin: P => { if (!vu && /09L$/.test(P.voulue() || '')) vu = { trait: P.vol.approche, ils: P.ils.nom, main: P.pilote.etat.engage, reste: P.suivi && P.suivi.reste }; return P.escale; } });
  check('neuf mètres par seconde dans le dos : il se pose par l’autre bout, et l’arrivée le suit', vu && /09L$/.test(vu.trait) && vu.ils === '09L' && vu.main && vu.reste > 5000 && V.P.escale === 'LFPG' && V.touche && !V.dits.some(d => / reprise| accident/.test(d)), vu && vu.ils + ', ' + (vu.reste / 1000).toFixed(0) + ' km de trait, posé au bout de ' + V.t.toFixed(0) + ' s à ' + (V.touche ? V.touche.vz.toFixed(1) : '?') + ' m/s');
  /* une remise de gaz au ras de la piste : le train rentre exprès, et le sol n’est pas du relief ; mais qui descend vers la piste sans le train est prévenu */
  let bas = 0, ventre = 0; const faux = {};
  vole(mission({ de: 'LFPG', vers: 'LFPG', versP: '27R', debut: 'approche' }, 'comete'), { aero: 'LFPG' }, { duree: 320, mains: automate, fin: P => {
    if (!bas) { if (P.piste && P.a.hauteur < 15) { bas = 1; P.pilote.remise(); } return false; }
    if (P.alarme) faux[P.alarme] = (faux[P.alarme] || 0) + 1; if (!P.conseil || !/^Remise de gaz/.test(P.conseil.txt)) faux[P.conseil && P.conseil.txt] = (faux[P.conseil && P.conseil.txt] || 0) + 1;
    return ++bas > 400;
  } });
  check('remise de gaz à quinze mètres : aucune fausse alarme, le bandeau dit ce que fait le pilote', bas > 400 && Object.values(faux).reduce((a, b) => a + b, 0) < 5, JSON.stringify(faux));
  vole(mission({ de: 'LFPG', vers: 'LFPG', versP: '27R', debut: 'approche' }, 'comete'), { aero: 'LFPG' }, { duree: 300, fin: P => { ventre += P.alarme === 'train'; return P.piste && P.piste.d < 300; },
    mains: (P, k, t) => { if (P.piste && P.piste.d < 1500) { if (P.pilote.etat.engage) P.pilote.engager(false, P.a); P.c.train = false; k.tangage = -0.42; } else automate(P, k, t); } });
  check('descendre vers la piste sans le train : l’alarme le dit', ventre > 100, ventre + ' pas');
}

console.log('--- Les conseils viennent au bon moment ---');
const clair = t => (t || '').replace(/[\u00a0\u202f]/g, ' ');
/* ce que le bandeau dit pendant s secondes, chaque texte une fois par apparition ; mains(P, k, t) */
function bandeau(V, s, mains) {
  const P = V.P, k = { tangage: 0, roulis: 0, lacet: 0, gaz: P.c.gaz, gazTenus: !mains, freins: 0, actions: [] }, l = []; let mot = '';
  for (let i = 0; i < s * 20 && P.phase === 'vol'; i++) { if (mains) mains(P, k, i / 20); P.pas(0.05, k); k.actions.length = 0; V.M.suivre(P.a.x, P.a.z); P.evenements.length = 0; const c = clair(P.conseil && P.conseil.txt); if (c !== mot) { mot = c; if (c) l.push(c); } }
  return l;
}
const compte = (l, r) => l.filter(t => r.test(t)).length, ailes = a => Math.max(-0.5, Math.min(0.5, -a.roulis / 30));

{ /* l’envol */
  const dits = {}; let mauvais = 0;
  ['cigale', 'mistral', 'pelican', 'comete'].forEach(avion => {
    const m = mission({ de: 'LFMN', deP: '04R', vers: 'LFML', debut: 'piste' }, avion), d = m.navigation.depart, V = partie(m, { x: B.piste(d.piste).a.x, z: B.piste(d.piste).a.z }), F = V.P.fiche.vitesses; let envol = 0;
    const l = bandeau(V, 75, (P, k, t) => { const a = P.a; k.gaz = 1; k.tangage = a.auSol ? (a.vi > F.vr ? 0.45 : 0) : Math.max(-0.5, Math.min(0.6, (6 - a.tangage) * 0.08)); k.roulis = ailes(a); if (!a.auSol && !envol) envol = t; });
    const n = compte(l, /se poser|Réduisez|Sortez|poussez/); mauvais += n + !(envol > 5 && V.P.a.hauteur > 80); dits[avion] = l.slice(3).join(' / ');
  });
  check('plein gaz après l’envol : aucun conseil d’atterrissage, le copilote ne sort rien', !mauvais, JSON.stringify(dits));
}
{ /* la remise des gaz à la main */
  const V = large('comete', bout('LFML', '31R'), 2500), P = V.P; P.c.train = true; P.a.train = 1; P.poseVolets(1); let t0 = 0;
  const l = []; let mot = ''; const tout = bandeau(V, 60, (P, k, t) => { const a = P.a, monte = t > 2; k.roulis = ailes(a); k.gaz = monte ? 1 : 0.4; k.tangage = Math.max(-0.5, Math.min(0.6, ((monte ? 8 : 0) - a.tangage) * 0.08)); if (t > 8) { const c = clair(P.conseil && P.conseil.txt); if (c && c !== mot) l.push(t.toFixed(0) + ' ' + c); mot = c; } });
  check('on remet les gaz à la main : plus un mot de l’atterrissage, le train se rentre', compte(l, /se poser|Réduisez|Sortez|poussez/) === 0 && compte(tout, /Rentrez le train/) === 1 && P.phase === 'vol', l.join(' / ') + ' | ' + tout.join(' / ') + ' h ' + P.a.hauteur.toFixed(0) + ' ' + P.phase + (P.cause || ''));
}
{ /* ce que le joueur sort reste sorti */
  const nb = {};
  ['cigale', 'comete'].forEach(avion => {
    const m = auLarge(avion, bout('LFML', '31R'), 14000, null, 3000), d = m.navigation.depart; if (avion === 'comete') d.vitesse = 95; const V = partie(m, { x: d.x, z: d.z }), P = V.P, y0 = P.a.y; let fait = false;
    const l = bandeau(V, 90, (P, k, t) => { const a = P.a, F = P.fiche.vitesses; k.roulis = ailes(a); k.gaz = a.vi > F.vs1 * 1.6 ? 0.15 : 0.6; k.tangage = Math.max(-0.4, Math.min(0.4, (y0 - a.y) / 250 - a.vz / 12)); if (!fait && !P.tropVite() && t > 1) { fait = true; if (P.fiche.trainRentrant) k.actions.push('train'); k.actions.push('volets+'); } });
    nb[avion] = [fait, P.cran, P.c.train, compte(l, /Rentrez/), l.slice(0, 5).join(' / ')];
    const u = bandeau(V, 40, (P, k) => { const a = P.a; k.roulis = ailes(a); k.gaz = 1; k.tangage = Math.max(-0.5, Math.min(0.6, (7 - a.tangage) * 0.08)); }); nb[avion].push(compte(u, /Rentrez/), P.cran);
  });
  check('volets et train sortis par le joueur, loin de la piste : ils restent sortis, sans un mot, jusqu’à ce qu’il remette les gaz', Object.keys(nb).every(k => nb[k][0] && nb[k][3] === 0 && nb[k][5] >= 1 && nb[k][6] === 0), JSON.stringify(nb));
}
{ /* un départ en approche */
  const l = {}; [['pelican', 'LFPO', 'LFMN'], ['comete', 'LIPZ', 'LOWI']].forEach(([avion, de, vers]) => { const m = mission({ de, vers, debut: 'approche' }, avion), d = m.navigation.depart; l[avion] = compte(bandeau(partie(m, { x: d.x, z: d.z }), 25), /Rentrez/); });
  check('un vol commencé en approche, train et volets sortis par le jeu : personne ne demande de les rentrer', !l.pelican && !l.comete, JSON.stringify(l));
}
{ /* l’alarme des volets */
  const al = aide => { const m = auLarge('comete', bout('LFML', '31R'), 30000); const V = partie(m, { x: m.navigation.depart.x, z: m.navigation.depart.z }, { assistance: aide }), P = V.P; avance(P, 1); P.poseVolets(1, true); P.a.volets = 1; let n = 0; GG.sim.vol.replacer(P.a, { x: P.a.x, y: P.a.y, z: P.a.z, cap: P.a.cap, vitesse: P.fiche.vitesses.vfe * 1.35, pente: 0, gaz: 0.7, volets: 1, train: false, carburant: P.a.carburant, assistance: aide }); bandeau(V, 6, (P, k) => { k.gaz = 0.7; k.roulis = ailes(P.a); n += P.alarme === 'volets'; }); return [n, P.c.volets, +P.a.volets.toFixed(2), Math.round(P.a.vi), P.alarme, P.fiche.vitesses.vfe]; }, A = al('assiste'), R = al('realiste');
  check('trop vite, volets sortis : en assisté le copilote les rentre sans alarme ; en réaliste, l’alarme sonne', A[0] < 6 && A[1] === 0 && R[0] > 40, JSON.stringify([A, R]));
}
{ /* moteur mort, relief devant */
  const A = B.aeroport('LOWI'), m = auLarge('cigale', bout('LOWI', '26L'), 6000); Object.assign(m.navigation.depart, { x: A.x, z: A.z - 1500, y: 1150, cap: 0, vitesse: 50 }); const V = partie(m, { x: A.x, z: A.z }), P = V.P; P.systemes.panne('extinction', { moteur: 1 }); const l = bandeau(V, 25, (P, k) => { k.gaz = 0.8; k.roulis = ailes(P.a); k.tangage = 0.1; });
  check('moteur arrêté, la montagne devant : on vire, personne ne demande les gaz', compte(l, /^Relief devant/) >= 1 && compte(l, /pleins gaz/) === 0, l.join(' / ') + ' moteurs ' + (P.systemes ? P.systemes.etat.moteurs.map(e => e.marche).join() : '?'));
}
{ /* le pilote automatique engagé juste après l’envol, les barres de guidage allumées : la hauteur qui manque encore n’est pas du relief */
  const l = {}, CALME = Object.assign({}, BEAU, { vent: { de: 0, force: 0, rafales: 0 } }), suit = (P, dits) => { P.guide(); const c = clair(P.conseil && P.conseil.txt); if (P.pilote.etat.engage && dits[dits.length - 1] !== c) dits.push(c); };
  for (const [avion, h] of [['comete', 60], ['comete', 120], ['comete', 200], ['cigale', 40], ['cigale', 100], ['pelican', 60], ['mistral', 40]]) { const d = l[avion + ' ' + h] = []; vole(mission({ de: 'LFMN', vers: 'LFML' }, avion, { meteo: CALME }), { aero: 'LFMN' }, { duree: 110, mains: (P, k) => { const a = P.a; if (k.rendu) { k.gaz = P.c.gaz; return; } k.gaz = 1; k.tangage = a.vi > 1.02 * P.fiche.vitesses.vr ? (a.auSol ? 0.4 : 0.12) : 0; if (a.hauteur > h) { k.rendu = true; k.tangage = 0; k.gazTenus = true; k.gaz = P.c.gaz; k.actions.push('pilote'); } }, vu: P => suit(P, d) }); }
  check('engagé bas au départ de Nice, vers la mer, quatre avions : « Pilote automatique engagé », pas un mot de relief, et il ne tourne pas pour monter', Object.keys(l).length === 7 && Object.keys(l).every(k => l[k][l[k].length - 1] === 'Pilote automatique engagé' && compte(l[k], /relief|virez|tournant/i) === 0), JSON.stringify(l));
  const A = B.aeroport('LOWI'), m = auLarge('cigale', bout('LOWI', '26L'), 6000, { meteo: CALME }); Object.assign(m.navigation.depart, { x: A.x, z: A.z - 1500, y: 1150, cap: 0, vitesse: 50 });
  const V = partie(m, { x: A.x, z: A.z }), P = V.P, va = (s, cap) => { const d = []; P.pilote.mode({ cap, altitude: 1150, vitesse: 'auto' }); P.pilote.engager(true, P.a); for (let i = 0; i < s * 20 && P.phase === 'vol'; i++) { P.pas(0.05, { tangage: 0, roulis: 0, lacet: 0, gaz: P.c.gaz, gazTenus: true, freins: 0, actions: [] }); suit(P, d); } return d; };
  const devant = va(6, 0), derriere = va(40, 180), fin = derriere[derriere.length - 1];
  check('la montagne pour de bon : « Relief devant : virez » se dit, et s’efface une fois qu’on lui tourne le dos', compte(devant, /^Relief devant : virez/) >= 1 && fin === 'Pilote automatique engagé' && P.phase === 'vol', JSON.stringify([devant, derriere, P.phase, P.cause || '', Math.round(P.a.cap)]));
}
{ /* contre une pente que l’avion monte tout juste, l’alerte du pilote automatique va et vient ; la phrase, elle, se lit d’une traite */
  const m = auLarge('cigale', bout('LFMN', '04R'), 9000, { meteo: Object.assign({}, BEAU, { vent: { de: 0, force: 0, rafales: 0 } }) }), l = []; Object.assign(m.navigation.depart, { x: 0, y: 2070, z: -39000, cap: 0, vitesse: 55, gaz: 0.6 }); let alertes = 0, avant = null;
  const P = vole(m, { x: 0, z: -39000 }, { duree: 150, mains: (P, k, t) => { k.gazTenus = true; k.gaz = P.c.gaz; if (t === 0) { P.pilote.mode({ cap: 0, altitude: 1800, vitesse: 'auto' }); P.pilote.engager(true, P.a); } }, vu: P => {
    if (P.pilote.alerte && !avant) alertes++; avant = P.pilote.alerte; const c = clair(P.conseil && P.conseil.txt); if (!l.length || l[l.length - 1][0] !== c) l.push([c, 0]); l[l.length - 1][1] += 0.05; } }).P;
  check('au nord de Nice, altitude choisie trop basse, une pente qu’il monte tout juste : l’alerte s’allume plusieurs fois, « Relief devant : virez » ne se dit qu’une, et chaque phrase a le temps d’être lue', P.phase === 'vol' && alertes >= 4 && compte(l.map(q => q[0]), /virez/) === 1 && l.slice(1).every(q => q[1] > 3), alertes + ' alertes ; ' + l.map(q => q[0] + ' ' + q[1].toFixed(1) + ' s').join(' / '));
}
{ /* ce que le pilote automatique a dit en descendant ne revient pas une fois les roues par terre */
  const l = []; let dit = false; vole(mission({ de: 'LFPG', vers: 'LFPG', versP: '27R', debut: 'approche' }, 'comete'), { aero: 'LFPG' }, { duree: 420, mains: automate, fin: P => {
    const e = P.pilote.etat, c = clair(P.conseil && P.conseil.txt); if (!dit && e.engage && P.piste && P.piste.d < 4000) { dit = true; e.message = 'Trop haut\u00a0: il descend en tournant'; } if (dit && P.a.auSol && e.engage && l[l.length - 1] !== c) l.push(c); return dit && P.a.auSol && !e.engage; } });
  check('posé, il roule : « Pilote automatique engagé », et non sa phrase de la descente', l.length > 0 && l.every(c => c === 'Pilote automatique engagé'), l.join(' / '));
}
{ /* le repère dans l’arrondi */
  const V = large('comete', bout('LFML', '31R'), 6000), P = V.P, a = P.a, O = V.M.origine, ref = bout('LFML', '31L'), s = B.piste(ref.split('/')[0]), seuil = s.noms[1] === '31L' ? s.b : s.a, l = [];
  const la = (d, y) => { const q = auLarge('comete', ref, d).navigation.depart; GG.sim.vol.replacer(a, { x: q.x - O.x, y: y ? seuil.y + y : q.y, z: q.z - O.z, cap: q.cap, vitesse: 75, pente: -2, gaz: 0.2, volets: 1, train: true, carburant: 900 }); };
  avance(P, 1); const oui = P.approcher(ref), noms = P.vol.points.map(p => p.nom).join(); la(2500); avance(P, 1); l.push(P.cible.type + ' ' + P.cible.txt);
  for (const d of [100, -200, -450, -600]) { la(d, d > 0 ? 25 : 8); avance(P, 0.2); l.push(P.cible.type + ' ' + P.cible.txt); }
  check('piste changée en courte finale : le repère montre la piste jusqu’au toucher, jamais une étape laissée derrière', oui === true && /Étape de base/.test(noms) && l.every(c => c === 'piste Piste 31L'), l.join(' / ') + ' ; ' + noms + ' ; ' + P.piste.s.nom);
}

console.log('--- Un vol interrompu se reprend ailleurs ---');
{
  const m = mission({ de: 'LFPG', vers: 'LFLL' }, 'comete'), V = vole(m, { aero: 'LFPG' }, { duree: 1100, glisse: 'jeu', mains: decolle }), P = V.P, a = P.a, texte = JSON.stringify(P.emporter()), s = JSON.parse(texte);
  const X = a.x + V.M.origine.x, Z = a.z + V.M.origine.z;
  const m2 = JSON.parse(JSON.stringify(Object.assign({}, m, { navigation: P.navigation }))), M2 = monde({ x: X + 9000, z: Z - 7000 }, { rayon: 3000 }), Q = partie(m2, M2).P;
  const ok = Q.retrouver(s), b = Q.a;
  check('au même endroit, à la même altitude, dans un monde d’une autre origine', ok && (M2.origine.x !== V.M.origine.x || M2.origine.z !== V.M.origine.z) && hyp(b.x + M2.origine.x - X, b.z + M2.origine.z - Z) < 1e-6 && Math.abs(b.y - a.y) < 1e-6, (texte.length / 1024).toFixed(0) + ' Ko');
  check('le plan, l’arrivée, l’heure, le carburant et le pilote automatique aussi', Q.vol && Q.vol.nom === P.vol.nom && Q.voulue() === P.voulue() && Q.h === P.h && Math.abs(b.carburant - a.carburant) < 1 && Q.pilote.etat.engage === P.pilote.etat.engage && Q.pilote.etat.engage, Q.vol && Q.vol.nom + ', ' + Q.h.toFixed(0) + ' s, ' + b.carburant.toFixed(0) + ' kg');
  /* la carte de l’Europe a pu être refaite entre-temps : si une piste du vol n’y est plus, le jeu le dit avant de partir */
  const ne = J._berceau({ mission: m2, reprise: s }, B), sans = r => J._berceau({ mission: m2, reprise: s }, { piste: q => q === r ? null : B.piste(q) });
  check('le monde naît là où le vol reprend ; une piste disparue de la carte se voit avant de partir', ne && hyp(ne.x - X, ne.z - Z) < 1e-6 && Math.abs(ne.y - a.y) < 1e-6 && sans(P.destination.piste) === null && sans(m.navigation.depart.piste) === null && sans('LFMN-04R-22L') !== null, P.voulue());
  const k1 = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, gazTenus: true, freins: 0, actions: [] }, k2 = Object.assign({}, k1, { actions: [] });
  for (let i = 0; i < 2400; i++) { k1.gaz = P.c.gaz; k2.gaz = Q.c.gaz; P.pas(0.05, k1); Q.pas(0.05, k2); }
  const d = hyp(a.x + V.M.origine.x - b.x - M2.origine.x, a.z + V.M.origine.z - b.z - M2.origine.z);
  check('et deux minutes plus tard les deux vols sont côte à côte', d < 400 && Math.abs(a.y - b.y) < 60 && P.phase === 'vol' && Q.phase === 'vol', d.toFixed(0) + ' m, ' + Math.abs(a.y - b.y).toFixed(0) + ' m de haut');
  /* après un accident, on ne garde pas l’instant d’avant le choc : le dernier point tranquille */
  Q.a.casse = 'Essai'; Q.pas(0.05, k2); const apres = Q.emporter(); check('après un accident, le vol gardé repart d’un point sûr', Q.phase === 'accident' && !!apres && Q.temps - apres.passages[1].t >= 7, apres && (Q.temps - apres.passages[1].t).toFixed(0) + ' s plus tôt');
  /* trop loin hors de la carte, en réaliste : le vol est fini, et se reprend de même */
  Q.reprendre(); for (let i = 0; i < 240; i++) { k2.gaz = Q.c.gaz; Q.pas(0.05, k2); } Q.fin('Vous avez quitté l’Europe'); const loin = Q.emporter();
  check('sorti de la carte de l’Europe, de même', Q.phase === 'fini' && !!loin && Q.reprisePossible() && Q.temps - loin.passages[1].t >= 7, loin && (Q.temps - loin.passages[1].t).toFixed(0) + ' s plus tôt');
  Q.recommencer(); const q = B.piste(m.navigation.depart.piste), t = q.noms[1] === m.navigation.depart.sens ? q.b : q.a;
  check('« Recommencer » ramène au départ de Paris, où que soit l’origine', b.auSol && hyp(b.x + M2.origine.x - t.x, b.z + M2.origine.z - t.z) < 80 && Q.h === 0, hyp(b.x + M2.origine.x - t.x, b.z + M2.origine.z - t.z).toFixed(1) + ' m du seuil');
}

{ /* l’aide a changé au menu */
  const l = [['realiste', 'assiste'], ['assiste', 'realiste']].map(([a, b]) => { const m = mission({ de: 'LFMN', vers: 'LFML', versP: '31R', debut: 'vol' }, 'comete'), d = m.navigation.depart, X = partie(m, { x: d.x, z: d.z }, { assistance: a }); avance(X.P, 70); const Y = partie(m, { x: d.x, z: d.z }, { assistance: b }), ok = Y.P.retrouver(JSON.parse(JSON.stringify(X.P.emporter()))); avance(Y.P, 1); return ok && Y.P.a.assistance === b && Y.P.assiste === (b === 'assiste'); });
  check('l’aide changée au menu avant de reprendre : les commandes la suivent', l.every(x => x), l.join());
}
{ /* fermé en courte finale, pilote automatique engagé */
  const m = mission({ de: 'LFMN', vers: 'LFML', debut: 'approche' }, 'comete'), d = m.navigation.depart, V = partie(m, { x: d.x, z: d.z }, { assistance: 'realiste' }), P = V.P, k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, gazTenus: true, freins: 0, actions: [] }; avance(P, 2); P.laisser(); let s = null, h = 0;
  for (let i = 0; i < 20 * 900 && !s; i++) { k.gaz = P.c.gaz; P.pas(0.05, k); V.M.suivre(P.a.x, P.a.z); P.evenements.length = 0; if (P.a.hauteur < 80 && P.ils.montre) { h = P.a.hauteur; s = JSON.parse(JSON.stringify(P.emporter())); } }
  const Y = partie(m, { x: P.a.x + V.M.origine.x, z: P.a.z + V.M.origine.z }, { assistance: 'realiste' }), Q = Y.P, q = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, gazTenus: true, freins: 0, actions: [] }; let remise = 0, t = 0; const ok = Q.retrouver(s), h2 = Q.a.hauteur; for (; t < 400 && !Q.a.auSol && Q.phase === 'vol'; t += 0.05) { q.gaz = Q.c.gaz; Q.pas(0.05, q); Y.M.suivre(Q.a.x, Q.a.z); Q.evenements.length = 0; remise += Q.pilote.etat.vertical === 'REMISE' || Q.pilote.etat.vertical === 'MONTÉE'; }
  check('l’appli fermée à 80 m du sol, pilote automatique engagé : il reprend assez haut, et se pose sans refaire un tour', ok && Q.a.auSol && Q.phase === 'vol' && !remise && t < 300, 'fermé à ' + h.toFixed(0) + ' m, repris à ' + h2.toFixed(0) + ' m, posé en ' + t.toFixed(0) + ' s, remise ' + remise);
}

console.log('--- Le temps accéléré, sous pilote automatique ---');
{
  /* comme la boucle du jeu : des pas de 0,05 s au plus, et k.reel, le temps du joueur */
  const vol = (A, tire) => {
    const M = monde({ aero: 'LFPG' }, { rayon: 4000 }), P = partie(mission({ de: 'LFPG', vers: 'LFLL', debut: 'vol' }, 'comete'), M).P, dt = 1 / 60, k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, gazTenus: true, freins: 0, actions: ['pilote'] };
    let vol = 0, joueur = 0, debraye = -1;
    while (vol < 240 && debraye < 0) {
      const tot = Math.min(dt * A, 0.8), n = Math.ceil(tot / 0.05); if (tire && vol >= 120) k.roulis = 0.7;
      for (let i = 0; i < n && debraye < 0; i++) { k.gaz = P.c.gaz; k.reel = dt / n; P.pas(tot / n, k); k.actions.length = 0; vol += tot / n; if (tire && vol >= 120) { joueur += dt / n; if (!P.pilote.etat.engage) debraye = joueur; } }
      if (joueur > 3) break;
    }
    return { P, x: P.a.x, z: P.a.z, y: P.a.y, kg: P.a.carburant, debraye };
  };
  const un = vol(1), seize = vol(16);
  check('quatre minutes à ×16 mènent au même endroit qu’à ×1', hyp(un.x - seize.x, un.z - seize.z) < 250 && Math.abs(un.y - seize.y) < 30 && Math.abs(un.kg - seize.kg) < 2 && seize.P.pilote.etat.engage && seize.P.pilote.modes.vitesse === un.P.pilote.modes.vitesse, hyp(un.x - seize.x, un.z - seize.z).toFixed(0) + ' m, ' + Math.abs(un.y - seize.y).toFixed(1) + ' m de haut, ' + Math.abs(un.kg - seize.kg).toFixed(2) + ' kg');
  const l = [1, 4, 16].map(A => vol(A, true).debraye);
  check('un vrai geste rend la main en moins d’une demi-seconde, à toutes les allures', l.every(x => x > 0.05 && x < 0.5), l.map(x => x.toFixed(2) + ' s').join(', '));
}

console.log('--- La croisière que l’on passe ---');
/* au début de la descente quand le plan en a une ; sinon, petit avion ou descente partie d’un point de la route, au point d’où l’on ne fait plus que descendre : aucun vol ne reste sans le bouton.
   Au départ des montagnes, un petit avion baisse de palier en palier dès les premiers kilomètres : sa croisière n’est pas finie pour autant */
[['cigale', 'LFPG', 'LFLL', 0], ['cigale', 'LOIR', 'LOAG', 0], ['mistral', 'LFML', 'LFMN', 0], ['pelican', 'LFML', 'LIRF', 1], ['comete', 'LFPG', 'LIRF', 1], ['zenith', 'LFPG', 'LGAV', 1], ['zenith', 'LFOP', 'ESOE', 0],
  ['cigale', 'LFLJ', 'LFLL', 0], ['cigale', 'LFLJ', 'LFPG', 0], ['cigale', 'LFLB', 'EDDM', 0], ['mistral', 'LFLJ', 'LFBO', 0]].forEach(([avion, de, vers, descente]) => {
  const v = mission({ de, vers }, avion).navigation.vol, l = v.points, d = l.find(q => q.genre === 'descente'), q = J._finCroisiere(l), i = l.indexOf(q), pente = k => (l[k].alt - l[k + 1].alt) / (l[k + 1].dist - l[k].dist);
  const arrive = l.findIndex(s => /^(arrivee|base|axe)$/.test(s.genre)), avant = i > 0 ? pente(i - 1) : 0;
  check(avion + ' ' + de + ' → ' + vers + (descente ? ' : au début de la descente' : ', sans début de descente : au point d’où l’on ne fait plus que descendre'), !!d === !!descente && !!q && (d ? q === d : i <= arrive && avant < 0.015 && l.slice(i, -1).every((s, k) => pente(i + k) >= (i + k < arrive ? 0.015 : 0))) && q.dist > 60000 && q.dist < v.longueur,
    q && q.genre + ' à ' + Math.round(q.dist / 1000) + ' km sur ' + Math.round(v.longueur / 1000) + ', ' + Math.round(q.alt) + ' m');
});

console.log('--- Les bords de la carte ---');
{
  const libre = (X, Z, cap) => { const m = auLarge('comete', bout('LFPG', '27R'), 9000); Object.assign(m.navigation.depart, { x: X, z: Z, y: 3000, cap }); return partie(m, { x: X, z: Z }).P; };
  let P = avance(libre(-250000, -300000, 0), 2); check('à 390 km de Nice, on est chez soi', !P.zone && !P.demiTour);
  P = libre(3879500, -700000, 90); avance(P, 12); check('au bord de l’Europe : prévenu, puis ramené en mode assisté', P.zone === 'dehors' && P.demiTour, P.zone + ', demi-tour ' + P.demiTour);
  /* en réaliste, personne ne le ramène : quarante kilomètres plus loin, la carte s’arrête, et l’on peut faire demi-tour. L’avion a continué tout seul, l’origine a glissé */
  const m = auLarge('comete', bout('LFPG', '27R'), 9000); Object.assign(m.navigation.depart, { x: 3879500 + 39000, z: -700000, y: 3000, cap: 90 }); const V = partie(m, { x: 3879500 + 39000, z: -700000 }, { assistance: 'realiste' }), O = V.M.origine; P = V.P;
  for (let i = 0; i < 90 && P.phase === 'vol'; i++) avance(P, 1); const kg = P.a.carburant, y = P.a.y, fini = P.phase === 'fini' && P.peutRevenir(); avance(P, 30); V.M.deplacer(8192, -4096); P.deplacer(8192, -4096); const la = fini && P.retourEn(), ok = P.revenir(), a = P.a;
  check('en réaliste, sorti de l’Europe : il peut faire demi-tour, et le vol continue', ok && P.phase === 'vol' && !P.cause && !P.peutRevenir() && hyp(a.x + O.x - la.x, a.z + O.z - la.z) < 1 && P.limites.x1 - a.x > 2900 && P.limites.x1 - a.x < 3100 && a.cap > 180 && Math.abs(a.y - y) < 10 && Math.abs(a.carburant - kg) < 2 && P.stat.reprises === 0 && avance(P, 20).phase === 'vol' && !P.zone, P.phase + ' ' + (P.cause || '') + ', ' + (P.limites.x1 - a.x).toFixed(0) + ' m après le bord, cap ' + a.cap.toFixed(0));
}

console.log('--- Le Pélican sur un fleuve ---');
{
  /* le Rhône à la sortie de Genève, d’une rive à l’autre : la carte du rivage, aux cases de 64 m, n’y voit pas d’eau ; le sol, si */
  const m = auLarge('pelican', bout('LSGG', '22'), 4000), X = -97386, Z = -277790; Object.assign(m.navigation.depart, { x: X, y: 400, z: Z, cap: 120, vitesse: 48, volets: 0.5 });
  const { P, M } = partie(m, { x: X, z: Z }, { assistance: 'assiste' }), k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.5, freins: 0, actions: [] }, eau = [], terre = []; P.a.eau = 0;
  for (let i = 0; i < 20 * 25; i++) { const mer = M.sol(P.a.x, P.a.z).type === 'mer', rive = M.distRivage(P.a.x, P.a.z); P.pas(0.05, k); if (P.a.hauteur < 110) (mer ? eau : terre).push({ rive, ecope: P.c.ecope }); }
  check('l’écope descend au-dessus d’un fleuve étroit, et remonte au-dessus de la terre', eau.filter(q => q.rive >= 0).length > 60 && eau.filter(q => !q.ecope).length < 3 && terre.length > 60 && terre.filter(q => q.ecope).length < 3, eau.length + ' images sur l’eau dont ' + eau.filter(q => q.ecope).length + ' écope baissée, ' + terre.length + ' sur la terre dont ' + terre.filter(q => q.ecope).length);
}

console.log('--- Une piste que personne ne connaît, et chez nous sans l’Europe ---');
{
  const { physique, RACINE } = require('./aide_europe.js'), ph = physique(), pistes = JSON.parse(fs.readFileSync(path.join(RACINE, 'data/cote-azur/monde.json'), 'utf8')).pistes;
  const chez = l => ({ hauteur: ph.hauteur, sol: ph.sol, vent: ph.vent, distRivage: ph.distRivage, pistes: l || pistes, zone: ph.zone });
  const s = J.sensPiste(pistes.find(q => q.id === 'nice-04r'), '04R', 300), d = 7000, h = { libre: true, id: 'libre', nom: 'Vol libre', avion: 'comete', heure: 11, meteo: BEAU, etapes: [], etoiles: [], depart: { x: s.x - s.ux * d, z: s.z - s.uz * d, y: s.y + d * Math.tan(s.plan * Math.PI / 180) + 15, cap: s.cap, vitesse: 75, gaz: 0.35, volets: 2, train: true } };
  let P = J.partie({ mission: h, reglages: { assistance: 'assiste' }, monde: chez() }); avance(P, 1);
  check('vol libre à Nice sans l’Europe : l’ILS se montre aussi quand on est aligné', !P.europe && !P.vol && P.ils.montre && P.ils.nom === '04R' && P.ils.actif, P.ils.nom + ' ' + P.ils.freq + ', ' + P.ils.distance.toFixed(0) + ' m');
  /* le pilote automatique se présente à l’une des deux pistes en traversant l’axe de l’autre : l’ILS affiché est celui où il va */
  const autres = []; let lus = 0;
  [['nice-04r', '04R', 1], ['nice-04l', '04L', -1], ['nice-04r', '22L', -1], ['nice-04l', '22R', 1]].forEach(([id, nom, cote]) => {
    const r = J.sensPiste(pistes.find(q => q.id === id), nom, 300), R = J.partie({ mission: Object.assign({}, h, { depart: { x: r.x - r.ux * 8800 + r.uz * 900 * cote, z: r.z - r.uz * 8800 - r.ux * 900 * cote, y: r.y + 580, cap: r.cap, vitesse: 90, gaz: 0.5, train: false } }), reglages: { assistance: 'assiste' }, monde: chez() });
    avance(R, 1); R.pilote.mode({ vitesse: 'auto', approche: id + '/' + nom }); R.pilote.engager(true, R.a);
    for (let i = 0; i < 70; i++) { avance(R, 1); if (R.ils.montre) { lus++; if (R.ils.nom !== nom) autres.push(nom + ' : ' + R.ils.nom + ' à ' + R.ils.distance.toFixed(0) + ' m'); } }
  });
  check('le pilote automatique traverse l’axe d’une piste pour se poser sur sa voisine : l’ILS affiché est celui où il va', lus > 60 && !autres.length, lus + ' relevés, ' + autres.length + ' faux ' + autres.slice(0, 3).join(', '));
  /* au-dessus du seuil, gaz coupés, sur un monde dont la liste des pistes est vide : la roue touche une bande sans fiche */
  const bas = Object.assign({}, h, { depart: Object.assign({}, h.depart, { x: s.x + s.ux * 200, z: s.z + s.uz * 200, y: s.y + 9, vitesse: 68, gaz: 0, volets: 4 }) });
  let touche = null, erreur = null;
  try { P = J.partie({ mission: bas, reglages: { assistance: 'assiste' }, monde: chez([]) }); for (let i = 0; i < 30 && !touche; i++) { avance(P, 1, { tangage: 0.15, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [] }); touche = P.evenements.splice(0).find(e => e.t === 'touche'); } } catch (x) { erreur = x; }
  check('toucher une piste que la liste ne connaît pas : aucune erreur, elle compte comme de l’herbe', !erreur && !!touche && !touche.piste, erreur ? erreur.stack.split('\n').slice(0, 3).join(' ') : touche ? touche.vz.toFixed(2) + ' m/s' : 'jamais touché, ' + P.phase + ' ' + (P.cause || ''));
}

console.log('--- De la Côte d’Azur à l’Europe, sans atterrir ---');
{ // le vol d’un joueur, le 24 décembre : parti de Nice, cap sur Marseille. La région finissait par un mur ; la grande carte prend le relais, au même endroit et au même instant
  const { physique, RACINE } = require('./aide_europe.js'), ph = physique(), pistes = JSON.parse(fs.readFileSync(path.join(RACINE, 'data/cote-azur/monde.json'), 'utf8')).pistes, k = () => ({ tangage: 0, roulis: 0, lacet: 0, gaz: 0.7, freins: 0, actions: [] }),
    droit = (a, y) => Object.assign(k(), { roulis: Math.max(-0.6, Math.min(0.6, -a.roulis / 25)), tangage: Math.max(-0.4, Math.min(0.4, (y - a.y) / 250 - a.vz / 12)) });      // des mains qui tiennent les ailes à plat et l’altitude
  const ici = { hauteur: ph.hauteur, sol: ph.sol, vent: ph.vent, distRivage: ph.distRivage, pistes, zone: ph.zone }, vent = { de: 110, force: 4, rafales: 1 };
  [['cigale', 'realiste', -27800, 900, 6000, 262, 50], ['comete', 'realiste', -26800, 2500, 6000, 262, 150, 'moteur'], ['comete', 'assiste', -26800, 2500, 6000, 262, 150], ['zenith', 'realiste', 9000, 6000, 18600, 180, 170, 'pilote'], ['pelican', 'assiste', 26900, 1400, 9000, 90, 80]].forEach(([avion, assistance, x, y, z, cap, vitesse, panne]) => {
    const m = { libre: true, id: 'libre', nom: 'Vol libre', avion, heure: 11, meteo: Object.assign({}, BEAU, { vent }), depart: { piste: 'nice-04r', sens: '04R' }, incassable: false };
    ph.reglerVent(vent);
    const P = J.partie({ mission: m, reglages: { assistance }, monde: ici }), a = P.a, sous = () => ({ x: P.a.x, z: P.a.z, y: P.a.y, v: P.a.vi, q: P.a.carburant, t: P.temps, m: P.systemes ? P.systemes.etat.moteurs.map(e => e.marche).join() : '' });
    GG.sim.vol.replacer(a, { x, y, z, cap, vitesse, pente: 0, gaz: 0.7, volets: 0, train: avion === 'cigale', carburant: a.carburant * 0.43, assistance }); P.enVol = 1; P.c.train = avion === 'cigale'; dits(P);
    if (panne === 'moteur') P.systemes.panne('extinction', { moteur: 2 });
    if (panne === 'pilote') { P.pilote.engager(true, a); P.pilote.mode({ cap: 185, altitude: 6200, vitesse: 172 }); }
    P.suite = true;
    const l = []; let n = 0; for (; n < 60 * 20 && !l.includes('frontiere'); n++) { P.pas(0.05, k()); l.push(...dits(P)); }
    const d = Math.max(-28672 - a.x, a.x - 28672, a.z - 20480, -20480 - a.z), av = sous(), t = P.emigrer(), g = t && JSON.parse(JSON.stringify(t));
    check(avion + ' ' + assistance + ' : au bord, la partie demande une fois, sans alarme ni demi-tour', l.filter(e => e === 'frontiere').length === 1 && d >= 0 && d < 20 && P.phase === 'vol' && !P.zone && !P.demiTour && !l.some(e => /zone|demi-tour|perdu/.test(e)) && !!g, Math.round(d) + ' m dehors en ' + (n / 20).toFixed(0) + ' s ; ' + l.join(' '));
    if (!g) return;
    /* là-bas : une partie d’Europe, ouverte avec une autre origine que la nôtre */
    const M = monde({ x: a.x * 1.9, z: a.z * 1.9 }, { rayon: 3000 }), e = Object.assign({}, m, { europe: true, plan: null, navigation: null }); M.reglerVent(vent);
    const Q = J.partie({ mission: e, reglages: { assistance }, monde: M }), ok = Q.retrouver(g), b = Q.a, O = M.origine, r = { x: b.x + O.x, z: b.z + O.z, y: b.y, v: b.vi, q: b.carburant, t: Q.temps, m: Q.systemes ? Q.systemes.etat.moteurs.map(w => w.marche).join() : '' };
    check('… et l’Europe reprend le vol au même endroit, à la même hauteur, avec le même carburant, les mêmes moteurs et le même temps', ok && Q.phase === 'vol' && hyp(r.x - av.x, r.z - av.z) < 1 && Math.abs(r.y - av.y) < 1 && Math.abs(r.v - av.v) < 6 && Math.abs(r.q - av.q) < 1 && r.t === av.t && r.m === av.m && Q.assiste === (assistance === 'assiste'),
      JSON.stringify({ x: +(r.x - av.x).toFixed(2), z: +(r.z - av.z).toFixed(2), y: +(r.y - av.y).toFixed(2), v: +(r.v - av.v).toFixed(1), q: +(r.q - av.q).toFixed(1), t: r.t - av.t, m: r.m, origine: O.x + ',' + O.z }));
    if (panne === 'pilote') { const pa = Q.pilote, mo = pa.modes; check('… et le pilote automatique est resté engagé, avec le même cap, la même altitude et la même vitesse', P.pilote.etat.engage && pa.etat.engage && mo.cap === 185 && mo.altitude === 6200 && mo.vitesse === 172 && !mo.gazManuel, JSON.stringify([pa.etat.engage, mo.cap, mo.altitude, mo.vitesse, mo.gazManuel])); }
    else check('… et le pilote automatique, qui ne l’était pas, n’est pas engagé', !Q.pilote || !Q.pilote.etat.engage);
    dits(Q); const u = []; for (n = 0; n < 60 * 20 && Q.phase === 'vol'; n++) { Q.pas(0.05, droit(b, av.y)); u.push(...dits(Q)); }
    check('… puis le vol continue vers le large : plus aucun bord', Q.phase === 'vol' && !u.some(e => /zone|demi-tour|perdu|frontiere/.test(e)) && Math.max(-28672 - b.x - O.x, b.x + O.x - 28672, b.z + O.z - 20480) > 2500, u.join(' ') + ' ' + Math.round(b.x + O.x) + ', ' + Math.round(b.z + O.z));
    /* ou bien il fait demi-tour, et la question se repose s’il revient au bord */
    const passages = P.passages.length, reprises = P.stat.reprises; P.revenir(); const w = P.a, dd = Math.max(Math.abs(w.x) - 28672, Math.abs(w.z) - 20480), fr = P.frontiere; dits(P);
    GG.sim.vol.replacer(w, { x, y, z, cap, vitesse, pente: 0, gaz: 0.7, volets: 0, train: avion === 'cigale', carburant: w.carburant, assistance }); const l2 = []; for (n = 0; n < 60 * 20 && !l2.includes('frontiere'); n++) { P.pas(0.05, k()); l2.push(...dits(P)); }
    check('… ou demi-tour : trois kilomètres à l’intérieur, le vol intact, et au bord suivant la question se repose', dd < -2900 && !fr && P.passages.length === passages && P.stat.reprises === reprises && l2.includes('frontiere'), Math.round(dd) + ' m');
  });
  { /* la vallée d’Innsbruck, réservoirs pleins : volets rentrés aussitôt, le pilote automatique prenait de la vitesse avant d’avoir passé la crête, et la frôlait à 115 m */
    const m = mission({ de: 'LOWI', vers: 'LSZH' }, 'comete'); m.navigation.depart.carburant = GG.sim.vol.AVIONS.comete.carburant.max; let bas = 1e9, t0 = 0, lisse = 0;
    vole(m, { aero: 'LOWI' }, { duree: 240, assistance: 'realiste', glisse: 'jeu', mains: decolle, vu: (P, M, t) => { if (!P.pilote.etat.engage) return; if (!t0) t0 = t; if (t - t0 > 10) bas = Math.min(bas, P.a.hauteur); if (!lisse && P.a.volets < 0.02) lisse = t - t0; } });
    check('Innsbruck, réservoirs pleins : le pilote automatique passe la crête d’abord, il accélère ensuite', bas > 250 && lisse > 0 && lisse < 150, 'au plus près du sol ' + Math.round(bas) + ' m, volets rentrés après ' + Math.round(lisse) + ' s');
  }
  /* le vent, qui n’entre dans la vitesse sol qu’au premier pas, passait pour une accélération : le pilote automatique coupait les gaz, et l’avion perdait douze kilomètres à l’heure */
  [['comete', 2500, 135], ['zenith', 6000, 125], ['pelican', 1400, 75]].forEach(([avion, y, v]) => {
    const m = { libre: true, id: 'libre', nom: 'Vol libre', avion, heure: 11, meteo: Object.assign({}, BEAU, { vent: { de: 82, force: 7, rafales: 0 } }), depart: { piste: 'nice-04r', sens: '04R' }, incassable: false }, seul = P => Object.assign(k(), { gaz: P.c.gaz, gazTenus: true });
    ph.reglerVent(m.meteo.vent); const P = J.partie({ mission: m, reglages: { assistance: 'realiste' }, monde: ici }), a = P.a;
    GG.sim.vol.replacer(a, { x: -23500, y, z: 6000, cap: 262, vitesse: 1.1 * v / Math.sqrt(GG.sim.vol.densite ? GG.sim.vol.densite(y) / 1.225 : 1), pente: 0, volets: 0, train: false, carburant: a.carburant * 0.5, assistance: 'realiste' }); P.enVol = 1; P.c.train = false; P.c.gaz = a.gaz; dits(P);
    P.pilote.engager(true, a); P.pilote.mode({ cap: 262, altitude: y, vitesse: a.vi }); P.suite = true; let n = 0; const l = []; for (; n < 60 * 20 && !l.includes('frontiere'); n++) { P.pas(0.05, seul(P)); l.push(...dits(P)); }
    const g = P.emigrer(), avant = { gaz: a.gaz, vi: a.vi }; if (!g) { check(avion + ' : au bord de la région', false, P.phase + ' ' + Math.round(a.x)); return; }
    const M = monde({ x: a.x * 1.9, z: a.z * 1.9 }, { rayon: 3000 }), Q = J.partie({ mission: Object.assign({}, m, { europe: true, plan: null, navigation: null }), reglages: { assistance: 'realiste' }, monde: M }); M.reglerVent(m.meteo.vent); Q.retrouver(JSON.parse(JSON.stringify(g)));
    let bas = 9, vite = 1e9; for (n = 0; n < 12 * 20; n++) { Q.pas(0.05, seul(Q)); bas = Math.min(bas, Q.a.gaz); vite = Math.min(vite, Q.a.vi); }
    check(avion + ', pilote automatique, vent dans le dos : en continuant vers l’Europe, ni trou de gaz ni perte de vitesse', Q.pilote.etat.engage && bas > avant.gaz - 0.1 && vite > avant.vi - 2.5, 'gaz ' + Math.round(avant.gaz * 100) + ' %, au plus bas ' + Math.round(bas * 100) + ' % ; vitesse ' + Math.round(avant.vi * 3.6) + ', au plus bas ' + Math.round(vite * 3.6) + ' km/h');
  });
  /* sans réseau, l’Europe n’est pas là : tout reste comme avant */
  const P = J.partie({ mission: { libre: true, id: 'libre', nom: 'Vol libre', avion: 'comete', heure: 11, meteo: BEAU, depart: { x: -27000, y: 2500, z: 6000, cap: 262, vitesse: 150, pente: 0, gaz: 0.7, volets: 0 } }, reglages: { assistance: 'assiste' }, monde: ici });
  avance(P, 25, k()); const l = dits(P); check('sans l’Europe à portée : l’alarme, puis le copilote fait demi-tour', l.includes('demi-tour') && l.some(e => /^zone/.test(e)) && !l.includes('frontiere') && P.emigrer() === null, l.join(' '));

  /*
   * Au bord nord, des montagnes : le copilote virait au plus court et à plat, puis montait. Treize de ces sorties finissaient dans le relief, et pas une de trop bas : à la force brute,
   * elles passent toutes. Il vole maintenant son demi-tour d’avance, des deux côtés, et prend la main avant le bord quand ce serait trop tard après.
   */
  const libre = (avion, assistance) => { ph.reglerVent(vent); return J.partie({ mission: { libre: true, id: 'libre', nom: 'Vol libre', avion, heure: 11, meteo: Object.assign({}, BEAU, { vent }), depart: { piste: 'nice-04r', sens: '04R' }, incassable: false }, reglages: { assistance }, monde: ici }); };
  const VIT = { cigale: 52, mistral: 80, pelican: 70, comete: 130, zenith: 150 }, FIXE = /cigale|mistral/;
  const sortie = ([avion, x, dh]) => {
    const Q = libre(avion, 'assiste'), b = Q.a, u = Object.assign(k(), { gaz: avion === 'zenith' ? 0.35 : avion === 'comete' ? 0.45 : 0.6 }), r = { nom: avion + ' ' + x + '/' + dh, pris: 0, rendu: 0, bas: 1e9, de: 0 };
    GG.sim.vol.replacer(b, { x, y: Math.max(0, ph.hauteur(x, -20000)) + dh, z: -20000, cap: 0, vitesse: VIT[avion], pente: 0, gaz: u.gaz, volets: 0, train: FIXE.test(avion), assistance: 'assiste' }); Q.enVol = 1; Q.c.train = FIXE.test(avion); Q.c.gaz = u.gaz;
    for (let t = 0; t < 170 && Q.phase === 'vol' && !(r.rendu && t > r.rendu + 10); t += 1 / 30) { Q.pas(1 / 30, u); Q.evenements.length = 0; if (Q.demiTour) { if (!r.pris) { r.pris = t; r.de = -20480 - b.z; } r.bas = Math.min(r.bas, b.hauteur); } else if (r.pris && !r.rendu) r.rendu = t; }
    return Object.assign(r, { vol: Q.phase === 'vol', dedans: b.z + 20480 });
  };
  const dur = [['cigale', 21000, 300], ['cigale', 27000, 300], ['mistral', 18000, 300], ['pelican', -24000, 300], ['pelican', 6000, 300], ['pelican', 27000, 300], ['comete', -24000, 300], ['comete', 6000, 300], ['comete', 21000, 300], ['zenith', -24000, 300], ['zenith', -6000, 500], ['zenith', 21000, 300], ['zenith', 21000, 500]].map(sortie);
  check('au bord nord, à 300 ou 500 m du sol : le copilote ramène l’avion, et passe à plus de 80 m du relief', dur.every(r => r.vol && r.rendu && r.bas > 80 && r.dedans > 800), dur.map(r => r.nom + ' : ' + (r.vol ? '' : 'ACCIDENT, ') + Math.round(r.bas) + ' m').join(' ; '));
  const doux = [['cigale', 0, 1500], ['mistral', -12000, 1500], ['comete', 0, 2500], ['zenith', 12000, 3000]].map(sortie);
  check('… et de haut, il laisse au joueur ses cinq secondes, ou 700 m, avant de prendre la main', doux.every(r => r.vol && r.rendu && r.de > 200 && r.de < 800), doux.map(r => r.nom + ' : ' + Math.round(r.de) + ' m dehors, rendu en ' + Math.round(r.rendu - r.pris) + ' s').join(' ; '));

  /* sorti en réaliste, manette au ralenti : rendu tel quel, l’avion descendait de 350 m en une minute, sans que l’on comprenne */
  const lent = [['cigale', 1500, 45], ['pelican', 1800, 80], ['comete', 2500, 140], ['zenith', 3500, 160]].map(([avion, y, vitesse]) => {
    const Q = libre(avion, 'realiste'), b = Q.a, u = Object.assign(k(), { gaz: 0 }); GG.sim.vol.replacer(b, { x: -28672 - 11900, y, z: 6000, cap: 262, vitesse, pente: 0, gaz: 0, volets: 0, train: avion === 'cigale', assistance: 'realiste' }); Q.enVol = 1; Q.c.train = avion === 'cigale'; Q.c.volets = Q.c.gaz = 0;
    for (let n = 0; n < 900 && Q.phase === 'vol'; n++) Q.pas(1 / 30, u); Q.evenements.length = 0; const ok = Q.revenir(), dit = Q.evenements.filter(e => e.t === 'reprise')[0] || {}, y0 = b.y; u.gaz = Q.c.gaz; for (let n = 0; n < 1800 && Q.phase === 'vol'; n++) Q.pas(1 / 30, u);
    return { avion, ok: ok && Q.phase === 'vol' && dit.retour && dit.gaz, gaz: +u.gaz.toFixed(2), descendu: Math.round(y0 - b.y) };
  });
  check('sorti au ralenti, puis « Faire demi-tour » : de quoi tenir la hauteur, et c’est dit', lent.every(q => q.ok && q.gaz > 0.15 && q.descendu < 60), JSON.stringify(lent));

  /* l’image se perd pendant que la carte de l’accident est là : « Réessayer » repart du passage que cette carte proposait */
  const iles = require(ROOT + '/js/games/avion.js').MISSIONS.find(q => q.id === 'iles'), I = () => { ph.reglerVent(iles.meteo.vent); return J.partie({ mission: iles, reglages: { assistance: 'assiste' }, monde: ici }); }, X = I(), pil = require('./outils/pilote-avion.js')(X, ici, {});
  let t = 0; for (; t < 400 && X.passages.length < 4; t += 1 / 60) { X.pas(1 / 60, pil(1 / 60)); X.evenements.length = 0; } for (let n = 0; n < 720; n++) { X.pas(1 / 60, pil(1 / 60)); X.evenements.length = 0; }
  const anneaux = X.stat.anneaux, heure = X.temps; X.a.casse = 'Essai'; X.pas(1 / 60, pil(1 / 60)); const gardee = X.emporter(), Y = I(), rep = !!gardee && Y.retrouver(gardee), e = Y.evenements.filter(q => q.t === 'reprise')[0] || {};
  check('accident, puis l’image se perd : « Réessayer » repart du dernier passage, en vol, les anneaux gardés', X.phase === 'accident' && rep && Y.phase === 'vol' && !Y.a.auSol && !Y.a.casse && Y.stat.anneaux > 0 && Y.stat.anneaux <= anneaux && heure - Y.temps >= 7 && Y.passages.length > 1 && !e.retour, X.phase + ' ; ' + (gardee ? Y.stat.anneaux + ' anneaux sur ' + anneaux + ', ' + (heure - Y.temps).toFixed(0) + ' s avant' : 'rien d’emporté'));
  X.phase = 'fini'; check('… mais une mission finie ne se reprend pas', X.emporter() === null);
  const Z = libre('comete', 'realiste'); GG.sim.vol.replacer(Z.a, { x: -28672 - 11900, y: 2500, z: 6000, cap: 262, vitesse: 150, pente: 0, gaz: 0.7, volets: 0, train: false, assistance: 'realiste' }); Z.enVol = 1; Z.c.gaz = 0.7; for (let n = 0; n < 900 && Z.phase === 'vol'; n++) Z.pas(1 / 30, k());
  const W = libre('comete', 'realiste'), z = Z.emporter(); W.evenements.length = 0; const w = !!z && W.retrouver(z) && W.evenements.filter(q => q.t === 'reprise')[0]; check('… et le demi-tour que l’on reprend ainsi n’est pas une « reprise au dernier passage »', !!w && w.retour && W.a.x > -28672 + 2900, JSON.stringify(w));
}

console.log('--- L’appli hors ligne ---');
{
  global.window = global; const charge = require(ROOT + '/js/sim/charge.js'), S = charge._SCRIPTS.avion, sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), neufs = ['europe', 'europe-sol', 'decor-aeroports', 'decor-quartiers', 'navigation', 'carte'];
  check('charge.js donne à l’avion les six scripts d’Europe, et pas à Corniche', neufs.every(n => S.includes(n) && charge._GLOBAL[n] && !charge._SCRIPTS.voiture.includes(n)), S.length + ' scripts');
  check('chacun après ceux dont il a besoin', S.indexOf('europe') < S.indexOf('monde') && S.indexOf('europe') < S.indexOf('europe-sol') && S.indexOf('decor') < S.indexOf('decor-aeroports') && S.indexOf('avion-pilote') < S.indexOf('navigation') && S[S.length - 1] === 'avion-jeu', S.join(' '));
  check('sw.js les garde tous avec l’appli', S.every(n => sw.includes("'js/sim/" + n + ".js'")));
}

console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nTout est bon. (' + ((Date.now() - T0) / 1000).toFixed(0) + ' s)');
process.exit(failures ? 1 : 0);
