/*
 * Tests du décor (js/sim/decor.js, js/sim/decor-aeroports.js), sans écran : vrai THREE, vraies données de la Côte d’Azur, moteur de rendu factice.
 * 1. sans Europe, les tampons envoyés à la carte graphique sont ceux d’avant l’Europe, à l’octet près (empreintes gelées) ;
 * 2. en Europe, un vol dont l’origine glisse montre exactement la même chose qu’un vol dont l’origine ne bouge pas ;
 * 3. la zone détaillée dort loin de chez elle (ni image, ni collision) et se réveille au retour ;
 * 4. les aéroports d’Europe : numéros, PAPI à la pente de l’ILS, bande et voies posées sur le sol, collisions, données absentes, rien ne reste après cinquante aéroports.
 *   node tests/test_decor.js            node tests/test_decor.js empreintes   (affiche les empreintes, sans comparer)
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), ROOT = path.join(__dirname, '..');
global.self = global;
/* une toile factice : le contenu des images ne compte pas ici */
function ctx2d() {
  const t = {}, deg = { addColorStop() {} };
  return new Proxy(t, { get: (o, k) => k in o ? o[k] : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => deg, set: (o, k, v) => { o[k] = v; return true; } });
}
global.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: ctx2d }) };
const THREE = global.THREE = require(path.join(ROOT, 'vendor/three.min.js')), O = require(path.join(ROOT, 'js/sim/outils.js')), MO = require(path.join(ROOT, 'js/sim/monde.js')), D = require(path.join(ROOT, 'js/sim/decor.js'));
require(path.join(ROOT, 'js/sim/decor-aeroports.js'));

let failures = 0, controles = 0;
function check(n, c, e) {
  controles++;
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}

