/*
 * « Ciel d’Azur » : les messages courts, dans un vrai navigateur. Une seule ligne, en haut de l’image : rien ne s’empile, rien ne se répète tant que l’on
 * insiste, le milieu de l’image reste au paysage. On martèle chaque bouton dans chaque vue, on vérifie qui passe avant qui, puis la place exacte à trois tailles.
 * Ensuite l’ILS reçu, puis un moteur en feu : rien ne couvre l’échelle de pente, et l’étiquette du but ne passe pas derrière le bandeau de panne.
 * Et les repères près du sol : le rond du point de chute, la flèche du but, l’alarme contre l’étape, les chiffres les plus longs.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_avion_messages.js
 *   GG_CAPTURES=/tmp/images …    garde quelques images à regarder ; GG_SEUL=place : seulement les priorités et la place (deux fois plus court)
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
  const G = window.GUET = { vus: [], bas: 0, lignes: 0, tremble: 0, bulle: 0, t: null };
  document.addEventListener('animationstart', e => { if (e.animationName === 'avNon') G.tremble++; }, true);
  (function lit() {
    const h = document.querySelector('.av-hud'), l = document.querySelector('.av-toasts'), on = h && l && h.classList.contains('message'), t = on ? l.textContent : '';
    if (on) { const r = l.getBoundingClientRect(); G.bas = Math.max(G.bas, r.bottom / innerHeight); G.lignes = Math.max(G.lignes, l.children.length); }
    if (t !== G.t) { G.t = t; if (t) G.vus.push(t); }
    if (document.querySelector('.sk-bulle.on')) G.bulle++;
    requestAnimationFrame(lit);
  })();
}

/* dans la page, boucle arrêtée et horloge à la main : qui passe avant qui. Rend les textes vus, seconde par seconde */
function regles() {
  const j = GG.sim.test.jeu(), H = j.H, vraie = performance.now.bind(performance); let T = 1000, R = {};
  performance.now = () => T * 1000;
  const ligne = () => H.el.classList.contains('message') ? H.el.querySelector('.av-toasts').textContent : '';
  /* suite : [seconde, texte, genre]… ; on regarde dix fois par seconde pendant « duree » */
  const joue = (suite, duree) => {
    H.neuf(); const t0 = T, vus = []; let i = 0;
    for (let k = 0; k <= duree * 10; k++) { T = t0 + k / 10; while (i < suite.length && suite[i][0] <= k / 10 + 1e-6) { H.toast(suite[i][1], suite[i][2]); i++; } H.texteImage(0); const l = ligne(); if (!vus.length || vus[vus.length - 1].t !== l) vus.push({ t: l, s: k / 10 }); }
    T += 60; return vus.filter(v => v.t || v.s > 0).map(v => v.s + ' ' + (v.t || '—'));
  };
  try {
    R.insiste = joue(Array.from({ length: 60 }, (v, i) => [i * 0.2, 'Volets sortis à fond', 'refus']).concat([[19.5, 'Volets sortis à fond', 'refus']]), 20);
    R.deux = joue([[0, 'Chrono lancé'], [0.3, '+100', 'or']], 5);
    R.grave = joue([[0, 'Moteur 2 en marche'], [0.2, 'Pneu éclaté', 'mal'], [0.5, 'Volets déjà rentrés', 'refus'], [0.8, 'Remise des gaz'], [3.5, 'Volets déjà rentrés', 'refus']], 8);
    R.attente = joue([[0, 'Choc d’oiseaux', 'mal'], [0.3, 'Les gouvernes ne suffisent plus', 'mal'], [0.6, 'Chrono lancé']], 8);
    R.vues = joue(['Poste de pilotage', 'Sur l’aile', 'Passage', 'Poursuite', 'Poste de pilotage', 'Sur l’aile'].map((t, i) => [i * 0.25, t, 'etat']), 5);
    R.obei = (() => { H.neuf(); H.toast('Volets sortis à fond', 'refus'); const a = ligne(); H.obei(); const b = ligne(); H.toast('Pneu éclaté', 'mal'); H.obei(); return [a, b, ligne()]; })();
    R.chasse = joue([[0, 'Soutes vides', 'refus'], [0.3, 'Touché', ''], [1.8, 'Soutes vides', 'refus'], [3.3, 'Soutes vides', 'refus'], [4.8, 'Soutes vides', 'refus']], 9);
    R.vue = joue([[0, 'Trop vite pour les volets', 'refus'], [0.4, 'Poste de pilotage', 'etat'], [2, 'Trop vite pour les volets', 'refus'], [4, 'Trop vite pour les volets', 'refus']], 9);
    R.alterne = joue(Array.from({ length: 40 }, (v, i) => [i * 0.3, i % 2 ? 'Au sol, le train reste sorti' : 'Volets sortis à fond', 'refus']), 12);
    R.aide = joue([[0, 'Plein centre +199', 'or'], [0.1, 'Le copilote sort les volets', 'aide'], [6, 'Le copilote sort les volets', 'aide']], 12);
    R.confirme = (() => { H.neuf(); H.toast('Robinet du moteur 2 : touchez encore', 'long'); H.confirme(); H.toast('Robinet du moteur 2 fermé', 'geste'); return ligne(); })();
    /* la question attendait derrière une mauvaise nouvelle : une fois confirmée, elle n’arrive plus */
    R.file = (() => { H.neuf(); H.toast('Choc d’oiseaux', 'mal'); T += 0.2; H.toast('Robinet du moteur 2 : touchez encore', 'long'); T += 0.4; H.confirme(); const l = [ligne()]; for (let k = 0; k < 40; k++) { T += 0.1; H.texteImage(0); l.push(ligne()); } T += 60; return l.filter((t, i) => t !== l[i - 1]); })();
    /* la pause : la page ne dessine plus, l’horloge continue */
    R.pause = (() => { H.neuf(); H.toast('Choc d’oiseaux', 'mal'); T += 0.2; H.toast('Pneu éclaté', 'mal'); H.texteImage(0); T += 30; const l = []; for (let k = 0; k < 60; k++) { T += 0.1; H.texteImage(0); l.push(ligne()); } T += 60; return l.filter((t, i) => t !== l[i - 1]); })();
    R.autre = (() => { H.neuf(); H.toast('Au sol, le train reste sorti', 'refus'); H.obei(/volets/i); const a = ligne(); H.obei(/train/i); return [a, ligne()]; })();
    R.faux = (() => { H.neuf(); H.toast('Vous avez repris les commandes', 'long'); T += 0.2; H.toast('Chrono lancé'); H.tait(/repris les commandes/); const l = ligne(); T += 60; return l; })();
    R.main = joue([[0, 'Vous avez repris les commandes', 'long'], [5, 'Vous avez repris les commandes', 'long']], 9);
    R.vide = (() => { H.neuf(); H.toast('', 'refus'); H.toast(null, 'mal'); H.toast(undefined); return ligne(); })();
  } finally { performance.now = vraie; H.neuf(); }
  return R;
}

