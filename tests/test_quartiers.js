/*
 * Tests des villes d’Europe (js/sim/decor-quartiers.js), sans écran : vrai sol de l’Europe (l’échantillon versionné), vrai THREE, vrai atelier du décor.
 * 1. le plan des rues : aller et retour, bords d’îlots au bord des rues ; 2. le semis : autant de bâtiments que la table relevée sur la Côte d’Azur, rien dans l’eau,
 * sur une piste, dans la zone détaillée ni sur une rue, la même ville quelle que soit l’origine ; 3. la pièce du décor : budget par image, 4 Mo, glissement, collisions,
 * ombres, nuit, voitures, aller et retour sans fuite ; 4. les monuments : leur forme, leur place, la ville qui s’écarte ; 5. un fleuve trop étroit pour la carte de l’eau : rien dessus, et ses ponts.
 *   node tests/test_quartiers.js            node tests/test_quartiers.js table   (affiche la densité semée, classe par classe)
 */
'use strict';
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
global.self = global;
function ctx2d() {
  const t = {}, deg = { addColorStop() {} };
  return new Proxy(t, { get: (o, k) => k in o ? o[k] : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => deg, set: (o, k, v) => { o[k] = v; return true; } });
}
global.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: ctx2d }) };
const THREE = global.THREE = require(path.join(ROOT, 'vendor/three.min.js')), AE = require('./aide_europe.js'), MO = require(path.join(ROOT, 'js/sim/monde.js')), D = require(path.join(ROOT, 'js/sim/decor.js'));
const Q = require(process.env.PIECE || path.join(ROOT, 'js/sim/decor-quartiers.js')), RUES = Q.rues, OU = Q.outils;

let failures = 0, controles = 0;
function check(n, c, e) {
  controles++;
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}
let graine = 7; function tir() { graine = (Math.imul(graine, 1103515245) + 12345) & 0x7fffffff; return (graine >>> 8 & 0xfffff) / 0x100000; }
/* bâtir une ville entière sans dépendre de la vitesse de la machine : pendant f, l’horloge du décor n’avance que si on la lit */
const sansHate = (f) => { let t = performance.now(); performance.now = () => t += .01; try { return f(); } finally { delete performance.now; } };
const mediane = (l) => { l.sort((a, b) => a - b); return l.length ? l[l.length >> 1] : 0; };

/* ================================================================== 1. le plan des rues */
function plan() {
  console.log('\n1. Le plan des rues');
  let pire = 0, k;
  for (k = 0; k < 4000; k++) {
    const X = (tir() - .5) * 6.4e6, Z = (tir() - .5) * 5.2e6, p = RUES.plier(X, Z), x = p.x, z = p.z, r = RUES.deplier(x, z); pire = Math.max(pire, Math.hypot(r.x - X, r.z - Z));
  }
  check('du sol au plan et retour, partout en Europe', pire < .05, 'écart le plus grand ' + (pire * 100).toFixed(1) + ' cm');
  const s = {}; let n = 0, faux = 0, ecart = 0, ilots = 0, aire = 0;
  for (k = 0; k < 30; k++) {
    const p = OU.parcours(Math.floor((tir() - .5) * 3000), Math.floor((tir() - .5) * 2500));
    while (OU.ilotSuivant(p)) {
      ilots++; aire += p.aire;
      for (let i = 0; i < p.N; i++) for (let t = .15; t < 1; t += .35) {
        const j = (i + 1) % p.N, g = RUES.deplier(p.cx + p.x[i] + (p.x[j] - p.x[i]) * t, p.cz + p.z[i] + (p.z[j] - p.z[i]) * t); RUES.lire(g.x, g.z, s); n++;
        const e = Math.abs(s.d - s.demi); ecart = Math.max(ecart, e); if (e > .1 || s.rang < p.rang[i] - 1e-9 && e > .1) faux++;
      }
    }
  }
  check('chaque bord d’îlot est au bord de sa rue', faux === 0 && n > 20000, n + ' points, ' + (ecart * 100).toFixed(1) + ' cm au pire');
  check('îlots de taille plausible, trois quarts du sol', ilots / 30 > 400 && ilots / 30 < 1200 && aire / 30 / (2048 * 2048) > .72 && aire / 30 / (2048 * 2048) < .92, Math.round(ilots / 30) + ' par quartier, ' + Math.round(aire / ilots) + ' m² en moyenne, ' + Math.round(100 * aire / 30 / (2048 * 2048)) + ' % du sol');
  let ok = true; const a = {}, b = {}, c = {};
  for (k = 0; k < 3000; k++) { const X = (tir() - .5) * 6e6, Z = (tir() - .5) * 5e6; RUES.lire(X, Z, a); RUES.lire(X, Z, b, 2); RUES.lire(X, Z, c, 3); if (a.d - a.demi > b.d - b.demi + 1e-9 || b.d - b.demi > c.d - c.demi + 1e-9 || b.rang < 2 || c.rang < 3) ok = false; }
  check('les rues d’un rang donné : les avenues seules, les routes seules', ok);
  RUES.caler({ x: -385024, z: 131072 }); check('l’origine passe au nuanceur en blocs de 512 m', RUES.uniformes.uRues.value.x === -752 && RUES.uniformes.uRues.value.y === 256 && /uniform ivec2 uRues/.test(RUES.glsl)); RUES.caler({ x: 0, z: 0 });
}

