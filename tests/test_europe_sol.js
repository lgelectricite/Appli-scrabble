/*
 * Tests du paysage de l’Europe (js/sim/europe-sol.js), sans écran : sol et chargeur factices, vrai THREE, faux moteur de rendu qui compte tout.
 * 1. l’arbre des tuiles : places tenues, jamais plus de six demandes, ni trou ni recouvrement, retrait sans oubli ; 2. le vrai index des tuiles, au-dessus de vrais
 * aéroports ; 3. les pannes : réseau coupé, fichier absent, fille promise et absente ; 4. le paysage entier : une photo par image, le sol de près, le glissement de
 * l’origine, la fermeture en plein chargement, une pièce voisine absente ; 5. l’eau et ses berges ; le plan des rues, le même que celui des maisons.
 *   node tests/test_europe_sol.js
 */
'use strict';
const path = require('path'), ROOT = path.join(__dirname, '..');
global.self = global;
const THREE = global.THREE = require(path.join(ROOT, 'vendor/three.min.js'));
require(path.join(ROOT, 'js/sim/decor-quartiers.js'));
const M = require(process.env.PIECE || path.join(ROOT, 'js/sim/europe-sol.js')), RUES = GG.sim.decorQuartiers.rues;
const RAD = Math.PI / 180;

let echecs = 0, controles = 0;
function check(n, c, e) { controles++; if (!c) echecs++; console.log((c ? '  OK  ' : '  FAIL ') + n + (e !== undefined ? (c ? '  [' + e + ']' : ' -> ' + e) : '')); }
let graine = 7; function tir() { graine = (Math.imul(graine, 1103515245) + 12345) & 0x7fffffff; return (graine >>> 8 & 0xfffff) / 0x100000; }
const moyenne = (l) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length), maxi = (l) => l.reduce((a, b) => Math.max(a, b), -1e9);
const tour = () => new Promise((r) => setImmediate(r));

/* ---------- un sol factice : collines, mers, 900 aéroports entourés de tuiles fines */
const aero = []; for (let k = 0; k < 900; k++) aero.push([(tir() - .5) * 3e6, (tir() - .5) * 3e6]);
const haut = (X, Z) => Math.max(0, 900 * Math.sin(X / 9000) * Math.cos(Z / 12000) + 500 * Math.sin(X / 90000 + 2) + 300);
const enMer = (X, Z) => Math.sin(X / 210000) + Math.cos(Z / 170000 + 1) > 1.35;
function etat(n, i, j) {
  const C = 4096 * 2 ** n, x = i * C, z = j * C; let d = 1e9, fin;
  if (n < 3) { for (const a of aero) d = Math.min(d, Math.hypot(Math.max(x - a[0], a[0] - x - C, 0), Math.max(z - a[1], a[1] - z - C, 0))); fin = d < 9000 ? 0 : d < 20000 ? 1 : x < 0 && z < 0 ? 2 : 3; if (n < fin) return 0; }
  return n < 6 && enMer(x + C / 2, z + C / 2) ? 1 : 2;
}
const index = new Map(), BASE = {
  famille(n, i, j) {
    const c = n + '/' + i + '/' + j; let r = index.get(c);
    if (r === undefined) { const e = [0, 1, 2, 3].map((k) => etat(n - 1, 2 * i + (k & 1), 2 * j + (k >> 1))); index.set(c, r = e.some((q) => q) ? { etats: e } : null); }
    return r;
  }
};
/* un chargeur factice : chaque fichier arrive au bout d’un moment, avec ses photos à refermer ; sourd : il livre même ce qu’on ne veut plus */
function chargeur(B, panne) {
  const C = { heure: 0, enVol: [], photos: 0, fichiers: 0, tuiles: 0, trop: 0, demandes: {}, sourd: false };
  function tuile(n, i, j) {
    const c = 4096 * 2 ** n, p = 129, h = new Float32Array(p * p); let a = 1e9, z = -1e9;
    for (let v = 0; v < p; v++) for (let u = 0; u < p; u++) { const y = haut(i * c + u * c / 128, j * c + v * c / 128); h[v * p + u] = y; a = Math.min(a, y); z = Math.max(z, y); }
    C.photos++; C.tuiles++; let ouverte = true;
    return { cle: n + '/' + i + '/' + j, n, i, j, C: c, x0: i * c, z0: j * c, points: p, h, mini: a, maxi: z, eau: null, lac: null, bati: null, batiCote: 64, bois: null, champs: null, photo: { width: 512, close() { if (!ouverte) throw new Error('photo fermée deux fois'); ouverte = false; C.photos--; } } };
  }
  C.famille = function (n, i, j, o) {
    const cle = n + '/' + i + '/' + j; C.fichiers++; C.demandes[cle] = (C.demandes[cle] || 0) + 1; if (C.enVol.length >= 6) C.trop++;
    return new Promise((oui, non) => {
      const q = { fin: C.heure + 80 + tir() * 250, finir() {
        const e = panne && panne(cle, C.demandes[cle]); if (e && e.code) { non(Object.assign(new Error(e.code), e)); return; }
        oui(B.famille(n, i, j).etats.map((s, k) => !s || e === 'vide' ? null : s === 1 ? 'mer' : o.filles >> k & 1 ? tuile(n - 1, 2 * i + (k & 1), 2 * j + (k >> 1)) : null));
      } };
      C.enVol.push(q);
      o.signal.addEventListener('abort', () => { if (C.sourd) return; const x = C.enVol.indexOf(q); if (x >= 0) { C.enVol.splice(x, 1); non(Object.assign(new Error('annulé'), { code: 'annule' })); } });
    });
  };
  C.avancer = function (ms) { C.heure += ms; for (let k = C.enVol.length - 1; k >= 0; k--) if (C.enVol[k].fin <= C.heure) C.enVol.splice(k, 1)[0].finir(); };
  return C;
}
GG.sim.europe = GG.sim.europe || {}; GG.sim.europe.tuileMer = (n, i, j, mere) => mere && mere.lac ? null : { cle: n + '/' + i + '/' + j, n, i, j, mer: true };
/* un sol factice pour la physique : qui est posé, et dans quel ordre */
function solFactice() {
  const S = { origine: { x: 0, z: 0 }, posees: new Set(), fautes: 0 };
  S.poser = (t) => { if (S.posees.has(t.cle)) S.fautes++; S.posees.add(t.cle); if (!t.mer && t.n < 7 && !S.posees.has((t.n + 1) + '/' + (t.i >> 1) + '/' + (t.j >> 1))) S.fautes++; };
  S.oter = (n, i, j) => { if (!S.posees.delete(n + '/' + i + '/' + j)) S.fautes++; };
  S.hauteur = (x, z) => haut(x + S.origine.x, z + S.origine.z); S.climat = () => .5;
  return S;
}
/* les plans de côté d’une vue : cap, tangage, roulis, demi-angles */
function plans(cap, tang, roul, a, b) {
  const cy = Math.cos(cap), sy = Math.sin(cap), ct = Math.cos(tang), st = Math.sin(tang), cr = Math.cos(roul), sr = Math.sin(roul), f = [sy * ct, st, -cy * ct], r0 = [cy, 0, sy], u0 = [-sy * st, ct, cy * st];
  const r = r0.map((q, k) => q * cr + u0[k] * sr), u = u0.map((q, k) => q * cr - r0[k] * sr), P = [];
  for (const [s, e, t] of [[1, r, Math.tan(a)], [-1, r, Math.tan(a)], [1, u, Math.tan(b)], [-1, u, Math.tan(b)]]) P.push(s * e[0] + t * f[0], s * e[1] + t * f[1], s * e[2] + t * f[2], 0);
  return P;
}
/* des points du sol au hasard, vus par la caméra : combien de carreaux les couvrent ? */
function couverture(A, v, cap, nb, r, loin) {
  for (let k = 0; k < nb; k++) {
    const g = cap + (tir() - .5) * 1.2, d = 300 * Math.pow((loin || 3e5) / 300, tir()), x = v.X + Math.sin(g) * d, z = v.Z - Math.cos(g) * d, y = haut(x, z) - M.baisse(d); let dehors = false, n = 0;
    for (let p = 0; p < 16; p += 4) if (v.plans[p] * (x - v.X) + v.plans[p + 1] * (y - v.Y) + v.plans[p + 2] * (z - v.Z) < d * .01) dehors = true;
    if (dehors) continue;
    for (let q = 0; q < A.nb; q++) { const N = A.pN[q], c = N.C / 128, l = 16 * A.pS[q] * c, a = N.x0 + A.pI[q] * c, b = N.z0 + A.pJ[q] * c; if (x >= a && x < a + l && z >= b && z < b + l) n++; }
    r.points++; if (!n) r.trous++; if (n > 1) r.doubles++;
  }
}

