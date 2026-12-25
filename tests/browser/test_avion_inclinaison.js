/*
 * « Ciel d’Azur » piloté en inclinant le téléphone, dans un vrai navigateur, avec un faux iPhone :
 * un capteur simulé à 60 mesures par seconde et la question d’autorisation d’iOS.
 *   autorisation dans le geste « Décoller », prise en main du premier vol, les ordres dans le bon sens, pouces libres,
 *   regard au doigt, « Centrer », page qui tourne en plein virage, capteur qui se tait, téléphone posé sur la table, refus,
 *   choix du joueur gardé. Et la mise en page du vol à 667 × 331 : rien ne se touche, ni ne sort de l’écran.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_avion_inclinaison.js
 *   GG_CAPTURES=/tmp/images …    garde quelques images à regarder
 */
const path = require('path');
const { chromium } = require('playwright');
const URL = process.env.GG_URL || 'http://localhost:8642/index.html';
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms));

/* dans la page : le téléphone tenu en paysage, haut à gauche (angle 90), incliné de T degrés vers l’arrière ;
   R : volant tourné à droite, A : haut ramené vers soi. Le système peut tourner la page (angle), la main non. */
function telephone(accord) {
  window.MAIN = { R: 0, A: 0, T: 42, parle: true, questions: [] };
  const E = window.DeviceOrientationEvent;
  let donne = null;
  E.requestPermission = function () {
    window.MAIN.questions.push(!!(navigator.userActivation && navigator.userActivation.isActive));
    donne = donne || accord;                          // iOS garde la réponse jusqu’à la fermeture
    return Promise.resolve(donne);
  };
  setInterval(() => {
    const m = window.MAIN, r = Math.PI / 180;
    if (!m.parle || donne !== 'granted') return;
    const T = (m.T - m.A) * r, R = m.R * r, d = -Math.sin(R) * Math.cos(T), h = Math.cos(R) * Math.cos(T), z = Math.sin(T);
    const x = h, y = -d;                              // image tournée de 90° par rapport au téléphone
    let beta = Math.asin(Math.max(-1, Math.min(1, y))) / r, gamma = Math.atan2(-x, z) / r;
    if (Math.abs(gamma) > 90) { beta = beta >= 0 ? 180 - beta : -180 - beta; gamma += gamma > 0 ? -180 : 180; }
    window.dispatchEvent(new E('deviceorientation', { alpha: 0, beta, gamma }));
  }, 1000 / 60);
}

/*
 * Dans la page, boucle arrêtée : chaque vue, au sol puis en vol, avec le conseil le plus long, la radio la plus bavarde, puis le tableau ouvert.
 * Rend tout ce qui se touche ou sort de l’écran. Les boutons ronds comptent pour des ronds.
 */
