/*
 * Tests du pilotage à l'inclinaison (js/sim/inclinaison.js), sans téléphone : on fabrique des mains.
 *
 *   node tests/test_inclinaison.js             tout (une vingtaine de secondes)
 *   node tests/test_inclinaison.js --compare   ajoute le tableau « notre réglage, l'ébauche, un réglage naïf »
 *
 * La géométrie du téléphone et le capteur sont écrits ici à part, sans rien reprendre du fichier testé : une main tourne un téléphone tenu
 * n'importe comment, on en tire beta et gamma avec la formule des sources de WebKit, on ajoute bruit, retards, trous et paquets.
 * Puis un joueur simulé (il voit avec 200 ms de retard, tremble, dérive, se trompe de 15 %, ne va jamais au-delà de la
 * demi-course) fait voler le vrai modèle de vol, en assisté et en réaliste : palier, virage de 90°, approche et atterrissage.
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const O = require(ROOT + '/js/sim/outils.js');
const V = require(ROOT + '/js/sim/avion-vol.js');
const I = require(ROOT + '/js/sim/inclinaison.js');
const C = require(ROOT + '/js/sim/commandes.js');
const PA = require(ROOT + '/js/sim/avion-pilote.js');
const { mancheNez } = require('./test_avion_vol.js');

const RAD = Math.PI / 180, DEG = 180 / Math.PI;
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}
const borne = (v, a, b) => v < a ? a : v > b ? b : v;
const ecart = d => ((d % 360) + 540) % 360 - 180;
const f = (x, d) => typeof x === 'number' && isFinite(x) ? x.toFixed(d === undefined ? 1 : d) : '—';
const moy = l => l.reduce((a, b) => a + b, 0) / l.length;
const quantile = (l, q) => { const t = l.slice().sort((a, b) => a - b); return t[Math.min(t.length - 1, Math.floor(q * t.length))]; };
function hasard(graine) {
  const u = O.hasard(graine);
  u.g = () => { let s = 0; for (let i = 0; i < 6; i++) s += u(); return (s - 3) * Math.SQRT2; };          /* à peu près gaussien, variance 1 */
  return u;
}

/* ================================================================== 1. la main, le téléphone, le capteur */

const croix = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scal = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function tourne(v, k, a) {                                                                      /* rotation de v autour de k (formule de Rodrigues) */
  const c = Math.cos(a), s = Math.sin(a), x = croix(k, v), d = scal(k, v) * (1 - c);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
}
/*
 * Une tenue : A = 0 écran dressé, 90 à plat ; travers = téléphone penché de côté au repos ; axe = autour de quoi la main « tourne le
 * volant », de 0 (l'horizontale qui va vers l'œil) à 1 (la perpendiculaire à l'écran). Rend (roulis, cabre) → haut du monde, repère image
 * (x droite, y haut de l'image, z vers l'œil) : le téléphone est d'abord cabré, puis tourné.
 */
function tenue(A, travers, axe) {
  let n = [0, Math.cos(A * RAD), Math.sin(A * RAD)];
  n = tourne(n, croix([1, 0, 0], n), travers * RAD);
  const h = [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]], l = Math.hypot(h[0], h[1], h[2]), r = [h[0] / l, h[1] / l, h[2] / l];
  const o = croix(r, n), a = axe * A * RAD, k = [0, 1, 2].map(i => o[i] * Math.cos(a) + n[i] * Math.sin(a));
  return (roulis, cabre) => tourne(tourne(n, r, -cabre * RAD), k, roulis * RAD);
}
/* haut du monde (repère image) → beta et gamma, comme WebCoreMotionManager.mm */
function capteur(h, image, s) {
  const c = Math.cos(image * RAD), q = Math.sin(image * RAD), x = h[0] * c + h[1] * q, y = borne(-h[0] * q + h[1] * c, -1, 1), z = h[2];
  let b = Math.asin(y), g;
  if (z > 0) g = Math.atan2(-x, z); else { b = -b; b += b >= 0 ? -Math.PI : Math.PI; g = Math.atan2(x, -z); }
  s.beta = b * DEG; s.gamma = g * DEG;
  return s;
}
const E = { beta: 0, gamma: 0 };
const neuve = () => ({ roulis: 0, tangage: 0, vivant: false, brut: { roulis: 0, assiette: 0, tenue: 0 } });
/* donne à la pièce une tenue immobile pendant « duree » */
function pose(n, T, image, t, duree, r, c) {
  const fin = t + duree;
  for (; t < fin; t += 1 / 60) { capteur(T(r || 0, c || 0), image, E); n.mesure(E.beta, E.gamma, image, t); n.lire(t, SORTIE); }
  return t;
}
const SORTIE = neuve();

/* ================================================================== 2. les réglages comparés */

/* le nôtre */
function chainePiece(id, mode, regle) {
  const n = I.creer({ reglages: Object.assign({ avion: id, assistance: mode }, regle || {}) });
  return { mesure: n.mesure, lire: n.lire, degres: n.degres, n: n };
}
/* l'ébauche du 22/12 (commandes.js) : angles soustraits, lissages fixes, courses de 30° et 24° */
function chaineEbauche() {
  const courbe = (d, z) => { const s = d < 0 ? -1 : 1; let a = Math.abs(d); if (a <= z) return 0; a = Math.min(1, (a - z) / (1 - z)); return s * (0.42 * a + 0.58 * a * a * a); };
  const i = { vu: false, r: 0, a: 0, r0: 0, a0: 0, n: 0, sr: 0, sa: 0 }; let lt = 0, lr = 0, tl = -1;
  return {
    mesure: (b, g, ang) => {
      const r = RAD, cb = Math.cos(b * r), ux = -cb * Math.sin(g * r), uy = Math.sin(b * r), uz = cb * Math.cos(g * r), ca = Math.cos(ang * r), sa = Math.sin(ang * r);
      const d = ux * ca - uy * sa, h = ux * sa + uy * ca, ro = -Math.asin(borne(d, -1, 1)) / r, as = Math.atan2(uz, h) / r;
      if (!i.vu) { i.r = ro; i.a = as; i.vu = true; }
      i.r += (ro - i.r) * 0.35; i.a += (as - i.a) * 0.35;
      if (i.n < 14) { i.sr += ro; i.sa += as; if (++i.n === 14) { i.r0 = borne(i.sr / 14, -35, 35); i.a0 = i.sa / 14; } }
    },
    lire: (t, s) => {
      const dt = tl < 0 ? 0 : t - tl; tl = t;
      const ok = i.vu && i.n >= 14, g = ok ? courbe(borne((i.a0 - i.a) / 24, -1, 1), 0.07) : 0, r = ok ? courbe(borne((i.r - i.r0) / 30, -1, 1), 0.06) : 0, k = 1 - Math.exp(-dt / 0.045);
      lt += (g - lt) * k; lr += (r - lr) * k; if (Math.abs(lt) < 0.002 && !g) lt = 0; if (Math.abs(lr) < 0.002 && !r) lr = 0;
      s.roulis = lr; s.tangage = lt; return s;
    },
    degres: (v, axe) => { let a = 0, b = 1; for (let j = 0; j < 40; j++) { const q = 0.5 * (a + b); if (courbe(q, axe === 'tangage' ? 0.07 : 0.06) < Math.abs(v)) a = q; else b = q; } return (v < 0 ? -b : b) * (axe === 'tangage' ? 24 : 30); }
  };
}
/* ce que l'on trouve dans les tutoriels : beta et gamma moins leur valeur de départ, en proportion, sans filtre ni zone morte */
function chaineNaive() {
  let b0 = null, g0 = 0, r = 0, t = 0;
  return {
    mesure: (b, g, ang) => { if (b0 === null) { b0 = b; g0 = g; } const s = ang === 270 ? -1 : 1; r = borne(s * (b - b0) / 30, -1, 1); t = borne(s * (g0 - g) / 30, -1, 1); },
    lire: (_, s) => { s.roulis = r; s.tangage = t; return s; },
    degres: v => borne(v, -1, 1) * 30
  };
}

/* ================================================================== 3. le joueur simulé */

/*
 * Ce qu'il voit de l'avion arrive 200 ms plus tard. Il décide 20 fois par seconde, connaît la commande à 15 % près, corrige ce qu'il
 * voit. Sa main suit en 0,3 s environ, tremble (9 Hz), hésite, dérive avec la fatigue, et ne dépasse jamais la demi-course.
 */
