/*
 * « Ciel d’Azur » dans un vrai navigateur : de la tuile de l’accueil au bilan,
 * en passant par le doigt sur les commandes, la pause, le bouton retour
 * d’Android, l’accident et la reprise, puis un vol libre avec chaque avion.
 * (Le pilotage en inclinant a son propre essai : test_avion_inclinaison.js.)
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_avion.js
 *
 * Le WebGL est logiciel (SwiftShader) : l’image est petite et le temps du vol
 * est avancé par GG.sim.test, sans dessiner. La partie jouée est bien la vraie.
 */
const path = require('path');
const { chromium } = require('playwright');
const URL = process.env.GG_URL || 'http://localhost:8642/index.html';
const PILOTE = path.join(__dirname, '..', 'outils', 'pilote-avion.js');
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms));

(async () => {
  const debut = Date.now();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const ctx = await browser.newContext({ viewport: { width: 667, height: 331 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  p.setDefaultTimeout(60000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console: ' + m.text().slice(0, 300)); } });

  /* ---------- outils ---------- */
  const etat = () => p.evaluate(() => GG.sim.test.etat());
  const avance = s => p.evaluate(n => GG.sim.test.avancer(n, true), s);
  const auto = () => p.evaluate(() => { const j = GG.sim.test.jeu(), pil = PiloteAvion(j.P, { hauteur: j.m.hauteur, distRivage: j.m.distRivage }); GG.sim.test.commander(dt => pil(dt)); });
  const milieu = async sel => { const b = await p.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, l: b.width, h: b.height }; };
  const doigts = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q.x, y: q.y, id: q.id === undefined ? i : q.id, radiusX: 8, radiusY: 8, force: 1 })) });
  const tape = async sel => { const q = await milieu(sel); await doigts('touchStart', [q]); await attends(60); await doigts('touchEnd', []); };
  /* combien de couleurs différentes dans l’image ? un écran vide ou uni en a une ou deux */
  const couleurs = () => p.evaluate(() => {
    const j = GG.sim.test.jeu(); j.dessiner(0);
    const g = j.e.renderer.getContext(), l = g.drawingBufferWidth, h = g.drawingBufferHeight, t = new Uint8Array(l * h * 4), vus = new Set();
    g.readPixels(0, 0, l, h, g.RGBA, g.UNSIGNED_BYTE, t);
    for (let i = 0; i < t.length; i += 4 * 37) vus.add((t[i] >> 3) << 10 | (t[i + 1] >> 3) << 5 | t[i + 2] >> 3);
    return vus.size;
  });
  /* du bouton « Décoller » jusqu’à la première image, téléchargement compris */
  async function decolle() {
    await p.click('[data-a="decoller"]');
    await p.waitForFunction(() => document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein'));
    if (await p.locator('[data-a="telecharger"]').count()) {
      await p.click('[data-a="telecharger"]');
      await p.waitForSelector('[data-a="decoller"]');
      await p.click('[data-a="decoller"]');
    }
    await p.waitForFunction(() => window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat());
  }
  const ferme = () => p.waitForFunction(() => !document.getElementById('sim-plein') && !GG.sim.test.etat());
  const fuites = () => p.evaluate(() => ({ toiles: document.querySelectorAll('canvas').length, sim: document.querySelectorAll('#sim-plein, .sim-voile, .sim-panneau, .av-hud').length, actuel: !!(GG.sim.ecran.actuel && GG.sim.ecran.actuel()), styles: document.body.style.overflow }));

  /* ---------- le menu ---------- */
  console.log('--- Accueil et menu ---');
  await p.goto(URL);
  await p.waitForSelector('.game-tile[data-g="avion"]');
  await p.evaluate(() => localStorage.setItem('gg-avion', JSON.stringify({ m: {}, reglages: { qualite: 'eco', commande: 'doigt' }, libre: {}, vus: {} })));
  await p.click('.game-tile[data-g="avion"]');
  await p.waitForSelector('[data-a="fiche"][data-v="envol"]');
  const toilesAvant = (await p.evaluate(() => document.querySelectorAll('canvas').length));
  check('la tuile ouvre la carte des missions, la première est proposée', await p.locator('.az-mission[data-v="envol"]').count() === 1);
  await p.click('.az-mission[data-v="envol"]');
  await p.waitForSelector('[data-a="decoller"]');

  /* ---------- mission 1, au doigt ---------- */
  console.log('--- Premier envol, au doigt ---');
  await decolle();
  let s = await etat();
  check('la mission 1 est lancée, avion posé en bout de piste', s.mission === 'envol' && s.auSol && s.etape === 0, s);
  let n = await couleurs();
  check('l’image n’est pas vide (' + n + ' teintes)', n > 60, n);
  check('commandes en place : manche, gaz, pause', await p.locator('.sim-manche').count() === 1 && await p.locator('.sim-gaz').count() === 1 && await p.locator('.sim-cmd [data-id="pause"]').count() === 1);

  const gaz = await milieu('.sim-gaz'), manche = await milieu('.sim-manche'), main = await milieu('.sim-gaz-main');
  await doigts('touchStart', [main]);
  for (let i = 1; i <= 6; i++) { await doigts('touchMove', [{ x: main.x, y: main.y - (main.y - gaz.y + gaz.h / 2) * i / 6 }]); await attends(30); }
  await doigts('touchEnd', []);
  s = await etat();
  check('la manette suit le doigt : plein gaz', s.gaz > 0.95, s.gaz);
  s = await avance(9);
  check('l’avion roule et prend de la vitesse', s.vi > 15 && s.phase === 'vol', { vi: s.vi, phase: s.phase });
  await doigts('touchStart', [manche]);
  await doigts('touchMove', [{ x: manche.x, y: manche.y + 34 }]);
  await attends(120);
  s = await avance(14);
  check('on tire le manche : il décolle, l’étape est franchie', !s.auSol && s.etape >= 1 && s.hauteur > 10, { etape: s.etape, h: s.hauteur });
  await doigts('touchMove', [{ x: manche.x + 40, y: manche.y }]);
  await attends(120);
  const cap0 = s.cap; s = await avance(3);
  check('le manche à droite incline et fait tourner à droite', s.roulis > 8 && ((s.cap - cap0 + 540) % 360) - 180 > 2, { roulis: s.roulis, cap0, cap: s.cap });
  await doigts('touchEnd', []);
  s = await avance(3);
  check('manche lâché, l’avion se remet à plat tout seul', Math.abs(s.roulis) < 6, s.roulis);

  /* le regard : un glissement sur l’image tourne la caméra, pas l’avion */
  const avant = await p.evaluate(() => GG.sim.test.jeu().K.regard.x);
  await doigts('touchStart', [{ x: 330, y: 150 }]);
  for (let i = 1; i <= 5; i++) { await doigts('touchMove', [{ x: 330 + i * 14, y: 150 }]); await attends(25); }
  const pendant = await p.evaluate(() => GG.sim.test.jeu().K.regard.x);
  await doigts('touchEnd', []);
  check('glisser sur l’image fait regarder autour', Math.abs(pendant - avant) > 0.15, { avant, pendant });

  /* ---------- pause, bouton retour ---------- */
  console.log('--- Pause et retour d’Android ---');
  await tape('.sim-cmd [data-id="pause"]');
  await p.waitForSelector('.av-pause');
  const t1 = (await etat()).temps; await attends(500);
  s = await etat();
  check('la pause ouvre son panneau et arrête le temps', s.pause && s.temps === t1, { t1, t: s.temps });
  check('le doigt levé après « Pause » ne touche aucun réglage', await p.evaluate(() => GG.sim.test.jeu().P.assiste && GG.sim.test.jeu().K.nom === 'poursuite'));
  await p.locator('.av-pause [data-a="unites:aviation"]').click();
  check('un réglage rapide est gardé (unités)', await p.evaluate(() => JSON.parse(localStorage.getItem('gg-avion')).reglages.unites) === 'aviation');
  await p.locator('.av-pause [data-a="unites:metrique"]').click();
  await p.locator('.av-pause [data-a="reprendre"]').click();
  await p.waitForSelector('.av-pause', { state: 'detached' });
  await p.waitForFunction(t => GG.sim.test.etat().temps > t, t1);
  check('« Reprendre » relance le vol', !(await etat()).pause);
  await p.evaluate(() => history.back());
  await p.waitForSelector('.av-pause');
  check('le bouton retour met en pause, sans quitter', (await etat()).pause && await p.locator('#sim-plein').count() === 1);
  await p.evaluate(() => history.back());
  await p.waitForSelector('.av-pause', { state: 'detached' });
  check('un second retour reprend le vol', !(await etat()).pause);

  /* ---------- accident, reprise ---------- */
  console.log('--- Accident et reprise ---');
  s = await p.evaluate(() => {
    const T = GG.sim.test; T.jeu().P.assister(false);
    T.commander(() => ({ tangage: -1, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] }));
    for (let i = 0; i < 60 && T.etat().phase === 'vol'; i++) T.avancer(0.5, true);
    return T.etat();
  });
  check('piquer jusqu’en bas provoque l’accident, avec sa cause', s.phase === 'accident' && !!s.cause, { phase: s.phase, cause: s.cause });
  await p.waitForSelector('.av-choc');
  check('le message dit la cause', (await p.locator('.av-choc h2').textContent()).trim() === s.cause);
  await p.evaluate(() => { GG.sim.test.commander(null); GG.sim.test.jeu().P.assister(true); });
  await p.locator('.av-choc [data-a="passage"], .av-choc [data-a="recommencer"]').first().click();
  await p.waitForSelector('.av-choc', { state: 'detached' });
  s = await etat();
  check('on repart aussitôt, cause effacée', s.phase === 'vol' && !s.cause && s.temps < 3, { phase: s.phase, cause: s.cause, etape: s.etape, temps: s.temps });

  /* ---------- fin de mission ---------- */
  console.log('--- Fin de mission ---');
  await p.addScriptTag({ path: PILOTE });
  await p.evaluate(() => GG.sim.test.jeu().P.recommencer());
  await auto();
  s = await p.evaluate(() => { const T = GG.sim.test; for (let i = 0; i < 60 && T.etat().phase === 'vol'; i++) T.avancer(5, true); return T.etat(); });
  check('la mission se termine, pilotée jusqu’au bout', s.issue === 'gagne', { phase: s.phase, cause: s.cause, issue: s.issue, etape: s.etape, temps: s.temps, x: s.x, z: s.z, h: s.hauteur, gaz: s.gaz, vi: s.vi });
  await p.waitForSelector('.av-fin');
  const etoiles = await p.locator('.av-etoiles i.ok').count();
  check('le bilan montre les étoiles gagnées (' + etoiles + ')', etoiles >= 1, etoiles);
  const garde = await p.evaluate(() => (JSON.parse(localStorage.getItem('gg-avion')).m || {}).envol);
  check('elles sont gardées sur le téléphone', !!garde && garde.e.filter(Boolean).length === etoiles && garde.s > 0, garde);
  await p.locator('.av-fin [data-a="suivante"]').click();
  await ferme();
  await p.waitForSelector('[data-a="decoller"]');
  check('« Mission suivante » ouvre la fiche de la mission 2', /Retour au bercail/.test(await p.locator('.azur').textContent()));
  let f = await fuites();
  check('l’écran 3D est rangé : ni toile, ni panneau oublié', f.toiles === toilesAvant && f.sim === 0 && !f.actuel, f);

  /* ---------- vol libre, chaque avion ---------- */
  console.log('--- Vol libre ---');
  await p.click('[data-a="retour"]');
  await p.click('[data-a="onglet"][data-v="libre"]');
  for (const id of ['cigale', 'mistral', 'pelican', 'comete']) {
    await p.click('[data-a="libre"][data-c="avion"][data-v="' + id + '"]');
    await p.click('[data-a="libre"][data-c="depart"][data-v="promenade"]');
    await decolle();
    s = await etat();
    const dehors = await couleurs();
    await p.evaluate(() => { GG.sim.test.camera('pilote'); GG.sim.test.avancer(4, true); });
    const poste = await couleurs(), s2 = await etat();
    check(id + ' : en vol au large de Nice, dehors (' + dehors + ' teintes) puis au poste (' + poste + ')',
      s.avion === id && !s.auSol && dehors > 60 && poste > 60 && s2.phase === 'vol' && s2.camera === 'pilote', { avion: s.avion, dehors, poste, phase: s2.phase });
    await tape('.sim-cmd [data-id="pause"]');
    await p.locator('.av-pause [data-a="quitter"]').click();
    await ferme();
    await p.waitForSelector('[data-a="onglet"][data-v="libre"]');
    if (!await p.locator('[data-a="libre"]').count()) await p.click('[data-a="onglet"][data-v="libre"]');
  }
  f = await fuites();
  check('après cinq vols, aucun écran ni toile ne reste', f.toiles === toilesAvant && f.sim === 0 && !f.actuel, f);
  await browser.close();
  console.log('(' + Math.round((Date.now() - debut) / 1000) + ' s)');
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nCiel d’Azur (navigateur) OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
