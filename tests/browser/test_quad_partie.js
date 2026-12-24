/*
 * « Crampons » : ce qui ne doit jamais se perdre, dans un vrai navigateur, avec le vrai jeu et la vraie conduite. Une victoire que l’on quitte pendant le ralenti ; une image que
 * l’iPhone retire en pleine mission, en pleine sortie ou pendant le chargement ; « Repartir », « Dernière porte », « Chacun son tour » ; un doigt dont le lever ne vient jamais.
 * Puis ce que l’on lit : le carton de départ des 27 missions sur quatre iPhone couchés, encoche comprise, et chaque consigne dans la plus petite fiche.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_quad_partie.js [textes] [victoire] [sortie] [chargement] [tour] [repartir] [citerne]      sans rien : tout
 *
 * La partie est lancée comme le fait le menu (tests/browser/test_quad.js, lui, passe par le vrai menu), mais ne dessine pas : sans carte graphique, les nuanceurs prendraient des
 * minutes. Un conducteur simulé tient les commandes (tests/outils/pilote-quad.js).
 */
const path = require('path');
const { chromium } = require('playwright');
const URL = process.env.GG_URL || 'http://localhost:8642/index.html';
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e).slice(0, 900) : '')); }
}

/* dans la page : lancer une partie comme le menu, la conduire, couper son image */
function banc() {
  const B = window.B = { res: [], notes: [], regles: {}, barre: [], erreurs: [] }, dort = B.dort = ms => new Promise(f => setTimeout(f, ms));
  B.fiche = id => JSON.parse(JSON.stringify(GG.byId.quad.MISSIONS.find(m => m.id === id)));
  B.jeu = () => GG.sim.test && GG.sim.test.jeu ? GG.sim.test.jeu() : null;
  B.lancer = async c => {
    const f = c.mission ? B.fiche(c.mission) : null, L = c.libre || null, carte = f ? f.carte : L.carte, l = f ? [f.vehicule].concat(f.avec || []) : [L.vehicule];
    B.res = []; B.barre = []; B.erreur = null; if (f && !f.couleur) f.couleur = '#c8321e'; if (L && !L.couleur) L.couleur = '#c8321e';
    await GG.sim.charge.scripts(['inclinaison', 'ecran', 'commandes']);
    if (!B.garde) { B.garde = true; const ouvre = GG.sim.ecran.ouvrir; GG.sim.ecran.ouvrir = function () { const e = ouvre.apply(this, arguments), ch = e.chargement; B.e = e; e.chargement = function (p, t) { B.barre.push(t || ''); return ch.apply(e, arguments); }; return e; }; }
    GG.sim.reglages = {}; GG.sim.ecran.preparer({ titre: f ? f.nom : 'Sortie libre', sousTitre: '', astuces: ['Un essai'], surAnnuler: () => { B.annule = true; } });
    const donnees = await GG.sim.charge.jeu('quad', {}), paquets = await GG.sim.quadCharge.jeu({ carte, vehicules: l.filter((v, i) => l.indexOf(v) === i), suite: false });
    const r = { commande: 'doigt', inclinaison: false, sensibilite: 1, aide: 'assiste', boite: 'auto', posture: 'auto', qualite: 'eco', vue: 'auto', gaucher: false, son: 0, musique: 0, vibre: false, vus: { pedales: 1, reculer: 1, 'prise-en-main': 1, roue: 1 } };
    try {
      await GG.sim.quadJeu.lancer({ mission: c.mission || null, fiche: f, libre: L, tour: c.tour || null, reglages: r, donnees, paquets, accord: null, fantome: '', franchis: c.franchis || '', connue: !!c.connue, qualite: 'eco', echelleFixe: 0.5,
        noter: x => { B.notes.push(JSON.parse(JSON.stringify(x))); return { etoiles: 0, gagnees: 0, record: false, suivante: null }; }, regler: (k, v) => { B.regles[k] = v; }, surFin: x => { B.res.push(JSON.parse(JSON.stringify(x))); } });
    } catch (x) { B.erreur = String(x && x.code || x); }
    return B.erreur;
  };
  B.attendre = async (fn, s) => { const t = performance.now(); while (performance.now() - t < s * 1000) { if (fn()) return true; await dort(50); } return false; };
  /* le conducteur simulé tient les commandes jusqu’à ce que fin() soit vrai ; l’horloge est à nous. Rend les secondes de jeu passées */
  B.conduire = async (fin, s, geste) => {
    const P = B.jeu(), pi = new PiloteQuad(P.M, P.S, P.moi.v); let k = 0; GG.sim.test.geler(true);
    GG.sim.test.commander(dt => { const j = pi.agir(dt); return geste ? Object.assign({}, j, geste) : j; });
    for (; k < s * 60 && B.jeu() === P && !fin(P); k++) { P.avance(1 / 60, 1e9); if (k % 12 === 0) P.dessiner(0.2); if (k % 40 === 0) await dort(0); }
    if (B.jeu() === P) { GG.sim.test.commander(null); GG.sim.test.geler(false); P.dessiner(0.1); } return k / 60;
  };
  B.releve = P => { const M = P.M, v = P.moi.v; return { phase: P.phase, passage: M ? M.passage : 0, etape: M ? M.etape : 0, temps: M ? +M.temps.toFixed(1) : 0, penalites: M ? M.penalites : 0, manquees: M && M.n ? M.n.manquees : 0, mode: P.C.joueur.mode, gamme: P.C.joueur.gamme, x: +v.x.toFixed(1), z: +v.z.toFixed(1), distance: P.balade ? Math.round(P.balade.distance) : 0, carton: !!P.panneau }; };
  B.touche = t => { const b = [...document.querySelectorAll('#sim-plein button')].filter(q => q.offsetParent && t.test(q.textContent)); if (b[0]) b[0].click(); return b.length; };
  /* deux secondes de jeu, image par image : tout ce qu’un endroit de l’écran a affiché, et combien d’images */
  B.lit = s => { const P = B.jeu(), q = document.querySelector('#sim-plein ' + s), t = {}; GG.sim.test.geler(true); for (let k = 0; k < 120; k++) { P.dessiner(1 / 60); t[q.textContent] = (t[q.textContent] || 0) + 1; } GG.sim.test.geler(false); return t; };
  B.textes = s => [...document.querySelectorAll('#sim-plein ' + s)].filter(q => q.offsetParent).map(q => q.textContent.replace(/\s+/g, ' ').trim());
  /* ce que fait iOS quand la mémoire manque : l’image s’en va. On touche le bouton du panneau, et l’on attend la suite */
  B.couper = async bouton => {
    const P = B.jeu(), e = B.e; e.renderer.getContext().getExtension('WEBGL_lose_context').loseContext();
    if (!await B.attendre(() => B.textes('button').some(t => bouton.test(t)), 30)) return { rate: 'pas de bouton', vus: B.textes('button') };
    const dit = B.textes('.sim-panneau').join(' | '); B.touche(bouton);
    const ok = await B.attendre(() => { const Q = B.jeu(); return Q && Q !== P && /route|expose/.test(Q.phase); }, 400); return { dit, rate: ok ? '' : 'rien ne revient' };
  };
}

