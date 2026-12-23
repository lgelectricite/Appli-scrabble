/* Ciel d’Azur : le ralenti de cinéma (js/sim/avion-ralenti.js) : exactitude, mémoire, caméras, montage, lecteur. */
'use strict';
const fs = require('fs'), path = require('path'), v8 = require('v8'), vm = require('vm');
const R = path.join(__dirname, '..');
const T = require('./test_avion_vol.js'), V = T.V, O = require(R + '/js/sim/outils.js'), W = require(R + '/js/sim/monde.js'), Q = require(R + '/js/sim/avion-ralenti.js');
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const T0 = Date.now(), DEG = 180 / Math.PI, borne = T.borne;
const f = (x, d) => x.toFixed(d === undefined ? 1 : d);
let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n + (e ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e ? '  [' + e + ']' : '')); } }

const D = R + '/data/cote-azur/', donnees = { monde: JSON.parse(fs.readFileSync(D + 'monde.json')) };
['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'].forEach(n => { const b = fs.readFileSync(D + n + '.bin'); donnees[n] = O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); });
const ph = W.physique(donnees);

/* ce qu’un essai retient du vrai vol, image par image */
function photo(a) { return { t: a.temps, x: a.x, y: a.y, z: a.z, q: [a.q.x, a.q.y, a.q.z, a.q.w], cap: a.cap, tangage: a.tangage, roulis: a.roulis, vi: a.vi, vz: a.vz, volets: a.volets, train: a.train, contact: a.roues.map(r => r.contact), sol: a.auSol }; }
const angle = (e, q) => { let x = 0; const k = [e.q.x, e.q.y, e.q.z, e.q.w], s = k[0] * q[0] + k[1] * q[1] + k[2] * q[2] + k[3] * q[3] < 0 ? -1 : 1; for (let i = 0; i < 4; i++) x += (k[i] - s * q[i]) ** 2; return 2 * Math.asin(Math.min(1, Math.sqrt(x) / 2)) * 2 * DEG / 2; };

/* ================================================================== 1. exactitude */
console.log('Exactitude');
{
  ['cigale', 'mistral', 'pelican', 'comete'].forEach(id => [60, 30, 0].forEach(ips => {
    const m = T.plat(), a = V.creer(id, { y: 900, assistance: 'realiste', graine: 3 }), r = Q.creer({ secondes: 40 }), c = { gaz: 0.7, volets: 0, train: false, freins: 0 }, vrai = [], h = O.hasard(4);
    let t = 0; while (t < 25 && !a.casse) { const dt = ips ? 1 / ips : 0.012 + 0.03 * h(); c.tangage = 0.3 * Math.sin(t * 1.1); c.roulis = 0.6 * Math.sin(t * 0.7); c.lacet = 0.2 * Math.sin(t * 2); V.pas(a, c, m, dt); a.evenements.length = 0; t += dt; r.noter(a, null, a.temps); vrai.push(photo(a)); }
    let dp = 0, da = 0, dv = 0, n = 0; vrai.forEach(p => { if (p.t > r.fin || p.t < 0.3) return; const e = r.lire(p.t); n++; dp = Math.max(dp, Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z)); da = Math.max(da, angle(e, p.q)); dv = Math.max(dv, Math.abs(e.vi - p.vi), Math.abs(e.tangage - p.tangage)); });
    check(id + ' qui se débat, ' + (ips ? ips + ' images par seconde' : 'cadence irrégulière'), n > 400 && dp < 0.0006 && da < 0.006 && dv < 0.25, f(dp * 1000, 3) + ' mm, ' + f(da, 4) + '° au pire, ' + n + ' images');
  }));
}

{
  /* q et −q sont la même assiette : une note sur deux retournée ne doit rien changer */
  const r = Q.creer({ secondes: 20 }), a = V.creer('mistral', { y: 900 }), v = []; let pire = 0;
  for (let i = 0; i < 600; i++) { const t = i / 60, s = i % 5 < 2 ? -1 : 1, w = 2; a.q.x = 0; a.q.y = 0; a.q.z = s * Math.sin(w * t / 2); a.q.w = s * Math.cos(w * t / 2); a.w.x = a.w.y = 0; a.w.z = w; r.noter(a, null, t); v.push([t, [0, 0, Math.sin(w * t / 2), Math.cos(w * t / 2)]]); }
  v.forEach(p => { if (p[0] <= r.fin) pire = Math.max(pire, angle(r.lire(p[0]), p[1])); }); check('le signe du quaternion n’a pas d’importance', pire < 0.01, f(pire, 4) + '°');
}

