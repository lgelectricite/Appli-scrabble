/*
 * Crampons à plusieurs : des amis simulés sous Node, à l’heure vraie, pour les essais qui ont un vrai navigateur en face. Chacun a son js/online.js et son js/sim/quad-ensemble.js, et la vraie
 * conduite sur le vrai sol. Tous passent par le VRAI relais, qui tourne ici (tests/relais-local.js, avec « ws »).
 *
 * AUCUN essai ne joint le relais de l’appli, qui sert à toute une famille : la socket des amis refuse toute autre adresse que celle d’ici ; à la page, on donne relais.url (GG.Online.setServeur).
 *
 *   const A = require('../outils/amis-quad.js'), relais = await A.relais();
 *   const lea = await A.ami({ code: code, nom: 'Léa', vehicule: 'sauterelle', couleur: '#2f7fd0' });      au salon ; lea.E : son quadEnsemble (docs/JEU-QUAD.md, § 8.3) ; lea.dits : ses nouvelles
 *   await lea.terrain('barnabe'); lea.poser(x, z, cap).fait('piste', 6).tourne(); lea.entre();            elle roule sur la piste, à 6 m/s ; 'arret', 'patine' (plantée ; accrochée, elle se laisse tirer), 'tire' (elle enroule son câble)
 *                                                                                                       fait('vers', 7, {x, z}) : droit sur ce point
 *   const papi = await A.ami({ role: 'h', nom: 'Papi', vehicule: 'tarasque', couleur: '#e0a020', reglages: {…} });      c’est lui qui reçoit : papi.E.code, papi.E.partir()
 *   lea.dort(true) : son téléphone dort, toujours relié mais muet ; lea.coupe(true) : plus de réseau du tout, elle roule toujours, et se reconnecte à coupe(false)
 *   lea.courrier = (sens, texte) => … : tout ce qu’elle envoie ('envoye') et tout ce qui lui arrive ('recu')
 *   lea.part() : elle s’en va ; await A.fin() : tout le monde s’en va, le relais s’arrête
 */
'use strict';
const fs = require('fs'), path = require('path'), O = require('./pilote-quad.js'), { demarrer } = require('../relais-local.js');
const RACINE = path.join(__dirname, '..', '..'), QP = globalThis.GG.sim.quadPhysique, QM = globalThis.GG.sim.quadMissions, RAD = Math.PI / 180;
const CODE = ['js/online.js', 'js/sim/quad-ensemble.js'].map((f) => fs.readFileSync(path.join(RACINE, f), 'utf8') + '\n//# sourceURL=' + f + '\n').join('\n;\n');
const charger = new Function('window', 'self', 'globalThis', 'document', 'localStorage', 'WebSocket', 'module', 'console', CODE);
const ARRET = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, monter: false, descendre: false, parking: true, neutre: false, boite: 'auto' };
const tous = new Set(), interdites = []; let R = null;

const attends = (ms) => new Promise((ok) => setTimeout(ok, ms));
/* on attend que ce soit vrai, au plus s secondes ; rend vrai ou faux */
async function jusque(f, s) { const t = Date.now(); while (!f()) { if (Date.now() - t > s * 1000) return false; await attends(25); } return true; }
async function relais(opts) { return R = await demarrer(0, opts || { grace: 60000 }); }
class Prise extends (globalThis.WebSocket || require('ws')) { constructor(url, coupee) { if (!R || String(url).indexOf(R.url + '/') !== 0) { interdites.push(String(url)); throw new Error('relais interdit pendant les essais : ' + url); } super(coupee ? 'ws://127.0.0.1:1/' : url); } }      /* sans réseau : une porte où personne ne répond */