/* dans la page, boucle arrêtée : la ligne, dans chaque situation ; rend ce qu’elle touche, ce qui dépasse, ce qui descend trop bas */
async function place([textes, penche, gaucher]) {
  const j = GG.sim.test.jeu(), P = j.P, H = j.H, tab = j.bord.tableau, mal = [], cases = [];
  j.R.inclinaison = penche; j.R.gaucher = gaucher; j.cmd.regler({ inclinaison: penche, gaucher }); tab.regler({ gaucher }); H.place();
  const voit = e => { let o = 1; for (let q = e; q && q !== document.body; q = q.parentElement) { const s = getComputedStyle(q); if (s.display === 'none' || s.visibility === 'hidden') return 0; o *= +s.opacity; } return o; };
  /* sans fondu ni glissement : on mesure ce qui est décidé, pas l’instant où la machine en est */
  const fige = document.head.appendChild(document.createElement('style')); fige.textContent = '#sim-plein *, #sim-plein *::before, #sim-plein *::after { transition: none !important; animation: none !important; }';
  for (const vue of ['poursuite', 'pilote']) for (const sol of [true, false]) for (const cas of ['rien', 'conseil', 'pressant', 'radio', 'radio et pressant', 'alarme', 'radio et alarme', 'tableau', 'tableau et radio', 'tableau et pressant']) for (const t of textes) {
    GG.sim.test.camera(vue); P.a.auSol = sol; tab.ouvrir(/tableau/.test(cas) ? 'pilote' : null); H.neuf(); H.el.classList.remove('titree');
    if (/radio/.test(cas)) H.radio('Comète 512, on voit votre fumée. Toutes les pistes sont à vous, virez à droite au-dessus de la mer, les secours vous attendent.', true, 'Tour de contrôle');      /* la plus longue */
    const presse = /pressant/.test(cas);
    for (let i = 0; i < 16; i++) { P.alarme = /alarme/.test(cas) ? 'decrochage' : null; P.conseil = cas === 'rien' || /alarme/.test(cas) ? null : presse ? { id: 'relief', txt: 'Relief devant\u00a0: pleins gaz, et tirez' } : { id: 'essai', txt: 'Poussez très doucement jusqu’à toucher l’eau' }; j.bord.maj(0.1); H.image(0.1); H.textes(); }
    H.toast(t[0], t[1]); for (let i = 0; i < 2; i++) H.texteImage(0);
    await new Promise(f => setTimeout(f, 0));
    const nom = (vue === 'pilote' ? 'au poste' : 'dehors') + (sol ? ', au sol, ' : ', en vol, ') + cas + ' « ' + t[0].slice(0, 22) + '… »', l = H.el.querySelector('.av-toasts'), m = l.getBoundingClientRect(), vu = voit(l) > 0.6;
    if (!vu) { mal.push(nom + ' : le message ne se voit pas'); continue; }
    cases.push(Math.round(100 * m.bottom / innerHeight));
    if (m.left < 0 || m.top < 0 || m.right > innerWidth) mal.push(nom + ' : sort de l’écran');
    if (m.bottom > innerHeight * 0.41) mal.push(nom + ' : trop bas, ' + Math.round(100 * m.bottom / innerHeight) + ' %');
    if (l.scrollWidth > l.clientWidth + 1) mal.push(nom + ' : texte coupé');
    if (presse && voit(H.el.querySelector('.av-conseil')) < 0.6 && !H.el.querySelector('.av-conseil').classList.contains('tait')) mal.push(nom + ' : le conseil pressant est caché');
    document.querySelectorAll('#sim-plein .sim-rond, #sim-plein .av-etape, #sim-plein .av-cap, #sim-plein .av-radio, #sim-plein .av-conseil, #sim-plein .av-alarme, #sim-plein .av-barre, #sim-plein .sk-tirette, #sim-plein .sk-voyant, #sim-plein .sk-mot').forEach(e => {
      const r = e.getBoundingClientRect(), w = Math.min(m.right, r.right) - Math.max(m.left, r.left), h = Math.min(m.bottom, r.bottom) - Math.max(m.top, r.top);
      if (r.width < 4 || w <= 2 || h <= 2 || voit(e) < 0.35) return;
      const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;      /* un bouton rond n’a pas de coins */
      if (e.classList.contains('sim-rond') && Math.hypot(Math.max(m.left - x, 0, x - m.right), Math.max(m.top - y, 0, y - m.bottom)) >= r.width / 2 - 1) return;
      mal.push(nom + ' : couvre ' + (e.dataset.id ? 'bouton ' + e.dataset.id : e.className) + ' ' + Math.round(w) + ' × ' + Math.round(h));
    });
  }
  fige.remove(); P.alarme = null; return { mal, bas: Math.max(...cases), n: cases.length };
}

/* dans la page, boucle arrêtée, ILS reçu : l’échelle de pente (sans taille à elle : celle de ses traits) se lit-elle à côté du bandeau de panne, du conseil et des boutons ? Et quand la tour dit la plus longue phrase des missions (« Contre la montre »), passe-t-elle sur l’une des deux échelles ? */
async function pente([penche, gaucher, assiste, panne, vent, serre]) {      /* vent de gauche : la piste est à douze degrés à droite du nez, son nom et le vecteur vitesse là où se lit l’échelle ; serre : l’autre côté est pris, elle reste chez elle */
  const j = GG.sim.test.jeu(), P = j.P, H = j.H, tab = j.bord.tableau, mal = [], vus = [], radio = [], a = P.a, avant = { v: { x: a.v.x, y: a.v.y, z: a.v.z }, cible: P.cible, cran: P.cran, train: a.train, aerofreins: a.aerofreins };
  const fige = document.head.appendChild(document.createElement('style')); fige.textContent = '#sim-plein *, #sim-plein *::before, #sim-plein *::after { transition: none !important; animation: none !important; }';
  const cadre = e => { const B = [...e.children].map(q => q.getBoundingClientRect()).filter(q => q.width); return { l: Math.min(...B.map(q => q.left)), t: Math.min(...B.map(q => q.top)), r: Math.max(...B.map(q => q.right)), b: Math.max(...B.map(q => q.bottom)) }; };
  P.assister(assiste); j.R.realiste = !assiste; j.R.inclinaison = penche; j.R.gaucher = gaucher; j.cmd.regler({ inclinaison: penche, gaucher }); tab.regler({ gaucher }); H.place();
  GG.sim.test.camera('poursuite'); P.a.auSol = false; P.alarme = null; tab.ouvrir(null); H.neuf(); H.el.classList.remove('titree');
  P.cran = P.nCrans; a.train = 1; a.aerofreins = vent ? 1 : 0;      /* ses pastilles, comme en finale */
  if (vent) {
    const w = j.K.cam.matrixWorld.elements, c = Math.atan2(-w[8], w[10]) + vent * Math.PI / 180, s = Math.max(70, a.vsol); a.v.x = Math.sin(c) * s; a.v.y = -3; a.v.z = -Math.cos(c) * s; P.cible = Object.assign({}, avant.cible, { on: true, type: 'piste', txt: 'Piste 04L', dist: 3200, x: a.x + Math.sin(c) * 3200, y: a.y - 140, z: a.z - Math.cos(c) * 3200 }); }
  for (const conseil of [false, true]) {
    for (let i = 0; i < 16; i++) { P.conseil = conseil ? { id: 'glisse', txt: 'Un peu bas\u00a0: remettez un peu de gaz' } : null; Object.assign(P.ils, { actif: true, montre: true, glisse: true, loc: 0.6, pente: -0.7, nom: '04L', freq: '110,70', dme: 12300 }); j.bord.maj(0.1); H.image(0.1); H.textes(); }
    await new Promise(f => setTimeout(f, 0));
    const e = document.querySelector('.av-gs'), B = [...e.children].map(q => q.getBoundingClientRect()).filter(q => q.width), nom = (assiste ? 'pilotage facile' : 'réaliste') + (penche ? ', en inclinant' : ', au doigt') + (gaucher ? ', gaucher' : '') + (conseil ? ', conseil' : '');
    const g = { l: Math.min(...B.map(q => q.left)), t: Math.min(...B.map(q => q.top)), r: Math.max(...B.map(q => q.right)), b: Math.max(...B.map(q => q.bottom)) }, mot = document.querySelector('.sk-mot'), dit = mot.classList.contains('on');
    if (getComputedStyle(e).visibility === 'hidden' || !B.length || dit !== panne) { mal.push(nom + ' : ' + (dit !== panne ? 'le bandeau de panne ' + (panne ? 'manque' : 'est là') : 'pas d’échelle')); continue; }
    vus.push(nom);
    if (vent) {
      const z = document.createRange(); z.selectNodeContents(document.querySelector('.av-cible span')); const t = z.getBoundingClientRect(), v = document.querySelector('.av-vecteur').getBoundingClientRect(), milieu = (g.l + g.r) / 2 - innerWidth / 2;
      if (getComputedStyle(document.querySelector('.av-cible')).visibility === 'hidden' || t.width < 60) mal.push(nom + ' : la piste n’a pas son nom');
      [['le nom de la piste', t], ['le vecteur vitesse', v]].forEach(([q, r]) => { const w = Math.min(g.r, r.right) - Math.max(g.l, r.left); if (w > 0 && !serre) mal.push(nom + ' : l’échelle, à ' + Math.round(milieu) + ' points du milieu, est sur ' + q + ', ' + Math.round(w)); });
    }
    document.querySelectorAll('#sim-plein .sk-mot.on, #sim-plein .av-conseil, #sim-plein .av-puces span, #sim-plein .sim-rond, #sim-plein .av-etape, #sim-plein .av-cap, #sim-plein .av-barre, #sim-plein .sim-gaz-rail, #sim-plein .sk-tirette').forEach(q => {
      const r = q.getBoundingClientRect(), w = Math.min(g.r, r.right) - Math.max(g.l, r.left), h = Math.min(g.b, r.bottom) - Math.max(g.t, r.top);
      if (r.width < 4 || w <= 2 || h <= 2 || getComputedStyle(q).visibility === 'hidden' || +getComputedStyle(q).opacity < 0.35) return;
      mal.push(nom + ' : ' + (q.dataset.id ? 'bouton ' + q.dataset.id : q.className) + ' la couvre, ' + Math.round(w) + ' × ' + Math.round(h));
    });
    if (!conseil) continue;
    H.radio('Comète 512, un camion est en panne au milieu de la 22 gauche\u00a0! Glissez à droite, la 22 droite est libre, elle est à vous\u00a0!', true, 'Tour de contrôle'); P.conseil = null; for (let i = 0; i < 4; i++) { j.bord.maj(0.1); H.image(0.1); H.textes(); }
    await new Promise(f => setTimeout(f, 0)); const m = document.querySelector('.av-radio'), r = m.getBoundingClientRect(); if (!m.classList.contains('on') || r.width < 99) radio.push(nom + ' : la tour se tait');
    ['.av-gs', '.av-loc'].forEach(s => { const g = cadre(document.querySelector(s)), w = Math.min(g.r, r.right) - Math.max(g.l, r.left), h = Math.min(g.b, r.bottom) - Math.max(g.t, r.top); if (w > 1 && h > 1) radio.push(nom + ' : ' + s + ', ' + Math.round(w) + ' × ' + Math.round(h)); });
  }
  Object.assign(a.v, avant.v); P.cible = avant.cible; P.cran = avant.cran; a.train = avant.train; a.aerofreins = avant.aerofreins; if (vent) for (let i = 0; i < 12; i++) H.image(0.1);
  fige.remove(); return { mal, n: vus.length, radio };
}

