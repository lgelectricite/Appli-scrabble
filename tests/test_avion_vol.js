const ROOT = require('path').join(__dirname, '..');
/*
 * Tests du modèle de vol de Ciel d’Azur (js/sim/avion-vol.js), sans écran : des pilotes d’essai font voler les cinq avions
 * et l’on compare les chiffres aux fiches. Chaque ligne affiche la mesure, pour relire le comportement d’un coup d’œil.
 */
const V = require(ROOT + '/js/sim/avion-vol.js');
const KT = V.KT, DEG = 180 / Math.PI, DT = 1 / 60, FTMIN = 196.85;
const IDS = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'], MODES = ['assiste', 'realiste'];

let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}
const LIGNE = { comete: 1, zenith: 1 };                                   /* les avions de ligne */
const borne = (v, a, b) => v < a ? a : v > b ? b : v;
const ecart = d => ((d % 360) + 540) % 360 - 180;                       /* angle ramené entre −180 et 180 */
const f = (x, d) => x === null || x === undefined ? '—' : x.toFixed(d === undefined ? 1 : d);
const entre = (v, a, b) => v >= a && v <= b;

/* ================================================================== terrains */

/* grande piste plate vers le nord, seuil à l’origine */
function plat(o) {
  o = o || {};
  const s = { y: 0, nx: 0, ny: 1, nz: 0, type: 'piste', piste: 'p' };
  return {
    pistes: [{ id: 'p', a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 0, z: -3000 }, largeur: 45, longueur: 3000, cap: 0, surface: o.surface || 'dur' }],
    sol: (x, z) => {
      const p = !o.mer && Math.abs(x) < 22.5 && z < 60 && z > -3060;
      s.type = o.mer ? 'mer' : p ? 'piste' : 'herbe'; s.piste = p ? 'p' : null; return s;
    },
    vent: o.vent, niveauEau: o.niveauEau
  };
}
/* piste de montagne : herbe, 616 m, 1 111 m d’altitude au seuil, 4,6 % en montée vers le nord */
function montagne() {
  const L = 616, k = 0.046, s = { y: 0, nx: 0, ny: 1, nz: 0, type: 'herbe', piste: null };
  return {
    pistes: [{ id: 'm', a: { x: 0, y: 1111, z: 0 }, b: { x: 0, y: 1111 + k * L, z: -L }, largeur: 30, longueur: L, cap: 0, surface: 'herbe' }],
    sol: (x, z) => {
      const t = -z; let p;
      if (t < -30) { s.y = 1111 - k * 30 - (-30 - t) * 0.05; p = 0.05; } else if (t > L + 30) { s.y = 1111 + k * (L + 30) - (t - L - 30) * 0.03; p = -0.03; } else { s.y = 1111 + k * t; p = k; }
      if (s.y < 900) { s.y = 900; p = 0; }
      const n = Math.sqrt(1 + p * p); s.ny = 1 / n; s.nz = p / n;
      const r = Math.abs(x) < 15 && t > -20 && t < L + 20; s.type = r ? 'piste' : 'herbe'; s.piste = r ? 'm' : null; return s;
    }
  };
}
/* piste d’Europe en haut d’une falaise de « haut » mètres, dont la crête est à 100 m du seuil : La Palma, Kozani… */
function falaise(haut) {
  const m = plat(), plate = m.sol;
  m.pistes[0].pentes = [3, 3];
  m.sol = (x, z) => { const s = plate(x, z), p = z > 100 && z < 220 ? haut / 120 : 0, n = Math.sqrt(1 + p * p); s.y = z > 220 ? -haut : z > 100 ? -(z - 100) * p : 0; s.ny = 1 / n; s.nz = p / n; return s; };
  return m;
}
/* piste d’Europe « haut » mètres plus bas que le terrain d’avant, qui redescend juste devant le seuil : Chlef, Asiago… */
function cuvette(haut) {
  const m = plat(), plate = m.sol;
  m.pistes[0].pentes = [3, 3];
  m.sol = (x, z) => { const s = plate(x, z), p = z > 60 && z < 160 ? -haut / 100 : 0, n = Math.sqrt(1 + p * p); s.y = z > 160 ? haut : z > 60 ? -(z - 60) * p : 0; s.ny = 1 / n; s.nz = p / n; return s; };
  return m;
}
/* vent de travers venant de la droite, plus faible au ras du sol, avec rafales au besoin (m/s) */
function vent(kt, rafales, y0) {
  return (x, y, z, t, s) => {
    const h = Math.max(0, y - (y0 || 0)), g = Math.min(1, 0.55 + Math.log(1 + h / 3) * 0.13), r = rafales || 0;
    s.x = -kt * KT * g + r * (Math.sin(t * 1.3 + x * 0.02) + 0.6 * Math.sin(t * 2.9 + 1 + z * 0.03));
    s.y = r * 0.5 * Math.sin(t * 1.9 + x * 0.05) * Math.min(1, h / 20); s.z = r * Math.sin(t * 1.7 + 2); return s;
  };
}

/* ================================================================== pilotes d’essai */

/* fait voler l’avion ; pilote(a, c, t) remplit les commandes et peut rendre false pour s’arrêter. Rend les événements. */
function voler(a, m, T, pilote, dt) {
  const c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: a.volets, train: a.train > 0.5 }, ev = [];
  for (let t = 0; t < T; t += dt || DT) {
    if (pilote && pilote(a, c, t) === false) break;
    V.pas(a, c, m, dt || DT);
    while (a.evenements.length) ev.push(a.evenements.shift());
  }
  return ev;
}
/* quel manche demander en assisté pour obtenir une pente (degrés) */
function manchePente(P, g) {
  const m = g > 0 ? P.assiste.monte : P.assiste.descend, x = Math.min(1, Math.abs(g) / m), s = (-0.6 + Math.sqrt(0.36 + 1.6 * x)) / 0.8;
  return g > 0 ? s : -s;
}

/*
 * « Réaliste » : la main demande des g (« main », dans les fiches). Le pilote d’essai pense en vitesse de nez, en degrés par seconde ; il sait, comme
 * un vrai, quel manche la donne à peu près, et retouche ce qui manque.
 */
function mancheNez(P, a, q) {
  const Q = P.reel.main, V = Math.max(25, Math.hypot(a.vsol, a.vz)), tourne = Q.kQ ? 0 : 1 / Math.max(0.5, Math.cos(a.roulis / DEG)) - 1;
  const n = (q / DEG * V / 9.81 + tourne) / Math.min(1, V / Q.vite), but = Math.min(1, Math.abs(n) / (n > 0 ? Q.haut : Q.bas)); let bas = 0, haut = 1;
  for (let i = 0; i < 20; i++) { const x = (bas + haut) / 2; if (x * (Q.centre + (1 - Q.centre) * x * x) < but) bas = x; else haut = x; }
  return n < 0 ? -bas : bas;
}

/*
 * Approche finale à 3° vers une piste plein nord (seuil en 0, 0), arrondi, roulage, freinage.
 *   mode 'realiste' : un pilote correct, sans plus. enfant : gros doigts, manche à moitié ou rien, ne touche plus à rien près du sol.
 */
function pilote(id, mode, o) {
  o = o || {};
  const P = V.AVIONS[id], K = P.masse > 50000 ? 2.2 : P.masse > 10000 ? 1.6 : 1, pente = o.pente || 0, y0 = o.y || 0;
  const vise = o.vise || (id === 'zenith' ? -380 : id === 'comete' ? -300 : id === 'pelican' ? -150 : -90), hRep = V.preparer(id).hRepos, vref = P.vitesses.vref;
  const hf = (id === 'zenith' ? 30 : id === 'comete' ? 14 : id === 'pelican' ? 8 : id === 'mistral' ? 5.5 : 4.5) * (pente > 0.01 ? 1.6 : 1) * (mode === 'assiste' ? 0.85 : 1);
  let ig = null, it = 0;
  return (a, c) => {
    const vs = Math.max(20, a.vsol), h = a.hauteur, q = a.w.x * DEG;
    c.volets = 1; c.train = true; c.freins = 0; c.inverseurs = false;
    if (ig === null) ig = a.gaz;
    if (a.auSol) {
      /* roulage : l’axe au palonnier, ailes à plat, le nez reposé en douceur, puis on freine */
      if (a.vsol < 0.05) return false;
      c.gaz = 0; c.inverseurs = !!P.moteur.inverseur && a.vsol > 25; c.freins = a.roues[1].contact && (mode === 'assiste' || id !== 'mistral' || a.vsol < 32) ? 0.7 : 0;
      if (mode === 'assiste') { c.lacet = c.roulis = c.tangage = 0; return; }
      c.lacet = borne(-(ecart(a.cap) + borne(a.x * 1.2, -5, 5)) * 0.05 + a.w.y * 0.5, -1, 1);
      c.roulis = borne(-a.roulis * 0.06 + a.w.z * 0.3, -1, 1);
      const th = pente * DEG + (id === 'mistral' ? 7 : LIGNE[id] ? borne((a.vsol - 45) * 0.3, 0, 6) : borne((a.vi / P.vitesses.vr - 0.8) * 20, 0, 5));
      c.tangage = id === 'mistral' && a.vsol < 27 ? 0.6 : borne((borne((th - a.tangage) * 1.2, -4, 0) + 2) / P.reel.main.sol, -0.2, 1);          /* 2°/s : ce que la main retient déjà, voir tangageAuSol */
      return;
    }
    /* vitesse aux gaz, plan de descente au manche */
    const ev = vref - a.vi;
    ig = borne(ig + ev * 0.012 * DT * (1 / K + 0.4), 0, 1); c.gaz = borne(ig + ev * 0.035 / K, 0, 1);
    const d = a.z - vise, hv = a.y - hRep - y0 + pente * vise, gam = Math.atan2(a.vz, vs) * DEG;
    const gC = d < 60 ? -2.5 : borne(-Math.atan2(hv, Math.max(30, d)) * DEG, -7, 1);
    const versAxe = borne(-a.x * (P.masse > 50000 ? 0.055 : 0.12), -20, 20) - ecart(a.route);
    let phi = borne(versAxe * 1.7, -25, 25);
    if (h < hf) c.gaz = mode === 'assiste' ? 0 : Math.max(0, c.gaz * (h / hf) - 0.05);
    if (mode === 'assiste') {
      c.lacet = 0;
      if (h < hf) { c.tangage = c.roulis = 0; return; }
      if (o.enfant) {
        const x = (gC - gam) * 0.08; c.tangage = x > 0.12 ? 0.4 : x < -0.12 ? -0.4 : 0; c.roulis = Math.abs(phi) < 4 ? 0 : borne(phi / 30, -0.6, 0.6);
      } else { c.tangage = borne(manchePente(P, gC + (gC - gam) * 0.8), -1, 1); c.roulis = borne(phi / P.assiste.inclinaison, -1, 1); }
      return;
    }
    let vz = vs * Math.tan(gC / DEG);
    if (h < hf) vz = Math.max(vz, -(0.45 + h * (id === 'zenith' ? 0.16 : id === 'comete' ? 0.24 : 0.36)) + pente * vs);
    const qC = borne((vz - a.vz) / vs * DEG * 1.1 * (h < hf && K > 1 ? 1.5 : 1.6 / K), -4, 4);
    it = borne(it + (qC - q) * 0.8 * DT, -4, 4); c.tangage = mancheNez(P, a, qC + (qC - q) * 0.6 + it);
    if (h < hf * 0.55) phi = borne(versAxe, -4, 4);
    c.roulis = borne((phi - a.roulis) * 0.05 * Math.sqrt(K) + a.w.z * 0.35, -1, 1);
    c.lacet = h < (LIGNE[id] ? 6 : 2.2) ? borne(-ecart(a.cap) * 0.12 + a.w.y * 1.2, -1, 1) : borne(a.beta * 0.05, -1, 1);
  };
}
/* un atterrissage complet : rend de quoi juger */
function atterrir(id, mode, o) {
  o = o || {};
  const P = V.AVIONS[id], m = o.montagne ? montagne() : o.falaise ? falaise(o.falaise) : o.cuvette ? cuvette(o.cuvette) : plat(o), y0 = o.montagne ? 1111 : 0;
  m.vent = vent(o.vent || 0, o.rafales, y0);
  const a = V.creer(id, {
    x: o.x === undefined ? (o.vent ? 0 : 40) : o.x, y: y0 + V.preparer(id).hRepos + 1400 * Math.tan(3 / DEG), z: o.montagne ? 1340 : 1400 + (id === 'zenith' ? -380 : id === 'comete' ? -300 : -90),
    cap: 0, vitesse: P.vitesses.vref * (o.montagne ? 1.08 : 1.02), pente: -3, volets: 1, train: true, assistance: mode, graine: 3
  });
  const p = pilote(id, mode, { enfant: o.enfant, pente: o.montagne ? 0.046 : 0, y: y0, vise: o.montagne ? -60 : undefined });
  let xm = 0, zt = null, tf = 0, bond = -99, plonge = 0;
  const ev = voler(a, m, 110, (b, c, t) => { tf = t; if (zt === null && b.z < 400) { bond = Math.max(bond, b.vz); plonge = Math.max(plonge, -b.vz); } if (b.auSol) { xm = Math.max(xm, Math.abs(b.x)); if (zt === null) zt = b.z; } return b.casse ? false : p(b, c); });
  const to = ev.filter(e => e.t === 'touche');
  return { a: a, ok: !a.casse && a.auSol && a.vsol < 0.1, to: to, vz: to.length ? Math.max.apply(null, to.map(e => e.vz)) : 99, xm: xm, arret: -a.z, roulage: zt - a.z, t: tf, bond: bond, plonge: plonge, seuil: -zt };
}
const dire = r => (r.a.casse ? 'CASSÉ : ' + r.a.casse + ' ; ' : '') + 'toucher ' + f(r.vz, 2) + ' m/s à ' + f(r.to.length ? r.to[0].vitesse / KT : 0, 0) + ' kt, ' + r.to.length + ' contact(s), roulage ' + f(r.roulage, 0) +
  ' m, arrêt à ' + f(r.arret, 0) + ' m du seuil, écart maximal ' + f(r.xm) + ' m';

/* décollage : gaz à fond, et en réaliste on tire à Vr */
const CRAN = { cigale: 1 / 3, mistral: 0, pelican: 0.4, comete: 0.5, zenith: 0.5 };
function decoller(id, mode, o) {
  o = o || {};
  const P = V.AVIONS[id], m = o.m || plat(o), a = V.creer(id, Object.assign({ auSol: true, volets: CRAN[id], assistance: mode, graine: 3 }, o.depart)), z0 = a.z, cap0 = a.cap;
  const r = { a: a, roulage: null, v: 0, d15: null, xm: 0, creux: 1e9 };
  r.ev = voler(a, m, o.T || 60, (b, c, t) => {
    c.gaz = 1; c.freins = t < 1 ? 1 : 0; c.volets = CRAN[id]; c.train = b.hauteur < 30;
    if (mode === 'realiste') {
      const e = ecart(b.cap - cap0);
      c.lacet = borne(-e * 0.12 + b.w.y * 0.6, -1, 1); c.roulis = borne(-b.roulis * 0.05 + b.w.z * 0.2, -1, 1);
      c.tangage = b.auSol ? (b.vi > P.vitesses.vr ? 0.4 : 0) : mancheNez(P, b, borne(8 - b.tangage, -4, 4));
    }
    if (b.auSol && b.protege) r.alerte = true;
    if (b.auSol) r.xm = Math.max(r.xm, Math.abs(b.x)); else if (r.roulage === null) { r.roulage = Math.abs(b.z - z0); r.v = b.vi; }
    if (r.roulage !== null) r.creux = Math.min(r.creux, b.hauteur);
    if (r.d15 === null && b.hauteur > 15) r.d15 = Math.abs(b.z - z0);
    return !b.casse;
  });
  return r;
}

/*
 * Tour de piste complet à droite : décollage, montée, virage, vent arrière, base, finale, arrêt. note(a, c, t, phase) sert au
 * banc d’essai pour tracer les courbes.
 */
