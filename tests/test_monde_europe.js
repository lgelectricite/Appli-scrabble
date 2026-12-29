/*
 * Tests du monde en Europe (js/sim/monde.js), sans écran : vrai THREE, vraies données de la Côte d’Azur, base et échantillon de l’Europe, moteur de rendu factice et horloge fixe.
 * 1. sans Europe, tout est comme avant : la physique, ce que reçoit la carte graphique et les nuanceurs (empreintes gelées, pour un monde ouvert comme l’ouvre la voiture) ;
 *    l’avion range ses photos en deux morceaux : le reste du monde est le même, chaque photo arrive entière, le tout tient dans sa mémoire et dans les seize textures d’un iPhone ;
 *    une carte graphique qui ne sait pas les ranger ainsi les garde d’un bloc ;
 * 2. le vent, le même partout en absolu, sans à-coup quand il change en route ;
 * 3. le relief qui suit l’avion : exactement le sol, coins sur un multiple absolu, relu là où il a changé ;
 * 4. l’origine glisse : rien ne bouge, ni ciel, ni vagues, ni nuages, ni lampe du soleil ;
 * 5. le ciel d’ici : soleil, lune, pôle et nord, de Lisbonne à Moscou, sans saut ;
 * 6. la zone détaillée dort loin de chez elle, se réveille au retour, rend sa mémoire ; réseau coupé, pièces absentes, fermeture en plein chargement.
 *   node tests/test_monde_europe.js            node tests/test_monde_europe.js empreintes   (affiche les empreintes, sans comparer)
 *   MONDE=chemin/monde.js                      essaie une autre version
 */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), ROOT = path.join(__dirname, '..');
global.self = global;
/* horloge fixe : deux centièmes de milliseconde par lecture, pour que les tranches de calcul soient les mêmes sur toutes les machines */
let horloge = 0;
Object.defineProperty(global, 'performance', { configurable: true, value: { now: () => (horloge += 0.02) } });
function ctx2d() {
  const t = {}, deg = { addColorStop() {} };
  return new Proxy(t, { get: (o, k) => k in o ? o[k] : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => deg, set: (o, k, v) => { o[k] = v; return true; } });
}
global.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: ctx2d }) };
const image = (l, h) => ({ width: l, height: h || l, close() { this.ferme = true; } });
global.createImageBitmap = (i, a, y, l, h) => Promise.resolve(typeof a === 'object' ? image(a.resizeWidth, a.resizeHeight) : image(l, h));
const dit = console.warn; console.warn = (...a) => { if (!/build\/three/.test(String(a[0]))) avertis.push(a.map(String).join(' ')); }; const avertis = [];
const TROIS = require(path.join(ROOT, 'vendor/three.min.js'));
class Reflets { fromEquirectangular(t, c) { return c || { texture: new TROIS.Texture(), dispose() {} }; } dispose() {} }
const THREE = global.THREE = Object.assign({}, TROIS, { PMREMGenerator: Reflets });
const O = require(path.join(ROOT, 'js/sim/outils.js')), A = require('./aide_europe.js'), EU = A.EU;
const MO = require(process.env.MONDE ? path.resolve(process.env.MONDE) : path.join(ROOT, 'js/sim/monde.js')), GG = global.GG;

let echecs = 0, controles = 0; const montre = process.argv[2] === 'empreintes';
function check(n, c, e) {
  controles++;
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { echecs++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}
const GELE = { physique: '06df61152be647235ddcb6e2', calculs: '19fe8d328e0aae1c6bd8210d', nuanceurs: '4ddc40caff55dbe49ba993cc' };

/* ================================================================== le banc */
const CARTES = ['relief', 'rivage', 'loin', 'vegetation', 'routes', 'batiments'];
function donnees(refus) {
  const D = path.join(ROOT, 'data/cote-azur/'), d = { monde: JSON.parse(fs.readFileSync(D + 'monde.json', 'utf8')), demandes: [], refus: !!refus };
  CARTES.forEach((n) => { d[n] = O.lirePaquet(A.lis(D + n + '.bin')); });
  d.image = (c) => { d.demandes.push(c); return d.refus ? Promise.reject(new Error('réseau coupé')) : Promise.resolve(image(/loin/.test(c) ? 2048 : 1024)); };
  return d;
}
/* moteur de rendu : compte les textures vivantes, garde ce que chacune a reçu (recu), et vérifie que chaque morceau tient dans la sienne, à l’endroit, jamais dans celle qui est à l’écran (affiche).
   Des photos en deux morceaux il garde, étage par étage, les lignes écrites (lignes) ; bleue : il n’y écrit rien, comme une carte graphique qui ne saurait pas */
function moteur(bleue) {
  const vives = new Set(), finies = new WeakSet(), recu = new WeakMap(), lignes = new WeakMap(); let cible = null, vue = null, niveau = 0, source = null;
  const gl = new Proxy({
    getParameter: () => null, uniform3i: (u, n) => { niveau = n; }, framebufferTexture2D: (a, b, c, t, n) => { cible = t && { t, n }; },
    readPixels(x, y, l, h, f, g, v) { const e = !bleue && (lignes.get(cible.t) || [])[cible.n]; v.set(!e || !e.has(y) ? [0, 0, 0, 255] : cible.t.format === THREE.RedFormat ? [111, 0, 0, 255] : [207, 127, 0, 255]); },
    drawArrays() {
      const t = cible.t, c = Math.max(1, t.image.width >> cible.n), [x, y, l, h] = vue; if (finies.has(t)) r.fautes.push('étage écrit dans une photo rendue'); if (t === r.affiche()) r.fautes.push('étage écrit dans la photo affichée');
      if (x || l !== c || y < 0 || y + h > c) r.fautes.push('étage ' + cible.n + ' écrit de travers : ' + vue + ' dans ' + c); if (!source || !vives.has(source) || Math.max(1, source.image.height >> niveau) < h) r.fautes.push('étage ' + cible.n + ' sans sa source');
      if (!lignes.has(t)) lignes.set(t, []); const e = lignes.get(t)[cible.n] || (lignes.get(t)[cible.n] = new Set()); for (let j = y; j < y + h; j++) e.add(j);
    }
  }, { get: (o, k) => k in o ? o[k] : /^[A-Z][A-Z0-9_]*$/.test(k) ? k : /^create/.test(k) ? () => ({}) : () => null });
  const etat = new Proxy({ buffers: { depth: { setTest() {} }, color: { setMask() {} } }, viewport: (v) => { vue = v.toArray(); }, bindTexture: (g, t) => { source = t; } }, { get: (o, k) => k in o ? o[k] : () => {} }), r = {
    vives, recu, lignes, fautes: [], state: etat, getContext: () => gl, properties: { get: (t) => ({ __webglTexture: t }) }, getRenderTarget: () => null, setRenderTarget() {}, affiche: () => null, capabilities: { getMaxAnisotropy: () => 8, isWebGL2: true }, shadowMap: {}, info: { render: { calls: 0, triangles: 0 }, memory: { textures: 0, geometries: 0 } },
    initTexture(t) {
      if (vives.has(t)) return; vives.add(t);
      if (t.image && ArrayBuffer.isView(t.image.data)) recu.set(t, t.image.data.slice());
      const f = () => { vives.delete(t); finies.add(t); t.removeEventListener('dispose', f); }; t.addEventListener('dispose', f);
    },
    copyTextureToTexture(p, s, t) {
      if (finies.has(t)) r.fautes.push('morceau envoyé à une texture rendue'); r.initTexture(t);
      const c = t.format === THREE.RGBAFormat ? 4 : 1, i = s.image;
      if (!i) { r.fautes.push('morceau vide'); return; } if (i.ferme) r.fautes.push('morceau déjà rendu');
      if (p.x + i.width > t.image.width || p.y + i.height > t.image.height) r.fautes.push('morceau hors de sa texture');
      if (t === r.affiche()) r.fautes.push('morceau envoyé à la texture affichée');
      if (t.flipY) r.fautes.push('morceau retourné');
      if (!s.isDataTexture) return;
      if (i.data.length !== i.width * i.height * c) r.fautes.push('morceau de ' + i.data.length + ' valeurs pour ' + i.width + ' × ' + i.height);
      if (c * i.width * i.data.BYTES_PER_ELEMENT % t.unpackAlignment) r.fautes.push('lignes mal alignées');
      if (!recu.has(t)) recu.set(t, new i.data.constructor(t.image.width * t.image.height * c)); recu.get(t).set(i.data, p.y * t.image.width * c);
    },
    getDrawingBufferSize: (v) => v.set(844, 390), compileAsync: () => Promise.resolve(), clearDepth() {}, dispose() {}
  };
  return r;
}
/* un sol d’Europe factice, qui pose les vraies tuiles de l’échantillon ; à la demande, il refuse de naître */
function sol(o) {
  o = o || {};
  const S = { glisse: [0, 0], maj: 0, attente: 0, prets: 0, complet: true };
  GG.sim.europeSol = {
    creer(c) {
      if (o.casse) throw new Error('sol en panne');
      S.E = c.sol;
      return {
        maj() { S.maj++; }, deplacer(x, z) { S.glisse[0] += x; S.glisse[1] += z; }, croisiere(v) { S.croise = v; }, detruire() { S.detruit = true; },
        stats: () => ({ tuiles: 0, affichees: 0, triangles: 0, octets: 0, attente: S.attente }),
        preparer(x, y, z) {
          const X = x + c.sol.origine.x, Z = z + c.sol.origine.z, r = 9000;
          function descend(n, i, j) {
            const C = 4096 * Math.pow(2, n), l = i * C <= X + r && (i + 1) * C >= X - r && j * C <= Z + r && (j + 1) * C >= Z - r ? A.famille(A.base(), n, i, j) : null;
            if (l) l.forEach((t, k) => { if (!t) return; if (!c.sol.tuile(t.n, t.i, t.j)) c.sol.poser(t); if (!t.mer && t.n > 0) descend(n - 1, 2 * i + (k & 1), 2 * j + (k >> 1)); });
          }
          for (let i = -1; i < 1; i++) for (let j = -1; j < 1; j++) descend(10, i, j);
          S.prets++; return Promise.resolve(S.complet);
        }
      };
    }
  };
  return S;
}
const origine = (X, Z) => Math.abs(X) < 57344 && Math.abs(Z) < 49152 ? { x: 0, z: 0 } : { x: Math.round(X / 4096) * 4096, z: Math.round(Z / 4096) * 4096 };
/* un monde ouvert : w.vole(X, Y, Z, n) place la caméra en absolu et fait n images ; l’origine suit la règle du jeu */
async function ouvre(o) {
  const don = o.donnees || donnees(), r = moteur(o.bleue), sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, 844 / 390, 1, 420000), org = o.X === undefined ? { x: 0, z: 0 } : origine(o.X, o.Z);
  const q = { donnees: don, renderer: r, scene: sc, qualite: o.qualite || 'normale', depart: { x: (o.X || 0) - org.x, y: o.y || 1000, z: (o.Z || 0) - org.z }, heure: o.heure === undefined ? 11 : o.heure, sansDecor: true, limites: o.limites };
  if (o.europe) q.europe = o.europe; else if (o.X !== undefined) q.europe = { base: A.base(), origine: org };
  const m = await MO.creer(q), w = { m, r, sc, cam, don, O: m.origine || { x: 0, z: 0 } };
  w.place = (X, y, Z) => {
    const a = X - w.O.x, b = Z - w.O.z;
    if (m.deplacer && !o.fixe) { const g = Math.max(Math.abs(a), Math.abs(b)) > 32768 || (w.O.x || w.O.z) && Math.abs(X) < 57344 && Math.abs(Z) < 49152 ? origine(X, Z) : w.O; if (g.x !== w.O.x || g.z !== w.O.z) m.deplacer(g.x - w.O.x, g.z - w.O.z); }
    cam.position.set(X - w.O.x, y, Z - w.O.z); cam.lookAt(X - w.O.x + 100, y - 20, Z - w.O.z + 60); cam.updateMatrixWorld();
  };
  w.images = async (n, dt) => { for (let i = 0; i < n; i++) { m.maj(dt === undefined ? 1 / 60 : dt, cam, cam.position); if (i % 4 === 0) await new Promise((ok) => setImmediate(ok)); } };
  w.vole = async (X, y, Z, n, dt) => { w.place(X, y, Z); await w.images(n || 1, dt); };
  w.prepare = async (X, y, Z) => { w.place(X, y, Z); await m.preparer(cam.position.x, cam.position.y, cam.position.z, cam); };
  return w;
}

