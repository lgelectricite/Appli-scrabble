/*
 * Corniche — les cinq habitacles (outils/voitures/interieur_*.py → data/corniche/voitures/<id>-poste*), sans écran : vrais paquets, vrai THREE, toiles factices.
 * Budgets, paysage et route visibles depuis l’œil, alignement sur la carrosserie, volant sans retard, commandes, écrans, rétroviseurs.
 *
 *   node tests/test_voiture_habitacles.js
 */
'use strict';
var fs = require('fs'), path = require('path'), v8 = require('v8'), vm = require('vm');
v8.setFlagsFromString('--expose-gc'); var balai = vm.runInNewContext('gc');
var RACINE = path.join(__dirname, '..'), DOS = path.join(RACINE, 'data', 'corniche', 'voitures');
var O = require('../js/sim/outils.js'), THREE = require('../vendor/three.min.js');
require('../js/sim/voiture-conduite.js'); require('../js/sim/cockpit.js'); require('../js/sim/voiture-modeles.js');
var GG = global.GG, C = GG.sim.conduite, M = GG.sim.voitures, K = GG.sim.cockpit, IDS = ['pitchoun', 'farandole', 'girelle', 'nacre', 'bastidon'];

var ok = 0, rates = [];
function verifie(cond, nom, detail) { if (cond) ok++; else rates.push(nom); console.log((cond ? '  ok   ' : '  RATE ') + nom + (detail !== undefined ? '  (' + detail + ')' : '')); }
function chemin(f) { return path.join(DOS, f); }
function tampon(f) { var b = fs.readFileSync(chemin(f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
global.createImageBitmap = function (b, op) { return Promise.resolve({ width: op && op.resizeWidth || 16, height: op && op.resizeHeight || 16, close: function () {} }); };      // le décodeur du navigateur : le poste décode lui-même ses images
function lire(f, genre) { return Promise.resolve(genre === 'bin' ? tampon(f) : { width: 16, height: 16 }); }
function u(v) { return { value: v }; }

/* toile factice : retient les textes, refuse les nombres cassés */
var textes = [], casses = [];
global.document = { createElement: function () {
  var c = new Proxy({}, { get: function (t, k) {
    if (k in t) return t[k]; if (/Gradient$/.test(String(k))) return function () { return { addColorStop: function (x) { if (!(x >= 0 && x <= 1)) casses.push('dégradé ' + x); } }; };
    if (k === 'measureText') return function (s) { return { width: String(s).length * 8 }; };
    return function () { for (var a = 0; a < arguments.length; a++) if (typeof arguments[a] === 'number' && !isFinite(arguments[a])) casses.push(String(k)); if (k === 'fillText') { textes.push(String(arguments[0])); if (/NaN|undefined|null|Infinity/.test(arguments[0])) casses.push(String(arguments[0])); } };
  } }); return { width: 1, height: 1, getContext: function () { return c; } };
} };
function monde() {
  var V2 = THREE.Vector2, V3 = THREE.Vector3, V4 = THREE.Vector4, ciel = { isTexture: true, image: { width: 64, height: 64, data: new Float32Array(64 * 64 * 4).fill(0.4) } }, un = { mCielLut: u(ciel), mAzSoleil: u(new V2(1, 0)), mBrumeR: u(new V3()), mBrumeA: u(new V4()), mOmbreTex: u(null), mZone: u(new V4()), mNuages: u(new V4()), mNuagesB: u(new V4()), mGrain: u(null), uLumDir: u(new V3(0.4, 0.8, 0.4)), uLumCoul: u(new V3(3, 3, 3)), uCielE: u(new V3(1, 1, 1)), uSolE: u(new V3(0.3, 0.3, 0.3)), uPluie: u(0), uTemps: u(0), uNuit: u(0) };
  return { nuit: 0, uniformes: un, glsl: { uniformes: '', brume: '', ombreUniformes: '', ombre: '' }, lumiereSoleil: { shadow: { bias: -0.0004 } } };
}
function garde(f, n) { var i, k, a, mieux = 1e9; for (k = 0; k < 20000; k++) f(k); for (i = 0; i < 8; i++) { balai(); a = process.memoryUsage().heapUsed; for (k = 0; k < n; k++) f(k); mieux = Math.min(mieux, (process.memoryUsage().heapUsed - a) / n); } return mieux; }
/* taille d’une image webp, lue dans son en-tête */
function taille(f) { var b = fs.readFileSync(chemin(f)), t = b.toString('latin1', 12, 16); return t === 'VP8X' ? [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)] : t === 'VP8L' ? [1 + (b.readUInt32LE(21) & 16383), 1 + (b.readUInt32LE(21) >> 14 & 16383)] : [b.readUInt16LE(26) & 16383, b.readUInt16LE(28) & 16383]; }

/* ce que l’on voit de l’œil, au format 844 × 390 : une petite image où chaque triangle marque sa place */
var IL = 422, IH = 195;
function projeter(vu, n, sommet, oeil, endroit) {
  var f = 1 / Math.tan(oeil.fov * Math.PI / 360), a = oeil.tangage * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), asp = IL / IH, PRES = 0.03, i, k, P, Q, q = [0, 0, 0], A, B, E, s, x, y;
  for (i = 0; i < n; i += 3) {
    P = []; for (k = 0; k < 3; k++) { if (sommet(i + k, q) === false) break; x = q[0] - oeil.x; y = q[1] - oeil.y; s = q[2] - oeil.z; P.push([x, y * ca + s * sa, -(s * ca - y * sa)]); } if (P.length < 3) continue;
    Q = []; for (k = 0; k < 3; k++) { A = P[k]; B = P[(k + 1) % 3]; if (A[2] >= PRES) Q.push(A); if ((A[2] >= PRES) !== (B[2] >= PRES)) { s = (PRES - A[2]) / (B[2] - A[2]); Q.push([A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, PRES]); } }
    if (Q.length < 3) continue; for (k = 0; k < Q.length; k++) Q[k] = [(Q[k][0] / Q[k][2] * f / asp + 1) / 2 * IL, (1 - Q[k][1] / Q[k][2] * f) / 2 * IH];
    for (k = 2; k < Q.length; k++) {
      A = Q[0]; B = Q[k - 1]; E = Q[k]; s = (B[0] - A[0]) * (E[1] - A[1]) - (B[1] - A[1]) * (E[0] - A[0]); if (Math.abs(s) < 1e-9 || endroit && s > 0) continue;
      var x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], E[0]))), x1 = Math.min(IL - 1, Math.ceil(Math.max(A[0], B[0], E[0]))), y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], E[1]))), y1 = Math.min(IH - 1, Math.ceil(Math.max(A[1], B[1], E[1])));
      for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) { var px = x + 0.5 - A[0], py = y + 0.5 - A[1], m = ((B[0] - A[0]) * py - (B[1] - A[1]) * px) / s, w = (px * (E[1] - A[1]) - py * (E[0] - A[0])) / s; if (m >= 0 && w >= 0 && m + w <= 1) vu[y * IL + x] = 1; }
    }
  }
}
function libre(vu) { var n = 0, i; for (i = 0; i < vu.length; i++) n += vu[i]; return 1 - n / vu.length; }