/* ================================================================== 1. l’arbre */
async function arbre() {
  console.log('\n1. L’arbre des tuiles : dix vols au hasard, de 150 à 11 000 m');
  const P = M.qualites.normale.places, C = chargeur(BASE), E = solFactice(), couches = new Map(), A = M.arbre({ base: BASE, sol: E, charge: C, places: P, portee: M.qualites.normale.portee, maintenant: () => C.heure, poser(t, k) { if (k < 0 || k >= P) E.fautes++; couches.set(k, t.cle); return true; } });
  const s = { q: [], tuiles: 0, carreaux: 0, double: 0 }, r = { points: 0, trous: 0, doubles: 0 };
  for (let vol = 0; vol < 10; vol++) {
    const h = [150, 600, 2500, 6000, 11000][vol % 5], vit = h < 1000 ? 80 : h < 3000 ? 130 : 240, v = { X: (tir() - .5) * 2.6e6, Z: (tir() - .5) * 2.6e6, creux: null, plancher: 0 }; let cap = tir() * 6.28;
    for (let i = 0; i < 660; i++) {
      const t = i / 30, regard = cap + (t % 20 > 16 ? 1.6 : 0); cap += .004 * Math.sin(t / 9); C.avancer(1000 / 30);
      v.vx = Math.sin(cap) * vit; v.vz = -Math.cos(cap) * vit; v.X += v.vx / 30; v.Z += v.vz / 30; v.Y = haut(v.X, v.Z) + h; v.plans = plans(regard, -.06, Math.sin(t / 7) * .4, 38 * RAD, 21 * RAD); v.large = plans(regard, -.06, Math.sin(t / 7) * .4, 52 * RAD, 34 * RAD);
      if (i % 5 === 0) A.choisir(v);
      await tour(); A.envoyer(); A.montrer(v, 1 / 30);
      s.tuiles = Math.max(s.tuiles, A.stats().tuiles); s.carreaux = Math.max(s.carreaux, A.nb); if (t > 8) s.q.push(A.q);
      if (new Set(A.places.map((N) => N.k)).size !== A.places.length) s.double++;
      if (i % 60 === 59) couverture(A, v, regard, 300, r);
    }
  }
  check('jamais plus de tuiles que de places', s.tuiles <= P && s.tuiles > P / 2 && !s.double, s.tuiles + ' au plus sur ' + P);
  check('jamais plus de six demandes à la fois', C.trop === 0, C.fichiers + ' fichiers, ' + C.tuiles + ' tuiles décodées');
  check('ni trou ni recouvrement', r.trous === 0 && r.doubles === 0 && r.points > 8000, r.points + ' points');
  check('moins de 250 000 triangles', s.carreaux * 640 < 250000, Math.round(s.carreaux * .64) + ' 000 au pire');
  check('la finesse voulue presque partout', moyenne(s.q) > .9, 'q moyen ' + moyenne(s.q).toFixed(3));
  check('la physique reçoit la mère avant ses filles et les rend après', E.fautes === 0);
  A.choisir({ X: 0, Y: 900, Z: 0, vx: 0, vz: 0, creux: null, plancher: 0, plans: plans(0, 0, 0, .6, .4), large: plans(0, 0, 0, .8, .6) });
  C.sourd = true; const enVol = C.enVol.slice(); A.detruire(); enVol.forEach((q) => q.finir()); await tour(); await tour();
  boites(); await grandLac(); await regardLeve();
  check('fermé en plein chargement : rien d’ouvert, rien de posé', enVol.length > 0 && C.photos === 0 && E.posees.size === 0 && E.fautes === 0, enVol.length + ' fichiers en route, ' + C.photos + ' photos, ' + E.posees.size + ' tuiles');
}

