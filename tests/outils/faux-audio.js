/*
 * Un Web Audio de papier, pour essayer js/sim/sons.js dans Node : il ne fait aucun son, il note tout ce qu’on lui demande (nœuds créés,
 * branchements, réglages programmés) et sait dire ce que vaut un réglage à un instant donné, et de combien une boucle a avancé.
 *
 *   var A = require('./outils/faux-audio.js').poser();      à appeler AVANT require('../js/sim/sons.js')
 *   A.ctx()                 le contexte que le jeu s’est créé (ctx.currentTime se règle à la main)
 *   A.crees                 nombre de nœuds créés, tampons compris à part (A.tampons)
 *   A.valeur(param, t)      ce que vaut un AudioParam à l’instant t
 *   A.avance(source, a, b)  de combien de secondes de tampon une boucle a avancé entre a et b (intégrale exacte de sa vitesse)
 *   A.refuser = function (n, fe) { … }   true : createBuffer lève une erreur (téléphone qui refuse une fréquence)
 */
'use strict';

function Param(v, ctx) { this._v = v; this.debut = v; this.l = []; this.ctx = ctx || { currentTime: 0 }; }
Object.defineProperty(Param.prototype, 'value', { get: function () { return this._v; }, set: function (v) { this._v = v; this.debut = v; } });
Param.prototype.note = function (e) { var i = this.l.length; while (i > 0 && this.l[i - 1].t > e.t) i--; this.l.splice(i, 0, e); };
Param.prototype.setValueAtTime = function (v, t) { this.note({ q: 'pose', v: v, t: t }); return this; };
Param.prototype.setTargetAtTime = function (v, t, tau) { if (!(tau >= 0) || !isFinite(v) || !isFinite(t)) throw new TypeError('réglage impossible'); this.note({ q: 'vers', v: v, t: t, tau: tau }); return this; };
Param.prototype.cancelScheduledValues = function (t) { var avant = this.l; this.l = this.l.filter(function (e) { return e.t < t; }); if (!this.l.length && avant.length) this.debut = valeurDe(avant, this.debut, Math.max(t, this.ctx.currentTime)); return this; };
/* valeur après une suite d’événements : chacun part de la valeur où le précédent l’a laissée */
function valeurDe(l, debut, t) {
  var v = debut, i, fin, e;
  for (i = 0; i < l.length; i++) {
    e = l[i]; if (e.t > t) break;
    fin = i + 1 < l.length && l[i + 1].t < t ? l[i + 1].t : t;
    v = e.q === 'pose' ? e.v : e.tau > 0 ? e.v + (v - e.v) * Math.exp(-(fin - e.t) / e.tau) : e.v;
  }
  return v;
}
/* intégrale entre a et b */
function sommeDe(l, debut, a, b) {
  var s = 0, v = debut, t = -1e9, i, e, fin, x, y;
  function part(x, y, f) { x = Math.max(x, a); y = Math.min(y, b); return y > x ? f(x, y) : 0; }
  s += part(t, l.length ? l[0].t : 1e9, function (x, y) { return debut * (y - x); });
  for (i = 0; i < l.length; i++) {
    e = l[i]; fin = i + 1 < l.length ? l[i + 1].t : 1e9; x = v;
    if (e.q === 'pose' || !(e.tau > 0)) { s += part(e.t, fin, function (p, q) { return e.v * (q - p); }); v = e.v; } else {
      s += part(e.t, fin, function (p, q) { return e.v * (q - p) + (x - e.v) * e.tau * (Math.exp(-(p - e.t) / e.tau) - Math.exp(-(q - e.t) / e.tau)); });
      y = Math.exp(-(fin - e.t) / e.tau); v = e.v + (x - e.v) * y;
    }
  }
  return s;
}