const TOUR = { cigale: [250, 1500, 1900, 90], mistral: [250, 1700, 2300, 120], pelican: [300, 2200, 3000, 115], comete: [460, 4600, 6500, 215], zenith: [460, 6000, 8500, 235] };
function circuit(id, mode, o) {
  o = o || {};
  const P = V.AVIONS[id], [H, X, Z, KTS] = TOUR[id], K = P.masse > 50000 ? 2.2 : P.masse > 10000 ? 1.6 : 1, m = plat(); m.vent = vent(o.vent || 0, o.rafales);
  const a = V.creer(id, { auSol: true, volets: CRAN[id], assistance: mode, graine: 3 }), app = pilote(id, mode, {}), r = { a: a, g: 1, phi: 0, beta: 0, creux: 0, haut: 0 };
  let ph = 'roulage', ig = 1, it = 0, hmax = 0;
  const croisiere = (c, cap, vC) => {
    const phi = borne(ecart(cap - a.route) * 1.2, -25, 25), ev = vC - a.vi; let vz = borne((H - a.y) * 0.12, -4, LIGNE[id] ? 11 : id === 'mistral' ? 9 : 4.2);
    ig = borne(ig + ev * 0.02 * DT, 0, 1); c.gaz = borne(ig + ev * 0.06 / K, 0, 1);
    if (vz > 3 && a.vi < vC) { vz = Math.min(vz, Math.max(1.5, a.vz)); c.gaz = 1; }
    if (mode === 'assiste') { c.lacet = 0; c.roulis = borne(phi / P.assiste.inclinaison, -1, 1); c.tangage = Math.abs(H - a.y) < 4 && Math.abs(a.vz) < 1 ? 0 : manchePente(P, borne(Math.atan2(vz, a.vsol) * DEG, -6, 10)); return; }
    const qC = borne((vz - a.vz) / a.vsol * DEG * 0.9 / K, -3, 3), d = qC - a.w.x * DEG;
    it = borne(it + d * 0.5 * DT, -4, 4); c.tangage = mancheNez(P, a, qC + d * 0.6 + it);
    c.roulis = borne((phi - a.roulis) * 0.035 * Math.sqrt(K) * (id === 'mistral' ? 0.4 : 1) + a.w.z * 0.35, -1, 1); c.lacet = borne(a.beta * 0.05, -1, 1);
  };
  r.ev = voler(a, m, 900, (b, c, t) => {
    let fin;
    c.train = !(a.hauteur > 15 && ph !== 'finale' && ph !== 'base');
    if (ph === 'roulage') {
      c.gaz = 1; c.volets = CRAN[id];
      if (mode === 'realiste') {
        c.lacet = borne(-ecart(a.cap) * 0.12 + a.w.y * 0.6 - a.x * 0.02, -1, 1); c.roulis = borne(-a.roulis * 0.05 + a.w.z * 0.2, -1, 1);
        c.tangage = a.auSol ? (a.vi > P.vitesses.vr ? 0.4 : 0) : mancheNez(P, a, borne(8 - a.tangage, -4, 4));
      }
      if (a.hauteur > 40) ph = 'montée';
    } else if (ph === 'montée') { c.volets = a.vi > P.vitesses.vs1 * 1.35 ? 0 : CRAN[id]; croisiere(c, 0, KTS * KT); if (a.y > H * 0.6) ph = 'traversier'; }
    else if (ph === 'traversier') { c.volets = 0; croisiere(c, 90, KTS * KT); if (a.x > X - a.vsol * (LIGNE[id] ? 18 : 14)) ph = 'vent arrière'; }
    else if (ph === 'vent arrière') { c.volets = 0; croisiere(c, 180 + borne((a.x - X) * 0.03, -20, 20), KTS * KT); if (a.z > Z) ph = 'base'; }
    else if (ph === 'base') { c.volets = borne(c.volets + DT / 12, 0, 0.7); croisiere(c, 270, P.vitesses.vref * 1.25); if (a.x < a.vsol * (id === 'zenith' ? 26 : id === 'comete' ? 22 : 13)) ph = 'finale'; }
    else fin = app(a, c, t);
    if (!a.auSol) { r.g = Math.max(r.g, a.g); r.phi = Math.max(r.phi, Math.abs(a.roulis)); if (a.hauteur > 5) r.beta = Math.max(r.beta, Math.abs(a.beta)); }
    if (ph === 'montée' || ph === 'traversier') { hmax = Math.max(hmax, a.hauteur); r.creux = Math.max(r.creux, hmax - a.hauteur); }
    r.haut = Math.max(r.haut, a.hauteur); r.t = t;
    if (o.note) o.note(a, c, t, ph);
    return a.casse ? false : fin;
  });
  return r;
}

module.exports = { V: V, plat: plat, montagne: montagne, vent: vent, voler: voler, pilote: pilote, atterrir: atterrir, decoller: decoller, dire: dire, manchePente: manchePente, mancheNez: mancheNez, borne: borne, ecart: ecart, CRAN: CRAN, circuit: circuit };
if (require.main !== module) return;

const T0 = Date.now(), calme = plat();

/* ================= CONTRAT ================= */
console.log('--- Interface du cahier ---');
{
  IDS.forEach(id => {
    const P = V.AVIONS[id], a = V.creer(id, { y: 500 }), manque = [];
    ['nom', 'type', 'masse', 'envergure', 'surface'].forEach(k => { if (P[k] === undefined) manque.push('fiche.' + k); });
    ['vs0', 'vs1', 'vr', 'vref', 'vne', 'croisiere'].forEach(k => { if (!(P.vitesses[k] > 10)) manque.push('vitesses.' + k); });
    ['x', 'y', 'z', 'vi', 'vv', 'vz', 'cap', 'tangage', 'roulis', 'alpha', 'beta', 'g', 'altitude', 'hauteur', 'regime', 'tours', 'volets', 'train', 'decrochage', 'carburant', 'eau', 'masse', 'bille']
      .forEach(k => { if (typeof a[k] !== 'number' || !isFinite(a[k])) manque.push(k); });
    if (a.casse !== null || a.auSol !== false || a.flotte !== false || !Array.isArray(a.evenements) || a.roues.length !== 3 || typeof a.roues[0].contact !== 'boolean') manque.push('état');
    if (typeof a.gouvernes.aileron !== 'number' || typeof a.gouvernes.profondeur !== 'number' || typeof a.gouvernes.direction !== 'number') manque.push('gouvernes');
    check(P.nom + ' : tous les champs promis', !manque.length, manque.length ? manque.join(' ') : undefined);
  });
  const a = V.creer('cigale', { x: 10, y: 700, z: 20, cap: 90, vitesse: 50, pente: 0 });
  check('cap 90 = plein est, vitesse demandée', a.v.x > 49 && Math.abs(a.v.z) < 0.1 && Math.abs(a.cap - 90) < 0.1, 'v.x ' + f(a.v.x));
  const b = V.replacer(a, { auSol: true, cap: 200 });
  check('replacer() rend le même avion, remis à neuf', b === a && a.auSol && a.vsol === 0 && Math.abs(a.cap - 200) < 0.1);
}

/* ================= SIGNES ================= */
console.log('--- Sens des commandes ---');
MODES.forEach(mode => {
  const essai = (id, k, v) => { const a = V.creer(id, { y: 1500, cap: 0, assistance: mode }), t0 = a.tangage; voler(a, {}, id === 'mistral' && k === 'roulis' ? 0.5 : id === 'zenith' ? 3.4 : id === 'comete' ? 2.6 : 1.6, (b, c) => { c[k] = v; }); return { a: a, t0: t0 }; };
  const non = [];
  IDS.forEach(id => {
    let r = essai(id, 'tangage', 0.35); if (!(r.a.vz > 0.5 && r.a.tangage > r.t0)) non.push(id + ' tirer');
    r = essai(id, 'tangage', -0.35); if (!(r.a.vz < -0.5)) non.push(id + ' pousser');
    r = essai(id, 'roulis', 0.6); if (!(r.a.roulis > 8 && ecart(r.a.route) > 0)) non.push(id + ' roulis droite');
    r = essai(id, 'roulis', -0.6); if (!(r.a.roulis < -8 && ecart(r.a.route) < 0)) non.push(id + ' roulis gauche');
    r = essai(id, 'lacet', 0.6); if (!(ecart(r.a.cap) > 0.5)) non.push(id + ' palonnier droit');
    r = essai(id, 'lacet', -0.6); if (!(ecart(r.a.cap) < -0.5)) non.push(id + ' palonnier gauche');
  });
  check(mode + ' : tirer monte, manche à droite = aile droite basse et virage à droite, pied droit = nez à droite', !non.length, non.length ? non.join(', ') : undefined);
});

/* ================= DÉCROCHAGE ================= */
console.log('--- Vitesses de décrochage (essais en vol : V/√n au plus lent) ---');
function mesurerVs(id, vol) {
  const P = V.AVIONS[id], a = V.creer(id, { y: 2500, assistance: 'realiste', vitesse: 1.5 * (P.vitesses.vs1 + (P.vitesses.vs0 - P.vitesses.vs1) * vol), volets: vol, train: !!vol, graine: 5 });
  let v = 1e9, ev = false;
  const l = voler(a, {}, 60, (b, c, t) => {
    if (ev) return false;
    c.gaz = 0; c.volets = vol; c.train = !!vol; c.tangage = Math.min(1, 0.035 * t); c.roulis = borne(-b.roulis * 0.03 + b.w.z * 0.6, -1, 1); c.lacet = borne(b.beta * 0.04, -1, 1);
    if (t > 2) v = Math.min(v, b.vi / Math.sqrt(Math.max(0.2, b.g)));
    if (b.decrochage > 0.42) ev = true;
  });
  return { v: v / KT, fiche: V.decrochageA(a) / KT, ev: l.some(e => e.t === 'decroche') };
}
[['cigale', 0, 53], ['cigale', 0.5, null], ['cigale', 1, 48], ['mistral', 0, 58], ['pelican', 0, 70], ['pelican', 0.4, null], ['pelican', 1, 57], ['comete', 0, 150], ['comete', 0.5, null], ['comete', 1, 109], ['zenith', 0, 160], ['zenith', 0.5, null], ['zenith', 1, 118]].forEach(k => {
  const r = mesurerVs(k[0], k[1]), but = k[2] || r.fiche;
  check(V.AVIONS[k[0]].nom + ', volets ' + Math.round(k[1] * 100) + ' % : décroche vers ' + f(but, 0) + ' kt', Math.abs(r.v / but - 1) < 0.045 && r.ev, 'mesuré ' + f(r.v) + ' kt');
});
{
  const non = [];
  IDS.forEach(id => {
    const a = V.creer(id, { y: 2000, assistance: 'assiste' }); let d = 0;
    voler(a, {}, 45, (b, c, t) => { c.gaz = 0; c.tangage = 1; c.roulis = t > 25 ? 0.85 : 0; if (id !== 'mistral') d = Math.max(d, b.decrochage); });
    if (id === 'mistral') { V.replacer(a, { y: 2000 }); voler(a, {}, 45, (b, c) => { c.gaz = 0; c.tangage = 0.5; d = Math.max(d, b.decrochage); }); }
    if (d > 0.25 || a.casse) non.push(id + ' ' + f(d, 2));
  });
  check('assisté : moteur réduit, manche tiré, puis virage serré : aucun ne décroche', !non.length, non.length ? non.join(', ') : undefined);
}

/* ================= PERFORMANCES ================= */
console.log('--- Montée, finesse, vitesse ---');
{
  /* meilleure montée stabilisée, en balayant les vitesses */
  const bornes = { cigale: [650, 950], mistral: [2800, 3800], pelican: [1300, 2300], comete: [4300, 5900], zenith: [4300, 6200] };
  IDS.forEach(id => {
    const P = V.AVIONS[id], masse = id === 'pelican' ? 19000 : P.masse; let best = -1e9, vb = 0;
    for (let v = P.vitesses.vs1 * 1.1; v < P.vitesses.vne * 0.8; v += 2) {
      const e = V.trimer(id, { altitude: 300, vitesse: v, pente: 40, masse: masse }), vz = v * Math.sin(e.pente / DEG);
      if (vz > best) { best = vz; vb = v; }
    }
    best *= FTMIN;
    check(P.nom + ' : meilleure montée' + (id === 'pelican' ? ' (à 19 t)' : ''), entre(best, bornes[id][0], bornes[id][1]), f(best, 0) + ' ft/min à ' + f(vb / KT, 0) + ' kt');
  });
  const fin = { cigale: [8.5, 9.8], mistral: [6.8, 9], pelican: [8.5, 11], comete: [15.5, 19], zenith: [15.5, 19] };
  IDS.forEach(id => {
    /* vrai plané, moteur coupé, à la vitesse de meilleure finesse */
    const P = V.AVIONS[id], a = V.creer(id, { y: 2500, vitesse: P.vitesses.vplane * 1.13, moteur: false, pente: -5, assistance: 'realiste' }); let y0, d = 0, it = 0;
    voler(a, {}, 90, (b, c, t) => {
      const q = borne((b.vi - P.vitesses.vplane) * 0.35, -2, 2), th = borne((q - b.w.x * DEG) * 0.03, -0.3, 0.3);
      it = borne(it + (b.vi - P.vitesses.vplane) * 0.00004, -0.15, 0.15); c.tangage = borne(th + it, -0.3, 0.3); c.roulis = borne(-b.roulis * 0.04 + b.w.z * 0.2, -0.5, 0.5);
      if (t < 30) y0 = b.y; else d += b.vsol * DT;
    });
    const r = d / (y0 - a.y);
    check(P.nom + ' : finesse moteur coupé', entre(r, fin[id][0], fin[id][1]) && !a.casse, f(r) + ' à ' + f(a.vi / KT, 0) + ' kt');
  });
  const vm = { cigale: [115, 140], mistral: [170, 205], pelican: [170, 210] };
  Object.keys(vm).forEach(id => {
    const P = V.AVIONS[id]; let v = Math.max(60, P.vitesses.vs1 * 1.2); while (v < 260 && V.trimer(id, { altitude: 300, vitesse: v, pente: 0 }).possible) v += 0.5;
    check(P.nom + ' : vitesse maximale en palier', entre(v / KT, vm[id][0], vm[id][1]), f(v / KT, 0) + ' kt');
  });
  /* avions de ligne, à fond en palier à 10 700 m : le mur de l’air les arrête, au voisinage de leur Mach limite */
  ['comete', 'zenith'].forEach(id => {
    const P = V.AVIONS[id], sig = V.densite(10700) / V.densite(0), k = V.son(sig); let v = 170; while (v < 320 && V.trimer(id, { altitude: 10700, vitesse: v, pente: 0 }).possible) v += 0.5;
    check(P.nom + ' : à fond à 10 700 m, le mur de l’air l’arrête près de son Mach limite', entre(v / k, P.vitesses.mmo - 0.05, P.vitesses.mmo + 0.05), 'Mach ' + f(v / k, 3) + ' pour ' + f(P.vitesses.mmo, 2) + ' permis');
    const cr = V.trimer(id, { altitude: 10700, vitesse: 0.78 * k, pente: 0 });
    check(P.nom + ' : croisière à Mach 0,78 à 10 700 m, avec de la réserve', cr.possible && entre(cr.gaz, 0.6, 0.97), 'gaz ' + f(cr.gaz, 2));
  });
  /*
   * Monter sans perdre de vitesse, comme un vrai avion de ligne : au moins 3 000 pieds par minute à 10 000 pieds et 300 nœuds, encore
   * 2 000 à 20 000 pieds, et de quoi atteindre 35 000 pieds ; au-delà de 41 000, plus grand-chose.
   */
  const monte = (id, ft, kt) => { const y = ft * 0.3048, sig = V.densite(y) / V.densite(0), v = Math.min(kt * KT / Math.sqrt(sig), 0.78 * V.son(sig)), e = V.trimer(id, { altitude: y, vitesse: v, pente: 40 }); return v * Math.sin(e.pente / DEG) * FTMIN; };
  ['comete', 'zenith'].forEach(id => {
    const m = [[10000, 300], [20000, 300], [35000, 280]].map(q => monte(id, q[0], q[1]));
    check(V.AVIONS[id].nom + ' : tient 3 000 ft/min à 10 000 pieds et 300 kt sans perdre de vitesse, 2 000 à 20 000, 500 à 35 000', m[0] >= 3000 && m[0] < 4600 && m[1] >= 2000 && m[2] >= 500 && m[2] < 1600, m.map(q => f(q, 0)).join(', ') + ' ft/min');
  });
  /* la manette garde ses repères : en finale et en palier bas, la même position qu’avant les moteurs plus puissants */
  [['comete', 72, 0.34], ['zenith', 72, 0.30]].forEach(([id, v, but]) => { const q = V.trimer(id, { altitude: 200, vitesse: v, pente: -3, volets: 1, train: 1 }); check(V.AVIONS[id].nom + ' : en finale, la manette reste au tiers', Math.abs(q.gaz - but) < 0.04, 'gaz ' + f(q.gaz, 2)); });
  const e = V.trimer('cigale', { altitude: 500, vitesse: 60 }), g = V.trimer('cigale', { altitude: 3000, vitesse: 60 });
  check('l’air plus rare en altitude demande plus de gaz et d’incidence', g.gaz > e.gaz && g.alpha > e.alpha, 'gaz ' + f(e.gaz, 2) + ' → ' + f(g.gaz, 2));
}