const RETARD = 0.2;
let AVEC = {};                                                                         /* tenue imposée, pour les poses extrêmes */
function joueur(chaine, graine, o) {
  o = o || AVEC;
  const H = hasard(graine * 7919 + 13), A = 15 + 60 * H(), image = H() < 0.5 ? 90 : 270, T = tenue(o.A === undefined ? A : o.A, (H() - 0.5) * 16, (o.axe === undefined ? 0.25 : 0.4) + (o.axe === undefined ? 0.6 : 0.2) * H());
  const adresse = [1 + 0.15 * H.g(), 1 + 0.15 * H.g()], wn = 2 * Math.PI * (1.5 + 0.5 * H()), ph = [H() * 6, H() * 6];
  const m = { r: 0, vr: 0, c: 0, vc: 0, br: 0, bc: 0, dr: 0, dc: 0, sr: 0, sc: 0, ir: 0, ic: 0, t: 0, tm: 0, attente: [], limR: 0.5 * chaineCourse(chaine, 'roulis'), limC: 0.5 * chaineCourse(chaine, 'tangage') };
  const stat = { r2: 0, c2: 0, v: 0, n: 0 };
  return {
    /* intention, en degrés de téléphone (avant ses erreurs) */
    vise: (r, c) => { m.ir = borne(r * adresse[0], -m.limR, m.limR); m.ic = borne(c * adresse[1], -m.limC, m.limC); },
    ordre: (r, c) => { m.ir = borne(chaine.degres(r, 'roulis') * adresse[0], -m.limR, m.limR); m.ic = borne(chaine.degres(c, 'tangage') * adresse[1], -m.limC, m.limC); },
    /* une image : la main bouge, le capteur mesure à 60 Hz (irrégulier, en retard de 15 ms), la chaîne rend un ordre */
    image: (dt, s) => {
      const n = 4, h = dt / n;
      for (let i = 0; i < n; i++) {
        m.t += h;
        if (m.t < 0.35) m.ir = m.ic = 0;                                                       /* personne ne réagit plus vite à une image qui apparaît */
        m.vr += (wn * wn * (m.ir - m.r) - 1.6 * wn * m.vr) * h; m.r += m.vr * h;
        m.vc += (wn * wn * (m.ic - m.c) - 1.6 * wn * m.vc) * h; m.c += m.vc * h;
        const b = Math.sqrt(2 * h);
        m.br += -m.br * h / 0.8 + 0.45 * b / Math.sqrt(0.8) * H.g(); m.bc += -m.bc * h / 0.8 + 0.40 * b / Math.sqrt(0.8) * H.g();            /* hésitation, ± 0,45° */
        m.dr += -m.dr * h / 15 + 0.7 * b / Math.sqrt(15) * H.g(); m.dc += -m.dc * h / 15 + 1.0 * b / Math.sqrt(15) * H.g();                      /* dérive, ± 1° en 15 s */
        m.sr += -m.sr * h / 0.4 + 0.06 * b / Math.sqrt(0.4) * H.g(); m.sc += -m.sc * h / 0.4 + 0.06 * b / Math.sqrt(0.4) * H.g();                /* l'effort bruite l'effort */
        const debut = lisse(0.4, 1.2, m.t), tr = 0.08;
        const r = m.r * (1 + m.sr) + (m.br + m.dr) * debut + tr * Math.sin(56 * m.t + ph[0]), c = m.c * (1 + m.sc) + (m.bc + m.dc) * debut + tr * Math.sin(53 * m.t + ph[1]);
        stat.r2 += r * r; stat.c2 += c * c; stat.v += Math.abs(m.vr) + Math.abs(m.vc); stat.n++;
        if (m.t >= m.tm) {
          capteur(T(r + 0.03 * H.g(), c + 0.03 * H.g()), image, E);
          m.attente.push([m.t + 0.015, E.beta, E.gamma]); m.tm = m.t + (1 / 60) * (0.9 + 0.2 * H());
        }
      }
      while (m.attente.length && m.attente[0][0] <= m.t) { const q = m.attente.shift(); chaine.mesure(q[1], q[2], image, q[0]); }
      return chaine.lire(m.t, s);
    },
    effort: () => ({ roulis: Math.sqrt(stat.r2 / stat.n), cabre: Math.sqrt(stat.c2 / stat.n), vitesse: stat.v / stat.n }), H: H
  };
}
const chaineCourse = (c, axe) => c.degres(1, axe);
const lisse = (a, b, v) => { const t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/* mémoire de ce que voit le joueur */
function regard() {
  const l = [];
  return (a, t) => {
    l.push({ t: t, roulis: a.roulis, route: a.route, cap: a.cap, pente: a.pente, vz: a.vz, y: a.y, x: a.x, z: a.z, vsol: a.vsol, hauteur: a.hauteur, q: a.w.x * DEG, p: -a.w.z * DEG, wy: a.w.y, tangage: a.tangage });
    while (l.length > 1 && l[1].t <= t - RETARD) l.shift();
    return l[0];
  };
}
/* combien de degrés par seconde de roulis donne le plein manche (réaliste) : le joueur l'a appris */
const TAUX = {};
function taux(id, volets) {
  const k = id + volets;
  if (TAUX[k]) return TAUX[k];
  const P = V.AVIONS[id], a = V.creer(id, { y: 800, vitesse: volets ? P.vitesses.vref : P.vitesses.croisiere * 0.85, volets, train: volets > 0, assistance: 'realiste', graine: 3 }), c = { tangage: 0, roulis: 0.5, lacet: 0, gaz: a.gaz, volets, train: volets > 0 };
  for (let t = 0; t < 1.5; t += 1 / 60) V.pas(a, c, {}, 1 / 60);
  return (TAUX[k] = Math.max(4, -a.w.z * DEG / (0.5 * 0.8)));
}
/* de l'inclinaison et de la pente voulues à un ordre, selon l'aide au pilotage */
function pilotage(id, mode, j, volets) {
  const P = V.AVIONS[id], A = P.assiste, lourd = P.masse > 50000 ? 2.2 : P.masse > 10000 ? 1.6 : 1, pm = taux(id, volets), K = mode === 'assiste';
  let ip = 0, ir = 0, it = 0, t = 0;
  const manche = g => { const mx = g > 0 ? A.monte : A.descend, x = Math.min(1, Math.abs(g) / mx), s = (-0.6 + Math.sqrt(0.36 + 1.6 * x)) / 0.8; return g > 0 ? s : -s; };
  return (vu, phi, gam, dt, ferme) => {
    t += dt;
    if (t < 0.05) return; const h = t; t = 0;
    if (K) {
      /* il incline le téléphone d'autant qu'il veut pencher l'avion, puis retouche ce qui manque */
      const e = Math.abs(phi) < 0.5 && Math.abs(vu.roulis) < 2 ? 0 : phi - vu.roulis;
      ir = phi === 0 && Math.abs(vu.roulis) < 2 ? ir * (1 - 1.5 * h) : borne(ir + 0.45 * e * h, -9, 9);
      ip = gam === null ? 0 : borne(ip + 0.35 * (gam - vu.pente) * h, -4, 4);
      j.ordre(borne((phi + ir) / A.inclinaison, -1, 1), gam === null ? 0 : borne(manche(borne(gam + 0.4 * (gam - vu.pente) + ip, -A.descend, A.monte)), -1, 1));
      return;
    }
    ir = borne(ir + 0.25 * (phi - vu.roulis) * h, -9, 9); if (Math.abs(phi - vu.roulis) > 12) ir = 0;                    /* ça ne vient pas : il insiste */
    const pv = borne(1.1 * (phi - vu.roulis) + ir - 0.18 * vu.p, -30, 30), qC = gam === null ? 0 : borne((gam - vu.pente) * (ferme ? 1.3 : 0.8 / Math.sqrt(lourd)), -3, ferme ? 4.5 : 3);
    /* le tangage : il a appris quelle main donne la vitesse de nez qu'il veut (la main demande des g), et retouche ce qui manque */
    it = borne(it + (qC - vu.q) * 0.5 * h, -2, 2);
    j.ordre(borne(pv / pm, -1, 1), mancheNez(P, vu, qC + (qC - vu.q) * 0.3 + it));
  };
}

/* ---------- les trois exercices ---------- */
const DT = 1 / 60;
const air = (force, H) => { const p = [H() * 9, H() * 9, H() * 9]; return (x, y, z, t, s) => { s.x = force * (Math.sin(t * 0.7 + p[0]) + 0.5 * Math.sin(t * 2.1 + x * 0.01 + p[1])); s.y = 0.5 * force * Math.sin(t * 1.3 + z * 0.01 + p[2]); s.z = force * Math.sin(t * 0.9 + p[1]); return s; }; };
const LOIN = { y: 0, nx: 0, ny: 1, nz: 0, type: 'terre', piste: null };

function croisiere(id, mode, chaine, graine, T, ordre) {
  const P = V.AVIONS[id], j = joueur(chaine, graine), a = V.creer(id, { y: 900, cap: 90, vitesse: P.vitesses.croisiere * 0.8, assistance: mode, graine }), oeil = regard(), g = a.gaz;
  const m = { sol: () => LOIN, vent: air(0.8, j.H) }, c = { tangage: 0, roulis: 0, lacet: 0, gaz: g, volets: 0, train: a.train > 0.5 }, vol = pilotage(id, mode, j, 0), s = neuve();
  const r = { a, j, trace: [] };
  for (let t = 0; t < T; t += DT) {
    ordre(oeil(a, t), t, vol, a);
    j.image(DT, s); c.roulis = s.roulis; c.tangage = s.tangage;
    c.gaz = borne(g + (P.vitesses.croisiere * 0.8 - a.vi) * 0.03, 0, 1);
    if (mode === 'realiste') c.lacet = 0;
    V.pas(a, c, m, DT);
    r.trace.push({ t, cap: a.route, y: a.y, roulis: a.roulis, vz: a.vz, or: c.roulis, ot: c.tangage });
    if (a.casse) break;
  }
  return r;
}
/* tenir cap et altitude une minute, dans un air un peu remué */
function palier(id, mode, chaine, graine) {
  const r = croisiere(id, mode, chaine, graine, 45, (vu, t, vol) => {
    const ey = 900 - vu.y, ec = ecart(90 - vu.route);
    vol(vu, Math.abs(ec) < 1.5 ? 0 : borne(ec * 1.2, -12, 12), mode === 'assiste' && Math.abs(ey) < 6 ? 0 : borne(ey * 0.12 - vu.vz * 0.05, -4, 4), DT);
  });
  const l = r.trace.filter(q => q.t > 6), e = k => Math.sqrt(moy(l.map(k)));
  return { alt: Math.max(...l.map(q => Math.abs(q.y - 900))), altMoy: e(q => (q.y - 900) ** 2), aile: e(q => q.roulis ** 2), cap: Math.max(...l.map(q => Math.abs(ecart(q.cap - 90)))), casse: r.a.casse, effort: r.j.effort() };
}
/* virer de 90° à droite et s'arrêter au cap */
function virage(id, mode, chaine, graine) {
  const P = V.AVIONS[id], but = 180, phi = P.masse > 50000 ? 24 : 28;
  let phase = 0, tFin = null, t1 = null;
  const r = croisiere(id, mode, chaine, graine, P.masse > 50000 ? 110 : P.masse > 10000 ? 70 : 45, (vu, t, vol) => {
    const ey = 900 - vu.y, reste = ecart(but - vu.route), tourne = 9.81 * Math.tan(vu.roulis * RAD) / Math.max(20, vu.vsol) * DEG;
    const gam = mode === 'assiste' && Math.abs(ey) < 6 ? 0 : borne(ey * 0.12 - vu.vz * 0.05, -4, 4);
    if (t < 3) { vol(vu, 0, gam, DT); return; }
    /* il connaît son avion : le Pélican, lent à se redresser, sort du virage un peu plus tôt */
    if (phase === 0 && reste < Math.max(2, tourne * (Math.abs(vu.roulis) / (mode === 'assiste' ? P.assiste.tauxRoulis * 1.1 : id === 'pelican' ? 9 : 14) + 0.75))) { phase = 1; t1 = t; }
    vol(vu, phase === 0 ? phi : Math.abs(reste) < 1.2 ? 0 : borne(reste * 1.3, -10, 10), gam, DT);
  });
  const l = r.trace;
  /* arrêté au cap : dans les ± 3° et ailes à peu près à plat pendant 3 s */
  let d = null;
  for (const q of l) { if (q.t > 5 && Math.abs(ecart(q.cap - but)) <= 3 && Math.abs(q.roulis) < 8) { if (d === null) d = q.t; if (q.t - d >= 3) { tFin = d; break; } } else d = null; }
  const ap = l.filter(q => q.t > t1);
  return { ok: tFin !== null && tFin - t1 < 12, temps: tFin === null ? NaN : tFin - 3, arret: tFin === null ? NaN : tFin - t1, depasse: t1 === null ? NaN : Math.max(0, ...ap.map(q => ecart(q.cap - but))), alt: Math.max(...l.map(q => Math.abs(q.y - 900))),
    fin: Math.abs(ecart(l[l.length - 1].cap - but)), casse: r.a.casse };
}

/* le vrai terrain : Cannes et Nice */
let MONDE = null;
function monde() {
  if (MONDE) return MONDE;
  const D = path.join(ROOT, 'data', 'cote-azur'), W = require(ROOT + '/js/sim/monde.js'), donnees = { monde: JSON.parse(fs.readFileSync(path.join(D, 'monde.json'), 'utf8')) };
  ['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'].forEach(n => { const b = fs.readFileSync(path.join(D, n + '.bin')); donnees[n] = O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); });
  const ph = W.physique(donnees);
  ph.reglerVent({ de: 330, force: 2, rafales: 1 });
  return (MONDE = { ph, pistes: donnees.monde.pistes });
}
/* finale de 3° depuis la mer : Cannes 35 pour les petits, Nice 04R pour les gros */
function approche(id, mode, chaine, graine, trace) {
  const P = V.AVIONS[id], M = monde(), gros = P.masse > 10000, p = M.pistes.find(q => q.id === (gros ? 'nice-04r' : 'cannes-17')), D = gros ? p.a : p.b, F = gros ? p.b : p.a;
  const lg = Math.hypot(F.x - D.x, F.z - D.z), ux = (F.x - D.x) / lg, uz = (F.z - D.z) / lg, cap = Math.atan2(ux, -uz) * DEG, loin = gros ? 4200 : 2300;
  const vise = id === 'zenith' ? 380 : id === 'comete' ? 300 : id === 'pelican' ? 180 : 110, hRep = V.preparer(id).hRepos, j = joueur(chaine, graine), cote0 = (j.H() - 0.5) * 160, vref = P.vitesses.vref;
  const a = V.creer(id, { x: D.x - ux * loin - uz * cote0, z: D.z - uz * loin + ux * cote0, y: D.y + hRep + (loin + vise) * Math.tan(3 * RAD), cap: cap + (j.H() - 0.5) * 8, vitesse: vref * 1.05, pente: -3, volets: 1, train: true, assistance: mode, graine });
  const m = { sol: M.ph.sol, vent: M.ph.vent, pistes: M.pistes }, c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: 1, train: true }, oeil = regard(), vol = pilotage(id, mode, j, 1), s = neuve();
  const hf = (id === 'zenith' ? 24 : id === 'comete' ? 14 : id === 'pelican' ? 8 : id === 'mistral' ? 5.5 : 4.5) * (mode === 'assiste' ? 0.85 : 1), lourd = P.masse > 50000 ? 2.2 : P.masse > 10000 ? 1.6 : 1;
  const r = { a, plan: [], axe: [], touche: null, t: 0 };
  let ig = a.gaz;
  for (let t = 0; t < 150; t += DT) {
    const vu = oeil(a, t), le = (vu.x - D.x) * ux + (vu.z - D.z) * uz, tr = -(vu.x - D.x) * uz + (vu.z - D.z) * ux, d = vise - le, hv = vu.y - hRep - D.y;
    const gC = d < 60 ? -2.5 : borne(-Math.atan2(hv, Math.max(30, d)) * DEG, -7, 1), versAxe = borne(-tr * (lourd > 2 ? 0.05 : 0.09), -18, 18) - ecart(vu.route - cap);
    let phi = borne(versAxe * 1.4, -22, 22); if (Math.abs(phi) < (mode === 'assiste' ? 2 : 0.5)) phi = 0;
    /* les gaz sont sous l'autre pouce */
    const ev = vref - a.vi; ig = borne(ig + ev * 0.012 * DT * (1 / lourd + 0.4), 0, 1); c.gaz = borne(ig + ev * 0.03 / lourd, 0, 1);
    if (vu.hauteur < hf) c.gaz = mode === 'assiste' ? 0 : Math.max(0, c.gaz * (vu.hauteur / hf) - 0.05);
    /* une fois les roues posées, il ne court pas après les petits rebonds : manche un peu arrière, ailes à plat */
    if (a.auSol || (r.touche && vu.hauteur < 1.2)) {
      c.gaz = 0; c.freins = a.auSol && a.vsol < (id === 'mistral' ? 30 : 999) ? 0.6 : 0; c.inverseurs = !!P.moteur.inverseur && a.vsol > 25;
      if (mode === 'assiste') j.vise(0, 0);
      else j.ordre(borne(-vu.roulis * 0.05, -0.4, 0.4), id === 'mistral' ? (a.vsol < 27 ? 0.45 : 0.12) : borne((Math.max(0, (vu.vsol / P.vitesses.vr - 0.8) * 20) - vu.tangage) * 0.04 - vu.q * 0.02, -0.3, 0.4));
      if (mode === 'realiste') c.lacet = borne(-(ecart(vu.cap - cap) + borne(tr * 1.2, -5, 5)) * 0.05 + vu.wy * 0.5, -1, 1); else c.lacet = 0;
      if (a.vsol < 1) break;
    } else {
      if (mode === 'assiste') vol(vu, vu.hauteur < hf ? 0 : phi, vu.hauteur < hf ? null : gC, DT);
      else {
        /* l'arrondi : il sait qu'il voit en retard et s'y prend un peu plus tôt */
        const hv = Math.max(0, vu.hauteur + vu.vz * 0.35), arrondi = vu.hauteur < hf * 1.4;
        let g = gC; if (arrondi) g = Math.max(gC, Math.atan2(-(0.45 + hv * (id === 'zenith' ? 0.18 : id === 'comete' ? 0.24 : 0.36)), vu.vsol) * DEG);
        vol(vu, vu.hauteur < hf ? borne(versAxe, -4, 4) : phi, g, DT, arrondi);
        c.lacet = vu.hauteur < (id === 'comete' || id === 'zenith' ? 6 : 2.2) ? borne(-ecart(vu.cap - cap) * 0.08, -1, 1) : 0;
      }
    }
    j.image(DT, s); c.roulis = s.roulis; c.tangage = s.tangage;
    V.pas(a, c, m, DT); r.t = t;
    const l2 = (a.x - D.x) * ux + (a.z - D.z) * uz, t2 = -(a.x - D.x) * uz + (a.z - D.z) * ux;
    if (!a.auSol && l2 > -1500 && l2 < -150) { r.plan.push(a.y - hRep - D.y - (vise - l2) * Math.tan(3 * RAD)); r.axe.push(t2); }
    if (trace && Math.round(t * 60) % 60 === 0) console.log('   ', f(t, 0), 'd', f(-l2, 0), 'axe', f(t2), 'h', f(a.hauteur), 'plan', f(a.y - hRep - D.y - (vise - l2) * Math.tan(3 * RAD)), 'pente', f(a.pente), 'roulis', f(a.roulis), 'vi', f(a.vi), 'ordres', f(c.roulis, 2), f(c.tangage, 2), 'gaz', f(c.gaz, 2));
    while (a.evenements.length) { const e = a.evenements.shift(); if (e.t === 'touche' && !r.touche) r.touche = { vz: e.vz, piste: e.piste, cote: t2, long: l2 }; else if (e.t === 'touche') r.touche.vz = Math.max(r.touche.vz, e.vz); }
    if (a.casse) break;
  }
  r.cause = a.casse; r.ok = !a.casse && !!r.touche && r.touche.piste === p.id && a.auSol && a.vsol < 2;
  r.ePlan = r.plan.length ? Math.sqrt(moy(r.plan.map(q => q * q))) : NaN; r.eAxe = r.axe.length ? Math.sqrt(moy(r.axe.map(q => q * q))) : NaN; r.effort = j.effort();
  return r;
}

