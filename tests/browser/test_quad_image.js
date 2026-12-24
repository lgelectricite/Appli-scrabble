/*
 * « Crampons », l’image pour de bon : la vraie partie, dessinée, aux endroits les plus chargés des trois terrains (relevés le 24 décembre 2026).
 *   - par image, ombres comprises : 180 appels de dessin et 350 000 triangles au plus (docs/JEU-QUAD.md, § 6.1) ;
 *   - ce que Safari réserverait à chaque image reste petit (tests/outils/memoire-safari.js ; le piège est raconté dans docs/JEUX-3D.md, § 4.4) ;
 *   - on voit vraiment quelque chose, aucune erreur, et tout est rangé quand on quitte.
 *
 *   GG_URL=http://localhost:8642/index.html node tests/browser/test_quad_image.js [barnabe] [esterel] [esteron] [eco|normale|haute]
 *
 * Sans rien : les trois terrains, en « normale », la qualité que prend un iPhone. Sans carte graphique, compter cinq à dix minutes par terrain. Les chiffres, eux, ne
 * dépendent pas de la vitesse de la machine.
 */
const path = require('path');
const { chromium } = require('playwright');
const SITE = process.env.GG_URL || 'http://localhost:8642/index.html', demande = process.argv.slice(2);
const QUALITE = demande.find(q => /^(eco|normale|haute)$/.test(q)) || 'normale';
/* x, z (repère du monde), cap : là où l’image coûte le plus */
const LIEUX = {
  barnabe: { heure: 8.5, vehicule: 'sanglier', l: [['le lapiaz', -14572.5, -10721.5, 240], ['le hameau', -13917, -11092, 200]] },
  esterel: { heure: 13, vehicule: 'sanglier', l: [['la spéciale, au mètre 1191', -21363, 18436, 48], ['la spéciale, au mètre 242', -21643, 19144, 55], ['vers la mer', -21290, 18352, 38]] },
  esteron: { heure: 17, vehicule: 'sanglier', l: [['au-dessus des gorges', -2162, -18116, 250], ['le gué', -2875, -19089, 20]] }
};
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e).slice(0, 600) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms));

