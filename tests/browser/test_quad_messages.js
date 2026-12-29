/*
 * « Crampons » : les mains et les messages courts, dans un vrai navigateur. Les pédales dosent, le clavier et la manette commandent la machine. Puis les messages : une seule
 * ligne, en haut de l’image ; rien ne s’empile, rien ne se répète tant que l’on insiste, le milieu de l’image reste au terrain. On martèle chaque bouton dans chaque vue, on
 * vérifie qui passe avant qui, puis la place exacte à quatre tailles.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_quad_messages.js
 *   GG_CAPTURES=/tmp/images …    garde quelques images à regarder ; GG_SEUL=place : seulement les priorités et la place (deux fois plus court) ; GG_SEUL=mains : seulement les mains
 *
 * La partie est lancée par le vrai menu, mais ne dessine pas : sans carte graphique, les nuanceurs prendraient des minutes, et seuls les boutons et les textes comptent ici.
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

/* dans la page : à chaque image, la ligne telle qu’on la voit. Une entrée par texte apparu */
function guetteur() {
  const G = window.GUET = { vus: [], bas: 0, lignes: 0, tremble: 0, t: null };
  document.addEventListener('animationstart', e => { if (e.animationName === 'avNon') G.tremble++; }, true);
  (function lit() {
    const h = document.querySelector('.qj-hud'), l = document.querySelectorAll('.qj-hud .qj-mot'), on = h && l.length && h.classList.contains('message'), t = on ? l[0].textContent : '';
    if (on) { const r = l[0].getBoundingClientRect(); G.bas = Math.max(G.bas, r.bottom / innerHeight); G.lignes = Math.max(G.lignes, l.length); }
    if (t !== G.t) { G.t = t; if (t) G.vus.push(t); }
    requestAnimationFrame(lit);
  })();
}

/* dans la page, boucle arrêtée et horloge à la main : qui passe avant qui. Rend les textes vus, seconde par seconde */
function regles() {
  const P = GG.sim.test.jeu(), H = P.H, vraie = performance.now.bind(performance); let T = 1000; const R = {};
  performance.now = () => T * 1000;
  const ligne = () => H.dit();
  /* suite : [seconde, texte, genre]… ; on regarde dix fois par seconde pendant « duree » */
  const joue = (suite, duree) => {
    H.neuf(); const t0 = T, vus = []; let i = 0;
    for (let k = 0; k <= duree * 10; k++) { T = t0 + k / 10; while (i < suite.length && suite[i][0] <= k / 10 + 1e-6) { H.toast(suite[i][1], suite[i][2]); i++; } H.image(0); const l = ligne(); if (!vus.length || vus[vus.length - 1].t !== l) vus.push({ t: l, s: k / 10 }); }
    T += 60; return vus.filter(v => v.t || v.s > 0).map(v => v.s + ' ' + (v.t || '—'));
  };
  const suivre = n => { const l = []; for (let k = 0; k < n; k++) { T += 0.1; H.image(0); l.push(ligne()); } T += 60; return l.filter((t, i) => t !== l[i - 1]); };
  try {
    R.insiste = joue(Array.from({ length: 60 }, (v, i) => [i * 0.2, 'Gamme : arrêtez-vous d’abord', 'refus']).concat([[19.5, 'Gamme : arrêtez-vous d’abord', 'refus']]), 20);
    R.deux = joue([[0, 'Saut de 6 m', 'or'], [0.3, 'Dévers de 31°', 'or']], 7);
    R.grave = joue([[0, 'Dévers de 31°', 'or'], [0.2, 'Le moteur a calé', 'mal'], [0.5, 'Gamme : arrêtez-vous d’abord', 'refus'], [0.8, 'Saut de 6 m', 'or'], [3.5, 'Gamme : arrêtez-vous d’abord', 'refus']], 8);
    R.attente = joue([[0, 'Le moteur a calé', 'mal'], [0.3, 'Le moteur a bu la tasse', 'mal'], [0.6, 'Saut de 6 m', 'or']], 8);
    R.vues = joue(['Vue du pilote', 'Vue de poursuite', 'Vue près des roues', 'Vue du pilote', 'Vue de poursuite', 'Vue près des roues'].map((t, i) => [i * 0.25, t, 'etat']), 5);
    R.obei = (() => { H.neuf(); H.toast('BLOC : seulement sous 30 km/h', 'refus'); const a = ligne(); H.obei(/BLOC/); const b = ligne(); H.toast('Le moteur a calé', 'mal'); H.obei(); return [a, b, ligne()]; })();
    R.chasse = joue([[0, 'BLOC : seulement sous 30 km/h', 'refus'], [0.3, 'Saut de 6 m', 'or'], [1.8, 'BLOC : seulement sous 30 km/h', 'refus'], [3.6, 'BLOC : seulement sous 30 km/h', 'refus'], [5.2, 'BLOC : seulement sous 30 km/h', 'refus']], 9);
    R.vue = joue([[0, 'BLOC : seulement sous 30 km/h', 'refus'], [0.4, 'Vue du pilote', 'etat'], [2, 'BLOC : seulement sous 30 km/h', 'refus'], [4.2, 'BLOC : seulement sous 30 km/h', 'refus']], 9);
    R.alterne = joue(Array.from({ length: 40 }, (v, i) => [i * 0.3, i % 2 ? 'BLOC : seulement sous 30 km/h' : 'Gamme : arrêtez-vous d’abord', 'refus']), 12);
    R.aide = joue([[0, 'Saut de 6 m', 'or'], [0.1, 'Ça patine : passez en 4RM', 'aide'], [6, 'Ça patine : passez en 4RM', 'aide']], 12);
    /* le conseil attendait derrière une mauvaise nouvelle ; la roue a repris : il n’arrive plus */
    R.file = (() => { H.neuf(); H.toast('Le moteur a calé', 'mal'); T += 0.2; H.toast('Ça patine : passez en 4RM', 'aide'); T += 0.4; H.tait(/patine/); return suivre(40); })();
    /* la pause : la page ne dessine plus, l’horloge continue */
    R.pause = (() => { H.neuf(); H.toast('Le moteur a calé', 'mal'); T += 0.2; H.toast('Le moteur a bu la tasse', 'mal'); H.image(0); T += 30; return suivre(60); })();
    R.autre = (() => { H.neuf(); H.toast('Gamme : arrêtez-vous d’abord', 'refus'); H.obei(/BLOC/); const a = ligne(); H.obei(/Gamme/); return [a, ligne()]; })();
    R.faux = (() => { H.neuf(); H.toast('Couché : remettez-vous sur vos roues', 'mal'); T += 0.2; H.toast('Saut de 6 m', 'or'); H.tait(/Couché/); const l = ligne(); T += 60; return l; })();
    R.compte = joue([[0, 'Le moteur a calé', 'mal'], [0.5, '3', 'compte'], [1.5, '2', 'compte'], [2.5, '1', 'compte'], [3.5, 'Partez !', 'compte']], 4);
    R.vide = (() => { H.neuf(); H.toast('', 'refus'); H.toast(null, 'mal'); H.toast(undefined); return ligne(); })();
  } finally { performance.now = vraie; H.neuf(); }
  return R;
}

