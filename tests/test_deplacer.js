/*
 * Ciel d’Azur en Europe (docs/EUROPE.md, § 1 et 5.6) : l’origine qui glisse, et le ciel d’un long voyage. Sans écran et sans réseau.
 *   1. Avec ou sans glissements, chaque petite pièce (vol, juge, film, modèles, météo) donne la même chose à un millionième près ; et chaque
 *      instruction de chaque deplacer compte : on les retire l’une après l’autre, un de ces essais doit le voir à chaque fois.
 *   2. Sans l’Europe, rien n’a changé : empreintes du vol et du temps de la Côte d’Azur relevées avant elle.
 *   3. Terre, neige, lacs d’altitude, cent soixante pistes autour de l’avion, cabine sur un haut plateau, cap affiché loin de Nice.
 *   4. Le temps d’un aéroport : treize temps, terrains de −386 à 3 071 m, arrivée sans piège, trois heures d’orage, passage d’un temps à l’autre, ondes.
 *   5. La vraie météo d’un aéroport choisi (réponses fabriquées).
 *
 *   node tests/test_deplacer.js --empreintes [dossier js/sim]     montre les empreintes du § 2, à recopier si l’on change exprès le ciel ou le vol de chez nous
 */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { monde, physique, base, RACINE } = require('./aide_europe.js');
const T0 = Date.now(), DEG = 180 / Math.PI, f = (x, d) => x.toFixed(d === undefined ? 1 : d);
/* la mémoire vraiment gardée : le ramasse-miettes passe avant qu’on ne compte */
require('v8').setFlagsFromString('--expose_gc'); const ramasser = require('vm').runInNewContext('gc'), memoire = () => { ramasser(); return process.memoryUsage().heapUsed; };
let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n + (e ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e ? '  [' + e + ']' : '')); } }
const alea = (s) => () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

/* ---------- les pièces, chacune pouvant être remplacée par une version à laquelle il manque une instruction ---------- */
const DOSSIER = process.argv[2] === '--empreintes' && process.argv[3] ? path.resolve(process.argv[3]) : path.join(RACINE, 'js/sim');
const lis = (nom) => fs.readFileSync(path.join(DOSSIER, nom + '.js'), 'utf8');
function evaluer(texte, sim) { const g = { GG: { sim } }; new Function('self', 'globalThis', 'module', texte)(g, g, undefined); return sim; }
const SIM = {};
['avion-vol', 'avion-meteo', 'avion-ralenti', 'avion-urgences', 'avion-systemes'].forEach((n) => evaluer(lis(n), SIM));
const V = SIM.vol, ME = SIM.meteo, TYPES = Object.keys(ME.TYPES);

/* une toile et un document factices : le modèle 3D se construit, rien ne se dessine ; ECRITS : ce que les instruments écrivent */
const ECRITS = [];
const THREE = (() => { const a = console.warn; console.warn = () => {}; try { return require(path.join(RACINE, 'vendor/three.min.js')); } finally { console.warn = a; } })();
function toile() {
  const rien = () => {}, image = (l, h) => ({ width: l, height: h, data: new Uint8ClampedArray(l * h * 4) });
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : /Gradient$/.test(String(k)) ? () => ({ addColorStop: rien }) : k === 'fillText' ? (x) => { ECRITS.push(String(x)); } : k === 'measureText' ? () => ({ width: 10 }) : k === 'getImageData' ? (x, y, l, h) => image(l, h) : k === 'createImageData' ? image : rien, set: (o, k, v) => { o[k] = v; return true; } });
  return { width: 1, height: 1, getContext: () => ctx };
}
global.document = { createElement: toile };

/* ================================================================== 1. l’origine glisse */

