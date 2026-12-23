/*
 * « Crampons » dans un vrai navigateur : tout ce qui entoure la conduite. Le jeu 3D est remplacé par un témoin qui note ce qu’on lui remet
 * et rend le résultat demandé : ces essais disent si le menu tient, se lit, se touche, et s’il ne perd jamais rien.
 *
 *   GG_URL=http://localhost:8642/index.html node tests/browser/test_quad.js [menu|partie|reseau|avion]      sans rien : tout
 *
 *   menu     toutes les pages à cinq formats : rien ne déborde, touches d’au moins 44 px, textes d’au moins 14 px
 *   partie   du premier toucher au bilan : école, sortie libre, chronos, « Chacun son tour », retour du téléphone, réglages
 *   reseau   coupé, annulé, repris, terrain manquant, jeu 3D absent
 *   avion    le téléphone en mode avion : l’appli rouverte sans réseau lance encore ce qui est arrivé
 */
const { chromium } = require('playwright');
const URL = process.env.GG_URL || 'http://localhost:8642/index.html';
const FORMATS = [[360, 640], [390, 844], [412, 780], [430, 932], [844, 390]];
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e).slice(0, 900) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms));

/* ---------- un téléphone : sa page, ses erreurs, et de quoi s’en servir ---------- */
async function telephone(browser, options) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }, options)), p = await ctx.newPage();
  const T = { ctx, p, bruit: true };
  p.setDefaultTimeout(30000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS : ' + e.message); });
  p.on('console', m => { if (T.bruit && m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console : ' + m.text().slice(0, 300)); } });
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'connection', { get: () => undefined, configurable: true })); // comme Safari : rien sur la connexion
  T.lis = () => p.evaluate(() => JSON.parse(localStorage.getItem('gg-quad') || '{}'));
  T.texte = sel => p.locator(sel || '.qd-vue').first().innerText().then(t => t.replace(/[\u00a0\u202f\s]+/g, ' '));
  T.onglet = async v => { await p.click('.qd-onglets [data-v="' + v + '"]'); await attends(30); };
  T.touche = async sel => { await attends(340); await p.click(sel); };       // au-delà de la garde contre les touchers qui rebondissent
  T.ouvre = async prog => {
    await p.goto(URL); await p.waitForSelector('.game-tile[data-g="quad"]', { state: 'attached' });
    if (prog !== undefined) await p.evaluate(q => { if (q) localStorage.setItem('gg-quad', JSON.stringify(q)); else localStorage.removeItem('gg-quad'); }, prog);
    await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche .qd-go');
  };
  /* le témoin prend la place du jeu 3D ; les autres scripts 3D sont dits présents, pour ne rien télécharger de trop */
  T.temoin = () => p.evaluate(() => {
    const c = GG.sim.charge; window.LANCES = [];
    c._SCRIPTS.quad.forEach(n => { if (/^quad-/.test(n)) GG.sim[c._GLOBAL[n]] = GG.sim[c._GLOBAL[n]] || {}; });
    GG.sim.quadJeu = { lancer: o => { const v = document.querySelector('.sim-voile, #sim-plein'); window.VOILE = !!(v && v.querySelector('.qd-fond .qd-plan')) && v.querySelectorAll('.qd-fond li').length; window.LANCES.push(o); } };
  });
  T.lances = () => p.evaluate(() => window.LANCES.length);
  /* touche, attend le départ, rend ce que le jeu a reçu ; puis finit la partie comme demandé */
  T.roule = async (sel, res) => {
    const n = await T.lances(), parti = k => window.LANCES.length > k || !!document.querySelector('.qd-prep [data-a="telecharger"], .qd-prep [data-a="partir-pret"]');
    await T.touche(sel);
    await p.waitForFunction(parti, n);
    if (sel.indexOf('partir-pret') === -1 && await p.locator('.qd-prep').count()) { // il manque encore un morceau : on le prend en passant
      if (await p.locator('[data-a="telecharger"]').count()) await T.touche('[data-a="telecharger"]');
      await p.waitForSelector('[data-a="partir-pret"]'); await T.touche('[data-a="partir-pret"]');
    }
    await p.waitForFunction(k => window.LANCES.length > k, n);
    const o = await p.evaluate(() => { const o = window.LANCES[window.LANCES.length - 1]; return { mission: o.mission, fiche: o.fiche, libre: o.libre, tour: o.tour, reglages: o.reglages, fantome: o.fantome, qualite: o.qualite, voile: window.VOILE, plein: !!document.getElementById('sim-plein'), donnees: Object.keys(o.donnees || {}), paquets: Object.keys(o.paquets || {}).filter(k => typeof o.paquets[k] === 'function'), carte: o.paquets.carte, fonctions: ['noter', 'regler', 'surFin'].map(k => typeof o[k]).join() }; });
    if (res) await T.finit(res);
    return o;
  };
  T.finit = async res => { await p.evaluate(r => window.LANCES[window.LANCES.length - 1].surFin(r), res); await p.waitForFunction(() => !document.getElementById('sim-plein') && !document.fullscreenElement); await attends(80); };
  /* tout tient en largeur, se touche du pouce et se lit */
  await p.addInitScript(() => { window.MESURE = () => {
    const mal = [], W = document.documentElement.clientWidth, H = innerHeight, dit = (e, t) => mal.push(t + ' « ' + (e.textContent || e.placeholder || e.className.baseVal || e.className).trim().slice(0, 24) + ' »');
    if (document.documentElement.scrollWidth > W) mal.push('la page déborde de ' + (document.documentElement.scrollWidth - W));
    document.querySelectorAll('.qd *').forEach(e => {
      const r = e.getBoundingClientRect(), s = getComputedStyle(e);
      if (!r.width || !r.height || s.visibility === 'hidden') return;
      if (e.closest('svg')) { if (e.tagName === 'text' && !e.closest('[aria-hidden], .qd-scene, .qd-plan') && r.height < 13) dit(e, 'texte de dessin minuscule'); return; }
      if (e.matches('button, summary, a, input') && (r.height < 43.5 || r.width < 43.5)) dit(e, 'petite touche ' + Math.round(r.width) + ' × ' + Math.round(r.height));
      if (!e.closest('.qd-bande') && (r.right > W + 1 || r.left < -1) && !e.closest('.qd-scene, .qd-carton, [aria-hidden]')) dit(e, 'sort de l’écran');
      if (e.matches('button, b, small, span, h1, h2, h3, p, i, td, th, dd, dt, li, input') && s.display !== 'inline' && e.clientWidth && e.scrollWidth > e.clientWidth + 1 && e.textContent.trim() && !e.querySelector('svg')) dit(e, 'mot coupé');
      if ([...e.childNodes].some(q => q.nodeType === 3 && q.textContent.trim()) && parseFloat(s.fontSize) < 14) dit(e, 'texte de ' + s.fontSize);
    });
    const go = document.querySelector('.qd .qd-go');
    if (go) { // la grande touche : assez haute, jamais sous la barre des onglets quand on la voit
      const r = go.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (r.height < 54) dit(go, 'grande touche trop basse');
      if (y > 0 && y < H) { const d = document.elementFromPoint(x, y); if (!d || !go.contains(d)) dit(go, 'grande touche cachée par ' + (d && d.className)); }
    }
    return [...new Set(mal)].slice(0, 8);
  };
  window.VISIBLE = s => { const e = document.querySelector(s); if (!e) return 'absente'; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight ? '' : Math.round(r.top) + '…' + Math.round(r.bottom) + ' sur ' + innerHeight; }; });
  T.mesure = () => p.evaluate(() => window.MESURE());
  T.visible = sel => p.evaluate(s => window.VISIBLE(s), sel);
  T.taille = async f => { await p.setViewportSize({ width: f[0], height: f[1] }); await attends(40); };
  return T;
}

const REUSSI = { reussi: true, etoiles: [1, 1, 0], temps: 171.3, penalites: 0, distance: 1840, stats: { vmax: 41, air: 0, tonneaux: 0, treuil: 0, patine: 2 }, fantome: 'F1' };
const RICHE = { m: { 'premiers-tours': { e: [1, 1, 1], s: 2, t: 151.2, n: 3 }, 'quatre-roues': { e: [1, 1, 0], s: 1, t: 203, n: 1 }, 'gamme-courte': { e: [1, 0, 1], s: 1, t: 190, n: 2 }, lapiaz: { e: [1, 0, 0], s: 1, t: 340, n: 2 } },
  chronos: { 'speciale-barnabe': { t: 185.42, v: 'sauterelle', f: 'x', q: 'Bérengère-Anne', d: { sauterelle: 185.42, tarasque: 199.87, sanglier: 214.5, grillon: 240.03 } } }, reglages: { commande: 'doigt', qualite: 'eco' },
  tour: { noms: ['Bérengère-Anne', 'Maximilien-Jo', 'Léa', 'Tom', 'Zoé', 'Papy'], parcours: 'speciale-barnabe', vehicule: 'sauterelle' }, sorties: 14, km: 38.4 };

/* ================================================================ 1. les pages, à cinq formats */
async function menu(browser) {
  console.log('--- Les pages, à cinq formats ---');
  const T = await telephone(browser), p = T.p;
  await T.ouvre(null);
  const tuile = await p.evaluate(() => { const t = document.querySelector('.game-tile[data-g="quad"]'); return { nom: t.textContent, sections: [...document.querySelectorAll('.game-tile[data-g="quad"]')].length }; });
  check('la tuile est à l’accueil, une seule fois par rubrique', /Crampons/.test(tuile.nom) && tuile.sections >= 1, tuile);
  const parfait = await p.evaluate(() => { const g = GG.byId.quad, q = { m: {}, chronos: {}, reglages: { commande: 'doigt' }, sorties: 90, km: 612.4 }; g.MISSIONS.forEach(m => { q.m[m.id] = { e: [1, 1, 1], s: 1, t: 220.5, n: 2 }; }); g.PARCOURS.forEach(m => { q.chronos[m.id] = { t: 199.99, v: m.vehicule, f: 'x', q: '', d: { [m.vehicule]: 199.99 } }; }); return q; });
  for (const [nom, prog] of [['neuf', null], ['en route', RICHE], ['tout réussi', parfait]]) {
    await T.taille([390, 844]); await T.ouvre(prog);
    await p.waitForFunction(() => /Mo|sur ce téléphone/.test((document.querySelector('.qd-poids') || {}).textContent || ''));
    for (const f of FORMATS) {
      await T.taille(f);
      /* la visite se fait dans la page, d’un trait : chaque écran est ouvert par sa touche, puis mesuré */
      const r = await p.evaluate(fiches => {
        const g = GG.byId.quad, mal = []; let pages = 0;
        const touche = s => { const e = document.querySelector(s); g._V.quand = 0; if (e) e.click(); else mal.push('introuvable : ' + s); };
        const note = (ou, go) => { pages++; window.MESURE().forEach(x => mal.push(ou + ' : ' + x)); const v = go && window.VISIBLE(go); if (v) mal.push(ou + ' : la grande touche demande de défiler, ' + v); };
        const onglet = v => touche('.qd-onglets [data-v="' + v + '"]');
        onglet('garage'); onglet('missions'); scrollTo(0, 0); note('affiche', '.qd-affiche .qd-go');
        g.CHAPITRES.forEach(c => { if (!document.querySelector('.qd-chap.on [data-a="chapitre"][data-v="' + c.id + '"]')) touche('.qd-chap [data-a="chapitre"][data-v="' + c.id + '"]'); note('chapitre ' + c.id); });
        onglet('libre'); note('sortie libre', '.qd-bas .qd-go');
        ['esterel', 'esteron', 'barnabe'].forEach(c => { touche('[data-a="libre"][data-c="carte"][data-v="' + c + '"]'); note('sortie libre ' + c); });
        onglet('chronos'); touche('[data-a="qui"][data-v="seul"]'); note('chronos', '.qd-bas .qd-go'); touche('[data-a="qui"][data-v="tour"]'); note('chacun son tour');
        onglet('garage'); Object.keys(g.MACHINES).forEach(v => { touche('[data-a="garage"][data-v="' + v + '"]'); note('garage ' + v); });
        onglet('reglages'); document.querySelectorAll('.qd details').forEach(d => { d.open = true; }); note('réglages');
        onglet('missions');
        if (fiches) g.MISSIONS.forEach(m => { if (!document.querySelector('.qd-chap [data-a="fiche"][data-v="' + m.id + '"]')) touche('.qd-chap [data-a="chapitre"][data-v="' + m.chapitre + '"]'); touche('.qd-chap [data-a="fiche"][data-v="' + m.id + '"]'); note('fiche ' + m.id, '.qd-bas .qd-go'); touche('.qd [data-a="retour"]'); });
        return { pages, mal };
      }, nom === 'tout réussi');
      check('à ' + f.join(' × ') + ', joueur « ' + nom + ' » : ' + r.pages + ' pages tiennent, se lisent et se touchent', !r.mal.length && r.pages > 14, r.mal.slice(0, 8));
    }
  }
  await T.ctx.close();
}

/* ================================================================ 2. la partie, du premier toucher au bilan */
async function partie(browser) {
  console.log('--- Du premier toucher au bilan ---');
  const T = await telephone(browser), p = T.p; let demandes = [];
  p.on('request', r => { const u = r.url(); if (/\/data\/quad\//.test(u)) demandes.push(u.replace(/^.*\/data\/quad\//, '').replace(/\?.*/, '')); });
  await T.ouvre(null);
  await p.waitForFunction(() => /Mo/.test((document.querySelector('.qd-poids') || {}).textContent || ''));
  check('première ouverture : « Premiers tours », une seule grande touche, le poids annoncé avant tout téléchargement', /Premiers tours/.test(await T.texte('.qd-affiche')) && await p.locator('.qd-go').count() === 1 && /À télécharger d’abord : \d+(,\d)? Mo, une seule fois/.test(await T.texte('.qd-poids')) && demandes.every(x => x === 'quad.json'), [await T.texte('.qd-poids'), demandes]);
  await p.evaluate(() => GG.byId.quad._V.prog.reglages.commande = 'doigt'); await T.onglet('reglages'); await p.click('[data-a="regle"][data-c="commande"][data-v="doigt"]'); await T.onglet('missions');
  await T.temoin();
  await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('.qd-prep [data-a="telecharger"]');
  for (const f of FORMATS) { await T.taille(f); const m = await T.mesure(), v = await T.visible('.qd-prep [data-a="telecharger"]'); check('l’écran d’avant téléchargement tient à ' + f.join(' × '), !m.length && !v, [m, v]); }
  await T.taille([390, 844]);
  check('il dit le poids et ce qui reste gratuit d’accès : rien ne part sans le joueur', /\d+ Mo/.test(await T.texte('.qd-prep')) && demandes.every(x => x === 'quad.json'), await T.texte('.qd-prep'));
  await attends(340); await p.locator('[data-a="telecharger"]').dblclick({ delay: 20 }); // un doigt qui rebondit ne doit pas toucher « Annuler », venu se mettre au même endroit
  await p.waitForSelector('[data-a="partir-pret"]');
  check('téléchargé d’une traite, malgré un double toucher : le terrain, la machine, et rien d’une autre carte', demandes.some(x => /barnabe-relief/.test(x)) && !demandes.some(x => /esterel|esteron/.test(x)) && new Set(demandes.filter(x => x !== 'quad.json')).size === demandes.filter(x => x !== 'quad.json').length, demandes);
  const pret = await T.mesure(); check('« Tout est prêt » : la grande touche', !pret.length && await p.locator('.qd-go').count() === 1, pret);

  demandes = [];
  await attends(340); await p.locator('[data-a="partir-pret"]').dblclick({ delay: 20 }); await p.waitForFunction(() => window.LANCES.length > 0); await attends(250);
  check('deux touchers de suite, un seul départ, sans rien retélécharger', await T.lances() === 1 && !demandes.filter(x => x !== 'quad.json').length, [await T.lances(), demandes]);
  const o = await p.evaluate(async () => { const o = window.LANCES[0], t = await o.paquets.tampon('cartes/barnabe-relief.bin'), i = await o.paquets.image('cartes/barnabe-photo.webp'), j = await o.paquets.json('matieres/matieres.json'); return { mission: o.mission, fiche: o.fiche, reglages: o.reglages, voile: window.VOILE, plein: !!document.getElementById('sim-plein'), octets: t.byteLength, annonces: o.paquets.table.fichiers['cartes/barnabe-relief.bin'], image: i.width, json: !!j, decor: typeof o.donnees.image + !!o.donnees.monde, fonctions: ['noter', 'regler', 'surFin'].map(k => typeof o[k]).join() }; });
  check('le jeu reçoit tout ce que dit le contrat (docs/JEU-QUAD.md, § 8.1)', o.mission === 'premiers-tours' && o.fiche.vehicule === 'grillon' && /^#/.test(o.fiche.couleur) && o.reglages.inclinaison === false && o.octets === o.annonces && o.image >= 1024 && o.json && o.decor === 'functiontrue' && o.fonctions === 'function,function,function', o);
  check('pendant l’attente : la carte du terrain et les trois objectifs, en plein écran', o.plein && o.voile === 3, o.voile);
  await p.evaluate(() => window.LANCES[0].regler('vu:penche', true)); await p.evaluate(() => window.LANCES[0].regler('son', 0.4));
  await T.finit(REUSSI); await p.waitForSelector('.qd-bilan');
  let g = await T.lis();
  check('au retour : le bilan, les étoiles gagnées, tout est écrit', /2 nouvelles étoiles/.test(await T.texte('.qd-bilan')) && g.m['premiers-tours'].e.join() === '1,1,0' && g.vus.penche === 1 && g.reglages.son === 0.4 && g.sorties === 1, [await T.texte('.qd-bilan'), g]);
  for (const f of FORMATS) { await T.taille(f); const m = await T.mesure(); check('le bilan tient à ' + f.join(' × '), !m.length, m); }
  await T.taille([390, 844]);

  /* la suite, l’échec, l’abandon */
  await T.touche('.qd-bilan-page [data-a="fiche"], .qd [data-a="fiche"]'); await p.waitForSelector('.o-fiche');
  check('« Mission suivante » ouvre la suivante', /À quatre roues/.test(await T.texte()), await T.texte());
  await p.evaluate(() => { window.PREP = 0; new MutationObserver(() => { if (document.querySelector('.qd-prep')) window.PREP++; }).observe(document.querySelector('.qd'), { childList: true, subtree: true }); });
  let r = await T.roule('.o-fiche .qd-go', null);
  check('une autre machine sur le même terrain : départ direct, elle arrive pendant l’écran de chargement', r.mission === 'quatre-roues' && r.fiche.vehicule === 'sanglier' && await p.evaluate(() => window.PREP) === 0, r);
  await T.finit({ reussi: false, etoiles: [0, 0, 0], temps: 80, distance: 300, cause: 'Le Sanglier s’est couché dans le dévers.' }); await p.waitForSelector('.qd-bilan');
  check('échec doux : la raison, et « Recommencer » sous le pouce', /couché dans le dévers/.test(await T.texte('.qd-bilan')) && await p.locator('.qd-go[data-a="rejouer"]').count() === 1, await T.texte());
  r = await T.roule('.qd-go[data-a="rejouer"]', { quitte: true, temps: 12, distance: 40 });
  check('« Recommencer » relance la même ; quitter ramène au menu sans bilan', r.mission === 'quatre-roues' && await p.locator('.qd-bilan').count() === 0 && (await T.lis()).m['quatre-roues'].e.join() === '0,0,0', r);
  r = await T.roule('.qd-go', { reussi: true, etoiles: [1, 0, 0], temps: 200, distance: 900, suite: 'suivante', affiche: true });
  check('« Mission suivante » touchée dans le jeu : la fiche d’après, sans second bilan', await p.locator('.o-fiche').count() === 1 && /Courte et doucement/.test(await T.texte()) && (await T.lis()).m['quatre-roues'].e.join() === '1,0,0', await T.texte());
  await p.goBack(); await attends(120);
  check('le retour du téléphone : de la fiche à l’affiche…', await p.locator('.qd-affiche').count() === 1);
  await T.onglet('garage'); await p.goBack(); await attends(120);
  check('… d’un onglet à l’affiche…', await p.locator('.qd-affiche').count() === 1 && await p.locator('.game-tile[data-g="quad"]:visible').count() === 0);

  /* la sortie libre, en trois touchers */
  await T.onglet('libre');
  await p.click('[data-a="libre"][data-c="vehicule"][data-v="tarasque"]'); await p.click('[data-a="couleur"][data-v="#2f7f93"]'); await p.click('[data-a="libre"][data-c="depart"][data-v="martine"]'); await p.click('[data-a="libre"][data-c="heure"][data-v="22"]'); await p.click('[data-a="libre"][data-c="ciel"][data-v="pluie"]');
  r = await T.roule('[data-a="balade"]', { quitte: true, temps: 300, distance: 5200 }).catch(() => null);
  check('sortie libre : terrain, machine, couleur, départ, heure et temps', !!r && r.mission === null && r.libre.carte === 'barnabe' && r.libre.vehicule === 'tarasque' && r.libre.couleur === '#2f7f93' && r.libre.depart === 'martine' && r.libre.heure === 22 && r.libre.meteo.pluie > 0 && r.libre.jeu === 'balade', r && r.libre);
  check('on revient sur la sortie libre, réglée comme avant', await p.locator('.qd-onglets .on').getAttribute('data-v') === 'libre' && await p.locator('[data-a="libre"][data-c="heure"][data-v="22"]').getAttribute('aria-pressed') === 'true');

  /* les chronos et le fantôme */
  await T.onglet('chronos'); await p.click('[data-a="qui"][data-v="seul"]');
  r = await T.roule('[data-a="chronometrer"]', { reussi: true, temps: 190.5, penalites: 5, distance: 2400, fantome: 'PREMIER' });
  check('un premier chrono : pas de fantôme encore, puis son temps', r.libre.jeu === 'chrono' && r.libre.parcours === 'speciale-barnabe' && r.fantome === '' && /3 min 10,50/.test(await T.texte('.qd-bilan')), [r.libre, await T.texte()]);
  r = await T.roule('.qd-go[data-a="rejouer"]', { reussi: true, temps: 181.2, penalites: 0, distance: 2400, fantome: 'SECOND' }); g = await T.lis();
  check('au second, le fantôme du meilleur roule devant ; battu, il change', r.fantome === 'PREMIER' && g.chronos['speciale-barnabe'].t === 181.2 && g.chronos['speciale-barnabe'].f === 'SECOND' && /Nouveau record/.test(await T.texte('.qd-bilan')), [r.fantome, g.chronos]);
  await p.goBack(); await attends(120); await T.onglet('missions'); await T.onglet('chronos');

  /* chacun son tour */
  await p.click('[data-a="qui"][data-v="tour"]');
  const cases = p.locator('.qd-noms input'); await cases.nth(0).fill('Léa'); await cases.nth(1).fill('Tom'); await p.click('[data-a="ajouter"]'); await cases.nth(2).fill('Jo'); await p.keyboard.press('Enter');
  await p.click('[data-a="tour"][data-c="vehicule"][data-v="grillon"]');
  check('les prénoms restent quand on change de machine', await cases.nth(2).inputValue() === 'Jo' && await cases.count() === 3);
  await T.touche('[data-a="manche"]'); await p.waitForSelector('.o-passe');
  for (const f of FORMATS) { await T.taille(f); const m = await T.mesure(); check('« Passez le téléphone » tient à ' + f.join(' × '), !m.length, m); } await T.taille([390, 844]);
  r = await T.roule('[data-a="rouler"]', { reussi: true, temps: 100.25, distance: 2000, fantome: 'LEA' });
  check('Léa part la première', r.tour.nom === 'Léa' && r.tour.rang === 1 && r.tour.sur === 3 && r.tour.meilleur === null && r.libre.vehicule === 'grillon', r.tour);
  check('puis le téléphone passe à Tom, avec le temps à battre', /Passez le téléphone à Tom/.test(await T.texte()) && /À battre : 1 min 40,25, le temps de Léa/.test(await T.texte()), await T.texte());
  await p.reload(); await p.waitForSelector('.game-tile[data-g="quad"]', { state: 'attached' }); await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche'); await T.temoin();
  await T.onglet('chronos'); if (await p.locator('[data-a="reprendre"]').count() === 0) await p.click('[data-a="qui"][data-v="tour"]');
  await T.touche('[data-a="reprendre"]'); await p.waitForSelector('.o-passe');
  check('l’appli fermée au milieu : la manche reprend où elle en était', /Tom/.test(await T.texte()) && /1 min 40,25/.test(await T.texte()));
  r = await T.roule('[data-a="rouler"]', { quitte: true, temps: 5 });
  check('sortir avant l’arrivée ne coûte pas son tour', r.tour.meilleur.nom === 'Léa' && r.fantome === 'LEA' && /à Tom/.test(await T.texte()), [r.tour, await T.texte()]);
  await T.roule('[data-a="rouler"]', { reussi: true, temps: 95.5, distance: 2000, fantome: 'TOM' });
  await T.touche('[data-a="passer"]'); await p.waitForSelector('.o-podium');
  check('le podium : Tom, Léa, et Jo qui a passé son tour', /Tom gagne la manche/.test(await T.texte()) && /Jo/.test(await T.texte()), await T.texte());
  for (const f of FORMATS) { await T.taille(f); const m = await T.mesure(); check('le podium tient à ' + f.join(' × '), !m.length, m); } await T.taille([390, 844]);
  g = (await T.lis()).chronos['speciale-barnabe']; check('un record battu ce soir-là porte le prénom de Tom', g.t === 95.5 && g.q === 'Tom' && g.v === 'grillon' && g.f === 'TOM', g);
  await T.touche('[data-a="revanche"]'); await p.waitForSelector('.o-passe'); check('la revanche : le dernier part en premier', /Jo ouvre la route/.test(await T.texte()), await T.texte());

  /* réglages, et rechargement */
  await p.goBack(); await attends(100); await T.onglet('reglages');
  await p.click('[data-a="regle"][data-c="aide"][data-v="realiste"]'); await p.click('[data-a="regle"][data-c="boite"][data-v="manuelle"]'); await p.click('[data-a="regle"][data-c="gaucher"][data-v="oui"]');
  await p.locator('input[type="range"][data-c="sensibilite"]').evaluate(e => { e.value = 1.35; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await T.ouvre(); g = (await T.lis()).reglages;
  check('les réglages sont gardés d’une ouverture à l’autre', g.aide === 'realiste' && g.boite === 'manuelle' && g.gaucher === true && g.sensibilite === 1.35 && g.commande === 'doigt' && g.son === 0.4, g);

  /* l’iPhone refuse son capteur, puis l’accorde */
  await p.evaluate(() => { window.REPONSE = 'denied'; window.DeviceOrientationEvent.requestPermission = () => Promise.resolve(window.REPONSE); }); await T.onglet('reglages');
  const incline = '[data-a="regle"][data-c="commande"][data-v="incliner"]'; await p.click(incline); await p.waitForSelector('.qd-non');
  for (const f of FORMATS) { await T.taille(f); const m = await T.mesure(); check('capteur refusé : c’est dit sous le réglage, et tout tient à ' + f.join(' × '), !m.length && /a refusé l’accès à ses capteurs\s?: pour l’instant, on dirige au doigt/.test(await T.texte()), m); } await T.taille([390, 844]);
  await p.evaluate(() => { window.REPONSE = 'granted'; }); await p.click(incline); await p.waitForFunction(() => !document.querySelector('.qd-non'));
  check('… accordé : le téléphone redevient le guidon', /Le téléphone est votre guidon/.test(await T.texte()) && (await T.lis()).reglages.commande === 'incliner');

  /* le téléphone n’enregistre plus */
  await p.evaluate(() => { Storage.prototype.setItem = function () { throw new DOMException('plein', 'QuotaExceededError'); }; });
  await T.onglet('libre'); await p.click('[data-a="libre"][data-c="heure"][data-v="13"]'); await T.onglet('missions');
  check('téléphone plein : le menu prévient, et la séance continue', /refuse d’enregistrer/.test(await T.texte()) && await p.evaluate(() => GG.byId.quad._V.prog.libre.heure) === 13);

  /* une sauvegarde abîmée */
  await p.goto(URL); await p.evaluate(() => localStorage.setItem('gg-quad', '{"m":{"gue":{"e":"oui"}},"chronos":[1],"tour":{"noms":"x","manche":{"ordre":[9]}},"reglages":7,"libre":{"carte":"lune"')); await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche .qd-go');
  check('une sauvegarde illisible n’empêche pas d’ouvrir le jeu', /Premiers tours/.test(await T.texte('.qd-affiche')));
  await T.ctx.close();
}

/* ================================================================ 3. le réseau */
async function reseau(browser) {
  console.log('--- Coupures, annulation, reprise ---');
  const T = await telephone(browser), p = T.p; let demandes = [], lent = 0, retard = 0, panne = null;
  const ranges = () => p.evaluate(async () => (await (await caches.open('gggames-quad-1')).keys()).map(k => k.url.replace(/^.*\/data\/quad\//, '').replace(/\?.*/, '')));
  await p.route(/\/data\/quad\//, async r => {
    const c = r.request().url().replace(/^.*\/data\/quad\//, '').replace(/\?.*/, ''); demandes.push(c);
    if (panne && panne.test(c)) return r.abort('connectionreset').catch(() => 0);
    if (c === 'quad.json' ? retard : lent) await attends(c === 'quad.json' ? retard : lent);
    return r.continue().catch(() => 0);
  });
  panne = /./;
  await T.ouvre({ reglages: { commande: 'doigt' } });
  await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('.qd-erreur');
  const er = await p.locator('.qd-erreur').boundingBox(), eg = await p.locator('.qd-affiche .qd-go').boundingBox();
  check('sans réseau, la grande touche répond, tout près, et reste touchable', /Internet ne répond pas/.test(await T.texte('.qd-erreur')) && Math.abs(er.y - eg.y) < 220 && er.y + er.height < 844 && await p.locator('.qd-affiche .qd-go').isEnabled(), [er, eg]);
  await T.onglet('reglages'); await p.waitForSelector('[data-a="peser"]');
  check('… et les réglages proposent de réessayer', await p.locator('.qd-stock [data-a="peser"]').count() === 1, await T.texte('.qd-stock'));
  panne = null; await p.click('[data-a="peser"]'); await p.waitForSelector('.qd-stock [data-a="tout"]');
  check('réseau revenu : la place que prendrait tout le jeu', /\d+ Mo/.test(await T.texte('.qd-stock')), await T.texte('.qd-stock'));

  /* annuler, puis reprendre */
  await T.temoin(); await T.onglet('missions'); await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('[data-a="telecharger"]');
  const avant = +(await T.texte('.qd-prep')).match(/(\d+(?:,\d)?) Mo/)[1].replace(',', '.');
  demandes = []; lent = 350; await T.touche('[data-a="telecharger"]'); await p.waitForSelector('[data-a="annuler"]');
  await p.waitForFunction(() => /[1-9]/.test((document.querySelector('.qd-octets') || {}).textContent.split('sur')[0]));
  for (const f of FORMATS) { await T.taille(f); const m = await T.mesure(); check('pendant le téléchargement, tout tient à ' + f.join(' × '), !m.length, m); } await T.taille([390, 844]);
  const encore = await p.locator('[data-a="annuler"]').count(); if (encore) await p.click('[data-a="annuler"]').catch(() => 0);
  await p.waitForSelector('[data-a="telecharger"], [data-a="partir-pret"]');
  if (encore && await p.locator('[data-a="telecharger"]').count()) {
    const t = await T.texte('.qd-prep'), reste = +t.match(/(\d+(?:,\d)?) Mo/)[1].replace(',', '.'), pris1 = demandes.slice();
    check('annulé : l’écran le dit sans reproche, et ce qui est arrivé est gardé', reste < avant && !/qd-erreur/.test(await p.locator('.qd-prep').innerHTML()), [avant, reste, t]);
    demandes = []; lent = 0; await T.touche('[data-a="telecharger"]'); await p.waitForSelector('[data-a="partir-pret"]');
    const deja = pris1.filter(x => x !== 'quad.json' && demandes.indexOf(x) === -1);
    check('repris : seulement ce qui manquait', deja.length >= 1 && demandes.length < pris1.length + 6, [pris1, demandes]);
  } else check('annulé à temps (sinon, ralentir le réseau de l’essai)', false, demandes);
  let r = await T.roule('[data-a="partir-pret"]', REUSSI); check('… et l’on roule', r.mission === 'premiers-tours');

  /* le départ se prépare encore (réseau lent), et l’on touche autre chose, ou l’on s’en va : rien ne s’ouvre dans le dos */
  await p.goBack(); await attends(150); await T.onglet('libre'); const oublie = () => p.evaluate(() => GG.sim.quadCharge.oublier()), ouvert = () => p.locator('#sim-plein, .qd-prep').count(), n0 = await T.lances();
  retard = 1100; await oublie(); await T.touche('[data-a="balade"]'); check('pendant que le départ se prépare, la touche attend', await p.locator('[data-a="balade"]').isDisabled());
  await T.onglet('garage'); await attends(1700);
  check('… si l’on passe à autre chose, rien ne s’ouvre', await T.lances() === n0 && !(await ouvert()) && await p.locator('.qd-onglets .on').getAttribute('data-v') === 'garage');
  await T.onglet('libre'); await oublie(); await T.touche('[data-a="balade"]'); await p.click('[data-a="libre"][data-c="vehicule"][data-v="grillon"]'); await attends(1700);
  check('… si l’on change de machine non plus, et la touche est de nouveau prête', await T.lances() === n0 && !(await ouvert()) && await p.locator('[data-a="balade"]').isEnabled());
  await p.click('[data-a="libre"][data-c="vehicule"][data-v="sanglier"]'); await T.onglet('missions'); await oublie(); await T.touche('.qd-affiche [data-a="partir"]'); await p.goBack(); await p.waitForSelector('#overlay-menu:not(.hidden)'); await attends(1700);
  check('… si le menu de l’appli s’ouvre non plus', await T.lances() === n0 && !(await ouvert())); await p.click('#btn-menu-resume');
  check('… et l’on peut repartir', await p.locator('.qd-affiche [data-a="partir"]').isEnabled());
  await oublie(); await T.touche('.qd-affiche [data-a="partir"]'); await p.evaluate(() => { document.getElementById('btn-menu-quit').click(); document.getElementById('btn-confirm-yes').click(); }); await attends(1700);
  const parti = await p.evaluate(() => [(document.querySelector('.screen.active') || {}).id, [].map.call(document.querySelectorAll('.overlay:not(.hidden)'), e => e.id)]);
  check('… si l’on quitte le jeu, encore moins', await T.lances() === n0 && !(await ouvert()) && parti[0] === 'screen-home', parti);
  retard = 0; await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche .qd-go');
  check('deux pesées qui se chevauchent : la dernière demandée a raison', await p.evaluate(async () => {
    const Q = GG.sim.quadCharge, vrai = Q.poids, w = await vrai(), D = GG.byId.quad._D, va = v => document.querySelector('.qd-onglets [data-v="' + v + '"]').click(); let n = 0;
    Q.poids = () => { const moi = ++n; return new Promise(ok => setTimeout(() => ok(Object.assign({}, w, { manquants: 0, reste: moi })), moi === 1 ? 500 : 50)); };
    va('reglages'); va('garage'); va('reglages'); await new Promise(ok => setTimeout(ok, 900));
    Q.poids = vrai; const juste = n === 2 && D.w.reste === 2; va('missions'); D.w = null; va('reglages'); return juste;
  })); await p.waitForFunction(() => GG.byId.quad._D.w);

  /* un terrain de plus : le poids sous la touche, et il vient pendant l’écran de chargement */
  await T.onglet('libre');
  const pese = await p.evaluate(async () => { const x = await GG.sim.quadCharge.poids('esterel', ['sanglier']); return { mo: GG.sim.quadCharge.mo(x.manquants), direct: x.manquants <= GG.byId.quad._PEU }; });
  await p.click('[data-a="libre"][data-c="carte"][data-v="esterel"]'); await p.waitForFunction(() => /Mo/.test((document.querySelector('.qd-poids-go') || {}).textContent || ''));
  check('un nouveau terrain : son vrai poids, dit sous la touche, sans le décor déjà là', (await T.texte('.qd-poids-go')).indexOf(pese.mo.replace(/\s/, ' ')) === 0, [pese, await T.texte('.qd-poids-go')]);
  demandes = []; r = await T.roule('[data-a="balade"]', { quitte: true });
  check('… un toucher suffit : il arrive et la sortie part', r.libre.carte === 'esterel' && r.carte === 'esterel' && demandes.filter(x => /cartes/.test(x)).sort().join() === 'cartes/esterel-photo.webp,cartes/esterel-relief.bin,cartes/esterel-sol.bin', demandes);
  await p.waitForFunction(() => !(document.querySelector('.qd-poids-go') || {}).textContent); check('… la petite ligne s’en va', true);

  /* changer d’avis pendant l’écran de chargement */
  lent = 6000; await p.click('[data-a="libre"][data-c="carte"][data-v="esteron"]'); const n2 = await T.lances(); await T.touche('[data-a="balade"]');
  await p.waitForSelector('.sim-voile-annule', { state: 'visible' }); await p.click('.sim-voile-annule'); await p.waitForFunction(() => !document.getElementById('sim-plein')); lent = 0; await attends(400);
  check('annuler pendant le chargement ramène à la sortie libre, sans reproche, et rien ne part', await T.lances() === n2 && await p.locator('.qd-onglets .on').getAttribute('data-v') === 'libre' && await p.locator('.qd-erreur').count() === 0 && await p.locator('[data-a="balade"]').isEnabled() && /Mo à télécharger/.test(await T.texte('.qd-poids-go')), await T.texte());
  await p.click('[data-a="libre"][data-c="carte"][data-v="esterel"]');

  /* hors ligne */
  await T.ctx.setOffline(true); await attends(100);
  r = await T.roule('[data-a="balade"]', { quitte: true }); check('sans réseau, un terrain déjà là se joue', r.libre.carte === 'esterel');
  await p.click('[data-a="libre"][data-c="carte"][data-v="esteron"]'); await T.touche('[data-a="balade"]'); await p.waitForSelector('.qd-erreur');
  check('… celui qui n’y est pas le dit, et nomme ceux qui sont prêts', /Vous êtes hors ligne, et ce terrain n’est pas encore sur ce téléphone\. En attendant, Saint-Barnabé et l’Estérel sont prêts/.test(await T.texte('.qd-erreur')), await T.texte('.qd-erreur'));
  await T.ctx.setOffline(false);

  /* une coupure pendant l’écran de chargement */
  panne = /esteron-sol/; await T.touche('[data-a="balade"]'); await p.waitForFunction(() => document.getElementById('sim-plein')); await p.waitForFunction(() => !document.getElementById('sim-plein'), null, { timeout: 20000 }); await p.waitForSelector('.qd-erreur');
  check('coupé en route : retour au menu, avec la raison au-dessus de la touche', /interrompu/.test(await T.texte('.qd-erreur')) && !(await T.visible('.qd-bas .qd-go')) && await T.lances() === 3, [await T.texte('.qd-erreur'), await T.lances()]);
  panne = null; demandes = []; let la = await ranges(); r = await T.roule('[data-a="balade"]', { quitte: true });
  check('… on retouche : il ne reprend que ce qui manquait', r.libre.carte === 'esteron' && demandes.indexOf('cartes/esteron-sol.bin') !== -1 && !demandes.some(x => x !== 'quad.json' && la.indexOf(x) !== -1), [demandes, la]);

  /* tout est effacé : de nouveau la page de téléchargement. Le retour du téléphone, puis une coupure */
  await p.evaluate(async () => { await GG.sim.quadCharge.effacer(); await caches.delete(GG.sim.charge.CACHE); GG.sim.charge.oublier(); GG.byId.quad._D.w = null; });
  lent = 400; demandes = []; await T.touche('[data-a="balade"]'); await p.waitForSelector('[data-a="telecharger"]'); await T.touche('[data-a="telecharger"]'); await attends(200); await p.goBack(); await attends(700); const n1 = demandes.length; await attends(600);
  check('le bouton retour arrête le téléchargement et ramène à la sortie libre', await p.locator('.qd-prep').count() === 0 && await p.locator('.qd-onglets .on').getAttribute('data-v') === 'libre' && demandes.length === n1, [n1, demandes.length]);
  lent = 0; panne = /esteron-sol/; await T.touche('[data-a="balade"]'); await p.waitForSelector('[data-a="telecharger"]'); await T.touche('[data-a="telecharger"]'); await p.waitForSelector('.qd-prep .qd-erreur', { timeout: 20000 });
  check('coupé au milieu : dit simplement, et « Réessayer » sous le pouce', /interrompu/.test(await T.texte('.qd-erreur')) && /Réessayer/.test(await T.texte('[data-a="telecharger"]')) && !(await T.visible('[data-a="telecharger"]')), await T.texte('.qd-prep'));
  panne = null; demandes = []; la = await ranges(); await T.touche('[data-a="telecharger"]'); await p.waitForSelector('[data-a="partir-pret"]');
  check('… et ne reprend que ce qui manquait', la.length > 2 && demandes.indexOf('cartes/esteron-sol.bin') !== -1 && !demandes.some(x => x !== 'quad.json' && la.indexOf(x) !== -1), [demandes, la]);

  /* tout garder, puis rendre la place */
  await p.goBack(); await attends(150); await T.onglet('reglages'); await p.waitForSelector('.qd-stock [data-a="tout"]'); lent = 150; await attends(340); await p.locator('.qd-stock [data-a="tout"]').dblclick({ delay: 20 }); await attends(120);
  check('« Tout garder » : un double toucher ne l’arrête pas', await p.locator('[data-a="tout-stop"]').count() === 1 || /sont là/.test(await T.texte('.qd-stock')), await T.texte('.qd-stock'));
  await p.waitForFunction(() => /sont là/.test((document.querySelector('.qd-stock') || {}).textContent || ''), null, { timeout: 60000 }); check('… il va au bout', true);
  await attends(340); await p.locator('.qd-stock [data-a="effacer"]').dblclick({ delay: 20 }); await attends(100);
  check('rendre la place demande confirmation, même à un doigt qui rebondit', await p.locator('[data-a="effacer-oui"]').count() === 1, await T.texte('.qd-stock'));
  await T.touche('[data-a="effacer-oui"]'); await p.waitForFunction(() => /Tout garder/.test((document.querySelector('.qd-stock') || {}).textContent || ''));
  check('… puis les terrains s’en vont, pas les étoiles', (await p.evaluate(async () => (await (await caches.open('gggames-quad-1')).keys()).length)) <= 1 && (await T.lis()).m['premiers-tours'].e[0] === 1);

  /* le jeu 3D n’est pas (encore) là : un message propre, et l’appli reste saine */
  console.log('--- Sans le jeu 3D ---');
  await p.route(/\/js\/sim\/quad-jeu\.js/, x => x.fulfill({ status: 404, body: '' })); lent = 0;
  await T.ouvre(); T.bruit = false; await T.touche('.qd-affiche [data-a="partir"], .qd-affiche .qd-go');
  await p.waitForSelector('[data-a="telecharger"], .qd-erreur'); if (await p.locator('[data-a="telecharger"]').count()) { await T.touche('[data-a="telecharger"]'); await p.waitForSelector('[data-a="partir-pret"]'); await T.touche('[data-a="partir-pret"]'); }
  await p.waitForSelector('.qd-erreur', { timeout: 40000 });
  check('le menu revient avec une phrase simple', /Il manque un morceau du jeu/.test(await T.texte('.qd-erreur')) && await p.locator('#sim-plein, .sim-voile').count() === 0 && await p.evaluate(() => document.body.style.overflow) !== 'hidden', await T.texte());
  check('… et tout se touche encore', await p.locator('.qd-affiche .qd-go').isEnabled()); await T.onglet('garage'); check('… le garage s’ouvre', await p.locator('[data-a="garage"]').count() === 4);
  await T.ctx.close();

  /* la coque prête le même conteneur à tous ses jeux : un téléchargement qui finit, ou casse, pendant un autre jeu n’y touche pas */
  console.log('--- Un téléchargement pendant un autre jeu ---');
  for (const fin of ['fini', 'cassé']) {
    const E = await telephone(browser), q = E.p; let retiens = true, casse = false;
    const va = async (jeu, sel) => { await q.evaluate(() => { if (document.getElementById('screen-mini').classList.contains('active')) { document.getElementById('btn-menu-quit').click(); document.getElementById('btn-confirm-yes').click(); } }); await q.click('.game-tile[data-g="' + jeu + '"]'); await q.waitForSelector(sel); };
    await q.route(/\/data\/(quad|cote-azur)\/.*\.(bin|webp|jpg|mp3|m4a)|three\.min\.js/, async r => { while (retiens) await attends(60); return (casse ? r.abort('connectionreset') : r.continue()).catch(() => 0); });
    await E.ouvre({ reglages: { commande: 'doigt' } }); await E.touche('.qd-affiche .qd-go'); await q.waitForSelector('[data-a="telecharger"]'); await E.touche('[data-a="telecharger"]'); await q.waitForSelector('[data-a="annuler"]');
    await va('avion', '#mini-area .azur');
    if (fin === 'fini') { await va('quad', '.qd-prep.roule [data-a="annuler"]'); check('parti voir un autre jeu, puis revenu : le téléchargement est toujours là', await q.locator('.qd-octets').count() === 1); await va('avion', '#mini-area .azur'); }
    await q.evaluate(() => { window.SONS = []; const j = GG.sfx.play; GG.sfx.play = function (n) { window.SONS.push(n); return j.apply(this, arguments); }; });
    casse = fin === 'cassé'; retiens = false;
    await q.waitForFunction(() => !GG.byId.quad._D.occupe, null, { timeout: 60000 }); await attends(900);
    const x = await q.evaluate(() => [document.querySelectorAll('#mini-area .azur').length, document.querySelectorAll('#mini-area .qd').length].concat(window.SONS));
    check('un téléchargement ' + fin + ' pendant un autre jeu : cet autre jeu reste intact, sans un bruit', x.join() === '1,0', x);
    casse = false; await va('quad', '.qd-affiche .qd-go'); await q.waitForFunction(() => GG.byId.quad._D.w);
    if (fin === 'fini') check('… et Crampons, rouvert, a son terrain', await q.evaluate(() => { const c = GG.byId.quad._V.cible; return GG.sim.quadCharge.poids(c.carte, c.vehicules); }).then(w => w.manquants === 0) && !(await q.locator('.qd-erreur').count()));
    await E.ctx.close();
  }
  { // annuler à la toute fin, quand il ne manque plus que des scripts : ils ne se coupent pas en route, l’écran répond quand même tout de suite
    const E = await telephone(browser), q = E.p; let lache = false; E.bruit = false;
    await q.route(/\/js\/sim\/quad-(decor|effets)\.js/, async r => { while (!lache) await attends(60); return r.continue().catch(() => 0); });
    await q.route(/\/js\/sim\/quad-jeu\.js/, r => r.fulfill({ status: 404, body: '' }));
    await E.ouvre({ reglages: { commande: 'doigt' } }); await E.touche('.qd-affiche .qd-go'); await q.waitForSelector('[data-a="telecharger"]'); await E.touche('[data-a="telecharger"]');
    await q.waitForFunction(() => /outils/.test((document.querySelector('.qd-etat') || {}).textContent || ''), null, { timeout: 60000 });
    await E.touche('[data-a="annuler"]'); await q.waitForSelector('[data-a="partir-pret"]', { timeout: 4000 }).catch(() => 0);
    check('annulé à la dernière étape : tout est arrivé, l’écran le dit aussitôt', /Le terrain est là/.test(await E.texte('.qd-prep')), await E.texte('.qd-prep'));
    await E.touche('[data-a="retour"]'); await q.waitForSelector('.qd-affiche .qd-go'); await E.touche('.qd-affiche .qd-go'); await q.waitForSelector('#sim-plein', { timeout: 4000 }).catch(() => 0);
    check('… et le toucher suivant n’est pas perdu', await q.locator('#sim-plein').count() === 1);
    await q.waitForSelector('.sim-voile-annule', { state: 'visible' }); await q.click('.sim-voile-annule'); await q.waitForSelector('.qd-affiche .qd-go:enabled'); await E.touche('.qd-affiche .qd-go'); await q.waitForSelector('#sim-plein');
    const n = await q.evaluate(() => { const D = GG.byId.quad._D; window.PERDU = 0; window.TIC = setInterval(() => { if (document.getElementById('sim-plein') && !D.lance) window.PERDU++; }, 20); return D.lance; }); lache = true;
    await q.waitForSelector('.qd-erreur', { timeout: 30000 }); check('annulé puis relancé : la réponse tardive du premier départ ne touche pas au second', n && await q.evaluate(() => window.PERDU) === 0, [n, await q.evaluate(() => window.PERDU)]);
    await E.ctx.close();
  }

  /* une mise à jour coupée en route : sans ses chargeurs, le jeu ne s’affiche pas à moitié, et la coque propose de recharger l’appli */
  for (const f of ['quad-charge', 'charge']) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), q = await c.newPage(); let mal = 0; q.on('pageerror', () => { mal++; });
    await q.route('**/js/sim/' + f + '.js', x => x.fulfill({ status: 404, body: '' })); await q.goto(URL); await q.waitForSelector('#btn-secours', { state: 'attached' });
    check('sans ' + f + '.js, l’appli tient et propose de se recharger', !mal && await q.locator('.game-tile[data-g="quad"]').count() === 0 && await q.locator('#catalog .game-tile').count() > 20); await c.close();
  }
}

/* ================================================================ 4. le mode avion, pour de vrai : service worker et caches */
async function avion(browser) {
  console.log('--- Le téléphone en mode avion ---');
  const T = await telephone(browser, { serviceWorkers: 'allow' }), p = T.p;
  await T.ouvre({ reglages: { commande: 'doigt' } });
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true)); await p.waitForFunction(async () => !!(await caches.match('js/games/quad.js')) && !!(await caches.match('js/sim/ecran.js')) && !!(await caches.match('data/mots.txt')), null, { timeout: 60000 });
  await p.reload(); await p.waitForSelector('.game-tile[data-g="quad"]', { state: 'attached' }); await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche');
  await T.temoin(); await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('[data-a="telecharger"]'); await T.touche('[data-a="telecharger"]'); await p.waitForSelector('[data-a="partir-pret"]', { timeout: 60000 }); await T.roule('[data-a="partir-pret"]', REUSSI);
  const boites = await p.evaluate(async () => { const o = {}; for (const n of await caches.keys()) o[n] = (await (await caches.open(n)).keys()).length; return o; });
  check('les terrains sont dans leur propre boîte, à côté du décor commun', boites['gggames-quad-1'] >= 5 && boites['gggames-3d-1'] > 5, boites);
  await T.ctx.setOffline(true); await p.reload(); await p.waitForSelector('.game-tile[data-g="quad"]', { state: 'attached' }); await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche');
  check('l’appli rouverte sans réseau retrouve ses étoiles', /2 ★ sur 81|★ 2|2 sur 81/.test(await T.texte('.qd-affiche')) || (await T.lis()).m['premiers-tours'].e.join() === '1,1,0', await T.texte('.qd-affiche'));
  await T.temoin(); await T.touche('.qd-chap [data-a="fiche"][data-v="premiers-tours"]'); await p.waitForSelector('.o-fiche'); const r = await T.roule('.o-fiche .qd-go', { quitte: true });
  check('… et roule : terrain, décor et scripts viennent du téléphone', r.mission === 'premiers-tours' && r.carte === 'barnabe' && r.donnees.length > 3, r);
  await p.goBack(); await attends(120); await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('.qd-erreur');
  check('la mission suivante demande une machine pas encore venue : dit, avec celles qui sont là', /cette machine n’est pas encore sur ce téléphone\. En attendant, .*le Grillon/.test(await T.texte('.qd-erreur')), await T.texte('.qd-erreur'));
  await T.onglet('libre'); await p.click('[data-a="libre"][data-c="carte"][data-v="esteron"]'); await T.touche('[data-a="balade"]'); await p.waitForSelector('.qd-erreur');
  check('un terrain jamais venu le dit', /ce terrain n’est pas encore sur ce téléphone\. En attendant, Saint-Barnabé est prêt/.test(await T.texte('.qd-erreur')), await T.texte('.qd-erreur'));
  await T.ctx.close();
}

(async () => {
  const debut = Date.now(), choix = process.argv[2] || '', parts = { menu, partie, reseau, avion };
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const k of Object.keys(parts)) if (!choix || choix === k) await parts[k](browser);
  await browser.close();
  console.log((failures ? '\n' + failures + ' ECHEC(S)' : '\nCRAMPONS, LE MENU EST BON') + ' (' + Math.round((Date.now() - debut) / 1000) + ' s)');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