/* dans la page, boucle arrêtée : le titre qui ouvre chaque mission se lit entre les boutons, dehors et au poste, que la tour parle ou non. « Qui a besoin de roues ? » passait sous « Volets + » */
async function titres([vue, tour, gaucher]) {
  const j = GG.sim.test.jeu(), P = j.P, H = j.H, tab = j.bord.tableau, z = document.createRange(), nom = (vue === 'pilote' ? 'au poste' : 'dehors') + (tour ? ', la tour parle' : '') + (gaucher ? ', gaucher' : ''), mal = [];
  const noms = [...new Set(GG.byId.avion.MISSIONS.concat(GG.sim.urgences.MISSIONS).map(m => m.nom).concat('Nice, piste 04 droite', 'Kramfors-Sollefteå Höga → Stockholm'))];
  const fige = document.head.appendChild(document.createElement('style')); fige.textContent = '#sim-plein *, #sim-plein *::before, #sim-plein *::after { transition: none !important; animation: none !important; }';
  j.R.gaucher = gaucher; j.cmd.regler({ gaucher }); tab.regler({ gaucher }); H.place(); GG.sim.test.camera(vue); P.a.auSol = false; P.alarme = P.conseil = null; tab.ouvrir(null); H.neuf();
  if (tour) H.radio('Nice tour à Comète 512\u00a0: vent du 315, 24 nœuds, rafales 34. Rappelez si vous remettez les gaz.', true);
  for (let i = 0; i < 6; i++) { j.K.maj(0.02); j.bord.maj(0.1); H.image(0.1); H.textes(); } P.alarme = P.conseil = null; H.place(); await new Promise(f => setTimeout(f, 0));      /* les boutons changent de place avec la vue */
  if (tour !== document.querySelector('.av-radio').classList.contains('on')) mal.push(nom + ' : la tour ' + (tour ? 'se tait' : 'parle'));
  noms.forEach(n => {
    H.titre('Mission', n, 30);
    ['small', 'b'].forEach(q => {
      const e = document.querySelector('.av-titre ' + q); z.selectNodeContents(e); const g = z.getBoundingClientRect(); if (q === 'b' && g.width < 60) mal.push(nom + ' : ' + n + ', pas de titre');
      document.querySelectorAll('#sim-plein .sim-rond, #sim-plein .av-etape, #sim-plein .av-cap, #sim-plein .av-barre, #sim-plein .sk-tirette, #sim-plein .av-radio.on').forEach(e => {
        const r = e.getBoundingClientRect(), w = Math.min(g.right, r.right) - Math.max(g.left, r.left), h = Math.min(g.bottom, r.bottom) - Math.max(g.top, r.top), s = getComputedStyle(e);
        if (g.width && r.width > 4 && w > 1 && h > 1 && s.visibility !== 'hidden' && +s.opacity > 0.35) mal.push(nom + ' : ' + n + ', ' + (e.dataset.id ? 'bouton ' + e.dataset.id : e.className) + ', ' + Math.round(w) + ' × ' + Math.round(h));
      });
    });
  });
  H.neuf(); H.el.classList.remove('titree'); document.querySelector('.av-titre').classList.remove('on'); fige.remove(); return [noms.length, mal];
}

/* L’avion et son but immobiles, par fort vent de travers, un peu partout près des touches « Volets » : d’une image à l’autre, le nom de la piste et l’échelle de pente ne bougent pas non plus.
   La place d’une image se jugeait sur le décalage de la précédente, et le nom sautait de l’une à l’autre */
function immobile([gaucher]) {
  const j = GG.sim.test.jeu(), P = j.P, H = j.H, a = P.a, cam = j.K.cam, W = document.getElementById('sim-plein'), g0 = P.cible, v0 = { x: a.v.x, y: a.v.y, z: a.v.z }, s0 = a.vsol, guide = H.guide, ils = Object.assign({}, P.ils);
  j.R.gaucher = gaucher; j.cmd.regler({ gaucher }); j.bord.tableau.regler({ gaucher }); H.place(); GG.sim.test.camera('poursuite'); a.auSol = false; P.alarme = P.conseil = null; j.bord.tableau.ouvrir(null); H.neuf(); H.el.classList.remove('titree'); j.K.intro = 0; j.cmd.montrer('aerofreins', false);
  Object.assign(P.ils, { actif: true, montre: true, glisse: true, loc: 0, pente: 0, nom: '22', freq: '110,70', dme: 12300 });
  for (let i = 0; i < 12; i++) { j.K.maj(0.02); j.bord.maj(0.1); H.image(0.1); H.textes(); }
  cam.updateMatrixWorld(); const c = cam.matrixWorld.elements, tv = Math.tan(cam.fov * Math.PI / 360), th = tv * cam.aspect;
  const vers = (x, y) => { const u = (2 * x / j.e.l - 1) * th, v = (1 - 2 * y / j.e.h) * tv; return [0, 1, 2].map(k => c[k] * u + c[4 + k] * v - c[8 + k]); };
  const T = [...W.querySelectorAll('[data-id="volets+"], [data-id="volets-"]')].map(e => e.getBoundingClientRect()), bord = gaucher ? Math.max(...T.map(r => r.right)) : Math.min(...T.map(r => r.left)), haut = Math.min(...T.map(r => r.top)), bas = Math.max(...T.map(r => r.bottom));
  const e = W.querySelector('.av-cible span'), gs = W.querySelector('.av-gs'), lit = () => e.style.opacity + ' ' + e.style.transform, q = { n: 0, texte: 0, echelle: 0, ex: [] };
  H.guide = () => ({ barres: { x: 0, y: 0 } });
  for (let y = haut - 60; y < bas + 20; y += 8) for (let x = bord - 90; x <= bord + 90; x += 12) for (let dx = -40; dx <= 40; dx += 20) for (let dy = -40; dy <= 40; dy += 20) {
    const d = vers(x, y), w = vers(x + dx, y + dy), n = Math.hypot(...w);
    P.cible = Object.assign({}, g0, { on: true, type: 'piste', txt: 'Piste 22', dist: 12300, x: c[12] + d[0] * 12000, y: c[13] + d[1] * 12000, z: c[14] + d[2] * 12000 }); a.v.x = w[0] / n * 70; a.v.y = w[1] / n * 70; a.v.z = w[2] / n * 70; a.vsol = 70;
    for (let i = 0; i < 5; i++) H.image(0.41);
    const t = lit(), g = gs.style.left; H.image(0.41); q.n++;
    if (lit() !== t) { q.texte++; if (q.ex.length < 2) q.ex.push('but ' + Math.round(x) + ',' + Math.round(y) + ' vecteur ' + Math.round(x + dx) + ',' + Math.round(y + dy) + ' : « ' + t + ' » puis « ' + lit() + ' »'); }
    if (gs.style.left !== g) q.echelle++;
  }
  H.guide = guide; Object.assign(P.ils, ils); Object.assign(a.v, v0); a.vsol = s0; P.cible = g0; H.neuf(); return q;
}
/*
 * dans la page, boucle arrêtée, moteur en feu : le but fait le tour de l’avion. Son étiquette, sa flèche et la distance ne passent ni sur le bandeau de panne, ni sur les touches de l’aile.
 * Ce tour saute de quatre degrés en quatre degrés et dépend de l’attitude de l’avion : le but repasse donc autour des touches, posé point par point sur l’écran.
 */