/* ce qu’un essai relève ; avec un modèle, il s’arrête à la première valeur qui s’en écarte */
const VU = new Error('écart');
function releve(modele) { const l = []; if (modele) l.push = (...v) => { v.forEach((x) => { if (!(Math.abs(x - modele[l.length]) <= 1e-6)) throw VU; l[l.length] = x; }); return l.length; }; return l; }
/* l’origine d’un vol : glisser(p) la déplace de temps en temps de quelques multiples de 4 096 m et prévient ceux qui la suivent. Sans « oui », elle reste à zéro mais tire les mêmes nombres */
function origine(oui, graine, suivre) {
  const h = alea(graine), O = { x: 0, z: 0, n: 0, glisser(p) { if (h() >= p) return false; const dx = 4096 * Math.round((h() - 0.5) * 14), dz = 4096 * Math.round((h() - 0.5) * 14); if (!oui || !dx && !dz) return true; O.x += dx; O.z += dz; O.n++; suivre(dx, dz); return true; } };
  return O;
}
/* terrain d’essai, en absolu : une piste de 1 500 m au cap 90, des vagues d’herbe autour */
function terrain(O) {
  const s = { y: 0, nx: 0, ny: 1, nz: 0, type: 'herbe', piste: null }, q = { id: 'p', a: { x: 0, y: 5, z: 0 }, b: { x: 1500, y: 5, z: 0 }, largeur: 45, longueur: 1500, surface: 'dur' };
  const haut = (X, Z) => 5 + 4 * Math.sin(X / 700) * Math.sin(Z / 500);
  return {
    q, milieu: { pistes: [q], sol(x, z) { const X = x + O.x, Z = z + O.z, p = Math.abs(Z) < 23 && X > -60 && X < 1560; s.y = p ? 5 : haut(X, Z); s.type = p ? 'piste' : 'herbe'; s.piste = p ? 'p' : null; return s; }, vent(x, y, z, t, w) { w.x = 2 * Math.sin((x + O.x) / 400 + t / 9); w.y = 0.4 * Math.sin((z + O.z) / 300); w.z = 1.5; return w; } },
    glisser(dx, dz) { q.a.x -= dx; q.a.z -= dz; q.b.x -= dx; q.b.z -= dz; }, hauteur: (x, z) => haut(x + O.x, z + O.z)
  };
}
/* décollage et tour de campagne de la Cigale ; faire(a, k) à chaque pas */
function tourDePiste(sim, O, M, pas, faire) {
  const a = sim.vol.creer('cigale', { auSol: true, x: 40, y: 5, z: 0, cap: 90, volets: 0.4 }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, volets: 0.4, train: true };
  for (let k = 0; k < pas; k++) { c.tangage = a.vi > a._.P.vitesses.vr ? 0.45 : 0; c.roulis = a.hauteur > 60 ? 0.2 * Math.sin(k / 260) : 0; faire(a, k); sim.vol.pas(a, c, M.milieu, 1 / 60); }
  return a;
}
const ESSAIS = {
  vol(sim, oui, modele) {
    const l = releve(modele), O = origine(oui, 3, (dx, dz) => { M.glisser(dx, dz); sim.vol.deplacer(a, dx, dz); }), M = terrain(O); let a = null;
    tourDePiste(sim, O, M, 3000, (x, k) => { a = x; O.glisser(0.02); if (k % 5 === 0) { l.push(a.x + O.x, a.y, a.z + O.z, a.vi); a.roues.forEach((r) => l.push(r.x + O.x, r.z + O.z)); } });
    return { l, n: O.n };
  },
  /* l’avion de ligne qui prend son élan, vent de travers, en réaliste : l’équipage tient une ligne du sol, au pas puis à pleine vitesse ; deux avions, l’un vers l’est, l’autre vers le nord */
  ligne(sim, oui, modele) {
    const l = releve(modele); let n = 0;
    [90, 0].forEach((cap, i) => {
      const O = origine(oui, 5 + i, (dx, dz) => { M.glisser(dx, dz); sim.vol.deplacer(a, dx, dz); n++; }), M = terrain(O), c = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, volets: 0.4, train: true, pieds: true };
      const a = sim.vol.assistance(sim.vol.creer('comete', { auSol: true, x: 40, y: 5, z: 0, cap, volets: 0.4 }), 'realiste');
      for (let k = 0; k < 900; k++) { sim.vol.pas(a, c, M.milieu, 1 / 60); O.glisser(0.02); if (k % 5 === 0) l.push(a.x + O.x, a.z + O.z, a.vi); }
    });
    return { l, n };
  },
  /* toucher, rouler, s’arrêter : la distance et le freinage que retient le juge ; le sens de piste appartient au jeu, qui le recule lui-même */
  juge(sim, oui, modele) {
    const l = releve(modele), s = { id: 'p', x: 0, y: 5, z: 0, ux: 1, uz: 0, cap: 90, longueur: 1500, largeur: 45 }, a = { auSol: true, vsol: 60, vi: 60, vs: 50, g: 1.1, route: 90, cap: 92, tangage: 4, roulis: 0, train: 1, volets: 1, hauteur: 0, x: 300, z: 2, evenements: [] };
    const P = { mission: {}, a, contact: null, piste: null, etape: null, temps: 0, fiche: null, surPasse: () => [s, s] }, U = sim.urgences.suivre(P, {}); U.recommencer();
    const O = origine(oui, 8, (dx, dz) => { a.x -= dx; a.z -= dz; s.x -= dx; s.z -= dz; U.deplacer(dx, dz); });
    P.contact = { piste: 'p', vz: 1, x: a.x, z: a.z };
    for (let k = 0; k < 1500 && !U.juge.arret; k++) { U.juge.pas(1 / 60); a.vsol = Math.max(0, a.vsol - 0.05); a.x += a.vsol / 60; O.glisser(0.01); }
    const r = U.juge.arret || {}, t = U.juge.touche || {}; l.push(r.distance, r.decel, r.reste, r.cote, t.axe, t.zone);
    return { l, n: O.n };
  },
  film(sim, oui, modele) {
    const l = releve(modele), O = origine(oui, 21, (dx, dz) => { M.glisser(dx, dz); sim.vol.deplacer(a, dx, dz); r.deplacer(dx, dz); }), M = terrain(O), r = sim.ralenti.creer({ secondes: 60, monde: { hauteur: M.hauteur }, tours: [{ x: 700, z: -260, h: 30 }] }); let a = null, d = false;
    tourDePiste(sim, O, M, 3300, (x, k) => { a = x; r.noter(a, null, a.temps); if (d && !a.auSol && a.hauteur > 1) { d = false; O.glisser(1); } if (a.auSol) d = true; O.glisser(0.004); if (k === 2500) r.evenement('panne', { moteur: 0 }); });
    const lire = () => {
      r.evenements.forEach((e) => l.push(e.x + O.x, e.z + O.z, e.temps));
      for (let u = r.debut; u < r.fin; u += 1.3) { const e = r.lire(u, {}); l.push(e.x + O.x, e.y, e.z + O.z); for (const p of sim.ralenti.PLANS) { const q = r.camera(u, p.id, {}); l.push(q.x + O.x, q.y, q.z + O.z, q.cible.x + O.x, q.cible.y, q.cible.z + O.z, q.fov, q.numero); } }
    };
    lire(); O.glisser(1); lire();          /* le film déjà monté se remonte au bon endroit */
    return { l, n: O.n };
  },
  modele(sim, oui, modele, dehors) {
    /* un moteur en feu : les flammes naissent à la vitesse de l’avion, déduite ici de deux positions successives */
    const l = releve(modele), feu = { hasard: alea(9), naitre(x, y, z, vx, vy, vz) { if (l.length < 6000) l.push(x + O.x, z + O.z, vx, vz); } }, scene = new THREE.Scene();
    const v = sim.modeles.creer(dehors ? 'mistral' : 'cigale', { THREE, monde: { decor: { particules: feu } }, qualite: 'eco', sansCockpit: !dehors }), O = origine(oui, 77, (dx, dz) => v.deplacer(dx, dz)); scene.add(v.groupe); if (dehors) scene.add(v.cockpit);
    const lire = () => {
      l.push(v.groupe.position.x + O.x, v.groupe.position.z + O.z); if (dehors) l.push(v.cockpit.position.x + O.x, v.cockpit.position.z + O.z);
      scene.children.forEach((o) => { const g = o.geometry; if (g) ['ici', 'ta', 'tb'].forEach((n) => { const q = g.attributes[n]; for (let i = 0; q && i < q.count; i += 5) if (q.array[i * 4 + 3] > -99) l.push(q.array[i * 4] + o.position.x + O.x, q.array[i * 4 + 2] + o.position.z + O.z); }); });
    };
    v.fumeeVoltige(true); v.trainees(true);
    for (let k = 0; k < 500; k++) {
      const t = k / 60, b = t / 7; if (O.glisser(0.04)) lire();
      v.maj({ x: 20000 + 110 * t - O.x, y: 3000 + 60 * Math.sin(t / 5), z: -9000 - 40 * t - O.z, q: { x: 0, y: Math.sin(b / 2), z: 0, w: Math.cos(b / 2) }, vv: 117, vi: 90, vsol: 117, altitude: 3000, hauteur: 3000, regime: 0.8, regimes: [0.8, 0.8], g: 1, train: 0, volets: 0, auSol: false, feux: [1] }, 1 / 60);
    }
    lire(); v.detruire();
    return { l, n: O.n };
  },
  modeleDehors(sim, oui, modele) { return ESSAIS.modele(sim, oui, modele, true); },
  meteoIci(sim, oui, modele) { return ciel(sim, oui, modele, 'orage', { front: { debut: 20 }, rafales: [{ avant: 2500, force: 16, debut: 60, duree: 500 }], brume: { position: 2000 }, inversion: { y: 300 } }, null, 260); },
  meteoVoyage(sim, oui, modele) { return ciel(sim, oui, modele, 'mistral', { rafales: [{ avant: 2500, force: 16, debut: 30, duree: 400 }], cellules: 4 }, { type: 'orage', graine: 5, options: { brume: { position: 1500 }, rafales: [{ avant: 2400, force: 17, debut: 0, duree: 500 }], front: { debut: 30 } } }, 640); }
};
/* un ciel complet, vu d’un avion qui traverse des collines (cent soixante kilomètres quand il y a une arrivée) : tout ce qu’il rend, juste après chaque glissement et toutes les vingt secondes */
function ciel(sim, oui, modele, type, options, arrivee, duree) {
  const l = releve(modele), O = origine(oui, 11, (dx, dz) => T.deplacer(dx, dz)), haut = (X, Z) => Math.max(0, 400 + 380 * Math.sin(X / 9000) * Math.cos(Z / 7000)), m = { hauteur: (x, z) => haut(x + O.x, z + O.z), distRivage: () => 100 }, s = { x: 0, y: 0, z: 0 }, B = { x: 160000, z: -30000 }, L = Math.hypot(B.x, B.z), v = arrivee ? 250 : 90;
  const o = Object.assign({ remous: 1 }, options); if (arrivee) Object.assign(o, { centre: { x: 0, z: 0, alt: 300 }, origine: O, piste: { x: -900, z: 0, cap: 40 } });
  const T = sim.meteo.creer({ type, graine: 4, monde: m, options: o }), a = { v: { x: v * B.x / L, y: -3, z: v * B.z / L }, vsol: v, vv: v, cap: 100 };
  if (arrivee) T.destination(Object.assign({}, arrivee, { options: Object.assign({ centre: { x: B.x, z: B.z, alt: 350 }, piste: { x: B.x - 900, z: B.z, cap: 100 } }, arrivee.options) }));
  function lire(t) {
    [[0, 0, 0], [900, -300, 700], [-5000, 200, 2500], [2500 - (a.x + O.x), 150, -(a.z + O.z)], [B.x - 2300 - (a.x + O.x), 90, B.z + 250 - (a.z + O.z)]].forEach((p) => {
      const x = a.x + p[0], z = a.z + p[2], y = Math.max(m.hauteur(x, z) + 60, a.y + p[1]); T.vent(x, y, z, t, s); l.push(s.x, s.y, s.z, T.pluie(x, z), T.nuage(x, y, z), T.brume(x, y, z), T.grele(x, y, z), T.givrage(x, y, z), T.visibilite(x, y, z), T.remous(x, y, z));
    });
    T.cellules.forEach((c) => l.push((c.x || 0) + (c.x ? O.x : 0), (c.z || 0) + (c.z ? O.z : 0), c.cx + O.x, c.cz + O.z, c.vie)); T.rafales.forEach((c) => l.push(c.x + O.x, c.z + O.z, c.debut)); if (T.front) l.push(T.front.x + O.x, T.front.z + O.z, T.front.k);
    l.push(T.centre.x + O.x, T.centre.z + O.z, T.sujet.x + O.x, T.sujet.z + O.z); T.eclairs.forEach((e) => l.push(e.x + O.x, e.z + O.z, e.distance));
  }
  for (let k = 0; k < duree * 2; k++) {
    const t = k / 2, d = v * t; if (k && O.glisser(0.06)) { a.x = X() - O.x; a.z = Z() - O.z; lire(t - 0.5); }
    function X() { return B.x / L * v * (t - 0.5); } function Z() { return B.z / L * v * (t - 0.5); }
    a.x = B.x / L * d - O.x; a.z = B.z / L * d - O.z; a.y = haut(a.x + O.x, a.z + O.z) + 500; a.hauteur = 500; a.temps = t;
    while (T.eclairs.length > 3) T.eclairs.shift();
    T.maj(0.5, a, k % 40 < 20 ? 0.4 : undefined); if (k % 40 === 0) lire(t);
    if (k % 60 === 0) { const c = T.cisaillement(a), im = T.radar(a.x, a.z, a.cap, 60000, 40); let q = 0; for (let i = 0; i < im.length; i++) q = (q * 31 + im[i]) % 1000003; l.push(c.force, c.distance, q); }
  }
  return { l, n: O.n };
}
function ecart(A, B) { if (A.l.length !== B.l.length) return Infinity; let e = 0; for (let i = 0; i < A.l.length; i++) { const d = Math.abs(A.l[i] - B.l[i]); if (!(d <= e)) e = d; if (e !== e) return Infinity; } return e; }

