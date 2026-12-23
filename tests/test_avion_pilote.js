/*
 * Tests du pilote automatique et du directeur de vol de Ciel d’Azur (js/sim/avion-pilote.js), sans écran : le vrai modèle de vol, le vrai
 * relief et les vraies pistes de data/cote-azur, avec du vent. Les scénarios sont répartis sur plusieurs processus.
 *   node tests/test_avion_pilote.js                 tout
 *   node tests/test_avion_pilote.js atterrissages   seulement les scénarios dont le nom contient ce mot
 *   node tests/test_avion_pilote.js --voir atterrissages   le tableau complet des atterrissages, avec le temps de chacun
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), { fork } = require('child_process');
const ROOT = path.join(__dirname, '..');
const O = require(ROOT + '/js/sim/outils.js'), V = require(ROOT + '/js/sim/avion-vol.js');
const FICHIER = process.env.PILOTE ? path.resolve(process.env.PILOTE) : ROOT + '/js/sim/avion-pilote.js', PA = require(FICHIER);          /* PILOTE=… : essayer une variante */
const KT = V.KT, DEG = 180 / Math.PI, MODES = ['assiste', 'realiste'];
const f = (x, d) => x === null || x === undefined || x !== x ? '—' : (+x).toFixed(d === undefined ? 1 : d);
const ecart = d => ((d % 360) + 540) % 360 - 180;                       /* angle ramené entre −180 et 180 */

/* ================================================================== avions, monde, vent */

const COPIE = (id) => JSON.parse(JSON.stringify(V.AVIONS[id], (k, v) => k === '_' ? undefined : v));

/* le gros quadriréacteur, s’il est dans le modèle de vol ; sinon une Comète alourdie à 285 tonnes, pour vérifier que les réglages suivent
   la fiche. Le modèle ne gérait que deux moteurs quand ce test a été écrit : ceux de la variante sont doubles. */
const GROS = V.AVIONS.zenith ? 'zenith' : 'lourd';
if (GROS === 'lourd') {
  const c = COPIE('comete'), r = (x, z, dirige) => ({ x, y: dirige ? -5.2 : -5.3, z, rayon: dirige ? 0.6 : 0.7, ecrase: dirige ? 0.25 : 0.35, course: dirige ? 0.6 : 0.7, amorti: 0.55, frein: dirige ? 0 : 1, dirige });
  Object.assign(c, { nom: 'Essai lourd', masse: 285000, envergure: 64, surface: 525, corde: 8.6, longueur: 70, inertie: { roulis: 3.0e7, tangage: 3.4e7, lacet: 6.0e7 }, carburant: { max: 120000, depart: 40000 } });
  c.vitesses = { vs0: 117, vs1: 158, vr: 150, vy: 250, vplane: 225, vref: 145, vfe: 215, croisiere: 290, vne: 360 };
  Object.keys(c.vitesses).forEach(k => { c.vitesses[k] *= KT; });
  Object.assign(c.moteur, { x: [-16, 16], y: -1.5, poussee0: 500000, conso: 0.0000105 });
  c.roues = [r(0, -24, 1), r(-5.5, 2.2, 0), r(5.5, 2.2, 0)];
  c.patin = { y: -1.8, z: 24 }; c.forme = { nez: [-1, -33], queue: [1.5, 36], saumon: [1.5, 8], ventre: -3.2, nacelle: [-3.9, 12, -4] };
  Object.assign(c.assiste, { inclinaison: 33, monte: 12, descend: 8, arrondi: 5.0, kGamma: 0.5, kAlpha: 1.15, kQ: 2.8, kPhi: 0.75, kP: 2.2, tauxRoulis: 11, kBeta: 0.55, kR: 1.6, vif: 0.2, vifBas: 0.18 });
  V.AVIONS.lourd = c;
}
const gros = id => id === 'comete' || id === GROS;

let monde = null;
function leMonde() {
  if (monde) return monde;
  const W = require(ROOT + '/js/sim/monde.js'), D = path.join(ROOT, 'data/cote-azur'), d = { monde: JSON.parse(fs.readFileSync(path.join(D, 'monde.json'), 'utf8')) };
  ['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'].forEach(n => { const b = fs.readFileSync(path.join(D, n + '.bin')); d[n] = O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); });
  const ph = W.physique(d);
  monde = { ph, pistes: d.monde.pistes, milieu: { sol: ph.sol, vent: ph.vent, pistes: d.monde.pistes } };
  return monde;
}
const vent = (de, kt, raf) => leMonde().ph.reglerVent({ de: ((de % 360) + 360) % 360, force: (kt || 0) * KT, rafales: (raf || 0) * KT });
const sensDe = (s, id) => { const q = leMonde().pistes.find(p => p.id === s.split('/')[0]); return Object.assign(PA.sensPiste(q, q.noms.indexOf(s.split('/')[1]), V.AVIONS[id]), { q }); };
const ordres = (a) => ({ tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: a.volets, train: a.train > 0.5, aerofreins: 0, inverseurs: false });

/* ================================================================== une approche, du pilote engagé à l’arrêt */

/* o : {id, mode, sens, d, c, y, cap, kt, de (par rapport à la piste, + = de droite), raf, carb, suite, panneA, fn, effets, opt, dt, T} */
function approche(o) {
  const P = V.AVIONS[o.id], S = sensDe(o.sens, o.id), m = leMonde().milieu, dt = o.dt || 1 / 60, d = o.d || (gros(o.id) ? 12500 : o.id === 'pelican' ? 7500 : 5500), c = o.c || 0;
  vent(S.cap * DEG + (o.de === undefined ? 90 : o.de), o.kt, o.raf);
  const p = PA.creer(o.id, Object.assign({ autoland: true }, o.opt)), dI = PA.reglages(P).dInt;
  const a = V.creer(o.id, {
    x: S.x - S.ux * d - S.uz * c, z: S.z - S.uz * d + S.ux * c, y: o.y || S.y + (0.92 * dI + S.vise) * S.tan, cap: S.cap * DEG + (o.cap || 0), vitesse: Math.min(P.vitesses.vfe * 0.98, 1.45 * P.vitesses.vref),
    assistance: o.mode, graine: o.graine || 3, train: 0, volets: 0, carburant: P.carburant.max * (o.carb === undefined ? 0.4 : o.carb)
  });
  const cm = ordres(a), r = { a, p, o, S, t: 0, ev: [], vz: null, gmin: 9, gmax: -9, xm: 0, emaxA: 0, emaxG: 0, vsMin: 9, remises: 0 };
  p.engager(true, a); p.mode({ approche: o.sens, vitesse: 'auto' });
  while (r.t < (o.T || 900)) {
    if (o.panneA && a.hauteur < o.panneA && !a.panne) V.panne(a, true, 0);
    if (o.effets) a.effets = o.effets;
    if (o.fn) o.fn(a, p, r.t, r);
    p.pas(a, m, dt, cm); V.pas(a, cm, m, dt); r.t += dt;
    const g = p.guide(a, m);
    if (!a.auSol) {
      if (a.y - S.y < 200 && a.hauteur > 30 && p.etat.vertical === 'PLAN') { r.emaxA = Math.max(r.emaxA, Math.abs(g.ecartLateral)); r.emaxG = Math.max(r.emaxG, Math.abs(g.ecartVertical)); }
      if (r.t > 2) { r.gmin = Math.min(r.gmin, a.g); r.gmax = Math.max(r.gmax, a.g); r.vsMin = Math.min(r.vsMin, a.vi / a.vs); }
    }
    const dx = a.x - S.x, dz = a.z - S.z, long = dx * S.ux + dz * S.uz, trav = -dx * S.uz + dz * S.ux;
    while (a.evenements.length) {
      const e = a.evenements.shift();
      if (e.t !== 'touche') continue;
      if (r.vz === null) { r.c = trav; r.long = long; r.crabe = ecart(a.cap - S.cap * DEG); r.piste = e.piste; }
      r.vz = Math.max(r.vz || 0, e.vz);
    }
    while (p.evenements.length) {
      const e = p.evenements.shift(); e.T = r.t; r.ev.push(e);
      if (e.t === 'remise') { r.remises++; r.raison = r.raison || e.raison; } if (e.t === 'debraye') r.fin = e.raison;
      if (e.t === 'remise-finie' && o.suite) { r.finie = r.t; p.mode({ approche: o.sens, vitesse: 'auto' }); }          /* le joueur redemande l’approche */
    }
    if (a.auSol) { r.xm = Math.max(r.xm, Math.abs(trav)); r.arret = long; }
    if (a.casse || !p.engage || r.remises && !o.suite) break;
  }
  r.pose = !a.casse && a.auSol && a.vsol < 0.5 && r.piste === S.id && r.arret < S.lg && r.xm < S.largeur / 2 && /arrêté/.test(r.fin || '');
  return r;
}
const resume = (r) => (r.o.id + ' ' + r.o.mode).padEnd(17) + r.o.sens.padEnd(13) + (r.o.kt ? f(r.o.kt, 0) + ' kt à ' + r.o.de + '°' + (r.o.raf ? ' raf ' + r.o.raf : '') : 'calme').padEnd(20) + f(r.a.masse / 1000, r.a.masse < 9000 ? 1 : 0).padStart(4) + ' t | toucher '
  + f(r.vz, 2) + ' m/s, axe ' + f(r.c).padStart(4) + ' m, à ' + f(r.long, 0).padStart(4) + ' m, crabe ' + f(r.crabe) + '° | arrêt ' + f(r.arret, 0) + '/' + f(r.S.lg, 0) + ' m, écart ' + f(r.xm) + ' m | axe et plan ±' + f(r.emaxA) + '/' + f(r.emaxG) + ' m, g ' + f(r.gmin, 2) + '–' + f(r.gmax, 2)
  + (r.raison ? ' REMISE ' + r.raison : '') + (r.a.casse ? ' ' + r.a.casse : '') + (r.fin && !/arrêté/.test(r.fin) ? ' [' + r.fin + ']' : '');

