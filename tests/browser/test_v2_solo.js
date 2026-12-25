/*
 * V2 — Sudoku et Bonbons dans un vrai navigateur : parties réelles, un
 * contrôle par bug corrigé, aucune erreur JS, aucun débordement à 412 et
 * 360 px, fluidité mesurée au processeur ralenti ×4.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_v2_solo.js [sudoku|bonbons|jokers|confiserie|pochette|fin]
 */
const { chromium } = require('playwright');
const URL = process.env.GG_URL || 'http://localhost:8642/index.html';
const QUOI = process.argv[2] || 'tout';
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}

/* le travail de la page se compte en temps de calcul de SON fil (ralentissement ×4 compris), pas à
   l'horloge : sinon les autres programmes de la machine de test s'y ajoutent */
const TEMPS_PAGE = { timeDomain: 'threadTicks' };

async function nouvellePage(browser, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.erreurs = [];
  p.on('pageerror', e => { p.erreurs.push(e.message); failures++; console.log('  FAIL JS: ' + e.message); });
  await p.goto(URL);
  await p.waitForSelector('.game-tile[data-g="sudoku"]');
  return { ctx, p };
}
async function debord(p) {
  return p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
async function quitter(p) {
  await p.click('#btn-mini-menu');
  await p.click('#btn-menu-quit');
  await p.click('#btn-confirm-yes');
  await p.waitForSelector('#screen-home.active');
}
/* la solution de la grille affichée, retrouvée par le solveur exhaustif du jeu */
async function solutionAffichee(p) {
  return p.evaluate(() => {
    const cells = [...document.querySelectorAll('.sdk-cell')].map(c => c.classList.contains('given') ? +c.textContent : 0);
    const sol = [];
    GG.byId.sudoku._countSolutions(cells, 1, -1, 0, sol);
    return sol;
  });
}

async function testSudoku(browser) {
  console.log('--- Sudoku ---');
  const { ctx, p } = await nouvellePage(browser, 412, 780);
  await p.click('.game-tile[data-g="sudoku"]');
  await p.waitForSelector('.sdk-home');
  check('accueil : défi du jour + 4 niveaux (facile, moyen, difficile, expert)',
    await p.locator('.sdk-daily').count() === 1 &&
    await p.locator('.sdk-lvl').count() === 4 && await p.locator('[data-lvl="expert"]').count() === 1);
  check('accueil : pas de débordement à 412 px', await debord(p) <= 0);

  // ---- bug 6 : génération < 300 ms au processeur ×4, à tous les niveaux ----
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const gen = await p.evaluate(() => {
    const out = {};
    for (const l of ['facile', 'moyen', 'difficile', 'expert']) {
      let max = 0;
      for (let k = 0; k < 12; k++) {
        const t0 = performance.now();
        const m = GG.byId.sudoku._makePuzzle(l);
        max = Math.max(max, performance.now() - t0);
        if (!GG.byId.sudoku._convient(l, GG.byId.sudoku._rate(m.puzzle))) max = 1e9;
      }
      out[l] = Math.round(max);
    }
    return out;
  });
  console.log('       génération au processeur ×4, pire de 12 (ms) : ' + JSON.stringify(gen));
  check('bug 6 : grille classée générée en < 300 ms au processeur ×4 (4 niveaux)',
    Object.values(gen).every(ms => ms < 300), gen);

  // coût d'un geste au processeur ×4
  await p.click('[data-lvl="facile"]');
  await p.waitForSelector('.sdk-grid');
  const geste = await p.evaluate(async () => {
    const ts = [];
    for (let k = 0; k < 8; k++) {
      const c = [...document.querySelectorAll('.sdk-cell')].find(x => !x.classList.contains('given') && !x.querySelector('.sdk-v'));
      c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const t0 = performance.now();
      document.querySelector('[data-tool="notes"]').click();
      document.querySelector('.sdk-key[data-v="' + (1 + k) + '"]').click();
      document.querySelector('[data-tool="notes"]').click();
      ts.push(performance.now() - t0);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    ts.sort((a, b) => a - b);
    return Math.round(ts[4]);
  });
  console.log('       un geste (action + rendu complet) au processeur ×4 : médiane ' + geste + ' ms');
  check('un geste se traite en moins de 50 ms au processeur ×4', geste < 50, geste);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  while (await p.evaluate(() => document.querySelectorAll('.sdk-notes').length > 0)) {
    await p.click('[data-tool="undo"]');
  }

  // ---- bug 4 : toucher la case déjà choisie la garde choisie, le chiffre tapé est posé ----
  const sol = await solutionAffichee(p);
  const vides = await p.evaluate(() => [...document.querySelectorAll('.sdk-cell:not(.given)')].map(c => +c.dataset.i));
  const a = vides[0];
  await p.click('.sdk-cell[data-i="' + a + '"]');
  await p.click('.sdk-cell[data-i="' + a + '"]'); // second toucher sur la même case
  check('bug 4 : la case touchée deux fois reste sélectionnée',
    await p.locator('.sdk-cell.sel[data-i="' + a + '"]').count() === 1);
  await p.click('.sdk-key[data-v="' + sol[a] + '"]');
  await p.waitForTimeout(60);
  check('bug 4 : le chiffre tapé ensuite est bien posé',
    (await p.textContent('.sdk-cell[data-i="' + a + '"]')).trim() === String(sol[a]));
  // jamais d'appui sans réponse : une case de départ explique pourquoi elle refuse
  const donnee = await p.evaluate(() => +document.querySelector('.sdk-cell.given').dataset.i);
  await p.click('.sdk-cell[data-i="' + donnee + '"]');
  await p.click('.sdk-key[data-v="5"]');
  await p.waitForSelector('#toast:not(.hidden)');
  check('chiffre sur une case de départ : message clair', /grille de départ/.test(await p.textContent('#toast')));

  // ---- bug 5 : surlignages, compteurs, notes, couleur de sélection, erreur en rouge ----
  await p.click('.sdk-cell[data-i="' + a + '"]');
  check('bug 5 : ligne, colonne et bloc de la case surlignés (20 cases)', await p.locator('.sdk-cell.zone').count() === 20);
  check('bug 5 : les chiffres identiques sont surlignés', await p.locator('.sdk-cell.meme').count() >= 1);
  const couleurSel = await p.evaluate(() => getComputedStyle(document.querySelector('.sdk-cell.sel')).backgroundColor);
  const [sr, , sb] = couleurSel.match(/\d+/g).map(Number);
  check('bug 5 : la case choisie n’est plus rouge comme une erreur (violet)', sb > sr, couleurSel);
  const compteurs = await p.evaluate(() => [...document.querySelectorAll('.sdk-key small')].map(s => s.textContent));
  check('bug 5 : sous chaque chiffre, le nombre qu’il reste à placer', compteurs.length === 9 &&
    compteurs.every(t => /^(\d|✓)$/.test(t)), compteurs);
  const b = vides[1];
  const avantB = await p.textContent('.sdk-key[data-v="' + sol[b] + '"] small');
  await p.click('.sdk-cell[data-i="' + b + '"]');
  await p.click('[data-tool="notes"]');
  check('bug 5 : mode notes activé', await p.locator('[data-tool="notes"].on').count() === 1);
  await p.click('.sdk-key[data-v="1"]');
  await p.click('.sdk-key[data-v="9"]');
  await p.waitForTimeout(60);
  const notes = await p.evaluate(b => [...document.querySelectorAll('.sdk-cell[data-i="' + b + '"] .sdk-notes i')].map(i => i.textContent).join(''), b);
  check('bug 5 : notes au crayon dans la case', notes === '19', notes);
  await p.click('[data-tool="notes"]');
  await p.click('[data-tool="auto"]');
  await p.waitForTimeout(80);
  check('bug 5 : notes automatiques sur toutes les cases vides',
    await p.locator('.sdk-notes').count() === vides.length - 1);
  await p.click('.sdk-key[data-v="' + (sol[b] % 9 + 1) + '"]');
  await p.waitForTimeout(80);
  const rouge = await p.evaluate(b => {
    const c = document.querySelector('.sdk-cell[data-i="' + b + '"]');
    return { bad: c.classList.contains('bad'), color: getComputedStyle(c).color };
  }, b);
  const [rr, rg] = rouge.color.match(/\d+/g).map(Number);
  check('bug 5 : un mauvais chiffre reste affiché en rouge dans sa case', rouge.bad && rr > 150 && rg < 80, rouge);
  check('erreur comptée dans le bandeau', /❌ 1\/3/.test(await p.textContent('#sdk-err')));
  await p.click('.sdk-key[data-v="' + sol[b] + '"]');
  await p.waitForTimeout(60);
  const apresB = await p.textContent('.sdk-key[data-v="' + sol[b] + '"] small');
  check('compteur du chiffre : un de moins à placer', +apresB === +avantB - 1 || (apresB === '✓' && +avantB === 1),
    { avantB, apresB });
  // annuler / indice
  await p.click('[data-tool="undo"]');
  await p.waitForTimeout(60);
  check('annuler : le chiffre revient à son état précédent (le faux)',
    await p.locator('.sdk-cell.bad[data-i="' + b + '"]').count() === 1);
  await p.click('[data-tool="hint"]');
  await p.waitForTimeout(60);
  check('indice : la case choisie est révélée', await p.locator('.sdk-cell.hinted[data-i="' + b + '"]').count() === 1);
  // pause
  await p.click('#sdk-pause');
  check('pause : la grille se cache', await p.locator('.sdk.en-pause').count() === 1);
  await p.click('#sdk-resume');
  check('reprise après la pause', await p.locator('.sdk.en-pause').count() === 0);

  // ---- reprise de partie après fermeture de l'appli ----
  const grilleAvant = await p.evaluate(() => [...document.querySelectorAll('.sdk-cell')].map(c => c.textContent).join('|'));
  await p.waitForTimeout(400); // sauvegarde différée de la coque
  await p.reload();
  await p.waitForSelector('#btn-reprise');
  await p.click('#btn-reprise');
  await p.waitForSelector('.sdk-grid');
  const grilleApres = await p.evaluate(() => [...document.querySelectorAll('.sdk-cell')].map(c => c.textContent).join('|'));
  check('reprise : la même grille, notes et chiffres compris', grilleAvant === grilleApres);

  // ---- une grille entière résolue au pavé ----
  const sol2 = await solutionAffichee(p);
  let vague = false;
  for (let i = 0; i < 81; i++) {
    const libre = await p.evaluate(i => {
      const c = document.querySelector('.sdk-cell[data-i="' + i + '"]');
      return c && !c.classList.contains('given') && !c.classList.contains('hinted') &&
        !(c.querySelector('.sdk-v') && !c.classList.contains('bad'));
    }, i);
    if (!libre) continue;
    await p.click('.sdk-cell[data-i="' + i + '"]');
    await p.click('.sdk-key[data-v="' + sol2[i] + '"]');
    if (!vague) vague = await p.locator('.sdk-cell.vague').count() >= 9;
    if (await p.locator('#overlay-end:not(.hidden)').count()) break;
  }
  check('ligne / colonne / bloc terminé : la vague de lumière passe', vague);
  await p.waitForSelector('#overlay-end:not(.hidden)', { timeout: 5000 });
  check('grille résolue au pavé : fin célébrée par la coque (« Victoire ! »)', /Bravo|Victoire/.test(await p.textContent('#end-titre')));
  check('résumé : temps, erreurs, indices', /Temps/.test(await p.textContent('#end-detail')) &&
    /Indices/.test(await p.textContent('#end-detail')));
  await p.click('#btn-end-new');
  await p.waitForSelector('.sdk-home');
  check('record enregistré et affiché sur l’accueil du jeu', /🏅/.test(await p.textContent('[data-lvl="facile"]')));
  check('statistiques par niveau affichées', await p.locator('.sdk-stats').count() === 1);

  // ---- défi du jour ----
  await p.click('.sdk-daily');
  await p.waitForSelector('.sdk-grid');
  check('défi du jour lancé', /Défi|🗓/.test(await p.textContent('.sdk-top')));
  await quitter(p);
  await ctx.close();

  // ---- 360 × 640 : tout tient, rien ne déborde ----
  const petit = await nouvellePage(browser, 360, 640);
  await petit.p.click('.game-tile[data-g="sudoku"]');
  await petit.p.waitForSelector('.sdk-home');
  check('360 px : accueil sans débordement', await debord(petit.p) <= 0);
  await petit.p.click('[data-lvl="expert"]');
  await petit.p.waitForSelector('.sdk-grid');
  check('360 px : jeu sans débordement', await debord(petit.p) <= 0);
  const bas = await petit.p.evaluate(() => document.querySelector('.sdk-pad').getBoundingClientRect().bottom);
  check('360×640 : le pavé est visible sans défiler', bas <= 640, bas);
  const petite = await petit.p.evaluate(() => {
    const k = document.querySelector('.sdk-key').getBoundingClientRect();
    return { w: Math.round(k.width), h: Math.round(k.height) };
  });
  check('360 px : touches du pavé ≥ 44 px', petite.w >= 44 && petite.h >= 44, petite);
  await petit.ctx.close();
}

/* =====================================================================
 * BONBONS
 * ===================================================================== */
/* le plateau tel qu'il est AFFICHÉ (lu dans le DOM) : [{t, s}] par case */
async function plateauAffiche(p) {
  return p.evaluate(() => {
    const b = new Array(64).fill(null);
    document.querySelectorAll('#bb-pieces .bb-cell:not(.part)').forEach(e => {
      const i = +e.getAttribute('data-i'), dt = e.getAttribute('data-t');
      const m = /bbs-(\d)-(\d)/.exec(e.firstChild.className);
      b[i] = { t: dt === 'x' ? -1 : dt === 'n' ? -2 : +dt, s: m ? +m[2] : 0 };
    });
    return b;
  });
}
async function etatJeu(p) {
  return p.evaluate(() => { const c = document.getElementById('mini-area')._bbCtx; return c && c.state; });
}
async function finAnimation(p) {
  await p.waitForFunction(() => { const V = document.getElementById('mini-area')._bb; return !V || !V.busy; }, null, { timeout: 30000 });
}
/* prépare un état avec le moteur du jeu, puis le fait « reprendre » par la coque */
async function scenario(p, code) {
  // on quitte d'abord la partie en cours : sinon la coque, en la sauvegardant au départ de la
  // page (machine chargée : sauvegarde en retard), écraserait l'état préparé
  await p.reload();
  await p.evaluate((code) => {
    const bb = GG.byId.bonbons, st = bb.create(['Moi']);
    new Function('bb', 'st', code)(bb, st);
    localStorage.setItem('gg-partie', JSON.stringify({ v: 2, type: 'mini', jeu: 'bonbons', bots: 0, state: st, me: 0, ts: Date.now() }));
  }, code);
  await p.reload();
  await p.waitForSelector('#btn-reprise');
  await p.click('#btn-reprise');
  await p.waitForSelector('.bb-board');
  await p.waitForTimeout(700);
}
/* un vrai geste : glisser le bonbon a vers b, ou toucher a puis b */
async function geste(p, a, b, glisse) {
  if (!glisse) {
    await p.click('.bb-cell[data-i="' + a + '"]');
    await p.click('.bb-cell[data-i="' + b + '"]');
    return;
  }
  const ra = await p.locator('.bb-cell[data-i="' + a + '"]').boundingBox();
  const rb = await p.locator('.bb-cell[data-i="' + b + '"]').boundingBox();
  await p.mouse.move(ra.x + ra.width / 2, ra.y + ra.height / 2);
  await p.mouse.down();
  await p.mouse.move((ra.x + rb.x) / 2 + ra.width / 2, (ra.y + rb.y) / 2 + ra.height / 2, { steps: 3 });
  await p.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2, { steps: 2 });
  await p.mouse.up();
}
/* joue le niveau en cours jusqu'à la fenêtre de résultat (meilleur coup, vrais gestes) */
async function joueNiveau(p, suivi) {
  for (let k = 0; k < 80; k++) {
    if (await p.locator('.bb-res').count()) break;
    const mv = await p.evaluate(() => {
      const st = document.getElementById('mini-area')._bbCtx.state;
      if (st.phase !== 'play') return null;
      return GG.byId.bonbons._meilleurCoup(st, st.players[0]);
    });
    if (!mv) break;
    await geste(p, mv[0], mv[1], k % 2 === 1);
    await p.waitForTimeout(40);
    await finAnimation(p);
    if (suivi) await suivi(k);
  }
  await p.waitForSelector('.bb-res', { timeout: 15000 });
}

async function testBonbons(browser) {
  console.log('--- Bonbons ---');
  const { ctx, p } = await nouvellePage(browser, 412, 780);
  await p.evaluate(() => { localStorage.removeItem('gg-bonbons-map'); localStorage.removeItem('gg-bonbons-sac'); localStorage.removeItem('gg-partie'); });
  await p.reload();
  await p.click('.game-tile[data-g="bonbons"]');
  await p.waitForSelector('.bb-map');
  check('carte des mondes : monde 1 et niveau 1 prêt', await p.locator('.bb-monde').count() >= 1 &&
    (await p.textContent('.bb-node.cur')).trim() === '1' && /Prairie Guimauve/.test(await p.textContent('.bb-map')));
  check('carte : pas de débordement à 412 px', await debord(p) <= 0);
  await p.click('.bb-node.cur');
  await p.waitForSelector('.bb-intro');
  check('début de niveau : objectif, coups et paliers d’étoiles', /Marquez/.test(await p.textContent('.bb-intro')) &&
    /coups/.test(await p.textContent('.bb-intro')) && await p.locator('.bb-carte-seuils span').count() === 3);
  await p.click('.bb-intro [data-a="go"]');
  await p.waitForSelector('.bb-intro', { state: 'detached' });

  // ---- niveau 1 joué en entier, animations normales, gestes glissés et touchés ----
  let desaccords = 0, alignesVus = 0, animsVues = 0, tombes = 0;
  await joueNiveau(p, async (k) => {
    const aff = await plateauAffiche(p), st = await etatJeu(p);
    if (aff.some((c, i) => (st.players[0].board[i] ? st.players[0].board[i].t : null) !== (c ? c.t : null))) desaccords++;
    alignesVus += await p.evaluate(b => GG.byId.bonbons._findRuns(b).length, aff);
  });
  check('niveau 1 joué au doigt jusqu’au bout : l’écran colle toujours à la grille réelle', desaccords === 0, desaccords);
  const ecartsFilm = await p.evaluate(() => document.getElementById('mini-area')._bb.ecarts || 0);
  check('chaque film (échange, éclatements, chutes) s’arrête exactement sur la grille réelle', ecartsFilm === 0, ecartsFilm);
  check('bug 1 (à l’écran) : jamais d’alignement laissé en attente après un coup', alignesVus === 0, alignesVus);
  let res = (await etatJeu(p)).res;
  check('fin de niveau : fenêtre de résultat', !!res && await p.locator('.bb-res').count() === 1);
  if (res.won) {
    // (on attend la chute de la dernière étoile, sans délai fixe : la machine de test est partagée)
    const tombees = await p.waitForFunction((n) => document.querySelectorAll('.bb-etoile.on.tombe').length === n &&
      document.querySelectorAll('.bb-etoile.on').length === n, res.stars, { timeout: 15000 }).then(() => true, () => false);
    check('les étoiles tombent une à une (' + res.stars + ')', tombees);
    check('gagnants() = [0] après un niveau réussi', await p.evaluate(() => JSON.stringify(GG.byId.bonbons.gagnants(document.getElementById('mini-area')._bbCtx.state))) === '[0]');
    await p.click('[data-a="next"]');
  } else {
    check('gagnants() = null après un échec', await p.evaluate(() => GG.byId.bonbons.gagnants(document.getElementById('mini-area')._bbCtx.state)) === null);
    await p.click('[data-a="retry"]');
  }

  // ---- niveaux suivants, en animations réduites (le réglage de la coque) pour aller vite ----
  await p.evaluate(() => GG.reglages.set('animations', 'reduites'));
  let joues = 1;
  for (let essai = 0; essai < 6 && joues < 4; essai++) {
    await p.waitForSelector('.bb-intro');
    const lvl = (await etatJeu(p)).soloLvl;
    await p.click('.bb-intro [data-a="go"]');
    await p.waitForSelector('.bb-intro', { state: 'detached' });
    await joueNiveau(p);
    res = (await etatJeu(p)).res;
    joues++;
    console.log('       niveau ' + lvl + ' : ' + (res.won ? 'réussi ' + '★'.repeat(res.stars) : 'raté') + ' (' + res.score + ' pts)');
    await p.waitForTimeout(400);
    await p.click(res.won ? '[data-a="next"]' : '[data-a="retry"]');
  }
  await p.evaluate(() => GG.reglages.set('animations', 'normales'));
  const prog = await p.evaluate(() => JSON.parse(localStorage.getItem('gg-bonbons-map')));
  check('plusieurs niveaux joués, progression et étoiles enregistrées', joues >= 4 && prog.lvl >= 2 && Object.keys(prog.stars).length >= 1, prog);

  // ---- reprise : on ferme l'appli en plein niveau ----
  await p.waitForSelector('.bb-intro');
  await p.click('.bb-intro [data-a="go"]');
  await p.waitForSelector('.bb-intro', { state: 'detached' });
  const mv0 = await p.evaluate(() => { const st = document.getElementById('mini-area')._bbCtx.state; return GG.byId.bonbons._meilleurCoup(st, st.players[0]); });
  await geste(p, mv0[0], mv0[1], true);
  await finAnimation(p);
  const avant = { b: await plateauAffiche(p), coups: await p.textContent('#bb-coups') };
  await p.waitForTimeout(400);
  await p.reload();
  await p.click('#btn-reprise');
  await p.waitForSelector('.bb-board');
  await p.waitForTimeout(500);
  const apres = { b: await plateauAffiche(p), coups: await p.textContent('#bb-coups') };
  check('reprise : même plateau et mêmes coups restants', JSON.stringify(avant) === JSON.stringify(apres));
  // la tuile « Bonbons » reprend elle aussi le niveau, au lieu de l'effacer
  await p.waitForTimeout(400);
  await p.reload();
  await p.click('.game-tile[data-g="bonbons"]');
  await p.waitForSelector('.bb-board, .bb-map');
  await p.waitForTimeout(500);
  const parTuile = await p.locator('.bb-map').count() ? null : { b: await plateauAffiche(p), coups: await p.textContent('#bb-coups') };
  check('la tuile Bonbons reprend le niveau en cours, sans rien effacer', JSON.stringify(avant) === JSON.stringify(parTuile));

  // ---- quitter un niveau pour la carte, avec confirmation ----
  await p.click('.bb-carte-btn');
  await p.waitForSelector('[data-a="part"]');
  check('quitter le niveau : confirmation demandée', /Quitter le niveau/.test(await p.textContent('#bb-modal')));
  await p.click('[data-a="reste"]');
  check('« Continuer à jouer » referme la fenêtre sans rien perdre', await p.locator('[data-a="part"]').count() === 0 &&
    (await p.textContent('#bb-coups')) === apres.coups);
  await p.click('.bb-carte-btn');
  await p.click('[data-a="part"]');
  await p.waitForSelector('.bb-map');
  check('retour à la carte, avatar du joueur sur le niveau en cours', await p.locator('.bb-node.cur + .bb-node-go + .bb-avatar, .bb-step .bb-avatar').count() === 1);

  // ---- bug 1 à l'écran : sucre magique puis échange qui ne forme rien ----
  await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: 1 }); bb.apply(st, 0, { t: 'go' });
    const b = st.players[0].board; b[27].t = -1; b[27].s = 0; b[28].s = 1;`);
  const coupsAvant = +(await p.textContent('#bb-coups'));
  await geste(p, 27, 28, true);
  const eclairs = await (await p.waitForFunction(() => document.querySelectorAll('.bb-eclairs path').length, null, { timeout: 15000, polling: 'raf' })).jsonValue();
  check('sucre magique + rayé : éclairs vers toute la couleur, rayons', eclairs > 4, eclairs);
  await finAnimation(p);
  const apresMagique = await plateauAffiche(p);
  check('bug 1 : après le sucre magique, la grille affichée est stable (aucun alignement)',
    await p.evaluate(b => GG.byId.bonbons._findRuns(b).length, apresMagique) === 0);
  const faux = await p.evaluate(() => {
    const st = document.getElementById('mini-area')._bbCtx.state, bb = GG.byId.bonbons;
    const E = bb._ctxOf(st, st.players[0], null);
    for (let i = 0; i < 63; i++) if ((i & 7) < 7 && st.players[0].board[i] && st.players[0].board[i + 1] && !bb._swapKind(E, i, i + 1)) return [i, i + 1];
    return null;
  });
  const coupsMilieu = +(await p.textContent('#bb-coups'));
  await geste(p, faux[0], faux[1], true);
  await p.waitForTimeout(500);
  check('bug 1 : ensuite, un échange qui ne forme rien est refusé (aucun coup consommé)',
    coupsMilieu === coupsAvant - 1 && +(await p.textContent('#bb-coups')) === coupsMilieu, { coupsAvant, coupsMilieu });

  // ---- combinaisons : déflagrations et annonce de cascade ----
  await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: 20 }); bb.apply(st, 0, { t: 'go' });
    const b = st.players[0].board; b[35] = b[35] || { t: 0, s: 0 }; b[35].s = 3; b[36].s = 3;`);
  await geste(p, 35, 36, false);
  const blasts = await (await p.waitForFunction(() => document.querySelectorAll('.bb-blast').length, null, { timeout: 15000, polling: 'raf' })).jsonValue();
  check('enveloppé + enveloppé : déflagration géante', blasts >= 1, blasts);
  await finAnimation(p);
  // une cascade annoncée en grand : on cherche (avec le hasard du jeu) un coup qui en déclenche une
  const trouve = await p.evaluate(() => {
    const bb = GG.byId.bonbons, st0 = document.getElementById('mini-area')._bbCtx.state;
    for (let graine = 1; graine < 3000; graine++) {
      const st = JSON.parse(JSON.stringify(st0)), q = st.players[0];
      const moves = bb._allMoves(bb._ctxOf(st, q, null));
      const mv = moves[graine % moves.length];
      bb._setRandom(bb._mulberry(graine));
      bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1] });
      if (q.fx && q.fx.combo >= 3) { bb._setRandom(bb._mulberry(graine)); return mv; }
    }
    return null;
  });
  if (trouve) {
    await geste(p, trouve[0], trouve[1], false);
    // l'annonce ne reste qu'un instant : on la lit au moment où elle paraît
    const cri = await (await p.waitForFunction(() => { const c = document.querySelector('.bb-combo'); return c && c.textContent; }, null, { timeout: 15000, polling: 'raf' })).jsonValue();
    check('grande cascade : annoncée en grand (« ' + String(cri).replace(/cascade.*/, '').trim() + ' »)', !!cri);
    await finAnimation(p);
  } else check('grande cascade : annoncée en grand', false, 'aucune cascade trouvée');
  await p.evaluate(() => GG.byId.bonbons._setRandom(null));

  // ---- bug 2 à l'écran : plus aucun coup → mélange animé, spéciaux gardés ----
  const melange = await p.evaluate(() => {
    const bb = GG.byId.bonbons;
    // petit plateau (beaucoup de trous) et 6 couleurs : les grilles mortes y sont fréquentes
    for (let graine = 1; graine < 4000; graine++) {
      bb._setRandom(bb._mulberry(graine));
      const st = bb.create(['Moi']);
      bb.apply(st, 0, { t: 'start', lvl: 1 });
      bb.apply(st, 0, { t: 'go' });
      const q = st.players[0];
      st.types = 6;
      for (let i = 0; i < 64; i++) {
        const r = i >> 3, c = i & 7;
        if (r < 3 || c < 2 || c > 5) { st.holes[i] = 1; q.board[i] = null; }
      }
      const E = bb._ctxOf(st, q, null);
      const couleur = bb._mulberry(graine * 13 + 5); // scénario reproductible d'une exécution à l'autre
      for (let i = 0; i < 64; i++) if (q.board[i]) q.board[i] = { t: Math.floor(couleur() * 6), s: 0, id: 500 + i };
      if (bb._findRuns(q.board).length) continue;
      const moves = bb._allMoves(E);
      if (!moves.length) continue;
      // deux spéciaux posés loin du coup
      const sp = [];
      for (let i = 0; i < 64 && sp.length < 2; i++) if (q.board[i] && moves.every(m => Math.abs((m[0] >> 3) - (i >> 3)) + Math.abs((m[0] & 7) - (i & 7)) > 2)) { q.board[i].s = 1 + sp.length; sp.push(i); }
      if (sp.length < 2 || bb._allMoves(E).length !== moves.length) continue;
      const avant = JSON.parse(JSON.stringify(st));
      const mv = moves[0];
      bb._setRandom(bb._mulberry(graine * 7 + 1));
      bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1] });
      // (le coup peut légitimement faire éclater un spécial dans sa cascade : on veut un
      // scénario où les deux spéciaux arrivent intacts jusqu'au mélange)
      const ids = sp.map(i => avant.players[0].board[i].id).sort().join(',');
      if (q.fx && q.fx.shuffled && q.board.filter(c => c && c.s).map(c => c.id).sort().join(',') === ids) {
        return { etat: avant, mv, graine: graine * 7 + 1 };
      }
    }
    return null;
  });
  if (melange) {
    await p.reload(); // (même précaution que scenario())
    await p.evaluate((m) => localStorage.setItem('gg-partie', JSON.stringify({ v: 2, type: 'mini', jeu: 'bonbons', bots: 0, state: m.etat, me: 0, ts: Date.now() })), melange);
    await p.reload();
    await p.click('#btn-reprise');
    await p.waitForSelector('.bb-board');
    await p.waitForTimeout(600);
    await p.evaluate((g) => GG.byId.bonbons._setRandom(GG.byId.bonbons._mulberry(g)), melange.graine);
    await geste(p, melange.mv[0], melange.mv[1], false);
    const banniere = await (await p.waitForFunction(() => { const c = document.querySelector('.bb-banniere.melange'); return c && c.textContent; }, null, { timeout: 15000, polling: 'raf' })).jsonValue();
    check('bug 2 : plus de coup → message « on mélange » et animation', /mélange/.test(banniere), banniere);
    await finAnimation(p);
    const b2 = await plateauAffiche(p);
    const st2 = await etatJeu(p);
    const spApres = b2.filter(c => c && c.s).map(c => c.s).sort().join(',');
    check('bug 2 : après le mélange, les bonbons spéciaux sont toujours là et un coup existe',
      spApres === '1,2' && await p.evaluate((st) => GG.byId.bonbons._hasMoveE(GG.byId.bonbons._ctxOf(st, st.players[0], null)), st2), spApres);
    await p.evaluate(() => GG.byId.bonbons._setRandom(null));
  } else check('bug 2 : scénario de grille morte trouvé', false);

  // ---- partie figée en cours de niveau par une ancienne version : débloquée à la reprise ----
  const FIGE = `
    bb.apply(st, 0, { t: 'start', lvl: 1 });
    bb.apply(st, 0, { t: 'go' });
    const q = st.players[0];
    st.n = 3; q.moves = 12; delete st.vEt;
    for (let a = 1; a < 5; a++) for (let b = 1; b < 5; b++) {
      q.board.forEach((pc, i) => { if (pc) { pc.t = (Math.floor(i / 8) * a + (i % 8) * b) % 5; pc.s = 0; } });
      if (!bb._findRuns(q.board).length && !bb._hasMoveE(bb._ctxOf(st, q, null))) return;
    }
    throw new Error('aucun motif figé');`;
  await scenario(p, FIGE);
  const remis = await p.waitForFunction(() => {
    const st = document.getElementById('mini-area')._bbCtx.state, q = st.players[0];
    return st.phase === 'play' && GG.byId.bonbons._hasMoveE(GG.byId.bonbons._ctxOf(st, q, null)) && { n: st.n, moves: q.moves };
  }, null, { timeout: 8000 }).then(h => h.jsonValue(), () => null);
  check('ancienne partie figée en cours de niveau : à la reprise, le plateau est mélangé et redevient jouable (sans geste)',
    !!remis && remis.n === 3 && remis.moves === 12, remis);
  await scenario(p, `
    bb.apply(st, 0, { t: 'start', lvl: 1 });
    bb.apply(st, 0, { t: 'go' });
    st.n = 2; delete st.vEt;
    st.holes = st.holes.map((x, i) => (i === 0 || i === 9 || i === 18 || i === 27) ? 0 : 1);
    st.players[0].board = st.players[0].board.map((pc, i) => st.holes[i] ? null : pc);`);
  const bloqueTitre = await p.waitForSelector('.bb-res .bb-res-titre', { timeout: 8000 }).then(e => e.textContent(), () => null);
  check('plateau sans aucun échange possible à la reprise : fenêtre « Plateau bloqué ! »', bloqueTitre === 'Plateau bloqué !', bloqueTitre);

  // ---- bug 3 à l'écran : des objectifs variés, des mondes qui ne bouclent pas ----
  await p.evaluate(() => localStorage.setItem('gg-bonbons-map', JSON.stringify({ lvl: 75, stars: { 1: 3, 2: 2 }, best: {} })));
  await p.reload();
  await p.click('.game-tile[data-g="bonbons"]');
  await p.waitForSelector('.bb-map');
  const mondes = await p.evaluate(() => [...document.querySelectorAll('.bb-monde-tx b')].map(x => x.textContent));
  check('carte : au-delà du niveau 60, des mondes nouveaux (' + mondes.join(', ') + ')',
    mondes.length >= 3 && new Set(mondes).size === mondes.length && !mondes.includes('Prairie Guimauve'));
  const icones = {};
  for (const lvl of [3, 11, 21, 25, 26]) {
    await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: ${lvl} });`);
    icones[lvl] = await p.evaluate(() => [...document.querySelectorAll('.bb-intro .bb-carte-obj i')].map(i => i.className).join(' '));
  }
  check('objectifs variés à l’écran : gelée, meringues, noisettes, récolte, points',
    /bbs-j1/.test(icones[3]) && /bbs-m1/.test(icones[11]) && /bbs-n/.test(icones[21]) && /bbs-\d-0/.test(icones[25]) && /etoile/.test(icones[26]), icones);

  // ---- sucre final à l'écran : objectif rempli avant la fin des coups (ici un niveau à points) ----
  // (hasard fixé : le plateau, le choix du coup puis le coup lui-même, pour un film toujours identique)
  await scenario(p, `bb._setRandom(bb._mulberry(8)); bb.apply(st, 0, { t: 'start', lvl: 1 }); bb.apply(st, 0, { t: 'go' });
    st.players[0].score = st.goal.n - 10; st.players[0].moves = 9;`);
  await p.evaluate(() => {
    window.__sf = { coups: [], etincelles: 0, banniere: '', brille: false, scores: [], parts: [], combos: [], bouquet: '', armes: 0, envel: 0, crisAuTotal: -1, t0: 0, tFin: 0 };
    const ec = document.getElementById('bb-coups'), es = document.getElementById('bb-score');
    new MutationObserver(() => {
      const v = +es.textContent.replace(/\D/g, '');
      if (window.__sf.scores[window.__sf.scores.length - 1] !== v) window.__sf.scores.push(v);
    }).observe(es, { childList: true, characterData: true, subtree: true });
    new MutationObserver(() => {
      const v = ec.textContent;
      if (window.__sf.coups[window.__sf.coups.length - 1] !== v) window.__sf.coups.push(v);
      if (ec.parentNode.classList.contains('bonus')) window.__sf.brille = true;
    }).observe(ec, { childList: true, characterData: true, subtree: true });
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
      if (!n.classList) return;
      if (n.classList.contains('bb-etincelle')) window.__sf.etincelles++;
      // les parts des coups restants (dorées, posées pendant que le compteur se vide)
      if (n.classList.contains('bb-points') && n.classList.contains('dore') && ec.parentNode.classList.contains('bonus')) window.__sf.parts.push(+n.textContent.replace(/\D/g, ''));
      if (n.classList.contains('bb-banniere') && n.classList.contains('final')) { window.__sf.banniere = n.textContent; window.__sf.t0 = performance.now(); }
      if (n.classList.contains('bb-combo') && /combo/.test(n.textContent)) window.__sf.combos.push(n.textContent);
      // (au moment où le total s'affiche, plus aucun cri de combo ne doit rester dessous)
      if (n.classList.contains('bb-bouquet')) { window.__sf.bouquet = n.textContent; window.__sf.crisAuTotal = document.querySelectorAll('.bb-combo').length; }
      if (n.classList.contains('bb-res') || (n.querySelector && n.querySelector('.bb-res'))) window.__sf.tFin = window.__sf.tFin || performance.now();
    }))).observe(document.body, { childList: true, subtree: true });
    // les spéciaux posés brillent en attendant leur tour
    new MutationObserver(() => {
      window.__sf.armes = Math.max(window.__sf.armes, document.querySelectorAll('.bb-cell.arme').length);
      window.__sf.envel = Math.max(window.__sf.envel, document.querySelectorAll('.bb-cell.arme .bb-candy.envel').length);
    }).observe(document.querySelector('.bb-pieces'), { attributes: true, attributeFilter: ['class'], subtree: true });
  });
  const mvF = await p.evaluate(() => {
    const bb = GG.byId.bonbons, st = document.getElementById('mini-area')._bbCtx.state;
    bb._setRandom(bb._mulberry(5000008));
    const mv = bb._meilleurCoup(st, st.players[0]); // (le choix du coup consomme du hasard lui aussi)
    bb._setRandom(bb._mulberry(5000008));
    // l'indice différé (6 s) consommerait du hasard avant le geste : on l'annule
    const V = document.getElementById('mini-area')._bb;
    if (V && V.indiceT) { clearTimeout(V.indiceT); V.indiceT = null; }
    return mv;
  });
  await geste(p, mvF[0], mvF[1], false);
  await p.waitForSelector('.bb-res', { timeout: 30000 });
  await p.evaluate(() => GG.byId.bonbons._setRandom(null));
  const sf = await p.evaluate(() => window.__sf), resF = (await etatJeu(p)).res;
  check('sucre final (niveau à points) : la cible atteinte arrête le niveau, 8 coups en réserve', resF.won && resF.bonusCoups === 8 && resF.bonus > 0, resF);
  check('sucre final : bannière « Sucre final ! » avec les coups en bonus', /Sucre final/.test(sf.banniere) && /8 coups restants en bonus/.test(sf.banniere), sf.banniere);
  check('sucre final : le compteur de coups brille et descend un à un jusqu’à 0', /8,7,6,5,4,3,2,1,0$/.test(sf.coups.join(',')) && sf.brille, sf.coups);
  check('sucre final : une étincelle part vers un bonbon pour chaque coup restant', sf.etincelles === 8, sf.etincelles);
  {
    // chaque coup qui s'envole vaut un peu plus que le précédent : le score monte de 1 000, 1 100… 1 700,
    // et la part jaillit sur chaque bonbon touché
    const attendues = [1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700];
    let suite = 0, max = 0;
    for (let i = 1; i < sf.scores.length; i++) { suite = sf.scores[i] - sf.scores[i - 1] === attendues[suite] ? suite + 1 : (sf.scores[i] - sf.scores[i - 1] === 1000 ? 1 : 0); max = Math.max(max, suite); }
    check('sucre final : chaque coup restant vaut un peu plus (le score monte de 1 000, 1 100… 1 700) et sa part s’affiche sur le bonbon',
      max >= 8 && JSON.stringify(sf.parts) === JSON.stringify(attendues), { max, parts: sf.parts });
  }
  check('sucre final : les 8 bonbons spéciaux brillent en attendant leur tour, les 2 enveloppés battent comme les autres enveloppés',
    sf.armes === 8 && sf.envel === 2, { armes: sf.armes, envel: sf.envel });
  {
    // la chaîne : un cri par temps, le combo monte d'un cran à chaque fois (« combo ×2 », « combo ×3 »…)
    const crans = sf.combos.filter(t => !/Bouquet/.test(t)).map(t => +(t.match(/×(\d+)/) || [0, 0])[1]);
    // (une cascade peut croquer un spécial avant son tour : le combo saute alors un cran)
    check('sucre final : la chaîne crie son combo, qui monte d’un temps à l’autre (' + crans.join(' ') + ')',
      crans.length >= 3 && crans[0] >= 2 && crans.every((c, k) => k === 0 || c > crans[k - 1] || c === 8) && Math.max(...crans) >= 6 &&
      sf.combos.filter(t => /Bouquet final/.test(t)).length <= 1, sf.combos);
    check('sucre final : le total du bonus s’affiche en grand à la fin (« ' + sf.bouquet.replace(/\s+/g, ' ') + ' »)',
      /Bonus sucre final/.test(sf.bouquet) && +sf.bouquet.replace(/\D/g, '') === resF.bonus, sf.bouquet);
    check('sucre final : le total s’affiche seul, le dernier cri de la chaîne s’est effacé', sf.crisAuTotal === 0, sf.crisAuTotal);
    const duree = Math.round(sf.tFin - sf.t0);
    // (borne haute large : la machine de test est partagée, chaque étape peut y coûter plus)
    check('sucre final : le film dure assez pour se savourer, sans traîner (' + (duree / 1000).toFixed(1) + ' s pour 8 coups, entre 7 et 20 s)',
      duree >= 7000 && duree <= 20000, duree);
  }
  check('sucre final : le film s’arrête exactement sur la grille réelle, score compris',
    await p.evaluate(() => document.getElementById('mini-area')._bb.ecarts || 0) === 0 &&
    +(await p.textContent('#bb-score')).replace(/\D/g, '') === resF.score);
  const ligneF = await p.textContent('.bb-res-bonus').catch(() => '');
  check('sucre final : la fenêtre de résultat montre le bonus (« ' + ligneF + ' »)',
    /8 coups en réserve/.test(ligneF) && ligneF.replace(/\s/g, '').includes('+' + resF.bonus));
  // en animations réduites : pas de film, mais le bonus est bien là
  await p.evaluate(() => GG.reglages.set('animations', 'reduites'));
  await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: 1 }); bb.apply(st, 0, { t: 'go' });
    st.players[0].score = st.goal.n - 10; st.players[0].moves = 4;`);
  const mvR = await p.evaluate(() => { const st = document.getElementById('mini-area')._bbCtx.state; return GG.byId.bonbons._meilleurCoup(st, st.players[0]); });
  await geste(p, mvR[0], mvR[1], false);
  await p.waitForSelector('.bb-res', { timeout: 20000 });
  check('sucre final en animations réduites : compteur à 0 et ligne de bonus', (await p.textContent('#bb-coups')) === '0' &&
    /3 coups en réserve/.test(await p.textContent('.bb-res-bonus').catch(() => '')));
  await p.evaluate(() => GG.reglages.set('animations', 'normales'));
  // un toucher pendant le sucre final l'abrège nettement (le tempo de la chaîne monte déjà seul) :
  // le même film que plus haut, touché dès la bannière
  await scenario(p, `bb._setRandom(bb._mulberry(8)); bb.apply(st, 0, { t: 'start', lvl: 1 }); bb.apply(st, 0, { t: 'go' });
    st.players[0].score = st.goal.n - 10; st.players[0].moves = 9;`);
  const mvT = await p.evaluate(() => {
    const bb = GG.byId.bonbons, st = document.getElementById('mini-area')._bbCtx.state;
    bb._setRandom(bb._mulberry(5000008));
    const mv = bb._meilleurCoup(st, st.players[0]);
    bb._setRandom(bb._mulberry(5000008));
    const V = document.getElementById('mini-area')._bb;
    if (V && V.indiceT) { clearTimeout(V.indiceT); V.indiceT = null; }
    return mv;
  });
  await geste(p, mvT[0], mvT[1], false);
  await p.waitForSelector('.bb-banniere.final', { timeout: 15000 });
  const tTouche = Date.now(), cadre = await p.locator('.bb-board').boundingBox();
  await p.mouse.move(cadre.x + cadre.width / 2, cadre.y + cadre.height / 2);
  await p.mouse.down();
  await p.mouse.up();
  await p.waitForSelector('.bb-res', { timeout: 30000 });
  const dureeTouche = Date.now() - tTouche, resT = (await etatJeu(p)).res;
  await p.evaluate(() => GG.byId.bonbons._setRandom(null));
  check('sucre final : un toucher abrège nettement le film (' + (dureeTouche / 1000).toFixed(1) + ' s au lieu de ' + ((sf.tFin - sf.t0) / 1000).toFixed(1) + ' s), même bonus au bout',
    dureeTouche <= 0.7 * (sf.tFin - sf.t0) && resT.bonus === resF.bonus &&
    await p.evaluate(() => document.getElementById('mini-area')._bb.ecarts || 0) === 0, { dureeTouche, bonus: resT.bonus });
  // ---- barre d'étoiles du bandeau ----
  // niveau sans cible de points : aucune étoile ne s'allume tant que l'objectif n'est pas rempli
  await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: 58 }); bb.apply(st, 0, { t: 'go' }); st.players[0].score = st.stars[1] + 500;`);
  const barre58 = await p.evaluate(() => ({ on: document.querySelectorAll('.bb-bst.on').length, large: parseFloat(document.getElementById('bb-barre').style.width) }));
  check('barre d’étoiles (niveau 58, meringues) : des points mais pas l’objectif → aucune étoile allumée, la barre se remplit quand même',
    barre58.on === 0 && barre58.large >= 40, barre58);
  // niveau sans cible de points, objectif rempli avec peu de points : la 1re étoile est acquise (comme au
  // résultat), elle s'allume et la jauge la rejoint
  await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: 3 }); bb.apply(st, 0, { t: 'go' });
    st.players[0].jelly = st.players[0].jelly.map(() => 0); st.players[0].score = 1000;`);
  const barre3 = await p.evaluate(() => {
    const es = [...document.querySelectorAll('.bb-bst')];
    return { on: es.map(e => e.classList.contains('on')).join(), jauge: parseFloat(document.getElementById('bb-barre').style.width),
      place: parseFloat(es[0].style.left) };
  });
  check('barre d’étoiles (niveau 3, gelée) : objectif rempli avec 1 000 points → la 1re étoile s’allume, la jauge l’atteint',
    barre3.on === 'true,false,false' && barre3.jauge >= barre3.place, barre3);
  // niveau à points généré (63) : ★ et ★★ sont proches, leurs marqueurs ne se chevauchent pas
  await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: 63 }); bb.apply(st, 0, { t: 'go' }); st.players[0].score = Math.round((st.stars[0] + st.stars[1]) / 2);`);
  const barre63 = await p.evaluate(() => {
    const es = [...document.querySelectorAll('.bb-bst')], r = es.map(e => e.getBoundingClientRect());
    return { ecarts: [Math.round(r[1].left - r[0].right), Math.round(r[2].left - r[1].right)], on: es.map(e => e.classList.contains('on')).join(),
      jauge: parseFloat(document.getElementById('bb-barre').style.width), places: es.map(e => parseFloat(e.style.left)) };
  });
  check('barre d’étoiles (niveau 63, à points) : trois marqueurs séparés, la 1re étoile seule allumée entre ★ et ★★, la jauge entre les deux',
    barre63.ecarts.every(x => x >= 0) && barre63.on === 'true,false,false' && barre63.jauge > barre63.places[0] && barre63.jauge < barre63.places[1], barre63);
  // quitter pendant le sucre final : la réussite est déjà enregistrée, aucune étincelle sur l'accueil
  await p.evaluate(() => localStorage.setItem('gg-bonbons-map', JSON.stringify({ lvl: 1, stars: {}, best: {} })));
  await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: 1 }); bb.apply(st, 0, { t: 'go' });
    st.players[0].score = st.goal.n - 10; st.players[0].moves = 12;`);
  const mvQ = await p.evaluate(() => { const st = document.getElementById('mini-area')._bbCtx.state; return GG.byId.bonbons._meilleurCoup(st, st.players[0]); });
  await geste(p, mvQ[0], mvQ[1], false);
  await p.waitForSelector('.bb-banniere.final', { timeout: 15000 });
  await p.waitForTimeout(1300);
  await p.evaluate(() => {
    document.getElementById('btn-mini-menu').click();
    document.getElementById('btn-menu-quit').click();
    document.getElementById('btn-confirm-yes').click();
  });
  await p.waitForTimeout(800);
  const apresQ = await p.evaluate(() => ({
    accueil: document.getElementById('screen-home').classList.contains('active'),
    etincelles: [...document.querySelectorAll('.bb-etincelle')].filter(e => e.getClientRects().length).length,
    prog: JSON.parse(localStorage.getItem('gg-bonbons-map') || '{}')
  }));
  check('quitter pendant le sucre final : niveau réussi enregistré (niveau 2 ouvert), aucune étincelle sur l’accueil',
    apresQ.accueil && apresQ.etincelles === 0 && apresQ.prog.lvl === 2 && (apresQ.prog.stars || {})[1] >= 1, apresQ);

  // ---- fluidité au processeur ×4 (deux coups mesurés, on garde le meilleur : la machine de test est partagée) ----
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable', TEMPS_PAGE);
  const mesures = [];
  for (let essai = 0; essai < 2; essai++) {
    await scenario(p, `bb.apply(st, 0, { t: 'start', lvl: 1 }); bb.apply(st, 0, { t: 'go' });`);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const m0 = (await cdp.send('Performance.getMetrics')).metrics;
    const perf = await p.evaluate(() => new Promise(res => {
      const V = document.getElementById('mini-area')._bb, st = V.ctx.state;
      const mv = GG.byId.bonbons._meilleurCoup(st, st.players[0]);
      const ts = []; let d = 0, t0 = 0;
      function b(t) { ts.push(t - d); d = t; if (V.busy) requestAnimationFrame(b); else res({ ts, duree: t - t0 }); }
      requestAnimationFrame(t => { d = t0 = t; V.ctx.act({ t: 'swap', a: mv[0], b: mv[1] }); requestAnimationFrame(b); });
    }));
    const m1 = (await cdp.send('Performance.getMetrics')).metrics;
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const met = k => ((m1.find(x => x.name === k) || {}).value || 0) - ((m0.find(x => x.name === k) || {}).value || 0);
    const code = (met('ScriptDuration') + met('RecalcStyleDuration') + met('LayoutDuration')) * 1000;
    const n = perf.ts.length, moy = perf.ts.reduce((a, b) => a + b, 0) / n;
    mesures.push({ n, duree: Math.round(perf.duree), moy, parImage: code / n });
  }
  mesures.sort((a, b) => a.parImage - b.parImage);
  const mb = mesures[0];
  console.log('       coup animé au processeur ×4 : ' + mb.n + ' images en ' + mb.duree + ' ms, ' + mb.moy.toFixed(1) +
    ' ms/image (' + Math.round(1000 / mb.moy) + ' i/s sur cette machine sans GPU) ; script + styles + mise en page : ' +
    mb.parImage.toFixed(1) + ' ms par image');
  check('processeur ×4 : le travail de la page par image tient dans 16 ms (60 i/s possibles)', mb.parImage < 16, mb.parImage.toFixed(1));
  await ctx.close();

  // ---- 360 × 640 ----
  const pt = await nouvellePage(browser, 360, 640);
  await pt.p.evaluate(() => localStorage.setItem('gg-bonbons-map', JSON.stringify({ lvl: 41, stars: {}, best: {} })));
  await pt.p.reload();
  await pt.p.click('.game-tile[data-g="bonbons"]');
  await pt.p.waitForSelector('.bb-map');
  check('360 px : carte sans débordement', await debord(pt.p) <= 0);
  await pt.p.click('.bb-map-bas .btn');
  await pt.p.waitForSelector('.bb-intro');
  check('360 px : début de niveau sans débordement', await debord(pt.p) <= 0);
  await pt.p.click('.bb-intro [data-a="go"]');
  await pt.p.waitForSelector('.bb-intro', { state: 'detached' });
  const bas = await pt.p.evaluate(() => document.querySelector('.bb-board').getBoundingClientRect().bottom);
  check('360×640 : tout le plateau est visible sans défiler', bas <= 640, bas);
  check('360 px : jeu sans débordement', await debord(pt.p) <= 0);
  const cell = await pt.p.evaluate(() => document.querySelector('.bb-cell').getBoundingClientRect().width);
  check('360 px : bonbons de 40 px au moins (cible tactile)', cell >= 40, cell);
  await pt.ctx.close();
}

