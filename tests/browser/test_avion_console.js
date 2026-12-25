/*
 * Ciel d'Azur : le tableau de commandes tactile (js/sim/avion-console.js), avec les vrais systèmes, le vrai pilote automatique et la vraie
 * météo, mais une image unie à la place de la 3D. On vérifie, avec de vrais appuis et de vrais glissements : les cibles assez grandes et
 * dans l'écran à toutes les tailles, chaque commande de chaque avion à portée de doigt, les manettes et leurs crans, la poignée coupe-feu
 * sous son cache, les alarmes qui ouvrent la bonne procédure, les refus expliqués, l'image tournée d'un quart de tour, le mode gaucher,
 * le temps pris par image, et le nettoyage. Et, tableau replié, tout ce qui borde l'image de l'avion de ligne aux tailles des iPhone dans Safari :
 * rien ne se touche, droitier ou gaucher, au doigt ou en inclinant, avec ou sans panne.        GG_SEUL=bords : seulement cela
 */
const path = require('path');
const { chromium } = require('playwright');
const URL_APP = (process.env.GG_URL || 'http://localhost:8642/index.html');
const PAGE = new URL('essai-console.html', URL_APP).href;
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}

/* la page d'essai : servie à la même adresse que l'appli, elle n'existe que pour ce test */
const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Essai</title>
<link rel="stylesheet" href="css/style.css"><link rel="stylesheet" href="css/games/avion.css"><link rel="stylesheet" href="css/games/avion-console.css"></head><body data-jeu="avion">
${['outils', 'inclinaison', 'commandes', 'avion-vol', 'avion-systemes', 'avion-meteo', 'avion-pilote', 'avion-console'].map(n => `<script src="js/sim/${n}.js"></script>`).join('')}</body></html>`;

/* dans la page : un vol en croisière (ou au sol), et le tableau par-dessus */
function monter(o) {
  const S = GG.sim, st = document.createElement('div'), cadre = document.createElement('div'), hud = document.createElement('div');
  const V = window.J;
  if (V) { V.k.detruire(); if (V.cmd) V.cmd.detruire(); V.st.remove(); }
  st.id = 'sim-plein'; cadre.className = 'sim-cadre'; hud.className = 'sim-hud'; st.appendChild(cadre); cadre.appendChild(hud); document.body.appendChild(st);
  const g = o.encoche || 0, W = innerWidth, H = innerHeight, tailles = [];
  if (g) st.style.cssText = `--sa-g:${g}px;--sa-d:${g}px;--sa-b:21px`;
  const e = { el: cadre, hud, l: Math.max(W, H), h: Math.min(W, H), tourne: H > W, marges: { h: 0, d: g, b: g ? 21 : 0, g }, pause() {},
    point(v, s) { s = s || {}; if (e.tourne) { s.x = v.clientY; s.y = W - v.clientX; } else { s.x = v.clientX; s.y = v.clientY; } return s; },
    surTaille(f) { tailles.push(f); f(e.l, e.h); return () => { tailles.splice(tailles.indexOf(f), 1); }; } };
  cadre.style.cssText = `width:${e.l}px;height:${e.h}px;background:#5b86ad;` + (e.tourne ? `transform:translate(${W}px,0) rotate(90deg)` : '');
  const fiche = S.vol.AVIONS[o.avion], vol = fiche ? o.avion : 'comete', F = S.vol.AVIONS[vol], v = vol === 'comete' ? 125 : vol === 'pelican' ? 80 : 52;
  const R = { assistance: o.realiste ? 'realiste' : 'assiste', realiste: !!o.realiste, unites: o.unites || 'metrique', gaucher: !!o.gaucher, inclinaison: !!o.penche };
  if (o.boutons) st.className = 'sim-plein' + (e.h < 380 ? ' petit' : '') + (e.h < 520 ? ' trapu' : '') + (e.l < 620 ? ' mince' : '');      /* comme js/sim/ecran.js */
  const sol = o.depart === 'sol', a = S.vol.creer(vol, { x: 6000, y: sol ? 3 : vol === 'comete' ? 3000 : 1200, z: 9000, cap: 90, vitesse: sol ? 0 : v, assistance: 'assiste', volets: 0, train: sol || !F.trainRentrant, gaz: sol ? 0 : 0.55 });
  const s = S.systemes.creer(o.avion, { depart: sol ? 'pret' : 'vol', graine: 5, demarrage: 3 }), p = S.pilote.creer(vol, {}), t = S.meteo.creer({ graine: 7, type: 'orage', options: { piste: { x: 0, z: 0, cap: 45 } } });
  const c = { tangage: 0, roulis: 0, lacet: 0, gaz: sol ? 0 : 0.55, freins: sol ? 1 : 0, volets: 0, train: sol || !F.trainRentrant, aerofreins: 0, inverseurs: false, ecope: null, largage: false, figure: null, figures: false };
  const mi = { vent(x, y, z, tt, so) { so.x = so.y = so.z = 0; return so; } }, sons = [];
  let cmd = null;
  if (o.boutons) cmd = S.commandes.creer({ ecran: e, type: 'avion', reglages: R, boutons: o.boutons, crans: { haut: 'Plein gaz', bas: 'Ralenti' } });
  const N = window.J = { st, a, s, p, t, c, e, cmd, sons, recus: [] };
  N.k = S.console.creer({ ecran: e, avion: o.avion, systemes: s, pilote: p, meteo: t, unites: R.unites, reglages: R, nuit: o.nuit || 0, consignes: c, sons: { jouer(n) { sons.push(n); } },
    surCommande(q, x, ok) { N.recus.push([q, x, ok]); if (['gaz', 'volets', 'aerofreins', 'inverseurs'].includes(q)) c[q] = x; } });
  if (!sol) { p.joueur(0, 0, 0, c.gaz, 1 / 60); p.engager(true, a); }
  /* la manette comme dans le jeu (B.avant et B.apres) : ce que l’automanette y écrit n’est pas un geste du joueur ; un geste garde la main 0,6 s */
  let fin = null, main = 0, tenu = 0;
  N.pas = dt => { s.pas(a, { exterieur: 5, givrage: 0, pluie: 0 }, dt); if (!sol) { const auto = p.etat.engage && !p.modes.gazManuel; if (auto && fin !== null && Math.abs(c.gaz - fin) > 0.005) { tenu = 0.6; main = c.gaz; } if (tenu > 0) { tenu -= dt; c.gaz = main; } p.joueur(0, 0, 0, !auto || tenu > 0 ? c.gaz : null, dt); p.pas(a, mi, dt, c); if (tenu > 0 && p.modes.gazManuel) c.gaz = main; fin = c.gaz; } S.vol.pas(a, c, mi, dt); t.maj(dt, a); s.evenements.length = 0; if (p.evenements) p.evenements.length = 0; };
  N.voir = d => { for (let i = 0; i < d * 60; i++) { N.pas(1 / 60); N.k.maj(a, 1 / 60); } };
  N.fige = d => { for (let i = 0; i < d * 60; i++) N.k.maj(a, 1 / 60); };
  N.voir(1);
  /* attendre que le tableau soit vraiment là, et immobile */
  N.pret = async () => { const pan = cadre.querySelector('.sk-panneau'); for (let i = 0; i < 40; i++) { const v = getComputedStyle(pan).visibility === (N.k.ouvert ? 'visible' : 'hidden'), l = pan.getAnimations().filter(x => x.playState !== 'finished'); if (v && !l.length && i > 1) return; await new Promise(f => setTimeout(f, 30)); } };
}
/* dans la page : les cibles du doigt actuellement visibles, avec leurs défauts */
function cibles() {
  const l = [...document.querySelectorAll('.sk button, .sk [role=slider]')].filter(b => b.offsetWidth && getComputedStyle(b).visibility !== 'hidden' && !b.closest('[aria-hidden=true]')), pb = [];
  for (const b of l) {
    const r = b.getBoundingClientRect(), n = b.getAttribute('aria-label') || b.textContent, w = b.offsetWidth, h = b.offsetHeight;
    if (Math.min(w, h) < 43.99) pb.push(n + ' : ' + w + ' × ' + h);
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) pb.push(n + ' : hors de l’écran');
    if (!n.trim()) pb.push('sans étiquette');
    if (/'/.test(n)) pb.push(n + ' : apostrophe droite');
  }
  return { n: l.length, pb };
}