function but([gaucher, vue]) {
  const j = GG.sim.test.jeu(), P = j.P, H = j.H, tab = j.bord.tableau, cam = j.K.cam, g0 = P.cible, mal = {}, vus = [0, 0], nom = (vue === 'pilote' ? 'au poste' : 'dehors') + (gaucher ? ', gaucher' : '');
  const fige = document.head.appendChild(document.createElement('style')); fige.textContent = '#sim-plein *, #sim-plein *::before, #sim-plein *::after { transition: none !important; animation: none !important; }';
  j.R.gaucher = gaucher; j.cmd.regler({ gaucher }); tab.regler({ gaucher }); H.place(); GG.sim.test.camera(vue); P.a.auSol = false; P.alarme = P.conseil = null; tab.ouvrir(null); H.neuf(); H.el.classList.remove('titree'); j.K.intro = 0; j.cmd.montrer('aerofreins', true);
  const pose = (x, y, z) => { P.cible = Object.assign({}, g0, { on: true, type: 'piste', txt: 'Piste 22', dist: 12300, x, y, z }); };
  for (let i = 0; i < 12; i++) { j.K.maj(0.02); j.bord.maj(0.1); pose(P.a.x, P.a.y, P.a.z - 12000); H.image(0.1); H.textes(); }      /* le texte de l’étiquette s’écrit là */
  cam.updateMatrixWorld(); const c = cam.matrixWorld.elements, R = Math.PI / 180, vu = e => { for (let q = e; q && q.id !== 'sim-plein'; q = q.parentElement) { const s = getComputedStyle(q); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.35) return false; } return true; };
  const boite = e => { const o = document.createRange(); o.selectNodeContents(e); return e.nodeName === 'svg' ? e.getBoundingClientRect() : o.getBoundingClientRect(); }, W = document.getElementById('sim-plein'), obst = [...W.querySelectorAll('.sk-mot.on, [data-id="aerofreins"], [data-id="volets+"], [data-id="volets-"]')].filter(vu).map(e => [e.dataset.id || 'bandeau de panne', e.getBoundingClientRect(), /sim-rond/.test(e.className)]);
  /* tout près des touches, dehors, du côté de l’image : le cadre du but se voit en entier, et son étiquette se tait (tus) ; quand elle parle, à combien de points est-elle du cadre, au plus (loin) ? */
  let tus = 0, loin = 0, lus = 0; const bord = obst.filter(o => /^volets/.test(o[0])).map(o => gaucher ? o[1].right : o[1].left).reduce((a, b) => gaucher ? Math.max(a, b) : Math.min(a, b), gaucher ? -1e9 : 1e9);
  const pres = () => {
    const C = W.querySelector('.av-cible'), e = W.querySelector('.av-cible span'); if (vue === 'pilote' || !vu(C)) return; const l = [...C.querySelectorAll('i')].map(q => q.getBoundingClientRect()), f = { l: Math.min(...l.map(r => r.left)), t: Math.min(...l.map(r => r.top)), r: Math.max(...l.map(r => r.right)), b: Math.max(...l.map(r => r.bottom)) };
    if (gaucher ? f.l < bord : f.r > bord) return; lus++; if (!vu(e)) { tus++; return; }
    const s = P.a.vsol; P.a.vsol = 5; H.image(0.1); H.image(0); P.a.vsol = s; if (!vu(e)) { tus++; return; }      /* le vecteur vitesse et les barres du directeur le repoussent plus bas : sans eux */
    const q = boite(e); loin = Math.max(loin, Math.hypot(Math.max(0, f.l - q.right, q.left - f.r), Math.max(0, f.t - q.bottom, q.top - f.b)));
  };
  const lis = () => {
    H.image(0.1); H.image(0);
    [['étiquette', '.av-cible span'], ['flèche', '.av-fleche svg'], ['distance', '.av-fleche-d']].forEach(([n, s]) => {
      const e = W.querySelector(s); if (!vu(e) || s !== '.av-fleche svg' && !e.textContent) return; vus[n === 'étiquette' ? 0 : 1]++; const q = boite(e);
      obst.forEach(([o, r, rond]) => {
        const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; if (Math.min(q.right, r.right) - Math.max(q.left, r.left) < 6 || Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) < 6) return;
        if (rond && Math.hypot(Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom)) > r.width / 2 - 5) return;
        const k = nom + ' : ' + n + ' sur ' + o; mal[k] = (mal[k] || 0) + 1;
      });
    });
  };
  for (let da = -176; da <= 180; da += 4) for (let dy = -20; dy <= 20; dy += 5) { const a = (P.a.cap + da) * R; pose(c[12] + Math.sin(a) * 12000, c[13] + Math.tan(dy * R) * 12000, c[14] - Math.cos(a) * 12000); lis(); }
  const B = obst.filter(o => o[2]).map(o => o[1]), tv = Math.tan(cam.fov * R / 2), th = tv * cam.aspect, bas = Math.max(...B.map(r => r.bottom)) + 30, X = Math.max(...B.map(r => r.right)) + 60;
  for (let y = Math.min(...B.map(r => r.top)) - 60; y < bas; y += 4) for (let x = Math.min(...B.map(r => r.left)) - 60; x < X; x += 12) {
    const u = (2 * x / j.e.l - 1) * th, v = (1 - 2 * y / j.e.h) * tv, d = k => c[12 + k] + (c[k] * u + c[4 + k] * v - c[8 + k]) * 12000;
    pose(d(0), d(1), d(2)); lis(); pres();
  }
  P.cible = g0; fige.remove(); return { mal, vus, tus, loin, lus };
}

/*
 * dans la page, boucle arrêtée, en vol libre et en unités aviation. Le rond du point de chute posé au milieu des chiffres : il passe dessous, et s’efface quand l’avion se pose. La flèche du but : rien à
 * douze mètres du sol, mais elle revient piste dépassée, plus haut, ou en virage bas quand la piste est hors de l’image. L’alarme contre une étape de trois lignes ; l’ILS au-dessus du tableau ouvert, la tour
 * bavarde, en vol libre puis en mission ; les chiffres les plus longs, tableau fermé puis ouvert.
 */
