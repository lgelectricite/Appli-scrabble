/*
 * « Corniche » dans un vrai navigateur : la tuile de l’accueil, un téléchargement coupé puis repris, la mission 1 du départ au bilan, au volant
 * incliné puis conduite par le conducteur automatique, la pause, la relance, le jeu sans réseau, le fantôme, la balade, et le passage de l’avion à
 * la voiture et retour sans rien laisser derrière soi.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_voiture.js        (GG_CAPTURES=dossier pour garder des images)
 *
 * Le WebGL est logiciel (SwiftShader) : l’image est petite, en « Éco », et le temps de la route est avancé par GG.sim.test, sans dessiner.
 * La partie jouée est bien la vraie. Tant que data/corniche/corniche.json ne connaît pas voitures/, le test complète l’index à la volée.
 */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const URL = process.env.GG_URL || 'http://localhost:8642/index.html';
const ROOT = path.join(__dirname, '..', '..'), OUTILS = path.join(ROOT, 'tests', 'outils');
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e).slice(0, 500) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms));

/* dans la page : le téléphone tenu en paysage, haut à gauche, couché de T degrés ; R : volant tourné à droite */
function telephone() {
  window.MAIN = { R: 0, T: 42, parle: true };
  const E = window.DeviceOrientationEvent; if (!E) return;
  let donne = null; E.requestPermission = () => { donne = 'granted'; return Promise.resolve(donne); };
  setInterval(() => {
    const m = window.MAIN, r = Math.PI / 180; if (!m.parle || !donne) return;
    const T = m.T * r, R = m.R * r, y = Math.sin(R) * Math.cos(T), x = Math.cos(R) * Math.cos(T), z = Math.sin(T);
    let beta = Math.asin(Math.max(-1, Math.min(1, y))) / r, gamma = Math.atan2(-x, z) / r;
    if (Math.abs(gamma) > 90) { beta = beta >= 0 ? 180 - beta : -180 - beta; gamma += gamma > 0 ? -180 : 180; }
    window.dispatchEvent(new E('deviceorientation', { alpha: 0, beta, gamma }));
  }, 1000 / 60);
}
/* dans la page : le conducteur automatique des tests, posé sur la vraie partie */
function installe(source) {
  const m = { exports: {} }, req = n => n === 'path' ? { join: (...a) => a.join('/') } : /conduite/.test(n) ? GG.sim.conduite : /missions/.test(n) ? GG.sim.missionsVoiture : window.PiloteVoiture;
  new Function('module', 'require', '__dirname', 'exports', source)(m, req, 'x', m.exports);
  window.conduisSeul = profil => {
    let P = null, f = null;
    GG.sim.test.commander((dt, Q) => { if (Q !== P) { P = Q; f = m.exports.conduis({ partie: Q, mission: Q.mission, route: Q.route, profil: profil || 'moyen', niveau: Q.niveau, inclinaison: GG.sim.inclinaison, graine: 3 }); } return f(dt); });
  };
}

