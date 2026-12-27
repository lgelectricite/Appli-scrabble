/*
 * « Corniche » dans un vrai navigateur : la tuile de l’accueil, un téléchargement coupé puis repris, la mission 1 du départ au bilan, au volant
 * incliné puis conduite par le conducteur automatique, la pause, la relance, le jeu sans réseau, la place gardée en quittant, le fantôme, l’autocollant
 * gagné, la balade, et le passage de l’avion à la voiture et retour sans rien laisser derrière soi.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_voiture.js        (GG_CAPTURES=dossier pour garder des images)
 *
 * Le WebGL est logiciel (SwiftShader) : l’image est petite, en « Éco », et le temps de la route est avancé par GG.sim.test, sans dessiner.
 * La partie jouée est bien la vraie, avec les vrais fichiers de data/ et leur vrai index. Rien ne sort de la machine : la météo est jouée par le test.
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

/* dans la page : le téléphone tenu en paysage, haut à gauche, couché de T degrés ; R : volant tourné à droite. Comme Safari, il ne dit rien de sa connexion */
function telephone() {
  Object.defineProperty(Navigator.prototype, 'connection', { get: () => undefined, configurable: true });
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
/* dans la page : une oreille à la sortie du son. ENTEND() : le niveau efficace du dernier sixième de seconde (1 : le plus fort possible).
   BRUITS : ce que le jeu fait jouer, [nom, ce qu’on lui a répondu], et 'demarrer' avec le temps que met le moteur à prendre */
function oreille() {
  window.BRUITS = [];
  const guet = setInterval(() => {
    const S = window.GG && GG.sim && GG.sim.sons; if (!S || !S.creer) return; clearInterval(guet); const creer = S.creer;
    S.creer = function () { const s = creer.apply(S, arguments); ['jouer', 'demarrer'].forEach(k => { const f = s[k]; s[k] = function (a) { const r = f.apply(s, arguments); BRUITS.push([k === 'jouer' ? a : k, r]); return r; }; }); return s; };
  }, 10);
  if (!window.AudioContext || !window.ConstantSourceNode) return;
  const relie = AudioNode.prototype.connect; let micro = null;
  AudioNode.prototype.connect = function (d) {
    if (!(d instanceof AudioDestinationNode) || this.context instanceof OfflineAudioContext) return relie.apply(this, arguments);
    const c = this.context; if (!c.oreille) { const zero = new ConstantSourceNode(c, { offset: 0 }); c.oreille = new AnalyserNode(c, { fftSize: 8192 }); relie.call(zero, c.oreille); zero.start(); relie.call(c.oreille, d); }
    micro = c.oreille; return relie.call(this, micro);
  };
  window.ENTEND = () => { if (!micro || micro.context.state !== 'running') return 0; const d = new Float32Array(8192); micro.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length); };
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
  p.setDefaultTimeout(180000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console: ' + m.text().slice(0, 300)); } });
  await p.addInitScript(telephone); await p.addInitScript(oreille); await p.addInitScript(require(path.join(OUTILS, 'memoire-safari.js')));
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 667, height: 331, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });

  /* ---------- le réseau, tenu par le test ---------- */
  const net = { coupe: false, apres: Infinity, vus: {}, n: 0, tard: null };          // tard : une promesse que les bruits attendent avant de venir
  await ctx.route('**/data/corniche/**', async route => {
    const u = route.request().url().split('?')[0], nom = u.split('/data/corniche/')[1];
    if (net.coupe || net.n >= net.apres) { await route.abort('internetdisconnected'); return; }
    if (net.tard && /-sons\.bin$/.test(nom)) await net.tard;
    if (nom !== 'corniche.json') { net.n++; net.vus[nom] = (net.vus[nom] || 0) + 1; }
    await route.continue();
  });
  /* aucun service extérieur : le relevé de Nice est inventé ici, tout le reste est refusé */
  const dehors = [];
  await ctx.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && /^https?:$/.test(u.protocol), async route => {
    const u = route.request().url(); dehors.push(u.split('?')[0]);
    if (!/^https:\/\/api\.open-meteo\.com\//.test(u)) { await route.abort(); return; }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { time: '2026-12-23T09:15', interval: 900, temperature_2m: 11.4, relative_humidity_2m: 88, precipitation: 0.6, weather_code: 63, cloud_cover: 96, wind_speed_10m: 5, wind_direction_10m: 90, wind_gusts_10m: 7 }, hourly: { visibility: [9000], cloud_cover_low: [90], cloud_cover_mid: [80], cloud_cover_high: [20], freezing_level_height: [1900] } }) });
  });

  /* ---------- outils ---------- */
  const etat = () => p.evaluate(() => GG.sim.test.etat());
  const avance = s => p.evaluate(n => GG.sim.test.avancer(n, true), s);
  const phase = n => p.waitForFunction(x => { const e = GG.sim.test && GG.sim.test.etat && GG.sim.test.etat(); return e && e.phase === x; }, n);
  const milieu = async sel => { const b = await p.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, l: b.width, h: b.height }; };
  const doigts = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q.x, y: q.y, id: q.id === undefined ? i : q.id, radiusX: 8, radiusY: 8, force: 1 })) });
  const tape = async sel => { const q = await milieu(sel); await doigts('touchStart', [q]); await attends(70); await doigts('touchEnd', []); };
  /* Une machine chargée met parfois plusieurs secondes à dessiner une image, et le jeu reprend alors le « tout droit », comme après un chargement. Pendant que la
     main bouge, on ne dessine donc pas ; capteur, neutre, filtre et direction restent les vrais */
  const dessine = oui => p.evaluate(v => { const j = GG.sim.test.jeu(), r = j.e.renderer; r.vrai = r.vrai || r.render; r.render = v ? r.vrai : () => {}; if (v) j.dessiner(0); }, oui);
  const main = R => p.evaluate(x => { window.MAIN.R = x; }, R);
  const droit = async () => { await main(0); await attends(300); await p.waitForFunction(() => GG.sim.test.jeu().cmd.inclinaison.centrer(), null, { polling: 100 }); };
  const image = async nom => { if (process.env.GG_CAPTURES) await p.screenshot({ path: path.join(process.env.GG_CAPTURES, 'voiture-' + nom + '.png') }); };
  const couleurs = () => p.evaluate(() => {
    const j = GG.sim.test.jeu(); j.dessiner(0);
    const g = j.e.renderer.getContext(), l = g.drawingBufferWidth, h = g.drawingBufferHeight, t = new Uint8Array(l * h * 4), vus = new Set();
    g.readPixels(0, 0, l, h, g.RGBA, g.UNSIGNED_BYTE, t);
    for (let i = 0; i < t.length; i += 4 * 37) vus.add((t[i] >> 3) << 10 | (t[i + 1] >> 3) << 5 | t[i + 2] >> 3);
    return vus.size;
  });
  /* ce que l’iPhone réserverait à chaque image (tests/outils/memoire-safari.js) : la version 66 y réservait plus d’un gigaoctet, et Safari fermait la page */
  const parImage = () => p.evaluate(() => { const j = GG.sim.test.jeu(), S = window.__safari; S.clore(); S.vider(); for (let i = 0; i < 8; i++) { GG.sim.test.avancer(0.4, true); j.dessiner(1 / 30); S.clore(); } return S.lis(); });
  const leger = m => m.images >= 8 && m.reecrit < 20 && m.copies < 8, enMo = m => m.reecrit + ' Mo d’indices et ' + m.copies + ' Mo de copies au pire';
  const fuites = () => p.evaluate(() => ({ toiles: document.querySelectorAll('canvas').length, sim: document.querySelectorAll('#sim-plein, .sim-voile, .sim-panneau, .av-hud, .vj-hud, .vj-essai, .vj-noir').length, actuel: !!(GG.sim.ecran.actuel && GG.sim.ecran.actuel()) }));
  const propre = (f, t) => f.toiles === t && f.sim === 0 && !f.actuel;
  const ferme = () => p.waitForFunction(() => !document.getElementById('sim-plein') && !(GG.sim.test && GG.sim.test.etat && GG.sim.test.etat()));
  /* comme un joueur : la pause, puis « Quitter » (l’avion et la voiture ont le même bouton) */
  /* (la page appuie elle-même : une poignée de Playwright sur ce bouton garderait toute la partie en mémoire, et la mesure plus bas serait fausse) */
  const quitte = async () => { await tape('.sim-cmd [data-id="pause"]'); await p.locator('[data-a="quitter"]').waitFor(); await p.evaluate(() => { document.querySelector('[data-a="quitter"]').click(); }); await ferme(); };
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
  /* incliné ou au doigt, gaucher ou droitier, avec ou sans pédale de gaz, au volant ou de près : panneaux, boutons et pédales ne se recouvrent jamais */
  /* cas : 'voix', 'message' ou les deux, avec les phrases les plus longues ; sur un écran étroit, l’une s’efface devant l’autre. « bulle » : le mot posé près du frein, « palettes » : la boîte manuelle, « postale » : la carte postale d’un belvédère */
  const tenues = cas => p.evaluate(async cas => {
    const j = GG.sim.test.jeu(), R = [], mot = j.H.toast, geste = j.H.geste; j.H.toast = () => false; j.H.geste = () => {};      /* pendant la mesure, le jeu ne glisse pas un message à lui */
    const met = (i, g, a, v) => { j.R.inclinaison = i; j.R.gaucher = g; j.P.regl.autoGaz = a; j.cmd.regler({ inclinaison: i, gaucher: g }); j.cmd.pedale('gaz', !a); j.K.choisir(v); j.H.place(); j.dessiner(0); };
    const voit = x => { for (let y = x; y && y.id !== 'sim-plein'; y = y.parentElement) { const s = getComputedStyle(y); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) return false; } return true; };
    await window.DeviceOrientationEvent.requestPermission();
    for (const i of [true, false]) for (const g of [false, true]) for (const a of [false, true]) for (const v of ['conducteur', 'proche']) {
      met(i, g, a, v); j.H.vider(); if (/voix/.test(cas)) j.H.voix('Marcel', 'De la gare, un sentier grimpe jusqu’au village. Nietzsche y montait à pied, et il dit y avoir composé un morceau de son Zarathoustra. Moi, j’y perdais surtout mon souffle.');
      j.H.maj(0.11); geste(/bulle/.test(cas) ? 'frein' : a ? '' : 'gaz', /bulle/.test(cas) ? 'Appuyez de nouveau\u00a0: elle recule' : a ? '' : 'Appuyez pour avancer'); if (/palettes/.test(cas)) { j.cmd.montrer('monter', !a); j.cmd.montrer('descendre', !a); j.H.classe('palettes', !a); } if (/message/.test(cas)) mot('Les freins chauffent\u00a0: rétrogradez, ou relâchez un peu', 'mal');
      if (/postale/.test(cas)) { geste('', ''); j.H.postale(j.e.canvas, 'le cap Ferrat, de l’autre côté de l’eau'); }
      await new Promise(ok => setTimeout(ok, /postale/.test(cas) ? 700 : 420)); document.querySelector('.vj-vite b').textContent = '108';
      const L = [...document.querySelectorAll('.vj-carte, .vj-carte-postale.on, .vj-voix.on, .vj-toast, .vj-vite, .vj-plan.on, .vj-jauges > div, .vj-geste.on span, .sim-cmd .sim-rond, .sim-cmd .sim-pedale')].filter(voit).map(x => ({ n: x.dataset.id || x.className || (x.closest('.vj-geste') ? 'bulle' : 'jauge'), b: x.getBoundingClientRect() })).filter(x => x.b.width);
      L.forEach((c, n) => L.slice(n + 1).forEach(d => {
        const l = Math.min(c.b.right, d.b.right) - Math.max(c.b.left, d.b.left), h = Math.min(c.b.bottom, d.b.bottom) - Math.max(c.b.top, d.b.top);
        if (l > 2 && h > 2) R.push([innerWidth, cas, i ? 'incliné' : 'au doigt', g ? 'gaucher' : 'droitier', a ? 'sans gaz' : 'gaz', v, ':', c.n, '/', d.n, Math.round(l) + '×' + Math.round(h)].join(' '));
      }));
    }
    j.H.toast = mot; j.H.geste = geste; geste('', ''); j.H.vider(); met(false, false, false, 'conducteur'); return R;
  }, cas);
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
    await p.waitForFunction(() => !!(document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein'))); // un booléen : une poignée sur l’écran garderait toute la partie en mémoire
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

  /* « Démarrer » puis « Retour » aussitôt : le calcul du poids finit après, et n’ouvre plus rien */
  await p.evaluate(() => { document.querySelector('[data-a="demarrer"]').click(); document.querySelector('[data-a="retour"]').click(); });
  await attends(1500); check('revenir en arrière annule un départ pas encore ouvert', await p.locator('.co-carte').count() === 1 && await p.locator('.co-prep, #sim-plein').count() === 0);
  await p.click('.co-mission[data-v="cles"]'); await p.waitForSelector('[data-a="demarrer"]');

  /* une nouvelle version de l’appli s’est installée pendant qu’on lisait la fiche (GG.recharger, js/app.js ; tout le chemin, service worker compris, est dans test_maj.js) */
  if (await p.evaluate(() => { window.marque = 1; GG.versionNeuve = true; return !!GG.recharger; })) {
    await p.locator('[data-a="demarrer"]').last().click();
    await p.waitForFunction(() => !window.marque && document.querySelector('#screen-mini.active [data-a="demarrer"]')); await attends(1200);
    const ici = await p.evaluate(() => { const v = GG.byId.voiture._vue(); return { vue: v.vue, mission: v.mission && v.mission.id, dit: /Nouvelle version installée/.test(document.body.innerText), reste: sessionStorage.getItem('gg-reprise') || sessionStorage.getItem('gg-voiture-ou') || 0, neuve: !!GG.versionNeuve }; });
    check('une nouvelle version attendait : « Démarrer » la prend d’abord, et l’on revient sur la même fiche', ici.vue === 'fiche' && ici.mission === 'cles' && ici.dit && ici.reste === 0 && !ici.neuve && net.n === 0, [ici, net.n]);
  } else { console.log('  --  (GG.recharger absent de js/app.js : arbre d’avant la version 64)'); await p.evaluate(() => { delete GG.versionNeuve; }); }

  /* ---------- le téléchargement, coupé puis repris ---------- */
  console.log('--- Le téléchargement ---');
  net.apres = 9;
  await p.locator('[data-a="demarrer"]').last().click(); await p.waitForSelector('[data-a="telecharger"]');
  const prep = await p.locator('.co-prep').textContent();
  check('le poids est dit avant de télécharger, et rien n’est encore pris', /Télécharger \(1[0-7]\u00a0Mo\)/.test(prep) && /jamais en conduisant/.test(prep) && net.n === 0, [prep, net.n]);
  await image('avant'); await p.click('[data-a="telecharger"]');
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
  await dessine(false); await droit();
  const pas = () => p.locator('.vj-essai-pas .ok').count();
  /* que la machine se fige plus de 2,5 s pendant que la main bouge, et le jeu, comme après une pause, reprend le « tout droit » là où elle est : comme un joueur, on se remet droit et l’on recommence */
  const suit = async (R, n) => { for (let i = 0; i < 3; i++) { if (i) await droit(); await main(R); if (await p.waitForFunction(k => document.querySelectorAll('.vj-essai-pas .ok').length >= k, n, { timeout: 10000, polling: 100 }).then(() => true, () => false)) break; } return pas(); };
  check('pencher à droite touche le premier cône', await suit(32, 1) === 1);
  check('à gauche, le deuxième', await suit(-34, 2) === 2);
  check('à droite, plus loin, le troisième', await suit(46, 3) === 3);
  await droit();
  await p.locator('.vj-essai .sim-btn').click(); await phase('route'); await dessine(true);
  let s = await etat();
  check('la voiture attend au départ, dans sa voie, en inclinant', s.mission === 'cles' && s.voiture === 'pitchoun' && s.inclinaison && s.surRoute && s.etape === 0, s);
  check('la prise en main ne revient pas', await p.evaluate(() => JSON.parse(localStorage.getItem('gg-voiture')).reglages.essaiFait === true));

  /* ---------- la mission 1 ---------- */
  console.log('--- Les clés ---');
  let n = await couleurs(); check('l’image n’est pas vide (' + n + ' teintes)', n > 60, n);
  n = await parImage(); check('sur un iPhone, chaque image réserve peu (' + enMo(n) + ')', leger(n), n);
  /* les arbres viennent du décor commun avec l’avion, qui ne connaît pas les routes : la voiture lui dit où ne pas planter (js/sim/voiture-paysage.js, chaussees) */
  n = await p.evaluate(() => {
    const j = GG.sim.test.jeu(), R = j.P.route, v = j.P.v, q = R.nouveau(), l = { arbres: 0, sur: [] };
    j.T.m.decor.atelier.arbres.morceaux(v.x - 2600, v.z - 2600, v.x + 2600, v.z + 2600, (g, X, Z) => { const a = g.attributes.iA.array; for (let i = 0; i < g.instanceCount * 4; i += 4) { const x = X + a[i] / 64, z = Z + a[i + 1] / 64; l.arbres++; if (R.proche(x, z, undefined, q) && q.dist < Math.abs(q.d) + 1 && q.d > -q.lg && q.d < q.ld && !R.troncon(q.t).tunnel) l.sur.push([Math.round(x), Math.round(z)]); } });
    return l;
  });
  check('aucun arbre au milieu d’une route (' + n.arbres + ' regardés)', n.arbres > 2000 && n.sur.length === 0, [n.arbres, n.sur.length, n.sur.slice(0, 5)]);
  check('en place : gaz, frein, pause, vitesse, consigne', await p.locator('.sim-pedale.gaz').count() === 1 && await p.locator('.sim-pedale.frein').count() === 1 && await p.locator('.sim-cmd [data-id="pause"]').count() === 1 && /\d/.test(await p.locator('.vj-vite b').textContent()) && (await p.locator('.vj-consigne').textContent()).length > 8);
  const gaz = await milieu('.sim-pedale.gaz');
  await doigts('touchStart', [{ x: gaz.x, y: gaz.y + 20 }]); await attends(250); await doigts('touchMove', [{ x: gaz.x, y: gaz.y - 50 }]); await attends(250); s = await avance(3);
  check('le pouce sur les gaz : elle part', s.vitesse > 3, s.vitesse);
  await dessine(false); await droit(); const d0 = (await etat()).d; await main(20);
  /* l’image se redresse à la première vraie image qui suit le geste, pas dans le temps avancé par le test : on l’attend, si lente que soit la machine */
  await p.waitForFunction(() => GG.sim.test.jeu().cmd.inclinaison.lire(0).roulis > 0.2 && Math.abs(GG.sim.test.etat().horizon) > 3, null, { polling: 50, timeout: 60000 }).catch(() => { /* le contrôle le dira */ }); s = await avance(1.2);
  check('le téléphone penché à droite : elle va à droite (' + (s.d - d0).toFixed(2) + ' m), et l’image reste droite', s.d - d0 > 0.35 && Math.abs(s.horizon) > 3, { avant: d0, apres: s.d, horizon: s.horizon });
  await doigts('touchEnd', []); await main(0); await attends(300);
  /* regarder autour : un vrai glissement ; un pouce posé sur l’image, qui roule un peu puis revient à sa place, a remis la vue droit devant */
  { const l = []; await doigts('touchStart', [{ x: 330, y: 130 }]);
    for (const x of [7, -6, 40, 70, 30, 5, -8]) { await doigts('touchMove', [{ x: 330 + x, y: 130 }]); await attends(40); l.push(await p.evaluate(() => { const K = GG.sim.test.jeu().K; return [+K.regard.x.toFixed(4), K.tient]; })); } await doigts('touchEnd', []);
    check('un doigt qui glisse sur l’image fait regarder autour ; un pouce posé, qui revient à sa place, laisse la vue droit devant', l[1][0] === 0 && !l[1][1] && l[3][0] < -0.3 && l[3][1] && Math.abs(l[6][0]) < 1e-3 && !l[6][1], l); }
  await dessine(true); await image('route');
  let l = await lisible(); check('textes ≥ 14 px, entiers ; touches ≥ 48 px', l.length === 0, l);

  /* ---------- la pause ---------- */
  console.log('--- Pause, réglages, relance ---');
  await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause');
  const t1 = (await etat()).temps; await attends(500); s = await etat();
  check('la pause arrête le temps', s.pause && s.temps === t1, [t1, s.temps]); await image('pause');
  l = await lisible(); check('le panneau de pause est lisible', l.length === 0, l);
  /* ce qu’un réglage change s’écrit sous sa ligne, là où l’on vient de toucher, et se voit sans faire défiler */
  { const e = [];
    for (const a of ['niveau:normal', 'niveau:assiste', 'auto:oui', 'qualite:eco', 'main:doigt', 'main:incline']) {
      const avant = await p.locator('.vj-pause .av-note').textContent(); await p.locator('.vj-pause [data-a="' + a + '"]').click(); await p.waitForFunction(t => document.querySelector('.vj-pause .av-note').textContent !== t, avant);
      e.push(await p.evaluate(a => { const n = document.querySelector('.vj-pause .av-note'), b = n.getBoundingClientRect(), l = document.querySelector('.vj-pause [data-a="' + a + '"]').closest('.av-regle').getBoundingClientRect(), f = document.querySelector('.vj-pause').getBoundingClientRect(); return [a, Math.round(b.top - l.bottom), b.height > 12 && b.top >= Math.max(0, f.top) && b.bottom <= Math.min(innerHeight, f.bottom), n.textContent]; }, a));
    }
    check('l’explication d’un réglage se lit sous la ligne touchée', e.every(x => x[1] >= 0 && x[1] < 14 && x[2] && x[3].length > 20), e); await image('pause-note'); }
  await p.locator('.vj-pause [data-a="auto:oui"]').click(); await p.locator('.vj-pause [data-a="vue:proche"]').click();
  check('réglages gardés', await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('gg-voiture')).reglages; return r.autoGaz === true && r.vue === 'proche'; }));
  await p.locator('.vj-pause [data-a="auto:non"]').click();
  await p.locator('.vj-pause [data-a="reprendre"]').click(); await p.waitForSelector('.vj-pause', { state: 'detached' });
  await p.waitForFunction(t => GG.sim.test.etat().temps > t, t1); s = await etat(); check('on reprend, vue de près', s.camera === 'proche' && !s.pause, s.camera);
  /* les messages courts (js/sim/messages.js) : une seule ligne, en haut, jamais empilée ni répétée */
  await p.evaluate(() => { window.DITS = []; const t = document.querySelector('.vj-toast'), h = document.querySelector('.vj-hud'); new MutationObserver(() => { if (h.classList.contains('message')) DITS.push(t.textContent); }).observe(t, { childList: true }); });
  const ligne = () => p.evaluate(() => { const l = document.querySelector('.vj-toasts'), b = l.firstElementChild.getBoundingClientRect(); return { dits: DITS.slice(), n: l.children.length, bas: b.bottom / innerHeight, vue: GG.sim.test.etat().camera }; });
  for (let i = 0; i < 4; i++) { await tape('.sim-cmd [data-id="camera"]'); await attends(150); }
  await p.waitForFunction(() => GG.sim.test.etat().camera === 'proche'); let mots = await ligne();
  check('quatre touches sur « Vue » : une seule ligne, en haut, et c’est la dernière vue (' + mots.dits.join(', ') + ')', mots.n === 1 && mots.bas < 0.5 && mots.dits.length <= 4 && mots.dits[mots.dits.length - 1] === 'Derrière', mots);
  for (let i = 0; i < 6; i++) { await p.evaluate(() => { GG.sim.test.jeu().P.evenements.push({ t: 'trottoir' }); }); await avance(0.1); await attends(600); }
  mots = await ligne(); check('six fois le même conseil : on ne le lit qu’une', mots.dits.filter(t => /trottoir/.test(t)).length === 1, mots.dits);
  await seul('moyen'); await avance(20); const qa = (await etat()).q;
  await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause'); await p.locator('.vj-pause [data-a="recommencer"]').click(); await attends(500);
  s = await etat(); check('recommencer : au départ, compteur à zéro', qa > 60 && s.q < 15 && s.temps < 5 && s.phase === 'route' && !s.pause, [qa, s.q, s.temps]);
  await p.evaluate(() => GG.sim.test.jeu().P.replacer('joueur')); s = await avance(2); check('remettre sur la route', s.remises === 1 && s.surRoute, [s.remises, s.surRoute]);

  /* ---------- le bilan ---------- */
  console.log('--- Jusqu’au bilan ---');
  /* la vraie boucle remplit la carte et l’écran de bord ; ici, sans dessiner, et la voiture arrêtée le temps que les deux se mettent à jour */
  { const e = await p.evaluate(() => { const j = GG.sim.test.jeu(), P = j.P, pas = P.pas, ren = j.e.renderer, rendu = ren.render, l = []; ren.render = () => {};
      for (let k = 0; k < 10; k++) { GG.sim.test.avancer(4, true); P.pas = () => {}; for (let i = 0; i < 12; i++) j.image(1 / 30); P.pas = pas; const t = document.querySelector('.vj-ou b').textContent, n = parseFloat(t.replace(',', '.')); l.push([t, /km/.test(t) ? Math.round(n * 1000) : n || 0, j.dire.carte.distance]); }
      ren.render = rendu; return l; });
    check('l’écran de bord dit la distance de la carte, tout au long de la route (' + e.map(x => x[0]).join(', ') + ')', new Set(e.map(x => x[0])).size > 4 && e.every(x => x[1] === x[2]), e); }
  await avance(260); s = await etat();
  check('le conducteur automatique la mène au belvédère', s.phase === 'fin' && s.issue === 'gagne' && s.chocs === 0, { phase: s.phase, issue: s.issue, chocs: s.chocs, q: s.q });
  await p.waitForSelector('.vj-fin'); await attends(1500); await image('bilan'); l = await lisible();
  check('le bilan : étoiles, points, mot de Marcel, lisible', await p.locator('.vj-fin .av-etoiles .ok').count() >= 2 && await p.locator('.vj-mot').count() === 1 && l.length === 0, l);
  /* elle est garée, contact coupé : le moteur se tait sous le bilan */
  { await p.waitForFunction(() => !GG.sim.test.jeu() || !GG.sim.test.jeu().son || GG.sim.test.jeu().etat.tFin > 9, null, { timeout: 60000 }).catch(() => {}); const b = await p.evaluate(() => { const j = GG.sim.test.jeu(); return { vrai: j.son.stats().vrai, tFin: j.etat.tFin, vitesse: j.P.v.vitesse, niveau: window.ENTEND() }; }); console.log('       au bilan : ' + JSON.stringify(b)); check('garée devant le bilan, son moteur s’est arrêté', b.niveau < 0.002, b); }
  check('les étoiles sont déjà gardées', await p.evaluate(() => { const m = JSON.parse(localStorage.getItem('gg-voiture')).m.cles; return m && m.e.filter(Boolean).length >= 2; }));
  await p.locator('.vj-fin [data-a="quitter"]').click(); await ferme();
  let f = await fuites(); check('retour à la carte, rien ne reste', propre(f, toiles), f);

  /* ---------- sans réseau ---------- */
  console.log('--- Sans réseau ---');
  net.coupe = true; net.n = 0;
  await VOITURE({ reglages: { vue: 'conducteur' } }); await choisis('cles'); await demarre(); await phase('route'); n = await couleurs(); s = await etat();
  /* ses vrais bruits viennent aussi du téléphone ; et si Safari reprend la mémoire graphique, le moteur ne ronronne pas sous le panneau */
  { const son = () => p.evaluate(() => { const j = GG.sim.test.jeu(); return { vrai: !!j && j.son.stats().vrai, niveau: window.ENTEND() }; });
    await dessine(false); await attends(3000); let b = await son(); check('hors ligne, le moteur enregistré de la Pitchoun tourne au ralenti', b.vrai && b.niveau > 0.004, b);
    b = await p.evaluate(() => BRUITS.filter(x => x[0] === 'demarrer')); check('elle a démarré avec son vrai démarreur : plus d’une seconde avant que le moteur prenne', b.length === 1 && b[0][1] > 1 && b[0][1] < 5, b);
    await p.evaluate(() => { GG.sim.test.jeu().marque = 1; GG.sim.test.jeu().e.renderer.getContext().getExtension('WEBGL_lose_context').loseContext(); });
    await p.waitForSelector('.sim-panneau'); await attends(1500); b = await son(); check('l’image se coupe : plus un bruit', /L’image s’est coupée/.test(await p.locator('.sim-panneau').textContent()) && b.niveau < 0.0003, b);
    /* la partie se rouvre en entier : près de trois minutes sur une machine chargée */
    await p.locator('.sim-panneau button').first().click(); await p.waitForFunction(() => { const j = GG.sim.test && GG.sim.test.jeu && GG.sim.test.jeu(); return !!j && !j.marque && GG.sim.test.etat().phase === 'route'; }, null, { timeout: 480000 });
    await dessine(false); await attends(3000); b = await son(); check('elle revient, et son vrai moteur avec elle', b.vrai && b.niveau > 0.004, b); await dessine(true); }
  check('la mission repart sans rien demander au réseau (' + n + ' teintes)', s.mission === 'cles' && n > 60 && net.n === 0, [s.mission, n, net.n]);
  /* un habitacle qui n’est jamais arrivé sur ce téléphone : on regarde du capot, pas depuis une caisse vide */
  s = await p.evaluate(() => { const t = GG.sim.test, j = t.jeu(), poste = j.a.poste, l = [t.camera()]; j.a.poste = null; l.push(t.camera('conducteur'), j.K.suivante(), j.K.suivante(), j.K.suivante()); j.a.poste = poste; l.push(t.camera('conducteur')); return l; });
  check('sans habitacle, la vue « Au volant » laisse la place au capot', s.join() === 'conducteur,capot,proche,large,capot,conducteur', s);
  await quitte(); net.coupe = false;

  /* ---------- la place gardée ---------- */
  console.log('--- Quitter, puis reprendre ---');
  { const gardee = () => p.evaluate(() => { const x = JSON.parse(localStorage.getItem('gg-voiture')).reprises.marche; return x ? x.q : -1; });
    await VOITURE({}); await choisis('marche'); await demarre(); await phase('route'); await seul('moyen'); await avance(70);
    await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause'); const q1 = (await etat()).q; await p.locator('.vj-pause [data-a="quitter"]').click(); await ferme();
    await p.waitForSelector('[data-a="demarrer"]'); check('la mission quittée se propose là où l’on était', /Reprendre là où vous étiez/.test(await p.locator('.corniche').textContent()) && Math.abs(await gardee() - q1) < 3, [q1, await gardee()]);
    await demarre(); await phase('route'); s = await etat(); check('… et reprend à l’endroit même (' + Math.round(q1) + ' m, puis ' + Math.round(s.q) + ')', q1 > 200 && Math.abs(s.q - q1) < 6 && s.surRoute, [q1, s.q]); await image('reprise');
    /* repartie du tout début, puis quittée avant le premier passage : l’ancienne place tient toujours, comme le dit la fiche */
    await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause'); await p.locator('.vj-pause [data-a="recommencer"]').click(); await p.locator('.vj-pause [data-a="debut"]').click(); await phase('route'); await avance(4); s = await etat(); await quitte();
    check('repartie du tout début et quittée aussitôt : l’ancienne place est gardée', s.q < 60 && Math.abs(await gardee() - q1) < 3, [s.q, await gardee(), q1]); }

  /* ---------- ses bruits arrivent après le départ ; ses clignotants ---------- */
  console.log('--- Les bruits en retard ---');
  { let lache; net.tard = new Promise(ok => { lache = ok; }); const son = () => p.evaluate(() => { const j = GG.sim.test.jeu(); return { vrai: j.son.stats().vrai, niveau: window.ENTEND() }; });
    await p.evaluate(async () => { for (const n of await caches.keys()) { const c = await caches.open(n); for (const k of await c.keys()) if (/-sons\.bin/.test(k.url)) await c.delete(k); } });
    await VOITURE({ reglages: { vue: 'conducteur' } });
    /* une machine chargée met plus d’une minute à ouvrir la partie, et charge.js renonce à un fichier après trois fois 25 s sans rien recevoir : ici, il patiente */
    await p.evaluate(() => { const f = window.setTimeout; window.setTimeout = (g, d, ...x) => f(g, d === 25000 ? 900000 : d, ...x); });
    await choisis('cles'); await demarre(); await phase('route'); await dessine(false); await attends(1500);
    let b = await son(); check('ses bruits n’arrivent pas : on roule quand même, avec le moteur calculé', !b.vrai && b.niveau > 0.002, b);
    lache(); net.tard = null; await p.waitForFunction(() => GG.sim.test.jeu().son.stats().vrai, null, { timeout: 40000 }).catch(() => {}); await attends(1000);
    b = await son(); check('ils arrivent enfin : elle prend son vrai moteur sans que l’on s’arrête', b.vrai && b.niveau > 0.004, b);
    await p.evaluate(() => { BRUITS.length = 0; const e = GG.sim.test.jeu().etat; e.clign = 'g'; e.tClign = 3; }); await p.waitForFunction(() => BRUITS.some(x => x[0] === 'comodo-fin'), null, { timeout: 60000 }).catch(() => {}); b = await p.evaluate(() => BRUITS.filter(x => /^c(lign|omodo)/.test(x[0])));
    check('le clignotant s’entend de sa place : le levier, tic, tac, et le levier qui revient', b.length > 5 && b[0][0] === 'comodo' && b[1][0] === 'clignotant' && b[2][0] === 'clignotant-fin' && b.some(x => x[0] === 'comodo-fin') && b.every(x => x[1] === true), b);
    await dessine(true); await quitte(); }

  /* ---------- le fantôme ---------- */
  console.log('--- Le fantôme ---');
  await VOITURE({}); await choisis('cones'); await demarre(); await phase('route');
  s = await p.evaluate(() => { const g = GG.sim.test.jeu().P.g; return { etape: g.etape, cones: g.objets.filter(o => o.genre === 'cone' && !o.etat).length, portes: (g.portes || []).length }; });
  check('« Au signal… » : les quarante cônes sont déjà debout', s.cones === 40 && s.portes === 20, s); await attends(700); await image('signal');
  s = await p.evaluate(() => { const c = document.querySelector('.vj-carte'); return [document.querySelector('.vj-hud').className, Math.round(c.getBoundingClientRect().height), c.innerText.trim()]; });
  check('sans flèche ni distance, la carte garde sa consigne ou s’efface : jamais un cadre vide', s[1] === 0 || s[2].length > 5, s);
  await seul('bon'); await avance(170); s = await etat();
  check('le slalom est fini', s.phase === 'fin' && s.issue === 'gagne', { phase: s.phase, issue: s.issue });
  check('le passage est gardé', await p.evaluate(() => { const g = JSON.parse(localStorage.getItem('gg-voiture-fantomes') || '{}').cones; return !!g && g.t > 20 && g.s.length > 500; }));
  await p.waitForSelector('.vj-fin'); await p.locator('.vj-fin [data-a="recommencer"]').click(); await attends(400); await phase('route'); await avance(18);
  await p.waitForFunction(() => /Fantôme|Retard|Avance/.test(document.querySelector('.vj-jauges').textContent), null, { polling: 50, timeout: 60000 }).catch(() => { /* le tableau s’écrit à l’image suivante ; le contrôle dira s’il ne vient pas */ });
  check('au second essai, il roule avec vous', await p.evaluate(() => /Fantôme|Retard|Avance/.test(document.querySelector('.vj-jauges').textContent))); await attends(700); await image('fantome');
  { const e = await p.evaluate(() => { const j = GG.sim.test.jeu(), c = j.P.g.compteurs; return { ecart: j.H.fantome, portes: c.portes + c.ratees }; }); check('… et l’écart avec lui se prend porte par porte (' + e.ecart.toFixed(1) + ' s à la ' + e.portes + 'e porte)', e.portes > 3 && Math.abs(e.ecart) < 5, e); }
  await dessine(false); l = (await tenues('voix')).concat(await tenues('message'));
  const taille = (l, h) => cdp.send('Emulation.setDeviceMetricsOverride', { width: l, height: h, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await taille(844, 390); await p.waitForFunction(() => GG.sim.test.jeu().e.l > 840); l = l.concat(await tenues('voix et message')); await taille(667, 331); await p.waitForFunction(() => GG.sim.test.jeu().e.l < 680);
  /* la dernière étoile du chapitre : l’autocollant se dit au bilan, et l’on va le voir au garage */
  await p.evaluate(() => { const r = GG.byId.voiture._vue().prog; ['sprint', 'dixsept', 'gomme', 'cousin'].forEach(x => { r.m[x].e = [1, 1, 1]; }); r.m.cones.e = [1, 0, 1]; localStorage.setItem('gg-voiture', JSON.stringify(r)); });
  await avance(170); await dessine(true); await p.waitForSelector('.vj-fin .vj-prix'); await attends(1500); await image('prix');
  s = await p.evaluate(() => { const b = document.querySelector('.vj-prix').getBoundingClientRect(), f = document.querySelector('.vj-fin').getBoundingClientRect(); return { texte: document.querySelector('.vj-prix span').textContent, vu: b.top >= Math.max(0, f.top) && b.bottom <= Math.min(innerHeight, f.bottom) }; }); l = l.concat(await lisible());
  check('le chapitre est plein : l’autocollant gagné se dit au bilan', /^Toutes les étoiles du chapitre/.test(s.texte) && s.vu, s);
  await p.locator('.vj-prix [data-a="garage"]').click(); await ferme(); await p.waitForSelector('.co-garage'); s = await p.evaluate(() => { const c = document.querySelector('.co-collants').getBoundingClientRect(); return { gagnes: [...document.querySelectorAll('[data-a="collant"]')].filter(b => !b.hasAttribute('aria-disabled')).map(b => b.dataset.v), vu: c.top >= 0 && c.bottom <= innerHeight, haut: c.top, bas: c.bottom, ecran: innerHeight }; }); check('… et se choisit au garage, ouvert sur les autocollants', s.gagnes.join() === ',sensations' && s.vu, s); await attends(700); await image('garage');
  /* boîte manuelle, de nuit : quatre boutons en haut, deux palettes contre la pédale, et la bulle du frein */
  await VOITURE({ reglages: { niveau: 'normal', boite: 'manuelle' } }); await choisis('lune'); await demarre(); await phase('route'); await dessine(false);
  l = l.concat(await tenues('voix, bulle, palettes')); await taille(844, 390); await p.waitForFunction(() => GG.sim.test.jeu().e.l > 840); l = l.concat(await tenues('message, bulle, palettes'), await tenues('postale, palettes')); await taille(667, 331); await p.waitForFunction(() => GG.sim.test.jeu().e.l < 680);
  l = l.concat(await tenues('postale, palettes'));
  /* entre les encoches : la barre du bas remonte « À main » vers les jauges, les bords resserrent les textes */
  const encoches = (g, b) => p.evaluate(([g, b]) => { const s = document.getElementById('sim-plein').style; for (const [n, v] of [['g', g], ['d', g], ['b', b]]) if (v) s.setProperty('--sa-' + n, v + 'px'); else s.removeProperty('--sa-' + n); }, [g, b]);
  await encoches(59, 21); await taille(852, 393); await p.waitForFunction(() => { const e = GG.sim.test.jeu().e; return e.l > 850 && e.marges.b === 21 && e.marges.g === 59; });
  l = l.concat(await tenues('voix, bulle, palettes'), await tenues('voix et message')); await encoches(0, 0); await taille(667, 331); await p.waitForFunction(() => GG.sim.test.jeu().e.l < 680);
  await dessine(true); check('dans les seize tenues, petit et grand iPhone, avec ou sans encoche : voix, message, carte postale, vitesse, jauges, plan, boutons et pédales ne se recouvrent pas', l.length === 0, l);
  await quitte();

  /* ---------- les véhicules de la mission : ils ne sont pas de la circulation, il faut qu’on les voie quand même ---------- */
  console.log('--- Le cousin devant ---');
  await VOITURE({}); await choisis('cousin'); await demarre(); await phase('route'); await seul('moyen'); await avance(8);
  { const e = await p.evaluate(() => {
      const j = GG.sim.test.jeu(), a = j.P.g.acteurs[0], l = []; for (let i = 0; i < 8; i++) j.image(1 / 30);      /* une image entière : c’est elle qui écrit la carte, « dessiner » seul ne le fait pas */
      j.c2.groupe.children.forEach(m => { const t = m.geometry.attributes.iA; if (t && !/nappe/.test(m.name)) for (let i = 0; i < m.geometry.instanceCount; i++) if (Math.hypot(t.array[4 * i] - a.x, t.array[4 * i + 2] - a.z) < 0.5) l.push([m.name, +(t.array[4 * i + 1] - a.y).toFixed(2)]); });
      return { role: a.role, devant: Math.round(a.q - j.P.q), vu: l, carte: document.querySelector('.vj-ou b').textContent, dit: document.querySelector('.vj-ou span').textContent, jauge: document.querySelector('.vj-jauges').textContent };
    });
    check('la voiture à suivre se voit sur la route, à ' + e.devant + ' m', e.role === 'cousin' && e.devant > 10 && e.devant < 80 && e.vu.length === 1 && Math.abs(e.vu[0][1]) < 0.4, e);
    check('la carte dit l’écart une fois, au mètre, et s’il est bon', /^\d+\u00a0m$/.test(e.carte) && /^(Bonne distance|Trop près|Trop loin)$/.test(e.dit) && /^Bien placé\d+\u00a0%$/.test(e.jauge), e); await image('cousin'); }
  await quitte();

  /* ---------- les pédales et les palettes ---------- */
  console.log('--- Se garer quand on ne fait que tourner ---');
  await VOITURE({ reglages: { autoGaz: true, boite: 'manuelle' } }); await choisis('creneau'); await demarre(); await phase('route');
  const la = () => p.evaluate(() => { const vu = s => [...document.querySelectorAll(s)].some(x => x.getBoundingClientRect().width > 0 && getComputedStyle(x).visibility !== 'hidden'); return { gaz: vu('.sim-pedale.gaz'), plus: vu('.sim-cmd [data-id="monter"]'), moins: vu('.sim-cmd [data-id="descendre"]') }; });
  s = await la(); check('se garer rend la pédale de gaz à qui ne fait que tourner', s.gaz && !s.plus && !s.moins, s);
  f = await etat(); await p.evaluate(() => GG.sim.test.commander(() => ({ direction: 0, gaz: 0.6, freins: 0, freinMain: 0 }))); s = await avance(2); check('… et la voiture lui obéit', Math.hypot(s.x - f.x, s.z - f.z) > 1, [s.x - f.x, s.z - f.z, s.vitesse, s.rapport]);     // sur un parking, pas de « distance sur la route » : on mesure le chemin fait
  await p.evaluate(() => GG.sim.test.commander(null)); await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause');
  await p.locator('.vj-pause [data-a="auto:non"]').click(); await p.locator('.vj-pause [data-a="niveau:normal"]').click(); await p.locator('.vj-pause [data-a="reprendre"]').click(); await p.waitForSelector('.vj-pause', { state: 'detached' });
  await avance(0.2); s = await la(); check('conduite « Normale », boîte manuelle : les deux palettes arrivent en route', s.gaz && s.plus && s.moins, s); await quitte();

  /* ---------- la balade ---------- */
  console.log('--- La balade ---');
  await VOITURE({}); await p.locator('[data-a="onglet"][data-v="libre"]').click(); await p.waitForSelector('[data-a="demarrer"]');
  check('personne n’a été appelé dehors jusqu’ici', dehors.length === 0, dehors);
  await p.locator('[data-a="libre"][data-c="ciel"][data-v="vrai"]').click(); await p.waitForFunction(() => /À Nice/.test((document.querySelector('.co-vrai') || {}).textContent || ''));
  check('« Le vrai » ciel : le menu dit le temps relevé et sa source', /11\u00a0°C, relevé de 9\u00a0h\u00a015\..*Open-Meteo\.com/.test(await p.locator('.co-vrai').textContent()), await p.locator('.co-vrai').textContent());
  await demarre(); await phase('route');
  s = await etat(); check('la route est à vous : aucune consigne, on compte les rues', s.libre && s.surRoute && /rues?/.test(await p.locator('.vj-ou').textContent()), s); await image('balade');
  s = await p.evaluate(() => { const M = GG.sim.test.jeu().P.mission; return M && M.meteo; }); check('« Le vrai » ciel : la partie a reçu le relevé (joué par le test)', s && s.pluie >= 0.4 && s.visibilite < 10000 && dehors.length === 1 && /open-meteo/.test(dehors[0]), [s, dehors]);
  s = await p.evaluate(() => {
    const j = GG.sim.test.jeu(), P = j.P, C = j.K.cam, R = j.e.renderer, rendu = R.render, b = P.belvedere(1e6), vus = [], ecart = (x, y) => Math.abs((x - y + 540) % 360 - 180);
    R.render = (x, c) => { const e = c.matrixWorld.elements; if (c === C) vus.push([Math.atan2(-e[8], e[10]) * 180 / Math.PI, c.position.x - b.x, c.position.y - b.y, c.position.z - b.z]); };
    P.reposer({ x: b.x, y: b.y, z: b.z, cap: b.cap, q: 0 }); for (let i = 0; i < 150 && !P.cartes.length; i++) j.image(1 / 30);
    R.render = rendu; const k = vus.findIndex(v => ecart(v[0], b.vue) < 1 && v[2] > 2.5), n = vus.length;
    return { nom: b.nom, vue: b.vue, route: Math.round(b.cap), carte: vus[k], avant: vus[k - 1], apres: vus[n - 1], revenue: k > 0 && k === n - 2 && ecart(vus[n - 1][0], vus[k - 1][0]) < 5 && Math.hypot(vus[n - 1][1] - vus[k - 1][1], vus[n - 1][3] - vus[k - 1][3]) < 1, images: document.querySelectorAll('.vj-carte-postale canvas').length };
  });
  check('garé devant un belvédère : la carte postale regarde la vue, au-dessus des haies, et la caméra revient où elle était (' + s.nom + ')', s.revenue && s.images === 1, s);
  await tape('.sim-cmd [data-id="pause"]'); await p.waitForSelector('.vj-pause'); await p.locator('.vj-pause [data-a="quitter"]').click(); await ferme();
  f = await fuites(); check('retour à la carte, rien ne reste', propre(f, toiles), f);
  await p.locator('[data-a="libre"][data-c="lieu"][data-v="turbie"]').click(); await p.locator('[data-a="demarrer"]').last().click(); await p.waitForSelector('[data-a="telecharger"]');
  check('partir d’ailleurs : ce qui manque s’annonce avant de se télécharger', /Télécharger \([\d,]+\u00a0Mo\)/.test(await p.locator('[data-a="telecharger"]').textContent()) && await p.locator('#sim-plein').count() === 0, await p.locator('.co-prep').textContent());
  await p.locator('[data-a="retour"]').click(); await p.waitForSelector('[data-a="onglet"]');

  /* ---------- l’avion, la voiture, l’avion ---------- */
  console.log('--- De l’un à l’autre ---');
  const memoire = async () => { await cdp.send('HeapProfiler.collectGarbage'); await attends(300); return p.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : 0); };
  /* par le vrai chemin : le menu ☰ de la page du jeu, « Quitter la partie » */
  let demandes = 0;
  const accueil = async () => { await p.click('#btn-mini-menu'); await p.click('#btn-menu-quit'); await attends(300); if (await p.locator('#overlay-confirm:not(.hidden)').count()) { demandes++; await p.locator('#overlay-confirm button').first().click(); } await p.waitForSelector('.game-tile[data-g="voiture"]:visible'); };
  await accueil(); const mem = [];
  await p.evaluate(() => localStorage.setItem('gg-avion', JSON.stringify({ m: {}, reglages: { qualite: 'eco', commande: 'doigt' }, libre: {}, vus: {} })));
  for (let tour = 0; tour < 2; tour++) {
    await p.click('.game-tile[data-g="voiture"]:visible'); await choisis('cles'); await demarre(); await phase('route'); await avance(3); s = await etat();
    check('voiture, tour ' + (tour + 1), s.mission === 'cles' && s.surRoute, s.mission); await quitte(); await accueil();
    await p.click('.game-tile[data-g="avion"]:visible'); await p.waitForSelector('.az-mission[data-v="envol"]'); await p.click('.az-mission[data-v="envol"]'); await p.waitForSelector('[data-a="decoller"]'); await p.click('[data-a="decoller"]');
    await p.waitForFunction(() => !!(document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein'))); // un booléen : une poignée sur l’écran garderait toute la partie en mémoire
    if (await p.locator('[data-a="telecharger"]').count()) { await p.click('[data-a="telecharger"]'); await p.waitForSelector('[data-a="decoller"]', { timeout: 240000 }); await p.click('[data-a="decoller"]'); }
    await p.waitForFunction(() => GG.sim.test && GG.sim.test.etat && GG.sim.test.etat() && GG.sim.test.etat().avion, null, { timeout: 180000 }); await avance(3); s = await etat();
    check('avion, tour ' + (tour + 1), s.mission === 'envol', s.mission); if (!tour) { n = await parImage(); check('l’avion aussi reste léger à chaque image (' + enMo(n) + ')', leger(n), n); } await quitte(); await accueil(); f = await fuites(); check('rien ne reste', propre(f, toiles), f); mem.push(await memoire());
  }
  /* ---------- rendre la place ---------- */
  console.log('--- La place ---');
  const caches3d = () => p.evaluate(async () => { const n = async k => await caches.has(k) ? (await (await caches.open(k)).keys()).length : 0; return { corniche: await n('gggames-corniche-1'), commun: await n('gggames-3d-1'), etoile: JSON.parse(localStorage.getItem('gg-voiture')).m.cles.e[0] }; });
  await p.click('.game-tile[data-g="voiture"]:visible'); await p.locator('[data-a="onglet"][data-v="reglages"]').click(); const plein = await caches3d();
  await p.locator('[data-a="liberer"]').click(); await p.waitForSelector('[data-a="liberer-oui"]'); check('libérer la place se confirme', plein.corniche > 60 && (await caches3d()).corniche === plein.corniche, plein);
  await p.locator('[data-a="liberer-oui"]').click(); await p.waitForFunction(() => /Aucune route sur ce téléphone/.test(document.querySelector('.corniche').textContent));
  s = await caches3d(); check('la route s’en va ; le décor commun avec l’avion et les étoiles restent', s.corniche === 0 && s.commun === plein.commun && s.commun > 20 && s.etoile === 1, [plein, s]); await accueil();

  check('quitter le menu ne demande rien : il n’y a pas de partie à perdre', demandes === 0, demandes);
  check('la mémoire ne monte pas d’un tour à l’autre (' + mem.join(' puis ') + ' Mo)', mem[1] - mem[0] < 25, mem);

  await browser.close();
  console.log('(' + Math.round((Date.now() - debut) / 1000) + ' s)');
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nCorniche (navigateur) OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
