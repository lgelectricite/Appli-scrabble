/*
 * De Nice à Marseille sans se poser : l’Europe de « Ciel d’Azur » dans un vrai navigateur (docs/EUROPE.md, § 5.9). Un vol libre sur le décor de la Côte d’Azur (le menu
 * n’en propose plus depuis la version 86 : la mission lui est remise telle quelle) arrive au bord de la région ; l’appli propose de le continuer sur la grande carte : même avion, même endroit, même carburant. On ouvre alors la carte, on
 * touche Marseille, « Y aller », et le pilote automatique s’y pose à l’ILS. Le même bord sur un réseau très lent, puis « Passer la croisière » vers Montpellier,
 * et en petit avion, de Courchevel à Lyon ; sans réseau : une alarme, une carte de fin, un demi-tour.
 * En chemin, ce qu’un iPhone réserverait à chaque image (tests/outils/memoire-safari.js).
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_avion_europe.js
 *
 * Il faut l’Europe entière (data/europe). Aucun appel ne sort de la machine. GG_CAPTURES=dossier garde les images.
 */
const path = require('path');
const { chromium } = require('playwright');
const URL = process.env.GG_URL || 'http://localhost:8642/index.html', CAPTURES = process.env.GG_CAPTURES || '';
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms)), enMo = n => n.reecrit + ' Mo d’indices réécrits, ' + n.copies + ' Mo de copies', leger = n => n.images >= 6 && n.reecrit < 20 && n.copies < 8;