/* ================================================================== empreintes */
function empreinte(f) { const h = crypto.createHash('sha256'); f(h); return h.digest('hex').slice(0, 24); }
function valeur(h, v) {
  if (v === null || v === undefined) h.update('rien');
  else if (typeof v === 'number') h.update(Buffer.from(new Float64Array([v]).buffer));
  else if (ArrayBuffer.isView(v)) h.update(Buffer.from(v.buffer, v.byteOffset, v.byteLength));
  else if (v.isTexture) { h.update('T' + (v.image ? v.image.width + 'x' + v.image.height : '')); if (v.image && ArrayBuffer.isView(v.image.data)) valeur(h, v.image.data); }
  else if (Array.isArray(v)) v.forEach((x) => valeur(h, x));
  else if (v.elements) v.elements.forEach((x) => valeur(h, x));
  else if (typeof v === 'object') Object.keys(v).filter((k) => typeof v[k] === 'number').sort().forEach((k) => valeur(h, v[k]));
  else h.update(String(v));
}
/* le texte que reçoit le compilateur sans les macros EUROPE et DEUX : branches mortes ôtées, une ligne par instruction, dans l’ordre alphabétique (les morceaux sont assemblés autrement) */
function depouille(t) {
  const pile = [], l = [];
  t = t.replace(/^#define (LIREN?|PAYS)\(.*\n/gm, '').replace(/\bPAYS\( (.*) \);$/gm, 'texture2D( uLoin, $1 ).rgb;').replace(/\bLIRE\( (\w+), \w+, (\w+) \)/g, 'texture2D( $1, $2 ).rgb').replace(/\bLIREN\( (\w+), \w+, (\w+), (.*) \);$/gm, 'textureLod( $1, $2, $3 ).rgb;');
  t.split('\n').forEach((x) => {
    const s = x.trim(); let k;
    if (/^#(ifdef|ifndef)\s+(EUROPE|FONDU|DEUXL?)\b/.test(s)) { pile.push({ e: true, vif: /^#ifndef/.test(s) }); return; }
    if (/^#if\b.*defined\(\s*EUROPE\s*\)/.test(s)) { pile.push({ e: true, vif: false }); return; }
    if (/^#if/.test(s)) pile.push({ e: false, vif: true });
    k = pile[pile.length - 1];
    if (/^#elif defined\(\s*EUROPE\s*\)/.test(s)) { k.mort = true; return; }
    if (/^#(else|elif)/.test(s) && k && k.e) { k.vif = !k.vif; return; }
    if (/^#(else|elif|endif)/.test(s) && k && k.mort) { k.mort = false; if (!/^#endif/.test(s)) return; }
    if (/^#endif/.test(s)) { pile.pop(); if (k.e) return; }
    if (s === 'vec2 coin = mZone.xy;') return;                // le coin de la zone, sous son petit nom
    if (s && pile.every((p) => p.vif && !p.mort)) l.push(s.replace(/\s+/g, ' ').replace(/\bcoin\.([xy])\b/g, 'mZone.$1'));
  });
  return l.sort().join('\n');
}

(async () => {
  /* ---------------------------------------------------------------- 1. sans Europe */
  console.log('--- Sans Europe ---');
  let hasard = 1; const alea = () => (hasard = (hasard * 48271) % 2147483647) / 2147483647;
  const ph = MO.physique(donnees()), fP = empreinte((h) => {
    ph.reglerVent({ de: 40, force: 11, rafales: 6 });
    for (let k = 0; k < 20000; k++) {
      const g = k % 3 ? 1 : 4, x = (alea() - 0.5) * 58000 * g, z = (alea() - 0.5) * 42000 * g;
      ['hauteur', 'distRivage', 'vegetation', 'densiteVille'].forEach((f) => valeur(h, ph[f](x, z))); valeur(h, ph.normale(x, z, {})); h.update(ph.sol(x, z).type); valeur(h, ph.vent(x, (k % 97) * 40, z, k * 0.31, {}));
    }
    for (let q = 0; q < 24; q += 0.25) valeur(h, MO.astre(q, 13, 0.1, {}));
  });
  GG.sim.europeSol = null;
  const promene = async (o) => {
    const w = await ouvre(Object.assign({ y: 700, heure: 17 }, o));
    w.m.meteo({ nuages: 0.5, base: 900, visibilite: 25000, houle: 0.4, vent: { de: 60, force: 9, rafales: 3 } });
    for (let k = 0; k < 120; k++) await w.vole(-4000 + k * 90, 700 + k * 12, 2000 - k * 40, 1);
    w.m.heure(22.5); await w.images(60); return w;
  };
  const calculs = (w, sauf) => empreinte((h) => {
    Object.keys(w.m.uniformes).sort().forEach((k) => { if (sauf && sauf.test(k)) return; h.update(k); valeur(h, w.m.uniformes[k].value); });
    w.sc.traverse((o) => { h.update(o.type + o.renderOrder + o.visible); valeur(h, o.position); if (o.geometry) Object.keys(o.geometry.attributes).sort().forEach((k) => valeur(h, o.geometry.attributes[k].array)); });
    [w.m.exposition, w.m.nuit, w.r.toneMappingExposure].forEach((v) => valeur(h, v));
  });
  const w0 = await promene({ limites: {} }), fC = calculs(w0);
  const textes = {}; w0.sc.traverse((o) => { [].concat(o.material || []).forEach((t) => { if (t.vertexShader) textes[depouille(t.vertexShader) + '\n####\n' + depouille(t.fragmentShader) + '\n' + JSON.stringify(t.defines || {})] = 1; }); });
  const fN = empreinte((h) => { Object.keys(textes).sort().forEach((t) => h.update(t)); ['uniformes', 'brume', 'ombreUniformes', 'ombre'].forEach((k) => h.update(depouille(MO.glsl[k]))); });
  if (montre) console.log("const GELE = { physique: '" + fP + "', calculs: '" + fC + "', nuanceurs: '" + fN + "' };");
  else {
    check('physique de la zone : les mêmes nombres, au bit près', fP === GELE.physique, fP); check('calculs, textures, géométries et lumières : les mêmes', fC === GELE.calculs, fC); check('nuanceurs : le même texte, une fois ôté ce qui n’est qu’à l’Europe', fN === GELE.nuanceurs, fN);
  }
  check('rien de l’Europe sur le monde', !w0.m.europe && !w0.m.origine && !w0.m.base && !w0.m.etat && !w0.m.solPret && w0.m.pistes === w0.don.monde.pistes && w0.m.nord() === 0);
  /* l’ombre du relief, pour ce que le monde habille : là où est le sommet, ou plus bas si le matériau dit de combien */
  const habille = (opt) => { const mt = w0.m.habiller(new THREE.MeshLambertMaterial(), opt), L = THREE.ShaderLib.lambert, s = { uniforms: {}, vertexShader: L.vertexShader, fragmentShader: L.fragmentShader }; mt.onBeforeCompile(s, null); return { v: s.vertexShader, f: s.fragmentShader, cle: mt.customProgramCacheKey() }; };
  const nu = habille(), pied = habille({ pied: 'aPied' });
  check('habiller : l’ombre du relief se lit au pied si le matériau le demande, et rien d’autre ne change', nu.v.includes('vec3 pm = vBrumeRel + cameraPosition; vOmbreMonde = ') && pied.v !== nu.v && pied.v.replace(' pm.y -= aPied;', '') === nu.v && pied.f === nu.f && pied.cle !== nu.cle, nu.cle + ' ; ' + pied.cle);
  /* tout autour de la zone, le sol que l’on touche est celui que l’on voit : les triangles de la bande qui coud les deux reliefs, puis ceux du reste du pays, pris au dessin lui-même */
  const L = MO._relieurLoin(ph), Z = ph.zone, b0 = { x0: Z.x0 - 128, x1: Z.x0 + Z.l + 128, z0: Z.z0 - 320, z1: Z.z0 + Z.h + 320 }, cases = new Map(), CA = 800, PAYS = 102400; L.travaux.forEach((t) => { for (let i = 0; i < t.n; i++) t.f(i); });
  for (let t = 0; t < L.idx.length; t += 3) {
    const q = [0, 1, 2].map((k) => L.pos.slice(L.idx[t + k] * 3, L.idx[t + k] * 3 + 3)), xs = q.map((p) => p[0]), zs = q.map((p) => p[2]), d = (xs[1] - xs[0]) * (zs[2] - zs[0]) - (xs[2] - xs[0]) * (zs[1] - zs[0]);
    if (Math.abs(d) < 1e-3 || xs.concat(zs).some((c) => Math.abs(c) > PAYS)) continue;      // les murs, debout, et le cadre de mer
    for (let i = Math.floor(Math.min(...xs) / CA); i <= Math.floor(Math.max(...xs) / CA); i++) for (let j = Math.floor(Math.min(...zs) / CA); j <= Math.floor(Math.max(...zs) / CA); j++) { const c = i + ' ' + j; if (!cases.has(c)) cases.set(c, []); cases.get(c).push([q, d]); }
  }
  const vu = (x, z) => { let h = null; (cases.get(Math.floor(x / CA) + ' ' + Math.floor(z / CA)) || []).forEach(([q, d]) => { const X = x - q[0][0], Y = z - q[0][2], u = (X * (q[2][2] - q[0][2]) - (q[2][0] - q[0][0]) * Y) / d, v = ((q[1][0] - q[0][0]) * Y - X * (q[1][2] - q[0][2])) / d; if (u > -1e-7 && v > -1e-7 && u + v < 1 + 1e-7) h = q[0][1] + u * (q[1][1] - q[0][1]) + v * (q[2][1] - q[0][1]); }); return h; };
  let n = 0, trous = 0, pireB = 0, marche = 0, terre = 0, pireP = 0, terreP = 0;
  while (n < 40000) {
    const x = b0.x0 + alea() * (b0.x1 - b0.x0), z = b0.z0 + alea() * (b0.z1 - b0.z0); if (ph.dedans(x, z)) continue; n++;
    const v = vu(x, z), e = Math.abs(ph.hauteur(x, z) - v); if (v === null) trous++; else if (e > pireB) pireB = e; if (v > 5) terre++;
  }
  for (let k = 0; k < 40000; k++) { const g = k & 1 ? 1 : 2.4, x = (alea() - 0.5) * 81000 * g, z = (alea() - 0.5) * 65000 * g; if (ph.dedans(x, z)) continue; const v = vu(x, z); if (v === null) trous++; else pireP = Math.max(pireP, Math.abs(ph.hauteur(x, z) - v)); if (v > 5) terreP++; }
  for (let k = 0; k < 8000; k++) { const c = k & 3, s = alea(), a = c < 2 ? [Z.x0 + s * Z.l, c ? Z.z0 + Z.h : Z.z0, 0, c ? 1 : -1] : [c & 1 ? Z.x0 + Z.l : Z.x0, Z.z0 + s * Z.h, c & 1 ? 1 : -1, 0]; marche = Math.max(marche, Math.abs(ph.hauteur(a[0] + a[2] * 0.01, a[1] + a[3] * 0.01) - ph.hauteur(a[0], a[1]))); }
  check('au bord de la Côte d’Azur, le sol que l’on touche est celui que l’on voit', !trous && pireB < 0.01 && terre > 10000, pireB.toFixed(4) + ' m au pire sur ' + n + ' points, ' + terre + ' sur terre'); check('et plus loin aussi, dans tout le pays', pireP < 0.01 && terreP > 10000, pireP.toFixed(4) + ' m au pire, ' + terreP + ' points sur terre'); check('et l’on y passe sans marche', marche < 0.6, marche.toFixed(2) + ' m au pire');
  /* Cannes 17/35 : 123 m de chaussée avant un seuil, 350 m avant l’autre. decor.js la dessine à plat, à l’altitude du seuil : le sol y est, et la roue y trouve une piste, non de l’herbe */
  const ca = ph.pistes ? ph.pistes.find((q) => q.id === 'cannes-17') : JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cote-azur/monde.json'), 'utf8')).pistes.find((q) => q.id === 'cannes-17'), cx = ca.b.x - ca.a.x, cz = ca.b.z - ca.a.z, cl = Math.hypot(cx, cz); let bout = 0, herbe = 0, nc = 0;
  for (let q = -122; q < cl + 349; q++) for (let e = -21; e < 22; e += 3) { const x = ca.a.x + (cx * q - cz * e) / cl, z = ca.a.z + (cz * q + cx * e) / cl, t = Math.max(0, Math.min(1, q / cl)); nc++; bout = Math.max(bout, Math.abs(ph.hauteur(x, z) - ca.a.y - (ca.b.y - ca.a.y) * t)); if (ph.sol(x, z).piste !== 'cannes-17') herbe++; }
  check('Cannes 17/35, seuils décalés compris : le sol est celui de la chaussée dessinée, et c’est une piste', bout < 0.03 && !herbe, bout.toFixed(3) + ' m au pire, ' + herbe + ' points sur ' + nc + ' hors de la piste');
  w0.m.detruire(); check('fermé, toutes les textures sont rendues', w0.r.vives.size === 0 && !w0.r.fautes.length, w0.r.vives.size + ' ' + w0.r.fautes[0]);
  if (montre) process.exit(0);
  await enDeux(w0, calculs, promene);
  await suite(ph);
})().catch((e) => { console.log(e); process.exit(1); });

/* ================================================================== les photos en deux morceaux (l’avion) */
/* ce qu’occupent les photos du sol, en Mo : tout ce que lisent ses carreaux par une photo, clarté et teinte, une fois chacune */
function photos(w) {
  const l = new Map(); w.sc.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uPhotoA) Object.keys(u).filter((k) => /^(uPhoto[AB]|uAero|uLoin|uTeinte.)$/.test(k)).forEach((k) => { const t = u[k].value; if (t && t.image && t.image.width > 1) l.set(t, 1); }); });
  const mo = [...l.keys()].reduce((s, t) => s + t.image.width * t.image.height * (t.format === THREE.RedFormat ? 1 : t.format === THREE.RGFormat ? 2 : 4) * 4 / 3 / 1048576, 0); return { l: [...l.keys()], mo };
}
/* le texte d’un nuanceur sans ses branches mortes, et les textures qu’il lit alors ; three.js y ajoute les siennes quand il éclaire ou ombre */
function depouillee(mt) {
  const pile = [true], etat = [], vus = [], d = Object.assign({ USE_SHADOWMAP: 1 }, mt.defines);
  const vrai = (x) => !!new Function('return ' + x.replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (a, k) => k in d).replace(/\b[A-Za-z_]\w*/g, (k) => /^(true|false)$/.test(k) ? k : /^NUM_DIR/.test(k) ? 1 : +d[k] || 0))();
  mt.fragmentShader.replace(/#include <(\w+)>/g, (x, k) => THREE.ShaderChunk[k]).split('\n').forEach((x) => {
    const s = x.replace(/\/\/.*/, '').trim(), dehors = pile[pile.length - 1]; let k;
    if ((k = s.match(/^#(ifdef|ifndef|if)\s+(.*)$/))) { const v = k[1] === 'ifdef' ? k[2].trim() in d : k[1] === 'ifndef' ? !(k[2].trim() in d) : vrai(k[2]); etat.push({ dehors, fait: v }); pile.push(dehors && v); }
    else if ((k = s.match(/^#elif\s+(.*)$/))) { const e = etat[etat.length - 1], v = !e.fait && vrai(k[1]); if (v) e.fait = true; pile[pile.length - 1] = e.dehors && v; }
    else if (/^#else/.test(s)) { const e = etat[etat.length - 1]; pile[pile.length - 1] = e.dehors && !e.fait; }
    else if (/^#endif/.test(s)) { etat.pop(); pile.pop(); }
    else if (dehors) vus.push(s);
  });
  return vus.join('\n');
}
function lues(mt) {
  const t = depouillee(mt), noms = [...t.matchAll(/uniform\s+(?:\w+\s+)?sampler\w+\s+(\w+)/g)].map((k) => k[1]);
  return noms.filter((k) => t.match(new RegExp('\\b' + k + '\\b', 'g')).length > 1);
}
async function enDeux(w0, calculs, promene) {
  console.log('--- Les photos de l’avion, en deux morceaux ---');
  const PHOTOS = /^(uLoin|uTeinteL)$/, w = await promene({}), v = await promene({ limites: { mo: 166 } }), p = photos(w), q = photos(v), entiere = [];
  check('le reste du monde est le même', calculs(w, PHOTOS) === calculs(v, PHOTOS), calculs(w, PHOTOS));
  p.l.forEach((t) => { const e = w.r.lignes.get(t) || [], n = Math.log2(t.image.width) + 1 | 0; for (let k = 0; k < n; k++) if (!e[k] || e[k].size !== t.image.width >> k) { entiere.push(t.image.width + ' : étage ' + k); break; } });
  check('chaque photo montrée a reçu tous ses étages, toutes leurs lignes', p.l.length > 50 && !entiere.length && !w.r.fautes.length, p.l.length + ' textures ; ' + (entiere[0] || w.r.fautes[0] || 'aucune faute'));
  check('les mêmes photos, à la même finesse, pour deux fois et demie moins de mémoire', p.mo < 0.38 * q.mo && Math.max(...p.l.map((t) => t.image.width)) === Math.max(...q.l.map((t) => t.image.width)) && w.m.stats().megaoctets < 100, p.mo.toFixed(1) + ' Mo contre ' + q.mo.toFixed(1) + ', ' + w.m.stats().megaoctets + ' Mo comptés en tout');
  /* un iPhone ne permet que seize textures par nuanceur, un ordinateur le double : un dépassement ne se verrait que sur le téléphone */
  let max = [], mats = 0; const compte = (x) => x.sc.traverse((o) => { const mt = o.material; if (mt && mt.uniforms && mt.uniforms.uLoin) { const l = lues(mt); mats++; if (l.length > max.length) max = l; } }); compte(w); const seul = max.length; max = [];
  sol(); const e = await ouvre({ X: -20000, y: 1500, Z: 0 }); compte(e); const pays = e.m.uniformes.uLoin.value.image.width, lue = new Set(); e.sc.traverse((o) => { const mt = o.material; if (mt && mt.uniforms && mt.uniforms.uLoin && !mt.defines.LOIN) (depouillee(mt).replace(/^#define.*$/gm, '').match(/uLoin,.*|PAYS\(.*/g) || []).forEach((x) => lue.add(x)); }); e.m.detruire(); GG.sim.europeSol = null;
  check('le nuanceur du sol tient dans les seize textures d’un iPhone, sans l’Europe et avec', seul > 9 && seul <= 16 && max.length > 9 && max.length <= 16, seul + ' et ' + max.length + ' au plus, ' + mats + ' carreaux');
  check('en Europe, la photo du pays a la taille que lit le bord de la zone, pas le double', pays === 512 && lue.size > 0 && [...lue].every((x) => /^uLoin, [^;]*, 0\.0 \)/.test(x)), pays + ' points, ' + [...lue].map((x) => x.slice(0, 60)).join(' | '));
  /* une carte graphique qui n’écrit rien là : le sol serait tout bleu */
  const b = await promene({ bleue: true }), s = photos(b), c = calculs(b); b.m.detruire();
  check('une carte graphique qui ne sait pas les ranger ainsi les garde d’un bloc, aussi fines et dans la même mémoire qu’avant, et le monde est celui d’avant', !b.m.enDeux && c === GELE.calculs && s.l.length === q.l.length && s.mo === q.mo && s.l.map((t) => t.image.width).sort().join() === q.l.map((t) => t.image.width).sort().join() && s.l.every((t) => t.format === THREE.RGBAFormat && !t.teinte) && b.r.vives.size === 0 && !b.r.fautes.length, s.l.length + ' photos, ' + s.mo.toFixed(1) + ' Mo, ' + b.r.vives.size + ' textures non rendues, ' + (b.r.fautes[0] || 'aucune faute'));
  /* m.enDeux, le même rangement prêté au poste de pilotage */
  if (!w.m.enDeux) return check('le rangement se prête, sauf dans la voiture : image entière, source rendue', false, 'm.enDeux manque');
  const im = image(1536), x = await w.m.enDeux.image(im, 4), pleine = (t) => { const l = t.image.width, k = w.r.lignes.get(t) || []; for (let n = 0; l >> n; n++) if (!k[n] || k[n].size !== l >> n) return false; return true; };
  check('le rangement se prête, sauf dans la voiture : image entière, source rendue', !v.m.enDeux && !w0.m.enDeux && im.ferme && x.anisotropy === 4 && x.image.width === 1536 && x.teinte.image.width === 768 && pleine(x) && pleine(x.teinte), x.image.width + ' et ' + x.teinte.image.width); x.dispose();
  const coupe = w.m.enDeux.image(image(2048), 4).then(() => 'livrée', (y) => y.message); w.m.detruire(); v.m.detruire(); const fin = await coupe;
  check('fermé en plein prêt : l’image est refusée, tout est rendu', fin === 'monde fermé' && w.r.vives.size === 0 && v.r.vives.size === 0 && !w.r.fautes.length, fin + ', ' + w.r.vives.size + ' textures, ' + (w.r.fautes[0] || 'aucune faute'));
}

async function suite(ph) {
  const D2R = Math.PI / 180, dit3 = (v, n) => (+v).toFixed(n === undefined ? 3 : n), ecart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
  let pire, n, g = 7; const alea = () => (g = (g * 48271) % 2147483647) / 2147483647;

  /* ---------------------------------------------------------------- 2. le vent */
  console.log('--- Vent ---');
  const dans = (X, Z) => ({ hauteur: (x, z) => ph.hauteur(x + X, z + Z), distRivage: (x, z) => ph.distRivage(x + X, z + Z), origine: { x: X, z: Z } });
  ph.reglerVent({ de: 40, force: 11, rafales: 6 });
  const v0 = ph.ventSur({ hauteur: ph.hauteur, distRivage: ph.distRivage }), v1 = ph.ventSur(dans(0, 0)), v2 = ph.ventSur(dans(-24576, 12288)); let bits = 0; pire = 0;
  for (let k = 0; k < 4000; k++) {
    const x = (alea() - 0.5) * 56000, z = (alea() - 0.5) * 40000, y = alea() * 3000, t = k * 0.9, a = ph.vent(x, y, z, t, {});
    if (ecart(a, v0(x, y, z, t, {})) || ecart(a, v1(x, y, z, t, {}))) bits++;
    pire = Math.max(pire, ecart(a, v2(x + 24576, y, z - 12288, t, {})));
  }
  check('ventSur, c’est le vent de la zone, au bit près', bits === 0, bits + ' écarts'); check('le même vent en absolu, d’où que l’on compte', pire < 1e-6, pire.toExponential(1) + ' m/s');
  /* deux heures de vol, puis le vent tourne de 60° et forcit en une minute, au large ; le décor, le poste et un film l’interrogent aussi, chacun à son heure */
  let av = [], quatre = 0; pire = 0;
  for (let k = 0; k < 7200; k++) {
    const t = 7200 + k / 60, q = Math.min(1, k / 3600); ph.reglerVent({ de: 40 + 60 * q, force: 11 + 6 * q, rafales: 6 });
    [0, 95, -1700, -6900].forEach((c, q) => { const a = v1(5000 + k * 1.2, 900, 15000, t + c, {}); if (av[q]) { const e = ecart(a, av[q]); if (q) quatre = Math.max(quatre, e); else pire = Math.max(pire, e); } av[q] = a; });
  }
  check('le vent change en route sans secousse, pour tous ceux qui l’écoutent', pire < 0.15 && quatre < 0.15, dit3(pire) + ' et ' + dit3(quatre) + ' m/s d’une image à l’autre');
  ph.reglerVent({ de: 270, force: 2, rafales: 0 });

  /* ---------------------------------------------------------------- 3. la fenêtre flottante */
  console.log('--- Relief qui suit l’avion ---');
  {
    const N = 65, P = 32, CALE = 256, plaques = []; let lus = 0, faux = 0, hors = 0, tours = 0;
    const lire = (X, Z) => { let v = Math.imul(X / P | 0, 0x27d4eb2d) ^ Math.imul(Z / P | 0, 0x165667b1); plaques.forEach((q) => { if (X >= q[0] && X <= q[2] && Z >= q[1] && Z <= q[3]) v = q[5] ? 0 : Math.imul(v, 31) + q[4]; }); return (v >>> 8) / 1000; };      // q[5] : une tuile de pleine mer
    const C = MO._carreFlottant(N, P, CALE, Float64Array, (X, Z) => { lus++; return lire(X, Z); });
    let X = -1e6, Z = 3e5; const tuile = () => { const q = [X + (alea() - 0.5) * 3000, Z + (alea() - 0.5) * 3000]; q.push(q[0] + 200 + alea() * 1500, q[1] + 200 + alea() * 1500, plaques.length + 1, plaques.length % 3 === 1); plaques.push(q); C.abimer(q[0], q[1], q[2], q[3], q[5]); };
    for (let k = 0; k < 400; k++) {
      const loin = k % 23 === 0 ? 9000 : k % 5 === 0 ? 1500 : 500; X += (alea() - 0.5) * loin; Z += (alea() - 0.5) * loin;
      const abimees = k % 4 === 0 ? 1 + (k % 28 === 0 ? 14 : 0) : 0; for (let q = 0; q < abimees; q++) tuile();
      C.partir(X, Z); let enRoute = 0; for (let j = 0; !C.suite(); j++) if (k % 9 === 0 && j === 30) { tuile(); enRoute = 1; }
      if (enRoute) { if (!C.abime() && C.ecart(plaques[plaques.length - 1][0], plaques[plaques.length - 1][1]) < 900) faux++; C.partir(X, Z); while (!C.suite()); }
      if (C.x0 % CALE || C.z0 % CALE || Math.abs(C.x0 + (N - 1) * P / 2 - X) > CALE / 2 || C.ecart(X, Z) > CALE / 2) hors++;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (C.H[j * N + i] !== lire(C.x0 + i * P, C.z0 + j * P)) faux++;
      tours++;
    }
    check('la fenêtre dit toujours le sol, après 400 déplacements et des tuiles neuves en plein milieu', faux === 0, faux + ' points faux sur ' + tours * N * N); check('centrée sur l’avion, coin sur un multiple absolu', hors === 0);
    lus = 0; C.partir(X, Z); while (!C.suite()); const encore = lus; lus = 0; C.partir(X + CALE, Z); while (!C.suite()); const bouge = C.change; C.partir(X + CALE, Z); while (!C.suite()); const pareil = !C.change;
    plaques.push([X - 900, Z - 900, X + 900, Z + 900, 0, true]); C.abimer(X - 900, Z - 900, X + 900, Z + 900, true); C.partir(X + CALE, Z); while (!C.suite()); const noyee = C.change; const lusMer = lus; C.abimer(X - 900, Z - 900, X + 900, Z + 900, true); C.partir(X + CALE, Z); while (!C.suite());
    check('elle ne relit que ce qui est neuf, et le dit', encore === 0 && lusMer <= 8 * N + 57 * 57 && bouge && pareil && noyee && !C.change && lus === lusMer, lus + ' points sur ' + 4 * N * N);
  }

  /* ---------------------------------------------------------------- 4. Innsbruck : le monde en Europe, et l’origine qui glisse */
  console.log('--- En vol, l’origine glisse ---');
  let azurs = 0; const charge = EU.charge = EU.charge || {}, azurAvant = charge.azur; charge.azur = () => { azurs++; return Promise.resolve(image(2048)); };
  const INN = A.base().aeroport('LOWI'), S1 = sol(), w = await ouvre({ X: INN.x, y: 1800, Z: INN.z, fixe: true }), m = w.m, U = m.uniformes, O = m.origine;
  w.r.affiche = () => U.uHaut.value;
  check('le monde d’ici : origine, base, pistes, sol', m.europe === true && O.x % 4096 === 0 && O.z % 4096 === 0 && m.base === A.base() && m.pistes.some((p) => /^LOWI/.test(p.id)) && Math.abs(m.hauteur(INN.x - O.x, INN.z - O.z) - 581) < 12, dit3(m.hauteur(INN.x - O.x, INN.z - O.z), 1) + ' m');
  await w.prepare(INN.x, 1800, INN.z);
  const juste = () => {                                   // la fenêtre publiée : { faux, bord } — hauteurs lues par la carte graphique contre le sol, distance de la caméra au bord
    const H = w.r.recu.get(U.uHaut.value), Q = U.mZone.value, L = U.uGrille.value.x + 1; let faux = 0;
    for (let k = 0; k < 3000; k++) { const i = alea() * L | 0, j = alea() * L | 0; if (Math.abs(H[j * L + i] - Math.fround(m.hauteur(Q.x + i * 32, Q.y + j * 32))) > 0.01 && H[j * L + i] > 0) faux++; }
    return { faux, bord: Math.min(w.cam.position.x - Q.x, Q.x + Q.z - w.cam.position.x, w.cam.position.z - Q.y, Q.y + Q.w - w.cam.position.z), cale: (Q.x + O.x) % 1024 || (Q.y + O.z) % 1024 };
  };
  let j0 = juste(); check('relief prêt au lever du rideau', !j0.faux && j0.bord > 9000 && !j0.cale, j0.faux + ' faux, bord à ' + dit3(j0.bord, 0) + ' m');
  let X = INN.x, faux = 0, bord = 1e9, cale = 0;
  for (let k = 0; k < 60; k++) { for (let i = 0; i < 12; i++) await w.vole(X += 250 / 12, 1800, INN.z + 40 * k, 1, 1 / 12); if (k % 6 === 5) { const q = juste(); faux += q.faux; bord = Math.min(bord, q.bord); cale += q.cale ? 1 : 0; } }
  check('quinze kilomètres plus loin, il a suivi : le sol exact à 8,5 km au moins de tous côtés', !faux && bord > 8500 && !cale, faux + ' faux, bord à ' + dit3(bord, 0) + ' m');

  /* la lumière du ciel : à l’image du ciel on donne un coup de vivacité, pas à ce qu’il éclaire (sans lui un rocher à l’ombre, en altitude, serait bleu marine) */
  { const lum = (l) => 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2], ecarts = []; let pire = 0;
    [[150, 0.6, 0, 0], [2900, 0.6, 0, 0], [10000, 0.6, 0, 0], [2900, 0.087, 0, 0], [150, 0.6, 1, 0], [600, -0.5, 0.1, 1]].forEach(([y0, sel, nuages, nuit]) => {
      const [a, b] = [false, true].map((juste) => { const t = MO.atmosphere(juste); t.preparer({ y0, sel, nuages, nuit, lune: 0.5 * nuit, visibilite: 40000, base: 1500 }); for (let j = 0; j < t.lignes; j++) t.ligne(j); return { lut: t.lut, r: Object.assign({}, t.finir()) }; });
      const image = a.lut.every((v, i) => v === b.lut[i]) && JSON.stringify([a.r.soleil, a.r.moyenne]) === JSON.stringify([b.r.soleil, b.r.moyenne]), gris = b.r.ciel[2] / b.r.ciel[0];
      pire = Math.max(pire, gris); if (!image || Math.abs(lum(b.r.ciel) / lum(a.r.ciel) - 1) > 0.06 || gris > a.r.ciel[2] / a.r.ciel[0]) ecarts.push([y0, sel, lum(a.r.ciel), lum(b.r.ciel), gris].map((v) => dit3(v, 3)).join(' '));
    });
    const c = U.uCielE.value, ici = c.z / c.x;
    check('la lumière du ciel : même ciel à l’image, même force, moins bleue sur le sol', !ecarts.length && pire < 7 && ici < 5, ecarts.join(' ; ') || 'bleu sur rouge ' + dit3(pire, 1) + ' au pire, ' + dit3(ici, 1) + ' à ' + Math.round(w.cam.position.y) + ' m sur Innsbruck'); }

  /* mauvaise visibilité, vue de haut : la couche s’éteint en fondu à l’horizon vrai, jamais plus sombre que la brume qui la couvre ; dedans, rien ne change */
  { const table = (juste, y0, sel, visibilite) => { const t = MO.atmosphere(juste), c = [0, 0, 0]; t.preparer({ y0, sel, visibilite, nuages: 0.3, nuit: 0, lune: 0, base: 1500 }); for (let j = 0; j < t.lignes; j++) t.ligne(j);
      return (d, az) => { const a = d * Math.PI / 180; t.lire(Math.cos(a) * Math.sin(az), Math.sin(a), Math.cos(a) * Math.cos(az), 0, 1, c); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }; };
    let marche = [0, 0], creux = 9, dedans = 0;
    for (const sel of [0.7, 0.17, 0.09]) for (const visibilite of [1500, 4500, 8000]) for (const az of [0, 1.6, 3.1]) {
      for (const y0 of [2000, 5000, 11000]) { const sans = table(false, y0, sel, visibilite), avec = table(true, y0, sel, visibilite), brume = table(true, y0, sel, 12000);
        for (let d = -8; d < 2; d += 0.25) { const [p, q, r] = [sans, avec, brume].map((t) => { const v = t(d + 0.25, az) / t(d, az); return Math.max(v, 1 / v); }); marche = [Math.max(marche[0], p / r), Math.max(marche[1], q / r)]; creux = Math.min(creux, avec(d, az) / brume(d, az)); } }
      const a = table(false, 100, sel, visibilite), b = table(true, 100, sel, visibilite); for (let d = -60; d < 60; d += 1) dedans = Math.max(dedans, Math.abs(b(d, az) / a(d, az) - 1)); }
    check('mauvaise visibilité, vue de haut : ni ligne ni bande sombre à l’horizon', marche[1] < 1.2 && marche[0] > 2 && creux > 0.8 && dedans < 0.06, 'marche d’un quart de degré, contre celle de la brume seule : ' + dit3(marche[0], 1) + ' fois sur une Terre plate, ' + dit3(marche[1], 2) + ' ici ; ' + dit3(creux, 2) + ' fois la brume au moins ; dans la couche ' + dit3(100 * dedans, 1) + ' % d’écart'); }

  /* les nuages du lointain (js/sim/decor.js) passent au-dessus des montagnes : la carte graphique lit leur sol à une place par 512 m. Sans elle, ils restaient au plafond, sous terre dans les Alpes */
  { const T = U.mReliefLoin.value, R = U.mOmbreLoinR.value, c = w.cam.position, l = []; let cime = 0;
    for (let j = 16; j < 513; j += 24) for (let i = 16; i < 513; i += 24) { const h = THREE.DataUtils.fromHalfFloat(T.image.data[j * 513 + i]); cime = Math.max(cime, h); l.push(Math.abs(h - Math.max(0, m.hauteur(R.x + i * 512, R.y + j * 512)))); } l.sort((x, y) => x - y);
    const bord = Math.min(c.x - R.x, R.x + 262144 - c.x, c.z - R.y, R.y + 262144 - c.z);
    check('les nuages du lointain ont le relief sous eux', T.version > 0 && T.image.width === 513 && R.z === 1 / 512 && cime > 2000 && l[l.length * 0.9 | 0] < 60 && bord > 100000, 'à ' + dit3(l[l.length >> 1], 0) + ' m près, ' + dit3(l[l.length * 0.9 | 0], 0) + ' neuf fois sur dix ; cime à ' + dit3(cime, 0) + ' m, bord à ' + dit3(bord / 1000, 0) + ' km'); }

  /* la nuit, les lumières des villes se reflètent sur l’eau jusqu’à 26 km : la carte des villes va au moins jusqu’à 29, où que l’avion soit dans sa case */
  { m.heure(23); await w.images(300); let faux = 0, bord = 1e9, vues = 0; const x0 = X;
    for (let k = 0; k < 8; k++) { for (let i = 0; i < 40; i++) await w.vole(X -= 14, 1800, INN.z + 2360, 1, 1 / 12); const T = U.uVilles.value, R = U.uVillesR.value, c = w.cam.position, cote = 1 / R.z; bord = Math.min(bord, c.x - R.x, R.x + cote - c.x, c.z - R.y, R.y + cote - c.z);
      for (let q = 0; q < 400; q++) { const i = alea() * 512 | 0, j = alea() * 512 | 0, d = m.densiteVille(R.x + 64 + i * 128, R.y + 64 + j * 128); if (T.image.data[j * 512 + i] !== (255 * d | 0)) faux++; if (d > 0.3) vues++; } }
    check('la carte des villes, la nuit : juste, et assez large', !faux && bord > 29000 && vues > 20 && U.uVilles.value.image.width === 512, faux + ' faux, bord à ' + dit3(bord, 0) + ' m, ' + vues + ' points en ville'); m.heure(11); X = x0; await w.prepare(X, 1800, INN.z + 2360); }

  /* une tuile plus juste arrive sous l’avion */
  { const xl = w.cam.position.x, zl = w.cam.position.z, avant = m.hauteur(xl, zl); let q = null; for (let n = 0; n < 10 && !q; n++) { const C = 4096 * Math.pow(2, n); q = S1.E.tuile(n, Math.floor((xl + O.x) / C), Math.floor((zl + O.z) / C)); }
    const encore = () => S1.E.poser(Object.assign({}, q, { h: q.h.map((v) => v + 40) })); encore(); const neuf = m.hauteur(xl, zl); horloge += 6000; await w.images(400); const r = juste(); check('une tuile change sous l’avion : le relief la relit', Math.abs(neuf - avant - 40) < 1 && !r.faux, dit3(neuf - avant, 1) + ' m, ' + r.faux + ' faux');
    /* elle revient sans rien de neuf, et l’heure saute en même temps */
    const H = U.uHaut.value, ombre = U.mOmbreTex.value, v = ombre.version; encore(); m.heure(18.4); horloge += 6000; await w.images(400); check('rien de neuf : le relief ne repart pas, les ombres du soir si', U.uHaut.value === H && U.mOmbreTex.value === ombre && ombre.version > v, 'version ' + v + ' puis ' + ombre.version); m.heure(12); await w.images(400); }
  { let la = null, avant = 0; const passes = [], n = () => S1.prets - avant;
    for (const [panne, complet] of [[0, true], [1, true], [0, false]]) { avant = S1.prets; S1.complet = complet; let alors = 0; m.decor = { attendre(x, y, z) { la = [x, y, z]; alors = n(); return panne ? Promise.reject(new Error('décor en panne')) : Promise.resolve(); } }; await w.prepare(X, 1800, INN.z + 2360); passes.push(alors + '-' + n()); }
    avant = S1.prets; S1.complet = true; { const l = []; m.decor = { attendre: () => new Promise((ok) => { l.push(ok); if (l.length > 1) l.forEach((f) => f()); }) }; await Promise.all([w.prepare(X, 1800, INN.z + 2360), w.prepare(X, 1800, INN.z + 2360)]); passes.push(n()); }
    m.decor = null;
    check('avant le lever du rideau, le décor aussi, et le sol y repasse s’il est complet', la && Math.abs(la[0] + O.x - X) < 1e-6 && la[1] === 1800 && passes.join() === '1-2,1-2,1-1,3', passes.join()); }      // 3 : deux demandes de suite, seule la dernière repasse
  const phase = m.phase(37, [1, 0, 0, 1]), Z = INN.z + 40 * 59, P = m.pistes[0], decor = { glisse: [0, 0], deplacer(x, z) { this.glisse[0] += x; this.glisse[1] += z; } }; m.decor = decor; await w.images(1);
  const etat = () => {                                    // tout ce que voit la carte graphique, ramené à l’absolu ; f : à un tour près
    const f = [], a = [], nu = U.mNuages.value; f.push(X * 0 + (w.cam.position.x) * nu.z + nu.x, w.cam.position.z * nu.z + nu.y);
    [U.uVagD1, U.uVagD2].concat(U.uMerP.value.map((v) => ({ value: v }))).forEach((u) => f.push(u.value.x, u.value.y, u.value.z, u.value.w)); f.push(phase.value.x, phase.value.y);
    [m.lumiereSoleil.position, m.lumiereSoleil.target.position].forEach((p) => a.push(p.x + O.x, p.y, p.z + O.z)); [U.mZone, U.mOmbreLoinR, U.uVillesR, U.mCreux].forEach((u) => a.push(u.value.x + O.x, u.value.y + O.z)); a.push(U.mCreux.value.z + O.x, U.mCreux.value.w + O.z, U.mOrigine.value.x - O.x, U.mOrigine.value.y - O.z);
    a.push(P.a.x + O.x, P.a.z + O.z, P.b.x + O.x, m.hauteur(X - O.x + 700, Z - O.z), m.distRivage(X - O.x, Z - O.z), U.uSoleil.value.x, U.uPhare.value.x, U.uPhare.value.z);
    const v = m.vent(X - O.x, 1500, Z - O.z, 50, {}); a.push(v.x, v.y, v.z); return { f, a };
  };
  m.phare(X - O.x + 5, 1700, Z - O.z, 0, -0.2, 1, 0.5); w.place(X, 1800, Z); await w.images(1, 0);
  const e0 = etat(), or0 = { x: O.x, z: O.z }, memes = m.origine; m.deplacer(16384, -8192); w.place(X, 1800, Z); m.maj(0, w.cam, w.cam.position); const e1 = etat(); pire = 0; let tour = 0;
  e0.a.forEach((v, k) => { pire = Math.max(pire, Math.abs(v - e1.a[k])); }); e0.f.forEach((v, k) => { const q = Math.abs(v - e1.f[k]) % 1; tour = Math.max(tour, Math.min(q, 1 - q)); });
  check('rien ne bouge : lampe, fenêtres, pistes, phare, vent', pire < 1e-6 && O.x === or0.x + 16384 && O.z === or0.z - 8192 && memes === m.origine, pire.toExponential(1)); check('ni nuages, ni vagues, ni motifs du sol', tour < 1e-7, tour.toExponential(1) + ' tour');
  /* les vagues se comptent depuis la caméra : quand elle avance, chaque motif avance d’autant dans sa phase, dans son repère tourné et à son échelle ; la vague, elle, reste sur la mer */
  { const lis = () => [U.uVagD1.value, U.uVagD2.value].concat(U.uMerP.value).map((v) => [v.x, v.y, v.z, v.w]), a = lis(), v = U.uVent.value, dx = 37, dz = -51, wx = v[0] * dx + v[2] * dz, wz = v[1] * dx + v[3] * dz; w.place(X + dx, 1800, Z + dz); m.maj(0, w.cam, w.cam.position); const b = lis(); let pire = 0, vus = 0;
    const tourne = (c, s, l) => [(c * wx - s * wz) / l, (s * wx + c * wz) / l], ATTENDU = [tourne(.921, .390, 7.3).concat(tourne(.857, -.515, 29.7)), tourne(.978, .208, 127).concat(tourne(.995, -.105, 641)), [dx / 5300, dz / 5300, wx * .4 / 1270, wz / 1270], [dx / 23, dz / 23, dx / 71, dz / 71], [wx * .071, wz * .043, wx * .31, wz * .21],
      tourne(.788, .616, 223).concat(tourne(.788, .616, 2903)), tourne(.857, -.515, 397).concat([wx * .35 / 29300, wz / 29300])];      // les deux dernières : la mer vue de haut
    b.forEach((q, i) => q.forEach((x, k) => { const e = x - a[i][k] - (ATTENDU[i] || [])[k]; pire = Math.max(pire, Math.abs(e - Math.round(e))); vus++; }));
    check('la caméra avance : chaque vague, de près comme de haut, reste sur la mer', vus === 28 && pire < 1e-9, vus + ' phases, ' + pire.toExponential(1) + ' tour'); w.place(X, 1800, Z); m.maj(0, w.cam, w.cam.position); }
  check('le paysage et le décor glissent d’autant', S1.glisse[0] === 16384 && S1.glisse[1] === -8192 && decor.glisse[0] === 16384 && decor.glisse[1] === -8192); m.decor = null;
  j0 = juste(); check('le relief publié est toujours le bon', !j0.faux, j0.faux + ' faux'); check('le rendu n’a rien refusé', !w.r.fautes.length, w.r.fautes[0]);

  /* météo d’ici : le brouillard se compte depuis le terrain, le temps change sans tout refaire */
  m.meteo({ nuages: 0.2, base: 2500, visibilite: 1000, sol: 581 }); w.place(X, 600, Z); await w.images(1); const br = U.mBrumeA.value; const k600 = br.x * Math.exp(-600 * br.y);
  m.meteo({ sol: 0 }); w.place(X, 19, Z); await w.images(1); check('un kilomètre de brouillard à 581 m d’altitude vaut un kilomètre au bord de la mer', Math.abs(k600 / (br.x * Math.exp(-19 * br.y)) - 1) < 0.02, dit3(3.912 / k600, 0) + ' m');
  m.meteo({ nuages: 0.2, base: 2500, visibilite: 40000, sol: 581 }); w.place(X, 1800, Z); await w.images(300, 1 / 30); const calculs = () => m.stats().calculs, version = U.mCielLut.value.version; m.meteo({ nuages: 0.24, base: 2450, visibilite: 38500 });
  check('le temps change un peu : rien d’un coup', U.mCielLut.value.version === version); await w.images(200, 1 / 30); check('puis le ciel a suivi en tâche de fond', U.mCielLut.value.version > version && calculs() < 200);
  /* une averse : de 38 à 26 km en deux secondes, par petits pas */
  { let v = br.x, pas = 0, fois = 0; m.meteo({ visibilite: 26000 }); for (let k = 0; k < 90; k++) { await w.images(1, 1 / 30); if (br.x !== v) { fois++; pas = Math.max(pas, br.x / v); v = br.x; } } const suite = v; m.meteo({ visibilite: 25999 }); m.meteo({ visibilite: 9000 }); m.meteo({ visibilite: 26000 }); check('l’averse voile le ciel peu à peu', fois >= 4 && pas < 1.2 && Math.abs(br.x / suite - 1) < 1e-3, fois + ' pas, ' + dit3(pas) + ' fois au plus'); }

  /* ---------------------------------------------------------------- 5. le ciel d’ici */
  console.log('--- Soleil, lune, étoiles ---');
  const VILLES = { Nice: [43.66, 7.21, 12.52], Lisbonne: [38.77, -9.13, 13.61], Reykjavik: [64.13, -21.94, 14.46], Istanbul: [41.26, 28.74, 11.08], Tromsø: [69.68, 18.92, 11.74], Moscou: [55.97, 37.41, 10.51] };
  let pH = 0, pS = 0, pN = 0, pL = 0, pA = 0;
  Object.keys(VILLES).forEach((v) => {
    const [lat, lon, midi] = VILLES[v], ga = EU.gamma(lon); m.lieu({ lat, lon, gamma: ga }); let haut = -1, hh = 0;
    for (let h = midi - 0.5; h < midi + 0.5; h += 1 / 240) { m.heure(h); if (m.soleil.y > haut) { haut = m.soleil.y; hh = h; } }
    pH = Math.max(pH, Math.abs(hh - midi)); pS = Math.max(pS, Math.abs(Math.asin(haut) / D2R - (90 - lat)));
    m.heure(midi); const s = m.soleil, az = Math.atan2(s.x, -s.z) / D2R; pA = Math.max(pA, Math.abs(((az - 180 + ga) % 360 + 540) % 360 - 180));      // plein sud vrai : 180° − γ dans le quadrillage
    m.heure((midi + 12) % 24); pL = Math.max(pL, Math.abs(Math.asin(U.uLune.value.y) / D2R - (97 - lat)));
    const q = new THREE.Vector3(0, 1, 0).applyMatrix3(U.uTourne.value); pN = Math.max(pN, Math.abs(Math.asin(q.y) / D2R - lat), Math.abs(((Math.atan2(q.x, -q.z) / D2R + ga) % 360 + 540) % 360 - 180));
  });
  check('midi à l’heure du lieu, de Reykjavik à Moscou', pH < 0.03, dit3(pH * 60, 1) + ' min au pire'); check('le soleil à midi : à la hauteur du lieu, au sud vrai', pS < 0.02 && pA < 0.2, dit3(pS) + '° ' + dit3(pA) + '°');
  check('la lune à minuit, au plus haut', pL < 0.3, dit3(pL) + '°'); check('l’étoile polaire : à la latitude du lieu, au nord vrai', pN < 0.01, dit3(pN, 5) + '°');
  /* de Nice à Moscou en ligne droite, à 16 h, par pas de deux kilomètres */
  m.lieu(null); m.heure(16); const de = A.base().aeroport('LFMN'), a = EU.versMonde(37.41, 55.97), L = Math.hypot(a.x - de.x, a.z - de.z); let sv = null, saut = 0, monte = 0, d0 = 0, refait = 0, vv = 0, nordP = 0, nd = m.nord();
  w.m.croisiere(true); const plus = m.deplacer; const suit = (x, z) => { const o = origine(x, z); if (Math.abs(x - O.x) > 32768 || Math.abs(z - O.z) > 32768) if (o.x !== O.x || o.z !== O.z) plus(o.x - O.x, o.z - O.z); };
  for (let d = 0; d < L; d += 2000) {
    const x = de.x + (a.x - de.x) * d / L, z = de.z + (a.z - de.z) * d / L; suit(x, z); w.place(x, 11000, z); vv = U.mCielLut.value.version; m.maj(0.25, w.cam, w.cam.position); if (d > 4000 && U.mCielLut.value.version > vv + 1) refait++;
    const s = U.uSoleil.value; if (sv) saut = Math.max(saut, Math.hypot(s.x - sv.x, s.y - sv.y, s.z - sv.z) / D2R); else d0 = s.y; sv = s.clone(); nordP = Math.max(nordP, Math.abs(m.nord() - nd)); nd = m.nord();
  }
  monte = Math.asin(d0) / D2R - Math.asin(sv.y) / D2R;
  check('de Nice à Moscou, le soleil avance sans saut', saut < 0.06 && monte > 20 && !refait, dit3(saut) + '° au plus tous les 2 km, ' + dit3(monte, 1) + '° plus bas à l’arrivée'); check('le nord des cadrans glisse aussi', nordP <= 0.0501, dit3(nordP) + '° par quart de seconde');
  w.m.croisiere(false); for (let k = 0; k < 400; k++) m.maj(0.25, w.cam, w.cam.position); check('il finit sur celui du lieu', Math.abs(m.nord() - EU.nord(w.cam.position.x + O.x, w.cam.position.z + O.z)) < 1e-6 && S1.croise === false, dit3(m.nord(), 2) + '°');
  /* aux quatre coins des données, et bien au-delà : le Svalbard, le Sahara, l’Atlantique, l’Oural */
  { let casse = '', fini = 0; m.heure(9);
    for (const [x, z] of [[-3.9e6, -3.9e6], [3.9e6, -3.9e6], [-3.9e6, 3.9e6], [3.9e6, 3.9e6], [6.5e6, 0], [0, -6.5e6]]) {
      const o = origine(x, z); m.deplacer(o.x - O.x, o.z - O.z); await w.prepare(x, 9000, z); await w.images(30);
      Object.keys(U).forEach((k) => { const v = U[k].value; (v && v.isTexture || v === null ? [] : typeof v === 'number' ? [v] : v.elements ? v.elements : Array.isArray(v) ? v.map((q) => typeof q === 'number' ? q : q.x + q.y + q.z + q.w) : Object.keys(v).map((q) => v[q])).forEach((q) => { fini++; if (typeof q === 'number' && !isFinite(q)) casse += ' ' + k; }); });
      if (!isFinite(m.hauteur(x - O.x, z - O.z)) || !isFinite(m.nord()) || !isFinite(m.lumiereSoleil.position.x)) casse += ' sol';
    }
    check('au bout du monde, tout reste un nombre', !casse && fini > 500 && !w.r.fautes.length, casse || fini + ' valeurs'); }
  m.detruire(); await w.images(2); check('fermé : tout est rendu, le sol aussi', w.r.vives.size === 0 && S1.detruit, w.r.vives.size + ' textures');

  /* ---------------------------------------------------------------- 6. la zone détaillée */
  console.log('--- La zone dort, se réveille ---');
  const PAR = A.base().aeroport('LFPG'), ici = await (async () => { sol(); const q = await ouvre({ X: -20000, y: 1500, Z: 0 }); await q.prepare(-20000, 1500, 0); return q; })();
  check('on part de chez nous : elle est entière', ici.m.etat().zone === 3 && ici.m.zonePleine === true && ici.O.x === 0 && ici.O.z === 0); check('une photo d’Europe à la place du lointain', azurs === 1 && !ici.don.demandes.some((c) => /loin/.test(c)), azurs + ' azur');
  const recus = (q) => ['uCarte', 'uRivage'].map((k) => q.r.recu.get(q.m.uniformes[k].value)).concat([q.r.recu.get(ici.m.uniformes.uHaut.value === q.m.uniformes.uHaut.value ? q.m.uniformes.uHaut.value : zoneHaut(q))]);
  function zoneHaut(q) { let t = null; q.sc.traverse((o) => { if (!t && o.parent && o.parent.name === 'zone' && o.material.uniforms && o.material.uniforms.uHaut && !o.material.defines.LOIN) t = o.material.uniforms.uHaut.value; }); return t; }
  const SP = sol(), p = await ouvre({ X: PAR.x, y: 1500, Z: PAR.z }), vivesParis = () => p.r.vives.size; azurs = 0;
  await p.prepare(PAR.x, 1500, PAR.z); await p.images(120);
  check('de Paris, rien d’elle n’est chargé', p.m.etat().zone === 0 && p.don.demandes.length === 0 && azurs === 0 && p.m.etat().octetsZone === 0, p.don.demandes.length + ' photos, ' + p.m.etat().octetsZone + ' octets'); const auDepart = vivesParis();
  const suivi = []; let kAv = 0, recule = 0, d30 = 0;
  const vol = async (x0, x1, pas) => { for (let x = x0; pas > 0 ? x < x1 : x > x1; x += pas) { await p.vole(x, 3000, 0, 1, 1 / 60); const e = p.m.etat().zone, k = p.m.uniformes.mCreuxK.value; if (e !== suivi[suivi.length - 1]) { suivi.push(e); if (e === 1) d30 = -28672 - x; } if (e === 2 && k < kAv) recule++; kAv = k; if (p.m.uniformes.mCreuxK.value === 0 && e === 2 && suivi.length > 9) recule++; } };
  p.r.affiche = () => p.m.uniformes.uHaut.value;
  for (let tour = 0; tour < 2; tour++) {
    suivi.length = 0; await vol(-28672 - 60000, -28672 - 29500, 50); for (let k = 0; k < 900 && p.m.etat().zone !== 3; k++) { await p.vole(-28672 - 29500 + k * 4, 3000, 0, 1, 1 / 60); const e = p.m.etat().zone; if (e !== suivi[suivi.length - 1]) suivi.push(e); }
    check((tour ? 'encore une fois' : 'elle se réveille à 30 km, apparaît peu à peu') + ' : 0, 1, 2, 3', suivi.join() === '0,1,2,3' && Math.abs(d30 - 30000) < 100 && !recule, suivi.join() + ', à ' + dit3(d30, 0) + ' m');
    if (!tour) { const x = recus(ici), y = recus(p), pareil = (a, b) => { if (!a || !b || a.length !== b.length) return -1; let q = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) q++; return q; }; const q = [pareil(x[0], y[0]), pareil(x[1], y[1]), pareil(ici.r.recu.get(zoneHaut(ici)), p.r.recu.get(zoneHaut(p)))]; check('réveillée en vol, ses cartes sont celles d’un départ de Nice', q.join() === '0,0,0', q.join(' ') + ' points différents'); }
    suivi.length = 0; for (let k = 0; k < 1500 && p.m.etat().zone !== 0; k++) { await p.vole(-28672 - 33000 - k * 12, 3000, 0, 1, 1 / 60); const e = p.m.etat().zone; if (e !== suivi[suivi.length - 1]) suivi.push(e); }
    check((tour ? 'encore' : 'au-delà de 34 km') + ' : elle s’efface et rend tout', suivi.join() === '3,4,5,0' && p.m.etat().octetsZone === 0 && vivesParis() <= auDepart + 2, suivi.join() + ', ' + vivesParis() + ' textures, ' + auDepart + ' au départ');
  }
  check('aucun envoi refusé par la carte graphique', !p.r.fautes.length && !ici.r.fautes.length, p.r.fautes.concat(ici.r.fautes)[0]);
  /* un saut (rideau baissé) dans chacun de ses états */
  let sauts = '';
  for (const vise of [0, 1, 2, 3, 4, 5]) for (const pres of [true, false]) {
    await p.prepare(PAR.x, 1500, PAR.z); if (p.m.etat().zone) sauts += ' Paris:' + p.m.etat().zone;
    if (vise > 2) await p.prepare(-40000, 3000, 0); if (vise > 3) SP.attente = 5;
    for (let k = 0; k < 2400 && p.m.etat().zone !== vise; k++) { if (vise === 5 && k > 30) SP.attente = 0; await p.vole(vise > 2 ? -28672 - 34500 : -28672 - 29000, 3000, 0, 1, 1 / 60); } SP.attente = 0;
    if (p.m.etat().zone !== vise) { sauts += ' ' + vise + ' jamais atteint (' + p.m.etat().zone + ')'; continue; }
    if (pres) await p.prepare(-20000, 1500, 0); else await p.prepare(PAR.x, 1500, PAR.z);
    if (p.m.etat().zone !== (pres ? 3 : 0) || p.m.uniformes.mCreuxK.value !== (pres ? 1 : 0)) sauts += ' ' + vise + (pres ? ' vers Nice : ' : ' vers Paris : ') + p.m.etat().zone;
  }
  check('un saut la trouve toujours prête à Nice et couchée à Paris', !sauts, sauts);
  /* demi-tour à chaque étape du réveil, puis la photo du lointain qui n’arrive qu’une fois la zone recouchée */
  await p.prepare(PAR.x, 1500, PAR.z); const calme = vivesParis(); let reste = 0;
  for (const duree of [10, 35, 50, 70, 100]) { for (let k = 0; k < duree; k++) await p.vole(-28672 - 29000, 3000, 0, 1, 1 / 60); await p.prepare(PAR.x, 1500, PAR.z); await p.images(60); reste = Math.max(reste, vivesParis() - calme); }
  let livre = null; const azurVite = charge.azur; charge.azur = () => new Promise((ok) => { livre = () => ok(image(2048)); });
  for (let k = 0; k < 600 && !livre; k++) await p.vole(-28672 - 29000, 3000, 0, 1, 1 / 60); await p.prepare(PAR.x, 1500, PAR.z); const appelee = !!livre; if (livre) livre(); await p.images(60); charge.azur = azurVite;
  check('demi-tour pendant le réveil : rien ne traîne', appelee && !reste && vivesParis() === calme && p.m.uniformes.uLoinR.value.w === 0 && !p.r.fautes.length, reste + ' et ' + (vivesParis() - calme) + ' textures de trop, ' + (p.r.fautes[0] || 'aucune faute'));
  /* réseau coupé, puis revenu */
  await p.prepare(PAR.x, 1500, PAR.z); p.don.refus = true; let vue = 0;
  for (let k = 0; k < 900; k++) { await p.vole(-28672 - 20000, 3000, 0, 1, 1 / 60); if (p.m.etat().zone > 1 || p.m.uniformes.mCreuxK.value) vue++; }
  check('photos absentes : elle ne se montre pas, l’Europe reste', vue === 0 && p.m.etat().zone < 2, vue + ' images'); p.don.refus = false; horloge += 31000;
  for (let k = 0; k < 1500 && p.m.etat().zone !== 3; k++) await p.vole(-28672 - 20000, 3000, 0, 1, 1 / 60); check('le réseau revient, elle aussi', p.m.etat().zone === 3);
  /* fermer pendant qu’elle s’éveille */
  await p.prepare(PAR.x, 1500, PAR.z); for (let k = 0; k < 40; k++) await p.vole(-28672 - 20000, 3000, 0, 1, 1 / 60); const enCours = p.m.etat().zone; p.m.detruire(); p.m.maj(1 / 60, p.cam, p.cam.position); p.m.deplacer(4096, 0); for (let k = 0; k < 40; k++) await p.images(4);
  check('fermée en plein réveil : rien ne reste, rien ne casse', enCours === 1 && p.r.vives.size === 0 && !p.r.fautes.length, 'état ' + enCours + ', ' + p.r.vives.size + ' textures, ' + (p.r.fautes[0] || 'aucune faute')); ici.m.detruire();

  /* pièces absentes */
  avertis.length = 0; sol({ casse: true }); const c = await ouvre({ X: -20000, y: 1500, Z: 0 }); await c.prepare(-20000, 1500, 0); await c.images(30); check('le sol d’Europe ne veut pas naître : la zone seule, comme avant', c.m.europe === true && c.m.etat().zone === 3 && c.m.etat().sol === null && avertis.some((t) => /paysage indisponible/.test(t))); c.m.detruire();
  { const b0 = await ouvre({ europe: { base: null } }), b1 = await ouvre({ europe: { base: A.base() } }); await b0.images(10); await b1.images(10); check('sans base : le monde d’aujourd’hui ; sans origine : on part de Nice', !b0.m.europe && b0.m.pistes === b0.don.monde.pistes && b1.m.europe === true && b1.O.x === 0 && b1.O.z === 0); b0.m.detruire(); b1.m.detruire(); }
  GG.sim.europeSol = null; const eu = GG.sim.europe; GG.sim.europe = null; const s0 = await ouvre({ X: -20000, y: 1500, Z: 0 }); await s0.images(10); check('sans europe.js : le monde d’aujourd’hui', !s0.m.europe && s0.m.nuit === 0); s0.m.detruire(); GG.sim.europe = eu; charge.azur = azurAvant;

  console.log('\n' + (echecs ? echecs + ' ÉCHEC(S)' : 'Tout est bon (' + controles + ').')); process.exit(echecs ? 1 : 0);
}
