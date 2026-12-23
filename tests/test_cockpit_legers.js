/*
 * Tests des deux postes à cadrans : « leger » (Cigale) et « voltige » (Mistral), et de leurs instruments (js/sim/cockpit-cadrans.js).
 * Sans écran : vrais paquets, vrai THREE, toiles factices. Le paysage visible est mesuré en projetant tout le poste depuis l’œil.
 *   node tests/test_cockpit_legers.js
 */
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
const O = require(path.join(ROOT, 'js/sim/outils.js')), THREE = require(path.join(ROOT, 'vendor/three.min.js'));
const S = require(path.join(ROOT, 'js/sim/avion-systemes.js')), D = require(path.join(ROOT, 'js/sim/cockpit-cadrans.js')), C = require(path.join(ROOT, 'js/sim/cockpit.js'));
const DOSSIER = path.join(ROOT, 'data/cockpits'), POSTES = { cigale: 'leger', mistral: 'voltige' };

let echecs = 0, controles = 0;
function check(n, c, e) { controles++; if (!c) echecs++; console.log((c ? '  OK  ' : '  FAIL ') + n + (e !== undefined && e !== '' ? (c ? '  [' + e + ']' : ' -> ' + e) : '')); }

/* ================================================================== toile factice : compte les textes, repère les nombres cassés */
let textes = [], casses = [];
function toile() {
  const etat = {}, degrade = { addColorStop: (t, k) => { if (!(t >= 0 && t <= 1)) casses.push('dégradé ' + t); if (typeof k !== 'string') casses.push('couleur ' + k); } };
  const ctx = new Proxy(etat, { get: (o, k) => k in o ? o[k] : k === 'canvas' ? {} : (...a) => {
    if (k === 'fillText') { textes.push(String(a[0])); if (/NaN|undefined|null|Infinity/.test(a[0])) casses.push(String(a[0])); }
    if (k !== 'drawImage' && a.some((v) => typeof v === 'number' && !isFinite(v))) casses.push(String(k) + '(' + a.join(',') + ')');
    if (/Gradient$/.test(String(k))) return degrade; if (k === 'measureText') return { width: 10 }; if (k === 'getImageData') return { data: new Uint8ClampedArray(4) };
  } });
  return { width: 1, height: 1, getContext: () => ctx };
}
global.document = { createElement: toile };
const binaire = (f) => { const b = fs.readFileSync(path.join(DOSSIER, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const lire = (f) => Promise.resolve(binaire(f));
global.createImageBitmap = (b, op) => Promise.resolve({ width: op && op.resizeWidth || 8, height: op && op.resizeHeight || 8, close() {} });      // le décodeur du navigateur
const etatVol = (plus) => Object.assign({ x: 0, y: 600, z: 0, vi: 55, vv: 56, vsol: 55, vz: -2, cap: 40, tangage: 2, roulis: 5, altitude: 600, hauteur: 580, regime: 0.5, gaz: 0.5, volets: 0, train: 1, auSol: false, carburant: 80, vs: 26, g: 1, gouvernes: { profondeur: 0, aileron: 0, direction: 0 }, commandes: { volets: 0, train: true }, n1: [0.5], n1s: [0.5] }, plus);

/* part du paysage : tout triangle opaque du poste est projeté dans une petite image, depuis l’œil, au format 844 × 390 */
function paysage(d, oeil, l, h, dTang) {
  const vu = new Uint8Array(l * h), f = 1 / Math.tan(oeil.fov * Math.PI / 360), a = (oeil.tangage + (dTang || 0)) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), asp = l / h, PRES = 0.02;
  const T = (i) => { const x = d.pos[i * 3] - oeil.x, y = d.pos[i * 3 + 1] - oeil.y, z = d.pos[i * 3 + 2] - oeil.z; return [x, y * ca + z * sa, -(z * ca - y * sa)]; };
  for (let i = 0; i < d.index.length; i += 3) {
    let P = [T(d.index[i]), T(d.index[i + 1]), T(d.index[i + 2])], Q = [];
    for (let k = 0; k < 3; k++) { const A = P[k], B = P[(k + 1) % 3]; if (A[2] >= PRES) Q.push(A); if ((A[2] >= PRES) !== (B[2] >= PRES)) { const t = (PRES - A[2]) / (B[2] - A[2]); Q.push([0, 1, 2].map((j) => A[j] + (B[j] - A[j]) * t)); } }
    if (Q.length < 3) continue; Q = Q.map((p) => [(p[0] / p[2] * f / asp + 1) / 2 * l, (1 - p[1] / p[2] * f) / 2 * h]);
    for (let k = 2; k < Q.length; k++) {
      const [A, B, E] = [Q[0], Q[k - 1], Q[k]], s = (B[0] - A[0]) * (E[1] - A[1]) - (B[1] - A[1]) * (E[0] - A[0]); if (Math.abs(s) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], E[0]))), x1 = Math.min(l - 1, Math.ceil(Math.max(A[0], B[0], E[0]))), y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], E[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(A[1], B[1], E[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, u = ((B[0] - A[0]) * (py - A[1]) - (B[1] - A[1]) * (px - A[0])) / s, v = ((px - A[0]) * (E[1] - A[1]) - (py - A[1]) * (E[0] - A[0])) / s; if (u >= 0 && v >= 0 && u + v <= 1) vu[y * l + x] = 1; }
    }
  }
  let n = 0; for (const v of vu) n += v; return 1 - n / vu.length;
}

