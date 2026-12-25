/*
 * La carte de l’Europe (js/sim/carte.js, docs/EUROPE.md § 5.8), sur la vraie base, avec une fausse toile, un faux chargeur de photos et une horloge que l’on avance à la main :
 * la projection au pixel près, les gestes, le choix au doigt, les noms (jamais deux l’un sur l’autre, rien qui clignote en glissant), les photos (une demande par famille, abandon de ce qui
 * sort de l’écran, mémoire bornée), la route, la vie de la toile (sans taille, gelée, détruite en plein chargement).
 *
 *   node tests/test_carte.js            ne lit que data/europe/base.bin ; aucun réseau ; [un autre carte.js] en argument ; SINGE=2000 pour malmener la carte plus longtemps
 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), debut = Date.now();
let ok = 0; const rates = [];
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail !== undefined && detail !== '' ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail !== undefined ? '  (' + detail + ')' : '')); }
}
function titre(t) { console.log('\n--- ' + t + ' ---'); }
function proche(a, b, e) { return Math.abs(a - b) <= e; }
let graine = 20261224; const hasard = () => { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine / 0x7fffffff; };

/* ================================================================== un faux téléphone */
let T = 1000, raf = [], nRaf = 0, minuteurs = [], nMin = 0, erreurs = [];
Object.defineProperty(global, 'performance', { configurable: true, writable: true, value: { now: () => T } });
global.requestAnimationFrame = f => { raf.push([++nRaf, f]); return nRaf; };
global.cancelAnimationFrame = k => { raf = raf.filter(q => q[0] !== k); };
global.setTimeout = (f, ms) => { minuteurs.push([++nMin, T + (ms || 0), f]); return nMin; };
global.clearTimeout = k => { minuteurs = minuteurs.filter(q => q[0] !== k); };
process.on('unhandledRejection', e => erreurs.push(e));
const tour = () => new Promise(r => setImmediate(r));
/* le temps passe, une image toutes les 16 ms, ou plus vite quand on ne fait qu’attendre */
async function passe(ms, vu, pas) {
  for (const fin = T + ms; T < fin;) {
    T = Math.min(fin, T + (pas || 16));
    const dus = minuteurs.filter(q => q[1] <= T); minuteurs = minuteurs.filter(q => q[1] > T); dus.forEach(q => q[2]());
    const l = raf; raf = []; l.forEach(q => q[1](T)); await tour(); if (vu) vu();
  }
}

/* une toile qui note ce qu’on y dessine : photos et timbres posés, textes écrits, avec la transformation du moment */
const largeurLettre = l => /[ilI.,’'\- ]/.test(l) ? .28 : /[mwMW]/.test(l) ? .86 : /[A-ZÀ-Ý]/.test(l) ? .66 : .55;
const largeur = (police, t) => { let w = 0; for (const l of t) w += largeurLettre(l); return w * +/([\d.]+)px/.exec(police)[1]; };
class Contexte {
  constructor(c) { this.canvas = c; this.font = '10px x'; this.globalAlpha = 1; this.pile = []; this.m = [1, 0, 0, 1, 0, 0]; this.textes = []; this.poses = []; this.traits = []; this.arcs = []; this.mesures = 0; }
  save() { this.pile.push([this.m.slice(), this.globalAlpha]); }
  restore() { [this.m, this.globalAlpha] = this.pile.pop(); }
  setTransform(a, b, c, d, e, f) { this.m = [a, b, c, d, e, f]; }
  par(a, b, c, d, e, f) { const m = this.m; this.m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; }
  scale(x, y) { this.par(x, 0, 0, y, 0, 0); }
  translate(x, y) { this.par(1, 0, 0, 1, x, y); }
  rotate(a) { this.par(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0); }
  fillText(t, x, y) { this.textes.push({ t, x: this.m[0] * x + this.m[2] * y + this.m[4], y: this.m[1] * x + this.m[3] * y + this.m[5], l: largeur(this.font, t) * Math.hypot(this.m[0], this.m[1]), h: +/([\d.]+)px/.exec(this.font)[1] * Math.hypot(this.m[0], this.m[1]), al: this.textAlign, droit: Math.abs(this.m[1]) < 1e-9 }); }
  measureText(t) { this.mesures++; return { width: largeur(this.font, t) }; }
  fillRect(x, y, l, h) { if (x === 0 && y === 0 && l === this.canvas.width && h === this.canvas.height) { this.poses = []; this.textes = []; this.traits = []; this.arcs = []; this.fond = this.fillStyle; this.canvas.perdue = false; } else this.poses.push({ mer: true, x, y, l, h }); }
  drawImage(im, ...a) {
    if (im.ferme) throw new Error('une image fermée est dessinée');
    if (im.width === 0 || im.height === 0) throw new Error('une toile vide est dessinée');
    this.poses.push(a.length === 2 ? { im, x: a[0], y: a[1], l: im.width, h: im.height, alpha: this.globalAlpha } : a.length === 4 ? { im, x: a[0], y: a[1], l: a[2], h: a[3], alpha: this.globalAlpha } : { im, x: a[4], y: a[5], l: a[6], h: a[7], alpha: this.globalAlpha });
  }
  stroke() { this.traits.push(this.strokeStyle); }
  arc(x, y, r) { this.arcs.push({ x: this.m[0] * x + this.m[2] * y + this.m[4], y: this.m[1] * x + this.m[3] * y + this.m[5], r: r * Math.hypot(this.m[0], this.m[1]) }); }
  getImageData(x, y, l, h) { const d = new Uint8ClampedArray(l * h * 4), p = this.poses[this.poses.length - 1]; if (l === 8 && p.im.g && !p.im.perdue) d.fill(60); return { data: d, width: l, height: h }; }      // perdue : le téléphone l’a vidée
  createImageData(l, h) { return { data: new Uint8ClampedArray(l * h * 4), width: l, height: h }; }
}
['beginPath', 'closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'arcTo', 'fill', 'setLineDash', 'strokeText', 'putImageData', 'clip', 'rect'].forEach(f => { Contexte.prototype[f] = function () {}; });
let toilesOuvertes = [];
function toileNeuve(l, h, doc) {
  const c = { width: 300, height: 150, clientWidth: l, clientHeight: h, style: {}, ecoutes: {}, ownerDocument: doc, gauche: 0, haut: 0 };
  c.getContext = () => c.g || (c.g = new Contexte(c));
  c.addEventListener = (q, f) => { (c.ecoutes[q] = c.ecoutes[q] || []).push(f); };
  c.removeEventListener = (q, f) => { c.ecoutes[q] = c.ecoutes[q].filter(x => x !== f); };
  c.getBoundingClientRect = () => ({ left: c.gauche, top: c.haut, width: c.clientWidth, height: c.clientHeight });
  c.setPointerCapture = () => {};
  c.envoie = (type, o) => { const e = Object.assign({ type, pointerId: 1, pointerType: 'touch', button: 0, clientX: 0, clientY: 0, preventDefault() { this.retenu = true; } }, o); (c.ecoutes[type] || []).slice().forEach(f => f(e)); return e; };
  return c;
}
const doc = { hidden: false, ecoutes: [], createElement: () => { const c = toileNeuve(0, 0, doc); toilesOuvertes.push(c); return c; }, addEventListener: (q, f) => { doc.ecoutes.push(f); }, removeEventListener: (q, f) => { doc.ecoutes = doc.ecoutes.filter(x => x !== f); }, montre: oui => { doc.hidden = !oui; doc.ecoutes.slice().forEach(f => f()); } };

/* ================================================================== le vrai jeu, la vraie base, un faux chargeur */
['outils', 'charge', 'europe', 'avion-vol', 'avion-pilote', 'navigation'].forEach(n => require(path.join(ROOT, 'js/sim', n + '.js')));
const M = require(process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'js/sim/carte.js')), E = global.GG.sim.europe, N = global.GG.sim.navigation;
const lu = fs.readFileSync(path.join(ROOT, 'data/europe/base.bin')), B = E.lireBase(lu.buffer.slice(lu.byteOffset, lu.byteOffset + lu.length));
const COTE = n => 4096 * Math.pow(2, n), aero = i => B.aeroport(i), lonlat = (a, b) => E.versMonde(a, b);

/* sert(q) répond à une demande ; auto : chacune reçoit sa réponse au bout de tant de millisecondes ; sourd : il répond même à ce que l’on a abandonné */
function chargeur(auto) {
  const c = { demandes: [], ouvertes: 0, maxi: 0, auto, refus: {} };
  c.enCours = () => c.demandes.filter(q => !q.fini);
  c.sert = q => {
    if (q.fini) return; q.fini = true; if (c.refus[q.cle]) { q.non(Object.assign(new Error(c.refus[q.cle]), { code: c.refus[q.cle] })); return; }
    q.servie = true; q.ok([0, 1, 2, 3].map(k => { const i = 2 * q.i + (k & 1), j = 2 * q.j + (k >> 1), e = B.tuile(q.n - 1, i, j); if (e < 2) return e ? 'mer' : null; c.ouvertes++; return { width: 512, height: 512, n: q.n - 1, i, j, close() { if (!this.ferme) { this.ferme = true; c.ouvertes--; } } }; }));
  };
  c.images = (n, i, j, o) => new Promise((ok, non) => {
    const q = { cle: n + '/' + i + '/' + j, n, i, j, t: T, priorite: o.priorite, signal: o.signal, ok, non, fini: false, jumelle: c.enCours().some(v => v.cle === n + '/' + i + '/' + j) }; c.demandes.push(q); c.maxi = Math.max(c.maxi, c.enCours().length);
    o.signal.addEventListener('abort', () => { if (q.fini) return; q.annule = true; if (!c.sourd) { q.fini = true; non(Object.assign(new Error('annulé'), { code: 'annule' })); } });
    if (c.auto) global.setTimeout(() => c.sert(q), c.auto);
  });
  return c;
}
/* une carte ouverte, et de quoi la toucher */
function ouvre(l, h, o) {
  const q = Object.assign({ toile: toileNeuve(l, h, doc), charge: chargeur(30), choix: [] }, o);
  q.C = M.creer(Object.assign({ toile: q.toile, base: B, charge: q.charge, densite: 2, choisir: (a, i) => q.choix.push([a, i]) }, q.options)); q.g = q.toile.getContext('2d');
  q.L = l; q.H = h;
  q.monde = (x, y) => { const v = q.C.vue(); return { x: v.x + (x - q.L / 2) * v.mpp, z: v.z + (y - q.H / 2) * v.mpp }; };
  q.ecran = p => { const v = q.C.vue(); return { x: (p.x - v.x) / v.mpp + q.L / 2, y: (p.z - v.z) / v.mpp + q.H / 2 }; };
  q.calme = async () => { let n = 0, k = 0; for (; n < 2 && k < 400; k++) { await passe(48, null, 48); const s = q.C._etat(); n = s.repos && !s.enCours ? n + 1 : 0; } return k < 400; };
  q.voir = async (p, mpp) => { q.C.vue({ x: p.x, z: p.z, mpp }); return q.calme(); };
  q.doigt = (type, x, y, id, plus) => q.toile.envoie(type, Object.assign({ clientX: x + q.toile.gauche, clientY: y + q.toile.haut, pointerId: id || 1 }, plus));
  q.tape = async (x, y, ms, plus) => { q.doigt('pointerdown', x, y, 1, plus); await passe(ms || 50); q.doigt('pointerup', x, y, 1, plus); };
  q.glisse = async (x0, y0, x1, y1, ms) => { const n = Math.max(1, Math.round(ms / 16)); q.doigt('pointerdown', x0, y0); for (let k = 1; k <= n; k++) { await passe(16); q.doigt('pointermove', x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n); } };
  /* les textes de la dernière image, avec la place exacte que leurs lettres occupent, en pixels CSS */
  q.textes = () => {
    const r = [], D = q.toile.width / q.toile.clientWidth;
    q.g.poses.forEach((p, k) => { if (p.im && p.im.g && p.alpha > .02) p.im.g.textes.forEach(t => { const x0 = (p.x + t.x - (t.al === 'center' ? t.l / 2 : 0)) / D, y = (p.y + t.y) / D; r.push({ t: t.t, k, alpha: p.alpha, b: [x0, y - t.h / D * .36, x0 + t.l / D, y + t.h / D * .36] }); }); });
    q.g.textes.forEach(t => { if (t.droit) r.push({ t: t.t, k: -1, alpha: 1, b: [t.x / D, (t.y - t.h * .36) / D, (t.x + t.l) / D, (t.y + t.h * .36) / D] }); });
    return r;
  };
  /* les étiquettes : les lignes d’un même timbre ensemble */
  q.etiquettes = () => { const r = {}; q.textes().forEach(t => { const e = r[t.k] || (r[t.k] = { t: '', b: [1e9, 1e9, -1e9, -1e9], alpha: t.alpha }); e.t += (e.t && Math.abs(t.b[1] - e.y) > 1 ? ' / ' : '') + t.t; e.y = t.b[1]; e.b = [Math.min(e.b[0], t.b[0]), Math.min(e.b[1], t.b[1]), Math.max(e.b[2], t.b[2]), Math.max(e.b[3], t.b[3])]; }); return Object.keys(r).map(k => r[k]); };
  /* les ronds des aéroports et les points des villes, tels qu’ils sont dessinés : ce sont les timbres sans lettres, reconnus à leur plus grand disque */
  q.disques = () => { const D = q.toile.width / q.toile.clientWidth, r = { ronds: [], points: [] }; q.g.poses.forEach(p => { const a = p.im && p.im.g && !p.im.g.textes.length && p.im.g.arcs[0]; if (a && p.alpha > .3) r[a.r / D < 4.8 ? 'points' : 'ronds'].push({ x: (p.x + a.x) / D, y: (p.y + a.y) / D, r: a.r / D }); }); return r; };
  return q;
}
const dansBoite = (b, x, y) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3], recouvre = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
function empietements(l) { const r = []; for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) if (l[i].alpha > .3 && l[j].alpha > .3 && recouvre(l[i].b, l[j].b)) r.push(l[i].t + ' sur ' + l[j].t); return r; }
const PARIS = lonlat(2.35, 48.85), NICE = lonlat(7.2, 43.6);

