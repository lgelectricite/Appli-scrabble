/* usage : node outils/sons/parcours.js <arbre> <voiture> <sortie.json> [dehors] [calcule] [seul]
 *
 * Le parcours d'ecoute, le meme pour toutes les voitures : on demarre, on laisse tourner, on accelere a fond, on roule tranquille, on leve le pied,
 * on freine, on repart, on s'arrete, on met le clignotant, on coupe. Les regimes, la pedale et les rapports viennent de la vraie conduite du jeu
 * (js/sim/voiture-conduite.js), pas d'une courbe inventee. La sortie est un scenario pour outils/sons/rendre.js.
 *   dehors   la camera derriere la voiture (sinon : au volant) ;  calcule : le moteur calcule d'avant, pour comparer ;  seul : ni air, ni pneus
 */
'use strict';
var fs = require('fs'), path = require('path');
var a = process.argv.slice(2), arbre = a[0], id = a[1], sortie = a[2], opt = a.slice(3);
if (!sortie) { console.error('usage : node outils/sons/parcours.js <arbre> <voiture> <sortie.json> [dehors] [calcule] [seul]'); process.exit(2); }
var C = require(path.join(path.resolve(arbre), 'js/sim/voiture-conduite.js'));
var MOTEUR = { pitchoun: 'auto4', farandole: 'auto4', girelle: 'auto6', nacre: 'electrique', bastidon: 'auto4' };
var dehors = opt.indexOf('dehors') >= 0, seul = opt.indexOf('seul') >= 0, DT = 1 / 60;
var milieu = { mouille: 0, t: 0, contacts: function () { return 0; }, sol: function (x, z, y, s) { s.y = 0; s.nx = 0; s.ny = 1; s.nz = 0; s.type = 'chaussee'; s.adherence = 1; s.roulement = 0.012; s.grain = 0; s.flaque = 0; s.t = 0; s.u = -z; s.d = x; s.noeud = -1; return s; } };
var ROULE = 6.5, CLI = 41.3, FIN = 47; // le depart, le clignotant, la coupure du moteur ; le demarreur part a zero, comme dans le jeu
/* la main du conducteur : [de, a, gaz, freins] */
var MAIN = [[0, ROULE, 0, 0.5], [ROULE, 17, 1, 0], [17, 23, 0.28, 0], [23, 26, 0, 0], [26, 28, 0, 0.35], [28, 32.5, 1, 0], [32.5, 34, 0, 0], [34, 41, 0, 0.45], [41, 60, 0, 0.5]];
var v = C.creer(id, { x: 0, y: 0, z: 0, cap: 0, moteur: true }), t, i, m, gaz = 0, frein = 0.5, points = [], dernier = -1, n = 0;
for (t = 0; t < FIN + 2; t += DT, n++) {
  for (i = 0; i < MAIN.length; i++) if (t >= MAIN[i][0] && t < MAIN[i][1]) m = MAIN[i];
  gaz += Math.max(-DT / 0.12, Math.min(DT / 0.18, m[2] - gaz)); frein += Math.max(-DT / 0.12, Math.min(DT / 0.2, m[3] - frein)); // un pied ne va pas d'un coup au plancher
  milieu.t = t; C.pas(v, { direction: 0, gaz: gaz, freins: frein, freinMain: 0, boite: 'auto', abs: true, asr: true, esp: true }, milieu, DT);
  if (n % 2 === 0) points.push([+t.toFixed(4), { tours: Math.round(v.regime * 10) / 10, charge: Math.round(Math.max(0, Math.min(1, v.gaz)) * 1000) / 1000, vitesse: seul ? 0 : Math.round(Math.abs(v.vitesse) * 100) / 100,
    vitesseSol: seul ? 0 : Math.round(Math.abs(v.vitesse) * 100) / 100, rapport: v.rapport, marche: t > FIN ? 0 : 1, interieur: dehors ? 0 : 1, distance: dehors ? 2 : 0, sol: 1, surface: 'piste' }]);
}
var sons = [], c = opt.indexOf('calcule') >= 0;
/* dans le jeu : le levier claque 90 ms avant le premier tic ; un battement dure 0,72 s, allume 0,38 s ; tout au volume 0,42 */
for (i = 0; i < 7; i++) sons.push({ t: CLI + 0.72 * i, nom: 'clignotant', volume: 0.42 }, { t: CLI + 0.72 * i + 0.38, nom: 'clignotant-fin', volume: 0.42 });
if (c && id !== 'nacre') sons.push({ t: 0, nom: 'demarrage', volume: 0.7 });
if (!c) sons.push({ t: CLI - 0.09, nom: 'comodo', volume: 0.42 }, { t: CLI + 0.72 * 7 - 0.1, nom: 'comodo-fin', volume: 0.42 });
sons.sort(function (p, q) { return p.t - q.t; });
var sc = { secondes: FIN + 2, fe: 48000, volume: 1, moteur: MOTEUR[id], points: points, sons: sons };
if (!c) { sc.vrais = id; sc.demarrer = 0; }
fs.writeFileSync(sortie, JSON.stringify(sc));
var bilan = []; for (i = 0; i < points.length; i += 90) bilan.push(points[i][0].toFixed(0) + ' s ' + Math.round(points[i][1].tours) + ' tr/min r' + points[i][1].rapport + ' gaz ' + points[i][1].charge);
console.log(sortie + ' : ' + points.length + ' points | ' + bilan.join(' | '));