/* ================================================================== le banc : données de la zone, monde et moteur de rendu factices */
function paquet(n) { const b = fs.readFileSync(path.join(ROOT, 'data/cote-azur', n + '.bin')); return O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
const CARTES = ['relief', 'rivage', 'loin', 'vegetation', 'routes', 'batiments'], lus = {};
CARTES.forEach((n) => { lus[n] = paquet(n); });
function donnees() { const o = { monde: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cote-azur/monde.json'), 'utf8')), image: () => Promise.reject(new Error('sans image')) }; CARTES.forEach((n) => { o[n] = lus[n]; }); return o; }
const ph = MO.physique(donnees());
/* grain des nuages : même hasard à chaque fois */
const grain = { width: 64, data: new Uint8Array(64 * 64 * 4) }; for (let i = 0, s = 1; i < grain.data.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; grain.data[i] = (s >> 16) & 255; }
function uniformes(Z) {
  const V4 = THREE.Vector4, V3 = THREE.Vector3, v = (x) => ({ value: x });
  return { mNuages: v(new V4(.93, -.4, 1 / 9300, .3)), mNuagesB: v(new V3(.45, 1200, .12)), mGrain: v({ image: grain }), uSoleil: v(new V3(.4, .7, .5)), uCimeS: v(new V3(1, 1, 1)), uLumDir: v(new V3(.4, .7, .5)), uHaut: v(null),
    uGrille: v(new V4(1792, 1280, 32, 0)), mZone: v(new V4(Z.x0, Z.z0, Z.l, Z.h)), uPhare: v(new V4()), uPhareDir: v(new V3(0, 0, -1)) };
}
function mondeZone(don, nuit) {
  const m = {}; for (const k in ph) m[k] = ph[k];
  m.pistes = don.monde.pistes; m.zone = don.monde.zone; m.soleil = { x: .4, y: .7, z: .5 }; m.nuit = nuit || 0; m.glsl = MO.glsl; m.uniformes = uniformes(m.zone);
  m.vent = (x, y, z, t, s) => { s.x = -3; s.y = 0; s.z = 2; return s; };
  return m;
}
function rendu() {
  return { autoClear: true, shadowMap: { autoUpdate: true }, xr: { enabled: false }, capabilities: {}, getClearAlpha: () => 1, getClearColor: (c) => c, setClearColor() {}, getRenderTarget: () => null, setRenderTarget() {}, clear() {}, dessins: 0, render() { this.dessins++; },
    getDrawingBufferSize: (v) => v.set(844, 390) };
}
const souffle = () => new Promise((ok) => setImmediate(ok));
/* un décor prêt à servir : b.image(n, x, y, z, vx, vy, vz) fait n images depuis (x, y, z) en regardant vers (vx, vy, vz) */
async function banc(o) {
  const don = o.donnees || donnees(), m = o.monde || mondeZone(don, o.nuit), sc = new THREE.Scene(), re = rendu(); sc.add(new THREE.DirectionalLight(0xffffff, 2), new THREE.HemisphereLight(0xffffff, 0xffffff, 1));
  const d = await D.creer({ monde: m, donnees: don, renderer: re, scene: sc, qualite: o.qualite || 'normale', sans: o.sans || '' }), cam = new THREE.PerspectiveCamera(50, 844 / 390, 1, 330000);
  d.meteo({ nuages: .3, base: 1300, pluie: 0, visibilite: 40000 });
  return { d, m, sc, cam, don, re, A: d.atelier, async image(n, x, y, z, vx, vy, vz, sujet) {
    for (let i = 0; i < n; i++) { if (i % 4 === 0) await souffle(); cam.position.set(x, y, z); cam.lookAt(vx, vy, vz); cam.updateMatrixWorld(); d.maj(1 / 30, cam, sujet || null); }
  } };
}

/* ================================================================== empreintes : tout ce qui part à la carte graphique */
function empreinte(d) {
  const r = {}, textes = {}, triangles = {};
  function plus(nom, buf) { (r[nom] = r[nom] || crypto.createHash('md5')).update(buf); }
  const octets = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  d.groupe.children.forEach((o) => {
    const g = o.geometry, nom = o.name || (o.isPoints ? 'points' : 'objets'); if (!g) return;
    Object.keys(g.attributes).sort().forEach((k) => { const a = g.attributes[k]; plus(nom, k + a.itemSize + a.count + a.normalized); plus(nom, octets(a.array)); });
    if (g.index) plus(nom, octets(g.index.array));
    plus(nom, [g.instanceCount, g.drawRange.start, g.drawRange.count, o.renderOrder, o.castShadow, o.receiveShadow, o.frustumCulled].join('/')); plus(nom, octets(new Float64Array(o.matrix.elements)));
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3; triangles[nom] = (triangles[nom] || 0) + (o.isPoints ? g.attributes.position.count : n * (g.isInstancedBufferGeometry ? g.instanceCount : 1));
    /* le texte des nuanceurs, tel que THREE le recevra */
    const mt = o.material, base = mt.isShaderMaterial ? mt : THREE.ShaderLib[mt.isMeshLambertMaterial ? 'lambert' : 'basic'], s = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
    if (mt.onBeforeCompile) mt.onBeforeCompile(s, null);
    textes[nom] = textes[nom] || new Set(); textes[nom].add(crypto.createHash('md5').update(s.vertexShader + s.fragmentShader).digest('hex').slice(0, 10));
  });
  const e = {}; Object.keys(r).sort().forEach((k) => { e[k] = r[k].digest('hex').slice(0, 12) + ' ' + Math.round(triangles[k]) + ' ' + [...textes[k]].sort().join('+'); });
  return e;
}
/* les situations gelées : Nice au sol, l’arrière-pays, la nuit, l’aire de trafic sur « éco », et la zone telle que la voiture l’emploie */
const CAS = {
  nice: async () => { const b = await banc({}); await b.image(60, 1500, 300, -400, 2500, 150, -700); return b; },
  nuit: async () => { const b = await banc({ nuit: 1 }); await b.image(40, -18800, 400, 12500, -19300, 0, 13500); return b; },
  collines: async () => { const b = await banc({ qualite: 'eco' }); await b.image(40, -26900, 1700, -11800, -27900, 1100, -11900); return b; },
  voiture: async () => { const don = donnees(), m = mondeZone(don, 0); m.hauteur = (x, z) => ph.hauteur(x, z) + .5; const b = await banc({ donnees: don, monde: m, sans: 'aeroports,circulation' }); await b.image(40, 9500, 80, -6200, 10500, 40, -6500); return b; }
};
/* version 74 : « bati » (trois fois) et « nuages » (collines) refaits exprès. Le sol calculé suit désormais l’image au bord de la zone (monde.js, hauteurBande) : 21 maisons sur 230 000,
   dont un coin déborde de ce bord, y retrouvent leur vrai pied (l’une avait des murs de 56 m) ; la plus proche des routes de la voiture en est à 10 km. Puis « points » (trois fois), « arbres », « bati » et « lampes » (nuit) : les bouts revêtus de Cannes 17/35 sont aplanis
   comme le reste de la piste, et quinze maisons voisines y ont bougé de 6 cm au plus.
   Version 77 : « objets » (quatre fois), un seul nuanceur, refait exprès : le voile blanc de la vapeur s’efface là où il touche le sol. Les tampons n’ont pas bougé */
const GELEES = {
  nice: {
    arbres: 'dc44cf1a4c5f 1198 4cc022b1b3', autos: '64ac34279667 2220 2fab48f200', bateaux: 'ad8d59d94eb2 2744 e26c75e12a', bati: '882df57ea4a6 437094 a71e7fea16',
    eclair: '4a9038144d79 520 8394ae82c6', nappes: '978f4de1c4c4 6384 e9db043bfd', nuages: '788d69b3e803 1268 cf4fbbbb6b',
    objets: 'ebd5578146b4 28767 1ede393fb0+2c00cc96a6+2fab48f200+3b5fb7a2cf+3df695a001+42b9eeea63+4ded1f285d+a112e32e35+a2bb5a5c24+ab7de9e8d8+b7cc386ad4+c9baa07edc+cc73981734',
    ombres: '5cf68e66323a 3872 02836a1a8d', 'pare-brise': '1f112b9822a0 1 5baef9d144', particules: '5557ed1cc7e7 0 5ccba65735', phares: 'f1c993afc900 1300 de237149aa',
    pistes: 'b5686e4f870c 264 bf4fb024fb', pluie: '50fa97a76b33 2000 8fe663878d', points: 'ab1ef989da11 1942 1a132ac77e+4ca4b81040+572559f800+ea0912ea7c',
    sillages: '70f6ef229ecb 80 2fab39af1b', traces: '6424d23b2583 2200 c8a7216b6d'
  },
  nuit: {
    arbres: '95e625d28168 7302 4cc022b1b3', autos: 'e487eb9b805a 3840 2fab48f200', bateaux: '40c849491f9b 14360 e26c75e12a', bati: 'b4b14551b6dc 226688 a71e7fea16',
    eclair: '4a9038144d79 520 8394ae82c6', lampes: '671f7eb9e6a7 87659 44f6db2135', nappes: '978f4de1c4c4 6384 e9db043bfd', nuages: '37e13bcb8227 1218 cf4fbbbb6b',
    objets: '797546be342d 28767 1ede393fb0+2c00cc96a6+2fab48f200+3b5fb7a2cf+3df695a001+42b9eeea63+4ded1f285d+a112e32e35+a2bb5a5c24+ab7de9e8d8+b7cc386ad4+c9baa07edc+cc73981734',
    ombres: '5cf68e66323a 3872 02836a1a8d', 'pare-brise': '1f112b9822a0 1 5baef9d144', particules: '5557ed1cc7e7 0 5ccba65735', phares: '2332f8206cd3 1300 de237149aa',
    pistes: 'b5686e4f870c 264 bf4fb024fb', pluie: '50fa97a76b33 2000 8fe663878d', points: '50f78c672f45 1942 1a132ac77e+4ca4b81040+572559f800+ea0912ea7c',
    reflets: '276d5d5c5856 1490 94d779baad', sillages: 'd5a65856eee9 80 2fab39af1b', traces: '6424d23b2583 2200 c8a7216b6d'
  },
  collines: {
    arbres: '54e20460e337 10122 4cc022b1b3', autos: 'cd6b43381785 0 2fab48f200', bateaux: '929547851c5f 888 e26c75e12a', bati: '3d9c536db9e8 4228 a71e7fea16',
    eclair: '4a9038144d79 520 8394ae82c6', nappes: '978f4de1c4c4 6384 e9db043bfd', nuages: '762f7ba9a52c 558 cf4fbbbb6b',
    objets: '3097f35119c8 27117 1ede393fb0+2c00cc96a6+2fab48f200+3b5fb7a2cf+3df695a001+42b9eeea63+4ded1f285d+a112e32e35+a2bb5a5c24+ab7de9e8d8+b7cc386ad4+c9baa07edc+cc73981734',
    'pare-brise': '1f112b9822a0 1 5baef9d144', particules: '258802142fdc 0 5ccba65735', phares: '82e5749d6354 700 de237149aa', pistes: 'b5686e4f870c 264 bf4fb024fb',
    pluie: '2914211738ff 1000 8fe663878d', points: '943a613d64a8 1942 1a132ac77e+4ca4b81040+572559f800+ea0912ea7c', sillages: 'd5a65856eee9 80 2fab39af1b',
    traces: '291823e51cb2 1000 c8a7216b6d'
  },
  voiture: {
    arbres: 'c63c51468a7f 14060 4cc022b1b3', bateaux: '082e35036b88 20498 e26c75e12a', bati: '762519b60e51 499310 a71e7fea16', eclair: '4a9038144d79 520 8394ae82c6',
    nuages: '420ede385277 1220 cf4fbbbb6b', objets: 'ba6d58e7e948 7795 1ede393fb0+2fab48f200+3b5fb7a2cf+3df695a001+42b9eeea63+4ded1f285d+a2bb5a5c24+ab7de9e8d8+b7cc386ad4+c9baa07edc',
    ombres: '5cf68e66323a 3872 02836a1a8d', 'pare-brise': '1f112b9822a0 1 5baef9d144', particules: '5557ed1cc7e7 0 5ccba65735', pluie: '50fa97a76b33 2000 8fe663878d',
    points: 'dded34babdc5 302 1a132ac77e+4ca4b81040+572559f800', sillages: 'd5a65856eee9 80 2fab39af1b', traces: '6424d23b2583 2200 c8a7216b6d'
  }
};

/* un arbre ne pousse pas sur la chaussée, même sur celle qui précède un seuil décalé : la 35 de Cannes en a 350 m, un cyprès y tenait au coin du bout, à 351 m du seuil et 29 m de l’axe */
async function pistesDegagees() {
  const b = await banc({ sans: 'batiments,aeroports,ombres,lumieres,circulation,bateaux,pluie,effets,spectacle,quartiers,arbres,nuages' }), A = b.A, p = b.m.pistes.find((q) => q.id === 'cannes-17'), L = Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z), ux = (p.b.x - p.a.x) / L, uz = (p.b.z - p.a.z) / L;
  const la = (s, t, bout) => A.piste(p.a.x + ux * s - uz * t, p.a.z + uz * s + ux * t, 45, bout) === p;
  check('Cannes 35 : aucun arbre sur les 350 m de chaussée avant le seuil, ni au coin de son bout', la(L + 340, 0, 330) && la(L + 351, 29, 330) && la(L + 351, -29, 330) && la(-125, 20, 60)); check('… et rien n’est interdit plus loin', !la(L + 365, 0, 330) && !la(-335, 0, 330) && !la(L + 20, 80, 330)); b.d.detruire();
}

/* ================================================================== l’Europe en miniature : la vraie zone au milieu d’une campagne ondulée, origine glissante, pistes en copies locales */
const dedans = (X, Z) => Math.abs(X) <= 28672 && Math.abs(Z) <= 20480;
/* une photo d’une seule couleur, telle que M.couleurSol la rend : un point (RVB 565), ou fondue entre ses voisins (RVB 888) */
const photoUnie = (c) => (x, z, fondue) => fondue ? ((c >> 11) * 8 + 4) << 16 | ((c >> 5 & 63) * 4 + 2) << 8 | (c & 31) * 8 + 4 : c;
function mondeEurope(don, depart, nuit) {
  const m = mondeZone(don, nuit), g = m.origine = { x: depart.x, z: depart.z }, U = m.uniformes, base = don.monde.pistes.concat(depart.pistes || []);
  m.europe = true; m.base = depart.base || null; m.pistes = []; U.mNuagesP = { value: new THREE.Vector3(1e6, 2e6, 0) };
  m.sol0 = (X, Z) => 60 + 14 * Math.sin(X / 900) * Math.cos(Z / 700);
  m.hauteur = (x, z) => dedans(x + g.x, z + g.z) ? ph.hauteur(x + g.x, z + g.z) : m.sol0(x + g.x, z + g.z);
  m.distRivage = (x, z) => dedans(x + g.x, z + g.z) ? ph.distRivage(x + g.x, z + g.z) : 254;
  m.vegetation = (x, z) => dedans(x + g.x, z + g.z) ? ph.vegetation(x + g.x, z + g.z) : { type: 'feuillus', densite: .5 };
  m.densiteVille = () => 0; m.couleurSol = photoUnie(0x4B28); m.climat = () => .5; m.solPret = () => true;
  m.sol = (x, z) => ({ y: m.hauteur(x, z), type: 'terre' });
  const locales = () => { m.pistes.length = 0; base.forEach((p) => { const q = Object.assign({}, p); q.a = { x: p.a.x - g.x, y: p.a.y, z: p.a.z - g.z }; q.b = { x: p.b.x - g.x, y: p.b.y, z: p.b.z - g.z }; m.pistes.push(q); }); };
  const caler = () => { const Z = don.monde.zone; U.mZone.value.set(Z.x0 - g.x, Z.z0 - g.z, Z.l, Z.h); };
  /* le vent pousse les nuages ; tout est réduit modulo 10, comme dans monde.js */
  m.avancer = (dt) => { const n = U.mNuages.value; n.x = (n.x + 3 * dt * n.z) % 10; n.y = (n.y - 2 * dt * n.z) % 10; };
  m.glisser = (dx, dz, d) => { const n = U.mNuages.value; g.x += dx; g.z += dz; n.x = (n.x + dx * n.z) % 10; n.y = (n.y + dz * n.z) % 10; locales(); caler(); d.deplacer(dx, dz); };
  locales(); caler(); return m;
}

/* ce que la carte graphique a vraiment reçu : un tampon n’y change que si on le lui envoie, et de la seule part envoyée */
function carteGraphique() {
  const recus = new Map();
  return {
    voir(racine) {
      racine.updateMatrixWorld(); racine.traverseVisible((o) => { if (o.geometry) Object.values(o.geometry.attributes).forEach((a) => {
        const c = recus.get(a); if (!c) { recus.set(a, { v: a.version, t: a.array.slice() }); return; } if (c.v === a.version) return; c.v = a.version;
        (a.updateRanges && a.updateRanges.length ? a.updateRanges : [{ start: 0, count: a.array.length }]).forEach((p) => c.t.set(a.array.subarray(p.start, p.start + p.count), p.start));
      }); });
    },
    lire: (a) => (recus.get(a) || { t: a.array }).t
  };
}
/* ce que l’on voit, en absolu : les mêmes objets au même endroit, où que soit l’origine */
const PLACES = { nuages: ['iC'], particules: ['iC'], arbres: [], pluie: [], traces: ['position'], eclair: ['position', 'aB'] };
function releve(b, carte) {
  const O = b.m.origine, r = {}, un = (nom) => b.sc.getObjectByName(nom).material.uniforms, C = un('ombres').uC.value, V = un('pluie').uVit.value, D = un('pluie').uDep.value, E = b.A.u.dEclair.value;
  r['centre des ombres'] = [[C.x + O.x, b.re.dessins, C.y + O.z]]; r['vitesse de la pluie'] = [[V.x, V.y, V.z], [D.x, D.y, D.z]]; r['lueur de l’éclair'] = [[E.x + O.x, E.y, E.z + O.z]];
  b.d.groupe.traverse((o) => {
    const g = o.geometry, nom = o.name || (o.isPoints ? 'points' : 'objets'); if (!g || !o.visible || o.parent !== b.d.groupe) return;
    const l = r[nom] = r[nom] || [];
    (PLACES[nom] || ['iP']).forEach((k) => {
      const a = g.attributes[k] || (o.isPoints && g.attributes.position); if (!a || nom === 'ombres') return;
      const t = a.itemSize, n = g.isInstancedBufferGeometry && a.isInstancedBufferAttribute ? g.instanceCount : o.isPoints ? Math.min(a.count, g.drawRange.count) : g.drawRange.count === Infinity ? a.count : g.drawRange.count / 6 * 4;
      const v = carte.lire(a); for (let i = 0; i < n; i++) l.push([v[i * t] + O.x + o.matrixWorld.elements[12], v[i * t + 1], v[i * t + 2] + O.z + o.matrixWorld.elements[14]]);
    });
    if (nom === 'arbres') { const a = carte.lire(g.attributes.iA), e = o.matrixWorld.elements; for (let i = 0; i < g.instanceCount; i++) l.push([a[i * 4] / 64 + e[12] + O.x, a[i * 4 + 2] / 8, a[i * 4 + 1] / 64 + e[14] + O.z]); }
  });
  Object.keys(r).forEach((k) => r[k].sort((p, q) => p[1] - q[1] || p[0] - q[0]));
  return r;
}
/* le plus grand écart entre deux relevés : chaque objet de l’un cherche son double dans l’autre */
function ecart(a, b) {
  const pire = {}; new Set(Object.keys(a).concat(Object.keys(b))).forEach((k) => {
    const A = a[k] || [], B = b[k] || []; if (A.length !== B.length) { pire[k] = Infinity; return; }
    const cle = (x, y, z) => Math.floor(x / 2) + ',' + Math.floor(y / 2) + ',' + Math.floor(z / 2); let m = 0;
    [[A, B], [B, A]].forEach(([p, q]) => {
      const cases = new Map(); q.forEach((v) => { const c = cle(v[0], v[1], v[2]); if (!cases.has(c)) cases.set(c, []); cases.get(c).push(v); });
      p.forEach((u) => { let d = 9; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let l = -1; l < 2; l++) (cases.get(cle(u[0] + i * 2, u[1] + j * 2, u[2] + l * 2)) || []).forEach((v) => { d = Math.min(d, Math.max(Math.abs(u[0] - v[0]), Math.abs(u[1] - v[1]), Math.abs(u[2] - v[2]))); }); m = Math.max(m, d); });
    });
    pire[k] = m;
  });
  return pire;
}
/* un vol de 500 images avec tous les effets du jeu ; « glissements » : [[image, dx, dz]…] */
async function volEurope(depart, glissements) {
  const don = donnees(), m = mondeEurope(don, depart, .6), b = await banc({ donnees: don, monde: m }), d = b.d, sorties = [], ob = [], carte = carteGraphique(), portee = b.A.arbres.uArb.value; let X = depart.x + 900, Z = depart.z - 700, camions = null, eau = null;
  d.meteo({ nuages: .45, base: 1300, pluie: .6 }); m.uniformes.mNuages.value.x = 9.4; m.uniformes.mNuages.value.y = -9.6;      // rendue modulo dix, la phase des nuages fera un tour
  for (let i = 0; i < 500; i++) {
    X += .9; Z += .5; m.avancer(1 / 30); glissements.forEach((q) => { if (q[0] === i) m.glisser(q[1], q[2], d); });
    const x = X - m.origine.x, z = Z - m.origine.z, y = m.hauteur(x, z);
    /* les arbres au loin se sèment ensuite petit à petit : un glissement surprend un carré à moitié semé */
    if (i < 2) b.A.arbres.uArb.value = 600; else if (i === 10) b.A.arbres.uArb.value = portee; if (i > 0 && i < 60) b.A.presse = 0;
    if (i === 3) {
      d.fumee({ x: x + 200, y: y + 5, z: z + 50, force: 1 }); d.feu({ x: x + 500, z: z + 200, rayon: 40 }); d.anneau({ x: x + 900, y: y + 300, z: z + 100, cap: 40, pente: 3, rayon: 30, etat: 'prochain' }); d.pylone({ x: x + 300, z: z - 80, hauteur: 25 });
      d.balise({ x: x + 600, z: z + 40, rayon: 50 }); d.radeau({ x: x + 150, z: z + 220 }).fusee(); d.rideaux([{ x: x + 4000, z: z + 2000, rayon: 900, force: .7, base: 1300, rafale: .5 }]); camions = d.secours({ x: x - 300, z: z - 20, cap: 60, largeur: 45, longueur: 2400 }, true, { suivre: true }).vehicules;
    }
    if (i === 150) { d.parachute({ x, y: y + 300, z, vx: 50, vy: 0, vz: 20 }); eau = d.largageEau({ x: x + 300, y: y + 60, z: z + 100, vx: 60, vy: -2, vz: 25, litres: 6000 }); d.eclabousse(x + 30, z + 40, 1); d.explosion(x + 100, y, z + 30); d.poussiere(x, y, z, 1); }
    if (i === 190 || i === 470) d.eclair({ x: x + 2500, y: 1500, z: z + 900, sol: y, energie: 1 });
    /* ce que le jeu lit entre le glissement et l’image : camions, eau qui tombe, point touché */
    const lus = []; if (camions) camions.forEach((v) => lus.push([v.x + m.origine.x, v.y, v.z + m.origine.z])); if (eau && !eau.fini) { const t = eau.impact; lus.push([eau.x + m.origine.x, eau.y, eau.z + m.origine.z]); if (t) lus.push([t.x + m.origine.x, t.y, t.z + m.origine.z], [t.x0 + m.origine.x, t.y, t.z0 + m.origine.z]); }
    d.traces(0, x - 2, z - 1, .3, .8); d.traces(1, x + 2, z + 1, .3, .8);
    await b.image(1, x, y + 12, z, x + 100, y + 8, z + 40, { x, y: y + 3, z }); carte.voir(b.sc);
    if ([13, 17, 24, 165, 199, 200, 210, 262, 300, 330, 340, 499].indexOf(i) >= 0) { const r = releve(b, carte); r['camions et largage'] = lus; sorties.push(r); }
    const o = d.obstacle(x + 300 - (X - depart.x - 900), y + 3, z - 80 - (Z - depart.z + 700), 40); ob.push(o ? o.type + Math.round(o.haut * 100) : '');
  }
  d.detruire(); return { sorties, ob: ob.join() };
}

/* loin de chez elle, la zone détaillée ne coûte ni ne cogne plus rien ; au retour, elle est comme avant */
async function sommeil() {
  console.log('— La zone détaillée dort loin de chez elle');
  const don = donnees(), m = mondeEurope(don, { x: 0, z: 0 }, .6), b = await banc({ donnees: don, monde: m }), O2 = m.origine, vus = () => { const e = {}; b.d.groupe.traverseVisible((o) => { if (o.geometry && (!o.geometry.isInstancedBufferGeometry || o.geometry.instanceCount)) e[o.name || 'objets'] = 1; }); return e; };
  /* la tour de Nice et un immeuble de la ville, en absolu */
  const coup = () => { const l = []; for (let x = 1200; x < 3600; x += 60) for (let z = -1500; z < 900; z += 60) { const o = b.d.obstacle(x - O2.x, ph.hauteur(x, z) + 3, z - O2.z, 6); l.push(o ? o.type[0] : '.'); } return l.join(''); };
  await b.image(60, 1500, 300, -400, 2500, 150, -700); await b.A.terrains.attendre(); await b.image(2, 1500, 300, -400, 2500, 150, -700); const vu0 = vus(), c0 = coup(), ombre = b.sc.children.length;
  m.glisser(-450560, 303104, b.d); await b.image(20, -449000 + 450560, 400, 303000 - 303104, 3000, 100, 0); const vu1 = vus(), c1 = coup(), ailleurs = ['bati', 'lampes', 'autos', 'bateaux', 'reflets', 'pistes'].filter((k) => vu1[k]);
  check('chez nous : bâtiments, pistes, voitures et bateaux', vu0.bati && vu0.pistes && vu0.autos && vu0.bateaux && /i/.test(c0), Object.keys(vu0).length + ' familles, ' + c0.replace(/\./g, '').length + ' chocs');
  check('ailleurs : plus rien d’elle à l’écran', !ailleurs.length && !!vu1.arbres, ailleurs.join() || Object.keys(vu1).join()); check('ailleurs : plus un mur', /^\.+$/.test(c1), c1.replace(/\./g, '').length);
  m.glisser(450560, -303104, b.d); await b.image(60, 1500, 300, -400, 2500, 150, -700); await b.A.terrains.attendre(); await b.image(2, 1500, 300, -400, 2500, 150, -700); const vu2 = vus(), c2 = coup();
  check('au retour : les mêmes familles, les mêmes murs', Object.keys(vu0).every((k) => vu2[k]) && c2 === c0, Object.keys(vu0).filter((k) => !vu2[k]).join() || undefined); check('aucun objet de plus dans la scène', b.sc.children.length === ombre); b.d.detruire();
  /* créé loin de chez nous, de nuit, un vol revient : les lampes se rallument carré par carré ; un bateau posé pendant qu’on était loin est à sa place */
  const m4 = mondeEurope(don, { x: -450560, z: 303104 }, .6), b4 = await banc({ donnees: don, monde: m4 }); await b4.image(2, 1500, 400, 0, 3000, 100, 0); b4.d.bateau({ type: 'yacht', x: 900 + 450560, z: 9000 - 303104, longueur: 40 });
  m4.glisser(450560, -303104, b4.d); await b4.image(1, 1500, 300, -400, 2500, 150, -700); const l1 = b4.A.lumieres.total, yacht = b4.d.obstacle(900, 3, 9000, 3); await b4.image(400, 1500, 300, -400, 2500, 150, -700); const l2 = b4.A.lumieres.total;
  check('au réveil, de nuit : un carré de lampes par image, jamais toutes d’un coup', l1 < l2 * .3 && l2 > 20000, l1 + ' lampes, puis ' + l2); check('un bateau posé pendant l’absence est à sa place', !!yacht && yacht.type === 'bateau');
  const rangs = new Set(); b4.A.azur.traverse((o) => { if (o.isPoints || o.name === 'reflets') rangs.add(o.renderOrder); }); const rs = Array.from(rangs).sort((p, q) => p - q), rn = b4.sc.getObjectByName('nuages').renderOrder;
  check('vues de plus haut que le couvert (rang 38) et les nuages, les lumières du sol se dessinent avant eux', rs.length >= 5 && rs[rs.length - 1] < 38 && rn > 38, rs.join(' ') + ' ; nuages ' + rn);
  const nappes = b4.d.groupe.children.filter((o) => o.renderOrder === 38 || o.renderOrder === 39), rayon = (o) => { const p = o.geometry.attributes.position; let r = 0; for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i))); return r; };
  check('vu de 11 000 m, le couvert va jusqu’à l’horizon et suit la rondeur de la Terre', nappes.length === 2 && nappes.every((o) => rayon(o) >= 330000 && 'mCourbe' in o.material.uniforms), nappes.map((o) => Math.round(rayon(o) / 1000) + ' km').join(', ')); b4.d.detruire();
  /* parti d’ailleurs, on se pose chez nous rideau baissé, photos lentes à venir : la ville et ses arbres sont là dès la première image */
  let muet = false; const m3 = mondeEurope(don, { x: -450560, z: 303104 }, 0), lent = Object.assign({}, don, { image: () => new Promise((ok, non) => { if (!muet) setTimeout(() => non(new Error('sans image')), 80); }) }), b3 = await banc({ donnees: lent, monde: m3 });
  const compte = () => { const n = { bati: 0, arbres: 0 }; b3.d.groupe.traverseVisible((o) => { if (o.name in n) n[o.name] += o.geometry.instanceCount; }); return n; };
  await b3.image(5, 1500, 400, 0, 3000, 100, 0); m3.glisser(450560, -303104, b3.d); const pret = b3.d.attendre(1500, 300, -400); let fini = false; pret.then(() => { fini = true; }); for (let i = 0; i < 400 && !fini; i++) { await b3.image(1, 1500, 300, -400, 2500, 150, -700); await new Promise((ok) => setTimeout(ok, 5)); }
  await b3.image(1, 1500, 300, -400, 2500, 150, -700); const n1 = compte(); await b3.image(300, 1500, 300, -400, 2500, 150, -700); const n2 = compte();
  check('posé chez nous d’un saut : la ville est entière à la première image', fini && n1.bati > 1000 && n1.bati > n2.bati * .9, n1.bati + ' bâtiments, puis ' + n2.bati); check('… et ses arbres aussi', n1.arbres > 1000 && n1.arbres > n2.arbres * .9, n1.arbres + ' arbres, puis ' + n2.arbres);
  /* une photo qui ne vient jamais (horloge cent fois plus rapide) : on part quand même, et le décor reprend le pas du vol */
  const horloge = global.setTimeout; muet = true; global.setTimeout = (f, t) => horloge(f, (t || 0) / 100); const parti = await Promise.race([b3.d.attendre(-18000, 300, 12000).then(() => true), new Promise((ok) => horloge(ok, 3000))]);
  global.setTimeout = horloge; check('une photo qui ne vient jamais ne retient pas le départ', parti && b3.A.rapide < 5, b3.A.rapide); b3.d.detruire();
}