/* les instructions d’une ou de plusieurs fonctions deplacer, chacune à son tour remplacée par rien */
const INSTRUCTION = /[\w$]+(?:\.[\w$]+)*(?:\[[^\]]+\])?(?:\.[\w$]+)* [-+]= (?:dx|dz|q)\b|[\w$.[\]]+\.deplacer\(dx, dz\)|\brecule\((?!p\))[\w$.]+\)|\bversion\+\+/g;
function mutants(texte, zones) {
  const l = [];
  zones.forEach(([debut, fin]) => {
    const i = texte.indexOf(debut), j = texte.indexOf(fin, i + debut.length); if (i < 0 || j < 0) throw new Error('introuvable : ' + debut);
    const corps = texte.slice(i + debut.length, j); if (/[-+]=|deplacer\(/.test(corps.replace(INSTRUCTION, ''))) throw new Error('instruction oubliée dans : ' + debut);
    let q; INSTRUCTION.lastIndex = 0; while ((q = INSTRUCTION.exec(corps))) { const k = i + debut.length + q.index; l.push([q[0], texte.slice(0, k) + '0' + texte.slice(k + q[0].length)]); }
  });
  return l;
}
const PIECES = [
  ['avion-vol', ['vol', 'ligne'], [['function deplacer(a, dx, dz) {', '\n  }']]],
  ['avion-urgences', ['juge'], [['J.deplacer = function (dx, dz) {', '};'], ['U.deplacer = function (dx, dz) {', '};']]],
  ['avion-ralenti', ['film'], [['r.deplacer = function (dx, dz) {', '\n    };']]],
  ['avion-modeles', ['modele', 'modeleDehors'], [['deplacer: function (dx, dz) {', '\n      },']]],
  ['avion-meteo', ['meteoIci', 'meteoVoyage'], [['C.deplacer = function (dx, dz) {', '};'], ['t.centre = CEN;\n    t.deplacer = function (dx, dz) {', '\n    };'], ['    };\n\n    t.deplacer = function (dx, dz) {', '\n    };']]]
];
function glissements() {
  console.log('L’origine glisse');
  PIECES.forEach(([fichier, essais, zones]) => {
    const texte = lis(fichier); if (fichier === 'avion-modeles') evaluer(texte, SIM);
    const sans = {}; let pire = 0, n = 0, nb = 0;
    essais.forEach((e) => { const A = sans[e] = ESSAIS[e](SIM, false), B = ESSAIS[e](SIM, true); pire = Math.max(pire, ecart(A, B)); n += B.n; nb += A.l.length; });
    check(fichier + ' : même vol avec et sans glissements', pire < 1e-6 && n > 3, n + ' glissements, ' + nb + ' valeurs, écart ' + pire.toExponential(1));
    const l = mutants(texte, zones), rates = l.filter((q) => { try { const sim = evaluer(q[1], Object.assign({}, SIM)); return !essais.some((e) => ESSAIS[e](sim, true, sans[e].l).l.length !== sans[e].l.length); } catch (x) { return false; } }).map((q) => q[0]);
    check(fichier + ' : aucune instruction de deplacer n’est de trop, aucune ne peut manquer', l.length > 2 && !rates.length, rates.length ? 'retirées sans que cela se voie : ' + rates.join(' ; ') : l.length + ' instructions retirées une à une, toutes vues');
  });
}

/* ================================================================== 2. la Côte d’Azur, comme avant */

function empreintes() {
  const sha = (l) => crypto.createHash('sha1').update(l.map((v) => typeof v === 'number' ? (Math.round(v * 1e6) / 1e6 + 0).toString() : v).join()).digest('hex').slice(0, 16), ph = physique(), r = {}, s = { x: 0, y: 0, z: 0 };
  let l = [];
  TYPES.concat([undefined]).forEach((type) => [1, 2, 3].forEach((g) => {
    const h = alea(g), T = ME.creer({ type, graine: 7 * g, monde: ph, options: g === 2 ? { nuages: 0.9, base: 500, vent: { de: 300, force: 12, rafales: 5 }, piste: { x: -19313.9, z: 13917.8, cap: 350 } } : undefined }); l.push(T.bulletin({}).texte, T.bulletin({ unites: 'aviation' }).avis.join());
    for (let k = 0; k < 90; k++) {
      const a = { x: (h() - 0.5) * 60000, y: h() * h() * 5000, z: (h() - 0.5) * 50000, temps: k * 13, cap: h() * 360, vsol: 80, vv: 82, v: { x: 60, y: -3, z: 50 }, hauteur: 300 }; T.maj(13, a); T.vent(a.x, a.y, a.z, a.temps, s);
      l.push(s.x, s.y, s.z, T.pluie(a.x, a.z), T.nuage(a.x, a.y, a.z), T.givrage(a.x, a.y, a.z), T.visibilite(a.x, a.y, a.z), T.temperature(a.y), T.cisaillement(a).force, T.versionMonde, T.eclairs.length);
    }
    l.push(Buffer.from(T.radar(0, 0, 40, 40000, 64)).toString('hex'), JSON.stringify(T.monde));
  }));
  r.temps = sha(l); l = [];
  const vole = (direct) => Object.keys(V.AVIONS).forEach((id) => {
    const P = V.AVIONS[id], q = { id: 'p', a: { x: 0, y: 4, z: 0 }, b: { x: 3000, y: 4, z: 0 }, largeur: 45, longueur: 3000 }, sol = { y: 4, nx: 0, ny: 1, nz: 0, type: 'piste', piste: 'p' }, a = V.creer(id, { auSol: true, x: 60, y: 4, z: 0, cap: 90, volets: 0.4 }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, volets: 0.4, train: true, direct };
    const M = { pistes: [q], sol(x, z) { const p = Math.abs(z) < 23 && x < 3060, h = !p && x < 2200; sol.type = p ? 'piste' : h ? 'herbe' : 'mer'; sol.piste = p ? 'p' : null; sol.y = p || h ? 4 : 0; return sol; }, vent(x, y, z, t, w) { w.x = 1.5 * Math.sin(t / 7); w.y = 0; w.z = 2; return w; } };
    for (let k = 0; k < 4200; k++) { c.tangage = a.vi > P.vitesses.vr && k < 3000 ? 0.4 : k > 3000 ? -0.15 : 0; c.lacet = a.auSol ? -0.02 * a.z : 0; c.gaz = k < 2400 ? 1 : 0.2; V.pas(a, c, M, 1 / 60); if (k % 100 === 0) l.push(a.x, a.y, a.z, a.vi, a.cap, a.tangage, a.roulis); }
  });
  vole(true); r.vol = sha(l); l = []; vole(false); r.main = sha(l);
  return r;
}
/* temps, version 74 : deux des 270 lieux tirés tombent dans la bande qui coud la zone détaillée au pays (monde.js, hauteurBande) ; le sol y est désormais celui que l’on voit, et le vent près du sol suit.
   Puis les ondes des crêtes, qui regardent aussi le sol de Cannes, où les bouts revêtus de la piste sont aplanis : 0,0001 m/s au plus */
const AVANT = { temps: 'e4f5c195a60d1ea7', vol: '4717febe31fe24c4' };
function chezNous() {
  console.log('Sans l’Europe');
  const r = empreintes();
  check('le temps de la Côte d’Azur n’a pas changé d’un chiffre : treize temps, trois graines', r.temps === AVANT.temps, r.temps);
  /* la gouverne en direct (« direct », ce que fait le pilote automatique) : la physique, au chiffre près. Puis la même, le joueur au manche : relevée le 25/12/2026, quand
     le tangage de la main a été refait exprès (docs/JEUX-3D.md, § 6) */
  check('le vol non plus : cinq avions, piste en dur, herbe et mer', r.vol === AVANT.vol, r.vol);
  check('… ni la main du joueur, depuis que son tangage est refait', r.main === '29a4d246ce13a189', r.main);
}

/* ================================================================== 3. terre, neige, lacs, grandes listes de pistes, haut plateau */

/* un sol plat d’altitude y : une piste de surface donnée, ou de l’eau partout */
function plat(o) {
  const y = o.y || 0, s = { y, nx: 0, ny: 1, nz: 0, type: o.mer ? 'mer' : o.type || 'piste', piste: o.mer || o.type ? null : 'p' }, l = [];
  if (o.dit) s.surface = o.surface;
  for (let i = 0; i < (o.autres || 0); i++) l.push({ id: 'x' + i, a: { x: 9e4 + i, y, z: 0 }, b: { x: 9e4 + i, y, z: -500 }, largeur: 20, longueur: 500, surface: 'dur' });
  l.push({ id: 'p', a: { x: 0, y, z: 0 }, b: { x: 0, y, z: -3000 }, largeur: 45, longueur: 3000, surface: o.surface || 'dur' });
  return { pistes: l, sol: () => s };
}
function voler(a, m, duree, faire) { const c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: a.volets, train: a.train > 0.5 }, ev = []; for (let t = 0; t < duree; t += 1 / 60) { if (faire && faire(a, c, t) === false) break; V.pas(a, c, m, 1 / 60); while (a.evenements.length) ev.push(a.evenements.shift().t); } return ev; }
function freiner(id, m) { const P = V.AVIONS[id], a = V.creer(id, { auSol: true, y: 0, vitesse: P.vitesses.vref * 0.92, volets: 1 }); voler(a, m, 120, (b, c) => { c.gaz = 0; c.freins = 1; c.volets = 1; return b.vsol > 0.3; }); return a.casse ? NaN : -a.z; }
function decoller(id, m) { const P = V.AVIONS[id], a = V.creer(id, { auSol: true, volets: 0.4 }); let z = NaN; voler(a, m, 90, (b, c) => { c.gaz = 1; c.volets = 0.4; c.tangage = b.vi > P.vitesses.vr ? 0.5 : 0; if (!b.auSol) { z = -b.z; return false; } }); return z; }
function surfaces() {
  console.log('Pistes de terre, de neige, lacs');
  ['cigale', 'mistral', 'pelican', 'comete'].forEach((id) => {
    const D = {}, F = {}; ['dur', 'herbe', 'terre', 'neige'].forEach((s) => { const m = plat({ surface: s }); F[s] = freiner(id, m); D[s] = decoller(id, m); });
    check(id + ' : la terre freine un peu moins que le dur, la neige beaucoup moins ; l’herbe et la neige retiennent au décollage', F.dur < F.terre && F.terre < F.herbe * 1.02 && F.neige > 1.4 * F.dur && F.neige < 2.4 * F.dur && D.dur < D.terre && D.terre < D.herbe && D.neige > D.dur, ['dur', 'herbe', 'terre', 'neige'].map((s) => s + ' ' + f(F[s], 0) + ' et ' + f(D[s], 0) + ' m').join(', '));
  });
  const r = {}; ['dur', 'terre', 'neige', 'herbe'].forEach((s) => { const a = V.creer('cigale', { auSol: true }); voler(a, plat({ surface: s, dit: true }), 0.1); r[s] = a._.revetement; });
  const v = V.creer('cigale', { auSol: true }); voler(v, plat({ type: 'voie' }), 0.1); r.voie = v._.revetement;
  check('l’état de vol dit ce que les roues ont sous elles ; une voie de circulation est du dur', r.dur === 'dur' && r.terre === 'terre' && r.neige === 'neige' && r.herbe === 'herbe' && r.voie === 'dur' && v._.typeSol === 'voie', JSON.stringify(r));
  const l = [0, 372, 2008].map((y) => {
    const mer = plat({ mer: true, y }), p = V.creer('pelican', { y: y + 40, vitesse: 45, volets: 1, train: false, pente: -3 }), ev = voler(p, mer, 60, (k, c) => { c.train = false; c.volets = 1; c.ecope = true; c.gaz = 0.5; c.tangage = k.flotte ? 0 : -0.2; });
    const q = V.creer('pelican', { flotte: true, y, train: false, volets: 0.4 }); let parti = false; voler(q, mer, 80, (k, c) => { c.gaz = 1; c.volets = 0.4; c.train = false; c.ecope = false; if (!k.flotte && k.hauteur > 2) { parti = true; return false; } });
    const g = V.creer('comete', { y: y + 30, vitesse: V.AVIONS.comete.vitesses.vref, pente: -3, volets: 1, train: false, assistance: 'assiste' }); voler(g, mer, 110, (k, c) => { c.volets = 1; c.train = false; c.amerrir = true; c.gaz = 0; return !k.casse; });
    return { y, plein: p.eau, ecope: ev.includes('ecope'), casse: p.casse || q.casse || g.casse, parti, flotte: g.flotte, dy: Math.abs(g.y - y) };
  });
  check('un lac à 372 ou 2 008 m porte, se laisse écoper et quitter comme la mer', l.every((q) => !q.casse && q.parti && q.flotte && q.dy < 4 && q.plein > 5000), l.map((q) => q.y + ' m : ' + f(q.plein, 0) + ' kg d’eau').join(', '));
  /* l’aide d’axe lit la liste des pistes une fois par image ; les roues, à chaque petit pas, retrouvent la leur sans la relire */
  const compte = (autres) => { const m = plat({ surface: 'terre', autres }), a = V.creer('comete', { auSol: true }); let n = 0; m.pistes = new Proxy(m.pistes, { get(o, k) { if (/^\d+$/.test(String(k))) n++; return o[k]; } }); voler(a, m, 0.5); n = 0; voler(a, m, 0.5); return n / 30; };
  const p5 = compte(5), p160 = compte(160); check('cent soixante pistes autour de l’avion : la liste n’est pas relue par chaque roue', p160 - p5 <= 160, f(p5, 1) + ' lectures par image avec six pistes, ' + f(p160, 1) + ' avec cent soixante et une');
}
/* la Comète sur le plus haut aéroport de ligne d’Europe (1 855 m) : ni masques, ni alarme, au départ comme à l’arrivée */
function cabine() {
  const SY = SIM.systemes, F = SY.FICHES.comete, s = SY.creer('comete', { graine: 1 }), vus = new Set(), a = { id: 'comete', altitude: 1855, hauteur: 0, vi: 0, vv: 0, vz: 0, vsol: 0, gaz: 0.3, regimes: [0.3, 0.3], regime: 0.3, volets: 0.4, train: 1, aerofreins: 0, auSol: true, masse: F.masse, commandes: { freins: 0, volets: 0.4, train: true, aerofreins: 0, inverse: false }, casse: null };
  let haut = 0, pire = 1;
  for (let t = 0; t < 1500; t += 0.05) {
    if (t > 60 && t < 900) { a.auSol = false; a.vi = a.vv = a.vsol = 120; a.gaz = 0.8; a.regimes = [0.8, 0.8]; a.train = 0; a.commandes.train = false; a.volets = a.commandes.volets = 0; a.vz = a.altitude < 6000 ? 8 : 0; }
    if (t >= 900 && !a.auSol) { a.vz = -8; a.gaz = 0.3; if (a.altitude < 2600) { a.train = 1; a.commandes.train = true; a.volets = a.commandes.volets = 1; a.vi = a.vv = a.vsol = 72; a.vz = -3.5; } }
    a.altitude += a.auSol ? 0 : a.vz * 0.05; if (t > 900 && a.altitude <= 1855) { a.altitude = 1855; a.auSol = true; a.vz = 0; a.vi = a.vv = a.vsol = Math.max(0, a.vsol - 0.1); }
    a.hauteur = a.altitude - 1855; s.pas(a, { exterieur: 15 - 0.0065 * a.altitude, givrage: 0, pluie: 0, relief: 1855 }, 0.05); s.evenements.length = 0; s.alertes.forEach((q) => { if (/abine|pression/.test(q.texte)) vus.add(q.texte); }); haut = Math.max(haut, s.etat.cabine.altitude); pire = Math.min(pire, s.etat.cabine.lucidite);
  }
  check('la cabine d’un avion de ligne supporte un terrain à 1 855 m sans fausse alarme', !vus.size && !s.etat.cabine.tombes && pire === 1 && haut < 1900 && !s.perte, 'cabine à ' + f(haut, 0) + ' m au plus' + (vus.size ? ' ; ' + [...vus].join(', ') : ''));
}
/* le quadrillage tourne par rapport au vrai nord : a.nord s’ajoute aux caps que l’on montre, au poste comme dans le film */
function capAffiche() {
  const etat = (nord) => ({ x: 0, y: 900, z: 0, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 80, y: 0, z: 0 }, vv: 80, vi: 80, vsol: 80, cap: 355, nord, altitude: 900, hauteur: 900, regime: 0.8, regimes: [0.8, 0.8], g: 1, train: 0, volets: 0, auSol: false });
  const rates = Object.keys(V.AVIONS).filter((id) => [[0, '355°'], [12, '007°'], [-25, '330°']].some(([nord, dit]) => {
    const v = SIM.modeles.creer(id, { THREE, monde: null, qualite: 'eco' }); v.vue('pilote'); ECRITS.length = 0; v.maj(etat(nord), 1 / 60); v.detruire();
    return ECRITS.filter((t) => /^\d{3}°$/.test(t)).join() !== dit;
  }));
  const r = SIM.ralenti.creer({ secondes: 10, monde: null }), a = V.creer('cigale', { y: 900, vitesse: 50, cap: 90 }), m = plat({}); for (let k = 0; k < 120; k++) { a.nord = k < 60 ? 5 : 7; V.pas(a, { gaz: 0.7, train: true }, m, 1 / 60); r.noter(a, null, a.temps); }
  check('le cap se montre par rapport au vrai nord, au poste des cinq avions comme dans le film', !rates.length && Math.abs(r.lire(r.debut + 0.2, {}).nord - 5) < 1e-6 && Math.abs(r.lire(r.fin - 0.2, {}).nord - 7) < 1e-6, rates.join(', ') || '355° et 12° de quadrillage : 007°');
}