/* dans la page, boucle arrêtée : la ligne, dans chaque situation ; rend ce qu’elle touche, ce qui dépasse, ce qui descend trop bas */
async function place([textes, penche, gaucher]) {
  const P = GG.sim.test.jeu(), H = P.H, C = P.C, mal = [], cases = [], moi = P.moi.v, E = H.etat;
  P.R.inclinaison = penche; P.R.gaucher = gaucher; C.cmd.regler({ inclinaison: penche, gaucher }); H.placer();
  const voit = e => { let o = 1; for (let q = e; q && q !== document.body; q = q.parentElement) { const s = getComputedStyle(q); if (s.display === 'none' || s.visibility === 'hidden') return 0; o *= +s.opacity; } return o; };
  /* sans fondu ni glissement : on mesure ce qui est décidé, pas l’instant où la machine en est */
  const fige = document.head.appendChild(document.createElement('style')); fige.textContent = '#sim-plein *, #sim-plein *::before, #sim-plein *::after { transition: none !important; animation: none !important; }';
  const CAS = { balade: ['820 m', 'parcourus', false, -1], mission: ['Objectif', 'Descendez jusqu’à la dalle, au milieu des prés, sans rien heurter', true, -1], chrono: ['Objectif', 'Passage 12 sur 19', true, 3725.4], rien: ['', '', false, -1] };
  /* « chiffres » : l’œil du pilote sur le Grillon et la Sauterelle, où la vitesse et le rapport restent à l’écran */
  const compteur = oui => { H.el.classList.toggle('chiffres', oui); H.placer(); };
  for (const vue of ['poursuite', 'pilote', 'pilote chiffres', 'franchir']) for (const cas in CAS) for (const secours of [false, true]) for (const t of textes) {
    GG.sim.test.camera(vue.split(' ')[0]); E.oeil = /pilote/.test(vue); compteur(/chiffres/.test(vue)); H.neuf(); E.titre = CAS[cas][0]; E.etape = CAS[cas][1]; E.cible = CAS[cas][2]; E.distance = 1230; E.chrono = CAS[cas][3];
    const r = document.querySelector('.sim-cmd [data-id="redresser"]'), w = document.querySelector('.sim-cmd [data-id="treuil"]'); [r, w].forEach(b => b && b.classList.toggle('cache', !secours));
    for (let i = 0; i < 4; i++) H.image(0.1);
    H.toast(t[0], t[1]); for (let i = 0; i < 2; i++) H.image(0.1);
    await new Promise(f => setTimeout(f, 0));
    for (const encore of [false, true]) {      /* encore : replacé pendant qu’on le lit, comme quand la vue ou la taille change */
    if (encore) H.placer();
    const nom = vue + ', ' + cas + (secours ? ', couché' : '') + (encore ? ', replacé' : '') + ' « ' + t[0].slice(0, 22) + '… »', l = H.el.querySelector('.qj-mot'), m = l.getBoundingClientRect();
    if (voit(l) < 0.6) { mal.push(nom + ' : le message ne se voit pas'); continue; }
    cases.push(Math.round(100 * m.bottom / innerHeight));
    if (m.left < 0 || m.top < 0 || m.right > innerWidth) mal.push(nom + ' : sort de l’écran');
    if (m.bottom > innerHeight * 0.36) mal.push(nom + ' : trop bas, ' + Math.round(100 * m.bottom / innerHeight) + ' %');
    if (l.scrollWidth > l.clientWidth + 1) mal.push(nom + ' : texte coupé');
    if (parseFloat(getComputedStyle(l).fontSize) < 14) mal.push(nom + ' : écrit trop petit');
    document.querySelectorAll('#sim-plein .sim-rond, #sim-plein .sim-pedale, #sim-plein .sim-manche, #sim-plein .qj-cap, #sim-plein .qj-bloc').forEach(e => {
      const r = e.getBoundingClientRect(), w = Math.min(m.right, r.right) - Math.max(m.left, r.left), h = Math.min(m.bottom, r.bottom) - Math.max(m.top, r.top);
      if (r.width < 4 || w <= 2 || h <= 2 || voit(e) < 0.35) return;
      const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;      /* un bouton rond n’a pas de coins */
      if (e.classList.contains('sim-rond') && Math.hypot(Math.max(m.left - x, 0, x - m.right), Math.max(m.top - y, 0, y - m.bottom)) >= r.width / 2 - 1) return;
      mal.push(nom + ' : couvre ' + (e.dataset.id ? 'bouton ' + e.dataset.id : e.className) + ' ' + Math.round(w) + ' × ' + Math.round(h));
    });
    }
  }
  /* les boutons entre eux, la carte de l’objectif (vide, et sous la plus longue consigne), et le bloc de la machine, en bas ou, dans l’œil du pilote, au-dessus du pouce de direction : personne sur personne ; assez grands pour un pouce ganté */
  for (const oeil of ['chiffres', true, false]) for (const cas of ['mission', 'rien']) {
    compteur(oeil === 'chiffres'); E.oeil = !!oeil; E.titre = CAS[cas][0]; E.etape = CAS[cas][1]; E.cible = CAS[cas][2]; E.chrono = CAS[cas][3]; for (let i = 0; i < 4; i++) H.image(0.1);
    const vus = [...document.querySelectorAll('#sim-plein .sim-rond, #sim-plein .sim-pedale, #sim-plein .qj-bloc, #sim-plein .qj-cap')].filter(e => voit(e) > 0.35 && e.getBoundingClientRect().width > 4);
    vus.forEach((a, i) => {
      const r = a.getBoundingClientRect(); if (a.classList.contains('sim-rond') && r.width < 47.5) mal.push('bouton ' + a.dataset.id + ' trop petit : ' + Math.round(r.width));
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) mal.push((a.dataset.id || a.className) + ' dépasse de l’écran');
      vus.slice(i + 1).forEach(b => {
        const s = b.getBoundingClientRect(), w = Math.min(r.right, s.right) - Math.max(r.left, s.left), h = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top); if (w <= 2 || h <= 2) return;
        const rond = e => e.classList.contains('sim-rond'), d = Math.hypot((r.left + r.right - s.left - s.right) / 2, (r.top + r.bottom - s.top - s.bottom) / 2);
        if (rond(a) && rond(b) && d >= (r.width + s.width) / 2 - 2) return;
        mal.push((oeil ? 'dans l’œil, ' : '') + (a.dataset.id || a.className) + ' sur ' + (b.dataset.id || b.className) + ' ' + Math.round(w) + ' × ' + Math.round(h));
      });
    });
  }
  fige.remove(); return { mal, bas: Math.max(...cases), n: cases.length };
}