/* ================================================================== 2. le semis */
/* tous les volumes des quartiers qui touchent le carré de demi-côté R autour de (X, Z) absolu : f(volume, quartier) ; positions absolues */
function semer(M, S, X, Z, R, f) {
  let q = RUES.plier(X - R, Z - R); const i0 = Math.floor(q.x / 2048) - 1, j0 = Math.floor(q.z / 2048) - 1; q = RUES.plier(X + R, Z + R); const i1 = Math.floor(q.x / 2048) + 1, j1 = Math.floor(q.z / 2048) + 1;
  for (let J = j0; J <= j1; J++) for (let I = i0; I <= i1; I++) {
    const c = S.lieu(I, J); if (c.x1 < X - R || c.x0 > X + R || c.z1 < Z - R || c.z0 > Z + R) continue;
    const X0 = Math.floor(c.x0 / 64) * 64 - 128, Z0 = Math.floor(c.z0 / 64) * 64 - 128; S.commencer(X0, Z0, false, false); S.semer(c, OU.parcours(I, J), 1e9, () => 0, 1);
    for (let k = 0, a = 0; k < S.n; k++, a += 4) f({ X: X0 + S.a[a] / 8, Z: Z0 + S.a[a + 1] / 8, y: S.a[a + 2] / 8, L: S.b[a], l: S.b[a + 1], ang: S.b[a + 2] * Math.PI / 256, H: S.b[a + 3] / 2, usage: S.c[a] % 4, toit: (S.c[a] >> 2) & 3, style: S.c[a] >> 4, mur: S.c[a + 3] & 31, toitC: S.a[a + 3], soc: S.c[a + 2] / 4 }, c);
  }
}
const LIEUX = [['Innsbruck', { aero: 'LOWI' }, 4000], ['Roissy', { aero: 'LFPG' }, 3200], ['Genève', { aero: 'LSGG' }, 3200], ['Schiphol', { aero: 'EHAM' }, 2400], ['Santorin', { aero: 'LGSR' }, 3200], ['Courchevel', { aero: 'LFLJ' }, 3200], ['Madère', { aero: 'LPMA' }, 3200], ['bord nord-ouest de la zone', { x: -28672, z: -20480 }, 4000]];
const CLASSES = [.05, .12, .24, .36, .5, .61, .72, .83];
function semis() {
  console.log('\n2. Le semis');
  const nb = CLASSES.map(() => 0), mailles = CLASSES.map(() => 0), tL = [], tl = [], tH = [], genres = {}; let total = 0, eau = 0, piste = 0, zone = 0, rue = 0, pente = 0, enterre = 0, clochers = 0, coeurs = 0, prive = []; const s = {};
  LIEUX.forEach(([nom, ou, R]) => {
    const M = AE.monde(ou, { rayon: R + 4000 }), O = M.origine, X = M.lieu.x, Z = M.lieu.z, S = OU.Semeur({ monde: M }), cases = {}, eglises = [], vus = new Set(); let n = 0, villages = [];
    semer(M, S, X, Z, R, (v, c) => {
      if (!vus.has(c)) { vus.add(c); c.coeurs.forEach((q) => { if (Math.max(Math.abs(q.x - X), Math.abs(q.z - Z)) < R - 300 && !villages.some((w) => Math.hypot(w.x - q.x, w.z - q.z) < 200)) villages.push(q); }); }
      if (v.usage === 1) eglises.push(v);
      if (!v.soc || Math.max(Math.abs(v.X - X), Math.abs(v.Z - Z)) > R || v.style > 4) return;
      n++; const x = v.X - O.x, z = v.Z - O.z, ca = Math.cos(v.ang), sa = Math.sin(v.ang); let bas = 1e9, haut = -1e9;
      for (let k = 0; k < 5; k++) {
        const u = k ? (k & 1 ? .5 : -.5) * v.L : 0, w = k ? (k & 2 ? .5 : -.5) * v.l : 0, a = x + u * ca + w * sa, b = z - u * sa + w * ca, h = M.hauteur(a, b); bas = Math.min(bas, h); haut = Math.max(haut, h);
        if (M.distRivage(a, b) < 0) eau++;
        M.base.pistesPres(v.X, v.Z, 3000, 12).forEach((p) => {
          const px = p.b.x - p.a.x, pz = p.b.z - p.a.z, l = Math.hypot(px, pz), t = ((a + O.x - p.a.x) * px + (b + O.z - p.a.z) * pz) / l, e = Math.abs((b + O.z - p.a.z) * px - (a + O.x - p.a.x) * pz) / l;
          if (t > -60 && t < l + 60 && e < (l < 900 ? 40 : 60)) piste++;
        });
        if (Math.abs(a + O.x) < 28672 && Math.abs(b + O.z) < 20480) zone++;
      }
      if (haut - bas > .66 * Math.hypot(v.L, v.l)) pente++;
      if (v.y + v.H < haut + .5 || v.y - v.soc > bas + .3) enterre++;
      if (v.usage !== 1) { RUES.lire(v.X, v.Z, s); if (s.d < s.demi - .3) rue++; tL.push(v.L); tl.push(v.l); tH.push(v.H); const c0 = Math.floor((v.X - X) / 256) + '/' + Math.floor((v.Z - Z) / 256); cases[c0] = (cases[c0] || 0) + 1; }
    });
    for (let j = Math.ceil(-R / 256); j < Math.floor(R / 256); j++) for (let i = Math.ceil(-R / 256); i < Math.floor(R / 256); i++) {
      let d = 0, mer = false; for (let k = 0; k < 16; k++) { const a = X + (i + ((k & 3) + .5) / 4) * 256 - O.x, b = Z + (j + ((k >> 2) + .5) / 4) * 256 - O.z; d += M.densiteVille(a, b) / 16; if (M.distRivage(a, b) < 12) mer = true; if (Math.abs(a + O.x) < 28900 && Math.abs(b + O.z) < 20700) mer = true; }
      let g = -1; if (nom === 'Santorin') continue; CLASSES.forEach((v, k) => { if (d >= v) g = k; }); if (mer || g < 0 || g > CLASSES.length - 2) continue; mailles[g]++; nb[g] += cases[i + '/' + j] || 0;
    }
    villages.forEach((q) => { coeurs++; if (eglises.some((e) => Math.hypot(e.X - q.x, e.Z - q.z) < 260)) clochers++; else prive.push(nom); });
    total += n; genres[nom] = n; if (ou.x !== undefined) check('au bord de la zone détaillée, des maisons dehors', n > 60, n + ' à moins de 4 km du coin');
  });
  check('des villes et des villages partout', Object.keys(genres).every((k) => genres[k] > 60), JSON.stringify(genres));
  check('rien dans l’eau', eau === 0, total + ' bâtiments, ' + eau + ' coins mouillés');
  check('rien sur une piste ni sur ses abords', piste === 0, piste);
  check('rien dans la zone détaillée', zone === 0, zone);
  check('rien en pente raide', pente === 0, pente);
  check('aucun mur sous le sol, aucun socle en l’air', enterre <= total * .0005, enterre + ' sur ' + total);
  check('aucune maison plantée sur une rue', rue <= total * .004, rue + ' sur ' + total);
  check('un clocher par village', clochers >= coeurs * .85 && coeurs > 12, clochers + ' pour ' + coeurs + (prive.length ? ' (sans : ' + prive.join(', ') + ')' : ''));
  let l = [], juste = true;
  for (let g = 0; g < CLASSES.length - 1; g++) { if (mailles[g] < 25) continue; const v = OU.parKm2((CLASSES[g] + CLASSES[g + 1]) / 2), q = nb[g] / mailles[g] / .065536; if (q / v < .55 || q / v > 1.5) juste = false; l.push(CLASSES[g] + '–' + CLASSES[g + 1] + ' : ' + Math.round(q) + ' pour ' + Math.round(v)); }
  /* Santorin à part : ses petits cubes sont trois fois plus menus que les maisons de la table */
  check('autant de bâtiments au km² que la table relevée sur la Côte d’Azur, à 45 % près', juste && l.length > 4, l.join(' ; '));
  check('des maisons de taille plausible', mediane(tL) >= 11 && mediane(tL) <= 22 && mediane(tl) >= 7.5 && mediane(tl) <= 13 && mediane(tH) >= 4 && mediane(tH) <= 13, mediane(tL) + ' × ' + mediane(tl) + ' m, murs de ' + mediane(tH) + ' m');

  /* la même ville, quelle que soit l’origine et l’ordre des visites */
  const M1 = AE.monde({ aero: 'LOWI' }), M2 = AE.monde({ aero: 'LOWI' }), S1 = OU.Semeur({ monde: M1 }), S2 = OU.Semeur({ monde: M2 }), un = [], deux = [], cle = (v) => [v.X, v.Z, v.y, v.L, v.l, v.H, Math.round(v.ang * 100), v.usage, v.toit, v.style, v.mur, v.toitC, v.soc].join();
  M2.deplacer(-20480, 12288); semer(M1, S1, M1.lieu.x, M1.lieu.z, 2500, (v) => un.push(cle(v)));
  semer(M2, S2, M2.lieu.x + 3000, M2.lieu.z - 2000, 1500, () => 0); semer(M2, S2, M2.lieu.x, M2.lieu.z, 2500, (v) => deux.push(cle(v)));
  let autres = 0; un.forEach((v, i) => { if (v !== deux[i]) autres++; });
  check('la même ville à chaque visite, quelle que soit l’origine du repère', un.length === deux.length && un.length > 3000 && autres === 0, un.length + ' volumes, ' + autres + ' différents');

  /* le pays se reconnaît */
  const teintes = (ou, R) => { const M = AE.monde(ou), S = OU.Semeur({ monde: M }), r = { n: 0, plat: 0, blanc: 0, pente: 0, rv: 0 }; semer(M, S, M.lieu.x, M.lieu.z, R, (v) => { if (v.usage === 1 || v.style > 1) return; r.n++; if (!v.toit) r.plat++; if (v.mur < 2 || v.mur === 7) r.blanc++; r.rv += (v.toitC >> 11) / 31 - (v.toitC & 31) / 31; }); r.plat /= r.n; r.blanc /= r.n; r.rv /= r.n; return r; };
  const cyc = teintes({ aero: 'LGSR' }, 3000), por = teintes({ aero: 'LPMA' }, 3000), hol = teintes({ aero: 'EHAM' }, 2400);
  check('Cyclades : murs blancs et toits plats ; Madère : tuiles rouges ; Hollande : toits en pente', cyc.plat > .95 && cyc.blanc > .9 && por.rv > .2 && por.plat < .3 && hol.plat < .3, 'plats ' + [cyc, por, hol].map((r) => Math.round(r.plat * 100) + ' %').join(', '));
  const nom = (ou) => { const M = AE.monde(ou); return Q.toits(M, M.lieu.x, M.lieu.z); }, tx = [nom({ aero: 'LGSR' }), nom({ aero: 'LFPG' }), nom({ aero: 'LPMA' }), nom({ aero: 'LFLJ' })];
  check('les teintes des toits, pour qui les peint au sol', tx.map((r) => r.region).join() === 'cyclades,paris,portugal,alpes' && tx[0].plats === 1 && tx[2].maisons[0][0] > tx[2].maisons[0][2] * 2 && tx.every((r) => r.maisons.length === 3 && r.ville.length === 3), tx.map((r) => r.region).join(', '));
}