/* ================================================================== 4. les vérifications */

const jerk = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (10 + u * (-15 + 6 * u));                      /* un geste de la main, sans à-coup */
/* un geste rejoué à travers le capteur : r(t), c(t) en degrés ; rend la suite des images */
function geste(o) {
  const H = hasard(o.graine || 1), n = I.creer({ reglages: o.reglages }), T = tenue(o.A === undefined ? 45 : o.A, 0, 0.5), s = neuve(), l = [], bruit = o.bruit === undefined ? 0.03 : o.bruit, trem = o.trem || 0;
  let tm = 0;
  for (let t = 0.003; t < o.T; t += 1 / (o.ecran || 60)) {
    while (tm <= t) {
      capteur(T(o.r(tm) + bruit * H.g() + trem * Math.sin(56.5 * tm), (o.c ? o.c(tm) : 0) + bruit * H.g() + trem * Math.sin(52 * tm + 1)), 90, E);
      n.mesure(Math.round(E.beta * 10) / 10, Math.round(E.gamma * 10) / 10, 90, tm);
      tm += (1 / (o.capteur || 60)) * (0.85 + 0.3 * H());
    }
    n.lire(t, s); l.push({ t, r: s.roulis, g: s.tangage, br: s.brut.roulis, bt: s.brut.assiette });
  }
  return l;
}
function retard(l, f0, t0, t1) {                                                        /* le décalage qui superpose le mieux la sortie et la vraie main */
  let mieux = 1e9, d0 = 0;
  for (let d = -0.03; d < 0.2; d += 0.001) { const e = moy(l.filter(p => p.t > t0 && p.t < t1 + 0.1).map(p => (p.br - f0(p.t - d)) ** 2)); if (e < mieux) { mieux = e; d0 = d; } }
  return d0 * 1000;
}

function geometrie() {
  console.log('--- Toutes les tenues ---');
  const mes = (A, tr, axe, image, r, c) => { const n = I.creer({}), T = tenue(A, tr, axe), s = neuve(); let t = pose(n, T, image, 0, 0.6); t = pose(n, T, image, t, 1.5, r, c); return n.lire(t, s); };
  let fuite = 0, erreur = 0, sens = true;
  for (let A = 0; A <= 100; A += 10) for (const image of [0, 90, 180, 270]) for (const tr of [-15, 0, 15]) {
    const a = mes(A, tr, 0.5, image, 20, 0), b = mes(A, tr, 0.5, image, 0, 12), c = mes(A, tr, 0.5, image, -18, -9);
    fuite = Math.max(fuite, Math.abs(a.brut.assiette), Math.abs(b.brut.roulis), Math.abs(a.tangage), Math.abs(b.roulis));
    erreur = Math.max(erreur, Math.abs(a.brut.roulis - 20), Math.abs(b.brut.assiette - 12), Math.abs(c.brut.roulis + 18), Math.abs(c.brut.assiette + 9));
    sens = sens && a.roulis > 0.4 && b.tangage > 0.4 && c.roulis < -0.4 && c.tangage < -0.3;
  }
  check('roulis et assiette indépendants : écran dressé, à plat, au-delà, de travers de ± 15°, quatre sens de l’image', fuite < 0.02 && erreur < 0.02, 'fuite ' + f(fuite, 4) + '°, erreur ' + f(erreur, 4) + '°');
  check('sens : volant à droite = roulis positif, haut ramené vers soi = nez qui monte', sens);
  let pire = 0; for (let A = 0; A <= 60; A += 15) for (const axe of [0, 1]) pire = Math.max(pire, Math.abs(mes(A, 0, axe, 90, 20, 0).brut.assiette));
  check('la main tourne autour d’un autre axe que prévu : l’avion ne cabre pas pour autant', pire < 2.2, 'au pire ' + f(pire) + '° d’assiette pour 20° de roulis');
  /* un tour complet, puis une bascule complète : jamais de saut */
  for (const [nom, q] of [['un tour complet de volant', t => [t, 0]], ['basculé de dressé à couché et retour', t => [0, 80 * Math.sin(t * RAD)]]]) for (const A of [0, 45, 90]) {
    const n = I.creer({}), T = tenue(A, 5, 0.5), s = neuve(); let t = pose(n, T, 90, 0, 1), m = 0, pr = 0, pg = 0, fini = true;
    for (let k = 0; k <= 720; k++, t += 1 / 60) { const [r, c] = q(k); capteur(T(r, c), 90, E); n.mesure(E.beta, E.gamma, 90, t); n.lire(t, s); m = Math.max(m, Math.abs(s.roulis - pr), Math.abs(s.tangage - pg)); pr = s.roulis; pg = s.tangage; fini = fini && Number.isFinite(s.roulis + s.tangage + s.brut.roulis + s.brut.assiette + s.brut.tenue); }
    if (!(m < 0.16) || !fini) check(nom + ', tenue ' + A + '° : pas de saut', false, 'pas ' + f(m, 3)); else if (A === 90) check(nom + ' : pas de saut, à aucune tenue', true, 'plus grand pas ' + f(m, 3));
  }
}

function filtre() {
  console.log('--- Le filtre ---');
  for (const [nom, amp, duree, cap, ecr, lim, dep] of [['geste vif (25° en 0,25 s)', 25, 0.25, 60, 60, 50, 1], ['geste vif, écran à 120 Hz', 25, 0.25, 60, 120, 50, 1.2], ['geste vif, capteur ralenti à 30 Hz', 25, 0.25, 30, 60, 50, 3], ['petit geste (5° en 0,3 s)', 5, 0.3, 60, 60, 50, 0.3], ['geste lent (15° en 1,5 s)', 15, 1.5, 60, 60, 50, 0.3]]) {
    const r = [], d = [];
    for (let g = 1; g <= 8; g++) { const t0 = 1 + g * 0.0013, q = t => amp * jerk((t - t0) / duree), l = geste({ T: 1.5 + duree, r: q, graine: g, capteur: cap, ecran: ecr, trem: 0.05 }); r.push(retard(l, q, t0, t0 + duree)); d.push(Math.max(...l.map(p => p.br)) - amp); }
    check(nom + ' : moins de 50 ms entre la main et l’ordre', Math.max(...r) < lim && Math.max(...d) < dep, f(moy(r), 0) + ' ms, au pire ' + f(Math.max(...r), 0) + ' ; dépasse de ' + f(moy(d), 2) + '°');
  }
  for (const [nom, r, c, trem] of [['au neutre', 0, 0, 0.1], ['tenu à 16° et 8°, capteur seul', 16, 8, 0], ['tenu à 16° et 8°, main qui tremble de 0,1° à 9 Hz', 16, 8, 0.1]]) {
    const e = [], v = [];
    for (let g = 1; g <= 5; g++) { const l = geste({ T: 9, r: t => r * jerk(t - 1), c: t => c * jerk(t - 1), graine: g, trem }).filter(p => p.t > 4); for (const k of ['r', 'g']) { const m = moy(l.map(p => p[k])); (k === 'r' ? e : v).push(Math.sqrt(moy(l.map(p => (p[k] - m) ** 2))) * 100); } }
    check('repos ' + nom + ' : tremblement sous 0,3 % de la course', Math.max(...e, ...v) < 0.3, 'roulis ' + f(moy(e), 3) + ' %, tangage ' + f(moy(v), 3) + ' %');
  }
  /* image à 120 Hz, capteur à 60 : l'ordre avance à chaque image, sans palier */
  const l = geste({ T: 2.2, r: t => t < 1 ? 0 : 20 * jerk((t - 1) / 0.8), ecran: 120, bruit: 0.01 }).filter(p => p.t > 1.25 && p.t < 1.55), pas = l.slice(1).map((p, i) => p.br - l[i].br);
  check('écran à 120 Hz, capteur à 60 : l’ordre avance à chaque image, sans palier', Math.min(...pas) > 0.4 * moy(pas), 'pas de ' + f(Math.min(...pas), 2) + ' à ' + f(Math.max(...pas), 2) + '°');
}