/* ================================================================== 4. le temps d’un aéroport, le ciel d’un voyage */

const ALTITUDES = [-386, 0, 581, 2008, 3071];
/* une campagne à l’altitude voulue, un peu vallonnée ; meteoActuelle : le ciel que le monde montre, mis à jour par montrer(T) comme le fait le jeu */
function campagne(alt, relief) { const m = { hauteur: (x, z) => alt + (relief || 30) * Math.sin(x / 3000) * Math.cos(z / 2500), distRivage: () => 200, meteoActuelle: { vent: { de: 0, force: 0, rafales: 0 } } }; m.montrer = (T) => { Object.assign(m.meteoActuelle.vent, T.monde.vent); }; return m; }
function terrainsHauts() {
  const rates = [], s = { x: 0, y: 0, z: 0 }; let n = 0; const oui = (c, quoi) => { n++; if (!c && rates.length < 8) rates.push(quoi); };
  TYPES.forEach((type) => [1, 2, 3].forEach((graine) => {
    const faits = ALTITUDES.map((alt) => {
      const m = campagne(alt, 0.001), T = ME.creer({ type, graine, monde: m, options: { centre: { x: 5000, z: -7000, alt, lat: 47 }, piste: { x: 5000, z: -7000, cap: 80 } } }), a = { x: 5000, y: alt + 150, z: -7000, hauteur: 150, v: { x: 60, y: 0, z: 0 }, vsol: 60, vv: 60, temps: 0 }, c = T.config, l = T.bulletin({}).lignes.filter((q) => !/°C/.test(q)), qui = type + ' ' + graine + ' à ' + alt + ' m';
      let brume = 0;
      for (let t = 0; t <= 1500; t += 5) { a.temps = t; T.maj(5, a); T.eclairs.length = 0; T.vent(a.x + 9 * t, alt + 20 + t, a.z - 7 * t, t, s); oui(Math.hypot(s.x, s.y, s.z) < 45, qui + ' : vent ' + JSON.stringify(s)); brume = Math.max(brume, T.brume(5000, alt + 30, -7000)); }
      oui(['pluie', 'nuage', 'givrage', 'grele', 'remous', 'visibilite'].every((q) => isFinite(T[q](5000, alt + 200, -7000))) && T.radar(a.x, a.z, 0, 40000, 32).length === 1024 && isFinite(T.cisaillement(a).force), qui + ' : une valeur manque');
      oui(T.monde.sol === Math.round(alt) && !/NaN|undefined|--/.test(T.bulletin({}).texte + T.bulletin({}).avis.join()), qui + ' : ' + T.bulletin({}).texte);
      return { alt, plafond: c.base - alt, temperature: T.temperature(alt), inversion: T.inversion ? T.inversion.y - alt : 0, banc: T.bancDeBrume ? T.bancDeBrume.haut - alt : 0, lignes: l.join(' '), brume, vis: c.visibilite, qui };
    }), z = faits[1];
    faits.forEach((q) => {
      oui(Math.abs(q.plafond - z.plafond) < 1e-6 && Math.abs(q.inversion - z.inversion) < 1e-6 && Math.abs(q.banc - z.banc) < 1e-6 && q.vis === z.vis, q.qui + ' : plafond ' + f(q.plafond) + ' au lieu de ' + f(z.plafond));
      oui(q.lignes === z.lignes, q.qui + ' : « ' + q.lignes + ' » au lieu de « ' + z.lignes + ' »');
      oui(Math.abs(q.temperature - (type === 'givre' ? z.temperature : z.temperature - 0.0065 * q.alt)) < 0.6, q.qui + ' : ' + f(q.temperature) + ' °C');
      oui(type !== 'brume' || q.brume > 0.8, q.qui + ' : le banc de brume n’atteint pas la piste');
    });
  }));
  check('treize temps, trois graines, terrains de −386 à 3 071 m : plafond, brume et inversion au-dessus du terrain, plus froid en montant', !rates.length, rates.length ? rates.join(' ; ') : n + ' contrôles');
}
/* l’arrivée d’un long vol : il a duré deux heures et demie, on suit l’axe depuis 80 km jusqu’au seuil */
function arrivees() {
  const s = { x: 0, y: 0, z: 0 }, V0 = 75, dit = [], seul = [];
  TYPES.forEach((type) => {
    let F = 0, pluie = 0, pres = 1e9, alertes = 0, brume = 0, change = 0;
    [1, 2, 3].forEach((graine) => {
      const alt = ALTITUDES[1 + graine], cap = (graine * 77 + TYPES.indexOf(type) * 31) % 360, ux = Math.sin(cap / DEG), uz = -Math.cos(cap / DEG), B = { x: 30000, z: -20000 };
      const T = ME.creer({ type: 'beau', graine, monde: campagne(alt), options: { centre: { x: -870000, z: 5000, alt: 0 }, arrivee: { type, graine, options: { centre: { x: B.x + 1200 * ux, z: B.z + 1200 * uz, alt }, piste: { x: B.x, z: B.z, cap } } } } }); let alerte = false;
      for (let d = 80000; d > -200; d -= V0 * 0.5) {
        const a = { x: B.x - ux * d, z: B.z - uz * d, y: alt + 20 + Math.min(3000, Math.max(0, d) * 0.0524), v: { x: ux * V0, y: -3.9, z: uz * V0 }, vsol: V0, vv: V0, temps: 9000 + (80000 - d) / V0 }; a.hauteur = a.y - alt;
        T.maj(0.5, a); T.eclairs.length = 0; if (T.cisaillement(a).alerte) alerte = true;
        if (d < 7000 && Math.floor(d / 37.5) % 24 === 0) {          /* le facteur F de Bowles sur tout ce qu’il reste d’approche, moyenné sur un kilomètre */
          const e = []; for (let q = d; q >= -200; q -= 100) { T.vent(B.x - ux * q, alt + 20 + Math.max(0, q) * 0.0524, B.z - uz * q, a.temps, s); e.push([s.x * ux + s.z * uz, s.y]); }
          for (let i = 0; i + 10 < e.length; i++) { let w = 0; for (let j = 0; j <= 10; j++) w += e[i + j][1] / 11; F = Math.max(F, V0 / 9.81 * (e[i + 10][0] - e[i][0]) / 1000 - w / V0); }
          pluie = Math.max(pluie, T.pluie(a.x, a.z) - T.config.pluie); brume = Math.max(brume, T.brume(B.x, alt + 20, B.z)); if (T.inversion) change = T.inversion.y - alt;
          T.cellules.forEach((c) => { const l = -(c.cx - B.x) * ux - (c.cz - B.z) * uz; if (l > 0 && l < 11000 && c.vie > 0.1) pres = Math.min(pres, Math.abs(-(c.cx - B.x) * uz + (c.cz - B.z) * ux)); });
        }
      }
      if (alerte) alertes++;
    });
    const piege = ME.TYPES[type].epreuve;
    if (!piege && (F > 0.1 || pluie > 0.25 || pres < 3500 || alertes)) dit.push(type + ' : F ' + f(F, 2) + ', pluie ' + f(pluie, 2) + ', orage à ' + f(pres, 0) + ' m, ' + alertes + ' alertes');
    if (type === 'rafale') seul.push(alertes === 3 && F > 0.15 ? 'rafale descendante au rendez-vous, F ' + f(F, 2) : 'RATE rafale ' + alertes + ' ' + f(F, 2)); if (type === 'brume') seul.push(brume > 0.8 ? 'banc de brume sur la piste' : 'RATE brume ' + f(brume, 2)); if (type === 'inversion') seul.push(change > 100 && change < 260 ? 'inversion à ' + f(change, 0) + ' m du sol' : 'RATE inversion');
  });
  check('à l’arrivée, un temps sans piège reste sans piège : axe libre d’orage, pas de cisaillement', !dit.length, dit.join(' ; ') || (TYPES.length - 3) + ' temps, trois terrains chacun');
  check('les trois épreuves attendent l’avion, même après deux heures et demie de vol', !seul.some((q) => /RATE/.test(q)), seul.join(', '));
}
/* trois heures sous l’orage : 2 400 km à 9 000 m, puis à 900 m */
function troisHeures() {
  [9000, 900].forEach((haut) => {
    const m = campagne(150), T = ME.creer({ type: 'orage', graine: 6, monde: m, options: { centre: { x: 0, z: 0, alt: 150 } } }), v = haut > 5000 ? 225 : 90, a = { y: haut, hauteur: haut - 150, v: { x: v * 0.8, y: 0, z: -v * 0.6 }, vsol: v, vv: v, cap: 53 }, s = { x: 0, y: 0, z: 0 };
    let eclairs = 0, seul = 0, plusSeul = 0, echos = 0, vues = 0, dedans = 0, pire = 0, n = 0, trop = 0, prec = null; m.montrer(T); let vm = T.versionMonde, vmax = 0;
    const m0 = memoire(), t0 = process.hrtime.bigint();
    for (let t = 0; t <= 10800; t += 0.5) {
      a.x = v * 0.8 * t; a.z = -v * 0.6 * t; a.temps = t; T.maj(0.5, a); n++; if (T.versionMonde !== vm) { vm = T.versionMonde; m.montrer(T); }
      eclairs += T.eclairs.length; T.eclairs.length = 0; if (T.cellules.length) seul = 0; else plusSeul = Math.max(plusSeul, seul += 0.5); trop = Math.max(trop, T.cellules.length);
      T.vent(a.x, a.y, a.z, t, s); const w = Math.hypot(s.x, s.y, s.z); vmax = Math.max(vmax, w); if (w > 6) dedans += 0.5; if (prec) pire = Math.max(pire, Math.hypot(s.x - prec.x, s.y - prec.y, s.z - prec.z)); prec = { x: s.x, y: s.y, z: s.z };
      if (n % 240 === 0) { vues++; if (T.radar(a.x, a.z, a.cap, 80000, 48).some((q) => q > 0)) echos++; }
    }
    const us = Number(process.hrtime.bigint() - t0) / 1e3 / n, garde = memoire() - m0;
    check('trois heures sous l’orage à ' + f(haut, 0) + ' m : il y en a toujours en route, jamais trop', eclairs > 60 && plusSeul < 1200 && echos > vues * 0.25 && trop <= 8 && vmax < 40 && isFinite(vmax), eclairs + ' éclairs, au plus ' + f(plusSeul / 60, 0) + ' min sans cellule, écho sur le radar ' + f(100 * echos / vues, 0) + ' % du temps, secoué ' + f(dedans / 60) + ' min, vent ajouté ' + f(vmax) + ' m/s au plus');
    check('… et le téléphone suit : ' + (haut > 5000 ? 'vite' : 'bas'), us < 400 && garde < 1e6, f(us, 0) + ' µs par image, météo, vent et radar compris ; ' + f(Math.max(0, garde) / 1024, 0) + ' Ko de plus en mémoire après trois heures');
  });
}
/* d’un temps à l’autre : la marche que ferait chaque image, mesurée au même point et au même instant avant et après maj. Le ciel publié change par petits pas,
   que monde.js refait en tâche de fond (nuages < 0,1, plafond < 200 m, visibilité < 12 %, sol < 100 m) ; sauf en entrant dans une averse */