/* ================================================================
 * Les jokers en jeu (consigne « jokers », tests N1 à N4, N9 à N11, N13)
 * ================================================================ */
/* le sac de test est toujours complet : sans v ni kit, lisSac migrerait ou offrirait le kit */
function sacType(o) {
  return Object.assign({ v: 1, pts: 0, rec: {}, stock: { cuillere: 0, croix: 0, pochette: 0 }, kit: 2, rabOffert: 0, demo: 3, der: null, poch: null }, o);
}
const poseSac = (p, o) => p.evaluate(s => localStorage.setItem('gg-bonbons-sac', JSON.stringify(s)), sacType(o));
const lisSac = p => p.evaluate(() => JSON.parse(localStorage.getItem('gg-bonbons-sac') || 'null'));
const poseCarte = (p, lvl) => p.evaluate(l => localStorage.setItem('gg-bonbons-map', JSON.stringify({ lvl: l, stars: {}, best: {} })), lvl);
const enJeu = lvl => `bb.apply(st, 0, { t: 'start', lvl: ${lvl} }); bb.apply(st, 0, { t: 'go' });`;
const centreCase = (p, i) => p.evaluate(i => { const r = document.querySelector('.bb-tile[data-c="' + i + '"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, i);
async function toucheCase(p, i, double) {
  const [x, y] = await centreCase(p, i);
  if (double) await p.mouse.dblclick(x, y); else await p.mouse.click(x, y);
}
const presse = (p, k) => p.getAttribute('[data-jk="' + k + '"]', 'aria-pressed');
const apercu = p => p.evaluate(() => { const a = document.querySelectorAll('.bb-jk-apercu'); return a.length === 1 ? +a[0].dataset.c : a.length ? -2 : -1; });
const consigne = p => p.evaluate(() => { const t = document.querySelector('.bb-lvl-tag span'); return { tx: t.textContent, ligne: t.scrollWidth <= t.clientWidth + 1 && t.getClientRects().length === 1 && t.parentNode.offsetHeight <= 24 }; });
const defile = p => p.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
/* de combien le nom ou la pastille d'un joker sort de son bouton (négatif : il y tient) */
const motsDehors = p => p.evaluate(() => Math.round(Math.max(...[...document.querySelectorAll('.bb-jk-btn')].map(b => {
  const r = document.createRange(), d = b.getBoundingClientRect().right;
  r.selectNodeContents(b.querySelector('b'));
  return Math.max(r.getBoundingClientRect().right, b.querySelector('.bb-jk-pastille').getBoundingClientRect().right) - d;
}))));
/* une fenêtre qui s'ouvre dépasse un instant sa taille : on mesure quand elle s'est posée */
const posee = (p, sel) => p.evaluate(s => Promise.all(document.querySelector(s).getAnimations({ subtree: true })
  .filter(a => a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => 0))), sel);
/* les sons demandés depuis le dernier relevé */
const ecouteSons = p => p.evaluate(() => { window.__sons = []; const o = GG.sfx.play; GG.sfx.play = function (n) { window.__sons.push(n); return o.apply(this, arguments); }; });
const sons = p => p.evaluate(() => window.__sons.splice(0).join(' '));

async function testJokersEcran(browser) {
  console.log('--- Bonbons : les jokers en jeu ---');
  const { ctx, p } = await nouvellePage(browser, 360, 640);
  const prix = await p.evaluate(() => ({ cuillere: GG.byId.bonbons._JOKERS.cuillere.prix, croix: GG.byId.bonbons._JOKERS.croix.prix }));
  await poseCarte(p, 70);

  // ---- N1, N2 : la rangée et la réserve de hauteur (niveaux à un, deux et trois objectifs) ----
  await poseSac(p, { pts: 42, stock: { cuillere: 2, croix: 0 } });
  for (const lvl of [1, 7, 41]) {
    await p.setViewportSize({ width: 360, height: 640 });
    await scenario(p, enJeu(lvl));
    const g = await p.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect(), j = r('.bb-jk-rangee');
      return { sous: j.top >= r('.bb-board').bottom, carte: !!document.querySelector('.bb-jk-rangee .bb-carte-btn'), tag: !!document.querySelector('.bb-lvl-tag .bb-carte-btn'),
        cell: r('.bb-cell').width, hauts: [...document.querySelectorAll('.bb-jk-rangee button')].map(b => Math.min(b.offsetWidth, b.offsetHeight)) };
    });
    const d1 = await defile(p), lat = await debord(p);
    check('N1 niveau ' + lvl + ', 360×640 : rangée sous le plateau (Carte dedans), aucun défilement, bonbons ≥ 40 px, boutons ≥ 44 px',
      g.sous && g.carte && !g.tag && g.hauts.length === 3 && g.hauts.every(x => x >= 44) && g.cell >= 40 && d1 <= 0 && lat <= 0, [g, d1, lat]);
    await p.setViewportSize({ width: 360, height: 616 });
    const d2 = await defile(p);
    await p.setViewportSize({ width: 360, height: 600 });
    const d3 = await defile(p);
    check('N2 niveau ' + lvl + ' : aucun défilement à 360×616, 24 px au plus à 360×600', d2 <= 0 && d3 <= 24, [d2, d3]);
    // petits téléphones dans leur navigateur, barres visibles, et téléphone couché
    const petits = {};
    for (const [w, h] of [[375, 548], [320, 568], [360, 560], [844, 390]]) {
      await p.setViewportSize({ width: w, height: h });
      petits[w + 'x' + h] = [await p.evaluate(() => Math.round(document.querySelector('.bb-board').offsetWidth / 0.8) / 10), await defile(p), await motsDehors(p), await debord(p)];
    }
    const q = petits, tous = Object.keys(q).map(k => q[k]);
    check('petits écrans, niveau ' + lvl + ' : bonbons d’au moins 37 px (40 à 375×548, sans défiler), les mots des jokers tiennent dans leurs boutons',
      tous.every(m => m[0] >= 37 && m[2] <= -4 && m[3] <= 0) && q['375x548'][0] >= 40 && q['375x548'][1] <= 0 && q['320x568'][1] <= 0 && q['360x560'][1] <= 24, petits);
  }
  await p.setViewportSize({ width: 360, height: 640 });
  const noms = await p.evaluate(() => [...document.querySelectorAll('.bb-jk-btn')].map(b => b.getAttribute('aria-label') + '|' + b.querySelector('.bb-jk-pastille').textContent));
  check('rangée : stock, prix et noms accessibles', noms[0] === 'Petite Cuillère : 2 en stock|×2' && noms[1] === 'Éclair : ' + prix.croix + ' pépites|' + prix.croix, noms);

  // ---- N3 (et N13) : la visée en deux temps ----
  await poseSac(p, { stock: { cuillere: 3, croix: 3 } });
  await scenario(p, enJeu(1) + ' st.goal.n = 900000;'); // (un but hors d’atteinte : la partie dure)
  await ecouteSons(p);
  const etat0 = JSON.stringify(await etatJeu(p));
  await p.click('[data-jk="cuillere"]');
  let c = await consigne(p);
  check('N3 armer : bouton enfoncé, consigne sur une ligne', await presse(p, 'cuillere') === 'true' && c.tx === 'Touchez la case à croquer' && c.ligne, c);
  let so = await sons(p);
  check('N13 armer : le son « toggle », seul', so === 'toggle', so);
  await toucheCase(p, 27);
  c = await consigne(p);
  check('N3 premier toucher : un aperçu, rien de joué, rien de débité', await apercu(p) === 27 && c.tx === 'Touchez-la encore pour croquer' && c.ligne &&
    JSON.stringify(await etatJeu(p)) === etat0 && (await lisSac(p)).stock.cuillere === 3 && await p.locator('.bb-cell.sel').count() === 0, c);
  so = await sons(p);
  check('N13 aperçu : le son « tick », seul', so === 'tick', so);
  await p.waitForTimeout(500);
  await toucheCase(p, 28);
  check('N3 autre case : l’aperçu se déplace, rien de joué', await apercu(p) === 28 && JSON.stringify(await etatJeu(p)) === etat0);
  await p.waitForTimeout(500);
  await toucheCase(p, 28);
  await p.waitForTimeout(40);
  const enFilm = await p.evaluate(() => { const V = document.getElementById('mini-area')._bb; return V.busy && [...document.querySelectorAll('.bb-jk-btn')].every(b => b.disabled); });
  await finAnimation(p);
  let st = await etatJeu(p), a0 = JSON.parse(etat0), sac = await lisSac(p);
  check('N3 second toucher sur la même case : la Cuillère part (stock −1, coups intacts, boutons sans effet pendant le film)',
    enFilm && sac.stock.cuillere === 2 && st.jk && st.jk.cuillere === 1 && st.players[0].moves === a0.players[0].moves && await presse(p, 'cuillere') === 'false',
    [enFilm, sac.stock, st.jk, st.players[0].moves]);

  const joue = async () => (await lisSac(p)).stock.cuillere + ':' + JSON.stringify((await etatJeu(p)).jk || {});
  let ref = await joue();
  await p.waitForTimeout(150);
  await p.click('[data-jk="cuillere"]');
  await toucheCase(p, 35, true);
  check('N3 double appui sur une case : un aperçu seulement', await apercu(p) === 35 && await joue() === ref, [await apercu(p), await joue()]);
  await p.waitForTimeout(500);
  await toucheCase(p, 36, true);
  check('N3 aperçu posé, puis double appui sur une AUTRE case : un aperçu seulement', await apercu(p) === 36 && await joue() === ref, [await apercu(p), await joue()]);
  await sons(p);
  await p.click('[data-jk="cuillere"]');
  so = await sons(p);
  c = await consigne(p);
  check('N3 retoucher le bouton : désarmé, aperçu effacé, le niveau revient', await presse(p, 'cuillere') === 'false' && await apercu(p) === -1 && /Niveau 1/.test(c.tx) && so === 'back', [c, so]);
  await p.click('[data-jk="croix"]');
  c = await consigne(p);
  await toucheCase(p, 20);
  const c2 = await consigne(p);
  check('N3 consignes de l’Éclair, sur une ligne', c.tx === 'Visez une case : ligne et colonne' && c.ligne && c2.tx === 'Touchez-la encore pour lancer l’Éclair' && c2.ligne, [c, c2]);
  const bas = await p.evaluate(() => document.querySelector('.bb-jk-rangee').getBoundingClientRect().bottom);
  await p.mouse.click(180, Math.min(636, bas + 20));
  check('N3 toucher sous la rangée : désarmé, aperçu effacé', await presse(p, 'croix') === 'false' && await apercu(p) === -1 && await joue() === ref);
  await p.click('[data-jk="croix"]');
  const mv = await p.evaluate(() => { const st = document.getElementById('mini-area')._bbCtx.state; return GG.byId.bonbons._meilleurCoup(st, st.players[0]); });
  const coups = (await etatJeu(p)).players[0].moves;
  await geste(p, mv[0], mv[1], true);
  await finAnimation(p);
  st = await etatJeu(p); sac = await lisSac(p);
  check('N3 glisser un bonbon, joker armé : un coup normal, le joker reste au stock', st.players[0].moves === coups - 1 && sac.stock.croix === 3 && !(st.jk || {}).croix &&
    await presse(p, 'croix') === 'false', [coups, st.players[0].moves, sac.stock]);
  // l'Éclair jusqu'au bout
  await p.click('[data-jk="croix"]');
  await toucheCase(p, 36);
  await p.waitForTimeout(500);
  await toucheCase(p, 36);
  await p.waitForTimeout(40);
  await finAnimation(p);
  st = await etatJeu(p); sac = await lisSac(p);
  const lim = await p.evaluate(() => { const b = document.querySelector('[data-jk="croix"]'); return [b.disabled, b.classList.contains('max'), b.getAttribute('aria-label'), b.querySelector('.bb-jk-pastille').textContent]; });
  check('N3 l’Éclair part au second toucher (stock −1, coups intacts), puis limite de la partie atteinte',
    sac.stock.croix === 2 && st.jk.croix === 1 && st.players[0].moves === coups - 1 && JSON.stringify(lim) === '[true,true,"Éclair : plus d’Éclair dans cette partie","max"]', [sac.stock, st.jk, lim]);
  check('N3 les films des jokers s’arrêtent exactement sur la grille réelle', await p.evaluate(() => (document.getElementById('mini-area')._bb.ecarts || 0)) === 0);

  // le moteur refuse un joker déjà débité (cas de secours) : il revient au stock
  await scenario(p, enJeu(1) + ' st.goal.n = 900000;');
  await p.evaluate(() => { const c = document.getElementById('mini-area')._bb.ctx; c.__act = c.act; c.act = a => a.t === 'joker' ? false : c.__act(a); });
  ref = await joue();
  await p.click('[data-jk="cuillere"]');
  await toucheCase(p, 27);
  await p.waitForTimeout(500);
  await toucheCase(p, 27);
  check('N3 joker refusé par le moteur : rendu au stock, rien de joué', await joue() === ref && await p.textContent('[data-jk="cuillere"] .bb-jk-pastille') === '×' + (await lisSac(p)).stock.cuillere, [ref, await joue()]);

  // la noisette se refuse, avec sa raison
  await scenario(p, enJeu(21));
  await ecouteSons(p);
  const noix = await p.evaluate(() => { const st = document.getElementById('mini-area')._bbCtx.state, q = st.players[0], bb = GG.byId.bonbons; return q.board.findIndex((x, i) => x && bb._refusJoker(st, q, 'cuillere', i) && !st.holes[i]); });
  ref = await joue();
  await p.click('[data-jk="cuillere"]');
  await sons(p);
  await toucheCase(p, noix);
  c = await consigne(p);
  so = await sons(p);
  const raison = await p.evaluate(i => { const st = document.getElementById('mini-area')._bbCtx.state; return GG.byId.bonbons._refusJoker(st, st.players[0], 'cuillere', i); }, noix);
  check('N3 noisette : refusée dès le premier toucher, sa raison sur une ligne, toujours armé, rien au stock de moins',
    noix >= 0 && c.tx === raison && c.ligne && await apercu(p) === -1 && await joue() === ref && await presse(p, 'cuillere') === 'true', [noix, c, raison]);
  check('N13 refus : le son « wrong », seul', so === 'wrong', so);
  await p.waitForFunction(() => document.querySelector('.bb-lvl-tag span').textContent === 'Touchez la case à croquer', null, { timeout: 4000 }).then(
    () => check('N3 après un refus, la consigne revient', true), () => check('N3 après un refus, la consigne revient', false));

  // ---- N4 (et N13) : acheter sans quitter le niveau ----
  await poseSac(p, { pts: prix.croix + 40 });
  await scenario(p, enJeu(1));
  await ecouteSons(p);
  await p.click('[data-jk="croix"]');
  await p.waitForSelector('.bb-jk-feuille');
  let f = await p.textContent('.bb-jk-feuille');
  check('N4 stock vide : la feuille d’achat dit le prix et ce qu’il restera', f.includes('Plus d’Éclair en stock. En acheter un pour ' + prix.croix + ' pépites ?') && f.includes('Il vous restera 40 pépites.') &&
    await p.getAttribute('[data-a="achete"]', 'aria-label') === 'Acheter pour ' + prix.croix + ' pépites' && await debord(p) <= 0, f);
  await p.click('[data-a="garde"]');
  sac = await lisSac(p);
  check('N4 « Garder mes pépites » ne coûte rien', await p.locator('.bb-voile').count() === 0 && sac.pts === prix.croix + 40 && sac.stock.croix === 0 && await presse(p, 'croix') === 'false', sac);
  await p.click('[data-jk="croix"]');
  await p.waitForSelector('[data-a="achete"]:not(:disabled)');
  await sons(p);
  await p.click('[data-a="achete"]');
  so = await sons(p);
  sac = await lisSac(p);
  check('N4 « Acheter » : le prix est débité, le joker au stock et armé', sac.pts === 40 && sac.stock.croix === 1 && await presse(p, 'croix') === 'true' && await p.locator('.bb-voile').count() === 0, sac);
  check('N13 achat : le son « correct », seul', so === 'correct', so);
  await poseSac(p, { pts: 0 });
  await p.click('[data-jk="cuillere"]');
  await p.waitForSelector('.bb-jk-feuille');
  f = await p.textContent('.bb-jk-feuille');
  check('N4 sans pépites : « Il vous manque… » et un seul bouton, « Fermer »', f.includes('Il vous manque ' + prix.cuillere + ' pépites. Chaque record battu remplit la tirelire.') &&
    await p.locator('[data-a="achete"]').count() === 0 && (await p.textContent('[data-a="garde"]')) === 'Fermer', f);
  await p.click('[data-a="garde"]');

  // ---- N10 : aucune fenêtre d'elle-même, un seul kit ----
  await p.addInitScript(() => {
    window.__sacs = [];
    const o = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === 'gg-bonbons-sac') window.__sacs.push(JSON.parse(v)); return o.call(this, k, v); };
  });
  for (const lvl of [3, 41]) {
    await p.evaluate(() => { localStorage.removeItem('gg-bonbons-sac'); localStorage.removeItem('gg-partie'); });
    await poseCarte(p, lvl);
    await p.reload();
    await p.click('.game-tile[data-g="bonbons"]');
    await p.waitForSelector('.bb-map');
    await p.waitForTimeout(700);
    const surCarte = await p.locator('.bb-voile').count();
    await p.click('.bb-map-bas .btn');
    await p.click('.bb-intro [data-a="go"]');
    await p.waitForSelector('.bb-intro', { state: 'detached' });
    await p.waitForTimeout(600);
    const enPartie = await p.locator('.bb-voile').count();
    sac = await lisSac(p);
    const kits = await p.evaluate(() => window.__sacs.filter(s => !s.demo).length);
    check('N10 carte au niveau ' + lvl + ', sac absent : aucune fenêtre sur la carte ni en jeu, un seul kit (1 Cuillère, 1 Éclair)',
      surCarte === 0 && enPartie === 0 && sac && sac.kit === 1 && sac.stock.cuillere === 1 && sac.stock.croix === 1 && kits === 1, [surCarte, enPartie, sac, kits]);
  }

  // ---- N11 : la démonstration ----
  const avantGo = lvl => `bb.apply(st, 0, { t: 'start', lvl: ${lvl} });`;
  const fantome = () => p.locator('.bb-jk-fantome').count();
  // (pendant la démonstration, rien n'est armé : la phrase dit tout le geste, jamais « touchez-la encore »)
  const geste1 = 'Nouveau : touchez Cuillère, puis deux fois une case';
  await poseSac(p, { demo: 0, stock: { cuillere: 1, croix: 1 } });
  await scenario(p, avantGo(1));
  await p.click('.bb-intro [data-a="go"]');
  const demo1 = await p.evaluate(() => new Promise(res => {
    const t0 = performance.now(); let vu = 0, quoi = '';
    (function r() {
      const f = document.querySelector('.bb-jk-fantome'), t = performance.now() - t0;
      if (f && !vu) { vu = t; quoi = (f.querySelector('.bb-jk-cuil') ? 'cuillere' : 'croix') + ' ' + document.querySelectorAll('.bb-jk-montre').length + ' ' + getComputedStyle(f).pointerEvents + ' ' + document.querySelector('.bb-lvl-tag').textContent; }
      if (vu && !f) return res({ vu, dure: t - vu, quoi });
      if (t > 8000) return res({ vu, dure: 1e9, quoi });
      requestAnimationFrame(r);
    })();
  }));
  st = await etatJeu(p); sac = await lisSac(p);
  check('N11 première partie : la Cuillère se montre, puis s’efface en moins de 2,5 s ; rien de joué, rien de débité',
    demo1.vu > 0 && demo1.dure < 2500 && demo1.quoi === 'cuillere 1 none ' + geste1 && !((st.jk || {}).cuillere) && st.n === a0.n && sac.demo === 1 && sac.stock.cuillere === 1, [demo1, st.n, a0.n, sac]);
  c = await consigne(p);
  await p.waitForTimeout(1300);
  check('N11 l’Éclair n’est pas montré dans la même partie, et le niveau revient au-dessus du plateau', await fantome() === 0 && (await lisSac(p)).demo === 1 && /Niveau 1/.test(c.tx), c);
  await poseSac(p, { demo: 0, stock: { cuillere: 1, croix: 1 } });
  await scenario(p, avantGo(1));
  await p.click('.bb-intro [data-a="go"]');
  await p.waitForSelector('.bb-jk-fantome');
  await toucheCase(p, 11);
  sac = await lisSac(p);
  const choisi = await p.evaluate(() => [...document.querySelectorAll('.bb-cell.sel')].map(e => +e.dataset.i));
  c = await consigne(p);
  check('N11 un toucher pendant la démonstration l’arrête ET choisit ce bonbon ; la phrase qui dit le geste reste', await fantome() === 0 && JSON.stringify(choisi) === '[11]' && (sac.demo & 1) === 1 && c.tx === geste1 && c.ligne, [choisi, sac.demo, c]);
  await p.click('[data-jk="cuillere"]');
  check('N11 suivre la phrase arme vraiment la Cuillère', await presse(p, 'cuillere') === 'true' && (await consigne(p)).tx === 'Touchez la case à croquer');
  await p.reload();
  await p.click('#btn-reprise');
  await p.waitForSelector('.bb-board');
  await p.waitForTimeout(1300);
  check('N11 après rechargement, plus de démonstration', await fantome() === 0);
  await scenario(p, avantGo(1));
  await p.click('.bb-intro [data-a="go"]');
  const demo2 = await p.waitForSelector('.bb-jk-fantome', { timeout: 6000 }).then(() => p.locator('.bb-jk-fantome .bb-jk-lueur').count(), () => 0);
  await p.waitForSelector('.bb-jk-fantome', { state: 'detached' });
  await scenario(p, avantGo(1));
  await p.click('.bb-intro [data-a="go"]');
  await p.waitForTimeout(1300);
  check('N11 l’Éclair est montré à la partie suivante (15 cases allumées), puis plus rien', demo2 === 15 && await fantome() === 0 && (await lisSac(p)).demo === 3, demo2);

  // ---- N9 (partie écran de jeu) : animations réduites ----
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await poseSac(p, { demo: 0, stock: { cuillere: 1, croix: 1 } });
  await scenario(p, avantGo(1) + ' st.goal.n = 900000;');
  await p.click('.bb-intro [data-a="go"]');
  await p.waitForTimeout(1200);
  const neuf = await p.evaluate(() => [...document.querySelectorAll('.bb-jk-nouveau')].map(b => b.dataset.jk).join());
  c = await consigne(p);
  check('N9 animations réduites : pastille « nouveau » sur la Cuillère et une phrase, aucun fantôme', neuf === 'cuillere' && await fantome() === 0 && c.ligne && c.tx === 'Nouveau : touchez Cuillère, puis deux fois une case', [neuf, c]);
  const phrase = [];
  for (const [w, h] of [[375, 548], [320, 568]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(300); // (la page prend la taille de lettre du petit écran un instant après avoir changé de taille)
    phrase.push((await p.evaluate(tx => { const t = document.querySelector('.bb-lvl-tag span'), d = t.parentNode, avant = t.textContent; t.textContent = tx; d.classList.add('bb-jk-consigne'); const e = t.scrollWidth - t.clientWidth; t.textContent = avant; return e; }, geste1)));
  }
  await p.setViewportSize({ width: 360, height: 640 });
  check('petits écrans : la phrase du geste est entière à 375×548 et à 320×568', phrase.every(e => e <= 0), phrase);
  await p.click('[data-jk="cuillere"]');
  check('N9 la pastille part au premier armement', await p.locator('.bb-jk-nouveau').count() === 0 && (await lisSac(p)).demo === 1);
  for (const k of ['cuillere', 'croix']) {
    if (await presse(p, k) !== 'true') await p.click('[data-jk="' + k + '"]');
    await toucheCase(p, 27);
    await p.waitForTimeout(500);
    await toucheCase(p, 27);
    await p.waitForTimeout(40);
    await finAnimation(p);
  }
  st = await etatJeu(p); sac = await lisSac(p);
  check('N9 animations réduites : la Cuillère et l’Éclair se jouent', st.jk.cuillere === 1 && st.jk.croix === 1 && sac.stock.cuillere === 0 && sac.stock.croix === 0, [st.jk, sac.stock]);
  await p.emulateMedia({ reducedMotion: null });
  check('jokers : aucune erreur JavaScript', p.erreurs.length === 0, p.erreurs);

  // ---- le film de l'Éclair, le plus chargé du jeu, au processeur ×4 ----
  await poseSac(p, { stock: { cuillere: 1, croix: 1 } });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable', TEMPS_PAGE);
  const mesures = [];
  for (let essai = 0; essai < 2; essai++) {
    await scenario(p, enJeu(1));
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const m0 = (await cdp.send('Performance.getMetrics')).metrics;
    const n = await p.evaluate(() => new Promise(res => {
      const V = document.getElementById('mini-area')._bb; let n = 0;
      function b() { n++; if (V.busy) requestAnimationFrame(b); else res(n); }
      requestAnimationFrame(() => { V.ctx.act({ t: 'joker', k: 'croix', i: 27 }); requestAnimationFrame(b); });
    }));
    const m1 = (await cdp.send('Performance.getMetrics')).metrics;
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const met = k => ((m1.find(x => x.name === k) || {}).value || 0) - ((m0.find(x => x.name === k) || {}).value || 0);
    mesures.push({ n, parImage: (met('ScriptDuration') + met('RecalcStyleDuration') + met('LayoutDuration')) * 1000 / n });
  }
  mesures.sort((a, b) => a.parImage - b.parImage);
  console.log('       film de l’Éclair au processeur ×4 : ' + mesures[0].n + ' images, script + styles + mise en page : ' + mesures[0].parImage.toFixed(1) + ' ms par image');
  check('processeur ×4 : le film de l’Éclair tient dans 16 ms par image', mesures[0].parImage < 16, mesures[0].parImage.toFixed(1));
  await ctx.close();

  // ---- avant l'ouverture de la Confiserie : la rangée n'a que la carte ----
  const av = await nouvellePage(browser, 360, 640);
  await poseCarte(av.p, 2);
  await scenario(av.p, enJeu(2));
  check('avant l’ouverture de la Confiserie : la rangée ne porte que le bouton Carte', await av.p.locator('.bb-jk-rangee .bb-carte-btn').count() === 1 && await av.p.locator('.bb-jk-btn').count() === 0);
  await av.ctx.close();

  // ---- l'interrupteur : jokers éteints, l'écran d'avant revient à l'identique ----
  const co = await browser.newContext({ viewport: { width: 360, height: 640 }, serviceWorkers: 'block' });
  const pe = await co.newPage();
  let coupe = false;
  await pe.route('**/js/games/bonbons.js*', async r => {
    const rep = await r.fetch(), src = await rep.text(), off = src.replace(/var JOKERS_ACTIFS = true;/, 'var JOKERS_ACTIFS = false;');
    coupe = off !== src;
    await r.fulfill({ response: rep, body: off });
  });
  pe.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
  await pe.goto(URL);
  await pe.waitForSelector('.game-tile[data-g="bonbons"]');
  await poseCarte(pe, 41);
  await poseSac(pe, { pts: 500, kit: 1 });
  await ouvreCarte(pe);
  check('interrupteur éteint : la carte d’avant, sans Confiserie ni pépites', await pe.locator('.bb-jk-conf-btn, .bb-jk-pastille-sac, .bb-jk-pepite').count() === 0 && (await lisSac(pe)).kit === 1);
  await pe.evaluate(() => localStorage.removeItem('gg-bonbons-sac'));
  await scenario(pe, avantGo(41));
  const sansPochette = await pe.locator('.bb-intro').count() === 1 && await pe.locator('.bb-jk-poch').count() === 0;
  await pe.click('.bb-intro [data-a="go"]');
  await pe.waitForTimeout(1200);
  check('interrupteur éteint : pas de Pochette-surprise sur la fenêtre de début', sansPochette);
  check('interrupteur éteint : la Carte revient au-dessus du plateau, ni rangée, ni démonstration, ni sac', coupe && await pe.locator('.bb-lvl-tag .bb-carte-btn').count() === 1 &&
    await pe.locator('.bb-jk-rangee, .bb-jk-btn, .bb-jk-ecran, .bb-jk-fantome').count() === 0 && await pe.evaluate(() => localStorage.getItem('gg-bonbons-sac')) === null, coupe);
  await co.close();
}