function courbes() {
  console.log('--- La courbe ---');
  let marche = 0, coin = 0, croit = true, impair = true, inverse = 0, demi = {};
  for (const id in I.PROFILS) for (const mode of ['assiste', 'realiste']) {
    const P = I.PROFILS[id][mode];
    for (const [z, k] of [[1.5 / P.roulis, P.kr], [1.2 / P.tangage, P.kt]]) {
      let a = 0, d = 0;
      for (let x = 0; x <= 1.3; x += 0.001) { const y = I._reponse(x, z, k); marche = Math.max(marche, Math.abs(y - a)); if (x > 0.002 && x < 0.99) coin = Math.max(coin, Math.abs(y - a - d)); croit = croit && y >= a - 1e-12; impair = impair && Math.abs(I._reponse(-x, z, k) + y) < 1e-12; d = y - a; a = y; }
      croit = croit && Math.abs(a - 1) < 1e-9 && I._reponse(z * 0.99, z, k) === 0;
    }
    const n = I.creer({ reglages: { avion: id, assistance: mode } }), T = tenue(40, 0, 0.5), s = neuve();
    for (const v of [0.05, 0.3, -0.5, 0.8]) { const m = I.creer({ reglages: { avion: id, assistance: mode } }); let t = pose(m, T, 90, 0, 0.6); t = pose(m, T, 90, t, 1.2, n.degres(v, 'roulis'), n.degres(-v, 'tangage')); m.lire(t, s); inverse = Math.max(inverse, Math.abs(s.roulis - v), Math.abs(s.tangage + v)); }
    if (mode === 'assiste' && V.AVIONS[id]) demi[id] = I._reponse(0.5, 1.5 / P.roulis, P.kr) * V.AVIONS[id].assiste.inclinaison;
  }
  check('zone morte sans marche ni coin, réponse croissante, symétrique, pleine au bout', marche < 0.004 && coin < 2e-4 && croit && impair, 'plus grand pas ' + f(marche, 4) + ' pour un millième de course');
  check('degres() est bien l’inverse de la courbe', inverse < 0.004, 'écart ' + f(inverse, 4));
  check('assisté, à demi-course : l’avion penche déjà franchement', Object.values(demi).every(x => x > 15 && x < 32), Object.keys(demi).map(k => k + ' ' + f(demi[k], 0) + '°').join(', '));
  const n = I.creer({}), a = n.degres(1, 'roulis'); n.regler({ sensibilite: 1.6 }); const b = n.degres(1, 'roulis'); n.regler({ roulisMax: 40, sensibilite: 1 });
  check('sensibilité et course réglables', Math.abs(a / b - 1.6) < 1e-6 && Math.abs(n.degres(1, 'roulis') - 40) < 1e-6);
  const T = tenue(40, 0, 0.5), s = neuve(), m = I.creer({ reglages: { inverse: true } }); let t = pose(m, T, 90, 0, 0.6); t = pose(m, T, 90, t, 1, 10, 8); m.lire(t, s);
  check('« inverse » ne retourne que le tangage', s.tangage < -0.2 && s.roulis > 0.2);
  const v = I.creer({ type: 'voiture' }); t = pose(v, T, 90, 0, 0.6); t = pose(v, T, 90, t, 1, 20, 10); v.lire(t, s);
  check('voiture : le téléphone est un volant, le tangage reste à zéro', s.direction > 0.3 && s.direction === s.roulis && s.tangage === 0, 'direction ' + f(s.direction, 2));
  { // une image longue (chargement, ramasse-miettes) pendant qu’on braque, puis une vraie pause
    const d0 = s.direction; for (const u = t; t < u + 1.4; t += 1 / 60) { capteur(T(20, 10), 90, E); v.mesure(E.beta, E.gamma, 90, t); } v.lire(t, s); check('voiture : une image d’une seconde et demie ne prend pas le braquage pour « tout droit »', Math.abs(s.direction - d0) < 0.05, f(s.direction, 2) + ' au lieu de ' + f(d0, 2));
    v.reprendre(); t = pose(v, T, 90, t, 1.2, 20, 10); v.lire(t, s); check('voiture : après une pause, le neutre se reprend là où sont les mains', Math.abs(s.direction) < 0.05, f(s.direction, 2)); }
}

/* manche tenu à x pendant deux secondes, en « réaliste » : la plus grande vitesse du nez (°/s) ; lent : en approche */
function depart(id, x, lent) {
  const P = V.AVIONS[id], vol = lent && P.crans.length > 1 ? 1 : 0, a = V.creer(id, { y: 900, vitesse: lent ? P.vitesses.vref * 1.08 : P.vitesses.croisiere * 0.85, volets: vol, train: lent, assistance: 'realiste', graine: 3 }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, volets: vol, train: lent }; let q = 0;
  for (let t = 0; t < 3; t += 1 / 60) { c.tangage = t < 1 ? 0 : x; V.pas(a, c, {}, 1 / 60); if (t > 1) q = Math.max(q, a.w.x * DEG); }
  return q;
}
/*
 * Le téléphone penché de tant de degrés, et tenu : à quelle vitesse le nez part-il ? Un joueur l'a trouvé « trop réactif au tangage, irréaliste » (25/12/2026) : à dix
 * degrés de téléphone, le nez de la Comète filait à 5 degrés par seconde ; un pilote de ligne n'en demande pas la moitié. Trois à six degrés doivent être une correction
 * fine, mais qui se sent ; dix à quinze, une manœuvre ordinaire ; le bout de la course demande tout ce que l'avion sait faire.
 */
function nezAuTelephone() {
  console.log('--- De la main au nez de l’avion ---');
  const V5 = { cigale: [0.5, 1.4, 1.6, 3.6, 3.6, 7.5], mistral: [0.35, 1.1, 1.1, 2.6, 2.7, 6], pelican: [0.3, 0.8, 1, 2.2, 2.3, 4.6], comete: [0.2, 0.6, 0.7, 1.5, 1.6, 3.3], zenith: [0.2, 0.5, 0.6, 1.3, 1.3, 2.8] };
  for (const id in V5) {
    const b = V5[id], ordre = d => { const n = I.creer({ reglages: { avion: id, assistance: 'realiste' } }), T = tenue(40, 0, 0.5), s = neuve(); let t = pose(n, T, 90, 0, 0.6); t = pose(n, T, 90, t, 1.2, 0, d); n.lire(t, s); return s.tangage; };
    const X = [5, 10, 15].map(ordre), l = [false, true].map(lent => X.map(x => depart(id, x, lent))), ok = l.every(q => q.every((v, i) => v >= b[2 * i] && v <= b[2 * i + 1]));
    check(V.AVIONS[id].nom + ' : 5, 10 et 15° de téléphone, une correction puis une manœuvre', ok && ordre(26) > 0.98, 'le nez part à ' + l.map((q, i) => q.map(v => f(v)).join(' ; ') + (i ? ' en approche' : ' en croisière')).join(', ') + ' (°/s)');
  }
  /* la course du téléphone, telle que la doc la dit : dix degrés demandent un tiers de la course (un sixième au Mistral), et « Terrain ! » sonne juste assez tôt pour ce geste-là.
     Les fourchettes ci-dessus vont du simple au double : l'ancienne course et l'ancienne courbe y passaient sans un mot */
  const dix = { cigale: 0.31, mistral: 0.16, pelican: 0.337, comete: 0.337, zenith: 0.369 }, faux = [], dits = [];
  for (const id in dix) { const n = I.creer({ reglages: { avion: id, assistance: 'realiste' } }), T = tenue(40, 0, 0.5), s = neuve(); let t = pose(n, T, 90, 0, 0.6); t = pose(n, T, 90, t, 1.2, 0, 10); n.lire(t, s); if (!(Math.abs(s.tangage / dix[id] - 1) < 0.06)) faux.push(V.AVIONS[id].nom); dits.push(V.AVIONS[id].nom + ' ' + f(s.tangage, 3)); }
  check('… et dix degrés demandent la même part de la course que le jour où l’alarme a été réglée', !faux.length, (faux.length ? 'changé : ' + faux.join(', ') + ' ; ' : '') + dits.join(', '));
  /* le doigt a sa propre courbe, douce au centre ; la loi de vol l'est aussi. Les deux ensemble, la mi-course ne faisait presque plus rien. Une seule courbe pour tous rendait le Mistral plus vif au doigt qu'avant la demande du joueur (6,4 °/s en approche) */
  const moitie = { cigale: [2.9, 3.7], mistral: [2.7, 3.8], pelican: [1.3, 4.2], comete: [0.9, 2.6], zenith: [0.7, 2.1] }, dit = [], non = [];
  for (const id in moitie) { const x = auDoigt('realiste', 0, 0.5, id).tangage, l = [false, true].map(lent => depart(id, x, lent)); if (!l.every(q => q > moitie[id][0] && q < moitie[id][1])) non.push(V.AVIONS[id].nom); dit.push(V.AVIONS[id].nom + ' ' + l.map(q => f(q)).join(' et ')); }
  check('au doigt, la mi-course est une vraie manœuvre', !non.length, (non.length ? 'hors de la fourchette : ' + non.join(', ') + ' ; ' : '') + dit.join(', ') + ' °/s');
  /* la manette de jeu gardait l'ancienne courbe par-dessus la loi déjà douce : à la mi-course, elle était deux fois plus molle que le doigt */
  const parts = Object.keys(moitie).map(id => [id, auDoigt('realiste', 0, 0.5, id, true).tangage / auDoigt('realiste', 0, 0.5, id).tangage]);
  check('à la manette de jeu, la mi-course vaut celle du doigt', parts.every(q => Math.abs(q[1] - 1) < 0.15) && auDoigt('realiste', 0, 1, 'comete', true).tangage > 0.98, parts.map(q => V.AVIONS[q[0]].nom + ' ' + Math.round(q[1] * 100) + ' %').join(', '));
  const a = auDoigt('assiste', 0.5, 0.5), r = auDoigt('realiste', 0.5, 0.5), a2 = auDoigt('assiste', 0.5, 0.5, 'comete', true), r2 = auDoigt('realiste', 0.5, 0.5, 'comete', true);
  check('… le roulis et l’« assisté » gardent leur courbe', a.tangage === a.roulis && r.roulis === a.roulis && r.tangage > 1.3 * a.tangage && a2.tangage === a2.roulis && r2.roulis === a2.roulis, 'mi-course : ' + f(a.tangage, 2) + ', et ' + f(r.tangage, 2) + ' en tangage « réaliste »');
  const rend = (mode, y) => {
    const a = V.creer('comete', { y: 2000, assistance: mode, graine: 3 }), p = PA.creer('comete', { manche: 'doigt', pistes: [] }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz }, m = { sol: () => ({ y: 0, nx: 0, ny: 1, nz: 0, type: 'terre' }), hauteur: () => 0 }, x = auDoigt(mode, 0, y).tangage; p.engager(true, a);
    for (let t = 0; t < 3; t += 1 / 60) { c.tangage = t > 1 ? x : 0; c.roulis = c.lacet = 0; p.joueur(c.tangage, 0, 0, null, 1 / 60); p.pas(a, m, 1 / 60, c); V.pas(a, c, m, 1 / 60); }
    return !p.etat.engage;
  };
  check('au doigt, reprendre la main au pilote automatique demande le même geste dans les deux modes', ['assiste', 'realiste'].every(m => !rend(m, 0.5) && rend(m, 0.8)), 'pas à la mi-course, oui aux quatre cinquièmes');
  /* au téléphone, « réaliste » : quinze degrés sont une manœuvre ordinaire, d’un geste d’une demi-seconde ils ne coupent pas le pilote ; vingt-deux, oui */
  const coupe = (id, n) => {
    const pr = I.PROFILS[id].realiste, a = V.creer(id, { y: 2000, assistance: 'realiste', graine: 3 }), p = PA.creer(id, { pistes: [] }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz }, m = { sol: () => ({ y: 0, nx: 0, ny: 1, nz: 0, type: 'terre' }), hauteur: () => 0 }; p.engager(true, a);
    for (let t = 0; t < 3; t += 1 / 60) { const u = Math.max(0, Math.min(1, (t - 1) / 0.5)); c.tangage = I._reponse(n * u * u * (3 - 2 * u) / pr.tangage, 1.2 / pr.tangage, pr.kt); c.roulis = c.lacet = 0; p.joueur(c.tangage, 0, 0, null, 1 / 60); p.pas(a, m, 1 / 60, c); V.pas(a, c, m, 1 / 60); }
    return !p.etat.engage;
  }, tous = Object.keys(V.AVIONS), fin = tous.filter(id => coupe(id, 15.5) || !coupe(id, 22));
  check('au téléphone, quinze degrés francs ne coupent pas le pilote automatique, vingt-deux si (« réaliste »)', !fin.length, fin.join(', ') || undefined);
}
/* une page de papier, juste assez pour poser un doigt sur le manche de js/sim/commandes.js, ou y brancher une manette. x, y : part de la course ; rend l'ordre reçu par l'avion */
function auDoigt(mode, x, y, avion, manette) {
  const G = globalThis, garde = ['document', 'navigator', 'addEventListener', 'removeEventListener'].map(k => [k, Object.getOwnPropertyDescriptor(G, k)]), met = (k, v) => Object.defineProperty(G, k, { value: v, configurable: true, writable: true }), zones = [], rien = () => {};
  const noeud = () => {
    const e = { style: { setProperty: rien }, className: '', ecoutes: {}, classList: { add: rien, remove: rien, toggle: rien }, addEventListener: (t, g) => { e.ecoutes[t] = g; }, appendChild: q => { zones.push(q); return q; }, querySelector: () => noeud() };
    ['setAttribute', 'removeAttribute', 'removeEventListener', 'removeChild', 'remove', 'setPointerCapture'].forEach(k => { e[k] = rien; });
    return new Proxy(e, { get: (o, k) => k === 'firstChild' || k === 'lastChild' ? noeud() : o[k] });
  };
  met('document', { createElement: noeud, head: noeud(), body: noeud(), getElementById: () => null }); met('addEventListener', rien); met('removeEventListener', rien); met('navigator', { getGamepads: () => manette ? [{ connected: true, axes: [x, y], buttons: [] }] : [] });
  try {
    const c = C.creer({ ecran: { el: noeud(), l: 900, h: 420, marges: { g: 0, d: 0, h: 0, b: 0 }, point: e => e, surTaille: () => rien }, type: 'avion', reglages: { assistance: mode, avion } }), doigt = (X, Y) => ({ pointerId: 1, x: X, y: Y, preventDefault: rien, stopPropagation: rien });
    if (!manette) { const z = zones.find(q => q.className === 'sim-zone').ecoutes; z.pointerdown(doigt(100, 200)); z.pointermove(doigt(100 + 62 * x, 200 + 62 * y)); }
    let s; for (let i = 0; i < 60; i++) s = c.lire(1 / 60); s = { tangage: s.tangage, roulis: s.roulis }; c.detruire(); return s;
  } finally { garde.forEach(([k, v]) => { if (v) Object.defineProperty(G, k, v); else delete G[k]; }); }
}