/* quatre générations, de la plage (10 m) à l’aïeule qui voit la montagne (2 000 m) : la boîte d’un carreau suit sa tuile, sa mère et sa grand-mère, pas plus loin */
function boites() {
  const N = [0, 1, 2, 3].map(() => ({ q: 3, mere: null, siennes: null })), h = (y) => ({ points: 129, h: new Float32Array(16641).fill(y) }); N.forEach((x, k) => { x.mere = N[k + 1] || null; });
  const b = [2000, 300, 40, 10].map((y, k) => M.bornes(N[3 - k], h(y))), pic = h(10); pic.h[128 * 129 + 128] = 90; const c = M.bornes(N[0], pic);
  check('la boîte d’un carreau : sa tuile, sa mère et sa grand-mère, pas la montagne à 60 km', b[3][0] === 10 && b[3][1] === 300 && b[3][168] === 10 && b[3][169] === 300 && b[1][169] === 2000 && N[0].siennes[127] === 90 && N[0].siennes[1] === 10 && c[169] === 300, b.map((x) => x[168] + '-' + x[169]).join(', '));
}

/* au milieu d’un grand lac, l’index dit « pleine mer » : sa mère, qui en connaît le niveau, garde ce quart */
async function grandLac() {
  const lac = (n, i, j) => n === 1 && !(i & 1) && !(j & 1), B2 = { famille(n, i, j) { return n > 6 && n < 11 || n > 1 ? { etats: [0, 1, 2, 3].map((k) => lac(n - 1, 2 * i + (k & 1), 2 * j + (k >> 1)) ? 1 : 2) } : null; } };
  const C = chargeur(B2), E = solFactice(), f = C.famille, A = M.arbre({ base: B2, sol: E, charge: C, places: 56, portee: 3000, maintenant: () => C.heure, poser: () => true }), r = { points: 0, trous: 0, doubles: 0 }, v = { X: 5000, Z: 5000, Y: haut(5000, 5000) + 400, vx: 0, vz: 0, creux: null, plancher: 0, plans: plans(.7, -.06, 0, .66, .37), large: plans(.7, -.06, 0, .9, .6) };
  C.famille = (n, i, j, o) => f(n, i, j, o).then((l) => { l.forEach((t) => { if (t && t.cle && t.n === 2) t.lac = new Float32Array(1); }); return l; });
  for (let i = 0; i < 300; i++) { C.avancer(50); if (i % 5 === 0) A.choisir(v); await tour(); A.envoyer(); A.montrer(v, .05); }
  couverture(A, v, .7, 400, r); const quarts = new Set(); for (let q = 0; q < A.nb; q++) if (A.pN[q].n === 2 && A.pI[q] < 64 && A.pJ[q] < 64) quarts.add(A.pN[q].i + '/' + A.pN[q].j);
  const faux = [...E.posees].filter((c) => { const q = c.split('/').map(Number); return lac(...q); }).length, filles = [...E.posees].filter((c) => c[0] === '1').length; A.detruire(); C.enVol.forEach((q) => q.finir()); await tour(); await tour();
  check('au milieu d’un grand lac, pas de mer au niveau zéro : la tuile qui en connaît l’altitude y reste', !faux && filles > 5 && quarts.size > 1 && !r.trous && !r.doubles && r.points > 200 && !E.fautes && !E.posees.size, filles + ' filles autour, ' + quarts.size + ' quarts de lac, ' + r.points + ' points');
}

/* au fond d’une vallée, le bas de l’image juste à l’horizon : le niveau de la mer est hors de la vue, les crêtes n’y sont pas pour autant */
async function regardLeve() {
  const C = chargeur(BASE), E = solFactice(), A = M.arbre({ base: BASE, sol: E, charge: C, places: 56, portee: 3000, maintenant: () => C.heure, poser: () => true }), r = { points: 0, trous: 0, doubles: 0 };
  const v = { X: 0, Z: 0, vx: 0, vz: 0, creux: null, plancher: 0 }; for (let k = 0; k < 4000; k++) { const X = (tir() - .5) * 3e5, Z = (tir() - .5) * 3e5; if (haut(X, Z) > 0 && haut(X, Z) < 60 && !enMer(X, Z)) { v.X = X; v.Z = Z; break; } } v.Y = haut(v.X, v.Z) + 80;
  for (let q = 0; q < 12; q++) { const cap = q * .52; v.plans = plans(cap, .08 + (q % 3 - 1) * 2e-5, 0, .5, .08); v.large = plans(cap, .08, 0, .7, .28); for (let i = 0; i < 160; i++) { C.avancer(50); if (i % 5 === 0) A.choisir(v); await tour(); A.envoyer(); A.montrer(v, .05); } couverture(A, v, cap, 400, r, 5e4); }
  A.detruire(); C.enVol.forEach((q) => q.finir()); await tour(); await tour();
  check('le regard levé vers les crêtes : elles sont là', r.points > 60 && !r.trous && !r.doubles && !E.fautes && !E.posees.size, r.points + ' points, ' + r.trous + ' trous');
}