/* ================= PALIER ================= */
console.log('--- Départ en vol équilibré, mains lâchées 60 s ---');
MODES.forEach(mode => IDS.forEach(id => {
  const a = V.creer(id, { y: 800, cap: 40, assistance: mode, graine: 3 }), v0 = a.vi; let dy = 0, dv = 0, da = 0, g0 = 0, g1 = 0;
  voler(a, {}, 60, (b, c, t) => {
    dy = Math.max(dy, Math.abs(b.y - 800)); dv = Math.max(dv, Math.abs(b.vi - v0)); da = Math.max(da, Math.abs(b.roulis));
    if (t < 1) { g0 = Math.min(g0, b.g - 1); g1 = Math.max(g1, b.g - 1); }
  });
  /* en réaliste un avion à hélice laissé seul dérive doucement : c’est la vie. Il ne doit ni diverger ni osciller. */
  const l = mode === 'assiste' ? [2, 1, 1] : [60, 6, 25];
  check(V.AVIONS[id].nom + ' ' + mode, dy < l[0] && dv < l[1] && da < l[2] && g1 - g0 < 0.05, 'altitude ±' + f(dy) + ' m, vitesse ±' + f(dv) + ' m/s, inclinaison ' + f(da) + '°, à-coup ' + f(g1 - g0, 3) + ' g');
}));

/* ================= ROULIS, VIRAGE ================= */
console.log('--- Roulis et virage ---');
{
  const taux = (id, mode, v) => { const a = V.creer(id, { y: 1500, vitesse: v, assistance: mode }); let p = 0; voler(a, {}, 1.6, (b, c) => { c.roulis = 1; p = Math.max(p, -b.w.z * DEG); }); return p; };
  const r = { cigale: [50, 80], mistral: [330, 400], pelican: [25, 45], comete: [18, 36], zenith: [13, 28] };
  IDS.forEach(id => {
    const P = V.AVIONS[id], p = taux(id, 'realiste', P.vitesses.croisiere), q = taux(id, 'assiste', P.vitesses.croisiere), s = taux(id, 'realiste', P.vitesses.vref);
    check(P.nom + ' : taux de roulis', entre(p, r[id][0], r[id][1]) && q < p && s < p && s > 8, 'croisière ' + f(p, 0) + '°/s (assisté ' + f(q, 0) + '), approche ' + f(s, 0) + '°/s');
  });
  IDS.forEach(id => {
    const P = V.AVIONS[id], a = V.creer(id, { y: 1000, cap: 0, assistance: 'assiste' }); let phi = 0, dep = 0, dy = 0, be = 0, phiFin = 0;
    voler(a, {}, 32, (b, c, t) => {
      c.gaz = 0.95; c.roulis = t > 1 && t < 14 ? 0.8 : 0;
      if (t > 9 && t < 14) phi = b.roulis; if (t < 14) dep = Math.max(dep, b.roulis); dy = Math.max(dy, Math.abs(b.y - 1000)); be = Math.max(be, Math.abs(b.beta));
      if (t > 20) phiFin = Math.max(phiFin, Math.abs(b.roulis));
    });
    check(P.nom + ' assisté : virage tenu, sans dépassement, puis ailes à plat au lâcher', phi > 20 && dep < phi * 1.06 + 1 && dy < 12 && be < 3 && phiFin < 2,
      f(phi, 0) + '° (pointe ' + f(dep) + '), altitude ±' + f(dy) + ' m, dérapage ' + f(be) + '°, à plat à ' + f(phiFin) + '°');
  });
}