function robustesse() {
  console.log('--- Capteur capricieux, pause, rotation de l’image ---');
  const T = tenue(40, 4, 0.5), s = neuve();
  let n = I.creer({});
  n.lire(0, s); check('avant la première mesure : ordres à zéro, capteur donné pour muet', s.roulis === 0 && s.tangage === 0 && !s.vivant && !s.centre);
  let refuse = true; for (const [b, g] of [[null, null], [NaN, 3], [undefined, undefined], [12, null], ['12', '3'], [Infinity, 0]]) refuse = refuse && n.mesure(b, g, 90, 0.01) === false;
  n.lire(0.02, s); check('valeurs nulles, absentes ou folles : ignorées', refuse && !s.vivant && s.roulis === 0);
  check('centrer() sans capteur : refuse, et prendra le neutre dès la première main calme', n.centrer() === false);
  let t = pose(n, T, 90, 0.05, 0.5); n.lire(t, s); check('le neutre se prend tout seul en moins d’une demi-seconde', s.centre && s.vivant && Math.abs(s.brut.roulis) < 0.1);

  /* suite d'images où l'on surveille le plus grand pas de l'ordre */
  const film = (n, t, duree, main, image, o) => {
    let pr = null, pg = 0, saut = 0, fini = true; o = o || {}; n.lire(t, s); pr = s.roulis; pg = s.tangage;
    for (const fin = t + duree; t < fin;) { t += 1 / 60; const q = main(t); if (q) { capteur(T(q[0], q[1]), image, E); n.mesure(E.beta, E.gamma, o.angle === undefined ? image : o.angle, t); } n.lire(t, s); saut = Math.max(saut, Math.abs(s.roulis - pr), Math.abs(s.tangage - pg)); pr = s.roulis; pg = s.tangage; fini = fini && Number.isFinite(pr + pg); }
    return { t, saut, fini };
  };
  let r = film(n, t, 1, () => [18, 8], 90); const plein = s.roulis; t = r.t;
  r = film(n, t, 0.25, () => null, 90); check('un trou d’un quart de seconde : l’ordre tient', Math.abs(s.roulis - plein) < 0.02, f(s.roulis, 2) + ' au lieu de ' + f(plein, 2)); t = r.t;
  r = film(n, t, 1.2, () => null, 90); check('capteur perdu : l’ordre s’efface en douceur, l’avion n’est pas abandonné en virage', s.roulis === 0 && s.tangage === 0 && !s.vivant && r.saut < 0.08, 'plus grand pas ' + f(r.saut, 3)); t = r.t;
  r = film(n, t, 1, () => [18, 8], 90); check('capteur revenu : l’ordre revient de même', Math.abs(s.roulis - plein) < 0.02 && s.vivant && r.saut < 0.12, 'plus grand pas ' + f(r.saut, 3)); t = r.t;
  { /* une mesure aberrante isolée */
    capteur(T(-120, 0), 90, E); const ok = n.mesure(E.beta, E.gamma, 90, t + 0.016); n.lire(t + 0.017, s); check('une mesure aberrante isolée est écartée', ok === false && Math.abs(s.roulis - plein) < 0.03); t += 0.02; }
  { /* image longue : quatre mesures livrées d'un bloc */
    const m = I.creer({}); let u = pose(m, T, 90, 0, 0.6), pas = 0, p = 0; for (let k = 0; k < 30; k++) { for (let i = 0; i < 4; i++) { capteur(T(12 * jerk((u + i / 60 - 0.8) / 0.7), 0), 90, E); m.mesure(E.beta, E.gamma, 90, u + 4 / 60); } u += 4 / 60; m.lire(u, s); pas = Math.max(pas, Math.abs(s.roulis - p)); p = s.roulis; }
    check('mesures livrées par paquets de quatre : ordre juste, sans pic', Math.abs(s.brut.roulis - 12) < 0.1 && pas < 0.2, f(s.brut.roulis, 2) + '° pour 12, plus grand pas ' + f(pas, 2)); }

  /* pause : le téléphone est posé, repris autrement */
  { const m = I.creer({}), T2 = tenue(75, -8, 0.5); let u = pose(m, T, 90, 0, 0.6); u = pose(m, T, 90, u, 0.6, 15, 0); m.lire(u, s); const avant = s.roulis; u += 40; let p = avant, saut = 0, tC = null;
    for (const d = u; u < d + 1.2; u += 1 / 60) { capteur(T2(0, 0), 90, E); m.mesure(E.beta, E.gamma, 90, u); m.lire(u, s); saut = Math.max(saut, Math.abs(s.roulis - p)); p = s.roulis; if (tC === null && s.centre) tC = u - d; }
    check('reprise après une pause dans une autre position : nouveau neutre, sans à-coup', Math.abs(s.roulis) < 1e-6 && Math.abs(s.tangage) < 1e-6 && saut < 0.08 && tC < 0.4, 'neutre repris en ' + f(tC, 2) + ' s, plus grand pas ' + f(saut, 3)); }

  /* une image en retard (chargement, accroc) n'est pas une pause : en virage, le neutre ne doit pas bouger */
  for (const [trou, livrees] of [[0.6, true], [1.2, true], [2.2, true], [1.2, false], [2.2, false]]) {
    const m = I.creer({}); let u = pose(m, T, 90, 0, 0.6); u = pose(m, T, 90, u, 0.8, 20, 0); m.lire(u, s); const avant = s.roulis; let creux = avant, tenu = true;
    if (livrees) { for (const d = u + trou; u < d;) { u += 1 / 60; capteur(T(20, 0), 90, E); m.mesure(E.beta, E.gamma, 90, u); } } else u += trou;      /* les mesures du trou : arrivées avant l'image, ou perdues */
    m.lire(u, s); for (const d = u; u < d + 0.6; u += 1 / 60) { creux = Math.min(creux, s.roulis); tenu = tenu && s.centre; capteur(T(20, 0), 90, E); m.mesure(E.beta, E.gamma, 90, u); m.lire(u, s); }
    const apres = s.roulis; u = pose(m, T, 90, u, 0.8); m.lire(u, s);
    check('image en retard de ' + f(trou, 1) + ' s en plein virage' + (livrees ? '' : ', mesures perdues') + ' : même ordre après, zéro une fois redressé', tenu && avant > 0.3 && Math.abs(apres - avant) < 0.01 && creux > 0.8 * avant && Math.abs(s.roulis) < 0.01, { avant: f(avant, 2), creux: f(creux, 2), apres: f(apres, 2), droit: f(s.roulis, 2) });
  }
  { /* un téléphone qui rame : une mesure par image, deux à huit images par seconde */
    const r = [2, 3, 5, 8].map(ips => { const m = I.creer({}); let u = 0, tC = null; for (; u < 8 && tC === null; u += 1 / ips) { capteur(T(0, 0), 90, E); m.mesure(E.beta, E.gamma, 90, u); m.lire(u, s); if (s.centre) tC = u; } for (const d = u; u < d + 3; u += 1 / ips) { capteur(T(20, 0), 90, E); m.mesure(E.beta, E.gamma, 90, u); m.lire(u, s); } return { ips, tC, ordre: +f(s.roulis, 2) }; });
    check('un téléphone qui rame : le neutre se prend quand même, en moins de 2,6 s, et l’ordre suit la main', r.every(q => q.tC !== null && q.tC < 2.6 && q.ordre > 0.3), r.map(q => q.ips + ' images par seconde : ' + f(q.tC, 1) + ' s, ordre ' + q.ordre).join(' ; ')); }
  { /* une vraie pause, même courte : le jeu le dit, et la nouvelle tenue devient le neutre */
    const m = I.creer({}); let u = pose(m, T, 90, 0, 0.6); u = pose(m, T, 90, u, 0.5, 14, 6); m.lire(u, s); const avant = s.roulis; m.reprendre(); u = pose(m, T, 90, u + 0.3, 0.6, 14, 6); m.lire(u, s);
    check('reprendre() : la tenue du retour devient le neutre, même après une pause très courte', avant > 0.15 && s.centre && Math.abs(s.roulis) < 0.01 && Math.abs(s.tangage) < 0.01, f(s.roulis, 2)); }

  /* l'image tourne d'un quart de tour en plein virage, puis revient (contre-rotation en retard d'un instant) */
  { const m = I.creer({}); let u = pose(m, T, 90, 0, 0.6); u = pose(m, T, 90, u, 0.6, 16, 5); m.lire(u, s); const v = s.roulis; r = film(m, u, 0.3, () => [16, 5], 90, { angle: 0 }); const a = s.roulis; u = r.t; const r2 = film(m, u, 0.6, () => [16, 5], 90);
    check('le système tourne la page en plein virage : l’ordre ne bronche pas le temps que l’image soit redressée', Math.abs(a - v) < 0.01 && Math.max(r.saut, r2.saut) < 0.01, 'plus grand pas ' + f(Math.max(r.saut, r2.saut), 4)); }
  { const m = I.creer({}); let u = pose(m, T, 90, 0, 0.6); u = pose(m, T, 90, u, 0.5, 14, 0); r = film(m, u, 2, () => [14, 0], 90, { angle: 0 });
    check('l’image reste tournée d’un quart de tour (contre-rotation non branchée) : pas de saut non plus', r.saut < 0.1 && r.fini, 'plus grand pas ' + f(r.saut, 3)); }
  { /* téléphone retourné en une seconde, en passant par l'horizontale ; la page suit un peu après */
    const m = I.creer({}); let u = pose(m, T, 90, 0, 0.6), saut = 0, p = 0; const v = i => { capteur(T(0, 0), i, E); return I._haut(E.beta, E.gamma, {}); }, v1 = v(90), v2 = v(270); u = pose(m, T, 90, u, 0.5);
    for (const d = u; u < d + 2; u += 1 / 60) { const k = jerk((u - d) / 1), x = v1.x + (v2.x - v1.x) * k, y = v1.y + (v2.y - v1.y) * k, z = v1.z + (v2.z - v1.z) * k, l = Math.hypot(x, y, z); capteur([x / l, y / l, z / l], 0, E); m.mesure(E.beta, E.gamma, u > d + 0.9 ? 270 : 90, u); m.lire(u, s); saut = Math.max(saut, Math.abs(s.roulis - p)); p = s.roulis; }
    u = pose(m, T, 270, u, 0.8, 15, 0); m.lire(u, s); check('téléphone retourné dans l’autre paysage : le volant reste dans le bon sens', s.roulis > 0.3 && Math.abs(s.brut.roulis - 15) < 1 && saut < 0.2, 'ordre ' + f(s.roulis, 2) + ', plus grand pas ' + f(saut, 2)); }
  { /* neutre : jamais pris téléphone debout */
    const m = I.creer({}); const deb = { beta: 60, gamma: 0 }; let u = 0; for (; u < 1.2; u += 1 / 60) { m.mesure(deb.beta, deb.gamma, 90, u); m.lire(u, s); } const debout = s.centre; u = pose(m, T, 90, u, 1); m.lire(u, s);
    check('téléphone encore debout : le neutre attend le paysage', !debout && s.centre && Math.abs(s.brut.roulis) < 0.2 && s.roulis === 0); }
  { /* tenu debout comme on le tient d'ordinaire, puis tourné, tôt ou tard, vite ou lentement : rien ne penche */
    let pire = 0, muet = 0, tot = 0, n = 0, lent = 0;
    for (const type of ['avion', 'voiture']) for (const A of [25, 40, 55, 80]) for (const tard of [0.4, 2, 8]) for (const geste of [0.3, 0.8, 1.5, 2.5]) for (const sens of [90, 270]) {
      const m = I.creer({ type }), a = [sens === 90 ? -Math.sin(A * RAD) : Math.sin(A * RAD), 0, Math.cos(A * RAD)], b = [0, Math.cos(0.8), Math.sin(0.8)]; let u = 0, t = -1; n++;
      for (; u < tard + geste + 2.5; u += 1 / 60) { const q = jerk((u - tard) / geste), v = a.map((x, i) => x * (1 - q) + b[i] * q), l = Math.hypot(v[0], v[1], v[2]); capteur(v.map(x => x / l), sens, E); m.mesure(E.beta, E.gamma, sens, u); m.lire(u, s); if (s.centre && t < 0) t = u; }
      if (t < 0) muet++; else if (t < tard + 0.1) tot++; lent = Math.max(lent, t - tard - geste); pire = Math.max(pire, Math.abs(s.roulis), Math.abs(s.tangage));
    }
    check('téléphone tenu debout, tourné tôt ou tard, vite ou lentement : ' + n + ' départs, et rien ne penche', !muet && !tot && pire < 0.05 && lent < 1.6, 'plus grand ordre ' + f(pire, 3) + ', neutre ' + f(lent, 2) + ' s après le geste au plus tard'); }
  { /* couché sur le côté : on laisse le temps de se redresser, puis cette tenue devient la bonne ; un peu de travers, c'est tout de suite */
    const quand = tr => { const m = I.creer({}), P = tenue(50, tr, 0.5); let u = 0; for (; u < 8; u += 1 / 60) { capteur(P(0, 0), 90, E); m.mesure(E.beta, E.gamma, 90, u); m.lire(u, s); if (s.centre) break; } u = pose(m, P, 90, u, 1, 12, 0); m.lire(u, s); return [u - 1, s.roulis]; }, d = quand(40), g = quand(-40), p = quand(20);
    check('joué de travers de 40° : neutre au bout de cinq secondes, et le volant répond ; de travers de 20° : tout de suite', d[0] > 4.5 && d[0] < 5.6 && Math.abs(g[0] - d[0]) < 0.1 && p[0] < 0.35 && Math.min(d[1], g[1], p[1]) > 0.15, [d, g, p].map(q => f(q[0], 2) + ' s, ordre ' + f(q[1], 2)).join(' ; ')); }
  { /* la main bouge pendant « Centrer » */
    const m = I.creer({}); let u = pose(m, T, 90, 0, 0.6); u = pose(m, T, 90, u, 0.6, 9, 6); m.lire(u, s); const v = s.roulis; m.centrer(); r = film(m, u, 0.6, () => [9, 6], 90); check('« Centrer » : la tenue du moment devient le neutre, en glissant', v > 0.1 && s.roulis === 0 && s.tangage === 0 && r.saut < 0.06, 'de ' + f(v, 2) + ' à 0, plus grand pas ' + f(r.saut, 3)); }
  { /* n'importe quoi, longtemps */
    const H = hasard(77), m = I.creer({}); let u = 0, fini = true, hors = false; for (let k = 0; k < 40000; k++) { u += H() < 0.01 ? H() * 3 : H() * 0.03; if (H() < 0.9) m.mesure(H() < 0.02 ? null : (H() - 0.5) * 360, (H() - 0.5) * 180, [0, 90, 180, 270, -90, null, 45][Math.floor(H() * 7)], H() < 0.02 ? u - H() * 2 : u); if (H() < 0.01) m.centrer(); m.lire(u, s); fini = fini && Number.isFinite(s.roulis + s.tangage + s.brut.roulis + s.brut.assiette + s.brut.tenue); hors = hors || Math.abs(s.roulis) > 1 || Math.abs(s.tangage) > 1; }
    check('quarante mille mesures au hasard : toujours un ordre fini, entre −1 et 1', fini && !hors); }
}

