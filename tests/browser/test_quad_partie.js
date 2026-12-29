/*
 * « Crampons » : ce qui ne doit jamais se perdre, dans un vrai navigateur, avec le vrai jeu et la vraie conduite. Une victoire que l’on quitte pendant le ralenti ; une image que
 * l’iPhone retire en pleine mission, en pleine sortie ou pendant le chargement, et qu’il refuse une fois de rendre ; une mission rangée porte après porte, pour le jour où il ferme la page ;
 * « Repartir », « Dernière porte », « Chacun son tour » ; un doigt dont le lever ne vient jamais.
 * Puis ce que l’on lit : le carton de départ des 27 missions sur quatre iPhone couchés, encoche comprise, et chaque consigne dans la plus petite fiche.
 * « a-plusieurs » (la balade), « zone » (le trial, chacun son tour), « course » (chez un ami dont le réseau tombe, puis qui s’en va) et « salon » (du vrai menu à la vraie partie, chez celui qui
 * reçoit puis chez l’invité) : avec des amis simulés sous Node
 * (tests/outils/amis-quad.js), par le vrai relais, qui tourne ici ; jamais par celui de l’appli.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_quad_partie.js [textes] [victoire] [sortie] [chargement] [tour] [repartir] [citerne] [a-plusieurs] [zone] [course] [salon]      sans rien : tout
 *
 * La partie est lancée comme le fait le menu (« salon », et tests/browser/test_quad.js, passent par le vrai), mais ne dessine pas : sans carte graphique, les nuanceurs prendraient des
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
  /* combien de fois l’écran est tenu allumé en ce moment */
  B.verrous = 0; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: () => { let la = true; B.verrous++; return Promise.resolve({ released: false, addEventListener() {}, release() { if (la) { la = false; B.verrous--; } return Promise.resolve(); } }); } } });
  B.lancer = async c => {
    const f = c.mission ? B.fiche(c.mission) : null, L = c.libre || null, carte = f ? f.carte : L.carte, l = f ? [f.vehicule].concat(f.avec || []) : [L.vehicule].concat(c.avec || []);
    B.res = []; B.barre = []; B.erreur = null; if (f && !f.couleur) f.couleur = '#c8321e'; if (L && !L.couleur) L.couleur = '#c8321e';
    await GG.sim.charge.scripts(['inclinaison', 'ecran', 'commandes']);
    if (!B.garde) { B.garde = true; const ouvre = GG.sim.ecran.ouvrir; GG.sim.ecran.ouvrir = function () { const e = ouvre.apply(this, arguments), ch = e.chargement, bo = e.boucle; B.e = e; e.boucle = f => { B.image = f; return bo.call(e, f); }; e.chargement = function (p, t) { B.barre.push(t || ''); return ch.apply(e, arguments); }; return e; }; }
    GG.sim.reglages = {}; GG.sim.ecran.preparer({ titre: f ? f.nom : 'Sortie libre', sousTitre: '', astuces: ['Un essai'], surAnnuler: () => { B.annule = true; } });
    const donnees = await GG.sim.charge.jeu('quad', {}), paquets = await GG.sim.quadCharge.jeu({ carte, vehicules: l.filter((v, i) => l.indexOf(v) === i), suite: false });
    const r = { commande: 'doigt', inclinaison: false, sensibilite: 1, aide: 'assiste', boite: 'auto', posture: 'auto', qualite: 'eco', vue: 'auto', gaucher: false, son: 0, musique: 0, vibre: false, vus: { pedales: 1, reculer: 1, 'prise-en-main': 1, roue: 1 } };
    if (c.premier) { r.inclinaison = true; r.commande = 'incliner'; delete r.vus['prise-en-main']; B.assiette = 2; B.capteur = setInterval(() => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 10, beta: B.assiette + Math.random() / 50, gamma: -42 })), 16); }      /* un premier départ, téléphone en main */
    try {
      await GG.sim.quadJeu.lancer({ mission: c.mission || null, fiche: f, libre: L, tour: c.tour || null, ensemble: c.ensemble ? B.E : null, reglages: r, donnees, paquets, accord: null, fantome: '', franchis: c.franchis || '', connue: !!c.connue, qualite: 'eco', echelleFixe: 0.5,
        garde: c.garde || null, reprise: c.garde ? c.garde.reprise : null, dejaEssaye: !!c.garde,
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
  /* la mission que le téléphone garde pour le menu, ou null */
  B.gardee = () => { const q = JSON.parse(localStorage.getItem('gg-quad-mission') || 'null'); return q && { m: q.m, a: q.a, n: q.n, passage: q.g.passage, etats: q.g.etats.length, temps: +q.g.temps.toFixed(1), frais: Math.abs(Date.now() - q.t) < 6e5, g: q.g }; };
  B.touche = t => { const b = [...document.querySelectorAll('#sim-plein button')].filter(q => q.offsetParent && t.test(q.textContent)); if (b[0]) b[0].click(); return b.length; };
  /* deux secondes de jeu, image par image : tout ce qu’un endroit de l’écran a affiché, et combien d’images */
  B.lit = s => { const P = B.jeu(), q = document.querySelector('#sim-plein ' + s), t = {}; GG.sim.test.geler(true); for (let k = 0; k < 120; k++) { P.dessiner(1 / 60); t[q.textContent] = (t[q.textContent] || 0) + 1; } GG.sim.test.geler(false); return t; };
  B.textes = s => [...document.querySelectorAll('#sim-plein ' + s)].filter(q => q.offsetParent).map(q => q.textContent.replace(/\s+/g, ' ').trim());
  /* à plusieurs : la salle de l’hôte, par le relais d’ici ; ce que le jeu lui confie de son terrain ; les messages montrés */
  B.salon = async (url, reglages, code) => {
    GG.Online.setServeur(url); await GG.sim.charge.scripts(['quad-ensemble']); const E = B.E = GG.sim.quadEnsemble.creer({ role: code ? 'g' : 'h', code: code, nom: 'Papa', vehicule: 'sanglier', couleur: '#c8321e' }), t = E.terrain; B.sols = []; E.terrain = s => { B.sols.push(!!s); t(s); };
    await B.attendre(() => E.code && E.etat !== 'ouvre', 60); if (reglages) E.regler(reglages); else E.pret(true, 1); return E.code;
  };
  /* ma machine vingt-deux mètres avant la porte n, sur la piste, les précédentes passées ; le conducteur simulé l’y mène, et à deux mètres et demi, en plein élan, on touche « Pause » */
  B.pauseSur = async n => {
    const P = B.jeu(), M = P.M, q = M.passages[n - 1], a = P.S.pistePres(q.x, q.z, 60, {}), g = M.emporter && M.emporter(), v = P.moi.v; for (let i = 0; i < n - 1; i++) if (g && g.etats) g.etats[i] = 'passee'; M.passage = n - 1; M.etape = q.etape;
    const d = Math.cos((a.cap - q.cap) * Math.PI / 180) >= 0 ? 0 : 180, e = P.S.surPiste(a.piste, a.s + (d ? 22 : -22), {}), r = B.pause = { vite: 0, avant: M.penalites }, cap = (e.cap + d) % 360;
    Object.assign(M.reprise, { x: e.x, z: e.z, cap: cap, s: q.s - 22 }); await GG.sim.test.aller(e.x, e.z, cap); await B.attendre(() => !P.fige && Math.abs(M.avance - q.s + 22) < 8, 20); const pi = new PiloteQuad(M, P.S, v);      /* « arrivée jusque-là » : une mission ne laisse pas reposer une machine plus loin */
    GG.sim.test.commander(dt => { if (!r.vite && Math.hypot(q.x - v.x, q.z - v.z) < 2.6) { r.vite = v.vitesse; setTimeout(() => P.e.pause(true), 0); } return r.vite ? null : pi.agir(dt); });
    return B.attendre(() => r.vite > 0, 30);
  };
  B.partir = async reglages => { const E = B.E; if (reglages) { E.revenir(); E.terrain(null); E.regler(reglages); } E.pret(true, 1); const ok = await B.attendre(() => E.joueurs.length > 1 && E.joueurs.every(j => j.moi || j.la && j.pret), 60); return ok && E.partir(); };
  B.ami = nom => { const e = B.jeu().ens.etat(), a = e.amis.find(q => q.nom === nom); return a && Object.assign({ liste: e.liste.join(' | ') }, a); };
  /* ma radio se tait : ce que j’envoie attend, puis part d’un coup (rend de quoi la rétablir) ; ce que l’on m’envoie arrive toujours */
  B.muette = () => { const S = WebSocket.prototype, f = S.send, q = []; S.send = function (d) { q.push([this, d]); }; return () => { S.send = f; q.forEach(([w, d]) => { if (w.readyState === 1) w.send(d); }); }; };
  B.ecoute = () => { const H = B.jeu().H, t = H.toast; B.mots = []; H.toast = function (m) { const r = t.apply(H, arguments); if (r !== false) B.mots.push(m); return r; }; };
  /* ce que fait iOS quand la mémoire manque : l’image s’en va, et la carte graphique revient presque aussitôt, vide. On touche le bouton du panneau, et l’on attend la suite ; refuse : elle ne revient pas, l’iPhone refuse d’abord la suivante, et l’on touche « Réessayer » ;
     attente : le joueur ne touche rien pendant ce temps, et rien ne doit bouger */
  B.couper = async (bouton, refuse, attente) => {
    const P = B.jeu(), e = B.e, x = e.renderer.getContext().getExtension('WEBGL_lose_context'); x.loseContext(); if (!refuse) setTimeout(() => x.restoreContext(), 80);
    if (!await B.attendre(() => B.textes('button').some(t => bouton.test(t)), 30)) return { rate: 'pas de bouton', vus: B.textes('button') };
    if (attente) { const n = B.barre.length; await B.dort(attente); const tient = B.textes('button').some(t => bouton.test(t)); if (!tient || B.jeu() !== P || B.barre.length > n + 1) return { rate: 'le chargement ne s’est pas arrêté', tient, parti: B.jeu() !== P, barre: B.barre.slice(n - 1).slice(0, 12), erreur: B.erreur, vus: B.textes('button') }; }
    const dit = B.textes('.sim-panneau').join(' | '), W = THREE.WebGLRenderer; let refus = ''; if (refuse) THREE.WebGLRenderer = function () { throw new Error('refusé par l’essai'); }; B.touche(bouton);
    if (refuse) { const vu = await B.attendre(() => B.textes('button').indexOf('Réessayer') >= 0, 60); refus = B.textes('.sim-panneau').join(' | '); THREE.WebGLRenderer = W; if (!vu) return { rate: 'pas de second essai', dit, refus }; B.touche(/^Réessayer$/); }
    const ok = await B.attendre(() => { const Q = B.jeu(); return Q && Q !== P && /route|expose/.test(Q.phase); }, 400); return { dit, refus, rate: ok ? '' : 'rien ne revient' };
  };
}

/* dans la page : le carton de départ de chaque mission, sans la relancer : le carton ne lit que la fiche, la machine et les consignes */
function cartons() {
  const P = B.jeu(), G = { fiche: P.fiche, M: P.M, F: P.F, tour: P.tour, or: P.etoilesTemps }, D = GG.sim.quadMissions.DEFS, V = GG.sim.quadPhysique.VEHICULES, mal = []; let n = 0;
  const fige = document.head.appendChild(document.createElement('style')); fige.textContent = '#sim-plein *, #sim-plein *::before, #sim-plein *::after { transition: none !important; animation: none !important; }';
  GG.byId.quad.MISSIONS.forEach(m => {
    const d = D[m.id]; P.fiche = m; P.F = V[m.vehicule]; P.M = { etapes: d.etapes.map(e => ({ texte: typeof e === 'string' ? e : e.t || e.texte })), genre: d.genre || m.chapitre, passages: [] }; P.etoilesTemps = 'Temps d’or\u00a0: 12:34';
    if (P.panneau) { P.panneau.fermer(); P.panneau = null; } P.exposer(); n++;
    const c = P.panneau.el.querySelector('.qj-carte'), q = c.querySelector('.corps'), r = c.getBoundingClientRect(), b = c.querySelector('button').getBoundingClientRect();
    if (q.scrollHeight > q.clientHeight + 1) mal.push(m.id + ' : le carton défile, ' + (q.scrollHeight - q.clientHeight) + ' points de trop');
    if (r.top < 0 || r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) mal.push(m.id + ' : le carton sort de l’écran');
    if (b.bottom > innerHeight - 4 || b.height < 47.5) mal.push(m.id + ' : le bouton est trop bas ou trop petit');
    c.querySelectorAll('h2, p, li span, small').forEach(e => { if (parseFloat(getComputedStyle(e).fontSize) < 14) mal.push(m.id + ' : « ' + e.textContent.slice(0, 20) + ' » écrit trop petit'); });
  });
  P.panneau.fermer(); P.panneau = null; P.fiche = G.fiche; P.M = G.M; P.F = G.F; P.etoilesTemps = G.or; P.exposer(); fige.remove(); return { n, mal };
}
/* dans la page : chaque consigne dans la fiche du coin, en deux lignes au plus, entière ; puis en message, sur une ou deux lignes */
function consignes() {
  const P = B.jeu(), H = P.H, E = H.etat, D = GG.sim.quadMissions.DEFS, mal = [], c = document.querySelector('.qj-cap'), t = c.querySelector('.qj-cap-2'), mot = document.querySelector('.qj-hud .qj-mot'); let n = 0, long = 0;
  H.visible(true); E.cible = true; E.distance = 1230; E.titre = 'Objectif'; E.chrono = -1; E.compte = '';
  const l = []; Object.keys(D).forEach(id => D[id].etapes.forEach(e => l.push([id, typeof e === 'string' ? e : e.t || e.texte, true])));
  /* et ce que la mission dit d’elle-même : le bac vide ; une étoile qui tombe, en message seulement */
  l.push(['citerne', 'Plus rien à livrer\u00a0: en pause, touchez «\u00a0Dernière porte\u00a0»', true]); Object.keys(D).forEach(id => (D[id].buts || []).forEach(b => l.push([id, b.t ? 'Étoile perdue\u00a0: ' + b.t.charAt(0).toLowerCase() + b.t.slice(1).replace(/(\d) /g, '$1\u00a0') : 'Étoile du temps perdue', false])));
  l.forEach(([id, x, fiche]) => {
    if (!x) return; n++; long = Math.max(long, x.length); if (fiche) { E.etape = x; H.image(0.2); H.image(0.2); }
    if (fiche && (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1)) mal.push(id + ' : « ' + x + ' » ne tient pas dans la fiche');
    if (c.getBoundingClientRect().bottom > innerHeight * 0.3) mal.push(id + ' : « ' + x + ' » : la fiche descend trop bas');
    H.neuf(); H.toast(x, 'long'); H.image(0.1); if (mot.scrollWidth > mot.clientWidth + 1 || mot.getBoundingClientRect().height > 60) mal.push(id + ' : « ' + x + ' » : message de ' + Math.round(mot.getBoundingClientRect().height) + ' points');
  });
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
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|CONTEXT_LOST|context lost|refusé par l’essai|n’a pas pu démarrer/i.test(m.text())) { failures++; console.log('  FAIL console: ' + m.text().slice(0, 400)); } });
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
      /* arrêté dans la côte, en deux roues motrices, à fond : la leçon dit quelle touche toucher, et laisse le temps de le faire. L’horloge est à nous : la mesure ne dépend pas de la machine */
      const lecon = await p.evaluate(async () => {
        const o = { vide: B.gardee(), dit: 0, bouton: 0 }, P = B.jeu(), M = P.M; GG.sim.test.geler(false); P.partir(); await B.conduire(P => P.M.etape >= 1, 60); B.ecoute(); GG.sim.test.geler(true); P.C.neuf('2rm', 'H'); GG.sim.test.commander((dt, j) => { j.gaz = 1; j.freins = j.direction = 0; j.arriere = false; j.mode = '2rm'; return j; });
        for (let k = 1; k < 2700 && !o.bouton; k++) { P.avance(1 / 60, 1e9); if (k % 12 === 0) P.dessiner(0.2); if (!o.dit && /touchez/.test(M.etapes[M.etape].texte)) o.dit = k / 60; if (P.secours) o.bouton = k / 60; if (k % 40 === 0) await B.dort(0); }
        o.etape = M.etape; o.mots = B.mots; GG.sim.test.commander(null); GG.sim.test.geler(false); return o;
      });
      check('une leçon qui dit quelle touche toucher : ni « Repartir » ni un autre conseil dans les ' + Math.round(lecon.bouton - lecon.dit) + ' secondes qui suivent', lecon.dit > 0 && lecon.bouton - lecon.dit > 6 && !lecon.mots.some(m => /^Planté|Repartir/.test(m)), lecon);
      r = await p.evaluate(async () => {
        const o = {}; let P = B.jeu(); o.t = await B.conduire(P => P.M.passage >= 2, 60); o.garde = B.gardee(); o.portes = P.M.passages.length;
        P.C.neuf('4rm', 'L'); o.avant = B.releve(P); o.coupe = await B.couper(/dernière porte/i, true); P = B.jeu(); if (o.coupe.rate) return o; o.apres = B.releve(P); o.tour = P.phase; return o;
      });
      check('chaque porte passée se range dans le téléphone : s’il ferme la page, le menu saura où reprendre', lecon.vide === null && r.garde && r.garde.m === 'quatre-roues' && r.garde.passage === 2 && r.garde.n === r.portes && r.garde.etats === r.portes && r.garde.a === 'assiste' && r.garde.frais, r);
      check('l’image perdue en mission : un bouton pour reprendre à la dernière porte', !r.coupe.rate, r);
      check('… et si l’iPhone refuse encore : on le dit, la mission est gardée, et « Réessayer » la rend', /L’image n’est pas revenue/.test(r.coupe.refus) && /Votre mission est gardée\./.test(r.coupe.refus) && /Revenir au menu/.test(r.coupe.refus), r.coupe);
      if (!r.coupe.rate) {
        check('… la porte, l’étape, le temps et les pénalités sont ceux d’avant', r.apres.passage === r.avant.passage && r.apres.etape === r.avant.etape && Math.abs(r.apres.temps - r.avant.temps) < 1.5 && r.apres.penalites === r.avant.penalites, r);
        check('… et l’on repart tout de suite, sans carton', r.apres.phase === 'route' && !r.apres.carton, r.apres);
      }
      r = await p.evaluate(async () => {
        const o = {}, P = B.jeu(); o.t = await B.conduire(P => P.phase === 'fin', 150); o.phase = P.phase; o.etat = P.M.etat; P.quitter(); await B.dort(400); o.res = B.res; o.ferme = !document.getElementById('sim-plein'); o.garde = B.gardee(); return o;
      });
      check('la mission se gagne avec le conducteur simulé', r.phase === 'fin' && r.etat === 'gagne', r);
      check('« Quitter » pendant le ralenti : la victoire et ses étoiles partent quand même au menu, une seule fois', r.res.length === 1 && r.res[0].reussi === true && r.res[0].etoiles[0] === 1 && r.res[0].temps > 20 && !r.res[0].quitte, r.res);
      check('… et l’écran se referme ; finie, la mission n’est plus à reprendre', r.ferme && r.garde === null, r);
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
      const P = B.jeu(), o = {}; await B.attendre(() => P.balade.defi, 30); P.e.pause(true); await B.attendre(() => document.querySelector('#sim-plein .qj-pause [data-a="carte"]'), 10); await B.dort(400); document.querySelector('#sim-plein .qj-pause [data-a="carte"]').click(); await B.dort(900); const c = document.querySelector('#sim-plein .qj-topo canvas'); if (!c) return { rate: 'pas de carte' };
      /* la machine : le point de l’écran que la carte place le plus près d’elle */
      const v = P.moi.v; let m = 1e9; for (let y = 0; y < c.clientHeight; y += 4) for (let x = 0; x < c.clientWidth; x += 4) { const q = P.topo.toucher(x, y), d = Math.hypot(q.x - v.x, q.z - v.z); if (d < m) { m = d; o.moi = [x, y, Math.round(d)]; } }
      o.la = !!P.volet; o.proche = P.balade.defi.nom; o.avant = P.balade.choisi; o.l = c.clientWidth; o.h = c.clientHeight;
      const a = c.getBoundingClientRect(), b = document.querySelector('#sim-plein .qj-topo .cote').getBoundingClientRect(), g = P.volet.coin(); o.coin = [g.coin - (b.bottom - a.top), g.d - (a.right - b.left)].map(Math.round); return o;
    });
    check('la carte s’ouvre sur la machine, dégagée de la phrase du haut', r.la && r.avant === null && r.moi[2] < 12 && r.moi[1] >= 84 && r.moi[1] < r.h - 30 && r.moi[0] > 30 && r.moi[0] < r.l - 90, r);
    check('… et connaît la place exacte de ses boutons : elle ne s’efface que derrière eux', !!r.coin && Math.abs(r.coin[0]) <= 1 && Math.abs(r.coin[1] + 4) <= 1, r.coin);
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
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pedale.x, y: pedale.y, id: 0 }] }); const presse = () => p.waitForFunction(() => B.jeu().C.joueur.gaz + B.jeu().C.joueur.freins > 0.2, null, { timeout: 10000, polling: 60 }).catch(() => 0); await presse();
    const appui = await p.evaluate(() => B.jeu().C.joueur.gaz + B.jeu().C.joueur.freins);
    r = await p.evaluate(async () => { const P = B.jeu(); P.e.pause(true); await B.dort(300); P.e.pause(false); P.reprend = 0; await B.dort(700); await B.attendre(() => P.C.joueur.gaz < 0.02 && P.C.joueur.freins < 0.02 && !P.e.enPause, 5); return { gaz: P.C.joueur.gaz, freins: P.C.joueur.freins, pause: P.e.enPause, phase: P.phase }; });
    check('un doigt posé sur une pédale, dont le lever se perd : après la pause, la pédale est relâchée', appui > 0.2 && r.gaz < 0.02 && r.freins < 0.02 && !r.pause, { appui, r });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pedale.x, y: pedale.y, id: 0 }] }); await presse();
    check('… et elle répond au doigt suivant', await p.evaluate(() => B.jeu().C.joueur.gaz + B.jeu().C.joueur.freins) > 0.2); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    r = await p.evaluate(async () => {
      const o = {}; let P = B.jeu(); const t = GG.sim.test, S = P.S; t.geler(true);
      const q = S.pistePres(P.moi.v.x, P.moi.v.z, 60, {}), u = S.surPiste(q.piste, q.s + 40, {}); await t.aller(u.x, u.z, u.cap); t.commander((dt, j) => { j.gaz = 0.35; return j; }); for (let k = 0; k < 90; k++) P.avance(1 / 30, 1e9); t.commander((dt, j) => { j.gaz = 0; j.freins = 1; return j; }); for (let k = 0; k < 60; k++) P.avance(1 / 30, 1e9);
      t.commander(null); P.C.neuf('bloque', 'L'); o.avant = B.releve(P); o.coupe = await B.couper(/reprendre/i); P = B.jeu(); if (!o.coupe.rate) { o.apres = B.releve(P); o.compte = P.balade.compte(); o.choisi = P.balade.choisi && P.balade.choisi.nom; } return o;
    });
    check('l’image perdue en sortie libre : on reprend à la même place, dans le même mode et la même gamme, avec sa distance', !r.coupe.rate && Math.hypot(r.apres.x - r.avant.x, r.apres.z - r.avant.z) < 2.5 && r.apres.mode === 'bloque' && r.apres.gamme === 'L' && Math.abs(r.apres.distance - r.avant.distance) < 3 && r.avant.distance > 3, r);
    check('… ses franchissements, et celui que l’on a choisi sur la carte', /^1 sur 9/.test(r.compte || '') && r.choisi === choisi, { compte: r.compte, choisi: r.choisi, voulu: choisi });
    /*
     * Dans la mare de boue, comme le propriétaire l’a filmé sur son iPhone (27 décembre 2026) : les roues creusent à chaque image, l’horloge de Safari n’avance que d’une milliseconde entière, et le sol fin s’en allait et
     * revenait quatre fois par seconde. Trois secondes gaz au fond : autour de la machine, il ne manque plus jamais ; et la rive de l’eau, la poussière gardent le leur
     */
    r = await p.evaluate(async () => {
      const P = B.jeu(), t = GG.sim.test, S = P.S, m = GG.byId.quad.FRANCHIS.barnabe.find(q => /boue/.test(q.join(' '))), o = { mare: !!m, rayon: 1e9, rive: 1e9, coupes: 0, creuse: 0, n: 0 }, U = P.D.uniformes, vrai = performance.now; if (!m) return o;
      t.geler(true); await t.aller(S.x0 + m[1], S.z0 + m[2], m[4]); const v = P.moi.v, C = P.D.fenetre.uniformes.uFenC.value; t.commander((dt, j) => { j.gaz = 1; j.freins = 0; return j; });
      performance.now = function () { return Math.floor(vrai.call(performance)); };
      try {
        for (let k = 0, a = 0; k < 120; k++) {
          P.avance(1 / 30, 1e9); P.dessiner(1 / 30); if (k % 20 === 0) await B.dort(0); if (k < 30) continue;                             // une seconde pour se poser
          const w = U.uFenR.value.w, x = (v.x - S.x0) * 8, z = (v.z - S.z0) * 8; o.n++; if (w < 8 && a >= 8) o.coupes++; a = w; o.rayon = Math.min(o.rayon, w); o.rive = Math.min(o.rive, (x - C.x) / 8, (z - C.y) / 8, (C.z - x) / 8, (C.w - z) / 8); o.creuse += S.fenetre.nSales > 0 || P.D.fenetre.envoyes > 0 ? 1 : 0;
        }
      } finally { performance.now = vrai; t.commander(null); t.geler(false); } return o;
    });
    check('dans la mare de boue, gaz au fond, à l’horloge d’un iPhone : le sol fin ne quitte jamais la machine', r.mare && r.creuse > r.n / 3 && r.coupes === 0 && r.rayon > 8 && r.rive > 8, r);
    /* une bosse de terre : trois pièces posées bout à bout, une seule butte à l’image. Son dessus reste sous les roues, et ses flancs descendent jusque dans le sol, au lieu de tomber droit comme ceux d’une caisse */
    r = await p.evaluate(() => {
      const P = B.jeu(), S = P.S, v = P.moi.v, x = v.x + 14, z = v.z, y = S.hauteur(x, z), o = { haut: [9, -9], large: 0, bord: 0, sous: 0 }, H = Math.max(y, S.hauteur(x - 1, z), S.hauteur(x + 1, z)) + 0.5;
      const ids = [['rampe', 1.12, 0], ['bloc', 0, 0], ['rampe', -1.12, 180]].map(q => S.poser({ genre: q[0], x: x, y: y - 0.5, z: z + q[1], cap: q[2], a: 1.4, b: H - y + 0.5, c: q[1] ? 1.2 : 1.04, nature: 6 })); P.dessiner(1 / 60);
      const m = P.scene.getObjectByName('nature-obstacles'), g = m && m.geometry, q = g && g.attributes.position; if (!q) return { rate: 'rien de dessiné' };
      o.triangles = g.index.count / 3;
      for (let i = 0; i < q.count; i++) { const X = q.getX(i) + S.x0, Y = q.getY(i), Z = q.getZ(i) + S.z0, a = Math.abs(X - x); if (a < 0.6 && Math.abs(Z - z) < 0.4) { o.haut[0] = Math.min(o.haut[0], Y - H); o.haut[1] = Math.max(o.haut[1], Y - H); } o.large = Math.max(o.large, a); if (a > 1) { o.bord++; if (Y < S.hauteur(X, Z)) o.sous++; } }
      ids.forEach(k => S.oter(k)); P.dessiner(1 / 60); return o;
    });
    check('une bosse de terre a la forme d’une butte : le dessus sous les roues à trois centimètres près, les flancs jusque dans le sol', !r.rate && r.haut[0] > -0.03 && r.haut[1] < 0.005 && r.large > 0.95 && r.bord >= 10 && r.sous === r.bord && r.triangles < 900, r);
    r = await p.evaluate(async () => { B.jeu().quitter(); await B.dort(400); return { res: B.res, ferme: !document.getElementById('sim-plein') }; });
    check('« Quitter » : la distance parcourue part au menu', r.res.length === 1 && r.res[0].distance > 3 && r.res[0].mission === null && r.ferme, r); await p.context().close();
  }

  if (veut('chargement')) {
    console.log('--- Le chargement : coupé, annulé, repris');
    const p = await page();
    let r = await p.evaluate(async l => {
      const o = {}; B.lancer({ libre: l }); o.vu = await B.attendre(() => /garrigue/.test(B.barre[B.barre.length - 1] || ''), 300); o.coupe = await B.couper(/essayer|reprendre|rouvrir/i, false, 5000); const P = B.jeu(); o.phase = P && P.phase; o.carton = !!(P && P.panneau); return o;
    }, LIBRE);
    check('l’image perdue pendant « La garrigue se prépare… » : tout s’arrête là, même si la carte graphique revient ; un bouton, et la partie arrive quand même', r.vu && !r.coupe.rate && r.phase === 'route', r);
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
    check('« Dernière porte » : on repart de la dernière porte franchie, dans son mode et sa gamme ; en trial, cela coûte une faute', Math.hypot(r.apres.x - r.reprise.x, r.apres.z - r.reprise.z) < 2 && r.apres.passage === r.loin.passage && r.apres.penalites === r.loin.penalites + 5 && r.apres.mode === r.reprise.mode && r.apres.gamme === r.reprise.gamme, r);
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
    const d = Math.hypot(r.apres.x - r.avant.x, r.apres.z - r.avant.z); check('… et l’on est reposé quelques mètres en arrière  (' + d.toFixed(1) + ' m)', d > 1.5 && d < 25, r);
    /* encore planté au même endroit : le reposer quatre mètres en arrière le remettrait dans le même piège, sans fin */
    const encore = () => p.evaluate(async () => { const P = B.jeu(), a = B.releve(P); P.secours = true; P.redresser(); await B.attendre(() => !P.fige, 30); const b = B.releve(P), q = P.M.reprise; return { loin: Math.hypot(b.x - a.x, b.z - a.z), porte: Math.hypot(b.x - q.x, b.z - q.z), passage: b.passage === a.passage, penalites: b.penalites === a.penalites }; });
    const deux = await encore(), trois = await encore(), quatre = await encore();
    check('« Repartir » une deuxième fois au même endroit : douze mètres plus tôt  (' + deux.loin.toFixed(1) + ' m)', deux.loin > 11 && deux.loin < 25 && deux.passage && deux.penalites, deux);
    check('… une troisième : vingt-cinq  (' + trois.loin.toFixed(1) + ' m)', trois.loin > 24 && trois.loin < 45 && trois.passage && trois.penalites, trois);
    check('… une quatrième : à la dernière porte franchie', quatre.porte < 3 && quatre.passage && quatre.penalites, quatre);
    /*
     * Un mur en travers, à neuf mètres. Le joueur fait ce que dit l’écran : gaz à fond quatre secondes, neuf mètres en arrière, et il reprend. « Reculez » vient tout de suite. « Rien n’y fait » n’a rien à dire
     * tant qu’il recule ou repart, ni avant la troisième prise (il sortait dès le premier mètre de recul, et comptait une prise de trop). Ses élans ont rempli la mémoire de son chemin : « Repartir » le repose quand
     * même à une douzaine de mètres, et non à la dernière porte. L’horloge est à nous. Le mur est de ceux des maisons (S.murs) : un bloc posé, lui, est une marche que la machine essaie de monter
     */
    r = await p.evaluate(async () => {
      const P = B.jeu(), H = GG.sim.test, S = P.S, RAD = Math.PI / 180, o = { dits: [], bouge: 0, repart: 0 }; P.recommencer(); await B.attendre(() => !P.fige && P.M.avance < 20, 30); H.geler(false); await B.conduire(P => P.M.avance > 180, 120); H.geler(true);
      const v = P.moi.v, c = Math.sin(v.cap * RAD), d = -Math.cos(v.cap * RAD), cap = v.cap, x = v.x + c * 9, z = v.z + d * 9, y = S.hauteur(x, z), vrais = S.murs, mur = { x: x, z: z, cap: cap, l: 18, L: 1, y0: y - 2, y1: y + 2.5, _r: 9.1 };
      S.murs = (a, b, r, l) => { let n = vrais(a, b, r, l); if (Math.hypot(x - a, z - b) < r + 9.1) { if (l) l[n] = mur; n++; } return n; }; let phase = 'av', t = 0, X = 0, Z = 0; const vraie = performance.now.bind(performance); let T = vraie(); performance.now = () => T;
      H.commander((dt, j) => { let e = ((cap - v.cap + 540) % 360) - 180; j.direction = Math.max(-1, Math.min(1, e / 20)) * (phase === 'av' ? 1 : -1); j.gaz = phase === 'av' ? 1 : 0; j.freins = phase === 'av' ? 0 : 0.7; j.arriere = false; return j; });
      for (let k = 0, prise = 1; k < 60 * 60 && prise < 4; k++) {
        T += 1000 / 60; P.avance(1 / 60, 1e9); if (k % 6 === 0) { P.dessiner(0.1); const rien = /^Rien n’y fait/.test(P.H.dit() || ''); if (rien && Math.abs(v.vitesse) > 0.5) o.bouge += 0.1; if (!o.mot && /reculez/i.test(P.H.dit() || '')) o.mot = +t.toFixed(1); if (rien && phase === 'av' && t > 1 && !o.dits[prise]) o.dits[prise] = +t.toFixed(1); } if (k % 60 === 0) await B.dort(0);
        if (phase === 'av') { t = Math.abs(v.vitesse) < 0.3 ? t + 1 / 60 : t; if (t > 4) { if (prise === 3) break; phase = 'ar'; t = 0; X = v.x; Z = v.z; } }
        else if (Math.hypot(v.x - X, v.z - Z) > 9 || (t += 1 / 60) > 8) { o['recul' + prise] = +Math.hypot(v.x - X, v.z - Z).toFixed(1); phase = 'av'; t = 0; prise++; }
      }
      performance.now = vraie; const a = B.releve(P), q = { x: P.M.reprise.x, z: P.M.reprise.z }; o.secours = P.secours; o.porte = +Math.hypot(a.x - q.x, a.z - q.z).toFixed(1); P.redresser(); H.commander(null); await B.attendre(() => !P.fige, 30); const b = B.releve(P); o.repart = +Math.hypot(b.x - a.x, b.z - a.z).toFixed(1); S.murs = vrais; return o;
    });
    check('un mur en travers : « Un mur : reculez » vient en moins de trois secondes  (' + r.mot + ' s)', r.mot > 0 && r.mot < 3, r);
    check('un mur en travers : « Rien n’y fait » attend la troisième prise, et se tait dès que la machine bouge', !r.dits[1] && !r.dits[2] && r.dits[3] > 0 && r.bouge < 0.45 && r.recul1 > 5 && r.recul2 > 5, r);
    check('… « Repartir » après ces élans : une douzaine de mètres plus tôt, pas à la dernière porte  (' + r.repart + ' m, la porte à ' + r.porte + ' m)', r.secours && r.repart > 9 && r.repart < 32 && r.porte > r.repart + 8, r);
    /* une étoile tombée se reconnaît à la pause ; « Quitter » : plus rien à reprendre */
    r = await p.evaluate(async () => {
      const o = {}, P = B.jeu(), q = P.M.objectifs; GG.sim.test.geler(false); q[1].tenu = false; q[2].tenu = null; P.e.pause(true); await B.attendre(() => document.querySelector('#sim-plein .qj-pause .qj-obj li'), 10);
      o.lignes = [...document.querySelectorAll('#sim-plein .qj-pause .qj-obj li')].map(l => l.className + ' | ' + l.textContent.replace(/\s+/g, ' ')); o.garde = B.gardee(); o.passage = P.M.passage; P.e.pause(false); P.quitter(); await B.dort(400); o.apres = B.gardee(); return o;
    });
    check('à la pause, l’étoile perdue ne se montre plus comme à gagner', r.lignes.length === 3 && /^non \|.*étoile perdue/.test(r.lignes[1]) && !/perdue/.test(r.lignes[0] + r.lignes[2]) && !/^non/.test(r.lignes[2]), r.lignes);
    const g = r.garde; check('« Quitter » : la mission rangée s’efface', !!g && g.passage === r.passage && r.apres === null, [r.apres, g && g.passage, r.passage]);
    /* la page fermée par le téléphone : le menu rend ce qui était rangé. Un parcours qui n’a plus le même nombre de portes, après une mise à jour, se reprend du départ */
    r = await p.evaluate(async g => { localStorage.setItem('gg-quad-mission', JSON.stringify({ t: Date.now(), m: g.m, a: g.a, n: g.n, g: g.g })); const o = { e: await B.lancer({ mission: 'speciale-esteron', connue: true, garde: g.g }) }; o.r = B.releve(B.jeu()); B.jeu().quitter(); await B.dort(400); o.apres = B.gardee(); return o; }, g);
    check('la mission rangée reprend à la même porte, au même temps, sans carton ; quittée, elle s’efface', r.e === null && r.r.passage === g.passage && Math.abs(r.r.temps - g.temps) < 1.5 && r.r.phase === 'route' && !r.r.carton && r.apres === null, [r, g.passage, g.temps]);
    r = await p.evaluate(async g => { g.g.etats.push('avenir'); localStorage.setItem('gg-quad-mission', JSON.stringify({ t: Date.now(), m: g.m, a: g.a, n: g.n + 1, g: g.g })); const o = { e: await B.lancer({ mission: 'speciale-esteron', connue: true, garde: g.g }) }; o.r = B.releve(B.jeu()); o.apres = B.gardee(); B.jeu().quitter(); return o; }, g);
    check('… un parcours qui a changé depuis : on repart du départ, et elle s’efface', r.e === null && r.r.passage === 0 && r.r.temps < 2 && r.apres === null, r);
    /* deux pièges à onze mètres l’un de l’autre : le second compte pour lui-même (compté pour le même, il renvoyait derrière le premier). La partie recommencée ne se souvient pas des pièges de la précédente */
    r = await p.evaluate(async () => {
      await B.dort(400); const o = [await B.lancer({ mission: 'lapiaz', connue: true })], P = B.jeu(), va = async m => { await B.conduire(P => P.M.avance > m, 60); GG.sim.test.geler(true); const a = B.releve(P); P.secours = true; P.redresser(); await B.attendre(() => !P.fige, 30); const b = B.releve(P); o.push(+Math.hypot(b.x - a.x, b.z - a.z).toFixed(1)); };
      await va(30); await va(41); for (let k = 0; k < 2; k++) { P.recommencer(); await B.attendre(() => !P.fige && P.M.avance < 20, 30); await va(41); } P.quitter(); return o;
    });
    check('un autre piège, onze mètres plus loin, ou une partie recommencée : quelques mètres seulement  (' + r.slice(1).join(', ') + ' m)', r[0] === null && r.length === 5 && r.slice(1).every(m => m > 1.5 && m < 9), r); await p.context().close();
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
      /* une seconde et demie de gaz : au-delà, cette machine-là atteint l’allure que la piste permet, et l’aide freine d’elle-même (le feu s’allume alors, et c’est juste) */
      o.roule = tient(0.7, 0, 90); o.kmh = v.vitesse * 3.6; o.freine = tient(0, 0.8, 40); GG.sim.test.commander(null); GG.sim.test.finir(null); await B.dort(500); o.remise = mec.par[i] !== T.X.length / 12 - 1; return o;
    });
    check('la roue de secours n’y est plus, le reste de la machine si', r.roue && r.caisse, r);
    check('le bac est posé au fond, entre les flancs et sous les tubes de la cage', r.bac < 0.02 && r.large <= 0.72 && r.haut < 1.33, r);
    check('le feu stop s’allume quand on freine, pas quand on accélère', r.kmh > 8 && r.roule === 0 && r.freine > 15, r);
    check('la partie finie, la roue de secours est rendue aux autres Tarasques', r.remise, r); await p.context().close();
  }

  /* à plusieurs : une page, le relais d’ici, des amis simulés, et de quoi regarder ce qui se passe */
  async function salle() {
    const A = require('../outils/amis-quad.js'), relais = await A.relais(), p = await page();
    return { A, relais, p, RAD: Math.PI / 180, voit: (f, s, a) => p.waitForFunction(f, a, { timeout: s * 1000, polling: 60 }).then(() => true, () => false), ami: n => p.evaluate(n => B.ami(n), n), mots: () => p.evaluate(() => B.mots.slice(-6)),
      moi: () => p.evaluate(() => { const v = B.jeu().moi.v; return { x: v.x, z: v.z, cap: v.cap, phase: B.jeu().phase }; }), fin: async () => { await A.fin(); check('aucun ami n’a cherché un autre relais que celui d’ici', !A.interdites.length, A.interdites); await p.context().close(); } };
  }

  if (veut('a-plusieurs')) {
    console.log('--- À plusieurs : une balade avec des amis simulés, par le relais d’ici');
    const { A, relais, p, RAD, voit, ami, mots, moi, fin } = await salle(), cdp = await p.context().newCDPSession(p); let r, x;
    const doigt = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }] }), centre = s => p.evaluate(s => { const r = document.querySelector('#sim-plein ' + s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, s);
    /* l’hôte ouvre le salon dans la page ; Léa y entre. Les deux téléphones chargent ensemble, le sien plus vite : elle est en piste pendant que le mien prépare encore la sienne */
    const code = await p.evaluate(([u, r]) => B.salon(u, r), [relais.url, { carte: 'barnabe', heure: 11, meteo: 'beau', jeu: 'balade', parcours: '', depart: 'lune' }]);
    const lea = await A.ami({ code, nom: 'Léa', vehicule: 'sauterelle', couleur: '#2f7fd0' });
    await p.evaluate(() => B.partir()); check('le départ donné par l’hôte arrive chez l’amie', await A.jusque(() => lea.E.sortie === 1, 30), lea.E.sortie);
    const charge = p.evaluate(l => B.lancer({ libre: l, ensemble: true, avec: ['sauterelle'] }), LIBRE); await lea.terrain('barnabe');
    const d = lea.S.departs.find(q => q.id === 'lune'), c = lea.S.pistePres(d.x, d.z, 60, {}), sens = Math.cos((c.cap - d.cap) * RAD) >= 0 ? 1 : -1;
    const place = (f, m) => { const q = f.S.surPiste(c.piste, c.s + sens * m, {}); return f.poser(q.x, q.z, (q.cap + (sens > 0 ? 0 : 180)) % 360); };      /* à m mètres du départ, le long de la piste */
    place(lea, 30).tourne().entre(); r = await charge; await p.evaluate(() => B.ecoute());
    x = await voit(() => { const a = B.ami('Léa'); return !!a && a.visible && a.present > 0.95 && a.nom_vu > 0.5; }, 40); r = { charge: r, a: await ami('Léa') };
    check('elle est là quand mon écran s’ouvre : sur sa machine, à sa couleur, son prénom au-dessus d’elle', r.charge === null && x && /^sauterelle #2f7fd0/.test(r.a.modele), r);
    place(lea, 4); x = await voit(() => { const a = B.ami('Léa'); return a.visible && a.present > 0.95 && a.distance < 4.5 && a.nom_vu === 0 && !/Léa/.test(a.liste); }, 20); check('… de tout près, plus de prénom', x, await ami('Léa'));      /* bien là : pendant qu’elle change de place, son prénom s’éteint de toute façon */
    place(lea, -45); x = await voit(() => { const a = B.ami('Léa'); return a.nom_vu === 0 && /Léa 4\d\sm/.test(a.liste); }, 20); check('… derrière moi : une flèche et une distance', x, await ami('Léa'));

    /* la pause n’arrête que moi, et ce qu’elle montre vit : Léa roule pendant ce temps ; « Rejoindre » */
    await p.evaluate(() => B.jeu().e.pause(true)); await p.waitForTimeout(300); place(lea, 170); x = await voit(() => /à 1[4-9]\d\sm/.test(B.textes('.qj-gens').join()) && B.textes('.qj-gens button').join() === 'Rejoindre', 20); await A.attends(1500);
    r = await p.evaluate(() => { const P = B.jeu(); return { halte: P.halte, ecran: !!P.e.enPause, gens: B.textes('.qj-gens') }; }); const n = lea.E.joueurs.find(j => j.id === 'h');
    check('« Pause » n’arrête que ma machine : l’image tourne, mes nouvelles partent toujours, les distances changent sous mes yeux', x && r.halte && !r.ecran && n.la && n.nouvelles === 1 && lea.vus.h.present === 1, { x, r, n });
    /* sa carte : un vrai doigt sur Léa. Ses marges sont lues, jamais refaites, après le toucher */
    await p.evaluate(() => document.querySelector('#sim-plein .qj-pause [data-a="carte"]').click()); await voit(() => !!B.jeu().volet && !!document.querySelector('#sim-plein .qj-topo canvas'), 10); await p.waitForTimeout(900);
    const sur = await p.evaluate(([a, b]) => { const t = B.jeu().topo, c = document.querySelector('#sim-plein .qj-topo canvas'), r = c.getBoundingClientRect(), o = { d: 1e9 }; window.MARGES = B.jeu().volet.coin(); for (let y = 0; y < r.height; y += 4) for (let x = 0; x < r.width; x += 4) { const q = t.toucher(x, y), d = Math.hypot(q.x - a, q.z - b); if (d < o.d) { o.d = d; o.x = r.left + x; o.y = r.top + y; } } o.coin = MARGES.coin; return o; }, [lea.v.x, lea.v.z]);
    await doigt('touchStart', sur.x, sur.y); await p.waitForTimeout(70); await doigt('touchEnd'); x = await voit(() => B.textes('.qj-topo .cote button').join() === 'Fermer,Où suis-je,Rejoindre Léa', 10);
    r = await p.evaluate(() => { const a = document.querySelector('#sim-plein .qj-topo canvas').getBoundingClientRect(), b = document.querySelector('#sim-plein .qj-topo .cote').getBoundingClientRect(), o = { coin: MARGES.coin, bas: Math.round(b.bottom - a.top), d: MARGES.d, large: Math.round(a.right - b.left), mots: B.textes('.qj-topo .cote button') }; document.querySelector('#sim-plein [data-a="carte-fermer"]').click(); return o; }); await p.waitForTimeout(400);
    check('la carte : toucher Léa propose de la rejoindre, et rien ne se cache derrière ce bouton non plus', x && sur.d < 12 && r.coin > sur.coin + 40 && Math.abs(r.coin - r.bas) <= 1 && Math.abs(r.d + 4 - r.large) <= 1, { sur, r });
    x = await p.evaluate(() => B.touche(/^Rejoindre$/)) === 1 && await voit(() => { const P = B.jeu(); return !P.halte && !P.fige && B.ami('Léa').distance < 26; }, 30); r = Object.assign({ mots: await mots(), reprend: await p.evaluate(() => B.jeu().reprend || 0) }, await moi());
    r.d = Math.hypot(lea.v.x - r.x, lea.v.z - r.z); r.ecart = ((Math.atan2(lea.v.x - r.x, r.z - lea.v.z) / RAD - r.cap) % 360 + 540) % 360 - 180; r.piste = !!lea.S.pistePres(r.x, r.z, 4, {});
    check('« Rejoindre » : posé sur la piste, tout près d’elle, tourné vers elle, et l’on repart sans décompte', x && r.d > 5 && r.d < 25 && Math.abs(r.ecart) < 6 && r.piste && !(r.reprend > 0) && r.mots.some(m => /près de Léa/.test(m)), r);

    /* mon téléphone se verrouille en roulant : l’annonce part avant qu’il ne s’endorme, et rien ne part ensuite. Au réveil, le panneau « Pause », puis on repart */
    const ou = await moi(), elle = { x: lea.v.x, z: lea.v.z, cap: lea.v.cap }; place(lea, 130); await p.evaluate(() => GG.sim.test.commander((dt, j) => { j.gaz = 1; j.freins = 0; return j; })); x = await voit(() => B.jeu().moi.v.vitesse > 5, 30);
    const dodo = await p.evaluate(() => {
      B.cache = oui => { for (const [k, v] of [['hidden', oui], ['visibilityState', oui ? 'hidden' : 'visible']]) if (oui) Object.defineProperty(document, k, { configurable: true, get: () => v }); else delete document[k]; document.dispatchEvent(new Event('visibilitychange')); };
      B.cache(true); B.rend = B.muette(); const v = B.jeu().moi.v; return { x: v.x, z: v.z, vitesse: v.vitesse, dort: B.jeu().e.enPause };
    }), dela = () => Math.hypot(lea.vus.h.x - dodo.x, lea.vus.h.z - dodo.z);
    const vite = await A.jusque(() => Math.hypot(lea.vus.h.v.x, lea.vus.h.v.z) < 0.1 && dela() < 0.4, 1.4), pres = lea.vus.h.present; await A.attends(2500); r = { dodo, vite, pres, ensuite: dela() };
    check('mon téléphone se verrouille à ' + Math.round(3.6 * dodo.vitesse) + ' km/h : l’amie me voit m’arrêter là, aussitôt, et rien ne roule tout seul ensuite', x && dodo.dort && vite && pres > 0.95 && r.ensuite < 0.4, r);
    await p.evaluate(() => { B.rend(); B.cache(false); }); x = await voit(() => B.jeu().halte && !B.jeu().e.enPause && !!document.querySelector('#sim-plein .qj-pause'), 10); await p.waitForTimeout(700);
    const pose = await p.evaluate(() => { const v = B.jeu().moi.v; return { x: v.x, z: v.z, vitesse: v.vitesse }; }), glisse = Math.hypot(pose.x - dodo.x, pose.z - dodo.z); check('… au réveil, ma machine est à l’arrêt là où elle me voyait, sans finir son élan derrière le panneau', Math.abs(pose.vitesse) < 0.5 && glisse < 0.8, { dodo, pose, glisse });
    await p.evaluate(() => { GG.sim.test.commander(null); B.jeu().e.pause(false); }); await voit(() => !B.jeu().halte, 10);
    check('… au réveil : le panneau « Pause », et elle me revoit, à la même place', x && await A.jusque(() => lea.vus.h.present > 0.95 && dela() < 3, 15), { x, present: lea.vus.h.present, la: dela() });
    await p.evaluate(m => GG.sim.test.aller(m.x, m.z, m.cap), ou); lea.poser(elle.x, elle.z, elle.cap); await voit(() => B.ami('Léa').distance < 26 && B.ami('Léa').present > 0.95, 20);      /* chacun où il était */

    /* les signes, d’un doigt : la bulle, glisser, lever ; le klaxon */
    let [u, w] = await centre('.qj-signe[data-s="signe"]'); await doigt('touchStart', u, w); await voit(() => document.querySelector('#sim-plein .qj-mots').classList.contains('on'), 10); [u, w] = await centre('.qj-mots [data-m="attends"]'); await doigt('touchMove', u + 30, w); await p.waitForTimeout(60); await doigt('touchMove', u, w); await p.waitForTimeout(60); await doigt('touchEnd');
    [u, w] = await centre('.qj-signe[data-s="klaxon"]'); await doigt('touchStart', u, w); await doigt('touchEnd'); x = await A.jusque(() => lea.dits.some(q => q[0] === 'geste' && q[2] === 'attends') && lea.dit('klaxon', 'h'), 15); lea.E.dire('geste', 'merci');
    check('un mot en glissant le doigt, un klaxon d’un toucher : elle les reçoit ; le sien s’affiche', await voit(() => B.mots.some(m => /^Léa\s: merci\s!$/.test(m)), 15) && x, { mots: await mots(), dits: lea.dits.slice(-4) });

    /* le treuil, des deux côtés */
    /* d’abord tout contre moi, derrière, gaz ouverts et sans avancer : elle me pousse ; puis là où elle était, devant, plantée */
    r = await moi(); const la = { x: lea.v.x, z: lea.v.z, cap: lea.v.cap }; lea.poser(r.x - 2.6 * Math.sin(r.cap * RAD), r.z + 2.6 * Math.cos(r.cap * RAD), r.cap).fait('patine'); x = await voit(() => { const a = B.ami('Léa'); return a.peine > 2 && a.distance < 3.4; }, 30); await p.waitForTimeout(2500);
    check('une amie qui me pousse, gaz ouverts sans avancer : on ne la dit pas en panne', x && !(await p.evaluate(() => B.mots.some(m => /n’avance plus/.test(m)))), [x, await ami('Léa'), await mots()]);
    lea.poser(la.x, la.z, la.cap); x = await voit(() => B.mots.some(m => /^Léa n’avance plus/.test(m)), 30); check('une amie plantée tout près : on me propose le treuil', x, await mots());
    await voit(() => { const b = document.querySelector('#sim-plein .sim-rond[data-id="treuil"]'); return !!b && b.offsetWidth > 40; }, 15); [u, w] = await centre('.sim-rond[data-id="treuil"]'); await doigt('touchStart', u, w); await p.waitForTimeout(120); await doigt('touchEnd'); x = await A.jusque(() => lea.dits.some(q => q[0] === 'cable' && q[1] === 'h' && q[2].a === lea.E.moi), 15);
    const avant = await moi(), l0 = { x: lea.v.x, z: lea.v.z }; await p.waitForTimeout(400); await doigt('touchStart', u, w); r = await A.jusque(() => Math.hypot(lea.v.x - l0.x, lea.v.z - l0.z) > 0.4, 40); await doigt('touchEnd'); const apres = await moi();
    /* le temps que sa machine cède chez elle et que je le voie, le câble s’enroule et tire la mienne : de 3 à 9 cm ici, 13 sur une machine lente de GitHub, conduite ancienne ou neuve ; toujours moins de la moitié de son chemin à elle */
    check('… le câble tient à sa machine ; bouton tenu, c’est elle qui vient, mes freins tiennent', x && r && Math.hypot(apres.x - avant.x, apres.z - avant.z) < 0.2, { x, r, elle: Math.hypot(lea.v.x - l0.x, lea.v.z - l0.z), moi: Math.hypot(apres.x - avant.x, apres.z - avant.z), mots: await mots() });
    await p.evaluate(() => { const P = B.jeu(); P.ens.lacher(P.moi.v); }); lea.fait('arret'); check('… lâché, elle le sait', await A.jusque(() => lea.dits.some(q => q[0] === 'cable' && q[2].a === null), 15), lea.dits.slice(-3));
    const tom = await A.ami({ code, nom: 'Tom', vehicule: 'tarasque', couleur: '#e0a020' }); await tom.terrain('barnabe'); tom.poser(apres.x - 8 * Math.sin(apres.cap * RAD), apres.z + 8 * Math.cos(apres.cap * RAD), apres.cap).tourne().entre();
    x = await voit(() => { const a = B.ami('Tom'); return !!a && a.visible && a.present > 0.95 && /^tarasque #e0a020/.test(a.modele); }, 60); check('un ami arrive en pleine partie, sur une machine que mon téléphone n’avait pas préparée : je le vois, sur la sienne', x, await ami('Tom'));
    x = await A.jusque(() => tom.E.accrocher(tom.v, 'h'), 20); tom.fait('tire');      /* le temps que son téléphone sache où je suis */
    r = await voit(() => B.jeu().ens.etat().tire === 'Tom' && B.mots.some(m => /^Tom vous tire avec son treuil\s: un filet de gaz$/.test(m)), 20); const vient = await voit(m => Math.hypot(B.jeu().moi.v.x - m.x, B.jeu().moi.v.z - m.z) > 0.15, 40, apres);
    check('… il m’accroche : je le sais, et ma machine vient', !!x && r && vient, { x, r, vient, mots: await mots() }); tom.fait('arret');
    /* mes nouvelles se perdent une seconde ou deux : son câble se détend, puis se retend. On n’en dit rien */
    r = await p.evaluate(async () => { const X = B.jeu().ens, n = B.mots.length, o = {}, rend = B.muette(); o.perdu = await B.attendre(() => !X.etat().tire, 7); rend(); o.repris = await B.attendre(() => X.etat().tire === 'Tom', 12); await B.dort(4500); o.tire = X.etat().tire; o.mots = B.mots.slice(n); return o; });
    check('… un trou de réseau pendant qu’il me tire : le câble se retend, sans un mot', r.perdu && r.repris && r.tire === 'Tom' && !r.mots.some(m => /décroché|vous tire|s’accroche/.test(m)), r);
    /* contre un mur, gaz ouverts, son câble tendu : « Rien n’y fait : touchez « Repartir » » lâcherait le câble. Il attend donc dix secondes sans avancer d’un mètre ; mais s’il tire vraiment pour rien, il faut bien le dire */
    r = await p.evaluate(async () => {
      const P = B.jeu(), H = GG.sim.test, S = P.S, v = P.moi.v, c = Math.sin(v.cap * Math.PI / 180), d = -Math.cos(v.cap * Math.PI / 180), x = v.x + c * 2.6, z = v.z + d * 2.6, o = { rien: 0, tire: 0, plante: 0, n: 0 }, mur = S.poser({ genre: 'bloc', x: x, y: S.hauteur(x, z) - 0.5, z: z, cap: v.cap, a: 9, b: 2.4, c: 1.5, nature: 0 });
      H.commander((dt, j) => { j.gaz = 1; j.freins = j.direction = 0; return j; }); const t0 = performance.now(); for (; o.n < 450 && !o.rien; o.n++) { await B.dort(100); o.tire += P.ens.etat().tire === 'Tom' ? 1 : 0; o.plante += Math.abs(v.vitesse) < 0.3 ? 1 : 0; if (/^Rien n’y fait/.test(P.H.dit() || '')) o.rien = +((performance.now() - t0) / 1000).toFixed(1); } H.commander((dt, j) => { j.gaz = 0; return j; }); await B.dort(300); H.commander(null); S.oter(mur); return o;
    });
    check('… contre un mur, au bout de son câble : dix secondes de patience, puis « Rien n’y fait »', r.tire >= r.n - 5 && r.plante > 60 && r.rien > 9.5, r);
    x = await voit(() => /Lâcher/.test(document.querySelector('#sim-plein .sim-rond[data-id="treuil"]').textContent) && !B.jeu().ancre, 15); [u, w] = await centre('.sim-rond[data-id="treuil"]'); await doigt('touchStart', u, w); await p.waitForTimeout(90); await doigt('touchEnd');
    check('… « Lâcher », à la place du treuil et de son repère : son câble se défait, et il le sait', x && await A.jusque(() => tom.dit('lache', 'h') && !tom.v.treuil, 15) && await voit(() => !B.jeu().ens.etat().tire, 15), { x, dits: tom.dits.slice(-4), mots: await mots() });

    /* son téléphone se tait, puis reparle ; elle s’en va */
    lea.dort(true); x = await voit(() => !B.ami('Léa').visible && B.mots.some(m => /^Léa n’a plus de réseau/.test(m)), 40); r = await p.evaluate(() => { const P = B.jeu(); return { phase: P.phase, fige: !!P.fige, halte: P.halte, tom: B.ami('Tom').visible }; }); lea.dort(false);
    check('son téléphone se tait : elle s’efface, et rien ne s’arrête ici ; il reparle : elle est là', x && r.phase === 'route' && !r.fige && !r.halte && r.tom && await voit(() => B.ami('Léa').present > 0.95 && B.mots.some(m => /^Léa est de retour/.test(m)), 30), { x, r, a: await ami('Léa'), mots: await mots() });
    lea.part(); check('elle s’en va : on le dit, et sa place se libère', await voit(() => !B.ami('Léa') && B.mots.some(m => /^Léa s’en va/.test(m)), 20), await mots());
    /* arrêté, un ami me rentre dedans : sans rien toucher, je freine un instant après le choc ; sinon ma machine partait rouler seule, sur quinze à quarante mètres */
    /* contre le mur puis au bout du câble, la mienne a glissé jusqu’où la pente passe quatre degrés, nez en bas : sans frein elle y roule au pas, et c’est voulu. On la repose à plat, où elle était */
    await p.evaluate(async m => { await GG.sim.test.aller(m.x, m.z, m.cap); await B.dort(1200); }, apres);
    const ici = await moi(), dx = Math.sin(ici.cap * RAD), dz = -Math.cos(ici.cap * RAD); tom.poser(ici.x - 16 * dx, ici.z - 16 * dz, ici.cap).fait('vers', 7, { x: ici.x + 9 * dx, z: ici.z + 9 * dz });
    /* au-dessus de 1,6 m/s et passé l’image du choc : plus lente, ou à cette image-là, l’aide tenait déjà la machine */
    await p.evaluate(() => { const P = B.jeu(), X = P.ens, f = X.envoyer; B.choc = { n: 0, serre: 0, vite: 0 }; X.envoyer = v => { const u = Math.hypot(v.v.x, v.v.z), c = B.choc; if (u > 1) c.n++; if (c.n > 3 && u > 1.6 && P.ordres.freins === 1) c.serre++; c.vite = Math.max(c.vite, u); f(v); }; });
    x = await voit(() => B.choc.vite > 2, 30); tom.fait('arret'); r = await voit(() => { const v = B.jeu().moi.v.v; return v.x * v.x + v.z * v.z < 0.02; }, 20); const fini = await moi(), loin = Math.hypot(fini.x - ici.x, fini.z - ici.z), choc = await p.evaluate(() => B.choc);
    check('percuté à l’arrêt, à ' + Math.round(3.6 * choc.vite) + ' km/h : mes freins se serrent tout seuls, et je finis à ' + loin.toFixed(1) + ' m', x && r && choc.serre > 0 && loin < 14, { x, r, loin, choc, a: await ami('Tom') });
    /* couché sur le côté : le bouton paraît, et un doigt suffit ; l’ami l’a vu */
    await p.evaluate(() => { const S = B.jeu().moi.v._s, h = Math.PI * 0.62, z = Math.sin(h / 2), w = Math.cos(h / 2), a = S.qx, b = S.qy, c = S.qz, d = S.qw; S.qx = a * w + b * z; S.qy = b * w - a * z; S.qz = c * w + d * z; S.qw = d * w - c * z; S.gy += 0.5; });
    x = await voit(() => { const b = document.querySelector('#sim-plein .sim-rond[data-id="redresser"]'); return B.jeu().moi.v.retourne > 0 && !!b && b.offsetWidth > 40 && /Relever/.test(b.textContent); }, 25) && await A.jusque(() => tom.vus.h.retourne > 0, 10); [u, w] = await centre('.sim-rond[data-id="redresser"]'); await doigt('touchStart', u, w); await p.waitForTimeout(90); await doigt('touchEnd');
    check('couché sur le côté : « Relever » obéit au doigt, à plusieurs aussi', x && await voit(() => { const v = B.jeu().moi.v; return !(v.retourne > 0) && Math.abs(v.roulis) < 40 && v.auSol > 1; }, 20), await p.evaluate(() => { const v = B.jeu().moi.v; return { retourne: v.retourne, roulis: v.roulis, auSol: v.auSol }; }));
    /* dans une fosse de vase, conduite « Assistée » : l’aide coupe les gaz dès que ça patine, mes roues tournent à peine. L’ami sait pourtant que je ne m’en sors pas. La mare des sorties libres rend toujours la machine : on lui donne ici les soixante centimètres de la mission « treuil » */
    await p.evaluate(async () => { const P = B.jeu(), m = P.balade.liste.find(q => /mare/i.test(q.nom)), f = P.S.vase; P.S.vase = (x, z) => f(x, z) && 0.6; await GG.sim.test.aller(m.x, m.z, m.cap || 0); GG.sim.test.commander((dt, j) => { j.gaz = 1; j.freins = 0; return j; }); });
    x = await A.jusque(() => tom.vus.h.plante, 40); r = await p.evaluate(() => { const v = B.jeu().moi.v; GG.sim.test.commander(null); return { plante: v.plante, vitesse: v.vitesse, patine: Math.max.apply(null, v.roues.map(q => q.patine)), conseil: v.conseil }; }); check('planté dans une fosse de vase, en « Assistée » : l’ami le sait, sans voir mes roues tourner', x && r.plante, r);
    /* « Pause » oubliée une minute : l’hôte porte la sortie, son écran reste allumé tant qu’un autre roule ; plus personne en piste, il peut s’éteindre. On repart sans toucher l’écran (une manette, un clavier) : il reste allumé */
    const minute = () => p.evaluate(async () => { const P = B.jeu(); if (!P.halte) { P.e.pause(true); await B.dort(100); } for (let k = 0; k < 620; k++) { B.image(0.1); if (k % 40 === 0) await B.dort(0); } await B.dort(50); return [P.halte, B.verrous]; });
    const avec = await minute(); tom.E.revenir(); await voit(() => B.E.joueurs.every(j => j.moi || j.ou !== 'sortie'), 20); const sans = await minute();
    tom.entre(); x = await voit(() => B.E.joueurs.some(j => !j.moi && j.ou === 'sortie'), 20) && await p.evaluate(async () => { const P = B.jeu(); for (let k = 0; k < 5; k++) B.image(0.1); await B.attendre(() => B.verrous > 0, 5); return [P.halte, B.verrous].join(); });
    check('… il l’attend, le code affiché : un ami arrive en piste, l’écran est de nouveau tenu, sans rien toucher', x === 'true,1', x); tom.E.revenir(); await voit(() => B.E.joueurs.every(j => j.moi || j.ou !== 'sortie'), 20); await minute();
    r = await p.evaluate(async () => { const P = B.jeu(), la = B.verrous; P.e.pause(false); await B.attendre(() => B.verrous > 0, 5); return [la, P.halte, B.verrous]; });
    check('« Pause » oubliée : l’écran de l’hôte reste allumé tant qu’un autre roule, puis il peut s’éteindre ; on repart, il est de nouveau tenu', avec.join() === 'true,1' && sans.join() === 'true,0' && r.join() === '0,false,1', { avec, sans, r });
    r = await p.evaluate(async () => { B.jeu().quitter(); await B.attendre(() => B.res.length && !document.getElementById('sim-plein'), 20); return { verrous: B.verrous, res: B.res, sols: B.sols, ferme: !document.getElementById('sim-plein'), toiles: document.querySelectorAll('canvas').length, etat: B.E.etat }; });
    check('« Quitter » : un résultat pour le salon ; le terrain confié à la salle est repris, la salle reste ouverte', r.res.length === 1 && r.ferme && r.toiles === 0 && r.sols[0] === true && r.sols[r.sols.length - 1] === false && r.etat === 'sortie' && r.verrous === 0, r);
    await fin();
  }

  if (veut('zone')) {
    console.log('--- À plusieurs : la zone, chacun son tour');
    const { A, relais, p, voit, ami, mots, moi, fin } = await salle(), zone = { carte: 'barnabe', heure: 11, meteo: 'beau', jeu: 'zone', parcours: 'trial-1', depart: '' }; let r, x;
    const code = await p.evaluate(([u, r]) => B.salon(u, r), [relais.url, zone]), tom = await A.ami({ code, nom: 'Tom', vehicule: 'tarasque', couleur: '#e0a020' });
    await p.evaluate(() => B.partir()); await A.jusque(() => tom.E.sortie === 1, 30); const charge = p.evaluate(l => B.lancer({ libre: l, ensemble: true, premier: true, avec: ['tarasque'] }), { jeu: 'chrono', carte: 'barnabe', vehicule: 'sanglier', parcours: 'trial-1', heure: 11 });
    await tom.terrain('barnabe'); r = await charge;
    /* c’est aussi mon tout premier départ : l’écran où l’on prend le guidon en main. La sortie peut commencer sans moi pendant ce temps : on le fait croire au jeu, le temps d’une image */
    x = await voit(() => B.jeu().phase === 'essai', 20); const mains = await p.evaluate(async () => { const v = B.jeu().moi.v, l = [], lu = t => B.attendre(() => t.test(B.textes('.qj-essai').join()), 12); await lu(/à droite/); for (const a of [2, 24, -20]) { B.assiette = a; await B.attendre(() => a === 2 || v.roues[0].braquage * a > 2, 5); l.push(+v.roues[0].braquage.toFixed(3)); if (a === 24) await lu(/à gauche/); } l.push(await lu(/à vous/)); return l; });
    check('mon premier départ : le guidon suit mes mains', x && Math.abs(mains[0]) < 0.05 && mains[1] > 0.05 && mains[2] < -0.05 && mains[3], { x, mains });
    x = await p.evaluate(() => { const P = B.jeu(), E = B.E, d = E.depart, t = E.tour; E.depart = E.heure() - 5000; E.tour = { id: 'j1', rang: 1, sur: 1 }; P.ens.regles(0.016); E.depart = d; E.tour = t; return [P.phase, P.ens.go]; });
    check('… et rien ne commence derrière cet écran', x[0] === 'essai' && !x[1], x); x = await p.evaluate(() => { clearInterval(B.capteur); return B.touche(/^Au doigt$/); }); await voit(() => B.jeu().phase === 'route', 10); check('… que je quitte pour conduire au doigt', x === 1 && await p.evaluate(() => B.regles.inclinaison === false), await p.evaluate(() => B.regles));
    await p.evaluate(() => { B.ecoute(); B.gaz = 1; GG.sim.test.commander((dt, j) => { j.gaz = B.gaz; return j; }); });
    const e0 = await moi(); x = await voit(() => /On attend Tom/.test(B.jeu().ens.etat().attente), 10); await p.waitForTimeout(1200); const e1 = await moi(), portes = await p.evaluate(() => B.jeu().M.passages.length);
    check('la zone : on attend celui qui charge encore ; gaz ouverts, personne ne part', r === null && x && Math.hypot(e1.x - e0.x, e1.z - e0.z) < 0.1, { r, x, d: Math.hypot(e1.x - e0.x, e1.z - e0.z) });
    r = await p.evaluate(() => { const c = s => document.querySelector('#sim-plein ' + s).getBoundingClientRect(), f = c('.qj-feu'), a = c('.qj-cap'); return { feu: [f.left, f.top, f.right].map(Math.round), consigne: [a.right, a.bottom].map(Math.round), texte: B.textes('.qj-cap').join() }; });
    check('… et le feu ne cache rien de la consigne', /sans s’arrêter/.test(r.texte) && (r.feu[0] >= r.consigne[0] || r.feu[1] >= r.consigne[1]), r);
    const k0 = await p.evaluate(() => { B.gaz = 0; const c = B.jeu().ens.cases[1]; return [c.x, c.z, c.cap]; }); tom.poser(k0[0], k0[1], k0[2]).tourne(); tom.E.place(portes, tom.E.sortie);
    /* le feu : j’ouvre. Pas prêt ? « Passer mon tour » : il me reviendra, une fois tout le monde passé */
    x = await voit(() => { const P = B.jeu(); return P.phase === 'route' && !P.fige && !P.ens.retenu() && B.mots.some(m => /^Vous ouvrez le trial$/.test(m)); }, 40); r = await p.evaluate(async () => { B.jeu().e.pause(true); await B.attendre(() => B.textes('.qj-pause .bas button').length, 10); return B.touche(/^Passer mon tour$/); });
    x = x && r === 1 && await voit(() => { const P = B.jeu(); return P.phase === 'spectacle' && !P.fige && P.ens.vu && P.ens.vu.nom === 'Tom' && B.mots.some(m => /^Au tour de Tom\s; ensuite, c’est à vous$/.test(m)); }, 40) && await A.jusque(() => tom.E.tour && tom.E.tour.id === tom.E.moi && tom.E.tour.puis === 'h', 10);
    check('le feu ; j’ouvre, et je passe mon tour : Tom roule, je le regarde, et je passerai en dernier', x && await p.evaluate(() => B.mots.indexOf('Vous passerez en dernier') >= 0), { r, p: await moi(), mots: await mots(), tour: tom.E.tour });
    const h0 = tom.E.heure(); for (let k = 1; k <= portes; k++) { await A.jusque(() => (tom.E.heure() - h0) / 1000 > 2 * k - 1, 60); tom.E.dire('porte', { portes: k, temps: (tom.E.heure() - h0) / 1000 }); if (k === 2) { tom.E.dire('geste', { pen: 5 }); x = await voit(() => /Tom 1\spénalité/.test(B.ami('Tom').liste), 15); r = await ami('Tom'); } }
    check('… ses pénalités, en direct, dans la liste', x && r.portes >= 1, r); tom.E.dire('arrivee', { temps: (tom.E.heure() - h0) / 1000 + 5, penalites: 5 }); await A.attends(300);
    await p.evaluate(() => B.jeu().e.pause(true)); await voit(() => B.textes('.qj-pause button').length > 0, 10); await p.waitForTimeout(300); r = await p.evaluate(() => { B.touche(/^La carte$/); return !!B.jeu().volet; }); await p.waitForTimeout(500); tom.E.suivant();
    x = r && await voit(() => !B.jeu().volet && /^Votre chrono tourne/.test(B.textes('.qj-tete small').join()) && B.textes('.qj-pause .bas button').indexOf('Abandonner') >= 0, 30); r = await p.evaluate(() => B.textes('.qj-pause'));
    check('mon tour revient pendant ma pause, la carte ouverte : elle se referme, la pause le dit aussitôt, et l’on ne passe pas deux fois', x && !/Passer mon tour/.test(r.join()), r); await p.evaluate(() => { B.gaz = 1; B.jeu().e.pause(false); });
    x = await voit(m => { const P = B.jeu(), v = P.moi.v; return P.phase === 'route' && !P.fige && !P.ens.retenu() && B.mots.some(t => /^À vous/.test(t)) && Math.hypot(v.x - P.M.depart.x, v.z - P.M.depart.z) > 0.6; }, 40); check('à mon tour : posé sur la ligne, et les gaz répondent', x, { p: await moi(), mots: await mots() });
    r = await p.evaluate(async () => { const P = B.jeu(), t = P.M.temps, h = B.E.heure(); P.e.pause(true); await B.dort(1500); P.e.pause(false); await B.attendre(() => P.M.temps - t > 1.4, 10); return { chrono: P.M.temps - t, commun: (B.E.heure() - h) / 1000 }; });
    check('… au chronomètre de tout le monde : ma pause ne l’arrête pas', r.chrono > 1.4 && Math.abs(r.chrono - r.commun) < 0.7, r);
    const question = await p.evaluate(async () => { GG.sim.test.commander(null); B.jeu().e.pause(true); await B.attendre(() => B.textes('.qj-pause button').length, 10); B.touche(/^Abandonner$/); await B.attendre(() => /Abandonner\s\?/.test(B.textes('.sim-panneau').join()), 10); const q = B.textes('.sim-panneau').join(); B.touche(/^Abandonner$/); return q; });
    x = await voit(() => B.jeu().phase === 'podium' && !!document.querySelector('#sim-plein .qj-podium'), 40); r = await p.evaluate(() => B.textes('.qj-podium').join());
    check('« Abandonner » demande confirmation ; puis le podium est pour Tom, ses pénalités et son temps écrits', x && /Votre passage s’arrêtera là/.test(question) && /Tom l’emporte/.test(r) && /Tom\s*1\spénalité\s*0:\d\d,\d/.test(r) && /Vous\s*abandon/.test(r), { question, r });
    r = await p.evaluate(async () => { B.touche(/On remet ça/); await B.attendre(() => B.res.length && !document.getElementById('sim-plein'), 20); const o = { res: B.res[0], ferme: !document.getElementById('sim-plein'), sol: B.sols[B.sols.length - 1] }; B.E.quitter(); return o; }); check('« On remet ça ! » : l’écran se referme, le salon donnera le départ suivant', r.res && r.res.suite === 'encore' && r.ferme && r.sol === false, r);
    await fin();
  }

  if (veut('course')) {
    console.log('--- À plusieurs : la course chez un ami ; son réseau tombe, puis il s’en va');
    const L = { jeu: 'chrono', carte: 'barnabe', vehicule: 'sanglier', parcours: 'speciale-barnabe', heure: 11 }, HOTE = { role: 'h', nom: 'Papi', vehicule: 'tarasque', couleur: '#e0a020', reglages: { carte: 'barnabe', heure: 11, meteo: 'beau', jeu: 'course', parcours: 'speciale-barnabe', depart: '' } };
    /* chez lui : il donne le départ, ma partie s’ouvre ; lui sur sa case, dès qu’elle est prête */
    const chez = async s => {
      const papi = await s.A.ami(HOTE); await s.p.evaluate(([u, c]) => B.salon(u, null, c), [s.relais.url, papi.E.code]); await papi.terrain('barnabe'); await s.A.jusque(() => papi.E.joueurs.length === 2 && papi.E.joueurs.every(j => j.pret || j.moi), 30); papi.E.partir(); await s.voit(() => B.E.sortie === 1, 30);
      const e = await s.p.evaluate(l => B.lancer({ libre: l, ensemble: true, avec: ['tarasque'] }), L); await s.p.evaluate(() => B.ecoute()); const x = e === null && await s.voit(() => B.jeu().phase === 'route' && !B.jeu().fige, 60), c = await s.p.evaluate(() => { const c = B.jeu().ens.cases[0]; return [c.x, c.z, c.cap, B.jeu().M.passages.length]; });
      papi.poser(c[0], c[1], c[2]).fait('arret').tourne(); papi.E.place(c[3], papi.E.sortie); return { papi, x, portes: c[3], podium: () => s.p.evaluate(() => B.textes('.qj-podium').join()) };
    };
    const s = await salle(), { A, p, voit, mots, moi, fin } = s, c = await chez(s), { papi, portes, podium } = c; let r, x = c.x;
    check('sur la grille avec Papi : le feu passe au vert pour nous deux', x && await voit(() => B.jeu().ens.etat().go, 40) && papi.E.depart === await p.evaluate(() => B.E.depart), [await moi(), await mots()]);
    /* « Pause » en plein élan : la machine freine, et court encore quelques mètres. La porte qu’elle y franchit compte */
    x = await p.evaluate(() => B.pauseSur(1)) && await voit(() => Math.abs(B.jeu().moi.v.vitesse) < 0.3, 20); r = await p.evaluate(() => { const P = B.jeu(), M = P.M; return Object.assign({ halte: P.halte, passage: M.passage, penalites: M.penalites, temps: M.temps }, B.pause); }); x = x && await voit(t => B.jeu().M.temps > t + 0.2, 10, r.temps);
    check('« Pause » à ' + Math.round(3.6 * r.vite) + ' km/h, juste avant une porte : franchie en freinant, elle compte ; et le chronomètre court toujours', x && r.halte && r.passage === 1 && r.penalites === r.avant, r); await p.evaluate(() => { GG.sim.test.commander(null); B.jeu().e.pause(false); });
    papi.coupe(true); x = await voit(() => B.mots.some(m => /^Papi n’a plus de réseau\s?: on l’attend$/.test(m)) && /Papi sans réseau/.test(B.jeu().ens.etat().liste.join()), 40); r = await p.evaluate(() => { const P = B.jeu(); return { phase: P.phase, halte: P.halte, liste: P.ens.etat().liste, panne: B.E.panne() }; });
    check('son réseau tombe : on me le dit, avec son prénom, et ma course continue', x && r.phase === 'route' && !r.halte && /^(hote|veille)$/.test(r.panne), { r, mots: await mots() });
    /* l’arbitre, à son retour, ne croira pas une porte toutes les secondes : on lui laisse le temps que l’on aurait mis */
    await voit(n => B.E.heure() - B.E.depart > 2050 * n, 90, portes); await p.evaluate(n => B.pauseSur(n), portes); x = await voit(() => B.jeu().phase === 'podium' && !B.jeu().halte && !!document.querySelector('#sim-plein .qj-podium'), 40); r = await podium(); const temps = await p.evaluate(() => B.jeu().res.temps);
    check('l’arrivée franchie, « Pause » à peine touchée, et Papi toujours sans réseau : la course s’achève, mon temps est au podium, à confirmer', x && /Parcours bouclé/.test(r) && /1\s*Vous\s*\d:\d\d,\d/.test(r) && /À confirmer quand Papi sera de retour/.test(r), { x, r, p: await moi() });
    papi.coupe(false); x = await voit(() => !/À confirmer/.test(B.textes('.qj-podium').join()), 60); r = papi.E.classement.find(c => c.id !== papi.E.moi); check('… il revient : il a lu mon arrivée, et c’est le même temps', x && r.etat === 'arrive' && Math.abs(r.temps - temps) < 0.2, { x, r, temps, podium: await podium() });
    /* « J’en suis ! » : il le voit, et repart ; mon écran se referme pour la sortie suivante. Cette fois, il s’en va pour de bon avant le feu */
    await p.evaluate(() => B.touche(/^J’en suis/)); x = await A.jusque(() => papi.dits.some(d => d[0] === 'geste' && d[2] && d[2].encore), 15); r = await podium(); check('« J’en suis ! » : il le sait, et l’on me dit ce que l’on attend', x && /Vous en êtes\. Papi donne le départ\./.test(r) && !/J’en suis/.test(r), { x, r });
    r = await p.evaluate(async () => { const la = B.verrous; for (let k = 0; k < 620; k++) { B.image(0.1); if (k % 40 === 0) await B.dort(0); } await B.dort(50); return [la, B.verrous, B.jeu().phase].join(); });
    check('une minute au podium, à attendre la course d’après : l’écran reste tenu', r === '1,1,podium', r);
    papi.E.revenir(); papi.E.pret(true, 1); papi.E.partir(); x = await voit(() => B.res.length && !document.getElementById('sim-plein'), 40); r = await p.evaluate(() => B.res[0]); check('… il donne le départ : mon écran se referme pour la course suivante', x && r && r.suite === 'encore', r);
    await p.evaluate(() => B.E.pret(true, 1)); await p.evaluate(l => B.lancer({ libre: l, ensemble: true, avec: ['tarasque'] }), L); await p.evaluate(() => B.ecoute()); await voit(() => /On attend Papi/.test(B.jeu().ens.etat().attente), 40); papi.part();
    x = await voit(() => { const e = B.jeu().ens.etat(); return e.seul && e.go && !e.retenu && B.mots.some(m => /la piste est à vous$/.test(m)); }, 30); await p.evaluate(n => B.pauseSur(n), portes); r = [x, await voit(() => B.jeu().phase === 'podium' && !!document.querySelector('#sim-plein .qj-podium'), 40), await podium()];
    check('il ferme la sortie avant le feu : la piste est à moi, le chronomètre part quand même, et mon arrivée est au podium', r[0] && r[1] && /Parcours bouclé/.test(r[2]) && /Revenir/.test(r[2]) && !/Personne|J’en suis|On remet/.test(r[2]), { r, mots: await mots() });
    await fin();
    /* une autre sortie, qu’il referme en pleine course : de lui, plus rien n’est sûr. Il quitte la liste, sans rang ni porte figés, et le podium ne le dit pas « en piste » */
    const t = await salle(), d = await chez(t); r = [await t.voit(() => { const e = B.jeu().ens.etat(); return e.go && /Papi/.test(e.liste.join()); }, 40)]; d.papi.part(); r.push(await t.voit(() => B.jeu().ens.etat().seul, 30)); await t.p.waitForTimeout(600); r.push(await t.p.evaluate(() => B.jeu().ens.etat().liste));
    await t.p.evaluate(n => B.pauseSur(n), d.portes); r.push(await t.voit(() => B.jeu().phase === 'podium' && !!document.querySelector('#sim-plein .qj-podium'), 40), await d.podium());
    check('il ferme la sortie en pleine course : il quitte la liste, et le podium ne le dit pas en piste', r[0] && r[1] && !r[2].length && r[3] && /Parcours bouclé/.test(r[4]) && !/en piste/.test(r[4]), r);
    await t.fin();
  }

  /* le menu, le salon et la partie s’accordent : c’est ici que l’on verrait qu’ils ne se comprennent plus. Le téléphone est tenu debout, le jeu se couche tout seul */
  if (veut('salon')) {
    console.log('--- À plusieurs : par le vrai menu et le vrai salon');
    const { A, relais, p, voit, fin } = await salle(); let x;
    await p.addInitScript(u => { const S = window.WebSocket; window.WebSocket = class extends S { constructor(v, q) { if (String(v).indexOf(u) !== 0) { window.INTERDIT = String(v); throw new Error('relais interdit pendant les essais : ' + v); } super(v, q); } }; }, relais.url);
    await p.evaluate(u => { localStorage.setItem('gg-relais', u); localStorage.setItem('gg-quad', JSON.stringify({ reglages: { commande: 'doigt', qualite: 'eco' } })); localStorage.setItem('gg-profil', JSON.stringify({ nom: 'Papa', av: 0, teinte: 0 })); }, relais.url); await p.setViewportSize({ width: 390, height: 844 });
    const entre = async (suite, s) => { await p.goto(URL + suite); await p.waitForSelector(s, { state: 'attached' }); await p.evaluate(banc); }, touche = async s => { await p.waitForSelector(s); await p.evaluate(() => { const V = GG.byId.quad._V; if (V) { V.quand = 0; V.touche = null; } }); await p.click(s); };
    const lit = (m, s) => voit(([m, s]) => { const e = document.querySelector(s); return !!e && new RegExp(m).test(e.innerText.replace(/\s+/g, ' ')); }, 120, [m, s]), texte = s => p.evaluate(s => { const e = document.querySelector(s); return e && e.innerText.replace(/\s+/g, ' ').slice(0, 300); }, s);
    const ouverte = () => voit(() => { const P = B.jeu(); return !!P && P.phase === 'route' && !P.fige && !!P.ens; }, 400), etat = () => p.evaluate(() => { const P = B.jeu(); return P && [P.phase, P.halte, P.ens && P.ens.etat()]; }), libre = () => p.evaluate(() => window.INTERDIT || '');
    const pres = async a => { const e = await p.evaluate(() => { const v = B.jeu().moi.v; return [v.x, v.z]; }), c = a.S.pistePres(e[0], e[1], 80, {}), q = a.S.surPiste(c.piste, c.s + 11, {}); a.poser(q.x, q.z, q.cap).fait('arret').tourne().entre(); }, vu = n => voit(n => { const a = B.ami(n); return !!a && a.visible && a.present > 0.95 && a.distance < 20; }, 40, n);
    const rentre = async (m, s) => { await p.evaluate(async m => { B.jeu().e.pause(true); await B.attendre(() => B.textes('.qj-pause button').length, 10); B.touche(new RegExp(m)); }, m); return voit(s => !document.getElementById('sim-plein') && !!document.querySelector(s), 40, s); };

    await entre('', '.game-tile[data-g="quad"]'); await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche .qd-go'); await touche('[data-a="ensemble"]'); await p.waitForSelector('.o-plusieurs .qd-ligne'); await touche('[data-a="s-creer"]'); await p.waitForSelector('.o-salon');
    const regle = (c, v) => touche('[data-a="s-regle"][data-c="' + c + '"][data-v="' + v + '"]'), lea = await A.ami({ code: (await texte('.qd-code')).replace(/\s/g, ''), nom: 'Léa', vehicule: 'sauterelle', couleur: '#2f7fd0' });
    await regle('carte', 'barnabe'); await regle('jeu', 'balade'); await lit('Léa', '.o-salon'); if (/Télécharger/.test(await texte('.qd-bas'))) await touche('[data-a="s-pret"]'); x = await lit('En route', '.qd-bas'); await touche('[data-a="s-partir"]');
    x = x && await A.jusque(() => lea.E.sortie === 1, 60); await lea.terrain('barnabe'); check('je reçois : « En route » ouvre la vraie partie, à plusieurs', x && await ouverte(), [x, await etat(), await texte('.qd-bas')]); await pres(lea); check('… l’invitée y est', await vu('Léa'), await etat());
    x = await rentre('^Au salon$', '.o-salon'); check('« Au salon » : je retrouve le salon et l’invitée, et elle le sait', x && await lit('Léa', '.o-salon') && await A.jusque(() => lea.E.joueurs.find(j => j.id === 'h').ou !== 'sortie', 20), [x, await texte('.qd-vue')]);
    lea.E.revenir(); lea.E.terrain(null); await regle('jeu', 'course'); lea.E.pret(true, 1); x = await lit('En route', '.qd-bas'); await touche('[data-a="s-partir"]'); if (await p.locator('[data-a="s-partir-oui"]').count()) await touche('[data-a="s-partir-oui"]');
    x = x && await A.jusque(() => lea.E.sortie === 2, 60) && await ouverte(); check('une course, tout de suite après : je suis sur la grille, et l’on attend l’invitée', x && await voit(() => /On attend Léa/.test(B.jeu().ens.etat().attente), 15), await etat());
    const c = await p.evaluate(() => { const P = B.jeu(), c = P.ens.cases[1]; return [c.x, c.z, c.cap, P.M.passages.length]; }); lea.poser(c[0], c[1], c[2]).fait('arret').tourne(); lea.E.place(c[3], lea.E.sortie); check('… elle arrive : le feu passe au vert pour nous deux', await voit(() => B.jeu().ens.etat().go, 40) && lea.E.depart !== null, await etat());
    check('… et rien n’a cherché un autre relais que celui d’ici', !await libre(), await libre()); lea.part();

    const papi = await A.ami({ role: 'h', nom: 'Papi', vehicule: 'tarasque', couleur: '#e0a020', reglages: { carte: 'barnabe', heure: 10, meteo: 'beau', jeu: 'balade', parcours: '', depart: 'lune' } });
    await entre('?jeu=quad&de=Papi#c=' + papi.E.code, '.o-rejoindre .qd-main'); await touche('[data-a="s-rejoindre"]'); await p.waitForSelector('.o-salon'); x = await lit('Papi', '.o-salon'); await voit(() => !!document.querySelector('[data-a="s-pret"]'), 10); if (await p.locator('[data-a="s-pret"]').count()) await touche('[data-a="s-pret"]');
    check('on m’invite par un lien : me voilà chez Papi, qui me voit prêt', x && await A.jusque(() => papi.E.joueurs.some(j => !j.moi && j.pret), 120), [papi.E.joueurs, await texte('.qd-bas')]);
    await papi.terrain('barnabe'); papi.E.partir(); check('… il donne le départ : la partie s’ouvre d’elle-même', await ouverte(), [await etat(), await texte('.qd-vue')]); await pres(papi); check('… et il y est', await vu('Papi'), await etat());
    papi.part(); check('il s’en va : la balade continue, la piste est à moi', await voit(() => { const P = B.jeu(), q = P && P.ens.etat(); return !!P && P.phase === 'route' && q.seul && !q.amis.length; }, 30), await etat()); check('« Quitter » : retour au menu', await rentre('^Quitter$', '.qd-vue'), await texte('body'));
    check('… et rien n’a cherché un autre relais que celui d’ici', !await libre(), await libre()); await fin();
  }

  await browser.close();
  console.log(failures ? '\n' + failures + ' ECHEC(S)' : '\nTout est bon (' + Math.round((Date.now() - debut) / 1000) + ' s)');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