/* ================================================================== 2. les vols d’essai : vrai relief, vrai modèle de vol */
const q04 = ph.pistes.find(p => p.id === 'nice-04r'), A = q04.a, B = q04.b, LG = q04.longueur, ux = (B.x - A.x) / LG, uz = (B.z - A.z) / LG, CAP = (Math.atan2(ux, -uz) * DEG + 360) % 360;
/* une ville d’essai : tours de 20 à 90 m, tous les 160 m, au nord de la piste et dans l’arrière-pays */
function obstacle(x, y, z, r) {
  const i = Math.round(x / 160), j = Math.round(z / 160), h = 20 + 70 * (((i * 7919 + j * 104729) % 97 + 97) % 97) / 97, bx = i * 160, bz = j * 160;
  if (z > -900 || Math.abs(x - bx) > 22 + r || Math.abs(z - bz) > 22 + r) return null;
  const haut = Math.max(0, ph.hauteur(bx, bz)) + h; return y - r < haut ? { type: 'immeuble', haut: haut } : null;
}
const toit = (x, z) => { const h = Math.max(0, ph.hauteur(x, z)), q = obstacle(x, h, z, 25); return q ? q.haut : h; };
const monde = { hauteur: ph.hauteur, obstacle: obstacle };
const S = (n) => ({ etat: { temps: 0, moteurs: Array.from({ length: n }, () => ({ n1: 0, n2: 0, egt: 0, huile: 4, vibration: 0, feu: false, force: 0, marche: true, phase: 'marche', extincteurs: [true, true] })), carburant: { gauche: 0, droite: 0 }, givre: { ailes: 0 }, hydro: { A: { pression: 200 } } }, effets: { train: { jambes: [1, 1, 1], bloque: false }, moteurs: [{ marche: true, poussee: 1 }] }, pannes: [] });
const VOLS = {};
function vol(nom, id, dep, T1, pil, s, apres) {
  const a = V.creer(id, dep), r = Q.creer({ secondes: 180, monde: monde }), vrai = [];
  T.voler(a, ph, T1, (b, c, t) => { if (s) apres(b, s, t); r.noter(b, s, b.temps); vrai.push(photo(b)); return pil(b, c, t); });
  VOLS[nom] = { r: r, a: a, vrai: vrai, id: id };
}
{
  const hr = V.preparer('comete').hRepos, L = 4200, p = T.pilote('comete', 'realiste', { y: A.y, pente: (B.y - A.y) / LG }); let vue = null, fin = 0;
  vol('atterrissage', 'comete', { x: A.x - ux * L, y: A.y + hr + (L + 300) * Math.tan(3 / DEG), z: A.z - uz * L, cap: CAP, vitesse: V.AVIONS.comete.vitesses.vref * 1.02, pente: -3, volets: 1, train: true, assistance: 'realiste', graine: 3 }, 130, (b, c) => {
    vue = vue || Object.create(b); const ex = b.x - A.x, ez = b.z - A.z; vue.x = -uz * ex + ux * ez; vue.z = -(ux * ex + uz * ez); vue.cap = (b.cap - CAP + 720) % 360; vue.route = (b.route - CAP + 720) % 360;
    if (b.casse) return false; const k = p(vue, c); if (k === false) { c.gaz = 0; c.freins = 1; return ++fin < 200; }
  }, S(2), (b, s, t) => { s.etat.temps = t; s.etat.moteurs[1].feu = t > 30 && t < 48; s.etat.moteurs[1].force = t > 30 && t < 48 ? borne((t - 30) / 4, 0, 1) : 0; s.etat.moteurs[0].n1 = 20 + t; s.etat.moteurs[1].phase = t > 40 ? 'arret' : 'marche'; s.effets.moteurs[0].poussee = 1 - t / 1000; });
  vol('décollage', 'comete', { x: A.x + ux * 200, y: A.y, z: A.z + uz * 200, auSol: true, cap: CAP, volets: 0.5, assistance: 'assiste', graine: 3 }, 100, (b, c, t) => { c.gaz = 1; c.freins = t < 4 ? 1 : 0; c.volets = b.hauteur > 200 ? 0 : 0.5; c.train = b.hauteur < 40; c.tangage = b.auSol ? (b.vi > V.AVIONS.comete.vitesses.vr ? 0.5 : 0) : b.altitude > 700 ? 0 : 0.45; c.roulis = t > 62 && t < 92 ? 0.7 : 0; return !b.casse; });
  vol('rase-mottes', 'cigale', { x: -9000, y: ph.hauteur(-9000, 2000) + 160, z: 2000, cap: 20, vitesse: 58, assistance: 'assiste', graine: 2 }, 120, (b, c, t) => { let hm = 0; for (let d = 0; d <= 14; d += 0.4) hm = Math.max(hm, (toit(b.x + b.v.x * d, b.z + b.v.z * d) + 40 - b.y) / Math.max(120, d * 58)); const g = borne(Math.atan(hm || -0.05) * DEG, -6, 8); c.gaz = borne(0.7 + g * 0.06, 0.2, 1); c.tangage = borne(T.manchePente(V.AVIONS.cigale, hm > 0 ? g + 1 : -4), -1, 1); c.roulis = 0.55 * Math.sin(t * 0.23); return !b.casse; });
  let it = 0;
  vol('voltige', 'mistral', { x: 4000, y: 700, z: 1500, cap: 250, vitesse: 85, assistance: 'realiste', graine: 2 }, 70, (b, c, t) => {
    c.gaz = b.vi > 95 ? 0.2 : 1; const w = b.w.x * DEG;          /* gaz réduits en piqué : la vitesse reste sous VNE */
    if (t > 4 && t < 11.5) { c.tangage = borne((52 - w) * 0.03, -1, 1); c.roulis = borne(b.w.z * 0.3, -1, 1); } else if (t > 16 && t < 20) { c.roulis = 1; c.tangage = 0.05; }
    else { const g = t > 26 ? (b.hauteur > 60 ? -12 : 0) : b.y < 600 ? 6 : 0, qC = borne((g - Math.atan2(b.vz, b.vsol) * DEG), -14, 14); c.roulis = borne(-b.roulis * 0.03 + b.w.z * 0.25, -1, 1); it = borne(it + (qC - w) * 0.0006, -0.4, 0.4); c.tangage = borne(it + (qC - w) * 0.03, -1, 1); }
    return !b.casse;
  });
}
{
  const v = VOLS.atterrissage, ev = v.r.evenements, to = ev.find(e => e.t === 'touche'), ix = v.vrai.findIndex(p => p.contact.some(Boolean));
  check('l’atterrissage d’essai est réussi et ses moments sont notés', !v.a.casse && !!to && Math.abs(to.temps - v.vrai[ix].t) < 0.02 && Math.abs(to.vz + v.vrai[ix - 1].vz) < 0.02 && ev.some(e => e.t === 'feu' && e.moteur === 2) && ev.some(e => e.t === 'feu-eteint') && ev.some(e => e.t === 'arret'), ev.map(e => e.t + ' ' + f(e.temps)).join(', ') + ' ; toucher à ' + f(to.vz, 2) + ' m/s');
  let dp = 0, da = 0; v.vrai.forEach(p => { if (Math.abs(p.t - to.temps) > 2) return; const e = v.r.lire(p.t); dp = Math.max(dp, Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z)); da = Math.max(da, angle(e, p.q)); });
  check('au toucher des roues aussi, au centimètre', dp < 0.01 && da < 0.05, f(dp * 1000, 2) + ' mm, ' + f(da, 3) + '°');
  const contact = t => v.r.lire(t, {}).roues.some(q => q.contact); check('les roues touchent au bon instant', !contact(to.temps - 0.03) && contact(to.temps + 0.01));
  check('décollage et train rentré notés', VOLS['décollage'].r.evenements.some(e => e.t === 'decollage') && VOLS['décollage'].r.evenements.some(e => e.t === 'train' && e.txt === 'rentré'), VOLS['décollage'].r.evenements.map(e => e.t + ' ' + f(e.temps)).join(', '));
  check('voltige notée', VOLS.voltige.r.evenements.some(e => e.t === 'voltige'));
}