/* ================================================================== 2. le vrai index */
async function vrais() {
  console.log('\n2. Le vrai index des tuiles');
  const B = require('./aide_europe.js').monde({ aero: 'LFPG' }, { rayon: 1 }).base, l = [], q = []; let trop = 0;
  for (let k = 0; k < B.aeroports.length; k += Math.ceil(B.aeroports.length / 40)) l.push(B.aeroports[k]);
  /* chaque aéroport dans une des trois qualités, et les grands, entourés des tuiles les plus fines, dans toutes ; la vue la plus large du jeu (56° de haut), à plat, vers le bas, l’aile basse */
  const noms = Object.keys(M.qualites), pire = {}, bout = {}, fv = 28 * RAD, fh = Math.atan(Math.tan(fv) * 2.17), vols = l.map((a, k) => [a, noms[k % 3], [60, 700, 200, 9000][k % 4], k]);
  ['LFPG', 'EHAM', 'LFMN'].forEach((o) => noms.forEach((nom) => vols.push([B.aeroport(o), nom, 700, .3], [B.aeroport(o), nom, 200, 2.4])));
  for (const [a, nom, h, cap] of vols) {
    const Q = M.qualites[nom], C = chargeur(B), E = solFactice(), A = M.arbre({ base: B, sol: E, charge: C, places: Q.places, portee: Q.portee, maintenant: () => C.heure, poser() { return true; } });
    const v = { X: a.x, Z: a.z, Y: haut(a.x, a.z) + h, vx: 0, vz: 0, creux: null, plancher: 0, plans: plans(cap, -.1, 0, fh, fv), large: plans(cap, -.1, 0, fh + .2, fv + .2) };
    for (let i = 0; i < 160; i++) { C.avancer(100); A.choisir(v); await tour(); while (A.envoyer()); A.montrer(v, .1); if (i > 5 && !A.attente()) break; }
    q.push(A.q); if (A.places.length > Q.places || A.attente()) trop++;
    for (const [bas, aile] of [[-.1, 0], [-.25, 0], [-.12, .45], [-.2, .9]]) {
      v.plans = plans(cap, bas, aile, fh, fv); A.montrer(v, 1e-4); pire[nom] = Math.max(pire[nom] || 0, A.nb * 640);
      /* le sommet le plus lointain de chaque carreau, en part de la distance où la maille double laisse la place à la quadruple */
      for (let k = 0; k < A.nb; k++) { const N = A.pN[k], m = A.pS[k] * N.C / 128, x = N.x0 + A.pI[k] * N.C / 128, z = N.z0 + A.pJ[k] * N.C / 128; for (let c = 0; c < 4; c++) { const X = x + (c & 1) * 16 * m, Z = z + (c >> 1) * 16 * m; bout[nom] = Math.max(bout[nom] || 0, Math.hypot(X - v.X, Z - v.Z, v.Y - haut(X, Z)) * 16 / (Q.portee * m)); } }
    }
    A.detruire(); await tour(); if (C.photos || E.fautes) trop++;
  }
  check(l.length + ' vrais aéroports au hasard et trois grands : tout tient dans les places', trop === 0 && moyenne(q) > .85, 'q moyen ' + moyenne(q).toFixed(2) + ', le plus bas ' + (-maxi(q.map((x) => -x))).toFixed(2));
  check('et dans les 250 000 triangles, dans les trois qualités', noms.every((n) => pire[n] > 100000 && pire[n] < 250000), noms.map((n) => n + ' ' + pire[n]).join(', '));
  check('deux carreaux voisins restent joints : au bout du plus fin, l’autre suit au pire la maille suivante, celle que le nuanceur connaît', noms.every((n) => bout[n] < 1.4), noms.map((n) => n + ' ' + bout[n].toFixed(2)).join(', ') + ' (le glissement commence à 0,72 et 1,44)');
  /* un saut derrière le rideau, la caméra immobile : la première tuile de trop, encore à l’image, ne garde pas la place de celle que l’on attend */
  const coinces = [], Q = M.qualites.normale;
  for (const vues of [[['LFPO', 2919.3, 1.238], ['LFPG', 491.2, 2.42]], [['LFBP', 757.5, 4.349], ['LFBT', 665.9, 5.152]], [['EBCI', 2455.3, 4.585], ['EBBR', 938.8, 2.753]]]) {
    const C = chargeur(B), A = M.arbre({ base: B, sol: solFactice(), charge: C, places: Q.places, portee: Q.portee, maintenant: () => C.heure, poser() { return true; } });
    for (const [nom, h, cap] of vues) {
      const a = B.aeroport(nom), v = { X: a.x, Z: a.z, Y: haut(a.x, a.z) + h, vx: 0, vz: 0, creux: null, plancher: 0, plans: plans(cap, -.1, 0, fh, fv), large: plans(cap, -.1, 0, fh + .2, fv + .2) }; let i = 0;
      do { C.avancer(30); await tour(); A.choisir(v); A.caler(); A.montrer(v, 0); while (A.envoyer()); } while (++i < 200 && (i < 4 || A.attente()));
      if (A.attente()) coinces.push(nom);
    }
    A.detruire(); await tour();
  }
  check('d’un aéroport au voisin, la préparation va toujours au bout', coinces.length === 0, coinces.join());
}

