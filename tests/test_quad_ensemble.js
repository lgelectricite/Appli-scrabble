/*
 * Crampons, à plusieurs : le réseau et le calcul (js/sim/quad-ensemble.js, docs/JEU-QUAD.md § 8.3), de deux à sept téléphones.
 *   node tests/test_quad_ensemble.js            tout (moins de 40 s, machine chargée comprise)
 *   node tests/test_quad_ensemble.js course zone      ces parties-là seulement (DUREES=1 : ce que dure chacune ; GRAINE=7 : un autre tirage du réseau)
 *
 * Chaque téléphone simulé a son js/online.js et son js/sim/quad-ensemble.js, son horloge (fausse de plusieurs minutes, et qui dérive) et son réseau (latence, gigue, coupures, messages perdus).
 * Le relais est le VRAI (relay/src/index.js, par tests/relais-local.js). Le temps est simulé : une minute à six dure une ou deux secondes, et le résultat ne dépend jamais de la vitesse de la machine.
 *
 * AUCUN essai ne joint le relais de l’appli, qui sert à toute une famille : chaque téléphone reçoit l’adresse locale avant son premier message, on la vérifie, et sa fausse socket refuse toute autre adresse.
 */
'use strict';
const path = require('path'), fs = require('fs'), Module = require('module'), EventEmitter = require('events');
const RACINE = path.join(__dirname, '..'), PORT = 8831;
const { demarrer } = require('./relais-local.js');

/* ================================================================== le temps simulé */
const VRAI = { now: Date.now, setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, setInterval: global.setInterval, clearInterval: global.clearInterval };
const EPOQUE = 1.78e12;
let temps = 0, rang = 0, touche = false; /* ms écoulées ; le relais a du travail */
const tas = [];

function avant(a, b) { return a.t < b.t || a.t === b.t && a.n < b.n; }
function poser(t, f) {
  const e = { t: t, n: ++rang, f: f, mort: false }; let i = tas.length;
  tas.push(e);
  while (i > 0) { const p = i - 1 >> 1; if (!avant(e, tas[p])) break; tas[i] = tas[p]; i = p; }
  tas[i] = e; return e;
}
function oter() {
  const r = tas[0], e = tas.pop(), n = tas.length; let i = 0;
  if (n) { for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && avant(tas[k + 1], tas[k])) k++; if (!avant(tas[k], e)) break; tas[i] = tas[k]; i = k; } tas[i] = e; }
  return r;
}
function repeter(ms, f) { const r = { mort: false }; (function encore() { r.e = poser(temps + ms, () => { if (r.mort) return; encore(); f(); }); })(); return r; }

/* pendant la simulation, le relais (qui tourne dans ce programme-ci) vit lui aussi dans le temps simulé */
function simuler() {
  Date.now = () => EPOQUE + temps;
  global.setTimeout = (f, ms) => poser(temps + Math.max(0, ms || 0), f); global.clearTimeout = (e) => { if (e) e.mort = true; };
  global.setInterval = (f, ms) => repeter(ms, f); global.clearInterval = global.clearTimeout;
}
function reel() { Date.now = VRAI.now; global.setTimeout = VRAI.setTimeout; global.clearTimeout = VRAI.clearTimeout; global.setInterval = VRAI.setInterval; global.clearInterval = VRAI.clearInterval; }

let relais = null;
async function jusqua(t) {
  while (tas.length && tas[0].t <= t) {
    const e = oter(); if (e.mort) continue;
    temps = Math.max(temps, e.t); e.f();
    if (touche) { touche = false; for (const s of relais.salons.values()) await s.file; }
  }
  temps = Math.max(temps, t);
}
function passer(ms) { return jusqua(temps + ms); }
/* on attend que ce soit vrai, au plus max ms ; rend le temps passé, ou −1 */
async function attendre(cond, max) { const t0 = temps; while (!cond()) { if (temps - t0 >= max) return -1; await passer(10); } return temps - t0; }