/* une partie finie s’en va toute : aucune variable du module ne retient son monde */
async function retenue() {
  require('v8').setFlagsFromString('--expose-gc'); const balaie = require('vm').runInNewContext('gc');
  const traces = [0, 1].map(() => { const M = { origine: { x: 0, z: 0 }, hauteur: () => 40, climat: () => .5 }; Q.toits(M, 1e5, -5e5); return new WeakRef(M); });
  await new Promise((ok) => setTimeout(ok, 5)); balaie(); check('le monde d’une partie finie n’est plus retenu', traces.every((t) => !t.deref()));
}

/* ================================================================== 4. les monuments */
function monuments(Maq) {
  console.log('\n4. Les monuments');
  const EU = GG.sim.europe, L = AE.base().limites, perche = (p) => p[0] === 'garde' || p[0] === 'parthenon', terre = (p, y) => (perche(p) ? p[6] - 20 : y); let faux = [], loin = [], gros = 0, faces = 0, percees = 0, passages = 0, bouches = [], i;      // ces deux-là sont sur leur rocher
  OU.MONUMENTS.forEach((p) => {
    const q = EU.versMonde(p[1], p[2]), o = { X: q.x, Z: q.z, libre: p[4], p }, m = new Maq(); OU.batir(m, o, () => terre(p, 30), q.x, q.z);
    let haut = -1e9, bas = 1e9, R = 0; for (i = 0; i < m.p.length; i += 3) { haut = Math.max(haut, m.p[i + 1]); bas = Math.min(bas, m.p[i + 1]); R = Math.max(R, Math.hypot(m.p[i] + q.x - o.X, m.p[i + 2] + q.z - o.Z)); }
    const pied = p[0] === 'mont' ? 0 : perche(p) ? p[6] : 30, h = Math.max(p[5], p[0] === 'eglise' ? p[11] : p[0] === 'stade' ? p[9] : p[0] === 'mosquee' ? p[8] : 0), sain = m.p.concat(m.n, m.c, Array.from(o.corps)).every(Number.isFinite) && m.ix.every((k) => k < m.k), lum = m.c.every((v) => v >= 0 && v <= 1);
    if (!sain || !lum || o.corps.length % 9 || p[0] !== 'pont' && (haut - pied < h * .8 || haut - pied > h * 1.1 + 12 || bas > terre(p, pied) + .1) || p[4] && R > p[4] * 1.25 + ({ pise: 170, saintPierre: 200 }[p[0]] || 25)) faux.push(p[0] + ' ' + p[1]);
    if (q.x < L.x0 || q.x > L.x1 || q.z < L.z0 || q.z > L.z1 || Math.abs(q.x) < 28672 && Math.abs(q.z) < 20480) loin.push(p[0] + ' ' + p[1]); gros = Math.max(gros, m.k);
    /* un point au hasard sur ses faces se heurte (sauf le jet d’eau) ; les grands passages restent libres */
    if (p[0] !== 'jet') for (let n = 0; n < 60; n++) {
      const k = Math.floor(tir() * m.ix.length / 3) * 3, s = [0, 1, 2].map((e) => m.ix[k + e] * 3); let u = tir(), v = tir(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const c = [0, 1, 2].map((e) => m.p[s[0] + e] + (m.p[s[1] + e] - m.p[s[0] + e]) * u + (m.p[s[2] + e] - m.p[s[0] + e]) * v);
      if (c[1] < 34 || p[0] === 'stade' && c[1] < 40) continue; faces++; if (!OU.heurteMonument(o, q.x + c[0], c[1], q.z + c[2], 3)) percees++;
    }
    ({ eiffel: [[26, 14], [90, 9]], arc: [[p[8] * .45, p[9] * .4]], pontLevis: [[26, 9]], stade: [[22, 14], [70, 14]], pont: p[10] > 62 ? [[(p[10] - 30) / 2, 8]] : [], cantilever: [[24, 12]] }[p[0]] || []).forEach((y) => { passages++; if (OU.heurteMonument(o, o.X, 30 + y[0], o.Z, y[1])) bouches.push(p[0] + ' ' + p[1]); });
  });
  check('chaque forme se bâtit, à sa taille, sur son terrain', faux.length === 0 && gros < 6000, OU.MONUMENTS.length + ' monuments, ' + gros + ' sommets au plus' + (faux.length ? ' ; ' + faux.join(', ') : ''));
  check('on percute ce qui se dessine, on passe dessous', faces > 3000 && percees <= faces * .003 && bouches.length === 0 && passages > 20, percees + ' faces traversées sur ' + faces + ' ; ' + passages + ' passages libres' + (bouches.length ? ', bouchés : ' + bouches.join(', ') : ''));
  check('tous dans l’Europe du jeu, hors de la zone détaillée', loin.length === 0, loin.join(', ') || undefined);
  /* une ville imaginaire, partout la même, autour de la grande tour de Paris : la place reste libre, la ville commence au-delà */
  const T = EU.versMonde(2.29448, 48.85826), F = { origine: { x: 0, z: 0 }, hauteur: () => 40, densiteVille: () => .6, distRivage: () => 5000 }, S = OU.Semeur({ monde: F }); let dessus = 0, autour = 0;
  semer(F, S, T.x, T.z, 600, (v) => { const d = Math.hypot(v.X - T.x, v.Z - T.z); if (d < 85 + v.l / 2) dessus++; else if (d < 400) autour++; });
  check('aucune maison sur la place d’un monument, la ville tout autour', dessus === 0 && autour > 100, dessus + ' ; ' + autour + ' à moins de 400 m');
  /* la même ville autour de chacun : aucune maison n’entre dans ses murs (les ponts à part : dans cette plaine, leur grande travée frôle les toits) */
  let voisines = 0; const dedans = {};
  OU.MONUMENTS.forEach((p) => {
    if (['pont', 'cantilever', 'jet'].includes(p[0])) return;
    const q = EU.versMonde(p[1], p[2]), o = { X: q.x, Z: q.z, libre: p[4], p }; const y0 = terre(p, 40); OU.batir(new Maq(), o, () => y0, q.x, q.z);
    semer(F, S, o.X, o.Z, o.r + 40, (v) => {
      if (Math.max(Math.abs(v.X - o.X), Math.abs(v.Z - o.Z)) > o.r + 40) return; voisines++;
      for (let k = 0; k < 9; k++) { const u = (k % 3 / 2 - .5) * v.L, w = (Math.floor(k / 3) / 2 - .5) * v.l, a = Math.cos(v.ang), b = Math.sin(v.ang); for (let h = 1; h < v.H; h += 4) if (OU.heurteMonument(o, v.X + u * a + w * b, y0 + h, v.Z - u * b + w * a, .5)) { dedans[p[0] + ' ' + p[1]] = 1; return; } }
    });
  });
  check('aucune maison dans les murs d’un monument', Object.keys(dedans).length === 0 && voisines > 1000, voisines + ' maisons voisines' + (Object.keys(dedans).length ? ' ; ' + Object.keys(dedans).join(', ') : ''));
}

/* ================================================================== 3. la pièce du décor */
function donnees() {
  const o = { monde: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cote-azur/monde.json'), 'utf8')), image: () => Promise.reject(new Error('sans image')) };
  ['relief', 'rivage', 'loin', 'vegetation', 'routes', 'batiments'].forEach((n) => { o[n] = AE.O.lirePaquet(AE.lis(path.join(ROOT, 'data/cote-azur', n + '.bin'))); }); return o;
}
function rendu() {
  return { autoClear: true, shadowMap: { autoUpdate: true }, xr: { enabled: false }, capabilities: {}, getClearAlpha: () => 1, getClearColor: (c) => c, setClearColor() {}, getRenderTarget: () => null, setRenderTarget() {}, clear() {}, render() {}, getDrawingBufferSize: (v) => v.set(844, 390) };
}
async function banc(ou, o) {
  const M = AE.monde(ou), sc = new THREE.Scene(); M.nuit = 0; M.soleil = { x: .4, y: .7, z: .5 }; M.glsl = MO.glsl; M.niveau = M.niveau || M.E.niveau; if (o && o.sol) o.sol(M);
  const d = await D.creer({ monde: M, donnees: donnees(), renderer: rendu(), scene: sc, qualite: o && o.qualite || 'normale', sans: (o && o.arbres ? '' : 'arbres,') + 'aeroports,ombres,lumieres,circulation,bateaux,nuages,pluie,effets,spectacle,terrains' }), cam = new THREE.PerspectiveCamera(56, 844 / 390, 1, 330000);
  return { M, d, A: d.atelier, q: d.atelier.quartiers, image(X, y, Z, VX, vy, VZ, dt) { const O = M.origine; cam.position.set(X - O.x, y, Z - O.z); cam.lookAt(VX - O.x, vy, VZ - O.z); cam.updateMatrixWorld(); d.maj(dt || 1 / 30, cam, null); } };
}
/* ce que la carte graphique dessine, en positions absolues : trié, sans doublon de rang */
function dessin(b) {
  const O = b.M.origine, l = [];
  b.q.reglages.couches.slice(0, 2).forEach((c, k) => { const s = c.liste, e = s.m.matrix.elements, p = (1 << s.dec) / 8; for (let i = 0; i < s.n * 4; i += 4) l.push([k, e[12] + O.x + s.a[i] * p, e[14] + O.z + s.a[i + 1] * p, s.a[i + 2] & 32767, s.b[i], s.b[i + 1], s.b[i + 2], s.b[i + 3], s.c[i], s.c[i + 3]].join()); });
  return l.sort().join('|');
}
async function piece() {
  console.log('\n3. La pièce du décor');
  const b = await banc({ aero: 'LSGG' }), q = b.q, M = b.M, X = M.lieu.x + 1500, Z = M.lieu.z + 2600, y0 = M.hauteur(X - M.origine.x, Z - M.origine.z), S = q.reglages.semeur, C = q.reglages.couches, plein = 7600 * 1.9 * 1.2 + 1024;
  let i, n0, pire = 0, trop = 0, t = performance.now(), ms = [];
  await b.d.attendre(X - M.origine.x, y0 + 300, Z - M.origine.z); t = performance.now() - t; b.image(X, y0 + 300, Z, X, y0 + 240, Z - 1000); n0 = q.total; for (i = 0; i < 90; i++) b.image(X, y0 + 300, Z, X, y0 + 240, Z - 1000);
  check('derrière le rideau, la ville se bâtit d’un coup', n0 > q.total * .9 && !q.reglages.enCours(), n0 + ' volumes à la première image, ' + q.total + ' trois secondes après ; ' + (t / 1000).toFixed(1) + ' s d’attente');
  check('Genève : la ville est là', C[0].liste.n > 800 && q.total > 1500, C[0].liste.n + ' volumes de près, ' + C[1].liste.n + ' au loin, en deux appels de dessin');
  check('4 Mo au plus', q.octets() <= 4 * 1048576, (q.octets() / 1048576).toFixed(2) + ' Mo');
  /* les voitures : sur les avenues, à droite, jamais sur l’eau ni dans la zone */
  const V = b.A.groupe.children.find((o) => o.name === 'voitures d’Europe'), vS = V.geometry.attributes.iS.array, vF = V.geometry.attributes.iF.array, mv = V.matrix.elements, nv = V.geometry.instanceCount, ru = {}; let hors = 0, mouillees = 0;
  for (i = 0; i < nv * 4; i += 4) { const x = mv[12] + vS[i] * .15 + (vS[i + 2] - 32768) / 32, z = mv[14] + vS[i + 1] * .15 + (vS[i + 3] - 32768) / 32; RUES.lire(x + M.origine.x, z + M.origine.z, ru, 2); if (ru.d > 1.5) hors++; if (M.distRivage(x, z) < 0) mouillees++; }
  check('des voitures, au milieu des avenues', nv > 60 && hors === 0 && mouillees === 0 && vF[3] > 0, nv + ' bouts de file, ' + hors + ' hors des avenues, ' + mouillees + ' sur l’eau');
  const semer0 = S.semer, copie = [];
  S.semer = function () { const n = S.n, r = semer0.apply(S, arguments); n0 += S.n - n; return r; };
  for (i = 0; i < 700; i++) { n0 = 0; t = performance.now(); b.image(X + i * 4, y0 + 260, Z - i * 3, X + i * 4 + 700, y0 + 200, Z - i * 3 - 700); ms.push(performance.now() - t); pire = Math.max(pire, n0); if (n0 > 900) trop++; if (q.total > plein * 2) trop++; }
  S.semer = semer0;
  check('en vol, 900 maisons préparées par image au plus', trop === 0 && pire > 0, 'au plus ' + pire);
  ms.sort((a, c) => a - c); check('une image sans rien à construire coûte peu', ms[350] < 1.5, 'médiane ' + ms[350].toFixed(3) + ' ms, 95 % ' + ms[665].toFixed(2) + ' ms, pire ' + ms[699].toFixed(1) + ' ms');

  /* collisions, ombres, arbres */
  const O = M.origine, e = []; C[0].e.forEach((v) => { if (v.s) e.push(v.s); }); const s = e.sort((a, c) => c.n - a.n)[0]; let touche = 0, dessus = 0, essais = 0, rue = 0;
  for (i = 0; i < s.n && essais < 300; i += Math.max(1, Math.floor(s.n / 300))) {
    if (s.c[i * 4] > 79) continue; essais++; const x = s.X0 + s.a[i * 4] / 8 - O.x, z = s.Z0 + s.a[i * 4 + 1] / 8 - O.z, y = s.a[i * 4 + 2] / 8, h = s.b[i * 4 + 3] / 2;
    const r = q.obstacle(x, y + h * .5, z, .6); if (r && r.type === 'immeuble' && r.haut > y) touche++; if (!q.obstacle(x, y + h + 75, z, 1.2)) dessus++;
  }
  check('on percute une maison, on passe au-dessus', touche === essais && dessus === essais, touche + ' et ' + dessus + ' sur ' + essais);
  const lu = {}; let libres = 0, vides = 0;
  for (i = 0; i < 4000; i++) { const x = s.x0 + 300 + tir() * (s.x1 - s.x0 - 600), z = s.z0 + 300 + tir() * (s.z1 - s.z0 - 600); RUES.lire(x, z, lu); if (lu.d > 1 || lu.rang < 1) continue; libres++; if (!q.obstacle(x - O.x, M.hauteur(x - O.x, z - O.z) + 2.5, z - O.z, 1.2)) vides++; if (q.rue(x - O.x, z - O.z) < 0) rue++; }
  check('au milieu d’une rue, la voie est libre', libres > 20 && vides >= libres * .97 && rue >= libres * .5, vides + ' sur ' + libres);
  const cx = (s.x0 + s.x1) / 2 - O.x, cz = (s.z0 + s.z1) / 2 - O.z; let ombres = 0, arbres = 0, dedans = true;
  q.carres(cx - 700, cz - 700, cx + 700, cz + 700, (g, ox, oz, n) => { ombres += n; for (let k = 0; k < n * 4; k += 4) { const x = ox + g.attributes.iA.array[k] / 8, z = oz + g.attributes.iA.array[k + 1] / 8; if (Math.abs(x - cx) > 764.2 || Math.abs(z - cz) > 764.2) dedans = false; } });
  q.parcourir(cx - 700, cz - 700, cx + 700, cz + 700, (x, z) => { if (Math.abs(x - cx) <= 700 && Math.abs(z - cz) <= 700) arbres++; });
  check('les ombres et les arbres voient les mêmes maisons', ombres > 100 && dedans && arbres > 100 && Math.abs(ombres - arbres) < ombres * .1, ombres + ' et ' + arbres);
  check('prêt ici, pas au bout du monde', q.pret(cx - 200, cz - 200, cx + 200, cz + 200) && !q.pret(cx + 60000, cz, cx + 60200, cz + 200) && q.densite(cx, cz) > 0);

  /* l’origine glisse : rien ne bouge à l’écran */
  const fige = () => { for (i = 0; i < 3; i++) b.image(X + 2800, y0 + 260, Z - 2100, X + 3500, y0 + 200, Z - 2800, 1e-6); return dessin(b); }, uK = q.reglages.uK.value;
  for (i = 0; i < 240; i++) b.image(X + 2800, y0 + 260, Z - 2100, X + 3500, y0 + 200, Z - 2800); const avant = fige(), uk1 = q.reglages.uK.value;
  M.deplacer(8192, -12288); b.d.deplacer(8192, -12288); q.reglages.uK.value = uk1; const apres = fige();
  check('un glissement d’origine ne change rien à ce qui se dessine', avant === apres && avant.length > 1000, avant.split('|').length + ' volumes');

  /* la nuit, et la fuite : trois allers et retours entre Genève et Innsbruck */
  M.nuit = 1; b.d.heure && b.d.heure(0); const Y = AE.EU.versMonde(11.39, 47.265); M.poser(Y.x, Y.z, 9000); const po = []; let lampes = 0, haut = 0;
  const la = (X, Z) => { const O = M.origine, x = Math.round((X - O.x) / 4096) * 4096, z = Math.round((Z - O.z) / 4096) * 4096; if (Math.max(Math.abs(x), Math.abs(z)) > 20000) { M.deplacer(x, z); b.d.deplacer(x, z); } const y = M.hauteur(X - O.x, Z - O.z) + 300; sansHate(() => { for (let k = 0, calme = 0; k < 4000 && calme < 40; k++) { b.image(X, y, Z, X + 500, y - 80, Z - 900); haut = Math.max(haut, q.octets()); calme = q.reglages.enCours() ? 0 : calme + 1; } }); };
  for (i = 0; i < 3; i++) {
    la(Y.x, Y.z); la(X, Z); let n = 0; C.forEach((c, k) => c.e.forEach((v) => { if (v.s) { n += v.s.n; if (k > 1) lampes += v.s.n; } })); po.push([b.A.groupe.children.length, q.octets(), n]);
    const vu = []; C[0].e.forEach((v) => { if (v.s && v.d < 1200) vu.push(v.cle + ':' + v.s.n + ':' + v.s.a.slice(0, 400).join('')); }); copie.push(vu.sort().join('|'));
  }
  const murs = new Map(); C[0].e.forEach((v) => { if (v.s && v.d < 1500) for (let k = 0; k < v.s.n; k++) { const s = v.s, a = k * 4; if (s.c[a] % 4 === 3) continue; const x = s.X0 + s.a[a] / 8, z = s.Z0 + s.a[a + 1] / 8, m = Math.floor(x / 64) + '/' + Math.floor(z / 64); if (!murs.has(m)) murs.set(m, []); murs.get(m).push([x, z, s.b[a] / 2, s.b[a + 1] / 2, s.b[a + 2] * Math.PI / 256]); } });
  let nRue = 0, dansMur = 0; C[2].e.forEach((v) => { if (v.s && v.d < 1200) for (let k = 0; k < v.s.n; k++) { const s = v.s; if (s.a[k * 4 + 3] >> 14 > 1) continue; const x = s.X0 + s.a[k * 4] / 8, z = s.Z0 + s.a[k * 4 + 2] / 8, I = Math.floor(x / 64), J = Math.floor(z / 64); nRue++;
    for (let m = 0, ok = true; m < 9 && ok; m++) for (const h of murs.get((I + m % 3 - 1) + '/' + (J + Math.floor(m / 3) - 1)) || []) { const dx = x - h[0], dz = z - h[1], ca = Math.cos(h[4]), sa = Math.sin(h[4]); if (Math.abs(dx * ca - dz * sa) < h[2] && Math.abs(dx * sa + dz * ca) < h[3]) { dansMur++; ok = false; break; } } } });
  check('les réverbères éclairent la rue, pas l’intérieur des murs', nRue > 2000 && dansMur / nRue < .06, dansMur + ' dans un mur sur ' + nRue);
  const LF = await banc({ aero: 'LFPG' }), pistes = LF.M.base.pistesPres(LF.M.lieu.x, LF.M.lieu.z, 9000, 60); let pres = 0, dessus2 = 0; LF.M.nuit = 1;
  for (i = 0; i < 60; i++) LF.image(LF.M.lieu.x, 700, LF.M.lieu.z, LF.M.lieu.x, 300, LF.M.lieu.z - 1500);
  LF.q.reglages.couches.slice(2).forEach((c) => c.e.forEach((v) => { if (v.s) for (let k = 0; k < v.s.n * 4; k += 4) { const u = c.loin ? 4 : 8, x = v.s.X0 + v.s.a[k] / u, z = v.s.Z0 + v.s.a[k + 2] / u; pistes.forEach((p) => { const px = p.b.x - p.a.x, pz = p.b.z - p.a.z, l = Math.hypot(px, pz), t = ((x - p.a.x) * px + (z - p.a.z) * pz) / l, e = Math.abs((z - p.a.z) * px - (x - p.a.x) * pz) / l; if (t > -100 && t < l + 100) { if (e < 100) dessus2++; else if (e < 900) pres++; } }); } }));
  check('aucun réverbère sur une piste ni à ses abords', dessus2 === 0 && pres > 50, dessus2 + ' ; ' + pres + ' plus loin, autour de Roissy');
  /* vues de haut, les villes gardent leur forme : les carrés de lampes se touchent, la trame s’éclaircit avec la distance sans qu’une lampe change de place */
  const CL = LF.q.reglages.couches[3], LX = LF.M.lieu.x, LZ = LF.M.lieu.z, vues = () => { const m = new Map(); CL.e.forEach((v) => { if (v.s) m.set(v.cle, { cran: v.sobre, n: v.s.n, l: Array.from({ length: v.s.n }, (_, k) => (v.s.a[k * 4 + 3] >> 8 & 3) + '/' + (v.s.X0 * 4 + v.s.a[k * 4]) + '/' + (v.s.Z0 * 4 + v.s.a[k * 4 + 2])) }); }); return m; };
  const calmer = (Z) => sansHate(() => { for (let k = 0, calme = 0; k < 3000 && calme < 40; k++) { LF.image(LX, 3000, Z, LX, 2000, Z - 3000); calme = LF.q.reglages.enCours() ? 0 : calme + 1; } });
  let bords = 0, eclaires = 0; calmer(LZ);
  const V1 = vues(), C4 = 8192; CL.e.forEach((v) => { if (!v.s) return; const g = new Set(), O = LF.M.origine; for (let k = 0; k < v.s.n * 4; k += 4) { const a = Math.round((v.s.X0 + v.s.a[k] / 4) / 300), b = Math.round((v.s.Z0 + v.s.a[k + 2] / 4) / 300); for (let m = 0; m < 9; m++) g.add((a + m % 3 - 1) + '/' + (b + Math.floor(m / 3) - 1)); }
    for (let k = 0; k < 40; k++) { const u = k & 1 ? .955 : .99, w = (k >> 2) / 10 + .05, p = RUES.deplier((v.i + (k & 2 ? u : w)) * C4, (v.j + (k & 2 ? w : u)) * C4); if (LF.M.densiteVille(p.x - O.x, p.z - O.z) < .45) continue; bords++; if (g.has(Math.round(p.x / 300) + '/' + Math.round(p.z / 300))) eclaires++; } });
  check('vues de haut, les villes éclairées n’ont pas de bande noire', bords > 30 && eclaires / bords > .9 && LF.q.reglages.horizon.value > 20000, eclaires + ' points sur ' + bords + ' au bord des carrés ; éclairées jusqu’à ' + Math.round(LF.q.reglages.horizon.value / 1000) + ' km');
  calmer(LZ - 15000);
  const V2 = vues(); let crans = 0, manquent = 0, en_plus = 0, nl = 0; V1.forEach((a, cle) => { const b2 = V2.get(cle); if (!b2 || b2.cran >= a.cran || a.n < 60) return; crans++; const s = new Set(b2.l), rmax = 2 - a.cran; nl += a.n; a.l.forEach((x) => { if (!s.has(x)) manquent++; }); en_plus += b2.l.filter((x) => +x[0] <= rmax).length - a.n; });
  check('en approchant, les lampes se densifient sans qu’une seule bouge', crans > 1 && nl > 1000 && manquent < nl * .01 && !en_plus, crans + ' carrés, ' + nl + ' lampes, ' + manquent + ' éteintes (l’enceinte d’un aéroport, connue de près seulement)'); LF.q.detruire();
  check('la nuit, les réverbères', lampes > 6000 && C[2].e.size > 0 && C[3].e.size > 0, Math.round(lampes / 3) + ' lampes');
  const rang = b.A.groupe.children.filter((o) => o.name === 'lampes d’Europe' || o.name === 'phares d’Europe').map((o) => o.renderOrder); check('… dessinés avant le couvert et les nuages (rangs 38 à 40), qui les cachent à qui vole au-dessus, phares compris', rang.length > 1 && Math.max.apply(null, rang) < 38, rang.length + ' lots, rang ' + Math.max.apply(null, rang) + ' au plus');
  check('trois allers et retours : pas de fuite, 4 Mo jamais dépassés', po[2][0] <= 120 && Math.abs(po[2][2] / po[0][2] - 1) < .08 && haut <= 4 * 1048576, po.map((v) => v[0] + ' objets, ' + v[2] + ' volumes et lampes').join(' ; ') + ' ; au plus ' + (haut / 1048576).toFixed(2) + ' Mo');
  check('au retour, la même ville', copie[0] === copie[1] && copie[1] === copie[2] && copie[0].length > 400);
  const autres = b.A.groupe.children.filter((o) => /quartiers|faubourgs|lampes d’Europe|voitures d’Europe|phares d’Europe|monuments/.test(o.name)).length; q.detruire(); const reste = b.A.groupe.children.filter((o) => /lampes d’Europe/.test(o.name)).length;
  check('rendue, elle ne laisse rien', autres > 2 && reste === 0, autres + ' objets puis ' + reste);
  return b.A.outils.Maq;
}

/* un monument monté le reste : celui que son rocher tient plus haut que la maille du relief ne se rebâtit pas sans fin */
async function perches() {
  const lieu = { lon: 5.3712, lat: 43.284 }, L = AE.EU.versMonde(lieu.lon, lieu.lat), b = await banc(lieu, { sol(M) { M.hauteur = () => 122; M.distRivage = () => 5000; M.densiteVille = () => 0; M.niveau = () => 2; } }), O = b.M.origine, vus = new Set(); let i, m;
  await b.d.attendre(L.x - O.x, 400, L.z - O.z); for (i = 0; i < 120; i++) { b.image(L.x + 900, 300, L.z, L.x, 180, L.z); m = b.A.groupe.children.find((o) => o.name === 'monuments'); if (m) vus.add(m.geometry); }
  m.geometry.computeBoundingBox(); const haut = m.geometry.boundingBox.max.y, P = m.geometry.attributes.position, centre = (v) => v - (Math.floor(v / 32768) + .5) * 32768; let roche = 0; for (i = 0; i < P.count; i++) if (Math.hypot(P.getX(i) - centre(L.x), P.getZ(i) - centre(L.z)) < 110 && P.getY(i) > 126 && P.getY(i) < 145) roche++;
  check('un monument perché se bâtit une fois, à sa vraie altitude, sur un rocher qui se voit', vus.size === 1 && haut > 195 && haut < 215 && roche > 50, vus.size + ' fois en 4 s ; sommet à ' + haut.toFixed(0) + ' m, sur un sol à 122 m ; ' + roche + ' sommets dans la roche'); b.q.detruire();
}

/* ================================================================== 5. un fleuve étroit et ses ponts */
/* une grande ville à cheval sur un fleuve de 90 m presque perdu par la carte de l’eau : il n’y reste qu’un creux en V, qui ne touche pas zéro (la Seine à Paris) */
const FL = { X: 0, Z: 0, demi: 45, axe: (X) => FL.Z + 500 * Math.sin((X - FL.X) / 2600), loin: (X, Z) => Math.abs(Z - FL.axe(X)) / Math.hypot(1, Math.cos((X - FL.X) / 2600) / 5.2) };
function noyer(M) {
  const O = M.origine, loin = (x, z) => FL.loin(x + O.x, z + O.z);
  M.niveau = () => 2; M.densiteVille = () => .7; M.distRivage = (x, z) => { const d = loin(x, z); return Math.max(d - FL.demi, 13 + 10 * Math.sin((x + O.x) / 300) + d * .1); };
  M.hauteur = (x, z) => { const t = Math.min(1, Math.max(0, (loin(x, z) - 20) / 70)); return 39.4 + .6 * t * t * (3 - 2 * t) + (x + O.x - FL.X) * .001; };
}
async function fleuve() {
  console.log('\n5. Un fleuve étroit et ses ponts');
  const L = AE.EU.versMonde(4.2, 48.62); FL.X = L.x; FL.Z = L.z;
  const b = await banc({ lon: 4.2, lat: 48.62 }, { sol: noyer }), q = b.q, M = b.M, O = M.origine, C = q.reglages.couches; let i; M.nuit = 1;
  await b.d.attendre(L.x - O.x, 340, L.z - O.z); for (i = 0; i < 400; i++) b.image(L.x, 340, L.z, L.x + 1000, 280, L.z);
  const P = q.reglages.ponts.liste, sur = (X, Z) => P.find((p) => Math.abs((X - p.X) * p.dx + (Z - p.Z) * p.dz) < p.L / 2 + 1 && Math.abs((Z - p.Z) * p.dx - (X - p.X) * p.dz) < p.l / 2 + 1), pont = (p, u) => { const t = u / p.L + .5; return p.ya + (p.yb - p.ya) * t + 4 * p.f * t * (1 - t); };
  let murs = 0, mouilles = 0; C.slice(0, 2).forEach((c) => c.e.forEach((v) => { if (v.s) for (let k = 0; k < v.s.n * 4; k += 4) { const e = v.s, x = e.X0 + e.a[k] / 8, z = e.Z0 + e.a[k + 1] / 8; murs++; if (FL.loin(x, z) < FL.demi + (e.b[k + 3] ? Math.min(e.b[k], e.b[k + 1]) / 4 : 0)) mouilles++; } }));
  check('aucune maison dans le fleuve, la ville sur les deux rives', mouilles === 0 && murs > 5000, mouilles + ' sur ' + murs);
  let lampes = 0, noyees = 0, dessus = 0, basses = 0; C.slice(2).forEach((c) => c.e.forEach((v) => { if (v.s) for (let k = 0; k < v.s.n * 4; k += 4) { const g = c.loin ? 4 : 8, X = v.s.X0 + v.s.a[k] / g, Z = v.s.Z0 + v.s.a[k + 2] / g; lampes++; if (FL.loin(X, Z) > FL.demi - 1) continue; const p = sur(X, Z); if (!p) { if (Math.abs(X - b.M.lieu.x) < 8000) noyees++; continue; } dessus++; if (Math.abs(v.s.a[k + 1] / g - 8.5 - pont(p, (X - p.X) * p.dx + (Z - p.Z) * p.dz)) > .3) basses++; } }));
  check('des réverbères sur les ponts, pas un sur l’eau', noyees === 0 && basses === 0 && dessus > 40 && lampes > 5000, dessus + ' sur les ponts, ' + noyees + ' sur l’eau, ' + basses + ' hors de hauteur');
  const V = b.A.groupe.children.find((o) => o.name === 'phares d’Europe'), vS = V.geometry.attributes.iS.array, vH = V.geometry.attributes.iH.array, mv = V.matrix.elements; let files = 0, flottent = 0, egarees = 0; const ru = {};
  for (i = 0; i < V.geometry.drawRange.count; i++) { const X = mv[12] + O.x + vS[i * 4] * .15 + (vS[i * 4 + 2] - 32768) / 32, Z = mv[14] + O.z + vS[i * 4 + 1] * .15 + (vS[i * 4 + 3] - 32768) / 32, p = sur(X, Z), bout = Math.min(FL.loin(X, Z), FL.loin(mv[12] + O.x + vS[i * 4] * .15, mv[14] + O.z + vS[i * 4 + 1] * .15)); if (!p && RUES.lire(X, Z, ru, 2).d > 1.5) egarees++; if (!vH[i * 2] && bout < FL.demi - 1) flottent++; if (FL.loin(X, Z) > FL.demi) continue; if (!p || !vH[i * 2] || Math.abs(vH[i * 2] / 16 + vH[i * 2 + 1] / 16 - 60 - pont(p, (X - p.X) * p.dx + (Z - p.Z) * p.dz)) > 3) flottent++; else files++; }
  check('les voitures passent le fleuve par les ponts', files > 3 && flottent === 0 && egarees < V.geometry.drawRange.count * .01, files + ' bouts de file sur un pont, ' + flottent + ' sur l’eau, ' + egarees + ' hors des avenues sur ' + V.geometry.drawRange.count);
  /* d’une rive à l’autre, posés sur le sol aux deux bouts, au-dessus de l’eau entre les deux, sans rampe raide */
  let faux = []; const pres = P.map((p) => Math.min(...P.filter((o) => o !== p).map((o) => Math.hypot(o.X - p.X, o.Z - p.Z))));
  P.forEach((p) => { const bout = (u) => [p.X + p.dx * u, p.Z + p.dz * u], sol = (u) => M.hauteur(bout(u)[0] - O.x, bout(u)[1] - O.z), h = p.L / 2, k = []; if (FL.loin(...bout(-h)) < FL.demi || FL.loin(...bout(h)) < FL.demi || FL.loin(p.X, p.Z) > 30) k.push('rives'); if (Math.abs(sol(-h) - p.ya) > .6 || Math.abs(sol(h) - p.yb) > .6) k.push('bouts'); for (let t = -.3; t < .31; t += .1) if (pont(p, t * p.L) < sol(t * p.L) + 1.4) k.push('noyé'); if (4 * p.f / p.L + Math.abs(p.yb - p.ya) / p.L > .2) k.push('raide'); if (k.length) faux.push(k.join('+')); });
  check('des ponts d’une rive à l’autre, au-dessus de l’eau, loin les uns des autres', P.length >= 8 && faux.length === 0 && Math.min(...pres) > 200, P.length + ' ponts de ' + Math.round(Math.min(...P.map((p) => p.L))) + ' à ' + Math.round(Math.max(...P.map((p) => p.L))) + ' m, ' + Math.round(Math.min(...pres)) + ' m au moins entre deux' + (faux.length ? ' ; ' + faux.join(', ') : ''));
  const heurts = P.filter((p) => { const y = pont(p, 0), x = p.X - O.x, z = p.Z - O.z, r = q.obstacle(x, y - .5, z, 1), a = q.obstacle(x, y + 14, z, 2); return r && r.type === 'immeuble' && r.haut > y - .1 && !a; }).length;
  check('on percute un pont, on passe au-dessus', heurts === P.length, heurts + ' sur ' + P.length);
  /* les arbres de js/sim/decor.js ne connaissent que « parcourir » : le fleuve y est couvert */
  const x0 = L.x - O.x - 512, z0 = FL.axe(L.x) - O.z - 256, l = []; let couverts = 0, eaux = 0; q.parcourir(x0, z0, x0 + 512, z0 + 512, (x, z, a, c) => { l.push([x, z, a, c]); });
  for (i = 0; i < 2000; i++) { const x = x0 + tir() * 512, z = z0 + tir() * 512; if (FL.loin(x + O.x, z + O.z) > FL.demi - 8 || sur(x + O.x, z + O.z)) continue; eaux++; if (l.some((r) => Math.abs(x - r[0]) <= r[2] && Math.abs(z - r[1]) <= r[3])) couverts++; }
  check('pas un arbre dans le fleuve', eaux > 100 && couverts === eaux, couverts + ' points couverts sur ' + eaux);
  const b2 = await banc({ lon: 4.36, lat: 48.62 }, { sol: noyer }), O2 = b2.M.origine; for (i = 0; i < 260; i++) b2.image(L.x + 3000, 900, L.z, L.x + 4000, 800, L.z);
  const m = b2.q.reglages.ponts.liste, ident = P.filter((p) => m.some((o) => Math.abs(o.X - p.X) < .1 && Math.abs(o.Z - p.Z) < .1 && Math.abs(o.L - p.L) < .1 && Math.abs(o.f - p.f) < .05 && o.genre === p.genre && o.n === p.n)).length, communs = P.filter((p) => Math.abs(p.X - L.x - 3000) < 6500).length;
  check('les mêmes ponts, quelle que soit l’origine du repère', (O2.x !== O.x || O2.z !== O.z) && communs > 4 && ident >= communs, ident + ' retrouvés, ' + communs + ' en commun'); q.detruire();
  /* un fleuve de 280 m, si l’on n’habite pas là : aucun grand pont ; dans une grande ville, plusieurs. Mais l’entrée du Vieux-Port de Marseille reste ouverte */
  b2.M.distRivage = (x, z) => FL.loin(x + O2.x, z + O2.z) - 140;
  const larges = (X, Z, d, R) => { FL.X = X; FL.Z = Z; b2.M.densiteVille = () => d; const l = [], I = Math.floor(X / 2048), J = Math.floor(Z / 2048); for (let j = -1; j < 2; j++) for (let k = -R; k <= R; k++) l.push(...b2.q.reglages.ponts.quartier(I + k, J + j)); return l.filter((p) => p.L > 240); };
  const nature = larges(L.x + 131072, L.z, 0, 24), port = larges(-146350, 46600, .7, 4), ferme = port.filter((p) => Math.abs(p.X + 146350) < 1300 && Math.abs(p.Z - 46600) < 900).length;
  check('pas de grand pont loin de toute maison, ni en travers du Vieux-Port', nature.length === 0 && port.length > 4 && ferme === 0, 'ponts de plus de 240 m : ' + nature.length + ' dans la nature, ' + port.length + ' dans une grande ville, dont ' + ferme + ' à l’entrée du Vieux-Port'); b2.q.detruire();
}

/* la forêt s’ouvre pour les routes de campagne que le sol peint, celles du plan des rues ; dans une pente il n’en peint pas */
async function foret() {
  console.log('\n6. Les routes dans la forêt');
  const lieu = { lon: 5.3, lat: 49.9 }, L = AE.EU.versMonde(lieu.lon, lieu.lat), semer = async (pente) => {
    const b = await banc(lieu, { arbres: true, sol(M) { M.densiteVille = () => 0; M.distRivage = () => 5000; M.vegetation = () => 1 << 6 | 63; M.solPret = () => true; M.hauteur = (x) => 200 + pente * (x + M.origine.x - L.x); } }), O = b.M.origine, n = { sur: 0, bord: 0 }, s = {};
    await b.d.attendre(L.x - O.x, 500, L.z - O.z); for (let i = 0; i < 60; i++) b.image(L.x, 500, L.z, L.x + 1000, 480, L.z);
    b.A.groupe.traverse((o) => { if (o.name === 'arbres') for (let a = o.geometry.attributes.iA.array, e = o.matrix.elements, i = 0; i < o.geometry.instanceCount * 4; i += 4) {
      const t = RUES.lire(a[i] / 64 + e[12] + O.x, a[i + 1] / 64 + e[14] + O.z, s, 3); if (t.d < t.demi) n.sur++; else if (t.d < t.demi + 13) n.bord++;
    } }); b.d.detruire(); return n;
  }, plaine = await semer(.02), versant = await semer(.45);
  check('aucun arbre sur une route de campagne, des arbres tout du long', plaine.sur === 0 && plaine.bord > 200, plaine.sur + ' dessus, ' + plaine.bord + ' au bord');
  check('dans une pente, où le sol n’en peint pas, la forêt reste entière', versant.sur > 100, versant.sur + ' à la place de la route');
}

(async function () {
  const t0 = Date.now(); plan(); semis(); await retenue(); monuments(await piece()); await perches(); await fleuve(); await foret();
  console.log('\n' + (failures ? failures + ' ÉCHEC(S) sur ' + controles : 'Tout est bon (' + controles + ' contrôles)') + ' en ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
