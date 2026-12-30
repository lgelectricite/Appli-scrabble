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

/* Le menu entier sur un téléphone tenu droit. Le simulateur est remplacé par un témoin qui note la mission reçue et rend
   le résultat demandé ; Open-Meteo n’est jamais appelé : la réponse est fabriquée ici. */
async function menu(browser) {
  console.log('--- Le menu, téléphone tenu droit ---');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage();
  let meteo = 0, fines = 0, lache; const tenues = new Promise(ok => { lache = ok; });
  p.setDefaultTimeout(60000);
  /* comme Safari : le téléphone ne dit rien de sa connexion */
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'connection', { get: () => undefined, configurable: true }));
  /* les photos fines s’arrêtent en chemin tant qu’on ne les lâche pas : sur une machine lente, elles arrivaient toutes entre deux regards */
  await p.route(/\/sol\/hd\//, async r => { const n = ++fines; await attends(120); if (n > 13) await tenues; return r.continue().catch(() => 0); });
  p.on('pageerror', e => { failures++; console.log('  FAIL JS (menu): ' + e.message); });
  await p.route(/open-meteo\.com/, r => { meteo++; return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { time: '2026-06-22T18:45', temperature_2m: 24.3, relative_humidity_2m: 58, precipitation: 0, weather_code: 2, cloud_cover: 40, wind_speed_10m: 6, wind_direction_10m: 110, wind_gusts_10m: 9 }, hourly: { visibility: [30000], cloud_cover_low: [30], cloud_cover_mid: [10], cloud_cover_high: [0], freezing_level_height: [3600] } }) }); });
  const lis = () => p.evaluate(() => JSON.parse(localStorage.getItem('gg-avion') || '{}'));
  const onglet = v => p.locator('.az-onglets [data-v="' + v + '"]').click();
  const texte = sel => p.locator(sel || '.azur').innerText();
  const entre = async prog => {
    await p.goto(URL); await p.waitForSelector('.game-tile[data-g="avion"]');
    await p.evaluate(q => { if (q) localStorage.setItem('gg-avion', JSON.stringify(q)); else localStorage.removeItem('gg-avion'); }, prog || null);
    await p.click('.game-tile[data-g="avion"]'); await p.waitForSelector('.az-hero');
  };
  /* tout tient en largeur, se touche du pouce et se lit : jamais plus petit que 44 points ni que 14 pixels. L’écran qui entre est un peu plus petit que nature : on attend qu’il soit posé */
  const pose = () => p.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => 0))).then(() => 0));
  const mesure = () => pose().then(() => p.evaluate(() => {
    const mal = [], W = document.documentElement.clientWidth; if (document.documentElement.scrollWidth > W) mal.push('déborde de ' + (document.documentElement.scrollWidth - W));
    document.querySelectorAll('.azur *').forEach(e => {
      const r = e.getBoundingClientRect(), s = getComputedStyle(e); if (!r.width || e.closest('svg, .az-carte')) return;
      if (e.matches('button, summary') && r.height < 43.5) mal.push('petite touche ' + e.textContent.slice(0, 20) + ' ' + Math.round(r.height));
      if (e.matches('button, b, small, span') && s.display !== 'inline' && e.clientWidth && e.scrollWidth > e.clientWidth + 1 && !e.matches('.az-av, .az-vignette')) mal.push('mot coupé ' + e.textContent.slice(0, 20));
      if ([...e.childNodes].some(q => q.nodeType === 3 && q.textContent.trim()) && parseFloat(s.fontSize) < 14 && !e.closest('[aria-hidden]')) mal.push('texte minuscule ' + e.textContent.slice(0, 20));
    });
    return [...new Set(mal)].slice(0, 8);
  }));

  /* le tout premier « Décoller », réseau coupé : le bouton répond, là où l’on a touché */
  await p.route(/\/data\/(cote-azur\/monde|cockpits\/index)\.json/, r => r.abort());
  await entre(null);
  await p.click('.az-hero [data-a="partir"]'); await p.waitForSelector('.az-hero .az-erreur');
  const er = await p.locator('.az-hero .az-erreur').boundingBox(), eg = await p.locator('.az-hero .az-go').boundingBox();
  check('sans réseau, « Décoller » à l’accueil répond, sous le bouton', /réseau|Internet|connexion/i.test(await texte('.az-hero .az-erreur')) && er.y >= eg.y && er.y < 760 && await p.locator('.az-hero .az-go').isEnabled(), [await texte('.az-hero .az-erreur'), er, eg]);
  await p.setViewportSize({ width: 360, height: 640 }); check('… même sur un petit écran', await p.locator('.az-hero .az-erreur').isVisible()); await p.setViewportSize({ width: 390, height: 844 });
  await onglet('reglages');
  check('… et les réglages ne restent pas sur « Calcul de la place »', /Il faut Internet/.test(await texte('.az-decor')) && await p.locator('[data-a="peser"]').count() === 1, await texte('.az-decor'));
  await p.unroute(/\/data\/(cote-azur\/monde|cockpits\/index)\.json/);
  /* une réponse en retard peut redessiner le bouton sous le doigt : on touche de nouveau tant que la place n’est pas là */
  for (let i = 0; i < 20 && !await p.locator('.az-decor [data-a="tout"]').count(); i++) { await p.click('[data-a="peser"]', { timeout: 1500 }).catch(() => 0); await p.waitForSelector('.az-decor [data-a="tout"]', { timeout: 3000 }).catch(() => 0); }
  await p.waitForSelector('.az-decor [data-a="tout"]');
  check('réseau revenu : « Réessayer » donne la place', /\d+\s*Mo/.test(await texte('.az-decor')));

  /* le téléphone n’enregistre plus : c’est dit, et rien ne se perd avant la fermeture */
  await entre({ m: {}, vols: 1 });
  await p.evaluate(() => { Storage.prototype.setItem = function () { throw new DOMException('plein', 'QuotaExceededError'); }; });
  await onglet('reglages'); await p.click('[data-a="regle"][data-c="unites"][data-v="aviation"]');
  await onglet('missions'); check('téléphone plein : le menu prévient', await p.locator('.az-refus').isVisible());
  await onglet('reglages'); check('… et la séance garde les réglages', await p.locator('[data-a="regle"][data-c="unites"][data-v="aviation"]').getAttribute('aria-checked') === 'true');

  /* l’avant-première est finie : une Légende d’Azur à quarante-cinq étoiles rouvre le jeu */
  const ids = await p.evaluate(() => GG.byId.avion.MISSIONS.slice(0, 15).map(m => m.id)), prog45 = { m: {}, vols: 60, reglages: { commande: 'doigt', qualite: 'eco' } }; ids.forEach(q => { prog45.m[q] = { e: [1, 1, 1], s: 1000, t: 100, r: 0, n: 1 }; });
  await entre(prog45);
  check('joueur de l’avant-première : ses 45 étoiles, et le mot qui explique la nouvelle échelle', /45\s*\/\s*99/.test(await texte('.az-hero-et')) && /45/.test(await texte('.az-salut')) && /Légende d’Azur/.test(await texte('.az-salut')), await texte('.azur').then(t => t.slice(0, 500)));
  for (const l of [[360, 640], [844, 390], [390, 844]]) { await p.setViewportSize({ width: l[0], height: l[1] }); const mal = await mesure(); check('… le mot tient à ' + l.join(' × '), !mal.length, mal); }
  await p.click('[data-a="salue"]'); await p.waitForSelector('.az-salut', { state: 'detached' });
  await entre(await lis()); check('lu une fois, il ne revient pas', await p.locator('.az-salut').count() === 0);
  await onglet('carnet'); check('le titre reste au carnet', /Légende d’Azur, titre d’honneur/.test(await texte('.az-rang')) && /60/.test(await texte('.az-cases')), await texte('.az-rang'));

  await entre(null);
  await p.waitForFunction(() => /\d.*Mo/.test((document.querySelector('.az-poids') || {}).textContent || ''));
  const go = await p.locator('.az-hero .az-go').boundingBox();
  check('premier lancement : une seule grande touche, visible sans défiler, et le poids à télécharger est dit', await p.locator('.az-go:visible').count() === 1 && go.y + go.height < 780 && go.height >= 54 && /une seule fois/.test(await texte('.az-poids')), [go, await texte('.az-poids')]);
  const photos = await p.evaluate(async () => { const l = GG.byId.avion.IMAGES, t = await Promise.all(l.map(n => new Promise(ok => { const i = new Image(); i.onload = () => ok(i.naturalWidth); i.onerror = () => ok(0); i.src = 'img/avion-' + n + '.webp'; }))); return l.filter((n, i) => t[i] < 200); });
  check('toutes les photos s’affichent', !photos.length, photos);
  for (const l of [[360, 640], [390, 844], [430, 932], [844, 390]]) {
    await p.setViewportSize({ width: l[0], height: l[1] }); const mal = [];
    for (const v of ['missions', 'urgences', 'libre', 'carnet', 'reglages']) { await onglet(v); (await mesure()).forEach(q => mal.push(v + ' : ' + q)); }
    check('à ' + l.join(' × ') + ', les cinq pages tiennent, se lisent et se touchent', !mal.length, mal);
  }
  await p.setViewportSize({ width: 390, height: 844 });

  /* une ancienne progression, et le premier vol depuis l’accueil */
  await entre({ m: { envol: { e: [1, 1, 0], s: 900, t: 140, r: 0, n: 2 } }, reglages: { qualite: 'eco', commande: 'doigt' }, libre: {}, vus: {}, vols: 3 });
  check('une progression d’avant est reprise, la suite est proposée', /2\s*\/\s*99/.test(await texte('.az-hero-et')) && /Retour au bercail/.test(await texte('.az-hero')), await texte('.az-hero'));
  await p.click('.az-hero [data-a="partir"]');
  await p.waitForSelector('[data-a="telecharger"]');
  check('avant le premier vol, l’écran prévient du téléchargement', /Mo/.test(await texte('[data-a="telecharger"]')) && /Vos étoiles, elles, sont toujours là/.test(await texte()), await texte());
  await p.click('[data-a="telecharger"]'); await p.waitForSelector('[data-a="decoller"]');
  await p.evaluate(() => { // le témoin
    window.LANCES = []; window.RES = { issue: 'quitte', temps: 40 };
    GG.sim.avionJeu.lancer = o => { window.VOILE = !!document.querySelector('.sim-voile .az-photo') || !!document.querySelector('#sim-plein .az-photo'); window.LANCES.push(o); setTimeout(() => o.surFin(window.RES), 60); };
  });
  const vole = async (sel, res) => {
    const n = await p.evaluate(r => { window.RES = r || { issue: 'quitte', temps: 40 }; return window.LANCES.length; }, res);
    await p.click(sel); await p.waitForFunction(n => window.LANCES.length > n, n); await p.waitForFunction(() => !document.getElementById('sim-plein')); await attends(120);
    return p.evaluate(() => { const o = window.LANCES[window.LANCES.length - 1]; return { m: o.mission, r: o.reglages, voile: window.VOILE }; });
  };
  let o = await vole('[data-a="decoller"]');
  check('la mission proposée part, l’avion en photo pendant l’attente', o.m.id === 'bercail' && o.voile && o.r.inclinaison === false && o.r.directeur === true, [o.m.id, o.voile, o.r]);

  /* les photos fines : proposées, jamais prises d’office ; un vol lancé pendant qu’elles arrivent n’attend pas */
  await p.locator('.azur [data-a="retour"]').count() && await p.click('.azur [data-a="retour"]');
  await onglet('missions'); await p.waitForSelector('button.az-fines');
  check('photos fines : proposées avec leur poids, aucune prise sans demander', /Ajouter les photos fines \(16\s*Mo\)/.test(await texte('.az-fines')) && fines === 0, [fines, await texte('.az-fines')]);
  await p.click('button.az-fines'); await p.waitForFunction(() => { const b = ((document.querySelector('.az-fines b') || {}).textContent || '').split(' sur '); return b.length === 2 && /[1-9]/.test(b[0]); });
  check('… touchées, elles arrivent et l’accueil dit où elles en sont', /Mo sur 16\s*Mo/.test(await texte('.az-fines')) && fines > 0, await texte('.az-fines'));
  o = await vole('.az-hero [data-a="partir"]'); await onglet('missions'); await attends(300);
  check('… un vol peut partir au milieu, sans message d’erreur, et le oui est retenu', !!o.m.id && (await lis()).reglages.fines === true && await p.locator('.az-erreur, .az-fines').count() === 0 && fines < 27, [fines, await p.locator('.az-erreur, .az-fines').count()]); lache();

  /* les urgences */
  await p.locator('.azur [data-a="retour"]').count() && await p.click('.azur [data-a="retour"]');
  await onglet('urgences');
  await p.click('[data-a="jour"]'); await p.waitForSelector('[data-a="decoller"]');
  o = await vole('[data-a="decoller"]', { issue: 'gagne', etoiles: [true, true, false], score: 900, temps: 170, atterrissage: { total: 86, lettre: 'A', mention: 'Très beau', beurre: false } });
  let g = await lis();
  check('l’urgence du jour part, sa note va au carnet, pas aux étoiles', !!o.m.tirage && !!o.m.jour && g.carnet.jour.note === 86 && g.carnet.urgences === 1 && Object.keys(g.m).reduce((n, k) => n + g.m[k].e.filter(Boolean).length, 0) === 2, [o.m.id, g.m, g.carnet]);
  check('elle est la même pour tout le monde', await p.evaluate(id => GG.sim.urgences.duJour(GG.sim.urgences.cleDuJour()).id === id, o.m.id));
  await p.click('[data-a="rejouer"]'); await p.waitForFunction(n => window.LANCES.length === n, 4); await p.waitForFunction(() => !document.getElementById('sim-plein')); await attends(120);
  check('« Rejouer » relance la même urgence', await p.evaluate(() => window.LANCES[3].mission.id === window.LANCES[2].mission.id));
  await p.locator('[data-a="accueil"], [data-a="retour"]').first().click();
  await onglet('urgences');
  await p.click('[data-a="tirage"][data-v="4"]'); await p.click('[data-a="tirage"][data-v="zenith"]');
  await p.click('[data-a="tirer"]'); await p.waitForSelector('[data-a="decoller"]');
  const t1 = await texte(); await p.locator('.az-page [data-a="tirer"], .azur [data-a="tirer"]').last().click(); await attends(80); const t2 = await texte();
  o = await vole('[data-a="decoller"]');
  check('urgence surprise : la difficulté et l’avion choisis, une autre à chaque tirage', o.m.tirage && o.m.niveau === 4 && o.m.avion === 'zenith' && t1 !== t2, [o.m.niveau, o.m.avion]);
  await p.click('[data-a="retour"]');

  /* une panne au choix : c’est elle qui part, et elle amène sa difficulté */
  await onglet('urgences');
  const tire = (c, v) => p.click('[data-a="tirage"][data-c="' + c + '"][data-v="' + v + '"]');
  await tire('avion', 'comete'); await tire('niveau', '1'); await tire('panne', '?'); await tire('panne', 'feu');
  check('une panne au choix : elle se coche, et la difficulté suit', await p.locator('[data-c="panne"][data-v="feu"]').getAttribute('aria-pressed') === 'true' && (await lis()).tirage.niveau === 3, (await lis()).tirage);
  /* aux trois tailles : [largeur, hauteur], ce que rend la page là où elle est mal faite */
  const partout = async f => { const avant = p.viewportSize(), mal = []; for (const [l, h] of [[956, 440], [440, 956], [667, 375], [812, 375]]) { await p.setViewportSize({ width: l, height: h }); await attends(200); const m = await p.evaluate(f); if (m) mal.push([l, h, m]); } await p.setViewportSize(avant); await attends(200); return mal; };
  let mal = await partout(() => { document.querySelector('[data-c="panne"][data-v="feu"]').scrollIntoView({ block: 'center' }); const z = document.querySelector('[data-a="tirer"]').getBoundingClientRect(), e = document.elementFromPoint((z.left + z.right) / 2, (z.top + z.bottom) / 2); return z.top >= 0 && z.bottom <= innerHeight && e && e.closest('[data-a="tirer"]') ? null : [z.top, z.bottom]; });
  check('… et « Voir cette urgence » se voit aussitôt, téléphone droit ou couché', !mal.length, mal);
  await p.click('.az-bas [data-a="tirer"]'); await p.waitForSelector('[data-a="decoller"]');
  o = await vole('[data-a="decoller"]');
  check('… et c’est la bonne qui part, avec le bon avion', o.m.tirage && o.m.sensation === 'feu' && o.m.avion === 'comete', [o.m.sensation, o.m.avion]);
  await p.click('[data-a="retour"]');
  check('le retour ramène aux urgences', await p.locator('.az-onglets .on').getAttribute('data-v') === 'urgences');
  await tire('panne', '');

  /* le vol libre : l’Europe, qu’un premier geste télécharge ; « Il se pose tout seul » n’en a pas besoin */
  await onglet('libre'); await p.waitForSelector('[data-a="eu-prend"]');
  check('Vol libre s’ouvre sur l’Europe, sans rien d’autre à choisir', await p.locator('[data-a="eu-prend"]').count() === 1 && !await p.locator('[data-c="ou"], [data-c="depart"], [data-c="panne"]').count());
  mal = await partout(() => { const d = document.querySelector('.az-demo'); d.scrollIntoView({ block: 'end' }); const z = d.getBoundingClientRect(), b = document.querySelector('.az-invite .az-bas').getBoundingClientRect(), e = document.elementFromPoint(z.right - 30, z.top + 5); return b.bottom <= z.top && e && e.closest('.az-demo') ? null : [b.bottom, z.top]; });
  check('la grande touche ne déborde pas sur la démonstration, qui la suit', !mal.length, mal);
  o = await vole('[data-a="demo"]');
  check('« Il se pose tout seul » : la démonstration, sans l’Europe', o.m.demo === 'finale' && o.m.avion === 'comete');
  await p.click('[data-a="eu-prend"]'); await p.waitForSelector('.az-plan'); await p.click('.az-plan [data-a="retour"]'); await p.waitForSelector('[data-a="voyage"]');
  await p.click('[data-a="voyage"][data-v="rome"]'); await p.waitForSelector('.az-planc');
  if (await p.locator('.az-plan').count()) { await p.click('.az-plan [data-a="retour"]'); await p.waitForSelector('[data-c="ciel"]'); }
  const met = (c, v) => p.click('[data-a="libre"][data-c="' + c + '"][data-v="' + v + '"]');
  await met('avion', 'zenith'); await met('heure', '22.5'); await met('ciel', 'orage'); await met('vent', 'mistral');
  await p.click('[data-a="bascule"][data-c="froid"], [data-a="libre"][data-c="froid"]');
  o = await vole('.az-bas [data-a="decoller"]');
  check('vol libre : Paris → Rome, Zénith, piste, nuit, orage, vent fort, moteurs éteints', o.m.libre && o.m.europe && o.m.nom === 'Paris → Rome' && o.m.avion === 'zenith' && !!o.m.navigation.depart.piste && o.m.heure === 22.5 && o.m.meteo.type === 'orage' && o.m.meteo.vent.force >= 10 && o.m.froid === true, o.m && { avion: o.m.avion, depart: o.m.navigation.depart, heure: o.m.heure, meteo: o.m.meteo, froid: o.m.froid });
  check('aucun temps réel demandé sans qu’on le veuille', meteo === 0, meteo);
  await met('ciel', 'reelle'); await p.waitForFunction(() => /24/.test((document.querySelector('.az-vrai') || {}).textContent || ''));
  o = await vole('.az-bas [data-a="decoller"]');
  check('« Le vrai temps » : lu une fois au départ, une fois à l’arrivée, affiché avec sa source, et donné au vol', meteo === 2 && /Open-Meteo/.test(await texte('.az-vrai')) && Math.abs(o.m.meteo.vent.force - 6) < 0.6 && o.m.meteo.temperature > 20, [meteo, o.m.meteo]);
  await met('ciel', 'beau');

  /* les réglages et le carnet */
  await onglet('reglages');
  const regle = (c, v) => p.click('[data-a="regle"][data-c="' + c + '"][data-v="' + v + '"]');
  await regle('sensibilite', '1.35').catch(() => 0); await regle('inverse', 'oui'); await regle('unites', 'aviation'); await regle('assistance', 'realiste'); await regle('qualite', 'haute'); await p.click('[data-a="bascule"][data-c="directeur"]');
  g = (await lis()).reglages;
  check('les réglages sont gardés', g.sensibilite > 1 && g.inverse === true && g.unites === 'aviation' && g.assistance === 'realiste' && g.qualite === 'haute' && g.directeur === false, g);
  await onglet('carnet');
  const cn = await texte();
  check('le carnet a tout noté : grade, heures, meilleure note, derniers vols', /86\s*sur\s*100/.test(cn) && /Élève pilote/.test(cn) && await p.locator('.az-vols li').count() >= 6, cn.slice(0, 400));
  await p.reload(); await p.waitForSelector('.game-tile[data-g="avion"]');
  check('et il s’en souvient après rechargement', (await lis()).carnet.vols >= 6);
  await ctx.close();
}

