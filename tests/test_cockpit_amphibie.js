/*
 * Tests du poste « amphibie » (Pélican) : js/sim/cockpit-amphibie.js et data/cockpits/amphibie.*, sans écran.
 * Budgets, visibilité, écope et largage, hélices, feux terre et mer, embruns, commandes au doigt, écrans.
 *   node tests/test_cockpit_amphibie.js
 */
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
const O = require(path.join(ROOT, 'js/sim/outils.js')), THREE = require(path.join(ROOT, 'vendor/three.min.js'));
const V = require(path.join(ROOT, 'js/sim/avion-vol.js')), S = require(path.join(ROOT, 'js/sim/avion-systemes.js')), CADRANS = require(path.join(ROOT, 'js/sim/cockpit-cadrans.js')), A = require(path.join(ROOT, 'js/sim/cockpit-amphibie.js')), C = require(path.join(ROOT, 'js/sim/cockpit.js'));
const DOSSIER = path.join(ROOT, 'data/cockpits');

let failures = 0, controles = 0;
function check(n, c, e) {
  controles++;
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}

/* faux écran : on garde les textes écrits, zone par zone */
const textes = [];
function toile() {
  const etat = {}, rien = () => {}, degrade = { addColorStop: rien };
  const ctx = new Proxy(etat, { get: (o, k) => k in o ? o[k] : k === 'fillText' ? (t) => { textes.push(String(t)); } : /Gradient$/.test(String(k)) ? () => degrade : k === 'measureText' ? () => ({ width: 10 }) : rien, set: (o, k, v) => { o[k] = v; return true; } });
  return { width: 1, height: 1, getContext: () => ctx };
}
global.document = { createElement: toile };
const binaire = (f) => { const b = fs.readFileSync(path.join(DOSSIER, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const lire = (f) => binaire(f);
global.createImageBitmap = (b, op) => Promise.resolve({ width: op && op.resizeWidth || 8, height: op && op.resizeHeight || 8, close() {} });      // le décodeur du navigateur
const etatVol = () => ({ x: 0, y: 40, z: 0, vi: 46, vv: 46, vsol: 46, vz: 0, cap: 40, tangage: 2, roulis: 0, altitude: 40, hauteur: 40, regime: 0.5, regimes: [0.5, 0.5], tours: 1200, gaz: 0.5, volets: 0, train: 0, auSol: false, flotte: false, carburant: 2600, eau: 0, ecope: false, debitEau: 0, vs: 34, g: 1, gouvernes: { aileron: 0, profondeur: 0, direction: 0 }, commandes: { train: false, volets: 0, ecope: false, largage: false, inverseurs: false }, ils: null });

(async () => {
  console.log('— Paquet et budgets');
  const f = C.FICHIERS.map((s) => s[0] === 'g' ? s : 'amphibie' + s), poids = f.reduce((a, x) => a + fs.statSync(path.join(DOSSIER, x)).size, 0) / 1048576, p = O.lirePaquet(binaire('amphibie.bin')), m = p.meta, d = C.deployer(p, 2), tri = d.triangles + d.etiquettes.nombre * 2;
  check('2,2 Mo au plus', poids <= 2.2, poids.toFixed(2) + ' Mo'); check('45 000 triangles au plus, étiquettes comprises', tri <= 45000, tri);
  check('huit vitres : pare-brise, côtés, arrière, toit', m.vitres.length === 8, m.vitres.map((v) => v.nom).join(' ')); check('l’œil à gauche, champ de 45 à 56 degrés', m.oeil.x < -0.4 && m.oeil.fov >= 45 && m.oeil.fov <= 56, m.oeil.x + ' m, ' + m.oeil.fov + '°');
  const vit = C.preparerVitres(m.vitres), plans = new Float32Array(96), faces = new Float32Array(24); let maxi = 0;
  for (let i = 0; i < 2000; i++) { const a = i * 2.399963, y = (i + 0.5) / 2000, r = Math.sqrt(1 - y * y); let n = 0; n = C.eclairer(vit, Math.cos(a) * r, y, Math.sin(a) * r, plans, faces); maxi = Math.max(maxi, n); }
  check('jamais plus de six vitres au soleil à la fois', maxi <= 6, maxi);

  console.log('— Écrans');
  const zones = Object.assign({}, m.toiles.vive.zones, m.toiles.lente.zones), noms = [...new Set(m.ecrans.map((e) => e.nom))], sansZone = noms.filter((n) => !zones[n]), sansDessin = noms.filter((n) => !A.ecrans[n] && !CADRANS[n] && !C.ECRANS[n]);
  check('chaque écran du poste a sa place sur une toile', !sansZone.length, sansZone.join(', ') || noms.length + ' écrans'); check('chaque écran a son dessin', !sansDessin.length, sansDessin.join(', ')); check('aucune zone sans écran', Object.keys(zones).every((n) => noms.includes(n)), Object.keys(zones).filter((n) => !noms.includes(n)).join(', '));
  let croise = ''; for (const T of [m.toiles.vive, m.toiles.lente]) { const L = Object.entries(T.zones); for (let i = 0; i < L.length; i++) { const [n, a] = L[i]; if (a[0] < 0 || a[1] < 0 || a[0] + a[2] > T.l || a[1] + a[3] > T.h) croise += n + ' dépasse ; '; for (let j = 0; j < i; j++) { const b = L[j][1]; if (a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]) croise += n + ' sur ' + L[j][0] + ' ; '; } } }
  check('les zones ne se chevauchent pas', !croise, croise);

  console.log('— Vie du poste');
  const monde = { nuit: 0, uniformes: { uPluie: { value: 0 }, uTemps: { value: 0 } } }, c = await C.creer('pelican', { THREE, monde, lire, qualite: 'normale' }), e = etatVol(), s = S.creer('pelican', { depart: 'vol' }), T = c.reglages.tPieces.value.image.data;
  const no = (n) => m.pieces.findIndex((q) => q.nom === n), mat = (n) => Array.from(T.slice(no(n) * 16, no(n) * 16 + 12)), luit = (n) => T[no(n) * 16 + 12] + T[no(n) * 16 + 13] + T[no(n) * 16 + 14] > 0.3, ecart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  const passe = (n) => { for (let i = 0; i < (n || 40); i++) { s.pas(e, { exterieur: 15, givrage: 0, pluie: 0 }, 0.05); c.maj(e, s, 0.05); } };
  const bouge = (quoi, pieces, f, attente) => { passe(); const a = pieces.map(mat); f(); passe(attente); const r = pieces.map((n, i) => ecart(a[i], mat(n))); check(quoi, r.every((v) => v > 0.002), r.map((v) => v.toFixed(3)).join(' ')); };
  passe(); check('appels de dessin', c.stats().appels <= 14, c.stats().appels); check('textes des écrans justes', textes.length > 200 && !textes.some((t) => /NaN|undefined|null|Infinity/.test(t)), textes.length + ' textes');
  check('la soute à eau est annoncée vide', textes.includes('VIDE') && luit('eau.vide.feu')); check('train rentré : trois feux bleus, aucun vert', luit('train.eau0') && luit('train.eau1') && luit('train.eau2') && !luit('train.feu0'));
  bouge('le levier d’écope sort quand on commande l’écope', ['ecope'], () => { e.commandes.ecope = true; });
  textes.length = 0; e.flotte = true; e.hauteur = 0; e.vsol = e.vi = 42; e.ecope = true; for (let i = 0; i < 60; i++) { e.eau += 60; passe(1); }
  check('écopage : voyant, mot à l’écran, embruns sur le pare-brise', luit('ecope.feu') && textes.includes('ÉCOPAGE') && c.reglages.uEmbrun.value > 0.4, c.reglages.uEmbrun.value.toFixed(2)); const b0 = mat('essuieG'); passe(12); check('les essuie-glaces balaient les embruns', ecart(b0, mat('essuieG')) > 0.05);
  e.ecope = false; e.commandes.ecope = null; e.eau = 6000; e.flotte = false; e.hauteur = 40; textes.length = 0; passe(80); check('soutes pleines : voyant vert et mot « PLEIN »', luit('eau.plein.feu') && textes.includes('PLEIN') && !luit('eau.vide.feu')); passe(200); check('les embruns sèchent', c.reglages.uEmbrun.value < 0.05, c.reglages.uEmbrun.value.toFixed(3));
  bouge('largage : la poignée rouge et les boutons des volants s’enfoncent', ['largage', 'largage.volantG'], () => { e.commandes.largage = true; e.debitEau = 3400; }, 6); check('portes ouvertes : voyant ambre', luit('eau.portes.feu')); e.commandes.largage = false; e.debitEau = 0; e.eau = 0; passe(80); check('portes refermées', !luit('eau.portes.feu'));
  bouge('les manettes de gaz du plafond', ['gaz2.1', 'gaz2.2'], () => { e.gaz = 1; }); bouge('les volants suivent les ailerons', ['volantG', 'volantD'], () => { e.gouvernes.aileron = 0.8; }); bouge('les colonnes suivent la profondeur', ['mancheG', 'mancheD'], () => { e.gouvernes.profondeur = -0.6; }); bouge('les palonniers', ['pedaleGg', 'pedaleDd'], () => { e.gouvernes.direction = 0.7; });
  bouge('le levier de train', ['train'], () => { e.commandes.train = true; e.train = 1; }); check('train sorti : feux verts', luit('train.feu0') && !luit('train.eau0')); bouge('le levier de volets', ['volets'], () => { e.commandes.volets = 1; e.volets = 1; }); bouge('les roues du compensateur', ['compensG', 'compensD'], () => { e.compensateur = 0.7; });
  s.panne('feu', { moteur: 1, gravite: 4 }); let vu = 0; for (let i = 0; i < 80; i++) { passe(1); if (luit('feu2.1.voyant')) vu++; } check('feu moteur : la poignée s’allume et clignote', vu > 10 && vu < 80, vu);
  const connues = s.cles().map((k) => k.cle || k), cles = c.cles(), sans = connues.filter((k) => !cles.includes(k)); check('chaque commande des systèmes du Pélican a sa pièce', !sans.length, sans.join(', ') || connues.length + ' commandes'); check('écope et largage se touchent du doigt', cles.includes('ecope') && cles.includes('largage'));

  console.log('— Le doigt');
  c.groupe.position.set(12, 30, -7); c.groupe.quaternion.setFromEuler(new THREE.Euler(0.2, 1.1, -0.3)); c.groupe.updateMatrixWorld(true); const oeil = new THREE.Vector3(m.oeil.x, m.oeil.y, m.oeil.z), rates = [], vises = ['ecope', 'largage', 'train', 'batterie', 'pompeA', 'moteur1.feu', 'moteur2.gaz', 'frein.parc', 'pa.cap', 'volets'];
  for (const cle of vises) { const i = m.pieces.findIndex((q, j) => q.cle === cle && d.boites[j]), b = d.boites[i], o = i * 16, q = new THREE.Vector4((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, 1), v = [0, 4, 8].map((k) => T[o + k] * q.x + T[o + k + 1] * q.y + T[o + k + 2] * q.z + T[o + k + 3]), r = new THREE.Ray(oeil.clone(), new THREE.Vector3(...v).sub(oeil).normalize()).applyMatrix4(c.groupe.matrixWorld), k = c.toucher(r); if (k !== cle) rates.push(cle + ' → ' + k); }
  check('le doigt trouve la commande visée', !rates.length, rates.join(' ; ') || vises.length + '/' + vises.length); check('le doigt sur le paysage ne touche rien', c.toucher(new THREE.Ray(oeil.clone(), new THREE.Vector3(-0.05, 0.02, -1).normalize()).applyMatrix4(c.groupe.matrixWorld)) === null);
  c.unites('aviation'); passe(5); c.unites('metrique'); monde.nuit = 1; for (let i = 0; i < 10; i++) c.maj(e, null, 0.05); check('vit sans systèmes et de nuit', !T.some((v) => !isFinite(v))); check('toujours aucun texte cassé', !textes.some((t) => /NaN|undefined|null|Infinity/.test(t)));
  const vrai = V.creer('pelican', { x: 0, y: 300, z: 0, cap: 0, vitesse: 60 }); let sain = true; try { for (let i = 0; i < 20; i++) c.maj(vrai, null, 0.05); } catch (x) { sain = x.message; } check('accepte l’état réel d’avion-vol.js', sain === true, sain); c.detruire();

  console.log('— Écriture');
  const source = fs.readFileSync(path.join(ROOT, 'js/sim/cockpit-amphibie.js'), 'utf8'), nu = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/\/\/.*$/gm, ''), faute = nu.match(/=>|\b(let|const|class|import|export|async|await)\b|`|\.\.\./);
  check('ES5 : ni flèche, ni let/const/class, ni gabarit', !faute, faute && faute[0]); check('ni écran ni THREE au chargement', !/\b(document|window|THREE)\b/.test(nu));
  console.log(failures ? '\nFAIL : ' + failures + ' échec(s) sur ' + controles : '\nOK : ' + controles + ' contrôles'); process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