/* un nuage au-dessus de chaque ombre que l’on voit, d’en bas comme en croisière, et plus d’ombre là où les nuages s’arrêtent */
async function nuages() {
  console.log('— À chaque ombre de nuage son nuage');
  const don = donnees(), m = mondeEurope(don, { x: 409600, z: -307200 }, 0), U = m.uniformes, P = U.mNuagesP.value; U.mNuagesB.value.x = .8;
  const b = await banc({ donnees: don, monde: m, sans: 'batiments,aeroports,ombres,lumieres,circulation,bateaux,pluie,effets,spectacle,quartiers,arbres' }), g = b.sc.getObjectByName('nuages').geometry;
  const h = (x, y) => { let q = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 4294967296; }, champ = (x, z) => grain.data[(Math.floor((z - Math.floor(z)) * 64) * 64 + Math.floor((x - Math.floor(x)) * 64)) * 4 + 3] / 255;
  /* les cellules du bruit qui portent un nuage dans la vue, à moins de R : combien, et combien sans lui */
  const voir = (R) => {
    const v = U.mNuages.value, nx = v.x - Math.round(v.x), nz = v.y - Math.round(v.y), c = b.cam.position, V = new THREE.Vector3(), l = g.attributes.iC.array, r = { vus: 0, nus: 0, bouffees: g.instanceCount }, cx = Math.floor((c.x / 9300 + nx) * 8), cz = Math.floor((c.z / 9300 + nz) * 8);
    for (let x = cx - 30; x <= cx + 30; x++) for (let z = cz - 30; z <= cz + 30; z++) {
      const k = h(x + 5000, z - 3000), qx = (x + .2 + .6 * k) / 8, qz = (z + .2 + .6 * (k * 7.13 % 1)) / 8; if (!(champ(qx, qz) > .835 + .05 * (h(x, z) - .3))) continue;
      const X = (qx - nx) * 9300, Z = (qz - nz) * 9300; if (Math.hypot(X - c.x, Z - c.z) > R) continue; V.set(X, 1300, Z).project(b.cam); if (Math.abs(V.x) > 1 || Math.abs(V.y) > 1 || V.z > 1) continue;
      let la = false; for (let i = 0; i < g.instanceCount && !la; i++) la = Math.hypot(l[4 * i] - X, l[4 * i + 2] - Z) < 1300; r.vus++; if (!la) r.nus++;
    }
    return r;
  };
  const dire = (n, r, plus) => check(n, r.vus > 10 && !r.nus && r.bouffees <= 988 && plus, r.vus + ' nuages dans la vue, ' + r.bouffees + ' bouffées, ombres jusqu’à ' + (P.z ? Math.round(P.y / 1000) + ' km' : 'l’horizon'));
  await b.image(130, 300, 700, 200, 1300, 690, 200); dire('à 700 m', voir(14000), P.z === 0); await b.image(130, 300, 700, 200, -700, 690, 500); dire('… et derrière', voir(14000), P.z === 0);
  await b.image(200, 300, 10500, 200, 1300, 10300, 200); dire('à 10 500 m', voir(P.x), P.z === 1 && P.y > 20000); await b.image(60, 300, 10500, 200, -700, 10300, 500); dire('… et derrière', voir(P.x), P.z === 1);
  await b.image(250, 300, 700, 200, 1300, 690, 200); dire('redescendu', voir(14000), P.z === 0);
  /* le lointain (au-delà de la portée, jusqu’à 100 km) : la carte graphique le place seule, d’après la cellule où est la caméra. Ce qu’elle en fait se vérifie dans un navigateur
     (tests/browser/test_avion_croisiere.js) ; ici, ce que le processeur lui donne */
  const loin = b.sc.getObjectByName('nuages au loin'), iL = loin.geometry.attributes.iL.array, u = loin.material.uniforms, CEL = 9300 / 8, tours = [], cases = new Map(); let ordre = 0;
  check('ceux du lointain ne se dessinent que vus de haut', !loin.visible);
  { const q = b.sc.getObjectByName('nuages').material.uniforms, non = ['uV0', 'uV1', 'uCime', 'uGris', 'dSolDir', 'dCiel', 'dTerre', 'dNuit'].filter((n) => !q[n] || q[n] !== u[n]); check('… et ont la lumière de ceux de près (les mêmes réglages, partagés)', !non.length, non.join() || 'tous'); }
  for (let i = 0; i < iL.length; i += 4) { const r = Math.hypot(iL[i], iL[i + 1]), k = iL[i] + ',' + iL[i + 1]; if (i && r > tours[tours.length - 1] + .26) ordre++; tours.push(r); cases.set(k, (cases.get(k) || 0) + 1); }
  let trous = 0, doubles = 0; for (let x = -87; x <= 87; x++) for (let z = -87; z <= 87; z++) { const r = Math.hypot(x, z) * CEL, n = cases.get(x + ',' + z) || 0; if (r > 11000 && r < 100000 && n !== (r > 51200 ? 1 : 3) && (r < 49000 || r > 51200)) n ? doubles++ : trous++; }
  check('… une place par cellule jusqu’à 100 km, trois panneaux pour les moins lointains, rangés du plus loin au plus proche', !trous && !doubles && !ordre && loin.geometry.instanceCount === iL.length / 4 && iL.length / 4 < 40000, [trous, doubles, ordre, iL.length / 4].join());
  /* la cellule de la caméra, telle qu’on la lui donne, est celle du bruit des ombres : à un nombre entier de carreaux près */
  const cale = () => { const n = U.mNuages.value, c = b.cam.position, e = (v) => Math.abs(v - Math.round(v)); return Math.max(e((u.uCase.value[0] + u.uPart.value.x) / 8 - c.x / 9300 - n.x), e((u.uCase.value[1] + u.uPart.value.y) / 8 - c.z / 9300 - n.y)); }, ici = () => [u.uCase.value[0], u.uCase.value[1], u.uPart.value.x, u.uPart.value.y];
  await b.image(200, 300, 10500, 200, 1300, 10300, 200); const la = ici();
  check('… et posés, comme ceux de près, sur les ombres du sol', loin.visible && cale() < 1e-6 && u.uVue.value.x === CEL && u.uVue.value.z === P.y && u.uVue.value.w === 1 && u.uBase.value.y === 100000, cale().toExponential(1) + ' ' + u.uVue.value.toArray().map((v) => +v.toFixed(3)));
  /* on tourne la tête : ceux de près s’arrêtent plus tôt ou plus loin, d’un coup ; ce qui choisit ceux du lointain n’y vient qu’à 150 m par seconde, sinon ils clignoteraient par dizaines */
  { let saut = 0, pas = 0, avant = [u.uVue.value.z, u.uBase.value.w]; for (let k = 0; k < 240; k++) { const c = k * Math.PI / 60; await b.image(1, 300, 10500, 200, 300 + 1000 * Math.cos(c), 10300, 200 + 1000 * Math.sin(c)); const ap = [u.uVue.value.z, u.uBase.value.w]; saut = Math.max(saut, Math.abs(ap[0] - avant[0])); pas = Math.max(pas, Math.abs(ap[1] - avant[1])); avant = ap; }
    const rideau = b.d.attendre(300, 10500, 200); await b.image(1, 300, 10500, 200, 1300, 10300, 200); await rideau; const ecart = u.uBase.value.w - u.uVue.value.z; await b.image(1, 300, 10500, 200, 1300, 10300, 200);
    check('… choisis par une limite qui ne saute pas quand l’avion tourne, et y vient d’un coup derrière le rideau', saut > 50 && pas > 0 && pas <= 150 / 30 + 1e-6 && Math.abs(ecart) < 1, [saut, pas, ecart].map((v) => +v.toFixed(1)).join()); }
  m.glisser(16384, -8192, b.d); await b.image(1, 300 - 16384, 10500, 200 + 8192, 1300 - 16384, 10300, 200 + 8192); const ap = ici(); check('… et l’origine peut glisser : la même cellule, au même point', la.every((v, i) => Math.abs(v - ap[i]) < 1e-6), la + ' puis ' + ap); m.glisser(-16384, 8192, b.d);
  for (const [n, vu] of [[0, false], [.12, true], [.9, false], [.5, true]]) { b.d.meteo({ nuages: n }); await b.image(2, 300, 10500, 200, 1300, 10300, 200); check('… ' + ({ 0: 'ciel clair : aucun', .12: 'beau temps : là', .9: 'ciel couvert : la nappe suffit', .5: 'et de retour' })[n], loin.visible === vu); }
  check('… leurs deux faces se dessinent (un panneau sur deux est retourné), en un seul passage', loin.material.side === THREE.DoubleSide && loin.material.forceSinglePass === true);
  /* le plafond change en vol : ceux du lointain montent comme ceux de près, sans saut */
  { const y0 = u.uBase.value.x; b.d.meteo({ base: 1440 }); await b.image(1, 300, 10500, 200, 1300, 10300, 200); const y1 = u.uBase.value.x; await b.image(60, 300, 10500, 200, 1300, 10300, 200); const y2 = u.uBase.value.x; await b.image(200, 300, 10500, 200, 1300, 10300, 200);
    check('… et montent de 20 m par seconde quand le plafond monte', y0 === 1300 && y1 - y0 > 0 && y1 - y0 < 1 && Math.abs(y2 - y0 - 61 * 20 / 30) < .1 && u.uBase.value.x === 1440, [y0, y1, y2, u.uBase.value.x].map((v) => +v.toFixed(2)).join()); b.d.meteo({ base: 1300 }); }
  /* l’avion peut-il dessiner ses feux et ses traînées par-dessus les nuages ? Oui tant qu’aucun ne peut passer entre l’œil et lui */
  const devant = async (yCam, yAvion, n, dx) => { b.d.meteo({ nuages: n }); await b.image(30, 300, yCam, 200, 1300, yCam, 200, { x: 300 + (dx || 50), y: yAvion, z: 200 }); return b.d.degage; };
  const vus = []; for (const q of [[10500, 10490, .5], [700, 690, .5], [2000, 1990, .5], [30, 10500, .5, 4000], [2000, 1990, 0], [10500, 10490, .9], [700, 690, .9], [700, 10500, .9, 4000]]) vus.push(await devant(...q) ? 1 : 0);
  check('l’avion sait quand aucun nuage ne peut le cacher : au-dessus d’eux, dessous, ou ciel clair ; ni parmi eux, ni vu de la tour', vus.join() === '1,1,0,0,1,1,1,0', vus.join()); b.d.meteo({ nuages: .5 });
  U.mNuagesB.value.x = .8; await b.image(250, 300, 700, 200, 1300, 690, 200);
  /* un saut, rideau baissé : dès la première image, pas un nuage n’est à moitié là */
  const saut = b.d.attendre(60300, 700, 40200); await b.image(1, 60300, 700, 40200, 61300, 690, 40200); await saut; await b.image(1, 60300, 700, 40200, 61300, 690, 40200);
  const c = b.cam.position, l = g.attributes.iC.array, f = g.attributes.iN.array, r = g.attributes.iR.array, somme = () => { let s = 0; for (let i = 0; i < g.instanceCount; i++) { const d = Math.hypot(l[4 * i] - c.x, l[4 * i + 2] - c.z); if (d > 3000 && d < 12000) s += f[4 * i + 3]; } return s; };
  const s0 = somme(); await b.image(150, 60300, 700, 40200, 61300, 690, 40200); const s1 = somme();
  check('après un saut, chaque nuage est entier dès la première image', s0 > 60 && s0 > .97 * s1, s0.toFixed(0) + ' bouffées, ' + s1.toFixed(0) + ' cinq secondes plus tard');
  /* on avance vers eux : au milieu de l’image, aucune bouffée ne paraît ni ne disparaît d’un coup */
  let avant = null, pire = 0, venues = 0; const V = new THREE.Vector3();
  for (let k = 0; k < 420; k++) {
    await b.image(1, 60300 + 12 * k, 700, 40200, 61300 + 12 * k, 760, 40200); const la = new Map();
    for (let i = 0; i < g.instanceCount; i++) { V.set(l[4 * i], l[4 * i + 1], l[4 * i + 2]).project(b.cam); la.set([r[4 * i], r[4 * i + 2], f[4 * i]].join(), { o: f[4 * i + 3], vu: Math.abs(V.x) < .8 && Math.abs(V.y) < .8 && V.z < 1 && Math.hypot(l[4 * i] - c.x, l[4 * i + 2] - c.z) > 2500 }); }
    if (avant) { la.forEach((q, cle) => { const p = avant.get(cle); if (q.vu) pire = Math.max(pire, Math.abs(q.o - (p ? p.o : 0))); if (!p && q.vu) venues++; }); avant.forEach((p, cle) => { if (p.vu && !la.has(cle)) pire = Math.max(pire, p.o); }); } avant = la;
  }
  check('un nuage qui approche s’étoffe sans changer de forme d’un coup', venues > 20 && pire < .06, venues + ' bouffées venues, de ' + (100 * pire).toFixed(1) + ' % au plus d’une image à l’autre'); b.d.detruire();
}

