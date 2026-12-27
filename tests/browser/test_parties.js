/*
 * Les parties gardées : quoi que l'on touche à l'accueil, une partie commencée ne se perd pas. Mon profil, une invitation à laquelle on renonce,
 * un simulateur, un autre jeu : elle attend, et revient quand on a fini. Quitter un écran n'efface que la partie que l'on y jouait.
 * Une table à jetons que l'on ne reprendra plus se règle. Un dictionnaire qui tarde n'ouvre rien par-dessus ce que l'on fait entre-temps.
 *   GG_URL=http://localhost:8642/index.html node tests/browser/test_parties.js [accueil|jetons|dictionnaire|place]
 */
const { chromium } = require('playwright');
const URL_APP = (process.env.GG_URL || 'http://localhost:8642/index.html');
const seul = process.argv[2], partie = nom => !seul || seul === nom;
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const pause = ms => new Promise(r => setTimeout(r, ms));
const { demarrer } = require('../relais-local.js');      // jamais le vrai relais : seulement celui de cet essai

(async () => {
  const relais = await demarrer(0, { grace: 20000 });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  async function telephone(w, h, autre) { // autre : un autre relais que celui de l'essai
    const ctx = await browser.newContext({ viewport: { width: w || 412, height: h || 780 }, serviceWorkers: 'block' });
    await ctx.addInitScript(url => {
      try {
        localStorage.setItem('gg-bienvenue-vu', 'true'); localStorage.setItem('gg-relais', url);
        if (!localStorage.getItem('gg-jetons')) localStorage.setItem('gg-jetons', JSON.stringify({ n: 10000, ts: Date.now(), vu: Date.now(), demi: 0 }));
        const jours = +(localStorage.getItem('essai-jours') || 0), vrai = Date.now; if (jours) Date.now = () => vrai.call(Date) + jours * 86400000;
      } catch (e) {}
    }, (autre || relais).url);
    return page(ctx);
  }
  async function page(ctx, suite) {
    const p = await ctx.newPage();
    p.setDefaultTimeout(20000);
    p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
    await p.goto(URL_APP + (suite || ''));
    await p.waitForSelector('#catalog .game-tile', { state: 'attached' });
    return p;
  }
  /* la partie est enregistrée un quart de seconde après chaque coup : on attend que ce soit écrit, au lieu de compter les secondes */
  const garde = p => p.evaluate(() => { const l = k => JSON.parse(localStorage.getItem(k) || 'null'), n = x => x && (x.type === 'mots' ? 'mots' : x.jeu); return { la: n(l('gg-partie')), cote: (l('gg-parties') || []).map(n) }; });
  const attendGarde = async (p, la, cote) => {
    const veut = JSON.stringify({ la, cote: cote || [] });
    let vu; for (let i = 0; i < 60 && (vu = JSON.stringify(await garde(p))) !== veut; i++) await pause(100);
    return vu === veut;
  };
  const quitter = async p => { await p.click('#btn-mini-menu'); await p.click('#btn-menu-quit'); await p.click('#btn-confirm-yes'); await p.waitForSelector('#screen-home.active'); };
  const carte = async p => (await p.locator('#btn-reprise').count()) ? (await p.innerText('#btn-reprise')).replace(/\s+/g, ' ') : '';
  const jetons4 = p => p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('gg-partie')).state.grid));
  const solde = p => p.evaluate(() => { const d = JSON.parse(localStorage.getItem('gg-jetons')); return d.n + (d.demi ? 0.5 : 0); });
  /* seul contre l'ordinateur ; l'ordinateur a répondu, c'est de nouveau à moi */
  const aMoi = p => p.waitForFunction(() => /À vous/.test(document.getElementById('mini-turn').textContent));
  async function p4(p, col) {
    await p.click('.game-tile[data-g="p4"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start');
    await p.waitForSelector('.p4-cell'); await aMoi(p); await pause(500);
    await p.locator('.p4-cell[data-col="' + (col === undefined ? 3 : col) + '"]').first().click();
    await p.waitForFunction(() => document.querySelectorAll('.p4-disc:not(.mini)').length >= 2); await aMoi(p);
  }
  /* une table en ligne, sur le relais de l'essai : l'hôte ouvre, un ami rejoint avec le code */
  async function heberge(h, jeu, nom) {
    await h.click('.game-tile[data-g="' + jeu + '"]'); await h.click(jeu === 'mots' ? '#btn-mode-online' : '#btn-mini-online'); await h.fill('#host-name', nom); await h.click('#btn-host-create');
    await h.waitForSelector('#host-step-lobby:not(.hidden)'); return (await h.textContent('#host-code-big')).trim();
  }
  async function rejoint(q, code, nom, h, combien) {
    await q.click('#btn-home-online'); await q.fill('#online-code', code); await q.fill('#online-name', nom); await q.click('#btn-online-go'); await q.waitForSelector('#online-lobby:not(.hidden)');
    await h.waitForFunction(n => document.querySelectorAll('#lobby-list .lobby-row').length === n, combien);
  }
  async function morpion(p) {
    await p.click('.game-tile[data-g="morpion"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start');
    await p.waitForSelector('#screen-mini.active');
  }

  if (partie('accueil')) {
    console.log('--- Une partie attend : on touche à tout, sauf à elle ---');
    const p = await telephone();
    await p4(p); check('Puissance 4 commencé : la partie est gardée', await attendGarde(p, 'p4'), await garde(p));
    await p.reload(); await p.waitForSelector('#btn-reprise');
    const grille = await jetons4(p);                                                         // en partant, la page a enregistré le dernier coup
    check('au retour dans l’appli, l’accueil propose de la reprendre', /Reprendre : Puissance 4/.test(await carte(p)) && !/autre/.test(await carte(p)), await carte(p));

    await p.click('#btn-profil'); await p.waitForSelector('#screen-profil.active'); await p.click('#screen-profil [data-back]'); await p.waitForSelector('#screen-home.active');
    check('« Mon profil », puis « Retour » : elle attend toujours', /Puissance 4/.test(await carte(p)) && (await jetons4(p)) === grille, await garde(p));

    await p.goto(URL_APP + '?jeu=morpion&de=Mamie#c=ABCDEF'); await p.waitForSelector('#screen-online.active'); await p.click('#screen-online [data-back]'); await p.waitForSelector('#screen-home.active');
    check('une invitation à laquelle on renonce : elle attend toujours', /Puissance 4/.test(await carte(p)) && (await jetons4(p)) === grille, await garde(p));

    for (const [jeu, menu] of [['voiture', '[data-a="onglet"]'], ['avion', '[data-a="onglet"]'], ['quad', '.qd']]) {
      await p.click('.game-tile[data-g="' + jeu + '"]'); await p.locator(menu + ':visible').first().waitFor(); await pause(400);
      await p.click('#btn-mini-menu'); await p.click('#btn-menu-quit'); await p.waitForSelector('#screen-home.active');
      check('le menu d’un simulateur ouvert, puis quitté (' + jeu + ') : elle attend toujours', /Puissance 4/.test(await carte(p)) && (await jetons4(p)) === grille, await garde(p));
    }
    await p.click('.game-tile[data-g="morpion"]'); await p.waitForSelector('#screen-mini-setup.active'); await p.click('#screen-mini-setup [data-back]'); await p.waitForSelector('#screen-home.active');
    check('un autre jeu ouvert, puis « Retour » sans jouer : elle attend toujours', /Puissance 4/.test(await carte(p)) && (await jetons4(p)) === grille, await garde(p));

    console.log('--- Un autre jeu commencé entre-temps ---');
    await morpion(p);
    check('un morpion commencé : le Puissance 4 est mis de côté, pas effacé', await attendGarde(p, 'morpion', ['p4']), await garde(p));
    await p.reload(); await p.waitForSelector('#btn-reprise');
    check('l’accueil propose la dernière jouée, et dit qu’une autre attend', /Reprendre : Morpion/.test(await carte(p)) && /Une autre partie attend/.test(await carte(p)), await carte(p));
    check('… sur une ligne de plus, sans rien pousser hors de la carte', await p.evaluate(() => { const c = document.getElementById('btn-reprise').getBoundingClientRect(), n = document.querySelector('#btn-reprise .rp-n').getBoundingClientRect(), g = document.querySelector('#btn-reprise .rp-go').getBoundingClientRect(); return n.right <= g.left && n.bottom <= c.bottom && document.documentElement.scrollWidth <= innerWidth; }));
    await p.click('#btn-reprise'); await p.waitForSelector('#screen-mini.active'); await quitter(p);
    check('le morpion quitté : lui seul s’en va, et le Puissance 4 est de nouveau proposé', /Reprendre : Puissance 4/.test(await carte(p)) && !/autre/.test(await carte(p)) && JSON.stringify(await garde(p)) === '{"la":"p4","cote":[]}', [await carte(p), await garde(p)]);
    await p.click('#btn-reprise'); await p.waitForSelector('.p4-cell'); await aMoi(p); await pause(400);
    check('… et il reprend avec la même grille', (await jetons4(p)) === grille, [await jetons4(p), grille]);
    await p.locator('.p4-cell[data-col="0"]').first().click(); await p.waitForFunction(n => document.querySelectorAll('.p4-disc:not(.mini)').length > n, 3); await pause(500);
    check('… un coup de plus : toujours une seule partie gardée, la même', JSON.stringify(await garde(p)) === '{"la":"p4","cote":[]}' && (await jetons4(p)) !== grille, await garde(p));

    console.log('--- « Oublier » ne vise que celle que l’on voit ---');
    await p.reload(); await p.waitForSelector('#btn-reprise'); await morpion(p); await attendGarde(p, 'morpion', ['p4']); await p.reload(); await p.waitForSelector('#btn-reprise-x');
    await p.click('#btn-reprise-x'); await p.click('#btn-confirm-yes'); await pause(300);
    check('le morpion oublié : le Puissance 4 est proposé à sa place', /Puissance 4/.test(await carte(p)) && JSON.stringify(await garde(p)) === '{"la":"p4","cote":[]}', [await carte(p), await garde(p)]);
    await p.click('#btn-reprise-x'); await p.click('#btn-confirm-yes'); await pause(300);
    check('… et lui oublié aussi : plus rien', !(await carte(p)) && JSON.stringify(await garde(p)) === '{"la":null,"cote":[]}', await garde(p));
    await p.context().close();
  }

  if (partie('accueil')) {
    console.log('--- Deux pages de l’appli, un jeu dans chacune ---');
    const p = await telephone(); await p4(p); await attendGarde(p, 'p4');
    const q = await page(p.context()); await morpion(q); await attendGarde(q, 'morpion', ['p4']);
    await p.bringToFront(); await p.locator('.p4-cell[data-col="1"]').first().click();
    check('la première joue encore : aucune des deux parties ne prend la place de l’autre', await attendGarde(p, 'p4', ['morpion']), await garde(p));
    await quitter(p);
    check('elle quitte la sienne : celle de la seconde reste', JSON.stringify(await garde(p)) === '{"la":"morpion","cote":[]}', await garde(p));
    await p.context().close();
  }

  if (partie('accueil')) {
    console.log('--- Trois parties de côté au plus, et celles d’avant les marques ---');
    const p = await telephone();
    await p.evaluate(() => {
      const une = (jeu, noms, min) => ({ v: 2, type: 'mini', jeu, bots: 0, state: GG.byId[jeu].create(noms), me: 0, ts: Date.now() - min * 60000 });
      localStorage.setItem('gg-partie', JSON.stringify(une('yams', ['Léa', 'Marc'], 10)));
      localStorage.setItem('gg-parties', JSON.stringify([une('cochon', ['Léa', 'Marc'], 20), une('bataille', ['Léa', 'Marc'], 30), une('memory', ['Léa', 'Marc'], 40)]));
    });
    await p.reload(); await p.waitForSelector('#btn-reprise');
    check('quatre parties gardées : la dernière jouée, et trois autres', /Yams/i.test(await carte(p)) && /3 autres parties attendent/.test(await carte(p)), await carte(p));
    await p4(p); check('une cinquième : la plus ancienne laisse sa place', await attendGarde(p, 'p4', ['yams', 'cochon', 'bataille']), await garde(p));
    await p.reload(); await p.waitForSelector('#btn-reprise');                              // à l'accueil : la page n'enregistre plus rien en partant
    await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('gg-parties')); l[0].ts -= 15 * 86400000; localStorage.setItem('gg-parties', JSON.stringify(l)); localStorage.removeItem('gg-partie'); });
    await p.reload(); await p.waitForSelector('#btn-reprise');
    check('une partie de plus de deux semaines n’est plus proposée', /Cochon/i.test(await carte(p)) && /Une autre partie attend/.test(await carte(p)), await carte(p));
    await p.click('#btn-reprise'); await p.waitForSelector('#screen-mini.active'); await pause(600);
    check('une partie enregistrée avant les marques se reprend sans se dédoubler', (await garde(p)).cote.filter(x => x === 'cochon').length + ((await garde(p)).la === 'cochon' ? 1 : 0) === 1, await garde(p));
    await p.context().close();
  }

  /* le téléphone vit `jours` plus tard (l'horloge avancée à la main), et le fichier de ce jeu ne vient pas : les deux, jusqu'à nouvel ordre */
  const rouvrir = async p => { await p.reload(); await p.waitForSelector('#catalog .game-tile', { state: 'attached' }); await pause(300); };
  const avance = async (p, jours) => { await p.evaluate(j => localStorage.setItem('essai-jours', j), jours); await rouvrir(p); };
  const sansFichier = async (p, jeu, oui) => { const u = '**/js/games/' + jeu + '.js*'; if (oui) await p.context().route(u, r => r.abort()); else await p.context().unroute(u); await rouvrir(p); };

  if (partie('accueil')) {
    console.log('--- Une partie que l’on ne sait pas montrer aujourd’hui n’est pas perdue ---');
    const p = await telephone(), pareil = async g => { await p.click('#btn-reprise'); await p.waitForSelector('.p4-cell'); await pause(500); const r = await jetons4(p); await rouvrir(p); return r === g; };
    await p4(p); await pause(900); await rouvrir(p); const grille = await jetons4(p);
    await sansFichier(p, 'p4', true); const sans = await carte(p); await morpion(p); await pause(700); const pendant = await garde(p);
    await sansFichier(p, 'p4', false); const avec = await carte(p); await p.click('#btn-reprise'); await p.waitForSelector('#screen-mini.active'); await quitter(p);
    check('le fichier d’un jeu n’est pas venu, une seule fois : sa partie attend, même si l’on joue à autre chose, et revient au lancement suivant', !sans && JSON.stringify(pendant) === '{"la":"morpion","cote":["p4"]}' && /Morpion/.test(avec) && /Une autre partie attend/.test(avec) && /Puissance 4/.test(await carte(p)) && await pareil(grille), [sans, pendant, avec, await carte(p)]);
    await avance(p, 15); const loin = await carte(p); await morpion(p); await pause(700); const la = await garde(p);
    await avance(p, 0); await p.click('#btn-reprise'); await p.waitForSelector('#screen-mini.active'); await quitter(p);
    check('l’horloge avancée de quinze jours, puis remise à l’heure : la partie n’était que cachée, elle revient telle quelle', !loin && JSON.stringify(la) === '{"la":"morpion","cote":["p4"]}' && /Puissance 4/.test(await carte(p)) && await pareil(grille), [loin, la, await carte(p)]);
    /* celles que l’on ne montre pas passent derrière : elles ne chassent personne */
    await p.evaluate(() => { const une = (jeu, jours) => ({ v: 2, type: 'mini', jeu, bots: 0, state: GG.byId[jeu].create(['Léa', 'Marc']), me: 0, ts: Date.now() - jours * 86400000 }); localStorage.setItem('gg-partie', JSON.stringify(une('yams', 15))); localStorage.setItem('gg-parties', JSON.stringify([une('memory', 16), une('cochon', 1), une('bataille', 2)])); });
    await rouvrir(p); await p4(p); check('trop vieille, une partie laisse sa place la première', await attendGarde(p, 'p4', ['cochon', 'bataille', 'yams']), await garde(p));
    await p.context().close();
  }

  if (partie('jetons')) {
    console.log('--- Une table de poker : les jetons sont comptés une fois ---');
    const p = await telephone(412, 780);
    await p.click('.game-tile[data-g="poker"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start'); await p.waitForSelector('.pk-modes'); await p.locator('.pk-modes .btn').first().click();
    await p.waitForSelector('.pk-actions', { timeout: 30000 }); await attendGarde(p, 'poker'); await pause(400);
    const pile = await p.evaluate(() => JSON.parse(localStorage.getItem('gg-partie')).state.players[0].chips), reste = await solde(p);
    check('assis à la table : la cave est sortie de la cagnotte', reste === 9900, reste);
    await p.reload(); await p.waitForSelector('#btn-reprise'); await p4(p); check('un Puissance 4 commencé : la table est mise de côté', await attendGarde(p, 'p4', ['poker']), await garde(p));
    await p.reload(); await p.waitForSelector('#btn-reprise');
    check('l’appli rouverte : la table attend, sa pile n’est pas rendue en plus', (await solde(p)) === reste, [await solde(p), reste]);
    await p.click('#btn-reprise'); await p.waitForSelector('.p4-cell'); await quitter(p); check('la table revient à l’accueil', /Poker/.test(await carte(p)), await carte(p));
    await p.click('#btn-reprise'); await p.waitForSelector('.pk-oval'); await p.waitForSelector('.pk-actions', { timeout: 30000 });
    check('… reprise : la même pile, et toujours rien de débité ni rendu', (await solde(p)) === reste && (await p.evaluate(() => JSON.parse(localStorage.getItem('gg-partie')).state.players[0].chips)) === pile, [await solde(p), reste, pile]);
    const depart = await p.evaluate(() => parseInt(document.querySelector('.pk-seat.sb .pk-pstack').textContent, 10)); await quitter(p);
    check('… quittée : la pile retourne dans la cagnotte, une fois', (await solde(p)) === reste + depart && !(await carte(p)), [await solde(p), reste + depart, await garde(p)]);
    await p.reload(); await p.waitForSelector('#catalog .game-tile'); await pause(300); check('… et pas une seconde fois au lancement suivant', (await solde(p)) === reste + depart, await solde(p));

    /* une table mise de côté, puis chassée par une autre table du même jeu : sa pile revient, une fois */
    await p.click('.game-tile[data-g="poker"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start'); await p.waitForSelector('.pk-modes'); await p.locator('.pk-modes .btn').first().click(); await p.waitForSelector('.pk-actions', { timeout: 30000 }); await pause(500);
    const avant = await solde(p), pile1 = await p.evaluate(() => JSON.parse(localStorage.getItem('gg-poker-open')).invested); await p.reload(); await p.waitForSelector('#btn-reprise');
    await p.click('.game-tile[data-g="poker"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start'); await p.waitForSelector('.pk-modes'); await p.locator('.pk-modes .btn').first().click(); await p.waitForSelector('.pk-actions', { timeout: 30000 }); await pause(500);
    check('une autre table de poker : la pile de la première est rendue, la nouvelle cave débitée, et la première ne revient pas', (await solde(p)) === avant + pile1 - 100 && await attendGarde(p, 'poker'), [await solde(p), avant, pile1, await garde(p)]);

    /* l'accueil montre la table ; un autre onglet, entre-temps, y a gagné : « ✕ » rend la pile telle qu'elle est maintenant */
    await p.reload(); await p.waitForSelector('#btn-reprise-x'); const la = await solde(p);
    await p.evaluate(() => { const x = JSON.parse(localStorage.getItem('gg-partie')); x.state.players[0].chips = 340; x.state.players.forEach(j => { j.bet = 0; if (j.total) j.total = 0; if (j.mise) j.mise = 0; }); localStorage.setItem('gg-partie', JSON.stringify(x)); });
    await p.click('#btn-reprise-x'); await p.click('#btn-confirm-yes'); await pause(300);
    check('oubliée depuis un accueil ouvert avant les derniers coups : la pile rendue est celle d’à présent', (await solde(p)) === la + 340 && !(await carte(p)), [await solde(p), la]);
    await p.context().close();

    /* une table que l'on ne sait pas montrer : ses jetons ne sont ni perdus, ni rendus deux fois */
    const q = await telephone(); await q.click('.game-tile[data-g="poker"]'); await q.click('#btn-mini-solo'); await q.click('#btn-msolo-start'); await q.waitForSelector('.pk-modes'); await q.locator('.pk-modes .btn').first().click(); await q.waitForSelector('.pk-actions', { timeout: 30000 }); await attendGarde(q, 'poker'); await pause(400); await rouvrir(q);
    const poche = await solde(q); await sansFichier(q, 'poker', true); const p1 = await solde(q), c1 = await carte(q); await sansFichier(q, 'poker', false);
    check('le fichier du poker n’est pas venu, une seule fois : la table revient au lancement suivant, sans un jeton de plus ni de moins', poche === 9900 && p1 === poche && !c1 && /Poker/.test(await carte(q)) && (await solde(q)) === poche, [poche, p1, c1, await solde(q), await carte(q)]);
    await avance(q, 15); const p2 = await solde(q); await avance(q, 0);
    // quinze jours plus tard, la recharge de la semaine a d'abord remis la cagnotte à 10 000
    check('l’horloge avancée de quinze jours : la table est réglée, une fois ; remise à l’heure, elle ne revient pas en plus', p2 > 10000 && p2 <= 10100 && (await solde(q)) === p2 && !(await carte(q)), [poche, p2, await solde(q), await carte(q)]);
    await q.context().close();
  }

  if (partie('jetons')) {
    console.log('--- Une main de blackjack en plan : si la table ne revient pas, elle se joue ---');
    /* 10 et 9 contre 10 et 7 : en restant, on gagne. Cent jetons misés, 9 900 en poche ; la main réglée, 10 100 */
    const blackjack = async p => { await p.click('.game-tile[data-g="blackjack"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start'); await p.waitForSelector('.bj-mises'); };
    const enMain = async () => {
      const p = await telephone();
      await p.evaluate(() => { const bj = GG.byId.blackjack, vrai = bj.create; bj.create = function () { const s = vrai.apply(bj, arguments); s.shoe = Array.from({ length: 90 }, (x, i) => (i * 7) % 52).concat([6, 22, 21, 9]); s.options = { assurance: false, abandon: false }; return s; }; });
      await blackjack(p); await p.click('.bj-bet[data-v="100"]'); await p.click('#bj-valider'); await p.waitForSelector('#bj-stand');
      await p.waitForFunction(() => { const x = JSON.parse(localStorage.getItem('gg-partie') || 'null'); return !!x && x.jeu === 'blackjack' && x.state.phase === 'play'; });
      await p.reload(); await p.waitForSelector('#btn-reprise'); return p;
    };
    const range = (p, f, o) => p.evaluate(([f, o]) => { const x = JSON.parse(localStorage.getItem('gg-partie')); (new Function('x', 'o', f))(x, o); localStorage.setItem('gg-partie', JSON.stringify(x)); }, [f, o]);
    const rouvre = async p => { await p.reload(); await p.waitForSelector('#catalog .game-tile'); await pause(300); };

    let p = await enMain(); const s0 = await solde(p); await blackjack(p); await pause(600); const s1 = await solde(p); await quitter(p); await rouvre(p);
    check('une autre table prise par la tuile : la main laissée est jouée tout de suite, une seule fois', s0 === 9900 && s1 === 10100 && (await solde(p)) === 10100 && !(await carte(p)), [s0, s1, await solde(p), await garde(p)]); await p.context().close();

    p = await enMain(); await p.evaluate(() => { const une = (jeu, min) => ({ v: 2, type: 'mini', jeu, bots: 0, state: GG.byId[jeu].create(['Léa', 'Marc']), me: 0, ts: Date.now() - min * 60000 }), x = JSON.parse(localStorage.getItem('gg-partie')); localStorage.setItem('gg-partie', JSON.stringify(une('yams', 1))); localStorage.setItem('gg-parties', JSON.stringify([une('cochon', 2), une('memory', 3), x])); });
    await rouvre(p); const avant = await solde(p); await p4(p);
    check('chassée par un cinquième jeu : pareil', avant === 9900 && await attendGarde(p, 'p4', ['yams', 'cochon', 'memory']) && (await solde(p)) === 10100, [avant, await solde(p), await garde(p)]); await p.context().close();

    p = await enMain(); await range(p, 'x.ts -= 15 * 86400000;'); await rouvre(p); const s2 = await solde(p), g2 = await garde(p); await rouvre(p);
    check('trop vieille pour être reprise : réglée au lancement, et pas une seconde fois au suivant', s2 === 10100 && g2.la === null && (await solde(p)) === 10100 && !(await carte(p)), [s2, g2, await solde(p)]); await p.context().close();

    const enLigne = 'x.type = "reseau"; x.code = "PLUME7"; x.cle = "essai"; x.ts -= o * 60000;';
    p = await enMain(); await range(p, enLigne, 0); await rouvre(p); const c3 = await carte(p); await p.click('#btn-reprise-x'); await p.click('#btn-confirm-yes'); await pause(300);
    check('l’hôte d’une table en ligne renonce à la reprendre : sa main est jouée aussi', /PLUME7|en ligne/.test(c3) && (await solde(p)) === 10100 && !(await carte(p)), [c3, await solde(p)]); await p.context().close();
    p = await enMain(); await range(p, enLigne, 150); await rouvre(p);
    check('… et au bout de deux heures, quand elle ne se reprend plus', (await solde(p)) === 10100 && !(await carte(p)), [await solde(p), await carte(p)]); await p.context().close();
  }

  if (partie('dictionnaire')) {
    console.log('--- Le dictionnaire tarde, on ouvre autre chose en attendant ---');
    /* 3,4 Mo sur un petit réseau : retenu tant que l’essai le veut */
    const retient = async p => { const l = []; await p.context().route('**/data/mots.txt', r => { if (l) l.push(r); else r.continue(); }); return { arrive: async () => { for (let i = 0; i < 50 && !l.length; i++) await pause(100); const n = l.length; l.splice(0).forEach(r => r.continue()); await pause(2500); return n; } }; };
    const ecran = p => p.evaluate(() => document.querySelector('.screen.active').id);
    const solo = async (p, jeu) => { await p.click('.game-tile[data-g="' + jeu + '"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start'); };

    let p = await telephone(); await p4(p); await attendGarde(p, 'p4'); await p.reload(); await p.waitForSelector('#btn-reprise'); const grille = await jetons4(p); let D = await retient(p);
    await solo(p, 'motus'); await p.waitForSelector('#toast:not(.hidden)'); const mot = await p.textContent('#toast');
    check('« Commencer », et rien ne vient : on dit que le dictionnaire arrive', /dictionnaire/i.test(mot) && (await ecran(p)) === 'screen-mini-setup', [mot, await ecran(p)]);
    await p.locator('.screen.active [data-back]').first().click(); await p.waitForSelector('#screen-home.active'); await p.click('#btn-reprise'); await p.waitForSelector('.p4-cell');
    const n1 = await D.arrive(); check('… on reprend son Puissance 4 : quand il arrive, on y est toujours, et lui seul est gardé', n1 > 0 && (await p.locator('.p4-cell').count()) > 0 && (await jetons4(p)) === grille && JSON.stringify(await garde(p)) === '{"la":"p4","cote":[]}', [n1, await ecran(p), await garde(p)]);
    await p.context().close();

    p = await telephone(); await p.click('.game-tile[data-g="mots"]'); await p.click('#btn-mode-local'); await p.click('#btn-local-start'); await p.waitForSelector('#screen-game.active', { timeout: 30000 }); await attendGarde(p, 'mots'); await p.reload(); await p.waitForSelector('#btn-reprise'); D = await retient(p);
    await p.click('#btn-reprise'); await pause(300); await p4(p);
    const n2 = await D.arrive(); check('« Reprendre » Words, puis un Puissance 4 sans attendre : Words ne s’ouvre pas par-dessus, et reste de côté', n2 > 0 && (await ecran(p)) === 'screen-mini' && JSON.stringify(await garde(p)) === '{"la":"p4","cote":["mots"]}', [n2, await ecran(p), await garde(p)]);
    await p.context().close();

    p = await telephone(); D = await retient(p); await solo(p, 'pendu'); await pause(300); await p.locator('.screen.active [data-back]').first().click(); await p.waitForSelector('#screen-home.active');
    await p.click('.game-tile[data-g="p4"]'); await p.waitForSelector('#screen-mini-setup.active');
    const n3 = await D.arrive(); check('le Pendu demandé, puis un Puissance 4 que l’on prépare, sur le même écran : le Pendu ne s’ouvre pas à sa place', n3 > 0 && (await ecran(p)) === 'screen-mini-setup' && (await garde(p)).la === null, [n3, await ecran(p), await garde(p)]);
    await p.context().close();

    p = await telephone(); D = await retient(p); const aDeux = async (p, n) => { await p.click('.game-tile[data-g="pendu"]'); await p.click('#btn-mini-hotseat'); await p.click('#mini-count .count-btn[data-n="' + n + '"]'); };
    await aDeux(p, 2); await p.click('#btn-mini-start'); await pause(300); await p.locator('.screen.active [data-back]').first().click(); await p.waitForSelector('#screen-home.active'); await aDeux(p, 3);
    const n9 = await D.arrive(); check('le Pendu à deux demandé, on revient le préparer à trois : il ne part pas à deux pendant que l’on écrit les prénoms', n9 > 0 && (await ecran(p)) === 'screen-mini-setup' && (await garde(p)).la === null, [n9, await ecran(p), await garde(p)]);
    await p.click('#btn-mini-start'); await attendGarde(p, 'pendu'); check('… et il part à trois quand on le demande', (await p.evaluate(() => JSON.parse(localStorage.getItem('gg-partie')).state.players.length)) === 3);
    await p.context().close();

    p = await telephone(); await solo(p, 'pendu'); await p.waitForSelector('#screen-mini.active', { timeout: 30000 }); await attendGarde(p, 'pendu'); await p.reload(); await p.waitForSelector('#btn-reprise'); D = await retient(p);
    await p.click('#btn-reprise'); await pause(300); await p.click('#btn-reprise-x'); await p.click('#btn-confirm-yes'); const oubliee = await attendGarde(p, null);
    const n4 = await D.arrive(); check('« Reprendre », puis « Oublier » sans attendre : la partie oubliée ne revient pas', n4 > 0 && oubliee && (await ecran(p)) === 'screen-home' && (await garde(p)).la === null, [n4, oubliee, await ecran(p), await garde(p)]);
    await p.context().close();

    const h = await telephone(), lou = await telephone(), tom = await telephone(); D = await retient(h); const code = await heberge(h, 'pendu', 'Papa'); // il est demandé dès que l'on choisit le jeu
    await rejoint(lou, code, 'Lou', h, 2); await h.click('#btn-host-start'); await pause(300); await rejoint(tom, code, 'Tom', h, 3);
    const n5 = await D.arrive(), table = await h.evaluate(() => { const g = JSON.parse(localStorage.getItem('gg-partie') || 'null'); return g && g.state.players.map(x => x.name).join(' '); });
    check('en ligne, un ami arrive pendant que le dictionnaire de l’hôte se charge : il est de la partie', n5 > 0 && table === 'Papa Lou Tom' && (await ecran(lou)) === 'screen-mini' && (await ecran(tom)) === 'screen-mini', [n5, table, await ecran(h), await ecran(lou), await ecran(tom)]);
    for (const x of [h, lou, tom]) await x.context().close();

    const h2 = await telephone(), lou2 = await telephone(), tom2 = await telephone(); D = await retient(h2); const un = await heberge(h2, 'pendu', 'Papa'); await rejoint(lou2, un, 'Lou', h2, 2);
    await h2.click('#btn-host-start'); await pause(300); await h2.click('#screen-host [data-back]'); await h2.waitForSelector('#screen-home.active'); const autre = await heberge(h2, 'pendu', 'Papa'); await rejoint(tom2, autre, 'Tom', h2, 2);
    const n6 = await D.arrive(); check('« Commencer », puis ce salon fermé et un autre ouvert : le nouveau ne commence pas tout seul', n6 > 0 && un !== autre && (await ecran(h2)) === 'screen-host' && (await ecran(tom2)) === 'screen-online', [n6, un, autre, await ecran(h2), await ecran(tom2)]);
    await h2.click('#btn-host-start'); const part = await tom2.waitForSelector('#screen-mini.active').then(() => true, () => false); check('… et il commence quand on le lui demande', part, await ecran(tom2));
    for (const x of [h2, lou2, tom2]) await x.context().close();

    const h3 = await telephone(), lou3 = await telephone(), tom3 = await telephone(); D = await retient(h3); const mots = await heberge(h3, 'mots', 'Papa'); await rejoint(lou3, mots, 'Lou', h3, 2);
    await h3.click('#btn-host-start'); await pause(300); await h3.click('#screen-host [data-back]'); await h3.waitForSelector('#screen-home.active'); const apres = await heberge(h3, 'p4', 'Papa'); await rejoint(tom3, apres, 'Tom', h3, 2);
    const n7 = await D.arrive(); check('… Words pareil : le Puissance 4 que l’on prépare ensuite attend qu’on le lance', n7 > 0 && (await ecran(h3)) === 'screen-host' && (await ecran(tom3)) === 'screen-online', [n7, await ecran(h3), await ecran(tom3)]);
    for (const x of [h3, lou3, tom3]) await x.context().close();

    /* une partie finie, l'hôte change de jeu : pendant que son dictionnaire arrive, l'ami perd sa page une seconde */
    const h4 = await telephone(), lou4 = await telephone(); D = await retient(h4); const table4 = await heberge(h4, 'p4', 'Papa'); await rejoint(lou4, table4, 'Lou', h4, 2);
    const fin = async () => { await h4.evaluate(() => GG.__finDePartie()); await h4.waitForSelector('#overlay-end:not(.hidden)'); }, dit = () => h4.textContent('#end-revanches'), ouvert = () => h4.locator('#overlay-end:not(.hidden)').count();
    const part4 = async () => { await lou4.goto('about:blank'); await h4.waitForFunction(() => /n’est plus là/.test(document.getElementById('end-revanches').textContent)); }, revient = async () => { await lou4.goto(URL_APP); await lou4.click('#btn-reprise'); await lou4.waitForSelector('#screen-mini.active'); await pause(500); };
    const joueurs = () => h4.evaluate(() => { const g = JSON.parse(localStorage.getItem('gg-partie') || 'null'); return g && g.jeu + ' : ' + g.state.players.map(x => x.name).join(' '); }), chezLou = () => lou4.evaluate(() => document.body.getAttribute('data-jeu') + ' ' + document.querySelectorAll('.overlay:not(.hidden)').length);
    await h4.click('#btn-host-start'); await lou4.waitForSelector('#screen-mini.active'); await fin(); await h4.click('#btn-end-switch'); await h4.click('#switch-jeux .game-tile[data-g="pendu"]'); await pause(300);
    const attend = await ouvert(); await part4(); const n8 = await D.arrive(), eux = await joueurs(); await revient();
    check('changer de jeu, le dictionnaire en route, l’ami perdu une seconde : le Pendu commence, et sa place l’attendait', n8 > 0 && attend === 1 && !(await ouvert()) && eux === 'pendu : Papa Lou' && (await chezLou()) === 'pendu 0', [n8, attend, await ouvert(), eux, await chezLou()]);
    await fin(); await part4(); await h4.click('#btn-end-new'); await pause(400); const mot4 = await h4.textContent('#toast');
    check('la revanche, l’ami n’étant plus là : l’écran de fin reste, et le dit', (await ouvert()) === 1 && /au moins 2 joueurs/.test(mot4) && /Lou n’est plus là/.test(await dit()), [await ouvert(), mot4, await dit()]);
    await revient(); const seul4 = await dit(); await h4.click('#btn-end-new'); await pause(700);
    check('… il revient : elle commence', seul4 === '' && !(await ouvert()) && (await joueurs()) === 'pendu : Papa Lou' && (await chezLou()) === 'pendu 0', [seul4, await ouvert(), await joueurs(), await chezLou()]);
    for (const x of [h4, lou4]) await x.context().close();
  }

  if (partie('accueil')) {
    console.log('--- Un niveau de Bonbons en plan, derrière une autre partie ---');
    const p = await telephone(412, 780);
    await p.click('.game-tile[data-g="bonbons"]'); await p.waitForSelector('.bb-map'); await p.click('.bb-node.cur'); await p.waitForSelector('.bb-intro'); await p.click('.bb-intro [data-a="go"]'); await p.waitForSelector('.bb-intro', { state: 'detached' });
    check('un niveau commencé est gardé', await attendGarde(p, 'bonbons'), await garde(p));
    await p.reload(); await p.waitForSelector('#btn-reprise'); await p4(p); check('un Puissance 4 par-dessus : le niveau est mis de côté', await attendGarde(p, 'p4', ['bonbons']), await garde(p));
    await p.reload(); await p.waitForSelector('#btn-reprise'); await p.click('.game-tile[data-g="bonbons"]'); await p.waitForSelector('#screen-mini.active'); await pause(700);
    check('sa tuile y ramène tout droit, sans passer par la carte des mondes', await p.locator('.bb-map').count() === 0 && await attendGarde(p, 'bonbons', ['p4']), await garde(p));
    await quitter(p); check('quitté : le Puissance 4 revient', /Puissance 4/.test(await carte(p)), await carte(p));
    await p.context().close();
  }

  if (partie('accueil')) {
    console.log('--- Un défi du jour fini, l’appli fermée sur « Bravo » ---');
    const p = await telephone(); await p4(p); await attendGarde(p, 'p4'); await p.reload(); await p.waitForSelector('#btn-reprise');
    await p.click('.game-tile[data-g="motus"]'); await p.click('#btn-mini-solo'); await p.click('#btn-msolo-start'); await p.waitForSelector('.mot-jour', { timeout: 30000 }); await pause(500);
    check('au choix du mode : rien n’est encore à reprendre, et le Puissance 4 garde sa place', JSON.stringify(await garde(p)) === '{"la":"p4","cote":[]}', await garde(p));
    await p.click('.mot-jour'); await p.waitForSelector('.mot-cur'); const pendant = await attendGarde(p, 'motus', ['p4']);
    for (const l of await p.evaluate(() => GG.byId.motus._motDuJour(GG.byId.motus._jourCle()).split('').concat('OK'))) await p.click('.mot-key[data-k="' + l + '"]');
    await p.waitForSelector('#mot-next', { timeout: 30000 });
    const fini = await attendGarde(p, 'p4'); await p.reload(); await p.waitForSelector('#btn-reprise');
    check('le défi en cours est gardé ; fini, il laisse sa place : c’est le Puissance 4 que l’accueil propose, seul', pendant && fini && /Puissance 4/.test(await carte(p)) && !/attend/.test(await carte(p)), [pendant, fini, await garde(p), await carte(p)]);
    await p.context().close();
  }
  if (partie('place')) {
    console.log('--- Une partie d’ici, et une place chez quelqu’un d’autre ---');
    const p = await telephone(); await p4(p); await attendGarde(p, 'p4'); await p.reload(); await p.waitForSelector('#btn-reprise');
    const place = min => p.evaluate(min => localStorage.setItem('gg-siege', JSON.stringify({ code: 'PLUME7', jeton: 'x', nom: 'Lou', ts: Date.now() - min * 60000 })), min);
    await place(0); await p.reload(); await p.waitForSelector('#btn-reprise');
    check('la place est la plus récente : c’est elle, et l’autre attend', /Revenir dans la partie/.test(await carte(p)) && /PLUME7/.test(await carte(p)) && /Une autre partie attend/.test(await carte(p)), await carte(p));
    await p.click('#btn-reprise-x'); await pause(200); check('… oubliée : la partie d’ici', /Puissance 4/.test(await carte(p)) && !/autre/.test(await carte(p)), await carte(p));
    await place(30); await p.reload(); await p.waitForSelector('#btn-reprise');
    check('la partie d’ici est la plus récente : c’est elle, et la place attend', /Puissance 4/.test(await carte(p)) && /Une autre partie attend/.test(await carte(p)), await carte(p));
    await place(-600); await p.reload(); await p.waitForSelector('#btn-reprise');
    check('une place datée de demain (horloge remise à l’heure) ne passe pas devant', /Puissance 4/.test(await carte(p)), await carte(p));

    /* la partie en ligne est finie, l'hôte est parti : sa place ne mène plus nulle part */
    const attente = () => p.textContent('#online-waiting').then(t => t.replace(/\s+/g, ' ').trim());
    await place(0); await p.reload(); await p.waitForSelector('#btn-reprise'); await p.click('#btn-reprise'); await p.waitForFunction(() => /attend/.test(document.getElementById('online-waiting').textContent));
    check('« Revenir », et l’hôte n’y est plus : on l’attend, sans parler d’Internet', /L’hôte n’est pas là/.test(await attente()), await attente());
    await p.click('#screen-online [data-back]'); await p.waitForSelector('#screen-home.active');
    check('… « Retour » : la partie d’ici est proposée la première', /Puissance 4/.test(await carte(p)), await carte(p));
    await place(0); await p.reload(); await p.waitForSelector('#btn-reprise'); await p.click('#btn-reprise'); await p.waitForFunction(() => /attend/.test(document.getElementById('online-waiting').textContent));
    await p.evaluate(() => { const vrai = Date.now; Date.now = () => vrai() + 250000; });              // quatre minutes plus tard
    await p.waitForFunction(() => /Aucune partie/.test(document.getElementById('online-error').textContent)); const dit = await p.textContent('#online-error');
    await p.click('#screen-online [data-back]'); await p.waitForSelector('#screen-home.active');
    check('… au bout de quatre minutes : il n’y a plus de partie sur ce code, et la place ne passe plus devant la partie d’ici', !/Internet/.test(dit) && /Puissance 4/.test(await carte(p)) && !/autre/.test(await carte(p)), [dit.slice(0, 300), await carte(p)]);
    await p.context().close();

    /* mais l'hôte peut revenir : il rouvre son code, et l'invité y a toujours sa place */
    const court = await demarrer(0, { grace: 1500 }), h = await telephone(0, 0, court), q = await telephone(0, 0, court), code = await heberge(h, 'p4', 'Papa');
    await rejoint(q, code, 'Lou', h, 2); await h.click('#btn-host-start'); await h.waitForSelector('.p4-cell'); await q.waitForSelector('.p4-cell'); await attendGarde(h, 'p4');
    await h.reload(); await q.reload(); await q.waitForSelector('#btn-reprise'); await pause(2500); await q.click('#btn-reprise'); await q.waitForFunction(() => /attend/.test(document.getElementById('online-waiting').textContent));
    await q.evaluate(() => { const vrai = Date.now; Date.now = () => vrai() + 250000; }); await q.waitForFunction(() => /Aucune partie/.test(document.getElementById('online-error').textContent));
    await q.click('#screen-online [data-back]'); await q.waitForSelector('#screen-home.active'); const reste = await carte(q); let revenu = false;
    await h.click('#btn-reprise'); await h.waitForSelector('.p4-cell'); if (reste) { await q.click('#btn-reprise'); revenu = await q.waitForSelector('.p4-cell').then(() => true, () => false); }
    check('l’hôte s’absente plus de quatre minutes, puis rouvre sa partie : la place de l’invité l’attendait', /Revenir dans la partie/.test(reste) && reste.indexOf(code) > 0 && revenu, [reste, revenu]);
    await h.context().close(); await q.context().close();

    /* le téléphone de l'hôte s'endort plus longtemps que le relais ne l'attend : la partie était commencée, elle reste proposée avant celle d'ici, et reprend quand il revient */
    const lent = await demarrer(0, { grace: 8000 }), h3 = await telephone(0, 0, lent), q3 = await telephone(0, 0, lent); await p4(q3); await attendGarde(q3, 'p4'); await q3.reload(); await q3.waitForSelector('#btn-reprise');
    const c3 = await heberge(h3, 'morpion', 'Papa'); await rejoint(q3, c3, 'Lou', h3, 2); await h3.click('#btn-host-start'); await h3.waitForSelector('#screen-mini.active'); await q3.waitForSelector('#screen-mini.active'); await attendGarde(h3, 'morpion');
    await q3.reload(); await q3.waitForSelector('#btn-reprise'); await h3.reload({ waitUntil: 'commit' }); await q3.click('#btn-reprise'); await q3.waitForFunction(() => /a quitté la partie/.test(document.getElementById('online-error').textContent));
    await q3.click('#screen-online [data-back]'); await q3.waitForSelector('#screen-home.active'); const dort = await carte(q3); await h3.waitForSelector('#btn-reprise'); await h3.click('#btn-reprise'); await h3.waitForSelector('#screen-mini.active');
    await q3.click('#btn-reprise'); const repris = await q3.waitForSelector('#screen-mini.active').then(() => true, () => false);
    check('l’hôte s’endort en pleine partie : elle reste proposée à l’invité, avant celle d’ici, et reprend quand il revient', /Revenir dans la partie/.test(dort) && dort.indexOf(c3) > 0 && /Une autre partie attend/.test(dort) && repris, [dort, repris]);
    await h3.context().close(); await q3.context().close(); await lent.arreter();

    /* un salon que l'hôte a balayé sans le quitter : rien n'était commencé, son code ne mène plus nulle part */
    const h2 = await telephone(0, 0, court), q2 = await telephone(0, 0, court); await p4(q2); await attendGarde(q2, 'p4'); await q2.reload(); await q2.waitForSelector('#btn-reprise');
    const salon = await heberge(h2, 'morpion', 'Papa'); await rejoint(q2, salon, 'Lou', h2, 2); await h2.context().close();
    await q2.waitForFunction(() => /a quitté la partie/.test(document.getElementById('online-error').textContent)); await q2.click('#screen-online [data-back]'); await q2.waitForSelector('#screen-home.active');
    check('le salon que l’hôte a balayé ne passe pas devant la partie d’ici', /Puissance 4/.test(await carte(q2)) && !/autre/.test(await carte(q2)), await carte(q2));
    await q2.context().close(); await court.arreter();
  }

  await browser.close(); await relais.arreter();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nLes parties gardées : tout est bon.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