async function reperes([penche, gaucher, assiste]) {
  const j = GG.sim.test.jeu(), P = j.P, H = j.H, a = P.a, tab = j.bord.tableau, cam = j.K.cam, W = document.getElementById('sim-plein'), mal = { rond: [], fleche: [], etape: [], ils: [], chiffres: [] };
  const nom = (assiste ? 'pilotage facile' : 'réaliste') + (penche ? ', en inclinant' : ', au doigt') + (gaucher ? ', gaucher' : ''), E = s => W.querySelector(s), R = s => E(s).getBoundingClientRect();
  const garde = { cible: P.cible, piste: P.piste, etape: P.etape, etapes: P.etapes, i: P.i }, avant = { hauteur: a.hauteur, y: a.y, vi: a.vi, vz: a.vz }, chute = Object.assign({}, P.visee);
  const fige = document.head.appendChild(document.createElement('style')); fige.textContent = '#sim-plein *, #sim-plein *::before, #sim-plein *::after { transition: none !important; animation: none !important; }';
  const vu = s => { for (let q = E(s); q && q !== W; q = q.parentElement) { const c = getComputedStyle(q); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity < 0.35) return false; } return true; };
  const touche = (p, q) => { const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); return w > 1 && h > 1 ? Math.round(w) + ' × ' + Math.round(h) : ''; };
  const passe = async (n, o) => { for (let i = 0; i < n; i++) { P.conseil = o && o.conseil || null; P.alarme = o && o.alarme || null; Object.assign(P.ils, { actif: !!(o && o.ils), montre: !!(o && o.ils) && !P.etape, glisse: true, loc: 0.6, pente: -0.7, nom: '04L', freq: '110,70', dme: 12300 }); j.bord.maj(0.1); H.image(0.1); H.textes(); } await new Promise(f => setTimeout(f, 0)); };
  P.assister(assiste); j.R.realiste = !assiste; j.R.inclinaison = penche; j.R.gaucher = gaucher; j.cmd.regler({ inclinaison: penche, gaucher }); tab.regler({ gaucher }); H.place();
  GG.sim.test.camera('poursuite'); a.auSol = false; tab.ouvrir(null); H.neuf(); H.el.classList.remove('titree'); for (let i = 0; i < 12; i++) j.K.maj(0.02); cam.updateMatrixWorld();
  const c = cam.matrixWorld.elements, tv = Math.tan(cam.fov * Math.PI / 360), th = tv * cam.aspect, s = GG.sim.avionJeu.sensPiste(j.m.pistes.find(q => q.id === 'nice-04r'), '04R', 300);
  const point = (x, y, d) => { const u = (2 * x / j.e.l - 1) * th, v = (1 - 2 * y / j.e.h) * tv, q = k => c[12 + k] + (c[k] * u + c[4 + k] * v - c[8 + k]) * d; return { x: q(0), y: q(1), z: q(2) }; };      /* ce qui se voit là, à d mètres */

  /* le rond */
  P.cible = Object.assign({}, garde.cible, { on: false }); P.piste = null; a.hauteur = 300; a.vz = 0; await passe(3);
  const b = R('.av-barre'), rond = E('.av-visee'); Object.assign(P.visee, { on: true, bon: true }, point((b.left + b.right) / 2, (b.top + b.bottom) / 2, 200)); await passe(30);
  if (!vu('.av-visee') || !touche(R('.av-visee svg'), R('.av-barre'))) mal.rond.push(nom + ' : pas de rond en vol, prêt à larguer');
  if (!(rond.compareDocumentPosition(E('.av-bas')) & 4) || getComputedStyle(rond).zIndex !== 'auto') mal.rond.push(nom + ' : il passe sur les chiffres');
  if (!(E('.av-cible').compareDocumentPosition(E('.av-bas')) & 4) || getComputedStyle(E('.av-cible')).zIndex !== 'auto') mal.rond.push(nom + ' : le cadre du but passe sur les chiffres');
  if (!E('.av-barre').classList.contains('dense')) mal.rond.push(nom + ' : les chiffres restent sur du verre clair');
  P.piste = { d: 500, cote: 0, aligne: true, finale: true, s }; a.hauteur = 34; a.vz = -2.5; await passe(30); if (vu('.av-visee')) mal.rond.push(nom + ' : encore là en se posant, à 34 m du sol');
  a.vz = 0; await passe(30); if (!vu('.av-visee')) mal.rond.push(nom + ' : absent en survolant la piste à plat');
  P.visee.on = false;

  /* la flèche du but : tout près et sous le bas de l’image, puis derrière */
  const f = Math.sin(a.cap * Math.PI / 180), g = -Math.cos(a.cap * Math.PI / 180), derriere = (d, h) => ({ x: a.x - f * d, y: a.y - h, z: a.z - g * d }), cote = (d, h) => { const k = Math.atan(th) + 0.2, u = Math.cos(k), v = Math.sin(k); return { x: a.x + (f * u - g * v) * d, y: a.y - h, z: a.z + (g * u + f * v) * d }; }, conseil = { id: 'glisse', txt: 'Un peu bas\u00a0: remettez un peu de gaz' };
  a.vz = -2.5;
  for (const [quoi, ou, d, h, finale, veut] of [['à douze mètres du sol, le toucher juste dessous', point(j.e.l / 2, j.e.h * 1.08, 40), 12, 12, true, false], ['piste dépassée', derriere(900, 15), -900, 15, false, true], ['remise des gaz, à 90 m', derriere(300, 90), -300, 90, true, true], ['virage bas, la piste sur le côté, hors de l’image', cote(650, 40), 650, 40, true, true]]) {
    P.cible = Object.assign({}, garde.cible, { on: true, type: 'piste', txt: 'Piste 04R', dist: Math.abs(d) }, ou); a.hauteur = h; P.piste = { d, cote: 0, aligne: true, finale, s }; await passe(8, { conseil }); const la = vu('.av-fleche') && vu('.av-fleche-d');
    if (veut ? !la : vu('.av-fleche') || vu('.av-fleche-d')) mal.fleche.push(nom + ' : ' + quoi + ', ' + (veut ? 'pas de flèche' : 'une flèche'));
    if (la && veut) ['.av-conseil', '.av-barre'].forEach(o => { ['.av-fleche svg', '.av-fleche-d'].forEach(q => { const z = document.createRange(); z.selectNodeContents(E(q)); const t = touche(q === '.av-fleche-d' ? z.getBoundingClientRect() : R(q), R(o)); if (t && vu(o)) mal.fleche.push(nom + ' : ' + quoi + ', ' + q + ' sur ' + o + ', ' + t); }); });
  }
  P.cible = Object.assign({}, garde.cible, { on: false }); P.piste = null; a.hauteur = 300; a.vz = 0;

  /* l’étape de trois lignes et l’alarme */
  P.etapes = [0, 1, 2, 3, 4]; P.i = 2; P.etape = { type: 'altitude', t: 0, d: { txt: 'Cap sur Monaco, puis retour par le large', min: 900 } }; await passe(20);
  if (!E('.av-et-3').textContent) mal.etape.push(nom + ' : l’étape n’a pas trois lignes');
  await passe(3, { alarme: 'train' }); let t = touche(R('.av-etape'), R('.av-alarme')); if (t || !vu('.av-alarme') || !vu('.av-etape')) mal.etape.push(nom + ' : ' + (t || 'pas d’alarme'));
  P.etape = garde.etape; P.etapes = garde.etapes; P.i = garde.i;

  /* le tableau ouvert, la tour qui parle longtemps, un conseil, l’ILS reçu */
  for (const libre of [true, false]) {
  P.etape = libre ? garde.etape : { type: 'atterrir', t: 0, d: { txt: 'Posez-vous', ils: true } }; if (!libre) { P.etapes = [P.etape]; P.i = 0; }
  tab.ouvrir('pilote'); H.neuf(); H.radio('Comète 512, un camion est en panne au milieu de la 22 gauche\u00a0! Glissez à droite, la 22 droite est libre, elle est à vous\u00a0!', true, 'Tour de contrôle'); await passe(16, { ils: true, conseil });
  if (!vu('.av-gs') || !vu('.av-loc') || !vu('.av-radio')) mal.ils.push(nom + (libre ? '' : ', en mission') + ' : il manque l’échelle ou la tour');
  ['.av-gs', '.av-loc'].forEach(q => {
    const B = [...E(q).children].map(e => e.getBoundingClientRect()).filter(e => e.width), k = { left: Math.min(...B.map(e => e.left)), top: Math.min(...B.map(e => e.top)), right: Math.max(...B.map(e => e.right)), bottom: Math.max(...B.map(e => e.bottom)) };
    W.querySelectorAll('.av-radio.on, .av-conseil.on, .av-etape, .av-barre, .sk-panneau, .sim-rond').forEach(e => { const c = getComputedStyle(e), t = touche(k, e.getBoundingClientRect()); if (t && c.visibility !== 'hidden' && +c.opacity > 0.35) mal.ils.push(nom + (libre ? '' : ', en mission') + ' : ' + q + ' sur ' + (e.dataset.id ? 'bouton ' + e.dataset.id : e.className) + ', ' + t); });
  });
  }
  P.etape = garde.etape; P.etapes = garde.etapes; P.i = garde.i; tab.ouvrir(null); H.neuf();

  /* les chiffres les plus longs : 322 kt, 35 000 ft, −4 850 ft/min */
  for (const ouvert of [false, true]) {
  tab.ouvrir(ouvert ? 'pilote' : null); H.neuf(); a.vi = 322 / 1.94384; a.y = 35000 / 3.28084; a.hauteur = 9000; a.vz = -4850 / 196.85; await passe(ouvert ? 12 : 3);
  const lu = E('.av-barre').textContent.replace(/\s/g, ' '); if (!/322/.test(lu) || !/35 000/.test(lu) || !/−4 850/.test(lu)) mal.chiffres.push(nom + (ouvert ? ', tableau ouvert' : '') + ' : on lit « ' + lu + ' »');
  [...E('.av-barre').children].filter(e => e.offsetWidth).forEach(e => { const z = document.createRange(); z.selectNodeContents(e); const q = z.getBoundingClientRect(), r = e.getBoundingClientRect(); if (q.left < r.left - 0.5 || q.right > r.right + 0.5) mal.chiffres.push(nom + (ouvert ? ', tableau ouvert' : '') + ' : « ' + e.textContent + ' » dépasse de sa case, ' + Math.round(q.width) + ' px pour ' + Math.round(r.width)); });
  const n = R('.av-barre'); W.querySelectorAll('[data-id^="volets"], .sim-palonnier').forEach(e => {
    const r = e.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2, t = touche(n, r); if (!t || getComputedStyle(e).visibility === 'hidden') return;
    if (e.dataset.id && Math.hypot(Math.max(n.left - x, 0, x - n.right), Math.max(n.top - y, 0, y - n.bottom)) >= r.width / 2 - 1) return;      /* un bouton rond n’a pas de coins */
    mal.chiffres.push(nom + ' : la barre touche ' + (e.dataset.id || 'le palonnier') + ', ' + t);
  });
  }
  tab.ouvrir(null); H.neuf();
  Object.assign(P, garde); Object.assign(P.visee, chute); Object.assign(a, avant); P.conseil = P.alarme = null; await passe(16); fige.remove(); return mal;
}