var CLES = ['volant', 'compteur', 'compte-tours', 'carburant', 'temperature', 'huile', 'levier', 'levier.x', 'levier.y', 'frein-main', 'pedale.gaz', 'pedale.frein', 'pedale.embrayage', 'palette.g', 'palette.d', 'clignotant.g', 'clignotant.d', 'commodo.g', 'commodo.d', 'phares', 'essuie-glace'];
var total = 0, vus = {};

function habitacle(id) {
  console.log('--- ' + id);
  var F = M.FICHES[id], p = O.lirePaquet(tampon(id + '-poste.bin')), m = p.meta, D = K.deployer(p, 2), i, k, q = [0, 0, 0], oeil = { x: m.oeil.x, y: m.oeil.y, z: m.oeil.z, fov: F.oeil.fov, tangage: F.oeil.tangage };
  /* poids, triangles, mémoire graphique */
  var oct = 0, mem = 0; K.FICHIERS.forEach(function (s, n) { var f = s.charAt(0) === 'g' ? s : id + '-poste' + s, t; if (s.charAt(0) !== 'g') vus[f] = 1; oct += fs.statSync(chemin(f)).size; if (n) { t = taille(f); mem += t[0] * t[1] * 4 * (/jour|nuit/.test(s) ? 1 : 1.333); } }); total += oct;
  for (k in m.toiles) mem += m.toiles[k].l * m.toiles[k].h * 4 * 1.333; mem += 1024 * 1024 * 3;
  var tri = D.triangles + D.etiquettes.nombre * 2; verifie(oct <= 1.05 * 1048576, 'poids ≤ 1,05 Mo', (oct / 1048576).toFixed(2) + ' Mo, grain commun compris'); verifie(tri <= 32000 && D.sommets < 65536, 'triangles ≤ 32 000', tri); verifie(mem <= 25e6 * 1.048576, 'mémoire graphique ≤ 25 Mo', (mem / 1048576).toFixed(1) + ' Mo');
  /* même œil dans la fiche et dans le paquet : sinon la planche et la carrosserie se décalent */
  var pl = m.oeil.place; verifie(Math.abs(pl.x - F.oeil.x) + Math.abs(pl.y - F.oeil.y) + Math.abs(pl.z - F.oeil.z) < 1e-6 && Math.abs(m.oeil.tangage - F.oeil.tangage) < 1e-6, 'œil et tangage de la fiche = ceux du paquet', F.oeil.y + ' m, ' + F.oeil.tangage + '°');
  /* paysage : tout l’habitacle, puis la carrosserie telle que le jeu la dessine du dedans */
  var vu = new Uint8Array(IL * IH), ext = M._.deplier(O.lirePaquet(tampon(id + '.bin'))), ex = O.lirePaquet(tampon(id + '.bin')).meta, e = ex.echelle, r0 = ext.plages[0].opaque;
  projeter(vu, D.index.length, function (n, q) { var s = D.index[n] * 3; q[0] = D.pos[s]; q[1] = D.pos[s + 1]; q[2] = D.pos[s + 2]; }, oeil, false); var seul = libre(vu);
  m.miroir.portes.forEach(function (g) { var t = []; for (i = 2; i < g.p.length; i++) t.push(0, i - 1, i); projeter(vu, t.length, function (n, q) { var w = g.p[t[n]]; q[0] = g.c[0] + w[0]; q[1] = g.c[1] + w[1]; q[2] = g.c[2] + w[2]; }, oeil, false); });      /* les glaces de porte comptent comme cachées */
  var dehors = { x: F.oeil.x, y: F.oeil.y, z: F.oeil.z, fov: F.oeil.fov, tangage: F.oeil.tangage }; function cache(s) { var a = ext.info[s * 4], x = ext.pos[s * 4] * e, y = ext.pos[s * 4 + 1] * e, z = ext.pos[s * 4 + 2] * e; if (a === 11 || a === 12 || a === 20 || a === 21 || a === 24 || a === 25 || a >= 32 || ext.info[s * 4 + 2] === 9) return true; return (a === 2 || a === 4) && (F.efface || []).some(function (b) { return x > b[0] && y > b[1] && z > b[2] && x < b[3] && y < b[4] && z < b[5]; }); }
  projeter(vu, r0[1], function (n, q) { var s = ext.idx[r0[0] + n]; if (cache(s)) return false; q[0] = ext.pos[s * 4] * e; q[1] = ext.pos[s * 4 + 1] * e; q[2] = ext.pos[s * 4 + 2] * e; }, dehors, true); var avec = libre(vu);
  verifie(avec >= 0.6, 'paysage ≥ 60 % de l’image, carrosserie comprise', (avec * 100).toFixed(1) + ' % ; habitacle seul : ' + (seul * 100).toFixed(1) + ' %');
  /* route : droit devant le conducteur, la première image libre au-dessus du volant ; puis la voie d’en face et le bord droit à 25 m */
  function libreA(X, Y, Z) { var a = -oeil.tangage * Math.PI / 180, y = Y * Math.cos(a) - Z * Math.sin(a), z = Y * Math.sin(a) + Z * Math.cos(a), f = 1 / Math.tan(oeil.fov * Math.PI / 360), sx = Math.floor((X / -z * f * IH / IL + 1) / 2 * IL), sy = Math.floor((1 - y / -z * f) / 2 * IH); return sx >= 0 && sy >= 0 && sx < IL && sy < IH && !vu[sy * IL + sx]; }
  var pres = 99; for (k = 40; k >= 2; k -= 0.25) if (libreA(0, -F.oeil.y, -k)) pres = k; else break; verifie(pres <= 9, 'la route se lit au-dessus du volant dès 9 m', pres.toFixed(1) + ' m'); var bouche = []; for (k = -6; k <= 5; k += 0.5) if (!libreA(k, -F.oeil.y, -25)) bouche.push(k); verifie(bouche.length <= 3, 'à 25 m, les deux voies restent visibles (le montant en cache un mètre et demi au plus)', bouche.length ? 'caché : ' + bouche.join(', ') + ' m' : 'rien de caché');
  /* pare-brise du poste posé sur celui de la carrosserie */
  var pv = m.verre && m.verre.pare ? m.verre : null, loin = 0, mesures = 0; verifie(!!pv, 'pare-brise courbe et ses deux balais', pv && pv.balais ? 'course ' + pv.course + ' rad' : 'absent');
  if (pv) for (i = 0; i < pv.p.length; i += 3) {
    var X = pv.p[i] + pl.x - m.oeil.x, Yy = pv.p[i + 1] + pl.y, Zz = pv.p[i + 2] + pl.z, best = 9; if (m.oeil.x === pl.x) X = pv.p[i];
    [ext.plages[0].vitres, ext.plages[0].opaque].forEach(function (g) { for (k = g[0]; k < g[0] + g[1]; k += 3) {
      var a = ext.idx[k] * 4, b = ext.idx[k + 1] * 4, c = ext.idx[k + 2] * 4, ax = ext.pos[a] * e, ay = ext.pos[a + 1] * e, bx = ext.pos[b] * e, by = ext.pos[b + 1] * e, cx = ext.pos[c] * e, cy = ext.pos[c + 1] * e, d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(d) < 1e-9) continue;
      var s = ((X - ax) * (cy - ay) - (Yy - ay) * (cx - ax)) / d, t = ((bx - ax) * (Yy - ay) - (by - ay) * (X - ax)) / d; if (s < 0 || t < 0 || s + t > 1) continue; d = ext.pos[a + 2] * e + s * (ext.pos[b + 2] - ext.pos[a + 2]) * e + t * (ext.pos[c + 2] - ext.pos[a + 2]) * e; if (Math.abs(d - Zz) < Math.abs(best)) best = d - Zz;
    } }); if (Math.abs(best) < 0.4) { mesures++; loin = Math.max(loin, Math.abs(best)); }
  }
  verifie(mesures > 85 && loin < 0.03, 'pare-brise du poste sur celui de la carrosserie', (loin * 100).toFixed(1) + ' cm d’écart au plus, ' + mesures + ' points sur ' + pv.p.length / 3);
  /* essuie-glaces : couchés au bas du verre, ils montent sur le pare-brise au lieu de rentrer dans le capot */
  var bal = M.BALAIS[id], pointes = []; ['essuieG', 'essuieD'].forEach(function (z, n) {
    var c = ex.essuies[z][0], ax = new THREE.Vector3(bal[n][0], bal[n][1], bal[n][2]).normalize(), r0 = bal[n][3] * Math.PI / 180, bout = null, loin2 = 0, j, d; for (j = 0; j < ext.pos.length / 4; j++) if (ext.info[j * 4 + 2] === 10 + n) { d = new THREE.Vector3(ext.pos[j * 4] * e - c[0], ext.pos[j * 4 + 1] * e - c[1], ext.pos[j * 4 + 2] * e - c[2]); if (d.length() > loin2) { loin2 = d.length(); bout = d; } }
    pointes.push([0, 0.5, 1].map(function (s) { return bout.clone().applyAxisAngle(ax, r0 - s * (r0 + (ex.balayage || 1.27))).y; }));
  });
  verifie(pointes.every(function (z) { return z[1] > z[0] + 0.12 && z[2] > z[0] + 0.2; }), 'essuie-glaces : la pointe monte pendant le balayage', pointes.map(function (z) { return z.map(function (w) { return Math.round(w * 100); }).join('/'); }).join(' et ') + ' cm au-dessus du pivot');
  /* pièces et écrans */
  var cles = m.pieces.map(function (z) { return z.cle; }).filter(Boolean), inc = cles.filter(function (z) { return CLES.indexOf(z) < 0; }), rap = F.cadrans.rapports, faut = ['volant', 'pedale.gaz', 'pedale.frein'].concat(id === 'girelle' ? ['palette.g', 'palette.d'] : rap > 1 ? ['levier.x', 'levier.y', 'pedale.embrayage'] : []);
  verifie(!inc.length, 'toutes les pièces mobiles sont des clés connues du jeu', inc.join(', ') || cles.length + ' pièces'); inc = faut.filter(function (z) { return cles.indexOf(z) < 0; }); verifie(!inc.length, 'volant, pédales et changement de vitesse', inc.join(', ') || faut.join(', '));
  var E = M.ecrans(id), zones = {}; for (k in m.toiles) for (i in m.toiles[k].zones) zones[i] = m.toiles[k].zones[i]; inc = m.ecrans.filter(function (z) { var d = E[z.nom], w = zones[z.nom]; return !d || !w || w[2] !== d.l || w[3] !== d.h; }); verifie(!inc.length, 'chaque écran a son dessin, à la taille de sa zone', inc.map(function (z) { return z.nom; }).join(', ') || m.ecrans.map(function (z) { return z.nom + ' ' + zones[z.nom][2] + ' × ' + zones[z.nom][3]; }).join(' ; ') || 'tout à aiguilles');
  var mi = m.miroir; verifie(mi && mi.m.length === 12 && mi.l > 0.1 && mi.portes.length === 2 && mi.portes[0].p.length >= 20 && mi.portes[0].n[2] > 0.8, 'rétroviseurs : un dedans, deux aux portes');

  return M.creer(id, { THREE: THREE, monde: monde(), lire: lire, qualite: 'normale', poste: true }).then(function (a) {
    verifie(a.poste && a.poste.groupe.parent === a.groupe, 'monté dans la voiture'); a.vue('dehors'); verifie(!a.poste.groupe.visible, 'caché vu du dehors'); a.vue('dedans'); verifie(a.poste.groupe.visible, 'visible vu du dedans');
    var n = 0; a.poste.groupe.traverse(function (z) { if (z.isMesh) n++; }); a.groupe.children.forEach(function (z) { if (z.isMesh && z.visible) n++; }); verifie(n <= 14, 'appels de dessin ≤ 14, voiture comprise', n);
    /* départ au crépuscule : aucun rayon n’entre, la carte d’ombre doit pourtant être rendue une fois, sinon WebGL refuse tout le poste */
    var cible = null, ombres = 0, faux = { autoClear: true, shadowMap: { autoUpdate: true }, xr: { enabled: false }, state: { buffers: { depth: { setMask: function () {} } }, viewport: function () {} }, getRenderTarget: function () { return null; }, setRenderTarget: function (z) { cible = z; }, render: function () { if (cible && cible.depthTexture) ombres++; }, clear: function () { if (cible && cible.depthTexture) ombres++; } }, nuitee = new THREE.PerspectiveCamera(), avant = a.poste.groupe.children.filter(function (z) { return z.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender; })[0];
    a.poste.reglages.uNb.value = 0; avant.onBeforeRender(faux, null, nuitee); avant.onBeforeRender(faux, null, nuitee); verifie(ombres === 1 && cible === null, 'carte d’ombre rendue une fois, même sans soleil', ombres);
    var cam = new THREE.PerspectiveCamera(62, 2.16, 0.05, 5000), v = C.creer(id, { x: 3, y: 0, z: -7, cap: 0, vitesse: 15, rapport: 1, moteur: true }), ctx = { camera: cam, nuit: 0, heure: 10, carte: { points: [0, 0, 3, -20, 6, -50], n: 3, distance: 420, sens: 1, texte: 'Basse corniche', limite: 70 } }, T = a.poste.reglages.tPieces.value.image.data, iv = m.pieces.findIndex(function (z) { return z.cle === 'volant'; }), P = m.pieces[iv];
    cam.position.set(F.oeil.x, F.oeil.y, F.oeil.z); cam.updateMatrixWorld(true); a.groupe.updateMatrixWorld(true); v.volant = 0; for (i = 0; i < 30; i++) a.maj(v, 1 / 60, ctx); var T0 = T.slice();
    function tourne(x, y, z) { var o = iv * 16; return [T[o] * x + T[o + 1] * y + T[o + 2] * z, T[o + 4] * x + T[o + 5] * y + T[o + 6] * z, T[o + 8] * x + T[o + 9] * y + T[o + 10] * z]; }
    var h0 = tourne(0, 1, 0), g0 = tourne(1, 0, 0); v.volant = 90; a.maj(v, 1 / 60, ctx); var h1 = tourne(0, 1, 0), pr = h0[0] * h1[0] + h0[1] * h1[1] + h0[2] * h1[2], ax = P.axe || P.a3; verifie(h1[0] > 0.8, 'volant à 90° à droite dans l’image même : son sommet part à droite, sans retard', h1.map(function (z) { return z.toFixed(2); }).join(' '));
    v.volant = -450; a.maj(v, 1 / 60, ctx); h1 = tourne(0, 1, 0); verifie(h1[0] < -0.8, 'jusqu’en butée à gauche (450° : un tour et quart, sommet à gauche)', h1[0].toFixed(2)); v.volant = 0;
    function bouge(nom, cle, f) { var j = m.pieces.findIndex(function (z) { return z.cle === cle; }), av, s = 0, w; if (j < 0) return; av = T.slice(j * 16, j * 16 + 16); f(); for (w = 0; w < 60; w++) a.maj(v, 1 / 60, ctx); for (w = 0; w < 16; w++) s += Math.abs(T[j * 16 + w] - av[w]); verifie(s > 1e-4 && isFinite(s), nom); }
    bouge('l’accélérateur s’enfonce', 'pedale.gaz', function () { v.gaz = 1; }); bouge('le frein s’enfonce', 'pedale.frein', function () { v.freins = 1; }); bouge('l’aiguille de vitesse monte', 'compteur', function () { v.vitesse = 28; }); bouge('l’aiguille du compte-tours monte', 'compte-tours', function () { v.regime = 5200; }); bouge('le levier passe en troisième', 'levier.y', function () { v.rapport = v.rapport === 3 ? 2 : 3; });
    var j0 = m.pieces.findIndex(function (z) { return z.cle === 'clignotant.g'; }); if (j0 >= 0) { var haut = 0, bas = 9; a.feux({ g: 1 }); for (i = 0; i < 120; i++) { a.maj(v, 1 / 60, ctx); k = 0; for (n = 12; n < 16; n++) k += Math.abs(T[j0 * 16 + n]); haut = Math.max(haut, k); bas = Math.min(bas, k); } verifie(haut > bas + 0.2, 'le voyant de clignotant bat', bas.toFixed(2) + ' à ' + haut.toFixed(2)); }
    /* écrans : de la nuit au jour, sans nombre cassé */
    textes = []; casses = []; [[0, 0, 0], [15, 1, 1], [88, rap, 0.5], [-3, -1, 1]].forEach(function (z) { v.vitesse = z[0]; v.rapport = z[1]; v.distance = 5000 + 300 * z[0]; ctx.nuit = z[2]; ctx.heure = 9.7 + z[1]; a.feux({ phares: 2, detresse: z[1] === 1 }); for (i = 0; i < 25; i++) a.maj(v, 1 / 30, ctx); }); ctx.carte = null; for (i = 0; i < 40; i++) a.maj(v, 1 / 30, ctx); a.maj(null, 1 / 30, {}); verifie(!casses.length && textes.length > 8, 'écrans sans nombre cassé, jour et nuit', casses.slice(0, 4).join(' | ') || textes.length + ' textes');
    verifie(!Array.prototype.some.call(T, function (z) { return !isFinite(z); }), 'pièces en nombres finis'); verifie(a.miroir({ isTexture: true }) && a.miroir(null), 'le rétroviseur prend l’image vraie, puis son reflet calculé');
    /* tunnel : le jour du dehors n’entre plus ; feux de croisement par jour de pluie : pas de bande brûlée sur les murs, mais le tunnel s’éclaire */
    if (a.poste.reglages.uDehors) { ctx.nuit = 0; a.feux({ phares: 1 }); ctx.tunnel = 0; for (i = 0; i < 60; i++) a.maj(v, 1 / 60, ctx); var de0 = a.poste.reglages.uDehors.value, fo0 = a.lumieres[0].force; ctx.tunnel = 1; for (i = 0; i < 60; i++) a.maj(v, 1 / 60, ctx); var de1 = a.poste.reglages.uDehors.value, fo1 = a.lumieres[0].force; ctx.tunnel = 0; ctx.nuit = 1; for (i = 0; i < 60; i++) a.maj(v, 1 / 60, ctx); var fo2 = a.lumieres[0].force;
      verifie(Math.abs(de0 - 1) < 1e-6 && de1 > 0.05 && de1 < 0.3, 'le poste s’assombrit dans un tunnel, sans devenir noir', de1.toFixed(2)); verifie(fo0 > 0 && fo0 < fo2 * 0.25 && fo1 > fo2 * 0.9, 'phares discrets en plein jour, entiers la nuit et sous terre', [fo0, fo2, fo1].map(function (z) { return z.toFixed(1); }).join(' / ')); }
    a.feux(null); v.vitesse = 15; v.rapport = 1; ctx.nuit = 0; ctx.heure = 10; for (i = 0; i < 60; i++) a.maj(v, 1 / 60, ctx); var o2 = garde(function (z) { v.volant = (z % 200) - 100; a.maj(v, 1 / 60, ctx); }, 4000); verifie(o2 < 1536, 'moins de 1,5 Ko laissé par image (des nombres rangés par Node, relevé au profileur ; ni objet ni tableau)', o2.toFixed(0) + ' octets');
    a.detruire(); a.detruire(); verifie(!a.poste.groupe.parent || !a.groupe.parent, 'détruite deux fois sans dommage');
  });
}

IDS.reduce(function (q, id) { return q.then(function () { return habitacle(id); }); }, Promise.resolve()).then(function () {
  console.log('--- ensemble'); var tout = 0, l = fs.readdirSync(DOS); l.forEach(function (f) { tout += fs.statSync(chemin(f)).size; }); verifie(tout <= 8 * 1048576, 'data/corniche/voitures ≤ 8 Mo', (tout / 1048576).toFixed(2) + ' Mo, ' + l.length + ' fichiers');
  var orphelins = l.filter(function (f) { return /-poste/.test(f) && !vus[f]; }); verifie(!orphelins.length, 'aucun fichier d’habitacle oublié', orphelins.join(', ') || Object.keys(vus).length + ' fichiers');
  console.log(rates.length ? '\nRATÉ : ' + rates.length + ' sur ' + (ok + rates.length) + '\n  ' + rates.join('\n  ') : '\nOK : ' + ok + ' vérifications'); process.exit(rates.length ? 1 : 0);
}).catch(function (e) { console.log('RATÉ ' + (e && e.stack || e)); process.exit(1); });
