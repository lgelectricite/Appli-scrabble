/*
 * Se poser sans casser l'avion (demande du joueur du 29/12/2026 : « impossible d'atterrir sans casser l'avion, c'est trop sensible »).
 *
 *   node tests/test_atterrissage.js        une trentaine de secondes
 *
 * Le joueur simulé de tests/test_inclinaison.js sait déjà voler : bonne vitesse, bonne pente, arrondi à la bonne hauteur. Il se posait dix-sept fois sur vingt, et
 * n'a rien vu venir. Ceux-ci sont maladroits : ils arrivent trop vite, trop haut ou trop court, arrondissent trop tôt, trop tard, trop fort, ou pas du tout,
 * toujours au téléphone incliné, avec le vrai modèle de vol.
 */
'use strict';
const T = require('./test_inclinaison.js'), V = T.V;
const RAD = Math.PI / 180, DEG = 180 / Math.PI, DT = 1 / 60;
const borne = (x, a, b) => x < a ? a : x > b ? b : x, ecart = d => ((d % 360) + 540) % 360 - 180, f = T.f;
const arrondi = (a, oui) => V.arrondi ? V.arrondi(a, oui) : a;
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}

/* la piste de chaque avion, et son repère : le = mètres après le seuil, tr = à droite de l'axe */
const M = T.monde(), GROS = { pelican: 1, comete: 1, zenith: 1 }, VISE = { cigale: 110, mistral: 110, pelican: 180, comete: 300, zenith: 380 };
function pisteDe(id) {
  const p = M.pistes.find(q => q.id === (GROS[id] ? 'nice-04r' : 'cannes-17')), D = GROS[id] ? p.a : p.b, F = GROS[id] ? p.b : p.a, lg = Math.hypot(F.x - D.x, F.z - D.z), ux = (F.x - D.x) / lg, uz = (F.z - D.z) / lg;
  return { D, lg, ux, uz, cap: Math.atan2(ux, -uz) * DEG, hRep: V.preparer(id).hRepos, le: a => (a.x - D.x) * ux + (a.z - D.z) * uz, tr: a => -(a.x - D.x) * uz + (a.z - D.z) * ux };
}
const terre = () => ({ sol: M.ph.sol, vent: M.ph.vent, pistes: M.pistes });

/* ================================================================== des joueurs maladroits */