/* ================================================================== vol libre au-dessus de la mer */

function libre(id, mode, o) {
  const P = V.AVIONS[id], m = leMonde().milieu; vent(o.de || 0, o.kt, o.raf);
  const a = V.creer(id, Object.assign({ x: 3000, z: 8000, y: 700, cap: 90, vitesse: 0.85 * P.vitesses.croisiere, assistance: mode, graine: 4, train: 0, volets: 0 }, o.depart)), p = PA.creer(id, o.opt), c = ordres(a), r = { a, p, c, ev: [], fin: null, tf: null, gmax: 0 };
  if (o.main === undefined || !o.main) p.engager(true, a);
  p.mode(o.consigne || { cap: 90, altitude: 700, vitesse: 'auto' });
  for (let t = 0; t < o.T; t += 1 / 60) {
    const k = o.fn ? o.fn(t, a, p, r) || {} : {};
    c.tangage = k.t || 0; c.roulis = k.r || 0; c.lacet = k.l || 0; if (k.g !== undefined) c.gaz = k.g;
    p.joueur(c.tangage, c.roulis, c.lacet, k.g === undefined ? 0.5 : k.g, 1 / 60); p.pas(a, m, 1 / 60, c); V.pas(a, c, m, 1 / 60);
    if (t > 1) r.gmax = Math.max(r.gmax, Math.abs(a.g - 1));
    while (p.evenements.length) { const e = p.evenements.shift(); r.ev.push(e.t); if (e.t === 'debraye') { r.fin = e.raison; r.tf = t; } }
    a.evenements.length = 0;
    if (a.casse) break;
  }
  return r;
}

/* ================================================================== pilotage à la main, en suivant les barres */

/* une main ordinaire : un quart de seconde de retard, elle ne lit que ce que guide() donne à voir */
function aLaMain(id, mode, o) {
  const P = V.AVIONS[id], S = sensDe(o.sens, id), m = leMonde().milieu, d = gros(id) ? 12500 : 6500, c0 = gros(id) ? 500 : 250, dt = 1 / 60, lu = [];
  vent(S.cap * DEG + 100, o.kt, o.raf);
  const a = V.creer(id, { x: S.x - S.ux * d - S.uz * c0, z: S.z - S.uz * d + S.ux * c0, y: S.y + 0.86 * d * S.tan, cap: S.cap * DEG, vitesse: Math.min(1.45 * P.vitesses.vref, P.vitesses.vfe * 0.98), assistance: mode, graine: 4, train: 0, volets: 0, carburant: P.carburant.max * 0.4 });
  const p = PA.creer(id), c = ordres(a), r = { a, p, A: 0, G: 0, nan: false, cadres: 99, traverses: 0, rates: 0 }, B = (v) => Math.max(-1, Math.min(1, v)); c.train = true;
  let ir = 0, it = 0, iv = 0, st = 0, sr = 0, tp = a.tangage, q = 0, g, prec = null; p.mode({ approche: o.sens });
  for (let t = 0; t < 400; t += dt) {
    g = p.guide(a, m);
    if ([g.barres.x, g.barres.y, g.tangageVise, g.roulisVise, g.vitesseVisee, g.ecartLateral, g.vecteur.x, g.vecteur.y, g.couloir[0].x, g.trajet[5].z].some(v => !isFinite(v))) r.nan = true;
    if (g.couloir[0].on) {
      r.cadres = Math.min(r.cadres, g.nCouloir);
      const k = g.couloir[0];
      if (prec && Math.hypot(prec.x - k.x, prec.z - k.z) > 100 && a.hauteur < 200) { const w = prec.cap / DEG, e = Math.abs((a.x - prec.x) * Math.cos(w) + (a.z - prec.z) * Math.sin(w)) < 0.5 * prec.l && Math.abs(a.y - prec.y) < 0.5 * prec.h + 5; if (e) r.traverses++; else r.rates++; }
      prec = { x: k.x, y: k.y, z: k.z, l: k.l, h: k.h, cap: k.cap };
    }
    q += ((a.tangage - tp) / dt - q) * dt / 0.1; tp = a.tangage;
    lu.push([g.roulisVise - a.roulis, g.tangageVise - a.tangage, (a.p || 0) * DEG, q]); const b = lu.length > 14 ? lu.shift() : [0, 0, 0, 0];
    if (mode === 'realiste') {
      ir = Math.max(-0.5, Math.min(0.5, ir + b[0] * 0.004 * dt)); sr += (B(b[0] * 0.05 - b[2] * 0.05 + ir) - sr) * dt / 0.12;
      it = Math.max(-0.8, Math.min(0.8, it + b[1] * 0.03 * dt)); st += (B(b[1] * 0.085 - b[3] * 0.085 + it) - st) * dt / 0.12;
    } else {
      sr += (B(g.roulisVise / P.assiste.inclinaison) - sr) * dt / 0.2;
      it = Math.max(-0.8, Math.min(0.8, it + b[1] * 0.05 * dt)); st += (B(b[1] * 0.10 + it) - st) * dt / 0.2;
    }
    if (a.hauteur < 45) break;
    const e = g.vitesseVisee - a.vi; iv = Math.max(-0.5, Math.min(0.5, iv + e * 0.004 * dt));
    Object.assign(c, { roulis: sr, tangage: st, gaz: Math.max(0, Math.min(1, 0.45 + e * 0.06 + iv)), volets: g.voletsVises, train: g.trainVise });
    c.aerofreins = P.trainee.aerofreins && g.distance > 2500 && e < -7 && c.gaz < 0.05 ? 0.6 : e > -2 ? 0 : c.aerofreins;
    V.pas(a, c, m, dt); a.evenements.length = p.evenements.length = 0;
    if (a.hauteur < 200) { r.A = Math.max(r.A, Math.abs(g.ecartLateral)); r.G = Math.max(r.G, Math.abs(g.ecartVertical)); }
    if (a.casse || a.auSol) break;
  }
  r.g = g; return r;
}

/* ================================================================== les scénarios : nom → fonction(argument) qui rend des lignes [nom, réussi, mesure] */

const SCENARIOS = {};

SCENARIOS.atterrissages = function (o) {
  const r = approche(o), jet = gros(o.id), L = r.S.largeur / 2;
  const ok = r.pose && r.remises === 0 && r.vz < 2.6 && Math.abs(r.c) < (jet ? 6.5 : 5) && r.xm < L - 5 && r.gmin > 0.5 && r.gmax < 1.6 && r.emaxA < 20 && r.emaxG < 22;
  return [[resume(r), ok, null, { vz: r.vz, axe: Math.abs(r.c), roulage: r.xm, gmin: r.gmin, gmax: r.gmax }]];
};

SCENARIOS.panne = function (o) {
  const r = approche(o);
  return [['moteur coupé à ' + o.panneA + ' m : ' + resume(r), r.pose && r.vz < 2.6 && Math.abs(r.c) < 8, null]];
};

