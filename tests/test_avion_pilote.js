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
const { mancheNez } = require('./test_avion_vol.js');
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
      const qC = Math.max(-3, Math.min(3, b[1] * 0.8)); it = Math.max(-2, Math.min(2, it + (qC - b[3]) * 0.5 * dt)); st += (mancheNez(P, a, qC + (qC - b[3]) * 0.3 + it) - st) * dt / 0.12;          /* la main demande des g */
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
    /* réservoirs pleins, volets sortis au premier ou au deuxième cran, le pilote automatique engagé après l’envol : il attendait la vitesse de l’avion lisse, que les volets sortis lui interdisaient, et restait à 200 nœuds
       pour tout le vol. Ils rentrent cran par cran, et la vitesse choisie vient */
    if (id === 'comete' || id === 'zenith') {
      const lourd = P.carburant.max, m = Math.sqrt((P.masse - P.carburant.depart + lourd) / P.masse), pire = { t: 0, v: 0, m: 9 };
      [[0.25, null], [0.5, null], [0.5, 2000]].forEach(([volets, taux]) => {
        let tv = 999, ts = 999; vole(1500, lent[0], Object.assign({ cap: 295, altitude: 10000 * FT, vitesse: lent[1] * KT }, taux ? { vz: taux / FM } : {}), 100, (t, a) => { if (tv > 900 && a.volets < 0.02) tv = t; if (ts > 900 && a.vi > 0.97 * lent[1] * KT) ts = t; pire.m = Math.min(pire.m, a.vi / a.vs); },
          { depart: { x: 0, z: 20000, y: 1500 * FT, cap: 295, vitesse: lent[0] * m * KT / Math.sqrt(sig(1500 * FT)), assistance: mode, volets, pente: 4, gaz: 1, carburant: lourd } }); pire.t = Math.max(pire.t, tv); pire.v = Math.max(pire.v, ts);
      });
      L.push([n + 'plein à ras bord, volets sortis après l’envol : rentrés en ' + f(pire.t, 0) + ' s au plus, ' + lent[1] + ' kt en ' + f(pire.v, 0) + ' s, jamais sous ' + f(pire.m, 2) + ' × décrochage', pire.t < 45 && pire.v < 90 && pire.m > 1.15, [pire.t, pire.v, pire.m]]);
      /* une vitesse choisie tout près de ce que les volets supportent : ils restent sortis ou ils rentrent, sans que l’alarme (quatre pour cent de trop) sonne, et la vitesse vient (« Assisté » et lisse, il garde sa réserve de vitesse) */
      const VF = P.vitesses.vfe, a0 = V.creer(id, { y: 900, vitesse: 100, volets: 0.25, train: 0, carburant: lourd }); let trop = 0, ecartV = 0;
      [0.99, 1.02, 1.045].forEach(k => { const w = libre(id, mode, { T: 110, depart: { y: 900, vitesse: 1.32 * a0.vs * 1.045, volets: P.crans[1], carburant: lourd }, consigne: { cap: 90, altitude: 900, vitesse: k * VF }, fn: (t, a) => { if (a.volets > 0.05) trop = Math.max(trop, a.vi / VF); } }); ecartV = Math.max(ecartV, Math.abs(w.a.vi / VF - Math.max(k, mode === 'assiste' && w.a.volets < 0.05 ? 1.333 * w.a.vs / VF : 0))); });
      L.push([n + 'plein, vitesse choisie autour de la limite des volets : au plus ' + f(trop, 3) + ' × cette limite tant qu’ils sont sortis, écart ' + f(100 * ecartV, 1) + ' %', trop > 0.9 && trop < 1.04 && ecartV < 0.025, [trop, ecartV]]);
    }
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

/*
 * Les gaz. Vidéo d’un joueur : « Réaliste », avion de ligne, pilote automatique, la vitesse choisie plus basse. L’automanette sortait les aérofreins, remettait des gaz pour
 * compenser leur traînée, les rentrait, coupait les gaz, et recommençait : jusqu’à dix-sept retournements de la manette en dix secondes. Aérofreins sortis pour ralentir, on ne pousse pas contre eux.
 */