/* une forêt en volume et celle que le sol peint se confondent : des conifères ni bleutés ni bruns, quelle que soit la photo, et une forêt qui s’éclaire avec elle */
async function foret() {
  console.log('— La forêt a la couleur du sol où elle est peinte');
  const PINS = [.91, 1.11, .60], SAPINS = [.79, 1.14, .80], r = {};      // la teinte moyenne de l’essence sur la planche : rouge, vert, bleu
  const COULEURS = { sombre: 0x1141, verte: 0x3264, brune: 0x5265, 'bleutée': 0x22A8, 'champ pâle': 0xB5B2, 'lisière': (x, z, fondue) => photoUnie((x % 128 + 128) % 128 < 64 ? 0x3264 : 0xB5B2)(x, z, fondue) };
  for (const [nom, c] of Object.entries(COULEURS)) {
    const don = donnees(), m = mondeEurope(don, { x: 409600, z: -307200 }, 0); m.vegetation = () => 1 << 6 | 63; m.couleurSol = typeof c === 'function' ? c : photoUnie(c); m.climat = () => .6;
    const b = await banc({ donnees: don, monde: m, sans: 'batiments,aeroports,ombres,lumieres,circulation,bateaux,nuages,pluie,effets,spectacle,quartiers' }), e = r[nom] = { n: 0, vert: 0, rv: [9, 0], bv: [9, 0], loin: [0, 0, 0] }; await b.image(90, 300, 300, 200, 1300, 290, 200);
    b.sc.traverse((o) => { if (o.name === 'arbres') for (let a = o.geometry.attributes.iB.array, l = o.geometry.attributes.iC.array, i = 0; i < o.geometry.instanceCount * 4; i += 4) {
      const p = a[i + 3] >> 4, q = p === 1 ? PINS : p === 7 ? SAPINS : null; if (!q) continue; const v = a[i + 1] * q[1], x = a[i] * q[0] / v, y = a[i + 2] * q[2] / v;
      e.n++; for (let k = 0; k < 3; k++) e.loin[k] += l[i + k] * l[i + k] / 65025; e.vert += a[i + 1]; e.rv = [Math.min(e.rv[0], x), Math.max(e.rv[1], x)]; e.bv = [Math.min(e.bv[0], y), Math.max(e.bv[1], y)];
    } }); e.vert /= e.n; e.loin = e.loin.map((x) => x / e.n); b.d.detruire();
  }
  const l = ['sombre', 'verte', 'brune', 'bleutée'].map((n) => r[n]), dire = (k) => Object.keys(r).map((n) => n + ' ' + r[n][k].map((x) => x.toFixed(2)).join(' à ')).join(' ; ');
  check('le rouge des conifères reste entre 0,74 et 0,98 du vert', l.every((e) => e.n > 2000 && e.rv[0] > .74 && e.rv[1] < .98), dire('rv')); check('… et leur bleu entre 0,42 et 0,72', l.every((e) => e.bv[0] > .42 && e.bv[1] < .72), dire('bv'));
  check('une forêt claire sur la photo a des arbres plus clairs', r.verte.vert > 1.15 * r.sombre.vert, Object.keys(r).map((n) => n + ' ' + r[n].vert.toFixed(0)).join(' ; '));
  /* de loin (iC) : la couleur que mTerre donne à ce sol, sinon un front de forêt avancerait avec l’avion ; un arbre dans un champ pâle garde la sienne */
  const lin = (x) => x <= .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4), peint = (c) => { const a = [(c >> 11) * 8 + 4, (c >> 5 & 63) * 4 + 2, (c & 31) * 8 + 4].map((x) => { const l = lin(x / 255); return l / (1 + 1.15 * l); }), y = .30 * a[0] + .59 * a[1] + .11 * a[2]; return a.map((x) => 1.1 * Math.max(0, y + (x - y) * 1.16)); };
  const ecarts = ['sombre', 'verte', 'brune', 'bleutée'].map((n) => { const p = peint(COULEURS[n]); return r[n].loin.map((x, i) => x / p[i]); }), champ = r['champ pâle'].loin, bord = r['lisière'].loin.map((x, i) => x / peint(COULEURS.verte)[i]);
  check('de loin, la forêt a la couleur du sol où elle est peinte, à toute teinte', ecarts.every((e) => e.every((x) => x > .93 && x < 1.07)), ecarts.map((e) => e.map((x) => x.toFixed(2)).join('/')).join(' ; '));
  check('… et un arbre dans un champ pâle garde son vert', champ[1] > 1.15 * champ[0] && champ[1] > 1.8 * champ[2] && champ[1] < .15, champ.map((x) => x.toFixed(3)).join(' '));
  check('… et une lisière, celle du bois plutôt que celle du champ voisin', bord.every((x) => x > .85 && x < 1.15), bord.map((x) => x.toFixed(2)).join('/'));
}