function passages() {
  const dit = [], bilan = { marche: 0, pub: 0, court: 1e9 };
  TYPES.forEach((ta, i) => {
    const tb = TYPES[(i * 5 + 3) % 13], m = campagne(200, 250), A = { x: 0, z: 0 }, B = { x: 420000, z: -160000 }, L = Math.hypot(B.x, B.z), v = 220, a = { v: { x: v * B.x / L, y: 0, z: v * B.z / L }, vsol: v, vv: v, cap: 69 }, q = { x: 0, y: 0, z: 0 };
    const T = ME.creer({ type: ta, graine: i + 1, monde: m, options: { centre: { x: A.x, z: A.z, alt: 60 }, arrivee: { type: tb, graine: i + 2, options: { centre: { x: B.x, z: B.z, alt: 430 }, piste: { x: B.x, z: B.z, cap: 60 } } } } }); m.montrer(T); let vm = T.versionMonde, quand = -9, marche = 0, part = 0, recule = false, pub = 0, ciel = JSON.parse(JSON.stringify(T.monde));
    for (let t = 0; t < L / v; t += 0.4) {
      a.x = B.x / L * v * t; a.z = B.z / L * v * t; a.y = 1200 + Math.min(1, t / 400, (L / v - t) / 400) * 7000; a.hauteur = a.y - 200; a.temps = t;
      const w = m.meteoActuelle.vent, r = () => [q.x - w.force * Math.sin(w.de / DEG) * 1.5, q.y, q.z + w.force * Math.cos(w.de / DEG) * 1.5]; T.vent(a.x, a.y, a.z, t, q); const avant = r();
      T.maj(0.4, a); if (T.versionMonde !== vm) { vm = T.versionMonde; m.montrer(T); pub++; if (t - quand < 1.99) dit.push(ta + ' : deux ciels en ' + f(t - quand) + ' s'); quand = t;
        const c = T.monde, gros = Math.abs(c.nuages - ciel.nuages) >= 0.1 || Math.abs(c.base - ciel.base) >= 200 || Math.abs(Math.log(c.visibilite / ciel.visibilite)) >= 0.12 || Math.abs(c.sol - ciel.sol) >= 100; if (gros && !T.cellules.some((e) => Math.hypot(e.cx - a.x, e.cz - a.z) < 6 * e.rayon)) dit.push(ta + ' → ' + tb + ' : ciel changé d’un coup'); ciel = JSON.parse(JSON.stringify(c)); }
      T.vent(a.x, a.y, a.z, t, q); const apres = r(); marche = Math.max(marche, Math.hypot(apres[0] - avant[0], apres[1] - avant[1], apres[2] - avant[2])); if (T.part < part - 1e-9) recule = true; part = T.part; T.eclairs.length = 0;
    }
    const but = ME.creer({ type: tb, graine: i + 2, monde: m, options: { centre: { x: B.x, z: B.z, alt: 430 } } });
    if (marche > 0.03 || recule || part < 1 || T.fond !== tb || pub > 120 || Math.abs(T.config.base - but.config.base) > 1e-6 || Math.abs(T.monde.vent.force - but.config.vent.force) > 0.06 || Math.abs(T.monde.sol - 430) > 1) dit.push(ta + ' → ' + tb + ' : marche ' + f(marche, 3) + ', part ' + f(part, 2) + (recule ? ', recule' : '') + ', ' + pub + ' ciels, ' + JSON.stringify(T.monde));
    bilan.marche = Math.max(bilan.marche, marche); bilan.pub = Math.max(bilan.pub, pub);
  });
  check('d’un temps à l’autre en chemin : treize passages, sans marche ni retour en arrière, et l’on trouve bien là-bas le temps annoncé', !dit.length, dit.slice(0, 4).join(' ; ') || 'marche d’une image ' + f(bilan.marche, 4) + ' m/s au plus, ' + bilan.pub + ' ciels refaits au plus en 450 km');
}
/* les ondes, sur le vrai relief : des Alpes à la plaine */
function ondes() {
  const la = (aero, de) => { const M = monde({ aero }), A = base().aeroport(aero), O = M.origine, alt = base().pistes(A)[0].a.y; return { M, O, T: ME.creer({ type: 'mistral', graine: 2, monde: M, options: { vent: { de, force: 13, rafales: 4 }, centre: { x: A.x - O.x, z: A.z - O.z, alt }, origine: O } }), alt, A }; };
  const alpes = la('LOWI', 180), plaine = la('EHAM', 230), s = { x: 0, y: 0, z: 0 };
  const force = (q) => q.T.ondes ? q.T.ondes.force : 0, avis = (q) => q.T.bulletin({}).avis.some((x) => /Rabattants/.test(x));
  check('par vent fort, le relief fait des vagues à Innsbruck, pas à Amsterdam', force(alpes) > 3 && avis(alpes) && force(plaine) < 0.6 && !avis(plaine), f(force(alpes)) + ' et ' + f(force(plaine)) + ' m/s');
  /* en route, la grille suit l’avion : une onde partout où il y a des montagnes, sans à-coup quand on change de grille */
  const H = (x, z) => Math.max(0, 1200 + 500 * Math.sin(x / 1400) * Math.cos(z / 2600) + 500 * Math.sin(x / 9000)), T = ME.creer({ type: 'mistral', graine: 3, monde: { hauteur: H, distRivage: () => 100, solPret: (x) => Math.floor(x / 4096) % 7 !== 3 }, options: { centre: { x: 0, z: 0, alt: 300 } } }); let grilles = 0, marche = 0, vertical = 0, vide = 0, o = T.ondes, prec = null, muet = 0;
  for (let t = 0; t < 2600; t += 0.1) {
    const a = { x: 120 * t, y: 3000, z: -30 * t, hauteur: 2000, v: { x: 120, y: 0, z: -30 }, vsol: 124, temps: t }; T.vent(a.x, a.y, a.z, t, s); const y0 = s.y; T.maj(0.1, a); T.vent(a.x, a.y, a.z, t, s); marche = Math.max(marche, Math.abs(s.y - y0)); vertical = Math.max(vertical, Math.abs(s.y));
    if (T.ondes !== o) { o = T.ondes; grilles++; } if (!T.ondes) vide++; if (Math.abs(s.y) < 0.02) muet += 0.1; else muet = 0; prec = Math.max(prec, muet);
  }
  check('trois cents kilomètres de montagnes : la grille des ondes suit l’avion, sans marche ni trou', grilles >= 6 && marche < 0.01 && vertical > 1.5 && !vide && prec < 20, grilles + ' grilles, vent vertical ' + f(vertical) + ' m/s au plus, marche ' + f(marche, 4) + ' m/s');
}
/* en promenade, sans arrivée : le brouillard de Courchevel ne remplit pas la vallée */
function promenade() {
  const M = monde({ aero: 'LFLJ' }), B = base(), O = M.origine, A = B.aeroport('LFLJ'), C = B.aeroport('LFLL'), T = ME.creer({ type: 'brouillard', graine: 4, monde: M, options: { centre: { x: A.x - O.x, z: A.z - O.z, alt: B.pistes(A)[0].a.y }, origine: O } }), sol0 = T.monde.sol, L = Math.hypot(C.x - A.x, C.z - A.z), v = 90; let ciels = 0, vm = T.versionMonde;
  for (let t = 0; t < L / v + 120; t += 0.5) {
    const d = Math.min(L, v * t), a = { x: A.x + (C.x - A.x) * d / L - O.x, y: 2500, z: A.z + (C.z - A.z) * d / L - O.z, hauteur: 1500, v: { x: v * (C.x - A.x) / L, y: 0, z: v * (C.z - A.z) / L }, vsol: v, temps: t };
    if (Math.max(Math.abs(a.x), Math.abs(a.z)) > 32768) { const dx = Math.round(a.x / 4096) * 4096, dz = Math.round(a.z / 4096) * 4096; M.deplacer(dx, dz); T.deplacer(dx, dz); a.x -= dx; a.z -= dz; }
    M.suivre(a.x, a.z); T.maj(0.5, a); if (T.versionMonde !== vm) { vm = T.versionMonde; ciels++; }
  }
  check('en promenade, le même temps se pose au-dessus du terrain le plus proche', sol0 > 1950 && T.monde.sol < 300 && T.monde.base - T.monde.sol > 60 && T.monde.base - T.monde.sol < 130 && T.fond === 'brouillard' && ciels < 40, 'terrain ' + sol0 + ' m puis ' + T.monde.sol + ' m, plafond ' + (T.monde.base - T.monde.sol) + ' m au-dessus, ' + ciels + ' ciels refaits en ' + f(L / 1000, 0) + ' km');
}
/* changer d’avis en route : autre piste, autre aéroport, plus de but, retour, reprise, croisière passée */
function changerDAvis() {
  const m = campagne(100), B = { x: 260000, z: 0 }, C = { x: 200000, z: 150000 }, T = ME.creer({ type: 'orage', graine: 3, monde: m, options: { centre: { x: 0, z: 0, alt: 100 } } }), s = { x: 0, y: 0, z: 0 }, q = { x: 0, y: 0, z: 0 }; m.montrer(T); let vm = T.versionMonde, marche = 0, parts = [];
  const but = (P, cap, type) => ({ type, graine: 8, options: { centre: { x: P.x, z: P.z, alt: 100 }, piste: { x: P.x, z: P.z, cap } } });
  const vole = (de, a, x, z) => { for (let t = de; t < a; t += 0.5) { const e = { x: x + 200 * (t - de), y: 6000, z, hauteur: 5900, v: { x: 200, y: 0, z: 0 }, vsol: 200, temps: t }; T.vent(e.x, e.y, e.z, t, q); T.maj(0.5, e); T.vent(e.x, e.y, e.z, t, s); if (t > de) marche = Math.max(marche, Math.hypot(s.x - q.x, s.y - q.y, s.z - q.z)); if (T.versionMonde !== vm) { vm = T.versionMonde; m.montrer(T); } T.eclairs.length = 0; } parts.push(T.part); };
  T.destination(but(B, 90, 'pluie')); vole(0, 600, 0, 0); const p1 = T.part, c1 = T.destination(but(B, 270, 'pluie')); vole(600, 700, 120000, 0); const p2 = T.part; T.destination(but(C, 10, 'beau')); vole(700, 1000, 140000, 0); T.destination(null); vole(1000, 1300, 200000, 0); T.destination(but(B, 90, 'pluie')); vole(1300, 1400, 250000, 0);
  check('nouvelle piste, nouveau but, plus de but, retour au premier : jamais d’à-coup', c1 === T && p2 >= p1 && p1 > 0.3 && marche * 2 < 0.3 && T.part > 0.5, 'part ' + parts.map((x) => f(x, 2)).join(', ') + ' ; le vent change de ' + f(marche * 2, 2) + ' m/s par seconde au plus');
  T.caler(3000, { x: B.x - 9000, y: 700, z: 0, v: { x: 70, y: 0, z: 0 }, vsol: 70 }); const v0 = T.versionMonde; T.maj(0.02, { x: B.x - 9000, y: 700, z: 0, hauteur: 600, v: { x: 70, y: -3, z: 0 }, vsol: 70, temps: 3000.02 });
  check('croisière passée ou reprise : le bon ciel tout de suite', T.part === 1 && T.fond === 'pluie' && T.monde.pluie > 0.3 && T.versionMonde <= v0 + 1, T.nom + ', part ' + T.part);
  const l = T.bulletin({ ou: 'arrivee', unites: 'aviation' }), d = ME.creer({ type: 'beau', graine: 1, options: { centre: { x: 0, z: 0, alt: 0 }, arrivee: but(B, 90, 'orage') } }), ici = d.bulletin({}), loin = d.bulletin({ ou: 'arrivee' });
  check('le bulletin de l’arrivée se lit dès le départ, sans inventer la place des orages', /Grand beau/.test(ici.titre) && loin.titre === 'Orage' && /dans les environs/.test(loin.texte) && l.titre === 'Pluie', loin.texte);
  const n = ME.creer({ type: 'mistral', graine: 1, options: { centre: { x: 0, z: 0, alt: 0 }, vent: { de: 300, force: 12, rafales: 0 } } }); check('le bulletin suit le nord affiché', /vent 300°/i.test(n.bulletin({}).texte) && /vent 310°/i.test(n.bulletin({ nord: 12 }).texte), n.bulletin({ nord: 12 }).texte.slice(0, 24));
  const u = ME.creer({ type: 'orage', graine: 2, options: { centre: { x: 0, z: 0, alt: 0 }, horloge: 5000 }, temps: 5000 }); u.maj(0, { x: 0, y: 500, z: 0, temps: 5000 }); check('un ciel peut commencer en cours de vol', u.temps === 5000 && u.cellules.length > 0 && u.front.passe > 5290 && u.front.passe < 5610, u.cellules.length + ' cellules, front sur le terrain ' + f(u.front.passe - 5000, 0) + ' s après');
}