(async () => {
  /* ================================================================== 1. la projection */
  titre('La projection et les photos à leur place');
  {
    const q = ouvre(390, 844); await q.calme(); let pire = 0, n = 0, faux = [], trous = [], joints = 0, vus = 0;
    for (const [p, mpp] of [[PARIS, 7000], [PARIS, 900], [NICE, 217.3], [lonlat(12.5, 41.9), 61.7], [lonlat(24.9, 60.3), 14.2], [aero('LFPG'), 4.1]]) {
      await q.voir(p, mpp); const v = q.C.vue(), D = 2;
      q.C._aeros().forEach(a => { const e = q.ecran(a.a); pire = Math.max(pire, Math.hypot(e.x - a.x, e.y - a.y)); n++; });
      const x0 = v.x - q.L / 2 * v.mpp, z0 = v.z - q.H / 2 * v.mpp, bord = (k, o, c) => Math.round((k * c - o) * D / v.mpp), photos = q.g.poses.filter(d => d.im && d.im.n !== undefined), par = {};
      photos.forEach(d => { const c = COTE(d.im.n), a = bord(d.im.i, x0, c), b = bord(d.im.j, z0, c); vus++; par[d.im.n + '/' + d.im.i + '/' + d.im.j] = d; if (d.x !== a || d.y !== b || d.x + d.l !== bord(d.im.i + 1, x0, c) || d.y + d.h !== bord(d.im.j + 1, z0, c)) faux.push(d.im.n + '/' + d.im.i + '/' + d.im.j); });
      photos.forEach(d => { const e = par[d.im.n + '/' + (d.im.i + 1) + '/' + d.im.j]; if (e && e.x !== d.x + d.l) joints++; });
      for (let y = 5; y < q.H; y += 21) for (let x = 5; x < q.L; x += 21) {                      // partout où une photo existe, elle est là ; jamais de blanc
        const w = q.monde(x, y); let e = 0; for (let m = 0; m < 10 && !e; m++) e = B.tuile(m, Math.floor(w.x / COTE(m)), Math.floor(w.z / COTE(m)));
        if (e === 2 && !photos.some(d => x * D >= d.x && x * D < d.x + d.l && y * D >= d.y && y * D < d.y + d.h)) trous.push(Math.round(w.x) + ' ' + Math.round(w.z));
      }
    }
    verifie(pire < 1e-6 && n > 60, 'chaque aéroport est à (x − x0) / mpp du bord', n + ' aéroports, ' + pire.toExponential(1) + ' px');
    verifie(!faux.length && vus > 25, 'chaque photo tombe sur son carré de ' + COTE(0) + ' × 2^n mètres, au pixel près', vus + ' photos' + (faux.length ? ', fausses : ' + faux.slice(0, 4) : ''));
    verifie(!joints, 'deux photos voisines se touchent sans jour ni recouvrement');
    verifie(!trous.length && q.g.fond === '#0e2b40', 'pas un trou : une photo partout où il y en a, la mer dessous', trous.length);
    /* toucher un point rend ce point, en mètres absolus */
    await q.voir(lonlat(5.2, 42.1), 310); await q.tape(120, 500); await passe(400); let w = q.monde(120, 500), c = q.choix[q.choix.length - 1];
    verifie(q.choix.length === 1 && c[0] === null && proche(c[1].x, w.x, 1e-6) && proche(c[1].z, w.z, 1e-6), 'un appui en pleine mer rend l’endroit exact, en mètres absolus');
    const geo = E.versGeo(c[1].x, c[1].z), x = lonlat(5.2, 42.1), dit = Math.hypot(x.x + (120 - 195) * 310 - c[1].x, x.z + (500 - 422) * 310 - c[1].z);
    verifie(dit < 1e-6 && geo.lon < 5.2 && geo.lat < 42.1, 'et cet endroit se relit en longitude et latitude', geo.lon.toFixed(3) + '° ' + geo.lat.toFixed(3) + '°');
    /* une toile décalée dans la page, étirée par la mise en page */
    q.toile.gauche = 40; q.toile.haut = 90; await q.voir(aero('LFLL'), 100); q.choix.length = 0; await q.tape(195, 422); verifie(q.choix.length === 1 && q.choix[0][0] === aero('LFLL'), 'la place de la toile dans la page est comptée');
    q.C.detruire();
  }

  /* ================================================================== 2. les gestes */
  titre('Les gestes');
  {
    const q = ouvre(390, 844); await q.voir(PARIS, 800); let v, w, u, k, l, p, m;
    /* glisser : le point du monde reste sous le doigt */
    q.doigt('pointerdown', 200, 400); q.doigt('pointermove', 195, 398); v = q.C.vue(); verifie(v.x === PARIS.x && v.z === PARIS.z, 'un doigt qui tremble ne bouge pas la carte');
    q.doigt('pointermove', 190, 396); w = q.monde(190, 396); let pire = 0;
    for (k = 1; k <= 30; k++) { await passe(16); q.doigt('pointermove', 190 - 5 * k, 396 + 7 * k); u = q.monde(190 - 5 * k, 396 + 7 * k); pire = Math.max(pire, Math.hypot(u.x - w.x, u.z - w.z)); }
    verifie(pire < 1e-6, 'en glissant, l’endroit touché reste sous le doigt', pire.toExponential(1) + ' m');
    /* l’élan : il prolonge le geste, faiblit toujours, et s’éteint */
    q.doigt('pointerup', 40, 606); v = q.C.vue(); l = []; await passe(4000, () => { u = q.C.vue(); l.push(Math.hypot(u.x - v.x, u.z - v.z) / v.mpp); v = u; });
    const total = l.reduce((a, b) => a + b, 0), fin = l.findIndex((d, i) => l.slice(i).every(e => e === 0));
    verifie(total > 90 && total < 260 && fin > 20 && fin * 16 < 3000, 'l’élan prolonge le geste puis s’éteint', Math.round(total) + ' px en ' + fin * 16 + ' ms');
    verifie(l.slice(1, fin).every((d, i) => d <= l[i] + .05), 'il ne fait que faiblir');
    verifie(q.C._etat().repos, 'au repos, plus une image n’est dessinée');
    await q.glisse(300, 600, 100, 600, 200); await passe(150); q.doigt('pointermove', 100, 600); await passe(16); q.doigt('pointermove', 100, 600); q.doigt('pointerup', 100, 600); v = q.C.vue(); await passe(300);
    await q.glisse(300, 600, 100, 600, 200); await passe(150); q.doigt('pointerup', 100, 600); u = q.C.vue(); await passe(300); verifie(q.C.vue().x === u.x && v.x !== u.x, 'un doigt qui s’arrête avant de se lever : pas d’élan');
    await q.glisse(300, 600, 60, 600, 160); q.doigt('pointerup', 60, 600); await passe(48); q.choix.length = 0; q.doigt('pointerdown', 200, 400); v = q.C.vue(); await passe(60); q.doigt('pointerup', 200, 400); await passe(500);
    verifie(q.C.vue().x === v.x && !q.choix.length, 'un doigt posé sur la carte qui file l’arrête, sans rien choisir');
    verifie(!q.choix.length, 'glisser ne choisit rien');

    q.doigt('pointerdown', 200, 400); await passe(50); q.doigt('pointercancel', 200, 400); await passe(500); verifie(!q.choix.length, 'un appui repris par le téléphone non plus');

    /* pincer : chacun des deux doigts garde son endroit */
    await q.voir(PARIS, 800); q.doigt('pointerdown', 150, 500, 1); q.doigt('pointerdown', 250, 420, 2); q.doigt('pointermove', 145, 504, 1); q.doigt('pointermove', 255, 416, 2);
    let a = q.monde(145, 504), b = q.monde(255, 416); m = q.C.vue().mpp; pire = 0;
    for (k = 1; k <= 40; k++) { const e = 1 + k / 25, dx = k * .8, dy = -k * 1.1, ax = 200 - 55 * e + dx, ay = 460 + 44 * e + dy, bx = 200 + 55 * e + dx, by = 460 - 44 * e + dy; q.doigt('pointermove', ax, ay, 1); q.doigt('pointermove', bx, by, 2); u = q.monde(ax, ay); w = q.monde(bx, by); pire = Math.max(pire, Math.hypot(u.x - a.x, u.z - a.z) / q.C.vue().mpp, Math.hypot(w.x - b.x, w.z - b.z) / q.C.vue().mpp); await passe(16); }
    v = q.C.vue(); verifie(pire < .02 && proche(m / v.mpp, 2.6, 1e-6), 'en pinçant, chaque doigt garde son endroit', pire.toExponential(1) + ' px, zoom × ' + (m / v.mpp).toFixed(2));
    /* un doigt se lève : l’autre continue sans saut */
    q.doigt('pointerup', 200 - 55 * 2.6 + 32, 460 + 44 * 2.6 - 44, 1); const bx = 200 + 55 * 2.6 + 32, by = 460 - 44 * 2.6 - 44; v = q.C.vue(); q.doigt('pointermove', bx, by, 2); u = q.C.vue(); w = q.monde(bx, by);
    q.doigt('pointermove', bx - 60, by + 50, 2); a = q.monde(bx - 60, by + 50); verifie(u.x === v.x && u.mpp === v.mpp && Math.hypot(a.x - w.x, a.z - w.z) < 1e-6, 'le doigt qui reste reprend la carte sans saut'); await passe(200); q.doigt('pointerup', bx - 60, by + 50, 2); await q.calme();
    verifie(!q.choix.length, 'pincer ne choisit rien');

    /* double appui, deux doigts qui tapotent, molette */
    await q.voir(lonlat(5.2, 42.1), 310); w = q.monde(100, 300); await q.tape(100, 300); await passe(90); await q.tape(102, 301); await passe(600); u = q.monde(102, 301); v = q.C.vue(); verifie(proche(v.mpp, 155, 1e-6) && Math.hypot(u.x - w.x, u.z - w.z) < 3 * 310 && !q.choix.length, 'double appui : deux fois plus près, autour du doigt, sans rien choisir', v.mpp.toFixed(1));
    w = q.monde(200, 400); q.doigt('pointerdown', 170, 400, 1); await passe(16); q.doigt('pointerdown', 230, 400, 2); await passe(60); q.doigt('pointerup', 170, 400, 1); q.doigt('pointerup', 230, 400, 2); await passe(600); u = q.monde(200, 400);
    verifie(proche(q.C.vue().mpp, 310, 1e-6) && Math.hypot(u.x - w.x, u.z - w.z) < 1 && !q.choix.length, 'deux doigts tapotent : deux fois plus loin');
    await q.tape(200, 400); await passe(80); q.doigt('pointerdown', 200, 400); for (k = 1; k <= 20; k++) { await passe(16); q.doigt('pointermove', 200, 400 + 5 * k); } q.doigt('pointerup', 200, 500); await passe(300); verifie(q.C.vue().mpp < 170 && !q.choix.length, 'double appui tenu : le doigt qui descend approche', q.C.vue().mpp.toFixed(0));
    w = q.monde(310, 200); m = q.C.vue().mpp; for (k = 0; k < 5; k++) { p = q.toile.envoie('wheel', { clientX: 310, clientY: 200, deltaY: -100, deltaMode: 0 }); await passe(400); } u = q.monde(310, 200);
    verifie(q.C.vue().mpp < m / 2 && Math.hypot(u.x - w.x, u.z - w.z) < 1e-3 && p.retenu, 'la molette approche autour du pointeur, et la page ne défile pas');

    /* les bouts du monde */
    const LIM = B.limites, dans = () => { const s = q.C.vue(); return s.x > LIM.x0 && s.x < LIM.x1 && s.z > LIM.z0 && s.z < LIM.z1; };
    for (k = 0; k < 12; k++) q.toile.envoie('wheel', { clientX: 60, clientY: 90, deltaY: 200, ctrlKey: true, deltaMode: 0 }); await q.calme(); v = q.C.vue(); const large = [q.L * v.mpp, q.H * v.mpp];
    verifie(large[0] <= 4.4e6 && large[1] <= 1e7 && dans(), 'on ne recule pas au-delà de l’Europe', Math.round(large[0] / 1000) + ' × ' + Math.round(large[1] / 1000) + ' km');
    for (k = 0; k < 9; k++) { await q.glisse(20, 800, 380, 20, 80); q.doigt('pointerup', 380, 20); await passe(400); } await q.calme(); verifie(dans(), 'ni ne la quitte en glissant');
    for (const c of [[9e9, 9e9, 1e9], [-9e9, 0, 1e-9], [0, 0, 0]]) { q.C.vue({ x: c[0], z: c[1], mpp: c[2] }); v = q.C.vue(); if (!(dans() && v.mpp >= 2 && v.mpp <= 32768)) k = -99; } verifie(k > 0, 'une vue impossible est ramenée dans le monde');

    /* gelée, le système reprend la main, deux boutons de souris */
    await q.voir(PARIS, 800); q.C.geler(true); v = q.C.vue(); await q.glisse(300, 600, 60, 300, 160); q.doigt('pointerup', 60, 300); await q.tape(195, 422); p = q.toile.envoie('wheel', { clientX: 60, clientY: 90, deltaY: 100, deltaMode: 0 }); await passe(500);
    verifie(q.C.vue().x === v.x && q.C.vue().mpp === v.mpp && !q.choix.length && !p.retenu && q.toile.style.touchAction === 'auto', 'gelée, elle laisse défiler la page et ne répond à rien'); q.C.geler(false); verifie(q.toile.style.touchAction === 'none', 'dégelée, elle retient les gestes');
    q.doigt('pointerdown', 200, 400); q.doigt('pointermove', 240, 420); q.toile.envoie('pointercancel', { pointerId: 1 }); await passe(300); v = q.C.vue(); await q.tape(195, 422); verifie(q.choix.length === 1 && q.C.vue().x === v.x, 'un geste repris par le téléphone n’empêche pas le suivant');
    q.choix.length = 0; await q.tape(195, 422, 900); await passe(400); await q.tape(195, 422, 50, { pointerType: 'mouse', button: 2 }); await passe(400); verifie(!q.choix.length, 'ni un doigt oublié ni le bouton droit ne choisissent');
    q.C.detruire();
  }

  /* ================================================================== 3. le choix au doigt */
  titre('Le choix au doigt');
  {
    const q = ouvre(390, 844); let v, a, b, k, l, n = 0, faux = [], loin = 0, fauxLoin = [];
    const touche = async (x, y) => { q.C.maj({ choisi: null }); q.choix.length = 0; await q.tape(x, y); await passe(330, null, 48); return q.choix[0] || []; };
    /* la bulle du précédent s’en va d’elle-même : on l’attend quand elle couvre l’endroit */
    const degage = async (x, y) => { const e = q.etiquettes().find(o => /autres? ici/.test(o.t)); if (e && dansBoite([e.b[0] - 40, e.b[1] - 20, e.b[2] + 20, e.b[3] + 20], x, y)) await passe(7500, null, 300); };
    for (const [p, mpp] of [[PARIS, 5000], [PARIS, 1500], [lonlat(7, 51.3), 700], [NICE, 400], [lonlat(-1, 52.5), 180], [lonlat(6.8, 46), 320]]) {
      await q.voir(p, mpp); l = q.C._aeros().filter(e => e.x > 30 && e.x < 330 && e.y > 70 && e.y < 780);
      for (k = 0; k < l.length; k += Math.ceil(l.length / 12)) {
        a = l[k]; const pres = l.filter(e => e !== a && Math.hypot(e.x - a.x, e.y - a.y) < 46); v = q.C.vue(); await degage(a.x, a.y);
        b = await touche(a.x, a.y); n++; if (b[0] !== a.a && !(pres.some(e => e.a === b[0] && e.a.genre > a.a.genre))) faux.push(a.a.id + '→' + (b[0] && b[0].id));
        if (!pres.length) { b = await touche(a.x - 12, a.y + 13); loin++; if (b[0] !== a.a) fauxLoin.push(a.a.id + '→' + (b[0] && b[0].id)); }
        if (q.C.vue().x !== v.x) faux.push('la carte a bougé');
      }
    }
    verifie(!faux.length && n > 40, 'toucher un aéroport le choisit', n + ' essayés' + (faux.length ? ', ' + faux.join(' ') : ''));
    verifie(!fauxLoin.length && loin > 15, 'de même à dix-huit pixels de lui, quand il est seul', loin + ' essayés' + (fauxLoin.length ? ', ' + fauxLoin.join(' ') : ''));
    /* un petit et un grand côte à côte : entre les deux, le grand */
    n = 0; faux = [];
    for (const [p, mpp] of [[PARIS, 330], [lonlat(-0.5, 51.6), 340], [lonlat(7, 51.3), 350], [lonlat(9.1, 45.5), 300], [lonlat(13.4, 52.5), 250], [lonlat(4.8, 52.1), 300]]) {
      await q.voir(p, mpp); l = q.C._aeros().filter(e => e.x > 30 && e.x < 320 && e.y > 80 && e.y < 770);
      for (const g of l.filter(e => e.a.genre === 2)) for (const s of l.filter(e => e.a.genre < 2 && Math.hypot(e.x - g.x, e.y - g.y) < 44)) { n++; const c = await touche((g.x + s.x) / 2, (g.y + s.y) / 2); if (!c[0] || c[0].genre < 2) faux.push(g.a.id + '/' + s.a.id + '→' + (c[0] && c[0].id)); }
    }
    verifie(n > 2 && !faux.length, 'entre un petit et un grand, le grand', n + ' essayés ' + faux.join(' '));
    /* dix aéroports sous le doigt : le grand, et une bulle qui propose d’approcher */
    await q.voir(PARIS, 2600); a = q.C._aeros().find(e => e.a.id === 'LFPG'); b = await touche(a.x, a.y); l = q.etiquettes().find(e => /autres? ici/.test(e.t)); const bulle = l && +/^\d+/.exec(l.t)[0];
    verifie(b[0] && b[0].id === 'LFPG' && b[1].autres.some(e => e.id === 'LFPO') && bulle === b[1].autres.length, 'Paris vu de loin : Charles-de-Gaulle, et la bulle annonce les autres', l && l.t);
    v = q.C.vue(); await q.tape((l.b[0] + l.b[2]) / 2, (l.b[1] + l.b[3]) / 2); await passe(1600); await q.calme(); l = q.C._aeros(); a = l.find(e => e.a.id === 'LFPG'); b = l.find(e => e.a.id === 'LFPO');
    verifie(q.C.vue().mpp <= v.mpp / 2 && a && b && Math.hypot(a.x - b.x, a.y - b.y) > 44, 'toucher la bulle approche jusqu’à les séparer', v.mpp + ' → ' + q.C.vue().mpp.toFixed(0) + ' m/px, Orly à ' + (a && b ? Math.hypot(a.x - b.x, a.y - b.y).toFixed(0) : '?') + ' px');
    /* les bouts de piste : leur numéro, leur plume d’ILS */
    await q.voir(aero('LFPG'), 9); const noms = new Set(B.pistes(aero('LFPG')).reduce((r, p) => r.concat(p.noms), [])); l = q.etiquettes().filter(e => noms.has(e.t)); faux = [];
    for (const e of l) { b = await touche((e.b[0] + e.b[2]) / 2, (e.b[1] + e.b[3]) / 2); if (!b[0] || b[0].id !== 'LFPG' || !b[1].piste || b[1].piste.split('/').pop() !== e.t) faux.push(e.t + '→' + (b[1] && b[1].piste)); }
    verifie(l.length >= 2 && !faux.length, 'toucher un numéro de piste donne ce bout de piste', l.map(e => e.t).join(' ') + ' ' + faux.join(' '));
    a = aero('LFLL'); q.C.maj({ choisi: 'LFLL' }); await q.voir(a, 90); faux = []; n = 0;
    for (const p of B.pistes(a)) for (const s of [0, 1]) { const t = s ? p.b : p.a, c = (p.cap + 180 * s) * Math.PI / 180, e = q.ecran({ x: t.x - 9000 * Math.sin(c), z: t.z + 9000 * Math.cos(c) }); q.choix.length = 0; await q.tape(e.x, e.y); await passe(330); b = q.choix[0] || []; n++; if (!b[1] || !b[1].piste || b[1].piste.split('/').pop().slice(0, 2) !== p.noms[s].slice(0, 2)) faux.push(p.noms[s] + '→' + (b[1] && b[1].piste)); }
    verifie(n > 1 && !faux.length, 'toucher une plume donne le bout où elle mène', n + ' plumes ' + faux.join(' '));
    const vertes = () => q.g.traits.filter(c => /122, 255, 190/.test(c)).length; await q.calme(); k = vertes(); await q.voir(a, 8); verifie(B.pistes(a).length === 2 && k === 2 && vertes() === 4, 'deux pistes côte à côte : de loin, une plume par sens ; de près, chacune la sienne', k + ' puis ' + vertes());
    /* les noms : une ville donne SON aéroport, même quand le rond d’une autre est tout près ; un sommet, son nom et sa place */
    n = 0; faux = [];
    for (const [p, mpp] of [[PARIS, 5000], [lonlat(8, 46.5), 4000], [lonlat(7, 51.3), 2600], [lonlat(-1, 52.5), 2600], [NICE, 2600], [PARIS, 1500], [lonlat(9.5, 45.5), 1300]]) {
      await q.voir(p, mpp); l = q.C._textes().filter(e => e.type === 2 && e.b[0] > 0 && e.b[2] < 390 && e.b[1] > 60 && e.b[3] < 800);
      for (const lu of l) {
        const e = q.C._textes().find(o => o.type === 2 && o.nom === lu.nom && Math.abs(o.b[0] - lu.b[0]) + Math.abs(o.b[1] - lu.b[1]) < 90); if (!e) continue;      // le choix précédent a pu le pousser de l’autre côté de sa ville
        const x = (e.b[0] + e.b[2]) / 2, y = (e.b[1] + e.b[3]) / 2, w = q.monde(x, y); let ville = -1, d = 1e9;
        for (k = 0; k < B.villes.n; k++) if (B.villes.nom(k) === e.nom && (v = Math.hypot(B.villes.x[k] - w.x, B.villes.z[k] - w.z)) < d) { ville = k; d = v; }
        const chez = B.pres(B.villes.x[ville], B.villes.z[ville], 50000, 60).filter(o => o.a.genre || o.a.ligne).map(o => o.a.id); if (!chez.length) continue;
        await degage(x, y); b = await touche(x, y); n++; if (!b[0] || !chez.includes(b[0].id)) faux.push(e.nom + '→' + (b[0] && b[0].id));
      }
    }
    verifie(n > 100 && !faux.length, 'toucher le nom d’une ville choisit l’aéroport de cette ville, pas celui d’à côté', n + ' villes' + (faux.length ? ', ' + faux.length + ' fausses : ' + faux.slice(0, 12).join(' ') : ''));
    await q.voir(lonlat(6.865, 45.833), 200); l = q.C._textes().find(e => /^Mont Blanc/.test(e.nom)); b = l ? await touche((l.b[0] + l.b[2]) / 2, (l.b[1] + l.b[3]) / 2) : []; a = lonlat(6.865, 45.833);
    verifie(b[0] === null && /^Mont Blanc/.test(b[1].nom) && Math.hypot(b[1].x - a.x, b[1].z - a.z) < 3000, 'toucher un sommet rend son nom et sa place, pour y passer', b[1] && b[1].nom);
    q.C.detruire();
    /* sur un téléphone lent, les ronds arrivent petit à petit : un doigt plus rapide qu’eux vise le grand aéroport qui va paraître */
    const montre = global.performance; let invisibles = 0, n1 = 0; faux = [];
    for (const [id, mpp] of [['LFPG', 3000], ['EGLL', 3000], ['LIMC', 2000], ['LFMN', 1200], ['EHAM', 3600]]) {
      const c = ouvre(390, 844), g = aero(id); global.performance = { now: () => T + (n1 += .5) }; c.C.vue({ x: g.x + 70 * mpp, z: g.z - 90 * mpp, mpp }); await passe(16);
      if (!c.C._aeros().some(e => e.a === g)) invisibles++; const s = c.ecran(g); await c.tape(s.x + 5, s.y + 6, 30); await passe(16); global.performance = montre; if ((c.choix[0] || [])[0] !== g) faux.push(id + '→' + (c.choix[0] ? c.choix[0][0] && c.choix[0][0].id : 'rien')); c.C.detruire();
    }
    verifie(invisibles > 0 && !faux.length, 'un doigt plus rapide que les ronds choisit le grand aéroport qui va paraître', invisibles + ' encore invisibles sur 5' + (faux.length ? ' ; ' + faux.join(' ') : ''));
  }

  /* ================================================================== 4. les noms */
  titre('Les noms');
  {
    const VUES = [[lonlat(9, 52.5), 8000], [PARIS, 3200], [PARIS, 1500], [PARIS, 500], [PARIS, 180], [PARIS, 60], [lonlat(-0.1, 51.5), 2400], [lonlat(7, 51.4), 1200], [lonlat(7, 51.4), 420], [NICE, 300], [lonlat(7, 45.9), 260], [lonlat(7, 45.9), 130], [lonlat(10.7, 59.9), 2000], [lonlat(23.7, 38), 1400], [aero('LFPG'), 22], [aero('LFPG'), 9], [lonlat(14.3, 40.8), 700], [lonlat(12.3, 45.4), 3300]];
    const grands = B.aeroports.slice(0, 1500), au_hasard = () => [grands[Math.floor(hasard() * grands.length)], Math.exp(Math.log(4) + hasard() * Math.log(2000))];
    let faux = [], serres = [], debordent = [], sans = 0, n = 0, vues = 0, tailles = [[320, 568, 3], [390, 844, 2], [844, 390, 2], [1280, 800, 1]], q, l;
    for (const [L, H, densite] of tailles) {
      q = ouvre(L, H, { options: { densite } }); await q.calme();
      for (const [p, mpp] of VUES.filter((v, k) => L < 800 || k % 3 === 0).concat([1, 2, 3, 4, 5, 6].map(au_hasard))) { if (!await q.voir(p, mpp)) faux.push('jamais au repos'); l = q.etiquettes(); vues++; n += l.length; if (l.length < 3) sans++; empietements(l).forEach(e => faux.push(L + ' px, ' + Math.round(mpp) + ' m/px : ' + e));
        /* chacun a son air, et tient tout entier (l’altitude aussi) dans la place qu’il s’est réservée */
        const r = q.C._textes(); for (let i = 0; i < r.length; i++) for (let j = 0, a = r[i].b; j < i; j++) { const b = r[j].b; if (Math.max(b[0] - a[2], a[0] - b[2]) < 2.9 && Math.max(b[1] - a[3], a[1] - b[3]) < .9) serres.push(r[i].nom + ' et ' + r[j].nom); }
        r.forEach(e => { const d = l.find(o => o.t.indexOf(e.nom.slice(0, 4)) === 0 && dansBoite(e.b, (o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2)); if (d && !(dansBoite(e.b, d.b[0] + 2, d.b[1] + 2) && dansBoite(e.b, d.b[2] - 2, d.b[3] - 2))) debordent.push(d.t); });
      }
      q.C.detruire();
    }
    verifie(!faux.length, 'aucun texte n’en recouvre un autre', vues + ' vues, ' + n + ' étiquettes' + (faux.length ? ' ; ' + faux.length + ' fautes : ' + faux.slice(0, 5).join(' ; ') : ''));
    verifie(!serres.length, 'ni ne la touche', serres.slice(0, 5).join(' ; ')); verifie(!debordent.length, 'chacun tient dans la place qu’il réserve', debordent.slice(0, 5).join(' ; '));
    verifie(n / vues > 14 && sans < vues * .08, 'et la carte est bien remplie', (n / vues).toFixed(0) + ' étiquettes par vue, ' + sans + ' vues presque vides');

    /* chaque mer se nomme chez elle, de loin comme de près : ouest, sud, est, nord ; et chaque pays aussi : l’aéroport le plus proche du milieu de son nom en est */
    const CHEZ = { 'Mer Méditerranée': [-5.5, 30.5, 36.5, 44.5], 'Mer Noire': [27.5, 40.8, 42, 47], 'Océan Atlantique': [-45, 20, -5, 63], 'Mer du Nord': [-4, 51, 12, 62], Manche: [-7, 48, 2, 51.5], 'Golfe de Gascogne': [-13, 43, -1, 49.5], 'Mer Adriatique': [12, 39.5, 20, 46], 'Mer Tyrrhénienne': [8, 37.5, 16.5, 44], 'Mer Baltique': [9.5, 53.5, 30, 66], 'Mer de Norvège': [-14, 60, 22, 74] }, lues = {}, codes = {}, paysLus = {}; let perdues = [], doubles = 0, egares = [];
    B.aeroports.forEach(e => { codes[e.pays] = (codes[e.pays] || 0) + 1; }); const codeDe = {}; for (let k = 0; k < B.pays.n; k++) codeDe[B.pays.nom(k)] = B.pays.code(k);
    q = ouvre(1280, 800, { options: { densite: 1 } });
    for (const mpp of [11000, 7600, 5400, 3800, 2700]) for (const p of [lonlat(6, 42), lonlat(26, 39), lonlat(4, 58)]) {
      await q.voir(p, mpp); l = q.C._textes().filter(e => e.type === 0 && codes[codeDe[e.nom]] > 9);
      l.forEach(e => { const w = q.monde((e.b[0] + e.b[2]) / 2, (e.b[1] + e.b[3]) / 2), a = B.pres(w.x, w.z, 400000, 1)[0]; paysLus[e.nom] = 1; if (!a || a.a.pays !== codeDe[e.nom]) egares.push(e.nom + ' chez ' + (a ? a.a.pays : 'personne') + ' à ' + mpp); });
      l = q.C._textes().filter(e => CHEZ[e.nom]);
      l.forEach((e, k) => { const w = q.monde((e.b[0] + e.b[2]) / 2, (e.b[1] + e.b[3]) / 2), o = E.versGeo(w.x, w.z), c = CHEZ[e.nom]; lues[e.nom] = 1; if (o.lon < c[0] || o.lon > c[2] || o.lat < c[1] || o.lat > c[3]) perdues.push(e.nom + ' à ' + o.lon.toFixed(1) + ' ' + o.lat.toFixed(1)); l.slice(0, k).forEach(d => { if (d.nom === e.nom && Math.hypot(d.b[0] - e.b[0], d.b[1] - e.b[1]) < 400) doubles++; }); });
    }
    verifie(!perdues.length && !doubles && Object.keys(lues).length > 6, 'chaque mer se nomme chez elle, à tous les zooms', Object.keys(lues).length + ' mers lues' + (perdues.length ? ' ; ' + perdues.slice(0, 4).join(' ; ') : '') + (doubles ? ' ; ' + doubles + ' en double' : ''));
    verifie(!egares.length && Object.keys(paysLus).length > 24, 'et chaque pays aussi', Object.keys(paysLus).length + ' pays lus' + (egares.length ? ' ; ' + egares.slice(0, 5).join(', ') : '')); q.C.detruire();
    /* d’un coup d’œil, les villes où l’on va : un nom posé tout contre son aéroport ne se gêne pas lui-même, et un pays ne cache pas les capitales d’à côté */
    q = ouvre(390, 844); const absentes = [];
    for (const [p, mpp, noms] of [[lonlat(3, 46), 3700, 'Paris Lyon Marseille Toulouse Nice Bordeaux Nantes Zurich Milan Barcelone'], [lonlat(11.5, 50), 3700, 'Berlin Prague Vienne Munich Amsterdam Hambourg'], [lonlat(12, 47), 9500, 'Paris Londres Madrid Rome Berlin Athènes Vienne Varsovie Alger Stockholm']]) { await q.voir(p, mpp); l = q.etiquettes().map(e => e.t); noms.split(' ').forEach(m => { if (!l.some(e => e.indexOf(m) === 0)) absentes.push(m); }); }
    verifie(!absentes.length, 'd’un coup d’œil, les grandes villes et les capitales', absentes.join(', '));
    const mers = []; for (const [p, mpp] of [[lonlat(9, 52.5), 7800], [lonlat(3, 46), 3700], [lonlat(20, 38), 5000]]) { await q.voir(p, mpp); mers.push(q.etiquettes().some(e => /^Mer.*Méditerranée$/.test(e.t))); }
    verifie(mers.every(e => e), 'la Méditerranée se lit sur un téléphone, de l’Europe entière à la France', mers.join(' '));
    /* une partie de l’Europe sur le téléphone : ses capitales se lisent, et ses grands pays */
    const lus = { ville: new Set(), pays: new Set() };
    for (const [p, mpp] of [[lonlat(2, 47), 5000], [lonlat(15, 48), 5000], [lonlat(12, 60), 5400], [lonlat(24, 40), 5000], [lonlat(-4, 41), 4800]]) { await q.voir(p, mpp); q.C._textes().filter(e => e.alpha > .9).forEach(e => { if (e.type === 2) lus.ville.add(e.nom); if (e.type === 0) lus.pays.add(e.nom); }); }
    const capitales = 'Paris Londres Madrid Rome Berlin Vienne Budapest Belgrade Athènes Sofia Bucarest Varsovie Copenhague Oslo Stockholm Helsinki Riga Vilnius Dublin Lisbonne Amsterdam Zagreb Tirana Skopje'.split(' '), pays = 'France Espagne Italie Allemagne Royaume-Uni Pologne Roumanie Grèce Suède Norvège Finlande Turquie'.split(' '), nonLus = capitales.filter(e => !lus.ville.has(e)).concat(pays.filter(e => !lus.pays.has(e)));
    verifie(nonLus.length < 2, 'd’un bout à l’autre de l’Europe, les capitales et les grands pays', nonLus.length ? 'il manque ' + nonLus.join(', ') : capitales.length + ' capitales, ' + pays.length + ' pays');
    /* le nom d’une ville posé contre l’aéroport d’une autre se lirait comme le sien */
    const pres = []; let nommees = 0, vols = 0;
    for (const [p, mpp] of [[lonlat(7, 51), 3600], [lonlat(7, 51), 2400], [lonlat(7, 51), 1300], [lonlat(3, 44), 3600], [lonlat(3, 44), 2400], [lonlat(11, 45), 2000], [lonlat(-1.5, 52.5), 2000]]) {
      await q.voir(p, mpp); const f = q.C._aeros().filter(e => e.a.ligne && e.a.genre); vols += f.length;
      q.C._textes().filter(e => e.type === 2 && e.alpha > .9).forEach(e => { nommees++; f.forEach(o => { const u = B.lieu(o.a); if (e.nom.indexOf(u) < 0 && u.indexOf(e.nom) < 0 && Math.hypot(Math.max(e.b[0] - o.x, 0, o.x - e.b[2]), Math.max(e.b[1] - o.y, 0, o.y - e.b[3])) < 14) pres.push(e.nom + ' / ' + u + ' à ' + mpp); }); });
    }
    verifie(pres.length < nommees * .026 && vols > 150, 'un nom de ville ne se pose pas contre l’aéroport d’une autre', pres.length + ' sur ' + nommees + ' villes et ' + vols + ' aéroports' + (pres.length ? ' : ' + pres.slice(0, 9).join(', ') : '')); q.C.detruire();
    /* un rond n’est ni sous un nom ni sur le point d’une ville, et un grand aéroport ne s’efface pas quand un plus petit se montre à côté (Orly derrière le nom de Paris) */
    const couverts = [], perdus = [], effaces = [], sousUnNom = new Set(), orly = []; let nRonds = 0, nPoints = 0;
    for (const [L, H] of [[390, 844], [1280, 800]]) {
      q = ouvre(L, H);
      for (const p of [PARIS, lonlat(12.5, 41.9), lonlat(9.2, 45.5), lonlat(-0.1, 51.5), lonlat(7, 51.4), lonlat(28.9, 41.1), lonlat(4.4, 51.2)]) for (const mpp of [5200, 1000, 700, 400]) {
        await q.voir(p, mpp); const d = q.disques(), t = q.etiquettes().filter(e => e.alpha > .3), o = (L === 390 ? '' : L + ' px, ') + Math.round(mpp) + ' m/px'; nRonds += d.ronds.length; nPoints += d.points.length;
        t.forEach(e => d.ronds.forEach(r => { if (Math.hypot(Math.max(e.b[0] - r.x, 0, r.x - e.b[2]), Math.max(e.b[1] - r.y, 0, r.y - e.b[3])) < r.r) couverts.push(e.t + ' à ' + o); }));
        d.points.forEach(e => d.ronds.forEach(r => { if (Math.hypot(e.x - r.x, e.y - r.y) < r.r + 1) perdus.push(o); }));
        if (mpp > 1000) continue;
        const vus = q.C._aeros(), ici = a => { const e = q.ecran(a); return e.x > 24 && e.y > 24 && e.x < L - 24 && e.y < H - 24 && !(e.x > L - 110 && e.y < 110) && e; };
        if (p === PARIS && !vus.some(e => e.a.id === 'LFPO')) orly.push(o);
        B.aeroports.forEach(a => {
          const e = a.genre === 2 && a.ligne && ici(a); if (!e || vus.some(u => u.a === a)) return;
          const v = vus.find(u => u.a.genre < 2 && Math.hypot(u.x - e.x, u.y - e.y) < 40); if (v) effaces.push(a.id + ' pour ' + v.a.id + ' à ' + o);
          if (!vus.some(u => Math.hypot(u.x - e.x, u.y - e.y) < 40) && !d.points.some(u => Math.hypot(u.x - e.x, u.y - e.y) < 16)) sousUnNom.add(a.id);
        });
      }
      q.C.detruire();
    }
    verifie(!couverts.length && nRonds > 1500, 'aucun nom ne couvre un aéroport', nRonds + ' ronds' + (couverts.length ? ' ; ' + couverts.length + ' couverts : ' + couverts.slice(0, 5).join(' ; ') : ''));
    verifie(!perdus.length && nPoints > 400, 'ni un aéroport le point d’une ville', nPoints + ' points' + (perdus.length ? ' ; ' + perdus.length + ' perdus : ' + perdus.slice(0, 5).join(' ; ') : ''));
    verifie(!orly.length && effaces.length < 2, 'de près, un grand aéroport ne s’efface pas pour un plus petit', (orly.length ? 'Orly absent : ' + orly.join(' ; ') + ' ; ' : '') + (effaces.join(' ; ') || 'Orly près de Paris dès 1 000 m/px')); verifie(sousUnNom.size < 2, 'ni ne se cache sous un nom', [...sousUnNom].join(' ; '));

    /* l’aéroport d’Istanbul est à 35 km d’Istanbul : loin de la ville dont il porte le nom, il le dit aussi */
    const muets = []; q = ouvre(390, 844);
    for (const [id, mpp] of [['LTFM', 420], ['ENGM', 420], ['EDDM', 300], ['LOWW', 230]]) { const e = aero(id); await q.voir(e, mpp); if (!q.C._textes().some(o => o.type === 4 && o.nom === B.titre(e) && o.alpha > .9)) muets.push(id); }
    verifie(!muets.length, 'un aéroport loin de la ville dont il porte le nom le dit aussi', muets.join(' ')); q.C.detruire();

    /* le temps donné au placement suit l’allure du téléphone : à 30 images par seconde (mode économie d’énergie), la carte se remplit presque aussi vite qu’à 60 */
    const montre = global.performance, remplit = async pas => {
      let n = 0, k = 0; const c = ouvre(390, 844), t0 = T; global.performance = { now: () => T + (n += .1) }; c.C.vue({ x: PARIS.x, z: PARIS.z, mpp: 2600 });
      for (await passe(pas, null, pas); k < 600 && !c.C._etat().repos; k++) await passe(pas, null, pas); global.performance = montre; c.C.detruire(); return T - t0;
    }, a60 = await remplit(16), a30 = await remplit(33);
    verifie(a60 > 300 && a30 < a60 * 1.5, 'à 30 images par seconde, la carte se remplit presque aussi vite qu’à 60', a30 + ' ms contre ' + a60);
    /* en glissant, un nom que l’on voit reste, au même endroit du monde, et ne pâlit jamais */
    q = ouvre(390, 844); let palis = [], bouges = [], suivis = 0;
    for (const [p, mpp] of [[PARIS, 3000], [lonlat(7, 51.4), 900], [NICE, 260], [lonlat(12.3, 45.4), 150]]) {
      await q.voir(p, mpp); let avant = null;
      const note = () => {
        const r = {}; q.C._textes().forEach(e => { const v = q.C.vue(), w = q.monde((e.b[0] + e.b[2]) / 2, (e.b[1] + e.b[3]) / 2); r[e.type + e.nom + Math.round(w.x / v.mpp / 200)] = { x: w.x, z: w.z, alpha: e.alpha, l: e.b[2] - e.b[0], h: e.b[3] - e.b[1], nom: e.nom }; });
        for (const c in avant || {}) {
          const e = avant[c], s = q.ecran(e), b = [s.x - e.l / 2 - 3, s.y - e.h / 2 - 3, s.x + e.l / 2 + 3, s.y + e.h / 2 + 3]; if (e.alpha < .99 || b[0] < 0 || b[1] < 0 || b[2] > 390 || b[3] > 844 || recouvre(b, [290, 0, 390, 96]) || recouvre(b, [0, 770, 190, 844])) continue;
          suivis++; const k = Object.keys(r).find(d => r[d].nom === e.nom && Math.hypot(r[d].x - e.x, r[d].z - e.z) < mpp / 2); if (!k) bouges.push(e.nom); else if (r[k].alpha < .99) palis.push(e.nom);
        }
        avant = r;
      };
      for (const [x0, y0, x1, y1] of [[330, 600, 60, 300], [60, 300, 330, 650], [195, 700, 195, 150]]) { q.doigt('pointerdown', x0, y0); for (let k = 1; k <= 25; k++) { q.doigt('pointermove', x0 + (x1 - x0) * k / 25, y0 + (y1 - y0) * k / 25); await passe(16, note); } q.doigt('pointerup', x1, y1); await passe(1500, note, 32); }
    }
    verifie(!palis.length && !bouges.length && suivis > 5000, 'en glissant, aucun nom ne clignote ni ne saute', suivis + ' suivis d’image en image' + (palis.length + bouges.length ? ' ; pâlis : ' + palis.slice(0, 4) + ' ; perdus : ' + bouges.slice(0, 6) : ''));
    /* en approchant, un nom gagné n’est pas reperdu aussitôt */
    await q.voir(PARIS, 3000); const vie = {}; let reprises = [], total = 0;
    for (let k = 0; k < 160; k++) { const v = q.C.vue(); q.C.vue({ x: v.x, z: v.z, mpp: v.mpp * .978 }); await passe(16); q.C._textes().forEach(e => { const m = vie[e.type + e.nom] = vie[e.type + e.nom] || { de: k, a: k, trous: 0 }; if (k - m.a > 1) m.trous++; m.a = k; }); }
    for (const c in vie) { total++; if (vie[c].trous) reprises.push(c.slice(1)); }
    verifie(reprises.length <= total * .14, 'en approchant, un nom sur sept au plus s’efface un moment', reprises.length + ' sur ' + total + (reprises.length ? ' : ' + reprises.slice(0, 5) : ''));
    verifie(M._coupe('Saint-Jacques-de-Compostelle', 17).join('|') === 'Saint-Jacques-|de-Compostelle' && M._coupe('Rome', 17).join('|') === 'Rome' && M._coupe('Charles de Gaulle', 10).join('|') === 'Charles|de Gaulle', 'un nom trop long se coupe au milieu, à l’espace ou au trait d’union', M._coupe('Charles de Gaulle', 10).join('|'));
    q.C.detruire();
  }

  /* ================================================================== 5. les photos */
  titre('Les photos');
  {
    let q = ouvre(390, 844), pire = 0, fuites = 0, trous = 0, images = 0, k, l, v, a; const D = 2;
    /* un long voyage : glisser, pincer, sauter ; le chargeur répond en 30 ms */
    const suivi = () => { const s = q.C._etat(); images++; pire = Math.max(pire, s.octets + s.octetsTimbres); if (s.tuiles !== q.charge.ouvertes) fuites++; };
    /* partout où une photo existe : elle, la mer, ou la mappemonde en attendant */
    const couverte = () => { const f = q.g.poses.filter(d => d.mer || d.im.n !== undefined || d.im.width === 512 && d.im.g.poses.length); for (let y = 10; y < 844; y += 59) for (let x = 10; x < 390; x += 53) { const w = q.monde(x, y); let e = 0; for (let m = 0; m < 10 && !e; m++) e = B.tuile(m, Math.floor(w.x / COTE(m)), Math.floor(w.z / COTE(m))); if (e === 2 && !f.some(d => x * D >= d.x && x * D < d.x + d.l && y * D >= d.y && y * D < d.y + d.h)) trous++; } };
    await q.calme(); q.charge.demandes.length = 0;
    for (const [lon, lat, mpp] of [[2.3, 48.9, 2500], [2.3, 48.9, 300], [2.5, 49, 20], [9, 48, 1500], [12.5, 41.9, 200], [25, 60, 4000], [14, 50, 60]]) {
      const p = lonlat(lon, lat); q.C.cadrer([{ x: p.x - 195 * mpp, z: p.z }, { x: p.x + 195 * mpp, z: p.z }], 0); await passe(1500, () => { suivi(); if (images % 4 === 0) couverte(); });
      for (const [dx, dy] of [[-250, 100], [200, -300]]) { await q.glisse(195 - dx / 2, 422 - dy / 2, 195 + dx / 2, 422 + dy / 2, 160); q.doigt('pointerup', 195 + dx / 2, 422 + dy / 2); await passe(700, () => { suivi(); if (images % 4 === 0) couverte(); }); }
    }
    await q.calme(); suivi(); l = q.charge.demandes;
    verifie(!l.some(d => d.jumelle) && q.charge.maxi <= 6, 'jamais deux demandes à la fois pour la même famille, jamais plus de six en tout', l.length + ' demandes, ' + q.charge.maxi + ' au plus à la fois');
    { const s = q.C._etat(); verifie(pire <= 40 * 1048576 && s.octets <= 32 * 1048576 && s.octetsTimbres <= 8 * 1048576, 'les photos tiennent en 32 Mo, les textes en 8', (pire / 1048576).toFixed(1) + ' Mo au pire ; à la fin ' + (s.octets / 1048576).toFixed(1) + ' et ' + (s.octetsTimbres / 1048576).toFixed(1)); }
    { const fin = ouvre(390, 844, { options: { densite: 3 } }); let gros = 0; const note = () => { const s = fin.C._etat(); gros = Math.max(gros, s.octets + s.octetsTimbres); }; for (const [p, mpp] of [[PARIS, 2600], [NICE, 1200], [lonlat(7, 51.4), 700], [lonlat(12.5, 41.9), 3000]]) { fin.C.cadrer([{ x: p.x - 195 * mpp, z: p.z }, { x: p.x + 195 * mpp, z: p.z }], 0); await passe(1600, note); } await fin.calme(); const s = fin.C._etat(); verifie(gros <= 40 * 1048576, 'à la densité 3, les textes en trop se prennent sur les photos', (gros / 1048576).toFixed(1) + ' Mo au pire en route, ' + ((s.octets + s.octetsTimbres) / 1048576).toFixed(1) + ' Mo au repos'); fin.C.detruire(); }
    verifie(!fuites, 'chaque photo qui n’est plus tenue est fermée', images + ' images dessinées');
    verifie(!trous, 'en route, l’étage du dessus tient lieu de photo : jamais un trou');
    /* une photo qui arrive se fond dans celle du dessus */
    await q.voir(lonlat(2.3, 48.9), 2500); q.charge.auto = 0; q.C.vue({ x: lonlat(20, 47).x, z: lonlat(20, 47).z, mpp: 1100 }); await passe(100); v = q.charge.enCours(); q.charge.sert(v[0]); const vus = []; await passe(400, () => { const d = q.g.poses.find(e => e.im && e.im.n === v[0].n - 1 && e.im.i >> 1 === v[0].i && e.im.j >> 1 === v[0].j); if (d) vus.push(d.alpha); });
    verifie(vus.length > 8 && vus[0] < .3 && vus[vus.length - 1] === 1 && vus.every((a, i) => !i || a >= vus[i - 1]), 'une photo qui arrive se fond en douceur', vus.length + ' images');

    /* rien ne répond : on s’en va, les demandes d’avant sont abandonnées */
    q.charge.sourd = true; const touche = d => { const c = COTE(d.n), w = q.C.vue(); return d.i * c < w.x + 195 * w.mpp && (d.i + 1) * c > w.x - 195 * w.mpp && d.j * c < w.z + 422 * w.mpp && (d.j + 1) * c > w.z - 422 * w.mpp; };
    let perdues = [], oubliees = 0, dehors = 0; l = [];
    for (const [lon, lat, mpp] of [[-4, 40, 250], [11, 48, 130], [5, 52, 300], [15, 41, 60], [24, 38, 200]]) {
      const p = lonlat(lon, lat); q.C.vue({ x: p.x, z: p.z, mpp }); await passe(60); oubliees += l.filter(d => !d.annule && !touche(d)).length; perdues = perdues.concat(l.filter(d => d.annule));
      l = q.charge.enCours().filter(d => !d.annule); dehors += l.filter(d => !touche(d)).length;
    }
    verifie(perdues.length > 6 && !oubliees && !dehors, 'ce qui sort de l’écran est abandonné, on ne demande que ce qui s’y voit', perdues.length + ' abandonnées');
    /* une réponse qui arrive après l’abandon ne reste pas en mémoire */
    k = q.charge.ouvertes; perdues.forEach(q.charge.sert); a = q.charge.ouvertes; await passe(48); verifie(a > k && q.charge.ouvertes === k && k === q.C._etat().tuiles, 'une photo qui arrive trop tard est refermée', k + ' → ' + a + ' → ' + q.charge.ouvertes);
    q.C.detruire();

    /* un grand écran, un réseau lent */
    q = ouvre(1280, 800, { charge: chargeur(0) }); q.C.vue({ x: PARIS.x, z: PARIS.z, mpp: 400 }); await passe(200); verifie(q.charge.maxi > 3 && q.charge.maxi <= 6, 'sur un grand écran, six demandes à la fois au plus', q.charge.maxi);
    k = q.C._etat().niveau; l = q.charge.enCours().filter(d => d.n === k + 1).sort((x, y) => x.priorite - y.priorite)[0]; verifie(l && l.i === Math.floor(PARIS.x / COTE(k + 1)) && l.j === Math.floor(PARIS.z / COTE(k + 1)), 'le milieu de l’écran passe d’abord'); q.C.detruire();

    /* les refus : absente, on n’en parle plus ; sans réseau, on redemande, de plus en plus rarement */
    q = ouvre(390, 844); await q.calme(); const ici = lonlat(2.35, 48.85); q.charge.demandes.length = 0; await q.voir(ici, 700); const toutes = [...new Set(q.charge.demandes.map(d => d.cle))].filter(c => +c.split('/')[0] < 8); q.C.detruire();
    q = ouvre(390, 844); q.charge.refus = {}; toutes.forEach((c, i) => { q.charge.refus[c] = i % 2 ? 'absent' : 'reseau'; }); await q.voir(ici, 700); const t0 = T; await passe(60000, null, 48);
    const fois = c => q.charge.demandes.filter(d => d.cle === c), abs = toutes.filter((c, i) => i % 2), res = toutes.filter((c, i) => !(i % 2) && fois(c).length); let ecarts = res.map(c => { const f = fois(c); return f.slice(1).map((d, i) => Math.round((d.t - f[i].t) / 1000)); });
    verifie(abs.length && abs.every(c => fois(c).length <= 1), 'une famille absente ne se redemande jamais', abs.length + ' absentes');
    verifie(res.length && ecarts.every(e => e.length >= 3 && e.length <= 7 && e.every((s, i) => !i || s >= e[i - 1] - 1) && e[0] >= 3), 'sans réseau, on redemande après 3, 6, 12 puis 24 secondes', ecarts[0] && ecarts[0].join(' ') + ' s');
    verifie(q.g.poses.some(d => d.im && d.im.n > 6) && q.C._etat().repos, 'en attendant, on voit la photo du dessus, et la carte se repose');
    q.charge.refus = {}; await passe(30000, null, 48); verifie(q.g.poses.some(d => d.im && d.im.n < 7 && d.alpha === 1), 'le réseau revenu, les photos fines arrivent', ((T - t0) / 1000).toFixed(0) + ' s');
    q.C.detruire();
    /* un téléphone qui ne lit pas l’AVIF des cinq premiers étages (avant iOS 16) : partout, la plus fine de celles qu’il lit */
    l = [];
    for (const mpp of [60, 30, 6]) {
      q = ouvre(390, 844); q.charge.refus = new Proxy({}, { get: (o, c) => +String(c).split('/')[0] < 6 ? 'absent' : undefined }); await q.voir(ici, mpp);
      l.push(Math.min(...q.g.poses.filter(d => d.im && d.im.n !== undefined && d.x <= 390 && d.x + d.l >= 390 && d.y <= 844 && d.y + d.h >= 844).map(d => d.im.n)));
      k = q.charge.demandes.length; q.C.vue({ x: ici.x, z: ici.z, mpp: mpp * 1.01 }); await q.calme(); if (q.charge.demandes.length > k || !q.C._etat().repos) l.push('redemande'); q.C.detruire();
    }
    verifie(l.every(n => n === 5), 'sans l’AVIF, la plus fine des photos qu’il sait lire, à tous les zooms, demandée une seule fois', 'étages ' + l.join(' '));
  }

  /* ================================================================== 6. la route */
  titre('La route et le vol');
  {
    const q = ouvre(390, 844), dit = m => q.etiquettes().some(e => typeof m === 'string' ? e.t.indexOf(m) >= 0 : m.test(e.t)), tous = () => q.etiquettes().map(e => e.t);
    const V = N.preparer({ plan: { de: 'LFPO', vers: 'LIRF', par: [{ aero: 'LFLL' }], debut: 'piste' }, avion: 'comete', vent: { de: 270, force: 5 }, base: B, realiste: true }).vol, iL = V.points.findIndex(p => p.genre === 'etape'), Lyon = V.points[iL];
    const cadre = [V.depart].concat(V.points); let k, l, v, a, b;
    q.C.maj({ marges: { h: 60, d: 20, b: 200, g: 10 } }); q.C.cadrer([aero('ENGM'), aero('LIRF')], 40); await q.calme(); l = [aero('ENGM'), aero('LIRF')].map(q.ecran); verifie(proche(l[0].y, 100, 1) && proche(l[1].y, 604, 1), 'cadrer Oslo et Rome : tout en haut et tout en bas de ce que les panneaux laissent voir', l.map(e => e.y.toFixed(0)).join(' et '));
    q.C.maj({ plan: V, depart: 'LFPO', arrivee: 'LIRF', sens: V.approche, avion: 'comete' }); q.C.cadrer(cadre, 40); await passe(3000, null, 48); await q.calme();
    l = cadre.map(q.ecran); verifie(l.every(e => e.x > 49 && e.x < 331 && e.y > 99 && e.y < 605), 'cadrer montre tout le vol, entre les panneaux', Math.min(...l.map(e => e.x)).toFixed(0) + '…' + Math.max(...l.map(e => e.x)).toFixed(0) + ' × ' + Math.min(...l.map(e => e.y)).toFixed(0) + '…' + Math.max(...l.map(e => e.y)).toFixed(0));
    const e1 = M._km(Lyon.dist) + ' · ' + M._duree(Lyon.temps), e2 = M._km(V.longueur - Lyon.dist) + ' · ' + M._duree(V.duree - Lyon.temps);
    const nomme = i => dit(B.titre(aero(i))) || dit(B.lieu(aero(i))); verifie(nomme('LFPO') && nomme('LIRF') && dit(Lyon.nom), 'le départ, l’étape et l’arrivée sont nommés', Lyon.nom);
    verifie(dit(e1) && dit(e2), 'chaque étape dit sa distance et son temps', e1 + ', puis ' + e2);
    verifie(dit('Descente') && dit('ILS ' + V.approche.split('/').pop()), 'le début de la descente et l’ILS de l’arrivée sont marqués', V.approche);
    k = B.pistes(aero('LFLJ'))[0]; v = k.pentes[0] ? 1 : 0; q.C.maj({ plan: null, depart: null, arrivee: 'LFLJ', sens: k.id + '/' + k.noms[v] }); await q.voir(aero('LFLJ'), 300); a = dit('Piste ' + k.noms[v]) && !dit('ILS ' + k.noms[v]);
    q.C.maj({ sens: k.id + '/' + k.noms[1 - v] }); await q.voir(aero('LFLJ'), 301); verifie(k.pentes.filter(p => !p).length === 1 && a && dit('ILS ' + k.noms[1 - v]), 'Courchevel : l’ILS du bon côté ; de l’autre, où le relief barre l’axe, une piste sans ILS', k.noms[v] + ' barrée');
    q.C.maj({ plan: V, depart: 'LFPO', arrivee: 'LIRF', sens: V.approche, avion: 'comete' }); q.C.cadrer(cadre, 40); await passe(3000, null, 48); await q.calme();
    verifie(!empietements(q.etiquettes()).length, 'et rien ne se recouvre', q.etiquettes().length + ' étiquettes ' + empietements(q.etiquettes()).slice(0, 3).join(' ; '));
    /* les petits noms laissent passer la route : du coin, ils peuvent la toucher, jamais s’y coucher ; les grands s’en écartent quand ils ont le choix */
    {
      const grandes = new Set(), couches = [], long = (b, p, r) => { let u = 0, w = 1; for (const [d, n0, n1] of [[r.x - p.x, b[0] - p.x, b[2] - p.x], [r.y - p.y, b[1] - p.y, b[3] - p.y]]) { if (!d) { if (n0 > 0 || n1 < 0) return 0; continue; } u = Math.max(u, Math.min(n0 / d, n1 / d)); w = Math.min(w, Math.max(n0 / d, n1 / d)); } return u < w ? (w - u) * Math.hypot(r.x - p.x, r.y - p.y) : 0; };
      const dessus = new Set(); let petits = 0; for (k = 0; k < B.villes.n; k++) if (B.villes.rang[k] < 3 || B.villes.capitale[k]) grandes.add(B.villes.nom(k));
      for (const mpp of [2600, 1500, 1100, 800, 560, 400, 200]) for (const u of [.15, .4, .6, .85]) {
        k = cadre.findIndex(p => (p.dist || 0) >= u * V.longueur); await q.voir(cadre[k], mpp); l = cadre.map(q.ecran);
        q.C._textes().forEach(e => { v = l.reduce((s, p, i) => s + (i ? long(e.b, l[i - 1], p) : 0), 0); if (v > 3) dessus.add(e.nom + ' à ' + mpp); if (e.type === 2 && !grandes.has(e.nom)) { petits++; if (v > 16) couches.push(e.nom + ' ' + v.toFixed(0) + ' px à ' + mpp); } });
      }
      verifie(petits > 150 && !couches.length, 'les petits noms laissent passer la route', petits + ' autour d’elle' + (couches.length ? ' ; dessous : ' + couches.slice(0, 5).join(', ') : '')); verifie(dessus.size < 13, 'les autres aussi, quand ils ont le choix', dessus.size + ' : ' + [...dessus].slice(0, 6).join(', '));
      q.C.cadrer(cadre, 40); await passe(3000, null, 48); await q.calme();
    }
    /* le début de la descente : un point de 16 pixels, jamais à moitié sous une étiquette ; une fois passé, il s’en va */
    {
      const point = () => q.g.poses.filter(p => p.im && p.im.width === 32 && p.im.height === 32).map(p => ({ x: (p.x + 16) / 2, y: (p.y + 16) / 2 })), des = V.points.find(p => p.genre === 'descente'), sous = []; let vus = 0;
      for (const mpp of [5500, 4200, 3300, 2600, 2000, 1500, 1000, 600]) for (const u of [0, .3, .7, 1]) {
        await q.voir({ x: des.x + (aero('LIRF').x - des.x) * u, z: des.z + (aero('LIRF').z - des.z) * u }, mpp);
        point().forEach(p => { vus++; v = q.ecran(des); if (Math.hypot(v.x - p.x, v.y - p.y) > 1) sous.push('mal placé à ' + mpp); q.etiquettes().forEach(e => { if (e.alpha > .5 && recouvre([e.b[0] - 3, e.b[1] - 3, e.b[2] + 3, e.b[3] + 3], [p.x - 5, p.y - 5, p.x + 5, p.y + 5])) sous.push(e.t + ' à ' + mpp); }); });
      }
      verifie(des && vus > 30 && !sous.length, 'le point où commence la descente reste dégagé', vus + ' vues' + (sous.length ? ', dessous : ' + sous.slice(0, 4).join(' ; ') : ''));
      await q.voir(des, 1500); k = point().length; const i = V.points.indexOf(des), apres = V.points[i + 1]; q.C.maj({ position: { x: (des.x + apres.x) / 2, z: (des.z + apres.z) / 2, cap: 140, vsol: 200 }, suivant: i + 1 }); await q.calme();
      verifie(k === 1 && !point().length && !dit('Descente'), 'et s’en va quand l’avion l’a passé'); q.C.maj({ position: null, suivant: null }); q.C.cadrer(cadre, 40); await passe(3000, null, 48); await q.calme();
    }
    a = q.ecran(Lyon); q.choix.length = 0; await q.tape(a.x, a.y); await passe(400); verifie(q.choix.length === 1 && q.choix[0][1].etape === 0, 'toucher une étape rend son rang dans le plan', JSON.stringify(q.choix[0] && [q.choix[0][1].etape, q.choix[0][1].nom]));

    /* en vol : le prochain point, ce qui reste, la carte qui suit l’avion */
    const P = i => { const p = V.points[i - 1], n = V.points[i]; return { x: (p.x + n.x) / 2, z: (p.z + n.z) / 2, d: (p.dist + n.dist) / 2, n }; }, m = P(iL + 1);
    q.C.maj({ position: { x: m.x, z: m.z, cap: 140, vsol: 220 }, suivant: iL + 1, trace: [V.depart.x, V.depart.z, Lyon.x, Lyon.z, m.x, m.z] }); q.C.suivre(true); await passe(1600); await q.calme(); q.C.zoom(3); await passe(600); await q.calme();
    a = q.ecran(m); verifie(q.C.suit() && proche(a.x, (390 + 10 - 20) / 2, .5) && proche(a.y, (844 + 60 - 200) / 2, .5), 'la carte garde l’avion au milieu de ce que les panneaux laissent voir', a.x.toFixed(1) + ' ' + a.y.toFixed(1));
    if (etapeSeule(V, iL + 1)) verifie(dit(M._km(m.n.dist - m.d)), 'le prochain point dit la distance qui reste', M._km(m.n.dist - m.d));
    function etapeSeule(v, i) { return v.points[i].genre !== 'etape' && !!v.points[i].nom && Math.hypot(q.ecran(v.points[i]).x - 195, q.ecran(v.points[i]).y - 350) < 200; }
    k = q.C._etat().image; const trace = [V.depart.x, V.depart.z, Lyon.x, Lyon.z, m.x, m.z]; q.C.maj({ trace }); await q.calme(); k = q.C._etat().image; for (let s = 0; s < 60; s++) { q.C.maj({ plan: V, suivant: iL + 1, trace, sens: V.approche, nuit: false, position: { x: m.x + s * .05 * q.C.vue().mpp / 60, z: m.z, cap: 140, vsol: 220 } }); await passe(16); } verifie(q.C._etat().image === k, 'un déplacement qui ne se voit pas ne redessine rien');
    for (let s = 1; s <= 20; s++) { q.C.maj({ position: { x: m.x + s * q.C.vue().mpp * 2, z: m.z, cap: 140, vsol: 220 } }); await passe(16); } a = q.ecran({ x: m.x + 40 * q.C.vue().mpp, z: m.z }); verifie(q.C._etat().image > k + 15 && proche(a.x, 190, 1), 'un déplacement qui se voit, si');
    v = q.C.vue().mpp; q.doigt('pointerdown', 150, 300, 1); q.doigt('pointerdown', 250, 400, 2); for (let s = 1; s <= 20; s++) { q.doigt('pointermove', 150 - 4 * s, 300 - 4 * s, 1); q.doigt('pointermove', 250 + 4 * s, 400 + 4 * s, 2); await passe(16); } q.doigt('pointerup', 70, 220, 1); q.doigt('pointerup', 330, 480, 2); await passe(600);
    a = q.ecran({ x: m.x + 40 * v, z: m.z }); verifie(q.C.suit() && q.C.vue().mpp < v / 2 && proche(a.x, 190, 1.5), 'pincer en suivant l’avion le garde au milieu');
    await q.glisse(200, 400, 120, 300, 200); q.doigt('pointerup', 120, 300); await passe(900); verifie(!q.C.suit(), 'glisser rend la main au joueur');

    /* le dernier point passé, il reste la piste ; au seuil, plus rien */
    const bas = V.points[V.points.length - 1], piste = B.piste(V.approche.slice(0, V.approche.lastIndexOf('/'))), seuil = piste.noms[1] === V.approche.split('/').pop() ? piste.b : piste.a, reste = () => q.etiquettes().filter(e => /km · .*min$/.test(e.t)).map(e => e.t);
    q.C.maj({ position: { x: bas.x, z: bas.z, cap: 160, vsol: 70 }, suivant: V.points.length }); await q.voir(bas, 60); a = reste(); q.C.maj({ position: { x: seuil.x, z: seuil.z, cap: 160, vsol: 70 } }); await q.voir(seuil, 60); b = reste();
    verifie(a.length === 1 && a[0].indexOf(M._km(V.longueur - bas.dist)) === 0 && !b.length, 'le dernier point passé, il reste la piste ; au seuil, plus rien', a.join(' ; ') + ' puis ' + (b.join(' ; ') || 'rien'));

    const court = { depart: V.depart, points: V.points.slice(0, 3), approche: null, longueur: V.points[2].dist, duree: V.points[2].temps }; q.C.maj({ plan: court, suivant: 3, position: { x: V.depart.x, z: V.depart.z, cap: 90, vsol: 200 }, sens: null }); await q.voir(V.points[1], 90); verifie(!reste().length, 'de même pour un vol sans piste au bout, tous ses points passés', reste().join(' ; '));

    /* un plan enregistré, sans vol calculé : mêmes étapes, distances à vol d’oiseau */
    q.C.maj({ plan: { de: 'LFPG', vers: 'LIRF', par: [{ aero: 'LFLL', nom: 'Lyon' }, { x: -20000, z: 60000, nom: 'Le large' }] }, position: null, trace: null, suivant: null, sens: null, depart: 'LFPG', arrivee: 'LIRF' }); a = [aero('LFPG'), aero('LFLL'), { x: -20000, z: 60000 }, aero('LIRF')]; q.C.cadrer(a, 50); await passe(3000, null, 48); await q.calme();
    verifie(dit('Le large') && dit(M._km(Math.hypot(a[1].x - a[0].x, a[1].z - a[0].z))) && !dit(' min'), 'un plan sans vol calculé montre ses étapes et leurs distances', tous().filter(t => / km$/.test(t)).join(', '));
    b = q.ecran(a[2]); q.choix.length = 0; await q.tape(b.x, b.y); await passe(400); verifie(q.choix[0] && q.choix[0][1].etape === 1 && q.choix[0][1].nom === 'Le large', 'et la deuxième étape a bien le rang 1');

    /* un sens barré par la montagne */
    const pisteB = B.aeroports.map(e => e.genre || e.ligne ? B.pistes(e) : []).reduce((r, e) => r.concat(e), []).find(p => p.pentes && !p.pentes[0] !== !p.pentes[1]), s = pisteB.pentes[0] ? 1 : 0; q.C.maj({ plan: null, depart: null, arrivee: null, choisi: pisteB.terrain, sens: pisteB.id + '/' + pisteB.noms[s] }); await q.voir(aero(pisteB.terrain), 60);
    verifie(q.g.traits.indexOf('#ff8a7a') >= 0, 'un sens barré par la montagne porte une croix rouge', pisteB.id + '/' + pisteB.noms[s]); q.C.maj({ sens: pisteB.id + '/' + pisteB.noms[1 - s] }); await q.calme(); k = q.g.traits.filter(c => /122, 255, 190/.test(c)).length; verifie(k > 0, 'l’autre a sa plume verte');
    q.C.maj({ choisi: null, sens: null }); await q.calme(); verifie(!q.g.traits.some(c => c === '#ff8a7a' || /122, 255, 190/.test(c)), 'null efface');
    q.C.detruire();
  }

  /* ================================================================== 7. la petite carte du menu */
  titre('La petite carte du menu');
  for (const [L, H] of [[304, 196], [374, 300], [420, 312]]) {
    const q = ouvre(L, H, { options: { marges: { h: 54, d: 60, b: 8, g: 8 } } }), bouton = { x: L - 54, y: H - 160, l: 46, h: 152 }, ecrits = () => q.etiquettes().filter(e => e.alpha > .3), plaques = () => q.g.poses.filter(p => p.im && p.im.g && p.alpha > .5 && p.im.g.traits.some(c => /^#(4cc3ff|2fc26a|ff5b45|ffd049)$/.test(c)) && p.l > 80).map(p => ({ t: p.im.g.textes.map(e => e.t).join(' / '), b: [p.x / 2 + 6, p.y / 2 + 5, (p.x + p.l) / 2 - 6, (p.y + p.h) / 2 - 7], alpha: p.alpha }));
    const dansLeCadre = l => l.every(e => e.b[0] >= 7 && e.b[2] <= L - 59 && e.b[1] >= 2 && e.b[3] <= H - 7), faux = l => l.map(e => e.t + ' ' + e.b.map(Math.round)).join(' ; '); let l, n = L + ' × ' + H + '\u00a0: ';
    q.C.maj({ avion: 'comete', voiles: [bouton] }); q.C.cadrer([{ x: -9e5, z: -8.5e5 }, { x: 2.6e5, z: 2e5 }], 0); await passe(2500, null, 48); await q.calme();
    verifie(ecrits().some(e => e.t === 'Nice') && ecrits().some(e => e.t === 'Paris'), n + 'la France, Paris et Nice', Math.round(q.C.vue().mpp) + ' m/px');
    l = ecrits().filter(e => recouvre(e.b, [bouton.x, bouton.y, bouton.x + bouton.l, bouton.y + bouton.h])); verifie(!l.length, n + 'aucun nom sous les boutons', l.map(e => e.t).join(', '));
    const p = q.ecran(aero('LFPG')); await q.tape(p.x + 4, p.y + 4); await passe(100); q.C.maj({ choisi: 'LFPG', depart: 'LFPG' }); await passe(600); await q.calme(); l = plaques();
    verifie(q.choix[0][0] === aero('LFPG') && l.length === 2 && l.some(e => /autres ici/.test(e.t)) && l.some(e => e.t.indexOf('Paris') === 0), n + 'toucher Paris montre son étiquette et la bulle', faux(l)); verifie(dansLeCadre(l) && !empietements(l).length, n + 'toutes deux dans le cadre, côte à côte', faux(l));
    const V = N.preparer({ plan: { de: 'LFPG', vers: 'LFMN', par: [], debut: 'piste' }, avion: 'cigale', vent: { de: 270, force: 5 }, base: B, realiste: true }).vol;
    q.C.maj({ plan: V, choisi: 'LFMN', depart: 'LFPG', arrivee: 'LFMN', sens: V.approche, avion: 'cigale', marges: { h: 26, d: 60, b: 8, g: 8 } }); q.C.cadrer([V.depart].concat(V.points), 34); await passe(8000, null, 48); await q.calme(); l = plaques();
    verifie(l.some(e => e.t.indexOf('Paris') === 0) && l.some(e => e.t.indexOf('Nice') === 0 && /ILS/.test(e.t)) && dansLeCadre(l) && !empietements(l).length, n + 'Paris et Nice, et la route entre eux', faux(l));
    q.C.detruire();
  }

  {
    /* la bulle se pose à côté des noms de la route et de ses distances, sauf quand la carte est trop petite pour tout cela */
    let n = 0; const sur = [];
    for (const [L, H] of [[304, 230], [374, 300]]) for (const [de, vers] of [['LFPG', 'LFMN'], ['LFPG', 'LIRF'], ['EGLL', 'LFPG'], ['LFBO', 'LFLL'], ['EHAM', 'LFPG'], ['EDDF', 'LSZH'], ['LIRF', 'LIMC']]) {
      const V = N.preparer({ plan: { de, vers, par: [], debut: 'piste' }, avion: 'comete', vent: { de: 270, force: 5 }, base: B, realiste: false }).vol, q = ouvre(L, H, { options: { marges: { h: 26, d: 60, b: 8, g: 8 } } });
      q.C.maj({ plan: V, depart: de, arrivee: vers, sens: V.approche, avion: 'comete' }); q.C.cadrer([V.depart].concat(V.points), 34); await passe(3000, null, 48);
      for (const id of [vers, de]) {
        const p = q.ecran(aero(id)); q.C.maj({ choisi: id }); await passe(600, null, 48); await q.tape(p.x, p.y); await passe(1200, null, 48);
        const l = q.etiquettes().filter(e => e.alpha > .5), b = l.find(e => /autres? ici/.test(e.t)); if (b) { n++; const c = l.filter(e => e !== b && recouvre(e.b, [b.b[0] - 30, b.b[1] - 8, b.b[2] + 10, b.b[3] + 8])).map(e => e.t); if (c.length) sur.push(L + ' px ' + de + '→' + vers + ' : ' + c.join(', ')); }
        await passe(7500, null, 200);
      }
      q.C.detruire();
    }
    verifie(n > 15 && sur.length < 3, 'la bulle « 9 autres ici » ne couvre ni un nom ni une distance', n + ' bulles ' + sur.join(' ; '));
    /* « 724 km · 3 h 41 », au milieu de la route : carte arrêtée, jamais sur un aéroport, que le doigt ne trouverait plus (vu le 25/12 : Lyon, sous la distance de Paris → Nice) */
    const caches = []; let distances = 0, muettes = 0;
    for (const [L, H] of [[423, 314], [374, 317]]) for (const [de, vers] of [['LFPG', 'LFMN'], ['EGLL', 'LFPG'], ['LFBO', 'LFLL'], ['EHAM', 'LFPG'], ['EDDF', 'LSZH'], ['LIRF', 'LIMC'], ['LFLL', 'LFRB'], ['LEMD', 'LEBL']]) {
      const V = N.preparer({ plan: { de, vers, par: [], debut: 'piste' }, avion: 'comete', vent: { de: 270, force: 5 }, base: B, realiste: false }).vol, q = ouvre(L, H, { options: { marges: { h: 26, d: 60, b: 8, g: 8 } } });
      q.C.maj({ plan: V, depart: de, arrivee: vers, sens: V.approche, avion: 'comete' }); q.C.cadrer([V.depart].concat(V.points), 34); await passe(3000, null, 48);
      for (const [dx, dy] of [[0, 0], [38, 21]]) {
        if (dx) { await q.glisse(L / 2 - 30, H / 2, L / 2 - 30 + dx, H / 2 + dy, 220); await passe(200); q.doigt('pointerup', L / 2 - 30 + dx, H / 2 + dy); } await passe(600, null, 48); await q.calme();
        const e = q.etiquettes().find(e => e.alpha > .9 && /\u00a0km/.test(e.t) && /·/.test(e.t)), vus = q.C._aeros().map(e => e.a.id); if (!e) { muettes++; continue; } distances++;
        q.C._aeros(true).filter(p => vus.indexOf(p.a.id) < 0 && p.x > e.b[0] - 9 && p.x < e.b[2] + 9 && p.y > e.b[1] - 7 && p.y < e.b[3] + 7).forEach(p => caches.push(L + ' px ' + de + '→' + vers + ' : ' + p.a.id));
      }
      q.C.detruire();
    }
    verifie(distances > 27 && caches.length < 2, 'la distance écrite sur la route ne cache pas d’aéroport', distances + ' distances, ' + muettes + ' sans place, cachés : ' + (caches.join(' ; ') || 'aucun'));
    /* le téléphone tourne : la carte se recadre tant que personne ne l’a bougée */
    const q = ouvre(374, 300, { options: { marges: { h: 8, d: 60, b: 8, g: 8 } } }), brest = aero('LFRB'), stras = aero('LFST'), dedans = () => [brest, stras].map(q.ecran).every(e => e.x > 7 && e.x < q.L - 59 && e.y > 7 && e.y < q.H - 7);
    q.C.cadrer([brest, stras], 20); await q.calme(); const avant = [q.C.cadree(), dedans()]; q.toile.clientWidth = q.L = 264; q.toile.clientHeight = q.H = 330; q.C.taille(); await q.calme(); const tourne = [q.C.cadree(), dedans()];
    await q.glisse(130, 160, 190, 160, 160); await passe(1500); verifie(avant.concat(tourne).every(Boolean) && !q.C.cadree(), 'le téléphone tourné, toute la route se voit encore ; la carte dit si le joueur l’a bougée', avant.concat(tourne, q.C.cadree()).join());
    q.C.detruire();
  }

  /* ================================================================== 7 bis. la fiche qui s’ouvre par-dessus la carte, en vol */
  titre('La fiche de la carte en vol');
  {
    const barre = { h: 6, d: 72, b: 80, g: 8 }, panneau = { h: 6, d: 72, b: 8, g: 298 }, q = ouvre(667, 331, { options: { marges: barre } }), moi = lonlat(6.75, 43.5), marseille = aero('LFML'), nice = aero('LFMN'), lyon = aero('LFLL'), ouest = aero('LFMT');
    const pose = async n => { q.C.maj(n); await passe(1700, null, 48); await q.calme(); return q.C.vue(); }, fiche = id => pose({ choisi: id, marges: panneau }), ferme = () => pose({ choisi: null, marges: barre }), a = (p, x, y) => { const e = q.ecran(p); return proche(e.x, x, 1.5) && proche(e.y, y, 1.5); };
    const suivre = async () => { q.C.vue({ x: moi.x, z: moi.z, mpp: 720 }); q.C.suivre(true); await passe(1700, null, 48); await q.calme(); };
    q.C.maj({ position: { x: moi.x, z: moi.z, cap: 260, vsol: 120 } }); await suivre(); let v, w, e;
    await fiche('LFMN'); verifie(q.C.suit() && a(moi, 446.5, 164.5), 'l’aéroport touché se voit à côté de la fiche : la carte suit toujours l’avion'); await ferme();
    v = await fiche('LFML'); e = q.ecran(marseille); w = [q.C.suit(), v.mpp]; verifie(proche(e.x, 344, 1.5) && !w[0] && proche(w[1], 720, 1e-6) && proche(q.ecran(moi).y, 164.5, 1.5), 'la fiche l’aurait caché : la carte glisse juste assez, sans s’éloigner', [Math.round(e.x), Math.round(e.y)].concat(w).join());
    await ferme(); verifie(q.C.suit() && a(moi, 301.5, 128.5), 'la fiche fermée, elle suit de nouveau l’avion', JSON.stringify(q.ecran(moi)));
    await fiche('LFML'); await q.glisse(500, 160, 440, 190, 160); await passe(1500, null, 48); v = q.C.vue(); w = await ferme(); verifie(!q.C.suit() && proche(v.x, w.x, 1) && proche(v.z, w.z, 1), 'sauf si le joueur l’a bougée entre-temps : elle reste où il l’a mise');
    v = q.C.vue(); w = await fiche(q.ecran(nice).x > 306 ? 'LFMN' : 'LFLL'); verifie(proche(v.x, w.x, 1e-6) && proche(v.z, w.z, 1e-6), 'une carte immobile où il se voit déjà ne bouge pas d’un pixel'); await ferme();
    q.C.cadrer([nice, lyon], 40); await passe(1700, null, 48); await q.calme(); v = q.C.vue(); await fiche('LFMT'); e = q.ecran(ouest); w = await ferme();
    verifie(e.x >= 306 && e.x <= 587 && e.y >= 14 && e.y <= 315 && proche(v.x, w.x, 1) && proche(v.z, w.z, 1) && proche(v.mpp, w.mpp, 1e-6), 'toute la route à l’écran : l’aéroport d’à côté se voit aussi, puis la route revient', [Math.round(e.x), Math.round(e.y)].join());
    q.C.detruire();
  }

  /* ================================================================== 8. les deux bouts de la route */
  titre('Les deux bouts de la route');
  {
    const vols = [['LFPO', 'LIRF', 'LFLL'], ['LFBO', 'LFPO'], ['LIRF', 'LFPO'], ['LPPT', 'LEMD']].map(([de, vers, par]) => ({ de, vers, v: N.preparer({ plan: { de, vers, par: par ? [{ aero: par }] : [], debut: 'piste' }, avion: 'comete', vent: { de: 90, force: 4 }, base: B, realiste: true }).vol }));
    const loin = [], sur = [], sous = [], larges = []; let n = 0, entiers = 0, roses = 0;
    for (const [L, H, marges] of [[304, 196, { h: 8, d: 60, b: 8, g: 8 }], [424, 314, { h: 8, d: 60, b: 8, g: 8 }], [844, 390, { h: 6, d: 72, b: 80, g: 8 }]]) {
      const q = ouvre(L, H, { options: { marges } }), plaque = c => q.g.poses.filter(p => p.im && p.im.g && p.alpha > .5 && p.l > 80 && p.im.g.textes.length && p.im.g.traits.indexOf(c) >= 0).map(p => ({ t: p.im.g.textes.map(e => e.t).join(' / '), b: [p.x / 2 + 6, p.y / 2 + 5, (p.x + p.l) / 2 - 6, (p.y + p.h) / 2 - 7] }))[0];
      for (const { de, vers, v } of vols) {
        q.C.maj({ plan: v, depart: de, arrivee: vers, sens: v.approche, avion: 'comete' }); q.C.cadrer([v.depart].concat(v.points), 48); await passe(1600, null, 48); await q.calme();
        const trait = [v.depart].concat(v.points).map(q.ecran), rose = q.g.textes.some(t => t.t === 'N'); if (rose) roses++;
        for (const [id, c] of [[de, '#2fc26a'], [vers, '#ff5b45']]) {
          const p = q.ecran(aero(id)), e = plaque(c), ici = L + '\u00a0px ' + de + '→' + vers + ' ' + id; n++; if (!e) { loin.push(ici + ' sans nom'); continue; }
          if (e.t.indexOf(B.titre(aero(id))) === 0) entiers++; else if (e.t.indexOf(B.lieu(aero(id))) !== 0) loin.push(ici + ' ' + e.t);
          const d = Math.hypot(Math.max(e.b[0] - p.x - 15, p.x - 15 - e.b[2], 0), Math.max(e.b[1] - p.y - 4, p.y - 40 - e.b[3], 0)); let s = 0; if (d > 14) loin.push(ici + ' à ' + Math.round(d) + '\u00a0px');
          for (let k = 1; k < trait.length; k++) { const a = trait[k - 1], b = trait[k], l = Math.hypot(b.x - a.x, b.y - a.y), m = Math.ceil(l / 2); for (let i = 0; i < m; i++) if (dansBoite(e.b, a.x + (b.x - a.x) * i / m, a.y + (b.y - a.y) * i / m)) s += l / m; }
          if (s > 20) sur.push(ici + ' ' + Math.round(s) + '\u00a0px'); if (q.C.vue().mpp > 450 && e.b[2] - e.b[0] > .42 * (L - marges.g - marges.d) + 26) larges.push(ici + ' ' + e.t); if (rose && recouvre([L - marges.d - 56, marges.h + 10, L - marges.d - 10, marges.h + 56], [p.x - 14, p.y - 40, p.x + 14, p.y + 3])) sous.push(ici);
        }
      }
      q.C.detruire();
    }
    verifie(!loin.length, 'leur nom se pose tout contre leur épingle', n + ' noms, dont ' + entiers + ' en entier ' + loin.slice(0, 4).join(' ; ')); verifie(entiers >= n / 3 && !larges.length, 'en entier quand il tient, le lieu seul sinon', larges.join(' ; ')); verifie(!sur.length, 'et laisse voir la route', sur.join(' ; '));
    verifie(roses > 1 && !sous.length, 'la rose s’efface sous une épingle', roses + ' roses ' + sous.join(' ; '));

    /* trois terrains de Paris sur une petite carte : un nom s’écarte, un fil de sa couleur le tient */
    let ferme = false; const q = ouvre(304, 196, { options: { marges: { h: 8, d: 60, b: 8, g: 8 }, choisir: () => { if (ferme) q.C.maj({ choisi: null }); } } }), bulle = () => q.etiquettes().some(e => /autres? ici/.test(e.t) && e.alpha > .5), fils = [];
    q.C.maj({ depart: 'LFPG', arrivee: 'LFPO', choisi: 'LFPB' }); let ecartes = 0;
    for (const [dx, dz, mpp] of [[0, 0, 900], [40, 0, 900], [-60, 20, 900], [0, 40, 1500], [-70, -40, 1500], [60, 50, 2600], [-60, 60, 2600]]) {
      const P = aero('LFPG'); await q.voir({ x: P.x + dx * mpp, z: P.z + dz * mpp }, mpp); await passe(400, null, 48);
      for (const [id, c] of [['LFPG', '#2fc26a'], ['LFPO', '#ff5b45']]) {
        const p = q.ecran(aero(id)), e = q.g.poses.filter(o => o.im && o.im.g && o.alpha > .5 && o.l > 80 && o.im.g.textes.length && o.im.g.traits.indexOf(c) >= 0).map(o => [o.x / 2 + 6, o.y / 2 + 5, (o.x + o.l) / 2 - 6, (o.y + o.h) / 2 - 7])[0]; if (!e) continue;
        const x = Math.max(e[0] - p.x - 15, p.x - 15 - e[2]), y = Math.max(e[1] - p.y - 4, p.y - 40 - e[3]), fil = q.g.traits.indexOf(c) >= 0; if (fil) ecartes++;      // l’écart de chaque côté ; négatif : elles se font face
        if (fil ? Math.max(x, y) < 3 && Math.min(x, y) < -6 : Math.max(x, y) > 14) fils.push(id + ' à ' + Math.round(x) + ' et ' + Math.round(y) + '\u00a0px, ' + mpp + '\u00a0m/px');
      }
    }
    verifie(ecartes > 0 && !fils.length, 'un nom qui a dû s’écarter tient à son épingle par un fil, lui seul', ecartes + ' écartés ' + fils.slice(0, 4).join(' ; '));

    /* la bulle « 9 autres ici » s’en va avec la fiche, pas avec celle d’avant */
    q.C.maj({ depart: null, arrivee: null, choisi: null }); await q.voir(aero('LFPG'), 2500); await passe(400); let p = q.ecran(aero('LFPG')), vu = [];
    await q.tape(p.x, p.y); q.C.maj({ choisi: 'LFPG' }); await passe(600); vu.push(bulle()); q.C.maj({ choisi: null }); await passe(300); vu.push(bulle());
    q.C.maj({ choisi: 'LFLL' }); ferme = true; await q.tape(p.x, p.y); await passe(600); vu.push(bulle()); verifie(vu.join() === 'true,false,true', 'la bulle s’en va avec la fiche, mais pas avec celle d’avant', vu.join());
    q.C.detruire();
  }

  /* ================================================================== 9. la vie de la toile */
  titre('La vie de la toile');
  {
    /* sans taille : ni erreur, ni image, ni demande ; puis la page la montre */
    let q = ouvre(0, 0), k, l, v, a; q.C.maj({ choisi: 'LFMN', position: { x: 0, z: 0, cap: 0 } }); q.C.cadrer([aero('LFMN'), aero('LFLL')], 30); q.C.zoom(2); q.C.suivre(false); await passe(400);
    verifie(!q.C._etat().image && !q.charge.demandes.length && q.C._etat().repos, 'une toile sans taille : rien n’est dessiné ni demandé');
    q.toile.clientWidth = q.L = 390; q.toile.clientHeight = q.H = 844; q.C.cadrer([aero('LFMN'), aero('LFLL')], 30); q.C.taille(); await q.calme(); l = [q.ecran(aero('LFMN')), q.ecran(aero('LFLL'))];
    verifie(q.toile.width === 780 && q.toile.height === 1688 && l.every(e => e.x > 29.9 && e.x < 360.1 && e.y > 29.9 && e.y < 814.1), 'montrée, elle prend sa taille et le cadrage demandé avant');
    q.toile.clientWidth = q.L = 844; q.toile.clientHeight = q.H = 390; q.C.taille(); await q.calme(); l = [q.ecran(aero('LFMN')), q.ecran(aero('LFLL'))]; verifie(l.every(e => e.x > 29.9 && e.x < 814.1 && e.y > 29.9 && e.y < 360.1), 'le téléphone tourne : le cadrage se refait');
    await q.glisse(600, 200, 400, 250, 200); q.doigt('pointerup', 400, 250); await q.calme(); v = q.C.vue(); q.toile.clientWidth = q.L = 390; q.toile.clientHeight = q.H = 844; q.C.taille(); await q.calme(); verifie(q.C.vue().x === v.x && q.C.vue().mpp === v.mpp, 'sauf si le joueur a bougé la carte : elle garde alors sa vue');
    q.C.cadrer([PARIS, NICE], 30); await passe(100); q.toile.clientWidth = q.toile.clientHeight = 0; q.C.taille(); k = q.C._etat().image; await passe(300); verifie(q.C._etat().image === k && !raf.length, 'cachée au milieu d’un mouvement, elle ne dessine plus');
    q.toile.clientWidth = 200; q.toile.clientHeight = 120; q.L = 200; q.H = 120; q.C.geler(true); q.C.taille(); await q.calme(); verifie(!q.etiquettes().some(e => / km$/.test(e.t)) && q.g.poses.some(d => d.im && d.im.n !== undefined), 'gelée en vignette : des photos, ni rose ni échelle');
    q.C.detruire();

    /* détruite en plein chargement */
    toilesOuvertes.length = 0; q = ouvre(390, 844, { charge: Object.assign(chargeur(0), { sourd: true }) }); q.C.vue({ x: lonlat(5.2, 43).x, z: lonlat(5.2, 43).z, mpp: 300 }); await passe(200); q.charge.sert(q.charge.enCours()[0]); await q.tape(195, 760); await passe(16); q.doigt('pointerdown', 200, 400); q.doigt('pointermove', 260, 460); l = q.charge.enCours(); const nEcoutes = Object.keys(q.toile.ecoutes).reduce((n, e) => n + q.toile.ecoutes[e].length, 0);
    q.C.detruire(); verifie(l.length > 1 && l.every(d => d.annule), 'détruite en plein chargement : tout ce qui se chargeait est abandonné', l.length + ' demandes');
    verifie(nEcoutes > 8 && !Object.keys(q.toile.ecoutes).some(e => q.toile.ecoutes[e].length) && !doc.ecoutes.length && !raf.length && !minuteurs.length, 'plus une écoute, plus une image, plus un minuteur', nEcoutes + ' écoutes rendues');
    l.forEach(q.charge.sert); k = q.charge.ouvertes; await passe(200); verifie(k > 0 && !q.charge.ouvertes && !raf.length, 'les photos qui arrivent encore sont refermées', k);
    verifie(toilesOuvertes.length > 0 && toilesOuvertes.filter(c => c.width > 0).length <= 1 && q.toile.width === 1, 'ses textes et sa toile rendent leur mémoire', toilesOuvertes.length + ' petites toiles');
    let leve = ''; try { q.C.detruire(); q.C.maj({ choisi: 'LFPG', plan: { de: 'LFPG', vers: 'LFMN' }, position: { x: 0, z: 0, cap: 0 } }); q.C.cadrer([PARIS], 10); q.C.vue({ x: 0, z: 0, mpp: 10 }); q.C.zoom(2); q.C.suivre(true); q.C.taille(); q.C.geler(true); q.C.vue(); q.C.suit(); await passe(400); } catch (e) { leve = e.message; } verifie(!leve && !raf.length && !q.choix.length, 'ensuite, tout appel est sans effet', leve);
    /* une autre carte sur la même toile */
    a = q.toile; const deux = M.creer({ toile: a, base: B, charge: chargeur(20), densite: 2, choisir() {} }); await passe(1500); verifie(deux._etat().image > 0 && a.width === 780 && deux._textes().length > 3, 'la même toile peut resservir'); deux.detruire();

    /* au retour d’une autre application, elle se redessine ; si le téléphone a manqué de mémoire, ses toiles et ses photos sont vides : elle reprend tout */
    q = ouvre(390, 844); q.C.vue({ x: PARIS.x, z: PARIS.z, mpp: 900 }); await q.calme(); const revient = async perdue => {
      doc.montre(false); await passe(20000, null, 500); const i = q.C._etat().image, n = q.charge.demandes.length, avant = q.g.poses.filter(d => d.im).map(d => d.im); q.toile.perdue = perdue;
      doc.montre(true); await passe(1500, null, 48); await q.calme(); const e = q.C._etat(); return { images: e.image - i, demandes: q.charge.demandes.length - n, gardees: q.g.poses.filter(d => d.im && avant.indexOf(d.im) >= 0).length, noms: q.C._textes().length, juste: e.tuiles === q.charge.ouvertes && e.tuiles > 4 };
    };
    a = await revient(false); v = await revient(true); q.C.detruire();
    verifie(a.images > 0 && a.images < 5 && !a.demandes && a.gardees > 20, 'au retour d’une autre application, elle se redessine', a.images + ' images');
    verifie(v.demandes > 4 && !v.gardees && v.noms > 20 && v.juste, 'et reprend photos et textes si le téléphone les a vidés', v.demandes + ' demandes, ' + v.noms + ' noms, ' + v.gardees + ' images d’avant');

    verifie(M._km(12) === '10\u00a0m' && M._km(949) === '950\u00a0m' && M._km(1240) === '1,2\u00a0km' && M._km(12400) === '12\u00a0km' && M._km(1234567) === '1\u202f235\u00a0km', 'les distances se lisent', [12, 949, 1240, 12400, 1234567].map(M._km).join(', '));
    verifie(M._duree(20) === '1\u00a0min' && M._duree(3540) === '59\u00a0min' && M._duree(3600) === '1\u00a0h\u00a000' && M._duree(7500) === '2\u00a0h\u00a005', 'les durées aussi', [20, 3540, 3600, 7500].map(M._duree).join(', '));
  }

  /* ================================================================== 10. n’importe quoi, n’importe quand */
  titre('Un singe sur la carte');
  {
    const PAS = +process.env.SINGE || 260, au = l => l[Math.floor(hasard() * l.length)], entre = (a, b) => a + (b - a) * hasard(), coup = p => hasard() < p;
    const vols = [['LFPG', 'LIRF', ['LFLL']], ['LFMN', 'LFMD', []], ['EGLL', 'LGAV', ['LSZH', 'LYBE']]].map(q => N.preparer({ plan: { de: q[0], vers: q[1], par: q[2].map(aero => ({ aero })), debut: 'piste' }, avion: 'comete', vent: { de: 90, force: 4 }, base: B, realiste: true }).vol);
    const q = ouvre(390, 844, { charge: chargeur(0) }), id = () => coup(.1) ? 'RIEN' : coup(.2) ? null : au(B.aeroports).id, point = () => { const a = au(B.aeroports); return coup(.05) ? { x: NaN, z: 0 } : { x: a.x + entre(-3e4, 3e4), z: a.z + entre(-3e4, 3e4) }; }, leves = [], actes = {}; let k, maxi = 0, plus = 0, quoi = '', fautes = 0;
    const faits = {
      doigt() { const i = 1 + Math.floor(hasard() * 3); q.doigt(au(['pointerdown', 'pointerdown', 'pointermove', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']), entre(-20, q.L + 20), entre(-20, q.H + 20), i); },
      async tape() { await q.tape(entre(0, q.L), entre(0, q.H), 40); if (coup(.4)) await q.tape(entre(0, q.L), entre(0, q.H), 40); },
      async glisse() { const x = entre(0, q.L), y = entre(0, q.H); await q.glisse(x, y, x + entre(-300, 300), y + entre(-300, 300), entre(30, 200)); q.doigt('pointerup', x, y); },
      souris() { q.doigt(au(['pointermove', 'wheel', 'pointerleave', 'gesturestart', 'gesturechange']), entre(0, q.L), entre(0, q.H), 9, { pointerType: 'mouse', deltaY: entre(-900, 900), deltaMode: coup(.2) ? 1 : 0, ctrlKey: coup(.3), scale: entre(.2, 5) }); },
      plan() { q.C.maj({ plan: au([null, {}, { points: [] }, { de: id(), vers: id(), par: coup(.5) ? [{ aero: id() || 'LFLL' }, { x: entre(-1e6, 1e6), z: entre(-1e6, 1e6), nom: 'Ici' }] : undefined }].concat(vols)), sens: au([null, 'n’importe quoi', '/', vols[0].approche, vols[2].approche]) }); },
      vol() { const p = au([null, point(), { x: 0, z: 0 }]); q.C.maj({ position: p && { x: p.x, z: p.z, cap: entre(-400, 400), vsol: entre(-5, 260) }, suivant: au([null, 0, 1, 3, 99, -1]), trace: au([null, [], [1], [0, 0, 1e5, 1e5, 2e5, 1e5], [0, 0, NaN, 3]]) }); },
      choix() { q.C.maj({ choisi: id(), depart: id(), arrivee: id(), avion: au(['cigale', 'zenith', 'comete', 'inconnu', null]), nuit: coup(.3) }); },
      bords() { q.C.maj({ marges: au([{ h: 0, d: 0, b: 0, g: 0 }, { h: 60, d: 20, b: 300, g: 0 }, { h: 900, d: 900, b: 900, g: 900 }, {}]), voiles: au([null, [], [{ x: 10, y: 10, l: 80, h: 40 }]]) }); },
      cadrer() { q.C.cadrer(au([[], [point()], [point(), point()], null]), au([0, 40, 5000, undefined])); }, vue() { const p = point(); q.C.vue({ x: p.x || 0, z: p.z, mpp: au([.01, 3, 60, 700, 9000, 1e7]) }); }, zoom() { q.C.zoom(au([0, -1, 1.8, 1 / 1.8, 100, .01])); },
      suivre() { q.C.suivre(coup(.6)); }, geler() { q.C.geler(coup(.3)); }, taille() { [q.L, q.H] = au([[390, 844], [844, 390], [320, 568], [0, 0], [40, 30], [1280, 800], [390, 844]]); q.toile.clientWidth = q.L; q.toile.clientHeight = q.H; q.C.taille(); },
      reseau() { q.charge.auto = au([1, 30, 400, 3000]); q.charge.sourd = coup(.2); q.charge.refus = {}; if (coup(.4)) q.charge.enCours().forEach(d => { q.charge.refus[d.cle] = au(['absent', 'reseau', 'hors-ligne', 'annule', 'place']); }); },
      appli() { doc.montre(false); q.toile.perdue = coup(.4); if (coup(.8)) doc.montre(true); }
    };
    q.charge.auto = 30;
    for (k = 0; k < PAS; k++) {
      quoi = au(Object.keys(faits)); actes[quoi] = (actes[quoi] || 0) + 1;
      try { await faits[quoi](); await passe(au([16, 16, 48, 120, 400])); const s = q.C._etat(); maxi = Math.max(maxi, s.octets + s.octetsTimbres); plus = Math.max(plus, s.enCours); } catch (e) { if (fautes++ < 3) leves.push(quoi + ' : ' + String(e.stack).split('\n').slice(0, 3).join(' ')); }
    }
    verifie(!fautes, 'n’importe quel geste, n’importe quel appel : jamais une erreur', PAS + ' coups' + (fautes ? ', ' + fautes + ' erreurs : ' + leves.join(' | ') : ''));
    verifie(maxi <= 40 * 1048576 && plus <= 5, 'jamais plus de 40 Mo, ni de cinq demandes', (maxi / 1048576).toFixed(1) + ' Mo, ' + plus);
    [1, 2, 3, 9].forEach(i => q.doigt('pointercancel', 0, 0, i)); q.charge.auto = 30; q.charge.sourd = false; q.charge.refus = {}; q.charge.enCours().forEach(q.charge.sert); doc.montre(true); q.toile.clientWidth = q.L = 390; q.toile.clientHeight = q.H = 844; q.C.geler(false); q.C.taille(); q.C.maj({ marges: { h: 0, d: 0, b: 0, g: 0 }, voiles: null, plan: null, position: null, trace: null, choisi: null, depart: null, arrivee: null, sens: null });
    const vit = await q.voir(PARIS, 900); await passe(30000, null, 200); k = q.C._etat(); verifie(vit && k.repos && !k.enCours && q.etiquettes().some(e => e.t === 'Paris'), 'le calme revenu, la carte se repose et montre Paris', JSON.stringify(k));
    q.C.detruire(); await passe(4000, null, 200); verifie(!q.charge.ouvertes && !raf.length && !minuteurs.length, 'et rend tout', q.charge.ouvertes + ' photos, ' + minuteurs.length + ' minuteurs');
  }

  verifie(!erreurs.length, 'aucune promesse perdue', erreurs.slice(0, 2).join(' '));
})().catch(e => verifie(false, 'les essais se sont arrêtés', e && e.stack || e)).then(() => {
  console.log('\n' + (rates.length ? rates.length + ' ÉCHEC(S) : ' + rates.join(' ; ') : 'La carte : tout est bon (' + ok + ').') + '  ' + ((Date.now() - debut) / 1000).toFixed(1) + ' s');
  process.exit(rates.length ? 1 : 0);
});