/* cap, altitude, palier, vitesse : dépassements et confort */
SCENARIOS.modes = function ({ id, mode }) {
  const P = V.AVIONS[id], v0 = P.vitesses.croisiere * 0.85, q = { cap: 0, capR: 0, haut: -99, bas: -99, palier: 0, v0: 9e9, v1: 0, fin: 0, finC: 0 };
  const r = libre(id, mode, {
    T: 330, depart: { x: 0, z: 20000, y: 600, cap: 0, vitesse: v0 * 1.03, assistance: mode }, consigne: { vitesse: v0, cap: 0, altitude: 600 }, fn: (t, a, p, s) => {
      s.k = s.k || 0;
      if (s.k === 0 && t > 10) { s.k = 1; p.mode({ cap: 90 }); } if (s.k === 1 && t > 80) { s.k = 2; p.mode({ cap: 80 }); } if (s.k === 2 && t > 110) { s.k = 3; p.mode({ altitude: 900 }); } if (s.k === 3 && t > 220) { s.k = 4; p.mode({ altitude: 700 }); }
      if (s.k === 1) q.cap = Math.max(q.cap, ecart(a.cap - 90)); if (s.k === 2) q.capR = Math.max(q.capR, ecart(80 - a.cap)); if (s.k < 3 && t > 8) q.palier = Math.max(q.palier, Math.abs(a.y - 600));
      if (s.k === 3) q.haut = Math.max(q.haut, a.y - 900); if (s.k === 4) q.bas = Math.max(q.bas, 700 - a.y);
      if (t > 8) { q.v0 = Math.min(q.v0, a.vi - v0); q.v1 = Math.max(q.v1, a.vi - v0); } if (t > 300) { q.fin = Math.max(q.fin, Math.abs(a.y - 700)); q.finC = Math.max(q.finC, Math.abs(ecart(a.cap - 80))); }
    }
  }), n = (id + ' ' + mode).padEnd(17);
  return [
    [n + 'cap : dépassement ' + f(q.cap, 2) + '° puis ' + f(q.capR, 2) + '°, tenue ±' + f(q.finC, 2) + '°', !r.fin && q.cap < 2 && q.capR < 2 && q.finC < 0.7],
    [n + 'altitude : dépassement ' + f(q.haut) + ' m en montant, ' + f(q.bas) + ' m en descendant, palier ±' + f(q.palier) + ' m en virage, ±' + f(q.fin) + ' m ensuite', q.haut < 3 && q.haut > -4 && q.bas < 3 && q.bas > -4 && q.palier < 6 && q.fin < 2],
    [n + 'vitesse ' + f(q.v0 / KT) + '/+' + f(q.v1 / KT) + ' kt, confort 1 ± ' + f(r.gmax, 2) + ' g', q.v0 > -5 * KT && q.v1 < 8 * KT && r.gmax < 0.32]
  ];
};

/*
 * Le taux de montée choisi par le joueur. Le premier cas est celui d’une vraie partie : 9 581 pieds, 306 nœuds, 1 900 pieds par minute
 * demandés et une vitesse choisie hors de portée ; l’avion ne montait qu’à 450.
 */