/* ================================================================== 3. les pannes */
async function pannes() {
  console.log('\n3. Les pannes');
  const vue = (X, Z) => ({ X, Z, Y: haut(X, Z) + 700, vx: 0, vz: 0, creux: null, plancher: 0, plans: plans(1, -.1, 0, .66, .37), large: plans(1, -.1, 0, .9, .6) });
  async function vol(panne, ms) {
    const C = chargeur(BASE, panne), E = solFactice(), A = M.arbre({ base: BASE, sol: E, charge: C, places: M.qualites.normale.places, portee: M.qualites.normale.portee, maintenant: () => C.heure, poser() { return true; } }), v = vue(-200000, -300000), r = { points: 0, trous: 0, doubles: 0 };
    for (let t = 0; t < ms; t += 100) { C.avancer(100); A.choisir(v); await tour(); while (A.envoyer()); A.montrer(v, .1); if (t % 2000 === 0) couverture(A, v, 1, 200, r); }
    return { C, E, A, r };
  }
  let coupe = true, a = await vol((cle) => coupe && { code: 'reseau' }, 30000); const essais = maxi(Object.values(a.C.demandes)), v = vue(-200000, -300000);
  check('réseau coupé : on réessaie de plus en plus tard, la terre reste sans trou', essais >= 3 && essais <= 6 && a.r.trous === 0, essais + ' essais en 30 s'); const coupures = a.A.stats().coupures;
  coupe = false; for (let t = 0; t < 40000; t += 100) { a.C.avancer(100); a.A.choisir(v); await tour(); while (a.A.envoyer()); a.A.montrer(v, .1); }
  check('réseau revenu : le paysage se complète', a.A.attente() === 0 && a.A.places.length > 20, a.A.places.length + ' tuiles');
  check('les coupures d’affilée se comptent, et s’oublient dès qu’un fichier arrive', coupures >= 3 && a.A.stats().coupures === 0, coupures + ' puis ' + a.A.stats().coupures); a.A.detruire();
  a = await vol((cle) => cle[0] < '4' && { code: 'absent' }, 20000); const fines = Object.keys(a.C.demandes).filter((c) => c[0] < '4').map((c) => a.C.demandes[c]);
  check('fichiers absents : demandés une seule fois, la mère reste', maxi(fines) === 1 && a.r.trous === 0 && a.r.doubles === 0, fines.length + ' fichiers'); a.A.detruire();
  /* rangés, mais illisibles, et rien ne peut les rendre pour l’instant (e.passe : Wi-Fi sans Internet) : ils ne sont pas perdus */
  let muet = true; a = await vol((cle) => muet && cle[0] < '4' && { code: 'abime', passe: true }, 60000); const tentes = Object.keys(a.C.demandes).filter((c) => c[0] < '4').map((c) => a.C.demandes[c]), grosses = a.A.places.filter((N) => N.n < 3).length;
  muet = false; for (let t = 0; t < 70000; t += 100) { a.C.avancer(100); a.A.choisir(v); await tour(); while (a.A.envoyer()); a.A.montrer(v, .1); }
  check('fichiers illisibles pour un moment : redemandés de plus en plus tard, et le paysage se complète dès qu’ils se lisent', maxi(tentes) >= 4 && maxi(tentes) <= 6 && !grosses && a.A.places.filter((N) => N.n < 3).length > 4 && a.r.trous === 0, maxi(tentes) + ' essais, ' + grosses + ' puis ' + a.A.places.filter((N) => N.n < 3).length + ' tuiles fines'); a.A.detruire();
  a = await vol((cle) => cle[0] === '5' && 'vide', 20000);
  check('filles promises et absentes : pas de trou', a.r.trous === 0 && a.r.doubles === 0 && a.C.photos === 0, a.r.points + ' points'); a.A.detruire();
}