/* ================================================================
 * La Confiserie, la boutique de la carte (consigne « jokers », test N5)
 * ================================================================ */
/* l'accueil rechargé, puis la carte : c'est là que le sac se lit */
async function ouvreCarte(p) {
  await p.reload();
  // (un niveau en plan se reprendrait par la tuile)
  await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('gg-partie') || 'null'); if (v && v.state && v.state.phase === 'play' && !v.state.intro) localStorage.removeItem('gg-partie'); });
  await p.click('.game-tile[data-g="bonbons"]');
  await p.waitForSelector('.bb-map');
}
const prixDe = (p, k) => p.locator('.bb-jk-a-' + k + ' .bb-jk-prix');
async function ouvreConfiserie(p) {
  await p.click('.bb-jk-conf-btn');
  await p.waitForSelector('.bb-jk-conf');
  await p.waitForTimeout(420); // (la fenêtre ignore les appuis de ses 350 premières ms)
}
const etalage = p => p.evaluate(() => {
  const tx = s => { const e = document.querySelector(s); return e ? e.textContent : null; };
  const art = k => { const a = document.querySelector('.bb-jk-a-' + k), b = a.querySelector('.bb-jk-prix');
    return [a.querySelectorAll('.bb-jk-point.bb-jk-la').length, a.querySelector('.bb-jk-stock').getAttribute('aria-label'), b.disabled, a.querySelector('.bb-jk-manque').textContent].join(' | '); };
  return { solde: tx('.bb-jk-lu'), bouton: document.querySelector('.bb-jk-conf-btn').getAttribute('aria-label'), carte: tx('.bb-jk-conf-btn .bb-jk-n'),
    cuillere: art('cuillere'), croix: art('croix'), pochette: art('pochette'), annule: document.querySelectorAll('.bb-jk-conf [data-a="annule"]').length, accueil: tx('.bb-jk-accueil') };
});