SCENARIOS.taux = function ({ id, mode }) {
  const FM = 196.85, FT = 0.3048, P = V.AVIONS[id], n = (id + ' ' + mode).padEnd(17), L = [];
  const sig = y => V.densite(y) / V.densite(0), vole = (pieds, kt, consigne, T, fn, plus) => libre(id, mode, Object.assign({ T, depart: { x: 0, z: 20000, y: pieds * FT, cap: 295, vitesse: kt * KT / Math.sqrt(sig(pieds * FT)), assistance: mode }, consigne, fn }, plus));
  const grand = P.moteur.genre === 'jet', q0 = () => ({ z0: 9e9, z1: -9e9, v0: 9e9, v1: 0, m: 9, x: 0 });
  if (grand) {
    let q = q0(), r = vole(9581, 306, { cap: 295, vitesse: 369 * KT, vz: 1900 / FM }, 90, (t, a) => { if (t > 20) { q.z0 = Math.min(q.z0, a.vz * FM); q.z1 = Math.max(q.z1, a.vz * FM); } q.v0 = Math.min(q.v0, a.vi / KT); });
    L.push([n + '9 581 pieds, 306 kt, 1 900 ft/min demandés : monte à ' + f(q.z0, 0) + '–' + f(q.z1, 0) + ' ft/min, jamais sous ' + f(q.v0, 0) + ' kt, ' + f(r.a.vi / KT, 0) + ' kt au bout de 90 s', !r.fin && q.z0 > 1800 && q.z1 < 2000 && q.v0 > 304 && r.a.vi / KT > 318]);
    q = q0(); r = vole(9581, 306, { cap: 295, vitesse: 306 * KT, vz: 3000 / FM, altitude: 17000 * FT }, 260, (t, a, p, s) => {
      if (t > 25 && a.y < 16000 * FT) { q.z0 = Math.min(q.z0, a.vz * FM); q.z1 = Math.max(q.z1, a.vz * FM); } q.v0 = Math.min(q.v0, a.vi / KT); q.x = Math.max(q.x, a.y / FT - 17000); s.ta = s.ta || (p.modes.vz === null ? t : 0);
    });
    L.push([n + '3 000 ft/min demandés : tenus (' + f(q.z0, 0) + '–' + f(q.z1, 0) + ') sans perdre plus de ' + f(306 - q.v0, 0) + ' kt ; altitude choisie atteinte en ' + f(r.ta, 0) + ' s, dépassée de ' + f(q.x, 0) + ' pieds, puis tenue', !r.fin && q.z0 > 2850 && q.z1 < 3120 && q.v0 > 298 && r.ta > 100 && q.x < 30 && r.p.etat.vertical === 'ALT' && Math.abs(r.a.y / FT - 17000) < 20 && r.ev.includes('capture')]);
    q = q0(); r = vole(30000, 270, { cap: 295, vitesse: 270 * KT, vz: 3000 / FM }, 150, (t, a, p) => { q.m = Math.min(q.m, a.vi / a.vs); if (t > 100) { q.z0 = Math.min(q.z0, a.vz * FM); q.v0 = Math.min(q.v0, a.vi / KT); q.x = p.etat.limite === 'puissance' && /Moteurs à fond/.test(p.etat.message) ? q.x : 1; } });
    L.push([n + '3 000 ft/min demandés à 30 000 pieds, plus que les moteurs ne donnent : gaz à fond, ' + f(q.z0, 0) + ' ft/min et ' + f(q.v0, 0) + ' kt gardés, dit au joueur, jamais sous ' + f(q.m, 2) + ' × décrochage', !r.fin && q.m > 1.3 && q.z0 > 500 && !q.x && r.a.gaz > 0.98]);
    /* les gestes d’un joueur, un par un, juste après le décollage : trop lent pour la vitesse choisie, un cran de volets encore sorti. La montée fléchit
       pendant que l’avion accélère, sans s’effondrer ; « Moteurs à fond » ne se lit que quand ils y sont ; l’altitude choisie reste visée d’un réglage à l’autre */
    q = q0(); const lent = id === 'zenith' ? [175, 280] : [165, 250]; r = vole(1500, lent[0], {}, 62, (t, a, p, s) => {
      s.k = s.k || 0; if (!s.k && t >= 3) { s.k = 1; p.mode({ vitesse: lent[1] * KT }); } if (s.k === 1 && t >= 5) { s.k = 2; p.mode({ altitude: 10000 * FT }); }
      if (s.k === 2 && t >= 7) { s.k = 3; p.mode({ altitude: 10000 * FT, vz: 1900 / FM }); } if (s.k === 3 && t >= 7.6) { s.k = 4; p.mode({ altitude: 10000 * FT, vz: 2000 / FM }); }
      if (t > 9) { q.z0 = Math.min(q.z0, a.vz * FM); if (!p.etat.arme.includes('ALT')) q.x += 1 / 60; if (p.etat.limite === 'puissance' && a.gaz < 0.9) q.z1 = Math.max(q.z1, 0) + 1 / 60; } q.m = Math.min(q.m, a.vi / a.vs);
    }, { depart: { x: 0, z: 20000, y: 1500 * FT, cap: 295, vitesse: lent[0] * KT / Math.sqrt(sig(1500 * FT)), assistance: mode, volets: 0.33, pente: 5, gaz: 1 } }); q.z1 = Math.max(0, q.z1);
    L.push([n + 'après le décollage, ' + lent[0] + ' kt pour ' + lent[1] + ' choisis, 2 000 ft/min : au pire ' + f(q.z0, 0) + ' ft/min, ' + f(r.a.vz * FM, 0) + ' et ' + f(r.a.vi / KT, 0) + ' kt au bout d’une minute, jamais sous ' + f(q.m, 2) + ' × décrochage ; altitude visée tout du long, « à fond » jamais dit à tort', !r.fin && q.z0 > 800 && r.a.vz * FM > 1500 && q.m > 1.15 && q.x < 0.1 && q.z1 < 0.5, [q.z0, q.x, q.z1]]);
    /* la montée passe avant la vitesse : quand elle la fait vraiment baisser, le joueur le lit, et VITESSE n’est plus annoncée « tenue » */
    q = q0(); r = vole(16000, 306, { cap: 295, vitesse: 306 * KT, vz: r.p.limites.vz[1] }, 150, (t, a, p, s) => { if (p.etat.limite === 'vitesse' && !s.v) { s.v = a.vi / KT; s.msg = p.etat.message; } if (!s.v && a.vi / KT < 280) q.x = 1; });
    L.push([n + 'le plus fort taux du bouton, tenu longtemps : la vitesse cède, dit au joueur dès ' + f(r.v, 0) + ' kt pour 306 choisis', !r.fin && r.v > 280 && !q.x && /la montée passe avant la vitesse/.test(r.msg || ''), r.msg]);
    q = q0(); r = vole(33000, 260, { cap: 295, vitesse: 325 * KT, altitude: 33000 * FT }, 160, (t, a, p) => { q.v1 = Math.max(q.v1, a.vi / a.vmax); q.x = Math.max(q.x, Math.abs(a.y / FT - 33000)); });
    L.push([n + '325 kt demandés à 33 000 pieds : retenu à Mach ' + f(r.a.mach, 2) + ' pour ' + f(P.vitesses.mmo, 2) + ' permis, au plus ' + f(q.v1 * 100, 0) + ' % de la limite, dit au joueur', !r.fin && q.v1 < 0.96 && r.a.mach > 0.9 * P.vitesses.mmo && r.p.etat.limite === 'mach' && /Mach 0,/.test(r.p.etat.message) && q.x < 60]);
    q = q0(); r = vole(24000, 290, { cap: 295, vitesse: 290 * KT, vz: r.p.limites.vz[0], altitude: 9000 * FT }, 260, (t, a) => { q.v1 = Math.max(q.v1, a.vi / a.vmax); q.x = Math.max(q.x, 9000 - a.y / FT); q.z0 = Math.min(q.z0, a.vz * FM); });
    L.push([n + 'descente la plus forte du bouton (' + f(r.p.limites.vz[0] * FM, 0) + ' ft/min) : ' + f(q.z0, 0) + ' ft/min, au plus ' + f(q.v1 * 100, 0) + ' % de la vitesse limite, palier à ' + f(r.a.y / FT, 0) + ' pieds, dépassé de ' + f(q.x, 0), !r.fin && q.v1 < 0.985 && q.x < 60 && Math.abs(r.a.y / FT - 9000) < 20 && q.z0 < -3000]);
    /* VITESSE réglée basse : la montée demandée ouvre les gaz tout de suite, au lieu d’attendre que la vitesse remonte ; et « à fond » n’est dit que s’ils y sont */
    const kb = id === 'comete' ? 200 : 210; q = q0(); q.g = 0;
    r = vole(20000, kb, { cap: 295, vitesse: kb * KT, altitude: 20000 * FT }, 75, (t, a, p, s, c) => { if (t > 15 && !s.k) { s.k = 1; p.mode({ altitude: 41000 * FT, vz: 3000 / FM }); } if (p.etat.limite === 'puissance' && a.gaz < 0.8) q.x += 1 / 60; if (t > 45) { q.z0 = Math.min(q.z0, a.vz * FM); q.g = Math.max(q.g, a.gaz); } q.m = Math.min(q.m, a.vi / a.vs); });
    L.push([n + kb + ' kt choisis à 20 000 pieds, 3 000 ft/min demandés : ' + f(q.z0, 0) + ' ft/min au bout de 30 s, gaz à ' + f(q.g * 100, 0) + ' %, « moteurs à fond » à tort ' + f(q.x) + ' s', !r.fin && q.z0 > 1800 && q.g > 0.96 && q.x < 1 && q.m > 1.15]);
    /* une descente, puis une montée : l’automanette ne garde pas le retard pris en descendant */
    q = q0(); r = vole(8000, kb, { cap: 295, vitesse: kb * KT, altitude: 8000 * FT }, 100, (t, a, p, s) => { if (t > 20 && !s.k) { s.k = 1; p.mode({ altitude: 3000 * FT, vz: -1500 / FM }); } if (t > 45 && s.k === 1) { s.k = 2; p.mode({ altitude: 41000 * FT, vz: 3000 / FM }); } if (t > 85) q.z0 = Math.min(q.z0, a.vz * FM); q.m = Math.min(q.m, a.vi / a.vs); });
    L.push([n + 'descente à 1 500 ft/min, puis 3 000 en montée : ' + f(q.z0, 0) + ' ft/min au pire à partir de 40 s, ' + f(r.a.vi / KT, 0) + ' kt pour ' + kb + ' choisis', !r.fin && q.z0 > 2850 && q.m > 1.2, q.z0]);
    /* taux au ras de ce que les moteurs tiennent : la manette monte d’un trait, elle ne bat pas */
    let pire = 0, ou = ''; [[5000, 210, 3250], [5000, 210, 3500], [5000, 210, 4000], [15000, 230, 3000]].forEach(([y, v, vz]) => {
      let bas = 9, haut = -9, sens = 0, amp = 0, n = 0; vole(y, v, { cap: 295, vitesse: v * KT, altitude: (y + 25000) * FT, vz: vz / FM }, 95, (t, a) => {
        if (t < 15) return; const g = a.gaz;
        if (sens >= 0) { haut = Math.max(haut, g); if (haut - g > 0.003) { if (sens > 0) { n++; amp = Math.max(amp, haut - bas); } sens = -1; bas = g; } }
        if (sens <= 0) { bas = Math.min(bas, g); if (g - bas > 0.003) { if (sens < 0) { n++; amp = Math.max(amp, haut - bas); } sens = 1; haut = g; } }
      });
      if (n > 2 && amp > pire) { pire = amp; ou = y + ' pieds, ' + v + ' kt, ' + vz + ' : ' + n + ' allers-retours'; }
    });
    L.push([n + 'taux au ras de la puissance : la manette ne bat pas (au pire ' + f(pire * 100) + ' %)', pire < 0.03, ou]);
  } else {
    if (id === 'mistral') { let r = vole(3000, 120, { cap: 295, vitesse: 70 * KT }, 55, (t, a, p, s) => { if (t > 22 && !s.k) { s.k = 1; p.mode({ altitude: 9000 * FT, vz: 3500 / FM }); } s.nez = Math.max(s.nez || 0, a.assiette || 0); }); L.push([n + 'au plus lent, puis montée au maximum : le pilote ne rend pas la main', !r.fin && r.p.etat.engage, r.p.debraye || '']); }
    const y0 = 2000, kt = 0.85 * P.vitesses.croisiere / KT, max = id === 'mistral' ? 2000 : 500; let q = q0(), r = vole(y0, kt, { cap: 295, vitesse: kt * KT, vz: max / FM }, 80, (t, a) => { if (t > 25) { q.z0 = Math.min(q.z0, a.vz * FM); q.z1 = Math.max(q.z1, a.vz * FM); } q.m = Math.min(q.m, a.vi / a.vs); });
    L.push([n + max + ' ft/min demandés : ' + f(q.z0, 0) + '–' + f(q.z1, 0) + ' ft/min, jamais sous ' + f(q.m, 2) + ' × décrochage', !r.fin && q.z0 > max * 0.88 && q.z1 < max * 1.12 && q.m > 1.3]);
    q = q0(); r = vole(y0, kt, { cap: 295, vitesse: kt * KT, vz: r.p.limites.vz[1] }, 120, (t, a) => { q.m = Math.min(q.m, a.vi / a.vs); if (t > 90) q.z0 = Math.min(q.z0, a.vz * FM); });
    L.push([n + 'le plus fort taux du bouton (' + f(r.p.limites.vz[1] * FM, 0) + ' ft/min) : ' + f(q.z0, 0) + ' ft/min, jamais sous ' + f(q.m, 2) + ' × décrochage', !r.fin && q.m > 1.2 && q.z0 > 0.45 * Math.min(max, r.p.limites.vz[1] * FM)]);
  }
  /* en palier tenu, un taux de montée quitte l’altitude au lieu d’y rester collé ; taux nul : palier là où l’on est */
  let y1 = 0, y2 = 0; const pas = Math.min(1500, V.AVIONS[id].moteur.genre === 'jet' ? 1500 : 400), r = vole(5000, 0.85 * P.vitesses.croisiere / KT / 1.0, { cap: 295, vitesse: 0.85 * P.vitesses.croisiere, altitude: 5000 * FT }, 130, (t, a, p, s) => {
    if (!s.k && t > 20) { s.k = 1; p.mode({ altitude: 5000 * FT + 20, vz: pas / FM }); } if (s.k === 1 && t > 80) { s.k = 2; y1 = a.y / FT; p.mode({ vz: 0 }); } if (t < 100) y2 = a.y; else s.d = Math.max(s.d || 0, Math.abs(a.y - y2));
  });
  L.push([n + 'palier, puis ' + pas + ' ft/min : ' + f(y1 - 5000, 0) + ' pieds gagnés en une minute ; taux ramené à zéro : palier à ±' + f(r.d) + ' m', !r.fin && y1 - 5000 > 0.7 * pas && r.d < 6]);
  return L;
};