/* ================================================================== les aéroports d’Europe */
const AIDE = require('./aide_europe.js'), EU = AIDE.EU, R = Math.PI / 180;
/* des fiches d’aéroport inventées, au format des vraies (EU.lireDetail) : voie parallèle, bretelles, aire, aérogare, hangar, tour, postes */
function detailFactice(B, id) {
  const a = B.aeroport(id), q = B.pistes(id)[0], L = Math.hypot(q.b.x - q.a.x, q.b.z - q.a.z), ux = (q.b.x - q.a.x) / L, uz = (q.b.z - q.a.z) / L, e = q.largeur / 2, g = Math.min(1, L / 2400);
  const P = (s, t) => [q.a.x - a.x + ux * s - uz * t, q.a.z - a.z + uz * s + ux * t], F = (...l) => new Float32Array([].concat(...l.map((p) => P(p[0], p[1])))), carre = (s, t, u, v) => F([s, t], [s + u, t], [s + u, t + v], [s, t + v]);
  const m = L / 2, cap = Math.atan2(uz, -ux) / R + 180, postes = [];
  for (let i = 0; i < 9; i++) { const p = P(m - 200 * g + 50 * g * i, 225 + e + 70 * g); postes.push({ x: p[0], z: p[1], cap: cap, t: i % 4 === 3 ? 2 : i > 6 ? 0 : 1, nom: 'A' + (i + 1) }); }
  return {
    id, tour: P(m + 420 * g, 340 + e).concat(38 * g + 6), postes,
    voies: [{ l: 23, nom: 'A', p: F([40, 180 + e], [m, 180 + e], [L - 40, 180 + e]) }, { l: 23, nom: 'A1', p: F([40, 0], [40, 180 + e]) }, { l: 18, nom: 'A2', p: F([m - 90, 0], [m, 90 + e], [m + 20, 180 + e]) }, { l: 23, nom: 'A3', p: F([L - 40, 0], [L - 40, 180 + e]) }],
    aires: [{ s: 0, p: carre(m - 260 * g, 200 + e, 520 * g, 140 * g + 20) }, { s: 1, p: carre(m + 280 * g, 200 + e, 160 * g, 90) }],
    batiments: [{ g: 1, h: 18, p: carre(m - 220 * g, 236 + e + 130 * g, 440 * g, 46) }, { g: 2, h: 14, p: carre(m + 300 * g, 300 + e, 60, 50) }, { g: 0, h: 9, p: F([m - 340 * g, 260 + e], [m - 300 * g, 260 + e], [m - 300 * g, 300 + e], [m - 320 * g, 300 + e], [m - 320 * g, 320 + e], [m - 340 * g, 320 + e]) }]
  };
}
/* un vrai coin d’Europe (l’échantillon versionné) et la seule partie « aéroports » du décor ; o.detail : ce que rend charge.detail */
const SANS = 'batiments,aeroports,ombres,lumieres,circulation,bateaux,nuages,pluie,effets,spectacle,quartiers';
async function bancEurope(lieu, o) {
  o = o || {}; const B = AIDE.base(), m = AIDE.monde(lieu, { rayon: o.rayon || 6000, B }), don = { monde: donnees().monde, image: () => Promise.reject(new Error('sans image')) };
  EU.charge.detail = o.detail || ((id) => Promise.resolve(detailFactice(B, id)));
  m.soleil = { x: .4, y: .7, z: .5 }; m.nuit = o.nuit || 0; m.glsl = MO.glsl; m.uniformes = uniformes(m.zone); m.niveau = m.E.niveau; m.vent = (x, y, z, t, s) => { s.x = -3; s.y = 0; s.z = 2; return s; };
  const b = await banc({ donnees: don, monde: m, qualite: o.qualite, sans: (o.effets ? SANS.replace(',effets', '') : SANS) + (o.arbres ? '' : ',arbres') }), T = b.A.terrains;
  return Object.assign(b, { B, T, un(x, y, z, sujet) { b.cam.position.set(x, y, z); b.cam.lookAt(x + 1000, y - 100, z); b.cam.updateMatrixWorld(); b.d.maj(1 / 30, b.cam, sujet || null); },
    /* l’avion au-dessus d’un aéroport : l’origine le suit, comme dans le jeu */
    aller(id, h, dx) { const a = B.aeroport(id), O = m.origine, X = a.x + (dx || 0), Z = a.z, pres = Math.abs(X) < 57344 && Math.abs(Z) < 49152, ox = pres ? 0 : Math.round(X / 4096) * 4096, oz = pres ? 0 : Math.round(Z / 4096) * 4096; if (ox !== O.x || oz !== O.z) { const ex = ox - O.x, ez = oz - O.z; m.deplacer(ex, ez); b.d.deplacer(ex, ez); } m.suivre(X - O.x, Z - O.z); b.un(X - O.x, m.hauteur(X - O.x, Z - O.z) + (h || 300), Z - O.z); } });
}
/* ce que la carte graphique garderait : géométries, tampons, matériaux et textures vus à l’écran et pas encore rendus */
function comptable(racine) {
  const g = new Set(), b = new Map(), m = new Set(), t = new Set(), suivi = (s, o, f) => { s.add(o); o.addEventListener('dispose', function fin() { o.removeEventListener('dispose', fin); s.delete(o); if (f) f(); }); };
  return { voir() {
    racine.traverseVisible((o) => {
      const q = o.geometry; if (!q) return; const l = Object.values(q.attributes).concat(q.index || []);
      if (!g.has(q)) suivi(g, q, () => Object.values(q.attributes).concat(q.index || []).forEach((a) => b.delete(a))); l.forEach((a) => b.set(a, a.array.byteLength));
      if (!m.has(o.material)) { suivi(m, o.material); const mt = o.material, base = mt.isShaderMaterial ? mt : THREE.ShaderLib[mt.isMeshLambertMaterial ? 'lambert' : 'basic'], s = { uniforms: Object.assign({}, mt.uniforms), vertexShader: base.vertexShader, fragmentShader: base.fragmentShader }; if (mt.onBeforeCompile) mt.onBeforeCompile(s, null); Object.values(s.uniforms).forEach((u) => { if (u && u.value && u.value.isTexture && !t.has(u.value)) suivi(t, u.value); }); }
    });
    return { geometries: g.size, tampons: b.size, octets: [...b.values()].reduce((x, y) => x + y, 0), materiaux: m.size, textures: t.size };
  } };
}
const attributs = (T, nom) => T.groupe.children.filter((o) => o.name === nom).map((o) => o.geometry.attributes);
/* un point du monde (local) à s mètres du seuil d’un sens, t à droite */
function sensDe(q, e) { const S = e ? q.b : q.a, F = e ? q.a : q.b, L = Math.hypot(F.x - S.x, F.z - S.z), ux = (F.x - S.x) / L, uz = (F.z - S.z) / L; return { L, S, ux, uz, f: (s, t) => [S.x + ux * s - uz * t, S.z + uz * s + ux * t] }; }