/* ================================================================== 4. le paysage entier, avec un moteur de rendu factice */
function moteur() {
  const c = { textures: 0, autres: 0, images: 0, rendus: 0, passes: [], cases: [], biais: [] }, proprietes = new Map(); let cible = null;
  const creer = { createTexture: 'textures', createBuffer: 'autres', createProgram: 'autres', createFramebuffer: 'autres', createVertexArray: 'autres', createShader: 'autres' }, gl = new Proxy({}, {
    get: (o, k) => /^[A-Z][A-Z0-9_]+$/.test(k) ? k : k === 'getExtension' ? () => ({ TEXTURE_MAX_ANISOTROPY_EXT: 'biais' }) : k === 'texParameterf' ? (cible, quoi, v) => { if (quoi === 'biais') c.biais.push(v); } : creer[k] ? () => { c[creer[k]]++; return {}; } : /^delete/.test(k) ? () => { c[k === 'deleteTexture' ? 'textures' : 'autres']--; } : () => null
  });
  const etat = new Proxy({ buffers: { depth: { setTest() {} }, color: { setMask() {} } } }, { get: (o, k) => k in o ? o[k] : () => {} });
  return {
    c, autoClear: true, state: etat, capabilities: { getMaxAnisotropy: () => 16 }, getContext: () => gl,
    properties: { get(t) { if (!proprietes.has(t)) proprietes.set(t, {}); return proprietes.get(t); }, remove(t) { proprietes.delete(t); } },
    initTexture() { c.images++; }, getRenderTarget: () => cible, setRenderTarget(r, l) { cible = r; c.couche = l || 0; },
    render(scene) { c.rendus++; const m = scene.children[0].material, u = m.uniforms; if (u.uPieces) c.passes.push({ n: u.uNb.value, pas: u.uPas.value, p: u.uPieces.value.slice(0, u.uNb.value).map((q) => q.toArray()) }); else if (u.uCase) { c.cases.push([u.uCase.value.z, c.couche]); c.texte = m.fragmentShader; } }
  };
}
function paysage(qualite, X, Z) {
  const C = chargeur(BASE), E = solFactice(), R = moteur(), V = (a) => ({ value: a }), O = E.origine; O.x = Math.round(X / 4096) * 4096; O.z = Math.round(Z / 4096) * 4096; E.base = BASE;
  const U = { uLumDir: V(new THREE.Vector3(.3, .8, .5).normalize()), uNuit: V(0), uSolMer: V(new THREE.Vector3(.01, .02, .05)), mCreux: V(new THREE.Vector4()), mCreuxK: V(0) }, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(56, 2.16, .5, 420000);
  const m = { origine: O, base: BASE, uniformes: U, zonePleine: false, uniformesSol: (p) => Object.assign({}, p), phase: () => V(new THREE.Vector2()), hauteur: (x, z) => haut(x + O.x, z + O.z) }, morceau = '';
  const S = M.creer({ THREE, renderer: R, scene, monde: m, sol: E, charge: C, qualite, uniformes: U, glsl: { uniformes: morceau, ombreUniformes: morceau, solUniformes: morceau, brume: morceau, ombre: morceau, courbe: morceau, creux: morceau, mer: morceau, terre: morceau } });
  camera.position.set(X - O.x, haut(X, Z) + 700, Z - O.z); camera.rotation.set(-.15, -.8, 0, 'YXZ');
  return { C, E, R, U, O, S, scene, camera, m };
}
async function derriere(p, promesse) { let fini = null; promesse.then((r) => { fini = r; }); for (let k = 0; k < 900 && fini === null; k++) { p.C.avancer(60); await new Promise((r) => setTimeout(r, 1)); } return fini; }
async function entier() {
  console.log('\n4. Le paysage entier');
  const p = paysage('normale', -200000, -300000), S = p.S, cam = p.camera;
  check('préparé derrière le rideau', await derriere(p, S.preparer(cam.position.x, cam.position.y, cam.position.z, cam)) === true && S.stats().attente === 0, JSON.stringify(S.stats()));
  check('vu de biais, rien ne scintille : les quatre piles lisses des tuiles et le tapis ont leur anisotropie', p.R.c.biais.join(' ') === '8 8 8 8 8' && S.groupe.children[0].material.defines.ETIRE === '8.0', p.R.c.biais.join(' '));
  const UT = S.groupe.children[0].material.uniforms, etages = () => UT.uPhases.value.map((h, k) => ({ pas: h.z, couche: h.w, c: UT.uCadres.value[k] })).filter((e) => e.c.z > e.c.x), veille = () => etages().map((e) => e.pas).join(' ');
  check('à 700 m du sol, l’étage à un mètre par point n’a rien à montrer : il double celui de deux mètres', veille() === '2 2 4 8 16 32', veille());
  const fin = () => Math.min.apply(null, etages().map((e) => e.c.z - e.c.x)), relief = p.E.hauteur, y0 = cam.position.y, vue = (h) => { p.E.hauteur = h; for (let i = 0; i < 20; i++) S.maj(1 / 30, cam); return fin(); };
  cam.position.y = 1800; const plaine = vue(() => 0), versant = vue((x) => x > cam.position.x + 300 ? 3000 : 0); p.E.hauteur = relief; cam.position.y = y0;
  check('un versant tout proche garde son détail, même haut au-dessus de la vallée', plaine === 3328 && versant === 832, plaine + ' puis ' + versant + ' m');
  const s0 = S.stats(); check('dans son budget', s0.octets < 70e6 && s0.appels <= 4 && s0.triangles < 250000, (s0.octets / 1e6).toFixed(1) + ' Mo, ' + s0.appels + ' dessins, ' + s0.triangles + ' triangles');
  /* un iPhone ne permet que 16 textures par nuanceur, un ordinateur le double : un dépassement ne se verrait que sur le téléphone. Les morceaux de monde.js en lisent sept */
  const lues = S.groupe.children.map((g) => new Set(g.material.fragmentShader.match(/uniform[^;]*sampler\w*\s+\w+/g)).size);
  check('le nuanceur du sol tient dans les 16 textures d’un iPhone : 7 à lui, 7 de monde.js', lues.every((n) => n <= 7), lues.join(' et '));
  /* le sol de près : chaque région est entièrement couverte par les tuiles qu’on lui donne */
  let nues = 0; p.R.c.passes.forEach((q) => { for (let k = 0; k < 40; k++) { const x = tir() * 150 * q.pas, z = tir() * 150 * q.pas; if (!q.p.some((t) => x >= t[0] && x <= t[0] + t[2] && z >= t[1] && z <= t[1] + t[2])) nues++; } });
  check('sol de près : aucune case dessinée sans tuile dessous', nues === 0 && p.R.c.passes.length > 60, p.R.c.passes.length + ' cases');
  let pire = 0, cases = 0, manque = 0; const ms = [], vit = 130;
  for (let i = 0; i < 900; i++) {
    p.C.avancer(1000 / 30); await tour(); const im = p.R.c.images, n = p.R.c.passes.length; cam.position.x += vit / 30 * .7; cam.position.z -= vit / 30 * .7; cam.position.y = haut(cam.position.x + p.O.x, cam.position.z + p.O.z) + 700;
    const t = process.cpuUsage(); S.maj(1 / 30, cam); const d = process.cpuUsage(t); ms.push((d.user + d.system) / 1e3);
    pire = Math.max(pire, p.R.c.images - im); cases = Math.max(cases, p.R.c.passes.length - n); if (S.stats().q < .8) manque++;
  }
  ms.sort((a, b) => a - b); check('en vol : une photo et deux cases au plus par image', pire === 1 && cases <= 2, ms[ms.length >> 1].toFixed(2) + ' ms par image, ' + ms[Math.floor(ms.length * .99)].toFixed(2) + ' au 99e centile');
  /* un demi-tour, à 30 images par seconde : combien de temps avant que plus rien n’arrive ni ne se redessine ? À une étape de tuile par image, il fallait près de cinq secondes.
     L’horloge du téléphone est la nôtre : rapide, elle ne bouge pas pendant une image ; lente, chaque étape lui prend 10 ms, et l’on s’en tient à une */
  const devantMoi = cam.rotation.y, demiTours = async (lente) => {
    const l = [], plus = [0, 0]; let h = 0; performance.now = () => lente ? h += 10 : h;
    try {
      for (let r = 0; r < 4; r++) {
        cam.rotation.y += Math.PI * (r & 1 ? .8 : 1); let dernier = 0;
        for (let i = 1; i < 260; i++) { p.C.avancer(1000 / 30); await tour(); const im = p.R.c.images, n = p.R.c.passes.length; S.maj(1 / 30, cam); const a = p.R.c.images - im, b = p.R.c.passes.length - n; if (a || b) dernier = i; plus[0] = Math.max(plus[0], a); plus[1] = Math.max(plus[1], b); }
        l.push(dernier / 30);
      }
    } finally { delete performance.now; }
    return { l, plus, dit: l.map((x) => x.toFixed(1)).join(' ') + ' s, au plus ' + plus.join(' photo et ') + ' cases' };
  };
  const vite = await demiTours(false), lent = await demiTours(true); cam.rotation.y = devantMoi; for (let i = 0; i < 200; i++) { p.C.avancer(1000 / 30); await tour(); S.maj(1 / 30, cam); }
  check('demi-tour : tout est en place en trois secondes, une photo et cinq cases au plus par image', maxi(vite.l) < 3 && vite.plus[0] === 1 && vite.plus[1] <= 5, vite.dit);
  check('sur un téléphone à la peine, une étape par image, comme en ligne droite', maxi(lent.l) > 3 && lent.plus[0] === 1 && lent.plus[1] <= 5, lent.dit);
  /* glissement de l’origine : vu de la caméra, rien ne bouge */
  const lot = () => S.groupe.children.map((g) => [g.geometry.instanceCount].concat(Array.from(g.geometry.getAttribute('aLieu').array.slice(0, g.geometry.instanceCount * 4)))), av = lot(); p.O.x += 8192; p.O.z -= 4096; cam.position.x -= 8192; cam.position.z += 4096; S.deplacer(8192, -4096); const refaites = p.R.c.passes.length; S.maj(1e-6, cam); const ap = lot();
  check('l’origine glisse : les mêmes carreaux à la même place, le sol de près reste', av.length === ap.length && av.every((a, k) => a.length === ap[k].length && a.every((x, i) => Math.abs(x - ap[k][i]) < .02)) && p.R.c.passes.length - refaites <= 2 && RUES.uniformes.uRues.value.x === p.O.x / 512);
  /* on monte, on redescend : les étages les plus fins s’effacent, doublent les suivants, puis reprennent leur rang sans que rien soit à refaire */
  const voler = (h, n) => { p.R.c.cases = []; for (let i = 0; i < n; i++) { cam.position.y = haut(cam.position.x + p.O.x, cam.position.z + p.O.z) + h; S.maj(1 / 30, cam); } return p.R.c.cases.length; };
  const etats = UT.uEtats.value.image.data, couche0 = () => maxi(Array.from(etats.subarray(0, 64))), pas = [];
  voler(200, 260); const bas0 = veille(); for (let i = 0; i < 40 && etages()[0].pas === 1; i++) { pas.push(couche0()); voler(1100, 1); }
  check('en montant, le sol à un mètre par point s’efface en fondu', bas0 === '1 2 4 8 16 32' && pas.length >= 9 && pas.length <= 15 && pas[0] === 255 && pas.every((q, i) => !i || pas[i - 1] - q <= 30), pas.length + ' images');
  voler(2000, 60); const en = veille(), descend = voler(200, 260);
  check('en altitude, les étages fins doublent les plus larges ; en bas, chacun a repris son rang', en === '4 4 8 8 16 32' && veille() === '1 2 4 8 16 32' && couche0() === 255 && voler(200, 20) === 0, en + ', puis ' + veille() + ' en ' + descend + ' cases');
  /* à plat, le bas de l’image montre le sol à 1,9 fois la hauteur : l’étage qui a la finesse de ce point y est, et jusqu’à deux cases plus loin ; et sur presque toute la largeur
     de l’image dès qu’il a son jumeau, quel que soit le cap */
  const tourne = cam.rotation.x, cap = cam.rotation.y, nus = [], etroits = []; cam.rotation.x = 0;
  for (const h of [150, 700, 1500, 3000, 6000, 11000]) for (const lacet of h < 3000 ? [cap] : [cap, 0, -.4]) {
    cam.rotation.y = lacet; voler(h, 260); const d = h / Math.tan(28 * RAD), pas = Math.max(1, 2 ** Math.ceil(Math.log2(h / Math.sin(28 * RAD) * .0015 / 1.7))), l = etages(), avec = l.filter((e) => e.pas === pas);
    const couvre = (e, q, t, m) => { const x = -q * Math.sin(lacet) + t * Math.cos(lacet), z = -q * Math.cos(lacet) - t * Math.sin(lacet), c = e.c; return x > c.x + m * e.pas && x < c.z - m * e.pas && z > c.y + m * e.pas && z < c.w - m * e.pas; };
    for (const q of [d * 1.02, d + 256 * pas]) if (!avec.some((e) => couvre(e, q, 0, 40))) nus.push(h + ' m, ' + pas + ' m par point, à ' + Math.round(q));
    if (l.some((e) => etats.subarray(64 * e.couche, 64 * e.couche + 64).some((x) => x < 255))) nus.push(h + ' m : étage incomplet');
    if (h >= 3000) for (let u = -.7; u < .71; u += .1) for (const q of [1.02, 1.3]) if (!l.some((e) => e.pas <= 2 * pas && couvre(e, q * d, q * d * u * 2.16 * Math.tan(28 * RAD), 0))) etroits.push(h + ' m, cap ' + lacet.toFixed(1) + ', à ' + u.toFixed(1) + ' du bord');
  }
  check('en vol à plat, de 150 à 11 000 m, le sol est fin là où l’image commence à le montrer', nus.length === 0, nus.join(' ; '));
  check('de haut, il l’est aussi sur les côtés de l’image', etroits.length === 0, etroits.slice(0, 5).join(' ; ')); cam.rotation.y = cap; voler(11000, 200);
  let refait = 0; for (let i = 0; i < 120; i++) { cam.rotation.x = .03 * Math.sin(i / 5); const n = p.R.c.passes.length; S.maj(1 / 30, cam); refait += p.R.c.passes.length - n; } cam.rotation.x = tourne;
  check('un nez qui tremble ne fait presque rien redessiner', refait < 40, refait + ' cases en quatre secondes');
  voler(200, 200);
  const total = p.R.c.passes.length; p.U.uNuit.value = 1; for (let i = 0; i < 400; i++) S.maj(1 / 30, cam); check('la nuit tombe : le sol de près se redessine en entier, puis se repose', p.R.c.passes.length - total > 100 && p.R.c.passes.length - total < 400, (p.R.c.passes.length - total) + ' cases');
  /* un saut, puis la fermeture en plein chargement */
  p.O.x = 614400; p.O.z = -409600; cam.position.set(0, haut(614400, -409600) + 900, 0); S.deplacer(0, 0); const promesse = S.preparer(cam.position.x, cam.position.y, cam.position.z, cam); let rendu = null; promesse.then((r) => { rendu = r; }); for (let k = 0; k < 80 && !(p.C.enVol.length && p.C.photos); k++) { p.C.avancer(30); await new Promise((r) => setTimeout(r, 6)); }
  p.C.sourd = true; const enVol = p.C.enVol.slice(); S.detruire(); enVol.forEach((q) => q.finir()); await new Promise((r) => setTimeout(r, 40));
  check('fermé en plein saut : la promesse se rend, tout est libéré', rendu === false && enVol.length > 0 && p.C.photos === 0 && p.E.posees.size === 0 && p.R.c.textures === 0 && p.scene.children.length === 0 && p.R.getRenderTarget() === null, [rendu, enVol.length, p.C.photos, p.E.posees.size, p.R.c.textures, p.scene.children.length].join(' '));
  S.maj(1 / 30, cam); S.detruire(); check('après la fermeture, plus rien ne bouge', p.C.photos === 0);
  for (const q of ['eco', 'haute']) { const e = paysage(q, 100000, 200000); const f = await derriere(e, e.S.preparer(e.camera.position.x, e.camera.position.y, e.camera.position.z, e.camera)), s = e.S.stats(); check('qualité ' + q, f === true && s.octets < (q === 'eco' ? 50e6 : 70e6) && s.triangles < 250000, (s.octets / 1e6).toFixed(1) + ' Mo, ' + s.triangles + ' triangles'); e.S.detruire(); }
  /* decor-quartiers.js mal arrivé sur le téléphone : il manque les maisons, pas le sol */
  const quartiers = GG.sim.decorQuartiers; GG.sim.decorQuartiers = undefined;
  try {
    const e = paysage('normale', 100000, 200000), f = await derriere(e, e.S.preparer(e.camera.position.x, e.camera.position.y, e.camera.position.z, e.camera)), t = e.R.c.texte || ''; e.S.deplacer(0, 0); e.S.maj(1 / 30, e.camera); e.S.detruire();
    check('sans decor-quartiers.js, le sol se dessine quand même, avec les mêmes rues', f === true && e.R.c.passes.length > 60 && t.indexOf(RUES.glsl.split('vec4 qRues')[0].trim()) > 0 && e.R.c.textures === 0, e.R.c.passes.length + ' cases');
  } finally { GG.sim.decorQuartiers = quartiers; }
}