/* ce que fait vraiment une main : poser le téléphone, ou le retourner pour le donner à quelqu'un */
function poseEtRetour() {
  console.log('--- Téléphone posé, téléphone retourné ---');
  const s = neuve(), H = hasard(5);
  /* joue une main de t à t + duree : l'écran couché de A degrés (90 : à plat sur la table), roulis r ; rend l'instant où il est dit posé */
  const joue = (n, t, duree, tenue_, image, bruit) => {
    let pose_ = null, pire = 0; const d = t;
    for (; t < d + duree; t += 1 / 60) { const q = tenue_(t - d), T = tenue(q[0], 0, 0.5); capteur(T(q[1] + bruit * H.g(), bruit * H.g()), typeof image === 'function' ? image(t - d) : image, E); n.mesure(E.beta, E.gamma, typeof image === 'function' ? image(t - d) : image, t); n.lire(t, s); if (pose_ === null && n.pose()) pose_ = t - d; pire = Math.max(pire, Math.abs(s.roulis), Math.abs(s.tangage)); }
    return { t, pose: pose_, pire };
  };
  const main = u => [45 + 1.1 * Math.sin(2.1 * u), 1.4 * Math.sin(1.3 * u)];
  let n = I.creer({}), r = joue(n, 0, 3, main, 90, 0.1); const enMain = r.pose;
  r = joue(n, r.t, 4, u => [45 + 45 * jerk(u / 0.6), 0], 90, 0.05);
  check('téléphone posé à plat en plein vol : reconnu une à trois secondes plus tard', enMain === null && r.pose > 1 && r.pose < 3, r.pose === null ? 'jamais' : f(r.pose, 1) + ' s');
  r = joue(n, r.t, 1, u => [90 - 45 * jerk(u / 0.4), 0], 90, 0.05); check('… et oublié dès qu’on le reprend', !n.pose());
  /* ce qui n'est pas « posé » : pousser à fond en tremblant un peu, jouer couché, jouer sur une table dès le départ */
  n = I.creer({}); r = joue(n, 0, 2, main, 90, 0.1); r = joue(n, r.t, 6, u => [45 + 40 * jerk(u / 0.5) + 1.3 * Math.sin(2.6 * u), 1.2 * Math.sin(3.1 * u)], 90, 0.1); const pousse = r.pose;
  n = I.creer({}); r = joue(n, 0, 5, () => [90, 0], 90, 0.02); const table = r.pose;
  n = I.creer({}); r = joue(n, 0, 5, u => [105 + Math.sin(u), 0], 90, 0.1);
  check('jamais pour une main qui pousse à fond, ni pour qui joue couché ou sur une table', pousse === null && table === null && r.pose === null, [pousse, table, r.pose].join(' '));
  /* le demi-tour, en une seconde ; la page suit 0,6 s plus tard. Capteur qui tremble de 0,5° */
  n = I.creer({}); r = joue(n, 0, 2, main, 90, 0.2); let fini = 0, duree = 0;
  const T0 = r.t;
  { const V = i => { capteur(tenue(45, 0, 0.5)(0, 0), i, E); return I._haut(E.beta, E.gamma, {}); }, a = V(90), b = V(270); let t = T0;
    for (; t < T0 + 4; t += 1 / 60) { const u = t - T0, k = jerk(u / 0.5) * Math.PI, c = (a.x + b.x) / 2, e = (a.y + b.y) / 2, x = c + (a.x - c) * Math.cos(k) + 0.004 * H.g(), y = e + a.x * Math.sin(k) + 0.004 * H.g(), z = a.z + 0.004 * H.g(), l = Math.hypot(x, y, z);
      capteur([x / l, y / l, z / l], 0, E); n.mesure(E.beta, E.gamma, u < 1.1 ? 90 : 270, t); n.lire(t, s); const o = Math.max(Math.abs(s.roulis), Math.abs(s.tangage)); if (o > 0.25) { duree += 1 / 60; fini = u; } } }
  check('demi-tour du téléphone en vol : les ordres lus à l’envers s’effacent, au lieu de piquer plus d’une seconde', duree < 0.62 && fini < 0.7 && s.centre && Math.abs(s.roulis) < 0.05 && Math.abs(s.tangage) < 0.05, 'ordre franc pendant ' + f(duree, 2) + ' s, fini à ' + f(fini, 2) + ' s');
}

function rotation() {
  console.log('--- L’image reste fixe par rapport au téléphone ---');
  const P = { portrait: [390, 844, 0], gauche: [844, 390, 90], droite: [844, 390, 270] };
  /* l'angle et la taille arrivent rarement ensemble : ordre a = ensemble, b = angle d'abord, c = taille d'abord */
  const va = (o, q, t, ordre) => {
    const [W, H, a] = P[q], fin = t + 0.7, tA = ordre === 'c' ? t + 0.25 : t, tT = ordre === 'b' ? t + 0.25 : t, W0 = o.W || W, H0 = o.H || H, a0 = o._a === undefined ? a : o._a; let mauvais = false;
    for (; t < fin; t += 0.05) { o.page(t >= tT ? W : W0, t >= tT ? H : H0, t >= tA ? a : a0, t); if (o.tenu && o.image !== o._i) mauvais = true; }
    o._a = a; return { t, mauvais };
  };
  let ok = true, detail = [];
  for (const ordre of ['a', 'b', 'c']) for (const depart of ['gauche', 'droite']) {
    const o = I.orienteur(); let t = 0, r = va(o, 'portrait', t, 'a'); r = va(o, depart, r.t, ordre); o._i = o.image; const image = P[depart][2]; if (o.image !== image || o.css !== 0) { ok = false; detail.push('départ ' + depart + ordre + ' image ' + o.image); }
    o.tenir(true);
    for (const q of ['portrait', 'gauche', 'portrait', 'droite', 'portrait', 'droite', 'gauche']) {
      r = va(o, q, r.t, ordre); const css = (image - P[q][2] + 360) % 360;
      if (r.mauvais || o.image !== image || o.css !== css || o.l !== 844 || o.h !== 390 || o.enAttente) { ok = false; detail.push([ordre, depart, q, o.css, o.image, o.l].join(' ')); }
    }
    o.tenir(false); r = va(o, 'gauche', r.t, ordre); if (o.css !== 0 || o.image !== 90) { ok = false; detail.push('fin de vol'); }
  }
  check('portrait → paysage gauche → portrait → paysage droit, dans tous les ordres d’arrivée : image fixe en vol', ok, detail.join(' ; ') || 'css 0, 90, 180 et 270 selon la page');
  { const o = I.orienteur(); o.page(390, 844, 0, 0); const a = [o.css, o.image, o.l]; let c = false; for (let t = 0; t < 1; t += 0.05) c = o.gravite(1, 0, t) || c; const b = [o.css, o.image]; for (let t = 1; t < 2; t += 0.05) o.gravite(-1, 0, t);
    check('verrou de rotation allumé (page toujours debout) : l’image se met du côté où l’on tient le téléphone', a.join() === '90,90,844' && !c && b.join() === '90,90' && o.css === 270 && o.image === 270);
    o.tenir(true); let v = false; for (let t = 2; t < 2.9; t += 0.05) v = o.gravite(0.9, 0.1, t) || v; const avant = o.image; for (let t = 2.9; t < 4; t += 0.05) o.gravite(0.9, 0.1, t); check('en vol, elle ne se retourne que franchement à l’envers depuis plus d’une seconde', !v && avant === 270 && o.image === 90 && o.css === 90);
    let w = false; for (let t = 5; t < 9; t += 0.05) w = o.gravite(Math.cos(1.6 * Math.sin(3 * t)), Math.sin(1.6 * Math.sin(3 * t)), t) || w; check('… et jamais pendant qu’on tourne le volant de 90° dans tous les sens', !w && o.image === 90); }
  { const o = I.orienteur(); o.page(844, 390, null, 0); const a = o.css === 0 && o.image % 180 === 90; o.page(390, 844, null, 1); check('téléphone muet sur son angle : la forme de la page suffit', a && o.css === 90 && o.l === 844); }
  { let e = 0; for (const [q, tenu] of [['portrait', 0], ['gauche', 0], ['droite', 90], ['portrait', 270]]) { const o = I.orienteur(); if (tenu) { o.page(844, 390, tenu, 0); o.tenir(true); } const [W, H, a] = P[q]; o.page(W, H, a, 1);
      /* le coin de l'image, passé par la transformation CSS, doit revenir en (0, 0) */
      const g = o.css * RAD, m = /translate\(([\d.]+)(?:px)?, ?([\d.]+)(?:px)?\)/.exec(o.transform), tx = m ? +m[1] : 0, ty = m ? +m[2] : 0, x = 100, y = 40, X = tx + x * Math.cos(g) - y * Math.sin(g), Y = ty + x * Math.sin(g) + y * Math.cos(g), p = o.point(X, Y, {}); e = Math.max(e, Math.abs(p.x - x), Math.abs(p.y - y)); if (X < 0 || Y < 0 || X > W || Y > H) e = 99; }
    check('point() retrouve l’endroit touché, quelle que soit la rotation', e < 1e-6); }
}