/* ================= LA MAIN EN TANGAGE ================= */
console.log('--- La main en tangage : des g en l’air, une rotation au sol, et du poids ---');
{
  const air = { sol: () => ({ y: 0, nx: 0, ny: 1, nz: 0, type: 'terre', piste: null }) }, piste = { sol: () => ({ y: 0, nx: 0, ny: 1, nz: 0, type: 'piste', piste: null }) };
  const vraie = (kt, y) => kt * KT / Math.sqrt(V.densite(y) / 1.225);
  /* un échelon de manche tenu trois secondes, puis rendu : vitesse du nez au pic (°/s), accélération (°/s²), g de plus que le palier, délai pour en prendre
     63 % (s) ; puis, une fois la main au neutre : arrêt du nez (s), degrés pris encore, degrés reperdus, en parts de ce qui avait été pris */
  const echelon = (id, kt, volets, y, x, mode, gv) => {
    const ligne = LIGNE[id], s = Math.sign(x), a = V.creer(id, { y: y, vitesse: vraie(kt, y), volets: volets, train: volets > 0, assistance: mode || 'realiste' }), r = { nez: 0, acc: 0, g: 0, arret: 9, retour: 0 }, G = [];
    const c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, volets: volets, train: volets > 0, figures: false }; let q0 = 0, g0 = 1, th0 = 0, th3 = 0, q3 = 0, haut = 0;
    if (gv) a.effets = gv;
    for (let i = -60; i < 360 && !a.casse; i++) {
      c.tangage = i >= 0 && i < 180 ? x : 0; V.pas(a, c, air, DT); a.evenements.length = 0; const q = s * a.w.x * DEG, th = s * a.tangage;
      if (i < 0) { g0 = a.g; th0 = th; } else if (i < 180) { r.nez = Math.max(r.nez, q); if (i < 60) r.acc = Math.max(r.acc, (q - q0) / DT); G.push(s * (a.g - g0)); th3 = haut = th; q3 = q; }
      else { if (r.arret > 8 && Math.abs(q) < Math.max(0.1 * q3, 0.08)) r.arret = (i - 179) * DT; haut = Math.max(haut, th); if (i < (ligne ? 360 : 270)) r.retour = Math.max(r.retour, haut - th); }
      q0 = q;
    }
    r.g = Math.max.apply(null, G); r.delai = (G.findIndex(g => g >= 0.632 * r.g) + 1) * DT; r.suite = (haut - th3) / (th3 - th0); r.retour /= th3 - th0; r.casse = a.casse; return r;
  };
  const dans = (v, l, k) => v >= l[0] * (k || 1) * 0.98 - 0.005 && v <= l[1] * (k ? 1.1 : 1) * 1.02 + 0.005;
  /*
   * Les fourchettes viennent de vrais avions de la même taille (docs/JEUX-3D.md, § 6) : manche au quart, à la moitié, à fond ; et à la moitié dans l’autre sens,
   * où un avion supporte un peu moins de g. La loi d’avant prenait 9 à 17°/s et près de 3 g à demi-manche.
   *   vitesse (kt), volets, altitude (m) ; nez ; accélération au plus ; g de plus ; délai
   */
  [
    ['comete', 140, 0.75, 400, [[0.5, 1.5], [1.6, 3.2], [4, 8.5]], [2, 5, 10], [[0.04, 0.13], [0.12, 0.35], [0.35, 0.7]], [0.6, 1.4]],
    ['comete', 280, 0, 3000, [[0.4, 1.1], [1.2, 2.6], [4.5, 8.5]], [2, 5, 11], [[0.07, 0.17], [0.25, 0.5], [0.9, 1.6]], [0.6, 1.2]],
    ['zenith', 150, 0.75, 400, [[0.35, 1.2], [1.2, 2.7], [3.2, 7.5]], [1.2, 3, 8], [[0.03, 0.12], [0.1, 0.32], [0.35, 0.7]], [0.8, 1.8]],
    ['zenith', 300, 0, 3000, [[0.25, 0.85], [0.8, 2.1], [3.5, 7.5]], [1.2, 3, 8], [[0.06, 0.15], [0.22, 0.45], [0.9, 1.6]], [0.8, 1.6]],
    ['pelican', 90, 1, 300, [[0.8, 2.2], [2.5, 5.8], [7, 16]], [4, 10, 25], [[0.05, 0.16], [0.16, 0.42], [0.6, 1.3]], [0.5, 1.2]],
    ['pelican', 170, 0, 600, [[0.6, 1.8], [1.9, 4.2], [7.5, 14]], [4, 9, 25], [[0.08, 0.18], [0.25, 0.5], [1, 1.8]], [0.5, 1.1]],
    ['cigale', 65, 1, 300, [[1.2, 3.2], [3.5, 8], [9, 25]], [10, 25, 55], [[0.06, 0.16], [0.2, 0.42], [0.45, 0.95]], [0.3, 0.9]],
    ['cigale', 110, 0, 600, [[1.2, 2.8], [3.5, 6.5], [14, 25]], [10, 25, 55], [[0.1, 0.22], [0.3, 0.55], [1.2, 2.1]], [0.3, 0.8]],
    ['mistral', 95, 0, 600, [[1.8, 4.5], [5, 12], [15, 45]], [20, 60, 130], [[0.15, 0.35], [0.4, 0.85], [1.2, 1.8]], [0.2, 0.6]],
    ['mistral', 170, 0, 600, [[2, 4.4], [6.5, 12], [28, 46]], [20, 60, 130], [[0.3, 0.55], [0.9, 1.5], [4.2, 6.3]], [0.2, 0.5]]
  ].forEach(k => {
    const vif = [], mou = [], txt = [];
    [0.25, 0.5, 1, -0.5].forEach((x, i) => {
      const e = echelon(k[0], k[1], k[2], k[3], x), j = i % 3 + (i > 2 ? 1 : 0), p = i > 2 ? 0.6 : 0, n = ' à ' + x;
      if (!dans(e.nez, k[4][j], p)) vif.push('nez' + n); if (e.acc > k[5][j] * 1.02) vif.push('accélération' + n); if (!dans(e.g, k[6][j], p)) vif.push('g' + n);
      if (i !== 2) { if (e.delai < k[7][0] * 0.98 || e.delai > k[7][1] * (p ? 1.25 : 1) * 1.02) mou.push('délai' + n); if (e.arret > 1.5) mou.push('arrêt' + n); if (e.suite > 0.155) mou.push('suite' + n); if (e.retour > (LIGNE[k[0]] ? 0.1 : 0.2)) mou.push('retour' + n); }
      if (e.casse) vif.push(e.casse); txt.push(f(e.nez) + '°/s ' + (x < 0 ? '−' : '+') + f(e.g, 2) + ' g');
      if (i === 1) txt[1] += ' (' + f(e.acc) + '°/s², 63 % en ' + f(e.delai, 2) + ' s, arrêt ' + f(e.arret, 2) + ' s)';
    });
    const nom = V.AVIONS[k[0]].nom + ' à ' + k[1] + ' kt';
    check(nom + ' : la vitesse du nez et les g d’un vrai', !vif.length, vif.concat(txt).join(', '));
    check(nom + ' : du poids au départ, et le nez s’arrête où on le laisse', !mou.length, mou.join(', ') || undefined);
  });

  /*
   * La main d’aujourd’hui, à un dixième près. Les fourchettes ci-dessus sont celles des vrais avions, du simple au double : un réglage de la fiche (reel.main) changé d’un tiers y passe
   * sans un mot, et le joueur, lui, le sent. En croisière, manche à la moitié, à fond, à la moitié vers l’avant ; puis en approche, à la moitié : nez (°/s), accélération (°/s²).
   * Si l’on change la main exprès, on relève ces nombres (et l’on refait l’alarme « Terrain ! », réglée pour elle : tests/test_avion_missions.js).
   *   vitesse et altitude de croisière ; vitesse, volets et altitude d’approche
   */
  [
    ['cigale', 110, 600, 65, 1, 300, [[6.16, 24.6], [22.7, 41.7], [4.45, 17.7], [6.24, 21.2]]],
    ['mistral', 170, 600, 95, 0, 600, [[10.2, 58.4], [43.9, 116], [7.94, 45.4], [10.9, 50.2]]],
    ['pelican', 170, 600, 90, 1, 300, [[2.78, 7.08], [10.9, 15.2], [1.98, 5.06], [2.96, 5.91]]],
    ['comete', 280, 3000, 140, 0.75, 400, [[1.98, 4.49], [7.41, 8.7], [1.45, 3.29], [2.24, 5.01]]],
    ['zenith', 300, 3000, 150, 0.75, 400, [[1.45, 2.68], [5.7, 5.28], [1.1, 2.03], [1.61, 3]]]
  ].forEach(k => {
    const r = [0.5, 1, -0.5].map(x => echelon(k[0], k[1], 0, k[2], x)).concat(echelon(k[0], k[3], k[4], k[5], 0.5)), non = [];
    r.forEach((e, i) => [['nez', e.nez], ['accélération', e.acc]].forEach((m, j) => { const v = (m[1] / k[6][i][j] - 1) * 100; if (!(Math.abs(v) < 10)) non.push(m[0] + (i < 3 ? ' en croisière à ' + [0.5, 1, -0.5][i] : ' en approche') + ' ' + (v > 0 ? '+' : '−') + f(Math.abs(v), 0) + ' %'); }));
    check(V.AVIONS[k[0]].nom + ' : la main est celle que l’on a réglée, à un dixième près', !non.length, non.join(', ') || undefined);
  });

  /* gaz à fond, manche tenu dès la vitesse de rotation. Volets ; nez ; accélération ; à demi-manche : quitte le sol après (s), à quelle assiette ; délai au quart */
  const tourne = (id, volets, x, dt, mode) => {
    const a = V.creer(id, { auSol: true, volets: volets, assistance: mode || 'realiste', graine: 3 }), r = { nez: 0, acc: 0, bouge: 99, quitte: 99, a: a }, c = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, volets: volets, train: true, figures: false }; let q0 = 0, tr = null, th = 0;
    for (let t = 0; t < 90 && !a.casse; t += dt) {
      if (tr === null && a.vi > V.AVIONS[id].vitesses.vr) { tr = t; th = a.tangage; q0 = a.w.x * DEG; }
      c.tangage = tr === null ? 0 : x; V.pas(a, c, piste, dt); a.evenements.forEach(e => { if (e.t === 'queue') r.queue = true; }); a.evenements.length = 0; const q = a.w.x * DEG;
      if (tr !== null) { r.nez = Math.max(r.nez, q); r.acc = Math.max(r.acc, (q - q0) / dt); if (r.bouge > 90 && a.tangage > th + 0.5) r.bouge = t - tr; if (r.quitte > 90 && !a.auSol) { r.quitte = t - tr; r.assiette = a.tangage; } if (t - tr > Math.min(12, r.quitte + 1)) break; }
      q0 = q;
    }
    return r;
  };
  const SOL = {
    comete: [0.25, [[0.8, 2.2], [2.4, 4], [5, 9]], [2, 4, 9], [2.5, 5], [7, 12], 9], zenith: [0.5, [[0.7, 1.9], [2, 3.5], [4, 7.5]], [1.5, 3, 7], [3, 6], [7, 12], 9],
    pelican: [0.4, [[1, 3], [3, 5.5], [7, 14]], [5, 9, 25], [1.5, 4], [5, 12], 6], cigale: [1 / 3, [[1.5, 3.5], [4, 7], [9, 20]], [10, 20, 50], [1, 3], [6, 14], 6], mistral: [0, [[2, 5], [5, 10], [12, 45]], [15, 35, 90], [0.5, 2.5], [12, 17], 6]
  };
  IDS.forEach(id => {
    const k = SOL[id], r = [0.25, 0.5, 1].map(x => tourne(id, k[0], x, DT)), petit = tourne(id, k[0], 0.2, DT), non = [];
    r.forEach((e, i) => { if (!dans(e.nez, k[1][i])) non.push('nez ' + i); if (e.acc > k[2][i] * 1.02) non.push('accélération ' + i); });
    if (petit.bouge > 2.5) non.push('un petit manche ne fait rien'); if (r[0].quitte > k[5]) non.push('ne décolle pas au quart'); if (!dans(r[1].quitte, k[3]) || !dans(r[1].assiette, k[4])) non.push('départ');
    if (petit.queue || r[0].queue || r[1].queue) non.push('queue par terre');
    check(V.AVIONS[id].nom + ' : la rotation d’un vrai décollage, dès un petit manche, sans départ d’un coup ni queue qui touche', !non.length,
      non.concat(r.map(e => f(e.nez) + '°/s ' + f(e.acc) + '°/s²')).join(', ') + ' ; à demi-manche, quitte le sol en ' + f(r[1].quitte) + ' s à ' + f(r[1].assiette) + '°');
    const v = (r[1].nez / { cigale: 6.5, mistral: 9.3, pelican: 4.5, comete: 3.3, zenith: 2.6 }[id] - 1) * 100;          /* reel.main.sol ; sans effet sur le Mistral, dont le nez est déjà haut */
    check(V.AVIONS[id].nom + ' : la rotation est celle que l’on a réglée, à un dixième près', Math.abs(v) < 10, f(r[1].nez, 2) + '°/s à demi-manche, ' + (v < 0 ? '−' : '+') + f(Math.abs(v), 0) + ' %');
  });

  /* « Assisté » : la main demande une pente. Les deux petits avions sautaient ; ils doivent encore répondre. Nez au plus (°/s), accélération au plus (°/s²), nez au moins à demi-manche */
  [['cigale', 65, 1, 300, 6, 18, 2.5], ['cigale', 110, 0, 600, 6, 18, 2], ['mistral', 95, 0, 600, 10, 45, 4], ['mistral', 170, 0, 600, 11, 45, 4]].forEach(k => {
    const r = [0.25, 0.5, 1, -0.5].map(x => echelon(k[0], k[1], k[2], k[3], x, 'assiste')), d = tourne(k[0], SOL[k[0]][0], 0.5, DT, 'assiste'), q = Math.max.apply(null, r.map(e => e.nez)), acc = Math.max.apply(null, r.map(e => e.acc));
    check(V.AVIONS[k[0]].nom + ' assisté à ' + k[1] + ' kt : il ne saute plus, et il répond', q <= k[4] * 1.02 && acc <= k[5] * 1.02 && r[1].nez >= k[6] && d.nez <= 1.3 * SOL[k[0]][1][1][1] && d.acc <= 2 * SOL[k[0]][2][1] && d.quitte < 6,
      'au plus ' + f(q) + '°/s et ' + f(acc) + '°/s², demi-manche ' + f(r[1].nez) + '°/s ; rotation ' + f(d.nez) + '°/s, ' + f(d.acc) + '°/s²');
  });

  /* « Terrain ! » : devant le relief, la main retrouve toute la vivacité de l’avion, celle que le pilote automatique a gardée */
  [['cigale', 75], ['mistral', 110]].forEach(k => {
    const monte = (presse, direct) => { const a = V.creer(k[0], { y: 900, vitesse: vraie(k[1], 900), pente: -4, assistance: 'assiste', graine: 3 }); voler(a, air, 3, (b, c) => { c.gaz = 1; c.tangage = 0.7; c.presse = presse; c.direct = direct; }); return a.y - 900; };
    const vite = monte(true, false), pilote = monte(true, true), sans = monte(false, false);
    check(V.AVIONS[k[0]].nom + ' assisté, « Terrain ! » : la main lève le nez aussi vite qu’avant', Math.abs(vite - pilote) < 0.05 && vite > sans + 1, 'en 3 s : ' + f(vite) + ' m, ' + f(sans) + ' sans l’alarme');
  });

  /* « Assisté », voltige permise (le vol libre au-dessus de 120 m) : au bout de la course, le Mistral fait sa boucle. Elle s’engage en tirant de plus en plus : d’un coup, un
     degré de téléphone de plus faisait passer le nez de 6 à 40°/s. Devant le relief, toute la vivacité d’avant */
  [170, 140].forEach(kt => {
    const a = V.creer('mistral', { y: 900, vitesse: vraie(kt, 900), assistance: 'assiste', graine: 3 }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, volets: 0, train: false, figures: true }; let q0 = 0, acc = 0, g = 0, tour = 0, t = 0;
    for (; t < 30 && tour < 360 && !a.casse; t += DT) { c.tangage = t < 0.5 ? 0 : 1; V.pas(a, c, air, DT); a.evenements.length = 0; const q = a.w.x * DEG; if (t < 2) acc = Math.max(acc, (q - q0) / DT); q0 = q; g = Math.max(g, a.g); tour += q * DT; }
    check('Mistral assisté à ' + kt + ' kt : la boucle s’engage peu à peu, et fait le tour', acc < 50 && g > 4 && g < 5.4 && tour >= 360 && t < 13, f(acc) + '°/s², ' + f(g) + ' g, le tour en ' + f(t) + ' s');
  });
  {
    const tire = presse => { const a = V.creer('mistral', { y: 900, vitesse: vraie(160, 900), pente: -4, assistance: 'assiste', graine: 3 }); let g = 0; voler(a, air, 1, (b, c) => { c.gaz = 1; c.tangage = 1; c.figures = true; c.presse = presse; g = Math.max(g, b.g); }); return { g: g, y: a.y }; }, vite = tire(true), sans = tire(false);
    check('Mistral assisté, voltige permise, « Terrain ! » : à fond, tous ses g tout de suite', vite.g > 5.2 && vite.y > sans.y + 1, f(vite.g) + ' g dans la première seconde, ' + f(vite.y - sans.y) + ' m plus haut que sans l’alarme');
  }

  {
    const a = V.creer('mistral', { y: 1500, vitesse: 90, assistance: 'assiste', graine: 3 }), c = { tangage: 1, roulis: 0, lacet: 0, gaz: 1, volets: 0, train: false, figures: true }; let q0 = 0, acc = 0;
    for (let t = 0; t < 1.5; t += DT) V.pas(a, c, air, DT);
    V.replacer(a, { x: 0, y: 1500, z: 0, cap: 0, vitesse: 90, gaz: 1, assistance: 'assiste' });
    for (let t = 0; t < 0.4; t += DT) { V.pas(a, c, air, DT); const q = a.w.x * DEG; acc = Math.max(acc, (q - q0) / DT); q0 = q; }
    check('… et un passage repris la main à fond repart de rien, pas des g d’avant', acc < 60, f(acc) + '°/s²');
  }

  /* une main qui tire depuis l’arrêt : le nez attend la vitesse, et l’avion ne s’arrache pas trop tôt */
  ['cigale', 'pelican', 'comete', 'zenith'].forEach(id => {
    const P = V.AVIONS[id], r = [0.25, 0.5, 0.75].map(x => {
      const a = V.creer(id, { auSol: true, volets: SOL[id][0], assistance: 'realiste', graine: 3 }); let nez = 0, part = 0, queue = false;
      voler(a, piste, 60, (b, c) => { c.gaz = 1; c.tangage = x; c.lacet = borne(-ecart(b.cap) * 0.12 + b.w.y * 0.6, -1, 1); c.roulis = borne(-b.roulis * 0.05 + b.w.z * 0.2, -1, 1); if (!nez && !b.roues[0].contact) nez = b.vi / P.vitesses.vr; if (!part && !b.auSol) part = b.vi / P.vitesses.vr; return b.hauteur < 15 && !b.casse; }).forEach(e => { if (e.t === 'queue') queue = true; });
      return { nez: nez, part: part, ok: !a.casse && !queue && part > 0.98 && nez > (x < 0.3 ? 0.8 : x < 0.6 ? 0.6 : 0.3) };
    });
    check(P.nom + ' : manche tenu depuis l’arrêt, le nez attend la vitesse, l’avion aussi', r.every(x => x.ok), 'au quart, à demi, aux trois quarts : le nez se lève à ' + r.map(x => f(x.nez, 2)).join(', ') + ', l’avion part à ' + r.map(x => f(x.part, 2)).join(', ') + ' fois la vitesse de rotation');
  });

  ['comete', 'zenith'].forEach(id => {
    const P = V.AVIONS[id], nom = P.nom + ', commandes électriques : ';
    /* trente degrés d’inclinaison, quinze secondes sans toucher au tangage */
    const a = V.creer(id, { y: 3000, vitesse: vraie(285, 3000), assistance: 'realiste' }), g = a.gaz; voler(a, air, 15, (b, c) => { c.roulis = borne((30 - b.roulis) * 0.03 + b.w.z * 0.25, -1, 1); c.gaz = borne(g + (285 * KT - b.vi) * 0.05, 0, 1); });
    check(nom + 'en virage à 30°, main au neutre, l’altitude tient', Math.abs(a.y - 3000) < 50 && a.roulis > 25, f(a.y - 3000, 0) + ' m en 15 s');
    /* la limite de l’avion, sans la dépasser : ressource d’urgence d’un piqué de 8°, vite */
    const b = V.creer(id, { y: 3000, vitesse: vraie(P.vitesses.vne / KT * 0.98, 3000), pente: -8, assistance: 'realiste' }); let gM = 0; voler(b, air, 6, (d, c) => { c.tangage = d.tangage < 12 ? 1 : 0; gM = Math.max(gM, d.g); return !d.casse; });
    check(nom + 'main au bout, tout ce que l’avion supporte, et pas plus', !b.casse && gM > P.charge.max * 0.92 && gM < P.charge.max * 1.04, f(gM, 2) + ' g pour ' + P.charge.max);
    const n = V.creer(id, { y: V.preparer(id).hRepos + 2.2, vitesse: P.vitesses.vref * 0.92, pente: -1, volets: 1, train: true, gaz: 0, assistance: 'realiste' }); let pose = false, q = 0;
    voler(n, piste, 9, (d, c) => { pose = pose || d.auSol; c.gaz = 0; c.volets = 1; c.tangage = pose ? 0 : borne((7 - d.tangage) * 0.12 - d.w.x * DEG * 0.05 + 0.15, -0.4, 1); if (pose && !d.roues[0].contact) q = Math.max(q, -d.w.x * DEG); });
    check(nom + 'posé, main au neutre, le nez descend sans tomber sur son train', !n.casse && n.roues[0].contact && q > 1 && q < 3.5, f(q) + '°/s au plus');
    /* gaz réduits, la main qui a arrondi reste tirée : elle retient le nez qui descend, elle ne le relève pas */
    const garde = [0.15, 0.3].map(x => {
      const m = V.creer(id, { y: V.preparer(id).hRepos + 2.2, vitesse: P.vitesses.vref * 0.95, pente: -1, volets: 1, train: true, gaz: 0, assistance: 'realiste', graine: 3 }); let th = null, monte = 0;
      voler(m, piste, 14, (d, c) => { if (th === null && d.auSol) th = d.tangage; c.gaz = 0; c.tangage = th === null ? borne((6.5 - d.tangage) * 0.12 - d.w.x * DEG * 0.05 + 0.15, -0.4, 1) : x; c.roulis = borne(-d.roulis * 0.04 + d.w.z * 0.2, -1, 1); if (th !== null) monte = Math.max(monte, d.tangage - th); return !d.casse; });
      return { monte: monte, bas: !m.casse && m.roues[0].contact };
    });
    check(nom + 'posé, gaz réduits, la main de l’arrondi retient le nez, elle ne le relève pas', garde.every(e => e.bas && e.monte < 0.8), garde.map(e => '+ ' + f(e.monte) + '°').join(', '));
    /* l’incidence est gardée : gaz réduits et main tirée, il ralentit, s’enfonce et vole encore ; au bout de la course seulement, il décroche */
    const tire = (x, volets) => {
      const e = V.creer(id, { y: 3000, vitesse: 1.4 * (volets ? P.vitesses.vs0 : P.vitesses.vs1), volets: volets, train: !!volets, assistance: 'realiste', graine: 3 }); let k = 0;
      voler(e, {}, 40, (d, c, t) => { c.gaz = 0; c.tangage = Math.min(x, t * 0.5); c.roulis = borne(-d.roulis * 0.03 + d.w.z * 0.6, -1, 1); k = Math.max(k, d.decrochage); }); return k;
    }, vole = Math.max.apply(null, [0.35, 0.5, 0.75].map(x => Math.max(tire(x, 0), tire(x, 1)))), fond = Math.min(tire(1, 0), tire(1, 1));
    check(nom + 'gaz réduits, main tirée aux trois quarts, il ne décroche pas ; à fond, oui', vole < 0.12 && fond > 0.42, 'décrochage ' + f(vole, 2) + ' et ' + f(fond, 2));
    /* main au neutre : trop cabré, le nez revient ; trop vite en descente, il se relève avant que la structure ne lâche */
    const h = V.creer(id, { y: 3000, vitesse: vraie(300, 3000), assistance: 'realiste', graine: 3 }); let haut = 0;
    voler(h, air, 22, (d, c, t) => { c.gaz = 1; if (!haut && d.tangage > 26) haut = t; c.tangage = haut ? 0 : 0.6; return !haut || t < haut + 12; });
    const v = V.creer(id, { y: 3000, vitesse: vraie(P.vitesses.vne / KT * 0.97, 3000), pente: -4, assistance: 'realiste', graine: 3 }); voler(v, air, 25, (d, c) => { c.gaz = 0.8; });
    check(nom + 'main au neutre, trop cabré ou trop vite, le nez revient de lui-même', haut > 0 && h.tangage < 21 && !v.casse && v.tangage > -1, 'de 26° à ' + f(h.tangage) + '° ; en descente trop rapide, ' + f(v.tangage) + '°' + (v.casse ? ', ' + v.casse : ''));
  });

  /* remise de gaz : la vitesse monte vite, le nez veut monter. Pousser un peu doit toujours tenir au moins aussi bien que lâcher */
  IDS.forEach(id => {
    const P = V.AVIONS[id], th = [0, -0.1, -0.2, -0.3].map(x => {
      const a = V.creer(id, { y: 300, vitesse: P.vitesses.vref * 1.03, pente: -3, volets: 1, train: true, assistance: 'realiste', graine: 3 });
      voler(a, air, 9, (b, c, t) => { if (t > 1) c.gaz = 1; c.tangage = t > 1.5 ? x : 0; c.roulis = borne(-b.roulis * 0.04 + b.w.z * 0.2, -1, 1); c.lacet = borne(b.beta * 0.05, -1, 1); }); return a.tangage;
    });
    check(P.nom + ' : remise de gaz, pousser un peu ne tient jamais moins bien que lâcher', th[1] < th[0] + 1 && th[2] < th[1] && th[3] < th[2], 'assiette après 8 s : ' + th.map(x => f(x)).join(', ') + '° (manche 0, −0,1, −0,2, −0,3)');
  });

  /* la même main, du décollage au virage, à 20, 30, 60 et 120 images par seconde */
  {
    const vole = (id, fps) => {
      const a = V.creer(id, { auSol: true, volets: CRAN[id], assistance: 'realiste', graine: 3 }), c = { gaz: 1, volets: CRAN[id], train: true }; let tr = null;
      for (let i = 0; i < 45 * fps; i++) { const t = i / fps; if (tr !== null && t >= tr + 12) break; if (i % (fps / 2) === 0) { if (tr === null && a.vi > V.AVIONS[id].vitesses.vr) tr = t; c.tangage = tr === null ? 0 : t - tr < 3 ? 0.4 : 0.15 * Math.sin(t); c.roulis = a.hauteur > 20 ? borne((15 - a.roulis) * 0.03, -0.3, 0.3) : 0; } V.pas(a, c, piste, 1 / fps); a.evenements.length = 0; }
      return a;
    };
    let d = 0, h = 1e9; IDS.forEach(id => { const r = vole(id, 60); h = Math.min(h, r.casse ? 0 : r.hauteur); [20, 30, 120].forEach(n => { const a = vole(id, n); d = Math.max(d, Math.hypot(a.x - r.x, a.y - r.y, a.z - r.z), Math.abs(a.tangage - r.tangage)); }); });
    check('du décollage au virage, le même vol à 20, 30, 60 et 120 images/s', d < 1e-6 && h > 4, d.toExponential(1) + ' m, au moins à ' + f(h) + ' m de haut');
  }

  /* valeurs folles, vol repris à zéro */
  {
    const vole = (a, x, direct, T) => { const c = { roulis: 0, lacet: 0, gaz: 0.6 }; for (let i = 0; i < T * 60; i++) { c.tangage = i < 90 ? x : 0; if (direct !== undefined) c.direct = direct; V.pas(a, c, air, DT); a.evenements.length = 0; } return [a.x, a.y, a.z, a.tangage, a.g, a.w.x].join(); };
    const o = { y: 2000, assistance: 'realiste', graine: 3 }, non = [];
    IDS.forEach(id => {
      const neuf = () => V.creer(id, o), zero = vole(neuf(), 0, undefined, 4), fond = vole(neuf(), 1, undefined, 4), demi = vole(neuf(), 0.5, undefined, 4);
      [NaN, undefined, null, 'tirer', {}, Infinity, -Infinity].forEach(x => { if (vole(neuf(), x, undefined, 4) !== zero) non.push(id + ' ' + x); }); if (vole(neuf(), 50, undefined, 4) !== fond) non.push(id + ' 50');
      [false, 0, 1, 'oui', NaN, null].forEach(x => { if (vole(neuf(), 0.5, x, 4) !== demi) non.push(id + ' direct ' + x); }); if (vole(neuf(), 0.5, true, 4) === demi) non.push(id + ' direct sans effet');
      const b = neuf(); vole(b, 0.8, undefined, 1); V.replacer(b, o); if (vole(b, 0.5, undefined, 4) !== demi) non.push(id + ' recommencer');
    });
    check('valeurs folles : comme si la main n’y était pas ; « Recommencer » : la main repart du neutre', !non.length, non.join(', ') || undefined);
  }

  /* gouverne en panne : dure, elle ne rend que sa part ; bloquée, plus rien ; lente, le nez ne bat pas */
  IDS.forEach(id => {
    const P = V.AVIONS[id], kt = P.vitesses.croisiere / KT * 0.9, y = LIGNE[id] ? 3000 : 900, n = P.moteur.x.length, N = Array(n).fill(0);
    const e = (t, l) => ({ moteurs: N.map(() => ({ marche: true, gaz: 1, poussee: 1, trainee: 0 })), volets: { max: 1, fige: false, asymetrie: 0, vitesse: 1 }, train: { jambes: [1, 1, 1], bloque: false, secours: false, roule: [0, 0, 0], freins: [1, 1, 1] }, freins: 1, freinAuto: 0, gouvernes: { tangage: t, roulis: 1, lacet: 1, lenteur: l }, aerofreins: 1, inverseurs: N.map(() => true), portance: 1, trainee: 0, masse: 0, carburant: P.carburant.depart, balourd: 0 });
    const bonne = echelon(id, kt, 0, y, 0.5, 'realiste', e(1, 0)), dure = echelon(id, kt, 0, y, 0.5, 'realiste', e(0.45, 0)), morte = echelon(id, kt, 0, y, 0.5, 'realiste', e(0, 0)), lente = echelon(id, kt, 0, y, 0.5, 'realiste', e(1, 0.8));
    check(P.nom + ' : gouverne dure, bloquée, lente : de vraies pannes', dure.g < 0.62 * bonne.g && dure.g > 0.3 * bonne.g && morte.nez < 0.8 && lente.nez < bonne.nez && lente.suite < 0.6 && lente.retour < 0.3, 'demi-manche : ' + [bonne, dure, morte, lente].map(x => f(x.nez) + '°/s').join(', ') + ' ; lente, ' + f(lente.suite * 100, 0) + ' % de suite');
  });

  /*
   * « direct » : la gouverne du pilote automatique. Ses ordres sont calculés pour l’ancienne loi, elle ne doit pas bouger d’un millimètre. Valeurs relevées sur la
   * version du 25/12/2026, avant que la main ne demande des g : x, y, z, assiette, g après 25 s d’air agité ; et au décollage, après 45 s.
   */
  {
    const T = [
      ['cigale', 'assiste', false, [568.621, 904.337, -1271.285, 2.397, 0.869]], ['cigale', 'realiste', false, [631.536, 949.548, -1089.477, 6.44, 1.192]],
      ['mistral', 'assiste', false, [860.268, 951.422, -1879.745, 6.923, 0.508]], ['mistral', 'realiste', false, [1825.358, 517.367, -1397.614, -7.22, 1.411]],
      ['pelican', 'assiste', false, [819.447, 902.771, -2003.649, 0.922, 1.096]], ['pelican', 'realiste', false, [847.349, 1041.628, -1849.589, 8.872, 1.148]],
      ['comete', 'assiste', false, [1229.111, 921.031, -3137.978, 3.38, 1.16]], ['comete', 'realiste', false, [1275.815, 1401.326, -2591.906, 25.831, 1.415]],
      ['zenith', 'assiste', false, [1312.597, 917.674, -3379.403, 3.13, 1.139]], ['zenith', 'realiste', false, [1325.992, 1501.816, -2780.428, 30.636, 1.499]],
      ['comete', 'realiste', true, [755.053, 265.161, -2128.006, 47.013, 1.077]], ['zenith', 'realiste', true, [779.372, 242.893, -2179.361, 41.137, 1.08]],
      ['comete', 'assiste', true, [806.763, 116.82, -2228.136, 11.85, 1.023]]
    ];
    const vole = (id, mode, sol) => {
      const P = V.AVIONS[id], a = V.creer(id, { y: sol ? 0 : 900, auSol: sol, cap: 20, volets: sol ? 0.25 : 0, train: sol, assistance: mode, graine: 3 }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.8, volets: a.volets, train: sol, direct: true };
      const m = { sol: piste.sol, vent: (x, y, z, t, s) => { s.x = 4 * Math.sin(t * 0.7); s.y = Math.sin(t * 1.7); s.z = 0; return s; }, pistes: [] };
      for (let i = 0; i < (sol ? 2700 : 1500); i++) { const t = Math.floor(i / 60); c.gaz = sol ? 1 : 0.8; c.tangage = sol ? (a.vi > P.vitesses.vr ? 0.3 : 0) : 0.3 * Math.sin(t * 0.9); c.roulis = sol ? 0 : 0.4 * Math.sin(t * 0.6 + 1); V.pas(a, c, m, DT); a.evenements.length = 0; }
      return [a.x, a.y, a.z, a.tangage, a.g];
    };
    let d = 0, non = []; T.forEach(k => { const r = vole(k[0], k[1], k[2]), e = Math.max.apply(null, r.map((x, i) => Math.abs(x - k[3][i]))); d = Math.max(d, e); if (e > 0.002) non.push(k[0] + ' ' + k[1] + (k[2] ? ' au sol' : '') + ' ' + f(e, 3)); });
    check('« direct » : la loi que connaît le pilote automatique, au millimètre', !non.length, non.join(', ') || 'écart ' + f(d, 4));
  }
}