/* ================================================================== 3. l’état rendu suffit à dessiner */
console.log('État rendu');
{
  const v = VOLS.atterrissage, a = v.a, e = v.r.lire(v.r.fin, {}), manque = [];
  (function compare(x, y, ou) { Object.keys(x).forEach(k => { if (k.charAt(0) === '_' || k === 'nom' || k === 'assistance' || k === 'evenements') return; const p = x[k], q = y[k]; if (q === undefined) manque.push(ou + k); else if (p && typeof p === 'object' && !Array.isArray(p)) compare(p, q, ou + k + '.'); else if (Array.isArray(p)) p.forEach((z, i) => { if (z && typeof z === 'object') compare(z, q[i] || {}, ou + k + i + '.'); else if (Math.abs(z - q[i]) > 1e-4 * (1 + Math.abs(z))) manque.push(ou + k + i + ' ' + z + '≠' + q[i]); }); else if (typeof p === 'number' && !/^(temps|altitude)$/.test(k) && Math.abs(p - q) > 2e-3 * (1 + Math.abs(p)) && Math.abs(p) > 1e-3) manque.push(ou + k + ' ' + p + '≠' + q); else if (typeof p === 'boolean' && p !== q) manque.push(ou + k); }); })(a, e, '');
  check('toutes les grandeurs de l’état de vol sont rendues', !manque.length, manque.slice(0, 6).join(', '));
  /* ce que lit avion-modeles.js : relevé dans son propre code */
  const src = fs.readFileSync(R + '/js/sim/avion-modeles.js', 'utf8'), i0 = src.indexOf('    function maj(e, dt) {'), lus = new Set((src.slice(i0, i0 + 9000).match(/\be\.([a-zA-Z]+)/g) || []).map(x => x.slice(2)));
  const facultatifs = ['nuit', 'trappes', 'moteur', 'givre', 'feux'], absents = [...lus].filter(k => !(k in e) && !facultatifs.includes(k));
  check('rien ne manque de ce que lit le dessin de l’avion', i0 > 0 && lus.size > 12 && !absents.length, lus.size + ' champs lus' + (absents.length ? ', absents : ' + absents.join() : ''));
  const x = v.r.lire(35), m = x.systemes.etat.moteurs;
  check('miroir des systèmes : nombres, oui ou non, textes, listes', m.length === 2 && m[1].feu === true && m[1].force > 0.9 && m[0].feu === false && Math.abs(m[0].n1 - 55) < 0.3 && m[1].phase === 'marche' && m[0].extincteurs[1] === true && x.systemes.etat.hydro.A.pression === 200 && Math.abs(x.effets.moteurs[0].poussee - 0.965) < 1e-3 && v.r.lire(45).systemes.etat.moteurs[1].phase === 'arret' && v.r.lire(20).systemes.etat.moteurs[1].feu === false);
  if (fs.existsSync(R + '/js/sim/avion-systemes.js')) {
    let Y = null; try { Y = require(R + '/js/sim/avion-systemes.js'); } catch (err) { Y = null; }
    if (Y && Y.creer) {
      const b = V.creer('comete', { y: 900 }), s = Y.creer('comete', { depart: 'vol', graine: 1 }), r = Q.creer({ secondes: 20 }), mil = { exterieur: 10, givrage: 0, pluie: 0 }; let bon = true;
      for (let i = 0; i < 600; i++) { s.pas(b, mil, 1 / 60); V.pas(b, { gaz: 0.6 }, T.plat(), 1 / 60); r.noter(b, s, b.temps); }
      const y = r.lire(r.fin), n = JSON.stringify(s.etat).length, k = JSON.stringify(Object.keys(s.etat)) === JSON.stringify(Object.keys(y.systemes.etat).filter(j => j in s.etat)); bon = k && Math.abs(y.systemes.etat.moteurs[0].n1 - s.etat.moteurs[0].n1) < 1;
      check('les vrais systèmes passent dans le miroir', bon, n + ' caractères d’état');
    } else console.log('  (js/sim/avion-systemes.js pas encore terminé : miroir essayé sur la structure annoncée)');
  }
}