/* un hasard qui se répète à l’identique */
function des(graine) { let a = graine >>> 0; return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ================================================================== le relais, dans la mémoire */
class Prise extends EventEmitter {                       /* le bout de la connexion que tient le relais */
  constructor(fil) { super(); this.fil = fil; this.readyState = 1; }
  send(txt) { const f = this.fil; if (this.readyState === 1) f.tel.descendre(f, txt); }
  close(code) { if (this.readyState !== 1) return; this.readyState = 3; this.fil.tel.descendre(this.fil, null, code || 1000); poser(temps, () => { touche = true; this.emit('close', code || 1000); }); }
  terminate() { this.perdue(1006); }
  perdue(code) { if (this.readyState !== 1) return; this.readyState = 3; touche = true; this.emit('close', code); }
}
class Serveur extends EventEmitter { constructor() { super(); this.clients = new Set(); Serveur.dernier = this; } close(f) { if (f) f(); } }

/* le port d’essai, ou un autre si quelqu’un l’occupe déjà (deux essais lancés ensemble) */
function portLibre(port) { return new Promise((ok) => { const s = require('net').createServer(); s.once('error', () => ok(0)); s.listen(port, '127.0.0.1', () => s.close(() => ok(port))); }); }
async function ouvrirRelais(opts) {
  const charge = Module._load;
  Module._load = function (nom) { return nom === 'ws' ? { WebSocketServer: Serveur } : charge.apply(this, arguments); };
  try { relais = await demarrer(await portLibre(+(process.env.PORT_ESSAI || PORT)), opts); } finally { Module._load = charge; }
  relais.prises = Serveur.dernier;
  return relais;
}

/* ================================================================== un téléphone */
const CODE = ['js/online.js', 'js/sim/quad-ensemble.js'].map((f) => fs.readFileSync(path.join(RACINE, f), 'utf8') + '\n//# sourceURL=' + f + '\n').join('\n;\n');
const charger = new Function('window', 'self', 'globalThis', 'document', 'localStorage', 'performance', 'Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'WebSocket', 'module', 'console', CODE);
const interdites = [], plaintes = [];
let graine = +process.env.GRAINE || 1;      /* un autre tirage du réseau : GRAINE=7 node tests/test_quad_ensemble.js */

class Telephone {
  /* o : { decalage (ms), derive (ppm), latence, gigue (ms, d’un téléphone au relais), physique } */
  constructor(o) {
    this.o = o = Object.assign({ decalage: 0, derive: 0, latence: 40, gigue: 20 }, o);
    this.hasard = des(graine++ * 7919); this.cadence = 1 + o.derive * 1e-6; this.magasin = {}; this.dormi = this.reprise = 0; this.dort = this.gele = false; this.phase = this.hasard() * 16;
    this.fils = new Set(); this.actifs = new Set(); this.haut = this.bas = 0; this.envois = []; this.octets = 0; this.recus = 0;
    this.perte = this.double = this.desordre = 0; this.coupe = this.muet = this.bloque = false; this.filtre = null;
    this.page();
  }
  date() { return EPOQUE + this.o.decalage + temps * this.cadence; }
  chrono() { return 5000 + this.phase + (temps - this.dormi - (this.dort && !this.gele ? temps - this.dort : 0)) * this.cadence; }
  minuterie(ms, f, r) {
    const e = { mort: false, r: r, t: 0 }; this.actifs.add(e);
    const arme = () => { e.e = poser(temps + Math.max(0, ms || 0) / this.cadence, () => { if (e.mort) return; if (this.dort) { this.reveils.push(e); return; } tourne(); }); }, tourne = e.tourne = () => { if (r) arme(); else { e.mort = true; this.actifs.delete(e); } f(); };
    arme(); return e;
  }
  /* une page neuve : les scripts, dans un monde à eux */
  page() {
    const tel = this, ecouteurs = this.ecouteurs = [];
    const root = this.root = {
      crypto: { getRandomValues: (t) => { for (let i = 0; i < t.length; i++) t[i] = Math.floor(tel.hasard() * 4294967296); return t; } },
      localStorage: { getItem: (k) => k in tel.magasin ? tel.magasin[k] : null, setItem: (k, v) => { tel.magasin[k] = String(v); }, removeItem: (k) => { delete tel.magasin[k]; } },
      performance: { now: () => tel.chrono() }, console: { error: (e) => plaintes.push(e && e.stack || String(e)), log() {}, warn() {} },
      addEventListener: (n, f) => ecouteurs.push([n, f]), removeEventListener: (n, f) => { const i = ecouteurs.findIndex((e) => e[0] === n && e[1] === f); if (i !== -1) ecouteurs.splice(i, 1); }
    };
    root.document = { visibilityState: 'visible', addEventListener: root.addEventListener, removeEventListener: root.removeEventListener };
    root.WebSocket = class extends Fil { constructor(url) { super(tel, url); } };
    this.reveils = [];
    const oublie = (e) => { if (e) { e.mort = true; tel.actifs.delete(e); } };
    charger(root, root, root, root.document, root.localStorage, root.performance, { now: () => tel.date() }, (f, ms) => tel.minuterie(ms, f, false), oublie, (f, ms) => tel.minuterie(ms, f, true), oublie, root.WebSocket, undefined, root.console);
    this.GG = root.GG; if (this.o.physique) this.GG.sim.quadPhysique = this.o.physique;
    this.GG.Online.setServeur(relais.url);
    if (this.GG.Online.serveur() !== relais.url) throw new Error('ce téléphone ne vise pas le relais d’essai : ' + this.GG.Online.serveur());
  }
  /* la page se recharge : tout ce qu’elle faisait s’arrête net */
  recharger() { this.fils.forEach((f) => { f.onclose = null; f.casser(); }); this.actifs.forEach((e) => { e.mort = true; }); this.actifs.clear(); this.E = null; this.images = null; this.page(); }
  /* en veille : plus rien ne tourne, le chronomètre s’arrête, la date continue */
  dormir() { this.dort = temps || 0.001; }
  reveiller() { this.dormi += temps - this.dort; this.dort = false; const l = this.reveils; this.reveils = []; l.forEach((e) => { if (!e.mort) e.tourne(); }); this.ecouteurs.forEach((e) => { if (e[0] === 'visibilitychange') e[1](); }); }

  /* il se fige ms millisecondes : ni image, ni message lu, mais le chronomètre court. Le jeu ne rattrape ensuite qu’un dixième de seconde (js/sim/ecran.js) : sa machine n’a pas avancé pendant le reste */
  figer(ms) { this.dort = temps; this.gele = true; poser(temps + ms, () => { this.dort = this.gele = false; this.reprise = 0.1; const l = this.reveils; this.reveils = []; l.forEach((e) => { if (!e.mort) e.tourne(); }); }); }
  /* son image seule s’arrête ms millisecondes, la carte graphique est débordée : minuteries et messages continuent */
  bloquer(ms) { this.bloque = true; poser(temps + ms, () => { this.bloque = false; this.reprise = 0.1; }); }

  delai() { return this.o.latence + this.hasard() * this.o.gigue; }
  sort(txt) { return typeof txt === 'string' && txt.charAt(0) === '{' && txt.indexOf('"sys"') === -1; }        /* un message entre joueurs : lui seul peut se perdre dans nos essais */
  abime(f) { const n = this.hasard() < this.perte ? 0 : this.hasard() < this.double ? 2 : 1; for (let i = 0; i < n; i++) f(); }
  monter(fil, f, txt) {
    if (this.muet || fil.mort) return;
    const parti = () => { const t = temps + this.delai(); if (this.desordre) poser(t + this.hasard() * this.desordre, f); else { this.haut = Math.max(this.haut + 0.01, t); poser(this.haut, f); } };
    if (this.sort(txt)) this.abime(parti); else { this.haut = Math.max(this.haut + 0.01, temps + this.delai()); poser(this.haut, f); }
  }
  descendre(fil, txt, code) {
    if (this.muet || fil.mort) return;
    const f = () => { if (fil.readyState > 1 || fil.mort) return; if (txt === null) { fil.fin(code); return; } this.recus++; if (this.dort) { this.reveils.push({ tourne: f }); return; } if (fil.onmessage) fil.onmessage({ data: txt }); };
    const parti = () => { const t = temps + this.delai(); if (this.desordre && txt !== null) poser(t + this.hasard() * this.desordre, f); else { this.bas = Math.max(this.bas + 0.01, t); poser(this.bas, f); } };
    if (this.sort(txt)) this.abime(parti); else { this.bas = Math.max(this.bas + 0.01, temps + this.delai()); poser(this.bas, f); }
  }
  /* réseau coupé net (les deux bouts le savent) ; en silence : personne n’en sait rien */
  couper(silence) { if (silence) { this.muet = true; return; } this.coupe = true; this.fils.forEach((f) => f.casser()); }
  retablir() { this.coupe = this.muet = false; }
  /* du wifi à la 4G : la connexion ouverte est morte, personne ne le sait ; une neuve marcherait tout de suite */
  changerDeReseau() { this.fils.forEach((f) => { f.mort = true; }); }

  creer(o) { this.dits = []; this.E = this.GG.sim.quadEnsemble.creer(o); this.E.sur((g, id, d) => { this.dits.push([g, id, d, temps]); if (this.quand) this.quand(g, id, d); }); return this.E; }
  entendu(g, id) { return this.dits.filter((d) => d[0] === g && (id === undefined || d[1] === id)); }
  /* f à chaque image, soixante fois par seconde, chacun à son rythme */
  tourner(f, ips) { const dt = 1 / (ips || 60), r = this.images = repeter(1000 * dt, () => { if (this.dort || this.bloque || this.images !== r) return; const d = this.reprise || dt; this.reprise = 0; f(d); }); r.mort = false; }
  /* le plus de messages partis en dix secondes, n’importe lesquelles */
  pointe() { let m = 0, i = 0; const l = this.envois; for (let k = 0; k < l.length; k++) { while (l[k] - l[i] > 10000) i++; m = Math.max(m, k - i + 1); } return m; }
}

/* la prise du téléphone : ce que le navigateur appelle WebSocket */
class Fil {
  constructor(tel, url) {
    if (url.indexOf(relais.url + '/salon/') !== 0 || new URL(url).hostname !== '127.0.0.1') { interdites.push(url); throw new Error('adresse interdite : ' + url); }
    this.tel = tel; this.readyState = 0; this.onopen = this.onmessage = this.onclose = this.onerror = null; tel.fils.add(this);
    if (tel.coupe) { poser(temps + 30, () => this.fin(1006)); return; }
    const prise = this.prise = new Prise(this), chemin = url.slice(relais.url.length);
    tel.monter(this, () => { if (this.readyState > 1) return; relais.prises.emit('connection', prise, { url: chemin }); touche = true; });
    tel.monter(this, () => { if (!tel.muet) { tel.bas = Math.max(tel.bas + 0.01, temps); this.ouvrir(); } });
  }
  ouvrir() { if (this.readyState === 0) { this.readyState = 1; if (this.onopen) this.onopen({}); } }
  send(txt) { if (this.readyState !== 1) throw new Error('fermée'); const t = this.tel; if (txt !== 'ping') { t.envois.push(temps); t.octets += txt.length; } if (t.filtre && (txt = t.filtre(txt)) === null) return; t.monter(this, () => { if (this.prise.readyState === 1) { touche = true; this.prise.emit('message', txt); } }, txt); }
  close(code) { if (this.readyState > 1) return; const p = this.prise; this.readyState = 3; this.tel.fils.delete(this); if (p) this.tel.monter(this, () => p.perdue(code || 1005)); }
  casser() { const p = this.prise; if (p) poser(temps + 50, () => p.perdue(1006)); this.fin(1006); }
  fin(code) { if (this.readyState > 1) return; this.readyState = 3; this.tel.fils.delete(this); if (this.onclose) this.onclose({ code: code }); }
}

/* un salon ouvert, et tout le monde dedans. l : des options de téléphone, l’hôte d’abord ; { T: [téléphones], code } */
async function salon(l, reglages) {
  const noms = ['Anna', 'Basile', 'Chloé', 'Denis', 'Elsa', 'Fanny', 'Gaspard'], machines = ['sanglier', 'grillon', 'sauterelle', 'tarasque'], T = l.map((o) => new Telephone(o));
  T[0].creer({ role: 'h', nom: noms[0], vehicule: l[0].vehicule || machines[0], couleur: '#aa3322' }); if (reglages) T[0].E.regler(reglages);
  await attendre(() => T[0].E.code, 3000);
  for (let i = 1; i < T.length; i++) { T[i].creer({ role: 'g', code: T[0].E.code, nom: noms[i], vehicule: l[i].vehicule || machines[i % 4], couleur: '#2244' + (10 + i) }); await attendre(() => T[i].E.etat !== 'ouvre', 5000); }
  return { T: T, code: T[0].E.code };
}

/* ce qu’un véhicule a vraiment fait, image par image, daté par le téléphone qui le conduit ; et ce qu’un autre en montre, comparé */
class Trace {
  constructor() { this.h = []; this.p = []; }
  noter(h, v) { this.h.push(h); this.p.push([v.x, v.y, v.z, v.q.x, v.q.y, v.q.z, v.q.w]); if (this.h.length > 4000) { this.h.splice(0, 1000); this.p.splice(0, 1000); } }
  a(h) {
    const l = this.h; let i = 0, j = l.length - 1; if (j < 1 || h < l[0] || h > l[j]) return null;
    while (j - i > 1) { const m = i + j >> 1; if (l[m] <= h) i = m; else j = m; }
    const u = (h - l[i]) / (l[j] - l[i]), a = this.p[i], b = this.p[j], r = [0, 0, 0, 0, 0, 0, 0], s = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
    for (let k = 0; k < 7; k++) r[k] = a[k] + ((k > 2 ? s : 1) * b[k] - a[k]) * u;
    const n = Math.hypot(r[3], r[4], r[5], r[6]); for (let k = 3; k < 7; k++) r[k] /= n; return r;
  }
  /* { p : écart en mètres, a : en degrés } */
  ecart(h, w) { const r = this.a(h); return r && { p: Math.hypot(w.x - r[0], w.y - r[1], w.z - r[2]), a: 2 * Math.acos(Math.min(1, Math.abs(w.q.x * r[3] + w.q.y * r[4] + w.q.z * r[5] + w.q.w * r[6]))) * 57.2958 }; }
}
function part(l, p) { l = l.slice().sort((a, b) => a - b); return l.length ? l[Math.min(l.length - 1, Math.floor(p * l.length))] : NaN; }

module.exports = { ouvrirRelais, simuler, reel, jusqua, passer, attendre, poser, repeter, des, Telephone, salon, Trace, part, interdites, plaintes, temps: () => temps, EPOQUE, RACINE, PORT, relais: () => relais };

/* ================================================================== les essais */
if (require.main === module) {
  const DEPART = VRAI.now(), SEULES = process.argv.slice(2), PARTIES = [], restes = [], vm = require('vm');
  let ok = 0, rates = 0;
  function check(n, c, e) { if (c) ok++; else rates++; console.log((c ? '  OK  ' : '  FAIL ') + n + (e !== undefined && e !== '' ? '  [' + e + ']' : '')); }
  function partie(nom, titre, f) { PARTIES.push([nom, titre, f]); }
  function f1(x) { return x.toFixed(1).replace('.', ','); }
  function f2(x) { return x.toFixed(2).replace('.', ','); }
  function copie(o) { return JSON.parse(JSON.stringify(o)); }
  const pire = (l) => l.reduce((a, b) => Math.max(a, b), 0);
  const QS = require('../js/sim/quad-sol.js'), QP = require('../js/sim/quad-physique.js'), QE = require('../js/sim/quad-ensemble.js'), NAT = QS.N;

  /* une sortie entière : on ouvre, on joue, on quitte ; ce qui traîne ensuite (minuterie, socket, écouteur) est compté dans restes */
  async function sortie(l, reglages, f) {
    const r = await ouvrirRelais(); simuler();
    try { const s = await salon(l, reglages); await passer(600); await f(s.T, s.code); await fermer(s.T); } finally { reel(); await r.arreter(); }
  }
  async function fermer(T) {
    T.forEach((t) => { t.images = null; if (t.dort) t.reveiller(); t.retablir(); t.perte = t.double = t.desordre = 0; if (t.E) t.E.quitter(); });
    await passer(700); T.forEach((t) => { restes.push(t.actifs.size + t.fils.size + (t.ecouteurs.length - 2)); });      /* les deux écouteurs de js/online.js, posés à son chargement, sont à lui */
  }
  /* sur la socket du téléphone, sans passer par notre module : un tricheur, ou une appli devenue folle */
  Telephone.prototype.brut = function (d) { const f = [...this.fils].filter((x) => x.readyState === 1)[0]; if (f) f.send(typeof d === 'string' ? d : JSON.stringify(this.E.role === 'h' ? { a: '*', d: d } : { d: d })); };
  Telephone.prototype.lui = function (id) { return this.E.joueurs.filter((j) => j.id === id)[0]; };

  /* une machine sans physique, qui roule à plat où on lui dit : pour tout ce qui ne juge pas la conduite */
  class Engin {
    constructor(id, x, z, cap) {
      this.id = id; this.x = x; this.y = 0.5; this.z = z; this.cap = cap || 0; this.q = { x: 0, y: 0, z: 0, w: 1 }; this.v = { x: 0, y: 0, z: 0 }; this.w = { x: 0, y: 0, z: 0 }; this.roues = [];
      for (let i = 0; i < 4; i++) this.roues.push({ course: 0, braquage: 0, omega: 0, contact: true, enfonce: 0 });
      this.moteur = { tours: 1500, charge: 0, marche: true }; this.pilote = { avant: 0, cote: 0, debout: 0, appui: 0, ejecte: false, apied: 0 }; this.boite = { rapport: 'H' }; this.transmission = { mode: '2rm' }; this.treuil = null; this.freins = this.racle = this.air = this.retourne = 0;
      this.avance(0, 0, 0);
    }
    avance(dt, vitesse, virage) {
      this.cap += virage * dt; const a = -this.cap, s = Math.sin(this.cap), c = Math.cos(this.cap); this.q.y = Math.sin(a / 2); this.q.w = Math.cos(a / 2);
      this.v.x = vitesse * s; this.v.z = -vitesse * c; this.w.y = -virage; this.x += this.v.x * dt; this.z += this.v.z * dt; this.roues.forEach((r) => { r.omega = vitesse / 0.33; });
      return this;
    }
  }
  /* tout le monde dehors, chacun sur son cercle, chacun regarde les autres, à trente images par seconde, comme un iPhone qui ménage sa batterie ; t.trace : où il est passé ; u.vus[id] : ce que u en montre */
  function rouler(T, o) {
    o = o || {};
    T.forEach((t, i) => {
      t.v = new Engin(t.lui(t.E.moi).vehicule, 12 * i, (i % 2) * 8, 0.3 * i); t.trace = new Trace(); t.vus = {}; t.ecarts = []; t.recul = 0; const av = {};
      t.tourner((dt) => {
        if (t.fige) { if (t.fige === 'ecran') t.E.envoyer(t.v); return; }
        const s = temps / 1000, vit = t.arrete ? 0 : (o.vitesse || 8) * (0.8 + 0.2 * Math.sin(s / 3 + i)); t.v.avance(dt, vit, t.arrete ? 0 : (o.virage || 0.25) * Math.sin(s / 2 + 2 * i));
        t.E.envoyer(t.v); t.trace.noter(t.E.heure(), t.v);
        t.E.joueurs.forEach((j) => {
          if (j.id === t.E.moi) return; const w = t.vus[j.id] = t.E.lire(j.id, t.vus[j.id]), u = T.filter((x) => x.E && x.E.moi === j.id)[0];
          t.regards = (t.regards || 0) + 1; if (w.present > 0.9) t.montre = (t.montre || 0) + 1; if (w.present > 0.3) t.ombre = (t.ombre || 0) + 1;      /* bien là ; ou au moins son ombre pâle */
          if (![w.x, w.y, w.z, w.q.x, w.q.w, w.v.x, w.vitesse, w.present, w.roues[0].omega, w.roues[3].angle].every(Number.isFinite)) t.faux = (t.faux || 0) + 1;
          if (u && u.trace && w.present > 0.9 && j.nouvelles > 0.9) { const e = u.trace.ecart(t.E.heure() - j.retard, w); if (e) t.ecarts.push(e.p); }
          const a = av[j.id]; if (a && a.p > 0.9 && w.present > 0.9) { const d = (w.x - a.x) * w.v.x + (w.z - a.z) * w.v.z; if (d < 0) t.recul = Math.max(t.recul, -d / Math.max(0.1, Math.hypot(w.v.x, w.v.z))); } av[j.id] = { x: w.x, z: w.z, p: w.present };
        });
      }, 30);
    });
  }
  async function dehors(T, portes) { T[0].E.partir(); await passer(400); T.forEach((t) => t.E.place(portes)); await passer(300); }

  /* ---------------------------------------------------------------- 1. le fichier */
  partie('fichier', 'Le fichier', async () => {
    const src = fs.readFileSync(path.join(RACINE, 'js/sim/quad-ensemble.js'), 'utf8'), nu = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/(?:[^\/\\\n]|\\.)+\/[gi]*(?=[.,)])/g, '0').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
    check('du JavaScript que tout iPhone lit : ni flèche, ni let, ni gabarit, ni classe', !/=>|`|\b(let|const|class|async|await|import|export)\b/.test(nu), (nu.match(/=>|`|\b(let|const|class|async|await|import|export)\b/) || [''])[0]);
    check('ni écran, ni THREE', !/\bdocument\b|THREE|innerHTML|requestAnimationFrame/.test(nu));
    check('aucune adresse : seul js/online.js connaît le relais', !/https?:|wss?:|workers/.test(src));
    const monde = vm.createContext({ console: console, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} });
    vm.runInContext(fs.readFileSync(path.join(RACINE, 'js/online.js'), 'utf8') + ';' + src, monde);
    check('il se charge seul, avec js/online.js : le salon s’ouvre avant la 3D', vm.runInContext('typeof (this.GG || self.GG).sim.quadEnsemble.creer', monde) === 'function');
    const charge = require('../js/sim/charge.js');
    check('déclaré avec le jeu, avant quad-jeu, et dans les fichiers légers du service worker', charge._SCRIPTS.quad.indexOf('quad-ensemble') > 0 && charge._SCRIPTS.quad.indexOf('quad-ensemble') < charge._SCRIPTS.quad.indexOf('quad-jeu') && /'js\/sim\/quad-ensemble\.js'/.test(fs.readFileSync(path.join(RACINE, 'sw.js'), 'utf8')));
    const m = src.match(/MACHINES = \{([^}]*)\}/)[1].match(/[a-z]+(?=:)/g).sort().join();
    check('il connaît les mêmes machines que la physique (une de plus ? MACHINES et VERSION)', m === Object.keys(QP.VEHICULES).sort().join(), m);
    check('moins de 131 ko', src.length < 131000, Math.round(src.length / 1000) + ' ko');
  });

  /* ---------------------------------------------------------------- 2. l’état d’un véhicule */
  partie('etat', 'L’état d’un véhicule, en octets', async () => {
    const e = QE._etat, B = new Uint8Array(64), C = new Uint8Array(64), A = new Float64Array(e.N), D = new Float64Array(e.N), h = des(5), m = { p: 0, a: 0, v: 0, w: 0, t: 0, roue: 0 }, S = QS.essai({ nature: () => NAT.terre, hauteur: (x, z) => 0.3 * Math.sin(x / 3) * Math.cos(z / 4) });
    let longueurs = {}, textes = {}, faux = 0, n, i, k;
    const ids = Object.keys(QP.VEHICULES), v = ids.map((id) => { const x = QP.creer(id, S, { x: 40, z: -60, cap: 70 }); for (i = 0; i < 6; i++) QP.pas(x, ordres({ gaz: 0.6, direction: 0.4 }), 1 / 60); return x; });
    for (k = 0; k < 1200; k++) {
      const x = v[k % 4], heure = 1.78e12 + h() * 1e9, K = x._s.K, q = [h() - 0.5, h() - 0.5, h() - 0.5, h() - 0.5], l = Math.hypot(...q);
      x.x = (h() - 0.5) * 60000; x.y = h() * 1500; x.z = (h() - 0.5) * 60000; x.q.x = q[0] / l; x.q.y = q[1] / l; x.q.z = q[2] / l; x.q.w = q[3] / l; x.v.x = (h() - 0.5) * 60; x.v.y = (h() - 0.5) * 20; x.v.z = (h() - 0.5) * 60; x.w.x = (h() - 0.5) * 12; x.w.y = (h() - 0.5) * 6; x.w.z = (h() - 0.5) * 12;
      x.feux = h() < 0.5; x.klaxon = h() < 0.5; x.plante = h() < 0.5; x.treuil = k % 5 ? null : { x: x.x + 20 * (h() - 0.5), y: x.y + 2, z: x.z - 10, sens: 1, tendu: true, cable: 20 * h(), force: 9000 * h() };
      for (i = 0; i < 4; i++) { x.roues[i].course = K.bas[i] + h() * (K.haut[i] - K.bas[i]); x.roues[i].omega = (h() - 0.2) * 60; x.roues[i].contact = h() < 0.7; }
      e.verite(x, heure, K, A); A[47] = (h() - 0.5) * 24; A[48] = (h() - 0.5) * 24; A[49] = Math.floor(h() * 32); n = e.ecrire(A, B); const t = e.versTexte(B, n); longueurs[n] = 1; textes[t.length] = 1;
      if (e.versOctets(t, C) !== n || !e.lireOctets(C, n, heure + (h() - 0.5) * 8000, D)) { faux++; continue; }
      m.t = Math.max(m.t, Math.abs(D[0] - heure)); m.p = Math.max(m.p, Math.hypot(D[1] - A[1], D[2] - A[2], D[3] - A[3])); m.a = Math.max(m.a, 114.6 * Math.acos(Math.min(1, Math.abs(D[4] * A[4] + D[5] * A[5] + D[6] * A[6] + D[7] * A[7]))));
      for (i = 8; i < 11; i++) m.v = Math.max(m.v, Math.abs(D[i] - A[i])); for (i = 11; i < 14; i++) m.w = Math.max(m.w, Math.abs(D[i] - A[i])); for (i = 15; i < 19; i++) m.roue = Math.max(m.roue, Math.abs(D[i] - A[i]));
      if (((D[35] ^ A[35]) & 63) || D[36] !== A[36] || D[37] !== A[37] || D[49] !== A[49] || D[50] !== +x.plante || Math.abs(D[47] - A[47]) + Math.abs(D[48] - A[48]) > 0.11) faux++;
    }
    check('53 octets, 63 avec un treuil (71 ou 84 lettres)', !faux && Object.keys(longueurs).join() === '53,63' && Object.keys(textes).join() === '71,84', faux + ' faux sur 1 200');
    check('relu au centimètre, au centième de degré, à la fraction de milliseconde', m.p < 0.006 && m.a < 0.02 && m.v < 0.002 && m.w < 0.001 && m.t < 0.2 && m.roue < 0.0015, f1(m.p * 1000) + ' mm, ' + m.a.toFixed(3) + '°, ' + f1(m.v * 1000) + ' mm/s, ' + m.t.toFixed(2) + ' ms, roue ' + f1(m.roue * 1000) + ' mm');
    /* n’importe quoi : refusé, ou lu sans rien d’infini */
    let lus = 0, fous = 0; const lettres = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (k = 0; k < 900; k++) { let t = ''; const l = k % 3 ? (k % 2 ? 71 : 84) : Math.floor(h() * 90); for (i = 0; i < l; i++) t += lettres[Math.floor(h() * 64)]; n = e.versOctets(t, C); if (n && e.lireOctets(C, n, 1.78e12, D)) { lus++; for (i = 0; i < e.N; i++) if (!Number.isFinite(D[i])) fous++; } }
    check('des lettres au hasard ne donnent jamais un nombre infini', !fous, lus + ' lisibles sur 900');
    check('ce qui n’est pas un état est refusé', [null, 12, {}, [], '', 'é'.repeat(71), ' '.repeat(84), 'A'.repeat(70), 'A'.repeat(100000), 'A'.repeat(70) + '\u0000'].every((x) => e.versOctets(x, C) === 0));
  });

  /* ---------------------------------------------------------------- 3. l’heure commune */
  partie('heure', 'L’heure commune', async () => {
    for (const [nom, latence, gigue] of [['40 à 60 ms jusqu’au relais', 40, 20], ['80 à 120 ms', 80, 40]]) await sortie([{ latence, gigue }, { decalage: 7 * 60000, derive: 40, latence, gigue }, { decalage: -183 * 60000, derive: -40, latence, gigue }], null, async (T) => {
      const e = [[], []], saut = [0, 0], avant = [0, 0]; let recul = 0; await passer(1400);
      const suivi = repeter(1000 / 60, () => { const h = T[0].E.heure(); [1, 2].forEach((i) => { const x = T[i].E.heure(), k = i - 1; if (avant[k]) { saut[k] = Math.max(saut[k], Math.abs(x - avant[k] - 1000 / 60)); if (x < avant[k]) recul++; } avant[k] = x; e[k].push(Math.abs(x - h)); }); });
      await passer(90000); suivi.mort = true;
      check(nom + ' : juste à 15 ms près dès la deuxième seconde, pendant une minute et demie, montres fausses de 7 min et de 3 h', pire(e[0]) < 15 && pire(e[1]) < 15, 'au pire ' + f1(pire(e[0])) + ' et ' + f1(pire(e[1])) + ' ms, le plus souvent moins de ' + f1(Math.max(part(e[0], 0.95), part(e[1], 0.95))));
      check('… sans saut ni retour en arrière', !recul && pire(saut) < 2, 'une image de 16,7 ms en dure ' + f1(16.67 + pire(saut)) + ' au plus');
      if (latence > 40) {                                                       /* il dort une minute dans une poche, puis revient */
        T[1].dormir(); await passer(60000); T[1].reveiller(); await passer(1500);
        check('après une minute de veille, l’heure est juste en moins de 1,5 s', Math.abs(T[1].E.heure() - T[0].E.heure()) < 15, f1(Math.abs(T[1].E.heure() - T[0].E.heure())) + ' ms');
      }
    });
  });

  /* ---------------------------------------------------------------- 4. le salon */
  partie('salon', 'Le salon', async () => {
    await sortie([{}, { decalage: 5 * 60000 }, { decalage: -11 * 60000 }], null, async (T, code) => {
      const [a, b, c] = T, vu = (g) => T.map((t) => JSON.stringify(t.E.joueurs.map(g))), pareil = (g) => { const l = vu(g); return l.every((x) => x === l[0]); };
      check('un code à six caractères, tout le monde au même salon', /^[A-HJ-NP-Z2-9]{6}$/.test(code) && T.every((t) => t.E.etat === 'salon' && t.E.code === code && t.E.joueurs.length === 3));
      check('chacun sait qui il est, dans le même ordre partout', a.E.moi === 'h' && b.E.moi === 'j1' && c.E.moi === 'j2' && pareil((j) => [j.id, j.nom, j.vehicule, j.couleur, j.casque, j.hote, j.la]) && T.every((t) => t.E.joueurs.filter((j) => j.moi)[0].id === t.E.moi));
      check('un casque chacun, le même sur tous les téléphones', a.E.joueurs.map((j) => j.casque).join() === '0,1,2');
      check('l’arrivée des autres est annoncée', a.entendu('entre').map((d) => d[1]).join() === 'j1,j2' && b.entendu('entre').map((d) => d[1]).join() === 'j2' && b.entendu('pret').length === 1 && b.entendu('pret')[0][2] === code);
      const o = a.lui('j1');
      b.E.presenter({ nom: 'anna', vehicule: 'tarasque', couleur: '#00FF11' }); c.brut({ t: 'moi', f: Object.assign({}, { m: 900, n: '<img src=x onerror=alert(1)>\u202e\u0000', v: '__proto__', c: 'red;}', p: 1, k: 50, d: 0, o: 0 }) }); await passer(500);
      check('deux fois le même prénom : le second prend un numéro', pareil((j) => j.nom) && a.lui('j1').nom === 'anna 2', a.E.joueurs.map((j) => j.nom).join(', '));
      check('machine et couleur changées, vues par tous', T.every((t) => t.lui('j1').vehicule === 'tarasque' && t.lui('j1').couleur === '#00ff11'));
      check('un nom, une machine, une couleur piégés sont nettoyés chez l’hôte', !/[<>\u202e\u0000]/.test(a.lui('j2').nom) && a.lui('j2').nom.length <= 14 && a.lui('j2').vehicule === 'sauterelle' && /^#[0-9a-f]{6}$/.test(a.lui('j2').couleur), a.lui('j2').nom);
      check('chacun garde le même objet d’un cliché à l’autre', a.lui('j1') === o);
      check('seul l’hôte règle et donne le départ', b.E.regler({ carte: 'esteron' }) === false && b.E.partir() === false && a.E.reglages.carte === 'barnabe');
      a.E.regler({ carte: 'esteron', jeu: 'course', parcours: 'speciale-esteron', heure: 99, meteo: '<b>', depart: 'pont' }); await passer(400);
      check('les réglages arrivent partout, bornés', T.every((t) => JSON.stringify(t.E.reglages) === '{"carte":"esteron","heure":24,"meteo":"beau","jeu":"course","parcours":"speciale-esteron","depart":"pont"}') && b.entendu('reglages').length >= 1, JSON.stringify(b.E.reglages));
      const n0 = b.envois.length, n1 = a.envois.length; for (let i = 1; i < 100; i++) { b.E.pret(false, i / 100); await passer(20); } b.E.pret(true, 1); await passer(500);
      check('un téléchargement qui avance : tous le voient, sans noyer le réseau', T.every((t) => t.lui('j1').charge === 1 && t.lui('j1').pret) && b.envois.length - n0 < 9 && a.envois.length - n1 < 14, (b.envois.length - n0) + ' messages de l’invité, ' + (a.envois.length - n1) + ' de l’hôte, en 2,5 s');
      T.forEach((t) => { t.dits.length = 0; }); let partis = 0; for (let i = 0; i < 60; i++) { if (b.E.dire('klaxon')) partis++; await passer(20); } a.E.dire('geste', { mot: 'salut', x: 1e300, y: NaN }); check('dire autre chose : rien ne part', b.E.dire('triche', 1) === false && c.E.dire('arrivee', { temps: 1 }) === false && c.E.dire('porte', 1) === false); await passer(400);
      check('huit coups de klaxon en une seconde et demie, pas soixante ; les autres les entendent, pas lui', partis === 8 && a.entendu('klaxon', 'j1').length === 8 && c.entendu('klaxon', 'j1').length === 8 && !b.entendu('klaxon').length, partis + ' partis');
      check('un geste arrive avec ses mots, bornés', c.entendu('geste', 'h').length === 1 && JSON.stringify(c.entendu('geste', 'h')[0][2]) === '{"mot":"salut","x":10000000}');
      c.E.quitter(); await passer(400);
      check('celui qui s’en va disparaît partout', a.E.joueurs.length === 2 && b.E.joueurs.length === 2 && b.entendu('sort', 'j2').length === 1 && c.E.etat === 'fini');
      a.E.quitter(); await passer(400);
      check('l’hôte ferme : une phrase le dit', b.E.etat === 'fini' && b.entendu('fin').length === 1 && b.E.mot === 'Anna a fermé la sortie.', b.E.mot);
    });
  });
  function ordres(o) { return Object.assign({ direction: 0, gaz: 0, freins: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: false }, o, o && o.mode === 'bloque' ? { blocageAr: true } : null); }

  /* ---------------------------------------------------------------- 5. qui frappe à la porte */
  partie('porte', 'Complet, mauvais code, autre jeu', async () => {
    await sortie([{}, {}, {}, {}, {}, {}], null, async (T, code) => {
      const a = T[0], entre = async (o, tel) => { const t = new Telephone(o || {}); T.push(t); t.creer(Object.assign({ role: 'g', code: code, nom: 'Gaspard', vehicule: 'grillon' }, tel)); await attendre(() => t.E.etat !== 'ouvre', 8000); return t; };
      check('six machines, six casques différents', a.E.joueurs.length === 6 && new Set(a.E.joueurs.map((j) => j.casque)).size === 6 && T.every((t) => t.E.joueurs.length === 6));
      let g = await entre(); await passer(1000);
      check('le septième est refusé d’une phrase, et raccroche', g.E.etat === 'fini' && /complète/.test(g.E.mot) && g.entendu('fin').length === 1 && a.E.joueurs.length === 6 && !g.fils.size, g.E.mot);
      const casque = T[3].E.joueurs[3].casque; T[3].E.quitter(); await passer(300); g = await entre(); await passer(300);
      check('une place se libère : il entre, avec le casque laissé et un numéro neuf', g.E.etat === 'salon' && g.E.moi === 'j6' && g.lui('j6').casque === casque && T[1].E.joueurs.length === 6, g.E.moi);
      T[4].couper(); await passer(5000); let h = await entre();
      check('une place perdue depuis cinq secondes est gardée', h.E.etat === 'fini'); await passer(18000); h = await entre();
      check('… et cédée au bout de vingt', h.E.etat === 'salon' && a.E.joueurs.length === 6 && !a.lui('j4'), a.E.joueurs.map((j) => j.id).join());
      T[4].retablir(); await passer(9000); check('celui qui revient trop tard l’apprend', T[4].E.etat === 'fini' && /complète/.test(T[4].E.mot), T[4].E.mot);

      h = await entre({}, { code: 'ZZZZZZ' }); check('un code inconnu : une phrase, tout de suite', h.E.etat === 'fini' && /Aucune partie sur ce code/.test(h.E.mot), h.E.mot);
      h = await entre({}, { code: 'ab' }); check('un code incomplet aussi', h.E.etat === 'fini' && /incomplet/.test(h.E.mot) && !h.actifs.size, h.E.mot);

      /* le salon commun de l’appli : un visiteur qui tape notre code, puis nous qui tapons le sien */
      const v = new Telephone({}), recus = []; T.push(v); let pair = null; const lien = v.GG.Online.rejoindre({ code: code, onPair: (p) => { pair = p; p.onOpen = () => p.send({ t: 'hello', name: 'Mamie' }); p.onMessage = (m) => recus.push(m); } }); await passer(1500);
      check('un visiteur du salon commun est éconduit d’une phrase qui dit où aller', recus.length === 1 && recus[0].t === 'adieu' && recus[0].refus === true && /Crampons/.test(recus[0].msg) && a.E.joueurs.length === 6, recus.length && recus[0].msg);
      for (let i = 0; i < 40; i++) pair.send({ t: 'hello', name: 'Mamie' }); await passer(1500); check('… et n’obtient pas quarante réponses s’il insiste quarante fois', recus.length < 6, recus.length + ' réponses'); lien.close();
      const c = new Telephone({}); T.push(c); let autre = '', dit = []; const salonCommun = c.GG.Online.heberger({ onPret: (x) => { autre = x; }, onPair: (p) => { p.onMessage = (m) => { dit.push(m.t); if (m.t === 'hello') { p.send({ t: 'siege', jeton: 'abc', nom: m.name, code: autre }); p.send({ t: 'lobby', names: [] }); } }; } }); await attendre(() => autre, 3000);
      h = await entre({}, { code: autre }); await passer(500);
      check('le code d’un autre jeu : on le dit, et l’on s’en va proprement', h.E.etat === 'fini' && /autre jeu/.test(h.E.mot) && dit.join() === 'hello,quitte' && !h.fils.size, h.E.mot); salonCommun.close();
      h = new Telephone({}); T.push(h); h.filtre = (x) => x.replace('"v":' + QE.VERSION, '"v":' + (QE.VERSION + 1)); T[5].E.quitter(); await passer(300); h.creer({ role: 'g', code: code, nom: 'Vieux' }); await attendre(() => h.E.etat !== 'ouvre', 5000);
      check('deux versions de l’appli : on le dit, plutôt que de rouler sur deux terrains différents', h.E.etat === 'fini' && /même version/.test(h.E.mot), h.E.mot);
    });
    await sortie([{}, {}], { carte: 'esterel' }, async (T, code) => {
      const [a, b] = T; a.E.quitter(); await passer(500); check('le salon fermé, l’invité est rendu', b.E.etat === 'fini');
      a.creer({ role: 'h', nom: 'Anna' }); await attendre(() => a.E.code, 3000); b.creer({ role: 'g', code: a.E.code, nom: 'Basile' }); await attendre(() => b.E.etat === 'salon', 3000);
      check('un second salon juste après : un autre code, rien ne reste du premier', a.E.code !== code && a.E.joueurs.length === 2 && b.E.moi === 'j1' && b.E.reglages.carte === 'barnabe' && b.E.sortie === 0);
    });
  });

  /* ---------------------------------------------------------------- 5 bis. les téléphones dorment, changent de réseau, reviennent */
  partie('dort', 'Un téléphone dort, ou change de réseau', async () => {
    const entre = (T, code, o, tel) => { const t = new Telephone(o || {}); T.push(t); t.creer(Object.assign({ role: 'g', code: code, nom: 'Chloé', vehicule: 'grillon' }, tel)); return t; }, la = (a) => a.E.joueurs.map((j) => j.nom + (j.la ? '' : ' (absent)')).join(', ');
    await sortie([{}], null, async (T, code) => {                             /* l’hôte est dans sa messagerie, à envoyer le code */
      const a = T[0]; a.dormir(); await passer(1000); const b = entre(T, code, {}, { nom: 'Basile', de: 'Anna' }), f = []; await passer(7000);
      check('l’hôte envoie l’invitation, son téléphone dort : on l’attend, et on le dit', b.E.etat === 'ouvre' && /Anna n’a pas Crampons sous les yeux/.test(b.E.mot), b.E.mot);
      for (let i = 0; i < 3; i++) { const t = entre(T, code); f.push(t); await passer(4000); if (i) t.E.quitter(); else t.recharger(); await passer(500); }      /* trois essais abandonnés : une page fermée, deux « Annuler » */
      await passer(80000); check('… une minute et demie plus tard, on l’attend toujours', b.E.etat === 'ouvre' && b.entendu('etat').length === 1); a.reveiller(); const t = await attendre(() => b.E.etat === 'salon', 9000); await passer(1500);
      check('il revient : on entre aussitôt, et les essais abandonnés n’ont pas pris de place', t >= 0 && t < 4000 && la(a) === 'Anna, Basile' && b.E.joueurs.length === 2 && b.E.mot === '', f1(t / 1000) + ' s ; ' + la(a));
      a.dormir(); const c = entre(T, code, {}, { nom: 'Chloé' }); await passer(190000); check('au bout de trois minutes, une phrase, et l’on n’insiste plus', c.E.etat === 'fini' && /pas rouvert/.test(c.E.mot), c.E.mot); check('l’invité déjà là sait que son guide dort', b.E.etat === 'salon' && /Le téléphone d’Anna est en veille/.test(b.E.mot) && b.lui('h').la === false, b.E.mot);
      a.reveiller(); await passer(4000); check('… et le voit revenir', b.E.mot === '' && b.lui('h').la && la(a) === 'Anna, Basile', la(a));
    });
    await sortie([{}, {}, {}, {}, {}, {}], null, async (T, code) => {
      const a = T[0]; T[2].dormir(); await passer(14000); check('un invité dont le téléphone dort est dit absent', a.lui('j2').la === false && T[1].lui('j2').la === false && a.lui('j1').la, la(a)); await passer(50000);
      const g = entre(T, code, {}, { nom: 'Gaspard' }); await attendre(() => g.E.etat !== 'ouvre', 4000); check('… et sa place l’attend : le salon reste complet', g.E.etat === 'fini' && /complète/.test(g.E.mot) && a.lui('j2')); T[2].reveiller(); await passer(1500); check('il se réveille : il n’a rien perdu', a.lui('j2').la && T[2].E.etat === 'salon' && T[2].E.moi === 'j2');
      T[3].recharger(); await passer(500); const n = a.E.joueurs.length; T[3].creer({ role: 'g', code: code, nom: 'denis', vehicule: 'grillon' }); await attendre(() => T[3].E.etat !== 'ouvre', 4000); await passer(400);
      check('une page neuve, le même prénom : il reprend sa place, pas de « Denis 2 » à côté d’un fantôme', T[3].E.etat === 'salon' && T[3].E.moi === 'j3' && a.E.joueurs.length === n && a.lui('j3').nom === 'denis', la(a));
      const s = T[4].E.souvenir(), x = entre(T, code, {}, { nom: 'Elsa', souvenir: Object.assign({}, s, { cle: '' }), jeton: s.jeton }); await attendre(() => x.E.etat !== 'ouvre', 4000); await passer(600);
      check('la même place ouverte sur un autre écran : le premier se retire, d’une phrase', x.E.moi === 'j4' && T[4].E.etat === 'fini' && /autre écran/.test(T[4].E.mot) && a.E.joueurs.length === n, T[4].E.mot);
    });
    await sortie([{}, {}, {}], { jeu: 'zone', parcours: 'trial-1' }, async (T) => {
      const [a, b, c] = T; b.E.pret(true, 1); c.E.pret(true, 1); await passer(500); await dehors(T, 3); rouler(T); await attendre(() => a.E.tour, 3000); await passer(5000); const premier = a.E.tour.id;
      a.E.suivant(); await passer(300); const id = a.E.tour.id, t = T.filter((x) => x.E.moi === id)[0]; t.dormir(); const d = await attendre(() => a.E.tour && a.E.tour.id !== id, 60000);
      check('dans une zone, celui dont c’est le tour dort : on passe au suivant', premier === 'h' && d > 20000 && d < 36000 && a.E.tour.id === 'j2', f1(d / 1000) + ' s'); t.reveiller(); await passer(3000);
      /* du wifi à la 4G, en roulant */
      T.forEach((x) => { x.dits.length = 0; }); c.changerDeReseau(); await passer(8000); check('du wifi à la 4G : en sept secondes, on sait que la connexion est morte, et on le dit', /on vérifie la connexion|Reconnexion/.test(c.E.mot), c.E.mot);
      const r = await attendre(() => c.E.mot === '' && c.vus.h.present === 1 && a.vus.j2.present === 1, 30000); check('… et l’on se retrouve sans rien faire, trois fois plus vite qu’avant', r >= 0 && r < 9000, f1(8 + r / 1000) + ' s en tout'); await passer(4500);
    });
  });

  /* ---------------------------------------------------------------- 6. une course */
  partie('course', 'La course', async () => {
    await sortie([{}, { decalage: 4 * 60000, derive: 30 }, { decalage: -9 * 60000, derive: -30, latence: 80, gigue: 40 }, {}], { jeu: 'course', parcours: 'speciale-barnabe' }, async (T) => {
      const [a, b, c, d] = T, quand = {}; T.forEach((t, i) => { t.quand = (g) => { if (g === 'feu') quand[i] = temps; }; });
      b.E.pret(true, 1); c.E.pret(true, 1); d.E.pret(false, 0.3); await passer(900);
      check('le départ se donne au salon', a.E.partir() === true && a.E.sortie === 1); await passer(400);
      check('chacun le reçoit une fois', T.every((t) => t.E.sortie === 1 && t.entendu('partez').length === 1 && t.entendu('partez')[0][2] === 1));
      check('on attend ceux qui étaient prêts, pas les autres', T.every((t) => t.E.joueurs.map((j) => (j.attendu ? 1 : 0)).join('') === '1110'));
      rouler([a, b, c]); T.forEach((t) => { t.arrete = true; }); a.E.place(12); await passer(1500); b.E.place(); await passer(6000);
      check('deux en place, le troisième charge encore : pas de départ', T.every((t) => t.E.depart === null) && a.E.etat === 'sortie' && b.lui('h').ou === 'sortie' && b.lui('j2').attendu);
      c.E.place(); const t0 = temps; await attendre(() => a.E.depart !== null, 2000); await passer(300);
      check('le dernier est là : l’heure du départ est fixée, quatre secondes plus tard, la même partout', T.every((t) => t.E.depart === a.E.depart) && Math.abs(a.E.depart - a.E.heure() - 4000 + (temps - t0)) < 400);
      await passer(5000);
      const feux = [quand[0], quand[1], quand[2]]; check('le feu passe au vert partout en même temps', feux.every((x) => x > 0) && Math.max(...feux) - Math.min(...feux) < 20 && a.entendu('feu').length === 1, 'à ' + f1(Math.max(...feux) - Math.min(...feux)) + ' ms près');
      check('tout le monde est au classement, celui du salon n’y est pas', T.every((t) => t.E.classement.map((x) => x.id).sort().join() === 'h,j1,j2' && t.E.classement.every((x) => x.etat === 'roule')));
      T.forEach((t) => { t.arrete = false; t.dits.length = 0; });
      const porte = async (t, n) => { t.E.dire('porte', { portes: n, temps: (t.E.heure() - t.E.depart) / 1000 }); await passer(700); };
      await passer(6000); await porte(b, 1); await porte(a, 1); await porte(c, 1); await porte(c, 2); await passer(300);
      check('le classement suit les portes, partout le même', T.every((t) => t.E.classement.map((x) => x.id + x.portes).join() === 'j22,j11,h1'), c.E.classement.map((x) => x.nom + ' ' + x.portes).join(', '));
      check('chaque porte est annoncée une fois aux autres, jamais à son auteur', a.entendu('porte', 'j2').length === 2 && b.entendu('porte', 'j2').length === 2 && !c.entendu('porte', 'j2').length && c.entendu('porte', 'h').length === 1 && a.entendu('porte', 'j2')[1][2].portes === 2);
      /* un tricheur, ou un téléphone devenu fou */
      const fiche = (o) => ({ t: 'moi', f: Object.assign({ m: ++fiche.m, n: 'Basile', v: 'grillon', c: '#112233', p: 1, k: 100, d: 1, o: 1, g: 1, t: 1, s: 0, a: null, f: 0 }, o) }); fiche.m = 5000;
      const avant = JSON.stringify(a.E.classement.filter((x) => x.id !== 'j1')), rang = () => a.E.classement.map((x) => x.id).join();
      for (const x of [{ a: [1, 0, 0] }, { a: [NaN, 0, 0] }, { a: [-5, 0, a.E.heure()] }, { a: [1e300, -1, 1e300] }, { a: ['0', {}, []] }, { a: 'vite' }, { g: 0 }, { g: -3 }, { g: 1e9, t: -1e300 }, { g: 12, a: [3, 0, 0] }, { g: 13 }, { g: 2.5 }, { g: '4' }, { g: NaN }, { d: 'oui' }, { o: 7, g: 4 }, { t: 1e300 }]) { b.brut(fiche(x)); await passer(60); }
      b.brut({ t: 'salon', n: 1e6, j: [['h', 'Pirate']], c: [['j1', 'Moi', 0.1, 0, 5, 1]] }); b.brut({ t: 'adieu', msg: 'fini' }); b.brut({ t: 'moi', i: 'j2', f: { m: ++fiche.m, n: 'Basile', v: 'grillon', c: '#112233', p: 1, k: 100, d: 1, o: 1, g: 1, t: 1 } }); b.brut({ t: 'e', e: 'x', i: 'h' }); b.brut({ t: 'dit', i: 'h', n: 3, g: 'klaxon' }); await passer(500);
      const moi = a.E.classement.filter((x) => x.id === 'j1')[0];
      check('un message absurde ne fait pas gagner : ni temps négatif, ni douze portes en dix secondes, ni arrivée sans les portes', moi.etat === 'roule' && moi.portes === 1 && moi.temps > 5 && moi.temps < 12, JSON.stringify(moi));
      check('… et ne touche ni les autres, ni le salon', JSON.stringify(a.E.classement.filter((x) => x.id !== 'j1')) === avant && a.lui('j2').ou === 'sortie' && c.E.etat === 'sortie' && a.E.joueurs.length === 4 && a.lui('h').nom === 'Anna' && c.entendu('klaxon', 'h').length === 0 && c.entendu('klaxon', 'j1').length === 1);
      b.brut(fiche({ m: 1e300 })); await passer(100); c.E.dire('porte', { portes: 3, temps: 12 }); await passer(300); check('un numéro de fiche absurde ne bloque que celui qui l’envoie', a.E.classement[0].id === 'j2' && a.E.classement[0].portes === 3);
      c.E.dire('arrivee', { temps: 1, penalites: 0 }); await passer(400); check('une arrivée avant la dernière porte ne compte pas', a.E.classement.filter((x) => x.id === 'j2')[0].etat === 'roule');
    });
  });
  partie('arrivee', 'L’arrivée, et « On en refait une »', async () => {
    await sortie([{}, { decalage: 4 * 60000, derive: 30 }, { decalage: -9 * 60000 }], { jeu: 'course', parcours: 'speciale-barnabe' }, async (T) => {
      const [a, b, c] = T; b.E.pret(true, 1); c.E.pret(true, 1); await passer(500); await dehors(T, 3); await attendre(() => a.E.depart !== null, 3000); rouler(T); await passer(4500);
      const chrono = (t) => (t.E.heure() - t.E.depart) / 1000;
      for (let p = 1; p < 4; p++) { await passer(3000); c.E.dire('porte', { portes: p, temps: chrono(c) }); await passer(500); b.E.dire('porte', { portes: p, temps: chrono(b) }); if (p < 3) a.E.dire('porte', { portes: p, temps: chrono(a) }); }
      T.forEach((t) => { t.dits.length = 0; }); await passer(2000); const tc = chrono(c); check('le premier arrive', c.E.dire('arrivee', { temps: tc + 10, penalites: 10 }) === true); await passer(1500); const tb = chrono(b); b.E.dire('arrivee', { temps: tb, penalites: 0 }); await passer(600);
      check('dix secondes de pénalité : le second passe devant', T.every((t) => t.E.classement.map((x) => x.id + x.etat).join() === 'j1arrive,j2arrive,hroule'), a.E.classement.map((x) => x.nom + ' ' + f1(x.temps)).join(', '));
      check('les temps sont ceux de chacun, au centième', a.E.classement[0].temps === Math.round(tb * 100) / 100 && a.E.classement[1].temps === Math.round((tc + 10) * 100) / 100 && c.E.classement[1].penalites === 10);
      check('chaque arrivée est annoncée une fois à tous, son auteur compris', T.every((t) => t.entendu('arrivee').map((x) => x[1]).join() === 'j2,j1'));
      c.E.dire('arrivee', { temps: 1 }); b.E.dire('porte', 9); await passer(400); check('arrivé, c’est arrivé', a.E.classement[0].temps === Math.round(tb * 100) / 100 && a.E.classement[0].portes === 3);
      a.E.revenir(); await passer(400); check('l’hôte rentre au salon avant l’arrivée : il a abandonné, la course des autres continue de s’afficher', T.every((t) => t.E.classement[2].id === 'h' && t.E.classement[2].etat === 'abandon') && a.E.etat === 'salon' && b.E.etat === 'sortie');
      b.E.revenir(); c.E.revenir(); await passer(400); check('rentrés au salon, le classement est toujours là', T.every((t) => t.E.classement.length === 3 && t.E.etat === 'salon' && t.E.joueurs.every((j) => j.ou === 'salon')) && a.E.classement.filter((x) => x.etat === 'arrive').length === 2);
      T.forEach((t) => { t.dits.length = 0; t.images = null; }); a.E.regler({ parcours: 'speciale-esterel', carte: 'esterel' }); b.E.pret(true, 1); await passer(400); a.E.partir(); await passer(300);
      check('« On en refait une » : le même salon, la sortie suivante, l’ardoise effacée', T.every((t) => t.E.sortie === 2 && t.E.classement.length === 0 && t.E.depart === null && t.entendu('partez').length === 1 && t.E.reglages.carte === 'esterel') && a.E.joueurs.filter((j) => j.attendu).map((j) => j.id).join() === 'h,j1');
      await passer(1500); c.E.pret(true, 1); const aussi = () => T.every((t) => t.E.joueurs.filter((j) => j.attendu).map((j) => j.id).join() === 'h,j1,j2'); check('il dit « j’arrive » après le départ donné, avant le feu : on l’attend aussi, et tous le savent', (await attendre(aussi, 2000)) >= 0);
      check('une 3D chargée pour la sortie d’avant ne se pose pas dans celle-ci', a.E.place(2, 1) === false && a.E.etat === 'salon'); a.E.place(2, 2); const t0 = temps; await passer(30000); check('le premier en place attend…', a.E.depart === null); await attendre(() => a.E.depart !== null, 20000);
      check('… quarante secondes au plus', a.E.depart !== null && temps - t0 > 39000 && temps - t0 < 41500, f1((temps - t0) / 1000) + ' s'); await passer(6000); check('et il part seul', a.entendu('feu').length === 1 && a.E.classement.length === 1);
    });
  });

  /* ---------------------------------------------------------------- 6 bis. ce qui cloche, et chez qui */
  partie('panne', 'Ce qui cloche, et chez qui', async () => {
    const dit = (t) => QE.mots(t.E.panne(), 'Anna');
    await sortie([{}, {}, {}], null, async (T) => {
      const [a, b, c] = T; b.E.pret(true, 1); c.E.pret(true, 1); await passer(400); await dehors(T); rouler(T); await passer(2000);
      check('tout va bien : rien à dire', T.every((t) => t.E.panne() === '' && dit(t).join('') === ''));
      b.couper(); await passer(1500); check('mon réseau se coupe : c’est le mien, celui des autres n’y est pour rien', b.E.panne() === 'moi' && /^Votre réseau/.test(dit(b)[1]) && a.E.panne() === '' && c.E.panne() === '', dit(b)[1]); b.retablir(); await attendre(() => !b.E.panne(), 9000);
      a.dormir(); await attendre(() => b.E.panne() === 'veille' && c.E.panne() === 'veille', 30000); check('l’hôte a verrouillé son téléphone : on le dit, par son prénom', b.E.panne() === 'veille' && dit(c)[0] === 'Anna est en veille…', dit(b)[1]); a.reveiller(); await attendre(() => !b.E.panne() && !c.E.panne(), 9000);
      a.couper(); await passer(8000); check('l’hôte n’a plus de réseau : les invités l’attendent, lui sait que c’est le sien', [b, c].every((t) => t.E.panne() === 'hote' && dit(t)[0] === 'On attend Anna') && a.E.panne() === 'moi', dit(b)[1]);
      await attendre(() => b.E.etat === 'fini' && c.E.etat === 'fini', 240000); check('il ne revient pas : la sortie finie, on sait encore pourquoi', b.E.etat === 'fini' && b.E.panne() === 'hote' && c.E.panne() === 'hote', b.E.mot);
    });
  });

  /* ---------------------------------------------------------------- 7. la zone, à tour de rôle */
  partie('zone', 'La zone, chacun son tour', async () => {
    await sortie([{}, {}, {}, {}], { jeu: 'zone', parcours: 'trial-1' }, async (T) => {
      const [a, b, c, d] = T; T.slice(1).forEach((t) => t.E.pret(true, 1)); await passer(500); await dehors(T, 2); await attendre(() => a.E.depart !== null, 3000); await passer(200); rouler(T); T.forEach((t) => { t.arrete = true; });
      check('au premier de rouler, tous le savent', T.every((t) => t.E.tour && t.E.tour.id === 'h' && t.E.tour.rang === 1 && t.E.tour.sur === 4)); await passer(5000);
      /* attend : posé sur la ligne (ailleurs que là où il regardait), il met tant de temps à partir ; son chronomètre ne tourne pas encore */
      const zone = async (t, temps, pen, attend, flane) => { t.v.x += 20; await passer(attend || 0); t.arrete = false; await passer(6000); t.E.dire('porte', 1); await passer(3000 + (flane || 0)); t.E.dire('porte', 2); await passer(500); t.E.dire('arrivee', { temps: temps + pen, penalites: pen }); t.arrete = true; await passer(400); };
      check('chacun sait qui passe ensuite', T.every((t) => t.E.tour.puis === 'j1'));
      b.E.dire('porte', 2); b.E.dire('arrivee', { temps: 1 }); await passer(300); check('hors de son tour, rien ne compte ; et l’on ne saute pas le tour d’un autre', a.E.classement.filter((x) => x.id === 'j1')[0].etat === 'roule' && a.E.classement.filter((x) => x.id === 'j1')[0].portes === 0 && b.E.suivant() === false);
      await zone(a, 9.5, 5, 4000); T.forEach((t) => { t.dits.length = 0; }); check('il a fini : au suivant', a.E.suivant() === true); await passer(300);
      check('le tour change partout, une seule fois', T.every((t) => t.E.tour.id === 'j1' && t.E.tour.rang === 2 && t.entendu('tour').length === 1 && t.entendu('tour')[0][1] === 'j1'));
      a.E.suivant(); await passer(200); check('l’hôte peut faire avancer la zone', a.E.tour.id === 'j2' && a.E.classement.filter((x) => x.id === 'j1')[0].etat === 'abandon');
      await zone(c, 15.3, 0, 4000, 6000); c.E.suivant(); c.E.suivant(); await passer(500); check('« fini » dit deux fois ne passe qu’un tour', T.every((t) => t.E.tour && t.E.tour.id === 'j3'));
      d.couper(); await passer(15000); check('le suivant perd le réseau : on l’attend un peu', a.E.tour && a.E.tour.id === 'j3'); await passer(9000);
      check('… puis la zone se termine sans lui', [a, b, c].every((t) => t.E.tour === null) && a.E.classement.map((x) => x.id + x.etat).join() === 'j2arrive,harrive,j1abandon,j3abandon', a.E.classement.map((x) => x.nom + ' ' + x.etat + ' ' + f1(x.temps)).join(', '));
      check('sans faute en 15,3 s, on bat une faute en 9,5 s ; et l’attente sur la ligne ne compte pour personne', a.E.classement[0].temps === 15.3 && a.E.classement[0].penalites === 0 && a.E.classement[1].temps === 14.5 && a.E.classement[1].penalites === 5);
      d.retablir(); await passer(6000); T.forEach((t) => t.E.revenir()); await passer(300); T.slice(1).forEach((t) => t.E.pret(true, 1)); await passer(300); await dehors(T, 2); await attendre(() => a.E.depart !== null, 3000); await passer(200);
      check('à la manche suivante, un autre ouvre la zone', T.every((t) => t.E.tour && t.E.tour.id === 'j1' && t.E.tour.sur === 4), a.E.tour && a.E.tour.id);
      /* « Passer mon tour » n’est pas abandonner */
      const suite = [], note = () => suite.push(a.E.tour ? a.E.tour.id + a.E.tour.rang + a.E.tour.puis : 'fini'), etat = (id) => T.map((t) => t.E.classement.filter((x) => x.id === id)[0].etat).filter((x, i, l) => l.indexOf(x) === i).join();
      await passer(4000); b.E.suivant(true); await passer(500); note();      /* de l’invité à l’hôte, puis de l’hôte aux autres : jusqu’à 340 ms */
      check('il passe son tour sans avoir commencé : il n’abandonne pas', etat('j1') === 'roule' && T.every((t) => t.E.tour.id === 'j2' && t.E.tour.sur === 4));
      d.couper(); await passer(1500); c.E.suivant(); await passer(500); note(); check('le suivant n’a plus de réseau quand vient son tour : il ne le perd pas non plus', etat('j3').indexOf('abandon') < 0 && a.E.tour.id === 'h');
      d.retablir(); await passer(6000); a.E.suivant(true); await passer(300); note(); check('chacun retrouve son tour à la fin, une seule fois', T.every((t) => t.E.tour.id === 'j1' && t.E.tour.sur === 4)); b.E.suivant(true); await passer(500); note(); check('… la seconde fois, c’est un abandon', etat('j1') === 'abandon');
      a.E.suivant(true); await passer(300); note(); check('l’hôte peut faire passer le tour d’un autre', etat('j3') === 'abandon' && T.every((t) => t.E.tour.id === 'h')); a.E.suivant(true); await passer(300); note();
      check('et la manche finit toujours', suite.join(' ') === 'j22j3 h4j1 j15j3 j36h h7 fini' && T.every((t) => t.E.tour === null), suite.join(', '));
    });
  });

  /* ---------------------------------------------------------------- 7 bis. la zone, et le réseau qui tombe quarante secondes : personne n’y perd son passage */
  partie('coupures', 'Au trial, une coupure de réseau', async () => {
    await sortie([{}, {}, {}], { jeu: 'zone', parcours: 'trial-1' }, async (T) => {
      const [a, b, c] = T, chrono = (t, d) => Math.round((t.E.heure() - d) / 10) / 100, ligne = (t, id) => t.E.classement.filter((x) => x.id === id)[0], etats = () => T.map((t) => (t.E.tour ? t.E.tour.id : 'fini') + ' : ' + ['h', 'j1', 'j2'].map((id) => { const x = ligne(t, id); return x.etat + (x.etat === 'arrive' ? ' ' + f1(x.temps) : ' ' + x.portes); }).join(', ')), pareil = () => new Set(etats()).size === 1;
      T.slice(1).forEach((t) => t.E.pret(true, 1)); await passer(500); await dehors(T, 3); await attendre(() => a.E.depart !== null, 3000); rouler(T); T.forEach((t) => { t.arrete = true; }); await passer(5000);
      const part = async (t) => { const d = t.E.heure(); t.arrete = false; await passer(5000); t.E.dire('porte', 1); await passer(3000); t.E.dire('porte', 2); await passer(700); return d; }, finit = async (t, d) => { t.E.dire('porte', 3); await passer(500); const x = chrono(t, d); t.E.dire('arrivee', { temps: x, penalites: 0 }); t.arrete = true; await passer(1200); t.E.suivant(); return x; };
      /* l’hôte roule, son réseau tombe, il finit seul : il n’entend plus personne, il ne doit pas en conclure qu’il n’y a plus personne à appeler */
      let d = await part(a), x; a.couper(); await passer(9000); x = await finit(a, d); await passer(25000); a.retablir(); await passer(9000);
      check('l’hôte finit son passage sans réseau : au retour, son temps compte et les autres ont encore leur tour', pareil() && a.E.tour && a.E.tour.id === 'j1' && ligne(b, 'h').temps === x && ligne(b, 'j1').etat === 'roule' && ligne(b, 'j2').etat === 'roule', etats()[0]);
      /* un ami roule, et c’est l’hôte qui n’a plus de réseau */
      d = await part(b); a.couper(); await passer(40000); a.retablir(); await passer(9000);
      check('l’hôte perd le réseau quarante secondes pendant qu’un ami roule : l’ami garde son tour', pareil() && a.E.tour && a.E.tour.id === 'j1' && ligne(a, 'j1').etat === 'roule' && ligne(a, 'j1').portes === 2, etats()[0]);
      a.couper(); await passer(3000); x = await finit(b, d); await passer(12000); a.retablir(); const t0 = temps, k = await attendre(() => T.every((t) => t.E.tour && t.E.tour.id === 'j2'), 30000);
      check('… et s’il finit pendant une autre coupure de l’hôte, son temps compte, puis c’est au suivant', k >= 0 && k < 20000 && pareil() && ligne(a, 'j1').etat === 'arrive' && ligne(a, 'j1').temps === x, f1((temps - t0) / 1000) + ' s après le retour ; ' + etats()[0]);
      /* celui qui roule n’a plus de réseau, et finit seul */
      d = await part(c); c.couper(); await passer(8000); x = await finit(c, d); await passer(28000); check('celui qui roule perd le réseau : on ne l’attend pas sans fin', a.E.tour === null && ligne(a, 'j2').etat === 'abandon', etats()[0]);
      c.retablir(); await passer(9000); check('… mais il a fini son passage : à son retour, son arrivée compte, la même sur tous les téléphones', pareil() && ligne(a, 'j2').etat === 'arrive' && ligne(a, 'j2').temps === x, etats()[0]);
      check('… et personne n’a l’arrivée d’un autre', ['h', 'j1', 'j2'].every((id) => a.entendu('arrivee', id).length === 1));
    });
  });

  /* coupé dès le départ, avant que l’hôte ait vu sa première porte : on le fait repasser en dernier ; mais s’il a fini seul, il est arrivé, et l’on ne le rappelle pas */
  partie('coupure-depart', 'Au trial, coupé dès la première seconde', async () => {
    await sortie([{}, {}, {}], { jeu: 'zone', parcours: 'trial-1' }, async (T) => {
      const [a, b, c] = T, ligne = (t, id) => t.E.classement.filter((x) => x.id === id)[0], tours = () => T.map((t) => t.E.tour ? t.E.tour.id + t.E.tour.rang + (t.E.tour.puis || '-') : 'fini'), finit = async (t, d) => { for (let i = 1; i < 4; i++) { await passer(4000); t.E.dire('porte', i); } await passer(500); const x = Math.round((t.E.heure() - d) / 10) / 100; t.E.dire('arrivee', { temps: x, penalites: 0 }); t.arrete = true; await passer(400); t.E.suivant(); return x; };
      T.slice(1).forEach((t) => t.E.pret(true, 1)); await passer(500); await dehors(T, 3); await attendre(() => a.E.depart !== null, 3000); rouler(T); T.forEach((t) => { t.arrete = true; }); await passer(5000);
      let d = a.E.heure(); a.arrete = false; await finit(a, d); await passer(500); check('c’est à Tom', T.every((t) => t.E.tour && t.E.tour.id === 'j1' && t.E.tour.puis === 'j2'), tours().join(' '));
      d = b.E.heure(); b.arrete = false; b.couper(); await passer(300); await finit(b, d); await attendre(() => a.E.tour.id === 'j2', 40000);
      check('coupé avant sa première porte, on le fera repasser en dernier', a.E.tour.id === 'j2' && ligne(a, 'j1').etat === 'roule' && ligne(a, 'j1').portes === 0, tours()[0] + ' ' + ligne(a, 'j1').etat);
      b.retablir(); await passer(9000); check('… mais il a fini seul : à son retour il est arrivé, sur tous les téléphones, et plus personne ne l’attend', T.every((t) => ligne(t, 'j1').etat === 'arrive' && ligne(t, 'j1').portes === 3 && t.E.tour.id === 'j2' && t.E.tour.puis === ''), tours().join(' ') + ' ' + f1(ligne(a, 'j1').temps));
      d = c.E.heure(); c.arrete = false; await finit(c, d); await passer(600); check('… et la manche finit sans le rappeler', T.every((t) => t.E.tour === null && t.E.classement.every((x) => x.etat === 'arrive')) && a.entendu('arrivee', 'j1').length === 1, tours().join(' '));
    });
  });

  /* ---------------------------------------------------------------- 7 ter. la zone : seuls des téléphones endormis sont en place, l’hôte charge encore */
  partie('endormis', 'Au trial, les premiers en place se sont endormis', async () => {
    await sortie([{}, {}, {}], { jeu: 'zone', parcours: 'trial-1' }, async (T) => {
      const [a, b, c] = T; b.E.pret(true, 1); c.E.pret(true, 1); await passer(500); a.E.partir(); await passer(400); [b, c].forEach((t) => t.E.place(3)); await passer(2000); b.dormir(); c.dormir(); await passer(60000);
      check('personne d’éveillé sur la ligne : le départ attend', a.E.depart === null && !a.E.tour);
      b.reveiller(); c.reveiller(); a.E.place(3); await attendre(() => a.E.depart !== null, 45000); await passer(6000);
      check('… et tous réveillés, la zone part, le premier appelé', T.every((t) => t.E.tour && t.E.tour.id === 'h' && t.E.tour.sur === 3) && T.every((t) => t.entendu('feu').length === 1), a.E.tour && a.E.tour.id + ' sur ' + a.E.tour.sur);
    });
  });

  /* ---------------------------------------------------------------- 8. la balade : on arrive et l’on repart quand on veut */
  partie('balade', 'La balade, coupures comprises', async () => {
    await sortie([{}, { decalage: 4 * 60000 }, { decalage: -9 * 60000 }], { jeu: 'balade' }, async (T, code) => {
      const [a, b, c] = T; a.E.partir(); await passer(300); a.E.place(); b.E.place(); rouler([a, b]); await passer(4000);
      check('une balade n’attend personne : pas de feu, pas de classement', a.E.depart === null && !a.E.classement.length && !a.E.joueurs.some((j) => j.attendu) && a.E.tour === null);
      check('ceux qui sont dehors se voient', a.vus.j1.present === 1 && b.vus.h.present === 1 && a.lui('j1').distance > 1); { const d = Math.hypot(b.v.x - a.v.x, b.v.y - a.v.y, b.v.z - a.v.z), l = Math.hypot(a.vus.j1.x - a.v.x, a.vus.j1.y - a.v.y, a.vus.j1.z - a.v.z); check('la distance est la vraie, celle de maintenant, pas celle de l’image en retard', Math.abs(a.lui('j1').distance - d) < 0.6, f1(a.lui('j1').distance) + ' m, en vrai ' + f1(d) + ', à l’image ' + f1(l)); }
      check('celui qui est au salon sait qu’une sortie est ouverte', c.E.sortie === 1 && c.lui('h').ou === 'sortie' && c.E.etat === 'salon');
      c.E.place(); rouler([c]); const t1 = await attendre(() => c.vus.h && c.vus.h.present === 1 && c.vus.j1.present === 1 && a.vus.j2 && a.vus.j2.present === 1, 5000);
      check('il nous rejoint : tout le monde se voit en moins de deux secondes', t1 >= 0 && t1 < 2000, f1(t1 / 1000) + ' s');
      const d = new Telephone({ decalage: 1000 }); T.push(d); d.creer({ role: 'g', code: code, nom: 'Denis', vehicule: 'tarasque' }); await attendre(() => d.E.etat === 'salon', 3000); await passer(300);
      check('un quatrième arrive en pleine balade : elle est ouverte, il n’est pas forcé d’y aller', d.E.sortie === 1 && d.E.depart === null && !d.entendu('partez').length); d.E.place(); rouler([d]); await passer(3000); check('… et il y va', a.vus.j3.present === 1 && d.vus.j2.present === 1);
      b.E.revenir(); b.images = null; await passer(1200); check('l’un rentre au salon : il s’efface chez les autres', a.vus.j1.present === 0 && a.lui('j1').ou === 'salon' && a.lui('j1').la); b.E.place(); rouler([b]); await passer(2500); check('… et revient', a.vus.j1.present === 1);

      /* en pause : sa machine s’arrête, elle ne disparaît pas */
      c.fige = true; await passer(12000); check('en pause, sa machine reste là, arrêtée', a.vus.j2.present === 1 && Math.abs(a.vus.j2.vitesse) < 0.01 && a.lui('j2').nouvelles === 1); c.fige = false; await passer(1500);
      const x0 = c.v.x, z0 = c.v.z; c.fige = 'ecran'; const n0 = c.envois.length; await passer(4000); check('… même si l’écran de la pause tourne encore, et donne toujours sa vitesse', c.v.v.x * c.v.v.x + c.v.v.z * c.v.v.z > 9 && Math.abs(a.vus.j2.vitesse) < 0.01 && Math.hypot(a.vus.j2.x - x0, a.vus.j2.z - z0) < 0.05 && c.envois.length - n0 < 16, (c.envois.length - n0) + ' messages en quatre secondes'); c.fige = false; await passer(1500);

      /* un invité perd le réseau douze secondes ; il roule sans s’en apercevoir */
      T.forEach((t) => { t.recul = 0; t.dits.length = 0; }); d.couper(); await passer(200); const encore = d.vus.h.present === 1; await passer(800); check('réseau coupé : les autres roulent toujours pour lui, d’après leur dernier état', encore && d.E.etat === 'sortie' && d.entendu('etat').some((x) => /Reconnexion/.test(x[2])));
      await passer(2500); check('… puis s’arrêtent, et pâlissent, eux et leur nom : on ne bute plus contre eux', d.vus.h.vitesse < 0.01 && d.lui('h').nouvelles === 0 && (d.lui('h').distance < 12 ? d.vus.h.present < 0.36 : Math.abs(d.vus.h.present - 0.35) < 0.001) && a.lui('j3').la === false && a.lui('j3').nouvelles === 0);
      await passer(6500); check('… et s’effacent après huit secondes', d.vus.h.present === 0 && a.vus.j3.present === 0); await passer(2000);
      d.retablir(); const t2 = await attendre(() => a.vus.j3.present === 1 && d.vus.h.present === 1 && d.vus.j1.present === 1, 15000);
      check('le réseau revient : on se retrouve, sans rien faire', t2 >= 0 && t2 < 8000 && a.lui('j3').la && d.E.moi === 'j3' && d.dits.filter((x) => x[0] === 'etat').pop()[2] === '', f1(t2 / 1000) + ' s');
      /* il ne sait même pas qu’il est coupé */
      b.couper(true); await passer(9500); check('coupé en silence : même effet', a.vus.j1.present === 0); b.retablir(); const t3 = await attendre(() => a.vus.j1.present === 1 && b.vus.h.present === 1, 40000); check('… et l’on se retrouve', t3 >= 0 && t3 < 5000, f1(t3 / 1000) + ' s');
      /* l’hôte à son tour */
      T.forEach((t) => { t.dits.length = 0; }); a.couper(); await passer(1000); const e0 = b.E._mesures().etats; await passer(7000); check('l’hôte perd le réseau : une phrase le dit, la balade continue', [b, c, d].every((t) => t.E.etat === 'sortie' && /L’hôte a perdu la connexion/.test(t.E.mot) && t.entendu('etat').length === 1 && t.lui('h').la === false), b.E.mot); check('… et l’on ne crie pas dans le vide', b.E._mesures().etats - e0 < 4, b.E._mesures().etats - e0 + ' états en sept secondes');
      a.retablir(); const t4 = await attendre(() => T.every((t) => Object.keys(t.vus).filter((k) => t.vus[k].present === 1).length === 3), 20000);
      check('il revient : tous se revoient, avec les mêmes noms', t4 >= 0 && t4 < 9000 && T.every((t) => t.E.joueurs.map((j) => j.id).join() === 'h,j1,j2,j3' && t.E.joueurs.every((j) => j.la)) && b.E.mot === '', f1(t4 / 1000) + ' s');
      check('personne n’a jamais reculé sous nos yeux', Math.max(...T.map((t) => t.recul)) < 0.02, f1(100 * Math.max(...T.map((t) => t.recul))) + ' cm au pire'); check('aucun nombre infini n’a été affiché', T.every((t) => !t.faux));
      /* en veille une minute, puis rouvert */
      c.dormir(); await passer(65000); check('un téléphone en veille s’efface chez les autres', a.vus.j2.present === 0); c.reveiller(); const t5 = await attendre(() => a.vus.j2.present === 1 && c.vus.h.present === 1, 40000); check('il se réveille : on se retrouve', t5 >= 0 && t5 < 9000, f1(t5 / 1000) + ' s');
      /* l’hôte s’en va pour de bon */
      T.forEach((t) => { t.dits.length = 0; }); a.images = null; a.E.quitter(); await passer(600);
      check('l’hôte s’en va : une phrase, et chacun continue de son côté', [b, c, d].every((t) => t.E.etat === 'fini' && t.entendu('fin').length === 1 && /a fermé la sortie/.test(t.E.mot)) && Number.isFinite(b.E.heure()) && !b.fils.size); await passer(4000); check('… les autres s’effacent en douceur', b.vus.j2.present === 0 && !b.faux);
    });
    await sortie([{}, {}], { jeu: 'balade' }, async (T) => {
      const [a, b] = T; a.E.partir(); await passer(300); T.forEach((t) => t.E.place()); rouler(T); await passer(2000); a.couper(); a.images = null; await passer(175000); check('l’hôte sans réseau depuis presque trois minutes : on l’attend encore', b.E.etat === 'sortie');
      await passer(12000); check('… puis la sortie se termine, d’une phrase', b.E.etat === 'fini' && /L’hôte a quitté/.test(b.E.mot), b.E.mot);
    });
  });

  /* ---------------------------------------------------------------- 9. la page rechargée en pleine course */
  partie('reprise', 'La page rechargée en pleine course', async () => {
    await sortie([{}, { decalage: 4 * 60000, derive: 30 }, { decalage: -9 * 60000 }], { jeu: 'course', parcours: 'speciale-barnabe' }, async (T, code) => {
      const [a, b, c] = T; b.E.pret(true, 1); c.E.pret(true, 1); await passer(500); await dehors(T, 4); await attendre(() => a.E.depart !== null, 3000); rouler(T); await passer(12000);
      b.E.dire('porte', { portes: 1, temps: 6 }); b.E.dire('porte', { portes: 2, temps: 7.5 }); a.E.dire('porte', 1); await passer(500); const depart = a.E.depart, garde = JSON.stringify(b.E.souvenir());
      check('le souvenir est petit, et ne contient que du texte', garde.length < 600, garde.length + ' signes'); b.recharger(); await passer(1500);
      check('sa page se recharge : les autres le savent absent, sa place est gardée', a.lui('j1').la === false && a.E.classement.filter((x) => x.id === 'j1')[0].portes === 2);
      b.creer({ role: 'g', code: '', nom: 'Basile', vehicule: 'grillon', souvenir: JSON.parse(garde) }); const t1 = await attendre(() => b.E.etat === 'salon', 5000); await passer(1500);
      check('il retrouve sa place, son nom, la course et ses portes', t1 >= 0 && b.E.code === code && b.E.moi === 'j1' && b.E.sortie === 1 && b.E.depart === depart && a.E.joueurs.length === 3 && b.E.classement.filter((x) => x.id === 'j1')[0].portes === 2, f1(t1 / 1000) + ' s');
      check('sans que le départ lui soit redonné', !b.entendu('partez').length && Math.abs(b.E.heure() - a.E.heure()) < 15); b.E.place(); rouler([b]); await passer(2500);
      check('il repart, son temps court toujours', a.E.classement.filter((x) => x.id === 'j1')[0].etat === 'roule' && a.vus.j1.present === 1 && b.vus.j2.present === 1);

      /* l’hôte à son tour : c’est lui qui tient le registre */
      const h0 = c.E.heure() - a.E.heure(), garde2 = JSON.stringify(a.E.souvenir()); T.forEach((t) => { t.dits.length = 0; }); a.recharger(); await passer(4000); check('la page de l’hôte se recharge : on l’attend', b.E.etat === 'sortie' && /L’hôte a perdu/.test(b.E.mot));
      a.creer({ role: 'h', nom: 'Anna', vehicule: 'sanglier', souvenir: JSON.parse(garde2) }); const t2 = await attendre(() => a.E.etat === 'salon' && a.E.joueurs.every((j) => j.la), 9000); await passer(500);
      check('il reprend le même salon, avec tout le monde', t2 >= 0 && a.E.code === code && a.E.joueurs.map((j) => j.id + j.nom).join() === 'hAnna,j1Basile,j2Chloé' && b.E.etat === 'sortie' && a.E.sortie === 1, f1(t2 / 1000) + ' s');
      check('l’heure commune n’a pas bougé, ni le départ, ni les portes', Math.abs(c.E.heure() - a.E.heure() - h0) < 15 && a.E.depart === depart && b.E.depart === depart && a.E.classement.filter((x) => x.id === 'j1')[0].portes === 2 && !b.entendu('feu').length && !b.entendu('partez').length, f1(Math.abs(c.E.heure() - a.E.heure() - h0)) + ' ms');
      a.E.place(4); rouler([a]); await passer(3000); check('il repose sa machine, on se revoit', T.every((t) => Object.keys(t.vus).every((k) => t.vus[k].present === 1)) && a.E.classement.every((x) => x.etat === 'roule'));
      b.E.dire('porte', { portes: 3, temps: 30 }); await passer(200); b.E.dire('porte', { portes: 4, temps: 31 }); const tb = (b.E.heure() - depart) / 1000; b.E.dire('arrivee', { temps: tb, penalites: 0 }); await passer(500); check('et la course se termine normalement', T.every((t) => t.E.classement[0].id === 'j1' && t.E.classement[0].etat === 'arrive' && Math.abs(t.E.classement[0].temps - tb) < 0.01), a.E.classement.map((x) => x.nom + ' ' + x.etat + ' ' + f1(x.temps)).join(', '));
      /* un souvenir abîmé, ou d’un autre */
      let pires = 0; for (const s of [{}, null, 'x', [], { v: 1 }, Object.assign(JSON.parse(garde2), { j: 'x', classement: { a: 1 }, tour: 5, ordre: [null, {}], reglages: [], heure: 'NaN', date: {}, sortie: -4, suivantJ: 1e99 }), Object.assign(JSON.parse(garde), { cle: '', jeton: 4 }), Object.assign(JSON.parse(garde), { f: { g: 1e9, a: [{}, [], 'x'] }, moi: '<b>' })]) { const t = new Telephone({}); T.push(t); t.creer({ role: s && s.role === 'h' ? 'h' : 'g', code: 'ZZZZZZ', nom: 'X', souvenir: s }); t.E.souvenir(); await passer(30); t.E.quitter(); pires++; }
      check('un souvenir abîmé ne casse rien', pires === 8);
    });
  });

  /* ---------------------------------------------------------------- 9 bis. l’hôte recharge sa page, et reste au salon */
  partie('hote', 'L’hôte recharge sa page et reste au salon', async () => {
    const recharge = async (t) => { const s = JSON.stringify(t.E.souvenir()); t.recharger(); await passer(2500); t.creer({ role: 'h', nom: 'Anna', vehicule: 'sanglier', souvenir: JSON.parse(s) }); return attendre(() => t.E.etat === 'salon' && t.E.joueurs.every((j) => j.la), 9000); };
    await sortie([{}, { decalage: 4 * 60000 }, { decalage: -9 * 60000 }], { jeu: 'zone', parcours: 'trial-1' }, async (T) => {
      const [a, b, c] = T, etat = (id) => T.map((t) => t.E.classement.filter((x) => x.id === id)[0].etat).filter((x, i, l) => l.indexOf(x) === i).join(); b.E.pret(true, 1); c.E.pret(true, 1); await passer(500); await dehors(T, 2); await attendre(() => a.E.depart !== null, 3000); rouler(T); T.forEach((t) => { t.arrete = true; }); await passer(5000); a.arrete = false; await passer(4000); a.E.dire('porte', 1); await passer(500);
      const n = await recharge(a); check('au trial, pendant son tour : on l’attend d’abord', n >= 0 && a.E.tour && a.E.tour.id === 'h' && etat('h') === 'roule'); const t0 = temps, k = await attendre(() => T.every((t) => t.E.tour && t.E.tour.id === 'j1'), 40000);
      check('… puis la zone passe au suivant, sans que personne touche à rien', k >= 0 && temps - t0 < 30000 && etat('h') === 'abandon' && etat('j1') === 'roule', f1((temps - t0) / 1000) + ' s');
      T.forEach((t) => { t.dits.length = 0; }); await passer(9000); check('… une seule fois : le tour du suivant n’est pas mangé', T.every((t) => t.E.tour && t.E.tour.id === 'j1' && !t.entendu('tour').length));
    });
    await sortie([{}, {}], { jeu: 'course', parcours: 'speciale-barnabe' }, async (T) => {
      const [a, b] = T, lui = () => T.map((t) => t.E.classement.filter((x) => x.id === 'h')[0].etat).join(); b.E.pret(true, 1); await passer(500); await dehors(T, 4); await attendre(() => a.E.depart !== null, 3000); rouler(T); await passer(12000); a.E.dire('porte', 1); await passer(500);
      await recharge(a); await passer(12000); check('en course, l’hôte resté au salon court encore', lui() === 'roule,roule'); await passer(14000); check('… puis il est noté absent : la course peut finir sans lui', lui() === 'abandon,abandon', lui());
      a.E.place(4); rouler([a]); await passer(2500); check('… et s’il revient en piste, il reprend sa course et ses portes', lui() === 'roule,roule' && b.E.classement.filter((x) => x.id === 'h')[0].portes === 1 && b.vus.h.present === 1, lui());
    });
  });

  /* ---------------------------------------------------------------- 10. un réseau qui perd, qui double, qui mélange */
  partie('perte', 'Messages perdus, doublés, en désordre', async () => {
    await sortie([{}, { decalage: 4 * 60000, latence: 60, gigue: 40 }, { decalage: -9 * 60000 }], { jeu: 'course', parcours: 'trial-1' }, async (T) => {
      const [a, b, c] = T; T.forEach((t) => { t.perte = 0.12; t.double = 0.12; t.desordre = 150; });
      b.E.pret(true, 1); c.E.pret(true, 1); check('ils se disent prêts : l’hôte finit par le savoir', (await attendre(() => a.lui('j1').pret && a.lui('j2').pret, 8000)) >= 0);
      a.E.partir(); check('le départ est reçu partout', (await attendre(() => T.every((t) => t.E.sortie === 1), 8000)) >= 0); T.forEach((t) => t.E.place(4)); rouler(T);
      check('tout le monde en place, le feu pour tous', (await attendre(() => T.every((t) => t.entendu('feu').length === 1), 20000)) >= 0); T.forEach((t) => { t.ecarts = []; t.recul = t.montre = t.ombre = t.regards = 0; });
      for (let p = 1; p < 5; p++) { await passer(4000); T.forEach((t) => t.E.dire('porte', { portes: p, temps: (t.E.heure() - t.E.depart) / 1000 })); }
      await passer(3000); T.forEach((t, i) => t.E.dire('arrivee', { temps: (t.E.heure() - t.E.depart) / 1000 + i, penalites: i })); await passer(9000);
      check('les arrivées sont toutes comptées, le classement est le même partout', T.every((t) => JSON.stringify(t.E.classement) === JSON.stringify(a.E.classement) && t.E.classement.length === 3 && t.E.classement.every((x) => x.etat === 'arrive' && x.portes === 4)), a.E.classement.map((x) => x.nom + ' ' + f1(x.temps)).join(', '));
      check('rien n’est annoncé deux fois', T.every((t) => t.entendu('partez').length === 1 && ['h', 'j1', 'j2'].every((id) => t.entendu('arrivee', id).length === 1)) && T.every((t) => { const l = t.entendu('porte').map((d) => d[1] + d[2].portes); return new Set(l).size === l.length && l.length > 3; }));      /* deux portes d’un coup, si le message de la première s’est perdu */
      const l = [].concat(...T.map((t) => t.ecarts)); check('les machines des autres restent à leur place, sans reculer', T.every((t) => !t.faux && t.recul < 0.05 && t.montre / t.regards > 0.7 && t.ombre / t.regards > 0.9) && part(l, 0.95) < 2, 'écart ' + f2(part(l, 0.5)) + ' m, 95 % sous ' + f2(part(l, 0.95)) + ' m ; recul ' + f1(100 * Math.max(...T.map((t) => t.recul))) + ' cm ; bien là ' + Math.round(100 * Math.min(...T.map((t) => t.montre / t.regards))) + ' % du temps');
    });
  });

  /* ---------------------------------------------------------------- 11. n’importe quoi */
  const POISON = [null, 0, -1, 1.5, 1e300, -1e300, 1e15, 9007199254740993, true, '', 'x', 'h', 'j1', 'j9999', '__proto__', 'constructor', 'toString', '<script>alert(1)</script>', '\u202e\u0000\ud800', 'é'.repeat(5000), [], {}, [[]], [null], ['h', 'x'], { length: 1e9 }, { t: 'salon' }, Array(300).fill('h'), Array(60).fill(['j1', 'x', 'y', 'z', 9, 255, 1e9, 1e9])];
  /* un vrai message, abîmé en un, deux ou trois endroits */
  function abimer(m, h) {
    m = copie(m); for (let k = 1 + Math.floor(h() * 3); k > 0; k--) { let o = m, prof = 0; for (;;) { const c = Object.keys(o); if (!c.length) break; const q = c[Math.floor(h() * c.length)]; if (o[q] && typeof o[q] === 'object' && h() < 0.75 && prof++ < 5) { o = o[q]; continue; } if (h() < 0.12) delete o[q]; else o[q] = copie(POISON[Math.floor(h() * POISON.length)]); break; } }
    return m;
  }
  function sain(t) {
    const E = t.E, num = (x, a, b) => typeof x === 'number' && x >= a && x <= b, txt = (x, n) => typeof x === 'string' && x.length <= n && !/[<>\u0000-\u001f\u202e]/.test(x);
    return E.joueurs.length <= 6 && E.joueurs.every((j) => /^(h|j\d+)$/.test(j.id) && txt(j.nom, 14) && j.nom && j.vehicule in QP.VEHICULES && /^#[0-9a-f]{6}$/.test(j.couleur) && num(j.casque, 0, 5) && num(j.charge, 0, 1) && num(j.nouvelles, 0, 1) && (j.ou === 'salon' || j.ou === 'sortie') && num(j.retard, -1e6, 1e6) && num(j.distance, 0, 1e6)) &&
      E.classement.length <= 12 && E.classement.every((x) => txt(x.nom, 14) && num(x.temps, 0, 36000) && num(x.penalites, 0, 36000) && num(x.portes, 0, 500) && ['roule', 'arrive', 'abandon'].includes(x.etat)) && num(E.sortie, 0, 1e6) && (E.depart === null || num(E.depart, 0, 1e15)) && (!E.tour || num(E.tour.rang, 1, 99) && num(E.tour.sur, 1, 99) && /^(h|j\d+)?$/.test(E.tour.puis)) &&
      /^[a-z0-9-]*$/.test(E.reglages.carte + E.reglages.meteo + E.reglages.parcours + E.reglages.depart) && num(E.reglages.heure, 0, 24) && ['balade', 'course', 'zone'].includes(E.reglages.jeu) && Number.isFinite(E.heure());
  }
  partie('folie', 'N’importe quoi, venu du réseau', async () => {
    await sortie([{}, {}, {}], { jeu: 'course', parcours: 'trial-1' }, async (T) => {
      const [a, b, c] = T, h = des(99), pris = []; b.filtre = (x) => { try { pris.push(JSON.parse(x).d); } catch (e) {} return x; }; b.E.pret(true, 1); c.E.pret(true, 1); await passer(500); await dehors(T, 3); rouler(T); await passer(9000); b.E.dire('porte', 1); b.E.dire('klaxon'); b.E.dire('geste', { mot: 'a' }); await passer(600); b.filtre = null;
      const genres = [...new Set(pris.map((m) => m && m.t))], pareils = genres.map((g) => pris.filter((m) => m && m.t === g)); pareils.push([{ t: 'hello', jeu: 'quad', v: 1, name: 'x', jeton: 'abcdefgh12345678', f: { m: 3, n: 'x' } }, { t: 'quoi' }, { t: 'quitter' }]);
      let n = 0, malade = 0; for (let k = 0; k < 220; k++) { for (let i = 0; i < 2; i++) { const l = pareils[Math.floor(h() * pareils.length)]; const m = abimer(l[Math.floor(h() * l.length)], h); if (m && m.t === 'quitte') continue; b.brut(m); n++; } if (k % 40 === 7) { b.brut('{"d":'); b.brut('[]'); b.brut('null'); b.brut('{"d":{"t":"e","e":"' + 'A'.repeat(200000) + '"}}'); } await passer(100); if (!T.every(sain)) malade++; }
      check('un invité envoie ' + n + ' messages abîmés : l’hôte et l’autre invité ne croient rien d’impossible', !malade && !a.faux && !c.faux, malade); check('… et continuent de se voir', a.vus.j2.present === 1 && c.vus.h.present === 1 && a.lui('j2').nouvelles === 1 && c.entendu('etat').length <= 1 && a.E.joueurs.filter((j) => j.id === 'j2').length === 1);
      check('… l’hôte n’a rien changé pour les autres', a.lui('h').nom === 'Anna' && a.lui('j2').nom === 'Chloé' && a.E.classement.filter((x) => x.id === 'j2')[0].etat === 'roule' && a.E.reglages.parcours === 'trial-1');
    });
    await sortie([{}, {}, {}], { jeu: 'zone', parcours: 'trial-1' }, async (T) => {
      const [a, b, c] = T, h = des(7), pris = []; a.filtre = (x) => { try { const m = JSON.parse(x).d; if (m) pris.push(m); } catch (e) {} return x; }; b.E.pret(true, 1); c.E.pret(true, 1); await passer(500); await dehors(T, 3); rouler(T); await passer(9000); a.E.dire('porte', 1); a.E.dire('klaxon'); await passer(600); a.filtre = null; pris.push({ t: 'bienvenue', v: QE.VERSION, i: 'j1', s: pris.filter((m) => m.t === 'salon').pop() });
      const genres = [...new Set(pris.map((m) => m.t))].filter((g) => g !== 'adieu'), pareils = genres.map((g) => pris.filter((m) => m.t === g)); let malade = 0, pire = '';
      for (let k = 0; k < 220; k++) { for (let i = 0; i < 2; i++) { const l = pareils[Math.floor(h() * pareils.length)], m = abimer(l[Math.floor(h() * l.length)], h); if (m.t === 'salon' && h() < 0.7 && typeof m.n === 'number') m.n = 1000 + k; if (m.t === 'bienvenue') m.v = QE.VERSION; if (m.t !== 'adieu') a.brut(m); } await passer(100); [b, c].forEach((t) => { if (!sain(t)) { malade++; pire = pire || JSON.stringify([t.E.joueurs, t.E.classement, t.E.tour, t.E.reglages, t.E.depart]).slice(0, 300); } }); }
      check('un hôte devenu fou ne fait croire à ses invités rien d’impossible', !malade && !b.faux && !c.faux, malade + pire); check('messages de l’hôte abîmés : ' + genres.join(', '), genres.length >= 5);
    });
  });

  /* ---------------------------------------------------------------- 12. les quotas du relais */
  partie('quotas', 'Les quotas du relais', async () => {
    await sortie([{}, {}, {}, {}, {}, {}], { jeu: 'course', parcours: 'speciale-barnabe' }, async (T) => {
      T.slice(1).forEach((t) => t.E.pret(true, 1)); await passer(500); await dehors(T, 0); rouler(T, { vitesse: 14, virage: 1.3 }); await attendre(() => T[0].E.depart !== null, 3000); let k = 0; const bruit = repeter(37, () => { k++; T.forEach((t, i) => { t.E.dire('klaxon'); t.E.pret(k % 2 > 0, (k * 7 % 100) / 100); t.E.presenter({ couleur: '#' + (100000 + 7 * k + i) }); if (k % 80 === i) t.E.dire('porte', { portes: Math.floor(k / 80) + 1 }); }); });
      T.forEach((t) => { t.ecarts = []; }); await passer(26000); bruit.mort = true; const p = T.map((t) => t.pointe());
      check('six téléphones qui virent, klaxonnent et changent d’avis sans arrêt : jamais plus de 200 messages en dix secondes', Math.max(...p) <= 200, 'hôte ' + p[0] + ', invités ' + p.slice(1).join(' '));
      check('personne n’est mis dehors, tout le monde se voit', T.every((t) => !t.dits.some((d) => d[0] === 'etat' && d[2]) && Object.keys(t.vus).length === 5 && Object.keys(t.vus).every((x) => t.vus[x].present === 1)));
      const l = [].concat(...T.map((t) => t.ecarts)); check('… et les machines restent à leur place', part(l, 0.95) < 1.5, '95 % sous ' + f2(part(l, 0.95)) + ' m');
    });
    await sortie([{}, {}, {}], { jeu: 'balade' }, async (T) => {
      const [a, b, c] = T; await dehors(T); rouler(T); await passer(1500); const n0 = a.envois.length; let k = 0;
      const deluge = repeter(44, () => { k++; b.brut([{ t: 'h', a: k }, { t: 'quoi' }, { t: 'hello', jeu: 'quad', v: 1, jeton: 'abcdefgh12345678', f: { m: k } }, { t: 'dit', n: 1000 + k, g: 'klaxon' }, { t: 'moi', f: { m: 1000 + k, n: 'Basile' + k % 9, v: 'grillon', c: '#112233', p: k % 2, k: k % 100, d: 1, o: 1 } }][k % 5]); });
      await passer(15000); deluge.mort = true; check('un invité s’emballe (227 messages en dix secondes) : l’hôte reste sous 200', a.pointe() <= 200, 'pointe ' + a.pointe() + ' ; ' + (a.envois.length - n0) + ' en quinze secondes'); check('… et les autres roulent toujours ensemble', a.vus.j2.present === 1 && c.vus.h.present === 1 && c.lui('h').nouvelles === 1 && a.lui('j2').nouvelles === 1 && a.lui('j2').la);
    });
  });

  /* ================================================================== avec la vraie conduite */
  const RESEAU = { latence: 40, gigue: 20, physique: QP };                      /* d’un téléphone à l’autre : 80 ms, plus 0 à 40 */
  /* deux téléphones et deux machines ; o : { a, b: {id, x, z, cap, vitesse}, oa, ob: (v, s, tel, autre) → ordres, sol: () → S, chaque(i, tel, autre, s), pose : elles ne bougent plus, on épargne leur calcul } */
  async function monter(o, T) {
    /* avant le départ, on est comme en pause : E.toucher est appelé sans que pas() suive, et les contacts ne doivent pas s’empiler */
    [o.a, o.b].forEach((x, i) => { const t = T[i]; t.S = o.sol(); t.v = QP.creer(x.id, t.S, Object.assign({}, x, { vitesse: 0 })); t.w = null; t.parti = false; t.trace = new Trace(); t.max = { v: 0, roulis: 0, tangage: 0, couche: 0, ejecte: false }; t.E.terrain(t.S); });
    await dehors(T); const t1 = temps + 1100;
    T.slice(0, 2).forEach((t, i) => t.tourner((dt) => {
      const x = i ? o.b : o.a, u = T[1 - i], s = (temps - t1) / 1000, m = t.max; t.w = t.E.lire(u.E.moi, t.w);
      if (s >= 0 && !t.parti) { t.parti = true; if (x.vitesse) QP.replacer(t.v, { x: x.x, z: x.z, cap: x.cap, vitesse: x.vitesse }); }
      const j = s < 0 ? ordres({ freins: 1 }) : (i ? o.ob : o.oa)(t.v, s, t, u); t.E.toucher(t.v, !!x.mur); if (!o.pose && s > -0.4) QP.pas(t.v, j, dt); t.E.envoyer(t.v); t.trace.noter(t.E.heure(), t.v);
      if (s >= 0) { m.v = Math.max(m.v, allure(t.v)); m.roulis = Math.max(m.roulis, Math.abs(t.v.roulis)); m.tangage = Math.max(m.tangage, Math.abs(t.v.tangage)); m.couche = Math.max(m.couche, t.v.retourne); m.ejecte = m.ejecte || t.v.pilote.ejecte; if (o.chaque) o.chaque(i, t, u, s, dt); }
    }));
  }
  async function duo(o, T) { await monter(o, T); await passer(1100 + o.duree * 1000); T.forEach((t) => { t.images = null; }); }
  const allure = (v) => Math.hypot(v.v.x, v.v.y, v.v.z), plat = () => QS.essai({ nature: () => NAT.terre, hauteur: () => 0, detail: false });
  const equipage = (o) => [Object.assign({ vehicule: o.a.id }, RESEAU, o.reseau), Object.assign({ vehicule: o.b.id, decalage: 200000, derive: 25 }, RESEAU, o.reseau)];

  /* tout ce que E.envoyer lit d’une machine, à un instant */
  const photo = (v) => Object.assign({}, v, { _s: null, q: Object.assign({}, v.q), v: Object.assign({}, v.v), w: Object.assign({}, v.w), roues: v.roues.map((r) => Object.assign({}, r)), moteur: Object.assign({}, v.moteur), pilote: Object.assign({}, v.pilote), boite: Object.assign({}, v.boite), transmission: Object.assign({}, v.transmission) });

  const bosses = () => QS.essai({ nature: () => NAT.terre, hauteur: (x, z) => 0.10 * Math.sin(x * 0.9) * Math.cos(z * 0.8) + 0.04 * Math.sin(2.1 * x + 1.3 * z) + 0.7 * Math.sin(x / 12) * Math.cos(z / 15), detail: false });
  const pilote = (vit, k, pied) => (v, s) => { const but = vit * (0.75 + 0.25 * Math.sin(s / 2.7 + k)); return ordres({ gaz: v.vitesse < but ? Math.min(pied, 0.25 + 0.3 * (but - v.vitesse)) : 0, freins: v.vitesse > but + 1.5 ? 0.6 : 0, direction: 0.32 * Math.sin(s * 0.8 + 2 * k), mode: '4rm' }); };
  /* de combien chaque roue s’enfonce dans notre sol ; k : ses cotes (QP.preparer) ; pose, air : où le noter, selon qu’elle touche ou non */
  function roues(S, w, k, pose, air) {
    const c = Math.cos(w.cap * Math.PI / 180), q = Math.sin(w.cap * Math.PI / 180), so = { h: 0 };
    w.roues.forEach((r, n) => { let haut = -1e9; for (let b = -4; b <= 4; b++) { const d = b * 0.2 * k.R[n]; S.sonde(r.x + q * d, r.z - c * d, so, r.y); haut = Math.max(haut, so.h + Math.sqrt(k.R[n] * k.R[n] - d * d)); } (r.contact ? pose : air).push(haut - r.y); });
  }

  partie('affichage', 'Ce que l’on voit des autres, en vraie conduite', async () => {
    /* à plus de 18 m l’un de l’autre : tout près, on se montre là où l’on est maintenant, et c’est « Se toucher » qui le juge */
    const o = { a: { id: 'sanglier', x: 0, z: 0, cap: 340 }, b: { id: 'sauterelle', x: 45, z: 0, cap: 20 }, sol: bosses, duree: 8, oa: pilote(9, 0, 1), ob: pilote(12, 1, 0.45) }, m = { p: [], a: [], recul: 0, vit: [], tour: [], roue: [], sous: [], retard: [] }, K = {}, film = [[], []];
    o.chaque = (i, t, u, s, dt) => {
      const w = t.w, j = t.lui(u.E.moi), F = t.E._mesures().joueurs.filter((x) => x.id === u.E.moi)[0].F, a = t.avant, k = K[w.id] = K[w.id] || QP.preparer(w.id, {}); film[i].push(photo(t.v));
      t.tours = t.tours || []; t.tours.push([t.E.heure()].concat(t.v.roues.map((r) => r.angle))); if (s < 2 || w.present < 1) return; if (!t.vu0) t.vu0 = [F.t, w.roues.map((r) => r.angle)]; t.vu1 = [F.t, w.roues.map((r) => r.angle)]; m.retard.push(j.retard); m.pres = Math.min(m.pres || 99, F.pr ? 0 : j.distance);
      t.file = t.file || []; t.file.push([t.E.heure() - j.retard, { x: w.x, y: w.y, z: w.z, q: Object.assign({}, w.q) }]); if (t.file.length > 9) { const f = t.file.shift(), e = u.trace.ecart(f[0], f[1]); if (e) { m.p.push(e.p); m.a.push(e.a); } }      /* l’instant montré ; le vrai trajet est connu un peu plus tard */
      if (a) {                                                                  /* F.P : ce qui est montré : l’origine, puis sa vitesse */
        const P = F.P, V = Math.hypot(P[3], P[5]), pas = (F.t - a.t) / 1000; m.recul = Math.max(m.recul, V > 0.2 ? -((P[0] - a.P[0]) * P[3] + (P[2] - a.P[2]) * P[5]) / V : 0);
        m.vit.push(Math.hypot(...[0, 1, 2].map((i) => P[i] - a.P[i] - (P[3 + i] + a.P[3 + i]) / 2 * pas)));
      }
      t.avant = { t: F.t, P: Array.from(F.P) };
      roues(t.S, w, k, m.roue, m.sous);
    };
    await sortie(equipage(o), null, async (T) => {
      await duo(o, T); const q = (l, p, k) => f1(k * part(l, p)); const tours = (t, h, n) => t.tours.filter((x) => x[0] <= h).pop()[1 + n];
      [0, 1].forEach((i) => { for (let n = 0; n < 4; n++) { const x = T[i].vu0, y = T[i].vu1, vrai = tours(T[1 - i], y[0], n) - tours(T[1 - i], x[0], n); m.tour.push((y[1][n] - x[1][n] - vrai) / Math.max(30, Math.abs(vrai))); } });
      check('l’écart au vrai, à l’instant montré : moins de 6 cm à 95 %', part(m.p, 0.95) < 0.06 && m.pres > 14, 'moitié sous ' + q(m.p, 0.5, 100) + ' cm, 95 % sous ' + q(m.p, 0.95, 100) + ', 99 % sous ' + q(m.p, 0.99, 100) + ' ; ' + f1(T[0].max.v * 3.6) + ' et ' + f1(T[1].max.v * 3.6) + ' km/h dans les bosses');
      check('l’attitude : moins de 3° à 95 %', part(m.a, 0.95) < 3, '95 % sous ' + q(m.a, 0.95, 1) + '°'); check('un retard de 100 à 250 ms, trouvé tout seul', part(m.retard, 0) >= 95 && part(m.retard, 1) <= 255, q(m.retard, 0.5, 1) + ' ms');
      check('aucun retour en arrière visible', m.recul < 0.01, f1(m.recul * 1000) + ' mm au pire'); check('la position suit sa vitesse à chaque image, sans saut', part(m.vit, 0.99) < 0.002 && part(m.vit, 1) < 0.008, f2(1000 * part(m.vit, 0.99)) + ' mm à 99 %, ' + f2(1000 * part(m.vit, 1)) + ' au pire, en retombant');
      check('les roues touchent notre sol, sans s’y enfoncer', part(m.roue, 0.02) > -0.06 && part(m.roue, 0.98) < 0.05 && part(m.sous, 0.98) < 0.03, 'enfoncées de ' + q(m.roue, 0.02, 1000) + ' à ' + q(m.roue, 0.98, 1000) + ' mm ; en l’air, au plus bas ' + q(m.sous, 1, 1000));
      check('elles font autant de tours que les vraies', part(m.tour.map(Math.abs), 0.5) < 0.06 && pire(m.tour.map(Math.abs)) < 0.2, 'à ' + f1(100 * part(m.tour.map(Math.abs), 0.5)) + ' % près ; ' + f1(100 * pire(m.tour.map(Math.abs))) + ' pour celle qui patine le plus');
    });
    /* les mêmes trajets, rejoués sur un réseau deux fois plus lent et deux fois moins régulier : le retard s’allonge, l’écart non */
    const l = [], d = []; let recul = 0;
    await sortie(equipage(Object.assign(o, { reseau: { latence: 80, gigue: 40 } })), null, async (T) => {
      await dehors(T); T.forEach((t, i) => { let n = 0; t.trace = new Trace(); t.tourner(() => {
        const v = film[i][n++], u = T[1 - i]; if (!v) return; t.E.envoyer(v); t.trace.noter(t.E.heure(), v); const w = t.w = t.E.lire(u.E.moi, t.w), j = t.lui(u.E.moi), a = t.avant; t.avant = w.present < 1 ? null : { x: w.x, z: w.z }; if (n < 90 || w.present < 1) return;
        const e = u.trace.ecart(t.E.heure() - j.retard, w), V = Math.hypot(w.v.x, w.v.z); if (e) l.push(e.p); d.push(j.retard); if (a && V > 0.2) recul = Math.max(recul, -((w.x - a.x) * w.v.x + (w.z - a.z) * w.v.z) / V);
      }); });
      await passer(o.duree * 1000);
    });
    check('réseau deux fois plus lent et moins régulier : il s’attarde un peu plus, sans se tromper davantage', l.length > 500 && part(l, 0.95) < 0.07 && part(d, 1) <= 425 && recul < 0.01, '95 % sous ' + f1(100 * part(l, 0.95)) + ' cm, 99 % sous ' + f1(100 * part(l, 0.99)) + ', avec ' + f1(part(d, 0.5)) + ' ms de retard');
  });

  partie('spectacle', 'Regarder un ami de loin', async () => {
    const o = { a: { id: 'sauterelle' }, b: { id: 'sanglier' } };
    await sortie(equipage(o), { jeu: 'course', parcours: 'speciale-barnabe' }, async (T) => {
      const [a, b] = T, roule = pilote(7, 1, 0.5), k = QP.preparer('sanglier', {}), loin = [], pres = []; let l = null; b.E.pret(true, 1); await passer(400);
      T.forEach((t, i) => { t.S = bosses(); t.v = QP.creer(i ? 'sanglier' : 'sauterelle', t.S, i ? { x: 900, z: 0, cap: 20 } : { x: 0, z: 0 }); t.E.terrain(t.S); }); await dehors(T, 3); await attendre(() => a.E.depart !== null, 3000); await passer(4200);
      T.forEach((t, i) => t.tourner((dt) => { t.w = t.E.lire(T[1 - i].E.moi, t.w); QP.pas(t.v, i ? roule(t.v, temps / 1000) : ordres({ freins: 1 }), dt); t.E.envoyer(t.v); if (!i && l && t.w.present === 1) roues(t.S, t.w, k, l, []); }));
      const cadence = async (s) => { const n = b.E._mesures().etats; await passer(1000 * s); return (b.E._mesures().etats - n) / s; }, creux = (x) => Math.max(Math.abs(part(x, 0.02)), Math.abs(part(x, 0.98)));
      await passer(3000); const avant = await cadence(5); a.E.dire('porte', 3); a.E.dire('arrivee', { temps: 9, penalites: 0 }); await passer(800); const apres = await cadence(8);      /* huit secondes : un slalom entier (pilote) ; plus court, tout dépendrait de l’endroit où l’on compte */
      check('à 900 m de tous, deux états par seconde suffisent ; un arrivé le regarde : il en envoie autant qu’il en faut', avant < 2.3 && apres > 2.6, f1(avant) + ' puis ' + f1(apres) + ' par seconde');
      l = loin; await passer(4000); a.E.regarder('j1'); l = null; await passer(300); l = pres; await passer(5000); l = null;
      check('celui que suit notre caméra pose ses roues sur notre sol, si loin que soit notre machine', pres.length > 400 && creux(pres) < 0.06 && creux(loin) > 1.5 * creux(pres), 'à ' + f1(1000 * creux(pres)) + ' mm près ; ' + f1(1000 * creux(loin)) + ' sans le dire');
      a.E.regarder(null);
    });
  });

  /* l’écart entre deux machines vues du ciel, deux bâtons arrondis à leurs cotes ; négatif : l’une est dans l’autre */
  function jeu(v, w) {
    const K = QP.VEHICULES[v.id].gabarit, M = QP.VEHICULES[w.id].gabarit, bout = (q, l) => [2 * (q.x * q.z + q.y * q.w) * l, (1 - 2 * (q.x * q.x + q.y * q.y)) * l], a = bout(v.q, K.l / 2 - K.L / 2), b = bout(w.q, M.l / 2 - M.L / 2); let d = 1e9;
    for (let i = -8; i < 9; i++) for (let k = -8; k < 9; k++) d = Math.min(d, Math.hypot(v.x + a[0] * i / 8 - w.x - b[0] * k / 8, v.z + a[1] * i / 8 - w.z - b[1] * k / 8));
    return d - K.L / 2 - M.L / 2;
  }
  const plage = (l) => Math.max(...l) - Math.min(...l);
  partie('contact', 'Se toucher', async () => {
    const roule = (vit) => (v) => ordres({ gaz: v.vitesse < vit ? 0.5 : 0.1 }), rien = () => ordres(), frein = () => ordres({ freins: 1 }), vu = { dedans: 0, choc: 0, loin: 0 };
    /* chaque scène : [titre, sorts des deux, durée, ce qui doit être vrai, ce qu’on en dit] */
    const scenes = [
      ['pousser au pas : l’autre roule devant, doucement', { a: { id: 'sanglier', x: 0, z: 3.8 }, b: { id: 'grillon', x: 0.2, z: 0 }, oa: (v) => ordres({ gaz: v.vitesse < 1.2 ? 0.35 : 0, mode: '4rm' }), ob: rien, duree: 4 }, (A, B) => B.v.z < -1 && B.max.v < 1.9 && A.max.roulis < 5 && B.max.roulis < 5, (A, B) => 'poussé de ' + f1(-B.v.z) + ' m, à ' + f1(B.max.v * 3.6) + ' km/h au plus'],
      ['se frôler à 30 km/h : on ne se renverse pas', { a: { id: 'sanglier', x: 0, z: 0, cap: 0, vitesse: 8.3 }, b: { id: 'grillon', x: 2.6, z: 0.3, cap: 353, vitesse: 8.3 }, oa: roule(8.3), ob: roule(8.3), duree: 2.4 }, (A, B) => A.max.roulis < 12 && B.max.roulis < 12 && !A.max.couche && !B.max.couche && !A.max.ejecte && !B.max.ejecte, (A, B) => 'roulis ' + f1(A.max.roulis) + ' et ' + f1(B.max.roulis) + '°, vitesse ' + f1(allure(A.v) * 3.6) + ' et ' + f1(allure(B.v) * 3.6) + ' km/h à la fin'],
      ['suivre à 30 km/h et toucher : un simple coup de pare-chocs', { a: { id: 'sanglier', x: 0, z: 5, cap: 0, vitesse: 8.8 }, b: { id: 'sanglier', x: 0.2, z: 0, cap: 0, vitesse: 7.4 }, oa: roule(8.8), ob: roule(7.4), duree: 2.8 }, (A, B) => A.max.roulis < 6 && B.max.roulis < 6 && B.max.v < 10.5 && !A.max.ejecte && !B.max.ejecte, (A, B) => 'roulis ' + f1(Math.max(A.max.roulis, B.max.roulis)) + '°, ' + f1(allure(A.v) * 3.6) + ' et ' + f1(allure(B.v) * 3.6) + ' km/h à la fin'],
      ['de face, 2 × 20 km/h : un choc, pas une explosion', { a: { id: 'sanglier', x: 0, z: 9, cap: 0, vitesse: 5.5 }, b: { id: 'sanglier', x: 0.2, z: -9, cap: 180, vitesse: 5.5 }, oa: rien, ob: rien, duree: 3 }, (A, B) => A.max.v < 6.5 && B.max.v < 6.5 && !A.max.couche && !B.max.couche && Math.abs(A.v.y) < 1 && A.v.z > B.v.z, (A, B) => 'jamais plus de ' + f1(Math.max(A.max.v, B.max.v) * 3.6) + ' km/h, roulis ' + f1(Math.max(A.max.roulis, B.max.roulis)) + '°'],
      ['percuté à l’arrêt, à 40 km/h : il part devant, on ne passe pas au travers', { a: { id: 'sauterelle', x: 0.15, z: 37.5, cap: 0, vitesse: 11.1 }, b: { id: 'sanglier', x: 0, z: 0, cap: 0 }, oa: (v, s) => ordres({ gaz: s < 3.3 && v.vitesse < 11.1 ? 0.6 : 0 }), ob: rien, duree: 5 }, (A, B) => A.v.z > B.v.z + 1.4 && B.v.z < -2 && !A.max.ejecte && !B.max.ejecte && A.max.roulis < 15 && B.max.roulis < 15, (A, B) => 'poussé de ' + f1(-B.v.z) + ' m, à ' + f1(B.max.v * 3.6) + ' km/h au plus'],
      ['posés au même point, dans le même sens : ils se séparent aussi', { a: { id: 'sanglier', x: 0, z: 0 }, b: { id: 'sanglier', x: 0, z: 0 }, oa: rien, ob: rien, duree: 4 }, (A, B) => A.max.v < 2.5 && B.max.v < 2.5 && A.max.roulis < 15 && jeu(A.v, B.v) > 0, (A, B) => 'au plus ' + f1(Math.max(A.max.v, B.max.v) * 3.6) + ' km/h, ' + f2(jeu(A.v, B.v)) + ' m entre elles'],
      ['posés l’un dans l’autre : ils se séparent sans bondir', { a: { id: 'grillon', x: 0, z: 0 }, b: { id: 'tarasque', x: 0.3, z: -0.2, cap: 40 }, oa: rien, ob: rien, duree: 3.2 }, (A, B) => A.max.v < 4 && B.max.v < 4 && A.max.roulis < 25 && Math.hypot(A.v.x - B.v.x, A.v.z - B.v.z) > 0.9 && allure(A.v) < 0.8 && allure(B.v) < 0.8, (A, B) => 'au plus ' + f1(Math.max(A.max.v, B.max.v) * 3.6) + ' km/h, à ' + f2(Math.hypot(A.v.x - B.v.x, A.v.z - B.v.z)) + ' m à la fin']
    ];
    for (const [nom, o, juste, mots] of scenes) await sortie(equipage(Object.assign(o, { sol: plat })), null, async (T) => { let touche = 0; const suivi = nom.indexOf('posés') < 0, ou = /face|40/.test(nom) ? 'choc' : 'dedans'; o.chaque = (i, t, u, s) => { const j = t.E._mesures().joueurs.filter((x) => x.id === u.E.moi)[0]; if (s < 0.4 || t.w.present < 1) return; const e = suivi ? jeu(t.v, t.w) : 0; vu[ou] = Math.min(vu[ou], e); if (j.C && j.C.touche) { touche++; if (!/40/.test(nom)) vu.loin = Math.max(vu.loin, e); } };      /* à 40 km/h, on avance de dix-huit centimètres par image */ await duo(o, T); check(nom, juste(T[0], T[1]) && touche > 0, mots(T[0], T[1])); });
    /* dans un seul téléphone, la physique elle-même laisse les pare-chocs s’enfoncer de 1 à 5 cm dans ces scènes, de 14 cm de face */
    check('on se touche là où l’on se voit : ni l’un dans l’autre, ni poussé par le vide', vu.dedans > -0.25 && vu.choc > -0.35 && vu.loin < 0.25, 'au pire ' + f1(-100 * vu.dedans) + ' cm l’un dans l’autre, ' + f1(-100 * vu.choc) + ' dans un grand choc ; jamais plus de ' + f1(100 * vu.loin) + ' cm entre deux machines qui se poussent');
    /* de face, 2 × 54 km/h, à travers le réseau : tout près, son image n’a pas fini de rattraper son retard. C’est bien lui que l’on heurte, tous les deux, et personne ne s’efface. Un mètre au plus sur un
       réseau lent (90 cm avant le 27 décembre) : plus fortes, les machines tiennent leur allure jusqu’au choc ; trente tirages, 92 cm au pire */
    for (const [latence, gigue] of [[40, 20], [90, 50]]) for (const vit of [10, 15]) {
      const o = { a: { id: 'sanglier', x: 0, z: 2.4 * vit, vitesse: vit }, b: { id: 'sanglier', x: 0.2, z: -2.4 * vit, cap: 180, vitesse: vit }, oa: roule(vit), ob: roule(vit), duree: 3.4, sol: plat, reseau: { latence, gigue } }, m = { la: 1, jeu: 9, reste: [99, 99] };
      o.chaque = (i, t, u, s) => { if (s < 1) return; m.la = Math.min(m.la, t.w.present); m.jeu = Math.min(m.jeu, jeu(t.v, u.v)); m.reste[i] = Math.min(m.reste[i], allure(t.v)); };
      await sortie(equipage(o), null, async (T) => { await duo(o, T); check('de face, 2 × ' + f1(3.6 * vit) + ' km/h, réseau à ' + latence + ' ± ' + gigue + ' ms : on se heurte tous les deux, personne ne s’efface', m.la === 1 && m.jeu > (latence > 60 ? -1 : -0.9) && pire(m.reste) < 0.5 * vit, 'présent à ' + f2(m.la) + ' au moins ; ' + f1(100 * Math.max(0, -m.jeu)) + ' cm l’un dans l’autre ; il reste ' + f1(3.6 * m.reste[0]) + ' et ' + f1(3.6 * m.reste[1]) + ' km/h'); });
    }
    /* un ami en pause (« mur ») : ni les gaz tenus, ni un choc, ni la plus lourde ne le déplacent. J’arrive sur lui au petit trot en gardant les gaz, puis lancé, gaz à fond, en quatre roues motrices */
    for (const [va, vb, cap, z] of [['grillon', 'sanglier', 90, 7], ['tarasque', 'sanglier', 60, 7], ['sanglier', 'tarasque', 90, 7], ['tarasque', 'grillon', 0, 12], ['sanglier', 'sanglier', 90, 12]]) {
      const fond = z > 7, m = { dedans: 0, la: 0, vit: 0 }, o = { a: { id: va, x: 0, z, vitesse: 1.7 }, b: { id: vb, x: 0, z: 0, cap, mur: true }, oa: fond ? () => ordres({ gaz: 1, mode: '4rm' }) : roule(1.7), ob: () => ordres({ parking: true }), duree: 5.5, sol: plat, reseau: { latence: 90, gigue: 30 } };
      o.chaque = (i, t, u) => { if (i) return; m.dedans = Math.max(m.dedans, -jeu(t.v, u.v)); const j = t.E._mesures().joueurs.filter((x) => x.id === u.E.moi)[0]; if (j.C && j.C.touche) m.la++; else if (!m.la) m.vit = allure(t.v); };
      await sortie(equipage(o), null, async (T) => { await duo(o, T); const d = Math.hypot(T[1].v.x, T[1].v.z); check('un ami en pause est un mur : j’arrive sur lui à ' + f1(3.6 * m.vit) + ' km/h (' + va + ', ' + vb + '), et je garde les gaz' + (fond ? ' à fond' : ''), m.la > 0 && m.dedans < 0.25 && d < 0.02 && !T[0].max.ejecte && T[0].max.couche === 0, 'j’entre dans sa machine de ' + f1(100 * m.dedans) + ' cm au plus ; elle recule de ' + f1(100 * d) + ' cm'); });
    }
    /* à l’arrêt, flanc contre flanc, sans frein ni frein de parc, sur un réseau lent : rien ne bouge */
    const o = { a: { id: 'sanglier', x: 0, z: 0 }, b: { id: 'grillon', x: 1.05, z: 0.1 }, oa: rien, ob: frein, duree: 6, sol: plat, reseau: { latence: 80, gigue: 40 } }, p = [[], []]; o.chaque = (i, t, u, s) => { if (s > 3.5) p[i].push([t.v.x, t.v.z, t.w.x, t.w.z, allure(t.v)]); };
    await sortie(equipage(o), null, async (T) => { await duo(o, T); const l = [].concat(...p.map((q) => [0, 1, 2, 3].map((k) => plage(q.map((x) => x[k]))))); check('à l’arrêt, flanc contre flanc, on ne vibre pas, ni chez soi ni chez l’autre (réseau à 240 ms)', pire(l) < 0.005 && pire(p[0].concat(p[1]).map((x) => x[4])) < 0.005, f2(1000 * pire(l)) + ' mm en deux secondes et demie, jamais plus de ' + f2(1000 * pire(p[0].concat(p[1]).map((x) => x[4]))) + ' mm/s'); });
  });

  /* un iPhone qui se fige quelques dixièmes de seconde, cela arrive tous les jours : un message, une photo, une appli qui s’ouvre */
  partie('fige', 'Un téléphone se fige un instant', async () => {
    const lent = { latence: 120, gigue: 80 }, dit = (m) => 'présent à ' + f2(m.la) + ' au moins, recul ' + f1(1000 * m.recul) + ' mm, allure de ' + f2(m.min) + ' à ' + f2(m.max) + ' fois la sienne, juste à ' + f1(100 * m.fin) + ' cm près ensuite';
    /* de loin. Sa machine est d’un coup des mètres derrière l’endroit où on la montre : on l’attend. Elle ne disparaît pas, ne recule pas, ne bondit pas */
    for (const image of [false, true]) for (const [vit, ms, virage, reseau, fois] of [[3, 700, 0], [6, 700, 0.3], [8, 700, 0, lent], [10, 500, 0, null, 17], [14, 300, 0.2], [14, 600, 0, lent], [20, 700, 0]]) await sortie([Object.assign({}, reseau), Object.assign({ decalage: 200000, derive: 25 }, reseau)], null, async (T) => {
      const [a, b] = T, m = { la: 1, recul: 0, min: 9, max: 0, fin: 9 }; let juge = false, av = null; await dehors(T);
      a.v = new Engin(a.lui('h').vehicule, 0, 0, 0.4); b.v = new Engin(b.lui('j1').vehicule, 40, 0, 0.4); a.trace = new Trace();
      a.tourner((dt) => { a.v.avance(dt, vit, virage); a.E.envoyer(a.v); a.trace.noter(a.E.heure(), a.v); });
      b.tourner((dt) => {
        b.v.avance(dt, vit, virage); b.E.envoyer(b.v); const w = b.w = b.E.lire('h', b.w); if (!juge) return; m.la = Math.min(m.la, w.present);
        if (av) { const V = Math.hypot(w.v.x, w.v.z) || 1, d = V > 0.05 ? ((w.x - av.x) * w.v.x + (w.z - av.z) * w.v.z) / V : 0; m.recul = Math.max(m.recul, -d); m.min = Math.min(m.min, d / dt / vit); m.max = Math.max(m.max, d / dt / vit); } av = { x: w.x, z: w.z };
        const e = a.trace.ecart(b.E.heure() - b.lui('h').retard, w); if (e) m.fin = e.p;
      });
      await passer(5000); juge = true; for (let i = 0; i < (fois || 3); i++) { if (image) a.bloquer(ms); else a.figer(ms); await passer(ms + (fois ? 2515 : 2600 + 130 * i)); }      /* dix-sept fois, à quinze millisecondes d’écart : à tous les instants de son battement (battre), qui ne doit pas y voir une pause, ni au réveil, ni quand l’image seule est en retard */
      check('à ' + f1(3.6 * vit) + ' km/h, ' + (image ? 'l’image seule ' : '') + 'figé' + (image ? 'e ' : ' ') + f1(ms / 1000) + ' s' + (virage ? ', en virage' : '') + (reseau ? ', réseau lent' : '') + (fois ? ', à n’importe quel instant' : '') + ' : on l’attend, il reste là', m.la > 0.7 && m.recul < 0.001 && m.max < 1.12 && m.fin < 0.12, dit(m));
    });
    /* derrière une autre appli, page cachée : là, c’est une vraie pause ; on le voit tout de suite, et sa machine reste */
    for (const cache of [true, false]) await sortie([{}, { decalage: 200000 }], null, async (T) => {
      const [a, b] = T; let arret = 0, la = 1; await dehors(T); a.v = new Engin(a.lui('h').vehicule, 0, 0, 0.4); b.v = new Engin(b.lui('j1').vehicule, 30, 0, 0.4); a.tourner((dt) => { a.v.avance(dt, 5, 0); a.E.envoyer(a.v); }); await passer(3000);
      const debut = temps; b.tourner((dt) => { b.E.envoyer(b.v); const w = b.w = b.E.lire('h', b.w), n = b.lui('h').nouvelles; if (!arret && Math.hypot(w.v.x, w.v.z) < 0.05 && Math.hypot(w.x - a.v.x, w.z - a.v.z) < 0.1) arret = temps - debut; if (temps - debut > 4000) la = Math.min(la, w.present, n); }); await passer(1000);
      if (cache) a.E.pause(); const t0 = temps - debut; a.bloquer(9000); await passer(8000); arret -= t0;
      check(cache ? 'page cachée : on le voit arrêté, au bon endroit, presque tout de suite' : 'page visible, mais plus une image : on attend d’en être sûr, puis de même', arret > 0 && arret < (cache ? 2000 : 3600) && la === 1, 'au bout de ' + f1(arret / 1000) + ' s ; présent à ' + f2(la) + ' ensuite');
    });
    /*
     * Ce que fait son image sous mes yeux, image par image, dans ses propres axes : à quelle vitesse elle recule, avance, glisse de côté (m/s), pivote (°/s, vers la droite) ; combien de fois elle s’efface ; de
     * combien elle passe sous le sol. fait(a, b, m) : ce qui lui arrive, au bout de cinq secondes ; je le regarde de l’endroit ou, sans rien d’autre à faire
     */
    async function regarde(o, fait) {
      const m = { la: 1, fondus: 0, recul: 0, vite: 0, cote: 0, droite: 0, gauche: 0, sous: 0, loin: 9, juge: false };
      await sortie([Object.assign({}, o.reseau), Object.assign({ decalage: 200000, derive: 25 }, o.reseau)], null, async (T) => {
        const [a, b] = T, R = Math.PI / 180; let p = null; await dehors(T); a.vit = o.vit; a.v = new Engin(a.lui('h').vehicule, 0, 0, 0.4); b.v = new Engin(b.lui('j1').vehicule, o.ou[0], o.ou[1], 0); a.v.y = b.v.y = 0; b.E.terrain(plat());
        a.tourner((dt) => { if (a.pas) a.pas(dt); else a.v.avance(dt, a.vit, o.virage || 0); a.E.envoyer(a.v, !!a.fondu); });
        b.tourner(() => {
          b.E.envoyer(b.v); const w = b.w = b.E.lire('h', b.w), c = w.cap * R; if (m.juge && p) {
            m.la = Math.min(m.la, w.present); if (p.la > 0.5 && w.present <= 0.5) m.fondus++;
            if (w.present > 0.2 && p.la > 0.2) { const x = 60 * (w.x - p.x), z = 60 * (w.z - p.z), u = x * Math.sin(c) - z * Math.cos(c), t = 60 * ((w.cap - p.cap + 540) % 360 - 180); m.recul = Math.max(m.recul, -u); m.vite = Math.max(m.vite, u); m.cote = Math.max(m.cote, Math.abs(x * Math.cos(c) + z * Math.sin(c))); m.droite = Math.max(m.droite, t); m.gauche = Math.max(m.gauche, -t); m.sous = Math.max(m.sous, -w.y); }
          }
          p = { x: w.x, z: w.z, cap: w.cap, la: w.present }; m.present = w.present; m.loin = Math.hypot(w.x - a.v.x, w.z - a.v.z);
        });
        await passer(5000); m.juge = true; await fait(a, b, m);
      });
      return m;
    }
    const vu = (m) => 'recul à ' + f1(m.recul) + ' m/s au plus, avance à ' + f1(m.vite) + ', de côté ' + f1(m.cote) + ' ; présent à ' + f2(m.la) + ' au moins, effacé ' + m.fondus + ' fois ; à ' + f1(100 * m.loin) + ' cm de lui à la fin';
    {
      /* il s’arrête juste au dégel : son image, partie trop loin devant, revient au pas, ou s’efface ; elle ne file pas en arrière */
      for (const [nom, frein] of [['il freine à fond', 8], ['il bute contre un arbre', 1e9]]) for (const [vit, ms] of [[8, 500], [14, 700]]) {
        const m = await regarde({ vit, ou: [30, 0] }, async (a) => { for (let i = 0; i < 4; i++) { a.vit = vit; await passer(2500 + 40 * i); a.figer(ms); await passer(ms + 60); a.pas = (dt) => { a.vit = Math.max(0, a.vit - frein * dt); a.v.avance(dt, a.vit, 0); }; await passer(5000); a.pas = null; } });
        check('figé ' + f1(ms / 1000) + ' s à ' + f1(3.6 * vit) + ' km/h, puis ' + nom + ' : son image ne file pas en arrière', m.recul < 1.6 && m.loin < 0.12, vu(m));
      }
      /* un téléphone qui rame : une image tous les deux dixièmes de seconde, deux secondes durant. Sa machine n’avance qu’à demi ; on la voit ralentir, sans la perdre ni la voir sauter */
      let m = await regarde({ vit: 10, ou: [30, 0] }, async (a) => { for (let k = 0; k < 3; k++) { for (let i = 0; i < 10; i++) { a.bloquer(200); await passer(220); } await passer(2500); } });
      check('son écran rame deux secondes : on le voit ralentir, sans l’effacer ni reculer', m.fondus === 0 && m.recul < 0.05 && m.vite < 12.5 && m.loin < 3, vu(m));
      /* figé en l’air : sa machine n’est pas retombée, mais nous la croyons en route vers le sol. Elle ne passe pas dessous */
      m = await regarde({ vit: 12, ou: [30, 0] }, async (a) => { for (let i = 0; i < 4; i++) { let t = 0; a.pas = (dt) => { t += dt; a.v.avance(dt, 12, 0); a.v.v.y = 5 - 9.81 * t; a.v.y = 5 * t - 4.905 * t * t; a.v.air = 1; if (a.v.y <= 0) { a.v.y = a.v.v.y = a.v.air = 0; a.pas = null; } a.v.roues.forEach((r) => { r.contact = !a.v.air; }); }; await passer(250 + 130 * i); a.figer(700); await passer(3500); } });
      check('figé en plein saut : on ne le voit pas s’enfoncer sous terre', m.sous < 0.4, 'au plus bas, ' + f2(m.sous) + ' m sous le sol ; ' + vu(m));
      /* « Au départ », « Demi-tour » : son jeu se fige sous un fondu, puis repose sa machine ailleurs. Elle s’efface une fois, sans reculer */
      m = await regarde({ vit: 15, ou: [30, 0] }, async (a) => { for (let i = 0; i < 4; i++) { a.fondu = true; a.pas = () => {}; await passer(170 + 300 * i); a.v.x += 40; a.v.z += 25; a.fondu = false; a.pas = null; await passer(4000); } });
      check('un fondu de son jeu, puis sa machine reposée ailleurs : elle s’efface une fois, sans filer en arrière', m.fondus === 4 && m.recul < 1.6 && m.loin < 4, vu(m));
      /* page cachée, et sa dernière image datait déjà : son image revient au pas là où il est, et n’est plus qu’une ombre */
      for (const ms of [0, 150, 250]) {
        m = await regarde({ vit: 8, ou: [30, 0] }, async (a, b, m) => { if (ms) { a.bloquer(20000); await passer(ms); } a.E.pause(); a.dormir(); await passer(5000); a.vit = 0; a.bloque = false; a.reveiller(); await passer(4000); });      /* au réveil, js/online.js vérifie la connexion quatre secondes durant */
        check('page cachée' + (ms ? ', ' + ms + ' ms après sa dernière image' : '') + ' : son ombre s’arrête là où il est, sans filer en arrière ; il revient, elle redevient sa machine', m.recul < 1.6 && m.loin < 0.05 && m.la > 0.3 && m.la < 0.5 && m.present === 1, vu(m));
      }
    }
    /* de près, en vraie conduite : b suit ce qu’il voit de a */
    const tient = (vit) => (v) => ordres({ gaz: v.vitesse < vit ? Math.min(1, 0.3 + 0.5 * (vit - v.vitesse)) : 0.05 });
    const suit = (vit, loin) => (v, s, t) => { const but = vit + 0.8 * (v.z - t.w.z - loin), e = but - v.vitesse; return ordres({ gaz: e > 0 ? Math.min(1, 0.3 + 0.5 * e) : 0, freins: e < -0.8 ? Math.min(0.8, -0.25 * e) : 0 }); };
    const place = (m) => m.la > 0.7 && m.jeu > 1 && !m.coups, serre = (m) => m.la > 0.7 && m.coups > 0 && m.vide < 0.7 && m.centre > 0.5,      /* 70 cm (60 avant le 27 décembre) : plus fortes, elles suivent vraiment à 50 km/h */
      passe = (m) => m.la < 0.05 && m.vide < 0.6 && m.centre > 0.5;
    for (const [loin, vit, ms, titre, juste] of [
      [7, 7, 700, 'il ralentit devant moi, je ne le touche pas', place], [11, 11, 700, 'de même', place],
      [4, 11, 400, 'il me tombe dessus, et je ne le sens que là où je le vois', serre], [5, 14, 400, 'de même', serre],
      [7, 11, 1000, 'le voilà en fait derrière moi : il s’efface, plutôt que de me passer au travers, et reparaît là où je le sens', passe], [4, 7, 1000, 'de même', passe], [9, 14, 1000, 'de même', passe]
    ]) {
      const o = { a: { id: 'sanglier', x: 0, z: 0, vitesse: vit }, b: { id: 'sauterelle', x: 0, z: loin, vitesse: vit }, oa: tient(vit), ob: suit(vit, loin), sol: plat, duree: 8 }, m = { la: 1, jeu: 9, vide: 0, coups: 0, centre: 9 };
      o.chaque = (i, t, u, s) => { if (s < 4) return; if (!i) { if (!t.vuFige) { t.vuFige = true; t.figer(ms); } return; } const w = t.w, e = jeu(t.v, w), C = t.E._mesures().joueurs.filter((x) => x.id === u.E.moi)[0].C; m.la = Math.min(m.la, w.present); if (w.present > 0.5) { m.jeu = Math.min(m.jeu, e); m.centre = Math.min(m.centre, Math.hypot(w.x - t.v.x, w.z - t.v.z)); if (C && C.touche) { m.coups++; m.vide = Math.max(m.vide, e); } } };
      await sortie(equipage(o), null, async (T) => { await duo(o, T); check('à ' + loin + ' m derrière lui, à ' + f1(3.6 * vit) + ' km/h, figé ' + f1(ms / 1000) + ' s : ' + titre, juste(m), 'présent à ' + f2(m.la) + ' au moins, ' + f1(m.jeu) + ' m entre nous au moins' + (m.coups ? ', touché à ' + f2(Math.max(0, m.vide)) + ' m de son image au plus' : '')); });
    }
    /* il cache sa page, comme dans la partie : E.pause(), plus une image, et le téléphone s’endort (vif : au bout de combien de temps). Il revient : sa machine est à l’arrêt, freinée (js/sim/quad-jeu.js, versHalte) */
    const cacher = (t, ms, vif) => { t.E.pause(); t.bloque = true; poser(temps + vif, () => t.dormir()); poser(temps + ms, () => { t.reveiller(); t.bloque = false; t.cache = true; QP.immobiliser(t.v); }); };
    {
      /* figé dans un virage, puis en plein demi-tour : son image l’attend sur son arc, sans pivoter à l’envers */
      for (const [vit, guidon, ms, titre] of [[8, 0.25, 900, 'dans un virage'], [3.5, 1, 900, 'en plein demi-tour']]) {
        const o = { a: { id: 'sanglier', x: 0, z: 0, vitesse: vit }, b: { id: 'sauterelle', x: 25, z: -16 }, oa: (v, s) => ordres({ gaz: v.vitesse < vit ? Math.min(1, 0.15 + 0.25 * (vit - v.vitesse)) : 0, direction: s > 2 ? guidon : 0, mode: '4rm' }), ob: () => ordres({ freins: 1 }), sol: plat, duree: 17 }, m = { envers: 0, la: 1, tour: 0 };
        o.chaque = (i, t, u, s, dt) => { if (s < 4.5) return; if (!i) { const n = Math.floor((s - 4.5) / 3.1); if (n !== t.gels && n < 4) { t.gels = n; m.tour = Math.max(m.tour, Math.abs(t.v.w.y) * 57.3); t.figer(ms); } return; } const w = t.w; m.la = Math.min(m.la, w.present); if (t.cap0 !== undefined && ((w.cap - t.cap0 + 540) % 360 - 180) / dt < -10) m.envers += dt; t.cap0 = w.cap; };
        await sortie(equipage(o), null, async (T) => { await duo(o, T); check('figé quatre fois ' + titre + ', où il tourne de ' + Math.round(m.tour) + '° par seconde : son image l’attend sur son arc, sans pivoter à l’envers', m.envers < 0.6 && m.la > 0.7, 'à l’envers pendant ' + f2(m.envers) + ' s en tout ; présent à ' + f2(m.la) + ' au moins'); });
      }
      /* face à face, il se fige juste avant le choc : je le sens, et son image ne bondit pas quand il se réveille */
      for (const [va, vb, ms, avant] of [[9, 9.6, 910, 0.45], [9.1, 5.6, 690, 0.5]]) {
        const dure = ms / 1000 - 0.1, fonce = (vit) => (v, s) => (s < 4.5 ? ordres({ gaz: v.vitesse < vit ? Math.min(1, 0.3 + 0.5 * (vit - v.vitesse)) : 0.05 }) : ordres({})), m = { choc: 0, bond: 0 };
        const o = { a: { id: 'sanglier', x: 0.2, z: -va * (4.2 - dure), cap: 180, vitesse: va }, b: { id: 'sauterelle', x: 0, z: vb * 4.2, vitesse: vb }, oa: fonce(va), ob: fonce(vb), sol: plat, duree: 8 };
        o.chaque = (i, t, u, s, dt) => {
          if (!i) { if (s >= 4.2 - dure - avant && !t.parti2) { t.parti2 = true; t.figer(ms); } return; } if (s < 1) return;
          const w = t.w, p = t.P; if (p) { m.choc = Math.max(m.choc, Math.hypot(t.v.v.x - p.vx, t.v.v.z - p.vz)); if (p.la > 0.5 && w.present > 0.5) m.bond = Math.max(m.bond, Math.hypot(w.x - p.x - w.v.x * dt, w.z - p.z - w.v.z * dt)); } t.P = { x: w.x, z: w.z, la: w.present, vx: t.v.v.x, vz: t.v.v.z };
        };
        await sortie(equipage(o), null, async (T) => { await duo(o, T); check('face à face, il se fige ' + f1(ms / 1000) + ' s juste avant le choc : je le sens, et son image ne bondit pas', m.choc > 1 && m.bond < 0.3, 'choc ' + f1(m.choc) + ' m/s en une image ; bond au plus ' + f2(m.bond) + ' m'); });
      }
      /* … et lui, à son réveil ? Il sent le choc aussi, et mon image, chez lui, ne se colle pas à sa machine pour bondir ensuite. Trois tirages du réseau, deux au moins : réveillé à cet instant précis,
         trois fois sur quarante, il passe pendant que mon image rejoint sa place. (Avant le 27 décembre, c’est l’autre, celui que l’on n’avait pas figé, qui ne sentait presque jamais rien.) */
      for (const [va, vb, ms, avant, dx] of [[14.1, 14.4, 900, 1.16, -0.32], [14.8, 14.7, 1100, 0.29, 0.03]]) {
        const dure = ms / 1000 - 0.1, fonce = (vit) => (v, s) => (s < 5 ? ordres({ gaz: v.vitesse < vit ? Math.min(1, 0.3 + 0.5 * (vit - v.vitesse)) : 0.05 }) : ordres({})), l = []; let m = null;
        const o = { a: { id: 'sanglier', x: dx, z: -va * (4.2 - dure), cap: 180, vitesse: va }, b: { id: 'grillon', x: 0, z: vb * 4.2, vitesse: vb }, oa: fonce(va), ob: fonce(vb), sol: plat, duree: 8, reseau: { latence: 90, gigue: 50 } };
        o.chaque = (i, t, u, s, dt) => {
          if (i) return; if (s >= 4.2 - dure - avant && !t.parti2) { t.parti2 = true; t.figer(ms); } if (s < 1) return; const w = t.w, p = t.P;
          if (p) { m.choc = Math.max(m.choc, Math.hypot(t.v.v.x - p.vx, t.v.v.z - p.vz)); if (p.la > 0.5 && w.present > 0.5 && s - p.s < 0.05) m.bond = Math.max(m.bond, Math.hypot(w.x - p.x - w.v.x * dt, w.z - p.z - w.v.z * dt)); } t.P = { s, x: w.x, z: w.z, la: w.present, vx: t.v.v.x, vz: t.v.v.z };
        };
        for (let k = 0; k < 3; k++) { l.push(m = { choc: 0, bond: 0 }); await sortie(equipage(o), null, (T) => duo(o, T)); }
        check('de même, à deux fois ' + Math.round(3.6 * va) + ' km/h : lui aussi, à son réveil, le sent, et mon image ne bondit pas chez lui', l.filter((q) => q.choc > 1).length >= 2 && l.every((q) => q.bond < 0.7), 'chocs ' + l.map((q) => f1(q.choc)).join(', ') + ' m/s en une image ; bond au plus ' + f2(Math.max(...l.map((q) => q.bond))) + ' m');
      }
      /* un choc l’a mis en toupie : il glisse tout droit en tournant sur lui-même, et passe à côté de moi, garé. Son chemin ne tourne pas avec lui : je ne sens rien */
      for (const [ecart, vit, tours] of [[2.8, 9, -2], [2.2, 12, 1.6]]) {
        const m = { jeu: 9, secousse: 0 }, lent = { latence: 90, gigue: 50 };
        await sortie([Object.assign({}, RESEAU, lent), Object.assign({ vehicule: 'sauterelle', decalage: 200000, derive: 25 }, RESEAU, lent)], null, async (T) => {
          const [a, b] = T, S = plat(); let s = 0, tour = 0; b.E.terrain(S); b.v = QP.creer('sauterelle', S, { x: 0, z: 0 }); a.v = new Engin('sanglier', ecart, 5 * vit, 0); await dehors(T);
          a.tourner((dt) => { s += dt; a.v.avance(dt, vit, 0); if (s > 4) { tour += 6.2832 * tours * dt; a.v.q.y = Math.sin(tour / 2); a.v.q.w = Math.cos(tour / 2); a.v.w.y = 6.2832 * tours; } a.E.envoyer(a.v); });
          b.tourner((dt) => { b.w = b.E.lire('h', b.w); b.E.toucher(b.v); QP.pas(b.v, ordres({ freins: 1 }), dt); b.E.envoyer(b.v); if (s < 2) return; m.jeu = Math.min(m.jeu, jeu(b.v, Object.assign({}, a.v, { cap: -tour * 57.2958 }))); m.secousse = Math.max(m.secousse, allure(b.v)); });
          await passer(7500);
        });
        check('un choc l’a mis en toupie, ' + f1(Math.abs(tours)) + ' tours par seconde : il passe à côté de moi à ' + Math.round(3.6 * vit) + ' km/h, et je ne sens rien', m.jeu > 0.1 && m.secousse < 0.05, 'à ' + f1(m.jeu) + ' m de moi au plus près ; ma machine secouée à ' + f2(m.secousse) + ' m/s au plus');
      }
      /* il fait des ronds sur place, juste à côté de moi, garé : autour de trois tours par… six secondes, au pas. Ce n’est pas une toupie : son double tourne avec lui, et ne vient pas me bousculer */
      for (const [vit, tour] of [[2.4, 3], [3, 3.3]]) {
        const m = { jeu: 9, secousse: 0 }, lent = { latence: 120, gigue: 80 }, K = QP.VEHICULES.sanglier.gabarit, G = QP.VEHICULES.grillon.gabarit;
        await sortie([Object.assign({}, RESEAU, lent), Object.assign({ vehicule: 'grillon', decalage: 200000, derive: 25 }, RESEAU, lent)], null, async (T) => {
          const [a, b] = T, S = plat(); let s = 0; b.E.terrain(S); b.v = QP.creer('grillon', S, { x: vit / tour + Math.hypot(K.l, K.L) / 2 + G.L / 2 + 0.3, z: 0 }); a.v = new Engin('sanglier', -vit / tour, 0, 0); await dehors(T);
          a.tourner((dt) => { s += dt; const l = tour + 0.3 * Math.sin(9 * s); a.v.avance(dt, vit, l); a.v._s = { dvx: -0.07 * l * a.v.v.z, dvz: 0.07 * l * a.v.v.x, dax: 0, daz: 0 }; a.E.envoyer(a.v); });
          b.tourner((dt) => { b.w = b.E.lire('h', b.w); b.E.toucher(b.v); QP.pas(b.v, ordres({ freins: 1 }), dt); b.E.envoyer(b.v); if (s < 2) return; m.jeu = Math.min(m.jeu, jeu(b.v, a.v)); m.secousse = Math.max(m.secousse, allure(b.v)); });
          await passer(12000);
        });
        check('il fait des ronds sur place à côté de moi, à ' + Math.round(3.6 * vit) + ' km/h : son double tourne avec lui, et je ne sens rien', m.jeu > 0.1 && m.secousse < 0.05, 'à ' + f1(m.jeu) + ' m de moi au plus près ; ma machine secouée à ' + f2(m.secousse) + ' m/s au plus');
      }
      /* page cachée juste devant moi : je traverse son ombre ; il revient pendant que je suis dedans : rien ne me heurte, et sa machine ne redevient solide qu’une fois séparés */
      for (const vif of [0, 9000]) {
        const o = { a: { id: 'sanglier', x: 0, z: 0, vitesse: 9 }, b: { id: 'sauterelle', x: 0.2, z: 6, vitesse: 9 }, oa: (v, s, t) => (t.cache ? ordres({ freins: 0.7 }) : tient(9)(v)), ob: (v, s) => (s < 4 ? suit(9, 6)(v, s, { w: { z: v.z - 6 } }) : s < 6.8 ? tient(9)(v) : ordres({ freins: 1 })), sol: plat, duree: 12 }, m = { choc: 0, touche: 0, la: 1, dedans: 0, solide: 0, fin: 0, bouge: 0 };
        o.chaque = (i, t, u, s) => {
          if (!i) { if (s >= 4 && !t.parti2) { t.parti2 = true; cacher(t, 4500, vif); } return; } if (s < 4) return;
          if (s > 8 && s < 9.9) { if (!t.gare) t.gare = [t.v.x, t.v.z]; m.bouge = Math.max(m.bouge, Math.hypot(t.v.x - t.gare[0], t.v.z - t.gare[1])); }
          if (s >= 7 && !t.pose2) { t.pose2 = true; QP.replacer(t.v, { x: u.v.x + 0.4, z: u.v.z + 0.3, cap: 0 }); t.V = null; }      /* me voilà garé dans son ombre */
          if (s >= 10 && !t.pose3) { t.pose3 = true; QP.replacer(t.v, { x: u.v.x + 6, z: u.v.z, cap: 0 }); t.V = null; }
          const j = t.E._mesures().joueurs.filter((x) => x.id === u.E.moi)[0], V = t.V; if (V) m.choc = Math.max(m.choc, Math.hypot(t.v.v.x - V[0], t.v.v.z - V[1])); t.V = [t.v.v.x, t.v.v.z]; if (s < 8.4 && j.C && j.C.touche) m.touche++;
          if (s > 5) m.la = Math.min(m.la, t.w.present); m.fin = t.w.present; if (s < 8 || s > 9.9) return; const e = -jeu(t.v, u.v); m.dedans = Math.max(m.dedans, e); if (e > 0.55) m.solide = Math.max(m.solide, t.w.present);
        };
        await sortie(equipage(o), null, async (T) => { await duo(o, T); check('il cache sa page à six mètres devant moi, à 32 km/h' + (vif ? ', une minuterie vit encore' : ', le téléphone s’endort') + ' : je traverse son ombre, je m’y gare ; il revient : c’est lui qui en sort, et il n’est solide qu’ensuite', m.touche === 0 && m.choc < 0.3 && m.bouge < 0.03 && m.dedans > 0.55 && m.solide < 0.4 && m.la > 0.3 && m.fin === 1, 'choc ' + f1(m.choc) + ' m/s, touché ' + m.touche + ' fois pendant son absence ; à son retour, ma machine bouge de ' + f1(100 * m.bouge) + ' cm ; l’un dans l’autre de ' + f1(m.dedans) + ' m, présent alors à ' + f2(m.solide) + ' ; à la fin ' + f2(m.fin)); });
      }
      /* son téléphone dort, je me gare contre son ombre, un peu dedans. Il revient, et nous ne bougeons ni l’un ni l’autre : il est de nouveau là, sans me secouer ; j’avance : je bute contre lui. En « Réaliste », rien ne tient mes freins à ma place : de même */
      for (const [dedans, libre] of [[0.3], [0.9], [0.3, true]]) {
        const K = QP.VEHICULES.sanglier.gabarit, G = QP.VEHICULES.sauterelle.gabarit, m = { la: 0, secousse: 0, ombre: 1, dedans: -9 };
        const o = { a: { id: 'sanglier', x: 0, z: 0, vitesse: 8 }, b: { id: 'sauterelle', x: 12, z: 20, niveau: libre ? 'realiste' : 'assiste' }, oa: (v, s, t) => (t.cache ? ordres({ freins: 1, parking: true }) : tient(8)(v)), ob: (v, s) => ordres(s > 13 ? { gaz: v.vitesse < 3 ? 0.4 : 0 } : { freins: libre && s > 7 ? 0 : 1 }), sol: plat, duree: 15.5 };
        o.chaque = (i, t, u, s) => {
          if (!i) { if (s >= 3 && !t.parti2) { t.parti2 = true; cacher(t, 5000, 0); } return; } if (s < 6) return;
          if (!t.pose2) { t.pose2 = true; QP.replacer(t.v, { x: u.v.x, z: u.v.z + (K.l + G.l) / 2 - dedans, cap: 0 }); t.V = null; return; }
          const V = t.V; if (V && s < 13) m.secousse = Math.max(m.secousse, Math.hypot(t.v.v.x - V[0], t.v.v.z - V[1])); t.V = [t.v.v.x, t.v.v.z]; if (s > 7 && s < 7.8) m.ombre = t.w.present; if (s > 12 && s < 13) m.la = t.w.present; if (s > 13) m.dedans = Math.max(m.dedans, -jeu(t.v, u.v));
        };
        await sortie(equipage(o), null, async (T) => { await duo(o, T); check('garé contre son ombre, dedans de ' + f1(100 * dedans) + ' cm' + (libre ? ', en « Réaliste », sans frein' : '') + ' ; il revient, personne ne bouge : le revoilà solide, sans secousse' + (dedans < 0.5 ? ' ; j’avance, je bute' : ''), m.ombre < 0.5 && m.la === 1 && m.secousse < 0.3 && (dedans > 0.5 || m.dedans < 0.35), 'son ombre à ' + f2(m.ombre) + ', puis présent à ' + f2(m.la) + ' ; secousse de ' + f2(m.secousse) + ' m/s au plus ; gaz ouverts deux secondes et demie, j’entre dans la sienne de ' + f1(100 * Math.max(0, m.dedans)) + ' cm au plus'); });
      }
      /* je le suis, il cache sa page ; j’entre au pas dans son ombre et m’y arrête, frein tenu. Il revient, puis reprend le guidon : ma machine ne bouge pas, la sienne sort de la mienne sans se coucher */
      for (const [va, vb, cap, cote, pas, lache, ou] of [['tarasque', 'grillon', 0, 0, 3, 1.2, 'par l’arrière'], ['sanglier', 'sauterelle', 0, 0, 2, 1.2, 'dans le même axe'], ['sanglier', 'grillon', 40, 0.4, 3, 0.6, 'de biais'], ['grillon', 'grillon', 262, 0.07, 2.1, 0, 'par le côté']]) {
        const r = cap * Math.PI / 180, fx = Math.sin(r), fz = -Math.cos(r), m = { bond: 0, dedans: 0, reste: 0, la: 0 };
        const o = { a: { id: va, x: 0, z: 0, vitesse: 6 }, b: { id: vb, x: 30, z: 30 }, oa: (v, s, t) => (t.cache ? ordres(s < 13 ? { freins: 1, parking: true } : { neutre: true }) : tient(6)(v)), sol: plat, duree: 16,
          ob: (v, s, t) => { const B = t.but; if (!B || t.fini) return ordres({ freins: 1 }); if ((B[0] - v.x) * fx + (B[1] - v.z) * fz < lache) t.frein = true; if (t.frein) { t.fini = Math.abs(v.vitesse) < 0.08; return ordres({ freins: 0.6 }); } return ordres({ gaz: v.vitesse < pas ? 0.3 + 0.5 * (pas - v.vitesse) : 0.02, direction: -0.05 * ((v.cap - cap + 540) % 360 - 180) - 0.12 * ((v.x - B[0]) * -fz + (v.z - B[1]) * fx) }); } };
        o.chaque = (i, t, u, s) => {
          if (!i) { if (s >= 1 && !t.parti2) { t.parti2 = true; cacher(t, 8000, 0); } return; }
          if (s >= 2.5 && !t.but) { t.but = [u.v.x - fz * cote, u.v.z + fx * cote]; QP.replacer(t.v, { x: t.but[0] - 7 * fx, z: t.but[1] - 7 * fz, cap, vitesse: pas }); }
          if (s > 8.8 && !m.dedans) m.dedans = -jeu(t.v, u.v); if (s > 8.9) m.bond = Math.max(m.bond, allure(t.v)); m.reste = -jeu(t.v, u.v); m.la = t.w.present;
        };
        await sortie(equipage(o), null, async (T) => { await duo(o, T); check('entré dans son ombre ' + ou + ', je m’y arrête ; il revient, puis reprend le guidon : ma machine ne bouge pas, la sienne sort de la mienne', m.dedans > 0.4 && m.bond < 0.1 && m.reste < 0.3 && m.la === 1 && T[0].max.roulis < 60, 'l’un dans l’autre de ' + f1(m.dedans) + ' m, puis de ' + f1(Math.max(0, m.reste)) + ' ; ma machine secouée à ' + f2(m.bond) + ' m/s au plus, la sienne penchée de ' + Math.round(T[0].max.roulis) + '° ; à la fin, présent à ' + f2(m.la)); });
      }
      /* en panne, il a accroché son treuil à ma machine, et je le tire. Il cache sa page : je ne traîne pas une ancre */
      {
        const droit = (v) => Math.max(-1, Math.min(1, -0.05 * ((v.cap + 540) % 360 - 180) - 0.12 * v.x)), m = { choc: 0, pris: false, tire: 0 }, V = [];
        const o = { a: { id: 'sanglier', x: 0, z: 7 }, b: { id: 'sanglier', x: 0, z: 0 }, oa: (v, s, t) => ordres({ neutre: true, direction: droit(v), freins: s < 1.2 || t.cache ? 1 : 0 }), ob: (v, s) => ordres({ gaz: s > 1.2 && v.vitesse < 3.7 ? Math.min(1, 0.5 + 0.5 * (3.7 - v.vitesse)) : 0, freins: s < 1.2 ? 1 : 0, direction: droit(v), mode: '4rm' }), sol: plat, duree: 14 };
        o.chaque = (i, t, u, s) => { if (!i) { if (s > 0.4 && !m.pris) m.pris = t.E.accrocher(t.v, u.E.moi); if (s >= 10 && !t.parti2) { t.parti2 = true; m.tire = t.v.vitesse; cacher(t, 9000, 0); } return; } if (s < 10) return; V.push(t.v.vitesse); if (V.length > 6) m.choc = Math.max(m.choc, V[V.length - 7] - t.v.vitesse); };
        await sortie(equipage(o), null, async (T) => { await duo(o, T); T[0].reveiller(); await passer(4200); check('en panne, au bout de son treuil, je le tire ; il cache sa page : je ne traîne pas une ancre', m.pris && m.tire > 2 && m.choc < 0.8, 'tiré à ' + f1(3.6 * m.tire) + ' km/h ; au plus ' + f2(m.choc) + ' m/s perdus en un dixième de seconde'); });
      }
    }
  });

  /* entre deux invités, une nouvelle fait deux fois plus de chemin : c’est là que tout se joue. Le troisième téléphone est l’hôte ; il ne roule pas */
  async function entreInvites(o, suite) {
    const reseau = Object.assign({}, RESEAU, o.reseau); await sortie([reseau, Object.assign({ vehicule: o.a.id, decalage: 200000, derive: 25 }, reseau), Object.assign({ vehicule: o.b.id, decalage: -70000, derive: -20 }, reseau)], null, async (T) => { const L = [T[1], T[2]]; T[0].E.partir(); T[0].E.place(); await monter(o, L); await passer(1100 + o.duree * 1000); L.forEach((t) => { t.images = null; }); await suite(L[0], L[1]); });
  }
  partie('invites', 'Se pousser, s’appuyer, se tirer, entre deux invités', async () => {
    const pente = (px, pz) => () => QS.essai({ nature: () => NAT.terre, hauteur: (x, z) => px * x + pz * z, detail: false }), bout = (x) => Math.max(-1, Math.min(1, x)), cap = (v) => (v.cap > 180 ? v.cap - 360 : v.cap), droit = (v) => bout(-0.06 * cap(v) - 0.25 * v.x);
    /* un ami en panne, poussé dans une côte de 12 %, d’un pouce qui dose */
    let coups = 0, bas = 99, haut = 0, dedans = 0; const avant = [0, 0], pousse = { a: { id: 'tarasque', x: 0, z: 3.4 }, b: { id: 'grillon', x: 0.1, z: 0 }, sol: pente(0, -0.12), duree: 8,
      oa: (v) => { v.pied = Math.max(0, Math.min(1, (v.pied === undefined ? 0.4 : v.pied) + (1.5 - v.vitesse) * 0.006)); return ordres({ gaz: Math.max(0, Math.min(1, v.pied + 0.35 * (1.5 - v.vitesse))), mode: '4rm', gamme: 'L', direction: droit(v) }); }, ob: (v) => ordres({ direction: droit(v) }),
      chaque: (i, t, u, s, dt) => { const a = allure(t.v); if (s > 5.5) { if (Math.abs(a - avant[i]) / dt > 9.81) coups++; bas = Math.min(bas, a); haut = Math.max(haut, a); if (t.w.present === 1) dedans = Math.min(dedans, jeu(t.v, t.w)); } avant[i] = a; } };
    await entreInvites(pousse, (A, B) => check('pousser un ami dans une côte : on monte ensemble, sans à-coup', coups === 0 && bas > 0.9 && haut < 2.2 && dedans > -0.2 && B.v.z < -5, f1(bas * 3.6) + ' à ' + f1(haut * 3.6) + ' km/h, ' + coups + ' coup de plus de 1 g, enfoncés de ' + f1(-100 * dedans) + ' cm au plus ; monté de ' + f1(-B.v.z) + ' m'));
    /* dans un dévers, l’une sans frein s’appuie sur l’autre, freinée ; réseau lent */
    const p = [[], []]; await entreInvites({ a: { id: 'sanglier', x: 0, z: 0 }, b: { id: 'grillon', x: 1.75, z: 0.1, cap: 270 }, sol: pente(0.2, 0), duree: 6, reseau: { latence: 80, gigue: 40 }, oa: () => ordres({ freins: 1 }), ob: () => ordres(), chaque: (i, t, u, s) => { if (s > 3.5) p[i].push(t.v.x); } },
      (A, B) => { const va = p.map(plage); check('appuyées l’une contre l’autre dans un dévers : elles ne bougent plus (réseau lent)', pire(va) < 0.01 && Math.abs(A.v.x) < 0.1 && B.v.x < 1.62, f1(1000 * va[0]) + ' et ' + f1(1000 * va[1]) + ' mm en deux secondes et demie'); });
    /* un choc de face : on ne rebondit pas davantage parce que le réseau est lent */
    let ecart = 0; await entreInvites({ a: { id: 'sanglier', x: 0, z: 7, cap: 0, vitesse: 5.5 }, b: { id: 'sanglier', x: 0.2, z: -7, cap: 180, vitesse: 5.5 }, sol: plat, duree: 2.6, reseau: { latence: 80, gigue: 40 }, oa: () => ordres(), ob: () => ordres(), chaque: (i, t, u, s) => { if (i && s > 1.9) ecart = Math.max(ecart, t.v.v.z * -1 + u.v.v.z); } },
      (A, B) => check('un choc de face, 2 × 20 km/h, réseau lent : ils ne rebondissent pas', ecart < 2.3 && A.v.z > B.v.z && !A.max.ejecte && !B.max.ejecte, 'ils s’éloignent à ' + f1(3.6 * ecart) + ' km/h'));
    /* un câble tendu : il ne lâche pas parce que les nouvelles mettent plus de temps */
    for (const [latence, gigue] of [[80, 40]]) {
      let sans = 0, n = 0, prises = 0, dernier = false; const o = { a: { id: 'sanglier', x: 0, z: -3.2 }, b: { id: 'grillon', x: 0.1, z: 3.5 }, sol: () => QS.essai({ nature: () => NAT.terre, hauteur: (x, z) => (z < 0 ? 0 : -0.35 * z), detail: false }), duree: 6, reseau: { latence, gigue }, oa: () => ordres({ freins: 1 }), ob: (v, s) => ordres({ freins: s < 1.5 ? 1 : 0 }),
        chaque: (i, t, u, s) => { if (!i && !t.fait && s > 0.3) { t.fait = t.E.accrocher(t.v, u.E.moi); } if (i && s > 1.5) { const x = !!t.v._s.tr; n++; if (!x) sans++; if (x && !dernier) prises++; dernier = x; } } };
      await entreInvites(o, (A, B) => check('un ami pendu au câble dans une pente de 35 %, à ' + latence + ' + ' + gigue + ' ms : le câble tient', sans === 0 && prises === 1 && B.v.z < 5 && !!A.v.treuil, sans + ' image sans câble sur ' + n + ', à ' + f1(B.v.z) + ' m'));
    }
  });

  partie('treuil', 'Le treuil entre amis', async () => {
    const boue = () => QS.essai({ nature: (x, z) => z > -3 ? NAT.boue : NAT.terre, hauteur: () => 0, detail: false, vase: 0.6 }), m = { fa: [], fb: [], va: 0, vb: 0, dits: [], seul: 0 }; let etat = 0, za = 0, zb = 0, lache = 0;
    const o = { a: { id: 'tarasque', x: 0, z: -9 }, b: { id: 'sanglier', x: 0.3, z: -2 }, sol: boue, duree: 16, oa: () => ordres({ freins: 1, parking: true, treuil: etat === 1 ? 1 : 0 }), ob: (v, s) => ordres({ gaz: s < 1.6 ? 1 : etat === 1 ? 0.2 : 0, freins: etat === 2 ? 1 : 0 }) };
    o.chaque = (i, t, u, s) => {
      if (i === 0) {
        if (!etat && s > 2.2) { za = t.v.z; zb = u.v.z; m.seul = -2 - zb; m.accroche = t.E.accrocher(t.v, u.E.moi); etat = 1; m.t = temps; }
        if (etat === 1) { if (t.v.treuil) m.fa.push(t.v.treuil.force); else m.perdu = (m.perdu || 0) + 1; m.va = Math.max(m.va, allure(t.v)); if (u.v.z < -3.75 || s > 15.4) { etat = 2; m.duree = temps - m.t; m.sorti = zb - u.v.z; m.tire = Math.abs(t.v.z - za); t.E.decrocher(t.v); lache = temps; } }
      } else { if (etat && t.v._s.tr) { if (!m.tenu) m.tenu = temps - m.t; m.fb.push(t.v._s.tr.F); m.vb = Math.max(m.vb, allure(t.v)); } if (etat === 2 && !t.v._s.tr && !m.libre) m.libre = temps - lache; }
    };
    await sortie(equipage(o), null, async (T) => {
      await monter(o, T); await attendre(() => etat === 2, 18000); await passer(700); T.forEach((t) => { t.images = null; }); const [a, b] = T, moy = (l) => l.reduce((x, y) => x + y, 0) / l.length;
      check('le câble s’accroche, l’autre bout tient en moins de trois dixièmes de seconde', m.accroche === true && m.tenu > 0 && m.tenu < 300, m.tenu && Math.round(m.tenu) + ' ms'); check('l’enlisé sort de sa boue, tiré par l’autre', m.sorti > 1.2 && m.seul < 0.25 && b.v.z < -3.7, 'seul, il n’avait fait que ' + f2(m.seul) + ' m ; tiré de ' + f1(m.sorti) + ' m en ' + f1(m.duree / 1000) + ' s'); check('personne n’est catapulté, le tireur ne bouge pas', m.va < 0.4 && m.vb < 1.1 && m.tire < 0.1 && a.max.roulis < 5 && b.max.roulis < 8 && !m.perdu, f1(m.vb * 3.6) + ' km/h au plus ; le tireur bouge de ' + f1(100 * m.tire) + ' cm, à ' + f2(m.va) + ' m/s au plus ; penchés de ' + f1(a.max.roulis) + ' et ' + f1(b.max.roulis) + '°');
      /* un câble est raide : que les deux téléphones diffèrent d’un centimètre, et leurs efforts diffèrent de 300 N ; le treuil avale jusqu’à 30 cm par seconde */
      check('les deux bouts tirent à peu près autant', Math.abs(moy(m.fa) - moy(m.fb)) < 0.4 * moy(m.fa) && moy(m.fa) > 200 && moy(m.fb) > 200 && pire(m.fa) < 8000 && pire(m.fb) < 8000, f2(moy(m.fa) / 1000) + ' et ' + f2(moy(m.fb) / 1000) + ' kN, au plus ' + f1(pire(m.fa) / 1000)); check('lâché d’un côté, il l’est de l’autre', m.libre > 0 && m.libre < 400 && !a.v.treuil && !b.v._s.tr, m.libre && Math.round(m.libre) + ' ms');
      const creux = (S) => { let h = 0; for (let x = -0.6; x < 1.2; x += 0.1) for (let z = -2.9; z < -1; z += 0.1) h = Math.max(h, S.profondeur(x, z)); return h; }; check('ses roues creusent la boue chez l’autre aussi', creux(b.S) > 0.02 && creux(a.S) > 0.02 && creux(a.S) < 1.5 * creux(b.S) + 0.02, f1(100 * creux(b.S)) + ' cm chez lui, ' + f1(100 * creux(a.S)) + ' chez l’autre');
      check('l’écran sait qui tire qui', b.entendu('cable', 'h').length === 2 && b.entendu('cable', 'h')[0][2].a === 'j1' && b.entendu('cable', 'h')[1][2].a === null);
    });
    /* le câble et les coupures : il pend, il se retend, il tombe ; l’un comme l’autre peut lâcher */
    const p = { a: { id: 'sanglier', x: 0, z: -6 }, b: { id: 'grillon', x: 0.4, z: 0 }, sol: plat, oa: () => ordres({ freins: 1 }), ob: () => ordres({ freins: 1 }) }; let vmax = 0; p.chaque = (i, t) => { vmax = Math.max(vmax, allure(t.v)); };
    await sortie(equipage(p), null, async (T) => {
      const [a, b] = T, tenu = () => !!(a.v.treuil && b.v._s.tr); await monter(p, T); await passer(1500);
      const pasTropLoin = a.E.accrocher(a.v, 'j9') === false; check('un treuil entre deux machines arrêtées, et pas vers quelqu’un qui n’existe pas', pasTropLoin && a.E.accrocher(a.v, 'j1') === true && (await attendre(tenu, 1000)) >= 0);
      b.couper(true); p.pose = true; await passer(3000); p.pose = false; check('trois secondes sans réseau : le câble pend, des deux côtés', !a.v.treuil && !b.v._s.tr && !a.entendu('cable', 'h').length); b.retablir(); check('… puis se retend tout seul', (await attendre(tenu, 1500)) >= 0);
      b.E.decrocher(b.v); check('le remorqué peut lâcher : le câble tombe chez l’autre aussi', (await attendre(() => !a.v.treuil && !b.v._s.tr, 600)) >= 0 && a.entendu('cable', 'h').length === 1); await passer(800); check('… et ne se raccroche pas de lui-même', !a.v.treuil && !b.v._s.tr); check('… et le tireur sait que c’est l’autre qui a lâché', a.entendu('lache', 'j1').length === 1 && !b.entendu('lache').length);
      a.E.accrocher(a.v, 'j1'); await attendre(tenu, 1000); a.dits.length = 0; b.couper(); await passer(300); b.E.decrocher(b.v); await passer(3500); b.retablir(); await attendre(() => b.w.present === 1 && a.w.present === 1, 6000); check('lâché pendant une coupure : la demande est redite au retour, une fois suffit', (await attendre(() => !a.v.treuil && !b.v._s.tr && a.entendu('lache', 'j1').length === 1, 2500)) >= 0); await passer(1500); check('… et le câble ne revient pas', !a.v.treuil && !b.v._s.tr);
      a.E.accrocher(a.v, 'j1'); await attendre(tenu, 1000); a.dits.length = 0; b.couper(true); p.pose = true; await passer(9800); p.pose = false; check('dix secondes sans réseau : il est lâché pour de bon', !a.v.treuil && !b.v._s.tr && a.entendu('cable', 'h').length === 1); b.retablir(); await attendre(() => a.w.present === 1, 3000);
      check('on peut le remettre', a.E.accrocher(a.v, 'j1') === true && (await attendre(tenu, 1000)) >= 0); b.images = null; b.E.quitter(); await passer(500); check('il s’en va : le câble tombe', !a.v.treuil && a.E.joueurs.length === 1); check('sans une seule secousse', vmax < 0.1, f1(vmax * 100) + ' cm/s au plus');
    });
  });

  /* ---------------------------------------------------------------- de vraies prises, en temps réel : deux secondes, pour ne pas croire notre seule imitation */
  partie('reel', 'Le même salon, avec de vraies connexions', async () => {
    let WS = null; try { WS = require('ws'); } catch (e) { console.log('  --  sauté : le module « ws » n’est pas installé (npm install ws --no-save)'); return; }
    const r = await demarrer(0), T = [], attends = async (c, max) => { const t = VRAI.now(); while (!c() && VRAI.now() - t < max) await new Promise((f) => VRAI.setTimeout(f, 20)); return c(); };
    if (new URL(r.url).hostname !== '127.0.0.1') throw new Error('relais inattendu : ' + r.url);
    const page = () => {
      const magasin = {}, t = { actifs: new Set(), fils: new Set(), dits: [] }, root = { crypto: globalThis.crypto, performance: performance, console: { error: (e) => plaintes.push(String(e && e.stack || e)), log() {}, warn() {} }, localStorage: { getItem: (k) => (k in magasin ? magasin[k] : null), setItem: (k, v) => { magasin[k] = v; }, removeItem: (k) => { delete magasin[k]; } } };
      root.WebSocket = class { constructor(url) { if (url.indexOf(r.url + '/salon/') !== 0) { interdites.push(url); throw new Error('adresse interdite'); } const w = new WS(url); t.fils.add(w); w.on('close', () => t.fils.delete(w)); return w; } };
      const pose = (f, ms, x, y) => { const e = x((...a) => { if (x === VRAI.setTimeout) t.actifs.delete(e); f(...a); }, ms); t.actifs.add(e); return e; }, ote = (y) => (e) => { t.actifs.delete(e); y(e); };
      charger(root, root, root, undefined, root.localStorage, root.performance, Date, (f, ms) => pose(f, ms, VRAI.setTimeout), ote(VRAI.clearTimeout), (f, ms) => pose(f, ms, VRAI.setInterval), ote(VRAI.clearInterval), root.WebSocket, undefined, root.console);
      root.GG.Online.setServeur(r.url); if (root.GG.Online.serveur() !== r.url) throw new Error('mauvais relais'); t.creer = (o) => { t.E = root.GG.sim.quadEnsemble.creer(o); t.E.sur((g, id, d) => t.dits.push([g, id, d])); }; T.push(t); return t;
    };
    const a = page(), b = page(), c = page(); a.creer({ role: 'h', nom: 'Anna' }); await attends(() => a.E.code, 9000); b.creer({ role: 'g', code: a.E.code, nom: 'Basile' }); c.creer({ role: 'g', code: a.E.code.toLowerCase(), nom: 'Chloé' });
    check('un vrai salon, à trois', await attends(() => T.every((t) => t.E.joueurs.length === 3), 9000), a.E.code); a.E.regler({ jeu: 'balade', carte: 'esterel' }); a.E.partir(); await attends(() => T.every((t) => t.E.sortie === 1), 9000); T.forEach((t) => t.E.place());
    T.forEach((t, i) => { t.v = new Engin('sanglier', 10 * i, 0, 0); t.vus = {}; }); let images = 0; const film = VRAI.setInterval(() => { images++; T.forEach((t, i) => { t.v.avance(0.016, 5, 0.2); t.E.envoyer(t.v); T.forEach((u, k) => { if (k !== i) t.vus[u.E.moi] = t.E.lire(u.E.moi, t.vus[u.E.moi]); }); }); }, 16);
    check('tout le monde se voit rouler', await attends(() => T.every((t) => Object.keys(t.vus).length === 2 && Object.keys(t.vus).every((k) => t.vus[k].present === 1)), 12000), images + ' images'); c.E.dire('klaxon'); check('le klaxon s’entend', await attends(() => a.dits.some((d) => d[0] === 'klaxon' && d[1] === c.E.moi) && b.dits.some((d) => d[0] === 'klaxon'), 5000));
    VRAI.clearInterval(film); a.E.quitter(); check('l’hôte ferme, chacun est rendu', await attends(() => b.E.etat === 'fini' && c.E.etat === 'fini', 5000), b.E.mot); b.E.quitter(); c.E.quitter(); await attends(() => T.every((t) => !t.fils.size), 3000);
    check('il ne reste ni connexion, ni minuterie', T.every((t) => !t.fils.size && !t.actifs.size), T.map((t) => t.fils.size + '/' + t.actifs.size).join(' ')); await r.arreter();
  });

  /* ---------------------------------------------------------------- */
  (async () => {
    /* tout, donc en deux fils : ce qui roule longtemps dans l’un, le reste dans l’autre ; mêmes résultats, moitié moins d’attente */
    const LONGUES = ['affichage', 'contact', 'invites'], autre = SEULES.length ? null : (() => {
      const e = require('child_process').spawn(process.execPath, process.execArgv.concat(__filename, LONGUES), { stdio: ['ignore', 'pipe', 'inherit'], env: Object.assign({}, process.env, { PORT_ESSAI: '0' }      /* un port libre, n’importe lequel */) }); let dit = ''; e.stdout.setEncoding('utf8'); e.stdout.on('data', (t) => { dit += t; });
      return new Promise((f) => { e.on('error', (x) => f({ code: 1, dit: String(x) })); e.on('close', (code) => f({ code, dit })); });
    })();
    for (const [nom, titre, f] of PARTIES) { if (SEULES.length ? !SEULES.some((n) => nom.indexOf(n) === 0) : LONGUES.indexOf(nom) !== -1) continue; graine = +process.env.GRAINE || 1; const t = VRAI.now(), c = process.cpuUsage().user; console.log('--- ' + titre + ' ---'); await f(); if (process.env.DUREES) console.log('      ' + f1((VRAI.now() - t) / 1000) + ' s, dont ' + f1((process.cpuUsage().user - c) / 1e6) + ' de calcul'); }
    console.log('--- À la fin ---');
    check('quitter() ne laisse ni minuterie, ni socket, ni écouteur', restes.every((n) => n === 0), restes.length + ' téléphones quittés');
    check('aucune erreur dans les écouteurs', !plaintes.length, plaintes[0]);
    check('aucun essai n’a visé une autre adresse que le relais d’essai', !interdites.length, interdites[0]);
    if (autre) {
      reel(); const a = await autre, n = /TOUT EST BON \((\d+)\)/.exec(a.dit), m = /(\d+) ECHEC\(S\) sur (\d+)/.exec(a.dit); console.log('=== l’autre fil ===\n' + a.dit.trim().split('\n').slice(0, -1).join('\n').trim());
      if (n && !a.code) ok += +n[1]; else if (m) { rates += +m[1]; ok += m[2] - m[1]; } else check('l’autre fil est allé au bout', false, 'code ' + a.code);
    }
    console.log((rates ? '\n' + rates + ' ECHEC(S) sur ' + (ok + rates) : '\nCRAMPONS À PLUSIEURS : TOUT EST BON (' + ok + ')') + ', en ' + Math.round((VRAI.now() - DEPART) / 1000) + ' s');
    process.exit(rates ? 1 : 0);
  })().catch((e) => { console.error(e); process.exit(1); });
}