async function telephone() {
  console.log('--- Branchement et autorisation ---');
  const G = globalThis, garde = {}; ['DeviceOrientationEvent', 'addEventListener', 'removeEventListener', 'screen', 'orientation', 'isSecureContext'].forEach(k => { garde[k] = Object.getOwnPropertyDescriptor(G, k); });
  const met = (k, v) => Object.defineProperty(G, k, { value: v, configurable: true, writable: true }), ecoutes = {};
  met('addEventListener', (t, g) => { (ecoutes[t] = ecoutes[t] || []).push(g); }); met('removeEventListener', (t, g) => { ecoutes[t] = (ecoutes[t] || []).filter(q => q !== g); });
  met('DeviceOrientationEvent', undefined); check('sans capteur : absent', !I.possible() && await I.demander() === 'absent' && I.raison === 'absent');
  let appels = 0; const doe = p => { const F = function () {}; F.requestPermission = () => { appels++; return p(); }; met('DeviceOrientationEvent', F); };
  doe(() => Promise.resolve('granted')); const p = I.demander(); check('iPhone : la question part dans le geste même, sans attendre', appels === 1); check('accord', await p === 'ok' && I.possible());
  doe(() => Promise.resolve('denied')); check('refus : retenu avec sa raison', await I.demander() === 'refuse' && I.raison === 'refus');
  doe(() => Promise.reject(new Error('NotAllowedError'))); check('hors d’un geste : pas de plantage, « refuse », raison « geste »', await I.demander() === 'refuse' && I.raison === 'geste');
  met('isSecureContext', false); check('page non sécurisée : absent', !I.possible()); met('isSecureContext', true);
  /* brancher : l'angle de la page et celui de l'image comptent */
  let h = 100; const n = I.creer({ horloge: () => h }), s = neuve(), ecran = { tourne: true }; met('screen', { orientation: { angle: 0 } });
  n.brancher(ecran); n.brancher(ecran); check('brancher() deux fois n’écoute qu’une fois', ecoutes.deviceorientation.length === 1);
  const envoie = (T, image, r, c, d) => { for (const fin = h + d; h < fin; h += 1 / 60) { capteur(T(r, c), image, E); ecoutes.deviceorientation.forEach(g => g({ beta: E.beta, gamma: E.gamma, timeStamp: 0 })); n.lire(12345, s); } };
  h += 1; n.lire(0, s); check('muet() : rien avant 1,2 s, vrai ensuite', !n.muet() && (h += 0.5, n.muet()));
  const T = tenue(50, 0, 0.5); envoie(T, 90, 0, 0, 0.6); envoie(T, 90, 15, 0, 0.6); check('image tournée en CSS (ecran.tourne) : pris en compte', s.vivant && !n.muet() && s.roulis > 0.3 && Math.abs(s.tangage) < 0.02, 'roulis ' + f(s.roulis, 2));
  ecran.angleImage = 90; ecran.tourne = false; envoie(T, 90, 15, 0, 0.6); check('ecran.angleImage prime dès qu’il existe', Math.abs(s.brut.roulis - 15) < 0.2);
  n.reprendre(); n.lire(12345, s); for (const fin = h + 3; h < fin; h += 1 / 60) { ecoutes.deviceorientation.forEach(g => g({ beta: 60, gamma: 0, timeStamp: 0 })); n.lire(12345, s); }
  const long = n.attend(); envoie(T, 90, 0, 0, 0.6); check('téléphone tenu debout trois secondes : attend() le dit, et se tait dès que le neutre est pris', long > 2.7 && long < 3.2 && s.centre && n.attend() === 0, f(long, 2) + ' s, puis ' + f(n.attend(), 2));
  met('screen', undefined); met('orientation', -90); check('vieil iOS : window.orientation suffit', I.angleEcran() === 270 && I.angleImage({}) === 270 && I.angleImage({ tourne: true }) === 360);
  n.debrancher(); check('debrancher() : plus rien n’écoute', ecoutes.deviceorientation.length === 0 && !n.branche());
  Object.keys(garde).forEach(k => { if (garde[k]) Object.defineProperty(G, k, garde[k]); else delete G[k]; });
}