async function testConfiserie(browser) {
  console.log('--- Bonbons : la Confiserie ---');
  const { ctx, p } = await nouvellePage(browser, 360, 640);
  const prix = await p.evaluate(() => ({ cuillere: GG.byId.bonbons._JOKERS.cuillere.prix, croix: GG.byId.bonbons._JOKERS.croix.prix, pochette: GG.byId.bonbons._JOKERS.pochette.prix }));
  // ---- le bouton de la carte ----
  await poseCarte(p, 2);
  await ouvreCarte(p);
  check('N5 niveau 2 : pas encore de Confiserie, la carte est celle d’avant', await p.locator('.bb-jk-conf-btn, .bb-jk-pastille-sac').count() === 0 && await p.locator('.bb-map-bas button').count() === 1);
  await p.evaluate(() => localStorage.removeItem('gg-bonbons-sac'));
  await poseCarte(p, 3);
  await ouvreCarte(p);
  await ecouteSons(p);
  let g = await p.evaluate(() => {
    const j = document.querySelector('.bb-map-bas .btn'), c = document.querySelector('.bb-jk-conf-btn'), rj = j.getBoundingClientRect(), rc = c.getBoundingClientRect();
    return { jouer: j.textContent + '|' + j.dataset.lvl, premier: j === document.querySelector('.bb-map-bas button'), btn: c.classList.contains('btn'), lvl: c.hasAttribute('data-lvl'), cadeau: (c.querySelector('.bb-jk-cadeau') || {}).textContent,
      palpite: c.classList.contains('palpite'), label: c.getAttribute('aria-label'), aGauche: rc.right <= rj.left, large: c.offsetWidth, haut: c.offsetHeight, pastille: document.querySelector('.bb-jk-cadeau').getBoundingClientRect().height };      // sa vraie taille : il palpite
  });
  check('N5 niveau 3, sac absent : la Confiserie s’ouvre sur la carte, à gauche de « Jouer », avec la pastille « cadeau »',
    g.jouer === '🍬 Jouer le niveau 3|3' && g.premier && !g.btn && !g.lvl && g.aGauche && g.cadeau === 'cadeau' && g.palpite && g.label === 'Confiserie : 0 pépite, un cadeau vous attend' && Math.abs(g.large - 78) < 7 && g.haut >= 56, g);
  check('N5 aucune fenêtre d’elle-même sur la carte', await p.locator('.bb-voile').count() === 0);

  // ---- le premier passage : le bandeau, une seule fois ----
  await p.click('.bb-jk-conf-btn');
  await p.waitForSelector('.bb-jk-conf');
  check('N5 ouverture : la clochette, un seul son', await sons(p) === 'bell');
  let e = await etalage(p), sac = await lisSac(p);
  check('N5 premier passage : bandeau de bienvenue, un joker de chaque au stock, plus de pastille, pas d’« Annuler »',
    e.accueil === 'Bienvenue à la Confiserie ! Pour commencer, une Petite Cuillère et un Éclair vous ont été offerts.' && e.solde === '0 pépite dans votre tirelire' && sac.kit === 2 && e.annule === 0 &&
    e.cuillere === '1 | 1 sur 3 en stock | true | Il manque ' + prix.cuillere + ' pépites' && e.croix === '1 | 1 sur 3 en stock | true | Il manque ' + prix.croix + ' pépites' &&
    e.bouton === 'Confiserie : 0 pépite' && await p.locator('.bb-jk-cadeau, .bb-jk-conf-btn.palpite').count() === 0, [e, sac]);
  await posee(p, '.bb-voile');
  const w = await p.evaluate(() => { const c = document.querySelector('.bb-jk-conf'), f = c.querySelector('[data-a="ferme"]'), r = c.getBoundingClientRect(), t = document.querySelector('.bb-jk-etal');
    return { role: c.getAttribute('role') + ' ' + c.getAttribute('aria-label'), titre: c.querySelector('.bb-carte-lvl').textContent, haut: r.top, bas: r.bottom, ferme: f.getBoundingClientRect().bottom <= r.bottom, large: t.scrollWidth - t.clientWidth,
      prixDecrit: c.querySelector('.bb-jk-a-cuillere .bb-jk-prix').getAttribute('aria-describedby') === c.querySelector('.bb-jk-a-cuillere .bb-jk-manque').id }; });
  check('N5 fenêtre : « La Confiserie », entière à l’écran, « Fermer » visible sans défiler, rien ne déborde',
    w.role === 'dialog La Confiserie' && w.titre === 'La Confiserie' && w.haut >= 0 && w.bas <= 640 && w.ferme && w.large <= 0 && w.prixDecrit && await debord(p) <= 0, w);
  await p.waitForTimeout(420);
  await p.dblclick('.bb-jk-conf [data-a="ferme"]');
  await p.waitForTimeout(500);
  check('N5 « Fermer », même tapé deux fois : retour à la carte, aucun niveau lancé', await p.locator('.bb-voile, .bb-jk-garde').count() === 0 && await p.locator('.bb-map').count() === 1);
  await ouvreConfiserie(p);
  check('N5 deuxième passage : plus de bandeau, et le kit ne se rembourse pas', await p.locator('.bb-jk-accueil').count() === 0 && await p.locator('[data-a="annule"]').count() === 0);

  // ---- l'achat, en place ----
  await poseSac(p, { pts: prix.croix + prix.cuillere - 5, stock: { cuillere: 1, croix: 2 } });
  await ouvreCarte(p);
  await ecouteSons(p);
  await p.evaluate(() => { document.querySelector('.bb-map').dataset.temoin = '1'; window.scrollTo(0, 0); });
  await ouvreConfiserie(p);
  await sons(p);
  await prixDe(p, 'croix').click();
  e = await etalage(p); sac = await lisSac(p);
  check('N5 achat d’un Éclair : le prix en moins, un au stock en plus, tout mis à jour en place, un seul son',
    sac.pts === prix.cuillere - 5 && sac.stock.croix === 3 && e.croix === '3 | 3 sur 3 en stock | true | Stock plein' && e.cuillere === '1 | 1 sur 3 en stock | true | Il manque 5 pépites' && e.annule === 1 &&
    e.carte === String(sac.pts) && e.bouton === 'Confiserie : ' + sac.pts + ' pépites' && await p.evaluate(() => document.querySelector('.bb-map').dataset.temoin === '1' && window.scrollY === 0) && await sons(p) === 'correct', [e, sac]);
  await p.waitForTimeout(600);
  check('N5 le solde affiché finit au bon nombre', await p.textContent('.bb-jk-solde b') === String(sac.pts), await p.textContent('.bb-jk-solde b'));
  await p.click('[data-a="annule"]');
  e = await etalage(p); sac = await lisSac(p);
  check('N5 « Annuler le dernier achat » : remboursement exact, le bouton s’en va', sac.pts === prix.croix + prix.cuillere - 5 && sac.stock.croix === 2 && e.annule === 0 && await sons(p) === 'back', [e, sac]);

  // ---- trois achats, trois annulations ----
  await poseSac(p, { pts: 200 });
  await ouvreCarte(p);
  await ouvreConfiserie(p);
  const avant = await p.evaluate(() => localStorage.getItem('gg-bonbons-sac'));
  for (let i = 0; i < 3; i++) { await prixDe(p, 'cuillere').click(); await p.waitForTimeout(400); }
  sac = await lisSac(p); e = await etalage(p);
  check('N5 trois appuis sur le prix de la Cuillère : trois achats, puis « Stock plein »', sac.pts === 200 - 3 * prix.cuillere && sac.stock.cuillere === 3 && e.cuillere === '3 | 3 sur 3 en stock | true | Stock plein', [sac, e]);
  const restes = [];
  for (let i = 0; i < 3; i++) { await p.click('[data-a="annule"]'); restes.push(await p.locator('[data-a="annule"]').count()); }
  check('N5 trois annulations : le sac redevient celui de l’ouverture, le bouton part après la troisième', await p.evaluate(() => localStorage.getItem('gg-bonbons-sac')) === avant && restes.join() === '1,1,0', [avant, await lisSac(p), restes]);
  await p.waitForTimeout(400);
  const b = await prixDe(p, 'cuillere').boundingBox();
  await p.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
  check('N5 double appui sur le prix : un seul achat', (await lisSac(p)).stock.cuillere === 1);
  // le joker acheté a été joué dans un autre onglet : rien à rembourser, et l'étal dit vrai
  await poseSac(p, { pts: 7 });
  await p.click('[data-a="annule"]');
  sac = await lisSac(p); e = await etalage(p);
  check('N5 « Annuler » sans joker à rendre (autre onglet) : aucune pépite créée, l’étal est relu', sac.pts === 7 && sac.stock.cuillere === 0 && e.solde === '7 pépites dans votre tirelire' && e.annule === 0, [sac, e]);
  await p.waitForTimeout(400);
  await p.click('.bb-jk-conf [data-a="ferme"]');
  await ouvreConfiserie(p);
  check('N5 fermer oublie les achats : plus rien à annuler', await p.locator('[data-a="annule"]').count() === 0);

  // ---- la Pochette-surprise, troisième article ----
  await poseSac(p, { pts: prix.pochette + 3, stock: { cuillere: 1, croix: 1, pochette: 1 } });
  await ouvreCarte(p);
  await ouvreConfiserie(p);
  await prixDe(p, 'pochette').click();
  e = await etalage(p); sac = await lisSac(p);
  check('N5 achat d’une Pochette-surprise : son prix en moins, une au stock en plus', sac.pts === 3 && sac.stock.pochette === 2 && e.pochette === '2 | 2 sur 3 en stock | true | Il manque ' + (prix.pochette - 3) + ' pépites' && e.annule === 1, [e, sac]);
  await p.click('[data-a="annule"]');
  sac = await lisSac(p);
  check('N5 Pochette-surprise : « Annuler » la reprend', sac.pts === prix.pochette + 3 && sac.stock.pochette === 1, sac);
  // mémoire pleine : rien n'est acheté, et le texte court tient à côté du prix
  await p.evaluate(() => { const o = window.__poser = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'gg-bonbons-sac') throw new Error('plein'); return o.call(this, k, v); }; });
  await p.waitForTimeout(400);
  await prixDe(p, 'pochette').click();
  e = await etalage(p);
  await p.evaluate(() => { Storage.prototype.setItem = window.__poser; });
  check('N5 mémoire du téléphone pleine : aucun achat, l’article le dit', e.pochette === '1 | 1 sur 3 en stock | false | Mémoire du téléphone pleine' && (await lisSac(p)).pts === prix.pochette + 3 && e.annule === 0, e);
  // les trois articles se lisent en entier sans défiler, sur tous les téléphones, à sec comme fortuné,
  // et dès le premier passage, sous le bandeau du cadeau ; le nom ne touche ni les points de stock ni
  // le prix, « Fermer » reste à l'écran ; un doigt d'enfant (44 px) et des yeux de grand-parent (14 px)
  const mal = [];
  for (const [pts, kit] of [[0, 2], [500, 2], [47, 1]]) {
    await poseSac(p, { pts, kit, stock: { cuillere: 1, croix: 2, pochette: 3 } });
    await ouvreCarte(p);
    await ouvreConfiserie(p);
    await posee(p, '.bb-voile');
    for (const [w, h] of [[320, 548], [320, 568], [360, 560], [360, 640], [375, 548], [375, 667], [375, 812], [390, 664], [390, 797], [390, 844], [430, 932]]) {
      await p.setViewportSize({ width: w, height: h });
      const m = await p.evaluate(() => {
        const taille = x => parseFloat(getComputedStyle(x).fontSize), lignes = x => { const g = document.createRange(); g.selectNodeContents(x); return new Set([...g.getClientRects()].map(r => Math.round(r.top))).size; };
        const t = document.querySelector('.bb-jk-etal'), r = t.getBoundingClientRect(), c = document.querySelector('.bb-jk-conf').getBoundingClientRect(), f = document.querySelector('[data-a="ferme"]').getBoundingClientRect();
        const boite = x => { const g = document.createRange(); g.selectNodeContents(x); return g.getBoundingClientRect(); };
        const croise = (a, b) => a.width && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const v = [];
        t.scrollTop = 0;
        document.querySelectorAll('.bb-jk-article').forEach((a, i) => {
          const q = a.getBoundingClientRect(), tx = ['h3', 'p', '.bb-jk-manque'].map(k => boite(a.querySelector(k))), st = a.querySelector('.bb-jk-stock').getBoundingClientRect(), pr = a.querySelector('.bb-jk-prix').getBoundingClientRect();
          if (q.top < r.top || q.bottom > r.bottom + 1) v.push(i + ' coupé');
          if (tx.some(x => croise(x, st) || croise(x, pr)) || croise(st, pr)) v.push(i + ' se chevauche');
          if (tx.concat(st, pr).some(x => x.width && (x.left < q.left || x.right > q.right || x.bottom > q.bottom))) v.push(i + ' déborde');
          if (pr.height < 44 || pr.width < 64) v.push(i + ' prix trop petit');
          if (taille(a.querySelector('p')) < 14 || taille(a.querySelector('.bb-jk-manque')) < 13.5 || lignes(a.querySelector('p')) > 2 || lignes(a.querySelector('.bb-jk-manque')) > 1) v.push(i + ' texte trop petit ou trop long');
        });
        if (c.top < 0 || c.bottom > innerHeight || f.bottom > c.bottom || t.scrollWidth > t.clientWidth) v.push('fenêtre');
        return v;
      });
      if (m.length || await debord(p) > 0) mal.push([kit === 1 ? 'premier passage' : pts, w + 'x' + h, m]);
    }
    await p.setViewportSize({ width: 360, height: 640 });
  }
  check('N5 les trois articles entiers et lisibles sans défiler, prix de 44 px, de 320×548 à 430×932, sans pépites comme avec, dès le premier passage', mal.length === 0, mal);

  // ---- les grands nombres ----
  await poseSac(p, { pts: 9999 });
  await poseCarte(p, 9999);
  await ouvreCarte(p);
  g = await p.evaluate(() => ({ jouer: document.querySelector('.bb-map-bas .btn').offsetHeight, tx: document.querySelector('.bb-map-bas .btn').textContent }));
  await ouvreConfiserie(p);
  check('N5 360×640, niveau 9 999 : « Jouer » tient sur une ligne, rien ne déborde', g.jouer <= 58 && g.tx === '🍬 Jouer le niveau 9999' && await debord(p) <= 0, g);
  // écran étroit : les trois points de stock restent visibles entre le nom et le prix, le solde sur une ligne
  await poseSac(p, { pts: 9999, stock: { cuillere: 3, croix: 3 } });
  await ouvreCarte(p);
  await p.setViewportSize({ width: 320, height: 568 });
  await ouvreConfiserie(p);
  await posee(p, '.bb-voile');
  g = await p.evaluate(() => {
    const e = document.querySelector('.bb-jk-etal');
    const nom = a => { const g = document.createRange(); g.selectNodeContents(a.querySelector('h3')); return g.getBoundingClientRect().right; };
    return { ecart: [...document.querySelectorAll('.bb-jk-article')].map(a => { const q = a.querySelectorAll('.bb-jk-point'), d = q[2].getBoundingClientRect();
      return [q[0].getBoundingClientRect().left - nom(a), a.querySelector('.bb-jk-prix').getBoundingClientRect().top - d.bottom, a.getBoundingClientRect().right - d.right].map(Math.round); }), solde: document.querySelector('.bb-jk-solde > span').offsetHeight, large: e.scrollWidth - e.clientWidth };
  });
  check('N5 320 px de large : trois points de stock entre le nom et le prix, solde sur une ligne, rien ne déborde', g.ecart.every(x => x[0] >= 6 && x[1] >= 2 && x[2] >= 6) && g.solde <= 38 && g.large <= 0 && await debord(p) <= 0, g);
  await p.setViewportSize({ width: 360, height: 640 });
  await poseCarte(p, 12345);
  await ouvreCarte(p);
  g = await p.evaluate(() => ({ jouer: document.querySelector('.bb-map-bas .btn').offsetHeight, tx: document.querySelector('.bb-map-bas .btn').textContent }));
  check('N5 au-delà de 9 999 : « Niveau N », toujours sur une ligne', g.jouer <= 58 && g.tx === '🍬 Niveau 12345' && await debord(p) <= 0, g);
  check('Confiserie : aucune erreur JavaScript', p.erreurs.length === 0, p.erreurs);
  await ctx.close();
}

