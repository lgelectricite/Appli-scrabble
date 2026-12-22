/*
 * « Ciel d’Azur » dans un vrai navigateur : de la tuile de l’accueil au bilan,
 * en passant par le doigt sur les commandes, la pause, le bouton retour
 * d’Android, l’accident et la reprise, puis un vol libre avec chaque avion.
 * Ensuite les pièces du bord : une panne moteur traitée de bout en bout au
 * tableau de commandes, une approche automatique et la reprise en main en
 * penchant le téléphone, le film au ralenti, la note d’atterrissage, le Zénith.
 * (Le réglage fin de l’inclinaison a son propre essai : test_avion_inclinaison.js.)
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

  /* ---------- les pièces du bord : lancées sans passer par le menu ---------- */
  const lance = (mission, reglages, plus) => p.evaluate(async ([mission, reglages, plus]) => {
    window.FIN = window.NOTE = null;
    const donnees = await GG.sim.charge.jeu('avion', {}), m = typeof mission === 'number' ? GG.sim.urgences.MISSIONS.find(q => q.n === mission) : mission;
    await GG.sim.avionJeu.lancer(Object.assign({ mission: m, donnees, accord: 'ok', reglages: Object.assign({ qualite: 'eco', assistance: 'assiste', unites: 'metrique', inclinaison: false, sensibilite: 1, essaiFait: true, vibrations: false }, reglages),
      noter: r => { window.NOTE = r; return { etoiles: 3, gagnees: 3 }; }, regler: () => {}, surFin: r => { window.FIN = r; } }, plus));
  }, [mission, reglages || {}, plus || {}]);
  const quitte = async () => { await p.evaluate(() => GG.sim.test.jeu().finir(null)); await ferme(); };
  const touche = (sel, n) => p.locator(sel).nth(n || 0).click();
  const libre = (avion, plus) => Object.assign({ libre: true, id: 'libre', nom: 'Vol libre', lieu: 'Nice', avion, heure: 11, meteo: { nuages: 0.2, vent: { de: 60, force: 3, rafales: 0 } } }, plus);

  console.log('--- Une panne de bout en bout, au tableau ---');
  await lance(22);
  await auto();
  s = await p.evaluate(() => { const T = GG.sim.test; let s = T.etat(); for (let i = 0; i < 400 && s.type !== 'procedure'; i++) s = T.avancer(0.25, true); T.commander(() => ({ tangage: 0.1, roulis: 0, lacet: 0, gaz: 0.9, freins: 0, actions: [] })); for (let i = 0; i < 40 && s.systemes.alarme !== 'alarme'; i++) s = T.avancer(0.25, true); return s; });
  check('le moteur 2 prend feu : alarme, étape de procédure', s.type === 'procedure' && s.systemes.moteurs[1].feu && s.systemes.alarme === 'alarme', { type: s.type, sys: s.systemes });
  await p.waitForFunction(() => /Montrer/.test(document.querySelector('.av-conseil-b').textContent) && document.querySelector('.av-conseil').classList.contains('on'));
  check('le bandeau dit quoi faire', /^À faire/.test(await p.locator('.av-conseil span').textContent()), await p.locator('.av-conseil span').textContent());
  await touche('.av-conseil-b');
  await p.waitForFunction(() => document.querySelector('.sk').classList.contains('ouverte'));
  check('« Montrer » ouvre le tableau sur la bonne commande', (await etat()).console.ouvert !== null, (await etat()).console);
  const gestes = [];
  for (let i = 0; i < 8; i++) {
    const q = await p.evaluate(() => { const T = GG.sim.test, s = T.etat(); return s.type === 'procedure' && s.systemes.suivante ? s.systemes.suivante.cle : null; });
    if (!q) break;
    gestes.push(q);
    await p.evaluate(cle => GG.sim.test.console().montrer(cle), q); await attends(500);
    const z = await p.locator('.sk-halo').boundingBox();       /* la commande cerclée de bleu : on la touche du doigt */
    await doigts('touchStart', [{ x: z.x + z.width / 2, y: z.y + z.height / 2 }]); await attends(90);
    for (let k = 1; k <= 4; k++) { await doigts('touchMove', [{ x: z.x + z.width / 2, y: z.y + z.height / 2 + k * 9 }]); await attends(30); }
    await doigts('touchEnd', []); await attends(200);
    await avance(0.5);
    if ((await p.evaluate(() => { const s = GG.sim.test.etat(); return s.type === 'procedure' && s.systemes.suivante ? s.systemes.suivante.cle : null; })) === q) { await doigts('touchStart', [{ x: z.x + z.width / 2, y: z.y + z.height / 2 }]); await attends(90); await doigts('touchEnd', []); await attends(200); await avance(0.5); }
  }
  s = await etat();
  check('robinet, poignée, extincteur : trois gestes au doigt, la procédure est finie', s.etape >= 3 && !s.systemes.moteurs[1].marche && gestes.length >= 1 && gestes.length <= 6, { etape: s.etape, type: s.type, gestes, moteurs: s.systemes.moteurs });
  await p.evaluate(() => GG.sim.test.console(null));
  await auto();
  s = await p.evaluate(() => { const T = GG.sim.test; for (let i = 0; i < 120 && T.etat().phase === 'vol'; i++) T.avancer(5, true); return T.etat(); });
  check('l’avion rentre sur un moteur et se pose', s.issue === 'gagne' && !s.systemes.moteurs[1].feu, { phase: s.phase, cause: s.cause, issue: s.issue });
  await p.waitForSelector('.av-fin');
  check('le bilan donne la note de l’instructeur, ligne par ligne', await p.locator('.av-note-at li').count() >= 6 && +(await p.locator('.av-na-t b').textContent()) > 40, await p.locator('.av-na-t b').textContent());

  console.log('--- Le film ---');
  await touche('.av-fin [data-a="film"]');
  await p.waitForSelector('.av-film');
  await p.waitForFunction(() => GG.sim.test.etat().film.temps > 0);
  const f1 = (await etat()).film; await p.waitForFunction(t => GG.sim.test.etat().film.temps > t + 0.05, f1.temps);
  n = await p.evaluate(() => { const j = GG.sim.test.jeu(), g = j.e.renderer.getContext(); j.film.image(0); const l = g.drawingBufferWidth, h = g.drawingBufferHeight, t = new Uint8Array(l * h * 4), vus = new Set(); g.readPixels(0, 0, l, h, g.RGBA, g.UNSIGNED_BYTE, t); for (let i = 0; i < t.length; i += 148) vus.add((t[i] >> 3) << 10 | (t[i + 1] >> 3) << 5 | t[i + 2] >> 3); return vus.size; });
  check('« Revoir » rejoue le toucher, en images (' + n + ' teintes)', f1.actif && n > 60 && await p.locator('.av-fin').isHidden(), f1);
  const montre = () => p.evaluate(() => GG.sim.test.jeu().film.montrer(true));    /* les commandes du film s’effacent seules */
  await montre();
  const plan = p.locator('.av-film-plans button').nth(2); await plan.click();
  check('on change de caméra', await plan.getAttribute('aria-pressed') === 'true' && (await etat()).film.plan !== 'auto');
  const avantV = await p.locator('.av-film-v').textContent(); await montre(); await touche('.av-film-v');
  check('et de vitesse', await p.locator('.av-film-v').textContent() !== avantV);
  await montre(); await touche('.av-film-j');
  const arret = (await etat()).film.temps; await attends(500);
  check('pause sur image', Math.abs((await etat()).film.temps - arret) < 0.35 && !(await etat()).film.marche, { arret, apres: (await etat()).film });
  const frise = await p.locator('.av-film-c').boundingBox();
  await doigts('touchStart', [{ x: frise.x + frise.width * 0.25, y: frise.y + frise.height / 2 }]); await attends(60); await doigts('touchEnd', []);
  s = await etat();
  check('la frise mène où l’on veut', Math.abs(await p.evaluate(() => GG.sim.test.jeu().film.r.lecteur.part()) - 0.25) < 0.06, s.film);
  await touche('.av-film-x');
  await p.waitForSelector('.av-film', { state: 'detached' });
  check('« Quitter » ramène au bilan', await p.locator('.av-fin').isVisible());
  await touche('.av-fin [data-a="quitter"]');
  await ferme();
  check('la partie rend sa note au menu', await p.evaluate(() => !!window.FIN && window.FIN.issue === 'gagne' && window.FIN.atterrissage.total > 40));

  console.log('--- Approche automatique, puis on penche le téléphone ---');
  await p.evaluate(() => {
    window.MAIN = { R: 0, A: 0, T: 42 }; const E = window.DeviceOrientationEvent; E.requestPermission = () => Promise.resolve('granted');
    window.TIC = setInterval(() => {                             /* un téléphone tenu en paysage, incliné de T ; R : volant à droite, A : haut ramené vers soi */
      const m = window.MAIN, r = Math.PI / 180, T = (m.T - m.A) * r, R = m.R * r, d = -Math.sin(R) * Math.cos(T), h = Math.cos(R) * Math.cos(T), z = Math.sin(T);
      let beta = Math.asin(Math.max(-1, Math.min(1, -d))) / r, gamma = Math.atan2(-h, z) / r;
      if (Math.abs(gamma) > 90) { beta = beta >= 0 ? 180 - beta : -180 - beta; gamma += gamma > 0 ? -180 : 180; }
      window.dispatchEvent(new E('deviceorientation', { alpha: 0, beta, gamma }));
    }, 16);
  });
  const ecran = angle => cdp.send('Emulation.setDeviceMetricsOverride', { width: 667, height: 331, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle } });
  await ecran(90);
  await lance(libre('comete', { demo: 'finale' }), { inclinaison: true });
  /* le dessin logiciel prend une seconde par image, et le capteur a besoin d’images régulières : on suspend le dessin, pas la partie */
  await p.evaluate(() => { const R = GG.sim.test.jeu().e.renderer; R.vrai = R.render; R.render = () => {}; });
  s = await avance(20);
  const quand = (f, max) => p.waitForFunction(new Function('const s = GG.sim.test.etat(); return ' + f), null, { timeout: max || 30000 }).then(() => true, () => false);
  const neutre = () => p.waitForFunction(() => GG.sim.test.jeu().cmd.inclinaison.lire(null, {}).centre);
  await neutre();
  s = await etat();
  check('le pilote automatique a l’avion en main', s.pilote.engage && !!s.pilote.demo && s.gaz > 0, s.pilote);
  check('la manette de l’écran suit l’automanette', Math.abs(await p.evaluate(() => { const j = GG.sim.test.jeu(); return j.cmd.gaz() - j.P.c.gaz; })) < 0.05);
  check('l’écran dit qui pilote, et comment reprendre', /Pilote auto/.test(await p.locator('.av-puces').textContent()) && await p.waitForFunction(() => /Reprendre/.test(document.querySelector('.av-conseil-b').textContent)).then(() => true, () => false));
  await p.evaluate(() => { window.MAIN.R = 24; });
  check('pencher le téléphone à droite rend la main', await quand('!s.pilote.engage && /^Vous/.test(s.pilote.debraye)'), (await etat()).pilote);
  check('… et l’avion s’incline à droite', await quand('s.roulis > 12'), (await etat()).roulis);
  await p.evaluate(() => { window.MAIN.R = 0; });
  check('téléphone redressé, l’avion se remet à plat', await quand('Math.abs(s.roulis) < 6'), (await etat()).roulis);
  await p.evaluate(() => { window.MAIN.A = 14; });
  check('le haut du téléphone vers soi fait monter', await quand('s.vz > 2'), (await etat()).vz);
  await p.evaluate(() => { window.MAIN.A = 0; }); await attends(300);
  await p.evaluate(() => GG.sim.test.jeu().e.pause(true)); await p.waitForSelector('.av-pause');
  await touche('.av-pause [data-a="montrer"]'); await p.waitForSelector('.av-pause', { state: 'detached' });
  s = await p.evaluate(() => { const T = GG.sim.test; for (let i = 0; i < 140; i++) { const s = T.avancer(3, true); if (s.phase !== 'vol' || s.auSol && s.vi < 2) break; } return T.etat(); });
  check('« Atterrissage automatique » : il se pose et s’arrête seul', s.phase === 'vol' && s.auSol && s.vi < 3 && s.atterrissage && s.atterrissage.total > 70, { phase: s.phase, cause: s.cause, h: s.hauteur, vi: s.vi, note: s.atterrissage && s.atterrissage.total });
  await p.evaluate(() => { const R = GG.sim.test.jeu().e.renderer; R.render = R.vrai; });
  check('l’image est bien là', await couleurs() > 60);
  await quitte();
  await p.evaluate(() => clearInterval(window.TIC));
  await ecran(0);

  console.log('--- Le Zénith ---');
  await lance(libre('zenith', { depart: { x: -4000, y: 700, z: 14000, cap: 60, vitesse: 130, pente: 0, gaz: 0.55, volets: 0, train: false } }));
  await p.evaluate(() => GG.sim.test.camera('pilote'));
  s = await avance(6);
  const zp = await couleurs();
  check('quatre moteurs, en vol, au poste (' + zp + ' teintes)', s.avion === 'zenith' && s.systemes.moteurs.length === 4 && s.systemes.moteurs.every(q => q.marche) && s.camera === 'pilote' && zp > 60 && !s.auSol, { avion: s.avion, moteurs: s.systemes.moteurs, zp });
  check('aérofreins, train et volets sous le doigt', await p.locator('.sim-cmd [data-id="aerofreins"]').count() === 1 && await p.locator('.sim-cmd [data-id="train"]').count() === 1);
  await p.evaluate(() => { GG.sim.test.panne('dommage', { moteur: 3 }); GG.sim.test.camera('poursuite'); });
  s = await avance(8);
  check('une panne sur l’un des quatre : il vole encore, l’alerte est là', s.phase === 'vol' && s.systemes.alertes.length > 0, { phase: s.phase, sys: s.systemes });
  const zd = await couleurs(); check('dehors (' + zd + ' teintes)', zd > 60, zd);
  await quitte();
  f = await fuites();
  check('l’écran est rangé après chacun de ces vols', f.toiles === toilesAvant && f.sim === 0 && !f.actuel && await p.locator('.sk, .av-film, .av-ellipse').count() === 0, f);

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