/* niveau : 0 = premier vol, 1 = quelques vols */
function maladroit(id, mode, graine, niveau, aide) {
  const H = T.hasard(graine * 104729 + 7), u = (a, b) => a + (b - a) * H(), P = V.AVIONS[id], p = pisteDe(id), large = [1, 0.6][niveau];
  const J = {
    vit: P.vitesses.vref * (1 + large * u(-0.05, 0.35)), pente: -3 + large * u(-2.2, 0.8), vise: VISE[id] + large * u(-150, 300),
    hf: { zenith: 24, comete: 14, pelican: 8, mistral: 5.5, cigale: 4.5 }[id] * (1 + large * u(-0.8, 1.2)), degres: u(3, 12) * (1 + 0.3 * large * H.g()), retard: [0.35, 0.28][niveau], sans: H() < [0.25, 0.08][niveau],
    gain: [1.5, 1.2][niveau] * u(0.7, 1.3), gaz: u(0, 1), volets: niveau === 0 && H() < 0.3 ? 0.5 : 1
  };
  const loin = GROS[id] ? 3600 : 1700, cote = large * u(-90, 90), j = T.joueur(T.chainePiece(id, mode), graine);
  const a = arrondi(V.creer(id, { x: p.D.x - p.ux * loin - p.uz * cote, z: p.D.z - p.uz * loin + p.ux * cote, y: p.D.y + p.hRep + (loin + J.vise) * Math.tan(-J.pente * RAD), cap: p.cap + large * u(-5, 5), vitesse: J.vit, pente: J.pente, volets: J.volets, train: true, assistance: mode, graine }), aide);
  const m = terre(), c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: J.volets, train: true }, s = T.neuve(), mem = [];
  let ig = a.gaz, prise = null, vu, cr = 0, ct = 0, tM = 0, choc = 0, touche = false;
  for (let t = 0; t < 120; t += DT) {
    /* il voit avec un tiers de seconde de retard, et décide cinq fois par seconde */
    mem.push({ t, h: a.hauteur, vz: a.vz, x: a.x, z: a.z, y: a.y, roulis: a.roulis, route: a.route, cap: a.cap, vi: a.vi, q: a.w.x * DEG, p: -a.w.z * DEG, wy: a.w.y, pente: a.pente });
    while (mem.length > 1 && mem[1].t <= t - J.retard) mem.shift();
    vu = mem[0];
    const tr = p.tr(vu), d = J.vise - p.le(vu), assiste = mode === 'assiste';
    if (t >= tM) {
      tM = t + 0.2;
      if (a.auSol) { cr = borne(-vu.roulis * 0.5, -6, 6); ct = 0; }
      else {
        let phi = borne((borne(-tr * 0.05, -14, 14) - ecart(vu.route - p.cap)) * 1.2, -18, 18); if (Math.abs(phi) < 1.5) phi = 0;
        cr = borne((phi - vu.roulis) * (assiste ? 0.9 : 0.55) * J.gain + (assiste ? vu.roulis * 0.9 : -0.35 * vu.p), -18, 18);
        if (vu.h < J.hf && !J.sans) {
          /* l'arrondi du débutant : il tire « au jugé », puis corrige ce qu'il voit : s'il remonte, il rend la main ; s'il s'enfonce, il tire plus */
          if (prise === null) prise = J.degres;
          ct = vu.vz > 0.3 ? -2 * J.gain : vu.vz > -0.8 ? prise * 0.3 : vu.vz < -2.5 && vu.h < 5 ? prise * 1.4 : prise;
        } else {
          const gC = d < 60 ? J.pente : borne(-Math.atan2(vu.y - p.hRep - p.D.y, Math.max(60, d)) * DEG, -9, 1);
          ct = borne((gC - vu.pente) * (assiste ? 1.6 : 2.2) * J.gain - (assiste ? 0 : vu.q), -9, 9) + (assiste ? gC * 0.9 : 0);
        }
      }
    }
    if (a.auSol || touche && vu.h < 1) { c.gaz = 0; c.freins = a.auSol ? 0.6 : 0; c.lacet = assiste ? 0 : borne(-(ecart(vu.cap - p.cap) + borne(tr * 1.2, -5, 5)) * 0.05 + vu.wy * 0.5, -1, 1); }
    else { const ev = J.vit - vu.vi; ig = borne(ig + ev * 0.006 * DT, 0, 1); c.gaz = vu.h < J.hf * (0.5 + J.gaz) ? 0 : borne(ig + ev * 0.015, 0, 1); c.lacet = 0; }
    j.vise(cr, ct); j.image(DT, s); c.roulis = s.roulis; c.tangage = s.tangage;
    V.pas(a, c, m, DT);
    while (a.evenements.length) { const e = a.evenements.shift(); if (e.t === 'touche') { touche = true; choc = Math.max(choc, e.vz); } else if (e.t === 'casse' && e.vz) choc = Math.max(choc, e.vz); }
    if (a.casse || a.auSol && a.vsol < 1) break;
  }
  return { ok: !a.casse && touche, casse: a.casse, choc };
}
/* finir trop court, trop long ou à côté, c'est mal viser, pas mal se poser : la mer, le bois ne comptent pas ici */
const AILLEURS = /mer|eau|arbres/;
function volee(id, mode, niveau, n, aide) {
  const l = []; for (let g = 1; g <= n; g++) l.push(maladroit(id, mode, g, niveau, aide));
  const poses = l.filter(r => !(r.casse && AILLEURS.test(r.casse))), causes = {}; poses.forEach(r => { if (r.casse) causes[r.casse] = (causes[r.casse] || 0) + 1; });
  return { n: poses.length, casses: poses.filter(r => r.casse).length, choc: T.quantile(poses.map(r => r.choc), 0.5), causes: Object.keys(causes).map(k => causes[k] + ' × ' + k).join(', ') };
}