/* ================= DOUCEUR ================= */
console.log('--- Assisté : douceur du manche ---');
{
  const lim = { cigale: [0.4, 1.7], mistral: [-0.5, 3.3], pelican: [0.5, 1.6], comete: [0.6, 1.4], zenith: [0.6, 1.4] };
  IDS.forEach(id => {
    let g0 = 1, g1 = 1, dep = 0, fin = 0, g3 = 1;
    [0.3, -0.3, 0.6, -0.6, 0.85, -0.85].forEach(s => {
      const a = V.creer(id, { y: 1500, assistance: 'assiste' }); let pic = 0, p = 0;
      voler(a, {}, 18, (b, c, t) => {
        c.gaz = 0.7; c.tangage = t > 1 && t < 8 ? s : 0; p = Math.atan2(b.vz, b.vsol) * DEG; g0 = Math.min(g0, b.g); g1 = Math.max(g1, b.g); if (s === 0.3) g3 = Math.max(g3, b.g);
        if (t < 8) { pic = Math.max(pic, Math.abs(p)); if (t > 7.9 && Math.abs(s) < 0.7) dep = Math.max(dep, pic / Math.abs(p) - 1); }
      });
      fin = Math.max(fin, Math.abs(p));
    });
    check(V.AVIONS[id].nom + ' : échelons de manche', g0 > lim[id][0] && g1 < lim[id][1] && dep < 0.14 && fin < 1, 'de ' + f(g0) + ' à ' + f(g1) + ' g (' + f(g3) + ' g au tiers du manche), dépassement ' + f(dep * 100, 0) + ' %, pente au lâcher ' + f(fin, 2) + '°');
  });
  /* volets rentrés bien trop tôt, juste après l’envol : l’avion ne doit pas s’enfoncer (ensuite, à pleins gaz et en palier, la Comète garde son altitude à 3 m près en accélérant, le Zénith, 270 t, à 5 m) */
  ['cigale', 'pelican', 'comete', 'zenith'].forEach(id => {
    const a = V.creer(id, { auSol: true, volets: CRAN[id], assistance: 'assiste' }); let h = 0, creux = 0;
    voler(a, calme, 100, (b, c) => { c.gaz = 1; if (b.hauteur > 20 || h > 20) { c.volets = 0; c.train = false; } h = Math.max(h, b.hauteur); if (b.vi < 0.8 * V.AVIONS[id].vitesses.vne) creux = Math.max(creux, h - b.hauteur); });
    check(V.AVIONS[id].nom + ' : volets rentrés à 20 m du sol', !a.casse && creux < (id === 'zenith' ? 5 : id === 'comete' ? 3 : 2) && a.volets < 0.01 && a.hauteur > 100, 'creux ' + f(creux) + ' m, ' + f(a.hauteur, 0) + ' m et ' + f(a.vi / KT, 0) + ' kt après 100 s');
  });
}

/* ================= DÉCOLLAGE ================= */
console.log('--- Décollage (piste en dur, niveau de la mer) ---');
{
  const l = { cigale: [220, 380], mistral: [130, 330], pelican: [150, 420], comete: [1100, 1750], zenith: [1300, 2100] };
  MODES.forEach(mode => IDS.forEach(id => {
    const r = decoller(id, mode);
    check(V.AVIONS[id].nom + ' ' + mode, !r.a.casse && !r.alerte && entre(r.roulage, l[id][0], l[id][1]) && r.xm < 4 && r.creux > -0.01 && r.a.hauteur > 40,
      'roulage ' + f(r.roulage, 0) + ' m, décolle à ' + f(r.v / KT, 0) + ' kt, passe 15 m à ' + f(r.d15, 0) + ' m, écart ' + f(r.xm) + ' m');
  }));
  const h = decoller('cigale', 'assiste', { surface: 'herbe' }), d = decoller('cigale', 'assiste');
  check('l’herbe allonge le décollage', h.roulage > d.roulage * 1.1 && !h.a.casse, f(d.roulage, 0) + ' → ' + f(h.roulage, 0) + ' m');
  const v = decoller('comete', 'assiste', { vent: vent(25) });
  check('Comète assistée : décollage par 25 kt de travers, dans la largeur de la piste', !v.a.casse && v.xm < 14, 'écart ' + f(v.xm) + ' m');
  const bas = decoller('cigale', 'assiste', { m: montagne(), depart: { z: -606, cap: 180, auSol: true } });
  check('Cigale : la piste de montagne se décolle dans la descente', !bas.a.casse && bas.roulage < 560, 'roulage ' + f(bas.roulage, 0) + ' m sur 616');
}

/* ================= AVION DE LIGNE EN RÉALISTE : LA MISE DES GAZ ================= */
console.log('--- Réaliste : à la mise des gaz, l’avion de ligne va droit ---');
{
  /* gaz à fond, jusqu’à la rotation ; joueur(a, c, t) : ce que fait la main, rien s’il est absent */
  const gazer = (id, v, joueur, o) => {
    const P = V.AVIONS[id], a = V.creer(id, Object.assign({ auSol: true, z: -60, volets: CRAN[id], assistance: 'realiste', graine: 3 }, o)), r = { a: a, xm: 0, cap: 0 };
    voler(a, plat({ vent: v }), 60, (b, c, t) => {
      c.gaz = Math.min(1, t * 4); c.lacet = 0; if (joueur) joueur(b, c, t);
      r.xm = Math.max(r.xm, Math.abs(b.x)); r.cap = Math.abs(ecart(b.cap)) > Math.abs(r.cap) ? ecart(b.cap) : r.cap; return !b.casse && b.vi < P.vitesses.vr;
    });
    return r;
  };
  const vents = [['sans vent', vent(0)], ['brise de droite', vent(8, 0.5)], ['15 kt de gauche', vent(-15, 1.5)], ['25 kt de droite, rafales', vent(25, 2.5)]];
  ['comete', 'zenith'].forEach(id => vents.forEach(v => {
    const r = gazer(id, v[1]);
    check(V.AVIONS[id].nom + ', ' + v[0] + ', pieds au plancher : reste sur l’axe jusqu’à la rotation', !r.a.casse && r.a.vi >= V.AVIONS[id].vitesses.vr && r.xm < 2.5 && Math.abs(r.cap) < 1.5, 'écart ' + f(r.xm, 2) + ' m, cap ' + f(r.cap, 2) + '°');
  }));
  /* un coup de palonnier d’une seconde à 60 kt : le même virage, que le vent vienne d’un côté, de l’autre, ou qu’il n’y en ait pas */
  const coup = (v, sens) => { let t0 = null, x0 = 0, cap = 0, x1 = 0, c1 = 0; gazer('comete', v, (b, c, t) => {
    if (t0 === null && b.vsol > 60 * KT) { t0 = t; x0 = b.x; }
    if (t0 !== null && t < t0 + 1) c.lacet = 0.3 * sens; if (t0 !== null && t < t0 + 2) cap = ecart(b.cap); if (t0 !== null && t < t0 + 9) { x1 = b.x - x0; c1 = ecart(b.cap); }
  }); return { cap: cap, x: x1, fin: c1 }; };
  const coups = [vent(0), vent(20), vent(-20)].map(v => [coup(v, 1), coup(v, -1)]);
  check('un coup de palonnier : l’avion tourne du côté demandé, pareil par 20 kt de travers, puis reprend une ligne parallèle à la piste', coups.every(k => k.every((q, i) => entre(q.cap * (i ? -1 : 1), 0.8, 2.5) && entre(q.x * (i ? -1 : 1), 0.4, 6) && Math.abs(q.fin) < 0.8)),
    coups.map(k => k.map(q => f(q.cap) + '° ' + f(q.x) + ' m').join(' / ')).join(' ; '));
  const petits = [coup(vent(20), 0.3), coup(vent(-20), -0.3)];
  check('un tout petit coup de palonnier contre le vent ne rend pas l’avion au vent', petits.every((q, i) => entre(q.cap * (i ? -1 : 1), 0, 1) && Math.abs(q.x) < 1.5), petits.map(q => f(q.cap, 2) + '° ' + f(q.x) + ' m').join(' ; '));
  /* moteur coupé pendant la course : là, il tire, et c’est au joueur de le tenir */
  const panne = (pied) => { let coupe = false; return gazer('comete', vent(0), (b, c) => { if (!coupe && b.vsol > 125 * KT) { coupe = true; V.panne(b, true, 0); } if (coupe && pied) c.lacet = borne(-ecart(b.cap) * 0.15 + b.w.y * 1.2 - b.x * 0.02, -1, 1); }); };
  const seul = panne(false), tenu = panne(true);
  check('moteur gauche coupé à 125 kt : l’avion part à gauche si on ne fait rien, et se tient au palonnier', seul.cap < -4 && Math.abs(tenu.cap) < 4 && tenu.xm < 12, 'seul ' + f(seul.cap) + '°, au palonnier ' + f(tenu.cap) + '° et ' + f(tenu.xm) + ' m');
  const sans = gazer('comete', vent(20), (b, c) => { c.pieds = false; });
  check('commande « pieds » à faux (le pilote automatique tient lui-même l’axe) : rien ne s’en mêle', Math.abs(sans.cap) > 3, f(sans.cap) + '°');
  /* roulé en réaliste, tourné en assisté, puis réaliste de nouveau : c’est la nouvelle direction qui est tenue, pas l’ancienne */
  {
    const a = V.creer('comete', { auSol: true, volets: CRAN.comete, assistance: 'realiste', graine: 3 }), m = plat({ vent: vent(0) }); let c0 = 0, pire = 0;
    voler(a, m, 8, (b, c) => { c.gaz = 0.5; c.lacet = 0; }); const tenue = a._.ligne.on; V.assistance(a, 'assiste');
    voler(a, m, 40, (b, c) => { c.gaz = b.vsol > 6 ? 0 : 0.3; c.lacet = 1; c.freins = 0; return Math.abs(ecart(b.cap)) < 60; });
    voler(a, m, 20, (b, c) => { c.gaz = 0; c.lacet = 0; c.freins = 1; return b.vsol > 0.05; });
    c0 = a.cap; V.assistance(a, 'realiste');
    voler(a, m, 14, (b, c) => { c.gaz = 1; c.lacet = 0; c.freins = 0; pire = Math.max(pire, Math.abs(ecart(b.cap - c0))); });
    check('ligne tenue, puis « Assisté », un virage, et « Réaliste » de nouveau : l’avion part droit devant lui', tenue && Math.abs(ecart(c0)) > 50 && a.vsol > 15 && pire < 1, 'cap ' + f(c0) + '°, écart ' + f(pire, 2) + '°');
  }
  /* l’effet d’hélice, lui, reste : c’est le charme des petits */
  const h = gazer('cigale', vent(0));
  check('Cigale réaliste : l’hélice tire toujours à gauche', h.a.x < -2, f(h.a.x) + ' m');
  /* posé en crabe, plus personne au palonnier : le nez revient dans l’axe et l’avion reste sur la piste */
  ['comete', 'zenith'].forEach(id => [[15, 5], [-15, -5], [25, 8]].forEach(k => {
    const a = V.creer(id, { x: 0, y: V.preparer(id).hRepos + 3, z: -400, cap: k[1], vitesse: V.AVIONS[id].vitesses.vref, pente: -2, volets: 1, train: true, gaz: 0, assistance: 'realiste', graine: 3 }); let xm = 0, tp = null, c1 = 0;
    const v = Math.hypot(a.v.x, a.v.z); a.v.x = 0; a.v.z = -v;
    voler(a, plat({ vent: vent(k[0]) }), 80, (b, c, t) => {
      if (tp === null && b.auSol) tp = t; c.volets = 1; c.gaz = 0; c.tangage = b.auSol ? 0 : borne((4 - b.tangage) * 0.08 - b.w.x, -0.5, 0.8); c.roulis = borne(-b.roulis * 0.06 + b.w.z * 0.3, -1, 1); c.freins = tp !== null && t - tp > 2 ? 0.5 : 0;
      if (tp !== null) { xm = Math.max(xm, Math.abs(b.x)); if (t - tp > 5) c1 = Math.max(c1, Math.abs(ecart(b.cap))); } return !b.casse && !(tp !== null && b.vsol < 0.5);
    });
    check(V.AVIONS[id].nom + ' posé avec ' + Math.abs(k[1]) + '° de crabe par ' + Math.abs(k[0]) + ' kt de travers, palonnier lâché : reste sur la piste', !a.casse && xm < 20 && c1 < 3, a.casse || 'écart ' + f(xm) + ' m, cap tenu à ' + f(c1) + '°');
  }));
}