function poser() {
  var A = { crees: 0, tampons: 0, octets: 0, contextes: [], noeuds: [], refuser: null };
  function Noeud(ctx, genre) { this.context = ctx; this.genre = genre; this.vers = []; A.crees++; A.noeuds.push(this); }
  Noeud.prototype.connect = function (d) { if (this.vers.indexOf(d) < 0) this.vers.push(d); return d; };
  Noeud.prototype.disconnect = function (d) { this.vers = d ? this.vers.filter(function (x) { return x !== d; }) : []; };
  function Contexte() { this.sampleRate = 48000; this.state = 'running'; this.currentTime = 0; this.destination = { genre: 'sortie' }; A.contextes.push(this); }
  function cree(genre, params) { return function () { var n = new Noeud(this, genre), k; for (k in params) n[k] = new Param(params[k], this); if (genre === 'source') { n.loop = false; n.buffer = null; n.depart = null; n.fin = null; } return n; }; }
  Contexte.prototype.createGain = cree('gain', { gain: 1 });
  Contexte.prototype.createBiquadFilter = cree('filtre', { frequency: 350, Q: 1, gain: 0, detune: 0 });
  Contexte.prototype.createWaveShaper = cree('courbe', {});
  Contexte.prototype.createDynamicsCompressor = cree('limiteur', { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 });
  Contexte.prototype.createStereoPanner = cree('cote', { pan: 0 });
  Contexte.prototype.createConvolver = cree('echo', {});
  Contexte.prototype.createBufferSource = cree('source', { playbackRate: 1, detune: 0 });
  Contexte.prototype.createBuffer = function (voies, n, fe) {
    if (A.refuser && A.refuser(n, fe)) throw new Error('NotSupportedError');
    var d = [], i; for (i = 0; i < voies; i++) d.push(new Float32Array(n));
    A.tampons++; A.octets += voies * n * 4;
    return { numberOfChannels: voies, length: n, sampleRate: fe, duration: n / fe, getChannelData: function (c) { return d[c]; } };
  };
  Contexte.prototype.resume = function () { this.state = 'running'; return Promise.resolve(); };
  Contexte.prototype.suspend = function () { this.state = 'suspended'; return Promise.resolve(); };
  Noeud.prototype.start = function (t, saut) { if (this.depart !== null) throw new Error('déjà parti'); this.depart = t || 0; this.saut = saut || 0; };
  Noeud.prototype.stop = function (t) { if (this.depart === null) throw new Error('pas encore parti'); this.fin = t || 0; };

  var ecoutes = {};
  global.window = global.window || global;
  global.document = { hidden: false, addEventListener: function (n, f) { (ecoutes[n] = ecoutes[n] || []).push(f); }, removeEventListener: function (n, f) { ecoutes[n] = (ecoutes[n] || []).filter(function (g) { return g !== f; }); } };
  global.AudioContext = Contexte;
  A.emettre = function (n, e) { (ecoutes[n] || []).slice().forEach(function (f) { f(e || {}); }); };
  A.ecoutes = function () { return Object.keys(ecoutes).reduce(function (s, k) { return s + ecoutes[k].length; }, 0); };
  A.ctx = function () { return A.contextes[A.contextes.length - 1]; };
  A.valeur = function (p, t) { return valeurDe(p.l, p.debut, t); };
  A.avance = function (s, a, b) { var d = s.depart === null ? 1e9 : s.depart, f = s.fin === null ? 1e9 : s.fin; a = Math.max(a, d); b = Math.min(b, f); return b > a ? sommeDe(s.playbackRate.l, s.playbackRate.debut, a, b) : 0; };
  A.sources = function (garde) { return A.noeuds.filter(function (n) { return n.genre === 'source' && (!garde || garde(n)); }); };
  /* le niveau d’un nœud jusqu’à un autre à l’instant t : produit des gains traversés (le premier chemin trouvé) */
  A.niveau = function (n, t, but) {
    var k = n.genre === 'gain' ? A.valeur(n.gain, t) : 1, i, x;
    if (n === but || !n.vers || !n.vers.length) return n === but ? k : 0;
    for (i = 0; i < n.vers.length; i++) { x = n.vers[i] === but ? 1 : n.vers[i].vers ? A.niveau(n.vers[i], t, but) : 0; if (x) return k * x; }
    return 0;
  };
  return A;
}

module.exports = { poser: poser, Param: Param };
