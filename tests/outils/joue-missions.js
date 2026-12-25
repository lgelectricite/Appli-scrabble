/*
 * GGgames — Corniche : joue les missions sur les vraies routes, avec la vraie conduite, et dit ce que vaut chaque étoile.
 *   node tests/outils/joue-missions.js <ids | tout> [profil] [niveau] [style] [graine] [autoGaz]
 *     profil : moyen (défaut), bon, debutant, enfant        niveau : normal (défaut), assiste, realiste        style : normal (défaut), or (cherche la troisième étoile)
 *   exemple : node tests/outils/joue-missions.js cles,marche enfant assiste normal 3 autoGaz
 * Une ligne par mission : étoiles, temps, valeur mesurée pour chaque étoile, chocs, replacements. Les seuils de temps du cahier (§ 7.1) sortent de là :
 * profil moyen en « normal », × 1,15 pour la deuxième étoile, × 0,98 pour la troisième (missionsVoiture.seuils).
 */
'use strict';
var path = require('path'), RAC = path.join(__dirname, '..', '..');
globalThis.GG = globalThis.GG || { byId: {}, register: function () {} };
var J = require(path.join(RAC, 'js/games/voiture.js')), CM = require('./conducteur-missions.js'), I = require(path.join(RAC, 'js/sim/inclinaison.js')), D = require('./defis.js');
function joue(route, mission, o) { return CM.joue({ route: route, mission: mission, profil: o.profil || 'moyen', niveau: o.niveau || 'normal', style: o.style || 'normal', graine: o.graine || 3, autoGaz: o.autoGaz, inclinaison: I }); }
module.exports = { MISSIONS: J.MISSIONS, joue: joue, charge: D.charge };
if (require.main === module) {
  var a = process.argv.slice(2), r = D.charge(), manque = 0;
  J.MISSIONS.forEach(function (M) {
    if (a[0] && a[0] !== 'tout' && a[0].split(',').indexOf(M.id) < 0) return;
    var b = joue(r, M, { profil: a[1], niveau: a[2], style: a[3], graine: +a[4] || 3, autoGaz: a[5] === 'autoGaz' }), e = b.bilan.etoiles.map(Number).join('');
    if (b.bilan.issue !== 'gagne') manque++;
    console.log((M.n + '  ').slice(0, 3) + (M.id + '            ').slice(0, 12) + b.bilan.issue, e, Math.round(b.bilan.temps) + ' s', '|', b.bilan.details.slice(1, 3).map(function (d) { return d.valeur; }).join(' ; '), '| chocs', b.g.compteurs.chocs, 'replacements', b.replaces, 'respect', Math.round(b.g.jauges.respect) + ' %');
  });
  console.log('FIN', manque ? manque + ' mission(s) non finie(s)' : 'toutes finies');
}