/* ================================================================
 * La Pochette-surprise, choisie sur la fenêtre de début (consigne « jokers », section 12)
 * ================================================================ */
const avantJouer = lvl => `bb.apply(st, 0, { t: 'start', lvl: ${lvl} });`;
const bascule = p => p.evaluate(() => {
  const b = document.querySelector('.bb-jk-poch');
  return b && { on: b.getAttribute('aria-pressed') === 'true', mot: b.querySelector('.bb-jk-poch-mot').textContent, pastille: b.querySelector('.bb-jk-pastille').textContent, label: b.getAttribute('aria-label'), off: b.disabled };
});
/* les bonbons spéciaux de l'état : [case, spécial] */
const speciaux = st => st.players[0].board.map((c, i) => [i, c ? c.s | 0 : 0]).filter(x => x[1]);

async function testPochette(browser) {
  console.log('--- Bonbons : la Pochette-surprise ---');
  const { ctx, p } = await nouvellePage(browser, 390, 844);
  const PRIX = await p.evaluate(() => GG.byId.bonbons._JOKERS.pochette.prix), AU_REPOS = 'Deux bonbons spéciaux au départ', AU_DEPART = 'Elle s’ouvrira au départ\u00a0!';
  const jouer = () => p.click('.bb-intro [data-a="go"]');
  const ecarts = () => p.evaluate(() => document.getElementById('mini-area')._bb.ecarts || 0);
  const unTemps = () => p.waitForTimeout(700); // (plus près, un nouvel appui passe pour le même)
  await poseCarte(p, 70);

  // ---- la fenêtre de début ----
  await poseSac(p, { pts: 42, stock: { cuillere: 0, croix: 0, pochette: 2 } });
  const mal = [];
  for (const lvl of [1, 20, 41, 60]) {
    await scenario(p, avantJouer(lvl));
    await posee(p, '.bb-voile');
    for (const [w, h] of [[320, 568], [360, 640], [375, 548], [375, 667], [390, 664], [390, 844], [430, 932], [844, 390], [667, 331]]) {
      await p.setViewportSize({ width: w, height: h });
      const m = await p.evaluate(() => {
        const c = document.querySelector('.bb-intro'), r = c.getBoundingClientRect(), b = c.querySelector('.bb-jk-poch').getBoundingClientRect(), j = c.querySelector('[data-a="go"]').getBoundingClientRect(), v = [];
        if (r.top < 0 || r.bottom > innerHeight || c.scrollHeight > c.clientHeight || c.scrollWidth > c.clientWidth) v.push('fenêtre coupée');
        if (b.bottom > j.top || b.height < 60 || j.height < 44 || Math.abs(b.width - j.width) > 1) v.push('boutons');
        const t = c.querySelector('.bb-jk-poch-tx').getBoundingClientRect(), k = c.querySelector('.bb-jk-coche').getBoundingClientRect();
        if (t.right > k.left || k.right > b.right || t.bottom > b.bottom) v.push('mots');
        if (parseFloat(getComputedStyle(c.querySelector('.bb-carte-seuils')).fontSize) < 12) v.push('seuils trop petits');
        return v;
      });
      if (m.length || await debord(p) > 0) mal.push([lvl, w + 'x' + h, m]);
    }
    await p.setViewportSize({ width: 390, height: 844 });
  }
  check('fenêtre de début : entière sans défiler de 320×568 à 430×932, et téléphone couché, la pochette d’un bloc juste au-dessus de « Jouer ! »', mal.length === 0, mal);
  let b = await bascule(p);
  check('pochette au repos : un seul bouton, non choisi, son stock et son nom accessible',
    !b.on && b.mot === AU_REPOS && b.pastille === '×2' && b.label === 'Pochette-surprise : 2 en stock. ' + AU_REPOS && await p.locator('.bb-intro button').count() === 3, b);

  // ---- la bascule ----
  await ecouteSons(p);
  const etat0 = JSON.stringify(await etatJeu(p)), sac0 = await p.evaluate(() => localStorage.getItem('gg-bonbons-sac'));
  await p.dblclick('.bb-jk-poch');
  b = await bascule(p);
  let so = await sons(p);
  check('un toucher (même tapé deux fois) la choisit : enfoncée, elle le dit, un seul son ; rien n’est joué ni débité', b.on && b.mot === AU_DEPART && so === 'toggle' &&
    JSON.stringify(await etatJeu(p)) === etat0 && await p.evaluate(() => localStorage.getItem('gg-bonbons-sac')) === sac0, [b, so]);
  await unTemps();
  await p.click('.bb-jk-poch');
  b = await bascule(p);
  so = await sons(p);
  check('un second toucher l’annule', !b.on && b.mot === AU_REPOS && so === 'back' && await p.evaluate(() => localStorage.getItem('gg-bonbons-sac')) === sac0, [b, so]);
  await jouer();
  await p.waitForTimeout(300);
  let st = await etatJeu(p);
  check('« Jouer ! » sans pochette : la partie d’avant, rien de débité', !st.intro && !(st.jk || {}).pochette && speciaux(st).length === 0 && await p.locator('.bb-voile, .bb-jk-deballe').count() === 0 &&
    await p.evaluate(() => localStorage.getItem('gg-bonbons-sac')) === sac0, st.jk);

  // ---- l'ouverture, avec le stock ----
  await scenario(p, avantJouer(41));
  const avant = await etatJeu(p);
  await p.click('.bb-jk-poch');
  await ecouteSons(p);
  await p.dblclick('.bb-intro [data-a="go"]');
  await p.waitForTimeout(60);
  const film = await p.evaluate(() => ({ busy: document.getElementById('mini-area')._bb.busy, sachet: document.querySelectorAll('.bb-jk-deballe .bb-jk-sachet').length, voile: document.querySelectorAll('.bb-voile').length, jokers: [...document.querySelectorAll('.bb-jk-btn')].every(b => b.disabled) }));
  let sac = await lisSac(p);
  check('« Jouer ! » (même tapé deux fois) : la fenêtre s’efface, le sachet entre en scène, une seule pochette débitée',
    film.busy && film.sachet === 1 && film.voile === 0 && film.jokers && sac.stock.pochette === 1 && sac.pts === 42 && !!sac.poch, [film, sac]);
  await finAnimation(p);
  st = await etatJeu(p); so = await sons(p);
  let sp = speciaux(st), vu = await plateauAffiche(p), c = await consigne(p);
  check('la pochette pose un rayé et un enveloppé, sans changer les couleurs ni entamer les coups ; l’écran montre la même grille',
    sp.length === 2 && sp.filter(x => x[1] === 3).length === 1 && sp.filter(x => x[1] === 1 || x[1] === 2).length === 1 && st.jk.pochette === 1 && st.players[0].score === 0 && st.players[0].moves === avant.players[0].moves &&
    st.players[0].board.every((x, i) => !x === !avant.players[0].board[i] && (!x || x.t === avant.players[0].board[i].t)) && st.players[0].board.every((x, i) => !x || (vu[i] && vu[i].t === x.t && vu[i].s === (x.s | 0))) && await ecarts() === 0, [sp, await ecarts()]);
  check('mise en scène : une phrase sur une ligne, un son par temps fort', c.tx === 'Deux bonbons spéciaux vous attendent\u00a0!' && c.ligne && so === 'pop whoosh reveal pop pop', [c, so]);
  await p.waitForTimeout(400);
  check('le film ne laisse rien derrière lui', await p.locator('.bb-jk-deballe, .bb-jk-vol, .bb-jk-atterri, .bb-jk-surprise').count() === 0);
  const mv = await p.evaluate(() => { const st = document.getElementById('mini-area')._bbCtx.state; return GG.byId.bonbons._meilleurCoup(st, st.players[0]); });
  await geste(p, mv[0], mv[1], true);
  await p.waitForTimeout(40);
  await finAnimation(p);
  st = await etatJeu(p);
  check('puis la partie se joue comme d’habitude', st.players[0].moves === avant.players[0].moves - 1 && await ecarts() === 0, st.players[0].moves);

  // ---- « Jouer ! » tapé deux fois : le second appui ne traverse pas la fenêtre qui se ferme ----
  const jouerDeuxFois = async (w, h, sac) => {
    await p.setViewportSize({ width: w, height: h });
    await poseSac(p, sac);
    await scenario(p, avantJouer(41));
    if (sac.stock.pochette) await p.click('.bb-jk-poch');
    const r = await p.locator('.bb-intro [data-a="go"]').boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    await p.mouse.click(x, y);
    await p.waitForTimeout(200);
    const dessous = await p.evaluate(([x, y]) => (document.elementFromPoint(x, y) || {}).className || '', [x, y]);
    await p.mouse.click(x, y);
    await p.waitForTimeout(150);
    return p.evaluate(d => { const V = document.getElementById('mini-area')._bb; return { dessous: d, film: V.busy, vitesse: V.speed, arme: V.jk || '', choisi: V.sel, feuille: document.querySelectorAll('.bb-jk-feuille').length }; }, dessous);
  };
  const traverse = [];
  for (const [w, h] of [[360, 640], [390, 844]]) for (const stock of [{ cuillere: 1, croix: 1, pochette: 1 }, { cuillere: 1, croix: 1, pochette: 0 }, { cuillere: 0, croix: 0, pochette: 0 }]) {
    const m = await jouerDeuxFois(w, h, { pts: 0, stock });
    if (m.film !== !!stock.pochette || m.vitesse !== 1 || m.arme || m.choisi !== -1 || m.feuille) traverse.push([w + 'x' + h, stock, m]);
  }
  check('« Jouer ! » tapé deux fois ne presse pas le film, ne choisit pas de bonbon, n’arme pas de joker et n’ouvre pas la feuille d’achat', traverse.length === 0, traverse);
  await p.waitForTimeout(600);
  check('… et le voile qui reçoit ce second appui s’en va', await p.locator('.bb-jk-garde').count() === 0);
  await p.setViewportSize({ width: 390, height: 844 });

  // ---- « Rejouer » : une nouvelle tentative, un nouveau choix ----
  await poseSac(p, { stock: { cuillere: 0, croix: 0, pochette: 2 } });
  await scenario(p, `bb._setRandom(bb._mulberry(4)); bb.apply(st, 0, { t: 'start', lvl: 5 }); bb.apply(st, 0, { t: 'go', pochette: true }); st.goal = { k: 'score', n: 9e6 }; st.players[0].moves = 1; bb._setRandom(null);`);
  await finitNiveau(p);
  await armeFenetre(p);
  // (la pochette arrive juste sous le doigt : un enfant qui tape quatre fois de suite au même endroit ne
  // la choisit pas ; tout se passe dans la page, une machine chargée ne retarde pas les appuis)
  const martele = await p.evaluate(async () => {
    const r = document.querySelector('.bb-res [data-a="retry"]').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, vu = [];
    for (let k = 0; k < 4; k++) {
      const e = document.elementFromPoint(x, y);
      e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      e.click();
      await new Promise(f => setTimeout(f, 450));
      const b = document.querySelector('.bb-jk-poch'), q = b && b.getBoundingClientRect();
      vu.push(!!b && q.top < y && q.bottom > y && b.getAttribute('aria-pressed') === 'false');
    }
    document.querySelector('.bb-jk-poch').click(); // (au clavier, sans passer par le doigt)
    return vu;
  });
  b = await bascule(p); sac = await lisSac(p);
  check('« Réessayer » tapé quatre fois de suite : la pochette se repropose sous le doigt, non choisie, rien de débité', martele.every(v => v) && !b.on && b.pastille === '×2' && sac.stock.pochette === 2, [martele, b, sac]);
  await p.click('.bb-jk-poch');
  await jouer();
  await finAnimation(p);
  st = await etatJeu(p);
  check('« Rejouer » avec une pochette : une nouvelle s’ouvre', st.jk.pochette === 1 && speciaux(st).length === 2 && (await lisSac(p)).stock.pochette === 1, st.jk);

  // ---- payée en pépites, puis trop chère ----
  await poseSac(p, { pts: PRIX + 4 });
  await scenario(p, avantJouer(9));
  b = await bascule(p);
  check('stock vide : son prix en pépites', b.pastille === String(PRIX) && !b.off && b.label === 'Pochette-surprise : ' + PRIX + ' pépites. ' + AU_REPOS, b);
  await p.click('.bb-jk-poch');
  b = await bascule(p);
  check('choisie en pépites : elle dit ce qu’il en restera', b.on && b.mot === 'Il vous restera 4 pépites' && b.label.endsWith(b.mot), b);
  await jouer();
  await finAnimation(p);
  sac = await lisSac(p); st = await etatJeu(p);
  check('payée en pépites, une seule fois', sac.pts === 4 && sac.stock.pochette === 0 && st.jk.pochette === 1, sac);
  await scenario(p, avantJouer(9));
  b = await bascule(p);
  await p.evaluate(() => document.querySelector('.bb-jk-poch').click());
  check('pas assez de pépites : elle dit combien il en manque et ne se choisit pas', b.off && b.mot === 'Il vous manque ' + (PRIX - 4) + ' pépites' && !(await bascule(p)).on, b);
  await jouer();
  await p.waitForTimeout(300);
  st = await etatJeu(p);
  check('… et « Jouer ! » lance le niveau tout de suite', !st.intro && !(st.jk || {}).pochette && (await lisSac(p)).pts === 4);

  // ---- vidée dans un autre onglet, mémoire pleine, refus du moteur : jamais de pochette perdue ----
  await poseSac(p, { stock: { cuillere: 0, croix: 0, pochette: 1 } });
  await scenario(p, avantJouer(9));
  await p.click('.bb-jk-poch');
  await poseSac(p, { pts: 3 });
  await ecouteSons(p);
  await jouer();
  b = await bascule(p); so = await sons(p);
  check('vidée dans un autre onglet : « Jouer ! » ne part pas avec, et le bouton dit pourquoi', !b.on && b.off && b.mot === 'Il vous manque ' + (PRIX - 3) + ' pépites' && so === 'wrong' && (await etatJeu(p)).intro && (await lisSac(p)).pts === 3, [b, so]);
  // … et avec de quoi la payer en pépites : le bouton annonçait le stock, « Jouer ! » ne prend rien en douce
  await poseSac(p, { pts: PRIX + 10, stock: { cuillere: 0, croix: 0, pochette: 1 } });
  await scenario(p, avantJouer(9));
  await p.click('.bb-jk-poch');
  await poseSac(p, { pts: PRIX + 10 });
  await ecouteSons(p);
  await p.dblclick('.bb-intro [data-a="go"]');
  b = await bascule(p); so = await sons(p); sac = await lisSac(p);
  check('stock vidé ailleurs, tirelire pleine : pas une pépite prise sans l’avoir annoncé, le bouton passe au prix (et « Jouer ! » tapé deux fois laisse le lire)', b && !b.on && !b.off && b.mot === 'Plus de pochette en stock' && b.pastille === String(PRIX) && so === 'wrong' && (await etatJeu(p)).intro && sac.pts === PRIX + 10 && !sac.poch, [b, so, sac]);
  await unTemps();
  await p.click('.bb-jk-poch');
  await jouer();
  await finAnimation(p);
  sac = await lisSac(p);
  check('… puis la pochette se choisit à son prix', sac.pts === 10 && (await etatJeu(p)).jk.pochette === 1, sac);
  await poseSac(p, { stock: { cuillere: 0, croix: 0, pochette: 1 } });
  await scenario(p, avantJouer(9));
  await p.click('.bb-jk-poch');
  await p.evaluate(() => { const o = window.__poser = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'gg-bonbons-sac') throw new Error('plein'); return o.call(this, k, v); }; });
  await jouer();
  b = await bascule(p);
  check('mémoire du téléphone pleine : rien ne part, le bouton le dit', !b.on && b.mot === 'Mémoire du téléphone pleine' && (await etatJeu(p)).intro && (await lisSac(p)).stock.pochette === 1, b);
  await p.evaluate(() => { Storage.prototype.setItem = window.__poser; const c = document.getElementById('mini-area')._bb.ctx; c.__act = c.act; c.act = a => a.pochette ? false : c.__act(a); });
  await unTemps();
  await p.click('.bb-jk-poch');
  await jouer();
  b = await bascule(p); sac = await lisSac(p);
  check('refusée par le moteur : rendue aussitôt, la fenêtre reste', b && !b.on && b.pastille === '×1' && sac.stock.pochette === 1 && !sac.poch && (await etatJeu(p)).intro, [b, sac]);
  await unTemps();
  await jouer();
  await p.waitForTimeout(300);
  check('… et la partie démarre sans elle', !(await etatJeu(p)).intro && (await lisSac(p)).stock.pochette === 1);

  // ---- fermeture brutale ----
  const partie = () => p.evaluate(() => localStorage.getItem('gg-partie'));
  const reprend = async (partieLue) => { // la page repart de l'accueil, avec cette sauvegarde-là
    await p.reload();
    if (partieLue) { await p.evaluate(v => localStorage.setItem('gg-partie', v), partieLue); await p.reload(); }
    await p.waitForSelector('#btn-reprise');
    await p.click('#btn-reprise');
    await p.waitForSelector('.bb-board');
    await p.waitForTimeout(700);
  };
  await scenario(p, avantJouer(41));
  const vieille = await partie();
  await p.click('.bb-jk-poch');
  await jouer();
  await p.waitForTimeout(500);
  await reprend(null); // (la coque a sauvé la partie en partant : la pochette y est déjà posée)
  st = await etatJeu(p); vu = await plateauAffiche(p); sp = speciaux(st);
  check('appli fermée pendant le film : les deux bonbons sont là au retour, une seule pochette débitée', st.jk.pochette === 1 && sp.length === 2 && sp.every(x => vu[x[0]].s === x[1]) && (await lisSac(p)).stock.pochette === 0 && await p.locator('.bb-voile, .bb-jk-deballe').count() === 0, sp);
  // … et tuée avant toute sauvegarde de la partie : c'est l'ancienne qui revient, la pochette avec
  await reprend(vieille);
  b = await bascule(p); sac = await lisSac(p);
  check('appli tuée avant l’enregistrement : la pochette payée est revenue, et reste choisie', b && b.on && b.pastille === '×1' && sac.stock.pochette === 1 && !sac.poch, [b, sac]);
  await jouer();
  await finAnimation(p);
  sac = await lisSac(p);
  check('… « Jouer ! » la débite une seule fois', sac.stock.pochette === 0 && (await etatJeu(p)).jk.pochette === 1, sac);
  // … ou revenue par la tuile du jeu, sans « Reprendre » : rendue dès la carte
  await p.reload();
  await p.evaluate(v => localStorage.setItem('gg-partie', v), vieille);
  await ouvreCarte(p);
  sac = await lisSac(p);
  check('appli tuée, puis retour par la tuile du jeu : la pochette payée est rendue aussi', sac.stock.pochette === 1 && !sac.poch, sac);
  await p.waitForTimeout(500);
  await ouvreCarte(p);
  check('… une seule fois', (await lisSac(p)).stock.pochette === 1);

  // ---- le même début de niveau dans deux onglets : chaque pochette posée se paie ----
  await poseSac(p, { pts: 2 * PRIX });
  await scenario(p, avantJouer(41));
  const q = await ctx.newPage();
  q.on('pageerror', e => p.erreurs.push(e.message));
  await q.goto(URL);
  await q.click('#btn-reprise');
  await q.waitForSelector('.bb-jk-poch');
  await q.waitForTimeout(700);
  const deux = [];
  for (const o of [p, q]) {
    await o.bringToFront();
    await o.click('.bb-jk-poch');
    await o.click('.bb-intro [data-a="go"]');
    await finAnimation(o);
    deux.push([speciaux(await etatJeu(o)).length, (await lisSac(o)).pts]);
  }
  check('deux onglets sur la même fenêtre de début : deux pochettes posées, deux payées', JSON.stringify(deux) === JSON.stringify([[2, PRIX], [2, 0]]), deux);
  await q.close();
  await p.bringToFront();

  // ---- animations réduites ----
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await poseSac(p, { stock: { cuillere: 0, croix: 0, pochette: 1 } });
  await scenario(p, avantJouer(41));
  await p.click('.bb-jk-poch');
  await ecouteSons(p);
  await jouer();
  await p.waitForTimeout(400);
  st = await etatJeu(p); vu = await plateauAffiche(p); sp = speciaux(st); c = await consigne(p); so = await sons(p);
  check('animations réduites : pas de mise en scène, les deux bonbons sont posés tout de suite et la phrase le dit', sp.length === 2 && sp.every(x => vu[x[0]].s === x[1]) && await ecarts() === 0 &&
    await p.locator('.bb-jk-deballe, .bb-voile').count() === 0 && c.tx === 'Deux bonbons spéciaux vous attendent\u00a0!' && so === 'pop reveal', [sp, c, so]);
  const cernes = () => p.evaluate(() => [...document.querySelectorAll('.bb-jk-repere')].map(e => +e.getAttribute('data-i')).sort((a, b) => a - b).join());
  const cerne = await cernes();
  await p.waitForTimeout(3000);
  check('… et un cerne montre lesquels, le temps de la phrase', cerne === sp.map(x => x[0]).join() && await cernes() === '', [cerne, sp]);
  // ---- la partie du cadeau, commencée avec une pochette : la démonstration du joker vient après elle ----
  const cadeau = { pts: PRIX, kit: 1, demo: 0, stock: { cuillere: 1, croix: 1, pochette: 0 } };
  const neuve = async () => {
    await poseSac(p, cadeau);
    await scenario(p, avantJouer(41));
    await p.click('.bb-jk-poch');
    await jouer();
    await p.waitForTimeout(100);
    await finAnimation(p);
  };
  const suite = tx => p.waitForFunction(tx => document.querySelector('.bb-lvl-tag span').textContent === tx, tx, { timeout: 6000 }).then(() => true, () => false);
  const geste1 = 'Nouveau : touchez Cuillère, puis deux fois une case';
  await neuve();
  let dit = (await consigne(p)).tx, puis = await suite(geste1);
  check('cadeau et pochette, animations réduites : la phrase de la pochette, puis le joker « nouveau »', dit === c.tx && puis && await p.locator('.bb-jk-nouveau[data-jk="cuillere"]').count() === 1, [dit, puis]);
  await p.emulateMedia({ reducedMotion: null });
  await neuve();
  dit = (await consigne(p)).tx; puis = await suite(geste1);
  const fantome = await p.waitForSelector('.bb-jk-fantome', { timeout: 3000 }).then(() => true, () => false);
  await p.waitForFunction(() => !document.getElementById('mini-area')._bb.demo);
  check('cadeau et pochette : le geste de la Cuillère est montré après l’ouverture', dit === c.tx && puis && fantome && (await lisSac(p)).demo === 1, [dit, puis, fantome]);
  await neuve();
  await p.click('[data-jk="croix"]');
  await p.waitForTimeout(2200);
  check('… mais jamais par-dessus une partie déjà commencée', await presse(p, 'croix') === 'true' && await p.locator('.bb-jk-fantome').count() === 0 && !((await lisSac(p)).demo & 1));

  // ---- pas encore de Confiserie : la fenêtre d'avant ----
  await poseCarte(p, 1);
  await p.evaluate(() => localStorage.removeItem('gg-bonbons-sac'));
  await scenario(p, avantJouer(1));
  check('avant l’ouverture de la Confiserie : pas de pochette sur la fenêtre de début', await p.locator('.bb-intro').count() === 1 && await p.locator('.bb-jk-poch').count() === 0);
  check('pochette : aucune erreur JavaScript', p.erreurs.length === 0, p.erreurs);
  await ctx.close();
}

