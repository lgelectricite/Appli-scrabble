/* des amis simules sous Node, a l'heure vraie : chacun son js/online.js et son quad-ensemble.js, la vraie conduite sur le vrai sol, relies par le vrai relais local.
 *   const A = require('./amis.js'); await A.relais(8842); const a = await A.ami({role:'g', code, nom, vehicule, couleur, carte}); a.fait('piste', {vit: 6}); … a.partir(); A.fin() */
'use strict';
const fs = require('fs'), path = require('path'), RACINE = '/home/user/appli-scrabble', D = Math.PI / 180;
console.warn = function () { };
globalThis.vibre = globalThis.vibre || function () { };
const de = f => require(path.join(RACINE, f));
['js/games/registry.js', 'js/sim/charge.js', 'js/sim/quad-charge.js'].forEach(de);
const O = de('tests/outils/pilote-quad.js'), QP = O.QP, QM = O.QM, { demarrer } = de('tests/relais-local.js');
const CODE = ['js/online.js', 'js/sim/quad-ensemble.js'].map(f => fs.readFileSync(path.join(RACINE, f), 'utf8') + '\n//# sourceURL=' + f + '\n').join('\n;\n');
const charger = new Function('window', 'self', 'globalThis', 'document', 'localStorage', 'WebSocket', 'module', CODE);
let R = null; const tous = new Set(), interdites = [], VraieWS = globalThis.WebSocket || require('ws');
async function relais(port, opts) { R = await demarrer(port, opts || { grace: 60000 }); return R; }
class Prise extends VraieWS { constructor(url) { if (!R || String(url).indexOf(R.url + '/salon/') !== 0) { interdites.push(String(url)); throw new Error('adresse interdite : ' + url); } super(url); } }
const attends = ms => new Promise(ok => setTimeout(ok, ms));
async function jusque(f, max, quoi) { const t = Date.now(); while (!f()) { if (Date.now() - t > (max || 20000)) throw new Error('trop long : ' + (quoi || f)); await attends(30); } return Date.now() - t; }