/* tout marche, sauf les aérofreins : l’état des pièces que js/sim/avion-systemes.js remet au modèle de vol */
function sansAerofreins(P) {
  const n = P.moteur.x.length, un = v => Array.from({ length: n }, v);
  return { moteurs: un(() => ({ marche: true, gaz: 1, poussee: 1, trainee: 0 })), volets: { max: 1, fige: false, asymetrie: 0, vitesse: 1 }, train: { jambes: [1, 1, 1], bloque: false, secours: false, roule: [0, 0, 0], freins: [1, 1, 1] }, freins: 1, freinAuto: 0,
    gouvernes: { tangage: 1, roulis: 1, lacet: 1, lenteur: 0 }, aerofreins: 0, inverseurs: un(() => true), portance: 1, trainee: 0, masse: 0, carburant: P.carburant.max * 0.4, balourd: 0 };
}
SCENARIOS.gaz = function ({ id, mode }) {
  const n = (id + ' ' + mode).padEnd(17), FT = 0.3048, P = V.AVIONS[id];
  const vole = (y, v0, v1, plus, raf) => {
    const q = { ret: [], pousse: 0, t: null, apres: 0, sortis: 0, z: 0 }; let sens = 0, ext = null, der = 0; const T0 = 30;
    const r = libre(id, mode, { T: T0 + 110, de: 60, kt: raf ? 12 : 0, raf: raf || 0, depart: { x: 0, z: 0, y, cap: 90, vitesse: v0 * KT / Math.sqrt(V.densite(y) / V.densite(0)), assistance: mode, carburant: P.carburant.max * 0.4 }, consigne: { cap: 90, altitude: y, vitesse: v0 * KT }, fn: (t, a, p, s) => {
      if (t < T0) return; const g = a.gaz; if (!der) { der = 1; ext = g; p.mode(Object.assign({ vitesse: v1 * KT }, plus)); }
      if (sens >= 0 && g < ext - 0.03) { if (sens > 0) q.ret.push(t); sens = -1; ext = g; } else if (sens <= 0 && g > ext + 0.03) { if (sens < 0) q.ret.push(t); sens = 1; ext = g; } else ext = sens > 0 ? Math.max(ext, g) : sens < 0 ? Math.min(ext, g) : ext;
      if (a.aerofreins > 0.05 && g > 0.08) q.pousse += 1 / 60; q.sortis = Math.max(q.sortis, a.aerofreins); const e = Math.abs(a.vi / KT - v1); if (q.t === null && e < 3) q.t = t - T0; if (t > T0 + 60) q.apres = Math.max(q.apres, e);
    } }); q.fin = r.fin || r.a.casse; return q;
  };
  const cas = [['ralentir de 60 kt en palier', 3000, 300, 240], ['ralentir de 30 kt en palier, plus haut', 6000, 290, 260], ['ralentir de 40 kt en descendant à 1 800 ft/min', 6000, 290, 250, { altitude: 4000, vz: -1800 * FT / 60 }], ['descendre à 3 000 ft/min sans prendre de vitesse', 6000, 280, 280, { altitude: 2500, vz: -3000 * FT / 60 }, 9], ['accélérer de 30 kt', 3000, 250, 280]];
  const L = cas.map(([nom, y, v0, v1, plus, tient]) => { const q = vole(y, v0, v1, plus); return [n + nom + ' : la manette se retourne ' + q.ret.length + ' fois, ' + f(q.pousse) + ' s à pousser contre ses aérofreins (' + f(100 * q.sortis, 0) + ' % au plus), ' + v1 + ' kt en ' + f(q.t, 0) + ' s, tenus à ' + f(q.apres) + ' kt près au bout d’une minute', !q.fin && q.ret.length <= 3 && q.pousse < 1.5 && q.t !== null && q.t < 70 && q.apres < (tient || 3.5)]; });
  const q = vole(3000, 300, 240, null, 3); let pire = 0; q.ret.forEach((t, i) => { let k = 0; while (i + k < q.ret.length && q.ret[i + k] < t + 10) k++; pire = Math.max(pire, k); });
  L.push([n + 'le même ralentissement dans les rafales : au pire ' + pire + ' retournements en dix secondes, ' + f(q.pousse) + ' s contre ses aérofreins', !q.fin && pire <= 5 && q.pousse < 4]);
  /* une remise de gaz à deux cents mètres : une minute de montée */
  const w = { t: 0, ret: [], sens: 0, ext: 0 }, o = { id, mode, sens: 'nice-04r/04R', kt: 0, raf: 0, suite: 1, T: 400, fn: (a, p, t) => {
    if (!w.t) { if (a.hauteur < 200) { w.t = t; w.ext = a.gaz; o.T = t + 60; p.remise(); } return; }
    const g = a.gaz; if (w.sens >= 0 && g < w.ext - 0.03) { if (w.sens > 0) w.ret.push(t); w.sens = -1; w.ext = g; } else if (w.sens <= 0 && g > w.ext + 0.03) { if (w.sens < 0) w.ret.push(t); w.sens = 1; w.ext = g; } else w.ext = w.sens > 0 ? Math.max(w.ext, g) : w.sens < 0 ? Math.min(w.ext, g) : w.ext;
  } }, m = approche(o);
  L.push([n + 'remise de gaz à 200 m : la manette se retourne ' + w.ret.length + ' fois dans la minute, l’avion est monté de ' + f(m.a.hauteur - 200, 0) + ' m', w.t > 0 && w.ret.length <= 5 && !m.a.casse && m.a.hauteur > 350]);
  /* aérofreins bloqués : l’automanette ne compte pas sur eux, et la vitesse demandée ne se dépasse pas par le bas */
  let mini = 1e9, demande = false; const bl = libre(id, mode, { T: 330, de: 60, kt: 0, raf: 0, depart: { x: 0, z: 0, y: 6000, cap: 90, vitesse: 280 * KT / Math.sqrt(V.densite(6000) / V.densite(0)), assistance: mode, carburant: P.carburant.max * 0.4 }, consigne: { cap: 90, altitude: 6000, vitesse: 280 * KT }, fn: (t, a, p) => { a.effets = sansAerofreins(P); if (t >= 20 && !demande) { demande = true; p.mode({ vitesse: 250 * KT, altitude: 4200, vz: -1500 * FT / 60 }); } if (t > 60) mini = Math.min(mini, a.vi / KT); } });
  L.push([n + 'aérofreins bloqués, descendre en ralentissant à 250 kt : au plus bas ' + f(mini) + ' kt', !bl.fin && !bl.a.casse && mini > 247.5]);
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
  return [['remise de gaz à ' + o.h + ' m' + (o.panne ? ' avec un moteur' : '') + (o.carb === 1 ? ', réservoirs pleins' : '') + ', ' + o.id + ' ' + o.mode + ' ' + o.sens + ' : au plus bas ' + f(bas) + ' m, vitesse ≥ ' + f(vm, 2) + ' × décrochage, fin après ' + f(r.finie - fait, 0) + ' s, puis posé à ' + f(r.vz, 2) + ' m/s, axe ' + f(r.c) + ' m' + (r.pose ? '' : ' RATÉ ' + (r.a.casse || r.fin)), !touche && r.finie > 0 && vm > 1.1 && r.pose, null]];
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
  /* une altitude trop basse au-dessus de la côte : « Trop bas » et « Pilote automatique engagé » s’échangeaient dix fois en cent secondes, et la première se lisait encore à 470 m du sol */
  if (id === 'comete') [['la côte', -4000, 6000, 230, 400, 1], ['les collines', -2000, -6000, 275, 700, 0]].forEach(([ou, x, z, cap, y, fois]) => {
    let dit = '', n = 0, haut = 0; r = libre(id, mode, { T: 100, depart: { x, z, y, cap, vitesse: 120 }, consigne: { cap, altitude: 60, vitesse: 120 }, fn: (t, a, p) => { const m = p.etat.message, b = /^Trop bas/.test(m); if (m !== dit) { dit = m; n += b; } if (b) haut = Math.max(haut, a.hauteur); } });
    L.push([(id + ' ' + mode).padEnd(17) + 'altitude 60 m choisie au-dessus de ' + ou + ' : « Trop bas » dit ' + n + ' fois, à ' + f(haut, 0) + ' m du sol au plus', !r.a.casse && n >= fois && n <= 2 && haut < 400]);
  });
  /* … et dès que le joueur choisit plus haut, elle s’en va */
  if (id === 'comete') { let t1 = 0, reste = null; r = libre(id, mode, { T: 60, depart: { x: -4000, z: 6000, y: 400, cap: 230, vitesse: 120 }, consigne: { cap: 230, altitude: 60, vitesse: 120 }, fn: (t, a, p) => { const b = /^Trop bas/.test(p.etat.message); if (!t1 && b) { t1 = t; p.mode({ altitude: 1500 }); } else if (t1 && reste === null && !b) reste = t - t1; } });
    L.push([(id + ' ' + mode).padEnd(17) + '« Trop bas », puis 1 500 m choisis : la phrase s’en va en ' + (reste === null ? '…' : f(reste, 1) + ' s'), t1 > 0 && reste !== null && reste < 0.5]); }
  /* plus haut, une colline devant arrête la descente choisie : l’avion restait à 470 m sans rien dire. Il le dit dans les cinq secondes, une fois */
  if (id === 'comete') { let muet = 0, pire = 0, n = 0, dit = ''; r = libre(id, mode, { T: 90, depart: { x: -4000, z: 2000, y: 600, cap: 300, vitesse: 120 }, consigne: { cap: 300, altitude: 100, vitesse: 120 }, fn: (t, a, p) => { const m = p.etat.message, b = /^(Trop bas|Relief devant)/.test(m); if (m !== dit) { dit = m; n += b; } muet = !b && p.etat.vertical === 'RELIEF' && Math.abs(a.vz) < 1 && a.y > 160 ? muet + 1 / 60 : 0; pire = Math.max(pire, muet); } });
    L.push([(id + ' ' + mode).padEnd(17) + 'altitude 100 m choisie, des collines devant : retenu ' + f(pire, 1) + ' s au plus sans le dire, dit ' + n + ' fois', !r.a.casse && pire < 5 && n > 0 && n <= 2]); }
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

/*
 * le témoin passe en tangage : le pilote rend la main, manche au neutre ou déjà tenu, puis le joueur la lui rend. En « réaliste » l’un braque la gouverne, l’autre demande
 * des g (« direct », avion-vol.js) : ni marche ni à-coup. Le même vol (montée, virage, palier, descente) est rejoué à chaque fois. En « assisté » le neutre veut le palier :
 * l’avion quitte sa montée aussitôt, on ne regarde donc qu’un dixième de seconde.
 */
SCENARIOS.temoin = function ({ id, mode }) {
  const n = (id + ' ' + mode).padEnd(17), P = V.AVIONS[id], N = mode === 'realiste' ? 12 : 6, leger = P.masse < 20000, alt = leger ? 900 : 2500, vz = { cigale: 2.5, mistral: 6, pelican: 4 }[id] || 10, m = { sol: () => ({ y: 0, nx: 0, ny: 1, nz: 0, type: 'terre', piste: null }), hauteur: () => 0, vent: null }; let faux = 0;
  /* le pilote vole ; rend : l’instant où il rend la main, manche à x ; prend : le joueur vole d’abord, manche à x, et engage le pilote à cet instant-là */
  const vol = (T, x, rend, prend) => {
    const a = V.creer(id, { y: alt, cap: 90, vitesse: P.vitesses.croisiere * 0.9, pente: 0, assistance: mode, train: false, volets: 0, graine: 3 }), p = PA.creer(id, { pistes: [] }), c = ordres(a), l = [], i0 = Math.round((prend || rend) * 60); let k = 0;
    if (!prend) p.engager(true, a);
    for (let i = 0; i < T * 60; i++) {
      const t = i / 60, moi = prend ? i < i0 : i >= i0;
      if (!prend && !moi) { if (k === 0 && t >= 3) { k = 1; p.mode({ altitude: alt + 2000, vz: vz }); } if (k === 1 && t >= 9) { k = 2; p.mode({ cap: 160 }); } if (k === 2 && t >= 17) { k = 3; p.mode({ altitude: a.y + 40 }); } if (k === 3 && t >= 24) { k = 4; p.mode({ altitude: a.y - 1500, vz: -vz }); } }
      if (i === i0) p.engager(!!prend, a);
      c.tangage = moi && (!prend || t > 0.5) ? x : 0; c.roulis = c.lacet = 0; p.pas(a, m, 1 / 60, c); if (c.direct !== !moi) faux++; V.pas(a, c, m, 1 / 60); l.push([a.g, a.gouvernes.profondeur]); a.evenements.length = p.evenements.length = 0;
    }
    return l;
  };
  const suivi = vol(31, 0, 99), R = { g0: 0, b0: 0, g1: 0, b1: 0, g2: 0, b2: 0 };
  for (let t = 3.6; t < 30; t += 1.3) {
    const i = Math.round(t * 60), neutre = vol(t + 0.2, 0, t), tenu = [-0.55, 0.55].map(x => vol(t + 0.2, x, t));
    for (let j = i; j < i + N; j++) R.g0 = Math.max(R.g0, Math.abs(neutre[j][0] - suivi[j][0])); R.b0 = Math.max(R.b0, Math.abs(neutre[i][1] - neutre[i - 1][1]));
    tenu.forEach(l => { for (let j = i; j < i + 6; j++) R.g1 = Math.max(R.g1, Math.abs(l[j][0] - neutre[j][0])); R.b1 = Math.max(R.b1, Math.abs(l[i][1] - l[i - 1][1]), Math.abs(l[i + 1][1] - l[i][1])); });
  }
  for (let t = 1.5; t < 3; t += 0.37) [-0.3, 0, 0.3].forEach(x => { const i = Math.round(t * 60), l = vol(t + 0.3, x, 0, t); for (let j = i; j < i + 12; j++) R.g2 = Math.max(R.g2, Math.abs(l[j][0] - l[j - 1][0])); R.b2 = Math.max(R.b2, Math.abs(l[i][1] - l[i - 1][1])); });
  return [
    [n + 'il rend la main, manche au neutre : ' + f(R.g0, 3) + ' g d’écart en 0,' + N / 6 + ' s, braquage à ' + f(R.b0, 3) + ' près', R.g0 < 0.03 && R.b0 < 0.02],
    [n + 'il rend la main, manche déjà tenu : ' + f(R.g1, 3) + ' g en 0,1 s, braquage à ' + f(R.b1, 3) + ' près', R.g1 < 0.03 && R.b1 < 0.02],
    [n + 'il reprend la main, manche tenu ou non : ' + f(R.g2, 3) + ' g par image, braquage à ' + f(R.b2, 3) + ' près', R.g2 < 0.03 && R.b2 < 0.03],
    [n + 'la gouverne est à lui quand il est engagé, au joueur sinon', !faux]
  ];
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
  if (quoi === 'nez') [['nice-04r/22L', 8], ['nice-04r/22L', 16], ['cannes-17/35', 14]].forEach(([sens, kt]) => {
    /* en réaliste, la marge de vitesse prise pour le vent de face se rend avant le sol : le train principal touche le premier */
    let premier = ''; const r = approche({ id: 'pelican', mode: 'realiste', sens, kt, de: 0, fn: (a) => { if (!premier && a.roues.some(w => w.contact)) premier = a.roues[1].contact || a.roues[2].contact ? 'train principal' : 'roue avant'; } });
    L.push(['Pélican réaliste, ' + kt + ' nœuds de face, piste ' + sens.split('/')[1] + ' : ' + premier + ' d’abord, ' + f(r.vz, 2) + ' m/s', r.pose && premier === 'train principal' && r.vz < 1.5]);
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

/* --- en Europe : une route tracée par la navigation, une piste de la base, au-dessus d’une plaine --- */
/* piste au cap 90, seuils à y = 100 m ; o : {pentes, portees, lg, id, x} */
function pisteEurope(o) {
  const lg = o.lg || 3000, x = o.x || 0;
  return { id: o.id || 'ESSAI-09-27', aero: 'ESSAI', noms: ['09', '27'], a: { x: x - lg / 2, y: 100, z: 0 }, b: { x: x + lg / 2, y: 100, z: 0 }, largeur: 45, longueur: lg, surface: 'dur', pentes: o.pentes || [3, 3], portees: o.portees || [24000, 24000] };
}
/* vole en suivant la route jusqu’à ce que le pilote rende la main ; o : {id, mode, q, x, z, y, cap, route, vent: {x, z}, T, chaque(a, p, t, r), volets : ceux du départ, relief(X, Z), pret(X, Z) : relief détaillé arrivé, monte(X, Z, y) : l’air qui monte} */
function enEurope(o) {
  const a = V.creer(o.id, { x: o.x, z: o.z, y: o.y, cap: o.cap, vitesse: o.vitesse || 0.9 * V.AVIONS[o.id].vitesses.croisiere, assistance: o.mode || 'assiste', graine: 3, train: 0, volets: o.volets || 0, gaz: o.volets ? 1 : 0.5 }), p = PA.creer(o.id, { autoland: true }), c = ordres(a), r = { a, p, t: 0, ev: [], O: { x: 0, z: 0 } }, w = o.vent || { x: 0, z: 0 };
  const h = o.pas || 1 / 30; let l = [o.q];
  const m = {
    sol: (x, z, s) => { s = s || {}; const X = x + r.O.x, Z = z + r.O.z; s.y = o.relief ? o.relief(X, Z) : 100; const nx = o.relief ? (o.relief(X - 1, Z) - o.relief(X + 1, Z)) / 2 : 0, nz = o.relief ? (o.relief(X, Z - 1) - o.relief(X, Z + 1)) / 2 : 0; s.ny = 1 / Math.hypot(1, nx, nz); s.nx = nx * s.ny; s.nz = nz * s.ny; const sur = Math.abs(X - (o.q.a.x + o.q.b.x) / 2) < o.q.longueur / 2 && Math.abs(Z) < 22; s.type = sur ? 'piste' : 'herbe'; s.surface = sur ? 'dur' : 'herbe'; s.piste = sur ? o.q.id : null; return s; },
    vent: (x, y, z, t, s) => { s = s || {}; s.x = r.w.x; s.y = o.monte ? o.monte(x + r.O.x, z + r.O.z, y) : 0; s.z = r.w.z; return s; }, get pistes() { return l; }
  };
  if (o.pret) m.solPret = (x, z) => o.pret(x + r.O.x, z + r.O.z);
  r.w = w; r.glisser = (dx, dz) => { a.x -= dx; a.z -= dz; r.O.x += dx; r.O.z += dz; l = l.map(q => Object.assign({}, q, { a: { x: q.a.x - dx, y: q.a.y, z: q.a.z - dz }, b: { x: q.b.x - dx, y: q.b.y, z: q.b.z - dz } })); };
  r.pistes = (x) => { l = x; };
  p.engager(true, a); p.mode({ route: o.route, approche: o.approche, altitude: null, vz: null, vitesse: 'auto' });
  while (r.t < o.T) {
    p.pas(a, m, h, c); V.pas(a, c, m, h); r.t += h; a.evenements.length = 0;
    while (p.evenements.length) { const e = p.evenements.shift(); if (e.t !== 'point') r.ev.push(Object.assign({ a: r.t }, e)); }
    if (o.chaque) o.chaque(a, p, r.t, r);
    if (a.casse || !p.engage) break;
  }
  r.dit = r.ev.map(e => e.t + (e.quoi ? ' ' + e.quoi : '') + (e.raison ? ' (' + e.raison + ')' : '') + (e.txt ? ' (' + e.txt + ')' : '') + (e.piste ? ' ' + e.piste : '') + ' à ' + f(e.a, 0) + ' s').join(', ');
  r.a_eu = (t, x) => r.ev.some(e => e.t === t && (!x || x.test((e.quoi || '') + (e.raison || '') + (e.txt || '') + (e.piste || ''))));
  return r;
}
const pt = (nom, x, z, alt, vitesse) => ({ nom, x, z, alt, vitesse });
/* une vallée fermée par une crête ; le vent de travers y rabat l’avion du côté le plus large et le porte de l’autre */
function enVallee(id, mode, q, chaque) {
  const mur = (d) => 1100 * Math.pow(Math.min(1, Math.max(0, d) / 2600), 1.3), relief = (X, Z) => 100 + Math.max(mur(Z < 0 ? -Z - 700 : Z - 450), mur(X + 26000)), monte = (X, Z, y) => Math.max(-1, Math.min(1, Z / 300)) * 3.4 * Math.exp(-Math.max(0, y - relief(X, Z)) / 600);
  return enEurope({ id, mode, q, x: -30500, z: 0, y: 240, cap: 90, vitesse: 1.15 * V.AVIONS[id].vitesses.vy, vent: { x: 0, z: 8 }, relief, monte, route: { points: [pt('La crête', -22000, 0, 1700, 50), pt('Après', -8000, 0, 1700, 50)], k: 0 }, T: 1100, chaque });
}
/* une vallée droite de deux fois « demi » mètres, fermée aux deux bouts : l’avion de ligne y arrive par-dessus la crête, trop haut pour la piste */
function enCuvette(o) {
  const Q = pisteEurope({ portees: [9000, 9000], pentes: [4, 4] }), S = PA.sensPiste(Q, 0, V.AVIONS[o.id]), v = 1.4 * V.AVIONS[o.id].vitesses.vref;
  return enEurope(Object.assign({ q: Q, x: S.x - 30000, z: 0, y: 2600, cap: 90, vitesse: 1.2 * v, relief: (X, Z) => 100 + Math.min(1900, Math.max(0.9 * Math.max(0, Math.abs(Z) - o.demi), 0.22 * Math.max(0, S.x - 9000 - X), 0.22 * Math.max(0, X - Q.b.x - 9000))), route: { points: [pt('Axe', S.x - 9000, 0, 2600, v)], k: 0, piste: Q.id + '/09' } }, o));
}
SCENARIOS.europe = function (quoi) {
  const q = pisteEurope({}), K = V.AVIONS.comete.vitesses, base = [pt('Un', -90000, -20000, 3000, 250 * KT), pt('Axe', -13500, 0, 750, 190 * KT)], posee = (r) => r.a.auSol && r.a.vsol < 0.6 && /arrêté/.test(r.p.debraye || '') && Math.abs(r.a.z + r.O.z) < 8;
  if (quoi === 'glissements') {
    /* le repère glisse deux fois en route : même trajectoire absolue ; et si l’on oublie de le dire au pilote, il se perd */
    const vol = (mode) => { let n = 0; return enEurope({ id: 'comete', q, x: -130000, z: -60000, y: 3000, cap: 135, route: { points: base, k: 0, piste: q.id + '/09' }, T: 1500, chaque: (a, p, t, r) => { if (mode && n < 3 && t > [60, 200, 560][n]) { n++; r.glisser(8192, -4096 * n); if (mode === 1) p.deplacer(8192, -4096 * n); } } }); };
    const x = vol(0), y = vol(1), z = vol(2), d = Math.hypot(x.a.x - y.a.x - y.O.x, x.a.z - y.a.z - y.O.z);
    return [['le repère glisse trois fois : même vol, à ' + d.toExponential(1) + ' m près', posee(x) && posee(y) && d < 1e-3 && x.dit === y.dit, x.dit + ' / ' + y.dit], ['sans deplacer, il se perdrait (contre-essai)', !posee(z), z.dit]];
  }
  if (quoi === 'glissements en tournant') {
    /* il glisse aussi pendant que l’avion cherche où tourner, monte, descend ou attend en tournant : les cercles restent au même endroit du sol */
    const essai = (nom, vole, actif) => {
      const [x, y] = [0, 1].map(mode => { let t0 = 0, n = 0; const r = vole((a, p, t, R) => { if (mode && t > t0 + 9 && actif(p._.get())) { t0 = t; const d = n++ & 1 ? -1 : 1; R.glisser(8192 * d, -4096 * d); p.deplacer(8192 * d, -4096 * d); } }); r.n = n; return r; }), d = Math.hypot(x.a.x - y.a.x - y.O.x, x.a.z - y.a.z - y.O.z);
      return [nom + ' : ' + y.n + ' glissements, même vol à ' + d.toExponential(1) + ' m près', y.n > 2 && d < 1e-3 && x.dit === y.dit && !x.a.casse, x.dit + ' / ' + y.dit];
    };
    const arrive = (sansRoute, x, cap) => (chaque) => { let mis = !sansRoute; const v = 1.4 * V.AVIONS.cigale.vitesses.vref; return enEurope({ id: 'cigale', q, x: x || -9000, z: 4000, y: 1500, cap: cap || 90, vitesse: v, vent: { x: 3, z: 6 }, route: { points: [pt('Axe', -9000, 0, 600, v)], k: 0, piste: q.id + '/09' }, T: 900, chaque: (a, p, t, R) => { if (!mis) { mis = true; p.mode({ route: null, approche: q.id + '/09' }); } chaque(a, p, t, R); } }); };
    return [essai('monter en tournant', (f) => enVallee('cigale', 'assiste', q, f), (e) => e.Tm.on || e.Tm.n > 0), essai('descendre en tournant', arrive(false), (e) => e.Ap && e.Ap.phase === 'spirale'), essai('attendre en tournant', arrive(true), (e) => e.Ap && !!e.Ap.attend),
      essai('s’éloigner pour revenir', arrive(true, 3000, 270), (e) => e.Ap && e.Ap.phase === 'eloignement' && !e.Ap.attend), essai('tourner au bout du plan', (f) => enEurope({ id: 'pelican', q, x: -40000, z: 0, y: 1500, cap: 90, vent: { x: 3, z: 6 }, route: { points: [pt('Le cap', -20000, 0, 1500, 65)], k: 0 }, T: 700, chaque: f }), (e) => !!e.Rt.attente)];
  }
  if (quoi === 'armement') {
    /* la piste n’arrive dans le paysage qu’en route, et l’approche attend d’en être à moins de 60 km */
    const loin = pt('Loin', -100000, 0, 3000, 250 * KT); let mis = 0, arme = 0;
    const r = enEurope({ id: 'comete', q, x: -150000, z: 0, y: 3000, cap: 90, route: { points: [loin, base[1]], k: 0, piste: q.id + '/09' }, T: 1600, chaque: (a, p, t, R) => { if (!mis) { mis = 1; R.pistes([]); } if (mis === 1 && a.x > -80000) { mis = 2; R.pistes([q]); } if (!arme && R.ev.some(e => e.t === 'arme')) arme = a.x; } });
    return [['la piste du plan s’arme seule, à ' + f(-arme / 1000) + ' km, et l’avion s’y pose', posee(r) && arme < -55000 && arme > -61500 && !r.a_eu('refus') && !r.a_eu('remise'), r.dit]];
  }
  if (quoi === 'altitudes') {
    /* ROUTE pressé en palier : l’altitude et la vitesse du plan reprennent la main ; k : on reprend au bon point, jamais en arrière */
    let haut = 0, i0 = null; const r = enEurope({ id: 'comete', q, x: -300000, z: 0, y: 3000, cap: 90, route: { points: [pt('Derrière', -320000, 0, 3000, 200 * KT), pt('Un', -260000, 0, 6000, 270 * KT), pt('Deux', -60000, 0, 6000, 270 * KT)], k: 1 }, T: 560, chaque: (a, p, t) => { if (i0 === null) i0 = p.etat.iPoint; if (t > 420) haut = Math.max(haut, Math.abs(a.y - 6000)); } });
    return [['ROUTE : de 3 000 à 6 000 m tout seul, à ' + f(haut) + ' m près, ' + f(r.a.vi / KT, 0) + ' nœuds', haut < 15 && Math.abs(r.a.vi / KT - 270) < 4 && i0 === 1 && r.a.z < 50 && r.a.z > -50, r.dit]];
  }
  if (quoi === 'refus') {
    const v = (piste, o) => enEurope(Object.assign({ id: 'cigale', q, x: -14000, z: 0, y: 600, cap: 90, vitesse: 50, route: { points: [pt('Axe', -9000, 0, 500, 45)], k: 0, piste }, T: 60 }, o));
    const a = v('ESSAI-09-27/09', { q: pisteEurope({ pentes: [0, 3] }) }), b = v('RIEN-01-19/01', { T: 400 }), c = v('ESSAI-09-27/09', { q: pisteEurope({ portees: [2000, 24000] }), T: 700 });
    const pente = pisteEurope({ lg: 1200 }), rend = (r) => !r.p.engage && /à vous/.test(r.p.debraye) && r.a.hauteur > 30 && r.a.hauteur < 80 && Math.abs(r.a.z) < 15; pente.b.y -= 36; const d = v('ESSAI-09-27/09', { q: pente, mode: 'realiste', T: 700 }), e = v('ESSAI-09-27/09', { q: pente, T: 700 });
    /* en pleine croisière, l’approche armée : une remise de gaz ferait demi-tour, et descendrait vers une piste à cent kilomètres */
    let loin = null, cap = 0; const g = enEurope({ id: 'comete', q, x: -120000, z: 0, y: 5200, cap: 90, route: { points: [pt('Croisière', -60000, 0, 5200, 150)], k: 0 }, T: 160, chaque: (a, p, t) => {
      if (t > 30 && !loin) { p.mode({ approche: 'ESSAI-09-27/09' }); loin = { t, dit: '' }; }
      if (loin && !loin.dit && t > loin.t + 2) loin = { t, oui: p.remise(), dit: p.refus || '-', y: a.y }; if (loin && loin.dit) cap = Math.max(cap, Math.abs(a.cap - 90));
    } });
    return [['un axe barré par le relief se refuse', a.a_eu('refus', /^Relief dans l’axe/) && a.p.engage, a.dit], ['une piste qui n’existe pas : il attend en tournant, et le dit', b.a_eu('fin') && b.p.engage && b.p.etat.lateral === 'ATTENTE', b.dit], ['guidage dégagé sur 2 km seulement : il rend la main avant le sol', !c.p.engage && /à vous/.test(c.p.debraye) && c.a.hauteur > 30 && c.a.hauteur < 260 && -c.a.x - 1500 < 5000 && Math.abs(c.a.z) < 15, c.p.debraye + ' à ' + f(c.a.hauteur, 0) + ' m ; ' + c.dit],
      ['en réaliste, une piste qui descend de 3 % : il la laisse au joueur à ' + f(d.a.hauteur, 0) + ' m ; en assisté, il s’y pose', rend(d) && !rend(e) && e.a.auSol, d.p.debraye + ' ; ' + d.dit + ' / ' + e.dit],
      ['remise de gaz en croisière, à cent kilomètres de la piste : refusée, « ' + loin.dit + ' », et il garde son cap', loin.oui === false && /trop loin de la piste/.test(loin.dit) && g.p.engage && g.p.etat.vertical !== 'REMISE' && cap < 10 && loin.y - g.a.y < 900, 'cap à ' + f(cap) + '° près, ' + f(loin.y, 0) + ' → ' + f(g.a.y, 0) + ' m, ' + g.p.etat.vertical + ' ; ' + g.dit]];
  }
  if (quoi === 'attente') {
    let loin = 0, bas = 1e9; const r = enEurope({ id: 'pelican', q, x: -40000, z: 0, y: 1500, cap: 90, route: { points: [pt('Le cap', -20000, 0, 1500, 65)], k: 0 }, T: 900, chaque: (a, p, t) => { if (t > 500) { loin = Math.max(loin, Math.hypot(a.x + 20000, a.z)); bas = Math.min(bas, a.y); } } });
    return [['au bout du plan, sans piste, il tourne à ' + f(loin / 1000) + ' km du dernier point et le dit', r.a_eu('fin') && r.p.engage && r.p.etat.lateral === 'ATTENTE' && loin < 5000 && bas > 1450, r.dit]];
  }
  if (quoi === 'trop haut') {
    /* arrivé dans l’axe bien au-dessus du plan : descente raide s’il y a de quoi, cercles sinon, jamais de remise de gaz */
    return [['comete', 16000, 800, 0], ['zenith', 17000, 850, 0], ['cigale', 7000, 1500, 1], ['pelican', 12000, 2200, 1]].filter(e => V.AVIONS[e[0]]).map(([id, d, plus, tours]) => {
      let vz = 0; const S = PA.sensPiste(q, 0, V.AVIONS[id]), y = S.y + (d + S.vise) * S.tan + plus, r = enEurope({ id, q, x: S.x - d, z: 0, y, cap: 90, vitesse: 1.3 * V.AVIONS[id].vitesses.vref / Math.sqrt(V.densite(y) / 1.225), route: { points: [pt('Axe', S.x - d + 500, 0, y, 1.4 * V.AVIONS[id].vitesses.vref)], k: 0, piste: q.id + '/09' }, T: 1500, chaque: (a) => { if (!a.auSol) vz = Math.min(vz, a.vz); } }), n = r.ev.filter(e => e.t === 'tour').length;
      return [id + ', ' + plus + ' m au-dessus du plan à ' + d / 1000 + ' km : ' + (tours ? n + ' cercle(s)' : 'descente raide') + ', ' + f(-vz) + ' m/s au plus, posé', posee(r) && !r.a_eu('remise') && (tours ? n > 0 && n < 3 : !n) && -vz < 16, r.dit];
    });
  }
  if (quoi === 'talus') {
    /* un talus de 45 m juste avant le seuil soulève l’avion assisté pendant son arrondi : il sait d’avance où il touchera, et se pose du premier coup */
    const arrive = (id, o) => { const P = V.AVIONS[id], q = pisteEurope(o), S = PA.sensPiste(q, 0, P), xs = q.a.x, creux = o.creux, d = o.d || 6000, y = S.y + (d + S.vise) * S.tan + 5; let prevu = 0, touche = null, haut = 1e9, bas = 1e9, sous = 0, vz = 0;
      const e = enEurope({ id, q, x: xs - d, z: 0, y, cap: 90, vitesse: (o.v || 1.25) * P.vitesses.vref / Math.sqrt(V.densite(y) / 1.225), T: 420, relief: o.relief || ((X) => X < xs - o.pied ? 100 - creux : X < xs - o.pied + 140 ? 100 - creux * (xs - o.pied + 140 - X) / 140 : X > q.b.x + 60 ? 100 - creux : 100),
        route: { points: [pt('Axe', xs - 0.8 * d, 0, y, 1.25 * P.vitesses.vref)], k: 0, piste: q.id + '/09' }, chaque: (a, p) => { const g = p._.get().Ap; if (g && g.vertical === 'plan') { prevu = g.touche; if (g.d > 600) { bas = Math.min(bas, g.d > 2000 ? a.hauteur : 1e9); sous = Math.max(sous, -g.ev); } } if (g && g.haut < 60 && !a.auSol) vz = Math.max(vz, -a.vz); if (a.auSol && touche === null) touche = a.x - xs; if (!haut || p.evenements.some(v => v.t === 'remise')) haut = Math.min(haut, a.y - 100); } });
      return Object.assign(e, { prevu, touche, haut, bas, sous, vz, ok: e.a.auSol && e.a.vsol < 0.6 && /arrêté/.test(e.p.debraye || '') && e.a.x < q.b.x && Math.abs(e.a.z) < 8 && !e.a_eu('remise') }); };
    const l = Object.keys(V.AVIONS).map(id => [id, arrive(id, { creux: 45, pied: id === 'comete' || id === 'zenith' ? 240 : 200, lg: 2400 })]), court = arrive('comete', { creux: 60, pied: 270, lg: 1000 }), dessous = arrive('comete', { d: 15000, v: 1.4, relief: (X) => Math.max(100, 100 + (-X - 1200) * 0.0524 - 85 - Math.max(0, Math.abs(X + 6300) - 700) * 0.2) });
    /* le sol plus haut que la piste où l’on va : ni arrondi au-dessus de lui, ni plongeon derrière */
    const bosse = arrive('comete', { lg: 1900, pentes: [3.7, 3.7], relief: (X) => 100 + 107 * Math.pow(Math.cos(Math.min(1, Math.abs(X + 3250) / 650) * Math.PI / 2), 2) }), tranchee = arrive('zenith', { lg: 1950, relief: (X) => 100 + Math.min(10, Math.max(0, (-X - 975) / 15)) });
    return [['un talus de 45 m juste avant le seuil : les cinq avions se posent du premier coup', l.every(x => x[1].ok), l.map(x => x[0] + ' ' + x[1].dit).join(' / ')],
      ['et touchent où c’était prévu : ' + l.map(x => x[0] + ' ' + f(x[1].touche, 0) + ' m (' + f(x[1].prevu, 0) + ')').join(', '), l.every(x => Math.abs(x[1].touche - x[1].prevu) < (x[0] === 'zenith' ? 140 : 60)), ''],
      ['sur 1 000 m avec un ravin aux deux bouts, il remonte de loin au lieu d’y finir', !court.a.casse && court.a_eu('remise', /trop courte/) && !court.a.auSol, court.dit], ['du relief 85 m sous le plan, à 5 km : volets et train sortent à temps, il n’arrive pas trop vite', dessous.ok, dessous.dit],
      ['une colline de 107 m à 2 km sous un plan de 3,7° : il passe à ' + f(bosse.bas, 0) + ' m et reste sur le plan, à ' + f(bosse.sous) + ' m près', bosse.ok && bosse.bas > 40 && bosse.sous < 6, bosse.dit], ['une piste 10 m plus bas que le terrain d’avant : il s’y pose sans plonger, ' + f(tranchee.vz) + ' m/s au plus', tranchee.ok && tranchee.vz < 8, tranchee.dit]];
  }
  if (quoi === 'versant') {
    /* le sol est plat avant et après la piste, et la suit entre les deux */
    const N = require(process.env.NAVIGATION ? path.resolve(process.env.NAVIGATION) : ROOT + '/js/sim/navigation.js'), arrive = (id, mode, lg, monte, o) => {
      const P = V.AVIONS[id], x = pisteEurope({ lg, pentes: o.pentes }); x.b.y += lg * monte; const S = PA.sensPiste(x, 0, P), d = 6500, y = S.y + (d + S.vise) * S.tan, vent = { x: -(o.face || 0), z: 0 }; let nez = 0;
      const e = enEurope({ id, mode, q: x, x: x.a.x - d, z: 0, y, cap: 90, vent, vitesse: 1.25 * P.vitesses.vref / Math.sqrt(V.densite(y) / 1.225), T: 500, relief: (X) => 100 + Math.max(0, Math.min(lg, X + lg / 2)) * monte + (o.bosse ? o.bosse(-X - lg / 2) : 0), route: { points: [pt('Axe', x.a.x - 0.8 * d, 0, y, 1.25 * P.vitesses.vref)], k: 0, piste: x.id + '/09' }, chaque: (a) => { if (a.roues[0].contact && !a.roues[1].contact && !a.roues[2].contact) nez += 1 / 30; } }); return Object.assign(e, { lg, nez });
    }, pose = (r) => r.a.auSol && r.a.vsol < 0.6 && !r.a.casse && r.a.x < r.lg / 2 && !r.a_eu('remise');
    let lg = 300; const bas = (l) => arrive('pelican', 'realiste', l, -0.019, { face: 8 }), P = V.AVIONS.pelican; while (N.utilisable('pelican', Object.assign(pisteEurope({ lg }), { b: { x: lg / 2, y: 100 - 0.019 * lg, z: 0 } }), 0, { realiste: true, masse: P.masse, vent: { de: 90, force: 8 } }).raison && lg < 1500) lg += 5;
    const r = bas(lg), c = arrive('cigale', 'assiste', 300, 0.07, { pentes: [4.5, 4.5], bosse: (d) => 40 * Math.pow(Math.cos(Math.min(1, Math.abs(d - 560) / 190) * Math.PI / 2), 0.5) });
    return [['en réaliste, une piste qui descend de 1,9 %, vent de face, longue de ce qu’il demande (' + lg + ' m) : arrêté ' + f(lg / 2 - r.a.x, 0) + ' m avant le bout, ' + f(r.nez) + ' s sur la seule roue avant', pose(r) && r.nez < 1, r.dit], ['une piste de montagne derrière une bosse de 40 m : il passe la bosse et se pose en montant', pose(c), c.dit]];
  }
  if (quoi === 'relief tardif') {
    /* le relief détaillé n’arrive qu’en finale : une bosse encore floue ne compte pas, une vraie se voit dès qu’elle paraît */
    const vole = (avant, apres) => { let net = false; const P = V.AVIONS.comete, S = PA.sensPiste(q, 0, P), d = 6500, y = S.y + (d + S.vise) * S.tan, dos = (X, h) => h * Math.pow(Math.cos(Math.min(1, Math.abs(X - S.x + 1300) / 300) * Math.PI / 2), 2);
      return enEurope({ id: 'comete', q, x: S.x - d, z: 0, y, cap: 90, vitesse: 1.25 * P.vitesses.vref, T: 260, relief: (X) => 100 + dos(X, net ? apres : avant), pret: () => net, route: { points: [pt('Axe', S.x - 0.8 * d, 0, y, 1.25 * P.vitesses.vref)], k: 0, piste: q.id + '/09' }, chaque: (a) => { if (a.y < 235) net = true; } }); };
    const a = vole(110, 30), b = vole(30, 110);
    return [['une bosse floue dans l’axe, qui s’efface quand le relief arrive : il se pose', posee(a) && !a.a_eu('remise'), a.dit], ['une vraie bosse qui n’apparaît qu’à 135 m de haut : il remonte', !b.a.casse && !b.a.auSol && b.a_eu('remise', /relief dans l’axe/), b.dit]];
  }
  if (quoi === 'remise en vallée') {
    /* une remise de gaz près d’une arête que ne voit pas qui regarde au loin, puis au fond d’un cirque ; puis dans une vallée fermée, le vent dans le dos : il se présente par l’autre bout sans tourner sans fin */
    const arete = (X, Z) => 100 + Math.max(700 * Math.max(0, 1 - Math.abs(Z + 1500) / 300), Z > -1500 ? Math.min(350, 0.05 * Math.max(0, Math.hypot(Math.max(X, X < -9000 ? -9000 - X : 0), Z) - 4000)) : 0);
    const cirque = (X, Z) => 100 + (X < -2500 && Math.abs(Z) < 1000 - 0.2 * X ? 330 * Math.max(0, 1 - Math.abs(X + 5000) / 900) : Math.min(1300, 0.6 * Math.max(0, Math.hypot(Math.max(0, X, -X - 2500), Z) - 1500)));
    const vallee = (X, Z) => 100 + Math.min(1500, Math.max(0.5 * Math.max(0, Math.abs(Z) - 1300), 0.4 * Math.max(0, X - 7000)));
    return [['cigale', 'arete', arete, {}], ['pelican', 'arete', arete, {}], ['cigale', 'cirque', cirque, { pentes: [6, 3] }], ['cigale', 'vallee', vallee, { lg: 1200, portees: [24000, 6000] }, 12]].map(([id, nom, relief, o, vent]) => {
      const Q = pisteEurope(o), P = V.AVIONS[id], S = PA.sensPiste(Q, 0, P), y = S.y + (6500 + S.vise) * S.tan, v = 1.25 * P.vitesses.vref; let bas = 1e9, dit = !!vent;
      const r = enEurope({ id, mode: 'realiste', q: Q, x: S.x - 6500, z: 0, y, cap: 90, vitesse: v, T: vent ? 900 : 1500, relief, vent: { x: vent || 0, z: 0 }, route: { points: [pt('Axe', S.x - 5200, 0, y, v)], k: 0, piste: Q.id + '/09' }, chaque: (a, p, t) => { if (!dit && a.y < 150) dit = p.remise(); if (dit && t > 12 && a.y > 200) bas = Math.min(bas, a.hauteur); } });
      return ['remise de gaz entre des montagnes (' + { arete: 'une arête à côté', cirque: 'un cirque', vallee: 'une vallée fermée, le vent dans le dos' }[nom] + '), ' + id + ' : jamais à moins de ' + f(bas, 0) + ' m du sol, puis posé en ' + f(r.t / 60) + ' min', posee(r) && bas > 60 && r.ev.filter(e => e.t === 'remise').length === 1, r.dit + ' ' + (r.a.casse || '')];
    });
  }
  if (quoi === 'paroi') {
    /* une remise de gaz demandée, puis le demi-tour : une paroi à gauche, la place à droite, le vent qui rabat vers la paroi. Le virage se vole d’avance avec sa vraie vitesse */
    const Q = pisteEurope({ lg: 1200, pentes: [4.9, 5.3], portees: [4700, 6500] }), P = V.AVIONS.mistral, S = PA.sensPiste(Q, 0, P), y = S.y + (4500 + S.vise) * S.tan, v = 1.25 * P.vitesses.vref; let bas = 1e9, dit = 0;
    const r = enEurope({ id: 'mistral', mode: 'realiste', q: Q, x: S.x - 4500, z: 0, y, cap: 90, vitesse: v, T: 1500, relief: (X, Z) => 100 + Math.min(1600, 1.2 * Math.max(0, -Z - 1000, Z - 2600)), vent: { x: 0, z: -7 }, route: { points: [pt('Axe', S.x - 4000, 0, y, v)], k: 0, piste: Q.id + '/09' }, chaque: (a, p, t) => { if (!dit && a.y < 220) dit = p.remise() ? t : 0; if (dit && t > dit + 40 && t < dit + 150) bas = Math.min(bas, a.hauteur); } });
    return [['demi-tour après une remise de gaz, une paroi d’un côté : jamais à moins de ' + f(bas, 0) + ' m du sol, et il se pose', posee(r) && bas > 200, r.dit + ' ' + (r.a.casse || '')]];
  }
  if (quoi === 'axe lointain') {
    /* l’axe pris à 27 km, dégagé sur 13 km seulement : une crête de 1 100 m entre les deux. Il garde son altitude jusqu’à elle, le plan de descente ne commence qu’après */
    return [['cigale', 'assiste'], ['comete', 'assiste']].map(([id, mode]) => {
      const Q = pisteEurope({ portees: [13000, 24000] }), P = V.AVIONS[id], S = PA.sensPiste(Q, 0, P), v = 1.4 * P.vitesses.vref; let bas = 1e9;
      const r = enEurope({ id, mode, q: Q, x: S.x - 30000, z: 0, y: 1480, cap: 90, vitesse: v, T: 1500, relief: (X) => 100 + 1100 * Math.pow(Math.max(0, 1 - Math.abs(X - S.x + 15000) / 2500), 2), route: { points: [pt('Axe', S.x - 27000, 0, 1480, v)], k: 0, piste: Q.id + '/09' }, chaque: (a, p, t, R) => { if (a.x + R.O.x < S.x - 9000) bas = Math.min(bas, a.hauteur); } });
      return ['une crête sous l’axe, avant sa partie dégagée, ' + id + ' : il la passe à ' + f(bas, 0) + ' m et se pose', posee(r) && bas > 90, r.dit + ' ' + (r.a.casse || '')];
    });
  }
  if (quoi === 'tour court') {
    /* l’axe n’est dégagé que sur 9,7 km : le tour de piste d’un réacteur tourne avant, il ne va pas au-dessus des montagnes */
    return ['comete', GROS].map((id) => {
      const Q = pisteEurope({ portees: [9700, 24000] }), S = PA.sensPiste(Q, 0, V.AVIONS[id]); let loin = 0;
      const r = enEurope({ id, q: Q, x: 2000, z: 3800, y: 700, cap: 270, vitesse: 1.35 * V.AVIONS[id].vitesses.vref, T: 1000, approche: Q.id + '/09', chaque: (a, p, t, R) => { loin = Math.max(loin, S.x - a.x - R.O.x); } });
      return ['tour de piste devant des montagnes, ' + id + ' : pas plus loin que ' + f(loin / 1000) + ' km pour 9,7 dégagés, et il se pose', posee(r) && loin < 11500, r.dit + ' ' + (r.a.casse || '')];
    });
  }
  if (quoi === 'longueur') {
    /* la navigation et le pilote comptent pareil : la plus courte piste dont elle ne dit rien suffit, et sur les deux tiers il remonte de loin au lieu d’essayer */
    const N = require(process.env.NAVIGATION ? path.resolve(process.env.NAVIGATION) : ROOT + '/js/sim/navigation.js');
    return Object.keys(V.AVIONS).map(id => {
      const P = V.AVIONS[id], bon = [], dit = [];
      MODES.forEach(mode => {
        let lg = 200; while (N.utilisable(id, pisteEurope({ lg }), 0, { realiste: mode === 'realiste', masse: P.masse }).raison && lg < 4000) lg += 10;
        const arrive = (long) => { const x = pisteEurope({ lg: long }), S = PA.sensPiste(x, 0, P), d = 6500, y = S.y + (d + S.vise) * S.tan; return enEurope({ id, mode, q: x, x: x.a.x - d, z: 0, y, cap: 90, vitesse: 1.25 * P.vitesses.vref / Math.sqrt(V.densite(y) / 1.225), T: 400, route: { points: [pt('Axe', x.a.x - 0.8 * d, 0, y, 1.25 * P.vitesses.vref)], k: 0, piste: x.id + '/09' } }); };
        const r = arrive(lg), c = arrive(Math.round(0.66 * lg)), reste = r.a.auSol ? lg / 2 - r.a.x : 0;
        bon.push(posee(r) && !r.a_eu('remise') && reste > 0.4 * P.envergure && reste < 0.3 * lg, !c.a.casse && !c.a.auSol && c.a_eu('remise', /trop courte/)); dit.push(mode + ' ' + lg + ' m, ' + f(reste, 0) + ' de reste', r.dit, c.dit);
      });
      return ['piste de la longueur demandée, ' + id + ' : ' + dit[0] + ' ; ' + dit[3] + ' ; sur les deux tiers, il remonte', bon.every(Boolean), dit.join(' / ')];
    });
  }
  if (quoi === 'volets') {
    /* départ, volets encore sortis, dans une vallée dont le fond monte plus fort que l’avion : il voit venir la pente et monte en tournant */
    return [['cigale', 'assiste', 1], ['comete', 'assiste', 3], ['zenith', 'realiste', 3]].map(([id, mode, k]) => {
      const P = V.AVIONS[id], mur = (d) => 1300 * Math.pow(Math.min(1, Math.max(0, d) / (2600 * k)), 1.2); let bas = 1e9;
      const r = enEurope({ id, mode, q: pisteEurope({ x: -60000 }), x: 0, z: 0, y: 220, cap: 90, vitesse: 1.15 * P.vitesses.vr, volets: P.crans[1], T: 600, relief: (X, Z) => 100 + Math.max(mur(Math.abs(Z) - 900 * k), Math.min(1500, 0.18 * Math.max(0, X - 600))), route: { points: [pt('La crête', 16000, 0, 2200, P.vitesses.vy)], k: 0 }, chaque: (a) => { bas = Math.min(bas, a.hauteur); } });
      return ['départ volets sortis devant un versant, ' + id + ' ' + mode + ' : jamais à moins de ' + f(bas, 0) + ' m du sol', r.p.engage && !r.a.casse && bas > 45, r.dit + ' ' + (r.a.casse || r.p.debraye || '')];
    });
  }
  if (quoi === 'cadence') {
    /* le même versant devant l’avion, sur un téléphone à la peine et sur un autre : il se décide aussi vite */
    const P = V.AVIONS.zenith, mur = (d) => 1300 * Math.pow(Math.min(1, Math.max(0, d) / 7800), 1.2);
    const t = [60, 12].map(n => { const r = enEurope({ id: 'zenith', mode: 'assiste', q: pisteEurope({ x: -60000 }), x: 0, z: 0, y: 220, cap: 90, vitesse: 1.15 * P.vitesses.vr, volets: P.crans[1], T: 90, pas: 1 / n, relief: (X, Z) => 100 + Math.max(mur(Math.abs(Z) - 2700), Math.min(1500, 0.18 * Math.max(0, X - 600))), route: { points: [pt('La crête', 16000, 0, 2200, P.vitesses.vy)], k: 0 } }), e = r.ev.find(x => x.t === 'tour'); return e ? e.a : 1e9; });
    return [['relief devant : il se met à tourner à ' + f(t[0], 1) + ' s à 60 images par seconde, à ' + f(t[1], 1) + ' s à 12', t[0] < 90 && Math.abs(t[1] - t[0]) < 0.7, '']];
  }
  if (quoi === 'vallées') {
    /* des vallées étroites qui tournent, où la route coupe un versant et où le fond monte : largeur et pente de chaque côté, hauteur, coude (degrés, m), fond (pente, m), deux points de route, vent */
    const lisse = (x) => x < 0 ? 0 : x < 200 ? x * x / 400 : x - 100;
    return [['zenith', 730, 483, 0.98, 0.78, 1795, 44, 3378, 0.079, 1733, 8934, 4558, 18653, -18682, 198, 8.4], ['zenith', 428, 871, 0.49, 0.91, 1681, 45, 2194, 0.19, 3490, 7058, -1993, 13111, -15066, 268, 6.7],
      ['comete', 1587, 1058, 1.04, 0.73, 2025, -2, 3214, 0.23, 3560, 9356, 468, 7896, -16771, 183, 5.3], ['comete', 1878, 904, 0.74, 0.72, 2149, 2, 3580, 0.271, 2355, 6543, 1427, 16558, 3266, 181, 0.5]].map(([id, lg, ld, pg, pd, H, coude, xc, fond, xf, x1, z1, x2, z2, de, force]) => {
      const v = V.AVIONS[id].vitesses, b = Math.tan(coude / DEG), w = { x: -Math.sin(de / DEG) * force, z: Math.cos(de / DEG) * force }; let bas = 1e9;
      const relief = (X, Z) => { const d = Z - b * lisse(X - xc); return 100 + Math.min(H, Math.max(pg * lisse(-d - lg), pd * lisse(d - ld), fond * lisse(X - xf), 0.4 * lisse(-X - 3000))); };
      const monte = (X, Z, y) => Math.max(-3, Math.min(3, w.x * (relief(X + 60, Z) - relief(X - 60, Z)) / 120 + w.z * (relief(X, Z + 60) - relief(X, Z - 60)) / 120)) * Math.exp(-Math.max(0, y - relief(X, Z)) / 600);
      const r = enEurope({ id, mode: 'assiste', q: pisteEurope({ x: -90000 }), x: 0, z: 0, y: 220, cap: 90, vitesse: 1.15 * v.vr, volets: V.AVIONS[id].crans[1], T: 200, pas: 1 / 20, vent: w, relief, monte, route: { points: [pt('Un', x1, z1, 3500, v.vy), pt('Deux', x2, z2, 3500, v.vy)], k: 0 }, chaque: (a) => { bas = Math.min(bas, a.hauteur); } });
      return ['départ dans une vallée de ' + (lg + ld) + ' m, coude de ' + coude + ' degrés, ' + id + ' : jamais à moins de ' + f(bas, 0) + ' m du sol', r.p.engage && !r.a.casse && bas > 70, r.dit + ' ' + (r.a.casse || r.p.debraye || '')];
    });
  }
  if (quoi === 'crête') {
    /* une crête juste avant la partie dégagée de l’axe : l’avion de ligne descend derrière elle en tournant court, et se pose sans tourner longtemps */
    return [['zenith', 11000, 1700, 5000], ['comete', 13500, 1700, 5000], ['comete', 13500, 1300, 2500]].map(([id, ou, h, cote]) => {
      const P = V.AVIONS[id], Q = pisteEurope({ portees: [ou - 2500, 9000] }), S = PA.sensPiste(Q, 0, P), v = 1.4 * P.vitesses.vref, y = h + 700, relief = (X, Z) => 100 + Math.min(2200, Math.max(h * Math.pow(Math.max(0, 1 - Math.abs(X - S.x + ou) / 3000), 1.3), 0.35 * Math.max(0, Math.abs(Z) - cote), 0.05 * Math.max(0, S.x - ou - X))); let bas = 1e9;
      const r = enEurope({ id, q: Q, x: S.x - ou - 25000, z: 0, y, cap: 90, vitesse: 1.2 * v, relief, vent: { x: -6, z: 0 }, route: { points: [pt('Axe', S.x - ou, 0, y, v)], k: 0, piste: Q.id + '/09' }, T: 1500, chaque: (a) => { if (a.x < S.x - 4000) bas = Math.min(bas, a.hauteur); } });
      return ['une crête de ' + h + ' m sous l’axe à ' + ou / 1000 + ' km, ' + id + ' : il la passe à ' + f(bas, 0) + ' m, descend derrière elle et se pose en ' + f(r.t / 60) + ' min', posee(r) && bas > 60 && r.t < 900, r.dit + ' ' + (r.a.casse || '')];
    });
  }
  if (quoi === 'dépassée') {
    /* soulevé de mille mètres à 3 km du seuil, une montagne derrière la piste : il tourne tout de suite au lieu de descendre au-delà, puis se pose */
    return [['comete', 'assiste'], ['zenith', 'realiste']].map(([id, mode]) => {
      const P = V.AVIONS[id], Q = pisteEurope({ portees: [15000, 15000] }), S = PA.sensPiste(Q, 0, P), d = 9000, y = S.y + (d + S.vise) * S.tan; let haut = false, bas = 1e9;
      const r = enEurope({ id, mode, q: Q, x: S.x - d, z: 0, y, cap: 90, vitesse: 1.3 * P.vitesses.vref / Math.sqrt(V.densite(y) / 1.225), relief: (X) => 100 + Math.min(1500, 0.4 * Math.max(0, X - 6500)), route: { points: [pt('Axe', S.x - 0.8 * d, 0, y, 1.25 * P.vitesses.vref)], k: 0, piste: Q.id + '/09' }, T: 1500, chaque: (a) => { if (!haut && a.x > S.x - 3000) { haut = true; a.y += 1000; } if (haut && !a.auSol && a.x > Q.b.x) bas = Math.min(bas, a.hauteur); } });
      return ['bien trop haut près du seuil, ' + id + ' ' + mode + ' : ' + (bas < 1e9 ? 'passé la piste, jamais à moins de ' + f(bas, 0) + ' m de la montagne' : 'il tourne avant de dépasser la piste') + ', et il se pose', posee(r) && bas > 200, r.dit + ' ' + (r.a.casse || '')];
    });
  }
  if (quoi === 'conseil') {
    /* une cuvette où l’avion de ligne ne peut pas descendre : le conseil qu’il donne en renonçant mène quelque part */
    const vole = (convient, retour, lieu) => {
      let mis = !retour;
      return enCuvette({ id: 'zenith', demi: 1300, T: retour ? 1600 : 500,
        chaque: (a, p, t, r) => { p.convient = () => convient; if (lieu) p.ailleurs = () => lieu; if (!mis && r.ev.some(e => e.t === 'refus')) { mis = true; p.mode({ route: null, approche: 'ESSAI-09-27/27', altitude: null, vz: null, vitesse: 'auto' }); } } }).ev.filter(e => e.t === 'refus').map(e => e.txt).join(' ; ');
    }, a = vole(true), b = vole(false), c = vole(true, true), d = vole(false, false, 'Bergame'), e = vole(false, false, 'Saint-Étienne-de-Cuines'), autre = 'Piste 09\u00a0: trop haut, essayez l’autre sens', change = 'Piste 09\u00a0: trop haut, changez d’aéroport';
    return [['trop haut entre des montagnes : « ' + a + ' »', a === autre, a], ['l’autre bout ne convient pas à cet avion : « ' + b + ' »', b === change, b], ['l’autre bout essayé aussi : « ' + c.split(' ; ').pop() + ' »', c === autre + ' ; Piste 27\u00a0: trop haut, changez d’aéroport', c],
      ['la partie sait où il se poserait : « ' + d + ' »', d === 'Piste 09\u00a0: trop haut, choisissez Bergame', d], ['un nom trop long pour une ligne ne se dit pas', e === change, e]];
  }
  if (quoi === 'cercles') {
    /*
     * Une cuvette un peu plus large, sept mètres par seconde de vent : ses cercles y tiennent encore ; il se pose, sans frôler les versants ni perdre de sa réserve de vitesse. Dans la
     * dernière, plus étroite, il vole plus vite (réaliste) et choisit son cercle alors qu’il est dedans : il en sort d’abord, à 1,9 rayon, et passait à 62 m du versant
     */
    const l = [['comete', 'assiste', 'travers', 0, 2700], ['comete', 'realiste', 'de face', 90, 2700], ['zenith', 'assiste', 'travers', 180, 2700], ['zenith', 'realiste', 'de face', 90, 2400]].map(([id, mode, nom, de, demi]) => {
      let bas = 1e9, vs = 9, roulis = 0; const r = enCuvette({ id, mode, demi, vent: { x: -Math.sin(de / DEG) * 7, z: Math.cos(de / DEG) * 7 }, T: 1500, chaque: (a, p, t, R) => { if (a.x + R.O.x < -4500) { bas = Math.min(bas, a.hauteur); vs = Math.min(vs, a.vi / a.vs); roulis = Math.max(roulis, Math.abs(a.roulis)); } } });
      return ['vallée de ' + 2 * demi + ' m et 7 m/s de vent (' + nom + '), ' + id + ' ' + mode + ' : il descend en tournant à ' + f(roulis, 0) + ' degrés, ' + f(bas, 0) + ' m du sol et ' + f(vs, 2) + ' fois le décrochage au pire, et se pose', posee(r) && r.a_eu('tour', /descente/) && !r.a_eu('refus') && bas > 130 && vs > 1.2 && roulis < 34, r.dit + ' ' + (r.a.casse || '')];
    });
    /* un verrou à 6 700 m de la piste, la vallée se resserre vers lui : un cercle tient tout près de la piste, mais on n’en sortirait que trop haut. Il y tournait vingt-cinq minutes, puis renonçait */
    const Q = pisteEurope({ portees: [7000, 7000], pentes: [4.7, 4.7] }), S = PA.sensPiste(Q, 0, V.AVIONS.zenith), v = 1.4 * V.AVIONS.zenith.vitesses.vref; let tour = 0;
    const r = enEurope({ id: 'zenith', q: Q, x: S.x - 24000, z: 0, y: 1900, cap: 90, vitesse: 1.2 * v, route: { points: [pt('Axe', S.x - 7000, 0, 1900, v)], k: 0, piste: Q.id + '/09' }, T: 900, chaque: (a, p, t, R) => { if (!tour && R.ev.some(e => e.t === 'tour')) tour = t; },
      relief: (X, Z) => 100 + Math.min(1500, Math.max(0.9 * Math.max(0, Math.abs(Z) - Math.max(600, 3700 + 0.4 * (X - S.x + 4700))), 0.4 * Math.max(0, S.x - 6700 - X), 0.22 * Math.max(0, X - Q.b.x - 9000))) });
    l.push(['un cercle dont il ne pourrait plus sortir ne se choisit pas : posé ' + f(r.t - tour, 0) + ' s après le début du tour', tour > 0 && posee(r) && !r.a_eu('refus'), r.dit + ' ' + (r.a.casse || '')]);
    return l;
  }
  if (quoi === 'ailleurs') {
    /* « Y aller » vers un aéroport encore hors du paysage, touché pendant une remise de gaz : c’est là qu’il va ensuite, sans rien demander */
    return [['comete', 2], ['zenith', 40]].map(([id, quand]) => {
      const P = V.AVIONS[id], S = PA.sensPiste(q, 0, P), d = 6000, y = S.y + (d + S.vise) * S.tan, v = 1.3 * P.vitesses.vref / Math.sqrt(V.densite(y) / 1.225), loin = Object.assign(pisteEurope({ id: 'AUTRE-09-27' }), { a: { x: 70000, y: 100, z: 45000 }, b: { x: 73000, y: 100, z: 45000 } }); let t0 = 0, mis = false, la = false;
      const r = enEurope({ id, q, x: S.x - d, z: 0, y, cap: 90, vitesse: v, route: { points: [pt('Axe', S.x - 0.8 * d, 0, y, v)], k: 0, piste: q.id + '/09' }, T: 1500, chaque: (a, p, t, R) => {
        if (!t0 && a.y < 220) { p.remise(); t0 = t; }
        if (t0 && !mis && t > t0 + quand) { mis = true; p.mode({ route: { points: [pt('Axe 2', 55000, 45000, 900, 1.2 * v)], k: 0, piste: 'AUTRE-09-27/09' }, altitude: null, vz: null, vitesse: 'auto' }); }
        if (mis && !la && Math.hypot(a.x - loin.a.x, a.z - loin.a.z) < 58000) { la = true; R.pistes([loin]); } } });
      return ['un autre aéroport choisi ' + quand + ' s après une remise de gaz, ' + id + ' : il y va et s’y pose', r.a.auSol && r.a.vsol < 0.6 && !r.a.casse && Math.abs(r.a.z - 45000) < 8 && !r.a_eu('refus'), r.dit + ' ' + (r.a.casse || '')];
    }).concat([['comete', 'assiste', 6], ['zenith', 'realiste', 5]].map(([id, mode, h]) => {
      /* le même geste juste avant de toucher le sol : il remet d’abord les gaz */
      const P = V.AVIONS[id], S = PA.sensPiste(q, 0, P), d = 5000, y = S.y + (d + S.vise) * S.tan, v = 1.25 * P.vitesses.vref; let mis = 0, gaz = 0;
      const r = enEurope({ id, mode, q, x: S.x - d, z: 0, y, cap: 90, vitesse: v, route: { points: [pt('Axe', S.x - 0.8 * d, 0, y, v)], k: 0, piste: q.id + '/09' }, T: 420, chaque: (a, p, t) => {
        if (!mis && a.hauteur < h) { mis = t; p.mode({ route: { points: [pt('Axe 2', 55000, 45000, 900, 1.2 * v)], k: 0, piste: 'AUTRE-09-27/09' }, altitude: null, vz: null, vitesse: 'auto' }); } if (mis && t > mis + 5 && t < mis + 6) gaz = a.gaz; } });
      return ['un autre aéroport choisi à ' + h + ' m du sol, ' + id + ' ' + mode + ' : gaz à ' + f(100 * gaz, 0) + ' % cinq secondes après, puis il y va', r.a_eu('remise', /demandée/) && gaz > 0.85 && r.p.engage && !r.a.casse && r.a.hauteur > 400 && r.a.z > 3000, r.dit + ' ' + (r.a.casse || r.p.debraye || '') + ' h ' + f(r.a.hauteur, 0) + ' z ' + f(r.a.z, 0)];
    }));
  }
  if (quoi === 'juste') {
    /* la plus courte piste que le plan accepte, avec un avertissement : elle ne se refuse pas en vol, il s’y pose et s’y arrête. On part de 6 500 m ; le plus lourd,
       « Assisté », de 500 m plus loin : ses moteurs poussent dès le premier instant, et il lui faut cela pour ralentir */
    const N = require(process.env.NAVIGATION ? path.resolve(process.env.NAVIGATION) : ROOT + '/js/sim/navigation.js');
    return Object.keys(V.AVIONS).map(id => {
      const P = V.AVIONS[id], bon = [], dit = [], tout = [];
      MODES.forEach(mode => {
        const u = (lg) => N.utilisable(id, pisteEurope({ lg }), 0, { realiste: mode === 'realiste', masse: P.masse }); let lg = 200; while (!u(lg).ok && lg < 4000) lg += 5;
        const x = pisteEurope({ lg }), S = PA.sensPiste(x, 0, P), d = id === 'zenith' && mode === 'assiste' ? 7000 : 6500, y = S.y + (d + S.vise) * S.tan, r = enEurope({ id, mode, q: x, x: x.a.x - d, z: 0, y, cap: 90, vitesse: 1.25 * P.vitesses.vref / Math.sqrt(V.densite(y) / 1.225), T: 400, route: { points: [pt('Axe', x.a.x - 0.8 * d, 0, y, 1.25 * P.vitesses.vref)], k: 0, piste: x.id + '/09' } });
        bon.push(u(lg).juste && posee(r) && !r.a_eu('remise') && r.a.x < lg / 2); dit.push(mode + ' ' + lg + ' m, ' + f(lg / 2 - r.a.x, 0) + ' de reste'); tout.push(r.dit);
      });
      return ['la plus courte piste acceptée au départ, ' + id + ' : ' + dit.join(' ; '), bon.every(Boolean), tout.join(' / ')];
    });
  }
  if (quoi === 'au vent') {
    /* il tourne sur place dans 13 m/s de vent : la vitesse sol change à chaque quart de tour, celle de l’avion dans l’air non */
    let n = 0, somme = 0, bas = 1e9; const r = enEurope({ id: 'cigale', mode: 'realiste', q, x: -20000, z: 0, y: 1500, cap: 90, vent: { x: 0, z: 13 }, route: { points: [pt('Le cap', -16000, 0, 1500, 45)], k: 0 }, T: 700, chaque: (a, p, t) => { if (t > 300) { n++; somme += a.vi - p.etat.vitesse; bas = Math.min(bas, a.vi - p.etat.vitesse); } } });
    return [['en tournant dans le vent, il garde sa vitesse : ' + f(somme / n / KT) + ' nœud en moyenne, ' + f(bas / KT) + ' au pire', r.p.engage && r.p.etat.lateral === 'ATTENTE' && Math.abs(somme / n) < 1 && bas > -4, r.dit]];
  }
  if (quoi === 'vallée') {
    /* il monte en tournant, du côté où l’air le porte, et passe la crête */
    return [['cigale', 'realiste'], ['cigale', 'assiste'], ['pelican', 'realiste']].map(([id, mode]) => {
      let bas = 1e9, vs = 9, z = 0, n = 0, haut = 0; const r = enVallee(id, mode, q, (a, p, t, R) => { bas = Math.min(bas, a.hauteur); if (t > 5) vs = Math.min(vs, a.vi / a.vs); if (p.etat.lateral === 'ATTENTE' && a.y < 900) { n++; z += a.z; } haut = Math.max(haut, a.x); });
      return ['vallée fermée, ' + id + ' ' + mode + ' : ' + f(bas, 0) + ' m du sol au plus bas, ' + f(vs, 2) + ' fois le décrochage, il passe la crête', r.p.engage && !r.a.casse && r.a_eu('tour', /montee/) && bas > 45 && vs > 1.08 && haut > -20000, r.dit + ' ; fin ' + (r.p.debraye || '') + ' x ' + f(r.a.x, 0) + ' y ' + f(r.a.y, 0) + ' z moyen ' + f(z / Math.max(1, n), 0)];
    });
  }
  /* 'vent arrière' : le vent a tourné depuis que la piste a été choisie ; il remet les gaz une fois et se présente par l’autre bout */
  const r = enEurope({ id: 'comete', q, x: -60000, z: 0, y: 1800, cap: 90, vent: { x: 13, z: 0 }, route: { points: [pt('Axe', -13500, 0, 750, 190 * KT)], k: 0, piste: q.id + '/09' }, T: 1800 }), g = r.ev.filter(e => e.t === 'nouvelle-approche');
  return [['13 m/s dans le dos : une remise de gaz, puis il se pose par l’autre bout', posee(r) && r.ev.filter(e => e.t === 'remise').length === 1 && g.length === 1 && g[0].piste === 'ESSAI-09-27/27' && ecart(r.a.cap - 270) < 5 && ecart(r.a.cap - 270) > -5, r.dit]];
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
['comete', GROS].forEach(id => MODES.forEach(mode => ajoute('gaz', { id, mode })));
ajoute('remise', { id: 'comete', mode: 'realiste', sens: 'nice-04r/22L', h: 25 }); ajoute('remise', { id: 'comete', mode: 'assiste', sens: 'nice-04r/04R', h: 60, panne: 1 }); ajoute('remise', { id: GROS, mode: 'assiste', sens: 'nice-04l/22R', h: 25 }); ajoute('remise', { id: 'pelican', mode: 'realiste', sens: 'cannes-17/17', h: 60, panne: 1 }); ajoute('remise', { id: 'cigale', mode: 'assiste', sens: 'cannes-17/35', h: 25 });
/* plein et « Assisté », l’avion de ligne refusait de ralentir assez pour sortir ses volets : après une remise de gaz, il tournait sans jamais se poser */
ajoute('remise', { id: 'comete', mode: 'assiste', sens: 'nice-04r/04R', h: 60, carb: 1, kt: 0, raf: 0 }); ajoute('remise', { id: GROS, mode: 'assiste', sens: 'nice-04r/04R', h: 150, carb: 1, kt: 25, raf: 8 });
ajoute('instable', { nom: 'poussé de 60 m à côté de l’axe à 110 m', id: 'comete', mode: 'assiste', sens: 'nice-04r/04R', pousse: 60 }); ajoute('instable', { nom: 'poussé de 60 m à côté de l’axe à 110 m', id: GROS, mode: 'realiste', sens: 'nice-04r/22L', pousse: 60 });
ajoute('relief', { id: 'mistral', mode: 'assiste' }); ajoute('relief', { id: 'cigale', mode: 'realiste' }); ajoute('relief', { id: 'comete', mode: 'realiste' }); ajoute('relief', { id: 'pelican', mode: 'assiste' });
ajoute('route', { id: 'comete', mode: 'assiste', demo: 'monaco', kt: 0 }); ajoute('route', { id: 'mistral', mode: 'realiste', demo: 'cannes-nice', kt: 20 }); ajoute('route', { id: GROS, mode: 'realiste', demo: 'sud', kt: 20 }); ajoute('route', { id: 'pelican', mode: 'assiste', demo: { de: 'nice', vers: 'cannes' }, kt: 0 }); ajoute('route', { id: 'cigale', mode: 'realiste', demo: { de: 'sud', vers: 'nice-04r/22L' }, kt: 10 });
MODES.forEach(mode => { ajoute('reprise', { id: 'comete', mode }); ajoute('reprise', { id: 'cigale', mode }); });
['cigale', 'mistral', 'pelican', 'comete', GROS].forEach(id => MODES.forEach(mode => ajoute('temoin', { id, mode })));
['refus', 'gouvernes', 'courte', 'nez', 'images'].forEach(q => ajoute('divers', q));
['glissements', 'glissements en tournant', 'armement', 'altitudes', 'refus', 'attente', 'talus', 'versant', 'relief tardif', 'remise en vallée', 'paroi', 'axe lointain', 'tour court', 'longueur', 'juste', 'volets', 'cadence', 'vallées', 'crête', 'dépassée', 'conseil', 'cercles', 'ailleurs', 'au vent', 'vallée', 'trop haut', 'vent arrière'].forEach(q => ajoute('europe', q));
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
  const poids = { route: 9, remise: 8, reprise: 8, temoin: 2, divers: 7, instable: 6, relief: 6, panne: 3, guide: 2, modes: 4, taux: 5, gaz: 5, atterrissages: 2, europe: 5 };
  const file = TACHES.map((t, i) => i).filter(i => !filtre || TACHES[i].nom.includes(filtre)).sort((x, y) => poids[TACHES[y].nom] - poids[TACHES[x].nom] || x - y), res = [];
  const N = Math.max(2, Math.min(8, require('os').cpus().length, file.length));
  await Promise.all(Array.from({ length: N }, () => new Promise((fin) => {
    const o = fork(__filename, ['--ouvrier']); let tache = -1;
    const suite = () => { tache = file.length ? file.shift() : -1; o.send(tache); };
    o.on('message', m => { if (m.i >= 0) res[m.i] = m; suite(); });
    o.on('exit', () => { if (tache >= 0) { res[tache] = { l: [[TACHES[tache].nom + ' : le processus s’est arrêté', false]], ms: 0 }; } fin(); });
  })));

  const TITRES = { atterrissages: 'atterrissages automatiques', panne: 'un moteur en moins', modes: 'cap, altitude, vitesse', taux: 'taux de montée choisi', gaz: 'les gaz ne battent pas', remise: 'remises de gaz', instable: 'approches instables', relief: 'garde au relief', route: 'itinéraires volés', reprise: 'reprise en main et garde-fous', temoin: 'le témoin passe en tangage', divers: 'refus, effets, cadence', guide: 'directeur de vol', europe: 'en Europe : route, piste et approche' };
  const muets = Object.keys(SCENARIOS).filter(k => !TITRES[k]); if (muets.length) check('chaque scénario a son titre, sans quoi ses échecs ne se verraient pas', false, muets.join(', '));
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
