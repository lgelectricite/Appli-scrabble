/*
 * Tests de la navigation à bord (contrat § 5.7) : c.naviguer, c.portee et c.deplacer dans les cinq postes, la page NAV de la console, les caps
 * comptés depuis le nord. Sans écran ni données d’Europe : vrais postes, vrai THREE, vraie navigation.js, toiles et page factices, terrains inventés.
 *   node tests/test_cockpit_nav.js
 */
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
const O = require(path.join(ROOT, 'js/sim/outils.js')), THREE = require(path.join(ROOT, 'vendor/three.min.js'));
['avion-vol', 'avion-pilote', 'cockpit-cadrans', 'cockpit-amphibie'].forEach((n) => require(path.join(ROOT, 'js/sim', n + '.js')));
const C = require(path.join(ROOT, 'js/sim/cockpit.js')), NAV = require(path.join(ROOT, 'js/sim/navigation.js'));
const DOSSIER = path.join(ROOT, 'data/cockpits'), RAD = Math.PI / 180, ESP = '\u00a0';

let echecs = 0, controles = 0;
function check(n, c, e) { controles++; if (!c) echecs++; console.log((c ? '  OK  ' : '  FAIL ') + n + (e !== undefined && e !== '' ? (c ? '  [' + e + ']' : ' -> ' + e) : '')); }