/* ================================================================
 * La fin d'un niveau : le Rab, la tirelire (consigne « jokers », tests N6 à N9, N12, N13)
 * ================================================================ */
/* niveau à un coup de la fin : après le meilleur coup (même tirage), il manquera `manque` points */
const dernierCoup = (lvl, manque, plus) => enJeu(lvl) + ` st.goal = { k: 'score', n: 9e6 }; st.players[0].moves = 1; ${plus || ''}
  bb._setRandom(bb._mulberry(5));
  const mv = bb._meilleurCoup(st, st.players[0]), q = JSON.parse(JSON.stringify(st));
  bb._setRandom(bb._mulberry(77)); bb.apply(q, 0, { t: 'swap', a: mv[0], b: mv[1] }); bb._setRandom(null);
  st.goal.n = q.players[0].score + ${manque};`;
/* le vrai dernier coup, joué au doigt, jusqu'à la fenêtre de résultat */
async function finitNiveau(p) {
  const mv = await p.evaluate(() => {
    const bb = GG.byId.bonbons, V = document.getElementById('mini-area')._bb, st = V.ctx.state;
    bb._setRandom(bb._mulberry(5)); // (le même choix que dans dernierCoup : à égalité, meilleurCoup tire au sort)
    const mv = bb._meilleurCoup(st, st.players[0]);
    if (V.indiceT) { clearTimeout(V.indiceT); V.indiceT = null; } // (l'indice tire au sort lui aussi)
    bb._setRandom(bb._mulberry(77));
    return mv;
  });
  await geste(p, mv[0], mv[1], true);
  await p.waitForSelector('.bb-res', { timeout: 30000 });
  await p.evaluate(() => GG.byId.bonbons._setRandom(null));
}
/* les sons avec leur hauteur : « coin@1.6 » */
const ecouteHauteurs = p => p.evaluate(() => { window.__sons = []; const o = GG.sfx.play; GG.sfx.play = function (n, q) { window.__sons.push(n + (q && q.pitch && q.pitch !== 1 ? '@' + +q.pitch.toFixed(2) : '')); return o.apply(this, arguments); }; });
const armeFenetre = p => p.waitForFunction(() => { const b = document.querySelector('.bb-res [data-a="retry"]'); return b && !b.disabled; });
const fenetre = p => p.evaluate(() => {
  const c = document.querySelector('.bb-res');
  if (!c) return null;
  const b = c.querySelector('[data-a="rab"]'), non = c.querySelector('.bb-jk-rab-non'), re = c.querySelector('[data-a="retry"]');
  return { rab: b && b.textContent, label: b && b.getAttribute('aria-label'), offert: !!b && b.classList.contains('offert'), confirme: !!b && b.classList.contains('confirme'), n: c.querySelectorAll('[data-a="rab"]').length,
    dessous: !!b && b.getBoundingClientRect().top >= re.getBoundingClientRect().bottom, gros: !!b && b.matches('.btn.big'), non: non && non.textContent };
});
const coupsAffiches = p => p.textContent('#bb-coups');

