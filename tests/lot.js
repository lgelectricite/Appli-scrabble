/*
 * Les suites de logique que GitHub joue avant de publier, rangées en lots qui tournent côte à côte (.github/workflows/pages.yml et tests.yml).
 *   node tests/lot.js <lot>…   joue les suites de ces lots, l'une après l'autre ; s'arrête à la première qui échoue
 *   node tests/lot.js          dit les lots
 * Une suite neuve se range ici : tests/test_syntaxe.js refuse celle qui n'est dans aucun lot, ni dans AILLEURS.
 */
'use strict';
const path = require('path'), { spawnSync } = require('child_process');

const LOTS = {
  appli: ['syntaxe', 'engine', 'ai', 'games', 'puzzle', 'newgames', 'casino', 'bots', 'sim_messages', 'service_worker'],
  relais: ['relais', 'relais_v2', 'relais_arbitre', 'online'],
  avion: ['avion', 'avion_vol', 'avion_missions', 'avion_systemes', 'avion_meteo', 'avion_urgences', 'avion_ralenti', 'inclinaison', 'atterrissage', 'deplacer', 'avion_modeles'],
  pilote: ['avion_pilote', 'navigation', 'avion_plan', 'carte', 'cockpit', 'cockpit_amphibie', 'cockpit_legers', 'cockpit_nav'],
  europe: ['europe', 'europe_sol', 'monde_europe', 'decor', 'quartiers', 'avion_europe', 'avion_camera'],
  route: ['voiture_route', 'voiture_conduite', 'voiture_charge', 'voiture'],
  corniche: ['sim_sons', 'voiture_trafic', 'voiture_paysage', 'voiture_rue', 'voiture_missions', 'voiture_jeu', 'voiture_modeles', 'voiture_habitacles'],
  quad: ['quad', 'quad_relief', 'quad_sol', 'quad_physique', 'quad_maisons', 'quad_missions', 'quad_ensemble', 'quad_jeu'],
};
/* jouées par tests/tout.js seulement : longues, ou mesurées au hasard des tirages */
const AILLEURS = ['casino_v2', 'grilles', 'mots_ia', 'mots_regles', 'soiree_contenu', 'v2_cartes_bac', 'v2_classiques', 'v2_mots', 'v2_solo'];

module.exports = { LOTS, AILLEURS };

if (require.main === module) {
  const voulus = process.argv.slice(2), inconnu = voulus.find(l => !LOTS[l]);
  if (!voulus.length || inconnu) {
    if (inconnu) console.log('Lot inconnu : ' + inconnu);
    Object.keys(LOTS).forEach(l => console.log(l + ' : ' + LOTS[l].join(', ')));
    process.exit(inconnu ? 1 : 0);
  }
  voulus.forEach(l => LOTS[l].forEach(s => {
    const debut = Date.now(); console.log('\n===== ' + s);
    const r = spawnSync(process.execPath, [path.join(__dirname, 'test_' + s + '.js')], { stdio: 'inherit' });
    if (r.status !== 0) { console.log('ÉCHEC de test_' + s + '.js (code ' + r.status + (r.signal ? ', ' + r.signal : '') + ')'); process.exit(1); }
    console.log('===== ' + s + ' : ' + Math.round((Date.now() - debut) / 1000) + ' s');
  }));
}