/* ================================================================== 5. la vraie météo d’un aéroport */

async function vraieMeteo() {
  console.log('Vraie météo d’un aéroport (réponses fabriquées)');
  const heure = 1766400000000, rep = (c, h) => ({ utc_offset_seconds: 3600, current: Object.assign({ time: '2026-01-15T09:30', interval: 900, temperature_2m: 3.4, relative_humidity_2m: 81, precipitation: 0, weather_code: 3, cloud_cover: 90, wind_speed_10m: 12, wind_direction_10m: 305, wind_gusts_10m: 18 }, c), hourly: Object.assign({ visibility: [9000], cloud_cover_low: [20], cloud_cover_mid: [10], cloud_cover_high: [0], freezing_level_height: [1400] }, h) });
  const boite = () => { const m = {}; return { m, getItem: (k) => k in m ? m[k] : null, setItem: (k, x) => { m[k] = String(x); }, removeItem: (k) => { delete m[k]; } }; }, urls = [];
  const lire = (lieu, b, corps, t) => ME.reelle({ lieu, stockage: b, maintenant: () => t || heure, delai: 80, fetch: (u) => { urls.push(u); return corps ? Promise.resolve({ ok: true, json: () => Promise.resolve(corps) }) : Promise.reject(new Error('coupé')); } });
  const PARIS = { id: 'LFPG', nom: 'Paris', lat: 49.0097, lon: 2.5478, alt: 119, gamma: -0.33 }, MOSCOU = { id: 'UUEE', lat: 55.97, lon: 37.41, alt: 192, gamma: 24.97 }, NICE = { id: 'LFMN', lat: 43.66, lon: 7.21, alt: 4, gamma: 3.05 }, b = boite();
  const p = await lire(PARIS, b, rep()), u = new URL(urls[0]);
  check('la demande ne porte que la position publique de l’aéroport', u.hostname === 'api.open-meteo.com' && u.searchParams.get('latitude') === '49.01' && u.searchParams.get('longitude') === '2.55' && u.searchParams.get('elevation') === '119' && u.searchParams.get('timezone') === 'auto' && [...u.searchParams.keys()].length === 8, u.search.slice(0, 48));
  check('elle rend le lieu, son heure, le vent du quadrillage ; et un nom qui convient loin de chez nous', p.lieu === 'LFPG' && p.heure === 9.5 && p.decalage === 3600 && p.vent.de === 305 && p.fond === 'mistral' && p.nom === 'Grand vent', p.nom + ', ' + p.vent.de + '°');
  const m = await lire(MOSCOU, b, rep()), n = await lire(NICE, b, rep()); check('à Moscou, le quadrillage tourne de 25° : le vent aussi ; près de Nice, c’est bien le mistral', m.vent.de === 280 && n.nom === 'Mistral', m.vent.de + '°');
  urls.length = 0; const c = await lire(PARIS, b, rep({ temperature_2m: 30 }), heure + 1e6), h = await lire(PARIS, b, null, heure + 4e6);
  check('gardée une demi-heure, chaque aéroport à part ; hors ligne, la dernière connue', c.etat === 'cache' && c.temperature === 3.4 && urls.length === 1 && h.etat === 'ancienne' && h.lieu === 'LFPG', urls.length + ' demande');
  for (const id of ['AAAA', 'BBBB', 'CCCC', 'DDDD', 'EEEE']) await lire({ id, lat: 50, lon: 10, alt: 0, gamma: 5 }, b, rep()); const cles = Object.keys(b.m).filter((k) => k !== 'gggames-meteo-lieux');
  check('six aéroports en mémoire au plus, les derniers demandés', cles.length === 6 && !('gggames-meteo-LFPG' in b.m) && 'gggames-meteo-EEEE' in b.m && 'gggames-meteo-LFMN' in b.m, cles.map((k) => k.slice(14)).join(' '));
  const s = await lire({ id: 'ENTC', lat: 69.7, lon: 18.9, alt: 9, gamma: 11.5 }, boite(), null), e = await lire({ id: 'LGSR', lat: 36.4, lon: 25.5, alt: 39, gamma: 16.3 }, boite(), null), z = await lire(null, boite(), null), j = await lire({ id: 'LSZS', lat: 46.53, lon: 9.88, alt: 1707, gamma: 5 }, boite(), null);
  check('sans réseau ni souvenir, un temps de saison pour l’endroit', [s, e, z, j].every((q) => q.etat === 'defaut') && s.temperature < e.temperature - 8 && j.temperature < z.temperature - 8 && z.lieu === undefined && s.lieu === 'ENTC', 'le ' + new Date(heure).toISOString().slice(0, 10) + ' : Tromsø ' + s.temperature + ' °C, Nice ' + z.temperature + ' °C, Santorin ' + e.temperature + ' °C, Saint-Moritz ' + j.temperature + ' °C');
  urls.length = 0; await lire(null, boite(), rep()); check('sans lieu, la demande d’aujourd’hui, à l’octet près', urls[0] === ME._adresse && /latitude=43\.66&longitude=7\.21&/.test(urls[0]) && !/elevation|auto/.test(urls[0]));
  p.centre = { x: 0, z: 0, alt: 119, lat: 49 }; p.piste = { x: 0, z: 0, cap: 80 }; const T = ME.creer({ type: 'reelle', graine: 1, monde: campagne(119), options: p }); T.maj(1, { x: 0, y: 600, z: 0, temps: 1 });
  check('elle devient le ciel d’un vol, au-dessus de ce terrain', T.type === 'reelle' && T.nom === 'Grand vent' && Math.abs(T.temperature(119) - 3.4) < 0.01 && Math.abs(T.temperature(1400)) < 0.2 && T.monde.base > 119 && T.bulletin({}).source === ME.SOURCE.texte, T.bulletin({}).texte);
}

(async () => {
  if (process.argv[2] === '--empreintes') { console.log(empreintes()); return; }
  glissements(); chezNous(); surfaces(); cabine(); capAffiche();
  console.log('Le temps d’un aéroport'); terrainsHauts(); arrivees(); troisHeures(); passages(); ondes(); promenade(); changerDAvis();
  await vraieMeteo();
  console.log(failures ? '\n' + failures + ' échec(s).' : '\nTests de l’origine glissante et du ciel d’Europe OK. (' + f((Date.now() - T0) / 1000) + ' s)');
  process.exit(failures ? 1 : 0);
})();