async function testFinNiveau(browser) {
  console.log('--- Bonbons : le Rab et la tirelire ---');
  const { ctx, p } = await nouvellePage(browser, 360, 640);
  const J = await p.evaluate(() => { const j = GG.byId.bonbons._JOKERS; return { prix: j.rab.prix, coups: j.rab.coups, portee: j.rab.portee.score }; });
  const nf = n => String(n).replace(/\B(?=(\d{3})+$)/g, '\u202f');
  let f, st, sac;
  await poseCarte(p, 9);

  // ---- N6 : le Rab payant ----
  await poseSac(p, { pts: J.prix + 50, rabOffert: 1 });
  await scenario(p, dernierCoup(1, 500));
  await ecouteSons(p);
  await finitNiveau(p);
  f = await fenetre(p);
  const repos = 'Le Rab : +' + J.coups + ' coups · ' + J.prix;
  check('N6 échec à portée : le Rab payant sous « Réessayer », un seul bouton', f.rab === repos && f.dessous && f.n === 1 && !f.offert && !f.gros && f.non === null && f.label === 'Le Rab : ' + J.coups + ' coups de plus pour ' + J.prix + ' pépites', f);
  await armeFenetre(p);
  await sons(p);
  await p.dblclick('[data-a="rab"]');
  f = await fenetre(p);
  check('N6 double appui : « Confirmer » seulement, pépites inchangées, un seul son', f && f.rab === 'Confirmer · ' + J.prix && f.confirme && f.label === 'Confirmer le Rab : ' + J.prix + ' pépites' && (await lisSac(p)).pts === J.prix + 50 && await sons(p) === 'tap', f);
  await p.waitForTimeout(4200);
  f = await fenetre(p);
  check('N6 sans second appui, le texte revient seul', f.rab === repos && !f.confirme && f.label === 'Le Rab : ' + J.coups + ' coups de plus pour ' + J.prix + ' pépites', f);
  const score = (await etatJeu(p)).players[0].score;
  await p.click('[data-a="rab"]');
  await p.waitForTimeout(600);
  await sons(p);
  await p.click('[data-a="rab"]');
  st = await etatJeu(p); sac = await lisSac(p);
  check('N6 second appui 600 ms après : 5 coups, 50 pépites, fenêtre fermée, un seul son (reveal)', st.phase === 'play' && st.players[0].moves === J.coups && st.players[0].score === score && st.jk.rab === 1 && sac.pts === 50 && sac.rabOffert === 1 &&
    await p.locator('.bb-voile').count() === 0 && await sons(p) === 'reveal', [st.phase, st.players[0].moves, sac]);
  await p.waitForTimeout(800);
  check('N6 le compteur est remonté à ' + J.coups + ', et le plateau se joue', await coupsAffiches(p) === String(J.coups) && await p.evaluate(() => !document.getElementById('mini-area')._bb.ecarts));
  // un coup, et un tirage, qui ne finissent pas encore le niveau
  const mvR = await p.evaluate(() => {
    const bb = GG.byId.bonbons, V = document.getElementById('mini-area')._bb, s = V.ctx.state;
    if (V.indiceT) { clearTimeout(V.indiceT); V.indiceT = null; }
    for (const mv of bb._allMoves(bb._ctxOf(s, s.players[0], null))) for (let g = 1; g < 40; g++) {
      const q = JSON.parse(JSON.stringify(s));
      bb._setRandom(bb._mulberry(g));
      bb.apply(q, 0, { t: 'swap', a: mv[0], b: mv[1] });
      if (q.phase === 'play') { bb._setRandom(bb._mulberry(g)); return mv; }
    }
  });
  await geste(p, mvR[0], mvR[1], true);
  await p.waitForTimeout(40);
  await finAnimation(p);
  await p.evaluate(() => GG.byId.bonbons._setRandom(null));
  const apres = await p.evaluate(m => { const V = document.getElementById('mini-area')._bb, s = V.ctx.state; return { phase: s.phase, coups: s.players[0].moves, affiche: document.getElementById('bb-coups').textContent, n: s.n, sel: V.sel, coup: m, ecarts: V.ecarts || 0 }; }, mvR);
  check('N6 après le Rab, un coup se joue normalement', apres.phase === 'play' && apres.coups === J.coups - 1 && apres.affiche === String(J.coups - 1), apres);
  // un seul Rab par partie, et les raisons des refus
  await poseSac(p, { pts: 500, rabOffert: 1 });
  const refus = {};
  for (const [nom, code] of [['servi', dernierCoup(1, 500, 'st.jk = { rab: 1 };')], ['loin', dernierCoup(1, J.portee + 500)]]) {
    await scenario(p, code);
    await finitNiveau(p);
    f = await fenetre(p);
    refus[nom] = [f.n, f.non];
  }
  const echec = goal => enJeu(41) + ` st.phase = 'result'; st.goal = ${goal}; st.players[0].ingr = 0; st.players[0].moves = 0; st.res = { won: false, stars: 0, score: 0, lvl: 41, left: 1, ts: Date.now() - 20000, bonusCoups: 0, bonus: 0 };`;
  await scenario(p, echec("{ k: 'ingr', n: 1 }"));
  f = await fenetre(p);
  refus.noisettes = [f.n, f.non];
  await scenario(p, echec("{ k: 'score', n: 100 }") + ' st.res.bloque = true;');
  f = await fenetre(p);
  refus.bloque = [f.n, f.non];
  check('N6 pas de Rab : déjà servi, but trop loin, noisettes (une ligne grise), plateau bloqué (rien)', JSON.stringify(refus) === JSON.stringify({ servi: [0, 'Rab déjà servi pour cette partie.'], loin: [0, 'Le Rab se propose quand le but est tout près.'],
    noisettes: [0, 'Pas de Rab sur les niveaux à noisettes.'], bloque: [0, null] }), refus);

  // ---- N7 : le Rab offert, une seule fois ----
  await poseSac(p, { pts: 0, rabOffert: 0 });
  await scenario(p, dernierCoup(1, 500));
  await finitNiveau(p);
  f = await fenetre(p);
  check('N7 premier échec à portée : le Rab offert, doré, seul, au-dessus de « Réessayer »', f.offert && f.rab === 'Le Rab : +' + J.coups + ' coups · Offert' && f.label === 'Le Rab offert : ' + J.coups + ' coups de plus' && f.n === 1 && !f.dessous && !f.gros && f.non === null, f);
  await armeFenetre(p);
  await p.click('[data-a="rab"]');
  st = await etatJeu(p); sac = await lisSac(p);
  check('N7 un appui : 5 coups, pépites inchangées, l’offre est prise', st.phase === 'play' && st.players[0].moves === J.coups && sac.pts === 0 && sac.rabOffert === 1, [st.phase, sac]);
  const manque = n => 'Le Rab coûte ' + J.prix + ' pépites : il vous en manque ' + n + '.';
  await scenario(p, dernierCoup(1, 500));
  await finitNiveau(p);
  f = await fenetre(p);
  check('N7 échec suivant : plus d’offre, ce qu’il manque', f.n === 0 && f.non === manque(J.prix), f);
  await poseSac(p, { pts: 1, rabOffert: 0 });
  await scenario(p, dernierCoup(1, 500));
  await finitNiveau(p);
  await armeFenetre(p);
  await p.click('[data-a="retry"]');
  await p.waitForSelector('.bb-intro');
  check('N7 offre laissée (« Réessayer ») : elle est perdue', (await lisSac(p)).rabOffert === 1);
  await scenario(p, dernierCoup(1, 500));
  await finitNiveau(p);
  f = await fenetre(p);
  check('N7 échec à portée suivant : la ligne de prix, plus l’offre', f.n === 0 && f.non === manque(J.prix - 1), f);
  // offre prise dans un autre onglet, puis refus du moteur : jamais de pépites perdues ni créées
  await poseSac(p, { pts: J.prix, rabOffert: 0 });
  await scenario(p, dernierCoup(1, 500));
  await finitNiveau(p);
  await armeFenetre(p);
  await poseSac(p, { pts: J.prix, rabOffert: 1 });
  await p.click('[data-a="rab"]');
  f = await fenetre(p);
  check('N7 offre déjà prise dans un autre onglet : rien n’est payé, la fenêtre propose le Rab payant', f && f.rab === repos && !f.offert && (await lisSac(p)).pts === J.prix, f);
  await p.evaluate(() => { const c = document.getElementById('mini-area')._bb.ctx; c.__act = c.act; c.act = a => a.t === 'rab' ? false : c.__act(a); });
  await p.click('[data-a="rab"]');
  await p.waitForTimeout(550);
  await p.click('[data-a="rab"]');
  f = await fenetre(p); sac = await lisSac(p);
  check('N7 Rab refusé par le moteur : remboursé exactement, la fenêtre reste', f && f.rab === repos && !f.confirme && sac.pts === J.prix && sac.rabOffert === 1, [f, sac]);

  // ---- N8, N13 : la réussite remplit la tirelire ----
  const gagnant = (lvl, score) => enJeu(lvl) + ` st.goal = { k: 'score', n: 100 }; st.stars = [100, 5000, 9000]; st.players[0].moves = 1; st.players[0].score = ${score};`;
  await poseSac(p, { pts: 7 });
  await scenario(p, gagnant(9, 12000));
  await ecouteHauteurs(p);
  await finitNiveau(p);
  const cache = await p.evaluate(() => { const g = document.querySelector('.bb-jk-gain'); return !!g && getComputedStyle(g).visibility; });
  await p.waitForTimeout(3600);
  sac = await lisSac(p); st = await etatJeu(p);
  const ligne = () => p.evaluate(() => { const g = document.querySelector('.bb-jk-gain'), c = document.querySelector('.bb-res'); return { tx: g && g.textContent, vue: !!g && getComputedStyle(g).visibility === 'visible', plein: (document.querySelector('.bb-jk-plein') || {}).textContent || null,
    ouvre: (document.querySelector('.bb-jk-ouvre') || {}).textContent || null, best: (c.querySelector('.bb-res-best') || {}).textContent || null, tient: c.scrollHeight <= c.clientHeight }; });
  let l = await ligne();
  const attendu = '+' + sac.der.gain + ' pépites dans votre tirelire';
  check('N8 réussite : « ' + attendu + ' », cachée jusqu’après les étoiles', cache === 'hidden' && sac.der.gain === Math.floor(st.res.score / 1000) && sac.pts === 7 + sac.der.gain && l.tx === attendu && l.vue && l.best === '🏅 Record du niveau : ' + nf(st.res.score) && l.tient, [cache, sac, l]);
  const suite = await sons(p), pieces = suite.split(' ').filter(x => /^coin/.test(x));
  check('N13 réussite : la pépite sonne à part, après la dernière étoile', st.res.stars === 3 && pieces.join() === 'coin,coin@1.12,coin@1.24,coin@1.6', suite);
  const avantR = await p.evaluate(() => localStorage.getItem('gg-bonbons-sac'));
  await p.waitForTimeout(Math.max(0, st.res.ts + 8500 - Date.now())); // (la fête ne se rejoue pas : fenêtre plus « fraîche »)
  await scenario(p, `Object.assign(st, ${JSON.stringify(Object.assign({}, st, { res: Object.assign({}, st.res) }))});`);
  l = await ligne();
  check('N8 rechargement : la même ligne, aucun crédit en plus', l.tx === attendu && l.vue && await p.evaluate(() => localStorage.getItem('gg-bonbons-sac')) === avantR, l);
  await scenario(p, gagnant(9, 3000));
  await finitNiveau(p);
  await p.waitForTimeout(300);
  l = await ligne();
  check('N8 réussite sans record battu : aucune ligne de pépites, le record reste le bon', l.tx === null && l.plein === null && l.best === '🏅 Record du niveau : ' + nf(st.res.score) && (await lisSac(p)).pts === 7 + sac.der.gain, l);
  await poseSac(p, { pts: 9999 });
  await scenario(p, gagnant(9, 12000));
  await ecouteHauteurs(p);
  await finitNiveau(p);
  await p.waitForTimeout(2900);
  l = await ligne();
  check('N8 tirelire au plafond : « Tirelire pleine »', l.plein === 'Tirelire pleine' && l.tx === null && (await lisSac(p)).pts === 9999 && / coin@1\.6$/.test(await sons(p)), l);

  // ---- N12 : la réussite qui ouvre la Confiserie ----
  await poseCarte(p, 2);
  await poseSac(p, { kit: 0 });
  await scenario(p, gagnant(2, 12000));
  await ecouteHauteurs(p);
  await finitNiveau(p);
  await p.waitForTimeout(4600);
  l = await ligne(); sac = await lisSac(p);
  const ordre = await p.evaluate(() => { const g = document.querySelector('.bb-jk-gain'), o = document.querySelector('.bb-jk-ouvre'); return !!g && !!o && g.getBoundingClientRect().bottom <= o.getBoundingClientRect().top && getComputedStyle(o).visibility; });
  check('N12 réussite du niveau 2 : « La Confiserie ouvre », après la ligne de gain, avec la clochette', l.ouvre === '🎁 La Confiserie ouvre : un cadeau vous attend !' && ordre === 'visible' && l.tient && / coin@1\.6 bell$/.test(await sons(p)) &&
    sac.kit === 1 && sac.stock.cuillere === 1 && sac.stock.croix === 1 && await debord(p) <= 0, [l, ordre, sac]);
  // petit téléphone dans son navigateur : « Carte », le chemin du cadeau, se voit sans défiler (même
  // avec la fenêtre la plus chargée : sucre final sur deux lignes, trois étoiles, pépites)
  const tient = {};
  await p.evaluate(() => { const s = document.querySelector('.bb-res .bb-res-score'); if (!document.querySelector('.bb-res-bonus')) s.insertAdjacentHTML('afterend', '<div class="bb-res-bonus">🍬 Sucre final : 10 coups en réserve <b>+23\u202f540</b></div>'); });
  for (const [w, h] of [[375, 548], [320, 548], [320, 520], [360, 600]]) {
    await p.setViewportSize({ width: w, height: h });
    tient[w + 'x' + h] = await p.evaluate(() => { const c = document.querySelector('.bb-res'), b = c.querySelector('[data-a="map"]').getBoundingClientRect(), r = c.querySelector('[data-a="retry"]').getBoundingClientRect(); return [c.scrollHeight - c.clientHeight, b.bottom <= c.getBoundingClientRect().bottom, Math.min(b.height, r.height) >= 40]; });
  }
  await p.setViewportSize({ width: 360, height: 640 });
  check('N12 petits écrans : la fenêtre qui annonce la Confiserie est entière, « Carte » compris', Object.keys(tient).every(k => tient[k][0] <= 0 && tient[k][1] && tient[k][2]), tient);
  await scenario(p, gagnant(3, 12000));
  await finitNiveau(p);
  l = await ligne();
  check('N12 réussite suivante : plus de ligne', l.ouvre === null && l.tx !== null && (await lisSac(p)).kit === 1, l);

  // ---- N9 : animations réduites ----
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await poseCarte(p, 9);
  await poseSac(p, { pts: J.prix, rabOffert: 1 });
  await scenario(p, dernierCoup(1, 500));
  await finitNiveau(p);
  await armeFenetre(p);
  await p.click('[data-a="rab"]');
  await p.waitForTimeout(600);
  await p.click('[data-a="rab"]');
  st = await etatJeu(p);
  check('N9 animations réduites : le Rab se paie et se joue, le compteur tout de suite à ' + J.coups, st.phase === 'play' && st.players[0].moves === J.coups && (await lisSac(p)).pts === 0 && await coupsAffiches(p) === String(J.coups) && await p.locator('.bb-voile').count() === 0, st.phase);
  await scenario(p, gagnant(9, 12000));
  await finitNiveau(p);
  l = await ligne();
  check('N9 animations réduites : la ligne de pépites est là tout de suite, à sa valeur finale', l.vue && l.tx === '+' + (await lisSac(p)).der.gain + ' pépites dans votre tirelire', l);
  await p.emulateMedia({ reducedMotion: null });

  // ---- les mots : règles du jeu et « Quitter le niveau ? » ----
  check('règles : le paragraphe des jokers, « 1 000 » insécable', await p.evaluate(() => /<strong>🥄 Les jokers :<\/strong> chaque record battu .*1\u202f000 points de record.*Petite Cuillère.*Éclair.*Pochette-surprise.*le Rab offre 5 coups de plus\.<\/p>$/.test(GG.byId.bonbons.regles)));
  const mots = [];
  for (const jk of ['{}', '{ rab: 1 }', '{ croix: 1 }', '{ pochette: 1 }']) {
    await scenario(p, enJeu(9) + ` st.jk = ${jk};`);
    await p.click('.bb-carte-btn');
    mots.push(/ depuis la carte\. Les jokers déjà joués ne sont pas rendus\.$/.test(await p.textContent('.bb-voile .bb-carte-tx')));
  }
  check('« Quitter le niveau ? » : le rappel des jokers seulement si une Cuillère, un Éclair ou une Pochette-surprise a été joué', mots.join() === 'false,false,true,true', mots);
  check('fin de niveau : aucune erreur JavaScript', p.erreurs.length === 0, p.erreurs);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  if (QUOI === 'tout' || QUOI === 'sudoku') await testSudoku(browser);
  if (QUOI === 'tout' || QUOI === 'bonbons') await testBonbons(browser);
  if (QUOI === 'tout' || QUOI === 'bonbons' || QUOI === 'jokers') await testJokersEcran(browser);
  if (QUOI === 'tout' || QUOI === 'bonbons' || QUOI === 'confiserie') await testConfiserie(browser);
  if (QUOI === 'tout' || QUOI === 'bonbons' || QUOI === 'pochette') await testPochette(browser);
  if (QUOI === 'tout' || QUOI === 'bonbons' || QUOI === 'fin') await testFinNiveau(browser);
  await browser.close();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nTests V2 solo (navigateur) OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