{
  /* un avion que ce fichier ne connaît pas : quatre moteurs, dix roues */
  const b = V.creer('comete', { y: 900 }), s = S(4), r = Q.creer({ secondes: 30, monde: monde }), a = Object.create(b); a.id = 'geant'; a.regimes = [0.1, 0.2, 0.3, 0.4]; a.roues = Array.from({ length: 10 }, () => ({ contact: false, tasse: 0 }));
  for (let i = 0; i < 1200; i++) { V.pas(b, { gaz: 0.6 }, T.plat(), 1 / 60); b.evenements.length = 0; s.etat.moteurs[3].feu = i > 400; r.noter(a, s, i / 60); }
  const e = r.lire(10, {}), feu = r.evenements.find(q => q.t === 'feu'), v = r.camera(10, 'moteur', {}), ok = Q.PLANS.every(p => { const c = r.camera(9, p.id, {}); return isFinite(c.x + c.y + c.z + c.fov); });
  check('avion inconnu, quatre moteurs : tout tient', e.regimes.length === 4 && Math.abs(e.regimes[3] - 0.4) < 1e-6 && e.systemes.etat.moteurs.length === 4 && feu && feu.moteur === 4 && ok && Math.hypot(v.x - e.x, v.z - e.z) < 60);
}

/* ================================================================== 4. mémoire */
console.log('Mémoire');
{
  const r = Q.creer({ secondes: 60 }), a = V.creer('cigale', { y: 1500 }), m = T.plat(), c = { gaz: 0.6 }, vrai = [], s = S(1); let o1 = 0, faux = 0, court = 1e9;
  for (let i = 0; i < 60 * 400; i++) { c.roulis = 0.3 * Math.sin(i / 400); V.pas(a, c, m, 1 / 60); a.evenements.length = 0; a.gouvernes.aileron = Math.sin(i); if (i % 3000 === 0) r.evenement('largage', { txt: 'colis' }, a.temps); r.noter(a, s, a.temps); vrai.push(photo(a)); if (i === 100) o1 = r.octets; if (i > 60 * 70) court = Math.min(court, r.duree); }
  vrai.forEach(p => { if (p.t < r.debut || p.t > r.fin) return; const e = r.lire(p.t); if (Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) > 0.02) faux++; });
  check('le tampon tourne : 400 s de vol, les 60 dernières gardées, toujours exactes', court >= 59.9 && r.duree <= 60.001 && !faux && Math.abs(r.fin - a.temps) < 0.05, 'de ' + f(r.debut) + ' à ' + f(r.fin) + ' s');
  check('la mémoire ne bouge pas', r.octets === o1, f(o1 / 1024, 0) + ' Ko pour 60 s');
  check('les vieux moments sont oubliés', r.evenements.every(e => e.temps >= r.debut) && r.evenements.length >= 1 && r.evenements.length < 4, r.evenements.length + ' gardé(s)');
  const g = Q.creer({ secondes: 180 }); g.noter(a, s, 1); check('trois minutes : la taille annoncée', g.octets < 3.2e6, f(g.octets / 1048576, 2) + ' Mo');
  const lot = (n) => { for (let i = 0; i < n; i++) { a.temps += 1 / 60; a.x += a.v.x / 60; a.z += a.v.z / 60; r.noter(a, s, a.temps); } };
  /* la meilleure de cinq mesures : une machine occupée ne fait que ralentir */
  const mesure = (fn, n) => { let us = 1e9, o = 1e9; for (let k = 0; k < 5; k++) { gc(); const m0 = process.memoryUsage().heapUsed, h = process.hrtime.bigint(); fn(n); us = Math.min(us, Number(process.hrtime.bigint() - h) / 1e3 / n); o = Math.min(o, (process.memoryUsage().heapUsed - m0) / n); } return [us, o]; };
  lot(8000); const [us, oc] = mesure(lot, 2000);
  check('noter une image : rapide, et à peine quelques nombres passagers', us < 60 && oc < 2000, f(us) + ' µs, ' + f(oc, 0) + ' octets de nombres passagers');
  const cam = (n) => { for (let i = 0; i < n; i++) { r.lire(r.debut + (i % 3000) / 60, e); r.camera(r.debut + (i % 3000) / 60, 'auto', vue); } }, e = r.lire(r.fin, {}), vue = {};
  r.preparer(); cam(6000); const [uc, occ] = mesure(cam, 2000);
  check('relire et filmer une image : rapide, et à peine quelques nombres passagers', uc < 120 && occ < 5000, f(uc) + ' µs, ' + f(occ, 0) + ' octets de nombres passagers');
}
{
  /* reprise au point de passage : le temps recule et l’avion est déplacé */
  const r = Q.creer({ secondes: 60, monde: monde }), a = V.creer('cigale', { x: 0, y: 900, z: 0 }), m = T.plat(), c = { gaz: 0.6 };
  for (let i = 0; i < 1200; i++) { V.pas(a, c, m, 1 / 60); r.noter(a, null, i / 60); }
  r.evenement('panne', {}, 19); V.replacer(a, { x: 3000, y: 700, z: -2000, cap: 90 }); for (let i = 0; i < 600; i++) { V.pas(a, c, m, 1 / 60); r.noter(a, null, 10 + i / 60); }
  const u = r.lire(9.9, {}), w = r.lire(10.05, {}), n = r.lire(9.99, {});
  check('reprise en arrière : la suite abandonnée est effacée, rien entre les deux', Math.abs(r.fin - 19.98) < 0.06 && !r.evenements.some(e => e.t === 'panne') && Math.hypot(u.x, u.z) < 700 && Math.hypot(w.x - 3000, w.z + 2000) < 60 && Math.hypot(n.x - u.x, n.z - u.z) < 20);
  let pire = 0, num = null, p = null, autres = 0; for (let t = r.debut; t < r.fin; t += 1 / 60) { const s = r.camera(t, 'poursuite', {}), e = r.lire(t); pire = Math.max(pire, Math.hypot(s.x - e.x, s.y - e.y, s.z - e.z)); if (p && Math.hypot(s.x - p.x, s.z - p.z) > 20) autres += s.numero !== num ? 1 : 100; num = s.numero; p = s; }
  check('la caméra saute avec l’avion, en une coupe franche', pire < 25 && autres === 1, 'jamais à plus de ' + f(pire) + ' m');
  r.vider(); check('vider', r.duree === 0 && r.evenements.length === 0 && isFinite(r.camera(3, 'auto', {}).x) && r.lire(2).x === r.lire(2).x);
}

