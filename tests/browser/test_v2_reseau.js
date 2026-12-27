/*
 * V2 — le jeu en ligne résiste aux coupures (téléphones simulés + vrai relais).
 *
 * Un mandataire TCP entre les téléphones et le relais permet de simuler un
 * changement de réseau : le téléphone perd sa connexion, le relais ne voit
 * rien (connexion « à moitié ouverte »), exactement comme dans la vraie vie.
 */
const net = require('net');
const { chromium } = require('playwright');
const { demarrer } = require('../relais-local.js');
const URL_APP = (process.env.GG_URL || 'http://localhost:8642/index.html');
const PORT_RELAIS = parseInt(process.env.GG_PORT_RELAIS || '8805', 10);
const PORT_PROXY = PORT_RELAIS + 1;
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const pause = ms => new Promise(r => setTimeout(r, ms));

function mandataire(portEcoute, portRelais) {
  const conns = [], api = {};
  const srv = net.createServer((client) => {
    const c = { client, amont: null, info: '', coupe: false };
    conns.push(c);
    const amont = net.connect(portRelais, '127.0.0.1');
    c.amont = amont;
    let premier = true;
    client.on('data', (d) => {
      if (premier) { premier = false; c.info = d.toString().split('\r\n')[0]; if (api.refuse && api.refuse(c.info)) { client.destroy(); return; } }
      if (!c.coupe) amont.write(d);
    });
    amont.on('data', (d) => { if (!c.coupe) { try { client.write(d); } catch (e) {} } });
    client.on('close', () => { if (!c.coupe) amont.destroy(); });
    amont.on('close', () => { if (!c.coupe) client.destroy(); });
    client.on('error', () => {}); amont.on('error', () => {});
  });
  return new Promise((res) => srv.listen(portEcoute, '127.0.0.1', () => res(Object.assign(api, {
    // ce téléphone n'a plus de réseau du tout, tant que cette fonction le dit : (info) => vrai
    refuse: null,
    // le téléphone perd le réseau : sa connexion meurt, le relais n'en sait rien
    couperTelephone(filtre) {
      let n = 0;
      for (const c of conns) {
        if (!c.coupe && !c.client.destroyed && filtre(c.info)) { c.coupe = true; c.client.destroy(); n++; }
      }
      return n;
    },
    // le réseau meurt sans un mot : plus rien ne passe, et ni le téléphone ni le relais ne le savent encore
    taire(filtre) { let n = 0; for (const c of conns) if (!c.coupe && !c.client.destroyed && filtre(c.info)) { c.coupe = true; n++; } return n; },
    // combien de connexions ont été ouvertes jusqu'ici
    total: () => conns.length,
    // bien plus tard, le relais s'aperçoit que ces connexions sont mortes
    liberer() { for (const c of conns) if (c.coupe && !c.amont.destroyed) c.amont.destroy(); },
    fermer: () => new Promise(r => { conns.forEach(c => { c.client.destroy(); c.amont.destroy(); }); srv.close(() => r()); })
  }))));
}