async function terrain(b, carte) {
  const L = LIEUX[carte];
  console.log('--- ' + carte + ', qualité ' + QUALITE + ' ---');
  const ctx = await b.newContext({ viewport: { width: 667, height: 331 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage(), erreurs = [];
  p.setDefaultTimeout(900000);
  p.on('pageerror', e => erreurs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erreurs.push(m.text().slice(0, 300)); });
  await p.addInitScript(require(path.join(__dirname, '..', 'outils', 'memoire-safari.js')));
  await p.addInitScript(() => { delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen; });
  await p.route(/open-meteo\.com/, r => r.abort());
  await p.goto(SITE);
  await p.evaluate(([carte, qualite, L]) => localStorage.setItem('gg-quad', JSON.stringify({ m: { 'premiers-tours': { e: [1, 1, 1] }, 'quatre-roues': { e: [1, 1, 1] } }, sorties: 3, reglages: { qualite, commande: 'doigt', son: 0 },
    libre: { carte, vehicule: L.vehicule, heure: L.heure, ciel: 'beau' } })), [carte, QUALITE, L]);
  await p.reload(); await p.click('.game-tile[data-g="quad"]'); await p.click('[data-a="onglet"][data-v="libre"]'); await attends(400);
  const toiles = await p.evaluate(() => document.querySelectorAll('canvas').length);
  await p.click('[data-a="balade"]');
  /* le terrain se télécharge si l’on n’a jamais joué ici, puis la partie s’ouvre */
  for (let i = 0; i < 2; i++) {
    await p.waitForFunction(() => document.querySelector('[data-a="telecharger"]:enabled, [data-a="partir-pret"]:enabled') || document.getElementById('sim-plein')); await attends(500);
    for (const a of ['telecharger', 'partir-pret']) if (await p.locator('[data-a="' + a + '"]:enabled').count() && !await p.locator('#sim-plein').count()) { await p.click('[data-a="' + a + '"]'); await attends(500); }
    if (await p.locator('#sim-plein').count()) break;
  }
  await p.waitForFunction(() => window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat() && GG.sim.test.etat().phase === 'route');
  await p.evaluate(() => { GG.sim.test.geler(true); });
  const charge = await p.evaluate(() => { window.__safari.clore(); return window.__safari.lis(); });
  check('pendant le chargement, chaque image réserve peu (' + charge.reecrit + ' Mo d’indices, ' + charge.copies + ' Mo de copies au pire)', charge.reecrit < 20 && charge.copies < 40, charge);

  for (const [nom, x, z, cap] of L.l) {
    const r = await p.evaluate(async ([x, z, cap]) => {
      const T = GG.sim.test, P = T.jeu(), S = window.__safari, R = P.e.renderer, rend = R.render, o = { appels: 0, triangles: 0, images: 0, passes: '' };
      T.geler(false); await T.aller(x, z, cap); T.geler(true); T.commander(() => ({ direction: 0, gaz: 0.5, freins: 0 }));
      for (let i = 0; i < 24; i++) { T.avancer(0.1, true); await new Promise(f => setTimeout(f, 20)); }                                  // le paysage se remplit autour de la machine
      let a = 0, t = 0, d = [];
      R.render = function () { const n = rend.apply(R, arguments); a += R.info.render.calls; t += R.info.render.triangles; d.push(R.info.render.calls + '/' + R.info.render.triangles); return n; };
      try {
        for (let i = 0; i < 3; i++) { P.dessiner(1 / 30); S.clore(); } S.vider();
        for (let i = 0; i < 24; i++) {                                                                                                  // et l’on roule, image par image
          a = t = 0; d = []; P.avance(1 / 30, 40); P.dessiner(1 / 30); S.clore();
          if (t > o.triangles) { o.triangles = t; o.passes = d.join(' + '); } o.appels = Math.max(o.appels, a); o.images++;
          if (i % 4 === 0) await new Promise(f => setTimeout(f, 5));
        }
      } finally { R.render = rend; }
      P.dessiner(0);
      const c = document.createElement('canvas'); c.width = 160; c.height = 80; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(R.domElement, 0, 0, 160, 80);
      const px = g.getImageData(0, 0, 160, 80).data, teintes = new Set(); for (let i = 0; i < px.length; i += 28) teintes.add((px[i] >> 3) << 10 | (px[i + 1] >> 3) << 5 | px[i + 2] >> 3);
      o.teintes = teintes.size; o.safari = S.lis(); return o;
    }, [x, z, cap]);
    check(nom + ' : l’image n’est pas vide (' + r.teintes + ' teintes)', r.teintes > 60, r.teintes);
    check('  ' + r.appels + ' appels sur 180, ' + r.triangles + ' triangles sur 350 000', r.appels <= 180 && r.triangles <= 350000, r.passes);
    check('  sur un iPhone, chaque image réserve peu (' + r.safari.reecrit + ' Mo d’indices, ' + r.safari.copies + ' Mo de copies au pire)', r.safari.images >= 24 && r.safari.reecrit < 20 && r.safari.copies < 8, r.safari);
  }
  await p.evaluate(() => { GG.sim.test.geler(false); GG.sim.test.jeu().quitter(); });
  await p.waitForFunction(() => !document.getElementById('sim-plein') && !(GG.sim.ecran.actuel && GG.sim.ecran.actuel()));
  const apres = await p.evaluate(() => ({ toiles: document.querySelectorAll('canvas').length, sim: document.querySelectorAll('.sim-voile, .sim-panneau, .qj-hud').length }));
  check('en quittant, tout est rangé', apres.toiles === toiles && apres.sim === 0, [toiles, apres]);
  check('aucune erreur', !erreurs.length, erreurs.slice(0, 4));
  await ctx.close();
}

(async () => {
  const cartes = Object.keys(LIEUX).filter(c => !demande.some(d => LIEUX[d]) || demande.indexOf(c) >= 0);
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try { for (const c of cartes) await terrain(b, c); } finally { await b.close(); }
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nL’image tient ses budgets.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
