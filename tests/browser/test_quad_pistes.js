/*
 * « Crampons » : toutes les pistes des trois terrains (132 km), comptées image par image, avec la haute finesse : 180 appels et 350 000 triangles au plus, partout. Sans rien, en « normale » ; en « haute », c’est
 * test_quad_pistes_haute.js : deux essais, donc deux machines de GitHub, sinon la plus lente n’en finit pas dans ses soixante-dix minutes. Dans un message de commit : [navigateur: quad_pistes quad_pistes_haute].
 * Les terrains demandés roulent en même temps, chacun dans son navigateur : c’est test_quad_image.js qui compte. De vingt à quarante minutes.
 * Avec GG_CAPTURES, les images les plus lourdes de chaque terrain sont écrites là (où, quel cap, combien).
 *   GG_URL=http://localhost:8642/index.html node tests/browser/test_quad_pistes.js [barnabe] [esterel] [esteron] [normale] [haute]
 */
const path = require('path'), { spawn } = require('child_process');
const demande = process.argv.slice(2), choix = (tous, sinon) => { const l = tous.filter(q => demande.indexOf(q) >= 0); return l.length ? l : sinon || tous; };

const rouler = (carte, qualite) => new Promise(fini => {
  const debut = Date.now(), env = Object.assign({}, process.env, process.env.GG_CAPTURES ? { HAUTS: path.join(process.env.GG_CAPTURES, 'hauts-' + carte + '-' + qualite + '.json') } : {});
  const p = spawn(process.execPath, [path.join(__dirname, 'test_quad_image.js'), carte, qualite, 'fine', 'partout'], { env }); let dit = '';
  p.stdout.on('data', d => { dit += d; }); p.stderr.on('data', d => { dit += d; });
  p.on('close', code => { console.log(dit.trim() + '\n(' + Math.round((Date.now() - debut) / 60000) + ' min)\n'); fini(code === 0); });
});

(async () => {
  let bon = true;
  for (const qualite of choix(['normale', 'haute'], ['normale'])) for (const r of await Promise.all(choix(['barnabe', 'esterel', 'esteron']).map(c => rouler(c, qualite)))) bon = bon && r;
  console.log(bon ? 'Partout sur les pistes, l’image tient ses budgets.' : 'ÉCHEC');
  process.exit(bon ? 0 : 1);
})();
