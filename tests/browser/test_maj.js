/*
 * Mise à jour automatique : l'appli posée sur l'écran d'accueil reste ouverte des jours. On sert une
 * version, puis une plus récente : l'appli la cherche quand on revient dedans (au plus une fois par
 * demi-heure), ne coupe jamais une partie, et se recharge toute seule une fois revenue à l'accueil.
 * Restée dans le menu d'un jeu 3D, elle ne marie pas les fichiers des deux versions : elle se recharge
 * avant de décoller, et revient sur la même mission.
 */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RACINE = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
let failures = 0, version = 1, demandes = 0, vieux = false, coupe = '', lente = 0, coupees = 0, decor = 0, avant = false, muet = false, suivante = 0, sansGarde = false, retient = null, hotel = false, casse = false;
const muettes = [];
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const servir = (q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(RACINE, u === '/' ? 'index.html' : u);
  if (!f.startsWith(RACINE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  if (coupe === '*') { coupees++; q.socket.destroy(); return; }
  if (hotel) { coupees++; r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<h1>Bienvenue à l’hôtel : votre numéro de chambre ?</h1>'); return; }                    // le téléphone se croit en ligne, tout répond, mais ce n’est pas le site
  if (casse && u === '/js/app.js') { r.writeHead(200, { 'Content-Type': 'text/javascript' }); r.end('throw new Error("fichier abîmé");'); return; }                          // une mise à jour qui a mal tourné : l’appli ne démarre plus
  if (retient && retient[u] && !q.retenu) { q.retenu = true; const ms = retient[u]; if (suivante && u === '/js/games/quiz.js') { version = suivante; suivante = 0; } setTimeout(() => servir(q, r), ms); return; }      // une autre version est publiée pendant l’installation de celle-ci
  if (muet && u !== '/index.html') { muettes.push(q.socket); return; }                       // connecté, mais rien ne vient jamais
  if (coupe && u === coupe) { r.writeHead(503); r.end(); return; }
  if (decor && q.headers['x-gg-charge'] && /\.(webp|bin)$/.test(u)) { const ms = decor; setTimeout(() => fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': 'application/octet-stream' }); r.end(d); }), ms); return; }
  if (lente && u === '/index.html') { const d = fs.readFileSync(f), ms = lente; setTimeout(() => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(d); }, ms); return; }
  let d = fs.readFileSync(f);
  /* « vieux » : la page d'avant le garde-fou (versions 62 et 63) */
  if (vieux && u === '/js/sim/charge.js') d = Buffer.from(String(d).replace('if (!GG.versionNeuve ||', 'if (true ||').replace(/^\s*coherent: true,.*$/m, '').replace(/ occupe: function .*? },/, ''));
  /* « avant » : la version d'avant Crampons. Ses fichiers communs ne le connaissent pas, sa réserve n'a pas les siens */
  if (u === '/index.html') d = Buffer.from(String(d).replace('</head>', '<meta name="servie" content="' + version + '"></head>'));
  if (avant && u === '/css/style.css') d = Buffer.from(String(d).replace(/^.*--crampons.*$/m, ''));
  if (avant && u === '/js/sim/charge.js') d = Buffer.from(String(d).replace("quad: ['outils'", "plusTard: ['outils'"));
  if (avant && u === '/sw.js') d = Buffer.from(String(d).replace(/^ *'(css\/games\/quad\.css|js\/sim\/quad-charge\.js|js\/games\/quad\.js)',$/gm, ''));
  if (sansGarde && u === '/sw.js' && version % 2 === 0) { const s = String(d).replace(/^.*la version suivante s'installe déjà.*$/m, ''); if (s === String(d)) throw new Error('la garde de la réserve suivante a changé de nom'); d = Buffer.from(s); }
  if (u === '/sw.js') { demandes++; d = Buffer.from(String(d).replace(/var CACHE = 'gggames-v\d+'/, "var CACHE = 'gggames-v9000" + version + "'")); }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': avant ? 'no-cache' : 'max-age=600' });               // la page d'avant est gardée depuis bien plus de dix minutes
  r.end(d);
}, serveur = http.createServer(servir);
const attends = ms => new Promise(ok => setTimeout(ok, ms));

(async () => {
  await new Promise(ok => serveur.listen(0, ok));
  const url = 'http://localhost:' + serveur.address().port + '/index.html';
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage();
  p.setDefaultTimeout(60000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
  /* waitForFunction n'attend pas une fonction asynchrone (sa promesse passe pour « vrai ») : on interroge la page d'ici, pour de bon */
  const jusqua = async (f, arg) => { for (const fin = Date.now() + 150000; Date.now() < fin; await attends(250)) { try { if (await p.evaluate(f, arg)) return; } catch (e) { /* la page se recharge */ } } throw new Error('attente dépassée : ' + String(f).slice(0, 100)); };
  const enPlace = v => jusqua(async n => { const k = (await caches.keys()).filter(x => /^gggames-v/.test(x)); return k.length === 1 && k[0] === 'gggames-v9000' + n; }, v);
  /* le serveur s'est tu : au moins « mini » demandes vues (vingt secondes au plus), puis plus rien de neuf pendant deux secondes */
  const silence = async (combien, mini) => { const fin = Date.now() + 20000; for (let vu = -1, calme = 0; calme < 8 || combien() < mini && Date.now() < fin; await attends(250)) { calme = vu === combien() ? calme + 1 : 0; vu = combien(); } };
  const marque = () => p.evaluate(() => { window.__marque = true; });
  const memePage = () => p.evaluate(() => window.__marque === true);
  /* on range le téléphone, on le ressort : « minutes » plus tard */
  const revient = minutes => p.evaluate(m => {
    window.__avance = (window.__avance || 0) + m * 60000;
    if (!window.__heure) { window.__heure = Date.now.bind(Date); Date.now = () => window.__heure() + window.__avance; }
    for (const etat of ['hidden', 'visible']) { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => etat }); document.dispatchEvent(new Event('visibilitychange')); }
  }, minutes);
  const rechargee = () => p.waitForFunction(() => window.__marque === undefined && document.querySelector('#screen-home.active'), null, { timeout: 30000 }).then(() => true, () => false);

  await p.goto(url); await enPlace(1);
  await p.reload(); await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  /* la recherche du lancement est partie : on attend que le serveur se taise avant de compter */
  await silence(() => demandes, 3);
  check('version 1 installée, la page est tenue par elle', true);

  let n = demandes;
  if (process.env.GG_SEUL !== 'recharger') { /* GG_SEUL=recharger : seulement « Recharger l’application » */
  if (process.env.GG_SEUL !== 'avion') { /* GG_SEUL=avion : seulement les deux versions mêlées */
  await marque(); await revient(5); await attends(1200);
  check('de retour au bout de cinq minutes : on ne redemande rien', demandes === n, { avant: n, apres: demandes });

  version = 2; n = demandes; await revient(40); await enPlace(2);
  check('de retour plus tard : la nouvelle version est cherchée et installée', demandes > n);
  check('à l’accueil, la page se recharge toute seule', await rechargee());

  /* quelques minutes après une publication, un serveur en retard rend encore l’ancienne version */
  await p.waitForFunction(() => !!navigator.serviceWorker.controller); await marque(); n = demandes;
  version = 1; await revient(40); for (let i = 0; i < 40 && demandes === n; i++) await attends(250); await attends(9000);
  const la = await p.evaluate(async () => (await caches.keys()).filter(x => /^gggames-v/.test(x)));
  check('un serveur en retard rend l’ancienne version : on n’y redescend pas, rien ne se recharge', demandes > n && la.length === 1 && la[0] === 'gggames-v90002' && await memePage(), { demandes: demandes - n, la });

  /* en pleine partie */
  await p.waitForFunction(() => !!navigator.serviceWorker.controller); await marque();
  await p.click('.game-tile[data-g="imposteur"]'); await p.click('#btn-mini-hotseat'); await p.click('#btn-mini-start');
  await p.waitForSelector('#screen-mini.active');
  version = 3; await revient(40); await enPlace(3); await attends(6000);
  check('en pleine partie, rien n’est coupé', await memePage() && await p.locator('#screen-mini.active').count() === 1);
  await p.click('#btn-mini-menu'); await p.click('#btn-menu-quit'); await p.click('#btn-confirm-yes');
  await p.waitForSelector('#screen-home.active'); const t0 = Date.now();
  check('la partie quittée, l’appli se recharge d’elle-même', await rechargee());
  check('… après avoir laissé le temps de lire l’écran', Date.now() - t0 > 1500, Date.now() - t0);

  /* pendant qu’on choisit un jeu, puis une fenêtre ouverte à l’accueil */
  await p.waitForFunction(() => !!navigator.serviceWorker.controller); await marque();
  await p.click('.game-tile[data-g="imposteur"]'); await p.waitForSelector('#btn-mini-hotseat');
  version = 4; await revient(40); await enPlace(4); await attends(1500);
  check('sur l’écran de réglage d’un jeu, on ne recharge pas sous les doigts', await memePage());
  await p.evaluate(() => { document.querySelector('.screen.active [data-back]').click(); document.querySelector('#overlay-rules').classList.remove('hidden'); });
  await p.waitForSelector('#screen-home.active', { state: 'attached' }); await attends(4500);
  check('une fenêtre ouverte à l’accueil : on attend qu’elle se ferme', await memePage());
  await p.evaluate(() => { document.querySelector('#overlay-rules').classList.add('hidden'); document.querySelector('#toast').classList.remove('hidden'); });
  await attends(6000);
  check('un message à l’écran : on le laisse se lire jusqu’au bout', await memePage());
  await p.evaluate(() => { document.querySelector('#toast').classList.add('hidden'); });
  check('… puis on recharge', await rechargee());

  /* sans réseau */
  await p.waitForFunction(() => !!navigator.serviceWorker.controller); await marque();
  version = 5; n = demandes; coupe = '*'; await revient(40); await silence(() => coupees, 1); await attends(1000); // (setOffline laisse passer la recherche du service worker : c'est le serveur qui coupe)
  check('sans réseau, l’appli reste là, sans erreur', await memePage() && coupees > 0 && demandes === n, { coupees, demandes: demandes - n });
  /* le réseau revient, lent : on touche un jeu pendant que la page se recharge */
  coupe = ''; lente = 2000; await revient(1); await enPlace(5);
  await jusqua(() => document.body.style.pointerEvents === 'none' || window.__marque === undefined);
  const pendant = await p.evaluate(() => { if (window.__marque === undefined) return 'déjà rechargée'; const e = document.querySelector('.game-tile[data-g="imposteur"]').getBoundingClientRect(), c = document.elementFromPoint(e.left + 20, e.top + 20); return window.__marque === true && !(c && c.closest('.game-tile')); }).catch(() => 'déjà rechargée');
  check('pendant le rechargement, un jeu touché ne s’ouvre pas pour disparaître aussitôt', pendant === true || pendant === 'déjà rechargée', pendant);
  check('le réseau revenu, on redemande dès le retour suivant', await rechargee());
  lente = 0;

  /* un fichier manque pendant l’installation : on garde l’ancienne version, et on réessaie dès le retour suivant */
  await p.waitForFunction(() => !!navigator.serviceWorker.controller); await marque();
  version = 6; coupe = '/js/ai.js'; n = demandes; await revient(40);
  await attends(1000); await jusqua(async () => { const r = await navigator.serviceWorker.getRegistration(); return !r.installing && !r.waiting; }); await attends(1500);
  check('une installation cassée en route : l’ancienne version reste, sans rien couper', demandes > n && await memePage() && (await p.evaluate(() => fetch('js/ai.js').then(r => r.ok))));
  coupe = ''; await revient(1); await enPlace(6);
  check('… et reprend au retour suivant, sans attendre une demi-heure', await rechargee());

  } else version = 6, await revient(40), await enPlace(6), await rechargee();

  /* dans le menu de l’avion : une partie des fichiers est en mémoire, l’autre viendrait de la nouvelle version */
  const menuAvion = async () => {
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await p.click('.game-tile[data-g="avion"]'); await p.waitForSelector('#screen-mini.active [data-a="fiche"]');
    await p.waitForFunction(() => GG.sim.commandes && GG.sim.ecran);
    const id = await p.evaluate(() => { const e = [...document.querySelectorAll('#screen-mini [data-a="fiche"]')].find(x => x.offsetParent); e.click(); return e.dataset.v; });
    await p.waitForSelector('#screen-mini [data-a="decoller"]'); await marque();
    return id;
  };
  /* rien n’est encore téléchargé : « Décoller » propose d’abord le décor */
  const decolle = async () => { await p.click('#screen-mini [data-a="decoller"]'); await p.click('#screen-mini [data-a="telecharger"]'); };
  const revenue = id => p.waitForFunction(() => window.__marque === undefined && document.querySelector('#screen-mini.active [data-a="decoller"]'), null, { timeout: 90000 }).then(
    () => p.evaluate(m => { const v = GG.byId.avion._vue(); return v.vue === 'fiche' && v.mission.id === m && /Nouvelle version/.test(document.body.innerText) && !sessionStorage.getItem('gg-reprise'); }, id), () => false);
  let id = await menuAvion();
  version = 7; await revient(40); await enPlace(7); await attends(1500);
  check('dans le menu de l’avion, on ne recharge pas sous les doigts', await memePage());
  await decolle();
  check('« Décoller » : l’appli se recharge avant de mêler deux versions, revient sur la même mission et le dit', await revenue(id), id);
  check('… sans recharger une seconde fois', await p.evaluate(() => { window.__marque = true; return GG.sim.charge.scripts(['avion-meteo']).then(a => a.length === 0 && !GG.versionNeuve); }) && await memePage());

  /* le décor se télécharge, on va jouer à autre chose en attendant : ni l’accueil ni l’autre partie n’en font les frais */
  const accueil = async () => {
    for (const b of ['#btn-mini-menu', '#btn-menu-quit', '#btn-confirm-yes']) { await p.evaluate(s => { const e = document.querySelector(s); if (e && e.offsetParent) e.click(); }, b); await attends(400); }
    await p.waitForSelector('#screen-home.active');
  };
  decor = 2500; await decolle(); await p.waitForFunction(() => GG.sim.charge.occupe()); await accueil();
  version = 8; await revient(40); await enPlace(8); await attends(5000);
  check('à l’accueil, un décor qui se télécharge n’est pas coupé', await memePage() && await p.evaluate(() => GG.versionNeuve === true && GG.sim.charge.occupe()));
  await p.click('.game-tile[data-g="imposteur"]'); await p.click('#btn-mini-hotseat'); await p.click('#btn-mini-start'); await p.waitForSelector('#screen-mini.active');
  decor = 0; await p.waitForFunction(() => !GG.sim.charge.occupe(), null, { timeout: 120000 }); await attends(1500);
  check('… et son arrivée ne coupe pas une autre partie', await memePage() && await p.locator('#screen-mini.active').count() === 1);
  await accueil();
  check('… la page se recharge ensuite, à l’accueil', await rechargee());
  await p.waitForFunction(() => window.GG && GG.sim && GG.sim.charge);
  check('… et le décor est là pour de bon', await p.evaluate(() => GG.sim.charge.poids('avion').then(x => x.manquants === 0)));

  /* la page ouverte avant ce garde-fou : c’est la nouvelle version du jeu qui s’en aperçoit, au moment de décoller */
  await p.setViewportSize({ width: 844, height: 390 });
  vieux = true; await marque(); version = 9; await revient(40); await enPlace(9); await rechargee();
  id = await menuAvion();
  const garde = await p.evaluate(() => GG.sim.charge.coherent);
  vieux = false; version = 10; await revient(40); await enPlace(10);
  await p.click('#screen-mini [data-a="decoller"]');
  check('une page plus ancienne encore : même secours, une seule fois', garde === undefined && await revenue(id) && await p.evaluate(() => sessionStorage.getItem('gg-marie') === '1' && GG.sim.charge.coherent === true), { garde, id });

  /* un téléphone d’avant Crampons, juste après la publication : la page neuve arrive, puis le réseau ne répond plus. Elle ne réclame rien que ses fichiers gardés n’aient pas : elle s’ouvre quand même */
  { const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } }); let q = await c2.newPage();
    const quand = async (f, s) => { for (const fin = Date.now() + s * 1000; Date.now() < fin; await attends(250)) { try { if (await q.evaluate(f)) return true; } catch (e) { /* la page se recharge */ } } return false; };
    avant = true; version = 11; await q.goto(url); await quand(async () => !!navigator.serviceWorker.controller && (await caches.keys()).includes('gggames-v900011'), 60); await q.reload(); await q.waitForSelector('.game-tile');
    const la = await q.evaluate(async () => [!!GG.byId.quad, !!await caches.match('js/games/quad.js'), !!await caches.match('js/games/voiture.js')]);
    await q.close(); avant = false; version = 12; muet = true; q = await c2.newPage(); const t = Date.now(); q.goto(url).catch(() => 0);
    const ouverte = await quand(() => !!document.querySelector('#screen-home.active .game-tile'), 20), neuve = await q.evaluate(() => (document.querySelector('meta[name="servie"]') || {}).content);
    check('la page neuve servie avec les fichiers d’avant, réseau muet : l’appli s’ouvre quand même, sans Crampons', la.join() === 'false,false,true' && ouverte && neuve === '12' && await q.evaluate(() => !GG.byId.quad), [la, ouverte, neuve, Date.now() - t]);
    muet = false; await q.close(); muettes.forEach(s => s.destroy()); q = await c2.newPage(); await q.goto(url); check('… le réseau revenu, la version neuve s’installe, et Crampons est là', await quand(() => !!GG.byId.quad && !!document.querySelector('#screen-home.active .game-tile[data-g="quad"]') && document.querySelectorAll('link[href*="games/quad.css"]').length === 1, 60));
    await c2.close(); }

  /* deux versions publiées coup sur coup : la seconde s’installe pendant que la première prend la main. La réserve de la seconde ne doit jamais rester trouée (sans réseau, des jeux entiers manqueraient) ;
     d’abord avec une première version d’avant cette garde (78 et moins), qui efface tout ce qui n’est pas à elle, puis avec deux versions qui la connaissent */
  { const c3 = await browser.newContext({ viewport: { width: 390, height: 844 } }), q = await c3.newPage();
    const vue = () => q.evaluate(async () => { const o = {}; for (const k of await caches.keys()) { const m = /^gggames-v(\d+)$/.exec(k); if (m) o[m[1] % 100] = (await (await caches.open(k)).keys()).length; } const r = await navigator.serviceWorker.getRegistration(); return JSON.stringify([o, !!(r && r.active && r.active.state === 'activated' && !r.installing && !r.waiting)]); }).catch(() => '');
    const calme = async () => { let a = '', t = Date.now(); for (const fin = Date.now() + 60000; Date.now() < fin && Date.now() - t < 5000; await attends(200)) { const v = await vue(); if (v !== a || !/true\]$/.test(v)) { a = v; t = Date.now(); } } return JSON.parse(a || '[{}]')[0]; };
    version = 13; await q.goto(url); const plein = (await calme())[13];
    for (const [une, deux, garde] of [[14, 15, false], [16, 17, true]]) {
      sansGarde = !garde; version = une; suivante = deux; retient = { '/js/games/quiz.js': 2500 }; await q.goto(url); for (let i = 0; i < 200 && suivante; i++) await attends(50);
      /* la page redemande la version pendant que la première s’installe : celle-ci prend la main en pleine installation de la seconde */
      await q.evaluate(() => { navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => 0); }); let r = await calme(); retient = null; const k = Object.keys(r);
      check('deux versions coup sur coup' + (garde ? '' : ', la première sans la garde') + ' : celle qui tient l’appli a toute sa réserve', plein > 80 && !suivante && k.length === 1 && (+k[0] === une || +k[0] === deux) && r[k[0]] >= plein, [plein, r]);
      await q.goto(url); r = await calme(); check('… et la seconde est là, entière, à l’ouverture suivante', Object.keys(r).join() === String(deux) && r[deux] >= plein, [plein, r]);
    }
    await c3.close(); }
  }

  /* « Recharger l’application » : tout se reprend sur le site, sauf les décors des jeux 3D (des dizaines de Mo). Si le site ne répond pas, rien ne reviendrait : on ne touche alors à rien */
  { let c4 = await browser.newContext({ viewport: { width: 390, height: 844 } }), q = await c4.newPage(); const DECORS = ['gggames-3d-1', 'gggames-corniche-1', 'gggames-europe-1', 'gggames-quad-1'];
    const reserves = () => q.evaluate(async () => { const o = {}; for (const k of (await caches.keys()).sort()) o[k] = (await (await caches.open(k)).keys()).length; return JSON.stringify(o); });
    const tenue = async v => { for (const fin = Date.now() + 60000; Date.now() < fin; await attends(250)) { try { if (await q.evaluate(async n => !!navigator.serviceWorker.controller && (await caches.keys()).includes('gggames-v9000' + n) && !(await navigator.serviceWorker.getRegistration()).installing, v)) return true; } catch (e) { /* la page se recharge */ } } return false; };
    const garnit = () => q.evaluate(async l => { for (const k of l) await (await caches.open(k)).put('data/' + k + '.bin?v=1', new Response('un décor de ' + k)); localStorage.setItem('gg-essai', 'gardé'); window.__marque = true; }, DECORS);
    const decors = () => q.evaluate(async l => { let n = 0; for (const k of l) { const r = await caches.match('data/' + k + '.bin?v=1', { cacheName: k }); if (r && await r.text() === 'un décor de ' + k) n++; } return n; }, DECORS);
    const dit = t => q.waitForFunction(t => { const e = document.querySelector('#toast'); return !e.classList.contains('hidden') && e.textContent.includes(t); }, t, { timeout: 15000 }).then(() => true, () => false);
    const reglages = async () => { await q.click('#btn-reglages'); await q.waitForSelector('#screen-reglages.active'); };
    version = 18; await q.goto(url); await tenue(18); await q.reload(); await tenue(18); await garnit();

    /* la version affichée est celle qui sert la page : une réserve plus récente, laissée par une installation qui n’a pas abouti, ne compte pas */
    await q.evaluate(() => caches.open('gggames-v900099')); await reglages();
    const lue = f => q.waitForFunction(f, null, { timeout: 8000 }).then(() => q.textContent('#rg-version'), () => q.textContent('#rg-version'));
    let v = await lue(() => document.querySelector('#rg-version').textContent !== ''); check('réglages : la version affichée est celle qui sert vraiment la page', v === 'Version v900018.', v);
    await q.evaluate(async () => { await caches.delete('gggames-v900099'); await caches.open('gggames-v99'); await caches.open('gggames-v100'); Object.defineProperty(navigator.serviceWorker, 'controller', { configurable: true, get: () => null }); });
    await q.click('#screen-reglages [data-back]'); await reglages(); v = await lue(() => document.querySelector('#rg-version').textContent !== ''); check('… sans gardien pour le dire, la plus grande des réserves, en nombre', v === 'Version v900018.', v);
    await q.evaluate(async () => { delete navigator.serviceWorker.controller; await caches.delete('gggames-v99'); await caches.delete('gggames-v100'); });

    const avantTout = await reserves(), rien = async () => await reserves() === avantTout && await q.evaluate(async () => window.__marque === true && !!(await navigator.serviceWorker.getRegistration()));
    coupe = '*'; coupees = 0; await q.click('#btn-rg-maj'); check('« Recharger l’application » sans réseau : on le dit, et rien n’est touché', await dit('Le site ne répond pas') && coupees > 0 && await rien(), [coupees, await reserves(), avantTout]);
    coupe = ''; hotel = true; coupees = 0; await q.click('#btn-rg-maj'); check('… la page de connexion d’un hôtel n’est pas le site : pareil', await dit('Le site ne répond pas') && coupees > 0 && await rien(), coupees);
    hotel = false; muet = true; let t = Date.now(); await q.click('#btn-rg-maj'); await dit('Un instant'); const patiente = Date.now() - t; await q.click('#btn-rg-maj');
    check('… un réseau connecté mais muet : on dit d’attendre, puis pareil', await dit('Le site ne répond pas') && Date.now() - t < 14000 && await rien(), [patiente, Date.now() - t]);
    check('… et la partie, elle, continue sans réseau : l’appli s’ouvre toujours', await (async () => { muettes.splice(0).forEach(s => s.destroy()); muet = false; coupe = '*'; await q.reload(); return q.waitForSelector('#screen-home.active .game-tile', { timeout: 20000 }).then(() => true, () => false); })());
    coupe = ''; await q.evaluate(async () => { window.__marque = true; await (await caches.open('gggames-v900018')).put('js/ancien.js', new Response('un fichier de trop')); }); await reglages(); await q.click('#btn-rg-maj');
    await q.waitForFunction(() => window.__marque === undefined && /maj=/.test(location.search) && document.querySelector('#screen-home.active .game-tile'), null, { timeout: 60000 }).catch(() => 0);
    check('… avec du réseau : l’appli se reprend en entier ; les décors, et tout ce que l’on a gagné, restent', await tenue(18) && await decors() === 4 && await q.evaluate(async () => localStorage.getItem('gg-essai') === 'gardé' && window.__marque === undefined && !await caches.match('js/ancien.js')) && /maj=/.test(q.url()), [await decors(), await reserves(), q.url()]);

    /* l’appli ne démarre plus : le bouton de secours d’index.html, qui ne dépend d’aucun autre fichier, suit la même règle */
    await c4.close(); c4 = await browser.newContext({ viewport: { width: 390, height: 844 } }); q = await c4.newPage();
    casse = true; await q.goto(url); await q.waitForSelector('#btn-secours'); await garnit(); await q.evaluate(async () => { await (await caches.open('gggames-v900017')).put('js/app.js', new Response('abîmé')); }); const gardes = await reserves();
    coupe = '*'; coupees = 0; await q.click('#btn-secours'); const mots = await q.waitForFunction(() => /ne répond pas/.test(document.querySelector('.ecran-secours p').textContent) && !document.querySelector('#btn-secours').disabled, null, { timeout: 15000 }).then(() => true, () => false);
    check('écran de secours sans réseau : on le dit, rien n’est touché, et le bouton reste là', mots && coupees > 0 && await reserves() === gardes && await decors() === 4, [mots, coupees, await reserves(), gardes]);
    coupe = ''; casse = false; await q.click('#btn-secours'); check('… avec du réseau : l’appli revient, avec ses décors', await q.waitForSelector('#screen-home.active .game-tile', { timeout: 60000 }).then(() => true, () => false) && await decors() === 4 && await q.evaluate(async () => localStorage.getItem('gg-essai') === 'gardé' && !await caches.match('js/app.js', { cacheName: 'gggames-v900017' })) && await q.locator('.ecran-secours').count() === 0, await reserves());
    await c4.close(); }

  await browser.close(); serveur.closeAllConnections(); serveur.close();
  console.log(failures ? failures + ' ÉCHEC(S)' : '\nTest de la mise à jour automatique OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