/* ================= ATTERRISSAGE ================= */
console.log('--- Atterrissage par un petit pilote d’essai ---');
{
  const l = { cigale: 520, mistral: 1050, pelican: 700, comete: 1350, zenith: 1650 };
  MODES.forEach(mode => IDS.forEach(id => {
    const r = atterrir(id, mode);
    check(V.AVIONS[id].nom + ' ' + mode, r.ok && r.vz < (mode === 'assiste' ? 1.2 : 2.3) && r.arret < l[id] && r.xm < 12, dire(r));
  }));
  IDS.forEach(id => { const r = atterrir(id, 'assiste', { enfant: true }); check(V.AVIONS[id].nom + ' : un enfant qui vise à peu près', r.ok && r.vz < 1.8 && r.xm < 10, dire(r)); });
  IDS.forEach(id => MODES.forEach(mode => {
    const k = LIGNE[id] ? 25 : id === 'pelican' ? 18 : 12, r = atterrir(id, mode, { vent: k });
    check(V.AVIONS[id].nom + ' ' + mode + ' : ' + k + ' kt de travers', r.ok && r.vz < 3 && r.xm < 21, dire(r));
  }));
  IDS.forEach(id => { const r = atterrir(id, 'assiste', { vent: 8, rafales: 1.5 }); check(V.AVIONS[id].nom + ' assisté dans les rafales', r.ok && r.xm < 10, dire(r)); });
  [['cigale', 'assiste'], ['cigale', 'assiste', true], ['cigale', 'realiste'], ['mistral', 'assiste']].forEach(k => {
    const r = atterrir(k[0], k[1], { montagne: true, enfant: k[2] });
    check('piste de montagne : ' + V.AVIONS[k[0]].nom + ' ' + k[1] + (k[2] ? ' (enfant)' : ''), r.ok && r.arret < 616 && r.xm < 12, dire(r));
  });
  /* une falaise juste avant la piste ne fait pas bondir l’avion assisté : il se pose comme sur du plat */
  IDS.forEach(id => {
    const p = atterrir(id, 'assiste'), l = [10, 25, 45].map(h => atterrir(id, 'assiste', { falaise: h }));
    check(V.AVIONS[id].nom + ' assisté : une piste d’Europe en haut d’une falaise', l.every(q => q.ok && q.bond < 0 && Math.abs(q.seuil - p.seuil) < 20), 'au mieux ' + l.map(q => f(q.bond)).join(', ') + ' m/s avant de toucher ; à ' + f(p.seuil, 0) + ' m du seuil sur le plat, ' + l.map(q => f(q.seuil, 0)).join(', ') + ' m avec 10, 25 et 45 m de vide');
  });
  /* une piste plus basse que le terrain d’avant : il ne plonge pas avec le sol qui redescend */
  IDS.forEach(id => {
    const p = atterrir(id, 'assiste'), l = [4, 8].map(h => atterrir(id, 'assiste', { cuvette: h }));
    check(V.AVIONS[id].nom + ' assisté : une piste d’Europe plus basse que le terrain d’avant', l.every(q => q.ok && q.vz < 1.8 && q.plonge < p.plonge + 1.5), 'descente au plus ' + f(p.plonge) + ' m/s sur le plat, ' + l.map(q => f(q.plonge)).join(' et ') + ' avec 4 et 8 m de plus avant le seuil ; toucher ' + l.map(q => f(q.vz, 2)).join(', ') + ' à ' + f(p.seuil, 0) + ', ' + l.map(q => f(q.seuil, 0)).join(', ') + ' m du seuil');
  });
  /* l’enfant coupe les gaz et lâche tout, n’importe où en finale : l’avion garde sa vitesse, puis arrondit seul */
  IDS.forEach(id => {
    const P = V.AVIONS[id], vz = []; let casse = '';
    [0.95, 1.08].forEach(k => [3, 8, 16, 30, 60, 90].forEach(h => {
      const h0 = Math.max(60, h + 15), a = V.creer(id, { x: 5, y: V.preparer(id).hRepos + h0, z: h0 * 19 - 300, vitesse: P.vitesses.vref * k, pente: -3, volets: 1, train: true, assistance: 'assiste', graine: 3 }), p = pilote(id, 'assiste', {}); let lache = false;
      const ev = voler(a, calme, 90, (b, c) => { if (b.hauteur < h) lache = true; if (!lache) { p(b, c); return; } c.gaz = c.tangage = c.roulis = c.lacet = 0; return !b.casse && !(b.auSol && b.vsol < 30); });
      if (a.casse) casse = a.casse; vz.push(Math.max.apply(null, ev.filter(e => e.t === 'touche').map(e => e.vz).concat(casse ? 99 : 0)));
    }));
    const pire = Math.max.apply(null, vz);
    check(V.AVIONS[id].nom + ' assisté : tout lâcher entre 3 et 90 m du sol', !casse && pire < 1.8 && Math.min.apply(null, vz) > 0, casse || 'au pire ' + f(pire, 2) + ' m/s');
    /* l’inverse : gaz coupés et manche tenu tiré (à moitié, puis à fond) jusqu’au sol */
    let casseT = '', pireT = 0, gMin = 9;
    [0.5, 1].forEach(tire => [5, 10, 20, 30, 60].forEach(h => {
      const h0 = Math.max(60, h + 15), a = V.creer(id, { y: V.preparer(id).hRepos + h0, z: h0 * 19 - 300, vitesse: P.vitesses.vref, pente: -3, volets: 1, train: true, assistance: 'assiste', graine: 3 }), p = pilote(id, 'assiste', {}); let tient = false;
      const ev = voler(a, calme, 60, (b, c) => { if (b.hauteur < h) tient = true; if (!tient) { p(b, c); return; } if (!b.auSol && b.hauteur < 30) gMin = Math.min(gMin, b.g); c.gaz = c.roulis = c.lacet = 0; c.tangage = b.auSol ? 0 : tire; return !b.casse && !(b.auSol && b.vsol < 30); });
      if (a.casse) casseT = a.casse; pireT = Math.max.apply(null, [pireT].concat(ev.filter(e => e.t === 'touche').map(e => e.vz)));
    }));
    check(V.AVIONS[id].nom + ' assisté : gaz coupés, manche tenu tiré jusqu’au sol', !casseT && gMin > 0.3, casseT || 'au pire ' + f(pireT, 2) + ' m/s, jamais moins de ' + f(gMin, 2) + ' g');
  });
  /* arrondi trop tardif : on descend deux fois trop vite et l’on tire à 1,60 m du sol, une demi-seconde avant de toucher */
  const a = V.creer('cigale', { y: 14, vitesse: 32, pente: -5, volets: 1, assistance: 'realiste' }); let haut = 0, touche = false, it = 0;
  const ev = voler(a, calme, 16, (b, c) => {
    const e = -2.8 - b.vz; if (b.auSol) touche = true;
    c.volets = 1; c.gaz = b.hauteur < 4 || touche ? 0 : 0.15; c.roulis = borne(-b.roulis * 0.05, -1, 1); it = borne(it + e * 0.0015, -0.3, 0.5);
    c.tangage = touche ? 0.15 : b.hauteur < 1.6 ? 0.8 : borne(it + e * 0.25 - b.w.x * 0.6, -1, 1); c.freins = touche && b.roues[0].contact ? 0.3 : 0;
    if (touche) haut = Math.max(haut, b.hauteur);
  }), to = ev.filter(e => e.t === 'touche');
  check('réaliste : arrondi trop tardif, l’avion rebondit sans casser', !a.casse && to.length > 1 && to[0].vz > 2.2 && entre(haut, 0.4, 2.5), 'toucher ' + to.map(e => f(e.vz, 2)).join(' puis ') + ' m/s, rebond ' + f(haut, 2) + ' m' + (a.casse ? ', ' + a.casse : ''));
}

/* ================= TOUR DE PISTE ================= */
console.log('--- Vol complet : décollage, tour de piste, atterrissage ---');
MODES.forEach(mode => IDS.forEach(id => {
  const r = circuit(id, mode, { vent: 6, rafales: 0.8 }), to = r.ev.filter(e => e.t === 'touche');
  check(V.AVIONS[id].nom + ' ' + mode, !r.a.casse && r.a.vsol < 0.1 && Math.abs(r.a.x) < 15 && r.a.z < 0 && r.creux < (mode === 'assiste' ? 8 : 60) && r.g < 2.2 && to.length > 0 && to[0].vz < 2.6,
    (r.a.casse ? r.a.casse + ', ' : '') + f(r.t, 0) + ' s, ' + f(r.haut, 0) + ' m au plus haut, ' + f(r.g) + ' g, creux en montée ' + f(r.creux, 0) + ' m, dérapage ' + f(r.beta) + '°, toucher ' + (to.length ? f(to[0].vz, 2) + ' m/s' : '—') + ', arrêt à ' + f(-r.a.z, 0) + ' m du seuil');
}));

/* ================= FIGURES ================= */
console.log('--- Voltige du Mistral ---');
{
  const boucle = mode => {
    const a = V.creer('mistral', { y: 600, cap: 0, vitesse: 82, gaz: 1, assistance: mode, graine: 3 }), r = { a: a, haut: 0, dos: false, g: 0, fini: 0 };
    r.ev = voler(a, {}, 24, (b, c, t) => {
      c.gaz = 1; if (Math.abs(b.roulis) > 120) r.dos = true; if (r.dos && !r.fini && Math.abs(b.roulis) < 60 && b.tangage > -8) r.fini = t;
      r.haut = Math.max(r.haut, b.y); r.g = Math.max(r.g, b.g); if (r.fini && t > r.fini + 4) return false;
      if (mode === 'assiste') { c.tangage = t > 1 && !r.fini ? 1 : 0; return; }
      /* il tire franchement, et rend un peu la main quand l’aile approche de sa limite ; la boucle finie, il remet l’avion à plat */
      const dos = b.roulis > 90 ? b.roulis - 180 : b.roulis < -90 ? b.roulis + 180 : b.roulis;
      c.tangage = t < 1 ? 0 : r.fini ? mancheNez(V.AVIONS.mistral, b, borne(2 - b.tangage - b.vz * 0.4, -20, 20)) : borne((14 - b.alpha) * 0.25, 0, 0.8);
      c.roulis = borne(-(Math.abs(b.tangage) < 72 ? dos : 0) * 0.012 + b.w.z * 0.12, -0.4, 0.4); c.lacet = borne(b.beta * 0.04, -0.4, 0.4);
    });
    return r;
  };
  MODES.forEach(mode => {
    const r = boucle(mode);
    check('boucle ' + mode, !r.a.casse && r.dos && r.fini && Math.abs(r.a.roulis) < 15 && Math.abs(r.a.tangage) < 20 && Math.abs(ecart(r.a.cap)) < 25 && r.haut - 600 > 100 && Math.abs(r.a.y - 600) < 110,
      f(r.fini - 1) + ' s, ' + f(r.haut - 600, 0) + ' m de haut, ' + f(r.g) + ' g, sortie à ' + f(r.a.y - 600, 0) + ' m du départ, cap ' + f(ecart(r.a.cap), 0) + '°');
  });
  MODES.forEach(mode => {
    const a = V.creer('mistral', { y: 600, cap: 0, vitesse: 82, gaz: 0.9, assistance: mode, graine: 3 }); let tour = 0, p = 0, t1 = 0, ymin = 1e9;
    voler(a, {}, 7, (b, c, t) => {
      c.gaz = 0.9; tour += -b.w.z * DEG * DT * (t > 1 ? 1 : 0); p = Math.max(p, -b.w.z * DEG); ymin = Math.min(ymin, b.y); if (!t1 && tour > 355) t1 = t;
      const roule = t > 1 && tour < (mode === 'assiste' ? 300 : 325);
      if (mode === 'assiste') { c.roulis = roule ? 1 : 0; return; }
      c.tangage = t < 1 ? borne((14 - b.tangage) * 0.02, 0, 0.2) : roule ? (Math.cos(b.roulis / DEG) < 0 ? -0.05 : 0) : borne(-b.tangage * 0.01 - b.vz * 0.01, -0.3, 0.3) * Math.cos(b.roulis / DEG);
      c.roulis = roule ? 1 : t > 1 ? borne(-b.roulis * 0.012 + b.w.z * 0.08, -1, 1) : 0; c.lacet = borne(b.beta * 0.03, -0.3, 0.3);
    });
    check('tonneau ' + mode, !a.casse && entre(tour, 330, 395) && Math.abs(a.roulis) < 6 && Math.abs(a.tangage) < 12 && 600 - ymin < 45,
      f(tour, 0) + '° en ' + f(t1 - 1) + ' s, pointe ' + f(p, 0) + '°/s, perte ' + f(600 - ymin, 0) + ' m, cap ' + f(ecart(a.cap), 0) + '°');
  });
  {
    /* l’enfant lâche tout au pire moment */
    let pire = 0, non = [];
    [1.5, 2.2, 2.9, 3.6, 4.5, 5.5, 6.5, 7.5, 8.2, 8.5, 8.8, 9.5, 10.5].forEach(x => {
      const a = V.creer('mistral', { y: 900, cap: 0, vitesse: 72, gaz: 1, assistance: 'assiste' });
      voler(a, {}, x + 14, (b, c, t) => { c.gaz = 1; c.tangage = t < x ? 1 : 0; pire = Math.max(pire, 900 - b.y); });
      if (a.casse || Math.abs(a.roulis) > 5 || Math.abs(a.vz) > 6 || pire > 160) non.push(x + ' s');
    });
    check('assisté : lâcher le manche à tout moment d’une boucle ramène en palier', !non.length, non.length ? non.join(', ') : 'plus grosse perte ' + f(pire, 0) + ' m');
  }
  IDS.filter(id => id !== 'mistral').forEach(id => {
    const a = V.creer(id, { y: 1500, assistance: 'assiste' }); let phi = 0, th = 0;
    voler(a, {}, 40, (b, c, t) => { c.gaz = 1; c.roulis = Math.sin(t * 0.4) > 0 ? 1 : -1; c.tangage = Math.sin(t * 0.23) > 0 ? 1 : -1; phi = Math.max(phi, Math.abs(b.roulis)); th = Math.max(th, Math.abs(b.tangage)); });
    check(V.AVIONS[id].nom + ' assisté : manche à fond partout, jamais retourné ni en survitesse', !a.casse && phi < 62 && th < 32, 'inclinaison ' + f(phi, 0) + '°, assiette ' + f(th, 0) + '°');
  });
}

