/*
 * L’avion vu de dehors (js/sim/avion-modeles.js), sans écran : ce que ses toiles peintes prennent sur la carte graphique, et ce qu’elles rendent une fois envoyées.
 * Le relief de la tôle (carte des normales) tient sur deux octets par point ; le nuanceur retrouve le troisième nombre.
 *   node tests/test_avion_modeles.js
 */
'use strict';
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const THREE = (() => { const a = console.warn; console.warn = () => {}; try { return require(path.join(R, 'vendor/three.min.js')); } finally { console.warn = a; } })();
let echecs = 0, controles = 0;
function check(n, c, e) { controles++; if (c) console.log('  OK  ' + n + (e ? '  [' + e + ']' : '')); else { echecs++; console.log('  FAIL ' + n + (e ? '  -> ' + e : '')); } }

/* des toiles factices ; celle des hauteurs (la seule que l’on relit) porte des bosses tirées au sort */
let graine = 5; const alea = () => (graine = (graine * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
function toile() {
  const c = { width: 1, height: 1 }, rien = () => {}, image = (l, h) => ({ width: l, height: h, data: new Uint8ClampedArray(l * h * 4) });
  const ctx = new Proxy({}, { set: (o, k, v) => { o[k] = v; return true; }, get: (o, k) => k in o ? o[k] : /Gradient$/.test(String(k)) ? () => ({ addColorStop: rien }) : k === 'measureText' ? () => ({ width: 10 }) : k === 'createImageData' ? image : k === 'putImageData' ? (im) => { c.peinte = im; } :
    k === 'getImageData' ? (x, y, l, h) => { const im = image(l, h); if (!c.bosses) { c.bosses = new Uint8Array(l * h); for (let i = 0; i < c.bosses.length; i++) c.bosses[i] = alea() < 0.3 ? 128 + 90 * (alea() - 0.5) : 128; } for (let i = 0; i < c.bosses.length; i++) im.data[i * 4] = c.bosses[i]; return im; } : rien });
  c.getContext = () => ctx; return c;
}
global.document = { createElement: toile };
const g = { GG: { sim: {} } }; for (const f of ['avion-vol', 'avion-modeles']) new Function('self', 'globalThis', 'module', fs.readFileSync(path.join(R, 'js/sim', f + '.js'), 'utf8'))(g, g, undefined);
const MO = g.GG.sim.modeles, puce = (t) => { if (t.onUpdate) t.onUpdate(t); };      // la carte graphique a sa copie

for (const id of Object.keys(MO.FICHES)) for (const qualite of id === 'comete' ? ['haute', 'normale', 'eco'] : ['normale']) {
  let dit = 0; const v = MO.creer(id, { THREE, qualite, livree: 0, sansCockpit: true, monde: { nuit: 0, charge: (n, o) => { dit = o; } } }), K = v.K, T = K.A.T, n = T / 2, nom = id + ' (' + qualite + ')';
  const t = K.tex.n, d = t.image.data; K.A.h.width = K.A.h.height = n;      // la toile des hauteurs, rendue après lecture : on la relit pour comparer
  const juste = K.A.normales(qualite === 'eco' ? 1.6 : 1.3).peinte.data;
  check(nom + ' : le relief tient sur deux octets par point, réductions comprises', t.format === THREE.RGFormat && t.image.width === n && t.image.height === n && d.length === n * n * 2 && t.generateMipmaps, t.image.width + '² × ' + (d ? d.length / n / n : 4)); if (!d) { v.detruire(); continue; }
  let ecart = 0, pentes = 0, z = 0; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {      // la première ligne envoyée est celle du bas
    const i = ((n - 1 - y) * n + x) * 2, j = (y * n + x) * 4, a = d[i] / 255 * 2 - 1, b = d[i + 1] / 255 * 2 - 1; ecart = Math.max(ecart, Math.abs(d[i] - juste[j]), Math.abs(d[i + 1] - juste[j + 1])); if (d[i] !== 128) pentes++;
    z = Math.max(z, Math.abs(Math.sqrt(Math.max(1 - a * a - b * b, 0)) - (juste[j + 2] / 255 * 2 - 1)));
  }
  check(nom + ' : les mêmes pentes que la carte à quatre octets, et le troisième nombre se retrouve', ecart <= 1 && pentes > n * n / 20 && z < 0.012, ecart + '/255 au pire, z à ' + z.toFixed(4) + ' près, ' + Math.round(100 * pentes / n / n) + ' % de points en pente');
  /* le vrai nuanceur de three, passé par la matière du corps */
  let corps = null; v.exterieur.traverse((o) => { if (!corps && o.isSkinnedMesh) corps = o; }); const s = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader }; corps.material.onBeforeCompile(s);
  const tangente = (s.fragmentShader.split('#elif defined( USE_NORMALMAP_TANGENTSPACE )')[1] || '').split('#elif')[0];
  check(nom + ' : le nuanceur lit deux nombres et calcule le troisième', corps.material.normalMap === t && /vec3 mapN = vec3\( texture2D\( normalMap, vNormalMapUv \)\.xy \* 2\.0 - 1\.0, 0\.0 \); mapN\.z = sqrt\(/.test(tangente) && !/\.xyz/.test(tangente), tangente.trim().split('\n')[0].slice(0, 70));
  check(nom + ' : son poids est dit au monde', Math.abs(dit - (T * T * 4 + n * n * 4 + n * n * 2) * 4 / 3) < T * T * 0.02, (dit / 1048576).toFixed(1) + ' Mo');
  ['c', 'm', 'n'].forEach((k) => puce(K.tex[k])); check(nom + ' : une fois sur la carte graphique, les toiles et les pentes sont rendues', K.A.c.width === 1 && K.A.m.width === 1 && t.image.data === null);
  const vu = t.version; v.livree(1); check(nom + ' : une autre livrée renvoie tout', t.version === vu + 1 && t.image.data.length === n * n * 2 && K.A.c.width === T);
  let rendues = 0; ['c', 'm', 'n'].forEach((k) => K.tex[k].addEventListener('dispose', () => rendues++)); v.detruire(); check(nom + ' : tout est rendu en partant', rendues === 3);
}
/* les nuages se dessinent après l’avion (39 à 40) et ne regardent pas ce qui est transparent : ses vitres, ses feux et ses traînées passent par-dessus eux dès qu’aucun ne peut être devant lui */
for (const id of Object.keys(MO.FICHES)) {
  const decor = { degage: false }, scene = new THREE.Group(), v = MO.creer(id, { THREE, qualite: 'normale', livree: 0, sansCockpit: true, monde: { nuit: 1, decor } }), e = { x: 0, y: 9000, z: 0, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: -150 }, vv: 150, vi: 150, regime: 0.8, train: 0, hauteur: 9000, auSol: false };
  scene.add(v.groupe); v.trainees(true); v.fumeeVoltige(true); const rangs = () => { const l = []; e.z -= 7; v.maj(e, 0.05); scene.traverse((o) => { if (o.material && o.material.transparent && o.renderOrder > 1) l.push(o.renderOrder); }); return l; }; rangs();
  const avant = rangs(), pied = () => { const l = []; scene.traverse((o) => { if (o.renderOrder === 1) l.push(o); }); return l.length; }; decor.degage = true; const apres = rangs(), p = pied(); decor.degage = false; const retour = rangs();
  check(id + ' : ses pièces transparentes viennent après les nuages quand rien ne peut le cacher, avant eux sinon', avant.length >= 4 && Math.max(...avant) < 38 && apres.every((r, i) => r === avant[i] + 40) && Math.max(...apres) < 50 && p === 1 && retour.join() === avant.join(), avant.join(' ') + ' puis ' + apres.join(' '));
  const pose = MO.creer(id, { THREE, qualite: 'normale', livree: 0, sansCockpit: true, fixe: true, monde: { nuit: 1, decor: { degage: true } } }), l = []; pose.maj(e, 0.05); pose.groupe.traverse((o) => { if (o.material && o.material.transparent) l.push(o.renderOrder); }); check(id + ' : posé dans le décor, il reste derrière les nuages', Math.max(...l) < 38, l.join(' ')); v.detruire(); pose.detruire();
}
console.log(echecs ? '\nFAIL : ' + echecs + ' échec(s) sur ' + controles : '\nOK : ' + controles + ' contrôles'); process.exit(echecs ? 1 : 0);