/* ================================================================== la largeur du bon geste */

/* une finale à trois degrés bien tenue ; à la hauteur h, gaz coupés et téléphone tenu à d degrés, sans plus rien corriger. Rend la vitesse du toucher, 99 si l'avion casse */
function geste(id, h, d, o) {
  o = o || {};
  const P = V.AVIONS[id], p = pisteDe(id), ch = T.chainePiece(id, 'realiste'), x = d ? Math.sign(d) * ordre(ch, Math.abs(d)) : 0, loin = 100;
  const a = arrondi(V.creer(id, { x: p.D.x - p.ux * loin, z: p.D.z - p.uz * loin, y: p.D.y + p.hRep + Math.max(h + 15, (loin + VISE[id]) * Math.tan(3 * RAD) + 30), cap: p.cap, vitesse: P.vitesses.vref * (o.vite || 1.05), pente: -3, volets: 1, train: true, assistance: 'realiste', graine: 3 }), o.aide !== false);
  const m = terre(), c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: 1, train: true }; let tire = false, vz = 0, tp = null;
  for (let t = 0; t < 60; t += DT) {
    const tr = p.tr(a), phi = borne(borne(-tr * 0.05, -6, 6) - ecart(a.route - p.cap), -8, 8);
    if (a.hauteur < h) tire = true;
    if (tp !== null) { c.tangage = 0; c.gaz = 0; c.freins = 0.5; } else if (tire) { c.tangage = x; if (!o.gaz) c.gaz = 0; } else c.tangage = borne((-3 - a.pente) * 0.25 - a.w.x * DEG * 0.12, -0.4, 0.4);
    c.roulis = borne(((a.auSol ? 0 : phi) - a.roulis) * 0.05, -0.4, 0.4); c.lacet = a.auSol ? borne(-(ecart(a.cap - p.cap) + borne(tr * 1.2, -5, 5)) * 0.05 + a.w.y * 0.5, -1, 1) : 0;
    V.pas(a, c, m, DT);
    while (a.evenements.length) { const e = a.evenements.shift(); if (e.t === 'touche') { vz = Math.max(vz, e.vz); if (tp === null) tp = t; } }
    if (a.casse || tp !== null && t > tp + 6) break;
  }
  return a.casse ? 99 : tp === null ? 98 : vz;
}
function ordre(ch, d) { let a = 0, b = 1; for (let i = 0; i < 30; i++) { const x = (a + b) / 2; if (ch.degres(x, 'tangage') < d) a = x; else b = x; } return (a + b) / 2; }