/* ================================================================== 5. les caméras */
console.log('Caméras');
{
  const dt = 1 / 60, noms = Q.PLANS.map(p => p.id);
  check('les plans de l’interface sont là', ['poursuite', 'aile', 'tour', 'piste', 'passage', 'poste', 'drone', 'auto'].every(p => noms.includes(p)));
  Object.keys(VOLS).forEach(nom => {
    const v = VOLS[nom], r = v.r, L = Q.creer ? V.AVIONS[v.id].longueur : 0, bilan = []; let mal = [];
    noms.forEach(plan => {
      let sol = 1e9, dans = 0, acc = 0, rot = 0, foc = 0, num = null, p1 = null, p2 = null, d1 = null, d2 = null, f1 = 0, f2 = 0, h2 = null, h1 = null, coupes = 0, fou = 0, hors = 0, n = 0, bascule = 0;
      for (let t = r.debut + 0.2; t <= r.fin; t += dt) {
        const s = r.camera(t, plan), e = r.lire(t), p = [s.x, s.y, s.z], l = Math.hypot(s.cible.x - s.x, s.cible.y - s.y, s.cible.z - s.z), d = [(s.cible.x - s.x) / l, (s.cible.y - s.y) / l, (s.cible.z - s.z) / l], h = [s.haut.x, s.haut.y, s.haut.z]; n++;
        if (!isFinite(s.x + s.y + s.z + s.fov + d[0] + h[1]) || s.fov < 1 || s.fov > 75) fou++;
        sol = Math.min(sol, s.y - Math.max(0, ph.hauteur(s.x, s.z))); if (s.vue !== 'pilote' && obstacle(s.x, s.y, s.z, 0.5)) dans++;
        /* l’avion est-il dans le cadre ? (écran deux fois plus large que haut ; hors vues fixées sur l’avion) */
        if (!['aile', 'moteur', 'poste'].includes(s.plan)) { const vx = e.x - s.x, vy = e.y - s.y, vz = e.z - s.z, q = (vx * d[0] + vy * d[1] + vz * d[2]) / Math.hypot(vx, vy, vz); if (Math.acos(Math.min(1, q)) * DEG > s.fov * 0.5) hors++; }
        if (s.numero !== num) { coupes++; num = s.numero; p1 = p2 = d1 = d2 = h1 = h2 = null; f1 = f2 = 0; }
        if (p2) {
          const A3 = (a, b, c) => Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1], a[2] - 2 * b[2] + c[2]) / dt / dt;
          if (!['aile', 'moteur', 'poste'].includes(s.plan)) { acc = Math.max(acc, A3(p, p1, p2)); rot = Math.max(rot, A3(d, d1, d2)); bascule = Math.max(bascule, A3(h, h1, h2)); foc = Math.max(foc, Math.abs(s.fov - 2 * f1 + f2) / dt / dt); }
        }
        p2 = p1; p1 = p; d2 = d1; d1 = d; h2 = h1; h1 = h; f2 = f1; f1 = s.fov;
      }
      const volt = nom === 'voltige', ok = !fou && sol > 0.4 && !dans && acc < (volt ? 80 : 14) && rot < (volt ? 14 : 5) && bascule < (volt ? 8 : 0.6) && foc < (volt ? 160 : 90) && hors === 0;
      if (!ok) mal.push(plan + ' : sol ' + f(sol) + ', obstacle ' + dans + ', acc ' + f(acc) + ', rot ' + f(rot, 2) + ', bascule ' + f(bascule, 2) + ', focale ' + f(foc, 0) + ', hors cadre ' + hors + '/' + n + ', fou ' + fou);
      if (plan === 'auto' || plan === 'poursuite' || plan === 'drone') bilan.push(plan + ' : ' + f(sol) + ' m du sol, ' + f(acc) + ' m/s², ' + f(rot, 2) + ' rad/s²');
    });
    check(nom + ' (' + v.id + ', ' + f(r.duree, 0) + ' s) : neuf plans, ni sous terre ni dans un immeuble, l’avion dans le cadre, aucun à-coup', !mal.length, mal.length ? mal.join(' | ') : bilan.join(' ; '));
  });
  /* près des immeubles, pour de bon : la caméra doit avoir eu à les éviter */
  const v = VOLS['rase-mottes']; let pres = 0, dedans = 0; v.vrai.forEach((p, i) => { if (i % 10 === 0 && obstacle(p.x, p.y - 40, p.z, 45)) pres++; if (obstacle(p.x, p.y, p.z, 5)) dedans++; });
  check('l’essai de rase-mottes passe bien juste au-dessus des immeubles', pres > 40 && !dedans, pres + ' instants à moins de 85 m d’un toit');
  /* une gorge étroite : l’avion passe entre deux parois de 150 m, les caméras qui l’entourent n’y tiennent pas */
  const gorge = (x, z) => 150 * O.lisse(20, 60, Math.abs(z)) * O.lisse(-1600, -1380, x) * (1 - O.lisse(-600, -400, x)), lent = Q.creer({ secondes: 60, monde: { hauteur: gorge, obstacle: null } }), a = V.creer('comete', { x: -2000, y: 90, z: 0, cap: 90, vitesse: 80 });
  for (let t = 0; t < 50; t += 1 / 60) { a.x = -2000 + 80 * t; a.y = 75; a.v.x = 80; a.v.y = a.v.z = 0; a.w.x = a.w.y = a.w.z = 0; lent.noter(a, null, t); }
  let mini = 1e9, acc = 0, monte = 0; ['drone', 'poursuite'].forEach(p => { let y1 = null, y2 = null; for (let t = 0.2; t < 49.8; t += 1 / 60) { const s = lent.camera(t, p); mini = Math.min(mini, s.y - gorge(s.x, s.z)); monte = Math.max(monte, s.y - a.y); if (y2 !== null) acc = Math.max(acc, Math.abs(s.y - 2 * y1 + y2) * 3600); y2 = y1; y1 = s.y; } });
  check('une gorge trop étroite pour la caméra : elle passe au-dessus des parois, en souplesse', mini > 2 && monte > 60 && acc < 20, 'montée de ' + f(monte, 0) + ' m, au plus près ' + f(mini) + ' m, accélération verticale ' + f(acc) + ' m/s²');
  let cache = 0, nb = 0; for (let t = 0.2; t < 49.8; t += 0.05) { const s = lent.camera(t, 'auto', {}), e = lent.lire(t); nb++; for (let u = 0.05; u < 0.95; u += 0.05) if (s.y + (e.y - s.y) * u < gorge(s.x + (e.x - s.x) * u, s.z + (e.z - s.z) * u) - 0.5) { cache++; break; } }
  check('dans cette gorge, la paroi ne cache presque jamais l’avion', cache < 0.05 * nb, cache + ' images sur ' + nb + ' ; plans : ' + lent.plans().map(p => p.plan).join(' '));
  /* une rue entre deux rangées d’immeubles de 110 m : le sol est plat, seuls les immeubles gênent */
  const mur = (x, y, z, r) => Math.abs(z) + r > 24 && Math.abs(z) - r < 260 && x + r > -1600 && x - r < 700 && y - r < 110 ? { type: 'immeuble', haut: 110 } : null, rue = Q.creer({ secondes: 60, monde: { hauteur: () => 0, obstacle: mur } });
  for (let t = 0; t < 50; t += 1 / 60) { a.x = -2000 + 80 * t; a.y = 60; rue.noter(a, null, t); }
  const dans = {}, masque = {}; Q.PLANS.forEach(p => { if (['aile', 'moteur', 'poste'].includes(p.id)) return; for (let t = 0.2; t < 49.8; t += 0.05) { const s = rue.camera(t, p.id, {}); if (mur(s.x, s.y, s.z, 0.5) && s.vue === 'exterieur') dans[p.id] = (dans[p.id] || 0) + 1; if (p.id === 'auto') { const e = rue.lire(t); for (let u = 0.05; u < 0.9; u += 0.05) if (mur(s.x + (e.x - s.x) * u, s.y + (e.y - s.y) * u, s.z + (e.z - s.z) * u, 0.1)) { masque.n = (masque.n || 0) + 1; break; } } } });
  check('une rue entre des immeubles : jamais dedans, l’avion presque toujours visible', !Object.keys(dans).length && (masque.n || 0) < 60, JSON.stringify(dans) + ' ; avion caché sur ' + (masque.n || 0) + ' images sur 992');
}