/* remise de gaz, puis retour automatique jusqu’à l’arrêt */
SCENARIOS.remise = function (o) {
  let fait = 0, bas = 1e9, touche = false, vm = 9;
  const r = approche(Object.assign({
    kt: 12, de: 60, raf: 4, T: 1500, suite: 1, panneA: o.panne ? 200 : 0, fn: (a, p, t, s) => {
      if (!fait && a.hauteur < o.h) { fait = t; p.remise(); }
      if (!fait || s.finie) return;
      bas = Math.min(bas, a.hauteur); vm = Math.min(vm, a.vi / a.vs); if (a.auSol) touche = true;
    }
  }, o));
  return [['remise de gaz à ' + o.h + ' m' + (o.panne ? ' avec un moteur' : '') + ', ' + o.id + ' ' + o.mode + ' ' + o.sens + ' : au plus bas ' + f(bas) + ' m, vitesse ≥ ' + f(vm, 2) + ' × décrochage, fin après ' + f(r.finie - fait, 0) + ' s, puis posé à ' + f(r.vz, 2) + ' m/s, axe ' + f(r.c) + ' m' + (r.pose ? '' : ' RATÉ ' + (r.a.casse || r.fin)), !touche && r.finie > 0 && vm > 1.1 && r.pose, null]];
};

/* approche volontairement gâchée : le pilote doit renoncer tout seul, puis revenir se poser */
SCENARIOS.instable = function (o) {
  let secoue = 0;
  const r = approche(Object.assign({ suite: 1, T: 1500, fn: (a, p, t) => { if (o.pousse && !secoue && a.hauteur < 110) { secoue = 1; a.x += o.pousse * -Math.sin(a.cap / DEG + Math.PI / 2); a.z += o.pousse * Math.cos(a.cap / DEG + Math.PI / 2); } } }, o));
  return [['approche gâchée (' + o.nom + '), ' + o.id + ' ' + o.mode + ' : remise de gaz « ' + (r.raison || '—') + ' », puis ' + (r.pose ? 'posé à ' + f(r.vz, 2) + ' m/s' : 'RATÉ ' + (r.a.casse || r.fin)), r.remises > 0 && r.remises < 3 && !!r.raison && r.pose]];
};

/* consigne trop basse vers la montagne, puis approche demandée au milieu des collines : c’est le pilote qui garde la hauteur */
SCENARIOS.relief = function ({ id, mode }) {
  const P = V.AVIONS[id]; let bas = 1e9, r;
  r = libre(id, mode, { T: 150, depart: { x: -5000, z: -3000, y: 480, cap: 340, vitesse: 0.75 * P.vitesses.croisiere, assistance: mode }, consigne: { cap: 340, altitude: 480, vitesse: 'auto' }, fn: (t, a) => { bas = Math.min(bas, a.hauteur); } });
  const L = [[(id + ' ' + mode).padEnd(17) + 'altitude 480 m vers la montagne : monté à ' + f(r.a.y, 0) + ' m, jamais à moins de ' + f(bas, 0) + ' m du sol' + (r.a.casse ? ' ' + r.a.casse : ''), !r.a.casse && bas > 80 && r.a.y > 700 && r.ev.includes('relief')]];
  const S = sensDe('nice-04r/22L', id), x = -16000 - S.x, z = -8000 - S.z; bas = 1e9;
  r = approche({ id, mode, sens: 'nice-04r/22L', d: -(x * S.ux + z * S.uz), c: -x * S.uz + z * S.ux, y: 1136, cap: 168 - S.cap * DEG, T: 1500, fn: (a, p) => { if (p.etat.lateral === 'RALLIEMENT') bas = Math.min(bas, a.hauteur); } });
  L.push([(id + ' ' + mode).padEnd(17) + 'approche demandée au-dessus des collines : jamais à moins de ' + f(bas, 0) + ' m avant l’axe, ' + (r.pose ? 'posé à ' + f(r.vz, 2) + ' m/s' : 'RATÉ ' + (r.a.casse || r.fin)), r.pose && bas > 70]);
  return L;
};

/* itinéraire complet, de l’ouverture au parking */
SCENARIOS.route = function ({ id, mode, demo, kt }) {
  const M = leMonde(), D = Object.assign({}, PA.DEMOS.find(q => q.id === demo) || demo, { avion: id }), pl = PA.plan(D), P = V.AVIONS[id], n = (id + ' ' + mode + ' « ' + pl.nom + ' »').padEnd(46);
  vent(90, kt, kt ? 5 : 0);
  const a = V.creer(id, { x: pl.depart.x, z: pl.depart.z, y: pl.depart.alt, cap: pl.depart.cap, vitesse: Math.min(pl.depart.vitesse, P.vitesses.vfe * 0.97), assistance: mode, graine: 5, train: 0, volets: P.crans.length > 1 ? P.crans[1] : 0, carburant: P.carburant.max * 0.5 });
  const p = PA.creer(id, { autoland: true }), c = ordres(a); let t = 0, sol = 1e9, X = 0, Z = 0, g0 = 9, g1 = 0, terre = 0, pts = [], fin = null, vz = 0, loin = 0, remises = 0;
  p.engager(true, a); p.mode({ route: pl, vitesse: 'auto' });
  while (t < 1800 && p.engage && !a.casse) {
    p.pas(a, M.milieu, 1 / 60, c); V.pas(a, c, M.milieu, 1 / 60); t += 1 / 60;
    X = Math.max(X, Math.abs(a.x)); Z = Math.max(Z, Math.abs(a.z));
    if (!a.auSol && t > 3) { g0 = Math.min(g0, a.g); g1 = Math.max(g1, a.g); }
    if (p.etat.lateral === 'ROUTE') { sol = Math.min(sol, a.hauteur); if (t > 60 && M.ph.sol(a.x, a.z).type !== 'mer') terre += 1 / 60; }
    while (a.evenements.length) { const e = a.evenements.shift(); if (e.t === 'touche') vz = Math.max(vz, e.vz); }
    while (p.evenements.length) { const e = p.evenements.shift(); if (e.t === 'point') { pts.push(e.nom); loin = Math.max(loin, Math.hypot(a.x - pl.points[e.i].x, a.z - pl.points[e.i].z)); } if (e.t === 'remise') remises++; if (e.t === 'debraye') fin = e.raison; }
  }
  const ok = !a.casse && a.auSol && /arrêté/.test(fin || '') && !remises && pts.length >= pl.points.length - 1 && sol > 140 && (terre < 5 || !/^(monaco|sud)$/.test(demo)) && X < 28600 && Z < 20400 && g0 > 0.6 && g1 < 1.55 && vz < 2.6;
  return [[n + (kt ? 'vent ' + kt + ' kt' : 'calme').padEnd(12) + f(pl.longueur / 1000, 0) + ' km en ' + f(t / 60, 0) + ' min, ' + pts.length + ' points, hauteur ≥ ' + f(sol, 0) + ' m, ' + f(terre, 0) + ' s au-dessus des terres, g ' + f(g0, 2) + '–' + f(g1, 2) + ', posé à ' + f(vz, 2) + ' m/s' + (ok ? '' : ' ' + (a.casse || fin) + ' x ' + f(X / 1000) + ' z ' + f(Z / 1000)), ok]];
};