async function miseEnPage([main, gaucher]) {
  const j = GG.sim.test.jeu(), P = j.P, H = j.H, tab = j.bord.tableau, plein = document.getElementById('sim-plein'), mal = new Set();
  j.R.inclinaison = main === 'incline'; j.R.gaucher = !!gaucher; j.cmd.regler({ inclinaison: j.R.inclinaison, gaucher: !!gaucher }); tab.regler({ gaucher: !!gaucher }); H.place();
  const voit = e => { let o = 1; for (let q = e; q && q !== document.body; q = q.parentElement) { const s = getComputedStyle(q); if (s.display === 'none' || s.visibility === 'hidden') return 0; o *= +s.opacity; } return o; };
  const lis = cas => {
    const c = plein.getBoundingClientRect(), l = [...plein.querySelectorAll('.sim-rond,.sim-gaz-rail,.sim-gaz-dit,.av-etape,.av-cap,.av-radio,.av-conseil,.av-barre,.sk-tirette,.sk-voyant,.sk-mot,.av-puces span')].filter(e => e.getBoundingClientRect().width > 3 && voit(e) > 0.25).map(e => { const r = e.getBoundingClientRect(); return { e, n: e.className.split(' ')[0] + '«' + e.textContent.trim().slice(0, 16) + '»', x: r.left, y: r.top, X: r.right, Y: r.bottom, rond: /sim-rond/.test(e.className) }; });
    l.forEach(a => { if (a.x < c.left - 1 || a.y < c.top - 1 || a.X > c.right + 1 || a.Y > c.bottom + 1) mal.add(cas + ' : ' + a.n + ' sort de l’écran'); });
    l.forEach((a, i) => l.slice(i + 1).forEach(b => {
      if (a.e.contains(b.e) || b.e.contains(a.e)) return;
      const w = Math.min(a.X, b.X) - Math.max(a.x, b.x), h = Math.min(a.Y, b.Y) - Math.max(a.y, b.y);
      if (w <= 2 || h <= 2) return;
      const R = q => (q.X - q.x) / 2, o = a.rond ? a : b, r = a.rond ? b : a, cx = (o.x + o.X) / 2, cy = (o.y + o.Y) / 2;
      if (a.rond && b.rond && Math.hypot(cx - (r.x + r.X) / 2, cy - (r.y + r.Y) / 2) >= R(a) + R(b) - 1) return;
      if (a.rond !== b.rond && Math.hypot(Math.max(r.x - cx, 0, cx - r.X), Math.max(r.y - cy, 0, cy - r.Y)) >= R(o) - 1) return;
      mal.add(cas + ' : ' + a.n + ' et ' + b.n + ', ' + Math.round(w) + ' × ' + Math.round(h) + ' (' + [a.x, a.y, a.X, a.Y].map(Math.round) + ' et ' + [b.x, b.y, b.X, b.Y].map(Math.round) + ')');
    }));
  };
  for (const vue of ['poursuite', 'pilote']) for (const sol of [true, false]) for (const cas of ['conseil', 'radio', 'tableau', 'panne', 'panne et radio']) {
    if (cas === 'panne' && !P.systemes.pannes.length) { P.a.auSol = false; GG.sim.test.panne('feu', { moteur: 1 }); GG.sim.test.panne('generatrice', { moteur: 1 }); GG.sim.test.avancer(5, true); }      /* le bandeau rouge et son bouton « Faire », de vrais mots sur deux lignes */
    if (cas === 'panne' && !tab.annonce) mal.add('la panne n’a pas de bandeau');
    if (cas === 'panne' && document.querySelectorAll('.sk-dock .sk-voyant.on').length !== 2) mal.add('les deux voyants, alarme et alerte, ne sont pas allumés ensemble');
    GG.sim.test.camera(vue); P.a.auSol = sol; P.alarme = null; tab.ouvrir(cas === 'tableau' ? 'moteurs' : null);
    j.cmd.montrer('freins', sol); j.cmd.montrer('train', !(sol && vue === 'pilote' && main === 'doigt')); j.cmd.montrer('inverseurs', sol); j.cmd.montrer('aerofreins', !sol);
    H.neuf(); H.el.classList.remove('titree');
    if (/radio/.test(cas)) H.radio('Trop vite\u00a0! Non, trop lent\u00a0! Les deux à la fois\u00a0? C’est impossible\u00a0: les sondes mentent. On revient aux bases, assiette et poussée.', true, 'Tour de contrôle');
    for (let i = 0; i < 16; i++) { P.conseil = { id: 'essai', txt: 'Poussez très doucement jusqu’à toucher l’eau' }; j.bord.maj(0.1); H.image(0.1); H.textes(); }
    await new Promise(f => setTimeout(f, 500));
    lis((vue === 'pilote' ? 'au poste' : 'dehors') + (sol ? ', au sol, ' : ', en vol, ') + cas);
  }
  return [...mal];
}