/* ================================================================== 6. le montage */
console.log('Montage automatique');
{
  Object.keys(VOLS).forEach(nom => {
    const r = VOLS[nom].r, l = r.plans(), d = l.map(p => p.t1 - p.t0); let trous = 0, rep = 0;
    l.forEach((p, i) => { if (i) { if (Math.abs(p.t0 - l[i - 1].t1) > 1e-6) trous++; if (p.plan === l[i - 1].plan) rep++; } });
    check(nom + ' : ' + l.length + ' plans, sans trou ni répétition', !trous && !rep && Math.abs(l[0].t0 - r.debut) < 1e-6 && Math.abs(l[l.length - 1].t1 - r.fin) < 1e-6 && Math.min.apply(null, d) > 2.1 && Math.max.apply(null, d) < 13 && new Set(l.map(p => p.plan)).size >= (nom === 'voltige' ? 4 : 5), 'de ' + f(Math.min.apply(null, d)) + ' à ' + f(Math.max.apply(null, d)) + ' s ; ' + l.map(p => p.plan).join(' '));
  });
  const r = VOLS.atterrissage.r, ev = t => r.evenements.find(e => e.t === t), plan = t => r.camera(t, 'auto', {}).plan, to = ev('touche').temps, feu = ev('feu');
  check('le toucher se voit du bord de piste, l’incendie du côté du bon moteur', plan(to) === 'piste' && plan(feu.temps + 1) === 'moteur', plan(to) + ', ' + plan(feu.temps + 1));
  const s = r.camera(feu.temps + 1, 'auto', {}), e = r.lire(feu.temps + 1), cx = (s.x - e.x) * Math.cos(e.cap / DEG) + (s.z - e.z) * Math.sin(e.cap / DEG);
  check('moteur 2 en feu : la caméra est à droite', cx > 4, f(cx) + ' m à droite');
  const p = r.camera(to, 'auto', {}); check('bord de piste : au ras du sol, hors de la piste', p.y - ph.hauteur(p.x, p.z) < 2 && Math.abs((p.x - A.x) * -uz + (p.z - A.z) * ux) > q04.largeur / 2 + 5, f(p.y - ph.hauteur(p.x, p.z), 2) + ' m du sol, à ' + f(Math.abs((p.x - A.x) * -uz + (p.z - A.z) * ux), 0) + ' m de l’axe');
  const dec = VOLS['décollage'].r, tk = dec.evenements.find(q => q.t === 'decollage').temps; check('l’envol aussi', dec.camera(tk, 'auto', {}).plan === 'piste');
  /* accès dans n’importe quel ordre : même image */
  const ref = [], h = O.hasard(9); for (let i = 0; i < 400; i++) ref.push([r.debut + h() * r.duree, Q.PLANS[i % 9].id]); const lu = ref.map(x => JSON.stringify(r.camera(x[0], x[1], {}))); let diff = 0; for (let i = 399; i >= 0; i--) if (JSON.stringify(r.camera(ref[i][0], ref[i][1], {})) !== lu[i]) diff++;
  check('marche arrière, sauts : la même image au même instant', diff === 0, '400 instants tirés au sort');
  const z = VOLS['décollage'].r; let ms = 1e9; for (let k = 0; k < 3; k++) { const h0 = process.hrtime.bigint(); z.evenement('bidon', {}, 5); z.preparer(); ms = Math.min(ms, Number(process.hrtime.bigint() - h0) / 1e6); } check('préparer le montage : un clin d’œil', ms < 400, f(ms, 0) + ' ms pour ' + f(z.duree, 0) + ' s de vol');
  /* accident : on garde ses distances */
  const c = Q.creer({ secondes: 60, monde: monde }), a = V.creer('cigale', { x: 1500, y: 260, z: -4000, vitesse: 55, assistance: 'realiste' }); for (let t = 0; t < 34; t += 1 / 60) { V.pas(a, { gaz: 0.5, tangage: t > 8 ? -0.5 : 0.05 }, ph, 1 / 60); c.noter(a, null, t); }
  const ca = c.evenements.find(q => q.t === 'casse'); let min = 1e9; if (ca) for (let t = ca.temps; t < c.fin; t += 0.1) { const k = c.camera(t, 'auto', {}), q = c.lire(t); min = Math.min(min, Math.hypot(k.x - q.x, k.y - q.y, k.z - q.z)); }
  let sous = 1e9, acc = 0, fixe = 0; if (ca) Q.PLANS.forEach(p => { let p1 = null, p2 = null, num = null; for (let t = c.debut + 0.2; t < c.fin; t += 1 / 60) { const k = c.camera(t, p.id, {}), x = [k.x, k.y, k.z]; if (k.numero !== num) { num = k.numero; p1 = p2 = null; } if (t >= ca.temps) { sous = Math.min(sous, k.y - Math.max(0, ph.hauteur(k.x, k.z))); if (['aile', 'moteur', 'poste'].includes(k.plan)) fixe++; } if (p2 && ['drone', 'poursuite'].includes(k.plan)) acc = Math.max(acc, Math.hypot(x[0] - 2 * p1[0] + p2[0], x[1] - 2 * p1[1] + p2[1], x[2] - 2 * p1[2] + p2[2]) * 3600); p2 = p1; p1 = x; } });
  check('avion perdu : filmé de loin, jamais depuis l’épave ni sous terre, et la caméra s’arrête sans choc', !!ca && min > 10 && !fixe && sous > 0.4 && acc < 90, ca ? 'à ' + f(min, 0) + ' m au moins, ' + f(sous) + ' m du sol, ' + f(acc, 0) + ' m/s²' : 'pas d’accident');
}

