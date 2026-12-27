/*
 * L’écran reste allumé quand il le faut, et seulement là : le décor d’un jeu 3D que l’on attend (avion, voitures, quad), la partie elle-même,
 * jamais un écran que personne n’attend plus. Sur un vieil iPhone, dont le verrou de veille ne marche pas depuis l’écran d’accueil, un petit film
 * muet fait le travail. js/sim/ecran.js (tenir, eveil) et js/sim/charge.js (eclaire, regarde).
 */
'use strict';
const { chromium } = require('playwright');
const SITE = process.env.GG_URL || 'http://localhost:8642/index.html';
let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n); else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); } }
const attends = ms => new Promise(f => setTimeout(f, ms));
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.4 Mobile/15E148 Safari/604.1';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

  /* un téléphone dont on compte les verrous ; le décor commun aux trois jeux ne vient que si on le laisse passer */
  async function telephone(vieux) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', hasTouch: true, isMobile: true }, vieux ? { userAgent: IPHONE } : {})), p = await ctx.newPage(), T = { ctx, p, retenus: [], retient: true };
    p.setDefaultTimeout(60000);
    p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
    await ctx.addInitScript(vieux => {
      let doigt = -1e9; ['pointerup', 'touchend', 'click'].forEach(n => addEventListener(n, e => { if (e.isTrusted) doigt = performance.now(); }, true)); window.__sansDoigt = () => performance.now() - doigt > 5000;
      window.__allume = window.__demandes = 0; const tenus = []; window.__lache = () => tenus.splice(0).forEach(w => w.release());
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: () => { window.__demandes++; if (window.__doigt && performance.now() - doigt > 5000) return Promise.reject(new DOMException('Sans un doigt, non', 'NotAllowedError')); return new Promise(f => setTimeout(() => {
        let tenu = true, dit = null; const w = { addEventListener(n, g) { dit = g; }, release() { if (tenu) { tenu = false; window.__allume--; if (dit) dit(); } return Promise.resolve(); } }; window.__allume++; tenus.push(w); f(w); }, 40)); } } });
      if (vieux) { Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }); Object.defineProperty(navigator, 'platform', { configurable: true, get: () => 'iPhone' });
        /* iOS : un film qui a du son ne part que pendant le geste lui-même, pas après une réponse du réseau ; une fois parti, il a le droit de repartir */
        let geste = false; ['pointerup', 'touchend', 'click'].forEach(n => addEventListener(n, e => { if (e.isTrusted) { geste = true; setTimeout(() => { geste = false; }, 0); } }, true));
        const joue = HTMLMediaElement.prototype.play, permis = new WeakSet(); window.__refuses = 0;
        HTMLMediaElement.prototype.play = function () { if (this.tagName === 'VIDEO' && !permis.has(this)) { if (!geste) { window.__refuses++; return Promise.reject(new DOMException('Sans un geste, non', 'NotAllowedError')); } permis.add(this); } return joue.call(this); }; }
      localStorage.setItem('gg-bienvenue-vu', 'true');
      localStorage.setItem('gg-avion', JSON.stringify({ m: {}, vols: 1, reglages: { qualite: 'eco', commande: 'doigt' } }));
      localStorage.setItem('gg-voiture', JSON.stringify({ m: {}, reglages: { qualite: 'eco', commande: 'doigt' } }));
      localStorage.setItem('gg-quad', JSON.stringify({ m: {}, reglages: { qualite: 'eco', commande: 'doigt' } }));
    }, !!vieux);
    await ctx.route(/\/data\/cote-azur\/relief\.bin/, r => { if (T.retient) T.retenus.push(r); else r.continue(); });
    T.laisse = () => { T.retient = false; T.retenus.splice(0).forEach(r => r.continue().catch(() => 0)); };
    T.allume = v => p.waitForFunction(v => window.__allume === v, v, { timeout: 20000 }).then(() => true, () => false);
    T.combien = () => p.evaluate(() => [window.__allume, window.__demandes]);
    T.film = joue => p.waitForFunction(j => { const f = document.querySelector('video[title="Écran allumé"]'); return j ? !!f && !f.paused : !f || f.paused; }, joue, { timeout: 20000 }).then(() => true, () => false);
    T.cache = oui => p.evaluate(oui => { for (const [n, v] of [['hidden', oui], ['visibilityState', oui ? 'hidden' : 'visible']]) Object.defineProperty(document, n, { configurable: true, get: () => v }); if (oui) window.__lache(); document.dispatchEvent(new Event('visibilitychange')); }, oui);
    await p.goto(SITE); await p.waitForSelector('#catalog .game-tile');
    return T;
  }
  const enRoute = T => T.p.waitForFunction(() => GG.sim.charge.occupe(), null, { timeout: 30000 }), fini = T => T.p.waitForFunction(() => !GG.sim.charge.occupe(), null, { timeout: 240000 });
  const quitte = async T => { await T.p.click('#btn-mini-menu'); await T.p.click('#btn-menu-quit'); await T.p.waitForSelector('#screen-home.active'); };

  /* du menu au bouton « Télécharger » de chacun des trois */
  const JEUX = {
    avion: { nom: 'l’avion', demande: async p => { await p.click('.game-tile[data-g="avion"]'); await p.click('.az-hero [data-a="partir"]'); await p.click('[data-a="telecharger"]'); }, pret: p => p.waitForSelector('[data-a="decoller"]', { timeout: 240000 }) },
    voiture: { nom: 'les voitures', demande: async p => { await p.click('.game-tile[data-g="voiture"]'); await p.click('.co-mission[data-v="cles"]'); await p.click('[data-a="demarrer"]'); await p.click('[data-a="telecharger"]'); }, pret: p => p.waitForSelector('[data-a="demarrer"]:enabled', { timeout: 240000 }) },
    quad: { nom: 'le quad', demande: async p => { await p.click('.game-tile[data-g="quad"]'); await p.click('.qd-affiche .qd-go'); if (await p.waitForSelector('.o-prep [data-a="telecharger"]', { timeout: 2500 }).then(() => true, () => false)) await p.click('.o-prep [data-a="telecharger"]'); }, pret: p => p.waitForSelector('.o-prep [data-a="partir-pret"]', { timeout: 240000 }) }
  };

  console.log('--- Un décor que l’on attend ---');
  for (const id of Object.keys(JEUX)) {        // GG_SEUL=<jeu> : celui-là seulement
    if (process.env.GG_SEUL && process.env.GG_SEUL !== id) continue;
    const T = await telephone(), J = JEUX[id], p = T.p;
    const avant = await T.combien(); await J.demande(p); await enRoute(T);
    check(J.nom + ' : le décor se télécharge, l’écran reste allumé', avant[1] === 0 && await T.allume(1), [avant, await T.combien()]);
    /* un coup d’œil à un message : le téléphone reprend son verrou ; de retour, on le redemande */
    await T.cache(true); const parti = await T.combien(); await T.cache(false);
    check('… l’appli quittée un instant : redemandé au retour', parti[0] === 0 && await T.allume(1), [parti, await T.combien()]);
    T.laisse(); await J.pret(p); await fini(T);
    check('… tout est là : le téléphone peut de nouveau s’éteindre', await T.allume(0), await T.combien());
    await T.ctx.close();
  }

  if (!process.env.GG_SEUL || process.env.GG_SEUL === 'quad') { /* iOS 16 : le verrou ne se donne qu’à un doigt posé à l’instant. Crampons prend son terrain, puis le décor commun : rien ne se rend entre les deux */
    const T = await telephone(), p = T.p, terrain = []; let garde = true; await T.ctx.route(/\/data\/quad\/.*cartes\/.*-photo/, r => { if (garde) terrain.push(r); else r.continue(); }); await p.evaluate(() => { window.__doigt = true; });
    await JEUX.quad.demande(p); await enRoute(T); const tenu = await T.allume(1); await attends(6000); const sansDoigt = await p.evaluate(() => window.__sansDoigt()), premier = [terrain.length > 0, T.retenus.length]; garde = false; terrain.splice(0).forEach(r => r.continue().catch(() => 0));
    for (let i = 0; i < 300 && !T.retenus.length; i++) await attends(200); await attends(3000); const second = await T.combien(), encore = await p.evaluate(() => GG.sim.charge.occupe());
    check('le quad, son terrain puis le décor commun, sur un iPhone qui ne redonne rien sans un doigt : allumé d’un bout à l’autre', tenu && sansDoigt && premier.join() === 'true,0' && T.retenus.length > 0 && encore && second.join() === '1,1', [tenu, sansDoigt, premier, T.retenus.length, encore, second]);
    T.laisse(); await JEUX.quad.pret(p); await fini(T); check('… puis il s’éteint', await T.allume(0), await T.combien()); await T.ctx.close(); }

  console.log('--- Annulé, ou laissé là ---');
  { const T = await telephone(), p = T.p; await JEUX.avion.demande(p); await enRoute(T); await T.allume(1);
    await p.locator('[data-a="annuler"]:visible').first().click(); T.laisse();
    check('« Annuler » rend l’écran', await T.allume(0), await T.combien()); await T.ctx.close(); }
  { const T = await telephone(), p = T.p; await JEUX.avion.demande(p); await enRoute(T); await T.allume(1); await quitte(T);
    await p.click('.game-tile[data-g="p4"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start'); await p.waitForSelector('.p4-cell');
    const pendant = await T.combien(); T.laisse(); await fini(T);
    check('on joue à autre chose en attendant : allumé jusqu’à la fin du téléchargement, pas après', pendant[0] === 1 && await T.allume(0), [pendant, await T.combien()]); await T.ctx.close(); }

  console.log('--- La partie prend le relais ---');
  { const T = await telephone(), p = T.p; T.laisse(); await JEUX.avion.demande(p); await JEUX.avion.pret(p); await fini(T); await T.allume(0);
    await p.setViewportSize({ width: 844, height: 390 }); await p.click('[data-a="decoller"]'); await p.waitForFunction(() => window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat(), null, { timeout: 120000 });
    check('en vol : allumé, une seule fois', await T.allume(1) && (await T.combien())[0] === 1, await T.combien());
    /* un salon, ou un décor en fond, le demande aussi pendant ce temps : c’est la partie qui décide */
    const deux = await p.evaluate(async () => { GG.sim.ecran.tenir('essai', true); await new Promise(f => setTimeout(f, 300)); return window.__allume; });
    await p.evaluate(() => { document.querySelector('.sim-cmd [data-id="pause"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); GG.sim.test.jeu().e.pause(true); }); const pause = await T.allume(0);
    check('… même si un menu le veut aussi, une pause oubliée laisse le téléphone s’éteindre', deux === 1 && pause, [deux, await T.combien()]);
    await p.evaluate(() => { GG.sim.test.finir ? GG.sim.test.finir() : 0; GG.sim.ecran.actuel() && GG.sim.ecran.actuel().fermer(); });
    check('… la partie fermée, le menu qui attendait le reprend', await T.allume(1), await T.combien());
    await p.evaluate(() => GG.sim.ecran.tenir('essai', false)); check('… et le rend', await T.allume(0), await T.combien()); await T.ctx.close(); }

  console.log('--- Un iPhone d’avant iOS 18.4, depuis l’écran d’accueil ---');
  { const T = await telephone(true), p = T.p; await JEUX.avion.demande(p); await enRoute(T);
    check('le petit film muet tourne pendant le téléchargement, sans verrou', await T.film(true) && (await T.combien())[1] === 0 && await p.evaluate(() => { const f = document.querySelector('video[title="Écran allumé"]'), b = f.getBoundingClientRect(); return b.width <= 2 && b.height <= 2 && f.getAttribute('aria-hidden') === 'true' && !f.loop && document.documentElement.scrollWidth <= innerWidth; }), await T.combien());
    T.laisse(); await JEUX.avion.pret(p); await fini(T);
    check('… et s’arrête avec lui', await T.film(false)); await T.ctx.close(); }
  { /* ce film a une piste son : en partant, il met en pause les autres lecteurs de la page (WebKit). La musique du menu s’arrêtait là, et ne revenait qu’en changeant d’écran */
    const T = await telephone(true), p = T.p, son = Buffer.alloc(44 + 16000 * 30); son.write('RIFF', 0); son.writeUInt32LE(36 + 16000 * 30, 4); son.write('WAVEfmt ', 8); son.writeUInt32LE(16, 16); son.writeUInt16LE(1, 20); son.writeUInt16LE(1, 22); son.writeUInt32LE(8000, 24); son.writeUInt32LE(16000, 28); son.writeUInt16LE(2, 32); son.writeUInt16LE(16, 34); son.write('data', 36); son.writeUInt32LE(16000 * 30, 40);
    await T.ctx.addInitScript(() => { const joue = HTMLMediaElement.prototype.play, lecteurs = new Set(), A = window.Audio; window.Audio = function (u) { const a = u ? new A(u) : new A(); lecteurs.add(a); return a; }; window.__coupes = 0;
      HTMLMediaElement.prototype.play = function () { if (this.tagName === 'VIDEO' && !this.muted) lecteurs.forEach(a => { if (!a.paused) { a.pause(); window.__coupes++; } }); return joue.call(this); }; });
    await T.ctx.route(/\/audio\/musique\/[a-z-]+\.m4a$/, r => r.fulfill({ status: 200, contentType: 'audio/wav', body: son }));
    const musique = oui => p.waitForFunction(oui => GG.musique.etat().lecture === oui, oui, { timeout: 15000 }).then(() => true, () => false);
    await p.reload(); await p.waitForSelector('#catalog .game-tile'); await p.click('.game-tile[data-g="avion"]'); const avant = await musique(true);
    await p.click('.az-hero [data-a="partir"]'); await p.click('[data-a="telecharger"]'); await enRoute(T); const film = await T.film(true), coupes = await p.evaluate(() => window.__coupes), pendant = await musique(true); await attends(1500);
    check('le film part : la musique du menu, qu’il coupe, revient aussitôt, et lui tourne toujours', avant && film && coupes > 0 && pendant && await p.evaluate(() => GG.musique.etat().lecture) && await T.film(true), [avant, film, coupes, pendant]);
    T.laisse(); await JEUX.avion.pret(p); await fini(T); await T.film(false); check('… et elle joue encore quand il s’arrête', await musique(true)); await T.ctx.close(); }
  { /* la grande touche de Crampons pèse d’abord ce qui manque : la réponse venue, le geste était passé, et l’écran s’éteignait au milieu du téléchargement */
    const T = await telephone(true), p = T.p;
    await p.click('.game-tile[data-g="quad"]'); await p.waitForFunction(() => /Mo à télécharger/.test((document.querySelector('.qd-affiche .qd-poids-go') || {}).textContent || '') && GG.sim.ecran && GG.sim.ecran.tenir);
    await p.click('.qd-affiche .qd-go'); await enRoute(T); await p.waitForSelector('.qd-prep.roule'); await attends(1500); const film = await p.evaluate(() => { const f = document.querySelector('video[title="Écran allumé"]'); return [!!f && !f.paused, GG.sim.charge.occupe(), window.__refuses]; });
    check('Crampons, un seul toucher sur l’affiche : le film part avec lui, et tourne pendant tout le téléchargement', film.join() === 'true,true,0', film);
    T.laisse(); await T.ctx.close(); }

  await browser.close();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nÉcran allumé : tout est bon.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