/* le joueur reprend la main, ou pas */
SCENARIOS.reprise = function ({ id, mode }) {
  const n = (id + ' ' + mode).padEnd(17), L = [], P = V.AVIONS[id], dit = (t, ok) => L.push([n + t, ok]); let r;
  r = libre(id, mode, { T: 30, fn: t => ({ t: 0.12 * Math.sin(t * 0.7), r: 0.15 * Math.sin(t * 0.5) + 0.05 * Math.sin(t * 9) }) }); dit('le téléphone qui flotte ne débraye pas', !r.fin);
  r = libre(id, mode, { T: 40, fn: t => ({ t: -0.7 * Math.min(1, t / 25), r: 0.4 * Math.min(1, t / 20) }) }); dit('le téléphone reposé lentement ne débraye pas', !r.fin && Math.abs(r.a.y - 700) < 6);
  r = libre(id, mode, { T: 15, fn: t => ({ r: t > 10 && t < 10.2 ? 0.6 : 0 }) }); dit('une secousse de 0,2 s ne débraye pas', !r.fin);
  let gx = 0; r = libre(id, mode, { T: 13, fn: (t, a) => { if (t > 10.5) gx = Math.max(gx, Math.abs(a.g - 1)); return { r: t > 10 ? 0.7 * Math.min(1, (t - 10) / 0.35) : 0 }; } });
  dit('geste franc en roulis : rendu en ' + f(r.tf - 10, 2) + ' s (« ' + r.fin + ' »), sans à-coup (' + f(gx, 2) + ' g)', /^Vous/.test(r.fin || '') && r.tf - 10 < 1 && gx < 0.6 && r.p.debraye === r.fin && !r.p.etat.engage);
  r = libre(id, mode, { T: 13, fn: t => ({ t: t > 10 ? 0.7 * Math.min(1, (t - 10) / 0.35) : 0 }) }); dit('geste franc en tangage : rendu en ' + f(r.tf - 10, 2) + ' s', /^Vous/.test(r.fin || '') && r.tf - 10 < 1);
  r = libre(id, mode, { T: 20, fn: t => ({ g: t > 10 ? 0.9 : 0.5 }) }); dit('la manette des gaz ne coupe que l’automanette', !r.fin && r.ev.includes('automanette') && Math.abs(r.a.gaz - 0.9) < 0.05);
  r = libre(id, mode, { T: 80, fn: (t, a, p) => { if (t < 0.02) p.mode({ vitesse: 20 }); } }); dit('20 m/s demandés : il garde ' + f(r.a.vi) + ' m/s (décrochage ' + f(r.a.vs) + ')', !r.fin && r.a.vi > 1.15 * r.a.vs && Math.abs(r.a.y - 700) < 12);
  r = libre(id, mode, { T: 100, fn: (t, a, p) => { if (t < 0.02) p.mode({ vitesse: 400 }); } }); dit('400 m/s demandés : il s’arrête à ' + f(r.a.vi) + ' m/s (limite ' + f(P.vitesses.vne) + ')', !r.fin && r.a.vi < P.vitesses.vne && Math.abs(r.a.y - 700) < 12);
  r = libre(id, mode, { T: 80, fn: (t, a, p) => { if (t < 0.02) p.mode({ altitude: 6000, vz: 40 }); } }); dit('montée impossible (40 m/s) : ' + f(r.a.vi / r.a.vs, 2) + ' × décrochage', !r.fin && r.a.vi > 1.15 * r.a.vs);
  r = libre(id, mode, { T: 60, fn: (t, a) => { if (t > 5 && !a.panne) V.panne(a, true, 0); } });
  if (P.moteur.x.length > 1) dit('un moteur coupé en croisière : altitude à ' + f(r.a.y - 700) + ' m près, cap à ' + f(ecart(r.a.cap - 90)) + '°', !r.fin && Math.abs(r.a.y - 700) < 15 && Math.abs(ecart(r.a.route - 90)) < 3);
  else dit('le seul moteur coupé : « ' + r.fin + ' »', /aucun moteur/.test(r.fin || '') && !!r.p.debraye);
  return L;
};

/* des effets complets, comme ceux que tient avion-systemes.js : tout va bien, sauf la moitié de l’efficacité des gouvernes */
function affaibli(P) {
  const n = P.moteur.x.length;
  return {
    moteurs: Array.from({ length: n }, () => ({ marche: true, gaz: 1, poussee: 1, trainee: 0 })), volets: { max: 1, fige: false, asymetrie: 0, vitesse: 1 },
    train: { jambes: [1, 1, 1], bloque: false, secours: false, roule: [0, 0, 0], freins: [1, 1, 1] }, freins: 1, freinAuto: 0, gouvernes: { tangage: 0.5, roulis: 0.5, lacet: 0.5, lenteur: 0 },
    aerofreins: 1, inverseurs: Array.from({ length: n }, () => true), portance: 1, trainee: 0, masse: 0, carburant: P.carburant.max * 0.4, balourd: 0
  };
}

/* refus motivés, gouvernes amoindries, images par seconde, pilote sans atterrissage automatique */
SCENARIOS.divers = function (quoi) {
  const L = [];
  if (quoi === 'refus') {
    const p = PA.creer('comete'), a = V.creer('comete', { x: 0, z: 0, y: 3, cap: 0 }); a.auSol = true; L.push(['refus au sol : « ' + (p.engager(true, a), p.refus) + ' »', !!p.refus && !p.engage]);
    const b = V.creer('comete', { x: 0, z: 0, y: 900, cap: 0, vitesse: 140 }); b.roulis = 60; L.push(['refus à 60° d’inclinaison : « ' + (p.engager(true, b), p.refus) + ' »', !!p.refus && !p.engage]);
    b.roulis = 0; b.vi = 60; b.vs = 77; L.push(['refus trop lent : « ' + (p.engager(true, b), p.refus) + ' »', !!p.refus && !p.engage]);
    b.vi = 140; L.push(['accepté ensuite, refus effacé', p.engager(true, b) && !p.refus && p.etat.engage]);
    p.mode({ approche: 'nulle-part' }); p.mode({ route: {} }); let ok = true; const c = ordres(b); try { for (let i = 0; i < 120; i++) { p.pas(b, leMonde().milieu, 1 / 60, c); V.pas(b, c, leMonde().milieu, 1 / 60); } } catch (e) { ok = false; } L.push(['piste ou route inconnue : il continue de voler', ok && isFinite(b.x) && p.engage]);
    const r = approche({ id: 'cigale', mode: 'assiste', sens: 'cannes-17/35', opt: { autoland: false } }); L.push(['petit avion : rendu à ' + f(r.a.hauteur, 0) + ' m, « ' + r.fin + ' »', /décision/.test(r.fin || '') && r.a.hauteur > 40 && !r.a.casse]);
    const s = libre('comete', 'realiste', { T: 12, main: 1, fn: (t, a, p) => { if (t < 0.02) { p.mode({ approche: 'nice-04r/04R' }); p.remise(); } p.guide(a, leMonde().milieu); return { t: 0.05 }; } }); L.push(['remise de gaz sans approche : refusée, « ' + (PA.creer('comete').remise() === false && (p.remise(), p.refus)) + ' »', !!p.refus]);
    L.push(['débrayé, il ne touche pas au manche', s.c.tangage === 0.05 && s.c.roulis === 0 && !s.p.engage]);
  }
  if (quoi === 'gouvernes') ['comete', GROS, 'pelican'].forEach(id => MODES.forEach(mode => {
    /* la moitié de l’efficacité des gouvernes en moins : le modèle de vol et le pilote la lisent tous deux dans a.effets */
    const r = approche({ id, mode, sens: gros(id) ? 'nice-04r/04R' : 'cannes-17/35', d: gros(id) ? 12500 : 7500, kt: 12, de: 90, raf: 5, effets: affaibli(V.AVIONS[id]) });
    L.push(['gouvernes à moitié, ' + resume(r), r.pose && r.vz < 2.6]);
  }));
  if (quoi === 'courte') MODES.forEach(mode => {
    /* 14 nœuds de vent arrière sur 616 m d’herbe : il s’arrêterait après le bout, il faut le voir avant de toucher */
    const r = approche({ id: 'mistral', mode, sens: 'cipieres-07/07', kt: 14, de: 180, carb: 1 }), q = approche({ id: 'mistral', mode, sens: 'cipieres-07/07', kt: 14, de: 0, carb: 1 });
    L.push(['piste de montagne, mistral ' + mode + ' : vent arrière « ' + (r.raison || '—') + ' », vent de face arrêté à ' + f(q.arret, 0) + ' m sur ' + f(q.S.lg, 0), /courte/.test(r.raison || '') && !r.a.casse && !r.a.auSol && q.pose]);
  });
  if (quoi === 'images') {
    const R = [20, 30, 60, 120].map(h => approche({ id: 'comete', mode: 'realiste', sens: 'nice-04r/22L', d: 9000, kt: 15, de: 90, raf: 4, dt: 1 / h })), v = R.map(r => r.vz), c = R.map(r => r.c);
    L.push(['20, 30, 60 et 120 images par seconde : toucher ' + v.map(x => f(x, 2)).join(' / ') + ' m/s, axe ' + c.map(x => f(x)).join(' / ') + ' m', R.every(r => r.pose) && Math.max(...c) - Math.min(...c) < 2 && Math.max(...v) - Math.min(...v) < 1]);
  }
  return L;
};