async function aeroports() {
  const DA = GG.sim.decorAeroports, B = AIDE.base(), N = DA.numero;
  console.log('— Aéroports : les règles');
  check('numéros de piste', [['09L', 9, 1], ['27R', 27, 2], ['18C', 18, 3], ['4W', 4, 4], ['36', 36, 0], ['5', 5, 0], ['H1', -1, 0], ['', -1, 0], [null, -1, 0], ['99', -1, 0], ['NE', -1, 0]].every((c) => N(c[0])[0] === c[1] && N(c[0])[1] === c[2]));
  let pire = 9; for (let W = 3; W <= 90; W++) for (const L of [180, 500, 900, 1500, 3000]) { const k = DA.marques(L, W); pire = Math.min(pire, W / 2 - k.nb * 3.6, W - k.chiffre * .85); } check('seuils et chiffres tiennent dans la chaussée, de 3 à 90 m', pire > .5, pire.toFixed(2) + ' m de reste');
  const toutes = [].concat(...B.aeroports.map((a) => B.pistes(a.id))); let k = 0, faux = 0; toutes.forEach((q) => { k++; if (N(q.noms[0])[0] < 0 || N(q.noms[1])[0] < 0) faux++; }); check('les ' + k + ' pistes de la base ont deux numéros lisibles', k > 5000 && !faux, faux || undefined);
  /* PAPI et ILS : le même plan, le même point visé */
  const NAV = require(path.join(ROOT, 'js/sim/navigation.js')); let e1 = 0, e2 = 0, n = 0;
  toutes.forEach((q, i) => { if (i % 7) return; [0, 1].forEach((s) => { const c = sensDe(q, s), p = c.f(-5000, 0), pl = DA.pente(q, s), il = NAV.ils(q, s, { x: p[0], y: c.S.y + (5000 + DA.recul(c.L, 300)) * Math.tan(pl * R), z: p[1] }, {}); n++; e1 = Math.max(e1, Math.abs(il.plan - pl)); if (il.planRecu) e2 = Math.max(e2, Math.abs(il.pente)); }); });
  check('PAPI et ILS : même pente, même point visé (' + n + ' bouts de piste)', n > 1000 && !e1 && e2 < .02, 'écart ' + e1 + '°, aiguille ' + e2.toFixed(4));

  console.log('— Aéroports : ce qui est posé');
  const PLATS = { aDim: [0, 1, 2, 3], aNum: [0, 1, 2, 3], aPar: [0, 1, 2, 3], aB: [0, 1, 2, 3], aF: [2, 3], normal: [0, 1, 2] };
  const lieux = ['LFPG', 'LOWI', 'EHAM', 'LGSR', 'LPMA', 'LFLJ', 'LSGG'], S = { plats: 0, inegaux: {}, bande: 0, dehors: 0, papi: 0, feux: 0, sol: 0, touche: '', sommets: 0, vides: [] };
  for (const id of lieux) {
    const b = await bancEurope({ aero: id }), O2 = b.m.origine; b.aller(id); await b.T.attendre(); const T = b.T.terrains[id], F = T.F; if (!T.complet) S.vides.push(id);
    const pistes = B.pistes(id);
    ['pistes', 'pistes naturelles'].forEach((nom) => attributs(T, nom).forEach((a) => {
      const p = a.position.array; for (let i = 0; i < p.length; i += 3) {
        const X = p[i] + F.X, Z = p[i + 2] + F.Z; let q0 = null, d0 = 1e9, s0 = 0; pistes.forEach((q) => { const c = sensDe(q, 0), s = (X - q.a.x) * c.ux + (Z - q.a.z) * c.uz, t = Math.abs((Z - q.a.z) * c.ux - (X - q.a.x) * c.uz), d = Math.max(t - q.largeur / 2, -s - q.avant[0], s - c.L - q.avant[1]); if ((nom === 'pistes') === (q.surface === 'dur') && d < d0) { d0 = d; q0 = q; s0 = s; } });
        S.sommets++; if (d0 < 1) S.bande = Math.max(S.bande, Math.abs(p[i + 1] - O.altPiste(q0, s0) - .05)); S.dehors = Math.max(S.dehors, d0);
      }
    }));
    /* les PAPI : posés en face du point visé, réglés de part et d’autre de la pente de l’ILS */
    const a = attributs(T, 'balisage')[0], papi = []; for (let i = 0; i < a.aD.count; i++) if (a.aD.array[i * 4 + 2] === 2) papi.push({ x: a.position.array[i * 3] + F.X, y: a.position.array[i * 3 + 1] + a.aL.array[i * 4 + 1], z: a.position.array[i * 3 + 2] + F.Z, dx: a.aD.array[i * 4], dz: a.aD.array[i * 4 + 1], a: a.aD.array[i * 4 + 3] });
    let guides = 0; pistes.forEach((q) => [0, 1].forEach((s) => {
      const pl = DA.pente(q, s); if (!pl) return; guides++; const c = sensDe(q, s), v = DA.recul(c.L, 300), l = papi.filter((p) => { const u = (p.x - c.S.x) * c.ux + (p.z - c.S.z) * c.uz, t = (p.z - c.S.z) * c.ux - (p.x - c.S.x) * c.uz; return Math.abs(u - v) < 1 && t < -q.largeur / 2 && t > -q.largeur / 2 - 50 && Math.abs(p.dx + c.ux) < .01 && Math.abs(p.dz + c.uz) < .01; });
      if (l.length !== 4) { S.papi++; return; } const p = c.f(-3000, 0), y = c.S.y + (3000 + v) * Math.tan(pl * R), vus = l.map((f) => Math.atan2(y - f.y, (p[0] - f.x) * f.dx + (p[1] - f.z) * f.dz) / R - f.a), blancs = vus.filter((w) => w > .1).length, rouges = vus.filter((w) => w < -.1).length; if (blancs !== 2 || rouges !== 2) S.papi++;
    }));
    if (papi.length !== guides * 4) S.papi++; S.feux += papi.length;
    /* une valeur « flat » est la même aux trois sommets de chaque triangle : Safari ne dit pas lequel il lit (docs/JEUX-3D.md, § 4.4) */
    T.groupe.children.forEach((o) => { const g = o.geometry, t = g.attributes, ix = g.index && g.index.array, n = ix ? ix.length : t.position.count; for (const nom in PLATS) if (t[nom] && (nom !== 'normal' || t.aF)) for (const c of PLATS[nom]) for (let i = 0; i < n; i += 3) { const v = [0, 1, 2].map((k) => t[nom].array[(ix ? ix[i + k] : i + k) * t[nom].itemSize + c]); S.plats++; if (v[0] !== v[1] || v[0] !== v[2]) S.inegaux[o.name + ' ' + nom] = 1; } });
    /* voies et aires : sur le sol, jamais dessous */
    attributs(T, 'voies et aires').forEach((q) => { const p = q.position.array; for (let i = 0; i < p.length; i += 3) S.sol = Math.max(S.sol, Math.abs(p[i + 1] - b.m.hauteur(p[i] + F.X - O2.x, p[i + 2] + F.Z - O2.z))); });
    /* rien ne dépasse au-dessus des pistes : l’avion roule d’un bout à l’autre */
    pistes.forEach((q) => { const c = sensDe(q, 0); for (let s = -q.avant[0]; s < c.L + q.avant[1]; s += 15) for (const t of [-1, 0, 1]) { const p = c.f(s, t * q.largeur / 2), o = b.d.obstacle(p[0] - O2.x, O.altPiste(q, s) + 4, p[1] - O2.z, 3); if (o) S.touche = id + ' ' + o.type; } });
    b.d.detruire();
  }
  check('tous les aéroports de l’échantillon sont complets', !S.vides.length, S.vides.join() || lieux.length);
  check('valeurs « flat » : les mêmes aux trois sommets de chaque triangle', S.plats > 1e4 && !Object.keys(S.inegaux).length, Object.keys(S.inegaux).join(', ') || S.plats + ' relevées');
  check('la bande suit GG.sim.outils.altPiste (' + S.sommets + ' sommets)', S.bande < .005, S.bande.toFixed(4) + ' m'); check('chaussée, accotements et pelouse à leur place', S.dehors < 54 && S.dehors > 45, S.dehors.toFixed(1) + ' m du bord au plus');
  check('PAPI : quatre feux par bout guidé, deux blancs et deux rouges sur la pente de l’ILS', !S.papi && S.feux > 60, S.papi || S.feux + ' feux'); check('voies et aires posées sur le sol', S.sol < .02, S.sol.toFixed(3) + ' m'); check('aucun obstacle sur une piste', !S.touche, S.touche || undefined);
  /* deux pistes en pente qui se croisent n’ont la même altitude qu’au milieu : la chaussée que l’on voit passe de l’une à l’autre comme la roue, et la pelouse de l’une
     ne passe pas sur l’autre. En herbe, l’une en dur, les deux en dur */
  let pireC = 0, nbC = 0, ouC = '', pireP = 0, nbP = 0, ouP = '';
  for (const id of ['EGSG', 'LFTP', 'LGIR']) {
    const b = await bancEurope({ aero: id }), O2 = b.m.origine; b.aller(id); await b.T.attendre(); const T = b.T.terrains[id], F = T.F;
    const surUne = (x, z) => F.pistes.some((q) => { const s = (x - q.ax) * q.ux + (z - q.az) * q.uz; return s > -q.av[0] && s < q.L + q.av[1] && Math.abs((z - q.az) * q.ux - (x - q.ax) * q.uz) < q.W / 2; });
    T.groupe.children.filter((o) => o.name === 'pistes' || o.name === 'pistes naturelles').forEach((o) => {
      const t = o.geometry.attributes, p = t.position.array, st = t.aST.array, di = t.aDim.array, ix = o.geometry.index.array;
      for (let i = 0; i < ix.length; i += 3) {
        const v = [ix[i], ix[i + 1], ix[i + 2]], cote = (k, l) => Math.hypot(p[v[k] * 3] - p[v[l] * 3], p[v[k] * 3 + 2] - p[v[l] * 3 + 2]), n = Math.ceil(Math.max(cote(0, 1), cote(1, 2), cote(2, 0)) / 4), [L, W, av0, av1] = di.slice(v[0] * 4, v[0] * 4 + 4);
        for (let k = 0; k <= n; k++) for (let l = 0; k + l <= n; l++) {
          const lu = (a, pas, c) => (k * a[v[0] * pas + c] + l * a[v[1] * pas + c] + (n - k - l) * a[v[2] * pas + c]) / n, s = lu(st, 2, 0), x = lu(p, 3, 0), z = lu(p, 3, 2), dessus = () => lu(p, 3, 1) - .05 - b.m.hauteur(x + F.X - O2.x, z + F.Z - O2.z);
          if (Math.abs(lu(st, 2, 1)) > W / 2 || s < -av0 || s > L + av1) { if (surUne(x, z)) { nbP++; if (dessus() > pireP) { pireP = dessus(); ouP = id; } } continue; }
          const e = Math.abs(dessus()); nbC++; if (e > pireC) { pireC = e; ouC = id + ' à ' + s.toFixed(0) + ' m du seuil'; }
        }
      }
    });
    b.d.detruire();
  }
  check('au croisement de deux pistes, la chaussée que l’on voit est celle où passe la roue', nbC > 50000 && pireC < .12, (100 * pireC).toFixed(1) + ' cm au pire, ' + ouC + ', ' + nbC + ' points');
  check('… et la pelouse de l’une ne recouvre pas les roues sur l’autre', nbP > 2000 && pireP < .2, (100 * pireP).toFixed(1) + ' cm au pire, ' + ouP + ', ' + nbP + ' points');

  console.log('— Arbres : les essences du climat, jamais sur une piste, une voie ou l’eau');
  for (const [id, regle, dit, creux] of [['LOWI', (n) => n[7] + n[1] > .35 * n.t && !n[4] && !n[6], 'sapins et pins, ni olivier ni palmier'], ['LGSR', (n) => n[4] + n[5] + n[0] + n[1] + n[2] > .9 * n.t && !n[7], 'oliviers, cyprès, pins et chênes, pas un sapin'], ['LFLJ', (n) => n[7] + n[1] > .3 * n.t && !n[4], 'des sapins en montagne', true]]) {
    const b = await bancEurope({ aero: id }, { arbres: true, detail: () => Promise.resolve(detailFactice(B, id)) }), n = { t: 0, mal: 0, eau: 0, sous: 0, dans: 0 }, piste = B.pistes(id)[0], bouts = [0, 1].map((k) => sensDe(piste, k)), O2 = b.m.origine; for (let i = 0; i < 8; i++) n[i] = 0;
    b.aller(id, 60); await b.d.attendre(b.cam.position.x, b.cam.position.y, b.cam.position.z); for (let i = 0; i < 60; i++) { b.aller(id, 60, (i % 6 - 3) * 500); if (i % 8 === 0) await souffle(); }
    b.d.groupe.children.forEach((o) => { if (o.name !== 'arbres' || !o.visible) return; const a = o.geometry.attributes.iA.array, c = o.geometry.attributes.iB.array, e = o.matrix.elements; for (let i = 0; i < o.geometry.instanceCount; i++) { const x = a[i * 4] / 64 + e[12], z = a[i * 4 + 1] / 64 + e[14]; n.t++; n[c[i * 4 + 3] >> 4]++; if (b.T.emprise(x, z, 4, true)) n.mal++; if (b.m.distRivage(x, z) < 3) n.eau++;
      bouts.forEach((c, k) => { const dx = x + O2.x - c.S.x, dz = z + O2.z - c.S.z, s = -(dx * c.ux + dz * c.uz) - piste.avant[k], t = Math.abs(dz * c.ux - dx * c.uz); if (s < 25 || s > 470 || t > 20 + .15 * s) return; if (b.m.hauteur(x, z) + 21 > c.S.y + .02 * s) n.dans++; else n.sous++; }); } });
    check(id + ' : ' + dit, n.t > 100 && regle(n), n.t + ' arbres : ' + [0, 1, 2, 3, 4, 5, 6, 7].map((i) => n[i]).join(' ')); check(id + ' : aucun sur l’aéroport ni dans l’eau', !n.mal && !n.eau, n.mal + n.eau || undefined); check(id + ' : dans la trouée d’approche, aucun arbre au-dessus de la pente des avions' + (creux ? ', et la forêt en contrebas' : ''), !n.dans && (!creux || n.sous > 20), n.dans + ' trop hauts, ' + n.sous + ' dessous'); b.d.detruire();
  }

  console.log('— Aéroports : l’origine glisse, la piste choisie s’allume, ce qui manque ne gêne pas');
  {
    const b = await bancEurope({ aero: 'LFPG' }, { nuit: 1 }), id = 'LFPG', a = B.aeroport(id), O2 = b.m.origine; b.aller(id); await b.T.attendre();
    const D = detailFactice(B, id), centre = (p) => { let x = 0, z = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; } return [x * 2 / p.length, z * 2 / p.length]; }, sol = (x, z) => b.m.hauteur(x - O2.x, z - O2.z);
    const essais = [[D.tour, 'tour'], [centre(D.batiments[0].p), 'immeuble'], [centre(D.batiments[1].p), 'immeuble'], [[D.postes[1].x, D.postes[1].z], 'avion'], [[a.x + 9000, a.z], null]];
    const touches = () => essais.map(([p]) => { const X = p[0] > 1e5 ? p[0] : a.x + p[0], Z = p[0] > 1e5 ? p[1] : a.z + p[1], o = b.d.obstacle(X - O2.x, sol(X, Z) + 3, Z - O2.z, 2); return o ? o.type : null; });
    const tr = b.d.tours(); check('la tour est connue du film', tr.length < 4 && tr.some((t) => Math.hypot(t.x + O2.x - a.x - D.tour[0], t.z + O2.z - a.z - D.tour[1]) < .01 && t.h > 12), tr.length + ' tours'); const avant = touches(), G = b.T.terrains[id].groupe.matrix.elements, ou = [G[12] + O2.x, G[14] + O2.z]; b.m.deplacer(-20480, 12288); b.d.deplacer(-20480, 12288); const apres = touches();
    check('tour, aérogare, hangar et avion garé arrêtent l’avion, rien ailleurs', avant.join() === essais.map((e) => e[1]).join(), avant.join()); check('après un glissement : mêmes murs, même place au millimètre', apres.join() === avant.join() && Math.abs(G[12] + O2.x - ou[0]) + Math.abs(G[14] + O2.z - ou[1]) < .001);
    const E = b.T.emprise, q = B.pistes(id)[0], c = sensDe(q, 0), dans = (s, t, m) => { const p = c.f(s, t); return E(p[0] - O2.x, p[1] - O2.z, m || 0); };
    check('emprise : la piste, la voie, l’aire et la pelouse entre elles, pas la campagne', dans(500, 0) && dans(500, 180 + q.largeur / 2) && dans(c.L / 2, 260 + q.largeur / 2) && dans(500, 100) && !dans(500, -1500) && b.T.pret(a.x - O2.x, a.z - O2.z, a.x - O2.x + 512, a.z - O2.z + 512));
    b.A.cam.x += 20480; const saute = b.T.pret(a.x - O2.x, a.z - O2.z, a.x - O2.x + 512, a.z - O2.z + 512); b.A.cam.x -= 20480; check('après un saut, personne ne bâtit avant de savoir quels aéroports sont là', !saute);
    /* le même endroit, lu comme le nuanceur du sol le lira */
    const K = DA.masque, lu = (p) => { const r = K.uAeroR.value, t = K.uAero.value.image, u = Math.floor((p[0] - O2.x - r.x) * r.z * t.width), v = Math.floor((p[1] - O2.z - r.y) * r.z * t.height); return u < 0 || v < 0 || u >= t.width || v >= t.height ? 0 : t.data[v * t.width + u]; };
    check('enceinte pour le nuanceur du sol : la piste et la pelouse dedans, la campagne dehors', K.uAeroR.value.w === 1 && lu(c.f(500, 0)) === 255 && lu(c.f(500, 100)) === 255 && lu(c.f(c.L / 2, 240)) === 255 && lu(c.f(500, -900)) === 0);
    b.d.detruire(); check('tout est rendu : plus un objet dans la scène', b.sc.children.filter((o) => !o.isLight).length === 0 && !K.uAero.value && !K.uAeroR.value.w, b.sc.children.length);
  }
  {
    /* au bout des pistes : un abri à 40 m du bout, une antenne d’ILS dessinée comme un bâtiment, un hall de 12 m à 300 m dans l’axe, le même loin de l’axe */
    const B1 = AIDE.base(), a = B1.aeroport('LFPG'), q = B1.pistes('LFPG')[0], c = sensDe(q, 0), ou = [[-40, 0, 14, 14, 7], [-430, 0, 6, 38, 6.5], [-300, 0, 30, 30, 12], [-300, 160, 30, 30, 12]].map(([s, t, u, v, h]) => [s - q.avant[0], t, u, v, h]);
    const b = await bancEurope({ aero: 'LFPG' }, { detail: (id) => { const D = detailFactice(B1, id); if (id === 'LFPG') ou.forEach(([s, t, u, v, h]) => D.batiments.push({ g: 0, h, p: new Float32Array([].concat(...[[-u, -v], [-u, v], [u, v], [u, -v]].map(([x, y]) => { const p = c.f(s + x / 2, t + y / 2); return [p[0] - a.x, p[1] - a.z]; }))) })); return Promise.resolve(D); } }), O2 = b.m.origine;
    b.aller('LFPG'); await b.T.attendre(); const haut = ou.map(([s, t]) => { const p = c.f(s, t), x = p[0] - O2.x, z = p[1] - O2.z, y = b.m.hauteur(x, z); let h = 0; for (let k = 1; k < 20; k += .5) if (b.d.obstacle(x, y + k, z, .2)) h = k; return h; });
    check('au bout des pistes : ni abri ni antenne en travers de l’axe, et rien au-dessus de la pente des avions', !haut[0] && !haut[1] && haut[2] > 4 && haut[2] < 8.5 && haut[3] > 11, haut.join(' ; ') + ' m'); b.d.detruire();
  }
  {
    const b = await bancEurope({ aero: 'LFLJ' }, { nuit: 1 }), feux = () => { const o = attributs(b.T.terrains.LFLJ, 'balisage')[0]; return o ? [...o.aOn.array].filter((v) => v > 0).length : 0; }; b.aller('LFLJ'); await b.T.attendre();
    const n0 = feux(); b.d.arrivee('LFLJ-04-22/22'); await b.T.attendre(); const n1 = feux(); b.d.arrivee(B.piste('LFLJ-04-22'), '22'); b.d.arrivee(null); await b.T.attendre();
    check('piste sans balisage : éteinte la nuit, éclairée quand elle est la piste d’arrivée', !n0 && n1 > 30 && !feux(), n0 + ' → ' + n1 + ' → ' + feux()); b.d.detruire();
  }
  for (const [nom, detail] of [['fiche refusée', () => Promise.reject(new Error('refus'))], ['fiche absente', () => Promise.resolve(null)], ['fiche vide', (id) => Promise.resolve({ id, tour: null, voies: [], aires: [], batiments: [], postes: [] })], ['fiche qui ne vient jamais', () => new Promise(() => { })]]) {
    const b = await bancEurope({ aero: 'LFPG' }, { detail, rayon: 3000 }); b.aller('LFPG'); for (let i = 0; i < 40; i++) { b.aller('LFPG'); await souffle(); } if (nom !== 'fiche qui ne vient jamais') await b.T.attendre();
    const T = b.T.terrains.LFPG; check(nom + ' : pistes et feux sont là', !!T && attributs(T, 'pistes').length > 0 && attributs(T, 'balisage').length > 0, T && (T.complet ? 'complet' : 'léger')); b.d.detruire();
  }
  {
    /* le réseau manque pendant l’approche, puis revient */
    const vraie = performance.now.bind(performance), pieces = (b) => { const l = []; b.T.terrains.LFPG.groupe.traverse((o) => { if (o.geometry) l.push(o.name + ' ' + o.geometry.attributes.position.count); }); return l.sort().join(', '); }, arbres = (b) => { let n = 0; b.A.arbres.morceaux(-1e6, -1e6, 1e6, 1e6, (g) => { n += g.instanceCount; }); return n; };
    let coupe = false, saut = 0; const vol = async () => { const b = await bancEurope({ aero: 'LFPG' }, { rayon: 3000, arbres: true, detail: (id) => (coupe ? Promise.reject(new Error('réseau')) : Promise.resolve(detailFactice(B, id))) }); b.aller('LFPG'); await b.T.attendre(); for (let i = 0; i < 300; i++) { b.aller('LFPG'); if (i % 20 === 0) await souffle(); } return b; };
    const u = await vol(), voulu = pieces(u), bois = arbres(u); u.d.detruire(); coupe = true; const b = await vol(), avant = pieces(b); coupe = false; performance.now = () => vraie() + saut;
    for (let i = 0; i < 1200 && pieces(b) !== voulu; i++) { saut += i ? 50 : 9000; b.aller('LFPG'); if (i % 5 === 0) await souffle(); } const apres = pieces(b); for (let i = 0; i < 1500 && arbres(b) !== bois; i++) { b.aller('LFPG'); if (i % 20 === 0) await souffle(); } performance.now = vraie;
    check('réseau perdu, puis revenu : l’aéroport inventé laisse la place au vrai, et ses arbres avec lui', avant !== voulu && apres === voulu && bois > 0 && arbres(b) === bois, bois + ' arbres, puis ' + arbres(b)); b.d.detruire();
  }
  {
    /* aucune tuile de ce coin-là : ni relief, ni rivage */
    const b = await bancEurope({ aero: 'LFPG' }, { rayon: 3000, effets: true }), id = 'LPPT', a = B.aeroport(id); b.aller(id); await b.T.attendre(); const T = b.T.terrains[id], O2 = b.m.origine;
    check('le relief n’est pas encore là : l’aéroport se pose quand même, avions compris', b.m.niveau(a.x - O2.x, a.z - O2.z) < 0 && T && T.complet && T.gares.length > 3 && T.mats.length > 0 && T.obst.some((o) => o.aerogare), T && T.gares.length + ' avions, ' + T.mats.length + ' mâts');
    const P = b.A.particules, n0 = P.nombre(); b.d.eclabousse(b.cam.position.x, b.cam.position.z, 1, 372); P.maj(.01); const n = P.nombre(), q = b.sc.getObjectByName('particules').geometry.attributes.iC.array; let bon = 0; for (let i = 0; i < n; i++) if (Math.abs(q[i * 4 + 1] - 372.2) < .5) bon++;
    check('une gerbe d’eau naît au niveau du lac', n - n0 > 40 && bon === n - n0, bon + ' gouttes sur ' + (n - n0)); b.d.detruire();
  }
  {
    /* la tuile fine arrive pendant que l’on est là : la pelouse des pistes s’arrête alors au rivage */
    const b = await bancEurope({ aero: 'LPMA' }), m = b.m, O2 = m.origine, q = b.B.pistes('LPMA')[0], L = Math.hypot(q.b.x - q.a.x, q.b.z - q.a.z), ux = (q.b.x - q.a.x) / L, uz = (q.b.z - q.a.z) / L;
    /* la mer à 45 m de l’axe, d’un côté */
    m.distRivage = (x, z) => 45 - ((z + O2.z - q.a.z) * ux - (x + O2.x - q.a.x) * uz); m.niveau = () => 3; b.aller('LPMA'); await b.T.attendre(); const T = b.T.terrains.LPMA, F = T.F, p = b.cam.position;
    const etroits = () => { const l = T.bandes.geometry.attributes.aSol; let n = 0; for (let i = 0; i < l.count; i++) if (l.getW(i) < F.pistes[0].pel - 1) n++; return n; };
    const avant = etroits(); m.niveau = m.E.niveau; await new Promise((ok) => setTimeout(ok, 480)); for (let i = 0; i < 400; i++) { b.un(p.x, p.y, p.z); if (i % 40 === 0) await souffle(); }
    check('un rivage plus fin arrive : la pelouse des pistes s’y arrête', !avant && etroits() > 50, 'pelouse plus étroite en ' + avant + ' puis ' + etroits() + ' sommets'); b.d.detruire();
  }

  console.log('— Cinquante aéroports, l’un après l’autre');
  {
    const b = await bancEurope({ aero: 'LFPG' }, { rayon: 3000, detail: (id) => Promise.resolve(id.charCodeAt(id.length - 1) % 5 ? detailFactice(B, id) : null) }), C = comptable(b.sc), tous = B.aeroports.filter((a) => a.detail && !a.zone), l = []; for (let i = 0; i < 50; i++) l.push(tous[Math.floor((i + .5) * tous.length / 50)].id);
    const poser = async (id) => { b.aller(id, 500); await b.T.attendre(); b.aller(id, 500); b.aller(id, 500); C.voir(); };
    await poser('LFPG'); await poser('EHAM'); await poser('LFLJ'); await poser('LOWI'); await poser('LFPG'); const avant = C.voir(), t0 = performance.now(); let poses = 0, haut = 0, complets = 0, legers = 0;
    for (const id of l) { await poser(id); if (b.T.terrains[id] && b.T.terrains[id].complet) poses++; haut = Math.max(haut, C.voir().geometries); const v = Object.values(b.T.terrains); complets = Math.max(complets, v.filter((q) => q.complet).length); legers = Math.max(legers, v.filter((q) => q.F.d > 4000).length); }
    await poser('LFPG'); const apres = C.voir(); check('cinquante aéroports complets posés', poses === 50, poses + ' en ' + Math.round(performance.now() - t0) + ' ms, ' + haut + ' géométries au plus');
    check('trois aéroports complets et dix en tout au plus', complets < 4 && legers < 11, complets + ' et ' + legers); check('rien ne reste derrière', JSON.stringify(avant) === JSON.stringify(apres), JSON.stringify(avant) + ' → ' + JSON.stringify(apres)); b.d.detruire(); C.voir(); const reste = C.voir(); check('le décor détruit, la mémoire est vide', !reste.geometries && !reste.materiaux && !reste.tampons, JSON.stringify(reste));
  }
  {
    /* en vol, il se construit sans que l’image en souffre ; après un saut, il est là dès les premières secondes */
    const b = await bancEurope({ aero: 'LFPG' }), poser = async () => { const t = [], p = b.cam.position; for (let i = 0; i < 3000 && !(b.T.terrains.LFPG && b.T.terrains.LFPG.pret); i++) { const t0 = performance.now(); b.un(p.x, p.y, p.z); t.push(performance.now() - t0); if (i % 8 === 0) await new Promise((ok) => setTimeout(ok, 20)); } const n = t.length; t.sort((x, y) => x - y); return { n, m: t[n >> 1], p: t[Math.floor(n * .95)] }; };
    const dire = (r) => r.n + ' images, médiane ' + r.m.toFixed(2) + ' ms, 95 % ' + r.p.toFixed(2) + ' ms';
    b.aller('LFPG', 300, 60000); b.aller('LFPG', 300); await souffle(); const saut = await poser();
    for (let i = 0; i < 210; i++) { b.aller('LFPG', 300, i < 5 ? 60000 : 19000); if (i % 40 === 0) await souffle(); } check('loin, il redevient léger', !b.T.terrains.LFPG.complet && !b.A.presse);
    for (const d of [17000, 15000, 13000]) b.aller('LFPG', 300, d); const vol = await poser();
    check('un aéroport complet arrive par petites tranches', vol.n > 3 && vol.n < 3000 && saut.n < 200, 'en vol ' + dire(vol) + ' ; après un saut ' + dire(saut)); b.d.detruire();
  }
}