(async () => {
  const debut = Date.now();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });

  async function ouvre(accord, reglages) {
    const ctx = await browser.newContext({ viewport: { width: 740, height: 341 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
    p.setDefaultTimeout(90000);
    p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console: ' + m.text().slice(0, 300)); } });
    await p.addInitScript(telephone, accord);
    const o = {
      ctx, p,
      tourne: (w, h, type, angle) => cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true, screenOrientation: { type, angle } }),
      main: q => p.evaluate(x => Object.assign(window.MAIN, x), q),
      doigts: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q.x, y: q.y, id: i, radiusX: 8, radiusY: 8, force: 1 })) }),
      tape: async sel => { const b = await p.locator(sel).boundingBox(), q = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; await o.doigts('touchStart', [q]); await attends(80); await o.doigts('touchEnd', []); },
      glisse: async (x, y, dx) => { await o.doigts('touchStart', [{ x, y }]); for (let i = 1; i <= 5; i++) { await o.doigts('touchMove', [{ x: x + dx * i / 5, y }]); await attends(30); } const v = await p.evaluate(() => ({ regard: GG.sim.test.jeu().K.regard.x, manche: !!document.querySelector('.sim-manche.actif') })); await o.doigts('touchEnd', []); return v; },
      vu: sel => p.locator(sel).first().isVisible(),
      ordre: () => p.evaluate(() => { const c = GG.sim.test.jeu().P.c; return { r: +c.roulis.toFixed(3), t: +c.tangage.toFixed(3) }; }),
      garde: () => p.evaluate(() => Object.assign({ commande: 'auto' }, JSON.parse(localStorage.getItem('gg-avion')).reglages)),
      image: async nom => { if (process.env.GG_CAPTURES) await p.screenshot({ path: path.join(process.env.GG_CAPTURES, 'incl-' + nom + '.png') }); }
    };
    await o.tourne(740, 341, 'landscapePrimary', 90);
    await p.goto(URL);
    await p.evaluate(r => localStorage.setItem('gg-avion', JSON.stringify({ m: {}, reglages: Object.assign({ qualite: 'eco' }, r), libre: {} })), reglages || {});
    await p.click('.game-tile[data-g="avion"]');
    await p.waitForSelector('[data-a="fiche"][data-v="envol"]');
    return o;
  }
  /* « Décoller », téléchargement compris, jusqu’à la partie construite (l’écran de prise en main peut être devant) */
  async function decolle(o) {
    const p = o.p;
    await p.click('[data-a="decoller"]');
    await p.waitForFunction(() => document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein'));
    if (await p.locator('[data-a="telecharger"]').count()) {
      await p.click('[data-a="telecharger"]');
      await p.waitForSelector('[data-a="decoller"]');
      await p.click('[data-a="decoller"]');
    }
    await p.waitForFunction(() => window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat());
  }
  /* le voile parti, l’intro finie, l’avion mis en vol : on lit les ordres sans se soucier de la mission */
  async function enVol(o) {
    await o.p.waitForFunction(() => { const j = GG.sim.test.jeu(); return j && j.P.temps > 0.4; });
    await o.p.waitForFunction(() => !document.querySelector('.sim-incl'));
  }
  /* le neutre est pris (sur une machine lente, quelques images après la reprise) */
  const neutre = o => o.p.waitForFunction(() => GG.sim.test.jeu().cmd.inclinaison.lire(null, {}).centre);
  const attendOrdre = (o, f) => o.p.waitForFunction(new Function('const c = GG.sim.test.jeu().P.c; return ' + f), null, { timeout: 20000 }).then(() => true, () => false);

  /* ================================================================ tout va bien */
  console.log('--- Premier vol en inclinant ---');
  let o = await ouvre('granted'), p = o.p;
  await p.click('[data-a="onglet"][data-v="reglages"]');
  check('en inclinant par défaut sur un téléphone', await p.locator('[data-c="commande"][data-v="incliner"].on').count() === 1);
  await o.image('0-reglages');
  await p.click('[data-a="onglet"][data-v="missions"]');
  await p.click('.az-mission[data-v="envol"]');
  await p.waitForSelector('[data-a="decoller"]');
  await decolle(o);
  let q = await p.evaluate(() => MAIN.questions);
  check('la question de l’iPhone est posée pendant le geste « Décoller »', q.length > 0 && q.every(Boolean), q);
  await p.waitForSelector('.sim-incl');
  await attends(900);
  await o.image('1-prise-en-main');
  check('premier vol : l’écran de prise en main est devant, le vol attend', (await p.evaluate(() => GG.sim.test.jeu().P.temps)) === 0);
  await p.locator('.sim-incl button', { hasText: /Passer|C’est parti/ }).last().click({ force: true });
  await enVol(o);
  await neutre(o);
  check('les pouces sont libres : plus de manche ni de zone, « Centrer » en place', !(await o.vu('.sim-manche-point')) && !(await o.vu('.sim-zone')) && await o.vu('[data-id="centrer"]'));
  await o.main({ R: 26 });
  check('téléphone penché à droite : ordre à droite', await attendOrdre(o, 'c.roulis > 0.3'), await o.ordre());
  await o.main({ R: -26 });
  check('… à gauche : ordre à gauche', await attendOrdre(o, 'c.roulis < -0.3'), await o.ordre());
  await o.main({ R: 0 });
  check('… revenu au neutre : plus d’ordre', await attendOrdre(o, 'Math.abs(c.roulis) < 0.02 && Math.abs(c.tangage) < 0.02'), await o.ordre());
  await o.main({ A: 10 });
  check('haut ramené vers soi : le nez monte', await attendOrdre(o, 'c.tangage > 0.2 && Math.abs(c.roulis) < 0.05'), await o.ordre());
  await o.main({ A: 0 });

  console.log('--- En vol : regard, page qui tourne, « Centrer » ---');
  await p.evaluate(() => { const P = GG.sim.test.jeu().P; P.assister(true); GG.sim.test.commander(null); });
  await p.evaluate(() => { const j = GG.sim.test.jeu(); j.cmd.gaz(1); GG.sim.test.commander((dt, P, k) => { if (P.a.hauteur < 120) k.tangage = P.a.vi > 32 ? 0.5 : 0; return k; }); GG.sim.test.avancer(28, true); });
  await attends(700);
  await o.image('2-vol-assiste');
  q = await o.glisse(330, 170, 80);
  check('glisser au centre fait regarder autour de soi', Math.abs(q.regard) > 0.15 && !q.manche, q);
  await attends(900);
  q = await o.glisse(200, 250, 80);
  check('… et là où naissait le manche aussi', Math.abs(q.regard) > 0.15 && !q.manche, q);
  await o.main({ R: 22 });
  await attendOrdre(o, 'c.roulis > 0.3');
  await attends(800);     // 22 degrés d’un coup : la prévision du capteur dépasse un instant (0,5), puis l’ordre se pose (0,437)
  const avant = await p.evaluate(() => { const e = GG.sim.test.jeu().e; return { image: e.angleImage, l: e.l, h: e.h }; }), r0 = await o.ordre();
  await o.tourne(341, 740, 'portraitPrimary', 0);     // iOS croit que le téléphone est debout, en plein virage
  await p.waitForFunction(() => GG.sim.test.jeu().e.angleCss === 90);
  await attends(600);
  const apres = await p.evaluate(() => { const e = GG.sim.test.jeu().e; return { image: e.angleImage, l: e.l, h: e.h }; }), r1 = await o.ordre();
  check('le système tourne la page en plein virage : l’image reste fixe par rapport au téléphone, l’ordre aussi', JSON.stringify(avant) === JSON.stringify(apres) && Math.abs(r1.r - r0.r) < 0.06, { avant, apres, r0, r1 });
  await o.image('3-page-tournee');
  await o.tourne(740, 341, 'landscapePrimary', 90);
  await p.waitForFunction(() => GG.sim.test.jeu().e.angleCss === 0);
  await o.main({ R: 14 });
  await attends(700);
  await o.tape('[data-id="centrer"]');
  check('« Centrer » : la tenue du moment devient le neutre', await attendOrdre(o, 'Math.abs(c.roulis) < 0.03'), await o.ordre());
  await o.main({ R: 34 });
  check('… et l’inclinaison repart de là', await attendOrdre(o, 'c.roulis > 0.3'), await o.ordre());

  console.log('--- Pause, réglages, capteur qui se tait ---');
  await o.tape('.sim-cmd [data-id="pause"]');
  await p.waitForSelector('.av-pause');
  await o.main({ R: -25 });                            // on a changé de position pendant la pause
  await attends(1300);
  await p.click('.av-pause [data-a="aide:realiste"]');
  await p.click('.av-pause [data-a="reprendre"]');
  await p.waitForSelector('.av-pause', { state: 'detached' });
  await attends(900);
  await neutre(o);
  check('au retour de pause, la nouvelle tenue est le neutre', await attendOrdre(o, 'Math.abs(c.roulis) < 0.03'), await o.ordre());
  check('le profil d’inclinaison est celui de l’avion et du mode', await p.evaluate(() => { const r = GG.sim.test.jeu().cmd.inclinaison.reglages; return r.avion === 'cigale' && r.assistance === 'realiste'; }));
  q = await p.evaluate(() => { const b = s => document.querySelector(s).getBoundingClientRect(), a = b('.sim-palonnier'), c = b('[data-id="centrer"]'), g = b('.sim-gaz'), v = b('.av-barre'); return { a: [a.left, a.right, a.top], c: [c.left, c.right, c.bottom], g: g.left, v: [v.left, v.right] }; });
  check('réaliste : palonnier sous le pouce gauche, sous « Centrer », sans toucher les cadrans', q.a[0] >= 0 && q.a[1] < q.v[0] && q.c[2] <= q.a[2] && q.v[1] < q.g, q);
  await o.image('4-vol-realiste');
  await o.main({ parle: false });
  await p.waitForFunction(() => !GG.sim.test.jeu().R.inclinaison && /doigt/.test(document.querySelector('.av-toasts').textContent), null, { timeout: 40000, polling: 50 }).catch(() => {});          /* le message vient une image après, et s’en va tout seul */
  check('capteur muet : le manche tactile revient tout seul, avec un message', await o.vu('.sim-manche-point') && !(await o.vu('[data-id="centrer"]')) && /doigt/.test(await p.evaluate(() => document.querySelector('.av-toasts').textContent)), await p.evaluate(() => document.querySelector('.av-toasts').textContent));
  await o.image('5-capteur-muet');
  check('… sans changer le choix gardé du joueur', (await o.garde()).commande === 'auto', await o.garde());
  await o.main({ parle: true, R: 0 });
  await o.tape('.sim-cmd [data-id="pause"]');
  await p.waitForSelector('.av-pause');
  await p.click('.av-pause [data-a="main:incline"]');
  await p.waitForSelector('.av-pause [data-a="main:incline"].on');
  await p.click('.av-pause [data-a="reprendre"]');
  await attends(900);
  await neutre(o);
  await o.main({ R: 26 });
  check('« En inclinant » depuis la pause : on repart en inclinant', await attendOrdre(o, 'c.roulis > 0.3') && (await o.garde()).commande === 'incliner', await o.garde());
  /* 88° : l’écran face au plafond, et plus rien ne bouge */
  await p.evaluate(() => { GG.sim.test.commander(null); GG.sim.test.jeu().P.a.y += 900; });
  await o.main({ R: 0, A: -46 });
  await p.waitForSelector('.av-pause', { timeout: 40000 }).catch(() => {});
  q = await p.evaluate(() => { const e = document.querySelector('.av-pause'); return e ? [e.querySelector('small').textContent, e.querySelector('.av-note').textContent] : null; });
  check('téléphone posé sur la table en plein vol : le jeu se met en pause et le dit', !!q && q[0] === 'Téléphone posé' && /neutre/.test(q[1]), q);
  await o.image('5b-telephone-pose');
  await o.main({ A: 0 });
  await attends(400);
  if (q) await p.click('.av-pause [data-a="reprendre"]');
  await p.waitForSelector('.av-pause', { state: 'detached' });
  await neutre(o);
  check('… repris en main : le vol repart droit', await attendOrdre(o, 'Math.abs(c.roulis) < 0.03 && Math.abs(c.tangage) < 0.03'), await o.ordre());

  console.log('--- La mise en page, petit téléphone (667 × 331) ---');
  await o.tourne(667, 331, 'landscapePrimary', 90);
  await p.waitForFunction(() => GG.sim.test.jeu().e.l === 667);
  await p.evaluate(() => { const j = GG.sim.test.jeu(); j.e.boucle(() => {}); });
  for (const main of [['incline'], ['incline', 'gaucher'], ['doigt']]) {
    const mal = await p.evaluate(miseEnPage, main);
    check((main[0] === 'doigt' ? 'au doigt' : 'en inclinant') + (main[1] ? ', gaucher' : '') + ' : conseil long, radio, tableau ouvert, panne, dehors et au poste, au sol et en vol, rien ne se couvre', !mal.length, mal.slice(0, 8));
  }
  await p.evaluate(() => { const j = GG.sim.test.jeu(); j.bord.tableau.ouvrir(null); GG.sim.test.camera('poursuite'); j.cmd.regler({ inclinaison: true }); j.e.pause(true); });
  await p.waitForSelector('.av-pause');
  await attends(400);
  q = await p.evaluate(() => { const E = document.getElementById('sim-plein').getBoundingClientRect(); return [...document.querySelectorAll('.av-pause-b button')].map(b => { const r = b.getBoundingClientRect(), x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { h: Math.round(r.height), dedans: r.top >= E.top && r.bottom <= E.bottom, libre: b.contains(x) }; }); });
  check('pause : Reprendre, Recommencer et Quitter entiers, sans faire défiler', q.length === 3 && q.every(b => b.h >= 44 && b.dedans && b.libre), q);
  await o.image('5c-pause-petite');
  await p.click('.av-pause [data-a="main:doigt"]');
  check('« Au doigt » depuis la pause : choix gardé', (await o.garde()).commande === 'doigt' && await p.evaluate(() => !GG.sim.test.jeu().cmd.inclinaison.branche()), await o.garde());
  await p.click('.av-pause [data-a="quitter"]');
  await p.waitForFunction(() => !document.getElementById('sim-plein'));
  await o.ctx.close();

  /* ================================================================ refus */
  console.log('--- L’accès est refusé ---');
  o = await ouvre('denied', { essaiFait: true }); p = o.p;
  await p.click('.az-mission[data-v="envol"]');
  await p.waitForSelector('[data-a="decoller"]');
  await decolle(o);
  await p.waitForSelector('.sim-incl-souci');
  q = await p.locator('.sim-incl-souci').innerText();
  check('refus : un message clair, et comment réautoriser', /bloquée/.test(q) && /Rouvrez/.test(q) && /Autoriser/.test(q), q);
  await o.image('6-refus');
  await p.locator('.sim-incl button', { hasText: 'Jouer au doigt' }).click({ force: true });
  await p.locator('.sim-incl button', { hasText: /Passer|C’est parti/ }).last().click({ force: true });
  await enVol(o);
  check('… on joue au doigt tout de suite', await o.vu('.sim-manche-point') && !(await o.vu('[data-id="centrer"]')));
  check('… et la question reviendra à la prochaine ouverture', (await o.garde()).commande === 'auto', await o.garde());
  await o.tape('.sim-cmd [data-id="pause"]');
  await p.waitForSelector('.av-pause');
  check('la pause redit comment réautoriser', /Fermez complètement/.test(await p.locator('.av-pause .av-note').innerText()));
  await p.click('.av-pause [data-a="quitter"]');
  await p.waitForFunction(() => !document.getElementById('sim-plein'));
  await p.waitForSelector('[data-a="decoller"]');
  await decolle(o);
  await enVol(o);
  check('au vol suivant, plus d’écran : le doigt, tout de suite', await o.vu('.sim-manche-point'));
  await o.ctx.close();

  await browser.close();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nInclinaison dans le jeu : tout est bon. (' + Math.round((Date.now() - debut) / 1000) + ' s)');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
