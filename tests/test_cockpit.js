/*
 * Tests des postes de pilotage (js/sim/cockpit.js et data/cockpits), sans écran : vrai paquet, vrai THREE, images et toiles factices.
 * On vérifie les budgets, la géométrie, la lumière entrée par les vitres, les pièces mobiles, les voyants, les écrans et le toucher.
 *   node tests/test_cockpit.js
 */
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
const O = require(path.join(ROOT, 'js/sim/outils.js')), THREE = require(path.join(ROOT, 'vendor/three.min.js'));
const V = require(path.join(ROOT, 'js/sim/avion-vol.js')), S = require(path.join(ROOT, 'js/sim/avion-systemes.js')), C = require(path.join(ROOT, 'js/sim/cockpit.js'));
const DOSSIER = path.join(ROOT, 'data/cockpits'), POSTES = fs.existsSync(DOSSIER) ? fs.readdirSync(DOSSIER).filter((f) => f.endsWith('.bin')).map((f) => f.slice(0, -4)) : [];

let failures = 0, controles = 0;
function check(n, c, e) {
  controles++;
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}
const proche = (a, b, e) => Math.abs(a - b) <= (e || 1e-6);

/* ================================================================== faux écran */
const textes = [];
function toile() {
  const etat = {}, rien = () => {}, degrade = { addColorStop: rien };
  const ctx = new Proxy(etat, { get: (o, k) => k in o ? o[k] : k === 'fillText' ? (t) => { textes.push(String(t)); if (/NaN|undefined|null|Infinity/.test(t)) textes.mauvais = (textes.mauvais || []).concat(t); } : /Gradient$/.test(String(k)) ? () => degrade : k === 'measureText' ? () => ({ width: 10 }) : rien, set: (o, k, v) => { o[k] = v; return true; } });
  return { width: 1, height: 1, getContext: () => ctx };
}
global.document = { createElement: toile };
const binaire = (f) => { const b = fs.readFileSync(path.join(DOSSIER, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const lire = (f) => { if (!fs.existsSync(path.join(DOSSIER, f))) throw new Error('absent : ' + f); return binaire(f); };
/* le décodeur du navigateur : des images à la taille demandée, et le compte de celles qui restent ouvertes */
const decodees = { ouvertes: 0, plus: 0, total: 0, tailles: [] };
global.createImageBitmap = async (b, op) => {
  const d = new DataView(await b.arrayBuffer()), l = op.resizeWidth || (d.getUint16(26, true) & 16383), h = op.resizeHeight || (d.getUint16(28, true) & 16383);
  decodees.ouvertes++; decodees.total++; decodees.plus = Math.max(decodees.plus, decodees.ouvertes); decodees.tailles.push(l + '×' + h);
  return { width: l, height: h, close() { if (this.width) { this.width = this.height = 0; decodees.ouvertes--; } } };
};
/* un moteur de rendu qui ne fait que compter ce qu’on lui envoie */
function moteurDeRendu() {
  const j = { octets: 0, images: 0, zones: 0, rendus: 0, cibles: new Set() }; let cible = null;
  return { j, autoClear: true, shadowMap: { autoUpdate: true }, xr: { enabled: false }, state: { buffers: { depth: { setMask() {} } }, viewport() {} }, getRenderTarget: () => cible, setRenderTarget(c) { cible = c; if (c) j.cibles.add(c); }, clear() { j.vides = (j.vides || 0) + 1; }, render() { j.rendus++; },
    initTexture(t) { const v = t.version; if (t.vu === v) return; t.vu = v; j.images++; j.octets += t.image.width * t.image.height * 4; if (t.onUpdate) t.onUpdate(t); }, copyTextureToTexture(p, s, d) { this.initTexture(d); j.zones++; j.octets += s.image.width * s.image.height * 4; } };
}
const etatVol = () => ({ x: 0, y: 600, z: 0, vi: 75, vv: 77, vsol: 76, vz: -2, cap: 40, tangage: 2, roulis: 5, altitude: 600, hauteur: 580, regime: 0.5, gaz: 0.5, volets: 0, train: 0, auSol: false, carburant: 5000, vs: 52, g: 1, gouvernes: { aileron: 0, profondeur: 0, direction: 0 }, commandes: { train: false, volets: 0, aerofreins: 0, inverseurs: false }, ils: { actif: true, loc: 0.3, pente: -0.2, distance: 9000 } });

(async () => {
  console.log('— Fichiers et budgets');
  check('au moins le poste de ligne est livré', POSTES.includes('ligne'), POSTES.join(', '));
  for (const nom of POSTES) {
    const f = C.FICHIERS.map((s) => s[0] === 'g' ? s : nom + s), absents = f.filter((x) => !fs.existsSync(path.join(DOSSIER, x)));
    check(nom + ' : tous les fichiers sont là', !absents.length, absents.join(', ') || f.length + ' fichiers');
    const poids = f.filter((x) => !absents.includes(x)).reduce((a, x) => a + fs.statSync(path.join(DOSSIER, x)).size, 0) / 1048576;
    check(nom + ' : 2,2 Mo au plus', poids <= 2.2, poids.toFixed(2) + ' Mo');
    const p = O.lirePaquet(binaire(nom + '.bin'));
    for (const n of [2, 4]) {
      const d = C.deployer(p, n), t = d.triangles + d.etiquettes.nombre * 2; let hors = 0, ind = 0, plat = 0;
      check(nom + ', ' + n + ' moteurs : 45 000 triangles au plus, étiquettes comprises', t <= 45000, t);
      for (let i = 0; i < d.pos.length; i++) if (!isFinite(d.pos[i]) || Math.abs(d.pos[i]) > 2) hors++;
      for (let i = 0; i < d.index.length; i++) if (d.index[i] >= d.pos.length / 3) ind++;
      for (let i = 0; i < d.nor.length; i += 4) if (Math.abs(Math.hypot(d.nor[i], d.nor[i + 1], d.nor[i + 2]) / 32767 - 1) > 0.02) plat++;
      check(nom + ', ' + n + ' moteurs : sommets dans la cabine, indices valides, normales de longueur 1', !hors && !ind && !plat, [hors, ind, plat].join('/'));
    }
  }

  const p = O.lirePaquet(binaire('ligne.bin')), vit = C.preparerVitres(p.meta.vitres);
  console.log('— Soleil par les vitres');
  check('six vitres', vit.length === 6, vit.map((v) => v.nom).join(' '));
  const plans = new Float32Array(96), faces = new Float32Array(24), oeil = [-0.53, 0, 0];
  const clair = (P, s) => { const l = Math.hypot(...s); s = s.map((q) => q / l); const n = C.eclairer(vit, s[0], s[1], s[2], plans, faces); let r = 0; for (let i = 0; i < n; i++) { let t = faces[i * 4] * P[0] + faces[i * 4 + 1] * P[1] + faces[i * 4 + 2] * P[2] + faces[i * 4 + 3]; if (t < 0) continue; let k = 1; for (let j = 0; j < 4; j++) k = Math.min(k, plans[i * 16 + j] * P[0] + plans[i * 16 + 4 + j] * P[1] + plans[i * 16 + 8 + j] * P[2] + plans[i * 16 + 12 + j]); if (k > 0) r = 1; } return r; };
  check('soleil de face, 10° de haut : dans les yeux du pilote', clair(oeil, [0, 0.17, -1]) === 1);
  check('soleil au zénith : le pilote est à l’ombre du plafond', clair(oeil, [0, 1, 0]) === 0);
  check('soleil derrière : rien n’entre', clair(oeil, [0, 0.2, 1]) === 0);
  check('soleil à gauche : l’œil gauche au soleil', clair(oeil, [-1, 0.25, -0.7]) === 1);
  let mauvais = 0, vus = 0; for (let i = 0; i < 4000; i++) {      // le calcul des plans contre un vrai lancer de rayon
    const a = i * 2.399963, y = 1 - 2 * (i + 0.5) / 4000, r = Math.sqrt(1 - y * y), s = [Math.cos(a) * r, y, Math.sin(a) * r], P = [Math.sin(i * 1.7) * 0.6, -0.3 + 0.3 * Math.sin(i * 2.9), -0.3 + 0.3 * Math.cos(i * 0.9)]; let dedans = 0, bord = false;
    for (const v of vit) {
      const den = v.n[0] * s[0] + v.n[1] * s[1] + v.n[2] * s[2]; if (den < 0.03) { if (den > 0) bord = true; continue; }
      const t = ((v.c[0] - P[0]) * v.n[0] + (v.c[1] - P[1]) * v.n[1] + (v.c[2] - P[2]) * v.n[2]) / den; if (t < 0) continue;
      const q = [0, 1, 2].map((k) => P[k] + s[k] * t); let sg = 0, dans = true;
      for (let e = 0; e < v.N; e++) { const A = v.p.slice(e * 3, e * 3 + 3), B = v.p.slice((e + 1) % v.N * 3, (e + 1) % v.N * 3 + 3), u = [0, 1, 2].map((k) => B[k] - A[k]), w = [0, 1, 2].map((k) => q[k] - A[k]), l = Math.hypot(...u); const c = ((u[1] * w[2] - u[2] * w[1]) * v.n[0] + (u[2] * w[0] - u[0] * w[2]) * v.n[1] + (u[0] * w[1] - u[1] * w[0]) * v.n[2]) / l; if (Math.abs(c) < 0.004) bord = true; if (!sg) sg = Math.sign(c); else if (Math.sign(c) !== sg) dans = false; }
      if (dans) dedans = 1;
    }
    if (bord) continue; vus++; if (clair(P, s) !== dedans) mauvais++;
  }
  check('taches de soleil : même réponse qu’un lancer de rayon', vus > 2000 && !mauvais, mauvais + ' écart(s) sur ' + vus);

  console.log('— Le poste monté');
  for (const id of Object.keys(C.AVIONS).filter((k) => POSTES.includes(C.AVIONS[k][0]))) {
    const monde = { nuit: 0, uniformes: { uPluie: { value: 0 }, uTemps: { value: 0 } } }, c = await C.creer(id, { THREE, monde, lire, qualite: 'normale' }), e = etatVol(), s = S.creer(id, { depart: 'vol' });
    check(id + ' : l’interface promise', ['maj', 'lumieres', 'toucher', 'detruire', 'appuyer', 'regler', 'valeur', 'unites', 'stats'].every((k) => typeof c[k] === 'function') && c.groupe.isGroup && ['x', 'y', 'z', 'fov', 'tangage'].every((k) => typeof c.oeil[k] === 'number'));
    let appels = 0; c.groupe.traverse((o) => { if (o.isMesh) appels++; }); check(id + ' : 14 appels de dessin au plus', appels <= 14, appels);
    const T = c.reglages.tPieces.value.image.data; for (let i = 0; i < 60; i++) c.maj(e, s, 0.05);
    check(id + ' : pièces en nombres finis', !T.some((v) => !isFinite(v)), T.length / 16 + ' pièces');
    check(id + ' : aucun texte cassé sur les écrans', textes.length > 60 && !textes.mauvais, textes.mauvais ? textes.mauvais.slice(0, 5).join(' | ') : textes.length + ' textes');
    const cles = c.cles(), avant = T.slice();
    if (C.AVIONS[id][0] === 'ligne') {
      const bouge = (quoi, f) => { const a = T.slice(); f(); for (let i = 0; i < 40; i++) c.maj(e, s, 0.05); let n = 0; for (let i = 0; i < T.length; i += 16) for (let j = 0; j < 12; j++) if (Math.abs(a[i + j] - T[i + j]) > 1e-4) { n++; break; } check(id + ' : ' + quoi, n > 0, n + ' pièce(s)'); };
      const lueur = () => { let n = 0; for (let i = 0; i < T.length; i += 16) if (T[i + 15] && T[i + 12] + T[i + 13] + T[i + 14] > 0.3) n++; return n; };
      bouge('le manche suit la profondeur', () => { e.gouvernes.profondeur = 0.6; }); bouge('le volant suit les ailerons', () => { e.gouvernes.aileron = -0.7; }); bouge('les palonniers suivent la direction', () => { e.gouvernes.direction = 0.5; });
      bouge('les manettes suivent les gaz', () => { e.gaz = 0.9; }); bouge('les aérofreins', () => { e.aerofreins = 1; }); bouge('les inverseurs', () => { e.commandes.inverseurs = true; }); bouge('le levier de volets', () => { e.volets = 1; e.commandes.volets = 1; }); bouge('le levier de train', () => { e.train = 1; e.commandes.train = true; });
      const calme = lueur(); s.panne('feu', { moteur: 1, gravite: 4 }); let vuFeu = 0; for (let i = 0; i < 80; i++) { s.pas(e, { exterieur: 15, givrage: 0, pluie: 0 }, 0.05); c.maj(e, s, 0.05); vuFeu = Math.max(vuFeu, lueur()); }
      check(id + ' : le feu moteur allume alarme et poignée', vuFeu >= calme + 3, calme + ' → ' + vuFeu); check(id + ' : lueur rouge d’alarme', (() => { let m = 0; for (let i = 0; i < 40; i++) { c.maj(e, s, 0.05); m = Math.max(m, c.reglages.uAlarme.value.x); } return m > 0.02; })());
      const connues = s.cles ? s.cles().map((k) => k.cle || k) : [], sans = connues.filter((k) => !cles.includes(k)); check(id + ' : chaque commande des systèmes a sa pièce dans le poste', !sans.length, sans.join(', ') || connues.length + ' commandes');
      /* toucher : on vise l’image de plusieurs commandes depuis l’œil */
      c.groupe.position.set(12, 30, -7); c.groupe.quaternion.setFromEuler(new THREE.Euler(0.2, 1.1, -0.3)); c.groupe.updateMatrixWorld(true);
      const bv = C.deployer(p, C.AVIONS[id][1]).boites, vises = ['batterie', 'train', 'frein.parc', 'pa.cap', 'autofrein', 'degivrage.ailes', 'pompeA', 'phares'].filter((k) => cles.includes(k)); let bons = 0; const rates = [];
      for (const cle of vises) { const i = p.meta.pieces.findIndex((q, j) => q.cle === cle && bv[j] && (q.var === undefined || q.var === C.AVIONS[id][1] || !q.var)), b = bv[i], o = new THREE.Vector3(-0.53, 0, 0), d = new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2).sub(o).normalize(), r = new THREE.Ray(o, d).applyMatrix4(c.groupe.matrixWorld), k = c.toucher(r); if (k === cle) bons++; else rates.push(cle + ' → ' + k); }
      check(id + ' : le doigt trouve la commande visée', vises.length > 4 && bons === vises.length, rates.join(' ; ') || bons + '/' + vises.length);
      check(id + ' : le doigt sur le paysage ne touche rien', c.toucher(new THREE.Ray(new THREE.Vector3(-0.53, 0, 0), new THREE.Vector3(-0.05, 0.05, -1).normalize()).applyMatrix4(c.groupe.matrixWorld)) === null);
    }
    c.lumieres({ plafond: 1, tableau: 0, ecrans: 0.3 }); monde.nuit = 1; for (let i = 0; i < 5; i++) c.maj(e, null, 0.05); check(id + ' : vit aussi sans systèmes, de nuit, plafonnier allumé', c.reglages.uNuit.value.elements.every(isFinite) && c.reglages.uNuit.value.elements[6] > 0);
    c.unites('aviation'); c.maj(e, s, 0.05); c.unites('metrique'); c.regler('essuie-glace', 1); for (let i = 0; i < 30; i++) c.maj(e, s, 0.05);
    check(id + ' : les commandes propres au poste gardent leur valeur', c.valeur('essuie-glace') === 1);
    const fc = { pilote: { x: -0.53, y: 0.9, z: -14.9, fov: 62, tangage: -2 }, poursuite: { recul: 52 } }, h = C.habitacle(c, fc);
    check(id + ' : prêt à remplacer l’habitacle dessiné', h.groupe === c.groupe && h.camera.poursuite === fc.poursuite && fc.pilote.fov === 62 && h.camera.pilote.fov === c.oeil.fov + 8 && Math.abs(c.groupe.position.y + c.oeil.y - 0.9) < 1e-6);
    h.maj({ regime: 0.5 }, 0.016);
    const st = c.stats(); check(id + ' : textures sous 42 Mo en qualité « normale »', st.texturesMo > 20 && st.texturesMo <= 42, st.texturesMo + ' Mo'); c.detruire(); c.detruire(); check(id + ' : se détruit proprement, deux fois sans mal', !c.groupe.parent);
    if (process.memoryUsage && id === 'comete') {
      const c2 = await C.creer(id, { THREE, monde, lire, qualite: 'eco' }); check(id + ' : la qualité « eco » se monte aussi', c2.stats().appels <= 5); c2.detruire();
    }
  }
  console.log('— Mémoire et à-coups');
  check('aucune image décodée ne reste ouverte derrière un poste détruit', decodees.ouvertes === 0, decodees.ouvertes + ' sur ' + decodees.total);
  for (const [q, maxi] of [['haute', 76], ['normale', 42], ['eco', 26]]) {
    const r = moteurDeRendu(), poids = {}, monde = { nuit: 0, uniformes: { uPluie: { value: 0 }, uTemps: { value: 0 } }, charge: (n, o) => { poids[n] = o; }, vuDuPoste: () => { poids.vu = (poids.vu || 0) + 1; } }; Object.assign(decodees, { ouvertes: 0, plus: 0, total: 0, tailles: [] });
    const c = await C.creer('comete', { THREE, monde, lire, qualite: q, renderer: r }), st = c.stats(), avant = r.j.octets;
    check(q + ' : ' + maxi + ' Mo de textures au plus', st.texturesMo <= maxi, st.texturesMo + ' Mo, images ' + decodees.tailles.join(' '));
    check(q + ' : une seule image décodée à la fois, toutes refermées', decodees.plus === 1 && decodees.ouvertes === 0, decodees.plus + ' au plus, ' + decodees.ouvertes + ' ouverte(s)');
    const ombre = c.reglages.tOmbre.value; check(q + ' : la carte d’ombre existe avant le premier soleil', q === 'eco' ? !ombre : r.j.vides === 1 && [...r.j.cibles].some((k) => k.depthTexture === ombre), r.j.vides || 0);
    const e = etatVol(); let poste = null; c.groupe.traverse((o) => { if (o.isMesh && o.onBeforeRender.length === 3) poste = o; }); c.groupe.updateMatrixWorld(true); const cam = new THREE.PerspectiveCamera();
    c.maj(e, null, 0.016); poste.onBeforeRender(r, null, cam); r.initTexture(c.reglages.tVif.value); check(q + ' : en s’asseyant, moins de 12 Mo partent vers la carte graphique', r.j.octets - avant < 12 * 1048576, ((r.j.octets - avant) / 1048576).toFixed(1) + ' Mo');
    r.j.octets = 0; r.j.zones = 0; for (let i = 0; i < 300; i++) { e.carburant -= 3; e.altitude += 0.4; e.cap += 0.05; c.maj(e, null, 1 / 60); poste.onBeforeRender(r, null, cam); r.initTexture(c.reglages.tVif.value); }
    const mo = r.j.octets / 1048576 / 5; check(q + ' : écrans lents envoyés par zones', r.j.zones > 5 && mo < 75, mo.toFixed(0) + ' Mo par seconde, ' + r.j.zones + ' zones');
    const pese = poids.poste / 1048576; c.detruire(); check(q + ' : le poste déclare son poids au monde, et le retire en partant', Math.abs(pese - st.texturesMo) < 0.1 && poids.poste === 0 && poids.vu > 300, pese.toFixed(1) + ' Mo, vu ' + poids.vu + ' fois');
  }

  /* dans un monde qui range ses photos en deux morceaux (m.enDeux, monde.js), la couleur du poste passe par lui, elle seule ; ailleurs (la voiture), rien ne change */
  for (const q of ['haute', 'normale', 'eco']) {
    const pris = [], rendus = [], nus = { nuit: 0, uniformes: { uPluie: { value: 0 }, uTemps: { value: 0 } } }, lit = 'vec3 photo( const in float y, const in vec2 t ) { return vec3( y + t.x + t.y ); }';
    const monde = Object.assign({ enDeux: { lire: lit, image: async (im, a) => { const t = new THREE.FramebufferTexture(im.width, im.width); t.teinte = new THREE.FramebufferTexture(im.width / 2, im.width / 2); t.addEventListener('dispose', () => rendus.push(t)); pris.push({ t, l: im.width, a }); im.close(); return t; } } }, nus);
    Object.assign(decodees, { ouvertes: 0, plus: 0, total: 0, tailles: [] });
    const a = await C.creer('comete', { THREE, monde: nus, lire, qualite: q, renderer: moteurDeRendu() }), r = moteurDeRendu(), c = await C.creer('comete', { THREE, monde, lire, qualite: q, renderer: r }), l = { haute: 2048, normale: 1536, eco: 1024 }[q];
    const nuanceurs = (x) => { const n = []; x.groupe.traverse((o) => { if (o.material) n.push(o.material.fragmentShader); }); return n; }, na = nuanceurs(a), nc = nuanceurs(c), neufs = nc.filter((x, i) => x !== na[i]);
    check(q + ' : la couleur du poste, et elle seule, est rangée par le monde, en pleine taille', pris.length === 1 && pris[0].l === l && pris[0].a === (q === 'eco' ? 2 : 4), pris.map((x) => x.l + ' ×' + x.a).join(' '));
    check(q + ' : un seul nuanceur change, il lit la clarté et la teinte, plus l’image d’un bloc', na.length === nc.length && neufs.length === 1 && neufs[0].includes(lit) && neufs[0].includes('photo( texture( tCouleur, vUv.xy ).r, texture( tTeinte, vUv.xy ).rg )') && !/texture\( tCouleur, vUv\.xy \)\.rgb/.test(neufs[0]), neufs.length + ' sur ' + nc.length);
    check(q + ' : il reçoit bien les deux', !!pris[0] && c.reglages.tCouleur.value === pris[0].t && c.reglages.tTeinte.value === pris[0].t.teinte && !a.reglages.tTeinte);
    const gain = l * l * (4 * 1.333 - 2) / 1048576; check(q + ' : ' + gain.toFixed(1) + ' Mo de textures en moins, et le compte le dit', Math.abs(a.stats().texturesMo - c.stats().texturesMo - gain) < 0.11, a.stats().texturesMo + ' → ' + c.stats().texturesMo + ' Mo');
    c.detruire(); a.detruire(); check(q + ' : tout est rendu en partant', rendus.length === 1 && decodees.ouvertes === 0, rendus.length + ' rendue(s), ' + decodees.ouvertes + ' image(s) ouverte(s)');
  }

  console.log('— Vent et temps affichés');
  {
    const V3 = V.creer('comete', { y: 900, vitesse: 115, cap: 40 }), milieu = { vent: (x, y, z, t, s) => { s = s || {}; s.x = -9; s.y = 0; s.z = 0; return s; } }, com = { roulis: 0, tangage: 0, lacet: 0, gaz: 0.6, volets: 0, train: false }, c = await C.creer('comete', { THREE, lire, qualite: 'normale', monde: { nuit: 0, vent: milieu.vent, uniformes: { uPluie: { value: 0 }, uTemps: { value: 0 } } } });
    for (let i = 0; i < 1200; i++) { V.pas(V3, com, milieu, 1 / 60); if (i % 2) c.maj(V3, null, 1 / 30); }
    check('le vent affiché est celui qui pousse l’avion (est, 9 m/s)', Math.abs(c.X.ventDe - 90) < 6 && Math.abs(c.X.ventF / 3.6 - 9) < 1, c.X.ventDe.toFixed(0) + '° / ' + c.X.ventF.toFixed(0) + ' km/h');
    check('la montre du poste donne le temps de vol, même regardé en route', Math.abs(c.X.temps - V3.temps) < 0.04 && V3.temps > 19, c.X.temps.toFixed(1) + ' s');
    const sol = etatVol(); Object.assign(sol, { vv: 0, vi: 0, vsol: 0, auSol: true }); for (let i = 0; i < 1500; i++) c.maj(sol, null, 1 / 30); check('à l’arrêt, il lit celui du décor', Math.abs(c.X.ventDe - 90) < 1, c.X.ventDe.toFixed(0) + '°'); c.detruire();
  }
  let refus = null; try { await C.creer('ligne', { THREE, lire: () => Promise.reject(new Error('coupé')) }); } catch (x) { refus = x; } check('fichier absent : la promesse est refusée, le jeu peut garder l’ancien poste', !!refus);

  console.log('— Écriture');
  const source = fs.readFileSync(path.join(ROOT, 'js/sim/cockpit.js'), 'utf8'), nu = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/"(?:[^"\\\n]|\\.)*"/g, '""').replace(/\/\/.*$/gm, '');
  check('ES5 : ni flèche, ni let/const/class, ni gabarit', !/=>|\b(let|const|class|import|export|async|await)\b|`|\.\.\./.test(nu), (nu.match(/=>|\b(let|const|class|import|export|async|await)\b|`|\.\.\./) || []).join(' '));
  const chaines = (source.match(/'(?:[^'\\\n]|\\.)*'/g) || []); check('apostrophes typographiques dans les textes', !chaines.some((t) => /[a-zàéè]\\'[a-zàéè]/i.test(t)));
  console.log(failures ? '\nFAIL : ' + failures + ' échec(s) sur ' + controles : '\nOK : ' + controles + ' contrôles'); process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
