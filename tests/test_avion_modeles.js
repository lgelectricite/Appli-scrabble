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
  check(nom + ' : le bord de l’ombre portée est dosé d’un point de la carte à l’autre, sans dents de scie', s.fragmentShader.split('so += wj * li;').length === 2 && !/1\.0 \/ 17\.0/.test(s.fragmentShader));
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
/*
 * Le train des avions de ligne. Rentré, il tient dans l’aile et dans le ventre : l’avion est dessiné à plat, sans couleurs, dans un tampon de profondeur ; de haut et de tout autour, puis de dessous, on compte ce
 * qui se voit du train. En se couchant, la contrefiche reste accrochée à sa jambe.
 */
const DU_TRAIN = /^(retrait|jambe|roue|bras|bogie|bielle)/, PAS = 0.04;
function sommets(K, geo) { const p = geo.attributes.position.array, si = geo.attributes.skinIndex.array, r = new Float32Array(p.length); for (let i = 0; i < p.length; i += 3) { const m = K.S.os[si[i / 3 * 4]].m; for (let k = 0; k < 3; k++) r[i + k] = m[k * 4] * p[i] + m[k * 4 + 1] * p[i + 1] + m[k * 4 + 2] * p[i + 2] + m[k * 4 + 3]; } return r; }
/* en cm², pièce par pièce, ce que l’on voit du train depuis la direction (site, azimut) ; azimut 0 : de derrière. perce : seulement ce qui passe au travers d’un volet */
function vus(K, geo, site, az, perce) {
  const P = sommets(K, geo), ix = geo.index.array, si = geo.attributes.skinIndex.array, os = K.S.os, e = site * Math.PI / 180, a = az * Math.PI / 180, d = [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)], u = [Math.cos(a), 0, -Math.sin(a)], v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const n = P.length / 3, A = new Float32Array(n), B = new Float32Array(n), D = new Float32Array(n), le = (i, q) => P[i * 3] * q[0] + P[i * 3 + 1] * q[1] + P[i * 3 + 2] * q[2], train = os.map((o) => DU_TRAIN.test(o.nom)); let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
  for (let i = 0; i < n; i++) { A[i] = le(i, u); B[i] = le(i, v); D[i] = le(i, d); if (train[si[i * 4]]) { a0 = Math.min(a0, A[i]); a1 = Math.max(a1, A[i]); b0 = Math.min(b0, B[i]); b1 = Math.max(b1, B[i]); } }
  const L = Math.ceil((a1 - a0) / PAS) + 1, H = Math.ceil((b1 - b0) / PAS) + 1, Z = new Float32Array(L * H).fill(-1e9), Q = new Int16Array(L * H).fill(-1), W = perce && new Uint8Array(L * H), r = {};
  for (let t = 0; t < ix.length; t += 3) {
    const [i, j, k] = [ix[t], ix[t + 1], ix[t + 2]], X = [i, j, k].map((q) => (A[q] - a0) / PAS), Y = [i, j, k].map((q) => (B[q] - b0) / PAS), s = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (Math.abs(s) < 1e-9) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(...Y))); y <= Math.min(H - 1, Math.floor(Math.max(...Y))); y++) for (let x = Math.max(0, Math.ceil(Math.min(...X))); x <= Math.min(L - 1, Math.floor(Math.max(...X))); x++) {
      const p = ((x - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (y - Y[0])) / s, q = ((X[1] - X[0]) * (y - Y[0]) - (x - X[0]) * (Y[1] - Y[0])) / s; if (p < 0 || q < 0 || p + q > 1) continue;
      const z = D[i] + (D[j] - D[i]) * p + (D[k] - D[i]) * q, m = y * L + x; if (perce && /^volet/.test(os[si[i * 4]].nom)) W[m] = 1; if (z > Z[m]) { Z[m] = z; Q[m] = train[si[i * 4]] ? si[i * 4] : -1; }
    }
  }
  if (perce) W.forEach((w, m) => { if (!w) Q[m] = -1; });
  for (const q of Q) if (q >= 0) r[os[q].nom.replace(/[P\d-]+$/, '')] = (r[os[q].nom.replace(/[P\d-]+$/, '')] || 0) + PAS * PAS * 1e4; return r;
}
for (const id of ['comete', 'zenith']) {
  const v = MO.creer(id, { THREE, qualite: 'normale', livree: 0, sansCockpit: true, fixe: true, monde: { nuit: 0 } }), K = v.K, os = K.S.os, pose = (train, volets) => v.maj({ x: 0, y: 900, z: 0, regime: 0.7, train, volets, hauteur: 900, auSol: false, vi: 120, vsol: 120 }, 0); let geo = null; v.exterieur.traverse((o) => { if (!geo && o.isSkinnedMesh) geo = o.geometry; });
  let pire = 0, ou = ''; for (const train of [0, 0.25]) { pose(train, 0); for (const site of [25, 50, 90]) for (let az = 0; az < (site === 90 ? 1 : 360); az += 30) { const s = Object.values(vus(K, geo, site, az)).reduce((a, b) => a + b, 0); if (s > pire) { pire = s; ou = ', à ' + site + '° de haut, ' + az + '° de côté, train à ' + train; } } }
  check(id + ' : train rentré, rien n’en dépasse au-dessus de l’aile', pire < 1000, Math.round(pire) + ' cm² au pire' + ou);
  /* aux crans de décollage, volets sortis et train déjà rentré : 1 146 cm² de jambe perçaient le volet de la Comète, un éclat clair dans la vue de l’aile */
  if (id === 'comete') { const l = [0.25, 0.5].map((f) => { pose(0, f); return Object.values(vus(K, geo, 90, 0, true)).reduce((a, b) => a + b, 0); }); check(id + ' : … volets de décollage sortis non plus', Math.max(...l) < 100, l.map(Math.round).join(' et ') + ' cm²'); }
  pose(0, 0); const bas = vus(K, geo, -90, 0); check(id + ' : … ni en dessous : les roues ne se voient pas, et chaque jambe a sa trappe au ras de l’aile', !bas.roue && !bas.bogie && (bas.jambe || 0) < 300 && bas.bras > 25000, JSON.stringify(bas, (k, x) => typeof x === 'number' ? Math.round(x) : x));
  const p = geo.attributes.position.array, si = geo.attributes.skinIndex.array, ix = geo.index.array, trous = []; let mobiles = 0;
  os.forEach((o, n) => { if (!/^(volet|aileron|aero|bec)/.test(o.nom)) return; mobiles++; const l = []; for (let t = 0; t < ix.length; t += 3) if (si[ix[t] * 4] === n) { const x = [0, 1, 2].map((k) => p[ix[t + k] * 3]); l.push([Math.min(...x), Math.max(...x)]); } l.sort((a, b) => a[0] - b[0]); let fin = l[0][1]; for (const [a, b] of l) { if (a > fin + 1e-3) trous.push(o.nom + ' à ' + a.toFixed(2) + ' m'); fin = Math.max(fin, b); } });
  check(id + ' : volets, ailerons et becs sont chacun d’un seul tenant : pas de fente au travers de l’aile', mobiles >= 12 && !trous.length, trous.join(', ') || mobiles + ' pièces');
  let ecart = 0, court = 9, long = 0; const va = (m, q) => [0, 1, 2].map((k) => m[k * 4] * q[0] + m[k * 4 + 1] * q[1] + m[k * 4 + 2] * q[2] + m[k * 4 + 3]);
  const fiches = os.map((o, i) => { if (!/^bielle/.test(o.nom)) return null; const pts = []; for (let k = 0; k < si.length; k += 4) if (si[k] === i) pts.push([p[k / 4 * 3], p[k / 4 * 3 + 1], p[k / 4 * 3 + 2]]); const loin = (q) => Math.hypot(q[0] - o.px, q[1] - o.py), l = Math.max(...pts.map(loin)), b = pts.filter((q) => loin(q) > l * 0.8), bout = [0, 1, 2].map((k) => (Math.min(...b.map((q) => q[k])) + Math.max(...b.map((q) => q[k]))) / 2); return { o, bras: os[K.S.noms[o.nom.replace('bielle', 'bras')]], bout }; }).filter(Boolean);
  for (let t = 0; t <= 1.001; t += 0.05) { pose(t, 0); for (const f of fiches) { const a = va(f.o.m, f.bout), b = va(f.bras.m, f.bout); ecart = Math.max(ecart, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); court = Math.min(court, f.o.e); long = Math.max(long, f.o.e); } }
  check(id + ' : en se couchant, chaque contrefiche raccourcit et reste accrochée à sa jambe', fiches.length === 2 && ecart < 0.03 && court < 0.5 && long < 1.1, fiches.length + ' contrefiches, à ' + (ecart * 100).toFixed(1) + ' cm près, longueur de ' + court.toFixed(2) + ' à ' + long.toFixed(2)); v.detruire();
}
/* une jambe en panne (js/sim/avion-systemes.js : 0,18 au plus) reste rentrée, et les autres sortent */
for (const id of ['pelican', 'comete', 'zenith']) {
  const v = MO.creer(id, { THREE, qualite: 'normale', livree: 0, sansCockpit: true, fixe: true, monde: { nuit: 0 } }), K = v.K, os = K.S.os; let geo = null; v.exterieur.traverse((o) => { if (!geo && o.isSkinnedMesh) geo = o.geometry; });
  const p = geo.attributes.position.array, si = geo.attributes.skinIndex.array, bas = (jambes) => { v.maj({ x: 0, y: 900, z: 0, regime: 0.7, train: 1, volets: 0, hauteur: 900, auSol: false, vi: 120, vsol: 120, effets: jambes ? { train: { jambes } } : undefined }, 0);
    return [0, 1, 2].map((j) => { let y = 9; K.train.filter((w, n) => (w.de === undefined ? n : w.de) === j).forEach((w) => { const m = os[w.roue].m; for (let k = 0; k < si.length; k += 4) if (si[k] === w.roue) { const q = k / 4 * 3; y = Math.min(y, m[4] * p[q] + m[5] * p[q + 1] + m[6] * p[q + 2] + m[7]); } }); return y; }); };
  const sain = bas(null), mal = []; for (let j = 0; j < 3; j++) { const r = [1, 1, 1]; r[j] = 0.18; const l = bas(r); l.forEach((y, i) => { if (i === j ? y < sain[i] + 0.3 : Math.abs(y - sain[i]) > 1e-6) mal.push('jambe ' + j + ' en panne, roue ' + i + ' à ' + y.toFixed(2) + ' m au lieu de ' + sain[i].toFixed(2)); }); }
  check(id + ' : une jambe de train en panne reste rentrée, les deux autres sortent', !mal.length && sain.every((y) => y < -1), mal.join(' ; ') || sain.map((y) => y.toFixed(2)).join(', ') + ' m'); v.detruire();
}
console.log(echecs ? '\nFAIL : ' + echecs + ' échec(s) sur ' + controles : '\nOK : ' + controles + ' contrôles'); process.exit(echecs ? 1 : 0);
