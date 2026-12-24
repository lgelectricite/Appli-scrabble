/*
 * « Crampons » dans un vrai navigateur : tout ce qui entoure la conduite. Le jeu 3D est remplacé par un témoin qui note ce qu’on lui remet
 * et rend le résultat demandé : ces essais disent si le menu tient, se lit, se touche, et s’il ne perd jamais rien.
 *
 *   GG_URL=http://localhost:8642/index.html node tests/browser/test_quad.js [menu|partie|tour|reseau|versions|avion]      sans rien : tout
 *
 *   menu      toutes les pages, aux formats de vrais téléphones, encoche comprise : rien ne déborde ni ne se cache, touches d’au moins 44 px,
 *             textes d’au moins 14 px, et lisibles sur ce qu’il y a derrière eux
 *   partie    du premier toucher au bilan : école, sortie libre, chronos, retour du téléphone, capteur, réglages, clavier
 *   tour      « Chacun son tour » : une manche interrompue, reprise, finie ; rien d’une famille ne s’efface sans question
 *   reseau    coupé, annulé, repris, terrain manquant, jeu 3D absent
 *   versions  mise à jour, page d’un réseau d’hôtel, fichier abîmé, téléphone plein ; rien ne se télécharge sans un oui
 *   avion     le téléphone en mode avion : l’appli rouverte sans réseau lance encore ce qui est arrivé
 *
 * Si data/quad/ n’est pas encore complet, ou si sa table n’est plus à jour, la suite sert elle-même l’appli, avec une table juste et des doublures pour
 * ce qui manque : elle juge le menu, pas l’avancement des terrains (tests/test_quad.js, lui, le dit).
 */
const { chromium } = require('playwright');
let SITE = process.env.GG_URL || 'http://localhost:8642/index.html';
/* largeur et hauteur de la page, puis ce que le téléphone se réserve : en haut, à droite, en bas, à gauche. 390 × 664 : un iPhone dans l’onglet de
   Safari ; 390 × 797 : l’appli installée ; les deux derniers : couché, encoche d’un côté, barre en bas */
const FORMATS = [[360, 640], [390, 664], [390, 797, 0, 0, 34, 0], [390, 844], [412, 780], [430, 932], [844, 390], [852, 393, 0, 59, 21, 59], [812, 375, 0, 50, 21, 50]], TEL = FORMATS[3], TABLETTES = [[768, 1024], [1024, 768]];
const cote = f => f[0] + ' × ' + f[1] + (f[4] ? ' (encoche)' : '');
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e).slice(0, 900) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms));
const court = u => u.replace(/^.*\/data\/quad\//, '').replace(/\?.*/, '');

/* ---------- les mesures, faites dans la page ---------- */
function outils() {
  const aTexte = e => [...e.childNodes].some(q => q.nodeType === 3 && q.textContent.trim());
  const nom = e => (e.textContent || e.placeholder || e.className.baseVal || e.className || '').trim().slice(0, 24);
  /* chaque ligne de texte d’un morceau de page, là où on la voit */
  window.LIGNES = racine => {
    const o = [];
    document.querySelectorAll(racine + ' *').forEach(e => {
      if (e.closest('svg, [aria-hidden="true"], [role="img"], details:not([open]) > :not(summary)') || !aTexte(e)) return;
      const s = getComputedStyle(e); if (s.visibility === 'hidden' || +s.opacity === 0) return;
      e.childNodes.forEach(n => {
        if (n.nodeType !== 3 || !n.textContent.trim()) return;
        const g = document.createRange(); g.selectNodeContents(n);
        [...g.getClientRects()].forEach(r => { if (r.width > 2 && r.height > 2) o.push({ e, t: n.textContent.trim().slice(0, 28), x: r.left, y: r.top, w: r.width, h: r.height, c: s.color, taille: parseFloat(s.fontSize), gras: +s.fontWeight }); });
      });
    });
    return o;
  };
  window.MARGES = () => { // ce que le téléphone se réserve : l’encoche, les coins, la barre du bas
    let e = document.getElementById('sonde');
    if (!e) { e = document.createElement('div'); e.id = 'sonde'; e.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'; document.body.appendChild(e); }
    const s = getComputedStyle(e); return [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat);
  };
  const calme = () => document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { a.cancel(); } }); // les pages qui entrent en glissant sont mesurées arrivées
  window.MESURE = () => {
    calme();
    /* une page plus courte que l’écran s’y étire, et la page du téléchargement est faite pour y tenir : ni l’une ni l’autre ne doit défiler, même d’un pixel */
    const q0 = document.querySelector('.qd'), etiree = !!q0 && (Math.abs(q0.offsetHeight - parseFloat(getComputedStyle(q0).minHeight)) < 1.5 || !!q0.querySelector('.qd-prep'));
    const trop = document.documentElement.scrollHeight - innerHeight, mal = etiree && trop > 0 ? ['la page défile de ' + trop + ' px, pour rien'] : [], W = document.documentElement.clientWidth, H = innerHeight, m = window.MARGES(), dit = (e, t) => mal.push(t + ' « ' + nom(e) + ' »'), y0 = scrollY;
    if (document.documentElement.scrollWidth > W) mal.push('la page déborde de ' + (document.documentElement.scrollWidth - W));
    document.querySelectorAll('.qd *').forEach(e => {
      const r = e.getBoundingClientRect(), s = getComputedStyle(e), touche = e.matches('button, summary, a, input');
      if (!r.width || !r.height || s.visibility === 'hidden') return;
      if (e.closest('svg')) { if (e.tagName === 'text' && !e.closest('[aria-hidden], .qd-scene, .qd-plan') && r.height < 13) dit(e, 'texte de dessin minuscule'); return; }
      if (touche && (r.height < 43.5 || r.width < 43.5)) dit(e, 'petite touche ' + Math.round(r.width) + ' × ' + Math.round(r.height));
      if (!e.closest('.qd-bande') && (r.right > W + 1 || r.left < -1) && !e.closest('.qd-scene, .qd-carton, [aria-hidden]')) dit(e, 'sort de l’écran');
      if ((touche || aTexte(e)) && !e.closest('.qd-bande, [aria-hidden]') && (r.left < m[3] - 1 || r.right > W - m[1] + 1)) dit(e, 'sous l’encoche');
      if (touche && e.closest('.qd-bas, .qd-onglets') && r.top < H && r.bottom > H - m[2] + 1) dit(e, 'sous la barre du téléphone');
      if (e.matches('button, b, small, span, h1, h2, h3, p, i, td, th, dd, dt, li, input') && s.display !== 'inline' && e.clientWidth && e.scrollWidth > e.clientWidth + 1 && e.textContent.trim() && !e.querySelector('svg')) dit(e, 'mot coupé');
      if (aTexte(e) && parseFloat(s.fontSize) < 14) dit(e, 'texte de ' + s.fontSize);
    });
    document.querySelectorAll('.qd .qd-terre').forEach(e => { // le sol des dessins va d’un bord à l’autre de son cadre
      const r = e.getBoundingClientRect(), q = e.closest('.qd-carton, .qd-affiche').getBoundingClientRect(), n = Math.max(r.left - q.left, q.right - r.right);
      if (n > 1) mal.push('le sol du dessin s’arrête ' + Math.round(n) + ' px avant le bord');
    });
    const go = document.querySelector('.qd .qd-go');
    if (go) { // la grande touche : assez haute, jamais sous la barre des onglets quand on la voit
      const r = go.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (r.height < 54) dit(go, 'grande touche trop basse');
      if (y > 0 && y < H) { const d = document.elementFromPoint(x, y); if (!d || !go.contains(d)) dit(go, 'grande touche cachée par ' + (d && d.className)); }
    }
    const l = window.LIGNES('.qd-vue').filter(q => !q.e.closest('.qd-bas, .qd-onglets, .qd-bande')); // deux textes l’un sur l’autre
    l.forEach((a, i) => l.slice(i + 1).forEach(b => {
      if (a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e)) return;
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (w > 4 && h > 0.35 * Math.min(a.h, b.h)) mal.push('« ' + a.t + ' » sur « ' + b.t + ' »');
    }));
    scrollTo(0, 1e6); // tout en bas de la page, le dernier texte se lit au-dessus des barres
    const barres = [...document.querySelectorAll('.qd-bas, .qd-onglets')].map(e => e.getBoundingClientRect());
    window.LIGNES('.qd-vue').forEach(q => { if (!q.e.closest('.qd-bas, .qd-onglets')) barres.forEach(r => { const h = Math.min(q.y + q.h, r.bottom) - Math.max(q.y, r.top); if (h > 1 && q.x < r.right && q.x + q.w > r.left) mal.push('« ' + q.t + ' » reste caché par la barre du bas (' + Math.round(h) + ' px)'); }); });
    scrollTo(0, y0);
    return [...new Set(mal)].slice(0, 8);
  };
  /* une touche entière, ou toutes les lignes d’un texte, se voient sans défiler, au-dessus de la barre de la grande touche */
  window.VISIBLE = s => {
    const e = document.querySelector(s); if (!e) return 'absente';
    const l = e.matches('button') ? [] : window.LIGNES(s).map(q => [q.y, q.y + q.h]), r = e.getBoundingClientRect(), haut = Math.min(...l.map(q => q[0]), l.length ? 1e6 : r.top), bas = Math.max(...l.map(q => q[1]), l.length ? 0 : r.bottom);
    const b = e.closest('.qd-bas, .qd-onglets') ? null : document.querySelector('.qd-bas'), q = b && b.getBoundingClientRect(), h = q && q.left < r.right && q.right > r.left ? Math.min(innerHeight, q.top) : innerHeight;
    return haut >= 0 && bas <= h + 1 ? '' : Math.round(haut) + '…' + Math.round(bas) + ' sur ' + Math.round(h);
  };
  /* ce que l’on voit vraiment d’un texte : pas ce qui passe sous une barre */
  window.LUES = racine => window.LIGNES(racine).filter(q => { const x = q.x + q.w / 2, y = q.y + q.h / 2, d = x > 0 && x < innerWidth && y > 0 && y < innerHeight && document.elementFromPoint(x, y); return !!d && (d.contains(q.e) || q.e.contains(d) || !!q.e.closest('button') && q.e.closest('button').contains(d)); });
  window.CASQUE = () => { // sur l’affiche, le casque du pilote ne touche ni les textes ni la barre de l’appli
    const mal = [], tete = document.querySelector('#screen-mini > header').getBoundingClientRect().bottom, l = window.LIGNES('.qd-affiche'), pastille = document.querySelector('.qd-total').getBoundingClientRect(); l.push({ t: 'la pastille des étoiles', x: pastille.left, y: pastille.top, w: pastille.width, h: pastille.height });
    document.querySelectorAll('.qd-affiche .qd-scene [fill^="var(--qd-casque"]').forEach(e => {
      const r = e.getBoundingClientRect();
      if (r.top < tete - 1) mal.push('le casque passe sous la barre de l’appli de ' + Math.round(tete - r.top) + ' px');
      l.forEach(q => { if (Math.min(q.x + q.w, r.right) - Math.max(q.x, r.left) > 1 && Math.min(q.y + q.h, r.bottom) - Math.max(q.y, r.top) > 1) mal.push('le casque touche « ' + q.t + ' »'); });
    });
    return [...new Set(mal)];
  };
  /* le contraste vrai : chaque ligne contre l’image de la page prise sans ses textes. Rend celles dont plus d’un vingtième du fond est trop proche */
  window.CONTRASTE = async (lignes, png) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: 'image/png' })), k = image.width / innerWidth, x = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true });
    x.drawImage(image, 0, 0);
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }, lum = (r, v, b) => 0.2126 * lin(r) + 0.7152 * lin(v) + 0.0722 * lin(b), mal = [];
    lignes.forEach(q => {
      const c = (q.c.match(/[\d.]+/g) || []).map(Number), a = c.length > 3 ? c[3] : 1, x0 = Math.max(0, Math.round(q.x * k)), y0 = Math.max(0, Math.round(q.y * k)), w = Math.min(image.width, Math.round((q.x + q.w) * k)) - x0, h = Math.min(image.height, Math.round((q.y + q.h) * k)) - y0;
      if (w < 2 || h < 2) return;
      const d = x.getImageData(x0, y0, w, h).data, r = [], seuil = q.taille >= 24 || q.taille >= 18.66 && q.gras >= 700 ? 3 : 4.5;
      for (let i = 0; i < d.length; i += 12) { const f = lum(d[i], d[i + 1], d[i + 2]), t = lum(c[0] * a + d[i] * (1 - a), c[1] * a + d[i + 1] * (1 - a), c[2] * a + d[i + 2] * (1 - a)); r.push((Math.max(t, f) + 0.05) / (Math.min(t, f) + 0.05)); }
      r.sort((u, v) => u - v);
      const v = r[Math.floor(r.length / 20)]; if (v < seuil) mal.push('« ' + q.t + ' » ' + v.toFixed(1) + ' pour ' + seuil);
    });
    return mal;
  };
}