(async () => {
  const relais = await demarrer(PORT_RELAIS, { grace: 20000 });
  const prox = await mandataire(PORT_PROXY, PORT_RELAIS);
  const urlRelais = 'ws://127.0.0.1:' + PORT_PROXY;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']
  });

  async function telephone(nom) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 } });
    await ctx.addInitScript((u) => {
      try { localStorage.setItem('gg-relais', u); } catch (e) {}
      window.__sortants = [];
      const W = window.WebSocket;
      window.WebSocket = function (u2, p) {
        const ws = p ? new W(u2, p) : new W(u2);
        const s = ws.send.bind(ws);
        ws.send = d => { window.__sortants.push(String(d)); return s(d); };
        return ws;
      };
      window.WebSocket.prototype = W.prototype;
      window.WebSocket.OPEN = 1; window.WebSocket.CONNECTING = 0; window.WebSocket.CLOSED = 3;
      // tous les messages éphémères affichés (un toast en remplace un autre)
      window.__toasts = [];
      document.addEventListener('DOMContentLoaded', () => {
        const el = document.getElementById('toast');
        if (el) new MutationObserver(() => { if (el.textContent) window.__toasts.push(el.textContent); })
          .observe(el, { childList: true, characterData: true, subtree: true });
      });
    }, urlRelais);
    const page = await ctx.newPage();
    const t = { nom, ctx, page, erreurs: [] };
    page.on('pageerror', e => { t.erreurs.push(e.message); failures++; console.log('  FAIL JS (' + nom + '): ' + e.message); });
    await page.goto(URL_APP);
    await page.waitForSelector('#catalog .game-tile');
    return t;
  }
  const banniere = (p) => p.evaluate(() => {
    for (const id of ['mini-net-banner', 'net-banner']) {
      const b = document.getElementById(id);
      if (b && !b.classList.contains('hidden') && b.closest('.screen.active')) return b.textContent.replace(/\s+/g, ' ').trim();
    }
    return '';
  });
  const sortants = (p) => p.evaluate(() => window.__sortants.slice());
  async function dire(emetteur, texte) {
    await emetteur.page.evaluate(() => { const b = document.getElementById('btn-mini-chat'); if (b) b.click(); });
    await emetteur.page.fill('#chat-in', texte);
    await emetteur.page.press('#chat-in', 'Enter');
    await emetteur.page.evaluate(() => { const b = document.getElementById('btn-chat-close'); if (b) b.click(); });
  }
  const aLu = (p, texte, ms) => p.waitForFunction((t) => document.getElementById('chat-log').textContent.includes(t),
    texte, { timeout: ms || 8000 }).then(() => true, () => false);
  async function discs(p) { return p.evaluate(() => document.querySelectorAll('.p4-disc:not(.mini)').length); }

  async function table(jeu, nomHote, noms) {
    const H = await telephone(nomHote);
    await H.page.click('.game-tile[data-g="' + jeu + '"]');
    await H.page.click(jeu === 'mots' ? '#btn-mode-online' : '#btn-mini-online');
    await H.page.fill('#host-name', nomHote);
    await H.page.click('#btn-host-create');
    await H.page.waitForSelector('#host-step-lobby:not(.hidden)', { timeout: 15000 });
    const code = (await H.page.textContent('#host-code-big')).trim();
    const G = [];
    for (const n of noms) {
      const g = await telephone(n);
      await g.page.goto(URL_APP + '#c=' + code);
      await g.page.waitForSelector('#screen-online.active');
      await g.page.fill('#online-name', n);
      await g.page.click('#btn-online-go');
      await g.page.waitForSelector('#online-lobby:not(.hidden)', { timeout: 15000 });
      G.push(g);
    }
    await H.page.waitForFunction((k) => document.querySelectorAll('#lobby-list .lobby-row').length === k + 1,
      noms.length, { timeout: 15000 });
    return { H, G, code };
  }
  /* ce que le jeu affiché donne à jouer : __joue(coup) rend vrai si le coup est parti, __etat() rend la partie telle que cette page la voit */
  const branche = (p, jeu) => p.evaluate(j => { const m = window.GG.byId[j], r = m.render; let c = null; m.render = function (el, ctx) { c = ctx; return r.apply(this, arguments); };
    window.__joue = a => c.act(a); window.__etat = () => c && c.state; }, jeu);
  async function lancer(H, G) {
    await H.page.click('#btn-host-start');
    await H.page.waitForSelector('#screen-mini.active', { timeout: 15000 });
    for (const g of G) await g.page.waitForSelector('#screen-mini.active', { timeout: 15000 });
  }

  /* ------------------------------------------------------------------ */
  console.log('--- Invitation : le lien dit qui invite, et à quoi ---');
  {
    const { H, G, code } = await table('p4', 'Loïc', ['Manon']);
    const lien = await H.page.evaluate(() => {
      // le texte d'invitation contient le lien complet
      return document.getElementById('host-code-big').textContent;
    });
    check('code affiché', lien.trim() === code);
    const T = await telephone('Tiers');
    await T.page.goto(URL_APP.replace('index.html', '') + 'index.html?jeu=p4&de=' +
      encodeURIComponent('<i>Loïc</i>') + '#c=' + code);
    await T.page.waitForSelector('#screen-online.active');
    const carte = await T.page.textContent('#online-invit');
    check('carte d’invitation : le jeu et l’hôte', /Puissance/.test(carte) && /Loïc/.test(carte), carte);
    check('le prénom de l’hôte est affiché comme du texte (jamais interprété)',
      carte.includes('<i>Loïc</i>') && (await T.page.locator('#online-invit i').count()) === 0, carte);
    check('le code est pré-rempli', (await T.page.inputValue('#online-code')) === code);
    check('l’adresse est nettoyée après lecture', !(await T.page.evaluate(() => location.search + location.hash)));
    await T.ctx.close();

    console.log('--- Un seul « bonjour » par connexion ---');
    await lancer(H, G);
    const M = G[0];
    const hellos = (await sortants(M.page)).filter(x => x.includes('"hello"'));
    check('l’invitée n’a dit bonjour qu’une fois', hellos.length === 1, hellos);
    check('l’invitée a reçu un jeton de siège', await M.page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('gg-siege') || 'null'); return !!(s && s.jeton && s.jeton.length >= 16);
    }));

    console.log('--- L’invitée ferme l’appli puis revient par le lien ---');
    await M.page.close();
    await pause(500);
    check('l’hôte la voit déconnectée, et l’attend', /Manon.*déconnect/.test(await banniere(H.page)), await banniere(H.page));
    M.page = await M.ctx.newPage();
    M.page.on('pageerror', e => { failures++; console.log('  FAIL JS (Manon) ' + e.message); });
    await M.page.goto(URL_APP + '#c=' + code);
    await M.page.waitForSelector('#screen-online.active');
    await M.page.click('#btn-online-go');
    await M.page.waitForSelector('#screen-mini.active', { timeout: 10000 });
    await pause(400);
    const hellos2 = (await sortants(M.page)).filter(x => x.includes('"hello"'));
    check('retour : un seul bonjour, avec le jeton', hellos2.length === 1 && /jeton/.test(hellos2[0]), hellos2);
    check('l’hôte n’affiche plus de déconnexion', !(await banniere(H.page)), await banniere(H.page));
    await dire(M, 'coucou-retour');
    check('l’invitée revenue parle à l’hôte', await aLu(H.page, 'coucou-retour'));
    await dire(H, 'bien-recu');
    check('l’hôte lui répond', await aLu(M.page, 'bien-recu'));

    console.log('--- Changement de réseau de l’invitée (connexion fantôme) ---');
    prox.couperTelephone(i => i.includes('r=g'));
    await pause(1500);
    await dire(M, 'apres-4g');
    check('après le changement de réseau, le message passe', await aLu(H.page, 'apres-4g', 10000));
    check('toujours un seul siège pour Manon', (await H.page.textContent('#mini-players')).split('Manon').length === 2);

    console.log('--- Micro-coupure franche de l’hôte ---');
    const avant = await discs(M.page);
    prox.couperTelephone(i => i.includes('r=h'));
    prox.liberer();
    await pause(300);
    const bM = await banniere(M.page);
    check('l’invitée est prévenue que l’hôte revient (pas « a quitté »)', !/quitté/.test(bM), bM);
    await pause(2500);
    check('après la coupure : plus de bandeau chez l’invitée', !(await banniere(M.page)), await banniere(M.page));
    check('le code n’a pas changé', (await H.page.evaluate(() =>
      JSON.parse(localStorage.getItem('gg-partie') || '{}').code)) === code);
    await H.page.locator('.p4-cell[data-col="3"]').first().click();
    await M.page.waitForFunction((n) => document.querySelectorAll('.p4-disc:not(.mini)').length > n, avant,
      { timeout: 8000 }).catch(() => {});
    check('la partie continue : le coup de l’hôte arrive', (await discs(M.page)) > avant);

    console.log('--- Changement de réseau de l’hôte (connexion fantôme, même code) ---');
    prox.couperTelephone(i => i.includes('r=h'));
    await pause(2500);
    await dire(H, 'hote-en-4g');
    check('l’hôte a repris SON code et parle', await aLu(M.page, 'hote-en-4g', 10000));
    await dire(M, 'vers-hote-4g');
    check('l’invitée lui répond', await aLu(H.page, 'vers-hote-4g', 10000));

    console.log('--- « Reconnecter » ne renvoie jamais vers le scan de QR ---');
    await M.page.evaluate(() => { document.getElementById('mini-net-banner').classList.remove('hidden'); });
    await M.page.click('#btn-mini-reconnect');
    await pause(1200);
    check('l’invitée reste dans la partie', await M.page.locator('#screen-mini.active').count() === 1);
    check('aucun écran QR', await M.page.locator('#screen-join.active').count() === 0);

    console.log('--- L’hôte recharge l’appli : il reprend sa partie en ligne ---');
    const coups = await discs(H.page);
    await H.page.reload();
    await H.page.waitForSelector('#btn-reprise', { timeout: 8000 });
    const carteReprise = await H.page.textContent('#btn-reprise');
    check('carte « Reprendre » : partie en ligne avec son code', /en ligne/.test(carteReprise) && carteReprise.includes(code), carteReprise);
    await pause(400);
    const bAttente = await banniere(M.page);
    check('pendant ce temps, l’invitée attend l’hôte', /attend/.test(bAttente), bAttente);
    await H.page.click('#btn-reprise');
    await H.page.waitForSelector('#screen-mini.active', { timeout: 10000 });
    await H.page.waitForFunction(() => !/déconnect|Réouverture/.test(
      (document.getElementById('mini-net-banner').classList.contains('hidden') ? '' : document.getElementById('mini-net-banner').textContent)),
    null, { timeout: 15000 }).catch(() => {});
    check('l’invitée a retrouvé sa place', !(await banniere(H.page)), await banniere(H.page));
    check('la grille est intacte chez l’hôte', (await discs(H.page)) === coups, [await discs(H.page), coups]);
    await dire(M, 'toujours-la');
    check('et la conversation reprend', await aLu(H.page, 'toujours-la', 10000));

    console.log('--- L’hôte rouvre l’appli, son ancienne connexion morte sans un mot ---');
    check('le réseau de l’hôte se tait, le relais n’en sait rien', prox.taire(i => i.includes('r=h')) === 1);
    await H.page.reload();
    await H.page.waitForSelector('#btn-reprise', { timeout: 8000 });
    await H.page.click('#btn-reprise');
    await H.page.waitForSelector('#screen-mini.active', { timeout: 10000 });
    await H.page.waitForFunction(() => document.getElementById('mini-net-banner').classList.contains('hidden'), null, { timeout: 8000 }).catch(() => {});
    check('il retrouve son invitée en quelques secondes, pas en quelques minutes', !(await banniere(H.page)), await banniere(H.page));
    await dire(M, 'encore-la');
    check('… et elle lui parle', await aLu(H.page, 'encore-la', 8000));
    check('… toujours un seul siège pour Manon', (await H.page.textContent('#mini-players')).split('Manon').length === 2);

    console.log('--- La même place, ouverte dans deux onglets ---');
    const n0 = prox.total(), M2 = await M.ctx.newPage();
    M2.on('pageerror', e => { failures++; console.log('  FAIL JS (Manon, 2e onglet) ' + e.message); });
    await M2.goto(URL_APP + '#c=' + code);
    await M2.waitForSelector('#screen-online.active');
    await M2.click('#btn-online-go');
    await M2.waitForSelector('#screen-mini.active', { timeout: 10000 });
    const cede = p => p.waitForFunction(() => /autre écran/.test(document.getElementById('mini-net-banner').textContent), null, { timeout: 9000 }).then(() => true, () => false);
    check('l’onglet d’avant laisse la place, et le dit', await cede(M.page), await banniere(M.page));
    const n1 = prox.total(); await pause(3000);
    check('les deux onglets ne se reprennent pas la place sans fin (' + (n1 - n0) + ' connexions, puis plus aucune)', n1 - n0 <= 8 && prox.total() === n1, [n1 - n0, prox.total() - n1]);
    await M.page.click('#btn-mini-menu'); await M.page.click('#btn-menu-quit'); await M.page.click('#btn-confirm-yes'); await M.page.waitForSelector('#screen-home.active');
    check('celui qui s’est arrêté quitte la partie : l’autre garde sa place sur ce téléphone', await M2.evaluate(() => (JSON.parse(localStorage.getItem('gg-siege') || 'null') || {}).code) === code, await M2.evaluate(() => localStorage.getItem('gg-siege')));
    await M.page.close(); M.page = M2;
    await dire(M, 'depuis-l-autre');
    check('celui qui reste joue', await aLu(H.page, 'depuis-l-autre', 8000));

    console.log('--- La partie de l’hôte, ouverte dans deux onglets ---');
    // un absent est remplacé au bout de 40 s : ici, au bout d'un instant
    const H1 = H.page, H2 = await H.ctx.newPage(), partie = p => p.evaluate(() => localStorage.getItem('gg-partie'));
    await H1.evaluate(() => { const s = window.setTimeout; window.setTimeout = (f, d, ...a) => s(f, d === 40000 ? 200 : d, ...a); }); await branche(H1, 'p4');
    H2.on('pageerror', e => { failures++; console.log('  FAIL JS (Loïc, 2e onglet) ' + e.message); });
    /* une autre page l'a demandée, mais n'est jamais arrivée au relais (fermée aussitôt) : celle-ci continue, et enregistre */
    const reprise = await H1.evaluate(() => { const q = JSON.parse(localStorage.getItem('gg-page')); localStorage.setItem('gg-page', JSON.stringify({ code: q.code, page: 'jamais-la', la: false })); return [q.la, JSON.parse(localStorage.getItem('gg-partie')).ts]; });
    await dire(M, 'encore-toi'); await aLu(H1, 'encore-toi', 8000); await (await H1.evaluate(() => /À vous/.test(document.getElementById('mini-turn').textContent)) ? H1 : M.page).locator('.p4-cell[data-col="5"]').first().click();
    check('une page qui demande la partie sans jamais arriver n’arrête pas celle qui la tient : elle enregistre toujours', reprise[0] === true && await H1.waitForFunction(t => JSON.parse(localStorage.getItem('gg-partie')).ts > t, reprise[1], { timeout: 8000 }).then(() => true, () => false), reprise);
    /* sur un téléphone, l'onglet que l'on ne regarde pas est figé : il n'apprend rien avant qu'on le regarde de nouveau */
    let degele; const gel = new Promise(f => { degele = f; });
    await H1.route('**/gel', r => gel.then(() => r.fulfill({ body: '' })));
    const avantH2 = await discs(M.page), nH = prox.total();
    const fige = H1.evaluate(() => { const x = new XMLHttpRequest(); x.open('GET', 'gel', false); x.send(); });
    await H2.goto(URL_APP);
    await H2.waitForSelector('#btn-reprise');
    await H2.click('#btn-reprise');
    await H2.waitForSelector('#screen-mini.active', { timeout: 10000 });
    await H2.waitForFunction(() => document.getElementById('mini-net-banner').classList.contains('hidden'), null, { timeout: 9000 }).catch(() => {});
    await dire(M, 'pendant-le-somme'); await aLu(H2, 'pendant-le-somme', 8000);
    await (await H2.evaluate(() => /À vous/.test(document.getElementById('mini-turn').textContent)) ? H2 : M.page).locator('.p4-cell[data-col="1"]').first().click();
    await M.page.waitForFunction(n => document.querySelectorAll('.p4-disc:not(.mini)').length > n, avantH2, { timeout: 8000 }).catch(() => {});
    degele(); await fige;
    check('le premier onglet se réveille : la partie continue dans le second, et il le dit', await cede(H1), await banniere(H1));
    await pause(2500);
    check('… sans l’avoir reprise, même un instant : personne ne revient en arrière', prox.total() - nH === 1 && await discs(M.page) === avantH2 + 1 && await discs(H2) === avantH2 + 1, [prox.total() - nH, avantH2, await discs(M.page), await discs(H2)]);
    const garde = await partie(H2), poses = await discs(H2), vieux = await discs(H1);
    await pause(3500);
    check('… et il s’arrête là : l’ordinateur n’y joue pour personne', /autre écran/.test(await banniere(H1)) && await discs(H1) === vieux, [await banniere(H1), vieux, await discs(H1)]);
    const touche = await H1.evaluate(() => { window.__toasts.length = 0; const r = window.__joue({ t: 'drop', col: 2 }); return new Promise(f => setTimeout(() => f([r, window.__toasts.slice()]), 100)); });
    check('… ni lui ni personne n’y joue plus, et il dit pourquoi', touche[0] === false && /autre écran/.test(touche[1].join()) && await discs(H1) === vieux, touche);
    await H1.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    check('… sans rien enregistrer par-dessus', JSON.parse(await partie(H2)).ts === JSON.parse(garde).ts);
    await H2.waitForFunction(() => document.getElementById('mini-net-banner').classList.contains('hidden'), null, { timeout: 9000 }).catch(() => {});
    await dire(M, 'dans-le-second');
    check('Manon joue avec le second', !(await banniere(H2)) && await aLu(H2, 'dans-le-second', 8000), await banniere(H2));
    // un coup de plus dans le second, puis « Reconnecter » dans le premier : il reprend la partie telle qu'elle est
    const joueur = await H2.evaluate(() => /À vous/.test(document.getElementById('mini-turn').textContent)) ? H2 : M.page;
    await joueur.locator('.p4-cell[data-col="0"]').first().click();
    await H2.waitForFunction(n => document.querySelectorAll('.p4-disc:not(.mini)').length > n, poses, { timeout: 8000 }).catch(() => {});
    await pause(600);
    await H1.click('#btn-mini-reconnect');
    check('« Reconnecter » dans le premier : c’est lui qui reprend', await cede(H2), await banniere(H2));
    await H1.waitForFunction(() => document.getElementById('mini-net-banner').classList.contains('hidden'), null, { timeout: 9000 }).catch(() => {});
    check('… avec le coup joué dans l’autre', await discs(H1) === poses + 1 && await discs(M.page) === poses + 1, [poses, await discs(H1), await discs(M.page)]);
    await H2.close();
    await dire(M, 'dans-le-premier');
    check('… et la partie continue', !(await banniere(H1)) && await aLu(H1, 'dans-le-premier', 8000), await banniere(H1));

    console.log('--- Fin de partie : revanche demandée par l’invitée, changement de jeu ---');
    // P4 se joue en manches : on affiche l'écran de fin des deux côtés. L'hôte vient de reprendre la partie : un état encore en route
    // (il redemande qui est là au bout de 1,2 s) le refermerait chez l'invitée, dont la partie n'est pas vraiment finie. On attend le calme
    await pause(2500);
    const finie = async p => { for (let i = 0; i < 12; i++) { await p.evaluate(() => GG.__finDePartie()); await pause(1000); if (await p.locator('#overlay-end:not(.hidden)').count()) return; } };
    await Promise.all([finie(H.page), finie(M.page)]);
    await M.page.waitForSelector('#overlay-end:not(.hidden)', { timeout: 10000 });
    check('l’invitée voit « Je veux la revanche »', /revanche/i.test(await M.page.textContent('#btn-end-new')) &&
      await M.page.locator('#btn-end-new:not(.hidden)').count() === 1);
    await M.page.click('#btn-end-new');
    await H.page.waitForFunction(() => /Manon/.test(document.getElementById('end-revanches').textContent),
      null, { timeout: 8000 }).catch(() => {});
    check('l’hôte voit qui est partant', /Partant.*Manon/.test(await H.page.textContent('#end-revanches')),
      await H.page.textContent('#end-revanches'));
    check('l’hôte peut changer de jeu', await H.page.locator('#btn-end-switch:not(.hidden)').count() === 1);
    await H.page.click('#btn-end-switch');
    await H.page.waitForSelector('#overlay-switch:not(.hidden)');
    const proposes = await H.page.$$eval('#switch-jeux .game-tile', l => l.map(x => x.dataset.g));
    check('jeux proposés pour 2 joueurs (morpion oui, solitaire non)',
      proposes.indexOf('morpion') !== -1 && proposes.indexOf('solitaire') === -1, proposes);
    await H.page.click('#switch-jeux .game-tile[data-g="morpion"]');
    await H.page.waitForSelector('#screen-mini.active');
    await M.page.waitForFunction(() => document.body.getAttribute('data-jeu') === 'morpion', null, { timeout: 10000 })
      .catch(() => {});
    check('toute la bande passe au Morpion, sans nouveau code',
      (await M.page.evaluate(() => document.body.getAttribute('data-jeu'))) === 'morpion' &&
      await M.page.locator('#overlay-end:not(.hidden)').count() === 0);

    console.log('--- Un ami arrive en retard : il joue à la partie suivante ---');
    const N = await telephone('Nina');
    await N.page.goto(URL_APP + '#c=' + code);
    await N.page.waitForSelector('#screen-online.active');
    await N.page.fill('#online-name', 'Nina');
    await N.page.click('#btn-online-go');
    await N.page.waitForFunction(() => /suivante/.test(document.getElementById('online-waiting').textContent),
      null, { timeout: 8000 }).catch(() => {});
    check('Nina patiente en salle d’attente (pas refusée)',
      /suivante/.test(await N.page.textContent('#online-waiting')), await N.page.textContent('#online-waiting'));
    for (let k = 0; k < 2; k++) {
      const qui = await H.page.evaluate(() => /À vous/.test(document.getElementById('mini-turn').textContent)) ? H.page : M.page;
      await qui.locator('#mini-area button:not([disabled])').first().click();
      await pause(700);
    }
    check('pendant qu’ils jouent, rien ne bouge chez elle', await N.page.locator('#screen-online.active').count() === 1 &&
      !(await N.page.evaluate(() => window.GGMotsTest.etat())) && !N.erreurs.length, N.erreurs);

    console.log('--- L’invitée quitte : l’hôte le sait ---');
    await M.page.click('#btn-mini-menu');
    await M.page.click('#btn-menu-quit');
    await M.page.click('#btn-confirm-yes');
    await pause(800);
    check('l’hôte sait que Manon a quitté (et non « déconnectée ») : l’ordinateur prend sa place',
      /Manon a quitté|ordinateur joue pour Manon/.test(await banniere(H.page)) && !/déconnect/.test(await banniere(H.page)),
      await banniere(H.page));

    console.log('--- L’hôte change de jeu : Nina entre dans la partie ---');
    await H.page.evaluate(() => GG.__finDePartie());
    check('l’hôte voit que Nina attend', /Nina attend/.test(await H.page.textContent('#end-revanches')),
      await H.page.textContent('#end-revanches'));
    await H.page.click('#btn-end-switch');
    await H.page.waitForSelector('#overlay-switch:not(.hidden)');
    await H.page.click('#switch-jeux .game-tile[data-g="p4"]');
    await N.page.waitForSelector('#screen-mini.active', { timeout: 10000 }).catch(() => {});
    check('Nina joue à la partie suivante', await N.page.locator('#screen-mini.active').count() === 1);
    check('Manon, partie, n’en est plus', !/Manon/.test(await H.page.textContent('#mini-players')),
      await H.page.textContent('#mini-players'));

    console.log('--- L’hôte arrête : tout le monde est prévenu tout de suite ---');
    await H.page.click('#btn-mini-menu');
    await H.page.click('#btn-menu-quit');
    await H.page.click('#btn-confirm-yes');
    await N.page.waitForSelector('#screen-home.active', { timeout: 5000 }).catch(() => {});
    check('Nina revient à l’accueil avec un message', await N.page.locator('#screen-home.active').count() === 1);
    for (const t of [H, M, N]) await t.ctx.close();
  }

  /* ------------------------------------------------------------------ */
  console.log('--- Scrabble : la connexion saute, les lettres posées restent posées ---');
  {
    const { H, G } = await table('mots', 'Loïc', ['Manon']), M = G[0];
    await H.page.click('#btn-host-start');
    for (const t of [H, M]) await t.page.waitForSelector('#screen-game.active', { timeout: 20000 });
    const mots = p => p.evaluate(() => { const s = GGMotsTest.etat(); return { n: s.history.length, tour: s.current, rang: s.players[1].rack.join(''),
      posees: [...document.querySelectorAll('#board .tile.new')].map(e => e.textContent.replace(/\d/g, '').trim()).sort().join('') }; });
    const maMain = p => p.waitForFunction(() => !document.getElementById('btn-pass').disabled, null, { timeout: 20000 });
    const passe = async p => { await maMain(p); await p.click('#btn-pass'); await p.waitForSelector('#overlay-confirm:not(.hidden)'); await p.click('#btn-confirm-yes'); };
    if ((await mots(H.page)).tour === 0) await passe(H.page);
    await maMain(M.page);
    // elle range ses lettres (à l'envers), puis en pose deux
    await M.page.evaluate(() => { const s = GGMotsTest.etat(); s.players[1].rack = ['E', 'T', 'A', 'S', 'R', 'I', 'N']; });
    await H.page.evaluate(() => { const s = GGMotsTest.etat(); s.players[1].rack = ['N', 'I', 'R', 'S', 'A', 'T', 'E']; });
    await M.page.evaluate(() => GGMotsTest.rendu());
    for (const i of [112, 113]) { await M.page.locator('#rack .rack-tile').first().click(); await M.page.locator('#board .cell[data-i="' + i + '"]').click(); }
    const avant = await mots(M.page);
    check('deux lettres posées, pas encore jouées', avant.posees === 'ET' && avant.rang === 'ETASRIN', avant);
    prox.couperTelephone(i => i.includes('r=h'));
    prox.liberer();
    await pause(3500);
    check('l’hôte a perdu puis retrouvé le réseau : elles sont toujours posées', JSON.stringify(await mots(M.page)) === JSON.stringify(avant), [avant, await mots(M.page)]);
    prox.couperTelephone(i => i.includes('r=g'));
    await pause(3000);
    check('elle aussi : toujours posées, et le chevalet rangé comme elle l’a rangé', JSON.stringify(await mots(M.page)) === JSON.stringify(avant) && !(await banniere(M.page)), [avant, await mots(M.page), await banniere(M.page)]);
    await M.page.click('#btn-play');
    for (const p of [H.page, M.page]) await p.waitForFunction(n => GGMotsTest.etat().history.length > n, avant.n, { timeout: 8000 }).catch(() => {});
    check('et le mot se joue', (await mots(H.page)).n === avant.n + 1 && !(await mots(M.page)).posees, [await mots(H.page), await mots(M.page)]);

    /* l'hôte joue, et son appli est tuée avant de l'avoir enregistré : rouverte, elle est un coup plus tôt, et il joue autre chose pendant que Manon n'a plus
       de réseau. À son retour, le compte des coups y est, pas le plateau : la lettre qu'elle avait posée serait sur une case prise */
    await maMain(H.page); await H.page.evaluate(() => { const s = GGMotsTest.etat(); s.players[0].rack = ['A', 'S', 'T', 'E', 'R', 'I', 'L']; }); await pause(400);
    const garde = await H.page.evaluate(() => { const sv = JSON.parse(localStorage.getItem('gg-partie')); sv.state.players[0].rack = ['A', 'S', 'T', 'E', 'R', 'I', 'L']; return sv; });
    await H.page.waitForFunction(() => GGMotsTest.dico(), null, { timeout: 30000 }); const autre = (await H.page.evaluate(() => GGMotsTest.suggestion('moyen'))).placements;
    await passe(H.page); await maMain(M.page); await M.page.locator('#rack .rack-tile').first().click(); await M.page.locator('#board .cell[data-i="' + autre[0].index + '"]').click();
    const posee = await mots(M.page); prox.refuse = i => i.includes('r=g'); prox.couperTelephone(i => i.includes('r=g')); prox.liberer(); await H.page.close();
    const R = await H.ctx.newPage(); R.on('pageerror', e => { failures++; console.log('  FAIL JS (Loïc, rouvert) ' + e.message); }); await R.goto(URL_APP);
    await R.evaluate(g => { g.ts = Date.now(); localStorage.setItem('gg-partie', JSON.stringify(g)); }, garde); await R.reload(); await R.click('#btn-reprise'); await R.waitForSelector('#screen-game.active', { timeout: 20000 }); await maMain(R);
    for (const x of autre) { await R.locator('#rack .rack-tile').filter({ hasText: x.letter }).first().click(); await R.locator('#board .cell[data-i="' + x.index + '"]').click(); }
    await R.click('#btn-play'); await R.waitForFunction(n => GGMotsTest.etat().history.length === n, posee.n, { timeout: 8000 }).catch(() => {});
    prox.refuse = null; await M.page.evaluate(() => window.dispatchEvent(new Event('online')));
    const meme = await M.page.waitForFunction(i => !!GGMotsTest.etat().board[i], autre[0].index, { timeout: 15000 }).then(() => true, () => false);
    const fin = await mots(M.page); check('l’hôte tué net a rejoué autre chose : sa lettre n’est pas restée sur une case prise', posee.posees.length === 1 && meme && fin.n === posee.n && !fin.posees, [posee, meme, fin, autre.map(x => x.letter + x.index)]);
    for (const t of [H, M]) await t.ctx.close();
  }

  /* ------------------------------------------------------------------ */
  console.log('--- Petit Bac : l’hôte change d’onglet en pleine manche, puis revient au premier ---');
  {
    const { H, G } = await table('bac', 'Loïc', ['Manon']), M = G[0], H1 = H.page, cede = p => p.waitForFunction(() => /autre écran/.test(document.getElementById('mini-net-banner').textContent), null, { timeout: 9000 }).then(() => true, () => false);
    /* le minuteur de la manche (45 s), tenu ici : on le fait sonner quand on veut, s'il n'a pas été arrêté */
    await H1.evaluate(() => { const s = window.setTimeout, c = window.clearTimeout, L = []; window.setTimeout = (f, d, ...a) => { const id = s(f, d, ...a); if (d === 45000) L.push({ id, f }); return id; };
      window.clearTimeout = id => { for (let i = L.length; i--;) if (L[i].id === id) L.splice(i, 1); c(id); }; window.__sonne = () => { const l = L.slice(); l.forEach(x => x.f()); return l.length; }; });
    for (const p of [H1, M.page]) await branche(p, 'bac'); await lancer(H, G);
    const ou = p => p.evaluate(() => { const s = window.__etat(); return s ? s.phase + ' ' + s.round : ''; }), vu = (p, q) => p.waitForFunction(x => { const s = window.__etat(); return s && s.phase + ' ' + s.round === x; }, q, { timeout: 8000 }).then(() => true, () => false);
    await H1.evaluate(() => { window.__joue({ t: 'config', duree: 45, manches: 3, claude: false }); window.__joue({ t: 'start', mode: 'ensemble' }); });
    const partie = await vu(M.page, 'answers 1'), H2 = await H.ctx.newPage(); H2.on('pageerror', e => { failures++; console.log('  FAIL JS (Loïc, 2e onglet) ' + e.message); });
    await H2.goto(URL_APP); await H2.waitForSelector('#btn-reprise'); await branche(H2, 'bac'); await H2.click('#btn-reprise'); await H2.waitForSelector('#screen-mini.active', { timeout: 10000 });
    check('la manche commence dans le premier, et continue dans le second', partie && await cede(H1) && await ou(H2) === 'answers 1', [partie, await banniere(H1), await ou(H2)]);
    const sonnes = await H1.evaluate(() => window.__sonne()); await pause(300);
    check('le minuteur du premier sonne : il n’y joue plus rien', sonnes === 1 && await ou(H1) === 'answers 1' && await ou(M.page) === 'answers 1', [sonnes, await ou(H1), await ou(M.page)]);
    /* Manon retrouvée par le second onglet : c'est avec lui que l'on finit la manche */
    const calme = p => p.waitForFunction(() => document.getElementById('mini-net-banner').classList.contains('hidden'), null, { timeout: 9000 }).then(() => true, () => false);
    for (const p of [H2, M.page]) await calme(p);
    for (const [a, apres] of [[{ t: 'answers', list: ['x'] }, 'vote 1'], [{ t: 'vote', grid: {} }, 'result 1']]) { for (const p of [H2, M.page]) await p.evaluate(x => window.__joue(x), a); for (const p of [H2, M.page]) await vu(p, apres); }
    await H2.evaluate(() => window.__joue({ t: 'start' })); const deux = await vu(M.page, 'answers 2'); await pause(600); // le temps que le second l'enregistre
    await H1.click('#btn-mini-reconnect'); const rendu = await cede(H2); await calme(H1);
    const restes = await H1.evaluate(() => window.__sonne()); await pause(300);
    check('« Reconnecter » dans le premier, à la manche suivante : le minuteur de l’ancienne ne la coupe pas', deux && rendu && restes === 0 && await ou(H1) === 'answers 2' && await ou(M.page) === 'answers 2', [deux, rendu, restes, await ou(H1), await ou(M.page)]);
    for (const t of [H, M]) await t.ctx.close();
  }

  /* ------------------------------------------------------------------ */
  console.log('--- Un invité quitte : la partie ne reste pas figée sur son tour ---');
  {
    const { H, G } = await table('yams', 'Hôte', ['Manon', 'Paul']);
    await lancer(H, G);
    const [M, P] = G;
    await M.page.click('#btn-mini-menu');
    await M.page.click('#btn-menu-quit');
    await M.page.click('#btn-confirm-yes');
    await H.page.waitForFunction(() => /ordinateur joue pour Manon/.test(document.getElementById('mini-net-banner').textContent),
      null, { timeout: 8000 }).catch(() => {});
    check('l’hôte est prévenu : l’ordinateur joue pour Manon', /ordinateur joue pour Manon/.test(await banniere(H.page)),
      await banniere(H.page));
    // l'hôte joue son tour : lancer, choisir une case, confirmer
    await H.page.waitForSelector('[data-a="roll"]', { timeout: 8000 });
    await pause(500);
    await H.page.click('[data-a="roll"]');
    await H.page.waitForSelector('.ym-ligne.possible', { timeout: 8000 });
    await H.page.locator('.ym-ligne.possible[data-cat="chance"]').click();
    await H.page.click('[data-a="marque"]');
    // tour de Manon (partie) : l'ordinateur le joue, puis c'est à Paul
    await P.page.waitForFunction(() => /À vous/.test(document.getElementById('mini-turn').textContent),
      null, { timeout: 30000 }).catch(() => {});
    check('le tour de Manon est joué pour elle : c’est à Paul', /À vous/.test(await P.page.textContent('#mini-turn')),
      await P.page.textContent('#mini-turn'));
    for (const t of [H, M, P]) await t.ctx.close();
  }

  /* ------------------------------------------------------------------ */
  console.log('--- L’hôte recharge pendant que Manon est absente : l’ordinateur finit par jouer pour elle ---');
  {
    const { H, G } = await table('p4', 'Loïc', ['Manon']), M = G[0], H1 = H.page;
    const joue = (p, a) => p.evaluate(x => window.__joue(x), a), aQui = p => p.evaluate(() => { const s = window.__etat(); return s ? s.current : -1; }), ont = (p, n) => p.waitForFunction(k => document.querySelectorAll('.p4-disc:not(.mini)').length === k, n, { timeout: 9000 }).then(() => true, () => false);
    const calme = p => p.waitForFunction(() => document.getElementById('mini-net-banner').classList.contains('hidden'), null, { timeout: 12000 }).then(() => true, () => false);
    for (const p of [H1, M.page]) await branche(p, 'p4'); await lancer(H, G);
    let n = 0; if (await aQui(H1) === 0) { await joue(H1, { t: 'drop', col: 6 }); n = 1; } for (const p of [H1, M.page]) await ont(p, n);
    await pause(500); // le temps que l'hôte l'enregistre
    prox.refuse = i => i.includes('r=g'); prox.couperTelephone(i => i.includes('r=g'));
    /* quarante secondes d'absence : ici, une seconde et demie */
    await H1.addInitScript(() => { const s = window.setTimeout; window.setTimeout = (f, d, ...a) => s(f, d === 40000 ? 1500 : d, ...a); });
    await H1.reload(); await H1.waitForSelector('#btn-reprise'); await branche(H1, 'p4'); await H1.click('#btn-reprise'); await H1.waitForSelector('#screen-mini.active', { timeout: 10000 });
    check('c’était à elle : l’ordinateur joue, et la partie avance', await ont(H1, n + 1) && await aQui(H1) === 0 && /ordinateur joue pour Manon/.test(await banniere(H1)), [n, await discs(H1), await aQui(H1), await banniere(H1)]);
    prox.refuse = null; await M.page.evaluate(() => window.dispatchEvent(new Event('online')));
    const revenue = await calme(M.page) && await calme(H1); await joue(H1, { t: 'drop', col: 6 }); await ont(M.page, n + 2); await pause(2500);
    check('elle revient : c’est de nouveau elle qui joue', revenue && await discs(H1) === n + 2 && await aQui(H1) === 1 && await joue(M.page, { t: 'drop', col: 0 }) !== false && await ont(H1, n + 3), [revenue, n, await discs(H1), await aQui(H1), await banniere(H1), await banniere(M.page)]);

    console.log('--- La série se termine dans un second onglet : « Reconnecter » dans le premier ne la ramène pas ---');
    await pause(500); const H2 = await H.ctx.newPage(); H2.on('pageerror', e => { failures++; console.log('  FAIL JS (Loïc, 2e onglet) ' + e.message); });
    await H2.goto(URL_APP); await H2.waitForSelector('#btn-reprise'); await branche(H2, 'p4'); await H2.click('#btn-reprise'); await H2.waitForSelector('#screen-mini.active', { timeout: 10000 });
    const arrete = await H1.waitForFunction(() => /autre écran/.test(document.getElementById('mini-net-banner').textContent), null, { timeout: 9000 }).then(() => true, () => false); await calme(H2); await calme(M.page);
    await joue(H2, { t: 'serie', n: 1 }); const etat = p => p.evaluate(() => { const s = window.__etat(); return s ? { fini: !!s.fini, manche: s.manche, coups: s.coups } : null; });
    for (let k = 0; k < 12 && !(await H2.evaluate(() => window.__etat().roundOver)); k++) { const moi = await aQui(H2) === 0, d = await discs(H2); await joue(moi ? H2 : M.page, { t: 'drop', col: moi ? 5 : (k >> 1) % 2 ? 1 : 2 }); for (const p of [H2, M.page]) await ont(p, d + 1); }
    const finie = p => p.waitForFunction(() => { const s = window.__etat(); return !!(s && s.fini); }, null, { timeout: 12000 }).then(() => true, () => false), bout = await finie(H2) && await finie(M.page); await pause(400);
    const efface = await H2.evaluate(() => !localStorage.getItem('gg-partie')), avant = JSON.stringify(await etat(M.page));
    await H1.evaluate(() => { window.__toasts.length = 0; }); await H1.click('#btn-mini-reconnect'); await H1.waitForSelector('#screen-home.active', { timeout: 6000 }).catch(() => {}); await pause(1500);
    check('la série finie, la sauvegarde est rendue', arrete && bout && efface, [arrete, bout, efface, await etat(H2)]);
    check('… « Reconnecter » dans le premier ramène à l’accueil, et le dit', await H1.locator('#screen-home.active').count() === 1 && /finie/.test((await H1.evaluate(() => window.__toasts)).join()), await H1.evaluate(() => window.__toasts));
    check('… et chez Manon rien ne revient en arrière', JSON.stringify(await etat(M.page)) === avant && (await etat(M.page)).fini && !(await banniere(H2)), [avant, await etat(M.page), await banniere(H2)]);
    for (const t of [H, M]) await t.ctx.close();
  }

  /* ------------------------------------------------------------------ */
  console.log('--- Homonymes : deux « Joueur » ---');
  {
    const { H, G } = await table('huit', 'Hôte', ['Joueur', 'Joueur']);
    // le salon montre les prénoms attribués (le jeu peut masquer les badges)
    const noms = await H.page.textContent('#lobby-list');
    check('le second devient « Joueur 2 »', /Joueur 2/.test(noms), noms);
    await lancer(H, G);
    const J2 = G[1];
    const J1 = G[0];
    // l'appli de « Joueur 2 » se recharge : l'accueil propose de revenir
    await J2.page.reload();
    await J2.page.waitForSelector('#catalog .game-tile');
    check('invité rechargé : carte « Revenir dans la partie » sur l’accueil',
      /Revenir dans la partie/.test(await J2.page.textContent('#home-reprise')), await J2.page.textContent('#home-reprise'));
    await J2.page.click('#btn-reprise');
    await J2.page.waitForSelector('#screen-mini.active', { timeout: 10000 }).catch(() => {});
    check('« Joueur 2 » retrouve SA place d’un appui (jeton)',
      await J2.page.locator('#screen-mini.active').count() === 1 && !(await banniere(H.page)), await banniere(H.page));
    // l'autre « Joueur » tape son prénom et le code à la main : le code est déjà rempli
    await J1.page.reload();
    await J1.page.waitForSelector('#catalog .game-tile');
    await J1.page.click('#btn-home-online');
    check('code de la partie prérempli après un rechargement', (await J1.page.inputValue('#online-code')).length === 6);
    await J1.page.fill('#online-name', 'Joueur');
    await J1.page.click('#btn-online-go');
    await J1.page.waitForSelector('#screen-mini.active', { timeout: 10000 }).catch(() => {});
    check('« Joueur » retrouve aussi sa place', await J1.page.locator('#screen-mini.active').count() === 1 &&
      !(await banniere(H.page)), await banniere(H.page));
    for (const t of [H].concat(G)) await t.ctx.close();
  }

  /* ------------------------------------------------------------------ */
  console.log('--- 12 joueurs : un bavard ne fait pas tomber la partie ---');
  {
    const noms = [];
    for (let i = 1; i <= 11; i++) noms.push('Ami' + i);
    const { H, G } = await table('quiz', 'Hôte', noms);
    await lancer(H, G);
    const avant = (await sortants(H.page)).length;
    const B = G[0];
    await B.page.evaluate(() => { const b = document.getElementById('btn-mini-chat'); if (b) b.click(); });
    await B.page.waitForSelector('.chat-q');
    // 30 émojis d'affilée, sans attendre (une vraie rafale)
    await B.page.evaluate(() => { const q = document.querySelector('.chat-q'); for (let k = 0; k < 30; k++) q.click(); });
    await pause(1500);
    const envois = (await sortants(H.page)).length - avant;
    check('30 émojis d’un invité : l’hôte envoie peu (' + envois + ' messages)', envois < 60, envois);
    check('le bavard est freiné', await B.page.evaluate(() => window.__toasts.some(t => /Doucement/.test(t))));
    const dernier = G[10];
    check('les autres reçoivent la conversation', await aLu(dernier.page, '👍'));
    check('l’hôte est toujours là', !(await banniere(dernier.page)), await banniere(dernier.page));
    for (const t of [H].concat(G)) await t.ctx.close();
  }

  await browser.close();
  await prox.fermer();
  await relais.arreter();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nTests du jeu en ligne (V2) OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
