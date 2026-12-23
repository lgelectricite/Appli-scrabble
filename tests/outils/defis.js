/*
 * GGgames — Corniche : les temps de référence du défi du jour. À relancer si les routes ou la conduite changent :
 *   node tests/outils/defis.js releves [i/n]     joue chaque coin (route fermée × cinq voitures, route ouverte, énergie) et écrit les lignes de RELEVES
 *   node tests/outils/defis.js verifie [i/n] [modèle]     joue toutes les combinaisons possibles, en « normal » puis au mieux, et dit celles qui coincent
 * i/n : la part i sur n, pour partager le travail entre plusieurs processus.
 */
'use strict';
var fs = require('fs'), path = require('path'), RAC = path.join(__dirname, '..', '..');
var O = require(path.join(RAC, 'js/sim/outils.js')), RT = require(path.join(RAC, 'js/sim/voiture-route.js')), MV = require(path.join(RAC, 'js/sim/voiture-missions.js'));
var CM = require('./conducteur-missions.js'), I = require(path.join(RAC, 'js/sim/inclinaison.js')), DON = path.join(RAC, 'data/corniche');

function lis(f) { var b = fs.readFileSync(path.join(DON, f)); return O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
function charge() {
  var idx = JSON.parse(fs.readFileSync(path.join(DON, 'corniche.json'), 'utf8')), r = RT.creer(lis('reseau.bin'), idx);
  Object.keys(idx.secteurs).forEach(function (c) { r.poser(c, lis('s/' + c + '.bin'), idx.fichiers['b/' + c + '.bin'] ? lis('b/' + c + '.bin') : null); });
  return r;
}
function joue(r, M, style, profil, graine) { return CM.joue({ route: r, mission: M, profil: profil || 'moyen', niveau: 'normal', style: style, inclinaison: I, graine: graine || 3 }); }
function releve(r, i) {
  var l = MV.AUTOS.map(function (a) { return Math.round(joue(r, MV._compose('2026-01-01', 20454, 'chrono', i, a, 0), 'normal').bilan.chrono); }), e, f;
  e = joue(r, MV._compose('2026-01-01', 20454, 'eco', i, 'nacre', 0), 'normal'); f = joue(r, MV._compose('2026-01-01', 20454, 'eco', i, 'nacre', 0), 'or');
  l.push(Math.round(joue(r, MV._compose('2026-01-01', 20454, 'livraison', i, 'pitchoun', 0), 'normal').bilan.temps));
  l.push([-Math.round(e.g.compteurs.energie * 100) / 100, -Math.round(f.g.compteurs.energie * 100) / 100]);
  return l;
}
/* toutes les missions que le tirage peut donner ; le ciel de pluie en est le pire cas */
function combinaisons() {
  var l = [];
  MV.MODELES.forEach(function (mo) {
    if (mo === 'creneau') { MV.AUTOS.forEach(function (a) { l.push([mo, 0, a, 0]); }); return; }
    MV.COINS.forEach(function (C, i) {
      if (!MV._convient(mo, C)) return;
      (mo === 'eco' ? ['nacre'] : MV.AUTOS).forEach(function (a) { l.push([mo, i, a, mo === 'chrono' || mo === 'photo' ? 0 : 5]); });
    });
  });
  return l;
}
module.exports = { charge: charge, joue: joue, combinaisons: combinaisons };
if (require.main === module) {
  var quoi = process.argv[2], part = (process.argv[3] || '0/1').split('/'), r = charge(), rate = 0;
  if (quoi === 'releves') MV.COINS.forEach(function (C, i) { if (i % part[1] === +part[0]) console.log('    ' + C[0] + ': ' + JSON.stringify(releve(r, i)).replace(/,/g, ', ') + ','); });
  else combinaisons().forEach(function (c, k) {
    if (k % part[1] !== +part[0] || process.argv[4] && process.argv[4] !== c[0]) return;
    var M = MV._compose('2026-01-01', 20454, c[0], c[1], c[2], c[3]), a = joue(r, M, 'normal'), b = joue(r, M, 'or', 'bon');
    var ok = a.bilan.etoiles[0] && a.bilan.etoiles[1] && (a.bilan.etoiles[2] || b.bilan.etoiles[2]);
    if (!ok) rate++;
    console.log(ok ? 'ok ' : 'NON', c.join(' '), a.bilan.etoiles.map(Number).join(''), b.bilan.etoiles.map(Number).join(''), a.bilan.temps, '|', a.bilan.details.slice(1, 3).map(function (d) { return d.valeur; }).join(' ; '), '|', b.bilan.details.slice(1, 3).map(function (d) { return d.valeur; }).join(' ; '), '| chocs', a.chocs, b.chocs, 'repl', a.replaces, b.replaces);
  });
  if (quoi !== 'releves') console.log('FIN', rate, 'à revoir');
}