/* ================= VRILLE ================= */
console.log('--- Vrille (réaliste) ---');
function vrille(id, graine, pied) {
  const a = V.creer(id, { y: 2500, cap: 0, vitesse: V.AVIONS[id].vitesses.vs1 * 1.15, assistance: 'realiste', gaz: 0, graine: graine }), r = { a: a, tours: 0, alpha: 0, perte: null }; let y1 = 0, ph = 0, ok = 0;
  r.ev = voler(a, {}, 45, (b, c, t) => {
    c.gaz = 0;
    const q = b.q, lacet = -(2 * (q.x * q.y + q.z * q.w) * b.w.x + (1 - 2 * (q.x * q.x + q.z * q.z)) * b.w.y + 2 * (q.y * q.z - q.x * q.w) * b.w.z);
    if (t < 10) { c.tangage = Math.min(1, t * 0.25); c.lacet = t > 3 ? pied : 0; r.tours += lacet * DT / (2 * Math.PI); if (t > 3) r.alpha = Math.max(r.alpha, b.alpha); y1 = b.y; return; }
    /* sortie d’école : pied contraire, manche vers l’avant, puis on tire en douceur */
    if (!ph) { c.lacet = -pied; c.tangage = -0.3; if (lacet * pied < 0.3) ph = 1; } else {
      c.lacet = 0; c.roulis = borne(-b.roulis * 0.02 + b.w.z * 0.1, -0.6, 0.6);
      c.tangage = b.vi > 1.3 * V.AVIONS[id].vitesses.vs1 && b.alpha < 13 ? borne(-b.vz * 0.012 - b.w.x * 0.1, -0.2, 0.55) : 0;
    }
    if (Math.abs(b.roulis) < 20 && b.vz > -3 && b.decrochage < 0.1) { ok += DT; if (ok > 1) { r.perte = y1 - b.y; return false; } } else ok = 0;
    return !b.casse;
  });
  return r;
}
['cigale', 'mistral'].forEach(id => {
  let tm = 0, pm = 0, am = 0, n = 0, dec = 0;
  for (let g = 1; g <= 5; g++) [1, -1].forEach(p => {
    const r = vrille(id, g, p); tm = Math.max(tm, r.tours * p); am = Math.max(am, r.alpha); if (r.ev.some(e => e.t === 'decroche')) dec++;
    if (r.perte !== null) { n++; pm = Math.max(pm, r.perte); }
  });
  check(V.AVIONS[id].nom + ' : décroche, part en rotation et se rattrape', dec === 10 && n === 10 && tm > 1.1 && pm < 420, 'jusqu’à ' + f(tm) + ' tour(s), incidence ' + f(am, 0) + '°, sortie en ' + f(pm, 0) + ' m au plus, 10 essais sur 10');
});
{
  let g = 0, d = 0; for (let k = 1; k <= 24; k++) { const a = V.creer('cigale', { y: 2000, vitesse: 29, assistance: 'realiste', gaz: 0, graine: k }); voler(a, {}, 9, (b, c, t) => { c.gaz = 0; c.tangage = Math.min(1, t * 0.3); }); if (a.roulis > 4 || a.cap < 180) d++; else g++; }
  check('l’aile qui lâche dépend de l’avion tiré au sort (graine)', g > 3 && d > 3, g + ' à gauche, ' + d + ' à droite');
}

/* ================= SOL ================= */
console.log('--- À l’arrêt ---');
{
  const pire = { d: 0, w: 0, id: '' }, cp = { d: 0, w: 0, id: '' };
  const pose = (m, z, r, vent) => IDS.forEach(id => MODES.forEach(mode => [0, 75, 180].forEach(cap => {
    const a = V.creer(id, { auSol: true, z: z, cap: cap, moteur: false, assistance: mode }); let x, y, zz, d = 0, w = 0;
    voler(a, m, 25, (b, c, t) => { c.gaz = 0; c.freins = 1; if (t < 6) { x = b.x; y = b.y; zz = b.z; } else { d = Math.max(d, Math.hypot(b.x - x, b.y - y, b.z - zz)); w = Math.max(w, Math.abs(b.w.x) + Math.abs(b.w.y) + Math.abs(b.w.z)); } });
    if (a.casse || a.evenements.length) d = 99; if (d > r.d) { r.d = d; r.w = w; r.id = id + ' ' + cap; }
  })));
  pose(calme, -100, pire); pose(montagne(), -200, cp);
  check('moteur coupé, freins serrés, sur le plat : aucun mouvement', pire.d < 0.0005, 'au pire ' + f(pire.d * 1000, 3) + ' mm en 19 s');
  check('idem sur la piste en pente à 4,6 %, dans tous les sens', cp.d < 0.002, 'au pire ' + f(cp.d * 1000, 3) + ' mm (' + cp.id + '), ' + cp.w.toExponential(1) + ' rad/s');
  const libre = surface => { const m = montagne(); m.pistes[0].surface = surface; const a = V.creer('cigale', { auSol: true, z: -300, cap: 0, moteur: false }); voler(a, m, 12, (b, c) => { c.gaz = 0; c.freins = 0; }); return a.casse ? -1 : a.z + 300; };
  const dur = libre('dur'), herbe = libre('herbe');
  check('freins lâchés dans la pente : il recule sur le dur, l’herbe le retient', dur > 8 && entre(herbe, 0, 0.2), f(dur) + ' m contre ' + f(herbe, 2) + ' m en 12 s');
}

/* ================= PÉLICAN SUR L’EAU ================= */
console.log('--- Pélican : flotter, écoper, larguer ---');
{
  const houle = (x, z, t) => 0.18 * Math.sin(x * 0.12 + t * 1.1) + 0.12 * Math.sin(z * 0.2 - t * 1.4), mer = plat({ mer: true, niveauEau: houle }), lisse = plat({ mer: true });
  const a = V.creer('pelican', { flotte: true, train: false, moteur: false }); let y0 = 0, dy = 0;
  voler(a, lisse, 20, (b, c, t) => { c.gaz = 0; c.train = false; if (t < 6) y0 = b.y; else dy = Math.max(dy, Math.abs(b.y - y0)); });
  check('au repos il flotte, à plat, sans danser', a.flotte && !a.casse && dy < 0.01 && Math.abs(a.roulis) < 0.5 && a.vsol < 0.05, 'assiette ' + f(a.tangage) + '°, tirant d’eau ' + f(2.1 - a.y, 2) + ' m');
  [0, 6000].forEach(eau => {
    const b = V.creer('pelican', { flotte: true, train: false, volets: 0.4, eau: eau }); let z = null;
    voler(b, mer, 70, (k, c) => { c.gaz = 1; c.volets = 0.4; c.train = false; c.ecope = false; if (z === null && !k.flotte) z = -k.z; });
    check('décollage sur l’eau, ' + (eau ? 'chargé (19 t)' : 'à vide'), !b.casse && z !== null && z < (eau ? 1500 : 600) && b.hauteur > 20, f(z, 0) + ' m');
  });
  MODES.forEach(mode => {
    const b = V.creer('pelican', { y: 40, vitesse: 85 * KT, pente: -3, volets: 1, train: false, assistance: mode });
    const ev = voler(b, mer, 60, (k, c) => {
      c.train = false; c.volets = 1; c.ecope = false; c.gaz = k.flotte || k.hauteur < 6 ? 0 : borne(0.24 + (85 * KT - k.vi) * 0.05, 0, 1);
      if (mode === 'assiste') c.tangage = k.flotte || k.hauteur < 6 ? 0 : -0.3;
      else { c.tangage = k.flotte ? 0.1 : borne(((k.hauteur < 7 ? -(0.5 + k.hauteur * 0.3) : -2.3) - k.vz) * 0.12 - k.w.x * 0.6, -1, 1); c.roulis = borne(-k.roulis * 0.05, -1, 1); }
    }), to = ev.filter(e => e.t === 'touche');
    check('amerrissage ' + mode + ' dans le clapot', !b.casse && b.flotte && to.length > 0 && to[0].eau && b.vsol < 6, to.length ? 'toucher ' + f(to[0].vz, 2) + ' m/s à ' + f(to[0].vitesse / KT, 0) + ' kt' : 'jamais touché');
  });
  MODES.forEach(mode => {
    const b = V.creer('pelican', { y: 25, vitesse: 90 * KT, pente: -2, volets: 0.4, train: false, assistance: mode }), r = { t0: 0, t1: 0, z0: 0, z1: 0, larg: 0, vmin: 1e9, dh: 0 }; let plein = false, larg = false;
    const ev = voler(b, mer, 110, (k, c, t) => {
      c.train = false; c.volets = 0.4;
      if (k.eau >= 6000) { if (!plein) { r.t1 = t; r.z1 = k.z; } plein = true; } if (k.ecope && !r.t0) { r.t0 = t; r.z0 = k.z; } if (k.ecope) r.vmin = Math.min(r.vmin, k.vi);
      if (!plein) {
        c.ecope = true; c.gaz = k.flotte ? borne(0.6 + (80 * KT - k.vi) * 0.06, 0.2, 1) : borne(0.3 + (85 * KT - k.vi) * 0.05, 0, 1);
        c.tangage = mode === 'assiste' ? (k.flotte ? 0 : -0.15) : k.flotte ? borne((4 - k.tangage) * 0.08 - k.w.x * 0.6, -0.5, 0.5) : borne((-(0.5 + Math.min(3, k.hauteur * 0.3)) - k.vz) * 0.1 - k.w.x * 0.6, -1, 1);
      } else {
        c.ecope = false; c.gaz = 1; if (k.hauteur > 60 && !larg) { larg = true; r.larg = t; r.y = k.y; }
        c.largage = larg; c.tangage = mode === 'assiste' ? (larg ? 0 : 0.35) : k.flotte ? (k.vi > 92 * KT ? 0.45 : borne((4 - k.tangage) * 0.08 - k.w.x * 0.6, -0.5, 0.6)) : borne((6 - k.tangage) * 0.06 - k.w.x * 0.8, -1, 1);
        if (larg && k.eau === 0) { r.vide = r.vide || t; if (t > r.vide + 4) return false; }
      }
      if (mode === 'realiste') c.roulis = borne(-k.roulis * 0.05 + k.w.z * 0.3, -1, 1);
    });
    const n = x => ev.filter(e => e.t === x).length;
    check('écopage et largage ' + mode, !b.casse && plein && entre(r.t1 - r.t0, 8, 18) && n('ecope') === 1 && n('plein') === 1 && n('largue') === 1 && n('vide') === 1 && b.eau === 0 && Math.abs(b.masse - 13000) < 400 && r.vide - r.larg < 4,
      '6 000 l en ' + f(r.t1 - r.t0) + ' s et ' + f(r.z0 - r.z1, 0) + ' m, au plus lent ' + f(r.vmin / KT, 0) + ' kt, largué en ' + f(r.vide - r.larg) + ' s');
  });
}

/* ================= MOTEURS ================= */
console.log('--- Moteurs, freinage, pannes ---');
{
  const a = V.creer('comete', { auSol: true }); let t50 = 0; voler(a, calme, 12, (b, c, t) => { c.gaz = 1; c.freins = 1; if (!t50 && b.poussee > 110000) t50 = t; });
  check('Comète : les réacteurs mettent du temps à monter en régime', entre(t50, 3, 7), 'moitié de la poussée en ' + f(t50) + ' s');
  const arreter = (inv, spoil) => { const b = V.creer('comete', { auSol: true, vitesse: 65, volets: 1 }); voler(b, calme, 90, (k, c) => { c.gaz = 0; c.volets = 1; c.inverseurs = inv; c.freins = spoil; return k.vsol > 1; }); return -b.z; };
  const d0 = arreter(false, 0.5), d1 = arreter(true, 0.5);
  check('inverseurs : l’arrêt est plus court', d1 < d0 * 0.88, f(d0, 0) + ' → ' + f(d1, 0) + ' m');
  const c1 = V.creer('comete', { y: 2000, vitesse: 160 }), c2 = V.creer('comete', { y: 2000, vitesse: 160 });
  voler(c1, {}, 15, (b, c) => { c.gaz = 0; }); voler(c2, {}, 15, (b, c) => { c.gaz = 0; c.aerofreins = 1; });
  check('aérofreins : l’avion ralentit plus vite', c2.vi < c1.vi - 8 && c2.aerofreins > 0.95, f(c1.vi / KT, 0) + ' contre ' + f(c2.vi / KT, 0) + ' kt');
  const p = V.creer('cigale', { y: 500 }); V.panne(p, true); voler(p, {}, 60); const vi = p.vi, vz = p.vz, n = p.tours; V.panne(p, false); voler(p, {}, 25, (b, c) => { c.gaz = 1; c.tangage = 0.3; });
  check('panne moteur assistée : il plane tout seul à bonne vitesse, puis repart', !p.casse && entre(vi / KT, 62, 78) && entre(vz, -5, -2.5) && n < 1500 && p.vz > 1.5, f(vi / KT, 0) + ' kt, ' + f(vz) + ' m/s, hélice ' + f(n, 0) + ' tr/min');
  const u = V.creer('pelican', { y: 600, gaz: 0.8 }); V.panne(u, true, 0); voler(u, {}, 30, (b, c) => { c.gaz = 1; });
  check('Pélican assisté sur un seul moteur : il vole droit et tient l’altitude', !u.casse && Math.abs(ecart(u.cap)) < 8 && u.y > 590 && Math.abs(u.roulis) < 6, 'cap ' + f(ecart(u.cap)) + '°, ' + f(u.y - 600, 0) + ' m');
  /* quatre moteurs : chacun le sien, puis tous */
  const z = V.creer('zenith', { y: 900, gaz: 0.5 }), un = i => { V.replacer(z, { y: 900, gaz: 0.5 }); V.panne(z, true, i); voler(z, {}, 20, (b, c) => { c.gaz = 0.8; }); return z.regimes.map(r => r > 0.3 ? 1 : 0).join('') + (z.panne ? ' tout' : ''); };
  const l4 = [un(0), un(1), un(2), un(3), un(undefined)];
  check('Zénith : quatre régimes, quatre pannes distinctes', l4.join() === '0111,1011,1101,1110,0000 tout', l4.join(' '));
  MODES.forEach(mode => {
    V.replacer(z, { y: 900, gaz: 0.4, vitesse: V.AVIONS.zenith.vitesses.vplane, masse: undefined, assistance: mode }); V.panne(z, true, 0); V.panne(z, true, 1); let phi = 0, it = 0;
    voler(z, {}, 45, (b, c, t) => {
      c.gaz = 0.75; phi = Math.max(phi, Math.abs(b.roulis)); if (mode === 'assiste') return;
      /* un pilote correct : ailes à plat au manche, bille au centre au pied, assiette tenue */
      c.roulis = borne(-b.roulis * 0.06 + b.w.z * 0.6, -1, 1); it = borne(it + b.beta * 0.02 * DT * 3, -0.8, 0.8); c.lacet = borne(it + b.beta * 0.12, -1, 1); c.tangage = borne((borne(5 - b.vz * 0.8, -2, 10) - b.tangage) * 0.06 - b.w.x * 1.2, -0.5, 0.5);
    });
    check('Zénith ' + mode + ' sur les deux réacteurs de droite : il reste pilotable', !z.casse && phi < 20 && z.y > 850 && z.vi > V.AVIONS.zenith.vitesses.vs1 * 1.1, 'inclinaison ' + f(phi) + '° au plus, ' + f(z.y - 900, 0) + ' m, ' + f(z.vi / KT, 0) + ' kt');
  });
  const k = V.creer('mistral', { y: 500, carburant: 0.5 }); voler(k, {}, 90, (b, c) => { c.gaz = 1; }); check('réservoir vide : le moteur s’arrête', k.carburant === 0 && k.poussee < 50);
}