/* ================================================================== */
if (require.main === module) {
  const t0 = Date.now(), IDS = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'];
  const plat = o => ({ sol: () => Object.assign({ y: 0, nx: 0, ny: 1, nz: 0, type: 'piste', piste: 'x' }, o), vent: null });
  const voler = (a, m, T2, fn) => { const c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: a.volets, train: a.train > 0.5 }, ev = []; for (let t = 0; t < T2; t += DT) { if (fn(a, c, t) === false) break; V.pas(a, c, m, DT); while (a.evenements.length) ev.push(a.evenements.shift()); } return ev; };

  console.log('--- « Réaliste » : des joueurs maladroits se posent sans casser l’avion ---');
  IDS.forEach(id => {
    const l = [0, 1].map(nv => volee(id, 'realiste', nv, 14, true)), n = l[0].n + l[1].n, k = l[0].casses + l[1].casses;
    check(V.AVIONS[id].nom + ' : au plus trois casses sur ' + n + ' arrivées sur la piste', n >= 20 && k <= 3, k + ' casse' + (k > 1 ? 's' : '') + ', toucher médian ' + f(l[0].choc) + ' puis ' + f(l[1].choc) + ' m/s' + (k ? ' : ' + l.map(r => r.causes).filter(Boolean).join(', ') : ''));
  });
  { const l = volee('comete', 'realiste', 0, 14, false), r = volee('comete', 'realiste', 0, 14, true); check('… et c’est bien l’aide qui les pose : sans elle, la Comète touche deux fois plus fort', l.choc > r.choc * 2, f(l.choc) + ' m/s contre ' + f(r.choc)); }

  console.log('--- Le bon geste est large ---');
  [['comete', [25, 15, 8], 13], ['zenith', [30, 18, 10], 12], ['pelican', [15, 8], 12], ['cigale', [8, 4], 14], ['mistral', [8, 4], 14]].forEach(([id, hs, dmax]) => {
    const l = []; hs.forEach(h => { for (let d = 0; d <= dmax; d += dmax / 4) l.push([h, d, geste(id, h, d)]); });
    const pire = l.reduce((a, b) => b[2] > a[2] ? b : a);
    check(V.AVIONS[id].nom + ' : de zéro à ' + dmax + '° de téléphone, l’avion se pose entier, sans choc', pire[2] < 3.8, 'au pire ' + f(pire[2]) + ' m/s, à ' + f(pire[1], 0) + '° dès ' + pire[0] + ' m');
  });
  { const l = [0, 3, 6, 9, 12].map(d => geste('comete', 15, d)), seul = l[0], beau = Math.min.apply(null, l.slice(1)); check('le joueur compte encore : un bel arrondi est bien plus doux que l’aide seule', seul > 1.5 && beau < seul * 0.7, f(seul, 2) + ' m/s sans rien faire, ' + f(beau, 2) + ' au mieux'); }
  { const v = geste('comete', 15, -8), v0 = geste('comete', 15, 0); check('… et qui pousse descend : l’aide ne retient pas l’avion contre la main', v > v0 + 1.2, f(v0, 1) + ' m/s sans toucher, ' + (v > 90 ? 'cassé' : f(v, 1) + ' m/s') + ' en poussant de 8°'); }

  {
    /* gaz oubliés au réglage de la finale, et main tenue sans plus rien corriger : l’aide ne fait ni décrocher l’avion, ni remonter puis retomber (relecture du 29/12/2026) */
    const l = []; [['comete', [25, 15], [6, 9]], ['zenith', [30, 15], [5, 8]]].forEach(([id, hs, ds]) => hs.forEach(h => ds.forEach(d => l.push([id, h, d, geste(id, h, d, { gaz: true })])))); const pire = l.reduce((a, b) => b[3] > a[3] ? b : a);
    check('avions de ligne, gaz oubliés au réglage de la finale, téléphone tenu de 5 à 9° : entiers', pire[3] < 7, 'au pire ' + (pire[3] > 90 ? 'cassé' : f(pire[3]) + ' m/s') + ', ' + pire.slice(0, 3).join(' '));
    const tenu = (id, h, main, vite, pente) => { const P = V.AVIONS[id], a = arrondi(V.creer(id, { y: V.preparer(id).hRepos + h + 20, vitesse: P.vitesses.vref * vite, pente, volets: 1, train: true, assistance: 'realiste', graine: 1 }), true); let tire = false; return voler(a, plat(), 30, (b, c) => { if (b.hauteur < h) tire = true; if (tire) c.gaz = 0.34; c.tangage = tire ? main : borne((pente - b.pente) * 0.25 - b.w.x * DEG * 0.12, -0.4, 0.4); return !b.casse && !b.auSol; }).some(e => e.t === 'decroche') ? id + ' dès ' + h + ' m, main ' + main + ', ' + vite + ' × vref, ' + pente + '°' : ''; };
    const m = []; ['comete', 'zenith'].forEach(id => [35, 25, 15].forEach(h => [0.45, 0.6].forEach(x => [1.12, 1.2].forEach(v => [-3, -7].forEach(q => m.push(tenu(id, h, x, v, q))))))); const p = m.filter(Boolean);
    const plane = (id, manette) => { const P = V.AVIONS[id], a = arrondi(V.creer(id, { y: V.preparer(id).hRepos + 60, vitesse: P.vitesses.vref * 1.15, pente: -5, volets: 1, train: true, assistance: 'realiste', graine: 1 }), true); V.panne(a, true); let vz = 0; voler(a, plat(), 40, (b, c) => { c.gaz = manette; c.tangage = b.auSol ? 0 : b.hauteur < 12 ? 0.15 : borne((-5 - b.pente) * 0.25 - b.w.x * DEG * 0.12, -0.4, 0.4); return !b.casse && !(b.auSol && b.vsol < 25); }).forEach(e => { if (e.t === 'touche') vz = Math.max(vz, e.vz); }); return a.casse ? 99 : vz; };
    const pl = IDS.map(id => [id, plane(id, 0), plane(id, 1)]); check('moteurs arrêtés, manette oubliée à fond : l’aide est là comme avec la manette en bas', pl.every(k => Math.abs(k[1] - k[2]) < 0.05 && k[2] < 4), pl.map(k => k[0] + ' ' + f(k[1]) + ' et ' + (k[2] > 90 ? 'cassé' : f(k[2]))).join(', '));
    check('… et main tenue jusqu’à six dixièmes, jamais décrochés par l’aide : seul le joueur, au bout de sa course, lève la protection', !p.length, p.length ? p.length + ' sur ' + m.length + ' : ' + p[0] : m.length + ' finales');
  }

  console.log('--- L’aide ne se mêle que d’un avion qui se pose ---');
  {
    const vole = (id, o, c0, T2) => { const suit = oui => { const a = arrondi(V.creer(id, Object.assign({ cap: 0, assistance: 'realiste', graine: 1 }, o)), oui); voler(a, plat(), T2, (b, c) => { Object.assign(c, c0); return !b.casse; }); return a; }; const a = suit(true), b = suit(false); return Math.abs(a.y - b.y) + Math.abs(a.tangage - b.tangage); };
    const r = [
      ['pleins gaz, remise', 'comete', { y: 15, vitesse: 74, pente: -2, volets: 1, train: true }, { gaz: 1, tangage: 0.4 }, 4],
      ['passage bas et rapide', 'mistral', { y: 12, vitesse: 90, pente: -2 }, { gaz: 0.3, tangage: 0.2 }, 3],
      ['train rentré, au ras du sol', 'comete', { y: 60, vitesse: 90, pente: -3, volets: 0, train: false }, { gaz: 0.3, tangage: 0.1, train: false }, 4],
      ['pilote automatique', 'comete', { y: 30, vitesse: 74, pente: -3, volets: 1, train: true }, { gaz: 0.3, tangage: 0.1, direct: true }, 4],
      ['haut en finale', 'comete', { y: 200, vitesse: 74, pente: -3, volets: 1, train: true }, { gaz: 0.3, tangage: -0.05 }, 6]
    ].map(k => [k[0], vole(k[1], k[2], k[3], k[4])]);
    check('remise des gaz, passage rapide, train rentré, pilote automatique, haut en finale : pas un cheveu de différence', r.every(k => k[1] === 0), r.map(k => k[0] + ' ' + f(k[1], 3)).join(', '));
    /* un talus avant la piste : le sol qui monte vers l’avion n’est pas un avion qui s’enfonce */
    { const monte = { sol: (x, z) => { const h = z > 700 ? 0 : z > 500 ? (700 - z) / 5 : 40, p = z <= 700 && z > 500; return { y: h, nx: 0, ny: p ? 0.98 : 1, nz: p ? 0.196 : 0, type: z < 400 ? 'piste' : 'herbe', piste: z < 400 ? 'x' : null }; }, vent: null };
      const passe = oui => { const P = V.AVIONS.comete, a = arrondi(V.creer('comete', { y: V.preparer('comete').hRepos + 40 + 1200 * Math.tan(3 * RAD), z: 1300, cap: 0, vitesse: P.vitesses.vref * 1.05, pente: -3, volets: 1, train: true, assistance: 'realiste', graine: 1 }), oui), l = []; voler(a, monte, 13, (b, c) => { c.tangage = borne((-3 - b.pente) * 0.25 - b.w.x * DEG * 0.12, -0.4, 0.4); if (b.z > 420) l.push(b.y); return !b.casse; }); return l; };
      const A = passe(true), B = passe(false), e = Math.max.apply(null, A.slice(0, Math.min(A.length, B.length)).map((y, i) => Math.abs(y - B[i]))); check('un talus de 40 m juste avant la piste : l’aide ne cabre pas l’avion', e < 3, f(e) + ' m d’écart au plus'); }
    const a = arrondi(V.creer('comete', { y: 400, vitesse: 90, assistance: 'realiste' }), true); V.replacer(a, { y: 400, vitesse: 90, assistance: 'realiste' });
    check('le choix est gardé quand on recommence', a._.arrondi === true);
  }

  console.log('--- Ce que tient le train ---');
  {
    /* un avion lâché bien à plat, un peu cabré, à la vitesse de chute voulue */
    const pose = (id, vz, o) => { o = o || {}; const P = V.AVIONS[id], v = P.vitesses.vref, a = V.creer(id, { y: V.preparer(id).hRepos + 0.45, vitesse: v, pente: -Math.asin(vz / v) * DEG, tangage: o.nez === undefined ? 4 : o.nez, volets: 1, train: true, assistance: 'realiste', graine: 1 }); a.y = V.preparer(id).hRepos + 0.3; a.v.y = -vz; if (o.solide) V.incassable(a, true); a.q.x = Math.sin((o.nez === undefined ? 4 : o.nez) * RAD / 2); a.q.y = a.q.z = 0; a.q.w = Math.cos((o.nez === undefined ? 4 : o.nez) * RAD / 2); const ev = voler(a, plat(), o.T || 1.2, (b, c) => { c.gaz = 0; c.freins = 0; return !b.casse; }); return { a, ev, choc: Math.max.apply(null, [0].concat(ev.filter(e => e.t === 'touche').map(e => e.vz))) }; };
    IDS.forEach(id => {
      const doux = pose(id, 4.4), dur = pose(id, 9.5), rompt = dur.ev.find(e => e.t === 'casse') || {};
      check(V.AVIONS[id].nom + ' : un toucher à 4,4 m/s secoue, à 9,5 le train cède', !doux.a.casse && /cédé|percuté/.test(dur.a.casse || ''), (doux.a.casse || 'entier après ' + f(doux.choc) + ' m/s') + ' ; ' + dur.a.casse + (rompt.vz ? ', ' + f(rompt.vz) + ' m/s pour ' + f(rompt.tient) : ''));
    });
    const nez = pose('comete', 3.9, { nez: -1 }); check('Comète posée sur le nez, à la vitesse d’une approche normale : la roulette tient', !nez.a.casse, nez.a.casse || 'entière');
    const s = pose('comete', 11, { solide: true, T: 6 }); check('rupture coupée : un toucher à 11 m/s ne casse rien, et l’avion ne repart pas au ciel', !s.a.casse && s.a.y < 12, s.a.casse || 'entier, à ' + f(s.a.y) + ' m');
    const nu = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'].map(id => pose(id, 5.5, { solide: true, nez: -4, T: 4 }).a.casse).filter(Boolean); check('… ni un toucher sur le nez, à 5,5 m/s, avec les cinq avions', !nu.length, nu.join(', ') || 'entiers');
    { const a = V.incassable(V.creer('zenith', { y: V.preparer('zenith').hRepos + 0.8, vitesse: 72, pente: -0.8, volets: 1, train: true, assistance: 'realiste', graine: 1 }), true); a.q.z = -Math.sin(4.75 * RAD); a.q.w = Math.cos(4.75 * RAD); a.q.x = 0.03; a.v.y = -4; voler(a, plat(), 4, (b, c) => { c.gaz = 0; c.roulis = borne(-b.roulis * 0.06, -1, 1); return !b.casse; }); check('… ni le Zénith penché de 9° à 4 m/s, le réacteur le premier', !a.casse, a.casse || 'entier'); }
    const d = V.incassable(V.creer('comete', { y: 200, vitesse: 120, pente: -14, assistance: 'realiste' }), true); voler(d, plat(), 60, (b, c) => { c.gaz = 1; c.tangage = -0.3; c.train = false; return !b.casse; }); check('… mais piquer droit dans le sol, si', /percuté/.test(d.casse || ''), d.casse);
    const penche = (phi, vz) => { const a = V.creer('zenith', { y: V.preparer('zenith').hRepos + 0.8, vitesse: 72, pente: -0.8, volets: 1, train: true, assistance: 'realiste', graine: 1 }); a.q.z = -Math.sin(phi * RAD / 2); a.q.w = Math.cos(phi * RAD / 2); a.q.x = 0.03; a.v.y = -vz; const ev = voler(a, plat(), 3, (b, c) => { c.gaz = 0; c.roulis = borne(-b.roulis * 0.06, -1, 1); return !b.casse; }); return { a, racle: ev.some(e => e.t === 'racle') }; };
    const r = penche(9.5, 1), k = penche(12, 4); check('Zénith penché de 9° au toucher : le réacteur racle la piste, l’avion roule', !r.a.casse && r.racle, r.a.casse || (r.racle ? 'raclé' : 'rien n’a touché')); check('… penché de 12° et à 4 m/s, il casse', !!k.a.casse, k.a.casse || 'entier');
  }

  console.log('--- « Assisté » : la piste d’abord ---');
  {
    const p = pisteDe('comete'), arrive = (loin, h, gaz, tire) => { const a = V.creer('comete', { x: p.D.x - p.ux * loin, z: p.D.z - p.uz * loin, y: p.D.y + p.hRep + h, cap: p.cap, vitesse: 76, pente: -3, volets: 1, train: true, assistance: 'assiste', graine: 2 }); let le = null; voler(a, terre(), 90, (b, c) => { c.gaz = b.auSol || p.le(b) > 0 ? 0 : gaz; c.freins = b.auSol ? 0.6 : 0; c.tangage = b.auSol ? 0 : tire; if (b.auSol && le === null) le = p.le(b); return !b.casse && !(b.auSol && b.vsol < 2); }); return { a, le }; };
    const l = [[1500, 60, 0, 0], [1800, 70, 0.4, -0.1], [1200, 40, 0.2, 0], [900, 25, 0, -0.2]].map(q => arrive.apply(null, q));
    check('Comète, gaz coupés trop tôt, trop bas : elle atteint la piste', l.every(r => !r.a.casse && r.le > -5), l.map(r => r.a.casse || 'posée ' + f(r.le, 0) + ' m après le seuil').join(' ; '));
    const q = arrive(100, 20, 0, 0.5); check('… et qui tire encore, gaz coupés, ne flotte pas jusqu’au bout de la piste', !q.a.casse && q.le > 0 && q.le < 1500, q.a.casse || 'posée à ' + f(q.le, 0) + ' m');
  }

  console.log(failures ? '\n' + failures + ' ÉCHEC(S).' : '\nAtterrissages OK (' + Math.round((Date.now() - t0) / 1000) + ' s).');
  process.exit(failures ? 1 : 0);
}
module.exports = { maladroit, geste };