/* les boutons de l’avion de ligne en vol libre, ceux de boutonsDe (js/sim/avion-jeu.js) */
const LIGNE = [['freins', 'Freins'], ['train', 'Train'], ['volets+', 'Volets'], ['volets-', 'Volets'], ['aerofreins', 'Aérof.'], ['inverseurs', 'Inv.', [88, 168, 56]], ['camera', 'Vue'], ['pause', ''], ['carte', 'Carte', 'haut', true], ['allure', '×4', 'sous', true]].map(b => ({ id: b[0], icone: b[0], texte: b[1], place: b[2], fixe: b[3] }));
/* dans la page, tableau replié, vu de dehors : ce qui borde l’image, au sol et en vol, puis avec un mot court et le plus long des bandeaux de panne ; rend ce qui se touche ou déborde */
function bords() {
  if (!document.getElementById('fige')) document.head.appendChild(Object.assign(document.createElement('style'), { id: 'fige', textContent: '* { transition: none !important; animation: none !important; }' }));
  const st = document.getElementById('sim-plein'), c = st.getBoundingClientRect(), M = J.e.marges, mal = {}, u = parseFloat(getComputedStyle(J.cmd.el).getPropertyValue('--u')); let n = 0;
  const voit = e => { let o = 1; for (let q = e; q && q !== document.body; q = q.parentElement) { const s = getComputedStyle(q); if (s.display === 'none' || s.visibility === 'hidden') return false; o *= +s.opacity; } return o > 0.3; };
  const dis = q => { const e = q && { txt: q[1], cle: 'batterie', valeur: true, faite: false, prete: true }; J.s.alertes.length = 0; if (q) J.s.alertes.push({ id: 'essai1', niveau: 'alarme', texte: q[0], vu: false }, { id: 'essai2', niveau: 'alerte', texte: 'Alternateur 1 en panne', vu: false }); J.s.suivante = () => e || null; J.fige(0.2); return !q || document.querySelector('.sk-mot b').textContent === q[0]; };
  for (const mots of [null, ['Feu moteur 1', 'Ramenez la manette du moteur 1'], ['Le niveau d’huile du moteur 2 baisse', 'Fermez le robinet de carburant du moteur 2']]) for (const sol of [false, true]) {
    J.cmd.montrer('freins', sol); J.cmd.montrer('inverseurs', sol); J.cmd.montrer('aerofreins', !sol); J.cmd.montrer('allure', !mots);      /* une alerte rend au temps son allure */
    if (!dis(mots)) mal['le bandeau dit autre chose'] = 1; document.querySelector('.sim-gaz-dit').textContent = 'Plein gaz'; n++;
    const l = [...st.querySelectorAll('.sim-rond, .sim-gaz-rail, .sim-gaz-dit, .sim-palonnier, .sim-manche, .sk-tirette, .sk-voyant, .sk-mot')].filter(voit).map(e => {
      let r = e.getBoundingClientRect(); if (e.classList.contains('sim-gaz-dit')) { const o = document.createRange(); o.selectNodeContents(e); r = o.getBoundingClientRect(); }
      const m = e.classList.contains('sim-manche') ? 62 * u : 0;                          /* le manche au repos : un point, et son rond autour */
      return { e, nom: e.dataset.id || e.className.replace(/ (on|neuf|long|grave)/g, ''), x: r.left - m, y: r.top - m, X: r.right + m, Y: r.bottom + m, rond: m || e.classList.contains('sim-rond') };
    }).filter(a => a.X - a.x > 3);
    const dit = (k, w, h) => { const t = k + ' ' + Math.round(w) + ' × ' + Math.round(h); mal[t] = (mal[t] || '') + (mal[t] ? '' : (sol ? 'au sol' : 'en vol') + (mots ? ', ' + mots[0] : '')); };
    l.forEach((a, i) => {
      if (a.x < c.left + M.g - 1 || a.X > c.right - M.d + 1 || a.y < c.top - 1 || a.Y > c.bottom + 1) dit(a.nom + ' sous l’encoche ou hors de l’écran', a.x, a.y);
      l.slice(i + 1).forEach(b => {
        const w = Math.min(a.X, b.X) - Math.max(a.x, b.x), h = Math.min(a.Y, b.Y) - Math.max(a.y, b.y); if (w <= 1 || h <= 1 || a.e.contains(b.e) || /^sim-gaz/.test(a.nom) && /^sim-gaz/.test(b.nom)) return;
        const o = a.rond ? a : b, r = a.rond ? b : a, x = (o.x + o.X) / 2, y = (o.y + o.Y) / 2, R1 = (o.X - o.x) / 2;      /* un rond n’a pas de coins */
        if (a.rond && b.rond ? Math.hypot(x - (r.x + r.X) / 2, y - (r.y + r.Y) / 2) >= R1 + (r.X - r.x) / 2 - 1 : o.rond && Math.hypot(Math.max(r.x - x, 0, x - r.X), Math.max(r.y - y, 0, y - r.Y)) >= R1 - 1) return;
        dit([a.nom, b.nom].sort().join(' et '), w, h);
      });
    });
  }
  return { n, mal: Object.keys(mal).map(k => k + ' (' + mal[k] + ')') };
}