(async () => {
  const debut = Date.now();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  p.setDefaultTimeout(120000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { failures++; console.log('  FAIL console: ' + m.text().slice(0, 300)); } });
  await p.route(/open-meteo\.com/, r => r.abort());
  const doigt = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: 0, radiusX: 8, radiusY: 8, force: 1 })) });
  const tape = async (sel, n, pause) => { const b = await p.locator(sel).first().boundingBox(), q = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; for (let i = 0; i < n; i++) { await doigt('touchStart', [q]); await attends(35); await doigt('touchEnd', []); await attends(pause || 70); } };
  const bouton = id => '.sim-cmd [data-id="' + id + '"]';
  const remet = () => p.evaluate(() => { GG.sim.test.jeu().H.neuf(); Object.assign(window.GUET, { vus: [], bas: 0, tremble: 0, bulle: 0 }); });
  const guet = () => p.evaluate(() => Object.assign({}, window.GUET));
  const image = async nom => { if (process.env.GG_CAPTURES) await p.screenshot({ path: path.join(process.env.GG_CAPTURES, 'msg-' + nom + '.png') }); };

  await p.goto(URL);
  await p.evaluate(() => localStorage.setItem('gg-avion', JSON.stringify({ m: { envol: { e: 3 }, tour: { e: 3 } }, reglages: { qualite: 'eco', commande: 'doigt', unites: 'aviation' }, libre: {}, vus: {} })));
  await p.click('.game-tile[data-g="avion"]'); await p.waitForSelector('.az-onglets');
  /* en vol libre au-dessus de Nice, sans passer par le menu : aucune consigne de mission, rien de l’Europe à télécharger */
  await p.evaluate(async () => {
    const donnees = await GG.sim.charge.jeu('avion', {}), mission = { libre: true, id: 'libre', nom: 'Vol libre', lieu: 'En vol, baie des Anges', avion: 'comete', depart: { x: 3600, y: 450, z: 600, cap: 35 }, heure: 18.75, meteo: { nuages: 0.2, vent: { de: 60, force: 3, rafales: 0 } } };
    await GG.sim.avionJeu.lancer({ mission, donnees, accord: 'ok', reglages: { qualite: 'eco', commande: 'doigt', unites: 'aviation', assistance: 'assiste', inclinaison: false, sensibilite: 1, essaiFait: true, vibrations: false }, noter: () => ({ etoiles: 0, gagnees: 0 }), regler: () => {}, surFin: () => {} });
  });
  await p.waitForFunction(() => window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat());
  /* une image dessinée, puis plus de 3D : seuls les boutons et les textes nous intéressent */
  await p.evaluate(() => { GG.sim.test.avancer(3, true); const j = GG.sim.test.jeu(); j.dessiner(1 / 30); j.e.renderer.render = function () {}; });
  await p.evaluate(guetteur);

  let g, q;
  if (process.env.GG_SEUL !== 'place') {
  console.log('--- Marteler chaque bouton ---');
  await remet(); await tape(bouton('volets+'), 9); g = await guet(); await image('volets');
  check('neuf appuis sur Volets, trop vite : un seul message, une seule fois', g.vus.length === 1 && /Trop vite/.test(g.vus[0]) && g.lignes === 1, g);
  check('… tout en haut : jamais au milieu de l’image', g.bas > 0 && g.bas < 0.26, g.bas);
  check('… et c’est le bouton qui dit non, à chaque fois', g.tremble >= 8, g.tremble);
  q = await p.evaluate(() => ({ cran: GG.sim.test.jeu().P.cran, pale: document.querySelector('.sim-cmd [data-id="volets+"]').classList.contains('bute'), dit: document.querySelector('.sim-cmd [data-id="volets+"]').getAttribute('aria-disabled') }));
  check('… le bouton est pâle, et les volets n’ont pas bougé', q.cran === 0 && q.pale && q.dit === 'true', q);
  for (const vue of ['poursuite', 'pilote', 'aile', 'tour']) {
    await p.evaluate(v => GG.sim.test.camera(v), vue); await attends(250);
    const l = await p.evaluate(() => [...document.querySelectorAll('.sim-cmd .sim-rond')].filter(b => b.getBoundingClientRect().width && getComputedStyle(b).visibility !== 'hidden' && !/pause|camera/.test(b.dataset.id)).map(b => b.dataset.id));
    for (const id of l) {
      await remet(); await tape(bouton(id), 7, 45); g = await guet();
      const pire = Math.max(0, ...Object.values(g.vus.reduce((o, t) => { o[t] = (o[t] || 0) + 1; return o; }, {})));
      if (pire > 1 || g.lignes > 1 || g.bas > 0.36) check(vue + ', ' + id + ' martelé', false, g);
    }
    check('vue « ' + vue + ' » : ' + l.length + ' boutons martelés, jamais deux fois le même message, jamais deux lignes, rien au milieu', l.length > 3, l);
  }
  await p.evaluate(() => GG.sim.test.camera('poursuite')); await attends(250); await remet(); await tape(bouton('camera'), 7, 45); g = await guet();
  q = await p.evaluate(() => ({ vue: GG.sim.test.camera(), dit: document.querySelector('.av-toasts').textContent }));
  check('changer de vue sept fois : à la fin, le nom est celui de la vue', { poursuite: 'Poursuite', pilote: 'Poste de pilotage', aile: 'Sur l’aile', tour: 'Passage' }[q.vue] === q.dit && g.vus.length === 7, Object.assign(q, g));

  console.log('--- Les volets, au bout de leur course ---');
  /* une vitesse à volets, tenue ; presque pleins gaz, pour que le copilote ne les sorte pas de lui-même avant le doigt */
  await p.evaluate(() => { GG.sim.test.camera('poursuite'); const vol = GG.sim.vol.AVIONS.comete.vitesses.vfe * 0.9; GG.sim.test.commander((dt, P, k) => { const f = vol / Math.max(1, P.a.vi); P.a.v.x *= f; P.a.v.y *= f; P.a.v.z *= f; k.gaz = 0.92; return k; }); });
  await p.waitForFunction(() => !GG.sim.test.jeu().P.tropVite()); await attends(300); await remet();
  for (let i = 0; i < 7 && await p.evaluate(() => GG.sim.test.jeu().P.cran < GG.sim.test.jeu().P.nCrans); i++) await tape(bouton('volets+'), 1, 160);
  g = await guet(); check('à la bonne vitesse, les volets sortent cran par cran, sans un mot', !g.vus.some(t => /Trop vite|fond/.test(t)), g);
  await remet(); await tape(bouton('volets+'), 8); g = await guet();
  check('volets au maximum : le message vient une fois, pas huit', g.vus.filter(t => /à fond/.test(t)).length === 1 && g.lignes === 1 && g.bas < 0.26, g);
  await tape(bouton('volets-'), 1, 200);
  check('un cran rentré : le refus s’efface aussitôt', !(await p.evaluate(() => /à fond/.test(GUET.t || ''))), await guet());

  console.log('--- Le tableau de commandes parle au même endroit ---');
  await p.evaluate(() => { GG.sim.test.commander(null); GG.sim.test.console('pilote'); }); await attends(700); await remet();
  await tape('.sk-corps button[aria-label^="Altitude"]', 7); g = await guet(); await image('tableau');
  check('pilote automatique arrêté : « Engagez d’abord… » une fois, en haut, sans bulle au milieu', g.vus.filter(t => /Engagez/.test(t)).length === 1 && g.lignes === 1 && g.bulle === 0 && g.bas < 0.2, g);
  await p.evaluate(() => GG.sim.test.console(null)); await attends(400);

  console.log('--- Le pilote automatique a les commandes ---');
  const engage = v => p.evaluate(v => { const P = GG.sim.test.jeu().P; P.pilote.engager(v, P.a); return P.pilote.etat.engage; }, v), repris = [];
  await engage(true); await attends(600); await remet();
  q = await p.evaluate(() => ({ train: GG.sim.test.jeu().P.c.train, cran: GG.sim.test.jeu().P.cran, pales: ['train', 'volets+', 'volets-', 'aerofreins'].filter(i => document.querySelector('.sim-cmd [data-id="' + i + '"]').classList.contains('bute')).length }));
  await tape(bouton('train'), 5); await tape(bouton('volets+'), 5); g = await guet();
  check('train et volets martelés pendant qu’il vole : « Le pilote automatique s’en charge », une fois, et les boutons sont pâles', g.vus.length === 1 && /s’en charge/.test(g.vus[0]) && g.lignes === 1 && q.pales === 4 && g.tremble >= 9 && await p.evaluate(q => GG.sim.test.jeu().P.c.train === q.train, q), Object.assign(q, g));
  await remet();
  for (let i = 0; i < 2; i++) {
    if (i) { await engage(true); await attends(1500); }
    const avant = await p.evaluate(() => GG.sim.test.jeu().P.pilote.etat.engage);
    await p.evaluate(() => GG.sim.test.commander((dt, P, k) => Object.assign({}, k, { tangage: 0.8 }))); await attends(900); await p.evaluate(() => GG.sim.test.commander(null)); await attends(400);
    repris.push([avant, await p.evaluate(() => GG.sim.test.jeu().P.pilote.etat.engage)]); await attends(1500);
  }
  g = await guet(); check('reprendre la main deux fois en quelques secondes : c’est dit les deux fois', g.vus.filter(t => /repris les commandes/.test(t)).length === 2 && repris.every(r => r[0] && !r[1]), { repris, g });

  console.log('--- Au sol ---');
  await p.evaluate(() => { const P = GG.sim.test.jeu().P; P.c.train = true; window.__pas = P.pas; const pas = P.pas; P.pas = function () { P.a.auSol = true; const r = pas.apply(P, arguments); P.a.auSol = true; return r; }; }); await attends(500); await remet();
  await tape(bouton('train'), 8); g = await guet(); q = await p.evaluate(() => document.querySelector('.sim-cmd [data-id="train"]').classList.contains('bute'));
  check('au sol, le train refuse : une fois, le bouton est pâle et dit non à chaque appui', g.vus.filter(t => /reste sorti/.test(t)).length === 1 && g.lignes === 1 && q && g.tremble >= 7, Object.assign({ pale: q }, g));
  await attends(700); await remet(); for (const v of ['pilote', 'poursuite', 'pilote', 'poursuite']) { await p.evaluate(v => GG.sim.test.camera(v), v); await attends(400); }
  g = await guet(); check('le bouton revient à l’écran : il ne redit pas non tout seul', g.tremble === 0, g.tremble);
  await p.evaluate(() => document.querySelector('.sim-cmd [data-id="train"]').classList.add('pret')); await attends(500); await p.evaluate(() => document.querySelector('.sim-cmd [data-id="train"]').classList.remove('pret')); await attends(500);
  g = await guet(); check('le bouton a brillé (à point) : il ne dit pas non ensuite', g.tremble === 0, g.tremble);
  await p.evaluate(() => { GG.sim.test.jeu().P.pas = window.__pas; });

  }
  console.log('--- Qui passe avant qui ---');
  await p.evaluate(() => { const j = GG.sim.test.jeu(); j.e.boucle(() => {}); window.__vol = j.P.pas; j.P.pas = function () {}; }); await attends(200);
  const r = await p.evaluate(regles);
  check('douze secondes à insister : un message, puis plus rien ; il revient quand on a laissé passer du temps', r.insiste.length === 3 && /^0 Volets/.test(r.insiste[0]) && /—/.test(r.insiste[1]) && parseFloat(r.insiste[1]) < 3.5 && /^19.5 Volets/.test(r.insiste[2]), r.insiste);
  check('deux nouvelles de suite : chacune a le temps d’être lue', /^0 Chrono/.test(r.deux[0]) && /^1\.[1-3] \+100/.test(r.deux[1]) && /—/.test(r.deux[2]), r.deux);
  check('une mauvaise nouvelle passe tout de suite, un refus ne la chasse pas, la suivante attend son tour', /^0\.2 Pneu/.test(r.grave[1]) && /^2\.[2-4] Remise/.test(r.grave[2]) && r.grave.some(t => /^3\.5 Volets/.test(t)) && r.grave.filter(t => /Volets/.test(t)).length === 1, r.grave);
  check('dans la file, la mauvaise nouvelle garde sa place', /Choc/.test(r.attente[0]) && /gouvernes/.test(r.attente[1]) && !r.attente.some(t => /Chrono/.test(t)), r.attente);
  check('les vues : le dernier nom, toujours', r.vues.filter(t => !/—/.test(t)).length === 6 && /Sur l’aile/.test(r.vues[5]), r.vues);
  check('la commande obéit : son refus s’efface, une mauvaise nouvelle reste', r.obei[0] && !r.obei[1] && /Pneu/.test(r.obei[2]), r.obei);
  check('une réponse chassée avant d’avoir été lue revient au prochain appui, une fois', r.chasse.filter(t => /Soutes/.test(t)).length === 2 && /^1\.8 Soutes/.test(r.chasse[2]) && /—/.test(r.chasse[3]), r.chasse);
  check('… chassée par le nom d’une vue : pareil', r.vue.filter(t => /volets/.test(t)).length === 2 && /^2 Trop/.test(r.vue[2]) && /—/.test(r.vue[3]) && r.vue.length === 4, r.vue);
  check('deux boutons refusés, martelés l’un après l’autre : chaque raison se lit, puis plus rien', r.alterne.length === 4 && r.alterne.filter(t => /Volets/.test(t)).length === 2 && r.alterne.filter(t => /train/.test(t)).length === 1 && /—/.test(r.alterne[3]), r.alterne);
  check('ce que fait le copilote attend son tour, et n’est pas dit deux fois de suite', /Plein/.test(r.aide[0]) && /^1\.[1-3] Le copilote/.test(r.aide[1]) && r.aide.filter(t => /copilote/.test(t)).length === 1, r.aide);
  check('le geste confirmé remplace la question', /fermé$/.test(r.confirme), r.confirme);
  check('… même quand elle attendait dans la file', r.file.length === 2 && /Choc/.test(r.file[0]) && !r.file[1], r.file);
  check('une pause ne mange pas la mauvaise nouvelle qui attendait', /Choc/.test(r.pause[0]) && /Pneu/.test(r.pause[1]) && r.pause.length === 3, r.pause);
  check('une autre commande obéit : ce refus-là reste ; un texte devenu faux s’en va, le suivant passe', /train/.test(r.autre[0]) && !r.autre[1] && r.faux === 'Chrono lancé', { a: r.autre, f: r.faux });
  await p.evaluate(() => { const H = GG.sim.test.jeu().H; H.neuf(); H.toast('Plus aucun moteur', 'mal'); H.tait(/moteur/); }); await attends(600);
  check('un message parti ne reste pas dans la page : VoiceOver ne le lit plus', await p.evaluate(() => document.querySelector('.av-toasts').textContent) === '', await p.evaluate(() => document.querySelector('.av-toasts').textContent));
  check('reprendre la main se dit à chaque fois', r.main.filter(t => /repris/.test(t)).length === 2, r.main);
  check('un texte vide n’affiche rien', r.vide === '', r.vide);

  console.log('--- Sa place, à trois tailles ---');
  for (const [l, h] of [[844, 390], [667, 331], [568, 320]]) {
    await p.setViewportSize({ width: l, height: h }); await p.waitForFunction(x => GG.sim.test.jeu().e.l === x, l); await attends(300);
    q = { mal: [], bas: 0 };
    for (const [penche, gaucher] of [[false, false], [true, false], [false, true], [true, true]]) {
      const r = await p.evaluate(place, [[['Trop vite pour les volets\u00a0: ralentissez', 'refus'], ['Les gouvernes ne suffisent plus\u00a0: à vous', 'mal'], ['Robinet de carburant du moteur 2\u00a0: touchez encore', 'long']].concat(penche || gaucher ? [] : [['Pneu éclaté', 'mal']]), penche, gaucher]);
      q.bas = Math.max(q.bas, r.bas); q.mal.push(...r.mal.map(x => (penche ? 'en inclinant' : 'au doigt') + (gaucher ? ', gaucher : ' : ' : ') + x));
    }
    check(l + ' × ' + h + ' : au doigt et en inclinant, droitier et gaucher, dehors et au poste, au sol et en vol, avec conseil, radio, alarme, tableau : il ne couvre rien, ne sort pas, reste en haut (au plus bas ' + q.bas + ' %)', !q.mal.length, q.mal.slice(0, 8));
  }
  console.log('--- L’échelle de pente, à côté du reste ---');
  for (const panne of [false, true]) {
    /* un moteur en feu : quatre secondes de vol, et le bandeau rouge le dit */
    if (panne) await p.evaluate(() => { const j = GG.sim.test.jeu(), rien = j.P.pas; j.P.pas = window.__vol; GG.sim.test.panne('feu', { moteur: 1 }); GG.sim.test.avancer(4, true); j.P.pas = rien; });
    for (const [l, h, cote, bas] of [[956, 440, 62, 21], [844, 390, 47, 21], [812, 327, 44, 21], [667, 375, 0, 0], [667, 331, 0, 0], [568, 320, 0, 0]]) {      /* 956, 844, 812 : avec les marges de l’encoche ; 812 × 327, l’iPhone X et les mini dans Safari */
      await p.evaluate(([c, b]) => { const s = document.getElementById('sim-plein').style; s.setProperty('--sa-g', c + 'px'); s.setProperty('--sa-d', c + 'px'); s.setProperty('--sa-b', b + 'px'); }, [cote, bas]);
      await p.setViewportSize({ width: l, height: h }); await p.waitForFunction(x => GG.sim.test.jeu().e.l === x[0] && GG.sim.test.jeu().e.h === x[1], [l, h]); await attends(300);
      q = { mal: [], n: 0, radio: [] };
      for (const assiste of [true, false]) for (const penche of [true, false]) for (const gaucher of [false, true]) { const r = await p.evaluate(pente, [penche, gaucher, assiste, panne]); q.n += r.n; q.mal.push(...r.mal); q.radio.push(...r.radio); }
      check(l + ' × ' + h + (panne ? ', moteur en feu' : '') + ' : rien ne couvre l’échelle de pente, ni le bandeau de panne, ni le conseil, ni un bouton', !q.mal.length && q.n === 16, [q.n, q.mal.slice(0, 8)]);
      /* vent de gauche : la piste arrive à droite, l’échelle lui laisse la place. Le gaucher en panne n’a pas d’autre côté libre ; ni les petits écrans avec le bandeau de panne, ni un écran de moins de 330 points de haut avec le palonnier, où l’échelle monte à hauteur du compas */
      { const d = { mal: [], n: 0, radio: [] }; for (const assiste of [true, false]) for (const penche of [true, false]) for (const gaucher of panne ? [false] : [false, true]) { const r = await p.evaluate(pente, [penche, gaucher, assiste, panne, 12, panne && l < 812 || h < 330 && !assiste && !penche]); d.n += r.n; d.mal.push(...r.mal); d.radio.push(...r.radio); }
        check(l + ' × ' + h + (panne ? ', moteur en feu' : '') + ', vent de gauche : l’échelle passe de l’autre côté de la piste, sans rien qui la couvre', !d.mal.length && d.n === (panne ? 8 : 16), [d.n, d.mal.slice(0, 8)]);
        if (l >= 812) check(l + ' × ' + h + (panne ? ', moteur en feu' : '') + ', vent de gauche : la tour ne passe toujours sur aucune des deux échelles', !d.radio.length, d.radio.slice(0, 8)); }
      if (l >= 812) check(l + ' × ' + h + (panne ? ', moteur en feu' : '') + ' : la plus longue phrase de la tour ne passe sur aucune des deux échelles', !q.radio.length, q.radio.slice(0, 8));
      else if (process.env.GG_BAVARD) console.log('      ' + l + ' × ' + h + (panne ? ', moteur en feu' : '') + ', la tour : ' + (q.radio.join(' ; ') || 'rien'));      /* 667 et 568 px : trop étroits */
      if (!panne) {
        q = {}; for (const assiste of [true, false]) for (const penche of [true, false]) for (const gaucher of [false, true]) { const r = await p.evaluate(reperes, [penche, gaucher, assiste]); Object.keys(r).forEach(k => { (q[k] = q[k] || []).push(...r[k]); }); }
        [['rond', 'le rond du point de chute passe sous les chiffres, et s’efface quand l’avion se pose'], ['fleche', 'près du sol, plus de flèche vers la piste ; piste dépassée, elle est là, à côté du conseil et des chiffres'], ['etape', 'le bandeau d’alarme ne passe pas sur une étape de trois lignes'],
          ['ils', 'tableau ouvert, la tour bavarde : rien ne couvre les deux échelles de l’ILS'], ['chiffres', '« 322 kt », « 35 000 ft », « −4 850 ft/min » tiennent dans leur case, et la barre ne touche ni les volets ni le palonnier']].forEach(([k, t]) => {
          check(l + ' × ' + h + ' : ' + t, !q[k].length, [q[k].length, q[k].slice(0, 6)]);
        });
      }
      if (!panne && l >= 812) {
        q = []; for (const vue of ['poursuite', 'pilote']) for (const tour of [false, true]) for (const gaucher of [false, true]) { const r = await p.evaluate(titres, [vue, tour, gaucher]); if (r[0] !== 35) q.push(r[0] + ' titres'); q.push(...r[1]); }
        check(l + ' × ' + h + ' : le titre de chacune des 33 missions, et celui d’un long voyage, se lit entre les boutons, dehors et au poste, que la tour parle ou non', !q.length, [q.length, q.slice(0, 8)]);
      }
      if (panne) await image('pente-' + l + '-' + h);
      if (!panne || l < 600) continue;
      q = { mal: {}, vus: [0, 0], tus: 0, loin: 0, lus: 0 };
      for (const vue of ['poursuite', 'pilote']) for (const gaucher of [false, true]) { const r = await p.evaluate(but, [gaucher, vue]); Object.assign(q.mal, r.mal); q.vus = q.vus.map((n, i) => n + r.vus[i]); q.tus += r.tus; q.lus += r.lus; q.loin = Math.max(q.loin, Math.round(r.loin)); }
      check(l + ' × ' + h + ', moteur en feu : le but peut être n’importe où, son étiquette et sa flèche ne passent ni sur le bandeau de panne, ni sur les touches de l’aile (' + q.vus.join(' et ') + ' fois lues)', !Object.keys(q.mal).length && q.vus[0] > 100 && q.vus[1] > 1000, q);
      check(l + ' × ' + h + ' : tout contre les touches « Volets », le but garde son nom, à côté de son cadre', q.tus < q.lus / 50 && q.lus > 200 && q.loin < 12, [q.tus, q.lus, q.loin]);
      for (const gaucher of [false, true]) { const s = await p.evaluate(immobile, [gaucher]); check(l + ' × ' + h + (gaucher ? ', gaucher' : '') + ' : l’avion et son but immobiles, le nom de la piste et l’échelle de pente aussi', !s.texte && !s.echelle && s.n > 1000, s); }
    }
  }
  await browser.close();
  console.log(failures ? failures + ' ÉCHEC(S)' : '\nMessages de l’avion OK en ' + Math.round((Date.now() - debut) / 1000) + ' s.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