class Ami {
  constructor(o) { this.o = o; this.dits = []; this.magasin = {}; this.jeu = null; this.v = null; this.role_ = 'salon'; this.vit = 5; this.muet = false; this.vus = {}; this.page(); tous.add(this); }
  page() {
    const m = this.magasin, ec = this.ecouteurs = [], root = this.root = {
      crypto: globalThis.crypto, performance: globalThis.performance, console: console, localStorage: { getItem: k => k in m ? m[k] : null, setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } },
      addEventListener: (n, f) => ec.push([n, f]), removeEventListener: (n, f) => { const i = ec.findIndex(e => e[0] === n && e[1] === f); if (i >= 0) ec.splice(i, 1); }
    };
    root.document = { visibilityState: 'visible', hidden: false, addEventListener: root.addEventListener, removeEventListener: root.removeEventListener };
    root.WebSocket = Prise; charger(root, root, root, root.document, root.localStorage, Prise, undefined);
    root.GG.sim.quadPhysique = QP; root.GG.Online.setServeur(R.url); this.GG = root.GG;
  }
  async entre() {
    const o = this.o; this.E = this.GG.sim.quadEnsemble.creer({ role: o.role || 'g', code: o.code, nom: o.nom, vehicule: o.vehicule, couleur: o.couleur }); this.E.sur((g, id, d) => { this.dits.push([g, id, d]); if (this.quand) this.quand(g, id, d); });
    await jusque(() => o.role === 'h' ? this.E.code : this.E.etat !== 'ouvre', 15000, 'entrer au salon'); if (o.reglages) this.E.regler(o.reglages); return this;
  }
  async terrain(carte, parcours) {
    this.S = await (parcours ? O.mondeDe({ libre: { carte, parcours, jeu: 'chrono', vehicule: this.o.vehicule } }) : O.monde(carte, { humidite: 0.1 }));
    this.M = parcours ? QM.creer({ libre: { carte, parcours, jeu: 'chrono', vehicule: this.o.vehicule } }, this.S, { vehicule: this.o.vehicule }) : null; this.E.terrain(this.S); return this;
  }
  /* sur la piste : pose la, et roule ; comment : 'arret' | 'piste' | 'mission' | 'patine' | 'couche' */
  poser(x, z, cap) { const S = this.S; for (let i = 0; i < 40; i++) S.fenetre.suivre(x, z, 40, 0, 0); if (this.v) QP.replacer(this.v, { x, z, cap, vitesse: 0 }); else this.v = QP.creer(this.o.vehicule, S, { x, z, cap }); this.sens = 0; return this; }
  fait(quoi, o) { this.role_ = quoi; Object.assign(this, o || {}); return this; }
  tourne(ips) {
    if (this.h) return this; let t = Date.now(); const pas = 1000 / (ips || 30);
    this.h = setInterval(() => { const n = Date.now(), dt = Math.min(0.1, (n - t) / 1000); t = n; if (dt > 0.001) this.image(dt); }, pas); return this;
  }
  image(dt) {
    const v = this.v, E = this.E, k = Math.max(1, Math.round(dt * 60)); let j; if (!v || this.fige) return;
    E.joueurs.forEach(q => { if (q.id !== E.moi) this.vus[q.id] = E.lire(q.id, this.vus[q.id]); }); E.toucher(v);
    for (let i = 0; i < Math.min(3, k); i++) { j = this.ordres(dt / Math.min(3, k), v); QP.pas(v, j ? QP.aider(v, j, { niveau: 'assiste', boite: 'auto' }, dt / Math.min(3, k), this._o) : ARRET, dt / Math.min(3, k)); if (j) this._o = undefined; if (this.apres) this.apres(dt / Math.min(3, k), v, j); }
    this.S.fenetre.suivre(v.x, v.z, 1.5, v.v.x, v.v.z);
    if (this.role_ === 'patine') { v.roues.forEach((r, i) => { r.omega = 24; r.patine = 0.9; }); v.moteur.charge = 0.8; v.moteur.tours = 5200; }
    v.feux = v.freins > 0.04; if (!this.muet) E.envoyer(v);
  }
  ordres(dt, v) {
    const r = this.role_, j = this.jj = this.jj || { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '4rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, monter: false, descendre: false, pousser: false }; let b, a, s;
    if (r === 'arret' || r === 'patine' || r === 'salon') return null;
    if (r === 'mission') return this.P.agir(dt);
    if (r === 'tire') { j.gaz = 0; j.freins = 0; j.treuil = 1; j.direction = 0; return j; }
    if (r === 'vers') b = this.but; else { a = this.S.pistePres(v.x, v.z, 60, {}); if (!a) return null; if (!this.sens) this.sens = Math.cos((a.cap - v.cap) * D) >= 0 ? 1 : -1; b = this.S.surPiste(a.piste, a.s + this.sens * (3.5 + Math.abs(v.vitesse) * 0.6), {}); }
    a = ((Math.atan2(b.x - v.x, v.z - b.z) / D - v.cap + 540) % 360 + 360) % 360 - 180; s = this.vit; if (r === 'vers' && Math.hypot(b.x - v.x, b.z - v.z) < 2) s = 0;
    j.treuil = 0; j.direction = Math.max(-1, Math.min(1, a / 24)); j.gaz = Math.max(0, Math.min(1, s ? 0.25 + (s - v.vitesse) * 0.35 + 0.012 * v.tangage : 0)); j.freins = v.vitesse > s + 1.5 || !s ? 0.5 : 0; return j;
  }
  /* la course ou la zone, comme le vrai jeu la jouerait : se placer, attendre le feu ou son tour, dire ses portes, son arrivee */
  joue(o) {
    o = o || {}; const M = this.M, E = this.E; let portes = 0, pen = 0, fini = false, enTour = false, place = 0;
    this.P = new O.PiloteQuad(M, this.S, this.v, { niveau: o.niveau || 0.5 }); this.role_ = 'arret'; E.place(M.passages.length, E.sortie);
    const zone = E.reglages.jeu === 'zone';
    this.apres = (dt, v, j) => {
      const parti = E.depart !== null && E.heure() >= E.depart, mien = zone ? E.tour && E.tour.id === E.moi : true;
      if (fini || !parti || !mien) return;
      if (!enTour) { enTour = true; if (zone) this.poser(M.depart.x, M.depart.z, M.depart.cap); this.role_ = 'mission'; return; }
      if (this.role_ !== 'mission') return; if (!zone) { M.parti = true; M.temps = Math.max(0, (E.heure() - E.depart) / 1000 - dt); }
      const q = M.maj(v, j, dt); while (M.message());
      if (M.penalites !== pen) { pen = M.penalites; E.dire('geste', { pen: Math.round(pen) }); }
      if (M.passage > portes) { portes = M.passage; E.dire('porte', { portes, temps: M.temps }); }
      if (q !== 'encours' || o.abrege && portes >= o.abrege) { fini = true; this.role_ = 'arret'; if (q === 'gagne') E.dire('arrivee', { temps: M.temps + M.penalites, penalites: M.penalites }); if (zone) setTimeout(() => E.suivant(), 900); if (this.fini) this.fini(q); }
    }; return this;
  }
  couper() { this.fige = true; this.muet = true; }
  sortir() { clearInterval(this.h); this.h = 0; try { this.E.fermer(); } catch (x) { /* deja */ } tous.delete(this); }
}
const ARRET = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, monter: false, descendre: false, parking: true, neutre: false, boite: 'auto' };
module.exports = { relais, ami: o => new Ami(o).entre(), Ami, jusque, attends, interdites, tous, O, QP, QM, fin: async () => { tous.forEach(a => a.sortir()); if (R) await R.arreter(); } };