(async () => {
  const debut = Date.now();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const ctx = await browser.newContext({ viewport: { width: 667, height: 331 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  /* un verrou de veille à nous, qui répond avec un peu de retard, comme un vrai : combien de fois l’écran est tenu allumé */
  await p.addInitScript(() => { const tenus = []; window.__allume = window.__demandes = 0; window.__refuse = false; window.__lache = () => tenus.splice(0).forEach(w => w.release());
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: () => { window.__demandes++; return new Promise((f, non) => setTimeout(() => { if (window.__refuse) { non(new Error('refusé')); return; }
      let tenu = true, dit = null; const w = { addEventListener(n, g) { dit = g; }, release() { if (tenu) { tenu = false; window.__allume--; if (dit) dit(); } return Promise.resolve(); } }; window.__allume++; tenus.push(w); f(w); }, 60)); } } }); });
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
  /* sans l’Europe (pas de réseau) : avec elle, au bord de la région, le vol continue, et c’est tests/browser/test_avion_europe.js qui le joue */
  const sansEurope = oui => p.evaluate(oui => {
    const C = GG.sim.europe.charge, j = GG.sim.test && GG.sim.test.jeu();
    if (oui && !C.vraie) { C.vraie = C.base; C.base = () => Promise.reject(new Error('sans réseau, pour l’essai')); } else if (!oui && C.vraie) { C.base = C.vraie; delete C.vraie; }
    if (oui && j && j.P) j.P.suite = false;
  }, oui);
  const ouverte = async sel => { await p.waitForSelector(sel); await attends(450); };      /* une carte s’ouvre toute seule, parfois sous un doigt qui pilote : elle n’écoute qu’après un tiers de seconde */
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

  /* ---------- le menu, téléphone tenu droit : ce que chaque touche remet au simulateur ---------- */
  await menu(browser);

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
  /* le pilote automatique ne corrige qu’une fois par pas : une image d’un dixième, prise d’un bloc, lui faisait casser le train du Zénith */
  const pasDe = await p.evaluate(() => {
    const j = GG.sim.test.jeu(), v = j.P.pas, f = j.P.phase;
    const compte = (dt, phase) => { const l = []; j.P.pas = (d, k) => { l.push(d); return phase ? j.P : v.call(j.P, d, k); }; if (phase) j.P.phase = phase; j.pas(dt, j.cmd.lire(dt)); j.P.pas = v; j.P.phase = f; return l; };
    return [compte(1 / 60), compte(1 / 30), compte(0.1), compte(1 / 30, 'fini'), compte(0.1, 'fini')];
  });
  check('une image lente se coupe en petits pas, une image normale reste entière', pasDe.map(l => l.length).join() === '1,2,5,2,5' && pasDe.every(l => l.every(d => d < 0.0203)), pasDe.map(l => l.length + ' × ' + l[0].toFixed(4)).join(' ; '));
  check('… et tout le temps de l’image passe, même quand le vol est fini', pasDe.every((l, i) => Math.abs(l.reduce((a, b) => a + b, 0) - [1 / 60, 1 / 30, 0.1, 1 / 30, 0.1][i]) < 1e-9), pasDe.map(l => l.reduce((a, b) => a + b, 0).toFixed(4)).join(' ; '));
  /* derrière la fiche de fin, l’avion roule encore : le film, lui, s’arrête, sinon il oublie peu à peu le début du vol */
  const film = await p.evaluate(() => { const j = GG.sim.test.jeu(), F = j.film, note = F.noter, v = j.P.pas, avant = j.etat.panneau; let n = 0; F.noter = () => { n++; }; j.P.pas = () => j.P; const r = [null, { fermer() {} }].map(carte => { j.etat.panneau = carte; n = 0; j.pas(0.1, j.cmd.lire(0.1)); return n; }); F.noter = note; j.P.pas = v; j.etat.panneau = avant; return r; });
  check('… et le film du vol s’arrête dès qu’une carte s’ouvre', film.join() === '5,0', film.join(' puis ') + ' images notées');
  /* le téléphone refuse de rester allumé (batterie faible) : on ne lui redemande pas à chaque doigt qui se lève ; un bouton, lui, redemande aussitôt */
  const leve = q => p.evaluate(q => { document.getElementById('sim-plein').dispatchEvent(new Event(q)); return window.__demandes; }, q || 'pointerup'), eclaire = () => p.waitForFunction(() => window.__allume === 1, null, { timeout: 9000 }).then(() => true, () => false);
  const tenait = await eclaire(); await p.evaluate(() => { window.__refuse = true; window.__lache(); }); const d0 = await p.evaluate(() => window.__demandes);
  for (let i = 0; i < 6; i++) { await leve(); await attends(120); } const d1 = await p.evaluate(() => window.__demandes); await attends(3100); const d2 = await leve(); await attends(200); await p.evaluate(() => { window.__refuse = false; }); const d3 = await leve('click');
  check('écran allumé refusé par le téléphone : une demande pour six doigts levés, une autre trois secondes après, et un bouton redemande aussitôt', tenait && d1 - d0 === 1 && d2 - d1 === 1 && d3 - d2 === 1 && await eclaire(), [tenait, d0, d1, d2, d3, await p.evaluate(() => window.__allume)]);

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

  /* le regard : un glissement sur l’image tourne la caméra, pas l’avion ; un pouce posé là pour tenir le téléphone, qui bouge à peine, la laisse derrière l’avion */
  await doigts('touchStart', [{ x: 330, y: 150 }]);
  for (let i = 1; i <= 8; i++) { await doigts('touchMove', [{ x: 330 + (i % 2 ? 7 : -6), y: 150 + (i % 3) * 3 }]); await attends(25); }
  const pouce = await p.evaluate(() => { const K = GG.sim.test.jeu().K; return [K.regard.x, K.regard.y, K.tient]; }); await doigts('touchEnd', []);
  check('un pouce posé sur l’image ne met pas la caméra de travers', pouce[0] === 0 && pouce[1] === 0 && pouce[2] === false, pouce);
  /* il roule un peu plus loin, puis revient à sa place sans se lever : la caméra aussi */
  await doigts('touchStart', [{ x: 330, y: 150 }]); const roule = [];
  for (const d of [8, 16, 24, 16, 5, -9, -17, -6, 3]) { await doigts('touchMove', [{ x: 330 + d, y: 150 + d }]); await attends(25); roule.push(await p.evaluate(() => { const K = GG.sim.test.jeu().K; return [+K.regard.x.toFixed(4), +K.regard.y.toFixed(4), K.tient]; })); }
  await doigts('touchEnd', []);
  check('… et s’il roule puis revient, la caméra est revenue dans l’axe, le doigt encore posé', roule[2][0] < -0.05 && roule[2][2] && Math.abs(roule[8][0]) < 1e-3 && Math.abs(roule[8][1]) < 1e-3 && !roule[8][2], roule);
  /* il s’installe trente points plus loin et n’en bouge plus : après trois secondes de vol la caméra revient, et l’on repart d’où il est. Un vrai regard, lui, tient aussi longtemps que le doigt */
  const regard = () => p.evaluate(() => { const K = GG.sim.test.jeu().K; return [+K.regard.x.toFixed(4), K.tient]; }), tient = async x => { await doigts('touchStart', [{ x: 330, y: 150 }]); for (let i = 1; i <= 3; i++) { await doigts('touchMove', [{ x: 330 + x * i / 3, y: 150 }]); await attends(25); } const l = [await regard()]; await p.evaluate(() => { const K = GG.sim.test.jeu().K; for (let i = 0; i < 360; i++) K.maj(1 / 60); }); l.push(await regard()); return l; };
  const loin = await tient(30); await doigts('touchMove', [{ x: 366, y: 150 }]); await attends(40); loin.push(await regard()); await doigts('touchEnd', []);
  check('… installé un peu plus loin, immobile : elle revient aussi, et ne repart pas au premier tremblement', loin[0][0] < -0.08 && loin[0][1] && Math.abs(loin[1][0]) < 0.002 && !loin[1][1] && Math.abs(loin[2][0]) < 0.002, loin);
  const vrai = await tient(120); await doigts('touchEnd', []); check('un vrai regard autour de soi tient tant que le doigt est là', vrai[0][0] < -0.6 && vrai[1][0] === vrai[0][0] && vrai[1][1], vrai);
  /* un pouce tient le téléphone, posé sur l’image : l’autre doigt regarde autour quand même */
  await p.evaluate(() => { const K = GG.sim.test.jeu().K; K.regard.x = K.regard.y = 0; }); await doigts('touchStart', [{ x: 200, y: 150 }]); await attends(40); await doigts('touchStart', [{ x: 200, y: 150 }, { x: 330, y: 150 }]);
  for (const x of [40, 80]) { await doigts('touchMove', [{ x: 201, y: 150 }, { x: 330 + x, y: 150 }]); await attends(30); } const deux = await regard(); await doigts('touchEnd', []); await p.evaluate(() => { const K = GG.sim.test.jeu().K; K.regard.x = K.regard.y = 0; });
  check('un pouce posé n’empêche pas l’autre doigt de regarder autour', deux[0] < -0.3 && deux[1], deux);
  const avant = await p.evaluate(() => GG.sim.test.jeu().K.regard.x);
  await doigts('touchStart', [{ x: 330, y: 150 }]);
  for (let i = 1; i <= 5; i++) { await doigts('touchMove', [{ x: 330 + i * 14, y: 150 }]); await attends(25); }
  const pendant = await p.evaluate(() => GG.sim.test.jeu().K.regard.x);
  await doigts('touchEnd', []);
  check('glisser sur l’image fait regarder autour', Math.abs(pendant - avant) > 0.15, { avant, pendant });

  /* ---------- pause, bouton retour ---------- */
  console.log('--- Pause et retour d’Android ---');
  const allume = await p.evaluate(() => window.__allume); await tape('.sim-cmd [data-id="pause"]');
  await p.waitForSelector('.av-pause');
  const t1 = (await etat()).temps; await attends(500);
  s = await etat();
  check('la pause ouvre son panneau et arrête le temps', s.pause && s.temps === t1, { t1, t: s.temps });
  const veille = [allume, await p.evaluate(() => window.__allume)];
  check('le doigt levé après « Pause » ne touche aucun réglage', await p.evaluate(() => GG.sim.test.jeu().P.assiste && GG.sim.test.jeu().K.nom === 'poursuite'));
  await p.locator('.av-pause [data-a="unites:aviation"]').click();
  check('un réglage rapide est gardé (unités)', await p.evaluate(() => JSON.parse(localStorage.getItem('gg-avion')).reglages.unites) === 'aviation');
  await p.locator('.av-pause [data-a="unites:metrique"]').click();
  await p.locator('.av-pause [data-a="reprendre"]').click();
  await p.waitForSelector('.av-pause', { state: 'detached' });
  await p.waitForFunction(t => GG.sim.test.etat().temps > t, t1);
  check('« Reprendre » relance le vol', !(await etat()).pause);
  await attends(200); veille.push(await p.evaluate(() => window.__allume)); check('l’écran reste allumé en vol ; une pause oubliée laisse le téléphone s’éteindre', veille.join() === '1,0,1', veille);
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
  await ouverte('.av-choc');
  check('le message dit la cause', (await p.locator('.av-choc h2').textContent()).trim() === s.cause);
  await p.evaluate(() => { GG.sim.test.commander(null); GG.sim.test.jeu().P.assister(true); });
  /* du passage noté au décollage s’il est à plus de 450 m de l’accident, sinon du départ : cela dépend de l’avion, plus ou moins vif du nez. Dans les deux cas, sept secondes avant le choc au moins */
  const choc = s.temps, reprend = p.locator('.av-choc [data-a="passage"], .av-choc [data-a="recommencer"]').first(), geste = await reprend.getAttribute('data-a');
  await reprend.click();
  await p.waitForSelector('.av-choc', { state: 'detached' });
  s = await etat();
  check('on repart aussitôt, cause effacée', s.phase === 'vol' && !s.cause && (geste === 'passage' ? s.etape > 0 && s.temps < choc - 4 : s.etape === 0 && s.temps < 3), { phase: s.phase, cause: s.cause, etape: s.etape, temps: s.temps, geste, choc });

  /* rupture en vol libre, un passage derrière soi : la carte a cinq boutons, sur deux rangs, et chaque mot tient dans le sien */
  const cinq = await p.evaluate(() => {
    const T = GG.sim.test, P = T.jeu().P, V = GG.sim.vol, ou = (x, z) => V.replacer(P.a, { x, y: 1200, z, cap: 120, vitesse: P.fiche.vitesses.croisiere, pente: 0, gaz: 0.6, volets: 0, train: false, assistance: 'assiste' });
    P.mission.incassable = false; ou(0, 12000); T.avancer(0.2, true); P.emporter(); ou(4000, 14000); for (let i = 0; i < 9; i++) T.avancer(1, true);
    const reprise = P.reprisePossible(); V.casser(P.a, 'Trop de g\u00a0: les ailes ont lâché'); for (let i = 0; i < 8; i++) T.avancer(1, true); return { reprise, phase: P.phase, cause: P.cause };
  });
  await p.waitForSelector('.av-choc');
  const lisCarte = () => p.evaluate(() => ({ dit: document.querySelector('.av-choc p').textContent, b: [...document.querySelectorAll('.av-choc button')].map(b => { const z = b.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(); return [b.textContent, Math.round(Math.min(z.right - t.right, t.left - z.left))]; }) })), carte = await lisCarte();
  check('rupture en vol libre, un passage derrière soi : « Voler sans rupture » est proposé, et chaque mot tient dans son bouton', cinq.reprise && carte.b.length >= 4 && carte.b.some(b => b[0] === 'Voler sans rupture') && carte.b.every(b => b[1] >= 4), [cinq, carte.b]);
  check('la carte explique la rupture', /geste trop fort/.test(carte.dit), carte.dit);
  /* un accident ordinaire, sur le plus petit écran : quatre boutons, et « Recommencer » sortait de sa boîte */
  await p.setViewportSize({ width: 568, height: 320 });
  await p.evaluate(() => { const j = GG.sim.test.jeu(); delete j.P.mission.incassable; j.etat.panneau.fermer(); j.etat.panneau = null; });
  await ouverte('.av-choc'); const petite = await lisCarte(); await p.setViewportSize({ width: 667, height: 331 });
  check('… et à 568 × 320, les quatre boutons d’un accident ordinaire aussi', petite.b.length === 4 && petite.b.every(b => b[1] >= 4), petite.b);
  await p.locator('.av-choc [data-a="recommencer"]').click(); await p.waitForSelector('.av-choc', { state: 'detached' });

  /* ---------- fin de mission ---------- */
  console.log('--- Fin de mission ---');
  await p.addScriptTag({ path: PILOTE });
  await p.evaluate(() => GG.sim.test.jeu().P.recommencer());
  await auto();
  s = await p.evaluate(() => { const T = GG.sim.test; for (let i = 0; i < 60 && T.etat().phase === 'vol'; i++) T.avancer(5, true); return T.etat(); });
  check('la mission se termine, pilotée jusqu’au bout', s.issue === 'gagne', { phase: s.phase, cause: s.cause, issue: s.issue, etape: s.etape, temps: s.temps, x: s.x, z: s.z, h: s.hauteur, gaz: s.gaz, vi: s.vi });
  await ouverte('.av-fin');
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
  s = await avance(1);          /* l’étape se referme une demi-seconde de vol après le dernier geste (avion-urgences.js) : une machine lente la lisait trop tôt */
  check('robinet, poignée, extincteur : trois gestes au doigt, la procédure est finie', s.etape >= 3 && !s.systemes.moteurs[1].marche && gestes.length >= 1 && gestes.length <= 6, { etape: s.etape, type: s.type, gestes, moteurs: s.systemes.moteurs });
  await p.evaluate(() => GG.sim.test.console(null));
  await auto();
  s = await p.evaluate(() => { const T = GG.sim.test; for (let i = 0; i < 120 && T.etat().phase === 'vol'; i++) T.avancer(5, true); return T.etat(); });
  check('l’avion rentre sur un moteur et se pose', s.issue === 'gagne' && !s.systemes.moteurs[1].feu, { phase: s.phase, cause: s.cause, issue: s.issue });
  await p.waitForSelector('.av-fin'); const finFilm = () => p.evaluate(() => GG.sim.test.jeu().film.r.fin), f0 = await finFilm(); await attends(900);
  check('sous le bilan, le film s’arrête : au bout de trois minutes, « Revoir » ne montrerait plus rien du vol', await finFilm() === f0, [f0, await finFilm()]);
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
  /* arrêté et laissé là : au bout de vingt secondes, l’écran n’est plus tenu ; il repart, il l’est de nouveau */
  const tenu = v => p.waitForFunction(v => window.__allume === v, v, { timeout: 20000 }).then(() => true, () => false), film20 = () => p.evaluate(() => { GG.sim.test.jeu().etat.filmFige = 19.9; });
  check('film arrêté depuis un instant : l’écran reste allumé', await tenu(1)); await film20(); check('… laissé là vingt secondes : le téléphone peut s’éteindre', await tenu(0), await p.evaluate(() => window.__allume));
  await montre(); await touche('.av-film-j'); check('… il repart : l’écran reste allumé', await tenu(1) && (await etat()).film.marche);
  await p.evaluate(() => { const l = GG.sim.test.jeu().film.r.lecteur; l.part(1); l.pause(); }); await film20(); check('… arrivé au bout et laissé là : de nouveau', await tenu(0));
  await p.evaluate(() => { const l = GG.sim.test.jeu().film.r.lecteur; l.part(0.5); l.jouer(); }); check('… relancé sans toucher de bouton : allumé', await tenu(1)); await p.evaluate(() => GG.sim.test.jeu().film.r.lecteur.pause());
  const frise = await p.locator('.av-film-c').boundingBox();
  await doigts('touchStart', [{ x: frise.x + frise.width * 0.25, y: frise.y + frise.height / 2 }]); await attends(60); await doigts('touchEnd', []);
  s = await etat();
  check('la frise mène où l’on veut', Math.abs(await p.evaluate(() => GG.sim.test.jeu().film.r.lecteur.part()) - 0.25) < 0.06, s.film);
  /* les commandes du film se sont effacées, l’appli passe derrière, puis revient : un doigt sur l’image les ramène. Tout restait figé, sans rien à l’écran pour en sortir */
  { const cache = async v => { await p.evaluate(v => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'hidden' : 'visible') }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, v); await attends(300); };
    const calme = v => p.waitForFunction(v => { const f = document.querySelector('.av-film'); return !!f && f.classList.contains('calme') === v; }, v, { timeout: 30000 }).then(() => true, () => false);
    await p.evaluate(() => { const l = GG.sim.test.jeu().film.r.lecteur; l.part(0.1); l.jouer(); }); const efface = await calme(true); await cache(true); await cache(false);
    const fige = await p.evaluate(() => GG.sim.test.jeu().e.enPause); await p.touchscreen.tap(422, 150);
    check('film aux commandes effacées, appli quittée puis rouverte : un doigt sur l’image les ramène', efface && fige && await calme(false) && !(await p.evaluate(() => GG.sim.test.jeu().e.enPause)), { efface, fige }); await montre(); }
  await touche('.av-film-x');
  await p.waitForSelector('.av-film', { state: 'detached' });
  check('« Quitter » ramène au bilan', await p.locator('.av-fin').isVisible());
  await attends(250); check('… et le téléphone peut de nouveau s’éteindre : le verrou pris par « Revoir » est rendu', await p.evaluate(() => window.__allume) === 0, await p.evaluate(() => window.__allume));
  await touche('.av-fin [data-a="quitter"]');
  await ferme();
  check('la partie rend sa note au menu', await p.evaluate(() => !!window.FIN && window.FIN.issue === 'gagne' && window.FIN.atterrissage.total > 40));

  /* « Pause » puis « Quitter » dans la seconde qui suit la victoire, avant le bilan : la mission est gagnée quand même. En plein vol, elle est quittée */
  for (const [fini, veut] of [[true, 'gagne'], [false, 'quitte']]) {
    await lance(22);
    await p.evaluate(f => { const j = GG.sim.test.jeu(); if (f) { j.P.phase = 'fini'; j.P.issue = 'gagne'; } j.e.pause(true); }, fini); await touche('.av-pause [data-a="quitter"]'); await ferme();
    const fin = await p.evaluate(() => ({ issue: window.FIN.issue, etoile: window.FIN.etoiles[0], bilan: !!window.NOTE }));
    check(fini ? 'mission gagnée, quittée avant le bilan : elle est rendue gagnée au menu' : '… et quittée en plein vol, elle est quittée', fin.issue === veut && !fin.bilan, fin);
  }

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
  /* sorti de la région en inclinant : le téléphone bouge quand on vise « Faire demi-tour ». C’est la main d’après le rideau qui donne le neutre, pas celle-là */
  await lance(libre('comete', { depart: { x: 0, y: 2400, z: 9000, cap: 262, vitesse: 130, pente: 0, gaz: 0.45, volets: 0, train: false } }), { inclinaison: true, assistance: 'realiste' });
  await sansEurope(true);
  await p.evaluate(() => { const R = GG.sim.test.jeu().e.renderer; R.vrai = R.render; R.render = () => {}; });
  const demi = async (vise, apres) => {
    await p.evaluate(() => { window.MAIN.A = 0; window.MAIN.T = 42; }); await attends(700);
    await p.evaluate(() => { const T = GG.sim.test, P = T.jeu().P, L = P.limites; GG.sim.vol.replacer(P.a, { x: L.x0 - 11900, y: 2400, z: 6000, cap: 262, vitesse: 130, pente: 0, gaz: 0.45, carburant: P.a.carburant, assistance: 'realiste' }); P.c.train = false; });
    await p.waitForSelector('.av-choc'); await attends(500); await p.evaluate(q => Object.assign(window.MAIN, q), vise); await attends(700);
    await touche('.av-choc [data-a="revenir"]'); await attends(300); await p.evaluate(q => Object.assign(window.MAIN, q), apres); await p.waitForFunction(() => !GG.sim.test.jeu().etat.fige); await attends(1200);
    return p.evaluate(() => { const j = GG.sim.test.jeu(), c = j.P.c; return { tangage: +c.tangage.toFixed(2), roulis: +c.roulis.toFixed(2), pause: j.e.enPause ? document.querySelector('.av-pause small').textContent : '' }; });
  };
  s = await demi({ A: 12 }, { A: 0 });
  check('téléphone penché pour toucher « Faire demi-tour », puis redressé : l’avion ne reçoit aucun ordre', Math.abs(s.tangage) < 0.05 && Math.abs(s.roulis) < 0.05 && !s.pause, s);
  s = await demi({ T: 89 }, {});
  check('touché sur la table, et laissé là : le vol attend qu’on reprenne le téléphone', s.pause === 'Téléphone posé', s);
  await sansEurope(false);
  await p.evaluate(() => { const R = GG.sim.test.jeu().e.renderer; R.render = R.vrai; });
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
  /* « Recommencer » relance la caméra d’ouverture, qui ne tourne que derrière l’avion : au poste de pilotage rien ne la finissait, et le tableau restait caché tout le vol */
  await tape('.sim-cmd [data-id="pause"]'); await p.locator('.av-pause').waitFor(); await touche('.av-pause [data-a="recommencer"]'); await p.locator('.av-pause').waitFor({ state: 'detached' });      /* pas de waitForSelector : sa poignée garderait le panneau, et la partie avec lui */
  await p.waitForFunction(() => { const q = GG.sim.test.etat().temps; return q > 0.3 && q < 5; });
  await p.waitForFunction(() => { const q = GG.sim.test.etat().console; return !!(q && q.visible); }, null, { timeout: 45000 }).catch(() => 0);
  const poste = await p.evaluate(() => { const j = GG.sim.test.jeu(), q = GG.sim.test.etat(); return { vue: j.K.nom, ouverture: j.K.intro, tableau: !!(q.console && q.console.visible) }; });
  check('« Recommencer » au poste de pilotage : le bouton du tableau revient', poste.vue === 'pilote' && poste.tableau, poste);
  await p.evaluate(() => { GG.sim.test.panne('dommage', { moteur: 3 }); GG.sim.test.camera('poursuite'); });
  s = await avance(8);
  check('une panne sur l’un des quatre : il vole encore, l’alerte est là', s.phase === 'vol' && s.systemes.alertes.length > 0, { phase: s.phase, sys: s.systemes });
  const zd = await couleurs(); check('dehors (' + zd + ' teintes)', zd > 60, zd);
  /* Safari reprend la mémoire graphique au milieu d’une image : le vol est gardé, et repart d’où il était */
  s = await etat(); await p.evaluate(() => { window.__avant = [new WeakRef(GG.sim.test.jeu().P)]; });
  await p.evaluate(() => { window.__tu = 0; (s => { const f = s.pause; s.pause = function (oui) { if (oui) window.__tu++; return f.apply(this, arguments); }; })(GG.sim.test.jeu().son); });
  await p.evaluate(() => GG.sim.test.jeu().e.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  await p.waitForSelector('.sim-panneau');
  check('image perdue : les moteurs se taisent derrière la carte, et l’écran n’est plus tenu allumé', await p.evaluate(() => window.__tu > 0 && window.__allume === 0), await p.evaluate(() => [window.__tu, window.__allume]));
  check('image perdue en plein vol : « Reprendre le vol » est proposé', /Reprendre le vol/.test(await p.locator('.sim-panneau').innerText()), await p.locator('.sim-panneau').innerText());
  await touche('.sim-panneau button');
  await p.waitForFunction(() => !!(GG.sim.test && GG.sim.test.etat() && GG.sim.test.jeu().P));
  const zr = await etat();
  check('… et l’avion repart où il était', zr.avion === 'zenith' && zr.phase === 'vol' && Math.hypot(zr.x - s.x, zr.z - s.z) < 2500 && Math.abs(zr.y - s.y) < 400, { avant: [s.x, s.y, s.z], apres: [zr.x, zr.y, zr.z] });
  await sansEurope(true);
  await p.evaluate(() => {
    const T = GG.sim.test, P = T.jeu().P, L = P.limites; window.__avant.push(new WeakRef(P)); P.assister(false);
    GG.sim.vol.replacer(P.a, { x: L.x0 - 11800, y: 2400, z: 6000, cap: 262, vitesse: 150, pente: 0, gaz: 0.4, carburant: P.a.carburant, assistance: 'realiste' }); P.c.train = false; T.avancer(3, true);
  });
  await p.waitForSelector('.av-choc'); await p.evaluate(() => GG.sim.test.jeu().e.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  await p.waitForFunction(() => /s’est coupée/.test(document.querySelector('#sim-plein').textContent)); const zc = await p.locator('.sim-panneau').allInnerTexts();
  check('image perdue pendant que la carte de la région est là : un seul panneau, et le vol est gardé', zc.length === 1 && /Votre vol est gardé/.test(zc[0]) && /Reprendre le vol/.test(zc[0]), zc);
  await p.locator('.sim-panneau button').last().evaluate(b => b.parentNode.firstElementChild.click()); await p.waitForFunction(() => !!(GG.sim.test && GG.sim.test.etat() && GG.sim.test.jeu().P));
  const zd2 = await p.evaluate(() => { const P = GG.sim.test.jeu().P, a = P.a, L = P.limites; return { phase: P.phase, dedans: Math.round(Math.min(a.x - L.x0, L.x1 - a.x, a.z - L.z0, L.z1 - a.z)), y: Math.round(a.y), auSol: a.auSol }; });
  await sansEurope(false);
  check('… et le demi-tour proposé n’est pas perdu : l’avion repart de dedans', zd2.phase === 'vol' && !zd2.auSol && zd2.dedans > 2500 && Math.abs(zd2.y - 2400) < 300, zd2);
  /* deux images perdues, deux parties refermées : elles ne restent pas en mémoire l’une derrière l’autre (Chrome peut en garder une) */
  let vives = 2; await cdp.send('HeapProfiler.enable'); for (let i = 0; i < 10 && vives > 1; i++) { await cdp.send('HeapProfiler.collectGarbage'); await attends(300); vives = await p.evaluate(() => window.__avant.filter(q => q.deref()).length); }
  check('… et les parties d’avant quittent la mémoire', vives <= 1, vives + ' sur 2 y sont encore');
  await p.evaluate(() => { localStorage.removeItem('gg-sim-mesure-2'); });
  await quitte();
  f = await fuites();
  check('l’écran est rangé après chacun de ces vols', f.toiles === toilesAvant && f.sim === 0 && !f.actuel && await p.locator('.sk, .av-film, .av-ellipse').count() === 0, f);

  /* ---------- chaque avion, au-dessus de la Côte d’Azur (le décor des missions) ---------- */
  console.log('--- Chaque avion ---');
  await p.click('[data-a="retour"]');
  await p.click('[data-a="onglet"][data-v="libre"]');
  for (const id of ['cigale', 'mistral', 'pelican', 'comete', 'zenith']) {
    await lance(libre(id, { heure: 18.75, depart: { x: 3600, y: 450, z: 600, cap: 35 } }));
    s = await etat();
    const dehors = await couleurs();
    await p.evaluate(() => { GG.sim.test.camera('pilote'); GG.sim.test.avancer(4, true); });
    const poste = await couleurs(), s2 = await etat();
    check(id + ' : en vol au large de Nice, dehors (' + dehors + ' teintes) puis au poste (' + poste + ')',
      s.avion === id && !s.auSol && dehors > 60 && poste > 60 && s2.phase === 'vol' && s2.camera === 'pilote', { avion: s.avion, dehors, poste, phase: s2.phase });
    if (id === 'pelican') {
      /* le levier jaune du poste, là où il se voit à l’écran ; le dessin, trop lent ici, est suspendu le temps du geste */
      const lv = await p.evaluate(() => {
        const j = GG.sim.test.jeu(), T = window.THREE, e = j.e, R = e.renderer, v = { origin: new T.Vector3(), direction: new T.Vector3() }; R.vrai = R.render; R.render = () => {};
        GG.sim.test.commander(() => ({ tangage: 0.05, roulis: 0, lacet: 0, gaz: 0.6, freins: 0, actions: [] })); for (let i = 0; i < 20; i++) j.dessiner(0.1); j.K.cam.updateMatrixWorld(true); let n = 0, x = 0, y = 0;
        for (let b = 180; b < e.h - 6; b += 6) for (let a = 120; a < e.l - 100; a += 6) { if (document.elementFromPoint(a, b) !== e.canvas) continue; v.direction.set(a / e.l * 2 - 1, 1 - b / e.h * 2, 0.5).unproject(j.K.cam); v.origin.setFromMatrixPosition(j.K.cam.matrixWorld); v.direction.sub(v.origin).normalize(); if (j.bord.poste && j.bord.poste.toucher(v) === 'ecope') { n++; x += a; y += b; } }
        return { n, x: x / n, y: y / n, avant: j.P.ecopeMain };
      });
      if (lv.n) { await p.waitForTimeout(150); await p.touchscreen.tap(lv.x, lv.y); await p.waitForTimeout(400); }
      const ec = await p.evaluate(() => { const j = GG.sim.test.jeu(), R = j.e.renderer; R.render = R.vrai; return { main: j.P.ecopeMain, commande: j.P.c.ecope, levier: j.bord.poste && j.bord.poste.valeur('ecope') }; });
      check('un doigt sur le levier jaune descend l’écope', lv.n > 3 && lv.avant === null && ec.main === true && ec.commande === true, { lv, ec });
    }
    if (id === 'comete') {
      /* le vol d’un joueur, le 24 décembre : cap sur Marseille en réaliste, il continue après « Vous quittez la région ». La carte de fin s’ouvrait à chaque
         image, par-dessus la précédente : soixante par seconde, jusqu’à faire tomber la page. Ici le jeu tourne à son rythme, comme sur le téléphone */
      await sansEurope(true);
      const dehors = v => p.evaluate(v => {
        const T = GG.sim.test, P = T.jeu().P, a = P.a, L = P.limites; P.assister(false); T.commander(() => ({ tangage: 0, roulis: 0, lacet: 0, gaz: 0.7, freins: 0, actions: [] }));
        GG.sim.vol.replacer(a, { x: L.x0 - 11800, y: 2400, z: 6000, cap: 262, vitesse: v || 160, pente: 0, gaz: 0.7, carburant: a.carburant, assistance: 'realiste' }); P.c.train = false; T.avancer(3, true);
        return { phase: P.phase, cause: P.cause };
      }, v);
      /* la même carte du début à la fin : refermée et rouverte à chaque image, il n’y en aurait qu’une à la fois, et pas un bouton ne répondrait */
      const compte = async () => { const l = []; await p.evaluate(() => { document.querySelector('.av-choc').marque = 1; }); for (let i = 0; i < 6; i++) { await p.waitForTimeout(400); l.push(await p.evaluate(() => (document.querySelector('.av-choc') || {}).marque ? document.querySelectorAll('.sim-panneau').length : 'une autre carte')); } return l; };
      const place = () => p.evaluate(() => { const j = GG.sim.test.jeu(), a = j.P.a; return [a.x, a.y, a.z, j.film.r.fin].map(q => Math.round(q * 10) / 10).join(' '); });
      const ou = () => p.evaluate(() => { const T = GG.sim.test, P = T.jeu().P, a = P.a, L = P.limites; return { phase: P.phase, cause: P.cause, dedans: Math.round(Math.min(a.x - L.x0, L.x1 - a.x, a.z - L.z0, L.z1 - a.z)), y: Math.round(a.y), auSol: a.auSol, cartes: document.querySelectorAll('.sim-panneau').length, rideau: !!document.querySelector('.av-ellipse.on'), bord: !!document.querySelector('.av-hud') && getComputedStyle(document.querySelector('.av-hud')).display !== 'none' }; });
      s = await dehors(); await p.waitForSelector('.av-choc');
      const pl0 = await place(), n1 = await compte(), pl1 = await place(), mots = await p.evaluate(() => ({ dit: document.querySelector('.av-choc p').textContent, b: [...document.querySelectorAll('.av-choc button')].map(b => { const z = b.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(); return [b.textContent, Math.round(Math.min(z.right - t.right, t.left - z.left))]; }) }));
      check('sorti de la région en réaliste : une carte, une seule, et le jeu répond', s.phase === 'fini' && s.cause === 'Vous avez quitté la région' && n1.every(n => n === 1), [s, n1]);
      check('… elle propose de faire demi-tour, et chaque mot tient dans son bouton', mots.b[0][0] === 'Faire demi-tour' && mots.b.length >= 3 && mots.b.every(b => b[1] >= 4) && /le vol continue/.test(mots.dit), mots);
      check('… pendant qu’elle est là, l’avion attend et le film s’arrête : rien ne vole sans pilote derrière elle', pl0 === pl1, [pl0, pl1]);
      await p.evaluate(() => GG.sim.test.jeu().e.pause(true)); await attends(500);
      const caches = await p.evaluate(() => ['.sim-cmd', '.av-hud', '.sk'].map(q => getComputedStyle(document.querySelector(q)).opacity)); await p.evaluate(() => GG.sim.test.jeu().e.pause(false));
      check('… et le jeu en pause derrière elle ne fait pas reparaître les commandes', caches.every(q => +q === 0), caches);
      await p.evaluate(() => { const l = window.__mots = []; new MutationObserver(() => ['.av-toast.neuf', '.av-ellipse.on'].forEach(s => { const e = document.querySelector(s), m = e && e.textContent.trim(); if (m && l.indexOf(m) < 0) l.push(m); })).observe(document.getElementById('sim-plein'), { subtree: true, childList: true, characterData: true, attributes: true }); });
      await tape('.av-choc [data-a="revenir"]'); await p.waitForSelector('.av-choc', { state: 'detached' });
      await p.waitForFunction(() => !document.querySelector('.av-ellipse.on') && !GG.sim.test.jeu().P.evenements.length); const dits = await p.evaluate(() => window.__mots);
      check('… un rideau l’annonce, et rien ne parle de « dernier passage »', dits.some(m => /Demi-tour, cap sur la côte/.test(m)) && !dits.some(m => /dernier passage/.test(m)), dits);
      check('… il pilotait au poste : il y est encore ; et le rideau qui s’efface laisse passer les doigts', (await etat()).camera === 'pilote' && await p.evaluate(() => getComputedStyle(document.querySelector('.av-ellipse')).pointerEvents) === 'none', (await etat()).camera);
      await p.evaluate(() => GG.sim.test.avancer(2, true)); s = await ou();
      check('« Faire demi-tour » : de retour dans la zone, en vol, à la même altitude, sans carte à l’écran', s.phase === 'vol' && !s.cause && s.dedans > 2500 && Math.abs(s.y - 2400) < 150 && !s.cartes && !s.rideau && s.bord, s);
      /* sorti trop vite : le mélangeur fait sonner le claquoir pour l’alarme OU pour la survitesse de l’avion, les deux se regardent. Et un doigt qui pilotait se pose
         sur « Recommencer » à l’instant où la carte s’ouvre : le vol n’est pas jeté pour autant */
      await p.evaluate(() => {
        const j = GG.sim.test.jeu(), f = j.son.maj, l = window.__claque = []; j.son.maj = function (x) { if (document.querySelector('.av-choc')) l.push([x.vol.survitesse > 0, (x.survitesse == null ? x.vol.survitesse : x.survitesse) > 0 || x.alarme === 'survitesse']); return f.apply(this, arguments); };
        const o = new MutationObserver(() => { const b = document.querySelector('.av-choc [data-a="recommencer"]'); if (!b) return; o.disconnect(); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); window.__pose = !!document.querySelector('.av-choc') && j.P.phase === 'fini'; }); o.observe(document.getElementById('sim-plein'), { subtree: true, childList: true });
      });
      await dehors(230); await p.waitForFunction(() => window.__pose !== undefined); const tient = await p.evaluate(() => window.__pose); check('un doigt posé à l’instant où la carte s’ouvre ne jette pas le vol', tient); if (!tient) await dehors(230);
      await p.waitForSelector('.av-choc'); await compte(); const cl = await p.evaluate(() => window.__claque), rapide = cl.filter(c => c[0]).length, sonne = cl.filter(c => c[1]).length;
      check('sorti trop vite : sous la carte, le claquoir de survitesse se tait', rapide > 0 && !sonne, rapide + ' images trop vite, ' + sonne + ' où il sonne, sur ' + cl.length);
      await tape('.av-choc [data-a="recommencer"]'); await p.waitForTimeout(500); s = await ou();
      check('« Recommencer » repart du début, sans laisser de carte derrière lui', s.phase === 'vol' && !s.cartes && s.dedans > 5000, s);
      await sansEurope(false); await p.evaluate(() => { GG.sim.test.commander(null); GG.sim.test.jeu().P.assister(true); });
    }
    await p.evaluate(() => { window.__rendue = 0; (r => { const f = r.forceContextLoss; r.forceContextLoss = function () { window.__rendue = r.domElement.width; return f.apply(this, arguments); }; })(GG.sim.test.jeu().e.renderer); });
    await tape('.sim-cmd [data-id="pause"]');
    await p.locator('.av-pause [data-a="quitter"]').click();
    await ferme();
    const rendue = await p.evaluate(() => window.__rendue); check('en partant, l’image est réduite à un point avant d’être rendue (sinon l’iPhone la garde en mémoire)', rendue === 1, rendue);
    await attends(200); check('… et le téléphone peut s’éteindre : plus aucun verrou de veille', await p.evaluate(() => window.__allume === 0), await p.evaluate(() => window.__allume));
    await p.waitForSelector('[data-a="onglet"][data-v="libre"]');
    if (!await p.locator('[data-a="libre"]').count()) await p.click('[data-a="onglet"][data-v="libre"]');
  }
  f = await fuites();
  check('après tous ces vols, aucun écran ni toile ne reste', f.toiles === toilesAvant && f.sim === 0 && !f.actuel, f);
  await browser.close();
  console.log('(' + Math.round((Date.now() - debut) / 1000) + ' s)');
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nCiel d’Azur (navigateur) OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