(async () => {
  console.log('— Instruments');
  const N = Object.keys(D), cadrans = N.filter((n) => n.indexOf('cadran_') === 0);
  check('au moins douze cadrans, et les postes radio', cadrans.length >= 12 && ['navcom1', 'navcom2', 'transpondeur', 'radio_simple', 'compas', 'horametre'].every((n) => N.includes(n)), N.length + ' dessins');
  check('même contrat que les écrans : l, h, cle, dessin', N.every((n) => D[n].l > 0 && D[n].h > 0 && typeof D[n].cle === 'function' && typeof D[n].dessin === 'function'));
  check('les cadrans sont passifs : éclairés, jamais lumineux d’eux-mêmes', cadrans.every((n) => D[n].passif));

  for (const id of Object.keys(POSTES)) {
    const nom = POSTES[id]; console.log('— Poste « ' + nom + ' » (' + id + ')');
    const p = O.lirePaquet(binaire(nom + '.bin')), m = p.meta, d = C.deployer(p, 1), total = d.triangles + d.etiquettes.nombre * 2;
    const poids = C.FICHIERS.reduce((a, s) => a + fs.statSync(path.join(DOSSIER, s[0] === 'g' ? s : nom + s)).size, 0) / 1048576;
    check('2,2 Mo au plus, 45 000 triangles au plus', poids <= 2.2 && total <= 45000, poids.toFixed(2) + ' Mo, ' + total + ' triangles');
    const vue = paysage(d, m.oeil, 422, 195); check('au moins 60 % de paysage devant le pilote', vue >= 0.6, (vue * 100).toFixed(1) + ' %');
    check('tête penchée de 8° vers le bas, il en reste un tiers', paysage(d, m.oeil, 211, 98, -8) >= 0.33);

    /* écrans : chacun a son dessin et sa place, sans chevauchement */
    const zones = []; for (const t of Object.keys(m.toiles)) for (const z of Object.keys(m.toiles[t].zones)) zones.push([t, z, ...m.toiles[t].zones[z]]);
    const noms = m.ecrans.map((e) => e.nom); check('chaque écran a un dessin et une zone', noms.length > 9 && noms.every((n) => D[n] && zones.some((z) => z[1] === n)), noms.filter((n) => !D[n] || !zones.some((z) => z[1] === n)).join(', ') || noms.length + ' écrans');
    let heurts = 0; for (const a of zones) { const T = m.toiles[a[0]]; if (a[2] < 0 || a[3] < 0 || a[2] + a[4] > T.l || a[3] + a[5] > T.h) heurts++; for (const b of zones) if (a !== b && a[0] === b[0] && a[2] < b[2] + b[4] && b[2] < a[2] + a[4] && a[3] < b[3] + b[5] && b[3] < a[3] + a[5]) heurts++; } check('zones dans leur toile, sans chevauchement', !heurts, heurts || zones.length + ' zones');
    check('cadrans imprimés marqués passifs, avec leur lumière cuite', m.ecrans.filter((e) => /^cadran_/.test(e.nom)).every((e) => e.passif && e.jour && e.jour.length === 6 && e.nuit && e.nuit.length === 6));

    /* monté : commandes, pièces, valeurs extrêmes */
    const monde = { nuit: 0, uniformes: { uPluie: { value: 0 }, uTemps: { value: 0 } } }, c = await C.creer(id, { THREE, monde, lire, qualite: 'normale' }), s = S.creer(id, { depart: 'vol' }), e = etatVol(), T = c.reglages.tPieces.value.image.data; textes = []; casses = [];
    let appels = 0; c.groupe.traverse((o) => { if (o.isMesh) appels++; }); check('14 appels de dessin au plus', appels <= 14, appels);
    for (let i = 0; i < 40; i++) c.maj(e, s, 0.05);
    const connues = (s.cles ? s.cles() : []).map((k) => k.cle || k), poste = c.cles(), sans = connues.filter((k) => !poste.includes(k)); check('chaque commande des systèmes a sa pièce dans le poste', connues.length > 6 && !sans.length, sans.join(', ') || connues.length + ' commandes');
    const bouge = (quoi, f) => { const a = T.slice(); f(); for (let i = 0; i < 50; i++) c.maj(e, s, 0.05); let n = 0; for (let i = 0; i < T.length; i += 16) for (let j = 0; j < 12; j++) if (Math.abs(a[i + j] - T[i + j]) > 1e-4) { n++; break; } check(quoi, n > 0, n + ' pièce(s)'); };
    bouge('le manche suit la profondeur', () => { e.gouvernes.profondeur = 0.6; }); bouge('et les ailerons', () => { e.gouvernes.aileron = -0.7; }); bouge('les palonniers suivent la direction', () => { e.gouvernes.direction = 0.5; }); bouge('la manette suit les gaz', () => { e.gaz = 0.95; });
    if (id === 'cigale') { bouge('la palette suit les volets', () => { e.volets = 1; e.commandes.volets = 1; }); bouge('le sélecteur d’essence tourne', () => { s.commande('reservoir', 'gauche'); }); }
    for (const x of [{}, { vi: 0, vz: 0, altitude: 0, hauteur: 0, regime: 0, gaz: 0, auSol: true, carburant: 0 }, { vi: 140, vz: -60, vv: 150, altitude: 4500, tangage: -90, roulis: 180, cap: 359.9, g: 9 }, { vz: 45, tangage: 89, roulis: -179, cap: 0, g: -6 }]) { Object.assign(e, x); for (let i = 0; i < 12; i++) c.maj(e, s, 0.05); c.unites('aviation'); c.maj(e, s, 0.05); c.unites('metrique'); c.maj(e, s, 0.05); }
    check('aucun dessin cassé, du parking au vol sur le dos', textes.length > 60 && !casses.length, casses.slice(0, 5).join(' | ') || textes.length + ' textes'); check('pièces en nombres finis', !T.some((v) => !isFinite(v)));
    /* toucher : on vise chaque commande depuis l’œil, le poste posé n’importe où dans le monde */
    c.groupe.position.set(12, 30, -7); c.groupe.quaternion.setFromEuler(new THREE.Euler(0.2, 1.1, -0.3)); c.groupe.updateMatrixWorld(true); const rates = [], vises = connues.filter((k) => !/magnetos|gaz$/.test(k));
    for (const cle of vises) { const b = d.boites[m.pieces.findIndex((q, j) => q.cle === cle && d.boites[j])], o = new THREE.Vector3(m.oeil.x, m.oeil.y, m.oeil.z), v = new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2).sub(o).normalize(), k = c.toucher(new THREE.Ray(o, v).applyMatrix4(c.groupe.matrixWorld)); if (k !== cle) rates.push(cle + ' → ' + k); }
    check('le doigt trouve chaque commande visée', !rates.length, rates.join(' ; ') || vises.length + '/' + vises.length); check('le doigt sur le paysage ne touche rien', c.toucher(new THREE.Ray(new THREE.Vector3(m.oeil.x, m.oeil.y, m.oeil.z), new THREE.Vector3(-0.05, 0.12, -1).normalize()).applyMatrix4(c.groupe.matrixWorld)) === null);
    c.maj(e, null, 0.05); c.detruire(); check('vit sans systèmes, puis se détruit', !c.groupe.parent);
  }

  console.log('— Écriture');
  const source = fs.readFileSync(path.join(ROOT, 'js/sim/cockpit-cadrans.js'), 'utf8'), nu = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/"(?:[^"\\\n]|\\.)*"/g, '""').replace(/\/\/.*$/gm, '');
  const refus = nu.match(/=>|\b(let|const|class|import|export|async|await)\b|`|\.\.\./); check('ES5 : ni flèche, ni let/const/class, ni gabarit', !refus, refus ? refus[0] : '');
  const chaines = source.match(/'(?:[^'\\\n]|\\.)*'/g) || []; check('apostrophes typographiques dans les textes', !chaines.some((t) => /[a-zàéè]\\'[a-zàéè]/i.test(t)));
  console.log(echecs ? '\nFAIL : ' + echecs + ' échec(s) sur ' + controles : '\nOK : ' + controles + ' contrôles'); process.exit(echecs ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