class Ami {
  constructor(o) {
    const m = {}, ec = this.ecouteurs = [], root = { crypto: globalThis.crypto, performance: globalThis.performance, console: console, localStorage: { getItem: (k) => k in m ? m[k] : null, setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } },
      addEventListener: (n, f) => ec.push([n, f]), removeEventListener: (n, f) => { const i = ec.findIndex((e) => e[0] === n && e[1] === f); if (i >= 0) ec.splice(i, 1); } };
    root.document = { visibilityState: 'visible', hidden: false, addEventListener: root.addEventListener, removeEventListener: root.removeEventListener }; const ami = this, Sienne = root.WebSocket = class extends Prise {
      constructor(url) { super(url, ami.coupee); ami.prise = this; this.addEventListener('message', (e) => ami.courrier && ami.courrier('recu', e.data)); }
      send(d) { if (ami.muet && d !== 'ping') return; if (ami.courrier) ami.courrier('envoye', d); super.send(d); }
    };
    charger(root, root, root, root.document, root.localStorage, Sienne, undefined, { log() {}, warn() {}, error: console.error });
    root.GG.sim.quadPhysique = QP; root.GG.Online.setServeur(R.url); this.GG = root.GG; this.o = o; this.dits = []; this.vus = {}; this.v = this.S = this.h = null; this.quoi = 'arret'; this.vit = 5; this.muet = this.coupee = false; tous.add(this);
  }
  async rejoint() {
    this.E = this.GG.sim.quadEnsemble.creer({ role: this.o.role || 'g', code: this.o.code, nom: this.o.nom, vehicule: this.o.vehicule, couleur: this.o.couleur }); this.E.sur((g, id, d) => { this.dits.push([g, id, d]); });
    if (!await jusque(() => this.E.etat !== 'ouvre' && this.E.code, 30)) throw new Error(this.o.nom + ' n’entre pas au salon'); if (this.o.reglages) this.E.regler(this.o.reglages); this.E.pret(true, 1); return this;
  }
  /* un sol par carte, à elle ou à lui ; décodé, il est gardé pour tout le programme */
  async terrain(carte) { this.S = await O.monde(carte, { humidite: 0.1 }); this.E.terrain(this.S); return this; }
  poser(x, z, cap) { for (let i = 0; i < 40; i++) this.S.fenetre.suivre(x, z, 40, 0, 0); if (this.v) QP.replacer(this.v, { x: x, z: z, cap: cap, vitesse: 0 }); else this.v = QP.creer(this.o.vehicule, this.S, { x: x, z: z, cap: cap }); this.sens = 0; return this; }
  fait(quoi, vit, but) { this.quoi = quoi; if (vit) this.vit = vit; this.but = but || null; return this; }
  entre() { this.E.place(0, this.E.sortie); return this; }
  dit(genre, id) { return this.dits.some((d) => d[0] === genre && (id === undefined || d[1] === id)); }
  tourne() { let t = Date.now(); if (!this.h) this.h = setInterval(() => { const n = Date.now(), dt = Math.min(0.1, (n - t) / 1000); t = n; if (dt > 0.001 && this.v && !this.muet) this.image(dt); }, 33); return this; }
  dort(oui) { this.muet = !!oui; return this; }
  coupe(oui) { this.coupee = !!oui; if (oui && this.prise) this.prise.close(); return this; }
  image(dt) {
    const v = this.v, E = this.E, k = Math.max(1, Math.round(dt * 60)); let i, j;
    E.joueurs.forEach((q) => { if (q.id !== E.moi) this.vus[q.id] = E.lire(q.id, this.vus[q.id]); }); E.toucher(v);
    for (i = 0; i < k; i++) { j = this.ordres(v); ARRET.freins = Math.abs(v.vitesse) > 0.5 ? 0.7 : 0; QP.pas(v, j ? QP.aider(v, j, { niveau: 'assiste', boite: 'auto' }, dt / k) : ARRET, dt / k); }
    this.S.fenetre.suivre(v.x, v.z, 2, v.v.x, v.v.z); if (this.quoi === 'patine' && !v._s.tr) v.roues.forEach((r) => { r.omega = 24; r.patine = 0.9; }); v.feux = v.freins > 0.04; E.envoyer(v);
  }
  ordres(v) {
    const j = this.j = this.j || { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '4rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, monter: false, descendre: false, pousser: false }; let a, b;
    if (this.quoi === 'arret' || this.quoi === 'patine' && !v._s.tr) return null; if (this.quoi === 'tire' || this.quoi === 'patine') { j.gaz = j.freins = j.direction = 0; j.treuil = this.quoi === 'tire' ? 1 : 0; return j; }
    a = this.S.pistePres(v.x, v.z, 60, {}); if (!a) return null; if (!this.sens) this.sens = Math.cos((a.cap - v.cap) * RAD) >= 0 ? 1 : -1; b = this.but || this.S.surPiste(a.piste, a.s + this.sens * (3.5 + Math.abs(v.vitesse) * 0.6), {});
    a = (Math.atan2(b.x - v.x, v.z - b.z) / RAD - v.cap + 900) % 360 - 180; j.treuil = 0; j.direction = Math.max(-1, Math.min(1, a / 24)); j.gaz = Math.max(0, Math.min(1, 0.25 + (this.vit - v.vitesse) * 0.35 + 0.012 * v.tangage)); j.freins = v.vitesse > this.vit + 1.5 ? 0.5 : 0; return j;
  }
  part() { clearInterval(this.h); this.h = null; try { this.E.quitter(); } catch (x) { /* déjà parti */ } tous.delete(this); }
}
module.exports = { relais, ami: (o) => new Ami(o).rejoint(), jusque, attends, interdites, O, QP, QM, fin: async () => { tous.forEach((a) => a.part()); if (R) await R.arreter(); R = null; } };
