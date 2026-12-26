/*
 * Tests de la navigation en Europe (js/sim/navigation.js), sans écran, avec la vraie base d’aéroports : 300 plans tirés au sort et jugés un par un, puis des
 * vols entiers (vrai modèle de vol, pilote automatique, relief d’aide_europe.js) jusqu’à l’arrêt sur la piste. Répartis sur plusieurs processus.
 *   node tests/test_navigation.js            tout
 *   node tests/test_navigation.js vols       seulement les essais dont le nom contient ce mot
 *   node tests/test_navigation.js --voir     avec le détail de chaque vol
 *   COMBIEN=3000 GRAINE=7 DE=LFLJ,LOWI node tests/test_navigation.js plans      d’autres tirages
 *   NAVIGATION=… PILOTE=…                    essayer une variante de l’un ou de l’autre
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), { fork } = require('child_process');
const ROOT = path.join(__dirname, '..'), fichier = (nom, defaut) => process.env[nom] ? path.resolve(process.env[nom]) : ROOT + '/js/sim/' + defaut;
const AIDE = require('./aide_europe.js'), V = require(ROOT + '/js/sim/avion-vol.js'), PA = require(fichier('PILOTE', 'avion-pilote.js')), FICHIER = fichier('NAVIGATION', 'navigation.js'), N = require(FICHIER);
const KT = V.KT, RAD = Math.PI / 180, IDS = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'], hyp = Math.hypot, B = AIDE.base(), CALME = { de: 0, force: 0 };
const ecart = (d) => ((d % 360) + 540) % 360 - 180, capVers = (p, q) => Math.atan2(q.x - p.x, -(q.z - p.z)) / RAD, f = (x, d) => typeof x === 'number' && x === x ? x.toFixed(d === undefined ? 1 : d) : '—';
/* un tirage qui ne change jamais */
function tirage(g) { return () => { g = (g + 0x6D2B79F5) | 0; let t = Math.imul(g ^ g >>> 15, 1 | g); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const texteJuste = (t) => typeof t === 'string' && t.length > 5 && t.length < 100 && !/'|\n| [:;!?]|undefined|NaN|null/.test(t) && !/^[a-zà-ÿ]/.test(t);
const bout = (cle) => { const m = cle.split('/'), q = B.piste(m[0]); return { q, s: q.noms[1] === m[1] ? 1 : 0 }; };
const plan = (o) => Object.assign({ de: '', deP: '', vers: '', versP: '', par: [], debut: 'piste' }, o);
const preparer = (avion, p, o) => N.preparer(Object.assign({ avion, base: B, vent: CALME, plan: plan(p) }, o));

/* ================================================================== un plan est-il volable ? jugé sans rien demander à navigation.js que le plan lui-même */

/* rend la liste de ce qui ne va pas */
function juger(v, avion, vent) {
  const P = V.AVIONS[avion], F = N._.FICHES[avion], jet = P.moteur.genre === 'jet', l = v.points, r = [], dep = v.depart, fin = l[l.length - 1], A = v.approche && bout(v.approche), S = A && PA.sensPiste(A.q, A.s, P);
  const D0 = dep.piste ? bout(dep.piste + '/' + dep.sens) : null, D = D0 && PA.sensPiste(D0.q, D0.s, P), T = N._.avionDe(avion), non = (t) => r.push(t);
  const tourne = v.alertes.some((t) => /^Arrivée.*en tournant/.test(t)), raide = tourne || v.alertes.some((t) => /^Arrivée.*raide/.test(t)), montagne = v.alertes.some((t) => /^Montagnes/.test(t));
  if (!l.length) return ['aucun point'];
  l.forEach((q, i) => {
    if (![q.x, q.z, q.alt, q.vitesse, q.dist, q.temps, q.carburant].every(Number.isFinite)) non('point ' + i + ' mal défini');
    if (q.x < -3300000 || q.x > 3920000 || q.z < -3400000 || q.z > 1990000) non(q.nom + ' hors du monde');
    if (i && (q.dist <= l[i - 1].dist || q.temps <= l[i - 1].temps || q.carburant >= l[i - 1].carburant)) non(q.nom + ' : distance, temps ou carburant qui recule');
    if (!texteJuste(q.nom + ' …….')) non('nom « ' + q.nom + ' »');
  });
  /* départ dans l’axe de la piste, virages que l’avion sait prendre, branches assez longues, descentes qu’il sait tenir */
  if (D && Math.abs(ecart(capVers(D, l[0]) - D.cap / RAD)) > 3) non('le premier point n’est pas dans l’axe du décollage');
  let p = dep, cap = D ? D.cap / RAD : dep.cap;
  l.forEach((q, i) => {
    const c = capVers(p, q), t = Math.abs(ecart(c - cap)), L = hyp(q.x - p.x, q.z - p.z), va = q.vitesse / Math.sqrt(V.densite(q.alt) / 1.225), ray = va * va / (9.80665 * Math.tan(0.88 * (jet ? 25 : 30) * RAD));
    if (i && t > 165 && q.genre !== 'montee' && l[i - 1].genre !== 'descente') non('demi-tour de ' + t.toFixed(0) + '° avant ' + q.nom);
    if (i && L < 0.9 * ray * Math.tan(Math.min(t, q.genre === 'montee' ? 110 : 140) * RAD / 2)) non('branche trop courte avant ' + q.nom + ' : ' + L.toFixed(0) + ' m, virage de ' + t.toFixed(0) + '°');
    if (i && l[i - 1].alt - q.alt > 60 + (raide ? 0.1 : L < 15000 ? 1.28 * T.R.vzD / va : 0.061) * L) non('descente trop raide avant ' + q.nom + ' : ' + (100 * (l[i - 1].alt - q.alt) / L).toFixed(1) + ' %');
    p = q; cap = c;
  });
  /* arrivée : dans l’axe, pas trop vite, pas trop haut (ou bien il est dit que l’on finira de descendre en tournant) */
  if (S) {
    const d = -((fin.x - S.x) * S.ux + (fin.z - S.z) * S.uz), c = -(fin.x - S.x) * S.uz + (fin.z - S.z) * S.ux, haut = fin.y - S.y - (d + S.vise) * S.tan;
    if (fin.genre !== 'axe' || Math.abs(c) > 2) non('le dernier point est à ' + c.toFixed(0) + ' m de l’axe');
    if (d < 1200 || d > 31000) non('entrée de l’axe à ' + (d / 1000).toFixed(1) + ' km');
    if (Math.abs(ecart(cap - S.cap / RAD)) > (l.length < 2 || hyp(fin.x - l[l.length - 2].x, fin.z - l[l.length - 2].z) > 5000 * (jet ? 3 : 1) ? 140 : 118)) non('l’axe se prend de travers : ' + ecart(cap - S.cap / RAD).toFixed(0) + '°');
    if (haut > (tourne ? 2200 : 60 + (raide ? 0.069 : 0.047) * d)) non('trop haut à l’entrée de l’axe : ' + haut.toFixed(0) + ' m au-dessus du plan, à ' + (d / 1000).toFixed(1) + ' km');
    if (fin.vitesse > (d > 15000 || d > 1.5 * T.dE ? 1e9 : 1.8 * P.vitesses.vref)) non('trop vite à l’entrée de l’axe');
    if (!S.plan) non('l’axe est barré');
  }
  /* relief : au-dessus du plus haut sommet des carrés de 8 km ; dans l’axe d’une piste, son couloir est dégagé sous la pente de son guidage, jusqu’à sa portée, et les versants d’à côté montent de moins de 40 % */
  const pr = N._.voler(T, dep, l.map((q) => Object.assign({}, q)), null, v.carburant), couloirs = [];
  [D0, A].forEach((q) => { if (q) [0, 1].forEach((s) => { const Q = PA.sensPiste(q.q, s, P); if (Q.plan) couloirs.push({ Q, d: N.portee(q.q, s) }); }); });
  let pire = 1e9, ou = { d: 0, y: 0 };
  for (let k = 4; k < pr.length; k += 4) {
    const L = pr[k] - pr[k - 4], n = Math.max(1, Math.ceil(L / 1500));
    for (let j = 0; j <= n; j++) {
      const u = j / n, x = pr[k - 3] + (pr[k + 1] - pr[k - 3]) * u, z = pr[k - 2] + (pr[k + 2] - pr[k - 2]) * u, y = pr[k - 1] + (pr[k + 3] - pr[k - 1]) * u;
      let sol = B.sommet(x, z, x, z, 500), pres = 1e9;
      couloirs.forEach((e) => {
        const Q = e.Q, a = -((x - Q.x) * Q.ux + (z - Q.z) * Q.uz), c = Math.abs(-(x - Q.x) * Q.uz + (z - Q.z) * Q.ux); pres = Math.min(pres, hyp(x - Q.x, z - Q.z));
        if (a > -Q.lg && a < e.d) sol = Math.min(sol, Q.y + 0.8 * Math.max(0, a) * Q.tan + 0.4 * Math.max(0, c - 120 - 0.035 * Math.max(0, a)));
      });
      if (pres < 5000) continue;
      if (y - sol < pire) { pire = y - sol; ou = { d: (pr[k - 4] + L * u) / 1000, y, pres }; }
    }
  }
  if (pire < (ou.d < 60 ? -250 : ou.pres < 30000 ? 0 : 0.35 * F.garde - 45) && !montagne) non('relief : ' + pire.toFixed(0) + ' m de marge à ' + ou.d.toFixed(0) + ' km, y ' + ou.y.toFixed(0));
  /* carburant, pistes, durée croyable, textes */
  if (v.carburant > P.carburant.max * 1.003) non('plus de carburant que le réservoir');
  if (v.carburant < 1.04 * v.consomme + F.reserve) non('carburant : ' + v.carburant.toFixed(0) + ' kg pour ' + v.consomme.toFixed(0) + ' à brûler et ' + F.reserve + ' de réserve');
  const vide = P.masse - P.carburant.depart, u0 = D0 && N.utilisable(avion, D0.q, D0.s, { vent, decollage: true, masse: vide + v.carburant }), u1 = A && N.utilisable(avion, A.q, A.s, { vent, masse: vide + Math.max(F.reserve, v.carburant - v.consomme) });
  if (u0 && !u0.ok) non('départ impossible : ' + u0.raison); if (u1 && !u1.ok) non('arrivée impossible : ' + u1.raison);
  const vm2 = v.longueur / v.duree; if (vm2 < 0.35 * P.vitesses.croisiere || vm2 > 1.9 * P.vitesses.croisiere) non('vitesse moyenne ' + (vm2 * 3.6).toFixed(0) + ' km/h');
  if (!v.alertes.every(texteJuste)) non('alerte mal écrite : ' + v.alertes.join(' | '));
  if (!texteJuste(v.nom)) non('nom mal écrit : ' + v.nom);
  return r;
}

/* un aéroport à peu près à cette distance et dans cette direction */
function voisin(A, d, cap, al) {
  const x = A.x + Math.sin(cap) * d, z = A.z - Math.cos(cap) * d, l = B.pres(x, z, Math.max(20000, 0.3 * d), 12).filter((e) => e.a !== A);
  return l.length ? l[Math.floor(al() * Math.min(l.length, 6))].a : null;
}
/* n plans au hasard, les cinq avions à tour de rôle, de 15 km à la limite de l’autonomie et un peu au-delà ; neuf fois sur dix sur des terrains où l’avion tient */
function auHasard(n, graine, de) {
  const al = tirage(graine), r = []; if (de) de = de.filter((x) => B.aeroport(x));
  while (r.length < n) {
    const avion = IDS[r.length % 5], A = de ? B.aeroport(de[Math.floor(al() * de.length)]) : B.aeroports[Math.floor(al() * B.aeroports.length)], loin = N.rayonAction(avion).autonomie, C = voisin(A, 15000 * Math.pow(Math.min(1.15 * loin, 4.2e6) / 15000, al()), al() * 2 * Math.PI, al);
    const va = (X, deco) => al() < 0.1 || N.meilleurePiste(avion, X, null, B, { decollage: deco });
    if (A && C && va(A, true) && va(C, false)) r.push({ avion, de: A.id, vers: C.id, vent: al() < 0.5 ? { de: Math.floor(al() * 360), force: al() * 9 } : CALME });
  }
  return r;
}

/* ================================================================== voler pour de vrai */

/* hors des terrains de l’échantillon, le relief n’est connu qu’à grands traits et dépasse par endroits l’axe des pistes de montagne : pour juger un plan raide, la piste seule au-dessus d’une plaine */
function plat(S, O) {
  return (X, Z, r) => {
    const x = X + O.x - S.x, z = Z + O.z - S.z, l = x * S.ux + z * S.uz, c = Math.abs(-x * S.uz + z * S.ux), pres = l > -60 && l < S.lg + 60 && c < 0.5 * S.largeur + 30, dur = pres && l > 0 && l < S.lg && c < 0.5 * S.largeur; r = r || {};
    r.y = pres ? S.y + S.monte * l : Math.min(S.y, S.y + S.monte * S.lg) - 3; r.nx = pres ? -S.monte * S.ux : 0; r.nz = pres ? -S.monte * S.uz : 0; r.ny = 1; r.type = dur ? 'piste' : 'herbe'; r.surface = dur ? S.surface : 'herbe'; r.piste = dur ? S.id : null; return r;
  };
}
/* d’un vol préparé jusqu’à l’arrêt : décollage à la main, pilote engagé à 90 m, puis plus personne ne touche à rien. o : {mode, vent (au départ), vrai (celui de là-bas), tMax, plat} */
function voler(r, o) {
  const v = r.vol, d = r.depart, id = v.avion, P = V.AVIONS[id], jet = P.moteur.genre === 'jet', dt = 1 / 30, T = N._.avionDe(id), q = d.piste ? bout(d.piste + '/' + d.sens) : null, S0 = q && PA.sensPiste(q.q, q.s, P), w = o.vrai || o.vent || CALME;
  const M = AIDE.monde({ x: q ? S0.x : d.x, z: q ? S0.z : d.z }, { rayon: 12000 }), O = M.origine, m = { sol: M.sol, vent: M.vent, hauteur: M.hauteur, get pistes() { return M.pistes; } };
  M.reglerVent({ de: w.de, force: w.force, rafales: w.rafales || 0 });
  if (o.plat) { m.sol = plat(PA.sensPiste(bout(v.approche).q, bout(v.approche).s, P), O); m.hauteur = (x, z) => m.sol(x, z).y; }
  const a = V.creer(id, q ? { x: S0.x + 20 * S0.ux - O.x, z: S0.z + 20 * S0.uz - O.z, y: S0.y + 20 * S0.monte, cap: S0.cap / RAD, auSol: true, assistance: o.mode, graine: 3, train: 1, volets: P.crans[Math.min(jet ? 2 : 1, P.crans.length - 1)], carburant: d.carburant }
    : { x: d.x - O.x, z: d.z - O.z, y: d.y, cap: d.cap, vitesse: d.vitesse, pente: d.pente, gaz: d.gaz, assistance: o.mode, graine: 3, train: d.train ? 1 : 0, volets: d.volets, carburant: d.carburant });
  const p = PA.creer(id, { pistes: null, autoland: true }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: q ? 1 : a.gaz, freins: 0, volets: a.volets, train: a.train > 0.5, aerofreins: 0, inverseurs: false }, vr = P.vitesses.vr * Math.sqrt(a.masse / P.masse);
  const R = { a, p, ev: [], bas: 1e9, t: 0, fin: '', remises: 0, tours: 0, suivi: [], i: -1, axe: 0, pente: 0, vi0: a.vi, vs0: a.vs, piste: null }, u = {}, w2 = {}, A = v.approche ? bout(v.approche) : null; let engage = false, px = a.x, pz = a.z, tS = 0;
  while (R.t < (o.tMax || 1.6 * v.duree + 1200)) {
    if (!engage && (!q || !a.auSol && a.hauteur > 90)) { engage = true; p.engager(true, a); p.mode({ route: N.locale(v, O, a), altitude: null, vz: null, vitesse: 'auto' }); }
    if (hyp(a.x - px, a.z - pz) > 3000) { px = a.x; pz = a.z; M.poser(a.x + O.x, a.z + O.z, 12000); }
    if (M.suivre) M.suivre(a.x, a.z);
    if (engage) p.pas(a, m, dt, c);
    else if (a.auSol) { const e = ecart(S0.cap / RAD - a.cap); c.tangage = a.vi > vr ? Math.max(-0.2, Math.min(0.75, (9 - a.tangage) * 0.12 - (a.w ? a.w.x : 0) * 0.9)) : 0; c.lacet = Math.max(-1, Math.min(1, e * 0.08)); }
    else { c.tangage = Math.max(-0.4, Math.min(0.6, ((jet ? 12 : 9) - a.tangage) * 0.1)); c.roulis = Math.max(-0.4, Math.min(0.4, -a.roulis * 0.03)); c.lacet = 0; if (a.hauteur > 15) c.train = !P.trainRentrant; }
    V.pas(a, c, m, dt); R.t += dt; a.evenements.length = 0;
    while (p.evenements.length) { const e = p.evenements.shift(); if (e.t === 'remise') R.remises++; if (e.t === 'tour') R.tours++; if (e.t !== 'point') R.ev.push(e.t + (e.raison ? ' (' + e.raison + ')' : '') + (e.txt ? ' (' + e.txt + ')' : '') + (e.piste ? ' ' + e.piste : '') + ' à ' + (R.t / 60).toFixed(1) + ' min'); if (e.t === 'nouvelle-approche') R.piste = e.piste; }
    const X = a.x + O.x, Z = a.z + O.z;
    if (engage && !a.auSol && A && hyp(X - A.q.a.x, Z - A.q.a.z) > 9000 && (!q || hyp(X - S0.x, Z - S0.z) > 6000)) R.bas = Math.min(R.bas, a.hauteur);
    if (engage && R.t > tS + 5) { tS = R.t; R.i = N.suivi(v, { x: X, z: Z, vsol: a.vsol, route: a.route, carburant: a.carburant }, R.i, u).i; R.suivi.push([R.i, u.reste, u.arrivee, R.t, u.carburant, u.reserve]); }
    if (A && !a.auSol && engage) { const k = N.ils(A.q, A.s, { x: X, y: a.y, z: Z, avion: id }, w2); if (k.planRecu && k.distance < 0.7 * T.R.dInt && k.distance > 700) { R.axe = Math.max(R.axe, Math.abs(k.loc)); R.pente = Math.max(R.pente, Math.abs(k.pente)); } }
    if (a.casse) { R.fin = 'cassé : ' + (a.casse.txt || a.casse); break; }
    if (engage && !p.engage) { R.fin = a.auSol && a.vsol < 0.6 ? 'posé' : 'rendu : ' + p.debraye; break; }
  }
  R.fin = R.fin || 'pas arrivé';
  /* arrêté sur la piste prévue, entre ses deux bouts */
  const F = R.piste ? bout(R.piste) : A; if (F) { const S = PA.sensPiste(F.q, F.s, P), x = a.x + O.x - S.x, z = a.z + O.z - S.z; R.arret = x * S.ux + z * S.uz; R.cote = -x * S.uz + z * S.ux; R.sur = R.arret > 0 && R.arret < S.lg + 5 && Math.abs(R.cote) < 0.5 * S.largeur; R.lg = S.lg; }
  return R;
}
const recit = (r, R) => (r.vol.nom + ', ' + r.vol.avion).padEnd(50) + (R.t / 60).toFixed(0) + ' min (prévu ' + (r.vol.duree / 60).toFixed(0) + '), ' + (r.vol.longueur / 1000).toFixed(0) + ' km, au plus bas ' + (R.bas > 1e8 ? '—' : R.bas.toFixed(0) + ' m') + ', aiguilles ' + f(R.axe, 2) + ' et ' + f(R.pente, 2) + ', arrêt à ' + f(R.arret, 0) + ' m sur ' + f(R.lg, 0) + (R.remises || R.tours ? ' | ' + R.ev.join(', ') : '') + (r.alertes.length ? ' | ' + r.alertes.join(' ; ') : '');

/* ================================================================== les essais : chacun reçoit ok(nom, vrai ou faux, détail) */

const TACHES = [], tache = (nom, fait) => TACHES.push({ nom, fait }), sans = (l) => l.slice(0, 4).join(' ; ') + (l.length > 4 ? ' … ' + l.length : '');

/* --- 300 plans dans toute l’Europe --- */
const COMBIEN = +process.env.COMBIEN || 300, PARTS = 3;
for (let k = 0; k < PARTS; k++) tache('plans', (ok) => {
  const l = auHasard(COMBIEN, +process.env.GRAINE || 2026, process.env.DE ? process.env.DE.split(',') : null).filter((q, i) => i % PARTS === k), mal = [], refus = [], tp = []; let bons = 0, km = [1e9, 0];
  l.forEach((q) => {
    const t = process.hrtime.bigint(), r = preparer(q.avion, { de: q.de, vers: q.vers }, { vent: q.vent }), nom = q.avion + ' ' + q.de + ' → ' + q.vers; tp.push(Number(process.hrtime.bigint() - t) / 1e6);
    if (r.refus) { if (/^.+\u00a0: piste de [\d\u202f]+\u00a0m, il en faut [\d\u202f]+$|^Trop loin\u00a0: [\d\u202f]+\u00a0km d’autonomie$|^Relief /.test(r.refus) && texteJuste(r.refus)) refus.push(r.refus); else mal.push(nom + ' : refus « ' + r.refus + ' »'); return; }
    const e = juger(r.vol, q.avion, q.vent); if (e.length) mal.push(nom + ' : ' + e.join(', ')); else bons++;
    km = [Math.min(km[0], r.vol.longueur / 1000), Math.max(km[1], r.vol.longueur / 1000)];
  });
  tp.sort((x, y) => x - y);
  ok(l.length + ' plans au hasard, de ' + f(km[0], 0) + ' à ' + f(km[1], 0) + ' km : volables, ou refusés avec une raison claire', !mal.length && (process.env.DE || bons > 0.6 * l.length), mal.length ? sans(mal) : bons + ' volables, ' + refus.length + ' refus, ' + f(tp[tp.length >> 1]) + ' ms par plan');
});

/* --- ce que dit un refus, et ce que devient chaque sorte de plan enregistré --- */
tache('refus', (ok) => {
  const dit = (nom, r, motif) => ok(nom, !!r.refus && motif.test(r.refus) && texteJuste(r.refus), r.refus || 'accepté');
  dit('piste trop courte', preparer('zenith', { de: 'LFPG', vers: 'LFLJ' }), /^Courchevel.*\u00a0: piste de 500\u00a0m, il en faut 1\u202f\d+$/);
  dit('trop loin', preparer('cigale', { de: 'LPPT', vers: 'LGAV' }), /^Trop loin\u00a0: 1\u202f\d+\u00a0km d’autonomie$/);
  /* le plus long détour autour des montagnes : demandé avec un carburant imposé, il se calcule quand même, et vite (le menu attend) */
  [['cigale', 'GCLA', 'EPKK'], ['mistral', 'GCFV', 'EPLB'], ['mistral', 'BIKF', 'LLBG']].forEach(([avion, de, vers]) => {
    dit('hors de portée, ' + de + ' → ' + vers, preparer(avion, { de, vers }), /^Trop loin\u00a0: /);
    const t = process.cpuUsage(), v = N.fabriquer({ avion, de, vers, base: B, vent: CALME, carburant: V.AVIONS[avion].carburant.max }), c = process.cpuUsage(t), ms = Math.round((c.user + c.system) / 1000);          /* temps de calcul : l’horloge mentirait sur une machine occupée */
    ok('le même, réservoir imposé : un plan, sans faire attendre', !v.refus && v.points.length > 3 && v.alertes.some((x) => /^Carburant insuffisant/.test(x)) && ms < 4000, v.refus || ms + ' ms, ' + f(v.longueur / 1000, 0) + ' km');
  });
  dit('sens barré par le relief', preparer('cigale', { vers: 'BIIS', versP: '08', debut: 'approche' }), /^Relief dans l’axe de la piste 08 à /);
  dit('aéroport inconnu', preparer('cigale', { de: 'XXXX', vers: 'LFPG' }), /inconnu\u00a0: XXXX$/); dit('avion inconnu', preparer('truc', { de: 'LFPG' }), /^Avion inconnu$/);
  dit('rien de choisi', preparer('cigale', {}), /^Choisissez/); dit('approche de nulle part', preparer('cigale', { debut: 'approche' }), /^Choisissez/);
  dit('carte pas encore chargée', N.fabriquer({ de: 'LFPG', vers: 'LFLL', avion: 'cigale' }), /Europe n’est pas chargée$/);
});
tache('plans enregistrés', (ok) => {
  const avant = JSON.stringify(['LFPO', 'LIRF', 'LFLL', 'LFPG'].map((id) => [B.aeroport(id), B.pistes(id)])), bon = (r) => !r.refus && Number.isFinite(r.depart.carburant);
  let r = preparer('comete', { de: 'LFPO', deP: '06', vers: 'LIRF', versP: '16L', par: [{ aero: 'LFLL' }], noms: { de: 'Paris', vers: 'Rome' }, km: 1100 }), L = B.aeroport('LFLL');
  ok('pistes choisies par le joueur, étape sur le chemin', bon(r) && r.depart.sens === '06' && r.destination.sens === '16L' && r.piste === r.destination.piste + '/16L' && r.vol.points.some((q) => q.nom === 'Lyon' && hyp(q.x - L.x, q.z - L.z) < 10) && !juger(r.vol, 'comete', CALME).length, r.refus || r.vol.nom);
  r = preparer('comete', { de: 'LFPO', vers: 'LIRF', versP: '99', par: [{ aero: 'ZZZZ' }] }); ok('piste et étape inconnues : dites, pas subies', bon(r) && r.alertes.length === 2 && r.alertes.every(texteJuste), (r.alertes || []).join(' ; '));
  r = preparer('cigale', { de: 'LFPO' }); ok('sans arrivée : on se promène', bon(r) && r.vol === null && r.destination === null && r.depart.piste + '/' + r.depart.sens === r.piste);
  r = preparer('cigale', { de: 'LFPO', par: [{ aero: 'LFOB' }, { x: 60000, z: -520000, nom: 'Ma maison' }] }); ok('des étapes sans arrivée : une route sans piste', bon(r) && !r.vol.approche && !r.vol.piste && r.destination === null && r.vol.points[r.vol.points.length - 1].nom === 'Ma maison');
  r = preparer('cigale', { de: 'LFPO', vers: 'LFPO', par: [{ aero: 'LFOB' }] }); ok('retour au même terrain', bon(r) && r.vol.nom === 'Boucle de Paris' && !juger(r.vol, 'cigale', CALME).length, r.refus || r.vol.nom);
  /* un tour de piste se finit dans le sens où il a commencé, avec un vent de travers, face au vent ou une piste choisie par le joueur */
  const tours = [], faux = []; ['LFPO', 'LFMN', 'LSGG', 'LOWI', 'LFLL', 'EGLL', 'LEMD', 'LGAV', 'ENBR', 'LJLJ'].forEach((id, k) => IDS.forEach((avion, j) => { const w = { de: 73 * k + 31 * j, force: 4 }, sens = (j + k) % 3 ? '' : B.pistes(id)[0].noms[k & 1]; r = preparer(avion, { de: id, vers: id, deP: sens }, { vent: w }); if (r.refus) return faux.push(avion + ' ' + id + ' ' + r.refus); const l = juger(r.vol, avion, w), D = bout(r.depart.piste + '/' + r.depart.sens), A = bout(r.piste), c = (q) => PA.sensPiste(q.q, q.s, V.AVIONS[avion]); tours.push(id); if (l.length || c(A).plan && c(D).plan && Math.abs(ecart((c(A).cap - c(D).cap) / RAD)) > 25) faux.push(avion + ' ' + id + ' ' + r.depart.sens + ' → ' + r.destination.sens + ' ' + l.join(' ; ')); }));
  ok(tours.length + ' tours de piste finis dans le sens du départ', tours.length > 44 && !faux.length, sans(faux));
  r = preparer('comete', { de: 'LFPG', vers: 'LFLL' }, { vent: { de: 80, force: 8 }, ventArrivee: { de: 180, force: 8 } }); const r2 = preparer('comete', { de: 'LFPG', vers: 'LFLL' }, { vent: { de: 260, force: 8 }, ventArrivee: { de: 0, force: 8 } });
  ok('face au vent d’ici au départ, de là-bas à l’arrivée', /^0[89]/.test(r.depart.sens) && /^17/.test(r.destination.sens) && /^2[67]/.test(r2.depart.sens) && /^35/.test(r2.destination.sens), [r.depart.sens, r.destination.sens, r2.depart.sens, r2.destination.sens].join(' '));
  ok('le même plan donne le même vol', JSON.stringify(preparer('zenith', { de: 'LFPG', vers: 'LGAV' }).vol.points) === JSON.stringify(preparer('zenith', { de: 'LFPG', vers: 'LGAV' }).vol.points));
  ok('la base n’a pas bougé', avant === JSON.stringify(['LFPO', 'LIRF', 'LFLL', 'LFPG'].map((id) => [B.aeroport(id), B.pistes(id)])));
});

/* --- pistes, fréquences, autonomie --- */
/* l’axe pris plus loin que sa partie dégagée : le dernier point du plan passe aussi ce que l’axe survole ensuite */
tache('axe lointain', (ok) => {
  const cas = ['cigale LILB LSPR 70 7', 'mistral LSTA LSTS 0 0', 'cigale LSZB LSTS 0 0', 'pelican LIVD LOKL 0 0', 'mistral ENSD ENOV 0 0', 'cigale UGSG GE-0015 0 0'], non = []; let loin = 0, pire = 1e9;
  const juge = (avion, de, vers, vent) => {
    const r = N.preparer({ avion, base: B, vent, plan: { de, vers, par: [], debut: 'piste' } }); if (r.refus) return;
    const A = bout(r.vol.approche), S = PA.sensPiste(A.q, A.s, V.AVIONS[avion]), p = r.vol.points[r.vol.points.length - 1], d = (S.x - p.x) * S.ux + (S.z - p.z) * S.uz, port = A.q.portees[A.s]; if (d <= port + 300) return; loin++;
    for (let e = port; e < d; e += 500) { const x = S.x - S.ux * e, z = S.z - S.uz * e, reste = p.alt - B.sommet(x, z, x, z, 600); pire = Math.min(pire, reste); if (reste < 100) { non.push(avion + ' ' + de + ' → ' + vers + ' : ' + f(reste, 0) + ' m à ' + f(e / 1000) + ' km'); break; } }
  };
  cas.forEach((c) => { const x = c.split(' '); juge(x[0], x[1], x[2], { de: +x[3], force: +x[4] }); });
  ['cigale', 'mistral', 'pelican'].forEach((avion, k) => B.aeroports.forEach((A, i) => { if ((i + 7 * k) % 24 || !B.pistes(A).some((x) => (x.portees || []).some((y) => y && y < 20000))) return; const pres = B.aeroports.filter((b) => b !== A && hyp(b.x - A.x, b.z - A.z) > 35000 && hyp(b.x - A.x, b.z - A.z) < 90000)[i % 5]; if (pres) juge(avion, pres.id, A.id, { de: i * 40 % 360, force: 5 }); }));
  ok(loin + ' plans prennent l’axe avant sa partie dégagée : ils passent à ' + f(pire, 0) + ' m au moins de ce qu’il survole', loin >= 4 && !non.length, sans(non));
});
tache('pistes', (ok) => {
  const mal = [], cle = {}, forme = /^1(0[89]|1[01]),[0-9][05]$/, avant = N.frequence('nice-04r', '04R', B); let n = 0;
  B.aeroports.forEach((A) => { const vues = {}; B.pistes(A).forEach((q) => q.noms.forEach((nom) => { const x = N.frequence(q.id, nom, B); n++; if (!forme.test(x) || x < '108,10' || x > '111,95') mal.push(q.id + '/' + nom + ' ' + x); if (vues[x] && Object.keys(vues).length < 40) mal.push(A.id + ' : deux fois ' + x); vues[x] = 1; cle[q.id + '/' + nom] = x; })); });
  ok(n + ' bouts de piste : une fréquence chacun, jamais deux fois la même sur un aéroport', !mal.length, sans(mal));
  ok('Nice garde les siennes', avant === '109,95' && N.frequence('nice-04l', '04L', B) === '110,70', avant + ' et ' + N.frequence('nice-04l', '04L', B));
  ok('elles ne changent pas d’un appel à l’autre', ['LFPG-08R-26L', 'EGLL-09L-27R', 'LSGG-04-22'].every((id) => B.piste(id).noms.every((nom) => N.frequence(id, nom) === cle[id + '/' + nom])));
  const mp = (avion, id, vent, o) => (N.meilleurePiste(avion, id, vent, B, o) || '').split('/')[1] || null;
  ok('la meilleure piste est face au vent', /^2[67]/.test(mp('comete', 'LFPG', { de: 260, force: 9 })) && /^0[89]/.test(mp('comete', 'LFPG', { de: 80, force: 9 })) && /^2[67]/.test(mp('zenith', 'LFPG', { de: 260, force: 9 }, { decollage: true })));
  ok('Courchevel : on se pose en montant, on part en descendant', mp('cigale', 'LFLJ', CALME) === '22' && mp('cigale', 'LFLJ', CALME, { decollage: true }) === '04');
  ok('aucune piste pour un avion trop grand', N.meilleurePiste('zenith', 'LFLJ', CALME, B) === null && N.meilleurePiste('cigale', 'XXXX', CALME, B) === null);
  const u = (avion, id, s, o) => N.utilisable(avion, B.piste(id), s, o), q = B.pistes('LFLP')[0].id, r = [u('comete', q, 0), u('zenith', q, 0, { decollage: true, masse: 270000 }), u('cigale', q, 0, { vent: { de: 220, force: 8 } }), u('cigale', 'LSGS-07-25', 1), u('cigale', 'rien', 0), u('mistral', 'LSPM-10-28', 0)];
  ok('ce qu’elle dit d’une piste', r[0].ok && r[0].besoin > 900 && !r[1].ok && /^Piste de 1\u202f\d+\u00a0m, il en faut \d\u202f\d+$/.test(r[1].raison) && r[2].ok && /^Vent arrière/.test(r[2].raison) && r[3].ok && /^Descente raide/.test(r[3].raison) && !r[4].ok && r[5].ok && /^Descente très raide/.test(r[5].raison) && r.every((x) => !x.raison || texteJuste(x.raison)), r.map((x) => x.raison || 'rien à dire').join(' ; '));
  const pente = (reel) => N.utilisable('cigale', { id: 'ESSAI-09-27', aero: 'ESSAI', noms: ['09', '27'], a: { x: 0, y: 100, z: 0 }, b: { x: 1200, y: 64, z: 0 }, largeur: 45, longueur: 1200, surface: 'dur', pentes: [3, 3], portees: [24000, 24000] }, 0, { realiste: reel }).raison;
  ok('une piste qui descend de 3 % : en réaliste, elle prévient qu’il faudra finir à la main', !pente(false) && /^Piste en forte pente/.test(pente(true)), pente(false) + ' / ' + pente(true));
  /* vent dans le dos : un seul sens où se poser et 6 m/s ou plus, le pilote automatique n’y va pas ; ailleurs il prendra l’autre bout */
  const dos = (id, s, force, o) => u('cigale', id, s, Object.assign({ vent: { de: Math.round(PA.sensPiste(B.piste(id), s, V.AVIONS.cigale).cap / RAD + 180) % 360, force } }, o)).raison, seul = B.aeroports.map((A) => B.pistes(A)[0]).find((x) => x && x.portees && x.longueur > 900 && x.longueur < 2000 && x.pentes[1] > 0 && !x.pentes[0] && x.portees[1] > 6000), l = [dos(seul.id, 1, 5.5), dos(seul.id, 1, 7), dos(q, 0, 7), dos(seul.id, 1, 7, { decollage: true })];
  ok('vent arrière : à la main quand on ne peut se poser que dans ce sens', /km\/h$/.test(l[0]) && /, posez-vous à la main$/.test(l[1]) && /km\/h$/.test(l[2]) && !/main/.test(l[3]) && l.every((x) => !x || texteJuste(x)), seul.id + ' : ' + l.join(' ; '));
  /* une piste trop courte se refuse avec ses deux chiffres, une piste juste se dit ; besoin : ce qu’il faut vraiment, et 15 % de marge ; refusée quand le nez dépasserait */
  const non2 = [], dit = (x) => x.besoin >= 1000 ? Math.floor(x.besoin / 1000) + '\u202f' + String(x.besoin % 1000).padStart(3, '0') : String(x.besoin); let bons = 0, justes = 0, courtes = 0;
  IDS.forEach((avion, k) => B.aeroports.forEach((A, i) => { if ((i + k) % 5) return; B.pistes(A).forEach((q) => { const x = u(avion, q.id, 0, {}), S = PA.sensPiste(q, 0, V.AVIONS[avion]), lg = S.fin === undefined ? S.lg : S.fin, n = 1.02 * x.besoin / 1.15 + 0.4 * V.AVIONS[avion].envergure; if (!x.besoin) return;
    if (!x.ok) { courtes++; if (!x.raison.startsWith('Piste de ') || !x.raison.endsWith('\u00a0m, il en faut ' + dit(x)) || lg > n + 1) non2.push(avion + ' ' + q.id + ' ' + f(lg, 0) + ' ' + JSON.stringify(x)); }
    else if (x.raison.startsWith('Piste courte')) { justes++; if (!x.raison.endsWith('\u00a0m, il en faudrait ' + dit(x)) || lg > x.besoin || lg < n - 10) non2.push(avion + ' ' + q.id + ' ' + f(lg, 0) + ' ' + JSON.stringify(x)); }
    else { bons++; if (lg < x.besoin - 11 && !(x.juste && /^Piste en forte pente/.test(x.raison))) non2.push(avion + ' ' + q.id + ' ' + f(lg, 0) + ' ' + JSON.stringify(x)); } }); }));
  ok('pistes assez longues ' + bons + ', dites courtes ' + justes + ', refusées ' + courtes, bons > 2000 && justes > 50 && courtes > 1000 && !non2.length, sans(non2));
  const z = ['zenith', 'comete'].map((id) => [u(id, 'LFPG-08R-26L', 1, {}).besoin, u(id, 'LFPG-08R-26L', 1, { realiste: true }).besoin]); ok('en assisté, les gros avions se posent plus loin : ' + z.map((x) => x[0] + ' m au lieu de ' + x[1]).join(', '), z[0][0] > z[0][1] + 50 && z[1][0] > z[1][1] + 30 && z[0][0] > z[1][0] + 400, JSON.stringify(z));
  const a = IDS.map((id) => [N.rayonAction(id, 0.5 * V.AVIONS[id].carburant.max), N.rayonAction(id), N.rayonAction(id, 0)]);
  ok('l’autonomie grandit avec le carburant, et finit à zéro', a.every((x) => x[1].autonomie > 1.8 * x[0].autonomie && x[0].autonomie > 0 && x[2].autonomie === 0 && x[1].plafond > 2500), a.map((x) => f(x[1].autonomie / 1000, 0) + ' km').join(', '));
});

/* --- le vent, les montagnes et la chaussée : ce que le plan choisit, ce qu’il refuse, ce qu’il annonce avant de partir --- */
tache('avertissements', (ok) => {
  const piste = (o) => Object.assign({ id: 'ESSAI-09-27', aero: 'ESSAI', noms: ['09', '27'], a: { x: 0, y: 100, z: 0 }, b: { x: 1000, y: 100, z: 0 }, largeur: 45, longueur: 1000, surface: 'dur', pentes: [3, 3], portees: [24000, 24000] }, o), u = (avion, q, o) => N.utilisable(avion, q, 0, o || {});
  const court = u('comete', piste()), suite = u('comete', piste({ avant: [0, 600] }));
  ok('la chaussée qui continue après le seuil d’en face sert à s’arrêter', /^Piste de 1\u202f000\u00a0m/.test(court.raison) && suite.ok && !suite.raison, court.raison + ' / ' + (suite.raison || 'rien à dire'));
  const etroite = piste({ b: { x: 440, y: 100, z: 0 }, longueur: 440, pentes: [3, 0] }), v = (force) => u('cigale', etroite, { vent: { de: 270, force } }).raison;
  ok('le vent dans le dos qui fera remettre les gaz se dit avant la piste courte', /^Piste courte/.test(v(5.5)) && /^Vent arrière.*posez-vous à la main$/.test(v(6.5)), v(5.5) + ' / ' + v(6.5));
  const w = (monte, force) => u('zenith', piste({ b: { x: 1600, y: 100 + 1600 * monte, z: 0 }, longueur: 1600, pentes: [3, 0] }), { realiste: true, vent: { de: 270, force } }).raison;
  ok('la pente qui oblige à finir à la main se dit avant la piste courte, et le vent qui fait remettre les gaz avant elle', /^Piste courte/.test(w(0, 5.5)) && /^Piste en forte pente.*à la main$/.test(w(-0.03, 5.5)) && /^Vent arrière.*à la main$/.test(w(-0.03, 6.5)), [w(0, 5.5), w(-0.03, 5.5), w(-0.03, 6.5)].join(' / '));
  const arbat = preparer('zenith', { de: 'ORBI', vers: 'IQ-0065', versP: '15' }, { realiste: true }); ok('… le plan vers Arbat 15 l’annonce, là où le pilote automatique rend la main', !arbat.refus && arbat.alertes.some((x) => /forte pente.*à la main$/.test(x)), arbat.refus || arbat.alertes.join(' ; '));
  const ferme = piste({ b: { x: 3000, y: 100, z: 0 }, longueur: 3000, pentes: [3, 0], portees: [24000, 1500] }), t = (avion) => u(avion, ferme, { decollage: true });
  ok('un avion de ligne ne décolle pas vers un axe barré, un petit si', IDS.every((id) => V.AVIONS[id].moteur.genre === 'jet' ? !t(id).ok && /^Relief trop proche/.test(t(id).raison) : t(id).ok), t('comete').raison);
  let r = preparer('zenith', { de: 'LSME', vers: 'EDJA' }, { vent: { de: 277, force: 8.8 } }); ok('jamais le bout qui a 6 m/s ou plus dans le dos quand l’autre convient', !r.refus && r.destination.sens === '24', r.refus || r.destination.sens);
  const alertes = (avion, de, vers, versP) => preparer(avion, { de, vers, versP }).alertes.join(' ; '), a = ['comete', 'zenith', 'pelican'].map((id) => alertes(id, 'EDDS', 'LSMM', '28')), b = alertes('comete', 'LDDU', 'LDSP', '23');
  ok('trop haut pour un avion de ligne à la sortie des montagnes : à la main, dit d’avance', /posez-vous à la main/.test(a[0]) && /posez-vous à la main/.test(a[1]) && /descente en tournant/.test(a[2]) && !/montagnes/.test(b), a[0] + ' / ' + a[2] + ' / ' + b);
  /* sept kilomètres d’axe dégagé : il descend en cercles dans la vallée (volé 68 fois sur 68) ; Calvi 36 ne lui en laisse que six et demi (0 sur 10), Samedan est trop haut */
  const vallees = [['LFSB', 'LSGS', '07', 159.8], ['LDSB', 'LYTV', '32', 307.5], ['LFMN', 'LFKC', '36', 0], ['LIME', 'LSZS', '21', 190]].map(([de, vers, versP, d]) => preparer('comete', { de, vers, versP }, { vent: { de: d, force: 5 } }).alertes.join(' ; '));
  ok('… mais pas là où il a la place de descendre en tournant : le plan le dit, et le laisse faire', vallees.slice(0, 2).every((x) => /descente en tournant/.test(x) && !/à la main/.test(x)) && vallees.slice(2).every((x) => /posez-vous à la main/.test(x)), vallees.join(' / '));
  /* neuf arrivées sur 51 y renonçaient sans que le joueur sache où aller ; les bouts et les terrains proposés ici ont été volés */
  const ou = (l) => (/Pilote automatique\u00a0: choisissez ([^;]*?)(?: ;|$)/.exec(l) || [])[1], samedan = ['LIPZ', 'LIME'].map((de) => preparer('comete', { de, vers: 'LSZS' }, { vent: { de: 190, force: 5.5 } }).alertes.join(' ; ')), auto = preparer('zenith', { de: 'URKA', vers: 'URKG' }, { vent: { de: 183, force: 5.77 } }), choisi = preparer('zenith', { de: 'URKA', vers: 'URKG', versP: '19' }, { vent: { de: 183, force: 5.77 } }).alertes.join(' ; ');
  ok('… et le plan dit où le pilote automatique se pose : l’autre bout, sinon l’aéroport d’à côté', ou(a[0]) === 'la piste\u00a010' && ou(a[1]) === 'la piste\u00a010' && !ou(a[2]) && !ou(b) && ou(samedan[0]) === 'Bergame' && ou(samedan[1]) && ou(samedan[1]) !== 'Bergame' && ou(choisi) === 'la piste\u00a001', [a[0]].concat(samedan, choisi).map(ou).join(' / '));
  ok('… et quand le joueur n’a pas choisi la piste, c’est ce bout-là, même avec un peu de vent dans le dos', !auto.refus && auto.destination.sens === '01' && !/à la main/.test(auto.alertes.join()), auto.refus || auto.destination.sens + ' : ' + auto.alertes.join(' ; '));
  const guele = B.pistes('URKG')[0], doux = { de: 183, force: 5.77 }, sens = (nom) => guele.noms.indexOf(nom);
  ok('… la piste conseillée est aussi celle où il se pose, et il ne conseille pas l’autre', /\/01$/.test(N.meilleurePiste('zenith', 'URKG', doux, B, {}) || '') && N.barre('zenith', guele, sens('19'), B) && !N.barre('zenith', guele, sens('01'), B) && !N.barre('pelican', guele, sens('19'), B), N.meilleurePiste('zenith', 'URKG', doux, B, {}));
  const pres = (id, terrain, vent) => N.ailleurs(id, B.aeroport(terrain), vent, B, {});
  ok('… et l’aéroport de ligne le plus proche où il se pose, pour un avion de ligne seulement', pres('zenith', 'LSMM', doux) === 'Zurich' && pres('comete', 'LSZS', doux) === 'Bergame' && !pres('cigale', 'LSZS', doux), ['LSMM', 'LSZS'].map((id) => pres('zenith', id, doux)).join(' / '));
  r = preparer('cigale', { de: 'BIIS', deP: '08' }); const loin = preparer('cigale', { de: 'LFPO' }); ok('parti sans arrivée d’un terrain fermé par la montagne : prévenu', r.alertes.join() === 'Montagnes au départ\u00a0: montez en tournant' && !loin.alertes.length, r.alertes.join(' ; '));
  const l = [[{ aero: 'LFLB' }], [{ x: -400000, z: -600000, nom: 'Point' }]].map((par) => preparer('cigale', { par, debut: 'vol' })); ok('une étape, sans départ ni arrivée : le vol commence en l’air au-dessus du relief', l.every((x) => !x.refus && x.vol.points.length && x.depart.y > B.sommet(x.depart.x, x.depart.z, x.depart.x, x.depart.z, 4000) + 100), l.map((x) => x.refus || f(x.depart.y, 0) + ' m').join(', '));
});

/* --- les aiguilles --- */
tache('ils', (ok) => {
  const sortie = {}, mal = [], cas = [['LFPG-08R-26L', 1, 3], ['LSGS-07-25', 1, 4.5], ['LICR-11-29', 1, 6], ['LFLJ-04-22', 1, 3.5]];
  cas.forEach(([id, s, plan]) => {
    const q = B.piste(id), S = PA.sensPiste(q, s, V.AVIONS.comete), en = (d, c, h) => ({ x: S.x - S.ux * d - S.uz * c, y: S.y + h, z: S.z - S.uz * d + S.ux * c }), vise = S.lg > 2000 ? 300 : S.lg > 900 ? 150 : 60, tg = Math.tan(plan * RAD), lit = (d, c, h) => N.ils(q, s, en(d, c, h), sortie);
    const sur = (d) => (d + vise) * tg, t = (nom, oui) => { if (!oui) mal.push(id + ' : ' + nom + ' ' + JSON.stringify(sortie)); };
    let r = lit(8000, 0, sur(8000)); t('au milieu', r === sortie && r.actif && r.planRecu && Math.abs(r.loc) < 1e-6 && Math.abs(r.pente) < 1e-6 && Math.abs(r.distance - 8000) < 0.1 && r.dme > 8000 && r.nom === q.noms[s] && Math.abs(r.plan - plan) < 1e-9 && Math.abs(ecart(r.cap - S.cap / RAD)) < 0.01 && r.freq === N.frequence(id, r.nom));
    r = lit(8000, 200, sur(8000)); t('à droite de l’axe : il est à gauche', r.loc < -0.1); r = lit(8000, -200, sur(8000) - 40); t('à gauche et trop bas', r.loc > 0.1 && r.pente > 0.1);
    const ant = 8000 + 0.8 * S.lg + 200; r = lit(8000, -ant * Math.tan(2.5 * RAD) * 0.5, sur(8000)); t('à 1,25° : la moitié', Math.abs(r.loc - 0.5) < 0.01); r = lit(8000, -4000, sur(8000)); t('en butée', r.loc === 1);
    r = lit(8000, 0, (8000 + vise) * Math.tan((plan + 0.35) * RAD)); t('0,35° trop haut : la moitié', Math.abs(r.pente + 0.5) < 0.02);
    r = lit(47000, 0, 2000); t('à 47 km, rien', !r.actif && r.loc === 0); r = lit(25000, 0, 1500); t('à 25 km, l’axe sans le plan', r.actif && !r.planRecu && r.pente === 0); r = lit(8000, 9000, 500); t('à plus de 35°, rien', !r.actif); r = lit(-S.lg - 3000, 0, 300); t('derrière, rien', !r.actif);
    r = lit(-vise, 0, 5); t('au toucher, l’axe seulement', r.actif && !r.planRecu);
    /* les mêmes aiguilles que le directeur de vol du pilote automatique */
    const O = AIDE.monde({ x: S.x, z: S.z }, { rayon: 1000 }), a = V.creer('comete', { x: S.x - S.ux * 9000 + S.uz * 150 - O.origine.x, z: S.z - S.uz * 9000 - S.ux * 150 - O.origine.z, y: S.y + sur(9000) + 30, cap: S.cap / RAD, vitesse: 90 }), p = PA.creer('comete'), m = { sol: O.sol, vent: O.vent, hauteur: O.hauteur, pistes: O.pistes };
    p.mode({ approche: id + '/' + q.noms[s] }); const g = p.guide(a, m), k = N.ils(q, s, { x: a.x + O.origine.x, y: a.y, z: a.z + O.origine.z, avion: 'comete' }, {}); t('comme le directeur de vol (' + f(g.ecartLateral) + ' m, ' + f(g.ecartVertical) + ' m)', k.loc > 0 && Math.abs(g.ecartLateral + 150) < 5 && Math.sign(k.pente) === -Math.sign(g.ecartVertical));
  });
  ok('axe, plan, portées et butées sur des pentes de 3 à 6°', !mal.length, sans(mal));
  const n = B.piste('nice-04r'), S = PA.sensPiste(n, 0, V.AVIONS.comete), r = N.ils(n, 0, { x: S.x - S.ux * 6000, y: S.y + 330, z: S.z - S.uz * 6000 }); ok('Nice 04R : 109,95 et 3°', r.actif && r.freq === '109,95' && r.plan === 3);
});

/* --- où l’on en est, la route donnée au pilote, et un plan refait en vol --- */
tache('suivi', (ok) => {
  [['cigale', { de: 'LFLJ', vers: 'LFLP' }], ['comete', { de: 'LFMN', vers: 'LSGG' }], ['zenith', { de: 'LFPG', vers: 'LGAV', par: [{ aero: 'LIRF' }] }]].forEach(([avion, q]) => {
    const r = preparer(avion, q), v = r.vol, avant = JSON.stringify(v), l = v.points, mal = [], u = {}, S = PA.sensPiste(v.piste, v.approche.endsWith(v.piste.noms[1]) ? 1 : 0, V.AVIONS[avion]), T = N._.avionDe(avion);
    /* un avion en papier qui ne connaît que le cap rendu par suivi, et qui vire comme un vrai */
    let i = 0, x = v.depart.x, z = v.depart.z, cap = v.depart.cap, t = 0, reste = 1e12, remonte = 0, passes = 0;
    while (t < 1.3 * v.duree + 600) {
      const g = l[Math.min(i, l.length - 1)], h = i && i < l.length ? l[i - 1] : v.depart, vs = i < l.length ? Math.max(40, (g.dist - (h.dist || 0)) / (g.temps - (h.temps || 0))) : V.AVIONS[avion].vitesses.vref, s = N.suivi(v, { x, z, vsol: vs, route: cap }, i, u);
      if (s !== u || !Number.isFinite(s.dist + s.cap + s.ete + s.reste + s.arrivee + s.carburant + s.reserve) || s.ete < 0 || s.carburant < 0) { mal.push(JSON.stringify(s)); break; }
      if (s.i < i) mal.push('recule de ' + i + ' à ' + s.i); if (s.i > i) passes++; i = s.i; if (s.nom !== (i < l.length ? l[i].nom : 'Piste ' + S.nom)) mal.push('nom ' + s.nom);
      remonte += Math.max(0, s.reste - reste); reste = s.reste; if (i === l.length && s.dist < 1000) break;
      cap += Math.max(-1, Math.min(1, ecart(s.cap - cap) / (5 * vs / T.rayon(vs) / RAD))) * 5 * vs / T.rayon(vs) / RAD; x += vs * 5 * Math.sin(cap * RAD); z -= vs * 5 * Math.cos(cap * RAD); t += 5;
    }
    ok(v.nom + ' : à suivre son cap, on arrive devant la piste', !mal.length && i === l.length && u.dist < 1000 && Math.abs(ecart(cap - S.cap / RAD)) < 25 && remonte < 0.03 * v.longueur + 3000 && Math.abs(t / v.duree - 1) < 0.15 && u.arrivee < 90 && u.reserve === v.reserve, mal.length ? sans(mal) : passes + ' points passés, ' + f(t / 60, 0) + ' min (prévu ' + f(v.duree / 60, 0) + '), ' + (i < l.length ? 'arrêté à ' + l[i].nom : 'de ' + f(ecart(cap - S.cap / RAD), 0) + '° dans l’axe') + ', reste remonté de ' + f(remonte / 1000) + ' km');
    /* repris au milieu : jamais un point déjà passé */
    const faux = []; l.forEach((g, k) => { if (!k || g.genre === 'montee' || hyp(g.x - l[k - 1].x, g.z - l[k - 1].z) < 9000) return; const o = l[k - 1], x = o.x + 0.4 * (g.x - o.x) + 300, z = o.z + 0.4 * (g.z - o.z) - 300, a = { x, z, cap: capVers(o, g), vsol: 80 }, s = N.suivi(v, a, -1, {}).i, R = N.locale(v, { x: 40960, z: -81920 }, { x: x - 40960, z: z + 81920, cap: a.cap, route: a.cap, vsol: 80 }); if (s !== k || R.k !== k) faux.push('après ' + o.nom + ' : ' + s + ' et ' + R.k + ' au lieu de ' + k); if (Math.abs(R.points[k].x - (g.x - 40960)) > 0.01 || Math.abs(R.points[k].z - (g.z + 81920)) > 0.01 || R.points[k].alt !== g.alt || R.piste !== v.approche || R.points.length !== l.length) faux.push('route mal recopiée'); });
    ok(v.nom + ' : reprise en plein vol au bon point, le plan intact', !faux.length && avant === JSON.stringify(v), sans(faux));
  });
  const sans2 = preparer('cigale', { de: 'LFPO', par: [{ aero: 'LFOB' }, { aero: 'LFOP' }] }).vol, f2 = sans2.points[sans2.points.length - 1], s = N.suivi(sans2, { x: f2.x + 3000, z: f2.z, vsol: 50 }, sans2.points.length - 1, {}); ok('un plan sans piste s’arrête à son dernier point', s.i === sans2.points.length - 1 && s.nom === f2.nom && N.locale(sans2, { x: 0, z: 0 }, null).piste === null);
});
tache('depuis ici', (ok) => {
  const S = PA.sensPiste(B.piste('LFPG-08R-26L'), 1, V.AVIONS.comete), a = { x: S.x + 200000, y: 11000, z: S.z + 9000, cap: 270, vitesse: 230, carburant: 6000 }, v = N.depuisIci(a, 'LFPG-08R-26L/26L', { avion: 'comete', base: B });
  ok('à 200 km et 11 000 m : 21 à 25 minutes, une descente, jamais plus haut', !v.refus && v.duree > 21 * 60 && v.duree < 25 * 60 && v.points[0].alt <= 11000 && !juger(v, 'comete', CALME).length && !v.alertes.length, v.refus || f(v.duree / 60) + ' min, ' + juger(v, 'comete', CALME).concat(v.alertes).join(' ; '));
  const h = N.depuisIci({ x: S.x + 12000, y: 7000, z: S.z, cap: 270, vitesse: 200, carburant: 6000 }, 'LFPG-08R-26L/26L', { avion: 'comete', base: B }); ok('bien trop haut et trop près : un détour pour descendre', !h.refus && h.longueur > 70000 && h.points.some((q) => q.genre === 'descente') && !juger(h, 'comete', CALME).length, h.refus || f(h.longueur / 1000, 0) + ' km ' + juger(h, 'comete', CALME).join(' ; '));
  const d = N.depuisIci({ x: S.x - 30000, y: 1200, z: S.z + 2000, cap: 270, vitesse: 120, carburant: 6000 }, 'LFPG-08R-26L/26L', { avion: 'comete', base: B }); ok('la piste derrière : il en fait le tour', !d.refus && !juger(d, 'comete', CALME).length, d.refus || juger(d, 'comete', CALME).join(' ; '));
  const p = N.depuisIci(Object.assign({}, a, { x: S.x + 1500000, carburant: 2500 }), 'LFPG-08R-26L/26L', { avion: 'comete', base: B }); ok('trop peu de carburant : c’est dit', !p.refus && p.alertes.some((t) => /^Carburant insuffisant/.test(t)), (p.alertes || [p.refus]).join(' ; '));
  const c = N.depuisIci({ x: B.aeroport('LFLJ').x, y: 5000, z: B.aeroport('LFLJ').z + 60000, cap: 0, vitesse: 90, carburant: 1500 }, 'LFLJ-04-22/22', { avion: 'comete', base: B }); ok('en vol, une piste trop courte se dit mais ne s’interdit pas', !c.refus && c.alertes.some((t) => /piste de 500\u00a0m, il en faut/.test(t)), (c.alertes || [c.refus]).join(' ; '));
  const x = N.depuisIci(a, 'BIIS-08-26/08', { avion: 'cigale', base: B }), y = N.depuisIci(a, 'rien/01', { avion: 'cigale', base: B }); ok('un axe barré ou une piste inconnue se refusent', /^Relief dans l’axe/.test(x.refus) && !!y.refus && texteJuste(y.refus), x.refus + ' ; ' + y.refus);
});
tache('survol', (ok) => {
  const dit = (lat, lon) => { const p = AIDE.EU.versMonde(lon, lat); return N.survol(B, p.x, p.z); };
  const voir = (titre, l) => { const faux = l.filter((q) => dit(q[0], q[1]) !== q[2]).map((q) => dit(q[0], q[1]) + ' au lieu de ' + q[2]); ok(titre, !faux.length, faux.join(' ; ')); };
  voir('au-dessus d’une ville, son nom, pas celui de l’aérodrome d’à côté', [[48.858, 2.294, 'Près de Paris'], [51.5, -0.125, 'Près de Londres'], [45.923, 6.87, 'Près de Chamonix-Mont-Blanc'], [45.976, 7.658, 'Près de Zermatt'], [43.735, 7.42, 'Près de Monaco'], [37.98, 23.73, 'Près d’Athènes']]);
  voir('au-dessus de son aéroport aussi, et avec le bon article', [[49.01, 2.55, 'Près de Paris'], [45.726, 5.09, 'Près de Lyon'], [35.85, 14.48, 'Près de Malte'], [49.49, 0.11, 'Près du Havre'], [46.5, -1.78, 'Près des Sables-d’Olonne']]);
  voir('au large, la mer', [[50.2, -1, 'Manche'], [56, 3, 'Mer du Nord'], [43.2, 7.6, 'Mer Ligure'], [40, 6, 'Mer Méditerranée']]);
  voir('rien de connu à la ronde : il se tait', [[64.4, -16.8, ''], [38.3, 33.2, '']]);
});

/* --- vols entiers, du lâcher des freins à l’arrêt --- */
/* [avion, plan, réglages] ; réglages : mode, vent {de, force} au départ, vrai (celui de l’arrivée, si le temps a tourné), serre (faux : le cercle de descente et l’heure sont libres) */
const VOLS = [
  ['cigale', { de: 'LFLB', vers: 'LFLJ' }], ['cigale', { de: 'LFLJ', vers: 'LFLP' }, { mode: 'realiste' }], ['cigale', { de: 'LLBG', vers: 'LLMZ' }], ['mistral', { de: 'LFPN', vers: 'LFPT' }, { vent: { de: 300, force: 7, rafales: 3 } }],
  ['mistral', { de: 'LFMN', vers: 'LFMD' }], ['pelican', { de: 'LSGG', vers: 'LFLP' }], ['pelican', { de: 'LPPS', vers: 'LPMA' }, { mode: 'realiste', vent: { de: 40, force: 6 } }], ['pelican', { de: 'LIPB', vers: 'LOWI' }],
  ['comete', { de: 'LFMN', vers: 'LSGG' }], ['comete', { de: 'LSGG', vers: 'LFLL' }, { vent: { de: 170, force: 6 }, vrai: { de: 350, force: 12 }, tourne: true }], ['zenith', { de: 'LFPG', vers: 'EHAM' }, { mode: 'realiste', vent: { de: 250, force: 9, rafales: 4 } }], ['zenith', { de: 'EDDM', vers: 'LOWI' }],
  ['cigale', { de: 'LGSR', vers: 'LGKO', debut: 'vol' }], ['comete', { de: 'LFPG', vers: 'EHAM', debut: 'vol' }]
];
VOLS.forEach(([avion, q, o]) => tache('vols', (ok) => {
  o = Object.assign({ mode: 'assiste' }, o); const r = preparer(avion, q, { vent: o.vent || CALME, realiste: o.mode === 'realiste' }); if (r.refus) return ok(avion + ' ' + q.de + ' → ' + q.vers, false, r.refus);
  const R = voler(r, o), v = r.vol, libre = o.tourne || R.tours, k = R.t / v.duree, brule = r.depart.carburant - R.a.carburant, avance = R.suivi.every((s, i, l) => !i || s[0] >= l[i - 1][0]);
  ok(recit(r, R), R.fin === 'posé' && R.sur && R.bas > 90 && avance && (o.tourne ? R.piste : !R.remises) && R.a.carburant > (libre ? 0.5 : 0.8) * v.reserve && (libre || k > 0.85 && k < 1.2), R.fin === 'posé' ? 'brûlé ' + f(brule, 0) + ' kg (prévu ' + f(v.consomme, 0) + ')' : R.fin + ' ' + R.ev.join(', '));
}));

/* --- le départ en approche de toutes les pistes à guidage : en palier au-dessus du relief, ou déjà sur le plan, à portée du guidage, volets et train sortis --- */
tache('approches', (ok) => {
  const mal = []; let palier = 0, plan3 = 0, refus = 0, k = 0;
  B.aeroports.forEach((A) => B.pistes(A).forEach((q) => { if (q.longueur < 800) return; q.noms.forEach((nom, s) => {
    const avion = IDS[k++ % 5], S = PA.sensPiste(q, s, V.AVIONS[avion]); if (!S.plan) return; const r = preparer(avion, { vers: A.id, versP: nom, debut: 'approche' }); if (r.refus) { refus++; if (!texteJuste(r.refus)) mal.push(q.id + ' ' + r.refus); return; }
    const p = r.depart, d = -((p.x - S.x) * S.ux + (p.z - S.z) * S.uz), v = p.vitesse * Math.sqrt(V.densite(p.y) / 1.225), P = V.AVIONS[avion], sur = S.y + (d + S.vise) * S.tan, axe = r.vol.points[0], qui = avion + ' ' + q.id + '/' + nom + ' à ' + f(d / 1000) + ' km ';
    if (p.pente) { plan3++; if (Math.abs(p.y - sur) > 12 || d > Math.max(1500, N.portee(q, s)) + 1 || !p.train || !p.volets && P.crans.length > 1 || v > 1.4 * P.vitesses.vref || v < 0.95 * P.vitesses.vref) mal.push(qui + 'plan ' + f(p.y - sur) + ' m, ' + f(v / KT) + ' nœuds, volets ' + p.volets); }
    else { palier++; if (p.y > sur + 5 || p.y < B.sommet(p.x, p.z, axe.x, axe.z, 400) + 100 || d > 24000) mal.push(qui + 'palier ' + f(p.y - sur) + ' m sous le plan, sommet ' + f(B.sommet(p.x, p.z, axe.x, axe.z, 400) - p.y) + ' m'); }
  }); }));
  ok((palier + plan3) + ' départs en approche : ' + palier + ' en palier au-dessus du relief, ' + plan3 + ' sur le plan', palier > 1000 && plan3 > 200 && !mal.length, sans(mal));
});

/* --- déjà en approche : les cinq avions, des plans de 3 à 6°, la mer Morte et l’altiport ; et l’ILS tenu jusqu’en bas --- */
[['cigale', 'LFPG', '26L'], ['zenith', 'LFPG', '27R', 'realiste'], ['comete', 'LSGS', '25'], ['pelican', 'LSGS', '25', 'realiste'], ['zenith', 'LDSP', '23'], ['comete', 'LICR', '29', 'realiste'], ['mistral', 'LDZP', '02'], ['cigale', 'LICR', '29'], ['pelican', 'LDZP', '02'], ['comete', 'LLMZ', '01'], ['pelican', 'LFLJ', '22', 'realiste'], ['mistral', 'EHAM', '18R']].forEach(([avion, vers, versP, mode]) => tache('approches', (ok) => {
  const r = preparer(avion, { vers, versP, debut: 'approche' }, { realiste: mode === 'realiste' }); if (r.refus) return ok(avion + ' ' + vers, false, r.refus);
  const P = V.AVIONS[avion], d = r.depart, A = bout(r.piste), S = PA.sensPiste(A.q, A.s, P), k = N.ils(A.q, A.s, { x: d.x, y: d.y, z: d.z, avion }), vi = d.vitesse * Math.sqrt(V.densite(d.y) / 1.225), max = d.volets ? P.vitesses.vfe * (avion === 'comete' || avion === 'zenith' ? 1.35 : 1) : P.vitesses.croisiere, R = voler(r, { mode: mode || 'assiste', tMax: 600, plat: S.plan > 4 });
  const debut = R.vi0 > 1.15 * R.vs0 && vi < max && Math.abs(k.loc) < 0.02 && (!k.planRecu || k.pente > -0.1) && Math.abs(ecart(d.cap - S.cap / RAD)) < 0.1 && d.carburant > N._.FICHES[avion].reserve;
  ok((avion + ', approche à ' + String(S.plan).replace('.', ',') + '°, ' + mode).replace(', undefined', '').padEnd(38) + recit(r, R).slice(50), debut && R.fin === 'posé' && R.sur && !R.remises && !R.tours && R.axe < 0.35 && R.pente < 0.6, R.fin === 'posé' ? debut ? '' : 'départ : ' + f(vi / KT, 0) + ' nœuds, décrochage ' + f(R.vs0 / KT, 0) : R.fin + ' ' + R.ev.join(', '));
}));

/* ================================================================== un ouvrier : les essais qu’on lui donne, un par un */

if (process.argv[2] === '--ouvrier') {
  process.on('message', (i) => {
    if (i < 0) process.exit(0);
    const l = [], t = Date.now(); try { TACHES[i].fait((nom, oui, detail) => { l.push([nom, !!oui, detail || '']); }); } catch (e) { l.push([TACHES[i].nom, false, e.stack.split('\n').slice(0, 4).join(' ')]); }
    process.send({ i, l, ms: Date.now() - t });
  });
  process.send({ i: -1 });
} else principal();

async function principal() {
  const t0 = Date.now(), args = process.argv.slice(2), voir = args.includes('--voir'), filtre = args.filter((x) => !x.startsWith('--'))[0] || ''; let rates = 0, faits = 0;
  const ok = (nom, oui, detail, ms) => { faits++; if (!oui) rates++; console.log((oui ? '  OK  ' : '  RATÉ ') + nom + (detail ? '  [' + detail + ']' : '') + (voir && ms ? '  ' + ms + ' ms' : '')); };
  if (!filtre) {
    console.log('\n— le fichier —');
    const src = fs.readFileSync(FICHIER, 'utf8'), textes = [], code = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|\/(?:[^\/\n\\ ]|\\.)(?:[^\/\n\\]|\\.)*\/[gi]*(?=[.,)])|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, (m) => { if (/^['"]/.test(m)) textes.push(vm.runInNewContext(m)); return ' '; });
    ok('écrit en ES5', !/=>|`|\b(let|const|class|import|export|async|await)\b/.test(code), (code.match(/.{0,30}(=>|`|\b(let|const|class|import|export|async|await)\b).{0,30}/) || [''])[0]);
    ok('aucun DOM ni THREE', !/\b(document|window|THREE|navigator|localStorage|fetch|XMLHttpRequest)\b/.test(code));
    const mal = textes.filter((t) => /[a-zà-ÿ]'[a-zà-ÿ]/i.test(t) || /[^\u00a0]\s*[;!?](\s|$)/.test(t) && / /.test(t) || /[^\u00a0]:(\s|$)/.test(t)); ok('apostrophes et espaces insécables', !mal.length, mal.join(' | '));
    const bac = vm.createContext({}); vm.runInContext(src, bac); ok('se charge seul', vm.runInContext('typeof GG.sim.navigation.preparer', bac) === 'function');
  }
  const poids = { vols: 9, plans: 6, approches: 4 }, file = TACHES.map((t, i) => i).filter((i) => !filtre || TACHES[i].nom.includes(filtre)).sort((x, y) => (poids[TACHES[y].nom] || 1) - (poids[TACHES[x].nom] || 1) || x - y), res = [];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, require('os').cpus().length, file.length)) }, () => new Promise((fin) => {
    const o = fork(__filename, ['--ouvrier']); let en = -1;
    o.on('message', (m) => { if (m.i >= 0) res[m.i] = m; en = file.length ? file.shift() : -1; o.send(en); });
    o.on('exit', () => { if (en >= 0) res[en] = { l: [[TACHES[en].nom + ' : le processus s’est arrêté', false, '']], ms: 0 }; fin(); });
  })));
  const TITRES = { plans: 'plans au hasard', refus: 'refus', 'plans enregistrés': 'plans enregistrés', 'axe lointain': 'l’axe pris de loin', pistes: 'pistes et fréquences', avertissements: 'ce que le plan annonce', ils: 'aiguilles de l’ILS', suivi: 'suivi du plan', 'depuis ici': 'un plan refait en vol', survol: 'où l’on est', vols: 'vols entiers', approches: 'départs en approche' };
  Object.keys(TITRES).forEach((nom) => { const l = res.filter((m, i) => m && TACHES[i].nom === nom); if (l.length) console.log('\n— ' + TITRES[nom] + ' —'); l.forEach((m) => m.l.forEach((q) => ok(q[0], q[1], q[2], m.ms))); });
  console.log('\n' + (rates ? rates + ' ÉCHEC(S) sur ' + faits : 'TOUT EST BON (' + faits + ' contrôles)') + ' en ' + f((Date.now() - t0) / 1000) + ' s');
  process.exit(rates || !faits ? 1 : 0);
}