/* un téléphone neuf, l’avion choisi, sur la piste de Nice ; ou au départ d’un plan de vol (o.plan) */
async function ouvre(browser, o) {
  const ctx = await browser.newContext({ viewport: { width: 667, height: 331 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage(), J = { ctx, p };
  p.setDefaultTimeout(120000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS : ' + e.message); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console : ' + m.text().slice(0, 300)); } });
  await p.addInitScript(require(path.join(__dirname, '..', 'outils', 'memoire-safari.js')));
  await p.route(/open-meteo\.com/, r => r.abort());
  if (o.sansEurope) await p.route(/\/data\/europe\//, r => r.abort());
  await p.goto(URL); await p.waitForSelector('.game-tile[data-g="avion"]');
  await p.evaluate(q => localStorage.setItem('gg-avion', JSON.stringify({ m: {}, vols: 3, reglages: { qualite: 'eco', commande: 'doigt', assistance: q.aide }, libre: { avion: q.avion, heure: 11, ciel: 'beau', vent: 'calme', plan: q.plan || null }, vus: {} })), o);
  await p.click('.game-tile[data-g="avion"]'); await p.waitForSelector('[data-a="onglet"][data-v="libre"]');
  if (o.plan) { await p.click('[data-a="onglet"][data-v="libre"]'); await p.waitForSelector('[data-a="eu-prend"], [data-a="decoller"]'); if (await p.locator('[data-a="eu-prend"]').count()) await p.click('[data-a="eu-prend"]'); await p.waitForSelector('[data-a="decoller"]:not([disabled])'); }
  J.toiles = await p.evaluate(() => document.querySelectorAll('canvas:not(.azur canvas)').length);          /* les vignettes du menu ne sont pas au jeu */
  if (o.plan) await p.click('[data-a="decoller"]');
  else await p.evaluate(avion => GG.byId.avion._decolle({ libre: true, id: 'libre', nom: 'Vol libre', lieu: 'Nice, piste 04 droite', avion, depart: { piste: 'nice-04r', sens: '04R' }, heure: 11, meteo: { nom: 'Grand beau', nuages: 0.2, base: 1800, visibilite: 40000, vent: { de: 120, force: 1, rafales: 0 }, pluie: 0, houle: 0.15 }, incassable: false }), o.avion);
  await p.waitForFunction(() => document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein'));
  if (await p.locator('[data-a="telecharger"]').count()) { await p.click('[data-a="telecharger"]'); await p.waitForSelector('[data-a="decoller"]'); await p.click('[data-a="decoller"]'); }
  await p.waitForFunction(() => window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat());
  J.tape = async sel => { const b = await p.locator(sel).first().boundingBox(); if (!b) throw new Error('rien à toucher : ' + sel); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
  J.image = async nom => { if (CAPTURES) await p.screenshot({ path: path.join(CAPTURES, nom + '.png') }); };
  J.avance = (s, dessin) => p.evaluate(([n, d]) => GG.sim.test.avancer(n, !d), [s, !!dessin]);
  J.lis = () => p.evaluate(() => {
    const j = GG.sim.test.jeu(); if (!j) return null; const P = j.P, a = P.a, o = j.m.origine || { x: 0, z: 0 }, L = P.limites, h = document.querySelector('.av-hud');
    return { europe: !!P.europe, phase: P.phase, cause: P.cause, suite: !!P.suite, pause: j.e.enPause, cartes: document.querySelectorAll('.sim-panneau').length, X: a.x + o.x, Z: a.z + o.z, y: a.y, vi: a.vi, cap: a.cap, kg: a.carburant, t: P.temps, auSol: a.auSol, alarme: P.alarme, zone: P.zone,
      demiTour: !!P.demiTour, dedans: Math.min(a.x - L.x0, L.x1 - a.x, a.z - L.z0, L.z1 - a.z), engage: !!(P.pilote && P.pilote.etat.engage), destination: P.voulue ? P.voulue() : null, toiles: document.querySelectorAll('canvas').length, bord: !!h && getComputedStyle(h).display !== 'none', rideau: !!document.querySelector('.av-ellipse.on') };
  });
  /* une main tranquille : les ailes à plat, 2 400 mètres */
  J.droit = () => p.evaluate(() => { const b = (x, a, c) => Math.max(a, Math.min(c, x)); GG.sim.test.commander((dt, P) => { const a = P.a; return { tangage: b((2400 - a.y) / 250 - a.vz / 12, -0.4, 0.4), roulis: b(-a.roulis / 25, -0.6, 0.6), lacet: 0, gaz: 0.7, freins: 0, actions: [] }; }); });
  /* en l’air, à d mètres du bord ouest (négatif : déjà dehors), cap sur Marseille */
  J.pres = d => p.evaluate(d => {
    const P = GG.sim.test.jeu().P, a = P.a; GG.sim.vol.replacer(a, { x: P.limites.x0 + d, y: 2400, z: 6000, cap: 262, vitesse: P.fiche.vitesses.vref * 2, pente: 0, gaz: 0.7, volets: 0, train: false, carburant: a.carburant, assistance: P.assiste ? 'assiste' : 'realiste' });
    P.enVol = 1; P.c.train = false; P.c.volets = 0;
  }, d);
  J.memoire = () => p.evaluate(() => { const j = GG.sim.test.jeu(), S = window.__safari; S.clore(); S.vider(); for (let i = 0; i < 8; i++) { GG.sim.test.avancer(0.4, true); j.dessiner(1 / 30); S.clore(); } return S.lis(); });
  J.alarme = () => p.evaluate(() => { const e = document.querySelector('.av-alarme'), z = e.getBoundingClientRect(); return [e.classList.contains('on') ? e.textContent : '', z.left >= 0 && z.right <= innerWidth]; });
  /* bride le réseau (octets par seconde ; -1 : libre), et attend les premiers octets d’un fichier */
  J.reseau = async debit => { J.fil = J.fil || await ctx.newCDPSession(p); await J.fil.send('Network.enable'); await J.fil.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: debit, uploadThroughput: debit }); };
  J.arrive = motif => new Promise(ok => { const l = {}; J.fil.on('Network.requestWillBeSent', e => { if (motif.test(e.request.url)) l[e.requestId] = 1; }); J.fil.on('Network.dataReceived', e => { if (l[e.requestId]) ok(); }); });
  J.mots = sel => p.evaluate(sel => [...document.querySelectorAll(sel)].map(e => { const z = e.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(); return [e.textContent, Math.round(Math.min(z.right - t.right, t.left - z.left)), z.top >= 0 && z.bottom <= innerHeight]; }), sel);
  /* l’étiquette du point visé et le bandeau de conseil, tous deux visibles, l’un sur l’autre ? */
  J.chevauche = () => p.evaluate(() => { const r = s => { const e = document.querySelector(s), c = e && getComputedStyle(e), z = e && e.getBoundingClientRect(); return !e || c.visibility === 'hidden' || e.style.opacity === '0' || +c.opacity < 0.1 || !z.width ? null : z; }, a = r('.av-cible span'), b = r('.av-conseil.on'); return !!a && !!b && a.right > b.left && b.right > a.left && a.bottom > b.top + 1 && b.bottom > a.top + 1; });
  /* à la main, un peu à côté de sa route : la distance écrite sous le cadre est-elle barrée par la croix du directeur ou par le rond du vecteur vitesse ? [images où elle se lit, images où elle est barrée] */
  J.barree = n => p.evaluate(async n => {
    const T = GG.sim.test, j = T.jeu(), r = [0, 0], b = x => Math.max(-0.5, Math.min(0.5, x)), touche = (a, b) => !!a && !!b && a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2;
    const q = s => { const e = document.querySelector(s); return !e || getComputedStyle(e).visibility === 'hidden' || e.style.opacity === '0' ? null : e.getBoundingClientRect(); };
    T.commander((dt, P) => { const a = P.a, g = P.cible, e = ((Math.atan2(g.x - a.x, a.z - g.z) * 180 / Math.PI + 9 * Math.sin(P.temps / 3) - a.cap + 540) % 360) - 180; return { tangage: b((4 * Math.sin(P.temps / 2) - a.vz) * 0.03), roulis: b((Math.max(-25, Math.min(25, e * 2)) - a.roulis) / 25), lacet: 0, gaz: 0.7, freins: 0, actions: [] }; });
    for (let i = 0; i < n; i++) { T.avancer(0.3, true); j.dessiner(0.3); const t = q('.av-cible span'); if (t) { r[0]++; if (touche(t, q('.av-fd i')) || touche(t, q('.av-fd s')) || touche(t, q('.av-vecteur'))) r[1]++; } if (i % 5 === 4) await new Promise(f => setTimeout(f, 20)); }
    T.commander(null); return r;
  }, n);
  return J;
}

(async () => {
  const debut = Date.now(), browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let J, p, s, q, n, m;

  console.log('--- Nice, cap sur Marseille ---');
  J = await ouvre(browser, { avion: 'comete', aide: 'realiste' }); p = J.p; await J.droit(); await J.pres(8000);
  await p.waitForFunction(() => GG.sim.test.jeu().P.suite === true); s = await J.lis();
  check('à huit kilomètres du bord, l’Europe se prépare déjà, sans rien dire', !s.europe && !s.pause && !s.cartes && s.phase === 'vol' && s.dedans > 6000, s);
  await p.evaluate(() => { const T = GG.sim.test, P = T.jeu().P; for (let i = 0; i < 600 && P.a.x - P.limites.x0 > 250; i++) T.avancer(0.25, true); });
  await p.waitForSelector('.av-choc'); await attends(1200); s = await J.lis(); m = await J.mots('.av-choc button'); await J.image('bord');
  check('au bord, une question, une seule, et le vol attend : ni alarme ni échec', s.phase === 'vol' && s.pause && s.cartes === 1 && !s.zone && s.dedans < 0 && s.dedans > -900, s);
  check('« Continuer le vol », « Faire demi-tour », « Quitter » : chaque mot tient dans son bouton', m.map(b => b[0]).join() === 'Continuer le vol,Faire demi-tour,Quitter' && m.every(b => b[1] >= 4 && b[2]), m);
  await attends(1500); q = await J.lis(); check('tant qu’on n’a pas choisi, rien ne bouge', q.t === s.t && q.X === s.X && q.cartes === 1, [s.t, q.t]);

  await J.tape('.av-choc [data-a="revenir"]'); await p.waitForSelector('.av-choc', { state: 'detached' }); await p.waitForFunction(() => !document.querySelector('.av-ellipse.on')); s = await J.lis();
  check('« Faire demi-tour » : trois kilomètres à l’intérieur, le vol continue ici', !s.europe && s.phase === 'vol' && !s.pause && !s.cartes && s.bord && s.dedans > 2500 && Math.abs(s.y - q.y) < 150 && Math.abs(s.kg - q.kg) < 20, s);

  await J.pres(200); await p.waitForSelector('.av-choc'); await attends(600);
  await p.evaluate(() => { window.__allume = 0; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: () => { window.__allume++; return Promise.resolve({ addEventListener: () => 0, release: () => { window.__allume--; return Promise.resolve(); } }); } } }); history.back(); });
  await p.waitForSelector('.av-choc', { state: 'detached' }); await p.waitForFunction(() => !document.querySelector('.av-ellipse.on')); await attends(300); s = await J.lis(); n = await p.evaluate(() => window.__allume);
  check('le bouton « retour » du téléphone pendant la question : demi-tour aussi, et l’écran reste allumé', !s.europe && s.phase === 'vol' && !s.pause && !s.cartes && s.dedans > 2500 && n === 1, [s, n]);

  await J.pres(200); await p.waitForSelector('.av-choc'); s = await J.lis(); check('au bord suivant, la question se repose', s.pause && s.cartes === 1, s);
  await attends(600);          /* une carte qui s’ouvre toute seule n’écoute pas le doigt pendant 350 ms (panneau(), avion-jeu.js) : une machine rapide tapait trop tôt */
  await J.tape('.av-choc [data-a="continuer"]'); await p.waitForFunction(() => { const j = GG.sim.test.jeu(); return j && j.P.europe; }); q = await J.lis();
  check('« Continuer le vol » : la grande carte, au même endroit, à la même hauteur, avec le même carburant et le même temps', q.europe && q.phase === 'vol' && !q.cartes && Math.hypot(q.X - s.X, q.Z - s.Z) < 700 && Math.abs(q.y - s.y) < 60 && Math.abs(q.vi - s.vi) < 8 && Math.abs(q.kg - s.kg) < 8 && q.t - s.t < 6 && q.t >= s.t, [s, q]);
  check('… un seul écran, une seule partie', q.toiles === s.toiles && await p.locator('#sim-plein').count() === 1, [s.toiles, q.toiles]);
  await J.droit(); await attends(2500); await J.image('europe');
  m = await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('gg-avion-vol') || 'null'); return v && { v: v.v, europe: v.cible.europe, avion: v.cible.avion, nom: v.cible.nom, lieu: v.cible.lieu, passages: v.passages.length }; });
  check('… et le vol est déjà gardé, sans destination : l’appli peut se fermer, il se reprendra au menu', !!m && m.v === 1 && m.europe && m.avion === 'comete' && m.nom === 'Vol libre' && m.lieu === 'Cap sur l’Europe' && m.passages === 2, m); n = await J.memoire(); check('sur un iPhone, chaque image réserve peu (' + enMo(n) + ')', leger(n), n);

  console.log('--- La carte en vol : Marseille, « Y aller » ---');
  await J.tape('.sim-cmd [data-id="carte"]'); await p.waitForSelector('.av-carte'); await attends(600); await J.tape('.av-carte [data-a="moins"]'); await attends(900);
  const vise = id => p.evaluate(id => { const c = GG.sim.test.jeu().carte(), a = GG.sim.europe.charge.prete().aeroport(id), v = c.C.vue(), t = document.querySelector('.av-ca-toile'); return { x: t.clientWidth / 2 + (a.x - v.x) / v.mpp, y: t.clientHeight / 2 + (a.z - v.z) / v.mpp }; }, id);
  /* un appui de plus de 0,7 s ne choisit rien (carte.js) : sur une machine chargée, une image longue entre le doigt posé et le doigt levé suffit ; on touche de nouveau */
  const touche = async id => { for (let i = 0; i < 20; i++) { const m = await vise(id); await p.touchscreen.tap(m.x, m.y); if (await p.waitForSelector('.av-carte.fiche', { timeout: 4000 }).then(() => true, () => false)) return i + 1; } await p.waitForSelector('.av-carte.fiche'); };
  /* Samedan, dans ses montagnes : le pilote automatique y renoncerait. La carte le dit, puis où il se pose, une ligne à la fois */
  await p.evaluate(() => { const a = GG.sim.europe.charge.prete().aeroport('LSZS'); GG.sim.test.jeu().carte().C.vue({ x: a.x, z: a.z, mpp: 60 }); }); await attends(500); console.log('  (touché en ' + await touche('LSZS') + ' fois)'); await attends(500); await J.tape('.av-carte [data-a="aller"]');
  const mot = () => p.evaluate(() => { const e = document.querySelector('.av-ca-bas small'); return [e.textContent, e.scrollWidth <= e.clientWidth + 1]; }); s = [];
  for (let i = 0; i < 400 && !(s.length && /^Pilote/.test(s[s.length - 1][0])); i++) { m = await mot(); if (/^(Carburant|Arrivée|Pilote)/.test(m[0]) && !s.some(q => q[0] === m[0])) s.push(m); await attends(100); }
  check('Samedan, « Y aller » : à la main, et l’aéroport où le pilote automatique se pose, l’un après l’autre', s.length >= 2 && /^Arrivée entre les montagnes\u00a0: posez-vous à la main$/.test(s[s.length - 2][0]) && /^Pilote automatique\u00a0: choisissez \S/.test(s[s.length - 1][0]) && s.every(q => q[1]), s); await J.image('samedan');
  await J.tape('.av-carte [data-a="suivre"]'); await attends(600);
  await touche('LFML'); await attends(500); await J.image('marseille');
  s = await p.evaluate(() => ({ nom: document.querySelector('.av-ca-t h2').textContent, bouts: document.querySelectorAll('.av-ca-l li').length, ils: /ILS \d/.test(document.querySelector('.av-ca-l').textContent), y: (document.querySelector('.av-carte [data-a="aller"]') || {}).textContent }));
  check('Marseille se touche sur la carte : ses pistes, leur ILS, « Y aller »', /^Marseille/.test(s.nom) && s.bouts >= 2 && s.ils && /^Y aller, piste/.test(s.y || ''), s);
  await J.tape('.av-carte [data-a="aller"]'); await p.waitForSelector('.av-carte [data-a="laisser"]'); s = await J.lis(); check('le plan de vol y mène', /^LFML/.test(s.destination || '') || /LFML/.test(JSON.stringify(s.destination)), s.destination);
  await J.tape('.av-carte [data-a="laisser"]'); await p.waitForFunction(() => GG.sim.test.jeu().P.pilote.etat.engage); await J.tape('.av-carte [data-a="fermer"]'); await p.waitForSelector('.av-carte', { state: 'detached' });
  await p.evaluate(() => GG.sim.test.commander(null)); s = await J.lis(); check('le pilote automatique a la main, la carte est rangée', s.engage && !s.pause, s);
  await p.evaluate(() => { const P = GG.sim.test.jeu().P; P.pilote.engager(false, P.a); }); m = await J.barree(40); check('à la main vers Marseille, la distance du but se lit : ni la croix du directeur ni le rond du vecteur vitesse ne la barrent', m[0] > 15 && m[1] < 3, m); await p.evaluate(() => GG.sim.test.jeu().P.laisser());
  m = [0, 0]; for (let i = 0; i < 80; i++) { await J.avance(30); await J.avance(0.1, true); s = await J.lis(); m[0]++; m[1] += await J.chevauche(); if (s.phase !== 'vol' || s.auSol && s.vi < 25) break; if (i === 12) { await J.avance(0.1, true); await attends(2500); await J.image('en-route'); n = await J.memoire(); check('en route aussi (' + enMo(n) + ')', leger(n), n); } }
  check('de la croisière à l’arrêt, l’étiquette du point visé ne passe jamais sur le bandeau du pilote automatique', m[0] > 5 && !m[1], m);
  m = await p.evaluate(() => { const a = GG.sim.europe.charge.prete().aeroport('LFML'); return { x: a.x, z: a.z }; }); await J.avance(20, true); await attends(2500); await J.image('pose'); s = await J.lis();
  check('Marseille : posé, entier, sur sa piste', s.phase === 'vol' && s.auSol && !s.cause && Math.hypot(s.X - m.x, s.Z - m.z) < 3500, s);
  n = await J.memoire(); check('à l’aéroport de Marseille aussi (' + enMo(n) + ')', leger(n), n);
  await J.tape('.sim-cmd [data-id="pause"]'); await p.locator('.av-pause [data-a="quitter"]').click(); await p.waitForFunction(() => !document.getElementById('sim-plein') && !GG.sim.test.etat()); await p.waitForSelector('[data-a="onglet"]'); await attends(400);
  s = await p.evaluate(() => ({ toiles: document.querySelectorAll('canvas:not(.azur canvas)').length, sim: document.querySelectorAll('#sim-plein, .sim-voile, .sim-panneau, .av-hud, .av-carte').length, vols: (JSON.parse(localStorage.getItem('gg-avion')).carnet || {}).vols }));
  check('on quitte : tout est rangé, et le carnet compte un vol de plus, pas deux', !s.sim && s.toiles === J.toiles && s.vols === 4, [J.toiles, s]);          /* trois vols avant celui-ci */
  await J.ctx.close();

  console.log('--- Le même bord, réseau très lent ---');
  const dehors = () => p.evaluate(() => { const T = GG.sim.test, P = T.jeu().P; for (let i = 0; i < 80 && P.a.x > P.limites.x0 - 400; i++) T.avancer(0.5, true); });
  J = await ouvre(browser, { avion: 'comete', aide: 'realiste' }); p = J.p; await J.reseau(25000); m = J.arrive(/europe\/base\.bin/); await J.droit(); await J.pres(1500); await m; await attends(300); await dehors(); await J.avance(0.5, true); s = await J.lis(); m = await J.alarme(); await J.image('se-charge');
  check('dehors, l’Europe encore en chemin : l’alarme dit qu’elle se charge, le vol continue', s.phase === 'vol' && !s.suite && !s.cartes && s.zone === 'dehors' && /quittez la régionL’Europe se charge$/i.test(m[0]) && m[1], [s, m]);
  await J.reseau(-1); await p.waitForSelector('.av-choc'); await attends(1200); s = await J.lis(); m = await J.mots('.av-choc button');
  check('… dès qu’elle est là, la question, sans attendre un autre bord', s.phase === 'vol' && s.suite && s.pause && s.cartes === 1 && !s.zone && s.dedans < 0 && m[0][0] === 'Continuer le vol', [s, m]);

  console.log('--- « Passer la croisière » ---');
  await J.tape('.av-choc [data-a="continuer"]'); await p.waitForFunction(() => { const j = GG.sim.test.jeu(); return j && j.P.europe; }); await J.droit(); await attends(1500);
  await J.tape('.sim-cmd [data-id="carte"]'); await p.waitForSelector('.av-carte'); await attends(600);
  await p.evaluate(() => { const a = GG.sim.europe.charge.prete().aeroport('LFMT'); GG.sim.test.jeu().carte().C.vue({ x: a.x, z: a.z, mpp: 60 }); }); await attends(500); await touche('LFMT'); await attends(500);
  await J.tape('.av-carte [data-a="aller"]'); await p.waitForSelector('.av-carte [data-a="laisser"]'); await J.tape('.av-carte [data-a="laisser"]'); await p.waitForFunction(() => GG.sim.test.jeu().P.pilote.etat.engage); await p.evaluate(() => GG.sim.test.commander(null));
  await p.waitForSelector('.av-carte [data-a="passer"]'); const reste = () => p.evaluate(() => GG.sim.test.jeu().P.suivi.reste / 1000);
  s = await J.lis(); n = await reste(); await J.tape('.av-carte [data-a="passer"]'); await p.waitForFunction(() => GG.sim.test.jeu().voyage.passe); m = await p.evaluate(() => document.querySelector('.av-ellipse').textContent);
  await p.waitForFunction(() => !GG.sim.test.jeu().voyage.passe); q = await J.lis(); const apres = await reste(), annonce = await p.evaluate(() => document.querySelector('.av-ellipse').textContent), saute = q.t - s.t;
  check('le rideau dit où l’on va et ce qui reste ; il se lève au début de la descente, le pilote automatique aux commandes', /^En route vers Montpellier · \d+\s?km$/.test(m) && annonce === 'Début de la descente' && q.phase === 'vol' && q.engage && !q.pause && !q.cartes && !q.alarme && q.destination === s.destination, [m, annonce, q]);
  check('… le chemin est fait pour de bon : des minutes au chronomètre, des kilomètres derrière soi, du carburant en moins', saute > 240 && n - apres > 50 && s.X - q.X > 50000 && s.kg - q.kg > 200, [Math.round(saute) + ' s', Math.round(n) + ' puis ' + Math.round(apres) + ' km', Math.round(s.kg - q.kg) + ' kg']);
  await J.ctx.close();

  console.log('--- « Passer la croisière » en petit avion ---');
  /* passé les montagnes, un petit avion baisse de palier en palier, et son plan ne dit pas où commence la descente : la croisière va pourtant jusqu’à l’arrivée */
  J = await ouvre(browser, { avion: 'cigale', aide: 'assiste', plan: { de: 'LFLJ', vers: 'LFLY' } }); p = J.p;
  await p.evaluate(() => { let mis = false; GG.sim.test.commander((dt, P) => { const a = P.a, haut = !mis && a.hauteur > 250; if (haut) mis = true; return { tangage: mis ? 0 : a.vi > 1.02 * P.fiche.vitesses.vr ? a.auSol ? 0.4 : 0.12 : 0, roulis: 0, lacet: 0, gaz: mis ? P.c.gaz : 1, freins: 0, actions: haut ? ['pilote'] : [] }; }); });
  for (let i = 0; i < 40 && !(await J.lis()).engage; i++) await J.avance(5);
  await p.evaluate(() => GG.sim.test.commander(null)); await J.avance(20, true); s = await J.lis(); m = await p.evaluate(() => GG.sim.test.jeu().P.vol.points.map(q => q.genre));
  check('décollé de Courchevel, le pilote automatique aux commandes, sur un plan sans début de descente', s.europe && s.engage && s.phase === 'vol' && !s.auSol && m.length > 5 && m.indexOf('descente') < 0, [s, m]);
  await J.tape('.sim-cmd [data-id="carte"]'); await p.waitForSelector('.av-carte'); await attends(600); m = await p.waitForSelector('.av-carte [data-a="passer"]', { timeout: 15000 }).then(() => true, () => false); await J.image('petit-carte'); check('la carte propose « Passer la croisière »', m);
  if (m) {
    s = await J.lis(); n = await reste(); await J.tape('.av-carte [data-a="passer"]'); await p.waitForFunction(() => GG.sim.test.jeu().voyage.passe); m = await p.evaluate(() => document.querySelector('.av-ellipse').textContent);
    await p.waitForFunction(() => !GG.sim.test.jeu().voyage.passe); q = await J.lis(); const apres = await reste(), annonce = await p.evaluate(() => document.querySelector('.av-ellipse').textContent);
    check('le rideau dit où l’on va, et se lève au début de la descente, toujours en vol, le pilote automatique aux commandes', /^En route vers .*Lyon.* · \d+(,\d)?\s?km$/.test(m) && annonce === 'Début de la descente' && q.phase === 'vol' && q.engage && !q.auSol && !q.pause && !q.cartes && !q.alarme && q.destination === s.destination, [m, annonce, q]);
    check('… bien plus près du but, à trente minutes au plus de la piste', n - apres > 50 && apres > 50 && apres < 100 && q.t - s.t > 600 && s.kg > q.kg, [Math.round(n) + ' puis ' + Math.round(apres) + ' km', Math.round(q.t - s.t) + ' s', q.y]);
    await p.waitForFunction(() => !document.querySelector('.av-ellipse.on')); await J.avance(30, true); await attends(1500); await J.image('petit-apres'); q = await J.lis(); check('… et le vol continue tout seul', q.phase === 'vol' && q.engage && !q.alarme && await reste() < apres, q);
  }
  await J.ctx.close();

  console.log('--- Le même bord, sans réseau ---');
  J = await ouvre(browser, { avion: 'comete', aide: 'realiste', sansEurope: true }); p = J.p; await J.droit(); await J.pres(1500); await attends(2500);
  await dehors(); await J.avance(0.5, true); s = await J.lis(); m = await J.alarme();
  check('sans l’Europe à portée : l’alarme d’hier, et le vol n’est pas arrêté', s.phase === 'vol' && !s.suite && !s.pause && !s.cartes && s.zone === 'dehors' && /Faites demi-tour$/.test(m[0]), [s, m]);
  await J.pres(-11800); await p.evaluate(() => { GG.sim.test.commander(() => ({ tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [] })); }); await J.avance(4); await p.evaluate(() => GG.sim.test.commander(null)); await p.waitForSelector('.av-choc'); await attends(1500); s = await J.lis(); m = await J.mots('.av-choc button'); await J.image('sans-reseau');
  check('douze kilomètres plus loin : une carte, une seule, qui propose de faire demi-tour', s.phase === 'fini' && s.cartes === 1 && m[0][0] === 'Faire demi-tour', [s, m]);
  await J.tape('.av-choc [data-a="revenir"]'); await p.waitForSelector('.av-choc', { state: 'detached' }); s = await J.lis(); check('… et le vol reprend chez nous', !s.europe && s.phase === 'vol' && s.dedans > 2500, s);
  /* le mot attend que la carte soit rangée */
  await p.waitForFunction(() => document.querySelector('.av-toast').textContent, null, { timeout: 20000 }).catch(() => 0);
  m = await p.evaluate(() => { const t = document.querySelector('.av-toast'), z = t.getBoundingClientRect(); return [t.textContent, +GG.sim.test.etat().gaz.toFixed(2), z.left >= 0 && z.right <= innerWidth]; }); await J.avance(60); q = await J.lis();
  check('sorti manette au ralenti : elle revient avec de quoi tenir la hauteur, c’est dit, et l’avion la tient', m[0] === 'Gaz remis pour tenir la hauteur' && m[1] > 0.2 && m[2] && q.phase === 'vol' && s.y - q.y < 80, [m, s.y, q.y]);
  await J.ctx.close(); await browser.close();
  console.log('(' + Math.round((Date.now() - debut) / 1000) + ' s)');
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nDe Nice à Marseille (navigateur) OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