/* ================================================================== 5. l’eau et ses berges, le plan des rues */
function berges() {
  console.log('\n5. L’eau, ses berges, et le plan des rues');
  const n = 129, h = new Float32Array(n * n).fill(430), lac = new Float32Array(n * n).fill(NaN), s = new Uint32Array(n * n);
  for (let j = 0; j < n; j++) { h[j * n + 40] = 396; h[j * n + 90] = -20; for (let i = 39; i < 42; i++) lac[j * n + i] = 400; }      // un fleuve à 400 m, une mer
  M.serrer(h, lac, s);
  const lire = (i) => { const v = s[7 * n + i], a = (v >>> 14) * .025 - 500, l = v & 16383; return [a, l ? a + l * .25 - 3600.25 : 0]; }, pres = (x, y) => Math.abs(x - y) < .14;
  check('les altitudes se relisent', [39, 40, 60, 90].every((i) => Math.abs(lire(i)[0] - h[7 * n + i]) < .013));
  check('au-dessus du niveau du fleuve ou de la mer, c’est la berge ; un ruisseau sans niveau connu suit le sol', pres(lire(39)[1], 400) && pres(lire(41)[1], 400) && lire(89)[1] === 0 && lire(90)[1] === 0 && lire(91)[1] === 0 && pres(lire(60)[1], 430), [39, 41, 89, 90, 60].map((i) => lire(i)[1].toFixed(1)).join(' '));
  /* une île escarpée et un lac de montagne, au fond bien plus bas que leur rive, dessinés un sommet sur deux, quatre ou huit */
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = j * n + i, a = Math.hypot(i - 30, j - 64), b = Math.hypot(i - 95, j - 64); h[o] = i < 64 ? (a < 14 ? 900 - 60 * a : -250) : (b < 14 ? 1500 : 1600 + 70 * (b - 14)); lac[o] = i > 63 && b < 15 ? 1600 : NaN; }
  M.serrer(h, lac, s);
  const eau = (o) => { const v = s[o], a = (v >>> 14) * .025 - 500, l = v & 16383; return [a, l ? a + l * .25 - 3600.25 : 0]; }; let monte = 0, sec = 0;
  for (const p of [1, 2, 4, 8]) for (let j = 0; j + p < n; j += p) for (let i = 0; i + p < n; i += p) for (const q of [[p, 0], [0, p], [p, p]]) { if (i < 64 && i + q[0] > 63) continue; const a = eau(j * n + i), b = eau((j + q[1]) * n + i + q[0]), vrai = i < 64 ? 0 : 1600; for (let t = .1; t < 1; t += .2) { const y = a[0] + (b[0] - a[0]) * t, l = a[1] + (b[1] - a[1]) * t; if (y < l - .3 && l > vrai + .3) monte++; if (y > vrai + .3 !== y > l + .3 && Math.abs(y - l) > .3) sec++; } }
  check('vue de loin, sur un sommet sur deux, quatre ou huit, l’eau reste à son niveau et ne grimpe pas les versants', !monte && !sec, monte + ' et ' + sec + ' points faux');
}
function plan() {
  const net = (s) => s.replace(/\s+/g, '').replace(/(\d)\.0?(?!\d)/g, '$1.').replace(/(^|[^\d])0\./g, '$1.'), eux = net(RUES.glsl);
  const formules = ['(c>>3)+5000,(vec2(c&7)+f)*.125', 'float(qMele(d+9000)&255u)/256.', 'vec4(1024.-max(abs(e.x),abs(e.y)),6.5,3.', 'qMele(d*8+ivec2(m)+20004)', '5.+float((b>>1)&3u)', 'float((b>>3)&31u)/51.6667-.3', 'qMele(ivec2(int(b&65535u),int(i)+7))', '3.+float(b%3u)', 'float((b>>8)&31u)/51.6667-.3', '+420.*qPli', '+38.*qPli'];
  const manque = formules.filter((f) => eux.indexOf(f) < 0); check('les formules recopiées dans le nuanceur sont toujours celles de decor-quartiers.js', manque.length === 0, manque.join(' ; ') || formules.length + ' formules');
}

(async function () {
  const t0 = Date.now();
  await arbre(); await vrais(); await pannes(); await entier(); berges(); plan();
  console.log('\n' + (echecs ? echecs + ' ÉCHEC(S) sur ' + controles : 'Tout est bon (' + controles + ' contrôles)') + ' en ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