(async () => {
  const seul = process.argv[2] === 'empreintes';
  console.log('— Sans Europe : les mêmes tampons, les mêmes nuanceurs');
  for (const nom of Object.keys(CAS)) {
    const b = await CAS[nom](), e = empreinte(b.d);
    if (seul) console.log('  ' + nom + ': ' + JSON.stringify(e).replace(/","/g, '",\n      "') + ',');
    else { const faux = Object.keys(Object.assign({}, GELEES[nom], e)).filter((k) => (GELEES[nom] || {})[k] !== e[k]); check(nom + ' : ' + Object.keys(e).length + ' familles de tampons inchangées', !faux.length, faux.map((k) => k + ' ' + (GELEES[nom] || {})[k] + ' → ' + e[k]).join(' ; ') || undefined); }
    b.d.detruire();
  }
  if (!seul) {
    await pistesDegagees();
    console.log('— L’origine glisse : rien ne bouge à l’écran');
    const depart = { x: 409600, z: -307200 }, fixe = await volEurope(depart, []), mobile = await volEurope(depart, [[13, -4096, 8192], [165, 20480, -4096], [200, 12288, -8192], [262, 4096, 4096], [320, -65536, 53248], [400, 53248, -49152]]);
    const pires = {}; fixe.sorties.forEach((r, i) => { const e = ecart(r, mobile.sorties[i]); Object.keys(e).forEach((k) => { pires[k] = Math.max(pires[k] || 0, e[k]); }); });
    const vus = Object.keys(pires).filter((k) => fixe.sorties.some((r) => (r[k] || []).length));
    ['nuages', 'arbres', 'particules', 'traces', 'eclair', 'lueur de l’éclair', 'vitesse de la pluie', 'centre des ombres', 'camions et largage', 'objets', 'points'].forEach((k) => check(k + ' : même place avec et sans glissements', vus.indexOf(k) >= 0 && pires[k] < (k === 'particules' ? .2 : .06), vus.indexOf(k) < 0 ? 'jamais vu' : pires[k].toFixed(3) + ' m sur ' + Math.max(...fixe.sorties.map((r) => (r[k] || []).length)) + ' points'));
    check('collisions identiques', fixe.ob === mobile.ob && /pylone/.test(fixe.ob));
    await sommeil(); await nuages(); await foret(); await aeroports();
  }
  console.log(failures ? '\n' + failures + ' ÉCHEC(S) sur ' + controles : '\nTout est bon : ' + controles + ' contrôles');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('ÉCHEC', e); process.exit(1); });