/* dans la page : le carton de départ de chaque mission, sans la relancer : le carton ne lit que la fiche, la machine et les consignes */
function cartons() {
  const P = B.jeu(), G = { fiche: P.fiche, M: P.M, F: P.F, tour: P.tour, or: P.etoilesTemps }, D = GG.sim.quadMissions.DEFS, V = GG.sim.quadPhysique.VEHICULES, mal = []; let n = 0;
  const fige = document.head.appendChild(document.createElement('style')); fige.textContent = '#sim-plein *, #sim-plein *::before, #sim-plein *::after { transition: none !important; animation: none !important; }';
  GG.byId.quad.MISSIONS.forEach(m => {
    const d = D[m.id]; P.fiche = m; P.F = V[m.vehicule]; P.M = { etapes: d.etapes.map(e => ({ texte: typeof e === 'string' ? e : e.t || e.texte })), genre: d.genre || m.chapitre, passages: [] }; P.etoilesTemps = 'À battre\u00a0: 12:34';
    if (P.panneau) { P.panneau.fermer(); P.panneau = null; } P.exposer(); n++;
    const c = P.panneau.el.querySelector('.qj-carte'), q = c.querySelector('.corps'), r = c.getBoundingClientRect(), b = c.querySelector('button').getBoundingClientRect();
    if (q.scrollHeight > q.clientHeight + 1) mal.push(m.id + ' : le carton défile, ' + (q.scrollHeight - q.clientHeight) + ' points de trop');
    if (r.top < 0 || r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) mal.push(m.id + ' : le carton sort de l’écran');
    if (b.bottom > innerHeight - 4 || b.height < 44) mal.push(m.id + ' : le bouton est trop bas ou trop petit');
    c.querySelectorAll('h2, p, li span, small').forEach(e => { if (parseFloat(getComputedStyle(e).fontSize) < 13) mal.push(m.id + ' : « ' + e.textContent.slice(0, 20) + ' » écrit trop petit'); });
  });
  P.panneau.fermer(); P.panneau = null; P.fiche = G.fiche; P.M = G.M; P.F = G.F; P.etoilesTemps = G.or; P.exposer(); fige.remove(); return { n, mal };
}
/* dans la page : chaque consigne dans la fiche du coin, en deux lignes au plus, entière ; puis en message, sur une ou deux lignes */
function consignes() {
  const P = B.jeu(), H = P.H, E = H.etat, D = GG.sim.quadMissions.DEFS, mal = [], c = document.querySelector('.qj-cap'), t = c.querySelector('.qj-cap-2'), mot = document.querySelector('.qj-hud .qj-mot'); let n = 0, long = 0;
  H.visible(true); E.cible = true; E.distance = 1230; E.titre = 'Objectif'; E.chrono = -1; E.compte = '';
  Object.keys(D).forEach(id => D[id].etapes.forEach(e => {
    const x = typeof e === 'string' ? e : e.t || e.texte; if (!x) return; n++; long = Math.max(long, x.length); E.etape = x; H.image(0.2); H.image(0.2);
    if (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1) mal.push(id + ' : « ' + x + ' » ne tient pas dans la fiche');
    if (c.getBoundingClientRect().bottom > innerHeight * 0.3) mal.push(id + ' : « ' + x + ' » : la fiche descend trop bas');
    H.neuf(); H.toast(x, 'long'); H.image(0.1); if (mot.scrollWidth > mot.clientWidth + 1 || mot.getBoundingClientRect().height > 60) mal.push(id + ' : « ' + x + ' » : message de ' + Math.round(mot.getBoundingClientRect().height) + ' points');
  }));
  H.neuf(); return { n, long, mal };
}