/* ================= PANNES, AMERRISSAGE D’URGENCE, CAS LIMITES ================= */
console.log('--- Pannes venues des systèmes, amerrissage, cas limites ---');
{
  const Y = require(ROOT + '/js/sim/avion-systemes.js'), non = [];
  const neutre = n => ({
    moteurs: Array.from({ length: n }, () => ({ marche: true, gaz: 1, poussee: 1, trainee: 0 })), volets: { max: 1, fige: false, asymetrie: 0, vitesse: 1 },
    train: { jambes: [1, 1, 1], bloque: false, secours: false, roule: [0, 0, 0], freins: [1, 1, 1] }, freins: 1, freinAuto: 0, gouvernes: { tangage: 1, roulis: 1, lacet: 1, lenteur: 0 },
    aerofreins: 1, inverseurs: Array.from({ length: n }, () => true), portance: 1, trainee: 0, masse: 0, carburant: 0, balourd: 0
  });
  /* effets neutres : le même vol, au bit près (consommation nulle des deux côtés : avec les systèmes, ce sont eux qui la comptent) */
  IDS.forEach(id => MODES.forEach(mode => {
    const vole = E => {
      const M = V.AVIONS[id].moteur, conso = M.conso, a = V.creer(id, { y: 700, z: 0, cap: 20, assistance: mode, graine: 3 }); M.conso = 0; if (E) { a.effets = neutre(M.x.length); a.effets.carburant = a.carburant; }
      voler(a, calme, 25, (b, c, t) => { const k = Math.floor(t); c.gaz = 0.6; c.tangage = 0.3 * Math.sin(k); c.roulis = 0.5 * Math.sin(k * 0.7); c.volets = k > 8 ? 0.5 : 0; c.train = k > 12; c.aerofreins = k > 18 ? 1 : 0; });
      M.conso = conso; return [a.x, a.y, a.z, a.vi, a.roulis, a.tangage].join();
    };
    if (vole(false) !== vole(true)) non.push(id + ' ' + mode);
  }));
  check('effets neutres : trajectoire identique au bit près', !non.length, non.join(', ') || undefined);
  /* un feu de réacteur mené par les vrais systèmes : le moteur s’arrête aussi dans le vol */
  ['comete', 'zenith'].forEach(id => {
    const a = V.creer(id, { y: 900, gaz: 0.5 }), s = Y.creer(id, { depart: 'vol', graine: 4 }); s.panne('feu', { moteur: 1 }); let ok = s.pannes.length > 0, n = 0;
    voler(a, {}, 90, (b, c, t) => { s.pas(b, null, DT); if (t > 4 && (n++ % 120) === 0) { const e = s.suivante(); if (e) s.commande(e.cle, e.valeur); } s.evenements.length = 0; c.gaz = 0.6; });
    check(V.AVIONS[id].nom + ' : feu au réacteur 1, procédure suivie, il vole sur les autres', ok && !a.casse && a.regimes[0] < 0.2 && a.regimes[a.regimes.length - 1] > 0.4 && Math.abs(a.roulis) < 8, 'régimes ' + a.regimes.map(r => f(r, 2)).join(' '));
  });
  /* amerrissage d’un avion sans coque : seulement si la mission le demande, à plat et lentement */
  const mer = plat({ mer: true }), eau = (id, ok, sorti) => {
    const P = V.AVIONS[id], a = V.creer(id, { y: 30, vitesse: P.vitesses.vref, pente: -3, volets: 1, train: !!sorti, assistance: 'assiste' });
    const ev = voler(a, mer, 60, (b, c) => { c.volets = 1; c.train = !!sorti; c.amerrir = ok; c.gaz = 0; return !(b.casse || b.flotte && b.vsol < 5); }); return { a: a, ev: ev.filter(e => e.t === 'touche') };
  };
  ['comete', 'zenith'].forEach(id => {
    const r = eau(id, true), n = eau(id, false);
    check(V.AVIONS[id].nom + ' : amerrissage d’urgence, il flotte ; sans la mission, il se brise', !r.a.casse && r.a.flotte && r.ev.length > 0 && r.ev[0].eau && !!n.a.casse, r.a.casse || 'toucher ' + (r.ev.length ? f(r.ev[0].vz, 2) : '—') + ' m/s ; sinon « ' + n.a.casse + ' »');
    const t = eau(id, true, true).a.casse; check('… tout pareil, le train sorti : il se brise, et c’est le train que l’on nomme', t === 'Le train sorti a accroché l’eau', t);
  });
  /* au sol, les volets rentrent quand on le demande, même arrêté */
  const g = V.creer('comete', { auSol: true, volets: 1, assistance: 'assiste' }); voler(g, calme, 20, (b, c) => { c.volets = 0; c.freins = 1; });
  check('assisté : au sol, les volets rentrent', g.volets < 0.01, f(g.volets, 2));
  /* Comète trop lourde (71 t), volets rentrés, gaz réduits : la vitesse plancher reste sous vfe, les volets peuvent donc sortir */
  const c = V.creer('comete', { y: 900, carburant: 15000, vitesse: 115, assistance: 'assiste' }), P = V.AVIONS.comete; let v1 = 0;
  voler(c, {}, 80, (b, k, t) => { k.gaz = 0; k.train = false; k.volets = 0; if (t > 60) v1 = Math.max(v1, b.vi); });
  check('Comète de 71 t, volets rentrés, gaz réduits : sa vitesse plancher permet de sortir les volets', c.masse > 70000 && !c.casse && v1 < P.vitesses.vfe && v1 > V.decrochageA(c) * 1.08, f(v1 / KT, 0) + ' kt, limite volets ' + f(P.vitesses.vfe / KT, 0) + ' kt, décrochage ' + f(V.decrochageA(c) / KT, 0) + ' kt');
}

/* ================= ACCIDENTS ================= */
console.log('--- Accidents ---');
{
  const mer = plat({ mer: true }), bois = { sol: () => ({ y: 0, nx: 0, ny: 1, nz: 0, type: 'foret', piste: null }) }, vues = [];
  const cas = [
    ['atterrissage beaucoup trop dur', /dur|avant/, calme, 'cigale', { y: 4, vitesse: 33, pente: -12, volets: 1, assistance: 'realiste' }, { gaz: 0, volets: 1 }],
    ['piqué dans le sol', /percuté le sol/, calme, 'comete', { y: 200, vitesse: 120, pente: -12, assistance: 'realiste' }, { gaz: 1, tangage: -0.2, train: false }],
    ['train oublié', /train rentré/, calme, 'comete', { y: 5, vitesse: 70, volets: 1, train: false }, { gaz: 0, train: false, volets: 1 }],
    ['aile dans le sol', /aile/, calme, 'cigale', { y: 6, vitesse: 34, volets: 1, assistance: 'realiste' }, { gaz: 0, roulis: 1 }],
    ['avion terrestre dans l’eau', /eau|mer/, mer, 'cigale', { y: 4, vitesse: 33, volets: 1 }, { gaz: 0 }],
    ['survitesse', /Survitesse/, calme, 'cigale', { y: 3000, vitesse: 70, pente: -30, assistance: 'realiste' }, { gaz: 1, tangage: -0.5 }],
    ['gouverne braquée à fond à grande vitesse', /g\u00a0:/, calme, 'comete', { y: 3000, vitesse: 160, assistance: 'realiste' }, { gaz: 0.6, tangage: -1, train: false, direct: true }],
    ['forêt', /arbres/, bois, 'cigale', { y: 4, vitesse: 33, volets: 1 }, { gaz: 0, volets: 1 }]
  ];
  cas.forEach(k => {
    const a = V.creer(k[3], Object.assign({ cap: 0 }, k[4])); let t1 = 0, ymin = 0;
    const ev = voler(a, k[2], 60, (b, c, t) => { Object.assign(c, k[5]); if (b.casse && !t1) t1 = t; if (t1) ymin = Math.min(ymin, b.y - (k[2] === mer ? 0 : 0)); return !(t1 && b.vsol + Math.abs(b.vz) < 0.05); });
    vues.push(a.casse || '');
    check(k[0], a.casse && k[1].test(a.casse) && ev.filter(e => e.t === 'casse').length === 1 && a.vsol < 0.1 && ymin > -1, a.casse);
  });
  /* vol libre, rupture coupée : ni les g ni la vitesse ne cassent l’avion en l’air ; le sol, toujours */
  const solide = (id, o, c0, T) => { const a = V.incassable(V.creer(id, Object.assign({ cap: 0, assistance: 'realiste' }, o)), true); let g = 1, bas = 1, v = 0; voler(a, calme, T, (b, c) => { Object.assign(c, c0); g = Math.max(g, b.g); bas = Math.min(bas, b.g); v = Math.max(v, b.vi); return !b.casse; }); return { a: a, g: g, bas: bas, v: v }; };
  const s1 = solide('comete', { y: 3000, vitesse: 210 }, { gaz: 0.6, tangage: -1, train: false, direct: true }, 6), s2 = solide('comete', { y: 3000, vitesse: 210 }, { gaz: 0.6, tangage: 1, train: false, direct: true }, 6), s3 = solide('cigale', { y: 3000, vitesse: 70, pente: -30 }, { gaz: 1, tangage: -0.5 }, 26);
  check('rupture coupée : gouverne à fond à grande vitesse, dans les deux sens, l’avion tient', !s1.a.casse && !s2.a.casse && s2.g > V.AVIONS.comete.charge.max * 1.6 && s1.bas < V.AVIONS.comete.charge.min * 1.6, f(s2.g) + ' g en tirant, ' + f(s1.bas) + ' g en poussant');
  check('rupture coupée : la survitesse ne casse rien', !s3.a.casse && s3.v > V.AVIONS.cigale.vitesses.vne * 1.1, f(s3.v / KT, 0) + ' kt pour ' + f(V.AVIONS.cigale.vitesses.vne / KT, 0));
  voler(s3.a, calme, 60, (b, c) => { c.gaz = 1; c.tangage = -0.3; return !b.casse; });
  check('rupture coupée : le sol, lui, casse toujours', /percuté le sol/.test(s3.a.casse || ''), s3.a.casse);
  V.replacer(s3.a, { y: 3000, vitesse: 70, pente: -30, cap: 0, assistance: 'realiste' }); voler(s3.a, calme, 26, (b, c) => { c.gaz = 1; c.tangage = -0.5; return !b.casse; }); const garde = s3.a.casse;
  V.incassable(s3.a, false); V.replacer(s3.a, { y: 3000, vitesse: 70, pente: -30, cap: 0, assistance: 'realiste' }); voler(s3.a, calme, 26, (b, c) => { c.gaz = 1; c.tangage = -0.5; return !b.casse; });
  check('le choix est gardé quand on recommence, et se rend', !garde && /Survitesse/.test(s3.a.casse || ''), garde || s3.a.casse);
  {
    /* remise en pleine survitesse : les secondes passées sans rupture ne comptent pas, il reste le temps de ralentir. Piqué de
       13°, plein gaz : une vingtaine de nœuds de trop, tenus */
    const pique = (b, c) => { c.gaz = 1; c.tangage = mancheNez(V.AVIONS.cigale, b, borne((-13 - b.pente) * 0.8, -3, 3)); };
    const a = V.incassable(V.creer('cigale', { y: 3000, vitesse: 92, pente: -13, cap: 0, assistance: 'realiste' }), true); let q = 0;
    voler(a, calme, 40, (b, c) => { pique(b, c); return b.vi < V.AVIONS.cigale.vitesses.vne * 1.08 || ++q < 8 * 60; }); const avant = a.casse; V.incassable(a, false);
    voler(a, calme, 3, (b, c) => { pique(b, c); return !b.casse; }); const juste = a.casse; voler(a, calme, 8, (b, c) => { pique(b, c); return !b.casse; });
    check('rupture remise en pleine survitesse : elle repart de zéro', !avant && !juste && /Survitesse/.test(a.casse || ''), [avant, juste, a.casse].join(' / '));
  }
  const j = V.creer('cigale', { y: 300 }); V.casser(j, 'Un pylône a arrêté l’avion'); V.casser(j, 'autre'); vues.push(j.casse); voler(j, calme, 40);
  check('accident décidé par le jeu : première cause gardée, l’avion finit posé et immobile', j.casse === 'Un pylône a arrêté l’avion' && j.vsol < 0.05 && j.y < 3, 'y ' + f(j.y));
  check('causes affichables : apostrophe typographique, espace insécable avant « : »', vues.every(s => !/'| :/.test(s) && s.length < 60));
}

/* ================= CALCUL ================= */
console.log('--- Calcul ---');
{
  const vole = (id, mode, fps) => {
    const a = V.creer(id, { y: 900, cap: 30, assistance: mode, graine: 3 }), c = { gaz: 0.8 };
    const m = { vent: (x, y, z, t, s) => { s.x = 4 * Math.sin(t * 0.7); s.y = Math.sin(t * 1.7); s.z = 0; return s; } };
    for (let i = 0; i < 30 * fps; i++) { const t = Math.floor(i / fps + 1e-9); c.tangage = 0.3 * Math.sin(t * 0.9); c.roulis = 0.5 * Math.sin(t * 0.6 + 1); c.lacet = 0.1 * Math.sin(t); V.pas(a, c, m, 1 / fps); }
    return a;
  }, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  let d1 = 0, d2 = 0, d3 = 0;
  IDS.forEach(id => MODES.forEach(mode => { const r = vole(id, mode, 60); d1 = Math.max(d1, dist(r, vole(id, mode, 30)), dist(r, vole(id, mode, 120))); d2 = Math.max(d2, dist(r, vole(id, mode, 5)), dist(r, vole(id, mode, 10))); if (mode === 'assiste') d3 = Math.max(d3, dist(r, vole(id, mode, 47))); }));
  check('même trajectoire à 30, 60 et 120 images/s après 30 s de vol agité', d1 < 0.01, f(d1, 6) + ' m');
  check('même trajectoire à 5 et 10 images/s', d2 < 0.01, f(d2, 6) + ' m');
  check('cadence quelconque (47 images/s, assisté) : écart faible sur 2 km', d3 < 12, f(d3, 2) + ' m');

  let g = 20261; const al = () => { g = (g * 16807) % 2147483647; return g / 2147483647; };
  const sol = { y: 0, nx: 0, ny: 1, nz: 0, type: 'terre', piste: null }, types = ['herbe', 'ville', 'foret', 'terre', 'piste'];
  const relief = {
    sol: (x, z) => {
      const y = 40 * Math.sin(x * 0.003) + 30 * Math.cos(z * 0.004), nx = -0.12 * Math.cos(x * 0.003), nz = 0.12 * Math.sin(z * 0.004), n = Math.sqrt(1 + nx * nx + nz * nz);
      if (y < 0) { sol.y = sol.nx = sol.nz = 0; sol.ny = 1; sol.type = 'mer'; } else { sol.y = y; sol.nx = nx / n; sol.ny = 1 / n; sol.nz = nz / n; sol.type = types[Math.abs(Math.floor(x / 300)) % 5]; }
      return sol;
    }, vent: (x, y, z, t, s) => { s.x = 25 * Math.sin(t * 3.1); s.y = 12 * Math.sin(t * 2.3); s.z = 25 * Math.cos(t * 1.9); return s; }
  };
  let faux = 0, dessous = 0, remises = 0, vmax = 0, img = 0;
  IDS.forEach(id => {
    const a = V.creer(id, { y: 600 }), c = {}; let t = 0;
    while (t < 600) {
      const fond = al() < 0.5; c.tangage = fond ? Math.sign(al() - 0.5) : al() * 2 - 1; c.roulis = fond ? Math.sign(al() - 0.5) : al() * 2 - 1; c.lacet = al() * 2 - 1; c.gaz = al(); c.volets = al(); c.train = al() < 0.5;
      c.freins = al(); c.aerofreins = al(); c.inverseurs = al() < 0.3; c.ecope = al() < 0.5; c.largage = al() < 0.1;
      if (al() < 0.03) { c.tangage = NaN; c.roulis = Infinity; c.gaz = undefined; }
      if (al() < 0.05) V.assistance(a, al() < 0.5 ? 'realiste' : 'assiste'); if (al() < 0.03) V.panne(a, al() < 0.5, al() < 0.5 ? 0 : undefined);
      const dt = [1 / 120, 1 / 60, 1 / 30, 0.05, 0.1, 0.2, 0.0001, 0.013][Math.floor(al() * 8)];
      for (let k = 1 + Math.floor(al() * 20); k > 0; k--) {
        V.pas(a, c, relief, dt); t += dt; img++;
        const s = a.x + a.y + a.z + a.q.x + a.q.y + a.q.z + a.q.w + a.v.x + a.v.y + a.v.z + a.w.x + a.w.y + a.w.z + a.vi + a.vv + a.g + a.regime + a.tours + a.poussee + a.carburant + a.masse + a.eau + a.bille + a.alpha + a.beta + a.decrochage + a.hauteur + a.gouvernes.aileron;
        if (!isFinite(s)) faux++; if (a.y < relief.sol(a.x, a.z).y - 3) dessous++; vmax = Math.max(vmax, a.vsol);
      }
      a.evenements.length = 0; if (a.casse && al() < 0.2) { remises++; V.replacer(a, { x: al() * 3000, y: 300 + al() * 600, z: al() * 3000, cap: al() * 360 }); }
    }
  });
  check('10 minutes de commandes folles et de tempête par avion : que des nombres, jamais sous terre', !faux && !dessous && vmax < 260, img + ' images, ' + remises + ' accidents, pointe ' + f(vmax, 0) + ' m/s');

  let pire = 0;
  IDS.forEach(id => { const a = V.creer(id, { auSol: true }), c = { gaz: 0.3 }; for (let i = 0; i < 2000; i++) V.pas(a, c, calme, DT); /* temps de processeur consommé, pas l’heure : les autres programmes de la machine ne comptent pas */ const t = process.cpuUsage(); for (let i = 0; i < 6000; i++) V.pas(a, c, calme, DT); const d = process.cpuUsage(t), us = (d.user + d.system) / 6000; pire = Math.max(pire, us); });
  check('coût d’une image de calcul', pire < 100, f(pire, 1) + ' µs');
}

console.log((failures ? failures + ' ÉCHEC(S)' : '\nTests du modèle de vol OK.') + ' (' + ((Date.now() - T0) / 1000).toFixed(1) + ' s)');
process.exit(failures ? 1 : 0);