/* ---------- un téléphone : sa page, ses erreurs, et de quoi s’en servir ---------- */
async function telephone(browser, options) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: TEL[0], height: TEL[1] }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }, options)), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  const T = { ctx, p, bruit: true, demandes: [], plaintes: [] };
  p.setDefaultTimeout(30000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS : ' + e.message); });
  p.on('console', m => { if (m.type() === 'warning') T.plaintes.push(m.text()); if (T.bruit && m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console : ' + m.text().slice(0, 300)); } });
  p.on('request', r => { if (/\/data\/quad\//.test(r.url())) T.demandes.push(court(r.url())); });
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'connection', { get: () => window.CONNEXION, configurable: true })); // comme Safari : rien sur la connexion, sauf si l’essai en décide
  /* après un rechargement, le navigateur d’essai oublie parfois de dire qu’il est hors ligne ; un téléphone, jamais */
  await p.addInitScript(() => { const q = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine').get; Object.defineProperty(Navigator.prototype, 'onLine', { get() { let c = null; try { c = sessionStorage.getItem('coupe'); } catch (e) { /* page vide */ } return c ? false : q.call(this); }, configurable: true }); });
  T.coupe = async oui => { await p.evaluate(o => (o ? sessionStorage.setItem('coupe', '1') : sessionStorage.removeItem('coupe')), oui); await ctx.setOffline(oui); await p.waitForFunction(o => navigator.onLine !== o, oui); };
  await p.addInitScript(outils);
  T.terrains = () => T.demandes.filter(x => x !== 'quad.json');
  T.lis = () => p.evaluate(() => JSON.parse(localStorage.getItem('gg-quad') || '{}'));
  T.texte = sel => p.locator(sel || '.qd-vue').first().innerText().then(t => t.replace(/[\u00a0\u202f\s]+/g, ' '));
  /* un toucher voulu : ni un rebond, ni un doigt en avance sur l’écran (ces gardes ont leurs propres essais, avec de vrais doubles touchers) */
  T.pose = () => p.evaluate(() => { const V = GG.byId.quad._V; V.quand = 0; V.touche = null; });
  T.touche = async sel => { await T.pose(); await p.click(sel); };
  T.deux = async sel => { await T.pose(); await p.locator(sel).dblclick({ delay: 20 }); };
  T.onglet = v => T.touche('.qd-onglets [data-v="' + v + '"]');
  T.retour = async () => { await p.goBack(); await T.calme(); };
  T.calme = () => p.evaluate(() => new Promise(ok => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(ok)), 60)));
  T.pese = () => p.waitForFunction(() => GG.byId.quad._D.w);
  T.ouvre = async prog => {
    await p.goto(SITE); await p.waitForSelector('.game-tile[data-g="quad"]', { state: 'attached' });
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
  T.dernier = () => p.evaluate(() => { const o = window.LANCES[window.LANCES.length - 1]; return { mission: o.mission, fiche: o.fiche, libre: o.libre, tour: o.tour, reglages: o.reglages, fantome: o.fantome, qualite: o.qualite, voile: window.VOILE, plein: !!document.getElementById('sim-plein'), donnees: Object.keys(o.donnees || {}), paquets: Object.keys(o.paquets || {}).filter(k => typeof o.paquets[k] === 'function'), carte: o.paquets.carte, fonctions: ['noter', 'regler', 'surFin'].map(k => typeof o[k]).join() }; });
  /* touche, attend le départ (en prenant au passage un morceau qui manquerait), rend ce que le jeu a reçu ; puis finit la partie comme demandé */
  T.roule = async (sel, res) => {
    const n = await T.lances(), ou = () => p.waitForFunction(k => { // une touche occupée n’attend personne ; une phrase rouge d’avant ne compte pas tant que quelque chose est en route
      const D = GG.byId.quad._D, libre = s => document.querySelector('.o-prep [data-a="' + s + '"]:enabled'); if (window.LANCES.length > k) return 'parti';
      return D.attend || D.lance || D.occupe ? '' : libre('partir-pret') ? 'pret' : libre('telecharger') ? 'demande' : document.querySelector('.qd-erreur') ? 'erreur' : ''; }, n, { timeout: 60000 }).then(h => h.jsonValue());
    await T.touche(sel);
    for (let e = await ou(); e !== 'parti'; e = await ou()) {
      if (e === 'erreur') throw new Error('pas parti : ' + await T.texte('.qd-erreur'));
      await T.touche(e === 'pret' ? '[data-a="partir-pret"]' : '[data-a="telecharger"]');
      await p.waitForFunction(x => !document.querySelector('.o-prep [data-a="' + x + '"]:enabled'), e === 'pret' ? 'partir-pret' : 'telecharger');
    }
    const o = await T.dernier();
    if (res) await T.finit(res);
    return o;
  };
  T.finit = async res => { await p.evaluate(r => window.LANCES[window.LANCES.length - 1].surFin(r), res); await p.waitForFunction(() => !document.getElementById('sim-plein') && !document.fullscreenElement); await T.calme(); };
  T.mesure = () => p.evaluate(() => window.MESURE());
  T.visible = sel => p.evaluate(s => window.VISIBLE(s), sel);
  T.taille = async f => { await p.setViewportSize({ width: f[0], height: f[1] }); await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: f[2] || 0, right: f[3] || 0, bottom: f[4] || 0, left: f[5] || 0 } }).catch(() => 0); await T.calme(); };
  /* la page où l’on est, à tous les formats ; vus : ce qui doit se voir sans défiler */
  T.partout = async (quoi, vus, avant) => { // avant : ce qu’il faut poser sur la page, à chaque format, pour la juger au pire
    const mal = [];
    for (const f of FORMATS) {
      await T.taille(f); if (avant) await p.evaluate(avant); await p.evaluate(() => scrollTo(0, 0));
      (await T.mesure()).forEach(x => mal.push(cote(f) + ' : ' + x));
      for (const s of vus || []) { const v = await T.visible(s); if (v) mal.push(cote(f) + ' : ' + s + ' demande de défiler, ' + v); }
    }
    await T.taille(TEL); check(quoi + ' : tout tient, se lit et se touche, aux ' + FORMATS.length + ' formats', !mal.length, mal.slice(0, 8));
  };
  /* le contraste vrai des textes d’un morceau de page */
  T.contraste = async sel => {
    await p.evaluate(() => { if (!document.getElementById('sans-texte')) { const s = document.createElement('style'); s.id = 'sans-texte'; s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important} html.sans-texte .qd :not(svg):not(svg *){color:transparent!important;text-shadow:none!important}'; document.head.appendChild(s); } }); await T.calme();
    const l = await p.evaluate(s => window.LUES(s).map(q => ({ t: q.t, x: q.x, y: q.y, w: q.w, h: q.h, c: q.c, taille: q.taille, gras: q.gras })), sel);
    await p.evaluate(() => document.documentElement.classList.add('sans-texte')); const png = (await p.screenshot()).toString('base64'); await p.evaluate(() => document.documentElement.classList.remove('sans-texte'));
    return p.evaluate(([l, png]) => window.CONTRASTE(l, png), [l, png]);
  };
  return T;
}

const REUSSI = { reussi: true, etoiles: [1, 1, 0], temps: 171.3, penalites: 0, distance: 1840, stats: { vmax: 41, air: 0, tonneaux: 0, treuil: 0, patine: 2 }, fantome: 'F1' }, DOIGT = { reglages: { commande: 'doigt' } };
const RICHE = { m: { 'premiers-tours': { e: [1, 1, 1], s: 2, t: 151.2, n: 3 }, 'quatre-roues': { e: [1, 1, 0], s: 1, t: 203, n: 1 }, 'gamme-courte': { e: [1, 0, 1], s: 1, t: 190, n: 2 }, lapiaz: { e: [1, 0, 0], s: 1, t: 340, n: 2 } },
  chronos: { 'speciale-barnabe': { t: 185.42, v: 'sauterelle', f: 'x', q: 'Bérengère-Anne', d: { sauterelle: 185.42, tarasque: 199.87, sanglier: 214.5, grillon: 240.03 } } }, reglages: { commande: 'doigt', qualite: 'eco' },
  tour: { noms: ['Bérengère-Anne', 'Maximilien-Jo', 'Léa', 'Tom', 'Zoé', 'Papy'], parcours: 'speciale-barnabe', vehicule: 'sauterelle' }, sorties: 14, km: 38.4 };
const ATTEND = Object.assign({}, RICHE, { tour: Object.assign({}, RICHE.tour, { manche: { ordre: [0, 1, 2, 3, 4, 5], res: [{ q: 0, t: 212.4, p: 0 }, { q: 1, t: 198.76, p: 5 }, { q: 2, t: 0, p: 0 }], f: 'x', n: 2, c: 'speciale-barnabe', v: 'sauterelle' } }) });

/* ================================================================ 1. les pages, à tous les formats */
async function menu(browser) {
  console.log('--- Les pages, aux ' + FORMATS.length + ' formats ---');
  const T = await telephone(browser), p = T.p;
  await T.ouvre(null);
  const tuile = await p.evaluate(() => { const t = document.querySelector('.game-tile[data-g="quad"]'); return { nom: t.textContent, sections: [...document.querySelectorAll('.game-tile[data-g="quad"]')].length }; });
  check('la tuile est à l’accueil, une seule fois par rubrique', /Crampons/.test(tuile.nom) && tuile.sections >= 1, tuile);
  const parfait = await p.evaluate(() => { const g = GG.byId.quad, q = { m: {}, chronos: {}, reglages: { commande: 'doigt' }, sorties: 90, km: 612.4 }; g.MISSIONS.forEach(m => { q.m[m.id] = { e: [1, 1, 1], s: 1, t: 220.5, n: 2 }; }); g.PARCOURS.forEach(m => { q.chronos[m.id] = { t: 199.99, v: m.vehicule, f: 'x', q: '', d: { [m.vehicule]: 199.99 } }; }); return q; });
  for (const [nom, prog] of [['neuf', null], ['en route, une manche commencée', ATTEND], ['tout réussi', parfait]]) {
    await T.taille(TEL); await T.ouvre(prog); await T.pese();
    const mal = []; let pages = 0;
    for (const f of nom === 'en route, une manche commencée' ? FORMATS.concat(TABLETTES) : FORMATS) {
      await T.taille(f);
      /* la visite se fait dans la page, d’un trait : chaque écran est ouvert par sa touche, puis mesuré */
      const r = await p.evaluate(tout => {
        const g = GG.byId.quad, mal = []; let pages = 0;
        const la = s => !!document.querySelector(s), touche = s => { const e = document.querySelector(s); g._V.quand = 0; if (e) e.click(); else mal.push('introuvable : ' + s); };
        const note = (ou, ...vus) => { pages++; window.MESURE().forEach(x => mal.push(ou + ' : ' + x)); vus.forEach(s => { const v = window.VISIBLE(s); if (v) mal.push(ou + ' : ' + s + ' demande de défiler, ' + v); }); };
        const onglet = v => touche('.qd-onglets [data-v="' + v + '"]');
        onglet('garage'); onglet('missions'); scrollTo(0, 0); note('affiche', '.qd-affiche .qd-go', '.qd-titre h2', '.qd-poids'); window.CASQUE().forEach(x => mal.push('affiche : ' + x));
        g.CHAPITRES.forEach(c => { if (!la('.qd-chap.on [data-a="chapitre"][data-v="' + c.id + '"]')) touche('.qd-chap [data-a="chapitre"][data-v="' + c.id + '"]'); note('chapitre ' + c.id); });
        onglet('libre'); note('sortie libre', '.qd-bas .qd-go');
        ['esterel', 'esteron', 'barnabe'].forEach(c => { touche('[data-a="libre"][data-c="carte"][data-v="' + c + '"]'); note('sortie libre ' + c); });
        onglet('chronos'); touche('[data-a="qui"][data-v="seul"]'); note('chronos', '.qd-bas .qd-go'); touche('[data-a="qui"][data-v="tour"]'); note('chacun son tour', '.qd-bas .qd-go');
        if (la('[data-a="neuve"]')) { touche('[data-a="neuve"]'); note('une autre manche ?', '.qd-bas [data-a="neuve-oui"]', '.qd-bas [data-a="non"]'); touche('[data-a="non"]'); touche('[data-a="reprendre"]');
          note('passez le téléphone', '.qd-bas .qd-go', '.qd-main-tx h2'); ['arreter', 'passer'].forEach(x => { touche('[data-a="' + x + '"]'); note('la question « ' + x + ' »', '.qd-bas [data-a="' + x + '-oui"]', '.qd-bas [data-a="non"]'); touche('[data-a="non"]'); }); touche('.qd [data-a="retour"]'); }
        onglet('garage'); Object.keys(g.MACHINES).forEach(v => { touche('[data-a="garage"][data-v="' + v + '"]'); note('garage ' + v); });
        onglet('reglages'); document.querySelectorAll('.qd details').forEach(d => { d.open = true; }); note('réglages');
        onglet('missions');
        if (tout) g.MISSIONS.forEach(m => { if (!la('.qd-chap [data-a="fiche"][data-v="' + m.id + '"]')) touche('.qd-chap [data-a="chapitre"][data-v="' + m.chapitre + '"]'); touche('.qd-chap [data-a="fiche"][data-v="' + m.id + '"]'); note('fiche ' + m.id, '.qd-bas .qd-go'); touche('.qd [data-a="retour"]'); });
        return { pages, mal };
      }, nom === 'tout réussi' && [0, 2, 7].indexOf(FORMATS.indexOf(f)) !== -1); // les vingt-sept fiches : au plus petit format, sur l’iPhone, et couché
      pages += r.pages; r.mal.forEach(x => mal.push(cote(f) + ', ' + x));
    }
    check('joueur « ' + nom + ' » : ' + pages + ' pages tiennent, se lisent et se touchent', !mal.length && pages > 14 * FORMATS.length, mal.slice(0, 10));
  }

  /* l’affiche change avec la mission proposée : son heure, son ciel, son terrain, sa machine */
  const affiche = i => p.evaluate(i => { const g = GG.byId.quad, V = g._V, q = { m: {}, ouverts: {}, sorties: 5, km: 3, vus: { 'suite-non': 1 }, reglages: { commande: 'doigt' } }; g.MISSIONS.slice(0, i).forEach(m => { q.m[m.id] = { e: [1, 1, 1], s: 1, t: 100, n: 1 }; }); g.CHAPITRES.forEach(c => { q.ouverts[c.id] = 1; }); localStorage.setItem('gg-quad', JSON.stringify(q)); V.erreur = ''; g.render(V.el, V.ctx); scrollTo(0, 0); return document.querySelector('.qd-affiche-bas > b').textContent === g.MISSIONS[i].nom; }, i);
  let pale = [], touche = [], bonnes = 0; await T.taille(TEL); await T.onglet('missions');
  for (let i = 0; i < 27; i++) { bonnes += await affiche(i) ? 1 : 0; (await T.contraste('.qd-affiche')).forEach(x => pale.push(i + 1 + ' : ' + x)); }
  check('l’affiche des vingt-sept missions se lit, du matin à la nuit', bonnes === 27 && !pale.length, [bonnes, pale]);
  for (const f of FORMATS.concat(TABLETTES)) { await T.taille(f); for (const i of [0, 1, 6, 14, 26]) { await affiche(i); (await p.evaluate(() => window.CASQUE())).forEach(x => touche.push(cote(f) + ', ' + (i + 1) + ' : ' + x)); } }
  check('le pilote n’y touche ni le titre ni la barre, avec les quatre machines', !touche.length, touche);
  /* un ennui, dit sur l’affiche : la plus longue des phrases */
  pale = []; await p.evaluate(() => { const g = GG.byId.quad, V = g._V; g._D.w = null; V.erreur = 'Vous êtes hors ligne, et ce terrain n’est pas encore sur ce téléphone. En attendant, Saint-Barnabé et l’Estérel sont prêts, avec le Sanglier, le Grillon et la Sauterelle.'; g.render(V.el, V.ctx); });
  await T.partout('l’affiche après un ennui', ['.qd-affiche .qd-go', '.qd-affiche .qd-erreur', '.qd-titre h2']);
  pale = await T.contraste('.qd-affiche'); check('… et la phrase se lit', !pale.length, pale);
  touche = []; for (const f of FORMATS.concat(TABLETTES)) { await T.taille(f); (await p.evaluate(() => window.CASQUE())).forEach(x => touche.push(cote(f) + ' : ' + x)); } check('… sans toucher au pilote', !touche.length, touche);

  /* les autres textes posés sur une image */
  pale = []; await T.taille(TEL); await T.ouvre(ATTEND); await T.pese();
  for (const [ou, vas] of [['l’accueil', []], ['la sortie libre', ['.qd-onglets [data-v="libre"]']], ['… la nuit', ['[data-c="heure"][data-v="22"]']], ['… au soir', ['[data-c="heure"][data-v="18.9"]']], ['… sous la pluie', ['[data-c="ciel"][data-v="pluie"]']], ['… en Estérel', ['[data-c="carte"][data-v="esterel"]', '[data-c="heure"][data-v="13"]']], ['les chronos', ['.qd-onglets [data-v="chronos"]']], ['la manche', ['[data-a="qui"][data-v="tour"]']], ['le passage', ['[data-a="reprendre"]']], ['sa question', ['[data-a="arreter"]']], ['le garage', ['[data-a="non"]', '[data-a="retour"]', '.qd-onglets [data-v="garage"]']], ['les réglages', ['.qd-onglets [data-v="reglages"]']]]) {
    for (const s of vas) await T.touche(s);
    for (const y of [0, 1e6]) { await p.evaluate(y => scrollTo(0, y), y); (await T.contraste('.qd-vue')).forEach(x => pale.push(ou + ' : ' + x)); }
    await p.evaluate(() => scrollTo(0, 0));
  }
  check('sur les autres pages, chaque texte se détache de son fond', !pale.length, [...new Set(pale)]);

  /* la feuille des règles : le même dessin que dans le jeu, à la place du pictogramme du téléphone */
  await T.taille(TEL); await p.click('#btn-mini-rules');
  await p.waitForSelector('#rules-title', { state: 'visible' });
  const titre = await p.evaluate(() => { const e = document.getElementById('rules-title'), s = getComputedStyle(e, '::before'); return { t: e.textContent, fond: s.backgroundImage.slice(0, 20), w: parseFloat(s.width), h: parseFloat(s.height), regles: document.getElementById('rules-title').closest('.overlay').textContent }; });
  check('les règles : l’école du 4×4, la vraie vie, et le dessin du jeu devant le titre', /Crampons/.test(titre.t) && /url\(/.test(titre.fond) && titre.w > 20 && /L’école du 4×4/.test(titre.regles) && /on ne roule que sur les pistes autorisées, casqué, et jamais dans une rivière/.test(titre.regles), Object.assign(titre, { regles: titre.regles.slice(0, 60) }));
  await T.ctx.close();
}

/* ================================================================ 2. la partie, du premier toucher au bilan */
async function partie(browser) {
  console.log('--- Du premier toucher au bilan ---');
  const T = await telephone(browser), p = T.p; let r, g, x;
  await T.ouvre(null); await T.pese();
  check('première ouverture : « Premiers tours », une seule grande touche, le poids écrit dessus, et rien ne part encore', /Premiers tours/.test(await T.texte('.qd-affiche')) && await p.locator('.qd-go').count() === 1 && /^\d+(,\d)? Mo à télécharger, une seule fois$/.test(await T.texte('.qd-affiche .qd-poids-go')) && /Ensuite, tout marche sans Internet/.test(await T.texte('.qd-poids')) && !T.terrains().length, [await T.texte('.qd-affiche .qd-go'), T.demandes]);
  await T.onglet('reglages'); await T.touche('[data-a="regle"][data-c="commande"][data-v="doigt"]'); await T.onglet('missions');
  await T.temoin();
  await p.evaluate(() => { GG.byId.quad._D.w = null; }); await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('[data-a="telecharger"]');
  check('touché avant que le poids ne soit connu : la page le dit, et attend', /Avant le premier départ/.test(await T.texte()) && /\d+ Mo à télécharger, une seule fois/.test(await T.texte('.qd-prep')) && !T.terrains().length, await T.texte());
  await T.partout('la page d’avant le téléchargement', ['[data-a="telecharger"]', '.qd-prep-tx']);
  await T.touche('[data-a="retour"]'); await T.pese();

  /* un seul toucher ; et le doigt qui rebondit tombe sur « Annuler », venu se mettre au même endroit : cela n’annule rien */
  await T.deux('.qd-affiche [data-a="partir"]'); await p.waitForSelector('[data-a="partir-pret"]', { timeout: 60000 });
  check('le poids était écrit sur la touche : un toucher suffit, malgré le rebond ; le terrain, la machine, et rien d’une autre carte', T.terrains().some(c => /barnabe-relief/.test(c)) && T.terrains().some(c => /grillon/.test(c)) && !T.terrains().some(c => /esterel|esteron|sanglier|sauterelle|tarasque/.test(c)) && new Set(T.terrains()).size === T.terrains().length, T.terrains());
  await T.partout('« Le terrain est là »', ['[data-a="partir-pret"]', '.qd-prep-tx']);
  T.demandes.length = 0;
  await T.deux('[data-a="partir-pret"]'); await p.waitForFunction(() => window.LANCES.length > 0); await attends(250);
  check('deux touchers de suite, un seul départ, sans rien retélécharger', await T.lances() === 1 && !T.terrains().length, [await T.lances(), T.demandes]);
  const o = await p.evaluate(async () => { const o = window.LANCES[0], t = await o.paquets.tampon('cartes/barnabe-relief.bin'), i = await o.paquets.image('cartes/barnabe-photo.webp'), j = await o.paquets.json('matieres/matieres.json'); return { mission: o.mission, fiche: o.fiche, reglages: o.reglages, voile: window.VOILE, plein: !!document.getElementById('sim-plein'), octets: t.byteLength, annonces: o.paquets.table.fichiers['cartes/barnabe-relief.bin'], image: i.width, json: !!j, decor: typeof o.donnees.image + !!o.donnees.monde, fonctions: ['noter', 'regler', 'surFin'].map(k => typeof o[k]).join() }; });
  check('le jeu reçoit tout ce que dit le contrat (docs/JEU-QUAD.md, § 8.1)', o.mission === 'premiers-tours' && o.fiche.vehicule === 'grillon' && /^#/.test(o.fiche.couleur) && o.reglages.inclinaison === false && o.octets === o.annonces && o.image >= 1024 && o.json && o.decor === 'functiontrue' && o.fonctions === 'function,function,function', o);
  check('pendant l’attente : la carte du terrain et les trois objectifs, en plein écran', o.plein && o.voile === 3, o.voile);
  await p.evaluate(() => { const o = window.LANCES[0]; o.regler('vu:penche', true); o.regler('son', 0.4); });
  await T.finit(REUSSI); await p.waitForSelector('.qd-bilan'); g = await T.lis();
  check('au retour : le bilan, les étoiles gagnées, tout est écrit', /2 nouvelles étoiles/.test(await T.texte('.qd-bilan')) && g.m['premiers-tours'].e.join() === '1,1,0' && g.vus.penche === 1 && g.reglages.son === 0.4 && g.sorties === 1, [await T.texte('.qd-bilan'), g]);
  await T.partout('le bilan', ['.qd-bas .qd-go']);

  /* la suite, l’échec, l’abandon */
  await T.touche('.qd-bas [data-a="fiche"]'); await p.waitForSelector('.o-fiche');
  check('« Mission suivante » ouvre la suivante', /À quatre roues/.test(await T.texte()), await T.texte());
  await p.evaluate(() => { window.PREP = 0; new MutationObserver(() => { if (document.querySelector('.o-prep')) window.PREP++; }).observe(document.querySelector('#mini-area'), { childList: true, subtree: true, attributes: true }); });
  r = await T.roule('.o-fiche .qd-go');
  check('une autre machine sur le même terrain : départ direct, elle arrive pendant l’écran de chargement', r.mission === 'quatre-roues' && r.fiche.vehicule === 'sanglier' && await p.evaluate(() => window.PREP) === 0, r);
  await T.finit({ reussi: false, etoiles: [0, 0, 0], temps: 80, distance: 300, cause: 'Le Sanglier s’est couché dans le dévers.' }); await p.waitForSelector('.qd-bilan');
  check('échec doux : la raison, et « Recommencer » sous le pouce', /couché dans le dévers/.test(await T.texte('.qd-bilan')) && await p.locator('.qd-go[data-a="rejouer"]').count() === 1, await T.texte());
  r = await T.roule('.qd-go[data-a="rejouer"]', { quitte: true, temps: 12, distance: 40 });
  check('« Recommencer » relance la même ; quitter ramène au menu sans bilan', r.mission === 'quatre-roues' && await p.locator('.qd-bilan').count() === 0 && (await T.lis()).m['quatre-roues'].e.join() === '0,0,0', r);
  r = await T.roule('.qd-go', { reussi: true, etoiles: [1, 0, 0], temps: 200, distance: 900, suite: 'suivante', affiche: true });
  check('« Mission suivante » touchée dans le jeu : la fiche d’après, sans second bilan', await p.locator('.o-fiche').count() === 1 && /Courte et doucement/.test(await T.texte()) && (await T.lis()).m['quatre-roues'].e.join() === '1,0,0', await T.texte());
  await T.retour();
  check('le retour du téléphone : de la fiche à l’affiche…', await p.locator('.qd-affiche').count() === 1);
  await T.onglet('garage'); await T.retour();
  check('… d’un onglet à l’affiche…', await p.locator('.qd-affiche').count() === 1 && await p.locator('.game-tile[data-g="quad"]:visible').count() === 0);

  /* l’écran de jeu, en se fermant, remet la page à la hauteur du départ : le bilan, lui, commence en haut, et le carnet se retrouve où on l’avait laissé */
  await T.taille(FORMATS[1]); await p.evaluate(() => document.querySelector('.qd-chap [data-a="fiche"][data-v="gamme-courte"]').scrollIntoView({ block: 'center' })); const y0 = await p.evaluate(() => scrollY);
  await T.touche('.qd-chap [data-a="fiche"][data-v="gamme-courte"]'); await p.waitForSelector('.o-fiche'); await p.evaluate(() => scrollTo(0, 260)); const y1 = await p.evaluate(() => scrollY);
  await T.roule('.o-fiche .qd-go', { reussi: false, etoiles: [0, 0, 0], temps: 60, distance: 200 }); await p.waitForSelector('.qd-bilan'); const y2 = await p.evaluate(() => scrollY);
  await T.touche('.qd-bas [data-a="retour"]'); const y3 = await p.evaluate(() => scrollY);
  check('le bilan commence en haut ; le carnet de route se rouvre où on l’avait laissé', y0 > 200 && y1 > 150 && y2 === 0 && Math.abs(y3 - y0) < 60, [y0, y1, y2, y3]); await T.taille(TEL);

  /* la sortie libre, en trois touchers */
  await T.onglet('libre');
  /* le départ : un doigt près d’un lieu de la carte le choisit, son nom s’écrit au-dessus ; les flèches vont d’ouest en est, et font le tour */
  const lieu = () => p.evaluate(() => { const V = GG.byId.quad._V, c = document.querySelector('.qd-ou .qd-carte').getBoundingClientRect(), b = document.querySelector('.qd-pas'); return { id: V.prog.libre.depart, nom: b.querySelector('b').textContent, ici: document.querySelectorAll('.qd-punaise.ici').length, dessus: b.getBoundingClientRect().bottom <= c.top + 1, y: scrollY }; });
  const faux = [], lieux = await p.evaluate(() => GG.byId.quad.DEPARTS);
  for (const k of Object.keys(lieux)) {
    await T.touche('[data-c="carte"][data-v="' + k + '"]'); const w = await p.evaluate(() => document.querySelector('.qd-ou .qd-carte').offsetWidth);
    for (const [i, d] of lieux[k].entries()) {
      await T.pose(); await p.click('.qd-ou .qd-carte', { position: { x: d[2] / 2560 * w + (i % 2 ? 9 : -9), y: d[3] / 2560 * w + 7 } }); x = await lieu();
      if (x.id !== d[0] || x.nom !== d[1] || x.ici !== 1 || !x.dessus) faux.push([k, d[0], x]);
    }
  }
  check('sortie libre : un doigt près de chacun des 24 lieux le choisit, et son nom s’écrit au-dessus', !faux.length, faux);
  await T.touche('[data-c="carte"][data-v="barnabe"]'); const premier = await lieu(), tour = []; await T.touche('[data-a="pas"][data-v="1"]'); const y4 = (await lieu()).y;
  for (let i = 0; i < 8; i++) { tour.push((await lieu()).id); await T.touche('[data-a="pas"][data-v="1"]'); }
  x = lieux.barnabe.map(d => d[0]); const rang = x.indexOf(premier.id); await T.touche('[data-a="pas"][data-v="-1"]');
  check('… un autre terrain part de son premier lieu ; les flèches font le tour des huit, d’ouest en est, sans bouger la page', premier.id === 'hameau' && tour.join() === x.slice(rang + 1).concat(x.slice(0, rang + 1)).join() && (await lieu()).id === 'hameau' && (await lieu()).y === y4 && await p.evaluate(() => document.activeElement.getAttribute('data-v')) === '-1', [premier, tour, await lieu(), y4]);
  for (const s of ['[data-c="vehicule"][data-v="tarasque"]', '[data-a="couleur"][data-v="#2f7f93"]', '[data-a="pas"][data-v="1"]', '[data-c="heure"][data-v="22"]', '[data-c="ciel"][data-v="pluie"]']) await T.touche(s);
  r = await T.roule('[data-a="balade"]', { quitte: true, temps: 300, distance: 5200 });
  check('sortie libre : terrain, machine, couleur, départ, heure et temps', r.mission === null && r.libre.carte === 'barnabe' && r.libre.vehicule === 'tarasque' && r.libre.couleur === '#2f7f93' && r.libre.depart === 'martine' && r.libre.heure === 22 && r.libre.meteo.pluie > 0 && r.libre.jeu === 'balade', r.libre);
  check('on revient sur la sortie libre, réglée comme avant', await p.locator('.qd-onglets .on').getAttribute('data-v') === 'libre' && await p.locator('[data-a="libre"][data-c="heure"][data-v="22"]').getAttribute('aria-pressed') === 'true');
  x = await p.evaluate(() => { const l = []; for (let i = 0; i < 16; i++) { document.querySelector('[data-a="hasard"]').click(); const q = GG.byId.quad._V.prog.libre; l.push(q.carte + q.vehicule); } return l; });
  check('« Au hasard » change à chaque toucher de terrain ou de machine', x.every((c, i) => !i || c !== x[i - 1]), x);

  /* les chronos et le fantôme */
  await T.onglet('chronos'); await T.touche('[data-a="qui"][data-v="seul"]');
  r = await T.roule('[data-a="chronometrer"]', { reussi: true, temps: 190.5, penalites: 5, distance: 2400, fantome: 'PREMIER' });
  check('un premier chrono : pas de fantôme encore, puis son temps', r.libre.jeu === 'chrono' && r.libre.parcours === 'speciale-barnabe' && r.fantome === '' && /3 min 10,50/.test(await T.texte('.qd-bilan')), [r.libre, await T.texte()]);
  r = await T.roule('.qd-go[data-a="rejouer"]', { reussi: true, temps: 181.2, penalites: 0, distance: 2400, fantome: 'SECOND' }); g = await T.lis();
  check('au second, le fantôme du meilleur roule devant ; battu, il change', r.fantome === 'PREMIER' && g.chronos['speciale-barnabe'].t === 181.2 && g.chronos['speciale-barnabe'].f === 'SECOND' && /Nouveau record/.test(await T.texte('.qd-bilan')), [r.fantome, g.chronos]);
  await T.retour();

  /* la musique : la coque et l’écran 3D remettent celle du jeu affiché ; l’interrupteur de Crampons a le dernier mot */
  await p.evaluate(() => { window.AIRS = []; const a = GG.musique.ambiance; GG.musique.ambiance = function (q) { window.AIRS.push(q); return a.apply(this, arguments); }; }); const air = () => p.evaluate(() => window.AIRS[window.AIRS.length - 1]);
  await T.onglet('reglages'); await T.touche('[data-a="bascule"][data-c="musique"]'); x = [await air()]; await T.onglet('missions'); await T.touche('.qd-pied [data-a="fiche"]'); await T.roule('.o-fiche .qd-go', { quitte: true }); x.push(await air());
  await T.retour(); await T.onglet('reglages'); await T.touche('[data-a="bascule"][data-c="musique"]'); x.push(await air());
  check('musique coupée : elle le reste au retour d’une partie, et se rallume quand on veut', x.join() === 'silence,silence,quad', x);

  /* au clavier, ou avec VoiceOver : la page redessinée garde la touche où l’on était */
  await T.onglet('missions'); const ou = () => p.evaluate(() => { const e = document.activeElement; return e && e.getAttribute('data-a') ? e.getAttribute('data-a') + ' ' + (e.getAttribute('data-v') || '') : (e && e.className) || ''; });
  await p.focus('.qd-chap [data-a="chapitre"][data-v="franchir"]'); await T.pose(); await p.keyboard.press('Enter'); x = [await ou(), await p.locator('.qd-chap [data-a="chapitre"][data-v="franchir"]').getAttribute('aria-expanded')];
  await T.onglet('libre'); await p.focus('[data-c="heure"][data-v="13"]'); await T.pose(); await p.keyboard.press('Enter'); x.push(await ou(), await p.evaluate(() => GG.byId.quad._V.prog.libre.heure));
  check('au clavier, on ne perd pas sa place quand la page se redessine', x.join() === 'chapitre franchir,true,libre 13,13', x);

  /* réglages, et rechargement */
  await T.onglet('reglages');
  for (const s of ['[data-c="aide"][data-v="realiste"]', '[data-c="boite"][data-v="manuelle"]', '[data-c="gaucher"][data-v="oui"]']) await T.touche('[data-a="regle"]' + s);
  await p.locator('input[type="range"][data-c="sensibilite"]').evaluate(e => { e.value = 1.35; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await T.ouvre(); g = (await T.lis()).reglages;
  check('les réglages sont gardés d’une ouverture à l’autre', g.aide === 'realiste' && g.boite === 'manuelle' && g.gaucher === true && g.sensibilite === 1.35 && g.commande === 'doigt' && g.son === 0.4, g);

  /* l’iPhone refuse son capteur, puis l’accorde */
  await p.evaluate(() => { window.REPONSE = 'denied'; window.DeviceOrientationEvent.requestPermission = () => Promise.resolve(window.REPONSE); }); await T.onglet('reglages');
  const incline = '[data-a="regle"][data-c="commande"][data-v="incliner"]'; await T.touche(incline); await p.waitForSelector('.qd-non');
  check('capteur refusé : c’est dit sous le réglage, et comment changer d’avis', /a refusé l’accès à ses capteurs\s?: pour l’instant, on dirige au doigt/.test(await T.texte()) && /fermez complètement/.test(await T.texte()));
  await T.partout('le réglage refusé');
  await p.evaluate(() => { window.REPONSE = 'granted'; }); await T.touche(incline); await p.waitForFunction(() => !document.querySelector('.qd-non'));
  check('… accordé : le téléphone redevient le guidon', /Le téléphone est votre guidon/.test(await T.texte()) && (await T.lis()).reglages.commande === 'incliner');

  /* le jeu 3D échoue au démarrage, avec une phrase du navigateur : elle va à la console, le joueur en reçoit une vraie */
  await T.touche('[data-a="regle"][data-c="commande"][data-v="doigt"]'); await T.onglet('missions'); await T.temoin(); T.bruit = false; await p.evaluate(() => { GG.sim.quadJeu.lancer = () => Promise.reject(new DOMException('The operation was aborted.', 'AbortError')); });
  await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('.qd-erreur');
  check('un échec du navigateur : une phrase utile, jamais d’anglais, et la touche reste prête', /Le jeu n’a pas pu démarrer sur ce téléphone/.test(await T.texte('.qd-erreur')) && !/abort|operation/i.test(await T.texte()) && await p.locator('.qd-affiche .qd-go').isEnabled(), await T.texte('.qd-erreur')); T.bruit = true;

  /* le téléphone n’enregistre plus */
  await p.evaluate(() => { Storage.prototype.setItem = function () { throw new DOMException('plein', 'QuotaExceededError'); }; });
  await T.onglet('libre'); await T.touche('[data-c="heure"][data-v="8.5"]'); await T.onglet('missions');
  check('un téléphone qui refuse d’enregistrer : le menu prévient, et la séance continue', /refuse d’enregistrer/.test(await T.texte()) && await p.evaluate(() => GG.byId.quad._V.prog.libre.heure) === 8.5);
  await T.partout('… et la phrase tient');

  /* une sauvegarde abîmée */
  await p.goto(SITE); await p.evaluate(() => localStorage.setItem('gg-quad', '{"m":{"gue":{"e":"oui"}},"chronos":[1],"tour":{"noms":"x","manche":{"ordre":[9]}},"reglages":7,"libre":{"carte":"lune"')); await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche .qd-go');
  check('une sauvegarde illisible n’empêche pas d’ouvrir le jeu', /Premiers tours/.test(await T.texte('.qd-affiche')));
  await T.ctx.close();

  /* un iPhone, la toute première fois : sa question (« Autoriser l’accès aux mouvements ? ») n’est acceptée que pendant un geste, et n’a de sens qu’au moment de rouler */
  const I = await telephone(browser), q = I.p;
  await q.addInitScript(() => { window.QUESTIONS = []; window.DeviceOrientationEvent.requestPermission = () => { window.QUESTIONS.push([!!document.querySelector('.o-prep [data-a="partir-pret"]'), !navigator.userActivation || navigator.userActivation.isActive]); return Promise.resolve('granted'); }; });
  await I.ouvre(null); await I.pese(); await I.temoin(); await q.waitForFunction(() => GG.sim.inclinaison);
  await I.touche('.qd-affiche [data-a="partir"]'); await q.waitForSelector('[data-a="partir-pret"]', { timeout: 60000 });
  check('iPhone : aucune question avant le téléchargement ; la page prévient qu’elle viendra au départ', (await q.evaluate(() => window.QUESTIONS.length)) === 0 && /Au départ, touchez « Autoriser »/.test(await I.texte('.qd-prep')), await I.texte('.qd-prep'));
  await I.partout('… et tient compte de cette ligne', ['[data-a="partir-pret"]', '.qd-prep-tx']);
  await I.touche('[data-a="partir-pret"]'); await q.waitForFunction(() => window.LANCES.length > 0);
  check('… elle part dans le geste, une seule fois, et le jeu reçoit la réponse', await q.evaluate(async () => { const a = window.LANCES[0].accord; return JSON.stringify(window.QUESTIONS) === '[[true,true]]' && !!a && typeof a.then === 'function' && window.LANCES[0].reglages.inclinaison === true; }), await q.evaluate(() => window.QUESTIONS));
  await I.finit(REUSSI); await I.touche('.qd-bas [data-a="fiche"]'); await I.roule('.o-fiche .qd-go', { quitte: true });
  check('… et les départs suivants sont directs', await q.evaluate(() => window.LANCES.length) === 2 && await q.locator('.o-prep').count() === 0);
  await I.ctx.close();
}

/* ================================================================ 3. « Chacun son tour » : le téléphone passe de main en main */
async function tour(browser) {
  console.log('--- Chacun son tour ---');
  const T = await telephone(browser), p = T.p; let r, g, x;
  const manche = () => T.lis().then(q => q.tour.manche), posee = quoi => p.locator('.qd-sur [data-a="' + quoi + '"]').count();
  await T.ouvre(DOIGT); await T.pese(); await T.temoin();
  await T.touche('[data-a="ensemble"]'); const cases = p.locator('.qd-noms input');
  await cases.nth(0).fill('Léa'); await T.touche('[data-a="manche"]');
  check('seul, on ne peut pas se passer le téléphone : c’est dit, et la case vide attend le doigt', /au moins deux prénoms/.test(await T.texte('.qd-erreur')) && await p.evaluate(() => document.activeElement.getAttribute('data-i')) === '1');
  await cases.nth(1).fill('Tom'); await T.touche('[data-a="ajouter"]'); await cases.nth(2).fill('Jo'); await p.keyboard.press('Enter');
  await T.touche('[data-a="tour"][data-c="parcours"][data-v="speciale-barnabe"]'); await T.touche('[data-a="tour"][data-c="vehicule"][data-v="grillon"]');
  check('les prénoms restent quand on change de machine', await cases.nth(2).inputValue() === 'Jo' && await cases.count() === 3);
  await T.touche('[data-a="manche"]'); await p.waitForSelector('.o-passe');
  check('la manche commence, en piste Léa : le parcours, la machine et l’ordre', /en piste Léa/.test(await T.texte()) && /Sauterelle|Grillon/.test(await T.texte('.qd-main')) && /Tom ensuite/.test(await T.texte('.qd-tableau')), await T.texte());
  await T.partout('« La manche commence »', ['.qd-bas .qd-go', '.qd-main-tx h2']);
  await T.touche('[data-a="arreter"]'); check('personne n’a roulé : on revient en arrière sans question', await p.locator('.o-passe').count() === 0 && !await manche() && await p.locator('[data-a="manche"]').count() === 1);
  await T.touche('[data-a="manche"]'); await p.waitForSelector('.o-passe');

  r = await T.roule('[data-a="rouler"]', { reussi: true, temps: 100.25, distance: 2000, fantome: 'LEA' });
  check('Léa part la première', r.tour.nom === 'Léa' && r.tour.rang === 1 && r.tour.sur === 3 && r.tour.meilleur === null && r.libre.vehicule === 'grillon', r.tour);
  check('puis le téléphone passe à Tom, le temps à battre sous la grande touche', /Passez le téléphone à Tom/.test(await T.texte()) && /Léa : 1 min 40,25, en tête/.test(await T.texte()) && /^À battre : 1 min 40,25, Léa$/.test(await T.texte('.qd-poids-go')) && await p.evaluate(() => scrollY) === 0, await T.texte());

  /* rien d’une famille ne s’efface sur un toucher de travers */
  await T.deux('[data-a="arreter"]'); await attends(120);
  check('« Arrêter la manche », même touché deux fois : une question, ce que l’on perdrait, et la grande touche s’efface devant elle', await posee('arreter-oui') === 1 && /Le temps déjà fait sera perdu/.test(await T.texte('.qd-sur')) && await p.locator('.qd-go').count() === 0 && (await manche()).res.length === 1, await T.texte());
  await T.retour(); check('… le retour du téléphone répond non', await posee('arreter-oui') === 0 && await p.locator('.o-passe .qd-go').count() === 1 && (await manche()).res.length === 1);
  await p.focus('[data-a="passer"]'); await T.pose(); await p.keyboard.press('Enter');
  check('« Passer son tour » aussi ; au clavier, la réponse prudente est sous la main', await posee('passer-oui') === 1 && await p.evaluate(() => document.activeElement.getAttribute('data-a')) === 'non'); await T.touche('[data-a="non"]');

  /* l’appli fermée au milieu */
  await T.ouvre(); await T.pese(); await T.temoin();
  check('l’appli rouverte : l’affiche dit qu’une manche attend, et à qui le tour', /Une manche vous attend/.test(await T.texte('.qd-manche')) && /au tour de Tom, 1 passage sur 3/.test(await T.texte('.qd-manche')), await T.texte('.qd-suite'));
  await T.onglet('chronos'); await T.touche('[data-a="chrono"][data-c="parcours"][data-v="trial-2"]'); await T.touche('[data-a="qui"][data-v="tour"]');
  check('« Chacun son tour » s’ouvre sur elle : la reprendre est la grande touche, une autre se confirme', /Reprendre la manche/.test(await T.texte('.qd-bas .qd-go')) && await p.locator('.qd-noms').count() === 0);
  await T.partout('la manche qui attend', ['.qd-bas .qd-go']);
  await T.deux('[data-a="neuve"]'); await attends(120); check('… même d’un doigt qui rebondit', await posee('neuve-oui') === 1 && !!await manche()); await T.touche('[data-a="non"]');
  await T.touche('[data-a="reprendre"]'); await p.waitForSelector('.o-passe');
  check('la manche reprend où elle en était', /Tom/.test(await T.texte('.qd-main')) && /1 min 40,25/.test(await T.texte()));
  r = await T.roule('[data-a="rouler"]', { quitte: true, temps: 5 });
  check('sortir avant l’arrivée ne coûte pas son tour ; le parcours et la machine sont ceux de la manche', r.libre.parcours === 'speciale-barnabe' && r.libre.vehicule === 'grillon' && r.tour.meilleur.nom === 'Léa' && r.fantome === 'LEA' && /à Tom/.test(await T.texte()), [r.libre, r.tour, await T.texte()]);
  await T.roule('[data-a="rouler"]', { reussi: true, temps: 95.5, distance: 2000, fantome: 'TOM' });
  await T.touche('[data-a="passer"]'); await T.touche('[data-a="passer-oui"]'); await p.waitForSelector('.o-podium');
  check('le podium : Tom, Léa, et Jo qui a passé son tour', /Tom gagne la manche/.test(await T.texte()) && /Jo pas au bout/.test(await T.texte()) && /Jo part en premier/.test(await T.texte('.qd-go')), await T.texte());
  await T.partout('le podium', ['.qd-bas .qd-go']);
  g = (await T.lis()).chronos['speciale-barnabe']; check('un record battu ce soir-là porte le prénom de Tom', g.t === 95.5 && g.q === 'Tom' && g.v === 'grillon' && g.f === 'TOM', g);
  await T.touche('[data-a="revanche"]'); await p.waitForSelector('.o-passe'); check('la revanche : le dernier part en premier', /en piste Jo/.test(await T.texte()), await T.texte());

  /* six joueurs, jusqu’au bout, puis « Terminer » */
  for (const [t, f] of [[120, 'A'], [0, ''], [118.5, 'C']]) await T.roule('[data-a="rouler"]', t ? { reussi: true, temps: t, distance: 2000, fantome: f } : { reussi: false, temps: 60, distance: 900 });
  await p.waitForSelector('.o-podium'); x = await manche(); check('la deuxième manche se finit seule sur son podium', x.n === 2 && x.res.length === 3 && await p.evaluate(() => scrollY) === 0, x);
  await T.touche('[data-a="terminer"]'); check('« Terminer » : la soirée est finie, les prénoms restent pour la prochaine', !await manche() && (await T.lis()).tour.noms.join() === 'Léa,Tom,Jo' && await cases.count() === 3);
  await T.onglet('missions'); check('… et l’affiche ne réclame plus rien', await p.locator('.qd-manche').count() === 0 && await p.locator('[data-a="ensemble"]').count() === 1);
  await T.ctx.close();
}

/* ================================================================ 4. le réseau */
async function reseau(browser) {
  console.log('--- Coupures, annulation, reprise ---');
  const T = await telephone(browser), p = T.p; let bloque = null, panne = null, r; // panne : ces fichiers tombent en route ; bloque : ceux-là restent en suspens tant qu’on ne les lâche pas
  const rangees = () => p.evaluate(async () => (await (await caches.open('gggames-quad-1')).keys()).map(k => k.url)).then(l => l.map(court)), poids = t => +(t.match(/(\d+(?:,\d)?) Mo/) || [0, 'NaN'])[1].replace(',', '.');
  await p.route(/\/data\/quad\//, async q => { const c = court(q.request().url()); if (panne && panne.test(c)) return q.abort('connectionreset').catch(() => 0); while (bloque && bloque.test(c)) await attends(30); return q.continue().catch(() => 0); });
  panne = /./;
  await T.ouvre(DOIGT); await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('.qd-erreur');
  const er = await p.locator('.qd-erreur').boundingBox(), eg = await p.locator('.qd-affiche .qd-go').boundingBox();
  check('sans réseau, la grande touche répond, tout près, et reste touchable', /Internet ne répond pas/.test(await T.texte('.qd-erreur')) && Math.abs(er.y - eg.y) < 220 && er.y + er.height < TEL[1] && await p.locator('.qd-affiche .qd-go').isEnabled(), [er, eg]);
  await T.onglet('reglages'); await p.waitForSelector('[data-a="peser"]');
  check('… et les réglages proposent de réessayer', await p.locator('.qd-stock [data-a="peser"]').count() === 1, await T.texte('.qd-stock'));
  panne = null; await T.touche('[data-a="peser"]'); await p.waitForSelector('.qd-stock [data-a="tout"]');
  check('réseau revenu : la place que prendrait tout le jeu', /\d+ Mo/.test(await T.texte('.qd-stock')), await T.texte('.qd-stock'));

  /* annuler, puis reprendre */
  await T.temoin(); await T.onglet('missions'); const avant = poids(await T.texte('.qd-affiche .qd-poids-go'));
  bloque = /barnabe-photo/; await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForFunction(() => +(document.querySelector('.qd-octets') || { getAttribute: () => 0 }).getAttribute('aria-valuenow') > 3);
  await T.partout('pendant le téléchargement, avec l’astuce la plus longue', ['[data-a="annuler"]', '.qd-prep-tx'], () => {
    const e = document.querySelector('.qd-astuce'), l = GG.byId.quad._ASTUCES, toutes = window.ASTUCES = window.ASTUCES || l.slice(); let h = 0, pire = '';
    toutes.forEach(t => { e.textContent = t; if (e.offsetHeight > h) { h = e.offsetHeight; pire = t; } }); l.splice(0, l.length, pire); e.textContent = pire;
  });
  await T.touche('[data-a="annuler"]'); await p.waitForSelector('[data-a="telecharger"]'); await p.waitForFunction(() => /On reprend/.test(document.querySelector('.qd-prep h2').textContent));
  const la1 = await rangees(), reste = poids(await T.texte('.qd-bas .qd-go'));
  check('annulé : l’écran le dit sans reproche, et ce qui est arrivé est gardé', la1.length > 1 && reste < avant && /Il reste/.test(await T.texte('.qd-bas .qd-go')) && await p.locator('.qd-non, .qd-erreur').count() === 0, [avant, reste, la1]);
  T.demandes.length = 0; await T.touche('[data-a="telecharger"]'); await p.waitForSelector('.qd-octets'); const o1 = await T.texte('.qd-octets'); bloque = null; await p.waitForSelector('[data-a="partir-pret"]', { timeout: 60000 });
  check('repris : seulement ce qui manquait, et la jauge repart d’où elle s’était arrêtée', !T.terrains().some(c => la1.indexOf(c) !== -1) && Math.abs(poids(o1.split('sur')[1]) - avant) < 0.2 && poids(o1.split('sur')[0]) >= avant - reste - 0.2, [T.demandes, la1, avant, reste, o1]);
  r = await T.roule('[data-a="partir-pret"]', REUSSI); check('… et l’on roule', r.mission === 'premiers-tours');

  /* le départ se prépare encore (réseau lent), et l’on touche autre chose, ou l’on s’en va : rien ne s’ouvre dans le dos */
  await T.retour(); await T.onglet('libre'); const ouvert = () => p.locator('#sim-plein, .o-prep').count(), n0 = await T.lances(), oublie = async () => { bloque = /quad\.json/; await p.evaluate(() => GG.sim.quadCharge.oublier()); };
  const apres = async () => { bloque = null; await p.evaluate(() => Promise.all([GG.sim.quadCharge.poids(), GG.sim.charge.poids('quad'), GG.sim.charge.pret('quad')])); await T.calme(); };
  await oublie(); await T.touche('[data-a="balade"]'); check('pendant que le départ se prépare, la touche attend', await p.locator('[data-a="balade"]').isDisabled());
  await T.onglet('garage'); await apres();
  check('… si l’on passe à autre chose, rien ne s’ouvre', await T.lances() === n0 && !(await ouvert()) && await p.locator('.qd-onglets .on').getAttribute('data-v') === 'garage');
  await T.onglet('libre'); await oublie(); await T.touche('[data-a="balade"]'); await T.touche('[data-a="libre"][data-c="vehicule"][data-v="grillon"]'); await apres();
  check('… si l’on change de machine non plus, et la touche est de nouveau prête', await T.lances() === n0 && !(await ouvert()) && await p.locator('[data-a="balade"]').isEnabled());
  await T.touche('[data-a="libre"][data-c="vehicule"][data-v="sanglier"]'); await T.onglet('missions'); await oublie(); await T.touche('.qd-affiche [data-a="partir"]'); await p.goBack(); await p.waitForSelector('#overlay-menu:not(.hidden)'); await apres();
  check('… si le menu de l’appli s’ouvre non plus', await T.lances() === n0 && !(await ouvert())); await p.click('#btn-menu-resume');
  check('… et l’on peut repartir', await p.locator('.qd-affiche [data-a="partir"]').isEnabled());
  await oublie(); await T.touche('.qd-affiche [data-a="partir"]'); await p.evaluate(() => { document.getElementById('btn-menu-quit').click(); document.getElementById('btn-confirm-yes').click(); }); await apres();
  const parti = await p.evaluate(() => [(document.querySelector('.screen.active') || {}).id, [].map.call(document.querySelectorAll('.overlay:not(.hidden)'), e => e.id)]);
  check('… si l’on quitte le jeu, encore moins', await T.lances() === n0 && !(await ouvert()) && parti[0] === 'screen-home', parti);
  await p.click('.game-tile[data-g="quad"]'); await p.waitForSelector('.qd-affiche .qd-go');
  check('deux pesées qui se chevauchent : la dernière demandée a raison', await p.evaluate(async () => {
    const Q = GG.sim.quadCharge, vrai = Q.poids, w = await vrai(), D = GG.byId.quad._D, va = v => document.querySelector('.qd-onglets [data-v="' + v + '"]').click(); let n = 0;
    Q.poids = () => { const moi = ++n; return new Promise(ok => setTimeout(() => ok(Object.assign({}, w, { manquants: 0, reste: moi })), moi === 1 ? 500 : 50)); };
    va('reglages'); va('garage'); va('reglages'); await new Promise(ok => setTimeout(ok, 900));
    Q.poids = vrai; const juste = n === 2 && D.w.reste === 2; va('missions'); D.w = null; va('reglages'); return juste;
  })); await T.pese();

  /* un terrain de plus : le poids sur la touche, et il vient pendant l’écran de chargement */
  await T.onglet('libre');
  const pese = await p.evaluate(async () => { const x = await GG.sim.quadCharge.poids('esterel', ['sanglier']); return { mo: GG.sim.quadCharge.mo(x.manquants), direct: x.manquants <= GG.byId.quad._PEU }; });
  await T.touche('[data-a="libre"][data-c="carte"][data-v="esterel"]'); await p.waitForFunction(() => /Mo/.test((document.querySelector('.qd-poids-go') || {}).textContent || ''));
  check('un nouveau terrain : son vrai poids, dit sur la touche, sans le décor déjà là', (await T.texte('.qd-poids-go')).indexOf(pese.mo.replace(/\s/, ' ')) === 0 && pese.direct, [pese, await T.texte('.qd-poids-go')]);
  T.demandes.length = 0; r = await T.roule('[data-a="balade"]', { quitte: true });
  check('… un toucher suffit : il arrive et la sortie part', r.libre.carte === 'esterel' && r.carte === 'esterel' && T.demandes.filter(x => /cartes/.test(x)).sort().join() === 'cartes/esterel-fin.bin,cartes/esterel-photo.webp,cartes/esterel-relief.bin,cartes/esterel-sol.bin', T.demandes);
  await p.waitForFunction(() => !(document.querySelector('.qd-poids-go') || {}).textContent); check('… la petite ligne s’en va', true);

  /* changer d’avis pendant l’écran de chargement */
  bloque = /esteron/; await T.touche('[data-a="libre"][data-c="carte"][data-v="esteron"]'); const n2 = await T.lances(); await T.touche('[data-a="balade"]');
  await p.waitForSelector('.sim-voile-annule', { state: 'visible' }); await p.click('.sim-voile-annule'); await p.waitForFunction(() => !document.getElementById('sim-plein')); bloque = null; await attends(400);
  check('annuler pendant le chargement ramène à la sortie libre, sans reproche, et rien ne part', await T.lances() === n2 && await p.locator('.qd-onglets .on').getAttribute('data-v') === 'libre' && await p.locator('.qd-erreur').count() === 0 && await p.locator('[data-a="balade"]').isEnabled() && /Mo à télécharger/.test(await T.texte('.qd-poids-go')), await T.texte());
  await T.touche('[data-a="libre"][data-c="carte"][data-v="esterel"]');

  /* hors ligne */
  await T.coupe(true);
  r = await T.roule('[data-a="balade"]', { quitte: true }); check('sans réseau, un terrain déjà là se joue', r.libre.carte === 'esterel');
  await T.touche('[data-a="libre"][data-c="carte"][data-v="esteron"]'); check('… celui qui n’y est pas annonce ce qui manque avant qu’on ne touche', /^Hors ligne : il manque \d(,\d)? Mo$/.test(await T.texte('.qd-poids-go')), await T.texte('.qd-poids-go'));
  await T.touche('[data-a="balade"]'); await p.waitForSelector('.qd-erreur');
  check('… puis dit pourquoi, et nomme les terrains qui sont prêts', /Vous êtes hors ligne, et ce terrain n’est pas encore sur ce téléphone\. En attendant, Saint-Barnabé et l’Estérel sont prêts/.test(await T.texte('.qd-erreur')), await T.texte('.qd-erreur'));
  await T.coupe(false);

  /* une coupure pendant l’écran de chargement */
  const n3 = await T.lances(); panne = /esteron-sol/; await T.touche('[data-a="balade"]'); await p.waitForFunction(() => document.getElementById('sim-plein')); await p.waitForFunction(() => !document.getElementById('sim-plein'), null, { timeout: 20000 }); await p.waitForSelector('.qd-erreur');
  check('coupé en route : retour au menu, avec la raison au-dessus de la touche', /interrompu/.test(await T.texte('.qd-erreur')) && !(await T.visible('.qd-bas .qd-go')) && await T.lances() === n3, [await T.texte('.qd-erreur'), await T.lances()]);
  panne = null; T.demandes.length = 0; let la = await rangees(); r = await T.roule('[data-a="balade"]', { quitte: true }).catch(e => e.message);
  check('… on retouche : il ne reprend que ce qui manquait', r.libre && r.libre.carte === 'esteron' && T.demandes.indexOf('cartes/esteron-sol.bin') !== -1 && !T.terrains().some(x => la.indexOf(x) !== -1), [r.libre || r, T.demandes, la]);

  /* tout est effacé : de nouveau la page de téléchargement. Le retour du téléphone, puis une coupure */
  await p.evaluate(async () => { await GG.sim.quadCharge.effacer(); await caches.delete(GG.sim.charge.CACHE); GG.sim.charge.oublier(); GG.byId.quad._D.w = null; });
  bloque = /esteron-sol/; await T.touche('[data-a="balade"]'); await p.waitForSelector('[data-a="telecharger"]'); T.demandes.length = 0; await T.touche('[data-a="telecharger"]'); await p.waitForFunction(() => +(document.querySelector('.qd-octets') || { getAttribute: () => 0 }).getAttribute('aria-valuenow') > 3); await T.retour(); bloque = null; await attends(500); const n1 = T.demandes.length; await attends(500);
  check('le bouton retour arrête le téléchargement et ramène à la sortie libre', await p.locator('.o-prep').count() === 0 && await p.locator('.qd-onglets .on').getAttribute('data-v') === 'libre' && T.demandes.length === n1 && !T.demandes.some(x => /vehicules/.test(x)), T.demandes);
  await p.evaluate(() => { GG.byId.quad._D.w = null; }); panne = /esteron-sol/; await T.touche('[data-a="balade"]'); await p.waitForSelector('[data-a="telecharger"]'); await T.touche('[data-a="telecharger"]'); await p.waitForSelector('.qd-prep .qd-non', { timeout: 20000 });
  check('coupé au milieu : dit simplement, et « Réessayer » sous le pouce', /arrêté Vérifiez votre connexion/.test(await T.texte('.qd-prep-tx')) && /^Réessayer Il reste/.test(await T.texte('[data-a="telecharger"]')), await T.texte());
  await T.partout('la page du téléchargement arrêté', ['[data-a="telecharger"]', '.qd-prep-tx']);
  panne = null; T.demandes.length = 0; la = await rangees(); await T.touche('[data-a="telecharger"]'); await p.waitForSelector('[data-a="partir-pret"]', { timeout: 60000 });
  check('… et ne reprend que ce qui manquait', la.length > 2 && T.demandes.indexOf('cartes/esteron-sol.bin') !== -1 && !T.terrains().some(x => la.indexOf(x) !== -1), [T.demandes, la]);

  /* tout garder, puis rendre la place */
  await T.retour(); await T.onglet('reglages'); await p.waitForSelector('.qd-stock [data-a="tout"]'); bloque = /barnabe-relief/; await T.deux('.qd-stock [data-a="tout"]'); await attends(120);
  check('« Tout garder » : un double toucher ne l’arrête pas', await p.locator('[data-a="tout-stop"]').count() === 1, await T.texte('.qd-stock')); bloque = null;
  await p.waitForFunction(() => /Tout le jeu est là/.test((document.querySelector('.qd-stock') || {}).textContent || ''), null, { timeout: 60000 }); check('… il va au bout', true);
  await T.deux('.qd-stock [data-a="effacer"]'); await attends(120);
  check('rendre la place demande confirmation, même à un doigt qui rebondit', await p.locator('[data-a="effacer-oui"]').count() === 1, await T.texte('.qd-stock'));
  await T.touche('[data-a="effacer-oui"]'); await p.waitForFunction(() => /Tout garder/.test((document.querySelector('.qd-stock') || {}).textContent || ''));
  check('… puis les terrains s’en vont, pas les étoiles', (await rangees()).length <= 1 && (await T.lis()).m['premiers-tours'].e[0] === 1);

  /* le jeu 3D n’est pas (encore) là : un message propre, et l’appli reste saine */
  console.log('--- Sans le jeu 3D ---');
  await p.route(/\/js\/sim\/quad-jeu\.js/, x => x.fulfill({ status: 404, body: '' }));
  await T.ouvre(); await T.pese(); T.bruit = false; await T.touche('.qd-affiche .qd-go');
  await p.waitForSelector('[data-a="partir-pret"], .qd-erreur', { timeout: 60000 }); if (await p.locator('[data-a="partir-pret"]').count()) await T.touche('[data-a="partir-pret"]');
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
    await E.ouvre(DOIGT); await E.pese(); await E.touche('.qd-affiche .qd-go'); await q.waitForSelector('[data-a="annuler"]');
    await va('avion', '#mini-area .azur');
    if (fin === 'fini') { await va('quad', '.qd-prep.roule'); check('parti voir un autre jeu, puis revenu : le téléchargement est toujours là', await q.locator('.qd-octets').count() === 1 && await q.locator('[data-a="annuler"]').count() === 1); await va('avion', '#mini-area .azur'); }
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
    await E.ouvre(DOIGT); await E.pese(); await E.touche('.qd-affiche .qd-go');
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
    const c = await browser.newContext({ viewport: { width: TEL[0], height: TEL[1] }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), q = await c.newPage(); let mal = 0; q.on('pageerror', () => { mal++; });
    await q.route('**/js/sim/' + f + '.js', x => x.fulfill({ status: 404, body: '' })); await q.goto(SITE); await q.waitForSelector('#btn-secours', { state: 'attached' });
    check('sans ' + f + '.js, l’appli tient et propose de se recharger', !mal && await q.locator('.game-tile[data-g="quad"]').count() === 0 && await q.locator('#catalog .game-tile').count() > 20); await c.close();
  }
}

/* ================================================================ 5. ce qui arrive n’est pas toujours ce que l’on attend, et rien ne vient par surprise */
async function versions(browser) {
  console.log('--- Un réseau d’hôtel, un fichier abîmé ---');
  const T = await telephone(browser), p = T.p; let faux = {}, version = 1, bloque = null, r, la;
  const rangees = () => p.evaluate(async () => (await (await caches.open('gggames-quad-1')).keys()).map(k => k.url.replace(/^.*\/data\/quad\//, ''))), pret = () => p.waitForSelector('[data-a="partir-pret"]', { timeout: 60000 }), manque = () => p.evaluate(() => GG.sim.quadCharge.poids().then(w => w.manquants));
  const presse = () => p.evaluate(() => { GG.sim.quadCharge._DELAIS.suite = 40; }); // ce qui viendrait « tout seul » vient tout de suite
  await p.route(/\/data\/quad\//, async q => {
    const c = court(q.request().url());
    while (bloque && bloque.test(c)) await attends(30);
    if (faux[c]) return q.fulfill({ status: 200, contentType: 'text/html', body: faux[c] }).catch(() => 0);
    if (c === 'quad.json' && version > 1) return q.fetch().then(x => x.json()).then(t => q.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Object.assign(t, { version })) })).catch(() => 0);
    return q.continue().catch(() => 0);
  });
  faux = { 'cartes/barnabe-sol.bin': '<html><body>Bienvenue. Acceptez les conditions pour naviguer.</body></html>' };
  await T.ouvre(DOIGT); await T.pese(); await T.temoin(); await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('.qd-prep .qd-non', { timeout: 60000 });
  check('la page d’un réseau d’hôtel à la place d’un terrain : ce n’est pas un terrain, on le dit sans mot savant, et l’on n’insiste pas', /n’est pas le terrain attendu.* ce réseau demande de s’identifier/.test(await T.texte('.qd-non')) && T.demandes.filter(x => x === 'cartes/barnabe-sol.bin').length === 1 && !(await rangees()).some(x => /barnabe-sol/.test(x)) && T.plaintes.some(x => /barnabe-sol\.bin pèse \d+ octets, la table en annonce/.test(x)), [await T.texte('.qd-prep'), T.plaintes]);
  await T.partout('la plus longue des phrases', ['[data-a="telecharger"]', '.qd-prep-tx']);
  faux = {}; la = (await rangees()).map(court); T.demandes.length = 0; await T.touche('[data-a="telecharger"]'); await pret();
  check('… une fois identifié, on finit, sans reprendre ce qui était venu', la.length > 2 && !T.terrains().some(x => la.indexOf(x) !== -1), [T.demandes, la]);
  const rate = (chemin, texte) => p.evaluate(([c, t]) => { const vrai = GG.sim.quadJeu.lancer; GG.sim.quadJeu.lancer = () => { GG.sim.quadJeu.lancer = vrai; const e = new Error(t); e.code = 'abime'; if (c) e.chemin = c; return Promise.reject(e); }; }, [chemin, texte]), rouge = t => p.waitForFunction(x => { const e = document.querySelector('.qd-affiche .qd-erreur'); return e && e.textContent.indexOf(x) !== -1; }, t);
  await presse(); await rate('', 'Un fichier du décor est abîmé.'); T.demandes.length = 0; await T.touche('[data-a="partir-pret"]'); await rouge('Un fichier du décor est abîmé'); await T.calme();
  await rate('matieres/matieres.json', 'illisible'); await T.touche('.qd-affiche .qd-go'); await rouge('Un fichier du terrain est abîmé');
  check('un fichier que le jeu ne sait pas lire : une phrase, et la grande touche prête ; si la faute est au décor commun, le terrain n’est pas repris pour rien', !T.terrains().length && await p.locator('.qd-affiche .qd-go').isEnabled(), [await T.texte('.qd-erreur'), T.demandes]);
  r = await T.roule('.qd-affiche .qd-go'); check('… il est repris au départ suivant, lui seul', r.mission === 'premiers-tours' && T.terrains().join() === 'matieres/matieres.json', T.demandes);

  console.log('--- Le reste du jeu, seulement sur un oui ---');
  await T.finit(REUSSI); await T.touche('.qd-bas [data-a="retour"]'); await attends(500);
  check('comme Safari, le téléphone ne dit pas sa connexion : la partie finie, rien d’autre n’est venu', T.terrains().join() === 'matieres/matieres.json', T.demandes);
  check('… l’affiche le propose, son poids dit', /Garder aussi l’Estérel et l’Estéron \? \d+(,\d)? Mo à télécharger, une seule fois, machines comprises/.test(await T.texte('.qd-garder')), await T.texte('.qd-suite'));
  await T.partout('l’affiche et sa proposition', ['.qd-affiche .qd-go']);
  await T.deux('[data-a="garder-non"]'); await T.calme(); check('« Non merci » : elle s’en va, et ne revient pas', !(await T.texte('.qd-garder')) && /Toujours possible dans Réglages/.test(await p.locator('#toast').innerText()));
  await T.ouvre(); await T.pese(); await T.temoin(); await presse(); check('… même à l’ouverture suivante ; les réglages, eux, le proposent toujours', !(await T.texte('.qd-garder')) && await T.onglet('reglages').then(() => p.locator('.qd-stock [data-a="tout"]').count()) === 1);
  await p.evaluate(() => { const V = GG.byId.quad._V; delete V.prog.vus['suite-non']; localStorage.setItem('gg-quad', JSON.stringify(V.prog)); }); await T.onglet('missions');
  bloque = /esterel-photo/; await T.deux('[data-a="garder"]'); await p.waitForSelector('.qd-garder .qd-tout'); await p.waitForFunction(() => parseFloat(document.querySelector('.qd-tout b').textContent) > 0.5);
  await T.partout('la jauge du reste', ['.qd-affiche .qd-go']);
  await T.touche('.qd-tout [data-a="tout-stop"]'); await p.waitForFunction(() => !document.querySelector('.qd-tout')); bloque = null; const encore = await manque();
  check('« Oui, garder », puis « Interrompre » : ce qui est venu reste, et la carte ne redemande pas', encore > 0 && !(await T.texte('.qd-garder')) && (await T.lis()).vus['suite-oui'] === 1, encore);
  await T.roule('.qd-affiche .qd-go', { quitte: true }); await p.waitForFunction(() => GG.sim.quadCharge.poids().then(w => w.manquants === 0), null, { timeout: 60000, polling: 300 });
  check('… l’accord donné, le reste finit de venir pendant que l’on roule', await manque() === 0);
  { const E = await telephone(browser), q = E.p; await q.addInitScript(() => { window.CONNEXION = { type: 'wifi', effectiveType: '4g', saveData: false, downlink: 40 }; }); await E.ouvre(Object.assign({ sorties: 3 }, DOIGT)); await E.pese(); await E.temoin(); await q.evaluate(() => { GG.sim.quadCharge._DELAIS.suite = 40; });
    const carte = await E.texte('.qd-garder'); await E.roule('.qd-affiche .qd-go', { quitte: true }); await q.waitForFunction(() => GG.sim.quadCharge.poids().then(w => w.manquants === 0), null, { timeout: 60000, polling: 300 });
    check('un téléphone qui se dit en Wi-Fi sans compteur n’a rien à demander : le reste vient seul', !carte && !(await E.texte('.qd-garder')), carte); await E.ctx.close(); }

  console.log('--- Une mise à jour ---');
  version = 2; await T.ouvre(); await T.pese(); await T.temoin();
  check('le terrain a été amélioré : la touche dit « Mise à jour » et son poids, la version d’avant est toujours là', /^Mise à jour : \d+(,\d)? Mo$/.test(await T.texte('.qd-affiche .qd-poids-go')) && /La version d’avant est toujours là/.test(await T.texte('.qd-poids')), await T.texte('.qd-affiche'));
  T.demandes.length = 0; await T.touche('.qd-affiche .qd-go'); await p.waitForSelector('[data-a="partir-avant"]');
  check('… c’est au joueur de choisir : la page propose les deux', /Le terrain a été amélioré/.test(await T.texte()) && await p.locator('[data-a="telecharger"]').count() === 1 && !T.terrains().length, await T.texte());
  await T.partout('la page de la mise à jour', ['[data-a="telecharger"]', '[data-a="partir-avant"]', '.qd-prep-tx']);
  r = await T.roule('[data-a="partir-avant"]'); const v1 = await p.evaluate(() => window.LANCES[window.LANCES.length - 1].paquets.table.version); await T.finit({ quitte: true });
  check('« Rouler avec la version d’avant » : on part aussitôt, sans rien prendre', r.mission === 'quatre-roues' && v1 === 1 && !T.terrains().length, [v1, T.demandes]);
  await T.roule('.qd-affiche .qd-go', { quitte: true }); check('… et la question ne revient pas à chaque départ', await T.lances() === 2 && !T.terrains().length, T.demandes);
  await T.coupe(true); await p.evaluate(() => { GG.byId.quad._D.avant = false; }); await T.onglet('reglages'); await T.onglet('missions'); await p.waitForFunction(() => /Tout est sur ce téléphone/.test(document.querySelector('.qd-poids').textContent));
  T.demandes.length = 0; await T.roule('.qd-affiche .qd-go', { quitte: true }); check('hors ligne, la version d’avant suffit : rien ne manque, et l’on part', !T.terrains().length && !(await T.texte('.qd-affiche .qd-poids-go')), T.demandes);
  await T.coupe(false); await T.ouvre(); await T.pese(); await T.temoin(); await T.touche('.qd-affiche .qd-go'); await p.waitForSelector('[data-a="partir-avant"]'); await T.touche('[data-a="telecharger"]'); await pret(); la = await rangees();
  check('la mise à jour prise : elle sert, et l’ancienne attend que tout soit venu pour s’en aller', la.some(x => /barnabe-relief\.bin\?v=\d+-2$/.test(x)) && la.some(x => /barnabe-relief\.bin\?v=\d+$/.test(x)), la);
  await T.roule('[data-a="partir-pret"]'); const v2 = await p.evaluate(() => window.LANCES[window.LANCES.length - 1].paquets.table.version); await T.finit({ quitte: true }); await T.onglet('reglages'); await p.waitForSelector('.qd-stock [data-a="tout"]'); await T.touche('.qd-stock [data-a="tout"]'); await p.waitForFunction(() => /Tout le jeu est là/.test(document.querySelector('.qd-stock').textContent), null, { timeout: 60000 }); la = await rangees();
  check('… c’est fait : il ne reste que la neuve, et la place de l’ancienne est rendue', v2 === 2 && la.length > 10 && la.every(x => x === 'quad.json' || /-2$/.test(x)), la);
  await T.ctx.close();

  /* l’appli se met à jour en arrière-plan : ses menus sont alors les anciens, et les scripts qui viendraient au départ, les nouveaux. On ne les marie pas (GG.recharger, js/app.js) */
  console.log('--- L’appli change de version, le menu ouvert ---');
  { const E = await telephone(browser), q = E.p; let retiens = true; await q.route(/cartes\/barnabe-sol/, async x => { while (retiens) await attends(40); return x.continue().catch(() => 0); });
    const neuve = () => q.evaluate(() => { window.ICI = 1; GG.versionNeuve = true; }), revenue = sel => q.waitForFunction(s => window.ICI === undefined && !!document.querySelector('#screen-mini.active ' + s), sel, { timeout: 60000 }).then(() => true, () => false);
    await E.ouvre(DOIGT); await E.pese(); await E.touche('.qd-chap [data-a="fiche"][data-v="premiers-tours"]'); await q.waitForSelector('.o-fiche'); await neuve(); await E.touche('.o-fiche .qd-go'); await q.waitForSelector('.qd-prep.roule');
    check('le terrain se télécharge : l’appli sait qu’il ne faut pas se recharger', await q.evaluate(() => GG.sim.charge.occupe())); retiens = false;
    check('… il est arrivé : elle se recharge avant de mêler deux versions, revient sur la même mission et le dit', await revenue('.o-fiche') && await q.evaluate(() => GG.byId.quad._V.mission.id === 'premiers-tours' && !sessionStorage.getItem('gg-reprise') && !sessionStorage.getItem('gg-quad-ou')) && /Nouvelle version/.test(await q.locator('#toast').innerText()), await E.texte());
    await E.pese(); check('… sans que le terrain soit à reprendre', await q.evaluate(() => GG.sim.quadCharge.poids('barnabe', ['grillon'])).then(w => w.manquants) === 0 && !(await q.evaluate(() => GG.sim.charge.occupe())));
    await E.ouvre(ATTEND); await E.onglet('chronos'); await q.evaluate(() => { const V = GG.byId.quad._V; V.qui = 'tour'; GG.versionNeuve = true; window.ICI = 1; GG.recharger('quad'); });
    check('au milieu de « Chacun son tour », on retrouve sa manche', await revenue('.qd') && await q.evaluate(() => { const V = GG.byId.quad._V; return V.onglet === 'chronos' && V.qui === 'tour' && V.prog.tour.manche.res.length === 3; }), await E.texte());
    await E.ctx.close(); }

  console.log('--- Un téléphone plein ---');
  const F = await telephone(browser), q = F.p; await q.addInitScript(() => { Cache.prototype.put = () => Promise.reject(new DOMException('plus de place', 'QuotaExceededError')); });
  await F.ouvre(DOIGT); await F.pese(); await F.temoin(); await F.touche('.qd-affiche [data-a="partir"]'); await q.waitForSelector('[data-a="partir-pret"]', { timeout: 60000 });
  check('plus de place : le terrain est venu, en mémoire, et la page dit pour combien de temps', /prêt pour aujourd’hui\. Ce téléphone ne peut pas le garder/.test(await F.texte('.qd-prep')), await F.texte('.qd-prep'));
  await F.partout('cette page', ['[data-a="partir-pret"]', '.qd-prep-tx']);
  const lourds = []; q.on('request', x => { if (/\/data\/(quad|cote-azur)\/.*\.(bin|webp)|three\.min/.test(x.url())) lourds.push(x.url()); });
  await F.roule('[data-a="partir-pret"]', REUSSI); await F.touche('.qd-bas [data-a="retour"]'); await F.texte('.qd-affiche');
  const bas = await F.texte('.qd-poids'), garde = await F.texte('.qd-garder'); await F.touche('.qd-chap [data-a="fiche"][data-v="premiers-tours"]'); await F.roule('.o-fiche .qd-go', { quitte: true }); await F.touche('.qd [data-a="retour"]');
  check('… on part, on revient, on repart : rien n’est retéléchargé, et le menu ne promet pas le mode avion', !lourds.length && /Ce téléphone ne peut pas garder les? terrains?/.test(bas) && !/sans Internet|une seule fois/.test(await F.texte('.qd-vue')) && !garde, [lourds, bas, garde]);
  await F.onglet('reglages'); check('… les réglages expliquent quoi faire, sans proposer de tout garder', /plus assez de place, ou navigation privée.* Libérez un peu de place/.test(await F.texte('.qd-stock')) && await q.locator('[data-a="tout"]').count() === 0, await F.texte('.qd-stock')); await F.partout('… et cette explication');
  await F.ctx.close();
  const N = await telephone(browser); await N.p.addInitScript(() => { CacheStorage.prototype.open = () => Promise.reject(new DOMException('The operation is insecure.', 'SecurityError')); }); await N.ouvre(DOIGT); await N.pese(); await N.temoin();
  check('un navigateur qui refuse son cache : la grande touche ne promet rien, dès l’ouverture', /^\d+(,\d)? Mo à télécharger$/.test(await N.texte('.qd-affiche .qd-poids-go')) && /ne peut pas garder les terrains/.test(await N.texte('.qd-affiche .qd-poids')), await N.texte('.qd-affiche'));
  await N.roule('.qd-affiche .qd-go', { quitte: true }); check('… et l’on roule quand même', await N.lances() === 1 && /Prêt pour aujourd’hui/.test(await N.texte('.qd-affiche .qd-poids')), await N.texte('.qd-affiche')); await N.ctx.close();
}

/* ================================================================ 6. le mode avion, pour de vrai : service worker et caches */
async function avion(browser) {
  console.log('--- Le téléphone en mode avion ---');
  const T = await telephone(browser, { serviceWorkers: 'allow' }), p = T.p;
  await T.ouvre(DOIGT);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true)); await p.waitForFunction(async () => !!(await caches.match('js/games/quad.js')) && !!(await caches.match('js/sim/ecran.js')) && !!(await caches.match('data/mots.txt')), null, { timeout: 60000 });
  await T.ouvre(); await T.pese(); await T.temoin(); await T.roule('.qd-affiche [data-a="partir"]', REUSSI);
  const boites = await p.evaluate(async () => { const o = {}; for (const n of await caches.keys()) o[n] = (await (await caches.open(n)).keys()).length; return o; });
  check('les terrains sont dans leur propre boîte, à côté du décor commun', boites['gggames-quad-1'] >= 5 && boites['gggames-3d-1'] > 5, boites);
  await T.coupe(true); await T.ouvre(); await T.pese();
  check('l’appli rouverte sans réseau retrouve ses étoiles, et dit ce qui manque à la mission suivante', /2 ★/.test(await T.texte('.qd-total')) && /^Hors ligne : il manque \d(,\d)? Mo$/.test(await T.texte('.qd-affiche .qd-poids-go')) && /avec Internet, une seule fois/.test(await T.texte('.qd-poids')), await T.texte('.qd-affiche'));
  await T.temoin(); await T.touche('.qd-chap [data-a="fiche"][data-v="premiers-tours"]'); await p.waitForSelector('.o-fiche'); const r = await T.roule('.o-fiche .qd-go', { quitte: true });
  check('… et roule : terrain, décor et scripts viennent du téléphone', r.mission === 'premiers-tours' && r.carte === 'barnabe' && r.donnees.length > 3, r);
  await T.retour(); await T.touche('.qd-affiche [data-a="partir"]'); await p.waitForSelector('.qd-erreur');
  check('la mission suivante demande une machine pas encore venue : dit, avec celles qui sont là', /cette machine n’est pas encore sur ce téléphone\. En attendant, .*le Grillon/.test(await T.texte('.qd-erreur')), await T.texte('.qd-erreur'));
  await T.onglet('libre'); await T.touche('[data-a="libre"][data-c="carte"][data-v="esteron"]'); await T.touche('[data-a="balade"]'); await p.waitForSelector('.qd-erreur');
  check('un terrain jamais venu le dit', /ce terrain n’est pas encore sur ce téléphone\. En attendant, Saint-Barnabé est prêt/.test(await T.texte('.qd-erreur')), await T.texte('.qd-erreur'));
  await T.ctx.close();
}

/* Le chargeur refuse un fichier qui n’a pas exactement la taille annoncée : si la table n’est plus à jour, aucun terrain ne se joue, ici comme chez les joueurs */
async function table() {
  const base = SITE.replace(/[^/]*$/, '') + 'data/quad/', t = await fetch(base + 'quad.json').then(r => r.json()).catch(() => ({ fichiers: {} })), mal = [];
  for (const c of Object.keys(t.fichiers)) { const r = await fetch(base + c), n = r.ok ? (await r.arrayBuffer()).byteLength : 0; if (n !== t.fichiers[c]) mal.push(c + ' ' + n + ' octets, ' + t.fichiers[c] + ' annoncés'); }
  ['cartes/barnabe-relief.bin', 'cartes/esterel-relief.bin', 'cartes/esteron-relief.bin'].concat(['sanglier', 'grillon', 'sauterelle', 'tarasque'].map(v => 'vehicules/' + v + '.bin')).forEach(c => { if (!t.fichiers[c]) mal.push(c + ' n’y est pas'); });
  return mal;
}
/* un petit site à soi : l’appli telle qu’elle est, une table juste, et de quoi remplacer les terrains et les machines qui ne sont pas encore là */
function doublure() {
  const fs = require('fs'), path = require('path'), racine = path.join(__dirname, '..', '..'), D = path.join(racine, 'data', 'quad'), la = {}, cartes = {}, fichiers = {};
  const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
  (function lis(d) { if (fs.existsSync(path.join(D, d))) fs.readdirSync(path.join(D, d), { withFileTypes: true }).forEach(e => { const c = d ? d + '/' + e.name : e.name; if (e.isDirectory()) lis(c); else if (/\.(bin|webp|json)$/.test(c) && !/-hd\.bin$|^quad\.json$/.test(c)) la[c] = fs.readFileSync(path.join(D, c)); }); })('');
  const faux = (c, ko) => { if (!la[c]) la[c] = /json$/.test(c) ? Buffer.from('{}') : Buffer.alloc(ko * 1000, c); };
  ['barnabe', 'esterel', 'esteron'].forEach(k => { cartes[k] = { nom: k, x0: 0, z0: 0, cote: 2560 }; faux('cartes/' + k + '-relief.bin', 900); faux('cartes/' + k + '-sol.bin', 200); faux('cartes/' + k + '-photo.webp', 300); });
  ['sanglier', 'grillon', 'sauterelle', 'tarasque'].forEach(v => { faux('vehicules/' + v + '.bin', 220); faux('vehicules/' + v + '-couleur.webp', 130); faux('vehicules/' + v + '-relief.webp', 260); });
  faux('vehicules/pilote.bin', 170); faux('matieres/couleur.webp', 600); faux('matieres/matieres.json'); faux('nature/plantes.bin', 300);
  Object.keys(la).forEach(c => { fichiers[c] = la[c].length; }); la['quad.json'] = Buffer.from(JSON.stringify({ version: 1, cartes, fichiers }));
  const site = require('http').createServer((q, r) => {
    let c = decodeURIComponent(q.url.replace(/[?#].*/, '')); if (c.slice(-1) === '/') c += 'index.html';
    const f = path.join(racine, path.normalize(c)), rend = b => { r.writeHead(b ? 200 : 404, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream', 'content-length': b ? b.length : 0, 'cache-control': 'no-store' }); r.end(b || undefined); };
    if (c.indexOf('/data/quad/') === 0) rend(la[c.slice(11)]); else if (f.indexOf(racine + path.sep) !== 0) rend(null); else fs.readFile(f, (e, b) => rend(e ? null : b));
  });
  return new Promise(ok => site.listen(0, '127.0.0.1', () => { site.unref(); ok('http://localhost:' + site.address().port + '/index.html'); }));
}

(async () => {
  const debut = Date.now(), choix = process.argv[2] || '', parts = { menu, partie, tour, reseau, versions, avion };
  if (!choix || parts[choix]) {
    const mal = await table(); if (mal.length) { console.log('  --  terrains ou machines pas encore à jour (python3 outils/quad/table.py une fois tout livré) ; doublures pour cet essai : ' + mal.slice(0, 4).join(' ; ') + (mal.length > 4 ? '… (' + mal.length + ')' : '')); SITE = await doublure(); }
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    for (const k of Object.keys(parts)) if (!choix || choix === k) await parts[k](browser);
    await browser.close();
  } else check('parties : ' + Object.keys(parts).join(', '), false, choix);
  console.log((failures ? '\n' + failures + ' ECHEC(S)' : '\nCRAMPONS, LE MENU EST BON') + ' (' + Math.round((Date.now() - debut) / 1000) + ' s)');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