/* ================================================================== toile factice : garde les textes et l’empreinte de tout ce qu’on y dessine */
let textes = [], places = [], traces = [], casses = [], appels = 0, empreinte = 0;
function note(t) { let h = empreinte; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); empreinte = h; appels++; }
const moyenne = (l, i) => l.reduce((s, q) => s + q[i], 0) / l.length;
const dit = (v) => typeof v === 'number' ? (Math.abs(v) < 1e-9 ? 0 : v).toFixed(2) : typeof v === 'string' ? v : '';
function toile() {
  let chemin = []; const etat = {}, degrade = { addColorStop: (t, k) => { if (!(t >= 0 && t <= 1)) casses.push('dégradé ' + t); if (typeof k !== 'string') casses.push('couleur ' + k); } };
  const ctx = new Proxy(etat, {
    set: (o, k, v) => { o[k] = v; if (typeof v !== 'object') note(String(k) + '=' + dit(v)); return true; },
    get: (o, k) => k in o ? o[k] : k === 'canvas' ? {} : (...a) => {
      if (k === 'beginPath') chemin = []; else if (k === 'moveTo' || k === 'lineTo') chemin.push([a[0], a[1]]);
      if (k === 'fill' && etat.fillStyle === '#ff6cf0' && (chemin.length === 4 || chemin.length === 8)) traces.push({ quoi: chemin.length === 4 ? 'losange' : 'etoile', x: moyenne(chemin, 0), y: moyenne(chemin, 1) });
      if (k === 'stroke' && chemin.length === 2 && /^#(ff86f0|ffffff|ff6cf0)$/.test(etat.strokeStyle)) traces.push({ quoi: etat.strokeStyle === '#ffffff' ? 'piste' + etat.lineWidth : etat.strokeStyle === '#ff6cf0' ? 'rose' + etat.lineWidth : chemin[0][0] === chemin[1][0] ? 'verticale' : 'horizontale', x: chemin[0][0], y: chemin[0][1], cap: Math.atan2(chemin[1][0] - chemin[0][0], chemin[0][1] - chemin[1][1]) / RAD });
      if (k === 'measureText') return { width: String(a[0]).length * 0.56 * parseFloat((/([\d.]+)px/.exec(etat.font || '') || [0, 13])[1]) };
      note(String(k) + a.map(dit).join(','));
      if (k === 'fillText') { textes.push(String(a[0])); places.push(a); if (/NaN|undefined|null|Infinity/.test(a[0])) casses.push(String(a[0])); if (/'/.test(a[0])) casses.push('apostrophe droite : ' + a[0]); }
      if (k !== 'drawImage' && a.some((v) => typeof v === 'number' && !isFinite(v))) casses.push(String(k) + '(' + a.join(',') + ')');
      if (/Gradient$/.test(String(k))) return degrade; if (k === 'createPattern') return { setTransform() {} }; if (k === 'getImageData' || k === 'createImageData') return { data: new Uint8ClampedArray((a[2] || a[0] || 1) * (a[3] || a[1] || 1) * 4) };
    }
  });
  return ctx;
}

/* ================================================================== page factice : juste ce que la console demande */
class Noeud {
  constructor(b) {
    this.balise = b; this.enfants = []; this.attributs = {}; this.oreilles = {}; this.className = ''; this.textContent = ''; this.width = this.height = 1; this.inert = false; this.parentNode = null; const s = this;
    this.style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; }, cssText: '' };
    this.classList = { add: (...l) => l.forEach((c) => this.classList.toggle(c, true)), remove: (...l) => l.forEach((c) => this.classList.toggle(c, false)), contains: (c) => s.className.split(' ').includes(c), toggle(c, v) { const l = s.className.split(' ').filter((x) => x && x !== c); if (v === undefined ? !this.contains(c) : v) l.push(c); s.className = l.join(' '); } };
  }
  getContext() { return this.cx || (this.cx = toile()); }
  appendChild(e) { this.enfants.push(e); e.parentNode = this; return e; }
  removeChild(e) { this.enfants.splice(this.enfants.indexOf(e), 1); e.parentNode = null; }
  setAttribute(k, v) { this.attributs[k] = String(v); }
  getAttribute(k) { return k in this.attributs ? this.attributs[k] : null; }
  addEventListener(t, f) { (this.oreilles[t] = this.oreilles[t] || []).push(f); }
  removeEventListener() {}
  contains(e) { return e === this || this.enfants.some((x) => x.contains(e)); }
  querySelector() { return new Noeud('span'); }
  set innerHTML(t) { this.enfants = []; }
  recoit(t, e) { (this.oreilles[t] || []).forEach((f) => f(Object.assign({ type: t, preventDefault() {}, stopPropagation() {} }, e))); }
}
global.document = { createElement: (b) => new Noeud(b), querySelector: () => null, head: new Noeud('head') };
global.Path2D = class { constructor(d) { if (/NaN|undefined/.test(d)) casses.push('dessin ' + d); } };
global.Image = class { set src(v) { this.width = this.height = 8; if (this.onload) this.onload(); } };
if (typeof global.addEventListener !== 'function') global.addEventListener = global.removeEventListener = () => {};
const K = require(path.join(ROOT, 'js/sim/avion-console.js')), METEO = require(path.join(ROOT, 'js/sim/avion-meteo.js'));

/* ================================================================== des terrains inventés, en mètres absolus : x vers l’est, z vers le SUD */
const X0 = -350000, Z0 = -690000, PISTES = {}, TERRAINS = {};
/* [ident, nom, lieu, x, z, altitude, pistes : [noms, cap, longueur, surface, pentes, décalage]] */
[['UNUN', 'Charles de Gaulle', 'Paris', 0, 0, 119, [['08L', '26R', 82, 3600, 'dur', [3, 3], -900], ['08R', '26L', 82, 2700, 'dur', [3, 3], 900]]],
  ['DEUX', 'Beauvais-Tillé', 'Beauvais', -30000, -22000, 109, [['12', '30', 122, 2430, 'dur', [3, 0], 0]]],
  ['TROI', 'La Ferté', 'La Ferté', 9000, 14000, 100, [['09', '27', 90, 480, 'herbe', [3, 3], 0]]],
  ['QUAT', 'Châlons-Vatry', 'Châlons', 52000, 16000, 180, [['10', '28', 100, 3860, 'dur', [3, 3], 0]]],
  ['LOIN', 'Aéroport de l’Île-d’Yeu', 'Île-d’Yeu', -330000, 260000, 20, [['04', '22', 40, 3200, 'dur', [3, 3], 0]]]
].forEach(([id, nom, lieu, x, z, y, l]) => {
  TERRAINS[id] = { id, nom, ville: lieu, x: X0 + x, z: Z0 + z, y, pistes: l.map((q) => id + '-' + q[0] + '-' + q[1]) };
  l.forEach(([n0, n1, cap, lg, surface, pentes, ecart]) => {
    const ux = Math.sin(cap * RAD), uz = -Math.cos(cap * RAD), cx = X0 + x - uz * ecart, cz = Z0 + z + ux * ecart, p = id + '-' + n0 + '-' + n1;
    PISTES[p] = { id: p, aero: id, terrain: id, noms: [n0, n1], a: { x: cx - ux * lg / 2, y, z: cz - uz * lg / 2 }, b: { x: cx + ux * lg / 2, y, z: cz + uz * lg / 2 }, cap, longueur: lg, largeur: 45, surface, pentes, portees: [45000, pentes[1] ? 45000 : 0] };
  });
});
const pistesDe = (A) => (typeof A === 'string' ? TERRAINS[A] : A).pistes.map((p) => PISTES[p]), loin = (a, x, z) => Math.hypot(a.x - x, a.z - z);
const BASE = {
  aeroport: (id) => TERRAINS[id] || null, piste: (id) => PISTES[id] || null, pistes: pistesDe, lieu: (A) => A.ville, titre: (A) => A.nom.includes(A.ville) ? A.nom : A.ville + ' ' + A.nom, sommet: () => 200,
  pres: (x, z, r, max) => Object.values(TERRAINS).map((a) => ({ a, d: loin(a, x, z) })).filter((e) => e.d < r).sort((a, b) => a.d - b.d).slice(0, max || 99),
  pistesPres: (x, z, r) => Object.values(TERRAINS).filter((a) => loin(a, x, z) < r).flatMap(pistesDe)
};
const lisRef = (r) => { const i = r.lastIndexOf('/'); return { piste: r.slice(0, i), sens: r.slice(i + 1) }; }, copie = (o) => JSON.parse(JSON.stringify(o));
/* devant le bout « ref », à d mètres, en approche : l’état de vol et l’option de c.naviguer, comme les donne le jeu */
function situation(id, ref, d, o) {
  o = o || {}; const { piste, sens } = lisRef(ref), q = PISTES[piste], s = q.noms[1] === sens ? 1 : 0, a = s ? q.b : q.a, z = s ? q.a : q.b, l = loin(a, z.x, z.z), ux = (z.x - a.x) / l, uz = (z.z - a.z) / l, X = a.x - ux * d - uz * (o.cote || 0), Z = a.z - uz * d + ux * (o.cote || 0), y = a.y + d * 0.0524 + 16 + (o.haut || 0);
  const org = o.origine || { x: Math.round(X / 4096) * 4096, z: Math.round(Z / 4096) * 4096 }, gros = /comete|zenith/.test(id), cap = Math.atan2(ux, -uz) / RAD, pas = Math.PI / 180;
  const e = { x: X - org.x, y, z: Z - org.z, vi: gros ? 75 : 45, vv: 77, vsol: 76, vz: -3, cap: (cap + 360) % 360, tangage: 2, roulis: 0, altitude: y, hauteur: y - a.y, regime: 0.5, gaz: 0.5, volets: 0, train: 1, auSol: false, carburant: 5000, vs: 40, g: 1, temps: 100, gouvernes: { aileron: 0, profondeur: 0, direction: 0 }, commandes: { train: true, volets: 0 }, n1: [0.5, 0.5], n1s: [0.5, 0.5], tours: 2300, nord: o.nord || 0 };
  e.ils = NAV.ils(q, s, { x: X, y, z: Z, avion: id }, {}); e.ils.id = ref; const bouts = [[-9000, -4000, 'Reims'], [0, 0, 'Axe de la piste ' + sens]].map((b, i) => ({ nom: b[2], genre: i ? 'axe' : 'route', x: a.x - ux * 12000 + b[0], z: a.z - uz * 12000 + b[1], alt: 900, dist: 20000 * (i + 1), temps: 200 * (i + 1) }));
  const local = (p) => Object.assign(copie(p), { a: { x: p.a.x - org.x, y: p.a.y, z: p.a.z - org.z }, b: { x: p.b.x - org.x, y: p.b.y, z: p.b.z - org.z } });
  return { e, org, n: { origine: org, base: BASE, pistes: BASE.pistesPres(X, Z, 60000).map(local), points: bouts, k: 1, suivant: { i: 1, nom: bouts[1].nom, dist: loin(bouts[1], X, Z), ete: 60, reste: 14000, arrivee: 300, carburant: 4000 }, ils: ref, depart: { id: 'LOIN', nom: 'Aéroport de l’Île-d’Yeu', piste: 'LOIN-04-22', sens: '22' }, destination: { piste, sens }, heure: 14.5 }, pas };
}

const binaire = (f) => { const b = fs.readFileSync(path.join(DOSSIER, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
global.createImageBitmap = (b, op) => Promise.resolve({ width: op && op.resizeWidth || 8, height: op && op.resizeHeight || 8, close() {} });
const monter = (id, unites, monde) => C.creer(id, { THREE, monde: Object.assign({ nuit: 0, uniformes: { uPluie: { value: 0 }, uTemps: { value: 0 } } }, monde), lire: (f) => Promise.resolve(binaire(f)), qualite: 'eco', unites });
/* n images du poste, l’avion descend un peu et revient à son point de départ, pour que tout se redessine : les textes écrits, l’empreinte du dessin */
function images(c, e, n) {
  textes = []; traces = []; empreinte = 0; appels = 0; n = n || 60;
  for (let i = n - 1; i >= 0; i--) c.maj(Object.assign({}, e, { altitude: e.altitude + 7 * i, y: e.y + 7 * i, cap: (e.cap + 1.3 * i) % 360, roulis: 0.4 * i, tangage: 2 + 0.1 * i, vi: e.vi + 0.3 * i, carburant: e.carburant + 9 * i, x: e.x + 40 * i, z: e.z - 60 * i }), null, 0.1, null, null);
  return { textes: textes.slice(), empreinte, appels };
}
const a = (r, m) => r.textes.some((t) => m instanceof RegExp ? m.test(t) : t.includes(m));

(async () => {
  console.log('— Les cinq postes : rien ne change sans c.naviguer');
  const AVIONS = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'], FREQ = NAV.frequence('UNUN-08L-26R', '26R', BASE);
  for (const id of AVIONS) {
    const q = situation(id, 'UNUN-08L-26R/26R', 9000, { cote: 60 }), nu = Object.assign({}, q.e, { ils: { actif: q.e.ils.actif, loc: q.e.ils.loc, pente: q.e.ils.pente, distance: q.e.ils.distance } });
    const c0 = await monter(id); images(c0, nu); c0.detruire();          /* les fonds de cadran se gardent d’un poste à l’autre : le premier les peint */
    const c1 = await monter(id), c2 = await monter(id), c3 = await monter(id), r1 = images(c1, nu), r2 = images(c2, q.e); delete nu.nord; const r3 = images(c3, nu);
    check(id + ' : un ILS nommé, sans navigation, se dessine comme avant', r1.appels > 5000 && r1.appels === r2.appels && r1.empreinte === r2.empreinte, r1.appels + ' ordres');
    check(id + ' : sans etat.nord, le nord du quadrillage', r3.empreinte === r1.empreinte);
    /* la même image, une fois la navigation donnée puis retirée */
    c2.naviguer(q.n); const avec = images(c2, q.e); c2.naviguer(null); images(c2, q.e); c1.naviguer({}); images(c1, nu); c1.naviguer(null); images(c1, nu); const n1 = images(c1, nu), n2 = images(c2, q.e);
    check(id + ' : la navigation éteinte rend le poste d’avant', !n2.textes.some((t) => /26R/.test(t)) && n1.appels === n2.appels, n1.appels + ' et ' + n2.appels);
    check(id + ' : l’ILS réglé, par son nom et sa fréquence', a(avec, '26R') && (a(avec, FREQ) || a(avec, FREQ.replace(',', '.'))), FREQ);
    [c1, c2, c3].forEach((c) => c.detruire());
  }

  console.log('— La carte du poste');
  for (const id of ['comete', 'zenith', 'pelican']) {
    const q = situation(id, 'UNUN-08L-26R/26R', 9000, { cote: 60, nord: -3.4 }), avant = JSON.stringify([q.n.points, q.n.pistes, q.n.destination]), c = await monter(id); c.naviguer(q.n); const r = images(c, q.e);
    check(id + ' : le prochain point, l’aéroport, la distance de l’ILS', a(r, /axe.* 26R/i) && a(r, /paris|charles de gaulle/i) && a(r, /^9,\d/), [...new Set(r.textes.filter((t) => /axe|paris|^9,\d/i.test(t)))].slice(0, 5).join(' | '));
    check(id + ' : rien de ce que donne le jeu n’est modifié', JSON.stringify([q.n.points, q.n.pistes, q.n.destination]) === avant);
    /* l’échelle : le doigt fait le tour des cinq, puis la carte choisit de nouveau */
    const vues = []; for (let i = 0; i < 7; i++) { c.appuyer('nd.portee'); images(c, q.e, 12); vues.push(c.X.portee); }
    check(id + ' : un doigt change l’échelle, puis elle redevient automatique', new Set(vues.slice(0, 5)).size >= 4 && vues[6] === vues[0] || new Set(vues).size >= 5, vues.map((v) => Math.round(v)).join(' '));
    /* un doigt posé au milieu de l’écran de navigation, depuis l’œil du pilote */
    const m = c.meta.ecrans.find((x) => x.nom === 'nd').m, oeil = new THREE.Vector3(c.oeil.x, c.oeil.y, c.oeil.z), vise = () => c.toucher(new THREE.Ray(oeil.clone(), new THREE.Vector3(m[3], m[7], m[11]).sub(oeil).normalize()));
    c.groupe.updateMatrixWorld(true); const touche = vise(); c.naviguer(null); const eteinte = vise(); c.naviguer(q.n); check(id + ' : le doigt trouve l’écran, seulement quand il y a une carte', touche === 'nd.portee' && eteinte !== 'nd.portee', touche + ', puis ' + eteinte);
    c.portee(2); images(c, q.e, 12); const large = c.X.portee; c.unites('aviation'); images(c, q.e, 12); const milles = c.X.portee; c.unites('metrique'); images(c, q.e, 12);
    check(id + ' : l’échelle choisie reste choisie d’une unité à l’autre', c.X.portee === large && milles > 0, Math.round(large) + ', ' + Math.round(milles)); c.detruire();
  }
  {
    /* le monde glisse : tout se redessine au même endroit, dès l’image suivante */
    const q = situation('comete', 'UNUN-08L-26R/26R', 14000, { cote: 900 }), fixe = await monter('comete'), mobile = await monter('comete'); fixe.naviguer(q.n); const n2 = Object.assign({}, q.n, { origine: { x: q.org.x, z: q.org.z }, pistes: copie(q.n.pistes) }), e2 = Object.assign({}, q.e); mobile.naviguer(n2);
    images(fixe, q.e); images(mobile, e2); const dx = 8192, dz = -4096; n2.origine.x += dx; n2.origine.z += dz; n2.pistes.forEach((p) => { p.a.x -= dx; p.a.z -= dz; p.b.x -= dx; p.b.z -= dz; }); e2.x -= dx; e2.z -= dz; mobile.deplacer(dx, dz);
    const r1 = images(fixe, q.e), r2 = images(mobile, e2); check('l’origine glisse, la carte ne bouge pas', r1.appels === r2.appels && r1.empreinte === r2.empreinte, r1.appels + ' ordres, ' + r2.appels); fixe.detruire(); mobile.detruire();
  }

  console.log('— Données incomplètes');
  for (const id of ['comete', 'cigale', 'pelican']) {
    const q = situation(id, 'UNUN-08L-26R/26R', 9000), c = await monter(id), rate = []; casses = [];
    const cas = { rien: {}, 'route vide': { points: [] }, 'sans origine': Object.assign({}, q.n, { origine: undefined }), 'sans base': Object.assign({}, q.n, { base: undefined }), 'sans pistes': Object.assign({}, q.n, { pistes: undefined, terrains: undefined }), 'rang au-delà du dernier': Object.assign({}, q.n, { k: 99 }), 'rang négatif': Object.assign({}, q.n, { k: -1 }), 'ILS inconnu': Object.assign({}, q.n, { ils: 'RIEN-01-19/19' }), 'arrivée par son nom': Object.assign({}, q.n, { destination: { id: 'UNUN', nom: 'Paris' } }), 'arrivée inconnue': Object.assign({}, q.n, { destination: { piste: 'RIEN-01-19', sens: '01' } }), 'sans suivant ni arrivée': { origine: q.org, points: q.n.points, k: 0 }, 'points sans nom': Object.assign({}, q.n, { points: q.n.points.map((p) => ({ x: p.x, z: p.z })), suivant: null }), 'nom interminable': Object.assign({}, q.n, { suivant: { nom: 'Saint-Remy-en-Bouzemont-Saint-Genest-et-Isson', dist: 1234567, ete: 90000 } }) };
    for (const n in cas) { try { c.naviguer(cas[n]); images(c, q.e, 25); c.naviguer(cas[n]); images(c, Object.assign({}, q.e, { ils: null }), 25); } catch (x) { rate.push(n + ' : ' + x.message); } }
    check(id + ' : ' + Object.keys(cas).length + ' états incomplets, aucune erreur, aucun texte cassé', !rate.length && !casses.length, rate.concat(casses.slice(0, 4)).join(' ; ')); c.detruire();
  }

  console.log('— Ce que disent les aiguilles');
  {
    const q = situation('cigale', 'UNUN-08L-26R/26R', 9000, { cote: 100 }), c = await monter('cigale'); c.naviguer(q.n); const recu = images(c, q.e), e2 = Object.assign({}, q.e, { ils: Object.assign({}, q.e.ils, { glisse: false }) }), e3 = Object.assign({}, q.e, { ils: Object.assign({}, q.e.ils, { actif: false }) }), sansPlan = images(c, e2), rien = images(c, e3);
    check('cigale : la distance, et rien d’alarmant quand le signal est là', a(recu, /9,1|9,0/) && !a(recu, 'PAS REÇU'), recu.textes.filter((t) => /^\d+,\d$/.test(t)).slice(0, 2).join(' '));
    check('cigale : hors de portée, « pas reçu » en toutes lettres', a(rien, 'PAS REÇU')); check('cigale : la pente pas encore reçue ne se dessine pas comme reçue', sansPlan.empreinte !== recu.empreinte); c.detruire();
    const g = situation('comete', 'QUAT-10-28/28', 7000, { nord: -3.4 }), c2 = await monter('comete'); c2.naviguer(g.n); images(c2, g.e); const lu = Math.round(c2.X.cap === undefined ? NaN : c2.X.cap);
    check('le cap affiché est celui du quadrillage plus le nord', lu === Math.round(((g.e.cap - 3.4) % 360 + 360) % 360), Math.round(g.e.cap) + '° → ' + lu + '°'); c2.detruire();
  }

  for (const id of AVIONS) {
    /* à droite de l’axe et trop haut, puis à gauche et trop bas : l’aiguille montre où est l’axe, pas où est l’avion */
    const c = await monter(id), [d, g] = [[60, 40], [-60, -40]].map(([cote, haut]) => { const q = situation(id, 'UNUN-08L-26R/26R', 9000, { cote, haut }); c.naviguer(q.n); images(c, q.e); const u = traces.filter((t) => /losange|verticale|horizontale/.test(t.quoi)); return { l: u.filter((t) => t.quoi === 'verticale' || t.quoi === 'losange' && t.y === 400).pop(), p: u.filter((t) => t.quoi === 'horizontale' || t.quoi === 'losange' && t.x === 498).pop() }; });
    check(id + ' : à droite et trop haut, l’axe est à gauche et la pente en dessous', !!(d.l && g.l && d.p && g.p) && d.l.x < g.l.x - 8 && d.p.y > g.p.y + 8, [d.l, g.l, d.p, g.p].every(Boolean) && [d.l.x, g.l.x, d.p.y, g.p.y].map(Math.round).join(' ')); c.detruire();
  }
  for (const nord of [0, 10]) {
    /* la carte tourne avec l’avion, d’après le quadrillage ; la tablette, le vent et le cap du pilote suivent le nord affiché */
    const q = situation('comete', 'UNUN-08L-26R/26R', 9000, { nord }), c = await monter('comete'), X = q.e.x + q.org.x, Z = q.e.z + q.org.z, est = { origine: q.org, points: [{ nom: 'Est', x: X + 9000, z: Z }], k: 0 }, vers = (cap) => { c.naviguer(est); images(c, Object.assign({}, q.e, { cap, ils: null })); const e = traces.filter((t) => t.quoi === 'etoile').pop() || {}; return [Math.round(e.x - 320), Math.round(418 - e.y)]; };
    const n = vers(0), l = 9000 * 300 / c.X.portee, e = vers(90), pres = (u, v) => Math.abs(u[0] - v[0]) < 9 && Math.abs(u[1] - v[1]) < 9; check('nord ' + nord + '° : cap au nord, un point à l’est est à droite ; cap à l’est, il est devant', pres(n, [l, 0]) && pres(e, [0, l]), n.join(',') + ' puis ' + e.join(','));
    c.naviguer(q.n); images(c, q.e); const p = traces.filter((t) => t.quoi === 'piste9').pop(); check('nord ' + nord + '° : la piste de la tablette est tracée à son cap affiché', !!p && Math.abs(((p.cap - 82 - nord) % 180 + 270) % 180 - 90) < 0.6, p && p.cap.toFixed(1));
    c.maj(Object.assign({}, q.e, { vent: { de: 230, force: 6 } }), null, 0.1, { etat: { engage: true, lateral: 'CAP', vertical: '', manette: '', cap: 262 } }, null); check('nord ' + nord + '° : le vent donné et le cap demandé au pilote', c.X.ventDe === 230 + nord && c.X.pa.cap === 262 + nord, c.X.ventDe + ', ' + c.X.pa.cap); c.detruire();
    const m = await monter('comete', 'metrique', { vent: (x, y, z, t, s) => { s = s || {}; s.x = 6 * Math.sin(50 * RAD); s.y = 0; s.z = -6 * Math.cos(50 * RAD); return s; } }); images(m, q.e); check('nord ' + nord + '° : le vent mesuré', Math.abs(m.X.ventDe - 230 - nord) < 0.5, m.X.ventDe.toFixed(1)); m.detruire();
  }
  {
    /* passé l’entrée de l’axe, le prochain point est la piste ; avant, son nom, sa distance et l’heure d’y être */
    const loinDe = situation('comete', 'UNUN-08L-26R/26R', 21000), pres = situation('comete', 'UNUN-08L-26R/26R', 7000), c = await monter('comete'); c.naviguer(loinDe.n); images(c, loinDe.e); const u = [c.X.nav.nom, c.X.nav.tDist, c.X.nav.tHeure].join(' '); c.naviguer(pres.n); images(c, pres.e); const v = [c.X.nav.nom, c.X.nav.tDist].join(' ');
    check('avant l’axe, le point, sa distance, son heure ; après, la piste', u === 'AXE 26R 9,0 km 14:31' && /^PISTE 26R 7,\d km$/.test(v), u + ' → ' + v);
    /* l’axe de l’ILS part du seuil et passe par l’avion, et ce qui n’est connu que de la base se place au même endroit */
    const axe = () => { const l = traces.filter((t) => t.quoi === 'rose3').pop(); return l && [l.x, l.y, l.cap].map((k) => +k.toFixed(1)); }, w = axe(); check('l’axe de l’ILS va du seuil vers l’avion', !!w && w[1] < 400 && Math.abs(w[2] - Math.atan2(320 - w[0], w[1] - 418) / RAD) % 360 < 2, String(w));
    c.naviguer(Object.assign({}, pres.n, { pistes: [] })); images(c, pres.e); check('une piste connue de la seule base est au même endroit', String(axe()) === String(w) && /^PISTE 26R 7,\d km$/.test([c.X.nav.nom, c.X.nav.tDist].join(' ')), axe() + ' ; ' + c.X.nav.tDist);
    /* la pente pas encore reçue : pas de losange de pente, celui de l’axe reste ; la fréquence s’affiche aussi à la radio, et seulement quand un ILS est choisi */
    const losanges = (ils) => { images(c, Object.assign({}, pres.e, { ils: Object.assign({}, pres.e.ils, ils) })); return [traces.some((t) => t.quoi === 'losange' && t.y === 400), traces.some((t) => t.quoi === 'losange' && t.x === 498)].join(); };
    check('écran de vol : la pente ne se dessine que reçue', losanges({}) === 'true,true' && losanges({ glisse: false }) === 'true,false' && losanges({ planRecu: false }) === 'true,false'); const f = c.X.radio[2]; c.naviguer(null); images(c, pres.e, 6); check('la radio montre la fréquence de l’ILS choisi', f === FREQ && c.X.radio[2] !== FREQ, f + ', puis ' + c.X.radio[2]); c.detruire();
  }
  for (const [u, k, attendu] of [['metrique', 1000, '20 160 320 20'], ['aviation', 1852, '10 80 160 10']]) {
    /* l’échelle : 20 à 320 km, ou 10 à 160 milles, assez grande pour le prochain point ; choisie au doigt elle ne bouge plus, cinq appuis plus tard elle suit de nouveau */
    const q = situation('comete', 'UNUN-08L-26R/26R', 21000), X = q.e.x + q.org.x, Z = q.e.z + q.org.z, c = await monter('comete', u), avant = c.X.portee, e = Object.assign({}, q.e, { ils: null });
    const terrains = (d) => [['PETI', 0, 217], ['GROS', 2, 282], ['MOYE', 1, 322]].map(([id, genre, b]) => ({ id, nom: id, ville: '', genre, x: X + d * 1000 * Math.sin(b * RAD), z: Z - d * 1000 * Math.cos(b * RAD) })), a = (km, d) => { c.naviguer({ origine: q.org, points: [{ nom: 'Loin', x: X - km * 1000, z: Z }], k: 0, base: BASE, pistes: [], terrains: terrains(d || 900) }); const l = images(c, e, 8).textes; return d ? ['PETI', 'MOYE', 'GROS'].filter((t) => l.includes(t)).join(' ') : Math.round(c.X.portee / k); };
    const r = [12, 120, 290, 12].map((km) => a(km)).join(' '); check(u + ' : l’échelle suit la distance du prochain point', r === attendu, r);
    const v = [a(25, 20), a(120, 80), a(290, 160)].join(', '); check(u + ' : les petits terrains de près, seuls les grands sur une carte à grande distance', v === 'PETI MOYE GROS, MOYE GROS, GROS', v); a(12); const l = []; for (let i = 0; i < 5; i++) { l.push(a(12)); c.appuyer('nd.portee'); if (!i) l.push(a(290)); } l.push(a(290));
    check(u + ' : choisie, elle ne bouge plus ; au cinquième appui, elle suit de nouveau', l.join(' ') === (u === 'metrique' ? '20 40 40 80 160 320 320' : '10 20 20 40 80 160 160') && a(100) === (u === 'metrique' ? 160 : 80), l.join(' ')); c.portee(3); c.naviguer(null); images(c, e, 6); check(u + ' : sans carte, l’échelle d’avant', c.X.portee === avant, avant / k + ''); c.detruire();
  }

  /* ================================================================== la console */
  console.log('— Console : page NAV');
  const MOTS = [], fauxPilote = () => { const P = { etat: { engage: false, lateral: '', vertical: '', manette: '', arme: [] }, modes: { route: null, approche: null, cap: null, altitude: null, vz: null, vitesse: null }, refus: null, debraye: null, alerte: null, recu: [], engager(v) { P.recus = (P.recus || 0) + 1; if (v && P.non) { P.refus = P.non; return false; } P.refus = null; P.etat.engage = !!v; return !!v; }, mode(m) { P.recu.push(m); P.refus = null; Object.assign(P.modes, m); }, remise: () => false }; return P; };
  function console1(o) {
    o = o || {}; const cadre = new Noeud('div'), l = o.l || 667, h = o.h || 375, id = o.avion || 'comete', q = situation(id, 'UNUN-08L-26R/26R', 9000, { nord: o.nord }), P = fauxPilote(), J = { q, P, mots: [], choisis: [], vers: [], choix: null, dest: o.dest === undefined ? { piste: 'LOIN-04-22', sens: '22' } : o.dest, sui: o.sui === undefined ? { i: 0, nom: 'Reims', dist: 54600, ete: 372, reste: 412000, arrivee: 2700, carburant: 4512 } : o.sui };
    const nav = o.nav === undefined ? { plan: () => null, piste: () => J.choix, base: BASE, pistes: () => q.n.pistes, choisi: () => J.choix || (J.dest ? J.dest.piste + '/' + J.dest.sens : null), choisir: (r) => { if (r && !q.n.pistes.some((p) => p.id === lisRef(r).piste)) return false; J.choix = r; J.choisis.push(r); return true; }, approcher: (r) => { J.vers.push(r); if (o.refus) return o.refus; J.dest = lisRef(r); J.choix = null; P.mode({ route: {}, vitesse: 'auto' }); return true; }, suivre: () => { J.vers.push('route'); P.mode({ route: {} }); return true; }, suivi: () => J.sui, arrivee: () => J.dest, carte: () => J.vers.push('carte'), heure: () => 14.5, vent: () => o.vent || null } : o.nav;
    J.k = K.creer({ ecran: { el: cadre, l, h, marges: { h: 0, d: 0, b: 0, g: 0 }, point: (e, s) => { s = s || {}; s.x = e.clientX || 0; s.y = e.clientY || 0; return s; } }, avion: id, pilote: P, meteo: o.meteo, unites: o.unites || 'metrique', reglages: { assistance: 'assiste', unites: o.unites || 'metrique', gaucher: !!o.gaucher }, surMot: (t) => { J.mots.push(t); MOTS.push(t); }, consignes: {}, navigation: nav });
    J.boutons = () => { const r = []; (function voir(e) { if (e.balise === 'button' && /sk-t\b/.test(e.className)) r.push(e); e.enfants.forEach(voir); })(cadre); return r; };
    J.b = (n) => J.boutons().find((b) => (b.getAttribute('aria-label') || '').startsWith(n)); J.maj = (s) => { textes = []; places = []; for (let i = 0; i < (s || 0.3) * 20; i++) J.k.maj(q.e, 0.05); return textes.slice(); };
    /* un vrai doigt : il se pose, se lève, puis le navigateur envoie un clic au bouton qui se trouve alors à cet endroit, quel qu’il soit ; rend ce bouton */
    J.doigt = (n) => {
      const cotes = (b) => ['left', 'top', 'width', 'height'].map((k) => parseFloat(b.style[k])), b = J.b(n), [g, h, l, t] = cotes(b), x = g + l / 2, y = h + t / 2, e = { pointerId: 1, clientX: 5, clientY: 5 }, heure = Date.now, ici = heure();
      Date.now = () => ici; b.recoit('pointerdown', e); b.recoit('pointerup', e); const la = J.boutons().find((q) => { const [u, v, w, z] = cotes(q); return x > u && x < u + w && y > v && y < v + z; }); la.recoit('click', { detail: 1 }); Date.now = heure; J.maj(); return la.getAttribute('aria-label');
    };
    J.presse = (n) => { const b = J.b(n); if (!b) throw new Error('pas de bouton « ' + n + ' »'); b.recoit('click'); return J.maj(); };
    return J;
  }
  check('toujours sept panneaux', K.PANNEAUX.length === 7, K.PANNEAUX.join(', '));
  for (const [n, nav] of [['sans navigation', null], ['avec la route et la piste de la Côte d’Azur', { plan: () => null, piste: () => null }]]) { const J = console1({ nav }); J.k.ouvrir('pilote', 'nav'); J.maj(); check(n + ' : le panneau du pilote d’avant, sans touche NAV', !J.b('Navigation') && !!J.b('Cap choisi') && !J.b('Se poser ici'), J.boutons().length + ' boutons'); J.k.detruire(); }
  {
    const J = console1(); J.k.ouvrir('pilote'); J.maj(); check('la touche NAV ouvre la page, PILOTE AUTO en revient', !!J.b('Navigation') && !!J.b('Cap choisi')); J.presse('Navigation'); check('plus de fenêtre de cap sur la page NAV', !J.b('Cap choisi') && !!J.b('Se poser ici')); J.presse('Retour au pilote'); check('et la revoilà', !!J.b('Cap choisi'));
    J.k.ouvrir(null); J.k.ouvrir('pilote', 'nav'); let t = J.maj(1); check('ouvrir(pilote, nav) y va tout droit', !!J.b('Se poser ici')); J.k.ouvrir(null); J.k.ouvrir('pilote'); J.maj(); check('rouvrir le pilote montre d’abord ses fenêtres', !!J.b('Cap choisi')); J.k.montrer('_nav.poser'); J.maj(); check('montrer une commande de la page NAV ouvre la page', !!J.b('Se poser ici'));
    J.presse('Retour au pilote'); let sous = J.doigt('Navigation'); check('au doigt, NAV ouvre la page pour de bon, même si son clic tombe sur PILOTE AUTO', /^Retour/.test(sous) && !!J.b('Se poser ici'), sous); sous = J.doigt('Retour au pilote'); check('au doigt, PILOTE AUTO en revient pour de bon', /^Navigation/.test(sous) && !!J.b('Cap choisi'), sous); J.k.ouvrir('pilote', 'nav'); t = J.maj(1);
    check('le prochain point, sa distance et son temps', t.some((x) => /Reims/.test(x)) && t.some((x) => x === '55' + ESP + 'km · 6' + ESP + 'min'), t.filter((x) => /km/.test(x)).join(' | '));
    check('l’arrivée : où, à quelle distance, à quelle heure', t.some((x) => /Île-d’Yeu/.test(x)) && t.some((x) => x === '412' + ESP + 'km · 15:15')); check('le carburant à l’arrivée', t.some((x) => /^4.510.kg$/.test(x)), t.filter((x) => /kg/.test(x)).join());
    check('l’arrivée est loin : on le dit', t.some((x) => x === 'trop loin') && t.some((x) => x === 'ILS 22 · ' + NAV.frequence('LOIN-04-22', '22', BASE)), t.filter((x) => /ILS/.test(x)).join());
    /* les flèches : du plus proche au plus lointain, puis l’arrivée prévue ; ni la piste trop courte, ni le bout sans axe */
    for (let i = 0; i < 4; i++) J.presse('Aéroport suivant'); check('les flèches font le tour des aéroports où cet avion se pose, la piste d’en face d’abord', J.choisis.join() === 'UNUN-08L-26R/26R,QUAT-10-28/10,DEUX-12-30/12,', J.choisis.join(' → ') + 'l’arrivée prévue');
    J.presse('Aéroport précédent'); check('et reviennent sur leurs pas', J.choisis[4] === 'DEUX-12-30/12', J.choisis[4]); J.choix = 'UNUN-08L-26R/26R'; J.choisis = []; t = J.maj(); check('signal reçu, en vert et en toutes lettres', t.includes('signal reçu') && t.includes('ILS 26R · ' + FREQ) && t.some((x) => /^9,\d.km$/.test(x)), t.filter((x) => /ILS|km$/.test(x)).join(' | '));
    for (let i = 0; i < 4; i++) J.presse('Autre piste'); check('AUTRE PISTE fait le tour des quatre bouts', new Set(J.choisis).size === 4 && J.choisis.every((r) => /^UNUN/.test(r)) && J.choisis[3] === 'UNUN-08L-26R/26R', J.choisis.join(' '));
    J.presse('Paris Charles de Gaulle'); check('toucher l’écran explique', /^Signal reçu/.test(J.mots[J.mots.length - 1]), J.mots[J.mots.length - 1]);
    J.presse('Se poser ici'); check('SE POSER ICI : la destination, et le pilote engagé', J.vers.join() === 'UNUN-08L-26R/26R' && J.P.etat.engage && J.mots[J.mots.length - 1] === 'Destination' + ESP + ': Paris, piste 26R.', J.mots[J.mots.length - 1]); check('la touche s’allume', J.b('Se poser ici').getAttribute('aria-pressed') === 'true' && J.b('Suivre la route').getAttribute('aria-pressed') === 'true');
    J.presse('Suivre la route'); check('déjà suivie : on ne la coupe pas', J.P.etat.engage && !!J.P.modes.route && J.vers.length === 1, J.mots[J.mots.length - 1]); J.P.etat.engage = false; J.maj(); J.presse('Suivre la route'); check('SUIVRE LA ROUTE engage le pilote', J.vers[1] === 'route' && J.P.etat.engage); J.presse('Ouvrir la carte'); check('CARTE', J.vers[2] === 'carte'); J.k.detruire();
  }
  {
    /* une ville au nom sans fin : cinquante signes au plus, jamais un mot coupé */
    const lieu = BASE.lieu, dits = []; for (const n of ['Castellón de la Plana de la Mar', 'Donaudampfschifffahrtshafenstadt']) { BASE.lieu = () => n; const J = console1({ dest: null }); J.k.ouvrir('pilote', 'nav'); J.choix = 'UNUN-08L-26R/26R'; J.maj(); J.presse('Se poser ici'); J.presse('Se poser ici'); dits.push(J.mots.join(' ')); J.k.detruire(); } BASE.lieu = lieu;
    check('un nom de ville sans fin s’arrête à un mot entier, ou laisse la place au code', dits[0] === ['Destination', 'C’est prévu'].map((d) => d + ESP + ': Castellón de la Plana, piste 26R.').join(' ') && dits[1] === ['Destination', 'C’est prévu'].map((d) => d + ESP + ': UNUN, piste 26R.').join(' '), dits.join(' | '));
  }
  {
    /* le jeu ne donne ni approcher ni suivre : la console demande elle-même au pilote */
    const points = [{ x: 0, z: 0 }, { x: 9000, z: 0 }], base = { base: BASE, pistes: () => situation('comete', 'UNUN-08L-26R/26R', 9000).n.pistes, choisi: () => 'UNUN-08L-26R/26R' };
    const J = console1({ dest: null, nav: Object.assign({ plan: () => ({ points, k: 1 }) }, base) }); J.k.ouvrir('pilote', 'nav'); J.maj(); J.presse('Se poser ici'); check('sans approcher : l’approche est demandée au pilote', J.P.recu[0].approche === 'UNUN-08L-26R/26R' && J.P.recu[0].vitesse === 'auto' && J.P.etat.engage); check('sans carte : pas de touche', !J.b('Ouvrir la carte') && J.boutons().length === 8);
    J.P.recu = []; J.presse('Suivre la route'); check('sans suivre : la route, avec ses altitudes et ses vitesses', J.P.recu.length === 1 && J.P.recu[0].route.points === points && J.P.recu[0].altitude === null && J.P.recu[0].vz === null && J.P.recu[0].vitesse === 'auto');
    J.k.regler({ unites: 'aviation' }); J.maj(); check('changer d’unité laisse la page ouverte', !!J.b('Se poser ici')); J.presse('Retour au pilote'); let t = J.maj(); J.q.e.altitude += 1; J.k.regler({ unites: 'metrique' }); t = J.maj(); check('la page du pilote dit aussi l’ILS réglé', t.some((x) => /^ILS 26R · .*9,0.km$/.test(x)), t.filter((x) => /^ILS/.test(x)).join()); J.k.detruire();
    const V = console1({ dest: null, vent: { de: 82, force: 9 } }); V.k.ouvrir('pilote', 'nav'); V.q.e.ils = null; V.maj(); V.presse('Aéroport suivant'); check('la flèche choisit la piste face au vent', /08[LR]$/.test(V.choisis[0]), V.choisis[0]);
    V.choix = 'UNUN-08L-26R/26R'; V.maj(); V.presse('Se poser ici'); check('s’y poser vent arrière : on y va, mais on prévient', V.vers.join() === 'UNUN-08L-26R/26R' && V.P.etat.engage && /^Vent arrière/.test(V.mots[V.mots.length - 1]), V.mots[V.mots.length - 1]); V.k.detruire();
    /* tout ce qu’un doigt peut demander sans effet est expliqué */
    const L = console1(), fin = () => L.mots[L.mots.length - 1]; L.k.ouvrir('pilote', 'nav'); L.maj(); L.presse('Aéroport de l’Île-d’Yeu'); check('trop loin : à quelle distance on le recevra', /46.km/.test(fin()), fin()); L.presse('Autre piste'); check('trop loin pour changer de piste : c’est sur la carte', /carte/.test(fin()), fin());
    L.choix = 'UNUN-08L-26R/08L'; L.maj(); L.presse('Paris Charles de Gaulle'); check('pas en face : quoi faire', /^Mettez-vous face/.test(fin()), fin()); L.choix = 'DEUX-12-30/12'; L.maj(); L.presse('Autre piste'); check('un seul bout possible', /^Pas d’autre piste/.test(fin()), fin()); L.k.detruire();
    const D = console1({ dest: null, nav: { base: BASE, pistes: () => [], choisi: () => null, choisir: () => false } }); D.q.e.ils = null; D.k.ouvrir('pilote', 'nav'); let v = D.maj(); check('aucune piste alentour : on le dit', v.some((x) => /^Aucune piste/.test(x))); D.presse('Aéroport suivant'); D.presse('Se poser ici'); check('et les touches aussi', D.mots.length === 2 && D.mots.every((x) => /^Aucune piste/.test(x)) && !D.P.etat.engage, D.mots[0]); D.k.detruire();
    const E = console1({ dest: null, nav: { base: BASE, pistes: () => situation('comete', 'UNUN-08L-26R/26R', 9000).n.pistes, choisi: () => null, choisir: () => false } }); E.q.e.ils = null; E.k.ouvrir('pilote', 'nav'); E.maj(); E.presse('Aéroport suivant'); check('le jeu refuse une piste : on le dit', /trop loin/.test(E.mots[0]), E.mots[0]); E.k.detruire();
  }
  {
    const J = console1({ dest: null, sui: null, avion: 'cigale' }); J.q.e.ils = null; J.k.ouvrir('pilote', 'nav'); let t = J.maj(); check('sans route : quoi faire, en clair', t.includes('Pas de route') && t.some((x) => /CARTE/.test(x)), t.filter((x) => /CARTE/.test(x))[0]); check('rien n’est réglé : la piste la plus proche est proposée', t.some((x) => /à régler|pour régler/.test(x)) && !J.choisis.length); J.presse('Paris Charles de Gaulle'); check('un doigt sur l’écran la règle', /^UNUN/.test(J.choisis[0]), J.choisis[0]);
    for (let i = 0; i < 4; i++) J.presse('Aéroport suivant'); check('la Cigale, elle, se pose aussi sur l’herbe courte', J.choisis.some((r) => /^TROI/.test(r)), J.choisis.join(' → ')); J.presse('Suivre la route'); check('pas de route à suivre : on le dit, le pilote reste coupé', !J.P.etat.engage && /carte/.test(J.mots[J.mots.length - 1]), J.mots[J.mots.length - 1]); J.k.detruire();
    const R = console1({ refus: 'Trop haut pour cette piste' }); R.k.ouvrir('pilote', 'nav'); R.choix = 'UNUN-08L-26R/26R'; R.maj(); R.presse('Se poser ici'); check('un refus du jeu est montré tel quel', !R.P.etat.engage && R.mots[0] === 'Trop haut pour cette piste'); R.k.detruire();
    const N = console1(); N.P.non = 'Trop bas'; N.k.ouvrir('pilote', 'nav'); N.maj(); N.q.e.auSol = true; N.presse('Suivre la route'); check('au sol : la route est prête, le pilote attendra', /^Route prête/.test(N.mots[0]), N.mots[0]); N.sui.carburant = 0; t = N.maj(); check('panne sèche annoncée', t.includes('insuffisant')); N.k.detruire();
    const A = console1({ unites: 'aviation' }); A.k.ouvrir('pilote', 'nav'); A.choix = 'UNUN-08L-26R/26R'; t = A.maj(); check('en milles et en pieds', t.some((x) => /NM/.test(x)) && t.some((x) => /11.810.ft/.test(x)) && !t.some((x) => /\bkm\b/.test(x)), t.filter((x) => /NM|ft/.test(x)).join(' | ')); A.k.detruire();
  }

  {
    /* où mènent les flèches et SE POSER ICI quand l’avion ou l’arrivée sont ailleurs */
    const J = console1({ dest: { piste: 'UNUN-08R-26L', sens: '26L' } }), fin = () => J.choisis[J.choisis.length - 1]; J.k.ouvrir('pilote', 'nav'); J.choix = 'QUAT-10-28/10'; J.maj(); J.presse('Aéroport précédent'); check('à l’aéroport d’arrivée, les flèches gardent la piste prévue', fin() === 'UNUN-08R-26L/26L', fin());
    J.dest = null; J.choix = 'LOIN-04-22/22'; J.maj(); J.presse('Aéroport précédent'); check('la flèche gauche vient par le plus lointain', fin() === 'DEUX-12-30/12', fin());
    J.choix = 'QUAT-10-28/10'; J.q.e.ils = null; J.q.e.x -= 30000; let t = J.maj(); check('une piste de la carte, mais hors de portée de son ILS', t.includes('trop loin') && t.some((x) => /^7\d,\d.km$/.test(x)), t.filter((x) => /km$/.test(x)).join(' | ')); J.k.detruire();
    const L = console1(); L.q.e.ils = { id: 'LOIN-04-22/22', nom: '22', freq: '110,35', dme: 412000, actif: false }; L.k.ouvrir('pilote', 'nav'); t = L.maj(); check('la distance vient de l’ILS réglé', t.some((x) => /^412.km$/.test(x))); L.presse('Se poser ici'); check('SE POSER ICI vers l’arrivée lointaine : la route prévue, avec ses étapes', L.vers.join() === 'route' && L.P.etat.engage, L.vers.join()); L.k.detruire();
    const R = console1({ dest: null }); R.q.e.ils = null; R.k.ouvrir('pilote', 'nav'); t = R.maj(); const v0 = t.some((x) => /Paris|Charles/.test(x)); R.q.e.x += 38000; R.q.e.z += 12000; t = R.maj(21); check('rien de réglé : la piste proposée suit l’avion', v0 && t.some((x) => /Châlons/.test(x)), t.filter((x) => /Châlons|Paris/.test(x))[0]); R.k.detruire();
    /* l’écran ne se redessine que si ce qu’il dit change : le carburant passe à l’orange sous les deux tiers de la réserve, pas avant */
    const C2 = console1(), redessine = (r) => { C2.sui.reserve = r; return C2.maj().some((x) => /^800.kg$/.test(x)); }; C2.sui.carburant = 800; C2.k.ouvrir('pilote', 'nav'); C2.maj(); const avant = redessine(1150), apres = redessine(1300); check('le carburant sous la réserve change de couleur', !avant && apres); C2.k.detruire();
  }

  console.log('— Console : les caps comptés depuis le nord');
  for (const [nord, cap] of [[0, 262], [-3.4, 262.3], [4.8, 357.9], [-6.2, 2.1]]) {
    const J = console1({ nord }); J.q.e.cap = cap; J.k.ouvrir('pilote'); J.maj(); const b = J.boutons().find((x) => x.getAttribute('role') === 'slider' && x.getAttribute('aria-label') === 'Cap choisi'), vu = () => +b.getAttribute('aria-valuenow'), v0 = vu(), attendu = Math.round((cap + nord + 720) % 360) % 360; J.P.etat.engage = true; J.P.modes.cap = cap; J.P.etat.lateral = 'CAP'; J.maj(1.2); const v1 = vu(); J.P.recu = []; b.recoit('keydown', { key: 'ArrowUp' }); J.maj(0.5);
    const envoye = J.P.recu.length ? J.P.recu[J.P.recu.length - 1].cap : NaN; check('nord ' + String(nord).replace('.', ',') + '° : ' + v0 + '° affichés, un cran de plus, le pilote reçoit un cap du quadrillage', v0 === attendu && v1 === attendu && vu() === (attendu + 1) % 360 && Math.abs(((envoye + nord - vu() + 540) % 360 + 360) % 360 - 180) < 1e-9, cap + ' → ' + envoye); J.k.detruire();
  }

  {
    const nom = TERRAINS.LOIN.ville; TERRAINS.LOIN.ville = 'Saint-Jacques-de-Compostelle'; const J = console1(); J.k.ouvrir('pilote', 'nav'); const t = J.maj(1); TERRAINS.LOIN.ville = nom;
    check('un nom trop long se coupe entre deux mots, le bouton le garde entier', t.includes('Saint-Jacques…') && !t.some((x) => /Compostelle/.test(x)) && /Saint-Jacques-de-Compostelle/.test(J.b('Se poser ici').getAttribute('aria-label')), t.filter((x) => /Saint/.test(x)).join(' | ')); J.k.detruire();
  }

  console.log('— Console : le temps d’ici et de là-bas');
  {
    const demandes = [], meteo = () => ({ part: 0.2, balayage: 0, radar: () => new Uint8Array(144 * 144), cisaillement: () => null, bulletin: (q) => { demandes.push(q); return { titre: q.ou ? 'Orage au nord' : 'Beau temps', texte: 'Vent calme.', lignes: ['Vent calme.'], avis: [] }; } });
    const J = console1({ nord: -3.4, meteo: meteo() }); J.k.ouvrir('meteo'); let t = J.maj(); check('le bulletin et le radar reçoivent le nord', demandes[0].nord === -3.4 && demandes[0].ou === undefined && t.includes(Math.round(J.q.e.cap - 3.4) + '°') && t.includes('Beau temps') && t.includes('VOIR L’ARRIVÉE'), t.filter((x) => /VOIR|temps/.test(x)).join(' | '));
    t = J.presse('Temps d’ici'); check('un doigt : le temps de l’arrivée, avec son nom', demandes[demandes.length - 1].ou === 'arrivee' && t.includes('Orage au nord') && t.includes('Île-d’Yeu') && t.includes('VOIR ICI')); t = J.presse('Temps à l’arrivée'); check('un autre : celui d’ici', t.includes('Beau temps') && !t.includes('Île-d’Yeu')); J.presse('Temps d’ici'); J.dest = null; t = J.maj(6); check('plus d’arrivée : le temps d’ici, sans touche', t.includes('Beau temps') && !t.some((x) => /^VOIR/.test(x)) && !!J.b('Bulletin météo')); J.k.detruire();
    /* un vrai orage là-bas : feuille après feuille, toutes les phrases, entières et une seule fois ; le vent d’abord, puis les avis */
    const ciel = METEO.creer({ type: 'beau', graine: 7, options: { centre: { x: 0, z: 0, alt: 100 }, arrivee: { type: 'orage', options: { centre: { x: 412000, z: 0, alt: 60 } } } } }); ciel.maj(0.1, { x: 0, y: 900, z: 0, temps: 1 });
    for (const [l, h] of [[667, 375], [844, 390]]) for (const u of ['metrique', 'aviation']) {
      const O = console1({ l, h, unites: u, meteo: ciel, nord: -3.4 }), lu = { ici: '', la: '' }, bas = [], dites = ['ici', 'arrivee'].map((ou) => ciel.bulletin({ unites: u, nord: -3.4, ou })).map((b) => b.lignes.concat(b.avis).join(' ')).join(' '); let dessous = 0; O.k.ouvrir('meteo'); t = O.maj();
      for (let i = 0; i < 12; i++) { const ou = O.b('Temps d’ici') ? 'ici' : 'la'; lu[ou] += ' ' + t.join(' '); bas.push(t.filter((x) => /^(SUITE|VOIR)/.test(x)).pop()); const bande = places.filter((q) => q[0] === bas[i]).pop(); dessous += places.filter((q) => dites.includes(q[0]) && q[2] > bande[2] - 14).length; if (bas[i] === 'VOIR ICI') break; t = O.presse(ou === 'ici' ? 'Temps d’ici' : 'Temps à l’arrivée'); }
      const b = ciel.bulletin({ unites: u, nord: -3.4, ou: 'arrivee' }), phrases = [b.lignes[0]].concat(b.avis, b.lignes.slice(1).filter((x) => !/^Température/.test(x)).map((x) => x.replace(/^Visibilité supérieure à 10.km\.$/, 'Bonne visibilité.'))), rangs = phrases.map((x) => lu.la.indexOf(x));
      check(l + ' × ' + h + ', ' + u + ' : l’orage de là-bas se lit en entier', b.avis.length === 3 && bas[bas.length - 1] === 'VOIR ICI' && !/…/.test(lu.la + lu.ici) && rangs.every((x) => x >= rangs[0] && x >= 0) && !dessous, bas.join(', ') + (dessous ? ' | ' + dessous + ' ligne(s) sur la bande du bas' : '') + (rangs.some((x) => x < 0) ? ' | ' + rangs.join(' ') + ' | ' + phrases.join(' ') + ' | ' + lu.la : ''));
      O.k.detruire();
    }
    {
      const S = console1({ meteo: meteo() }), heure = Date.now, ici = heure(); S.k.ouvrir('pilote'); S.maj(); Date.now = () => ici; S.doigt('Navigation'); S.k.ouvrir('meteo');
      const bouton = () => S.boutons().find((b) => b.getAttribute('role') === 'slider'), v = [], lit = () => v.push(S.maj(1).filter((x) => /^\d+.km$/.test(x)).pop() || v[v.length - 1]); lit(); [1, 0].forEach((detail) => { bouton().recoit('click', { detail }); lit(); }); Date.now = heure;
      check('la portée du radar ne tourne pas au clic d’un doigt déjà levé ailleurs, et tourne au clavier', !!v[0] && v[0] === v[1] && v[1] !== v[2], v.join(', ')); S.k.detruire();
    }
    const M = console1({ nav: { plan: () => null, piste: () => null }, meteo: meteo() }); M.k.ouvrir('meteo'); t = M.maj(); check('sur la Côte d’Azur, le bulletin d’avant', t.includes('Beau temps') && !t.some((x) => /^VOIR/.test(x)) && !M.b('Bulletin') && !demandes[demandes.length - 1].nord); M.k.detruire();
  }

  console.log('— Console : à portée de doigt');
  for (const [l, h] of [[568, 320], [667, 375], [844, 390], [932, 430], [1024, 768]]) for (const gaucher of [false, true]) {
    const J = console1({ l, h, gaucher, avion: 'pelican' }), pb = []; J.k.ouvrir('pilote', 'nav'); J.maj(); const v = J.boutons().map((b) => ({ n: b.getAttribute('aria-label'), x: parseFloat(b.style.left), y: parseFloat(b.style.top), l: parseFloat(b.style.width), h: parseFloat(b.style.height) }));
    v.forEach((b, i) => { if (b.l < 43.99 || b.h < 43.99) pb.push(b.n + ' ' + b.l + '×' + b.h); if (b.x < 0 || b.x + b.l > l + 0.1 || b.y < 0 || b.y + b.h > J.k.hauteur + 0.1) pb.push(b.n + ' sort'); v.slice(i + 1).forEach((d) => { if (b.x + b.l > d.x + 0.6 && d.x + d.l > b.x + 0.6 && b.y + b.h > d.y + 0.6 && d.y + d.h > b.y + 0.6) pb.push(b.n + ' recouvre ' + d.n); }); });
    const ou = (n) => v.find((b) => b.n.startsWith(n)).x; if (ou('Retour au pilote') < ou('Autre piste') !== gaucher) pb.push('la rangée du bas est du mauvais côté');
    check(l + '×' + h + (gaucher ? ', gaucher' : '') + ' : neuf commandes, 44 points au moins, aucune sur une autre', v.length === 9 && !pb.length, pb.slice(0, 3).join(' ; ') || v.length); J.k.detruire();
  }
  check('chaque message tient en cinquante signes, ponctué à la française', MOTS.length >= 14 && MOTS.every((t) => t.length <= 50 && !/'| [:;!?]/.test(t)), MOTS.filter((t) => t.length > 50 || /'| [:;!?]/.test(t)).join(' | ') || MOTS.length + ' messages');
  check('aucun nombre cassé, aucune apostrophe droite sur les écrans', !casses.length, casses.slice(0, 5).join(' | '));
  console.log(echecs ? echecs + ' échec(s) sur ' + controles : 'OK, ' + controles + ' contrôles'); process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