SCENARIOS.guide = function (o) {
  const r = aLaMain(o.id, o.mode, o), g = r.g;
  return [['à la main en suivant les barres, ' + (o.id + ' ' + o.mode).padEnd(17) + (o.kt ? 'vent ' + o.kt + ' kt' : 'calme').padEnd(11) + ' : à 45 m, ' + f(g.ecartLateral) + ' m de l’axe, ' + f(g.ecartVertical) + ' m du plan (au pire ' + f(r.A) + '/' + f(r.G) + ' m sous 200 m), cadres traversés ' + r.traverses + '/' + (r.traverses + r.rates),
    !r.a.casse && !r.nan && r.a.hauteur < 46 && Math.abs(g.ecartLateral) < 14 && Math.abs(g.ecartVertical) < 12 && r.A < 36 && r.G < 36 && r.cadres >= 1 && r.traverses > 0 && r.rates === 0]];
};

/* ================================================================== répartition */

const TACHES = [];
const ajoute = (nom, arg) => TACHES.push({ nom, arg });
/* vents par rapport à la piste ; les petits avions ne se posent pas par 25 nœuds de travers, on s’arrête à 20 */
const VENTS = [[0, 90, 0], [10, 0, 4], [25, 90, 0], [25, -90, 0], [25, 90, 8], [25, -90, 8], [18, 45, 10]];
const SENS = { cigale: ['cannes-17/17', 'cannes-17/35', 'cannes-04/04', 'cannes-04/22', 'nice-04l/04L'], mistral: ['cannes-17/35', 'cannes-17/17', 'cannes-04/22', 'cannes-04/04', 'nice-04r/22L'], pelican: ['cannes-17/17', 'cannes-17/35', 'nice-04l/04L', 'nice-04r/22L'] };
const GRANDES = ['nice-04r/04R', 'nice-04r/22L', 'nice-04l/04L', 'nice-04l/22R'];
['cigale', 'mistral', 'pelican', 'comete', GROS].forEach((id, i) => MODES.forEach((mode, j) => VENTS.forEach((w, k) => {
  const S = SENS[id] || GRANDES, leger = i < 2;
  ajoute('atterrissages', { id, mode, sens: S[(k + j * 2 + i) % S.length], kt: leger ? Math.min(20, w[0]) : w[0], de: w[1], raf: w[2], carb: (k + j) % 2 ? 1 : 0.05, graine: 7 * i + k + 1 });
})));
MODES.forEach(mode => ajoute('atterrissages', { id: 'mistral', mode, sens: 'cipieres-07/07', kt: 8, de: 60, raf: 2, carb: 0.5 }));
ajoute('panne', { id: 'comete', mode: 'assiste', sens: 'nice-04r/04R', kt: 20, de: 90, raf: 5, panneA: 450 }); ajoute('panne', { id: 'comete', mode: 'realiste', sens: 'nice-04r/22L', kt: 20, de: -90, raf: 5, panneA: 120 });
ajoute('panne', { id: GROS, mode: 'assiste', sens: 'nice-04r/22L', kt: 15, de: 90, raf: 5, panneA: 120 }); ajoute('panne', { id: GROS, mode: 'realiste', sens: 'nice-04r/04R', kt: 20, de: -90, raf: 5, panneA: 40 });
ajoute('panne', { id: 'pelican', mode: 'assiste', sens: 'cannes-17/35', kt: 15, de: -90, raf: 5, panneA: 120 }); ajoute('panne', { id: 'pelican', mode: 'realiste', sens: 'cannes-17/35', kt: 15, de: 90, raf: 5, panneA: 300 });
['cigale', 'mistral', 'pelican', 'comete', GROS].forEach(id => MODES.forEach(mode => ajoute('modes', { id, mode })));
['cigale', 'mistral', 'pelican', 'comete'].concat(V.AVIONS.zenith ? ['zenith'] : []).forEach(id => MODES.forEach(mode => ajoute('taux', { id, mode })));
ajoute('remise', { id: 'comete', mode: 'realiste', sens: 'nice-04r/22L', h: 25 }); ajoute('remise', { id: 'comete', mode: 'assiste', sens: 'nice-04r/04R', h: 60, panne: 1 }); ajoute('remise', { id: GROS, mode: 'assiste', sens: 'nice-04l/22R', h: 25 }); ajoute('remise', { id: 'pelican', mode: 'realiste', sens: 'cannes-17/17', h: 60, panne: 1 }); ajoute('remise', { id: 'cigale', mode: 'assiste', sens: 'cannes-17/35', h: 25 });
ajoute('instable', { nom: 'poussé de 60 m à côté de l’axe à 110 m', id: 'comete', mode: 'assiste', sens: 'nice-04r/04R', pousse: 60 }); ajoute('instable', { nom: 'poussé de 60 m à côté de l’axe à 110 m', id: GROS, mode: 'realiste', sens: 'nice-04r/22L', pousse: 60 });
ajoute('relief', { id: 'mistral', mode: 'assiste' }); ajoute('relief', { id: 'cigale', mode: 'realiste' }); ajoute('relief', { id: 'comete', mode: 'realiste' }); ajoute('relief', { id: 'pelican', mode: 'assiste' });
ajoute('route', { id: 'comete', mode: 'assiste', demo: 'monaco', kt: 0 }); ajoute('route', { id: 'mistral', mode: 'realiste', demo: 'cannes-nice', kt: 20 }); ajoute('route', { id: GROS, mode: 'realiste', demo: 'sud', kt: 20 }); ajoute('route', { id: 'pelican', mode: 'assiste', demo: { de: 'nice', vers: 'cannes' }, kt: 0 }); ajoute('route', { id: 'cigale', mode: 'realiste', demo: { de: 'sud', vers: 'nice-04r/22L' }, kt: 10 });
MODES.forEach(mode => { ajoute('reprise', { id: 'comete', mode }); ajoute('reprise', { id: 'cigale', mode }); });
['refus', 'gouvernes', 'courte', 'images'].forEach(q => ajoute('divers', q));
MODES.forEach(mode => { ajoute('guide', { id: 'comete', mode, sens: 'nice-04r/04R', kt: 12, raf: 4 }); ajoute('guide', { id: 'cigale', mode, sens: 'cannes-17/35', kt: 0 }); ajoute('guide', { id: GROS, mode, sens: 'nice-04r/04R', kt: 0 }); ajoute('guide', { id: 'pelican', mode, sens: 'cannes-17/35', kt: 12, raf: 4 }); });

if (process.argv[2] === '--ouvrier') {
  process.on('message', (i) => {
    if (i < 0) process.exit(0);
    const t0 = Date.now(); let l;
    try { l = SCENARIOS[TACHES[i].nom](TACHES[i].arg); } catch (e) { l = [[TACHES[i].nom + ' ' + JSON.stringify(TACHES[i].arg), false, e.stack]]; }
    process.send({ i, l, ms: Date.now() - t0 });
  });
  process.send({ i: -1 });
} else principal();

/* ================================================================== le processus principal : contrôles immédiats, puis les scénarios */