function source() {
  console.log('--- Le fichier ---');
  const brut = fs.readFileSync(ROOT + '/js/sim/inclinaison.js', 'utf8'), code = brut.replace(/\/\*[\s\S]*?\*\//g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/\/\/.*$/gm, '');
  check('ES5 : ni flèche, ni let, ni const, ni gabarit, ni module', !/=>|\blet\s|\bconst\s|`|\bclass\s+\w+\s*\{|\bimport\s|\bexport\s/.test(code));
  const textes = (brut.replace(/\/\*[\s\S]*?\*\//g, '').match(/'(?:[^'\\\n]|\\.)*'/g) || []).filter(q => /[A-ZÀ-Ü«][a-zà-ü’]+ [a-zà-ü«]/.test(q) && !/[{}<]/.test(q));
  const mauvais = textes.filter(q => /\\'/.test(q) || /[^\\]?[ ][;:!?»]/.test(q.replace(/\\u00a0/g, '\u00a0')) || /«(?!\\u00a0)/.test(q));
  check(textes.length + ' textes affichés : apostrophes et espaces insécables à la française', textes.length > 15 && !mauvais.length, mauvais.join(' | ') || undefined);
}

/* combien de vols simulés par avion et par aide : assez pour que le verdict ne tienne pas à la chance */
const ESSAIS = 5, POSES = { assiste: 5, realiste: 20 };
/* id, aide, virages réussis sur ESSAIS, atterrissages réussis sur POSES : le minimum exigé. En réaliste, un joueur moyen doit pouvoir poser
   chaque avion au moins 17 fois sur 20, le Mistral (voltige, roulette de queue) compris. */
const EXIGE = [['cigale', 'assiste', 5, 5], ['mistral', 'assiste', 5, 5], ['pelican', 'assiste', 4, 5], ['comete', 'assiste', 4, 5], ['zenith', 'assiste', 4, 5], ['cigale', 'realiste', 5, 17], ['pelican', 'realiste', 5, 17], ['comete', 'realiste', 5, 17], ['zenith', 'realiste', 4, 17], ['mistral', 'realiste', 4, 17]];
function joueurs() {
  console.log('--- Des mains simulées pilotent le vrai modèle de vol (retard 200 ms, tremblement, dérive, demi-course) ---');
  for (const [id, mode, vm, am] of EXIGE) {
    const g = [...Array(ESSAIS).keys()].map(i => i + 1), p = g.map(q => palier(id, mode, chainePiece(id, mode), q)), v = g.map(q => virage(id, mode, chainePiece(id, mode), q)), a = [...Array(POSES[mode]).keys()].map(i => approche(id, mode, chainePiece(id, mode), i + 1)), ok = a.filter(q => q.ok), t = id + (mode === 'assiste' ? ', assisté' : ', réaliste');
    check(t + ' : palier tenu', p.every(q => !q.casse && q.altMoy < (mode === 'assiste' ? 5 : 9) && q.cap < 5), 'altitude à ± ' + f(moy(p.map(q => q.altMoy))) + ' m, cap à ' + f(moy(p.map(q => q.cap))) + '°, ailes à ' + f(moy(p.map(q => q.aile))) + '°');
    check(t + ' : virage de 90° arrêté au cap à ± 3°', v.filter(q => q.ok).length >= vm, v.filter(q => q.ok).length + '/' + ESSAIS + ', dépasse de ' + f(moy(v.map(q => q.depasse))) + '°, altitude à ' + f(moy(v.map(q => q.alt)), 0) + ' m');
    check(t + ' : descente à 3° et atterrissage à ' + (V.AVIONS[id].masse > 10000 ? 'Nice' : 'Cannes'), ok.length >= am, ok.length + '/' + POSES[mode] + (ok.length ? ', toucher à ' + f(moy(ok.map(q => q.touche.vz)), 2) + ' m/s et ' + f(moy(ok.map(q => Math.abs(q.touche.cote)))) + ' m de l’axe' : '') + ', plan à ± ' + f(moy(a.map(q => q.ePlan))) + ' m' + (ok.length < ESSAIS ? ' ; ' + [...new Set(a.filter(q => !q.ok).map(q => q.cause || 'hors piste'))].join(', ') : ''));
  }
  /* téléphone dressé à hauteur des yeux : beta et gamma soustraits deviennent fous dès qu'on cabre, le vecteur non. À plat, une limite que
     rien ne lève : la gravité ne voit pas un téléphone qu'on fait pivoter à plat comme une assiette, il faut le pencher (axe imposé ici). */
  const vole = fab => { const l = []; for (const A of [0, 3, 88]) for (let g = 1; g <= 3; g++) { AVEC = { A, axe: 0.5 }; l.push(virage('cigale', 'realiste', fab(), g)); AVEC = {}; } return l; }, bien = vole(() => chainePiece('cigale', 'realiste')), mal = vole(chaineNaive);
  check('téléphone dressé à hauteur des yeux ou à plat sur les genoux : même virage', bien.every(q => q.ok && !q.casse), bien.filter(q => q.ok).length + '/9 réussis ; un réglage naïf (angles soustraits) : ' + mal.filter(q => q.ok).length + '/9');
}
function comparaison() {
  const N = 20, g = [...Array(N).keys()].map(i => i + 1);
  for (const [id, mode] of EXIGE) for (const [nom, fab] of [['ce réglage', () => chainePiece(id, mode)], ['ébauche', chaineEbauche], ['naïf', chaineNaive]]) {
    const p = g.map(q => palier(id, mode, fab(), q)), v = g.map(q => virage(id, mode, fab(), q)), a = g.map(q => approche(id, mode, fab(), q)), ok = a.filter(q => q.ok);
    console.log((id + ' ' + mode).padEnd(18) + nom.padEnd(11) + ' palier ± ' + f(moy(p.map(q => q.altMoy))).padStart(5) + ' m, ailes ' + f(moy(p.map(q => q.aile))) + '° | virage ' + String(v.filter(q => q.ok).length).padStart(2) + '/' + N + ', dépasse ' + f(quantile(v.map(q => q.depasse || 0), 0.5)) + '° | posés ' + String(ok.length).padStart(2) + '/' + N + (ok.length ? ' à ' + f(moy(ok.map(q => q.touche.vz)), 2) + ' m/s' : ''));
  }
}

/* js/sim/ecran.js : ce que l'écran décide tout seul, sur ce même téléphone tenu à la main */
function ecran() {
  console.log('--- L’écran : netteté, mémoire, veille ---');
  const garde = global.localStorage, boite = {}; boite['gg-sim-mesure'] = JSON.stringify({ gpu: 'Apple GPU', memoire: 'eco', coupe: Date.now() }); boite['gg-sim-temoin'] = JSON.stringify({ gpu: 'Apple GPU', qualite: 'normale', quand: Date.now(), doute: true }); global.localStorage = { getItem: k => k in boite ? boite[k] : null, setItem: (k, v) => { boite[k] = String(v); }, removeItem: k => { delete boite[k]; } };
  const E = require('../js/sim/ecran.js');
  check('les chutes d’avant la version 67 sont oubliées : le téléphone retrouve sa belle image, en avion comme en voiture', !boite['gg-sim-mesure'] && !boite['gg-sim-temoin'] && !E._temoinTrouve('Apple GPU', Date.now()) && E.choisirImage('auto', 'Apple GPU', { hardwareConcurrency: 6 }, true).qualite === 'normale');
  /* un téléphone dont chaque image prend fn(netteté) millisecondes */
  const joue = (fn, sec) => { const g = new E._Regulateur(1, 2); let t = 0, chg = 0, flou = 0, lent = 0; while (t < sec * 1000) { const ms = fn(g.v); if (g.image(ms)) chg++; if (g.v < 1.7) flou += ms; if (!lent && g.lent >= 8) lent = t / 1000; t += ms; } return { v: g.v, chg, flou: flou / 1000, lent }; };
  let r = joue(() => 33.35, 1200); check('économie d’énergie (30 images par seconde, vingt minutes) : l’image reste nette, elle ne respire pas', r.chg <= 14 && r.flou < 15 && !r.lent, r.chg + ' changements, ' + f(r.flou, 0) + ' s floues');
  r = joue(() => 45, 600); check('processeur à la peine (45 ms) : dit en moins d’une minute, sans flouter pour rien', r.lent > 0 && r.lent < 60 && r.flou < 15, 'dit à ' + f(r.lent, 0) + ' s, ' + f(r.flou, 0) + ' s floues');
  r = joue(v => Math.max(16.7, 16 * v * v), 600); check('puce graphique modeste : la netteté descend jusqu’à la fluidité, et s’y tient', 16 * r.v * r.v < 20 && r.chg <= 14, 'netteté ' + f(r.v, 2) + ', ' + r.chg + ' changements');
  /* un écran qui compte ses tours, comme le vrai : tour, la durée d'un tour (33,3 ms sur un iPhone en économie d'énergie, ou qui chauffe) ; carte, ce que coûte une image selon la netteté ; saute, sa chance de manquer un tour, qui change
     toutes les quelques secondes ; strict, une image commencée trop tard attend le tour d’après. Huit fois chacun. Jugé sur une seule mesure, un téléphone bridé finissait au plus flou, et passait une semaine pour trop lent */
  const B = 1000 / 60, vrai = (tel, sec, fois = 8, min = 1) => [...Array(fois).keys()].map(i => i + 1).map(n => {
    let g = n * 7919 | 0; const h = () => { g = g + 0x6D2B79F5 | 0; let q = Math.imul(g ^ g >>> 15, 1 | g); q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; };
    const R = new E._Regulateur(min, 2), o = { chg: 0, flou: 0, lent: 0, ips: 0 }; let t = 0, pret = 0, sort = 0, chance = 0;
    while (t < sec * 1000) {
      if (t > sort) { sort = t + 1500 + 5000 * h(); chance = (tel.saute || 0) * h(); } const T = tel.tour(t); pret = Math.max(pret, tel.strict ? t : t - T) + Math.max(4, tel.carte ? tel.carte(R.v, t) : 3);
      const d = Math.max(t + T, Math.ceil(pret / T - 1e-6) * T) + (h() < chance ? B * Math.ceil(1.5 * h()) : 0) - t; t += d; if (R.image(d)) o.chg++; if (R.v < 1.4) o.flou += d / 1000; if (R.lent >= 8) o.lent = 1; if (t > sec * 750) o.ips += 4 / sec;
    }
    o.v = R.v; return o;
  }), pire = (l, k) => Math.max(...l.map(o => o[k])), moins = (l, k) => Math.min(...l.map(o => o[k])), dit = l => 'netteté ' + f(moins(l, 'v'), 2) + ' au moins, floue ' + f(pire(l, 'flou'), 0) + ' s au pire, ' + pire(l, 'chg') + ' changements, ' + f(moins(l, 'ips'), 0) + ' images par seconde';
  let l = vrai({ tour: () => 2 * B, saute: 0.6 }, 1200); check('bridé à 30 images par seconde, et il en manque : l’image reste nette, il ne passe pas pour trop lent', moins(l, 'v') > 1.75 && pire(l, 'flou') < 40 && pire(l, 'chg') < 40 && !pire(l, 'lent'), dit(l));
  l = vrai({ tour: () => B, saute: 0.6 }, 1200); check('des images qui sautent sans que la netteté y soit pour rien : elle reste', moins(l, 'v') > 1.75 && pire(l, 'flou') < 40 && !pire(l, 'lent'), dit(l));
  l = vrai({ tour: () => B, saute: 0.1 }, 1200); check('… même quelques-unes, de temps en temps', moins(l, 'v') > 1.75 && pire(l, 'flou') < 40 && pire(l, 'chg') < 20, dit(l));
  l = vrai({ tour: t => t < 18e4 ? 2 * B : B, carte: v => 5 * v * v }, 600); check('la bride levée au bout de trois minutes : de nouveau 60 images par seconde', moins(l, 'ips') > 56 && moins(l, 'v') > 1.5, dit(l));
  { const a = vrai({ tour: t => t < 18e4 ? 2 * B : B, carte: v => 7.5 * v * v }, 900), b = vrai({ tour: t => t < 18e4 ? 2 * B : B, carte: v => 5.5 * v * v, strict: true }, 900);
    check('… même si l’image du téléphone bridé ne tient pas dans un soixantième de seconde : il essaie plus léger, de loin en loin', moins(a.concat(b), 'ips') > 56 && pire(a.concat(b), 'flou') < 60 && moins(a.concat(b), 'v') > 1.35, dit(a) + ' ; ' + dit(b)); }
  l = vrai({ tour: () => B, carte: (v, t) => Math.max(4 * v * v, t < 5e3 ? 55 : 23) }, 600); check('processeur moyen (23 ms), et un départ laborieux : la netteté revient', moins(l, 'v') > 1.9 && pire(l, 'flou') < 40 && !pire(l, 'lent'), dit(l));
  l = vrai({ tour: () => B, carte: (v, t) => Math.max(25 * v * v, t % 2e4 < 2e3 ? 60 : 0) }, 900); check('40 images par seconde au plus bas, avec un chargement toutes les vingt secondes : ce n’est pas un téléphone trop lent', !pire(l, 'lent'), dit(l));
  l = vrai({ tour: () => B, carte: () => 39 }, 300); check('26 images par seconde quoi que l’on dessine : trop lent, au bout de trois minutes', l.every(o => o.lent), dit(l));
  { const a = vrai({ tour: () => 2 * B, saute: 0.6 }, 1200, 100), b = vrai({ tour: () => 2 * B, saute: 0.6 }, 1200, 40, 2), n = q => q.filter(o => o.lent).length; check('cent parties bridées, avec des images qui manquent : trois au plus passent pour trop lentes ; aucune si la netteté ne peut pas changer', n(a) <= 3 && !n(b), n(a) + ' sur 100, ' + n(b) + ' sur 40'); }
  l = vrai({ tour: () => B, carte: v => 60 * v * v }, 120); check('puce trop lente pour de bon : au plus léger, et la partie suivante s’ouvrira un cran en dessous', l.every(o => o.v < 1.02 && o.lent), dit(l));
  boite['gg-sim-mesure-2'] = JSON.stringify({ gpu: 'Apple GPU', max: 'eco', quand: Date.now(), memoire: 'normale', coupe: Date.now() }); const avant = E.choisirQualite('Apple GPU', { hardwareConcurrency: 6 }); E._apprend('Apple GPU', 'max', 'normale');
  check('« trop lent », appris avant la version 84, ne compte plus ; appris depuis, oui ; une image coupée faute de mémoire, toujours', avant === 'haute' && E.choisirQualite('Apple GPU', { hardwareConcurrency: 6 }) === 'normale' && JSON.parse(boite['gg-sim-mesure-2']).memoire === 'normale', avant); E.oublie();
  const pomme = 'Apple GPU', nav = { deviceMemory: undefined, hardwareConcurrency: 6 }; let i = E.choisirImage('auto', pomme, nav, true);
  check('iPhone en « Auto » : toute la finesse, avec les textures du budget « normale »', i.qualite === 'normale' && i.finesse === 'haute' && E.choisirImage('haute', pomme, nav, true).qualite === 'haute' && E.choisirImage('eco', pomme, nav, true).qualite === 'eco', JSON.stringify(i));
  E._apprend(pomme, 'memoire', 'normale'); i = E.choisirImage('haute', pomme, nav, true); const j = E.choisirImage('haute', 'Adreno (TM) 740', nav, false);
  check('l’image a été coupée une fois : ce téléphone repart plus léger, même sur « Max » ; un autre, non', i.qualite === 'normale' && j.qualite === 'haute', i.qualite + ', ' + j.qualite);
  E.oublie(); check('le joueur rechoisit sa qualité : l’appli oublie', E.choisirImage('haute', pomme, nav, true).qualite === 'haute');
  const temoin = (plus, naissance) => { boite['gg-sim-temoin-2'] = JSON.stringify({ gpu: pomme, qualite: 'haute', quand: Date.now() - 6e4, ...plus }); return E._temoinTrouve(pomme, Date.now() - 6e4 + naissance); };
  const balaye = temoin({}, 5e4), autre = temoin({}, -9e4), intact = E.choisirImage('haute', pomme, nav, true).qualite === 'haute', encore = temoin({ doute: true }, 5e4); E.oublie();
  check('appli balayée d’un doigt en plein vol, puis rouverte : l’image reste belle ; deux fois de suite, on allège', !balaye && !autre && intact && encore);
  const tombe = temoin({}, 4e3), deux = E._temoinTrouve(pomme), parti = temoin({ fond: true }, 4e3);
  check('la page est tombée en plein vol : on le sait au lancement suivant, une seule fois ; une appli quittée ne compte pas', tombe && !deux && !parti && E.choisirImage('haute', pomme, nav, true).qualite === 'normale');
  { /* « Image allégée » ne se dit que si elle l'a été : tombée en « Économe », rien n'a baissé */
    const s = fs.readFileSync(ROOT + '/js/sim/ecran.js', 'utf8'); check('« Image allégée » : seulement quand la qualité a baissé', /plusLeger = rang\(t\.qualite\) > 0;/.test(s) && /\(tombe \|\| opts\.allegee\) && plusLeger/.test(s)); }
  const ua = v => 'Mozilla/5.0 (iPhone; CPU iPhone OS ' + v + ' like Mac OS X)', verrou = {};
  check('garder l’écran allumé : la vidéo muette ne sert qu’aux iPhone dont le verrou manque ou ment', E._sansVerrou({ userAgent: ua('15_4') }) && E._sansVerrou({ userAgent: ua('17_2'), wakeLock: verrou, standalone: true }) && !E._sansVerrou({ userAgent: ua('18_4'), wakeLock: verrou, standalone: true }) && !E._sansVerrou({ userAgent: ua('17_2'), wakeLock: verrou }));
  { const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', ipad = { userAgent: mac, wakeLock: verrou, standalone: true };
    check('… un iPad posé sur l’écran d’accueil se présente comme un Mac, sans dire sa version : reconnu quand même', E._sansVerrou(ipad, {}) && !E._sansVerrou(ipad, { cookieStore: {} }) && !E._sansVerrou({ userAgent: mac, wakeLock: verrou }, {})); }
  { /* Safari ne retient pas l'écran pour un film en boucle ; arrivé au bout (page figée au mauvais moment), il est relancé par la même porte que les autres : pas en pause, pas sur la carte de fin */
    const s = fs.readFileSync(ROOT + '/js/sim/ecran.js', 'utf8'); check('… et ce film n’est jamais en boucle : au bout, on le relance', !/film\.loop\s*=|'loop'/.test(s) && /film\.addEventListener\('ended', tiens\)/.test(s)); }
  if (garde) global.localStorage = garde; else delete global.localStorage;
}

module.exports = { hasard, tenue, capteur, pose, neuve, chainePiece, chaineEbauche, chaineNaive, joueur, palier, virage, approche, monde, moy, quantile, f, I, V };

if (require.main === module) (async () => {
  const t0 = Date.now();
  geometrie(); filtre(); courbes(); nezAuTelephone(); robustesse(); poseEtRetour(); rotation(); await telephone(); source(); ecran(); joueurs();
  if (process.argv.includes('--compare')) comparaison();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nInclinaison OK (' + Math.round((Date.now() - t0) / 1000) + ' s).');
  process.exit(failures ? 1 : 0);
})();