(async () => {
  const debut = Date.now(), choix = process.argv.slice(2), veut = n => !choix.length || choix.indexOf(n) >= 0;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  async function page() {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage();
    p.setDefaultTimeout(600000);
    p.on('crash', () => { console.error('FATAL la page est tombée (mémoire de la machine ?)'); process.exit(1); });
    p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + (e.stack || e.message).slice(0, 500)); });
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|CONTEXT_LOST|context lost/i.test(m.text())) { failures++; console.log('  FAIL console: ' + m.text().slice(0, 400)); } });
    await p.addInitScript(() => { delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen; });      /* comme sur l’iPhone */
    await p.route(/open-meteo\.com/, r => r.abort());
    await p.addInitScript(() => {
      let T, W; const muet = C => function (o) { const r = new C(o); r.render = () => {}; r.compile = () => new Set(); r.compileAsync = () => Promise.resolve(); return r; };
      Object.defineProperty(window, 'THREE', { configurable: true, get: () => T, set: v => { T = v; Object.defineProperty(v, 'WebGLRenderer', { configurable: true, enumerable: true, get: () => W, set: C => { W = muet(C); } }); } });
    });
    await p.goto(URL); await p.waitForFunction(() => window.GG && GG.byId && GG.byId.quad && GG.sim && GG.sim.charge && GG.sim.quadCharge); await p.addScriptTag({ path: path.join(process.env.PILOTE || path.join(__dirname, '..', 'outils'), 'pilote-quad.js') }); await p.evaluate(banc); return p;
  }
  const LIBRE = { jeu: 'balade', carte: 'barnabe', vehicule: 'sanglier', depart: 'lune', heure: 11 };

  if (veut('textes') || veut('victoire')) {
    const p = await page(); let r;
    console.log('--- Ce que l’on lit');
    r = await p.evaluate(() => B.lancer({ mission: 'quatre-roues' })); check('la mission se charge, et attend le joueur sur son carton', r === null && await p.evaluate(() => B.jeu().phase) === 'expose', r);
    if (veut('textes')) {
      await p.evaluate(() => { GG.sim.test.geler(true); });
      /* les trois premiers : des iPhone à encoche, tenus couchés ; le dernier : un iPhone à bouton. L’écran lit ses marges dans des variables : on les y met */
      for (const [l, h, g, d, b] of [[844, 390, 47, 47, 21], [852, 393, 59, 59, 21], [874, 402, 62, 62, 21], [667, 375, 0, 0, 0]]) {
        await p.setViewportSize({ width: l, height: h }); await p.evaluate(m => { const s = document.getElementById('sim-plein').style; s.setProperty('--sa-g', m[0] + 'px'); s.setProperty('--sa-d', m[1] + 'px'); s.setProperty('--sa-b', m[2] + 'px'); s.setProperty('--sa-h', '0px'); window.dispatchEvent(new Event('resize')); }, [g, d, b]); await p.waitForTimeout(500);
        r = await p.evaluate(cartons); check('le carton de départ tient en entier : ' + r.n + ' missions, ' + l + ' × ' + h + (g ? ', encoche de ' + g : ''), r.n === 27 && !r.mal.length, r.mal);
      }
      r = await p.evaluate(consignes); check('toutes les consignes tiennent dans la fiche du coin et en message, en 667 × 375  (' + r.n + ' textes, ' + r.long + ' signes au plus)', r.n > 60 && !r.mal.length, r.mal);
      await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(300);
    }
    if (veut('victoire')) {
      console.log('--- Une mission : l’image s’en va, revient ; la victoire ne se perd pas');
      r = await p.evaluate(async () => {
        const o = {}; let P = B.jeu(); GG.sim.test.geler(false); P.partir(); o.t = await B.conduire(P => P.M.passage >= 2, 60);
        P.C.neuf('4rm', 'L'); o.avant = B.releve(P); o.coupe = await B.couper(/dernière porte/i); P = B.jeu(); if (o.coupe.rate) return o; o.apres = B.releve(P); o.tour = P.phase; return o;
      });
      check('l’image perdue en mission : un bouton pour reprendre à la dernière porte', !r.coupe.rate, r);
      if (!r.coupe.rate) {
        check('… la porte, l’étape, le temps et les pénalités sont ceux d’avant', r.apres.passage === r.avant.passage && r.apres.etape === r.avant.etape && Math.abs(r.apres.temps - r.avant.temps) < 1.5 && r.apres.penalites === r.avant.penalites, r);
        check('… et l’on repart tout de suite, sans carton', r.apres.phase === 'route' && !r.apres.carton, r.apres);
      }
      r = await p.evaluate(async () => {
        const o = {}, P = B.jeu(); o.t = await B.conduire(P => P.phase === 'fin', 150); o.phase = P.phase; o.etat = P.M.etat; P.quitter(); await B.dort(400); o.res = B.res; o.ferme = !document.getElementById('sim-plein'); return o;
      });
      check('la mission se gagne avec le conducteur simulé', r.phase === 'fin' && r.etat === 'gagne', r);
      check('« Quitter » pendant le ralenti : la victoire et ses étoiles partent quand même au menu, une seule fois', r.res.length === 1 && r.res[0].reussi === true && r.res[0].etoiles[0] === 1 && r.res[0].temps > 20 && !r.res[0].quitte, r.res);
      check('… et l’écran se referme', r.ferme, r);
    }
    await p.context().close();
  }

  if (veut('sortie')) {
    console.log('--- Une sortie libre');
    const p = await page(), cdp = await p.context().newCDPSession(p); let r = await p.evaluate(l => B.lancer({ libre: l, franchis: '010000000' }), LIBRE);
    check('elle part sans carton, et sait ce qui est déjà franchi', r === null && await p.evaluate(() => { const P = B.jeu(); return P.phase === 'route' && !P.panneau && /^1 sur 9/.test(P.balade.compte()); }), await p.evaluate(() => B.jeu() && B.jeu().balade.compte()));
    let choisi = null;
    /* la carte : un vrai doigt sur un vrai losange. Sa place à l’écran se cherche en demandant à la carte ce qu’elle comprend, point par point */
    r = await p.evaluate(async () => {
      const P = B.jeu(), o = {}; P.e.pause(true); await B.dort(400); document.querySelector('#sim-plein .qj-pause [data-a="carte"]').click(); await B.dort(900); const c = document.querySelector('#sim-plein .qj-topo canvas'); if (!c) return { rate: 'pas de carte' };
      /* la machine : le point de l’écran que la carte place le plus près d’elle */
      const v = P.moi.v; let m = 1e9; for (let y = 0; y < c.clientHeight; y += 4) for (let x = 0; x < c.clientWidth; x += 4) { const q = P.topo.toucher(x, y), d = Math.hypot(q.x - v.x, q.z - v.z); if (d < m) { m = d; o.moi = [x, y, Math.round(d)]; } }
      o.la = !!P.volet; o.proche = P.balade.defi.nom; o.avant = P.balade.choisi; o.l = c.clientWidth; o.h = c.clientHeight; return o;
    });
    check('la carte s’ouvre sur la machine, dégagée de la phrase du haut', r.la && r.avant === null && r.moi[2] < 12 && r.moi[1] >= 84 && r.moi[1] < r.h - 30 && r.moi[0] > 30 && r.moi[0] < r.l - 90, r);
    /* deux doigts se rapprochent : on voit plus large */
    const deuxDoigts = (type, e) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: e ? [{ x: 380 - e, y: 210, id: 0 }, { x: 380 + e, y: 210, id: 1 }] : [] });
    await deuxDoigts('touchStart', 150); for (let k = 1; k <= 10; k++) { await deuxDoigts('touchMove', 150 - k * 10.5); await p.waitForTimeout(30); } await deuxDoigts('touchEnd', 0); await p.waitForTimeout(600);
    r = await p.evaluate(() => {
      const P = B.jeu(), o = { proche: P.balade.defi.nom, places: [] }, c = document.querySelector('#sim-plein .qj-topo canvas'), t = P.topo, r = c.getBoundingClientRect(), vus = {};
      for (let y = 60; y < c.clientHeight - 40; y += 8) for (let x = 110; x < c.clientWidth - 130; x += 8) { const q = t.viser(x, y); if (q && q.franchir) { const g = vus[q.nom] = vus[q.nom] || { nom: q.nom, fait: q.franchir.fait, n: 0, x: 0, y: 0 }; g.n++; g.x += x; g.y += y; } }
      for (const k in vus) { const g = vus[k]; o.places.push({ nom: g.nom, fait: g.fait, x: Math.round(r.left + g.x / g.n), y: Math.round(r.top + g.y / g.n), n: g.n }); } return o;
    });
    const autre = r.places && r.places.filter(q => !q.fait && q.nom !== r.proche && q.n > 12)[0]; check('… en rapprochant deux doigts, on voit plus loin : d’autres losanges', !!autre && r.places.some(q => q.nom === r.proche), r);
    if (autre) {
      const doigt = async (x, y) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] }); await p.waitForTimeout(80); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(500); };
      const dit = () => p.evaluate(() => { const b = B.jeu().balade, u = B.jeu().but; return { choisi: b.choisi && b.choisi.nom, defi: b.defi && b.defi.nom, but: u && { nom: u.nom, x: u.x, z: u.z } }; });
      await doigt(autre.x, autre.y); const un = await dit(); await doigt(autre.x, autre.y); const deux = await dit(); check('un losange touché : la flèche y mène ; touché de nouveau, elle revient au plus proche', un.choisi === autre.nom && un.defi === autre.nom && !un.but && deux.choisi === null && deux.defi === r.proche, { autre, un, deux });
      await doigt(autre.x, autre.y); await p.evaluate(async () => { document.querySelector('#sim-plein [data-a="carte-fermer"]').click(); await B.dort(400); B.jeu().e.pause(false); B.jeu().reprend = 0; await B.dort(700); }); const t = await p.evaluate(() => ({ etape: B.jeu().H.etat.etape, vise: B.jeu().H.etat.cible, volet: !!B.jeu().volet }));
      check('… la carte refermée, son nom est au tableau de bord', t.etape === autre.nom && t.vise && !t.volet, t); r = await dit(); check('… et il reste choisi en roulant', r.choisi === autre.nom, r); choisi = autre.nom;
    }
    r = await p.evaluate(() => B.lit('.qj-cap-1 i')); check('« 1 sur 9 » reste affiché, sans clignoter', Object.keys(r).join() === '1 sur 9', r);
    /* un doigt dont le lever ne vient jamais : une alerte, un appel, le bord de l’écran */
    const pedale = await p.evaluate(() => { const r = document.querySelector('.sim-pedale.gaz, .sim-pedale[data-id="gaz"], .sim-pedale:last-of-type').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.3 }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pedale.x, y: pedale.y, id: 0 }] }); await p.waitForTimeout(400);
    const appui = await p.evaluate(() => B.jeu().C.joueur.gaz + B.jeu().C.joueur.freins);
    r = await p.evaluate(async () => { const P = B.jeu(); P.e.pause(true); await B.dort(300); P.e.pause(false); P.reprend = 0; await B.dort(700); return { gaz: P.C.joueur.gaz, freins: P.C.joueur.freins, pause: P.e.enPause, phase: P.phase }; });
    check('un doigt posé sur une pédale, dont le lever se perd : après la pause, la pédale est relâchée', appui > 0.2 && r.gaz < 0.02 && r.freins < 0.02 && !r.pause, { appui, r });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pedale.x, y: pedale.y, id: 0 }] }); await p.waitForTimeout(500);
    check('… et elle répond au doigt suivant', await p.evaluate(() => B.jeu().C.joueur.gaz + B.jeu().C.joueur.freins) > 0.2); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    r = await p.evaluate(async () => {
      const o = {}; let P = B.jeu(); const t = GG.sim.test, S = P.S; t.geler(true);
      const q = S.pistePres(P.moi.v.x, P.moi.v.z, 60, {}), u = S.surPiste(q.piste, q.s + 40, {}); await t.aller(u.x, u.z, u.cap); t.commander((dt, j) => { j.gaz = 0.35; return j; }); for (let k = 0; k < 90; k++) P.avance(1 / 30, 1e9); t.commander((dt, j) => { j.gaz = 0; j.freins = 1; return j; }); for (let k = 0; k < 60; k++) P.avance(1 / 30, 1e9);
      t.commander(null); P.C.neuf('bloque', 'L'); o.avant = B.releve(P); o.coupe = await B.couper(/reprendre/i); P = B.jeu(); if (!o.coupe.rate) { o.apres = B.releve(P); o.compte = P.balade.compte(); o.choisi = P.balade.choisi && P.balade.choisi.nom; } return o;
    });
    check('l’image perdue en sortie libre : on reprend à la même place, dans le même mode et la même gamme, avec sa distance', !r.coupe.rate && Math.hypot(r.apres.x - r.avant.x, r.apres.z - r.avant.z) < 2.5 && r.apres.mode === 'bloque' && r.apres.gamme === 'L' && Math.abs(r.apres.distance - r.avant.distance) < 3 && r.avant.distance > 3, r);
    check('… ses franchissements, et celui que l’on a choisi sur la carte', /^1 sur 9/.test(r.compte || '') && r.choisi === choisi, { compte: r.compte, choisi: r.choisi, voulu: choisi });
    r = await p.evaluate(async () => { B.jeu().quitter(); await B.dort(400); return { res: B.res, ferme: !document.getElementById('sim-plein') }; });
    check('« Quitter » : la distance parcourue part au menu', r.res.length === 1 && r.res[0].distance > 3 && r.res[0].mission === null && r.ferme, r); await p.context().close();
  }

  if (veut('chargement')) {
    console.log('--- Le chargement : coupé, annulé, repris');
    const p = await page();
    let r = await p.evaluate(async l => {
      const o = {}; B.lancer({ libre: l }); o.vu = await B.attendre(() => /garrigue/.test(B.barre[B.barre.length - 1] || ''), 300); o.coupe = await B.couper(/essayer|reprendre|rouvrir/i); const P = B.jeu(); o.phase = P && P.phase; o.carton = !!(P && P.panneau); return o;
    }, LIBRE);
    check('l’image perdue pendant « La garrigue se prépare… » : un bouton, et la partie arrive quand même', r.vu && !r.coupe.rate && r.phase === 'route', r);
    r = await p.evaluate(async () => { B.jeu().quitter(); await B.dort(400); return { n: B.res.length, ferme: !document.getElementById('sim-plein'), toiles: document.querySelectorAll('canvas').length }; });
    check('… elle rend un seul résultat, et se referme', r.n === 1 && r.ferme && r.toiles === 0, r);
    r = await p.evaluate(async l => {
      const o = {}; B.annule = false; const a = B.lancer({ libre: l }).then(() => { o.un = B.erreur; }); o.vu = await B.attendre(() => /paysage|garrigue/.test(B.barre[B.barre.length - 1] || ''), 300);
      const n = document.querySelector('.sim-voile-annule'); n.hidden = false; n.click(); await B.dort(60); o.ferme = !document.getElementById('sim-plein');
      await B.attendre(() => o.un !== undefined, 60); await B.lancer({ libre: l }); await a; const P = B.jeu(); o.deux = P && P.phase; o.ecrans = document.querySelectorAll('#sim-plein').length; o.toiles = document.querySelectorAll('#sim-plein canvas').length; if (P) P.quitter(); await B.dort(300); return o;
    }, LIBRE);
    check('« Annuler » referme tout de suite ; un nouveau départ arrive au bout', r.vu && r.ferme && r.deux === 'route' && r.ecrans === 1, r); await p.context().close();
  }

  if (veut('tour')) {
    console.log('--- « Chacun son tour », et la dernière porte');
    const p = await page(); let r = await p.evaluate(() => B.lancer({ mission: 'trial-2', tour: { nom: 'Léa', rang: 2, sur: 4, meilleur: { nom: 'Tom', t: 71.2 } } }));
    check('le carton nomme celui qui joue, et le temps à battre', r === null && await p.evaluate(() => /Léa/.test(B.textes('.qj-depart').join()) && /1:11,2, par Tom/.test(B.textes('.qj-depart').join())), await p.evaluate(() => B.textes('.qj-depart')));
    r = await p.evaluate(async () => {
      const o = {}, P = B.jeu(); P.partir(); await B.conduire(P => P.M.passage >= 2, 90); P.C.neuf('4rm', 'L'); o.avant = B.releve(P); await B.conduire(P => P.M.avance > 0 && Math.hypot(P.moi.v.x - o.avant.x, P.moi.v.z - o.avant.z) > 3, 20); o.loin = B.releve(P);
      P.e.pause(true); await B.dort(200); o.boutons = B.textes('.qj-pause .bas button'); B.touche(/^Dernière porte$/); await B.attendre(() => !P.fige, 30); await B.dort(100); o.apres = B.releve(P); o.reprise = { x: +P.M.reprise.x.toFixed(1), z: +P.M.reprise.z.toFixed(1), mode: P.M.reprise.mode, gamme: P.M.reprise.gamme };
      P.e.pause(true); await B.dort(200); B.touche(/^Quitter$/); await B.dort(100); o.demande = B.textes('.qj-note').join() + ' | ' + B.textes('.qj-pause .bas button').join(', '); B.touche(/^Quitter$/); await B.dort(500); o.res = B.res; o.ferme = !document.getElementById('sim-plein'); return o;
    });
    check('« Chacun son tour » : la pause ne propose pas de recommencer', r.boutons.length > 1 && !r.boutons.some(t => /Recommencer/.test(t)), r.boutons);
    check('« Dernière porte » : on repart de la dernière porte franchie, dans son mode et sa gamme, sans pénalité de plus', Math.hypot(r.apres.x - r.reprise.x, r.apres.z - r.reprise.z) < 2 && r.apres.passage === r.loin.passage && r.apres.penalites === r.loin.penalites && r.apres.mode === r.reprise.mode && r.apres.gamme === r.reprise.gamme, r);
    check('« Quitter » demande d’abord, et dit ce qu’il en coûte', /pas arrivé/.test(r.demande), r.demande);
    check('… puis le tour compte comme « pas arrivé »', r.res.length === 1 && !r.res[0].quitte && !r.res[0].reussi && r.res[0].cause === 'Pas arrivé' && r.ferme, r.res); await p.context().close();
  }

  if (veut('repartir')) {
    console.log('--- « Repartir » au milieu d’une spéciale');
    const p = await page(); let r = await p.evaluate(() => B.lancer({ mission: 'speciale-esteron', connue: true }));
    check('une mission déjà jouée part sans le carton des commandes', r === null && await p.evaluate(() => B.jeu().phase === 'route' && !B.jeu().panneau), r);
    r = await p.evaluate(async () => {
      const o = {}, P = B.jeu(); await B.conduire(P => P.M.avance > 250, 120); o.avant = B.releve(P); GG.sim.test.geler(true); P.secours = true; P.redresser(); await B.attendre(() => !P.fige, 30); for (let k = 0; k < 60; k++) P.avance(1 / 60, 1e9); o.apres = B.releve(P); o.chrono = B.lit('.qj-cap-1 i'); return o;
    });
    check('le chronomètre de la spéciale reste affiché, sans clignoter', Object.keys(r.chrono).length > 0 && Object.keys(r.chrono).every(t => /\d/.test(t)), r.chrono);
    check('« Repartir » à 250 m : la porte, les portes manquées et les pénalités ne bougent pas', r.avant.passage > 0 && r.apres.passage === r.avant.passage && r.apres.manquees === r.avant.manquees && r.apres.penalites === r.avant.penalites, r);
    const d = Math.hypot(r.apres.x - r.avant.x, r.apres.z - r.avant.z); check('… et l’on est reposé quelques mètres en arrière  (' + d.toFixed(1) + ' m)', d > 1.5 && d < 25, r); await p.context().close();
  }

  if (veut('citerne')) {
    console.log('--- « La citerne des pompiers » : le bac au fond de la benne, et le feu stop');
    const p = await page(); let r = await p.evaluate(() => B.lancer({ mission: 'citerne', connue: true })); check('la mission se charge', r === null, r);
    r = await p.evaluate(async () => {
      const P = B.jeu(), v = P.moi.v, m = P.moi.m, T = m.interne, mec = T.mec, i = mec.rang.secours, o = {}, q = new THREE.Vector3(), Q = new THREE.Quaternion(); GG.sim.test.geler(true);
      for (let k = 0; k < 240; k++) P.avance(1 / 60, 1e9); P.dessiner(0.05); Q.set(v.q.x, v.q.y, v.q.z, v.q.w).invert(); P.charge.groupe.position.toArray().forEach((c, k) => q.setComponent(k, c - [v.x, v.y, v.z][k])); q.applyQuaternion(Q); o.bac = q.distanceTo(m.reperes.plateau);
      const b = new THREE.Box3(); P.charge.groupe.children.forEach(e => { e.geometry.computeBoundingBox(); b.union(e.geometry.boundingBox); }); o.large = b.max.x - b.min.x; o.haut = q.y + b.max.y;
      o.roue = Array.from(T.uniformes.uqOs.value.slice(12 * i, 12 * i + 12)).every(x => x === 0); o.caisse = T.uniformes.uqOs.value[0] !== 0;
      const tient = (g, f, n) => { let k = 0, u = 0; GG.sim.test.commander((dt, j) => { j.gaz = g; j.freins = f; j.direction = 0; return j; }); for (; k < n; k++) { P.avance(1 / 60, 1e9); if (k > n / 2 && v.feux) u++; } return u; };
      o.roule = tient(0.7, 0, 180); o.kmh = v.vitesse * 3.6; o.freine = tient(0, 0.8, 40); GG.sim.test.commander(null); GG.sim.test.finir(null); await B.dort(500); o.remise = mec.par[i] !== T.X.length / 12 - 1; return o;
    });
    check('la roue de secours n’y est plus, le reste de la machine si', r.roue && r.caisse, r);
    check('le bac est posé au fond, entre les flancs et sous les tubes de la cage', r.bac < 0.02 && r.large <= 0.72 && r.haut < 1.33, r);
    check('le feu stop s’allume quand on freine, pas quand on accélère', r.kmh > 8 && r.roule === 0 && r.freine > 15, r);
    check('la partie finie, la roue de secours est rendue aux autres Tarasques', r.remise, r); await p.context().close();
  }

  await browser.close();
  console.log(failures ? '\n' + failures + ' ECHEC(S)' : '\nTout est bon (' + Math.round((Date.now() - debut) / 1000) + ' s)');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
