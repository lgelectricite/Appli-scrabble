/*
 * Le conducteur automatique joue les missions dans la VRAIE partie du jeu (GG.sim.voitureJeu.partie) : circulation, passants, aides, retour sur la route.
 * Quand le jeu lui propose « Remettre sur la route », il met huit secondes à toucher le bouton. En travers de la route, le nez contre une voiture arrêtée, il se replace de lui-même au bout de vingt-cinq secondes (menu de pause).
 *
 *   node tests/outils/joue-partie.js cles,marche|tout [moyen|debutant|enfant|bon] [assiste|normal|realiste] [auto|non] [graine] [images par seconde]
 *   var JP = require('./outils/joue-partie.js'); JP.route() ; JP.joue(mission, { profil, style ('or' : il cherche la troisième étoile), niveau, autoGaz, graine, chaque(P, dt) }) → { P, b (bilan), t, personnes, pris }
 */
'use strict';
var path = require('path'), S = path.join(__dirname, '..', '..', 'js', 'sim');
globalThis.GG = globalThis.GG || { byId: {}, register: function () {} };
['voiture-conduite', 'voiture-trafic', 'voiture-missions', 'voiture-jeu'].forEach(function (f) { require(path.join(S, f + '.js')); });
var J = require('./joue-missions.js'), CM = require('./conducteur-missions.js'), I = require(path.join(S, 'inclinaison.js')), r = null, ms = 0, images = 0;
function route() { return r || (r = J.charge()); }
function joue(M, o) {
  o = o || {}; var niveau = o.niveau || 'assiste', graine = o.graine || 1, dt = 1 / (o.cadence || 60), t = 0, hesite = 0, fige = 0, s = route().nouveau(), c0, l = [], n, i, x = { personnes: 0, pris: 0, journal: [] };
  var P = GG.sim.voitureJeu.partie({ route: route(), mission: M, voiture: M.voiture, reglages: { niveau: niveau, autoGaz: !!o.autoGaz }, graine: graine });
  var f = CM.conduis({ partie: P, mission: M, route: route(), profil: o.profil || 'moyen', style: o.style, graine: graine, niveau: niveau, inclinaison: I });
  P.partir(); c0 = process.cpuUsage();
  while (!P.fini && t < M.duree * 180 + 200) {
    P.pas(dt, f(dt)); t += dt; images++; if (o.chaque) o.chaque(P, dt);
    hesite = P.propose && !P.remise ? hesite + dt : 0; if (hesite > 8) P.replacer('joueur');
    fige = Math.abs(P.v.vitesse) < 0.3 && P.g.parcours ? fige + dt : 0; if (fige > 25) { fige = 0; P.g.parcours.lire(P.q, s); if (Math.cos((P.v.cap - s.cap) * Math.PI / 180) < 0.8) P.replacer('joueur'); }
    P.evenements.forEach(function (e) { if (e.t === 'remis' || e.t === 'propose') x.journal.push(e.t + '@' + Math.round(P.q) + (e.cause ? ':' + e.cause : '')); }); P.evenements.length = 0;
    if (images % 20 === 0) { n = P.milieu.mobiles(P.v.x, P.v.z, P.v.y, 30, l); x.pris++; for (i = 0; i < n; i++) if (l[i].habits !== undefined) x.personnes++; }
  }
  ms += process.cpuUsage(c0).user / 1000; x.P = P; x.t = t; x.b = P.resultat(); return x;
}
module.exports = { MISSIONS: J.MISSIONS, route: route, joue: joue, msParImage: function () { return ms / Math.max(1, images); } };
if (require.main === module) {
  var a = process.argv.slice(2), ids = !a[0] || a[0] === 'tout' ? null : a[0].split(','), rate = 0;
  J.MISSIONS.forEach(function (M) {
    if (ids && ids.indexOf(M.id) < 0) return;
    var x = joue(M, { profil: a[1], niveau: a[2], autoGaz: a[3] === 'auto', graine: +a[4] || 1, cadence: +a[5] || 60 }), P = x.P; if (P.fini !== 'gagne') rate++;
    console.log((P.fini === 'gagne' ? 'OK  ' : 'NON ') + (M.n + '  ').slice(0, 3) + (M.id + '            ').slice(0, 12), x.b.etoiles.map(function (e) { return e ? '*' : '-'; }).join(''), Math.round(x.t) + ' s', '| chocs', P.chocs, 'remises', P.remises, 'dégagés', P.degages, x.journal.slice(0, 4).join(' '), x.b.cause || '', '|', x.b.details.map(function (d) { return d.valeur; }).join(' ; '));
  });
  console.log(rate ? rate + ' mission(s) non finie(s)' : 'Toutes finies', '·', (ms / Math.max(1, images)).toFixed(3) + ' ms par image');
}
