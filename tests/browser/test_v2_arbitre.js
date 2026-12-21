/*
 * L'arbitre Claude du Petit Bac, dans le navigateur.
 * Le relais est simulé (aucun appel réel, rien n'est facturé) :
 *   - Claude juge les mots inconnus du dictionnaire ; on l'attend, puis
 *     l'IA vote comme lui ; ses raisons s'affichent ; un refus de Claude
 *     ne se conteste pas ;
 *   - relais injoignable : bandeau clair, on vote comme d'habitude ;
 *   - option coupée : aucune demande ;
 *   - en local sans relais réglé, jamais d'appel.
 * Usage : GG_URL=http://localhost:<port>/index.html node tests/browser/test_v2_arbitre.js
 */
const { chromium } = require('playwright');
const URL_APP = process.env.GG_URL || 'http://localhost:8642/index.html';
const RELAIS = 'https://relais-test.example';
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const attendre = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });

  /* relais simulé : « reponse » décide du verdict de chaque mot */
  async function page(opts) {
    const ctx = await browser.newContext({ viewport: { width: opts.largeur || 412, height: 800 } });
    const demandes = [];
    await ctx.addInitScript(r => {
      try {
        localStorage.setItem('gg-bienvenue-vu', 'true');
        if (r) localStorage.setItem('gg-relais', r);
      } catch (e) {}
    }, opts.relais === undefined ? RELAIS : opts.relais);
    await ctx.route('**/arbitre', async route => {
      const req = route.request();
      let corps = null;
      try { corps = JSON.parse(req.postData() || 'null'); } catch (e) {}
      demandes.push({ url: req.url(), corps, type: req.headers()['content-type'] });
      await attendre(opts.delai || 0);
      if (opts.panne) {
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, erreur: 'pas de clé' }) });
        return;
      }
      const v = (corps && corps.items || []).map(it => /ZORG/i.test(it.m) ? { ok: false, r: 'mot inventé' } : { ok: true, r: 'existe bien' });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, v }) });
    });
    const p = await ctx.newPage();
    p.on('pageerror', e => { failures++; console.log('  FAIL erreur JS : ' + e.message); });
    await p.goto(URL_APP);
    await p.waitForSelector('.game-tile');
    return { p, demandes };
  }

  async function manche(p, mots, avantDepart) {
    await p.click('.game-tile[data-g="bac"]');
    await p.waitForSelector('#screen-mini-setup.active');
    await p.click('#btn-mini-solo');
    await p.click('#btn-msolo-start');
    await p.waitForSelector('.bac-intro');
    if (avantDepart) await avantDepart();
    await p.locator('[data-a="start"]').first().click();
    await p.waitForSelector('.bac-chrono', { timeout: 8000 });
    await attendre(300);
    const L = (await p.textContent('.bac-lettre')).trim();
    for (let c = 0; c < mots.length; c++) {
      if (mots[c]) await p.fill('input[data-cat="' + c + '"]', L + mots[c]);
    }
    await p.locator('.bac-bas [data-a="send"]').click();
    return L;
  }
  const deborde = p => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const lignes = p => p.evaluate(() => [...document.querySelectorAll('.bac-rep')].filter(r => r.closest('.bac-ligne')).map(r => ({
    qui: r.querySelector('.bac-qui').textContent, mot: r.querySelector('.bac-mot').textContent,
    pts: r.querySelector('.bac-pts').textContent, why: (r.querySelector('.bac-why') || {}).textContent || '',
    contester: !!r.querySelector('.bac-contester')
  })));

  console.log('--- Claude arbitre une manche en solo ---');
  {
    const { p, demandes } = await page({ delai: 1500, largeur: 360 });
    await manche(p, ['orbaldo', 'zorgluf'], async () => {
      check('l’option « Arbitre Claude » est proposée, activée', await p.locator('.bac-claude-opt.on').count() === 1);
      check('écran d’accueil sans débordement à 360 px', !(await deborde(p)));
    });
    await p.waitForSelector('.bac-arbitre.attente', { timeout: 8000 });
    check('pendant que Claude vérifie : un bandeau le dit', /Claude vérifie/.test(await p.textContent('.bac-arbitre')));
    check('… et on ne peut pas encore valider', await p.locator('.bac-bas [data-a="vote"]:disabled').count() === 1);
    check('… sans débordement à 360 px', !(await deborde(p)));
    await p.waitForSelector('.bac-res', { timeout: 20000 });
    await attendre(4000);
    check('résultats avec les raisons de Claude : sans débordement à 360 px', !(await deborde(p)));
    await p.screenshot({ path: require('os').tmpdir() + '/gg-arbitre-360.png', fullPage: false });
    const d = demandes[0] || {};
    check('une seule demande au relais, en requête simple', demandes.length === 1 && /text\/plain/.test(d.type || ''), demandes.length);
    check('… avec la lettre et seulement les mots inconnus du dictionnaire',
      d.corps && /^[A-Z]$/.test(d.corps.lettre) && d.corps.items.length === 2 &&
      d.corps.items.map(x => x.c).join() === 'prenom,animal', d.corps);
    const l = await lignes(p);
    const moi = l.filter(x => x.qui === l[0].qui);
    const invente = moi.find(x => /zorgluf/i.test(x.mot));
    const rare = moi.find(x => /orbaldo/i.test(x.mot));
    check('le mot inventé est refusé : « 🤖 Claude : mot inventé »', invente && invente.pts === '0' && /Claude : mot inventé/.test(invente.why), invente);
    check('… sans bouton « Contester »', invente && !invente.contester);
    check('le prénom rare est accepté, avec la raison de Claude', rare && rare.pts !== '0' && /🤖 existe bien/.test(rare.why), rare);
    // la manche suivante : un mot déjà jugé ne repart pas en ligne
    await p.locator('[data-a="start"]').first().click();
    await p.waitForSelector('.bac-chrono', { timeout: 8000 });
    await p.locator('.bac-bas [data-a="send"]').click();
    await p.waitForSelector('.bac-res', { timeout: 20000 });
    check('feuille vide : rien à demander à Claude', demandes.length === 1, demandes.length);
    await p.context().close();
  }

  console.log('--- Relais injoignable : on vote comme d’habitude ---');
  {
    const { p, demandes } = await page({ panne: true });
    await manche(p, ['orbaldo', 'zorgluf']);
    await p.waitForSelector('.bac-res', { timeout: 20000 });
    await attendre(4000);
    check('la demande est bien partie', demandes.length === 1);
    const l = await lignes(p);
    const moi = l.filter(x => x.qui === l[0].qui);
    check('sans Claude, l’IA refuse les mots qu’elle ne connaît pas', moi.filter(x => x.pts === '0' && /IA/.test(x.why)).length === 2, moi);
    check('… et un refus de l’IA se conteste (une fois par manche)', await p.locator('.bac-contester').count() === 2);
    await p.locator('.bac-contester').first().click();
    await attendre(800);
    check('… après une contestation, plus d’autre bouton', await p.locator('.bac-contester').count() === 0);
    await p.context().close();
  }

  console.log('--- Claude tarde : « Continuer sans Claude » ---');
  {
    const { p, demandes } = await page({ delai: 12000, largeur: 360 });
    await manche(p, ['orbaldo', 'zorgluf']);
    await p.waitForSelector('.bac-arbitre.attente', { timeout: 8000 });
    const bouton = p.locator('.bac-sans-claude');
    check('le bouton n’apparaît pas tout de suite (on laisse sa chance à Claude)', await bouton.count() === 1 && !(await bouton.isVisible()));
    await bouton.waitFor({ state: 'visible', timeout: 9000 });
    check('… puis il apparaît, sans débordement à 360 px', !(await deborde(p)));
    await bouton.click();
    await p.waitForSelector('.bac-arbitre.indispo', { timeout: 4000 });
    check('« On continue sans Claude » s’affiche', /continue sans Claude/.test(await p.textContent('.bac-arbitre')));
    await p.waitForSelector('.bac-res', { timeout: 20000 });
    await attendre(9000); // la réponse tardive de Claude arrive pendant ce temps
    check('la demande était bien partie', demandes.length === 1, demandes.length);
    const l = await lignes(p);
    const moi = l.filter(x => x.qui === l[0].qui);
    check('la réponse tardive ne change rien : c’est l’IA qui a jugé', moi.filter(x => /Claude/.test(x.why)).length === 0 &&
      moi.filter(x => x.pts === '0' && /IA/.test(x.why)).length === 2, moi);
    await p.context().close();
  }

  console.log('--- Option coupée, et poste local sans relais ---');
  {
    const { p, demandes } = await page({});
    await manche(p, ['orbaldo'], async () => {
      await p.click('[data-claude]');
      await attendre(300);
      check('l’option se coupe d’un appui', await p.locator('.bac-claude-opt.on').count() === 0);
    });
    await p.waitForSelector('.bac-res', { timeout: 20000 });
    check('option coupée : aucune demande à Claude', demandes.length === 0, demandes.length);
    await p.context().close();
  }
  {
    const { p, demandes } = await page({ relais: '' });
    await manche(p, ['orbaldo']);
    await p.waitForSelector('.bac-res', { timeout: 20000 });
    check('en local sans relais réglé : jamais d’appel (tests, développement)', demandes.length === 0, demandes.length);
    await p.context().close();
  }

  await browser.close();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nTests arbitre Claude OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.log('ERREUR', e); process.exit(1); });