/* ================================================================== 7. le lecteur */
console.log('Lecteur');
{
  const r = VOLS.atterrissage.r, l = r.lecteur, avance = (s) => { const t0 = l.temps; for (let i = 0; i < s * 60; i++) l.maj(1 / 60); return l.temps - t0; };
  l.aller(20); const im = l.maj(0.5); check('à l’arrêt, rien ne bouge', im === 20 && l.maj(1) === 20);
  [0.25, 0.5, 1, 2, -0.5, -2].forEach(v => { l.aller(40); l.jouer(v); avance(1); const d = avance(4); check('vitesse ' + String(v).replace('.', ',') + '×', Math.abs(d - 4 * v) < 0.02, f(d, 2) + ' s en 4 s'); l.pause(); });
  l.aller(40); l.jouer(1); let v1 = 0, saut = 0; for (let i = 0; i < 240; i++) { if (i === 60) l.vitesse = -1; const t = l.temps; l.maj(1 / 60); const v = (l.temps - t) * 60; saut = Math.max(saut, Math.abs(v - v1)); v1 = v; } check('changer de sens se fait en douceur', saut < 0.45 && v1 < -0.95);
  l.jouer(2); l.aller(r.fin - 1); avance(2); check('au bout, il s’arrête', l.auBout && !l.marche && l.temps === r.fin); l.jouer(1); check('« Lire » repart du début', Math.abs(l.temps - r.debut) < 1e-9 && l.marche);
  l.part(0.5); check('curseur', Math.abs(l.temps - (r.debut + r.fin) / 2) < 1e-9 && Math.abs(l.part() - 0.5) < 1e-9 && l.aller(1e9) === r.fin && l.aller(-5) === r.debut);
  const to = r.evenements.find(e => e.t === 'touche').temps; l.cinema = true; l.vitesse = 1; l.aller(to - 0.1); l.marche = true; avance(0.5); const lent = avance(1); l.aller(to - 20); avance(0.5); const vite = avance(1); l.cinema = false; check('mode cinéma : il ralentit au toucher des roues', lent < 0.4 && vite > 0.98, f(lent, 2) + '× au toucher, ' + f(vite, 2) + '× ailleurs');
  const cam = { aspect: 2.16, position: { set: (x, y, z) => { cam.p = [x, y, z]; } }, up: { set: () => {} }, lookAt: (x, y, z) => { cam.c = [x, y, z]; }, updateProjectionMatrix: () => { cam.ok = true; } }, s = r.camera(30, 'poursuite'); r.poser(cam, s);
  const f16 = cam.fov; cam.aspect = 0.46; r.poser(cam, s); check('poser() règle la caméra, et élargit en portrait', cam.ok && cam.p[0] === s.x && cam.c[1] === s.cible.y && f16 === s.fov && cam.fov > 1.8 * f16 && cam.fov <= 100, f(f16) + '° en paysage, ' + f(cam.fov) + '° en portrait');
}

console.log((failures ? failures + ' ÉCHEC(S)' : '\nTests du ralenti OK.') + ' (' + ((Date.now() - T0) / 1000).toFixed(1) + ' s)');
process.exit(failures ? 1 : 0);