(async () => {
  const debut = Date.now();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc']
  });
  const ctx = await browser.newContext({ viewport: { width: 667, height: 331 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  p.setDefaultTimeout(90000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console: ' + m.text().slice(0, 300)); } });
  await p.addInitScript(telephone);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 667, height: 331, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });

  /* ---------- le réseau, tenu par le test ---------- */
  const net = { coupe: false, apres: Infinity, vus: {}, n: 0 };
  await ctx.route('**/data/corniche/**', async route => {
    const u = route.request().url().split('?')[0], nom = u.split('/data/corniche/')[1];
    if (net.coupe || net.n >= net.apres) { await route.abort('internetdisconnected'); return; }
    if (nom === 'corniche.json') {
      const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/corniche/corniche.json'), 'utf8')), d = path.join(ROOT, 'data/corniche/voitures');
      fs.readdirSync(d).forEach(f => { if (/\.(bin|webp|png|json)$/.test(f)) j.fichiers['voitures/' + f] = fs.statSync(path.join(d, f)).size; });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) }); return;
    }
    net.n++; net.vus[nom] = (net.vus[nom] || 0) + 1; await route.continue();
  });

  /* ---------- outils ---------- */
  const etat = () => p.evaluate(() => GG.sim.test.etat());
  const avance = s => p.evaluate(n => GG.sim.test.avancer(n, true), s);
  const phase = n => p.waitForFunction(x => { const e = GG.sim.test && GG.sim.test.etat && GG.sim.test.etat(); return e && e.phase === x; }, n);
  const milieu = async sel => { const b = await p.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, l: b.width, h: b.height }; };
  const doigts = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q.x, y: q.y, id: q.id === undefined ? i : q.id, radiusX: 8, radiusY: 8, force: 1 })) });
  const tape = async sel => { const q = await milieu(sel); await doigts('touchStart', [q]); await attends(70); await doigts('touchEnd', []); };
  const image = async nom => { if (process.env.GG_CAPTURES) await p.screenshot({ path: path.join(process.env.GG_CAPTURES, 'voiture-' + nom + '.png') }); };
  const couleurs = () => p.evaluate(() => {
    const j = GG.sim.test.jeu(); j.dessiner(0);
    const g = j.e.renderer.getContext(), l = g.drawingBufferWidth, h = g.drawingBufferHeight, t = new Uint8Array(l * h * 4), vus = new Set();
    g.readPixels(0, 0, l, h, g.RGBA, g.UNSIGNED_BYTE, t);
    for (let i = 0; i < t.length; i += 4 * 37) vus.add((t[i] >> 3) << 10 | (t[i + 1] >> 3) << 5 | t[i + 2] >> 3);
    return vus.size;
  });
  const fuites = () => p.evaluate(() => ({ toiles: document.querySelectorAll('canvas').length, sim: document.querySelectorAll('#sim-plein, .sim-voile, .sim-panneau, .av-hud, .vj-hud, .vj-essai, .vj-noir').length, actuel: !!(GG.sim.ecran.actuel && GG.sim.ecran.actuel()) }));
  const propre = (f, t) => f.toiles === t && f.sim === 0 && !f.actuel;
  const ferme = () => p.waitForFunction(() => !document.getElementById('sim-plein') && !(GG.sim.test && GG.sim.test.etat && GG.sim.test.etat()));
  /* comme un joueur : la pause, puis « Quitter » (l’avion et la voiture ont le même bouton) */
  const quitte = async () => { await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('[data-a="quitter"]'); await p.locator('[data-a="quitter"]').click(); await ferme(); };
  /* textes trop petits ou coupés, touches trop petites (cahier, § 3.4) */
  const lisible = () => p.evaluate(() => {
    const R = [];
    document.querySelectorAll('.vj-hud *, .sim-cmd *, .sim-panneau *').forEach(x => {
      const s = getComputedStyle(x), b = x.getBoundingClientRect(); if (!b.width || s.visibility === 'hidden' || +s.opacity === 0) return;
      const t = [...x.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (t && parseFloat(s.fontSize) < 14) R.push('petit ' + s.fontSize + ' ' + x.textContent.slice(0, 20));
      if (t && s.display !== 'inline' && (x.scrollWidth > x.clientWidth + 1 || (s.webkitLineClamp !== 'none' && x.scrollHeight > x.clientHeight + 2))) R.push('coupé ' + x.textContent.slice(0, 30));
      if (x.tagName === 'BUTTON' && (b.height < 47.5 || b.width < 47.5)) R.push('touche ' + Math.round(b.width) + '×' + Math.round(b.height) + ' ' + x.textContent.slice(0, 20));
    });
    return R;
  });
  const VOITURE = async (reglages) => {
    await p.evaluate(r => { const m = {}; 'cles marche creneau oeufs boulanger taxi glaces noces album cap goutte cinema guide sprint dixsept gomme cones cousin orage freins lune reserve rochers bateau regularite tour'.split(' ').forEach(x => { m[x] = { e: [1, 0, 0], s: 100, t: 100, n: 1 }; }); localStorage.setItem('gg-voiture', JSON.stringify({ m: r.neuf ? {} : m, reglages: Object.assign({ qualite: 'eco', commande: 'doigt', essaiFait: true }, r.reglages || {}), libre: {} })); }, reglages);
    await p.goto(URL); await p.waitForSelector('.game-tile[data-g="voiture"]:visible'); await p.click('.game-tile[data-g="voiture"]:visible');
  };
  async function choisis(id) {
    await p.waitForSelector('[data-a="onglet"], .co-mission'); if (!await p.locator('.co-mission').count()) await p.locator('[data-a="onglet"]').first().click();
    await p.waitForSelector('.co-mission');
    for (const c of ['volant', 'services', 'carte', 'sensations', 'sangfroid', 'voyage']) { if (await p.locator('.co-mission[data-v="' + id + '"]').count()) break; await p.locator('[data-a="chapitre"][data-v="' + c + '"]').click(); await attends(100); }
    await p.locator('.co-mission[data-v="' + id + '"]').click(); await p.waitForSelector('[data-a="demarrer"]');
  }
  async function demarre() {
    await p.locator('[data-a="demarrer"]').last().click();
    await p.waitForFunction(() => document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein'));
    if (await p.locator('[data-a="telecharger"]').count()) { await p.click('[data-a="telecharger"]'); await p.waitForSelector('[data-a="demarrer"]', { timeout: 240000 }); await p.locator('[data-a="demarrer"]').last().click(); }
    await p.waitForFunction(() => GG.sim.test && GG.sim.test.etat && GG.sim.test.etat() && GG.sim.test.etat().mission, null, { timeout: 180000 });
  }
  const seul = async profil => {
    if (!await p.evaluate(() => !!window.PiloteVoiture)) await p.addScriptTag({ path: path.join(OUTILS, 'pilote-voiture.js') });
    if (!await p.evaluate(() => !!window.conduisSeul)) await p.evaluate(installe, fs.readFileSync(path.join(OUTILS, 'conducteur-missions.js'), 'utf8')).catch(async () => { await p.evaluate('(' + installe.toString() + ')(' + JSON.stringify(fs.readFileSync(path.join(OUTILS, 'conducteur-missions.js'), 'utf8')) + ')'); });
    await p.evaluate(q => window.conduisSeul(q), profil);
  };

  /* ---------- le menu ---------- */
  console.log('--- Accueil et menu ---');
  await p.goto(URL); await p.waitForSelector('.game-tile[data-g="voiture"]:visible');
  await VOITURE({ neuf: true, reglages: { commande: 'incliner', essaiFait: false } });
  await p.waitForSelector('.co-mission');
  const toiles = await p.evaluate(() => document.querySelectorAll('canvas').length);
  check('la tuile ouvre la carte ; « Les clés » est proposée', await p.locator('.co-mission[data-v="cles"]').count() === 1);
  await p.click('.co-mission[data-v="cles"]'); await p.waitForSelector('[data-a="demarrer"]');

  /* ---------- le téléchargement, coupé puis repris ---------- */
  console.log('--- Le téléchargement ---');
  net.apres = 9;
  await p.locator('[data-a="demarrer"]').last().click(); await p.waitForSelector('[data-a="telecharger"]'); await p.click('[data-a="telecharger"]');
  await p.waitForSelector('.co-erreur');
  const recus = Object.keys(net.vus), msg = await p.locator('.co-erreur').first().textContent();
  check('coupé en route : le message le dit, sans jargon (« ' + msg.slice(0, 60) + '… »)', recus.length >= 5 && /interrompu|hors ligne/.test(msg) && !/undefined|TypeError|fetch/.test(msg), [recus.length, msg]);
  net.apres = Infinity; net.vus = {};
  await p.locator('[data-a="telecharger"], [data-a="demarrer"]').last().click();
  await p.waitForFunction(() => document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein') || document.querySelector('[data-a="demarrer"]'));
  const refaits = () => recus.filter(f => net.vus[f]);
  if (!await p.evaluate(() => !!document.getElementById('sim-plein'))) { if (await p.locator('[data-a="telecharger"]').count()) await p.click('[data-a="telecharger"]'); await p.waitForSelector('[data-a="demarrer"]', { timeout: 240000 }); }
  check('repris là où il en était : ' + refaits().length + ' fichier redemandé sur ' + recus.length, refaits().length <= 3, refaits());

  /* ---------- la prise en main, en inclinant ---------- */
  console.log('--- « Prenez le volant » ---');
  if (!await p.evaluate(() => !!document.getElementById('sim-plein'))) await demarre();
  await p.waitForFunction(() => GG.sim.test && GG.sim.test.etat && GG.sim.test.etat(), null, { timeout: 180000 });
  await phase('essai'); await attends(900); await image('essai');
  const main = R => p.evaluate(x => { window.MAIN.R = x; }, R), pas = () => p.locator('.vj-essai-pas .ok').count();
  const suit = async (R, n) => { await main(R); try { await p.waitForFunction(k => document.querySelectorAll('.vj-essai-pas .ok').length >= k, n, { timeout: 15000 }); } catch (e) { /* le contrôle le dira */ } return pas(); };
  check('pencher à droite touche le premier cône', await suit(32, 1) === 1);
  check('à gauche, le deuxième', await suit(-34, 2) === 2);
  check('à droite, plus loin, le troisième', await suit(46, 3) === 3);
  await main(0); await attends(900);
  await p.locator('.vj-essai .sim-btn').click(); await phase('route');
  let s = await etat();
  check('la voiture attend au départ, dans sa voie, en inclinant', s.mission === 'cles' && s.voiture === 'pitchoun' && s.inclinaison && s.surRoute && s.etape === 0, s);
  check('la prise en main ne revient pas', await p.evaluate(() => JSON.parse(localStorage.getItem('gg-voiture')).reglages.essaiFait === true));

  /* ---------- la mission 1 ---------- */
  console.log('--- Les clés ---');
  let n = await couleurs(); check('l’image n’est pas vide (' + n + ' teintes)', n > 60, n);
  check('en place : gaz, frein, pause, vitesse, consigne', await p.locator('.sim-pedale.gaz').count() === 1 && await p.locator('.sim-pedale.frein').count() === 1 && await p.locator('.sim-cmd [data-id="pause"]').count() === 1 && /\d/.test(await p.locator('.vj-vite b').textContent()) && (await p.locator('.vj-consigne').textContent()).length > 8);
  const gaz = await milieu('.sim-pedale.gaz');
  await doigts('touchStart', [{ x: gaz.x, y: gaz.y + 20 }]); await attends(250); await doigts('touchMove', [{ x: gaz.x, y: gaz.y - 50 }]); await attends(250); s = await avance(3);
  check('le pouce sur les gaz : elle part', s.vitesse > 3, s.vitesse);
  await main(20); await attends(900); const d0 = s.d; s = await avance(1.2);
  check('le téléphone penché à droite : elle va à droite, et l’image reste droite', s.d - d0 > 0.35 && Math.abs(s.horizon) > 3, { avant: d0, apres: s.d, horizon: s.horizon });
  await doigts('touchEnd', []); await main(0); await attends(300); await image('route');
  let l = await lisible(); check('textes ≥ 14 px, entiers ; touches ≥ 48 px', l.length === 0, l);

  /* ---------- la pause ---------- */
  console.log('--- Pause, réglages, relance ---');
  await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause');
  const t1 = (await etat()).temps; await attends(500); s = await etat();
  check('la pause arrête le temps', s.pause && s.temps === t1, [t1, s.temps]); await image('pause');
  l = await lisible(); check('le panneau de pause est lisible', l.length === 0, l);
  await p.locator('.vj-pause [data-a="auto:oui"]').click(); await p.locator('.vj-pause [data-a="vue:proche"]').click();
  check('réglages gardés', await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('gg-voiture')).reglages; return r.autoGaz === true && r.vue === 'proche'; }));
  await p.locator('.vj-pause [data-a="auto:non"]').click();
  await p.locator('.vj-pause [data-a="reprendre"]').click(); await p.waitForSelector('.vj-pause', { state: 'detached' });
  await p.waitForFunction(t => GG.sim.test.etat().temps > t, t1); s = await etat(); check('on reprend, vue de près', s.camera === 'proche' && !s.pause, s.camera);
  await seul('moyen'); await avance(20); const qa = (await etat()).q;
  await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause'); await p.locator('.vj-pause [data-a="recommencer"]').click(); await attends(500);
  s = await etat(); check('recommencer : au départ, compteur à zéro', qa > 60 && s.q < 15 && s.temps < 5 && s.phase === 'route' && !s.pause, [qa, s.q, s.temps]);
  await p.evaluate(() => GG.sim.test.jeu().P.replacer('joueur')); s = await avance(2); check('remettre sur la route', s.remises === 1 && s.surRoute, [s.remises, s.surRoute]);

  /* ---------- le bilan ---------- */
  console.log('--- Jusqu’au bilan ---');
  await avance(260); s = await etat();
  check('le conducteur automatique la mène au belvédère', s.phase === 'fin' && s.issue === 'gagne' && s.chocs === 0, { phase: s.phase, issue: s.issue, chocs: s.chocs, q: s.q });
  await p.waitForSelector('.vj-fin'); await attends(1500); await image('bilan'); l = await lisible();
  check('le bilan : étoiles, points, mot de Marcel, lisible', await p.locator('.vj-fin .av-etoiles .ok').count() >= 2 && await p.locator('.vj-mot').count() === 1 && l.length === 0, l);
  check('les étoiles sont déjà gardées', await p.evaluate(() => { const m = JSON.parse(localStorage.getItem('gg-voiture')).m.cles; return m && m.e.filter(Boolean).length >= 2; }));
  await p.locator('.vj-fin [data-a="quitter"]').click(); await ferme();
  let f = await fuites(); check('retour à la carte, rien ne reste', propre(f, toiles), f);

  /* ---------- sans réseau ---------- */
  console.log('--- Sans réseau ---');
  net.coupe = true; net.n = 0;
  await VOITURE({ reglages: { vue: 'conducteur' } }); await choisis('cles'); await demarre(); await phase('route'); n = await couleurs(); s = await etat();
  check('la mission repart sans rien demander au réseau (' + n + ' teintes)', s.mission === 'cles' && n > 60 && net.n === 0, [s.mission, n, net.n]);
  await quitte(); net.coupe = false;

  /* ---------- le fantôme ---------- */
  console.log('--- Le fantôme ---');
  await VOITURE({}); await choisis('cones'); await demarre(); await phase('route'); await seul('bon'); await avance(170); s = await etat();
  check('le slalom est fini', s.phase === 'fin' && s.issue === 'gagne', { phase: s.phase, issue: s.issue });
  check('le passage est gardé', await p.evaluate(() => { const g = JSON.parse(localStorage.getItem('gg-voiture-fantomes') || '{}').cones; return !!g && g.t > 20 && g.s.length > 500; }));
  await p.waitForSelector('.vj-fin'); await p.locator('.vj-fin [data-a="recommencer"]').click(); await attends(400); await phase('route'); await avance(18);
  check('au second essai, il roule avec vous', await p.evaluate(() => /Fantôme/.test(document.querySelector('.vj-jauges').textContent))); await attends(700); await image('fantome');
  await quitte();

  /* ---------- la balade ---------- */
  console.log('--- La balade ---');
  await VOITURE({}); await p.locator('[data-a="onglet"][data-v="libre"]').click(); await p.waitForSelector('[data-a="demarrer"]'); await demarre(); await phase('route');
  s = await etat(); check('la route est à vous : aucune consigne, on compte les rues', s.libre && s.surRoute && /rues/.test(await p.locator('.vj-ou').textContent()), s); await image('balade');
  await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause'); await p.locator('.vj-pause [data-a="quitter"]').click(); await ferme();
  f = await fuites(); check('retour à la carte, rien ne reste', propre(f, toiles), f);

  /* ---------- l’avion, la voiture, l’avion ---------- */
  console.log('--- De l’un à l’autre ---');
  const memoire = async () => { await cdp.send('HeapProfiler.collectGarbage'); await attends(300); return p.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : 0); };
  /* par le vrai chemin : le menu ☰ de la page du jeu, « Quitter la partie » */
  const accueil = async () => { await p.click('#btn-mini-menu'); await p.click('#btn-menu-quit'); await attends(300); if (await p.locator('#overlay-confirm:not(.hidden)').count()) await p.locator('#overlay-confirm button').first().click(); await p.waitForSelector('.game-tile[data-g="voiture"]:visible'); };
  await accueil(); const mem = [];
  await p.evaluate(() => localStorage.setItem('gg-avion', JSON.stringify({ m: {}, reglages: { qualite: 'eco', commande: 'doigt' }, libre: {}, vus: {} })));
  for (let tour = 0; tour < 2; tour++) {
    await p.click('.game-tile[data-g="voiture"]:visible'); await choisis('cles'); await demarre(); await phase('route'); await avance(3); s = await etat();
    check('voiture, tour ' + (tour + 1), s.mission === 'cles' && s.surRoute, s.mission); await quitte(); await accueil();
    await p.click('.game-tile[data-g="avion"]:visible'); await p.waitForSelector('.az-mission[data-v="envol"]'); await p.click('.az-mission[data-v="envol"]'); await p.waitForSelector('[data-a="decoller"]'); await p.click('[data-a="decoller"]');
    await p.waitForFunction(() => document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein'));
    if (await p.locator('[data-a="telecharger"]').count()) { await p.click('[data-a="telecharger"]'); await p.waitForSelector('[data-a="decoller"]', { timeout: 240000 }); await p.click('[data-a="decoller"]'); }
    await p.waitForFunction(() => GG.sim.test && GG.sim.test.etat && GG.sim.test.etat() && GG.sim.test.etat().avion, null, { timeout: 180000 }); await avance(3); s = await etat();
    check('avion, tour ' + (tour + 1), s.mission === 'envol', s.mission); await quitte(); await accueil(); f = await fuites(); check('rien ne reste', propre(f, toiles), f); mem.push(await memoire());
  }
  check('la mémoire ne monte pas d’un tour à l’autre (' + mem.join(' puis ') + ' Mo)', mem[1] - mem[0] < 25, mem);

  await browser.close();
  console.log('(' + Math.round((Date.now() - debut) / 1000) + ' s)');
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nCorniche (navigateur) OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