(async () => {
  const debut = Date.now();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  p.setDefaultTimeout(240000);
  p.on('crash', () => { console.error('FATAL la page est tombée (mémoire de la machine ?)'); process.exit(1); });
  p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console: ' + m.text().slice(0, 300)); } });
  await p.addInitScript(() => { delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen; });      /* comme sur l’iPhone ; et la fenêtre garde le droit de changer de taille */
  await p.route(/open-meteo\.com/, r => r.abort());
  /* rien ne se dessine : le moteur 3D, tout juste chargé (et pesé par le chargeur : on ne touche pas au fichier), reçoit un rendu muet */
  await p.addInitScript(() => {
    let T, W; const muet = C => function (o) { const r = new C(o); r.render = () => {}; r.compile = () => new Set(); r.compileAsync = () => Promise.resolve(); return r; };
    Object.defineProperty(window, 'THREE', { configurable: true, get: () => T, set: v => { T = v; Object.defineProperty(v, 'WebGLRenderer', { configurable: true, enumerable: true, get: () => W, set: C => { W = muet(C); } }); } });
  });
  const doigt = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: 0, radiusX: 8, radiusY: 8, force: 1 })) });
  const tape = async (sel, n, pause) => { const b = await p.locator(sel).first().boundingBox(), q = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; for (let i = 0; i < n; i++) { await doigt('touchStart', [q]); await attends(35); await doigt('touchEnd', []); await attends(pause || 70); } };
  const bouton = id => '.sim-cmd [data-id="' + id + '"]';
  const remet = () => p.evaluate(() => { GG.sim.test.jeu().H.neuf(); Object.assign(window.GUET, { vus: [], bas: 0, tremble: 0 }); });
  const guet = () => p.evaluate(() => Object.assign({}, window.GUET));
  const image = async nom => { if (process.env.GG_CAPTURES) await p.screenshot({ path: path.join(process.env.GG_CAPTURES, 'msg-quad-' + nom + '.png') }); };
  const roule = v => p.evaluate(v => { GG.sim.test.commander(v ? (dt, j, m) => { const S = GG.sim.test.jeu().S, r = S.pistePres(m.x, m.z, 60, {}); let a = 0; if (r) { const k = Math.cos((r.cap - m.cap) * Math.PI / 180) < 0 ? -1 : 1, q = S.surPiste(r.piste, r.s + k * (4 + Math.abs(m.vitesse) * 0.7), {}); if (q) { a = Math.atan2(q.x - m.x, m.z - q.z) * 180 / Math.PI - m.cap; a = ((a + 540) % 360) - 180; } } return { direction: Math.max(-1, Math.min(1, a / 25)), gaz: m.vitesse < v ? 0.7 : 0.1, freins: m.vitesse > v + 1.5 ? 0.4 : 0 }; } : (dt, j, m) => ({ direction: 0, gaz: 0, freins: Math.abs(m.vitesse) > 0.2 ? 0.7 : 0 })); }, v);

  await p.goto(URL);
  await p.evaluate(() => localStorage.setItem('gg-quad', JSON.stringify({ m: { 'premiers-tours': { e: [1, 1, 1] }, 'quatre-roues': { e: [1, 1, 1] } }, sorties: 3, reglages: { qualite: 'eco', commande: 'doigt', aide: 'assiste' }, vus: { 'suite-non': 1, 'prise-en-main': 1, pedales: 1, reculer: 1, roue: 1, ponts: 1 }, libre: { carte: 'barnabe', vehicule: 'sanglier', depart: 'lune', heure: 11 } })));
  await p.click('.game-tile[data-g="quad"]'); await p.click('[data-a="onglet"][data-v="libre"]');
  await attends(450); await p.click('[data-a="balade"]');      /* le menu ignore un toucher arrivé moins d’un tiers de seconde après un changement de page : le doigt qui rebondit */
  await p.waitForFunction(() => document.querySelector('[data-a="telecharger"], [data-a="partir-pret"]') || document.getElementById('sim-plein'));
  await attends(450); if (await p.locator('[data-a="telecharger"]').count()) { await p.click('[data-a="telecharger"]'); await p.waitForFunction(() => document.querySelector('[data-a="partir-pret"]') || document.getElementById('sim-plein')); }
  await attends(450); if (await p.locator('[data-a="partir-pret"]').count()) await p.click('[data-a="partir-pret"]');
  await p.waitForFunction(() => window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat() && GG.sim.test.etat().phase === 'route', null, { timeout: 420000 }).catch(async x => {
    console.log('  la partie ne s’ouvre pas ; à l’écran : ' + await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)).catch(() => 'rien, la page est perdue')); throw x;
  });
  await p.evaluate(guetteur); await attends(500);

  let g, q;
  if (process.env.GG_SEUL !== 'place') {
    console.log('--- Les mains : pédales, clavier, manette ---');
    /* on lit les ordres des mains, puis on les remplace : la machine reste où elle est */
    await p.evaluate(() => { GG.sim.test.jeu().C.passer('2rm'); GG.sim.test.commander((dt, j) => { window.MAINS = { gaz: j.gaz, freins: j.freins, mode: j.mode, gamme: j.gamme }; return { direction: 0, gaz: 0, freins: 0 }; }); });      /* sans frein : tenu à l’arrêt, il engage la marche arrière */
    const mains = () => p.evaluate(() => Object.assign({}, window.MAINS));
    const pedale = await p.locator('.sim-pedale.gaz').boundingBox(), ou = k => [{ x: pedale.x + pedale.width / 2, y: pedale.y + pedale.height * (1 - k) }], doses = [];
    await doigt('touchStart', ou(0.5)); await attends(400); doses.push(await mains()); await doigt('touchMove', ou(0.95)); await attends(400); doses.push(await mains());
    q = await p.evaluate(() => [...document.querySelectorAll('.sim-pedale.gaz *')].map(e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.position === 'absolute' && s.backgroundImage !== 'none' ? Math.round(100 * r.height / e.parentNode.getBoundingClientRect().height) : 0; }).filter(v => v));
    await doigt('touchMove', ou(0.04)); await attends(400); doses.push(await mains()); await doigt('touchEnd', []); await attends(400); doses.push(await mains());
    check('la hauteur du pouce dose les gaz : au milieu, à fond, un filet, puis plus rien', doses[0].gaz > 0.45 && doses[0].gaz < 0.65 && doses[1].gaz > 0.98 && doses[2].gaz > 0.03 && doses[2].gaz < 0.1 && doses[3].gaz === 0 && !doses[1].freins, doses);
    check('… une seule réserve se dessine dans la pédale, pleine quand on est à fond', q.length === 1 && q[0] > 95, q);
    const touche = async (k, n) => { for (let i = 0; i < (n || 1); i++) { await p.keyboard.press(k); await attends(160); } return mains(); };
    const cl = [await touche('v'), await touche('v'), await touche('Shift+V'), await touche('Shift+V'), await touche('g'), await touche('g')].map(m => m.mode + ' ' + m.gamme);
    check('au clavier : V passe les roues motrices, Maj le ramène, G change la gamme', cl.join() === '4rm H,bloque H,4rm H,2rm H,2rm L,2rm H', cl);
    await p.keyboard.down('ArrowUp'); await attends(500); q = await mains(); await p.keyboard.up('ArrowUp'); await attends(300);
    check('… la flèche du haut accélère, et relâche', q.gaz > 0.9 && (await mains()).gaz === 0, q);
    await p.evaluate(() => { const b = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })), g = { connected: true, axes: [0, 0, 0, 0], buttons: b }; window.MANETTE = b; navigator.getGamepads = () => [g]; dispatchEvent(new Event('gamepadconnected')); });
    const presse = async (n, v) => { await p.evaluate(([n, v]) => { MANETTE[n].pressed = v > 0; MANETTE[n].value = v; }, [n, v]); await attends(180); return mains(); }, pad = [];
    for (const n of [12, 13, 2, 2]) { pad.push(await presse(n, 1)); await presse(n, 0); }
    q = await presse(7, 0.5); await presse(7, 0);
    check('à la manette : la croix pour les roues motrices, X pour la gamme, la gâchette dose', pad.map(m => m.mode + ' ' + m.gamme).join() === '4rm H,2rm H,2rm L,2rm H' && q.gaz > 0.4 && q.gaz < 0.6, { pad, q });
    await p.evaluate(() => { navigator.getGamepads = () => []; }); await attends(200);
    if (process.env.GG_SEUL === 'mains') { await browser.close(); console.log(failures ? failures + ' ÉCHEC(S)' : '\nLes mains du quad : OK.'); process.exit(failures ? 1 : 0); }

    console.log('--- Marteler chaque bouton ---');
    await roule(6.5); await p.waitForFunction(() => GG.sim.test.etat().vitesse > 3.5);
    await remet(); await tape(bouton('gamme'), 9); g = await guet(); await image('gamme');
    check('neuf appuis sur la gamme, en roulant : un seul message, une seule fois', g.vus.filter(t => /Gamme/.test(t)).length === 1 && g.lignes === 1, g);
    check('… tout en haut : jamais au milieu de l’image', g.bas > 0 && g.bas < 0.26, g.bas);
    check('… et c’est le bouton qui dit non, à chaque fois', g.tremble >= 8, g.tremble);
    q = await p.evaluate(() => { const b = document.querySelector('.sim-cmd [data-id="gamme"]'); return { gamme: GG.sim.test.jeu().C.joueur.gamme, pale: b.classList.contains('bute'), dit: b.getAttribute('aria-disabled') }; });
    check('… le bouton est pâle, et la gamme n’a pas changé', q.gamme === 'H' && q.pale && q.dit === 'true', q);
    for (const vue of ['poursuite', 'pilote', 'franchir']) {
      await p.evaluate(v => GG.sim.test.camera(v), vue); await attends(250);
      const l = await p.evaluate(() => [...document.querySelectorAll('.sim-cmd .sim-rond')].filter(b => b.getBoundingClientRect().width && getComputedStyle(b).visibility !== 'hidden' && !b.classList.contains('cache') && !/pause|camera/.test(b.dataset.id)).map(b => b.dataset.id));
      for (const id of l) {
        await remet(); await tape(bouton(id), 7, 45); await attends(150); g = await guet();
        /* un bouton qui change vraiment d’état dit chaque fois le nouvel état : jamais deux fois de suite le même, et le dernier est le vrai */
        const suite = g.vus.some((t, i) => i && t === g.vus[i - 1]), refus = g.vus.filter(t => /arrêtez-vous|seulement/.test(t)), vrai = id !== 'mode' || await p.evaluate(() => ({ '2rm': 'Deux roues motrices', '4rm': 'Quatre roues motrices', bloque: 'Différentiels bloqués' })[GG.sim.test.jeu().C.joueur.mode] === GG.sim.test.jeu().H.dit());
        if (suite || new Set(refus).size !== refus.length || g.lignes > 1 || g.bas > 0.3 || !vrai) check(vue + ', ' + id + ' martelé', false, g);
      }
      check('vue « ' + vue + ' » : ' + l.length + ' boutons martelés, jamais un refus répété, jamais deux lignes, rien au milieu', l.length >= 2, l);
    }
    await p.evaluate(() => GG.sim.test.camera('poursuite')); await attends(250); await remet(); await tape(bouton('camera'), 7, 45); await attends(120); g = await guet();
    q = await p.evaluate(() => ({ vue: GG.sim.test.camera(), dit: GG.sim.test.jeu().H.dit() }));
    check('changer de vue sept fois : à la fin, le nom est celui de la vue', { poursuite: 'Vue de poursuite', pilote: 'Vue du pilote', franchir: 'Vue près des roues' }[q.vue] === q.dit && g.vus.length === 7, Object.assign(q, g));

    console.log('--- Trop vite pour bloquer ---');
    await p.evaluate(() => { const P = GG.sim.test.jeu(); GG.sim.test.camera('poursuite'); P.C.passer('4rm'); const f = GG.sim.quadPhysique.replacer, v = P.moi.v; f(v, { x: v.x, z: v.z, cap: v.cap, vitesse: 10.5 }); GG.sim.test.commander(() => ({ direction: 0, gaz: 0.9, freins: 0 })); });
    await remet(); await tape(bouton('mode'), 5, 45); g = await guet(); q = await p.evaluate(() => [GG.sim.test.jeu().C.joueur.mode, GG.sim.test.etat().vitesse]);
    check('BLOC au-dessus de 30 km/h : refusé, dit une fois, le bouton secoue la tête', q[1] > 8.33 && q[0] === '4rm' && g.vus.filter(t => /30\skm/.test(t)).length === 1 && g.tremble >= 4, { q, g });
    await roule(0); await p.waitForFunction(() => Math.abs(GG.sim.test.etat().vitesse) < 0.6); await remet(); await tape(bouton('mode'), 1, 200); g = await guet();
    check('à l’arrêt, il obéit : « Différentiels bloqués », et le refus ne revient pas', g.vus.join() === 'Différentiels bloqués' && await p.evaluate(() => GG.sim.test.jeu().C.joueur.mode) === 'bloque', g);
    await remet(); const m = await p.locator(bouton('mode')).boundingBox(); await doigt('touchStart', [{ x: m.x + m.width / 2, y: m.y + m.height / 2 }]); await attends(1300); await doigt('touchEnd', []); await attends(250); g = await guet();
    check('appui long : retour en deux roues motrices, dit une fois', g.vus.join() === 'Deux roues motrices' && await p.evaluate(() => GG.sim.test.jeu().C.joueur.mode) === '2rm', g);
    await tape(bouton('mode'), 1, 250);

    console.log('--- À l’arrêt : la gamme obéit ---');
    await remet(); await tape(bouton('gamme'), 1, 300); g = await guet(); await image('courte');
    check('gamme courte : engagée, dite une fois', g.vus.length === 1 && /courte/.test(g.vus[0]) && await p.evaluate(() => GG.sim.test.jeu().C.joueur.gamme) === 'L', g);
    await tape(bouton('gamme'), 1, 300);

    console.log('--- Les conseils, et ce qu’ils disent de toucher ---');
    /* le conseil est imposé à la machine ; tout le reste est la vraie partie */
    await p.evaluate(() => { const QP = GG.sim.quadPhysique, vrai = QP.aider; QP.aider = function (v) { const r = vrai.apply(this, arguments); if (window.IMPOSE !== undefined && v === GG.sim.test.jeu().moi.v) { v.conseil = window.IMPOSE; v.bute = ''; } return r; }; });
    const impose = c => p.evaluate(c => { window.IMPOSE = c; }, c), bat = id => p.evaluate(id => document.querySelector('#sim-plein [data-id="' + id + '"], #sim-plein .sim-pedale.' + id).classList.contains('bat'), id), dit = () => p.evaluate(() => GG.sim.test.jeu().H.dit());
    await p.evaluate(() => { const P = GG.sim.test.jeu(); P.C.passer('4rm'); GG.sim.quadPhysique.replacer(P.moi.v, { x: P.moi.v.x, z: P.moi.v.z, cap: P.moi.v.cap, vitesse: 0 }); }); await roule(3.5); await p.waitForFunction(() => GG.sim.test.etat().vitesse > 2.4);
    await remet(); await impose('2rm'); await p.waitForFunction(() => /2RM suffit/.test(GG.sim.test.jeu().H.dit())); q = [await bat('mode')]; await tape(bouton('mode'), 1, 200); q.push(await p.evaluate(() => GG.sim.test.jeu().C.joueur.mode), await dit());
    check('« 2RM suffit », le bouton bat, on le touche : 2RM, et pas BLOC ; c’est dit aussitôt', q[0] && q[1] === '2rm' && /^Deux roues/.test(q[2]), q);
    await impose(null); await attends(400); await remet(); await impose('recule'); await p.waitForFunction(() => /Reculez/.test(GG.sim.test.jeu().H.dit())); q = [await bat('frein')]; await tape(bouton('gamme'), 1, 120); q.push(await dit());
    check('« Reculez » : la pédale de frein bat ; et la raison d’un refus passe devant le conseil, sans attendre', q[0] && /^Gamme/.test(q[1]), q);
    await impose('profond'); await attends(500); await remet(); await p.waitForFunction(() => /Trop profond/.test(GG.sim.test.jeu().H.dit())); check('« Trop profond : reculez » : la même pédale bat', await bat('frein'));
    await impose('avance'); await attends(500); await remet(); await p.waitForFunction(() => /derrière vous.*avancez/.test(GG.sim.test.jeu().H.dit())); check('quelque chose dans le dos, en reculant : « avancez », et c’est la pédale des gaz qui bat', await bat('gaz') && !await bat('frein'));
    await impose(null); await attends(400); check('… et plus rien ne bat quand c’est fini', !await bat('frein') && !await bat('mode') && !await bat('gaz'));
    /* planté trois fois au même endroit : la troisième, on ne répète pas « reculez », « Repartir » bat. La machine est clouée sur place (vitesse 0), puis rendue (2 m/s) */
    await p.evaluate(() => { const P = GG.sim.test.jeu(), QP = GG.sim.quadPhysique, vrai = QP.pas; QP.pas = function (v) { if (window.CLOUE !== undefined && v === P.moi.v) { v.vitesse = window.CLOUE; v.evenements.length = 0; return v; } return vrai.apply(this, arguments); }; GG.sim.test.commander(() => ({ direction: 0, gaz: 0.8, freins: 0 })); });
    q = []; for (let k = 0; k < 3; k++) { await p.evaluate(() => { window.CLOUE = 0; window.IMPOSE = 'recule'; }); await attends(2300); q.push(await dit(), await bat('redresser')); await p.evaluate(() => { window.CLOUE = 2; window.IMPOSE = null; }); await attends(2200); }
    check('planté trois fois au même endroit : deux fois « Reculez », puis « Repartir » bat', /^Reculez/.test(q[0]) && !q[1] && /^Reculez/.test(q[2]) && !q[3] && /^Rien n’y fait/.test(q[4]) && q[5], q); 
    /* et « Repartir » ne la repose pas quatre mètres plus loin, dans le même piège, mais bien avant, ou sur le chemin */
    q = await p.evaluate(async () => {
      const P = GG.sim.test.jeu(), v = P.moi.v, jusqua = async (f, ms) => { const t = performance.now(); while (!f() && performance.now() - t < ms) await new Promise(r => setTimeout(r, 40)); return f(); };
      window.CLOUE = 0; window.IMPOSE = 'recule'; const o = [await jusqua(() => P.secours, 9000)], x = v.x, z = v.z; P.redresser(); await jusqua(() => Math.hypot(v.x - x, v.z - z) > 1 && !P.fige, 9000); o.push(+Math.hypot(v.x - x, v.z - z).toFixed(1)); return o;
    });
    check('« Repartir », la troisième fois au même endroit : loin du piège  (' + q[1] + ' m)', q[0] && q[1] > 7.5, q); await p.evaluate(() => { delete window.CLOUE; delete window.IMPOSE; }); await roule(3.5); await attends(600);
    /* la machine engage ses ponts d'elle-même : le bouton dit le même mot que le tableau, dans un anneau en pointillé ; le toucher, c'est garder ce qu'elle a choisi */
    await p.evaluate(() => { const P = GG.sim.test.jeu(), QP = GG.sim.quadPhysique, vrai = QP.pas; P.C.passer('2rm'); QP.pas = function (v) { const r = vrai.apply(this, arguments); if (window.SEULE && v === P.moi.v) { v.transmission.auto = true; v.transmission.mode = window.SEULE; } return r; }; window.SEULE = '4rm'; });
    const mots = () => p.evaluate(() => { const b = document.querySelector('.sim-cmd [data-id="mode"]'); return [b.textContent.trim(), document.querySelector('.qj-boite small').textContent, b.classList.contains('seul'), getComputedStyle(b).borderTopStyle]; });
    await attends(400); q = [await mots()]; await p.evaluate(() => { window.SEULE = 'bloque'; }); await attends(400); q.push(await mots()); await p.evaluate(() => { window.SEULE = '4rm'; }); await attends(300); await tape(bouton('mode'), 1, 250); await p.evaluate(() => { window.SEULE = ''; }); await attends(400); q.push(await mots(), await p.evaluate(() => GG.sim.test.jeu().C.joueur.mode));
    check('la machine passe seule en 4RM, puis en BLOC : le bouton dit le même mot que le tableau, cerclé de pointillés ; le toucher, c’est garder', q[0].join() === '4RM,4RM,true,dashed' && q[1].join() === 'BLOC,BLOC,true,dashed' && q[2][0] === '4RM' && !q[2][2] && q[3] === '4rm', q);
    /* l’appui long, quand la machine a engagé ses ponts d’elle-même : l’ordre est déjà 2RM, rien ne change, et l’on dit quand elle les rendra */
    await p.evaluate(() => { GG.sim.test.jeu().C.passer('2rm'); window.SEULE = '4rm'; }); await attends(400); await remet(); const la = await p.locator(bouton('mode')).boundingBox(); await doigt('touchStart', [{ x: la.x + la.width / 2, y: la.y + la.height / 2 }]); await attends(1300); await doigt('touchEnd', []); await attends(250); g = await guet();
    check('appui long pendant qu’elle a engagé ses ponts seule : on dit quand elle les rendra', g.vus.join() === 'Lancée, elle repassera en 2RM' && await p.evaluate(() => GG.sim.test.jeu().C.joueur.mode) === '2rm', g); await p.evaluate(() => { window.SEULE = ''; });
    /* le moteur noyé, et pas de treuil : jusqu’à cinquante secondes sans un mot ; c’est « Repartir » qui bat */
    await p.evaluate(() => { const P = GG.sim.test.jeu(), QP = GG.sim.quadPhysique, vrai = QP.pas; window.IMPOSE = null; QP.pas = function (v) { const n = window.NOYE && v === P.moi.v; if (n) v._s.vivant = false; const r = vrai.apply(this, arguments); if (n) { v.moteur.marche = false; v.eau.profondeur = 0.6; } return r; }; window.NOYE = true; GG.sim.test.commander(() => ({ direction: 0, gaz: 0.8, freins: 0 })); });
    await remet(); q = await p.waitForFunction(() => /^Rien n’y fait/.test(GG.sim.test.jeu().H.dit()), null, { timeout: 20000 }).then(() => true, () => false); q = [q, await bat('redresser'), await dit()];
    check('moteur noyé, sans treuil : « Repartir » bat, et on le dit', q[0] && q[1] && /Repartir/.test(q[2]), q);
    await p.evaluate(() => { window.NOYE = false; delete window.IMPOSE; }); await roule(2.5); await p.waitForFunction(() => GG.sim.test.etat().vitesse > 1.5, null, { timeout: 60000 }).catch(() => {});
    /* la flèche se lit depuis le guidon : la même dans toutes les vues, et même quand la caméra s’est mise de trois quarts */
    await roule(0); await p.waitForFunction(() => Math.abs(GG.sim.test.etat().vitesse) < 0.3); q = [];
    for (const vue of ['poursuite', 'franchir', 'pilote']) { await p.evaluate(v => GG.sim.test.camera(v), vue); await attends(900); q.push(await p.evaluate(() => { const P = GG.sim.test.jeu(), v = P.moi.v, c = P.balade.vise, rond = a => { a *= 180 / Math.PI; return ((a % 360) + 540) % 360 - 180; }; return [rond(P.H.fleche), rond(Math.atan2(c.x - v.x, v.z - c.z) - v.cap * Math.PI / 180), rond(P.K.azimut - v.cap * Math.PI / 180)].map(Math.round); })); }
    check('la flèche dit de combien braquer, dans les trois vues', q.every(a => Math.abs(a[0] - a[1]) <= 1), q); await p.evaluate(() => GG.sim.test.camera('poursuite'));

    console.log('--- Un câble qui tire pour rien ---');
    /* le nez contre un tronc, le crochet dans l’arbre de derrière : on tient « Tenir », rien ne vient */
    q = await p.evaluate(async () => {
      const P = GG.sim.test.jeu(), S = P.S, v = P.moi.v, L = []; let t = null;
      /* près du hameau, au bord du bois : le plateau de la Lune n’a pas d’arbre */
      for (let r = 0; r < 90 && !t; r += 7) for (let a = 0; a < 360 && !t; a += 12) { const n = S.troncs(S.x0 + 1770 + r * Math.sin(a), S.z0 + 1272 + r * Math.cos(a), 4, L); for (let i = 0; i < n && !t; i++) if (L[i].r > 0.11) t = Object.assign({}, L[i]); }
      if (!t) return null; let ou = null; for (let c = 0; c < 360 && !ou; c += 15) { const s = Math.sin(c * Math.PI / 180), k = -Math.cos(c * Math.PI / 180), x = t.x - s * (t.r + 1.25), z = t.z - k * (t.r + 1.25), pente = Math.abs(S.base(t.x, t.z) - S.base(x - s * 2, z - k * 2)); if (pente < 0.5 && S.troncs(x - s * 0.8, z - k * 0.8, 1, L) === 0) ou = { x, z, cap: c }; }
      if (!ou) return null; await GG.sim.test.aller(ou.x, ou.z, ou.cap); GG.sim.quadPhysique.accrocher(P.moi.v, { x: t.x + 1.2 * Math.sin(ou.cap * Math.PI / 180), y: S.base(t.x, t.z) + 0.5, z: t.z - 1.2 * Math.cos(ou.cap * Math.PI / 180) });
      GG.sim.test.commander(() => ({ direction: 0, gaz: 0, freins: 0, treuil: 1 })); return ou;
    });
    if (q) {
      await remet(); const vain = await p.waitForFunction(() => /Le câble n’y fait rien/.test(GG.sim.test.jeu().H.dit()), null, { timeout: 20000 }).then(() => true, () => false);
      q = await p.evaluate(() => [document.querySelector('.sim-cmd [data-id="treuil"]').textContent.trim(), !document.querySelector('.sim-cmd [data-id="redresser"]').classList.contains('cache'), !!GG.sim.test.jeu().moi.v.treuil]).then(async l => l.concat(await bat('treuil')));
      await image('cable'); await p.evaluate(() => GG.sim.test.commander(() => ({ direction: 0, gaz: 0, freins: 0 }))); await tape(bouton('treuil'), 1, 300); q.push(await p.evaluate(() => !!GG.sim.test.jeu().moi.v.treuil), await dit());
      check('on le dit, le bouton devient « Décrocher » et bat, « Repartir » est là ; un toucher, et le câble est rendu', vain && q[0] === 'Décrocher' && q[1] && q[2] && q[3] && !q[4] && !/câble/.test(q[5]), [vain].concat(q));
    } else check('un arbre pour l’essai du câble', false);

    console.log('--- Couché ---');
    /* assistée, elle se rattrape souvent : on la jette de plus en plus fort */
    q = false; for (let i = 0; i < 6 && !q; i++) { await p.evaluate(k => { const P = GG.sim.test.jeu(), S = P.moi.v._s; S.vy = 4.2 + 0.3 * k; S.wz = 3.9 + 0.7 * k; }, i); await remet(); q = await p.waitForFunction(() => GG.sim.test.jeu().secours, null, { timeout: 6000 }).then(() => true, () => false); } await attends(300);
    if (q) {
      g = await guet(); await image('couche');
      check('couché : « remettez-vous sur vos roues » une fois, et le bouton est là', g.vus.filter(t => /Couché/.test(t)).length === 1 && await p.evaluate(() => !document.querySelector('.sim-cmd [data-id="redresser"]').classList.contains('cache')), g);
      /* ensuite, et tant qu’il est à terre, une seule chose à lire : le bouton à toucher. Et pas d’autre bouton pour s’y tromper */
      await p.waitForFunction(() => /^Touchez/.test(GG.sim.test.jeu().H.dit()), null, { timeout: 12000 }).catch(() => {}); await attends(2500);
      q = await p.evaluate(() => [GG.sim.test.jeu().H.dit().replace(/\u00a0/g, ' '), document.querySelector('.sim-cmd [data-id="redresser"]').textContent.trim(), document.querySelector('.sim-cmd [data-id="redresser"]').classList.contains('bat'), !['pousser', 'treuil'].some(id => { const b = document.querySelector('.sim-cmd [data-id="' + id + '"]'); return b && !b.classList.contains('cache') && b.getBoundingClientRect().width > 4; })]);
      check('à terre, une seule chose à lire, et elle reste : le bouton à toucher, qui bat', (q[0] === 'Touchez « ' + q[1] + ' »') && q[2] && q[3], q);
      await tape(bouton('redresser'), 3, 60); await p.waitForFunction(() => !GG.sim.test.jeu().fige && GG.sim.test.jeu().moi.v.retourne === 0); await attends(600);
      check('trois appuis : une seule remise sur roues, et le texte s’en va', !/Couché|Touchez/.test(await p.evaluate(() => GG.sim.test.jeu().H.dit())), await guet());
    } else check('jetée sur le côté, elle finit par se coucher', false);
  }

  console.log('--- Qui passe avant qui ---');
  await p.evaluate(() => { GG.sim.test.geler(true); }); await attends(300);
  const r = await p.evaluate(regles);
  check('douze secondes à insister : un message, puis plus rien ; il revient quand on a laissé passer du temps', r.insiste.length === 3 && /^0 Gamme/.test(r.insiste[0]) && /—/.test(r.insiste[1]) && parseFloat(r.insiste[1]) < 3.5 && /^19.5 Gamme/.test(r.insiste[2]), r.insiste);
  check('deux nouvelles de suite : chacune a le temps d’être lue', /^0 Saut/.test(r.deux[0]) && /^1\.[1-3] Dévers/.test(r.deux[1]) && /—/.test(r.deux[2]), r.deux);
  check('une mauvaise nouvelle passe tout de suite, un refus ne la chasse pas, la suivante attend son tour', /^0\.2 Le moteur/.test(r.grave[1]) && /^2\.[2-4] Saut/.test(r.grave[2]) && r.grave.filter(t => /Gamme/.test(t)).length === 1, r.grave);
  check('dans la file, la mauvaise nouvelle garde sa place', /calé/.test(r.attente[0]) && /tasse/.test(r.attente[1]) && !r.attente.some(t => /Saut/.test(t)), r.attente);
  check('les vues : le dernier nom, toujours', r.vues.filter(t => !/—/.test(t)).length === 6 && /près des roues/.test(r.vues[5]), r.vues);
  check('la commande obéit : son refus s’efface, une mauvaise nouvelle reste', r.obei[0] && !r.obei[1] && /calé/.test(r.obei[2]), r.obei);
  check('une réponse chassée avant d’avoir été lue revient au prochain appui, une fois', r.chasse.filter(t => /BLOC/.test(t)).length === 2 && /^1\.8 BLOC/.test(r.chasse[2]), r.chasse);
  check('… chassée par le nom d’une vue : pareil', r.vue.filter(t => /BLOC/.test(t)).length === 2 && /^2 BLOC/.test(r.vue[2]), r.vue);
  check('deux boutons refusés, martelés l’un après l’autre : chaque raison se lit, puis plus rien', r.alterne.filter(t => /Gamme/.test(t)).length <= 2 && r.alterne.filter(t => /BLOC/.test(t)).length <= 2 && /BLOC/.test(r.alterne.join()) && /—/.test(r.alterne[r.alterne.length - 1]), r.alterne);
  check('un conseil attend son tour, et n’est pas dit deux fois de suite', /Saut/.test(r.aide[0]) && /^1\.[1-3] Ça patine/.test(r.aide[1]) && r.aide.filter(t => /patine/.test(t)).length === 1, r.aide);
  check('un conseil devenu faux pendant qu’il attendait n’arrive jamais', r.file.length === 2 && /calé/.test(r.file[0]) && !r.file[1], r.file);
  check('une pause ne mange pas la mauvaise nouvelle qui attendait', /calé/.test(r.pause[0]) && /tasse/.test(r.pause[1]) && r.pause.length === 3, r.pause);
  check('une autre commande obéit : ce refus-là reste ; un texte devenu faux s’en va, le suivant passe', /Gamme/.test(r.autre[0]) && !r.autre[1] && r.faux === 'Saut de 6 m', { a: r.autre, f: r.faux });
  check('le compte à rebours ne fait pas la queue', /^0\.5 3$/.test(r.compte[1]) && /^3\.5 Partez/.test(r.compte[4]), r.compte);
  await p.evaluate(() => { const H = GG.sim.test.jeu().H; H.neuf(); H.toast('Le moteur a calé', 'mal'); H.tait(/moteur/); }); await attends(600);
  check('un message parti ne reste pas dans la page : VoiceOver ne le lit plus', await p.evaluate(() => document.querySelector('.qj-mot').textContent) === '', await p.evaluate(() => document.querySelector('.qj-mot').textContent));
  check('un texte vide n’affiche rien', r.vide === '', r.vide);

  console.log('--- Sa place, à quatre tailles ---');
  for (const [l, h] of [[844, 390], [667, 375], [667, 331], [568, 320]]) {
    await p.setViewportSize({ width: l, height: h }); await p.waitForFunction(x => GG.sim.test.jeu().e.l === x, l); await attends(300);
    q = { mal: [], bas: 0 };
    for (const [penche, gaucher] of [[false, false], [true, false], [false, true], [true, true]]) {
      const r = await p.evaluate(place, [[['BLOC\u00a0: seulement sous 30 km/h', 'refus'], ['Couché\u00a0: remettez-vous sur vos roues', 'mal'], ['Un franchissement tout près\u00a0: suivez la flèche', 'long'], ['Le câble n’y fait rien\u00a0: touchez «\u00a0Décrocher\u00a0»', '']].concat(penche || gaucher ? [] : [['Le moteur a calé', 'mal']]), penche, gaucher]);
      q.bas = Math.max(q.bas, r.bas); q.mal.push(...r.mal.map(x => (penche ? 'en inclinant' : 'au doigt') + (gaucher ? ', gaucher : ' : ' : ') + x)); await image('place-' + l + (penche ? '-penche' : '') + (gaucher ? '-gaucher' : ''));
    }
    check(l + ' × ' + h + ' : au doigt et en inclinant, droitier et gaucher, dans les trois vues, en balade, en mission, au chrono, couché : la ligne ne couvre rien, ne sort pas, reste en haut (au plus bas ' + q.bas + ' %)', !q.mal.length, [q.mal.length].concat([...new Set(q.mal)].slice(0, 10)));
  }
  await browser.close();
  console.log(failures ? failures + ' ÉCHEC(S)' : '\nMessages du quad OK en ' + Math.round((Date.now() - debut) / 1000) + ' s.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