async function principal() {
  const T0 = Date.now(), args = process.argv.slice(2), voir = args[0] === '--voir' ? args.shift() : '', filtre = args[0] || '';
  let failures = 0;
  const check = (n, c, e) => { if (c) console.log('  OK  ' + n + (e ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e ? ' -> ' + e : '')); } };

  if (!filtre) {
    console.log('\n— le fichier —');
    const src = fs.readFileSync(FICHIER, 'utf8');
    /* séparer le code des textes et des commentaires, assez finement pour ce fichier-ci */
    const textes = [], code = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, m => { if (/^['"]/.test(m)) textes.push(vm.runInNewContext(m)); return ' '; });
    check('écrit en ES5 : ni flèche, ni let/const, ni gabarit, ni classe, ni module', !/=>|`|\b(let|const|class|import|export|async|await)\b/.test(code), (code.match(/.{0,30}(=>|`|\b(let|const|class|import|export|async|await)\b).{0,30}/) || [''])[0]);
    const mal = textes.filter(t => /[a-zà-ÿ]'[a-zà-ÿ]/i.test(t) || /[^\u00a0]\s*[;!?](\s|$)/.test(t) && / /.test(t) || /[^\u00a0]:(\s|$)/.test(t) || /«[^\u00a0]|[^\u00a0]»/.test(t));
    check('textes : apostrophes et espaces insécables', !mal.length, mal.join(' | '));
    check('aucun DOM ni THREE nommé dans le code', !/\b(document|window|THREE|navigator|localStorage)\b/.test(code));
    const bac = vm.createContext({}); vm.runInContext(src, bac); check('se charge seul, sans DOM ni THREE', vm.runInContext('typeof GG.sim.pilote.creer', bac) === 'function');

    console.log('\n— itinéraires —');
    const M = leMonde(), e = PA.PISTES.map(q => { const k = M.pistes.find(p => p.id === q.id && p.noms.join() === q.noms.join()); return k ? Math.max(Math.abs(k.a.x - q.a.x), Math.abs(k.a.y - q.a.y), Math.abs(k.a.z - q.a.z), Math.abs(k.b.x - q.b.x), Math.abs(k.b.y - q.b.y), Math.abs(k.b.z - q.b.z), Math.abs(k.largeur - q.largeur)) : 1e9; });
    check('ses pistes sont celles de monde.json', Math.max(...e) < 0.1, 'écart le plus grand ' + f(Math.max(...e), 2) + ' m');
    let n = 0, hors = [], bas = [], sanspoints = [];
    ['cigale', 'mistral', 'pelican', 'comete', GROS].forEach(id => ['nice', 'cannes', 'sud'].forEach(de => ['nice', 'cannes', 'nice-04r/22L', 'nice-04r/04R'].forEach(vers => {
      if (gros(id) && vers === 'cannes') return;
      const p = PA.plan({ de, vers, avion: id }), q = de + ' → ' + vers + ' (' + id + ')'; n++;
      if (!p || !p.points.length || !p.points.every(k => k.nom && isFinite(k.x + k.z + k.alt + k.vitesse))) { sanspoints.push(q); return; }
      [p.depart].concat(p.points).forEach((k, i, l) => {
        if (Math.abs(k.x) > 28600 || Math.abs(k.z) > 20400) hors.push(q + ' ' + (k.nom || 'départ'));
        if (i) for (let u = 0; u <= 1; u += 0.02) { const x = l[i - 1].x + (k.x - l[i - 1].x) * u, z = l[i - 1].z + (k.z - l[i - 1].z) * u; if (i > 1 && l[i - 1].alt + (k.alt - l[i - 1].alt) * u - M.ph.sol(x, z).y < (/22L/.test(vers) ? 60 : 250)) { bas.push(q + ' ' + k.nom); break; } }
      });
    })));
    check(n + ' itinéraires complets', !sanspoints.length, sanspoints.join(', ')); check('tous dans la zone de jeu', !hors.length, hors.slice(0, 5).join(', ')); /* vers la 22L, l’étape de base passe près des collines : c’est la garde au relief du pilote qui relève l’avion (vérifié en vol plus bas) */
    check('hauteur suffisante entre deux points', !bas.length, bas.slice(0, 5).join(', '));
    const mo = PA.plan(Object.assign({ avion: 'comete' }, PA.DEMOS[0])); check('la boucle passe devant Monaco', PA.DEMOS.length === 3 && mo.points.some(k => /Monaco/.test(k.nom)), mo.points.map(k => k.nom).join(', '));
    check('une demande impossible rend null, sans erreur', [{ de: 'nice', vers: 'ailleurs' }, { de: 'cannes', vers: 'nice-99/01' }, {}].every(q => { try { const r = PA.plan(q); return r === null || r.points.length > 0; } catch (x) { return false; } }) && PA.plan({ de: 'nice', vers: 'ailleurs' }) === null);
    const lib = PA.plan({ de: 'nice', vers: 'nice', par: [{ nom: 'Point libre', x: 9000, z: 14000, alt: 700 }], avion: 'mistral' }); check('un point libre s’ajoute au trajet', lib && lib.points.some(k => k.nom === 'Point libre' && k.alt === 700));

    /* coût d’un pas et d’un tour de guidage : une image dure 16 000 µs */
    const a = V.creer('comete', { x: 3000, z: 8000, y: 700, cap: 0, vitesse: 120, assistance: 'realiste' }), p = PA.creer('comete'), c = ordres(a); vent(90, 15, 5); p.engager(true, a); p.mode({ approche: 'nice-04r/04R', vitesse: 'auto' });
    const tp = new Float64Array(6000); for (let i = 0; i < 9000; i++) { const t = process.hrtime.bigint(); p.pas(a, M.milieu, 1 / 60, c); p.guide(a, M.milieu); if (i >= 3000) tp[i - 3000] = Number(process.hrtime.bigint() - t); V.pas(a, c, M.milieu, 1 / 60); a.evenements.length = p.evenements.length = 0; }
    tp.sort(); const med = tp[3000] / 1000; check('calcul par image : ' + f(med) + ' µs (pas + guide), 19 fois sur 20 sous ' + f(tp[5700] / 1000) + ' µs', med < 150); /* la moitié des images, pas la moyenne : une interruption de la machine n’en touche que quelques-unes */
  }

  /* les plus longs d’abord, pour que tout finisse ensemble */
  const poids = { route: 9, remise: 8, reprise: 8, divers: 7, instable: 6, relief: 6, panne: 3, guide: 2, modes: 4, taux: 5, atterrissages: 2 };
  const file = TACHES.map((t, i) => i).filter(i => !filtre || TACHES[i].nom.includes(filtre)).sort((x, y) => poids[TACHES[y].nom] - poids[TACHES[x].nom] || x - y), res = [];
  const N = Math.max(2, Math.min(8, require('os').cpus().length, file.length));
  await Promise.all(Array.from({ length: N }, () => new Promise((fin) => {
    const o = fork(__filename, ['--ouvrier']); let tache = -1;
    const suite = () => { tache = file.length ? file.shift() : -1; o.send(tache); };
    o.on('message', m => { if (m.i >= 0) res[m.i] = m; suite(); });
    o.on('exit', () => { if (tache >= 0) { res[tache] = { l: [[TACHES[tache].nom + ' : le processus s’est arrêté', false]], ms: 0 }; } fin(); });
  })));

  const TITRES = { atterrissages: 'atterrissages automatiques', panne: 'un moteur en moins', modes: 'cap, altitude, vitesse', taux: 'taux de montée choisi', remise: 'remises de gaz', instable: 'approches instables', relief: 'garde au relief', route: 'itinéraires volés', reprise: 'reprise en main et garde-fous', divers: 'refus, effets, cadence', guide: 'directeur de vol' };
  Object.keys(TITRES).forEach(nom => {
    const l = TACHES.map((t, i) => t.nom === nom && res[i] ? res[i] : null).filter(Boolean); if (!l.length) return;
    console.log('\n— ' + TITRES[nom] + ' —');
    l.forEach(m => m.l.forEach(q => check(q[0] + (voir ? '  ' + m.ms + ' ms' : ''), q[1], q[2])));
    if (nom === 'atterrissages') {
      const X = l.map(m => m.l[0][3]).filter(Boolean), med = k => { const t = X.map(x => x[k]).sort((u, v) => u - v); return f(t[t.length >> 1], 2) + ' / ' + f(t[t.length - 1], 2); };
      check(X.length + ' atterrissages : toucher médian / pire ' + med('vz') + ' m/s, axe ' + med('axe') + ' m, écart au roulage ' + med('roulage') + ' m, g ' + f(Math.min(...X.map(x => x.gmin)), 2) + '–' + f(Math.max(...X.map(x => x.gmax)), 2), filtre || X.length >= 60);
    }
  });
  if (GROS === 'lourd') console.log('\n  (« zenith » absent de AVIONS : essais faits avec une Comète alourdie à 285 t)');
  console.log('\n' + (failures ? failures + ' ÉCHEC(S)' : 'TOUT EST BON') + ' en ' + f((Date.now() - T0) / 1000) + ' s');
  process.exit(failures ? 1 : 0);
}