(async () => {
  console.log('--- Dans Node : se charge sans navigateur ---');
  {
    let m = null, err = '';
    try { m = require(path.join(__dirname, '../../js/sim/avion-console.js')); } catch (e) { err = String(e); }
    check('avion-console.js se charge sans DOM et expose creer et PANNEAUX', !!m && typeof m.creer === 'function' && m.PANNEAUX.length === 7, err);
  }

  const nav = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const erreurs = [];
  async function page(l, h, calme) {
    const cx = await nav.newContext({ viewport: { width: l, height: h }, hasTouch: true, reducedMotion: calme ? 'reduce' : 'no-preference' }), p = await cx.newPage();
    p.on('pageerror', e => erreurs.push(String(e.stack || e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) erreurs.push(m.text().slice(0, 300)); });
    await p.route('**/essai-console.html', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML }));
    await p.goto(PAGE); await p.waitForFunction(() => !!(window.GG && GG.sim && GG.sim.console)); await p.evaluate(() => document.fonts.ready);
    return p;
  }
  /* le centre d’une commande, une fois le tableau immobile */
  const milieu = (p, sel) => p.evaluate(async q => { await J.pret(); const b = document.querySelector(q); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.width, h: r.height }; }, sel);
  const parNom = (p, nom) => p.evaluate(async n => { await J.pret(); const b = [...document.querySelectorAll('.sk-corps button, .sk-corps [role=slider], .sk-onglets button')].find(x => (x.getAttribute('aria-label') || x.textContent).replace(/\u00a0/g, ' ').toLowerCase().startsWith(n.toLowerCase())); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.width, h: r.height }; }, nom);
  async function glisse(p, de, dx, dy, pas) { await p.mouse.move(de.x, de.y); await p.mouse.down(); for (let i = 1; i <= (pas || 10); i++) await p.mouse.move(de.x + dx * i / (pas || 10), de.y + dy * i / (pas || 10)); await p.evaluate(() => J.voir(0.1)); await p.mouse.up(); await p.evaluate(() => J.voir(0.5)); }
  const touche = async (p, m) => { await p.touchscreen.tap(m.x, m.y); await p.evaluate(() => J.voir(0.4)); };

  console.log('--- Tableau replié : rien ne se touche, aux tailles des iPhone dans Safari ---');
  for (const [l, h, encoche] of [[812, 327, 44], [812, 327, 50], [844, 342, 47], [852, 345, 59], [844, 390, 47], [956, 392, 62], [956, 440, 62]]) {
    const p = await page(l, h, true), mal = []; let n = 0;
    for (const realiste of [false, true]) for (const penche of [false, true]) for (const gaucher of [false, true]) {
      await p.evaluate(monter, { avion: 'comete', encoche, realiste, penche, gaucher, boutons: LIGNE }); const r = await p.evaluate(bords); n += r.n;
      r.mal.forEach(x => mal.push((realiste ? 'réaliste' : 'assisté') + (penche ? ', en inclinant' : ', au doigt') + (gaucher ? ', gaucher : ' : ' : ') + x));
    }
    check(l + '×' + h + ' (encoche de ' + encoche + ' px) : boutons, gaz, manche, tirette, voyants et bandeau de panne, ' + n + ' cas, rien ne se touche', n === 48 && !mal.length, mal.slice(0, 12));
    await p.context().close();
  }
  if (process.env.GG_SEUL === 'bords') { await nav.close(); check('aucune erreur dans la page', !erreurs.length, erreurs.slice(0, 5)); process.exit(failures ? 1 : 0); }

  console.log('--- Toutes les tailles, tous les avions, tous les panneaux ---');
  for (const [l, h, encoche] of [[667, 375, 0], [844, 390, 47], [932, 430, 59], [1024, 768, 0]]) {
    const p = await page(l, h, true);
    for (const avion of ['cigale', 'mistral', 'pelican', 'comete', 'zenith']) {
      const r = await p.evaluate(async ([src, src2, o]) => {
        (0, eval)('(' + src + ')')(o); const cib = (0, eval)('(' + src2 + ')'), res = { pb: [], n: 0, mini: 99, haut: 0, panneaux: 0, ferme: 0 };
        const f = cib(); res.pb.push(...f.pb.map(x => 'replié, ' + x)); res.ferme = J.k.hauteur;
        for (const q of GG.sim.console.PANNEAUX) { J.k.ouvrir(q); if (J.k.ouvert !== q) continue; J.voir(0.4); await J.pret(); res.panneaux++; res.haut = Math.max(res.haut, J.k.hauteur / J.e.h); const c = cib(); res.n += c.n; res.mini = Math.min(res.mini, c.n); res.pb.push(...c.pb.map(x => q + ', ' + x)); }
        return res;
      }, [monter.toString(), cibles.toString(), { avion, encoche }]);
      check(`${l}×${h} ${avion} : ${r.panneaux} panneaux, ${r.n} cibles d’au moins 44 px, nommées et dans l’écran ; ${Math.round(r.haut * 1000) / 10} % de la hauteur`,
        !r.pb.length && r.mini >= 9 && r.haut <= 0.4505 && r.haut > 0.25 && r.ferme === 0 && r.panneaux === (avion === 'cigale' || avion === 'mistral' ? 6 : 7), r);
    }
    await p.context().close();
  }

  console.log('--- Chaque commande de chaque avion est à portée de doigt ---');
  let p = await page(667, 375, true);
  for (const avion of ['cigale', 'mistral', 'pelican', 'comete', 'zenith']) {
    const r = await p.evaluate(async ([src, o]) => {
      (0, eval)('(' + src + ')')(o); const perdues = [], cles = J.s.cles().map(x => x.cle || x);
      for (const c of cles) {
        J.k.montrer(c); J.voir(0.1); await J.pret(); J.voir(0.1); const h = document.querySelector('.sk-halo'), b = h.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        if (!h.classList.contains('on') || !e || !e.closest('.sk-corps, .sk-pg, .sk-onglets') || !/BUTTON|slider/i.test(e.tagName + e.getAttribute('role'))) perdues.push(c + ' (' + J.k.ouvert + ', ' + h.className + ', ' + (e && (e.className || e.tagName)) + ', ' + Math.round(b.left) + ';' + Math.round(b.top) + ')');
      }
      return { n: cles.length, perdues };
    }, [monter.toString(), { avion }]);
    check(`${avion} : les ${r.n} commandes se trouvent et s’éclairent`, !r.perdues.length, r.perdues);
  }
  await p.context().close();

  console.log('--- Au doigt : onglets, manettes, crans ---');
  p = await page(844, 390); await p.evaluate(monter, { avion: 'comete' });
  await touche(p, await milieu(p, '.sk-tirette'));
  check('le bouton du bord ouvre le tableau', await p.evaluate(() => J.k.ouvert === 'moteurs' && J.e.el.classList.contains('console-ouverte') && parseFloat(J.e.el.style.getPropertyValue('--sk-h')) === J.k.hauteur));
  const lit = q => p.evaluate(q);
  let m = await parNom(p, 'Manette du moteur 1'), av = await lit(() => [J.k.manettes[0], J.k.manettes[1], J.a.gaz]);
  await glisse(p, m, 0, -200); let ap = await lit(() => ({ man: [J.k.manettes[0], J.k.manettes[1]], gaz: J.c.gaz, l1: J.s.lire('moteur1.gaz'), l2: J.s.lire('moteur2.gaz'), recu: J.recus.some(r => r[0] === 'gaz') }));
  check('la manette 1 monte seule : plein gaz à gauche, le moteur 2 garde son régime', ap.man[0] > 0.97 && Math.abs(ap.man[1] - av[1]) < 0.02 && ap.recu && ap.gaz > 0.97 && ap.l2 < 0.7, { av, ap });
  m = await parNom(p, 'Toutes les manettes'); await lit(() => { J.sons.length = 0; J.recus.length = 0; });
  await glisse(p, m, 0, 300, 30); ap = await lit(() => ({ man: J.k.manettes.slice(0, 2), gaz: J.c.gaz, inv: J.c.inverseurs, sons: J.sons.slice(), bulle: document.querySelector('.sk-bulle').textContent }));
  check('toutes ensemble : ramenées au ralenti, crans sentis au passage', ap.man.every(v => Math.abs(v) < 0.02) && ap.gaz < 0.02 && ap.sons.filter(x => x === 'cran').length >= 1, ap);
  check('en vol, les inverseurs restent verrouillés', ap.inv === false && ap.man.every(v => v > -0.02), ap);
  m = await parNom(p, 'VOLETS'); await lit(() => { J.recus.length = 0; }); if (m) await glisse(p, m, 0, 40);
  check('le levier des volets se cale sur un cran', !!m && await lit(() => { const l = J.recus.filter(r => r[0] === 'volets'); return l.length > 0 && l[l.length - 1][1] > 0; }), await lit(() => J.recus.slice(-3)));
  m = await parNom(p, 'Robinet de carburant du moteur 2'); await touche(p, m);
  check('le robinet se ferme d’un appui', await lit(() => J.recus.some(r => r[0] === 'moteur2.robinet' && r[1] === false && r[2] === true)), await lit(() => J.recus.slice(-3)));

  console.log('--- La poignée coupe-feu, sous son cache ---');
  await p.evaluate(monter, { avion: 'comete' }); await lit(() => { J.k.ouvrir('feu'); J.voir(0.3); return J.pret(); });
  m = await parNom(p, 'Poignée coupe-feu du moteur 1'); await touche(p, m);
  check('un premier appui lève le cache, sans rien couper', await lit(() => !J.recus.length && [...document.querySelectorAll('.sk-corps button')].some(b => /moteur.1, cache levé/.test(b.getAttribute('aria-label')))), await lit(() => J.recus));
  m = await parNom(p, 'Poignée coupe-feu du moteur 1'); await glisse(p, m, 0, 60);
  check('la tirer isole le moteur 1', await lit(() => J.recus.some(r => r[0] === 'moteur1.feu' && r[1] === true && r[2] === true)), await lit(() => J.recus));
  await lit(() => { J.recus.length = 0; }); m = await parNom(p, 'Essai'); if (m) await touche(p, m);
  check('l’essai feu fait sonner', !!m && await lit(() => J.recus.some(r => r[0] === 'sonnerie')), await lit(() => J.recus));

  const guide = await lit(async () => { const ou = () => { const h = document.querySelector('.sk-halo'), r = h.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return h.classList.contains('on') && e ? e.getAttribute('aria-label') : null; }, l = [];
    J.k.montrer('degivrage.ailes'); J.voir(0.1); await J.pret(); l.push(ou()); [...document.querySelectorAll('.sk-corps button')].find(b => /^Électricité/.test(b.getAttribute('aria-label'))).click(); J.voir(0.2); l.push(ou()); J.k.ouvrir('meteo'); J.voir(0.2); l.push(ou()); return l; });
  check('la commande à faire s’éclaire, sinon sa page, sinon son onglet', /ailes/i.test(guide[0]) && /^Air/.test(guide[1]) && /Systèmes/.test(guide[2]), guide);
  console.log('--- Sans le doigt, et le geste pour replier ---');
  const cl = await lit(() => { J.recus.length = 0; J.k.ouvrir('systemes'); J.voir(0.3); const b = [...document.querySelectorAll('.sk-corps button')].find(x => /^Alternateur|^Générat|^Batterie/.test(x.getAttribute('aria-label'))); b.focus(); b.click(); J.voir(0.3); return { n: b.getAttribute('aria-label'), r: J.recus.slice() }; });
  check('un clic seul (clavier, lecteur d’écran) actionne la commande et change son étiquette', cl.r.length === 1 && cl.r[0][2] === true, cl);
  m = await parNom(p, 'Systèmes'); await glisse(p, m, 0, 70); check('glisser les onglets vers le bas replie le tableau', await lit(() => J.k.ouvert === null));
  await lit(() => { J.k.ouvrir('systemes'); J.voir(0.3); return J.pret(); }); m = await parNom(p, 'Systèmes'); await p.mouse.move(m.x, m.y); await p.mouse.down(); for (let i = 1; i < 11; i++) await p.mouse.move(m.x, m.y + 7 * i);
  await new Promise(f => setTimeout(f, 850)); await p.mouse.up(); await lit(() => J.voir(0.5)); check('… même si l’on relâche la souris bien après', await lit(() => J.k.ouvert === null));
  await lit(() => J.pret()); m = await milieu(p, '.sk-tirette'); await glisse(p, m, 0, -60); check('glisser le bouton du bord vers le haut le rouvre', await lit(() => J.k.ouvert !== null));

  console.log('--- Pilote automatique ---');
  await p.evaluate(monter, { avion: 'comete' }); await lit(() => { J.k.ouvrir('pilote'); J.voir(0.3); return J.pret(); });
  const cap0 = await lit(() => J.p.modes.cap); m = await milieu(p, '.sk-corps [role=slider][aria-label^="Cap"]'); await glisse(p, m, 60, 0); await lit(() => J.voir(1));
  const cap1 = await lit(() => J.p.modes.cap); check('tourner la molette de cap change le cap tenu', typeof cap1 === 'number' && Math.abs(cap1 - cap0) > 1, { cap0, cap1 });
  /*
   * Le taux de montée. Tourner MONTÉE suffit à l’engager ; une altitude choisie plus haut l’arrête, puis la fenêtre MONTÉE revient à zéro ;
   * une pression sur MONTÉE engagée mène tout droit à l’altitude ; la vitesse ne se règle pas au-delà de ce que l’avion supporte.
   */
  await p.evaluate(monter, { avion: 'comete', unites: 'aviation' }); await lit(() => { J.k.ouvrir('pilote'); J.voir(0.3); return J.pret(); });
  const FM = 196.85, fen = n => p.evaluate(q => { const b = [...document.querySelectorAll('.sk-corps button')].find(x => x.getAttribute('aria-label').startsWith(q)); return b ? b.getAttribute('aria-label').replace(/\u00a0/g, ' ') : ''; }, n), vol = d => p.evaluate(q => { J.voir(q); return { y: J.a.y, vz: J.a.vz * 196.85, kt: J.a.vi / 0.514444, m: Object.assign({}, J.p.modes), v: J.p.etat.vertical, arme: J.p.etat.arme.join(' ') }; }, d);
  const y0 = (await vol(0.1)).y; m = await milieu(p, '.sk-corps [role=slider][aria-label^="Vitesse verticale"]'); await glisse(p, m, 75, 0, 15); let q = await vol(1), ce = await lit(() => J.p.modes.vz * 196.85);
  check('tourner MONTÉE engage le taux, sans autre appui', q.m.vz > 0 && q.v === 'VZ' && ce >= 1000 && ce % 100 < 1 || ce % 100 > 99, { q, ce });
  check('l’altitude d’où l’on part n’arrête pas la montée, et c’est dit', !/ALT/.test(q.arme) && /sans arrêt/.test(await lit(() => document.querySelector('.sk-bulle').textContent)) && /non tenue/.test(await fen('Altitude')), { q, a: await fen('Altitude') });
  q = await vol(25); check('la Comète tient le taux choisi', Math.abs(q.vz - ce) < 120 && q.y > y0 + 60 && /, tenue/.test(await fen('Vitesse verticale')), { q, ce });
  m = await milieu(p, '.sk-corps [role=slider][aria-label^="Altitude"]'); await glisse(p, m, 75, 0, 15); q = await vol(1); const alt = q.m.altitude;
  check('une altitude choisie plus haut est visée, le taux reste tenu', q.v === 'VZ' && /ALT/.test(q.arme) && q.m.vz * FM === ce && alt > q.y + 60 && /, visée/.test(await fen('Altitude')), { q, a: await fen('Altitude') });
  m = await milieu(p, '.sk-corps [role=slider][aria-label^="Vitesse verticale"]'); await glisse(p, m, 24, 0, 6); q = await vol(2);
  check('un second réglage de MONTÉE garde l’altitude visée', q.v === 'VZ' && q.m.vz * FM > ce && q.m.altitude === alt && /ALT/.test(q.arme) && /, visée/.test(await fen('Altitude')), { q, a: await fen('Altitude') });
  for (let i = 0; i < 20 && q.v !== 'ALT'; i++) q = await vol(10); q = await vol(12);
  check('à l’altitude choisie, le palier prend le relais et MONTÉE revient à zéro', q.v === 'ALT' && Math.abs(q.y - alt) < 6 && q.m.vz === null && /: 0 ft\/min, non tenue/.test(await fen('Vitesse verticale')) && /, tenue/.test(await fen('Altitude')), { q, alt, f: await fen('Vitesse verticale') });
  m = await milieu(p, '.sk-corps [role=slider][aria-label^="Altitude"]'); await glisse(p, m, 200, 0, 30); await vol(12); m = await milieu(p, '.sk-corps button[aria-label^="Vitesse verticale"]'); await touche(p, m); q = await vol(1);
  check('la touche MONTÉE prend le taux du moment', q.v === 'VZ' && q.m.vz * FM > 500, q); await touche(p, m); q = await vol(20);
  check('une seconde pression : montée directe, au mieux des moteurs', q.v === 'MONTÉE' && q.m.vz === null && q.vz > 1800 && q.vz < 3200 && Math.abs(q.kt - q.m.vitesse / 0.514444) < 14, q);
  m = await milieu(p, '.sk-corps button[aria-label^="Altitude"]'); await touche(p, m); q = await vol(1); check('la touche ALTITUDE ne lâche plus l’altitude tenue', q.m.altitude !== null && /reste tenue/.test(await lit(() => document.querySelector('.sk-bulle').textContent)), q);
  /* automanette coupée, gaz trop faibles : c’est dit ; reprendre un taux de montée rend les moteurs au pilote */
  await lit(() => { J.p.mode({ vitesse: null }); J.c.gaz = 0.35; J.p.mode({ vz: 2000 / 196.85 }); }); q = await vol(25);
  check('automanette coupée et gaz trop faibles : la vitesse est gardée et c’est dit', q.kt > 150 && await lit(() => J.p.etat.limite === 'gaz' && /^Gaz trop faibles.*(poussez|VITESSE)/.test(J.p.etat.message) && J.p.etat.message.length <= 50), q);
  m = await milieu(p, '.sk-corps [role=slider][aria-label^="Vitesse verticale"]'); await glisse(p, m, 24, 0, 6); q = await vol(40);
  check('tourner MONTÉE rend les gaz à l’automanette, et l’avion monte au taux choisi', q.m.gazManuel === false && typeof q.m.vitesse === 'number' && Math.abs(q.vz - q.m.vz * FM) < 150 && q.m.vz * FM > 2000, q);
  m = await milieu(p, '.sk-corps [role=slider][aria-label^="Vitesse choisie"]'); for (let i = 0; i < 3; i++) await glisse(p, m, 260, 0, 40); q = await vol(1);
  check('la vitesse se règle jusqu’à la limite du pilote, pas au-delà', Math.abs(q.m.vitesse / 0.514444 - 325.5) < 1.5, q);

  /* changer d’avis : une altitude réglée derrière l’avion ne casse pas la montée choisie ; on dit quoi toucher, et la touche ALTITUDE y mène */
  await p.evaluate(monter, { avion: 'comete', unites: 'aviation' }); await lit(() => { J.k.ouvrir('pilote'); J.voir(0.3); J.p.mode({ altitude: J.a.y + 1500, vz: 2000 / 196.85 }); J.voir(20); return J.pret(); });
  m = await milieu(p, '.sk-corps [role=slider][aria-label^="Altitude"]'); await glisse(p, m, -260, 0, 40); q = await vol(2);
  check('ALTITUDE ramenée plus bas en pleine montée : la montée continue, et c’est dit', q.m.altitude < q.y && q.m.vz * FM > 1900 && q.vz > 1500 && /La montée continue.*touchez ALTITUDE/.test(await lit(() => document.querySelector('.sk-bulle').textContent)), q);
  await touche(p, await milieu(p, '.sk-corps button[aria-label^="Altitude"]')); await vol(1); const mot = await lit(() => document.querySelector('.sk-bulle').textContent); q = await vol(30);
  check('… toucher ALTITUDE y descend, et c’est dit', q.m.vz === null && q.vz < -400 && /Descente directe/.test(mot), { q, mot });
  /* MONTÉE seule : l’avion a dépassé depuis longtemps l’altitude affichée ; trois crans vers le haut visent au-dessus de lui */
  await p.evaluate(monter, { avion: 'comete', unites: 'aviation' }); await lit(() => { J.k.ouvrir('pilote'); J.voir(0.3); return J.pret(); });
  m = await milieu(p, '.sk-corps [role=slider][aria-label^="Vitesse verticale"]'); await glisse(p, m, 75, 0, 15); await vol(40); m = await milieu(p, '.sk-corps [role=slider][aria-label^="Altitude"]'); await glisse(p, m, 26, 0, 4); q = await vol(1);
  check('MONTÉE seule, puis ALTITUDE tournée vers le haut : elle repart de l’avion, le taux reste', q.m.altitude > q.y && q.m.altitude < q.y + 400 && q.m.vz * FM >= 1000 && q.v === 'VZ' && !/continue|directe/.test(await lit(() => document.querySelector('.sk-bulle').textContent)), q);
  /* régler d’abord, toucher PILOTE ensuite */
  await p.evaluate(monter, { avion: 'comete', unites: 'aviation' }); await lit(() => { J.k.ouvrir('pilote'); J.p.engager(false); J.c.gaz = 0.6; J.voir(0.3); return J.pret(); });
  m = await milieu(p, '.sk-corps [role=slider][aria-label^="Altitude"]'); await glisse(p, m, 75, 0, 15); m = await milieu(p, '.sk-corps [role=slider][aria-label^="Vitesse verticale"]'); await glisse(p, m, 75, 0, 15); await lit(() => J.voir(0.5));
  const avant = { a: await fen('Altitude'), v: await fen('Vitesse verticale') }; await touche(p, await milieu(p, '.sk-corps button[aria-label^="Pilote automatique"]')); q = await vol(15);
  check('ALTITUDE et MONTÉE réglées avant PILOTE : il les prend en s’engageant', q.m.vz * FM >= 1000 && q.m.altitude > q.y && Math.abs(q.vz - q.m.vz * FM) < 200 && (await fen('Altitude')).split(',')[0] === avant.a.split(',')[0] && (await fen('Vitesse verticale')).split(',')[0] === avant.v.split(',')[0], { q, avant, a: await fen('Altitude'), v: await fen('Vitesse verticale') });
  /* en mètres par seconde : des valeurs rondes, une virgule */
  await p.evaluate(monter, { avion: 'comete' }); await lit(() => { J.k.ouvrir('pilote'); J.voir(0.3); return J.pret(); });
  const metres = await lit(() => { const m = document.querySelector('.sk-corps [role=slider][aria-label^="Vitesse verticale"]'), l = [], t = (k, n) => { for (let i = 0; i < n; i++) m.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); J.voir(0.1); l.push([...document.querySelectorAll('.sk-corps button')].find(b => /^Vitesse verticale/.test(b.getAttribute('aria-label'))).getAttribute('aria-label').replace(/\u00a0/g, ' ').replace(/^.*: |,? (tenue|visée|non tenue)$/g, '')); }; t('ArrowRight', 1); t('ArrowRight', 1); t('ArrowRight', 80); t('ArrowLeft', 1); t('ArrowLeft', 200); return l; });
  check('en unités métriques, MONTÉE reste sur des demi-mètres par seconde, avec une virgule', metres.length === 5 && metres.every(x => /^−?\d+,[05] m\/s$/.test(x)) && metres[0] === '0,5 m/s' && metres[1] === '1,0 m/s', metres);
  await p.evaluate(monter, { avion: 'comete', unites: 'aviation' }); await lit(() => { J.k.ouvrir('pilote'); J.voir(0.3); return J.pret(); });

  const eng = await lit(() => J.p.etat.engage); const mp = await milieu(p, '.sk-corps button[aria-label^="Pilote automatique"]');
  if (mp) await touche(p, mp); check('la touche PILOTE débraye', eng === true && await lit(() => J.p.etat.engage === false), { eng, mp });

  console.log('--- Alarmes et procédures ---');
  await p.evaluate(monter, { avion: 'comete' }); await lit(() => { J.s.panne('feu', { moteur: 2 }); J.voir(7); });
  check('un feu allume l’alarme, même tableau replié', await lit(() => J.k.alarme === 'alarme' && !J.k.ouvert && document.querySelector('.sk-dock .sk-voyant.rouge').classList.contains('neuf') && document.querySelector('.sk-mot').classList.contains('on')));
  await touche(p, await milieu(p, '.sk-dock .sk-voyant.rouge')); await lit(() => J.pret());
  let pr = await lit(() => ({ o: J.k.ouvert, t: document.querySelector('.sk-pt b').textContent, n: document.querySelectorAll('.sk-pg li').length, f: document.querySelector('.sk-faire').textContent, a: J.k.alarme }));
  check('le voyant ouvre la procédure « Feu moteur 2 » et coupe la sonnerie', pr.o === 'procedures' && /Feu/.test(pr.t) && /2/.test(pr.t) && pr.n >= 3 && /Faire/.test(pr.f) && !pr.a, pr);
  let faits = 0; for (let i = 0; i < 40; i++) { const e = await lit(() => { const b = document.querySelector('.sk-faire'); return { a: !!b && b.offsetWidth > 0 && !b.disabled && /Faire/.test(b.textContent), feu: J.s.etat.moteurs[1].feu, enc: J.s.procedures.some(x => /feu/i.test(x.titre)) }; }); if (!e.feu && !e.enc) break; if (e.a) { await touche(p, await milieu(p, '.sk-faire')); faits++; } await lit(() => J.voir(3)); }
  pr = await lit(() => ({ feu: J.s.etat.moteurs[1].feu, m1: J.s.etat.moteurs[0].marche, m2: J.s.etat.moteurs[1].marche, recus: J.recus.map(r => r[0] + '=' + r[1]) }));
  check(`« Faire pour moi » éteint le feu en ${faits} appuis, le moteur 1 tourne toujours`, !pr.feu && pr.m1 && !pr.m2 && faits >= 3, pr);
  await p.evaluate(monter, { avion: 'comete' }); await lit(() => { J.s.panne('generatrice', { moteur: 1, gravite: 4 }); J.voir(3); J.s.panne('feu', { moteur: 2 }); J.voir(7); });
  const titre = () => lit(() => document.querySelector('.sk-pt b').textContent), v2 = [];
  await touche(p, await milieu(p, '.sk-dock .sk-voyant.ambre')); v2.push(await titre()); await lit(() => J.voir(1)); v2.push(await titre());
  await touche(p, await milieu(p, '.sk-onglets .sk-voyant.rouge')); v2.push(await titre()); await touche(p, await milieu(p, '.sk-pn:last-child')); v2.push(await titre());
  check('deux ennuis à la fois : ALERTE ouvre l’alternateur, ALARME ouvre le feu, la flèche passe de l’un à l’autre', /Alternateur/.test(v2[0]) && v2[1] === v2[0] && /Feu/.test(v2[2]) && v2[3] !== v2[2], v2);
  await p.evaluate(monter, { avion: 'comete', realiste: true }); await lit(() => { J.s.panne('feu', { moteur: 1 }); J.voir(7); J.k.ouvrir('procedures'); J.voir(0.3); return J.pret(); });
  check('en réaliste, on montre la commande sans la faire', await lit(() => { const b = document.querySelector('.sk-faire'); return !/pour moi/.test(b.textContent) && /Montrer/.test(b.textContent); }), await lit(() => document.querySelector('.sk-faire').textContent));

  console.log('--- Refus, orientation, gaucher ---');
  await p.evaluate(monter, { avion: 'comete', depart: 'vol' });   await lit(() => { J.k.ouvrir('feu'); J.voir(0.3); return J.pret(); }); m = await parNom(p, 'Extincteur 1 du moteur 1'); await touche(p, m);
  check('une commande refusée est expliquée en toutes lettres', await lit(() => { const r = J.recus.find(x => x[2] === false), b = document.querySelector('.sk-bulle'); return !!r && b.classList.contains('on') && b.textContent.length > 12; }), await lit(() => [J.recus, document.querySelector('.sk-bulle').textContent]));
  const cote = async g => { await p.evaluate(monter, { avion: 'comete', gaucher: g }); return lit(() => { J.k.ouvrir('moteurs'); J.voir(0.3); return J.pret().then(() => { const o = document.querySelector('.sk-onglets button:last-child').getBoundingClientRect(), v = document.querySelector('.sk-corps [role=slider]').getBoundingClientRect(); return [o.left, v.left]; }); }); };
  const dr = await cote(false), ga = await cote(true); check('gaucher : les manettes passent à gauche, les onglets à droite', dr[0] < dr[1] && ga[0] > ga[1], { dr, ga });
  check('hors du tableau, les doigts restent au jeu', await lit(() => { let n = 0; for (let y = 5; y < innerHeight - J.k.hauteur - 4; y += 12) for (let x = 5; x < innerWidth; x += 24) { const e = document.elementFromPoint(x, y); if (e && e.closest('.sk')) n++; } return n === 0; }));
  await lit(() => { J.k.ouvrir(null); J.voir(0.3); return J.pret(); });
  check('replié : seuls les voyants et le bouton prennent le doigt', await lit(() => { for (let y = 5; y < innerHeight; y += 8) for (let x = 5; x < innerWidth; x += 8) { const e = document.elementFromPoint(x, y); if (e && e.closest('.sk') && !e.closest('button')) return false; } return true; }));
  await p.context().close();

  p = await page(390, 844); await p.evaluate(monter, { avion: 'comete' });
  await touche(p, await milieu(p, '.sk-tirette')); await p.evaluate(() => J.pret());
  const tourne = await p.evaluate(() => { const r = document.querySelector('.sk-panneau').getBoundingClientRect(); return { o: J.k.ouvert, l: r.width, h: r.height, x: r.left }; });
  check('téléphone tenu debout : l’image est tournée, le tableau aussi', tourne.o === 'moteurs' && tourne.h > tourne.l * 3 && tourne.x < 2, tourne);
  m = await parNom(p, 'Toutes les manettes'); await glisse(p, m, 200, 0, 20);          /* le haut de l'image est à droite */
  check('la manette suit le doigt dans l’image tournée', await p.evaluate(() => J.k.manettes[0] > 0.97 && J.k.manettes[1] > 0.97), await p.evaluate(() => J.k.manettes));
  m = await parNom(p, 'Replier'); await touche(p, m); check('le tableau se replie', await p.evaluate(() => J.k.ouvert === null && J.k.hauteur === 0 && !J.e.el.classList.contains('console-ouverte')));
  await p.context().close();

  console.log('--- Léger, et propre en partant ---');
  p = await page(844, 390); await p.evaluate(monter, { avion: 'zenith' });
  for (const q of ['moteurs', 'carburant', 'feu', 'systemes', 'pilote', 'meteo', 'procedures', null]) {
    const r = await p.evaluate(async q => { J.k.ouvrir(q); J.voir(1); await J.pret(); J.k.stats(true); let t = 0, n = 0, pire = 0; for (let i = 0; i < 480; i++) { J.pas(1 / 60); const a = performance.now(); J.k.maj(J.a, 1 / 60); const d = performance.now() - a; t += d; n++; if (d > pire) pire = d; }
      J.fige(1.5); const p0 = J.k.stats().peints; J.fige(1); return { ms: t / n, pire, repos: J.k.stats().peints - p0 }; }, q);
    check(`${q || 'replié'} : ${r.ms.toFixed(2)} ms par image (au pire ${r.pire.toFixed(1)}) ; ${r.repos} pièce(s) repeinte(s) en une seconde figée`, r.ms <= 1.5 && r.repos <= (q === 'meteo' ? 24 : 0), r);
  }
  const net = await p.evaluate(() => { J.k.ouvrir('feu'); J.voir(0.2); J.k.detruire(); J.k.detruire(); J.k.maj(J.a, 1 / 60); J.k.ouvrir('moteurs'); dispatchEvent(new Event('resize')); dispatchEvent(new Event('blur')); return { sk: document.querySelectorAll('.sk').length, cl: J.e.el.className, v: J.e.el.style.getPropertyValue('--sk-h') }; });
  check('detruire enlève tout, deux fois sans erreur', net.sk === 0 && !/console/.test(net.cl) && !net.v, net);
  await nav.close();
  check('aucune erreur dans la page', !erreurs.length, erreurs.slice(0, 5));
  if (failures) { console.log(failures + ' échec(s)'); process.exit(1); }
  console.log('Tout est bon.');
})().catch(e => { console.error(e); process.exit(1); });
