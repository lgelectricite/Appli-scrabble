/*
 * Corniche — les carrosseries, la circulation et leurs commandes (js/sim/voiture-modeles.js, data/corniche/voitures), sans écran : vrais paquets, vrai THREE, monde factice.
 *
 *   node tests/test_voiture_modeles.js
 */
'use strict';
var fs = require('fs'), path = require('path'), v8 = require('v8'), vm = require('vm');
v8.setFlagsFromString('--expose-gc'); var balai = vm.runInNewContext('gc');
var RACINE = path.join(__dirname, '..'), DOS = path.join(RACINE, 'data', 'corniche', 'voitures');
var O = require('../js/sim/outils.js'), THREE = require('../vendor/three.min.js');
require('../js/sim/voiture-conduite.js'); require('../js/sim/voiture-modeles.js');
var GG = global.GG, C = GG.sim.conduite, M = GG.sim.voitures;

var ok = 0, rates = [];
function verifie(cond, nom, detail) { if (cond) { ok++; console.log('  ok   ' + nom + (detail !== undefined ? '  (' + detail + ')' : '')); } else { rates.push(nom); console.log('  RATE ' + nom + (detail !== undefined ? '  (' + detail + ')' : '')); } }
function tampon(f) { var b = fs.readFileSync(path.join(DOS, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
global.createImageBitmap = function (b, op) { return Promise.resolve({ width: op && op.resizeWidth || 16, height: op && op.resizeHeight || 16, close: function () {} }); };      // le décodeur du navigateur : le poste décode lui-même ses images
function lire(f, genre) { return Promise.resolve(genre === 'bin' ? tampon(f) : { width: 1024, height: 1024 }); }
function u(v) { return { value: v }; }
function monde() {
  var V2 = THREE.Vector2, V3 = THREE.Vector3, V4 = THREE.Vector4, un = { mCielLut: u(null), mAzSoleil: u(new V2(1, 0)), mBrumeR: u(new V3()), mBrumeA: u(new V4()), mOmbreTex: u(null), mZone: u(new V4()), mNuages: u(new V4()), mNuagesB: u(new V4()), mGrain: u(null), uLumDir: u(new V3(0.4, 0.8, 0.4)), uLumCoul: u(new V3(3, 3, 3)), uCielE: u(new V3(1, 1, 1)), uSolE: u(new V3(1, 1, 1)), uNuit: u(0), uTemps: u(0) };
  return { nuit: 0, uniformes: un, glsl: { uniformes: '', brume: '', ombreUniformes: '', ombre: '' }, lumiereSoleil: { shadow: { bias: -0.0004 } } };
}
/* octets laissés par image, au mieux de six passages. Node range à part chaque nombre à virgule gardé d’une image à l’autre (16 octets) ; le moteur de l’iPhone, non : on tolère ces nombres, pas un objet ni un tableau par voiture. */
function garde(f, n) { var i, k, a, mieux = 1e9; for (k = 0; k < 3000; k++) f(k); for (i = 0; i < 6; i++) { balai(); a = process.memoryUsage().heapUsed; for (k = 0; k < n; k++) f(k); mieux = Math.min(mieux, (process.memoryUsage().heapUsed - a) / n); } return mieux; }

var IDS = ['pitchoun', 'farandole', 'girelle', 'nacre', 'bastidon'], poids = 0;

/* ================================================================== les cinq carrosseries */
function carrosserie(id) {
  console.log('--- ' + id);
  var fiche = C.VOITURES[id], g = fiche.gabarit, p = O.lirePaquet(tampon(id + '.bin')), D = M._.deplier(p), e = p.meta.echelle, oct = fs.statSync(path.join(DOS, id + '.bin')).size + fs.statSync(path.join(DOS, id + '-peau.webp')).size, tri = D.plages.map(function (q) { return (q.opaque[1] + q.vitres[1]) / 3; }), i, k, x, y, z, b = [9, -9, 9, -9, 9, -9], bl = [9, -9], bas = 9, mauvais = 0, plats = 0; poids += oct;
  verifie(oct <= 0.55e6, 'poids ≤ 0,55 Mo', Math.round(oct / 1000) + ' Ko'); verifie(tri[0] <= 25000 && tri[1] <= 6000 && tri[2] <= 1200 && tri.length === 3, 'trois niveaux : 25 000, 6 000 et 1 200 triangles au plus', tri.join(' / '));
  for (i = 0; i < D.idx.length; i++) if (D.idx[i] >= D.sommets) mauvais++; verifie(!mauvais, 'aucun indice hors des sommets', D.sommets + ' sommets');
  var pl = D.plages[0]; [pl.opaque, pl.vitres].forEach(function (q) { for (i = q[0]; i < q[0] + q[1]; i++) { k = D.idx[i]; x = D.pos[k * 4] * e; y = D.pos[k * 4 + 1] * e; z = D.pos[k * 4 + 2] * e; if (Math.abs(x) < b[0]) b[0] = Math.abs(x); if (y < bas) bas = y; if (z < b[4]) b[4] = z; if (z > b[5]) b[5] = z; if (y > b[3] && D.info[k * 4] !== 3 && D.info[k * 4] !== 2) b[3] = y; if (y < 0.85 && D.info[k * 4 + 2] === 0) { if (x < bl[0]) bl[0] = x; if (x > bl[1]) bl[1] = x; } } });
  verifie(Math.abs(b[5] - b[4] - g.l) < 0.08 && Math.abs(-b[4] - (fiche.empattement / 2 + g.porteAv)) < 0.08, 'longueur et porte-à-faux de la fiche', O.rond ? '' : (b[5] - b[4]).toFixed(2) + ' m pour ' + g.l); verifie(Math.abs(bl[1] - bl[0] - g.L) < 0.06, 'largeur de la fiche (sans les rétroviseurs)', (bl[1] - bl[0]).toFixed(2) + ' m pour ' + g.L); verifie(Math.abs(b[3] - g.h) < 0.07, 'hauteur de la fiche', b[3].toFixed(2) + ' m pour ' + g.h);
  verifie(bas > -0.02, 'rien ne traîne sous la route', bas.toFixed(3) + ' m'); var r = p.meta.roues; verifie(Math.abs(r[0][1] - fiche.pneu.rayon) < 0.02 && Math.abs(r[1][2] - r[0][2] - fiche.empattement) < 0.02, 'roues au rayon et à l’empattement de la physique', r[0][1] + ' m, ' + (r[1][2] - r[0][2]).toFixed(2) + ' m');
  for (i = 0; i < D.nor.length; i += 2) if (Math.abs(D.nor[i]) > 4096 * 8 || D.nor[i] !== D.nor[i]) plats++; verifie(!plats, 'normales lisibles');
  return M.creer(id, { THREE: THREE, monde: monde(), lire: lire, qualite: 'normale' }).then(function (a) {
    /* sol plat, voiture posée par la vraie physique */
    var sol = function (x, z, y, s) { s = s || {}; s.y = 0; s.nx = 0; s.ny = 1; s.nz = 0; s.type = 0; s.mu = 1; s.adherence = 1; return s; }, v = C.creer(id, { x: 3, y: 0, z: -7, cap: 90, vitesse: 0, rapport: 1, moteur: true }), mil = { sol: sol, contacts: function () { return 0; }, mouille: 0, t: 0 }, or = { direction: 0, gaz: 0, freins: 0.4, freinMain: 1, embrayage: 0 }, cam = new THREE.PerspectiveCamera(50, 2, 0.3, 1000), P = new THREE.Vector3(), ctx = { nuit: 0, camera: cam }, m;
    cam.position.set(0, 2, 0); cam.updateMatrixWorld(true); for (i = 0; i < 120; i++) C.pas(v, or, mil, 1 / 60); a.feux({ phares: 0 }); a.maj(v, 1 / 60, ctx);
    P.set(0, 0, -1).transformDirection(a.groupe.matrixWorld); verifie(P.x > 0.99, 'cap 90° : le nez vers l’est');
    var ec = 0; for (i = 0; i < 4; i++) { m = a.pieces[1 + i]; var c = r[i >> 1]; P.set((i % 2 ? 1 : -1) * c[0], c[1], c[2]).applyMatrix4(m).applyMatrix4(a.groupe.matrixWorld); ec = Math.max(ec, Math.abs(P.y - c[1])); } verifie(ec < 0.035, 'à l’arrêt, les quatre pneus touchent la route', (ec * 100).toFixed(1) + ' cm d’écart au plus');
    /* braquage à droite : l’avant de la roue part à droite */
    v.roues[0].braquage = 0.4; a.maj(v, 1 / 60, ctx); P.set(0, 0, -1).transformDirection(a.pieces[1]); verifie(P.x > 0.2, 'une roue braquée à droite tourne à droite'); v.roues[0].braquage = 0; v.roues[0].rot = 0.3; a.maj(v, 1 / 60, ctx); P.set(0, 1, 0).transformDirection(a.pieces[1]); verifie(P.z < -0.2, 'une roue qui avance : son sommet part vers l’avant');
    v.volant = 90; a.maj(v, 1 / 60, ctx); P.set(0, 1, 0).transformDirection(a.pieces[9]); verifie(P.x > 0.5, 'volant à droite : son sommet part à droite'); v.volant = 0;
    /* clignotant : entre une et deux fois par seconde ; un seul côté */
    var U = a.groupe.children[0].material.uniforms, bat = 0, avant = 0, autre = 0; a.feux({ g: 1, phares: 1 }); for (i = 0; i < 600; i++) { a.maj(v, 1 / 60, ctx); var on = U.uFeux2.value.x > 0.5; if (on && !avant) bat++; avant = on; autre = Math.max(autre, U.uFeux2.value.y); } verifie(bat >= 10 && bat <= 20 && autre < 0.01, 'clignotant gauche : cadence réglementaire, côté droit éteint', bat * 6 + ' par minute');
    verifie(a.lumieres[0].force > 1 && a.lumieres[0].dx > 0.98 && Math.abs(a.lumieres[0].z - a.lumieres[1].z) > 0.8 && a.lumieres[0].codes, 'deux phares devant, dirigés vers l’avant, en codes'); a.feux({ phares: 2 }); a.maj(v, 0.2, ctx); verifie(!a.lumieres[0].codes, 'pleins phares'); a.feux(null); v.freins = 0.6; for (i = 0; i < 20; i++) a.maj(v, 1 / 60, ctx); verifie(U.uFeux.value.z > 0.9, 'freiner allume les feux stop'); v.freins = 0; v.rapport = -1; for (i = 0; i < 30; i++) a.maj(v, 1 / 60, ctx); verifie(U.uFeux.value.w > 0.9 && U.uFeux.value.z < 0.1, 'la marche arrière allume le feu de recul'); v.rapport = 1;
    /* caméras : au-dessus de la tôle, œil sous le toit et à gauche */
    var cap = a.cameras.capot, sommet = 0; for (i = pl.opaque[0]; i < pl.opaque[0] + pl.opaque[1]; i++) { k = D.idx[i]; if (Math.abs(D.pos[k * 4] * e - cap.x) < 0.35 && Math.abs(D.pos[k * 4 + 2] * e - cap.z) < 0.25) sommet = Math.max(sommet, D.pos[k * 4 + 1] * e); } verifie(cap.y > sommet + 0.06, 'caméra de capot dégagée de la tôle', ((cap.y - sommet) * 100).toFixed(0) + ' cm au-dessus'); verifie(a.oeil.x < -0.25 && a.oeil.y < g.h, 'œil du conducteur à gauche, sous le toit');
    /* niveaux de détail automatiques */
    cam.position.set(3, 1, 60); cam.updateMatrixWorld(true); a.maj(v, 1 / 60, ctx); var t1 = a.mesures().triangles; cam.position.set(3, 1, 200); cam.updateMatrixWorld(true); a.maj(v, 1 / 60, ctx); var t2 = a.mesures().triangles; cam.position.set(3, 1, -2); cam.updateMatrixWorld(true); a.maj(v, 1 / 60, ctx); verifie(a.mesures().triangles === tri[0] && t1 === tri[1] && t2 === tri[2], 'le niveau suit la distance'); verifie(a.mesures().appels <= 8 && a.mesures().octets <= 25e6, 'au plus 8 appels et 25 Mo', a.mesures().appels + ' appels, ' + (a.mesures().octets / 1e6).toFixed(1) + ' Mo');
    a.vue('dedans'); a.maj(v, 1 / 60, ctx); verifie(!a.groupe.children[1].visible, 'vu du poste : les vitres peintes s’effacent'); a.vue('dehors'); a.feux({ phares: 1, g: 1 }); ctx.pluie = 0.7; ctx.route = { hg: 3, hd: 1 }; ctx.croises = [{ x: 0, y: 1, z: 0, force: 1 }]; var oct2 = garde(function () { a.maj(v, 1 / 60, ctx); }, 6000); verifie(oct2 < 260, 'aucun objet créé dans la boucle d’image', oct2.toFixed(1) + ' octet par image');
    a.teinte(1); a.teinte(-1); a.teinte(99); a.salir(2); a.detruire(); a.detruire(); a.maj(v, 0.1, ctx); verifie(!a.groupe.parent, 'détruite deux fois sans dommage');
  });
}

/* ================================================================== la circulation et les gens */
function circulation() {
  console.log('--- circulation'); var p = O.lirePaquet(tampon('circulation.bin')), F = {}, oct = fs.statSync(path.join(DOS, 'circulation.bin')).size + fs.statSync(path.join(DOS, 'circulation-peau.webp')).size; poids += oct; p.meta.formes.forEach(function (f) { F[f.nom] = f; });
  var T = { petite: [3.6, 1.62, 1.48, 2.35], compacte: [4.1, 1.76, 1.46, 2.6], 'break': [4.5, 1.80, 1.48, 2.75], camionnette: [4.9, 1.95, 2.20, 3.1], vieille: [3.9, 1.55, 1.38, 2.35], bus: [10.5, 2.50, 3.05, 5.8] }, n, max = 0; verifie(oct <= 0.4e6, 'poids ≤ 0,4 Mo', Math.round(oct / 1000) + ' Ko');
  var mal = []; for (n in T) { var f = F[n]; if (!f || Math.abs(f.long - T[n][0]) > 0.01 || Math.abs(f.large - T[n][1]) > 0.01 || Math.abs(f.zAr - f.zAv - T[n][3]) > 0.02) mal.push(n); else max = Math.max(max, f.ni / 3); } verifie(!mal.length, 'six formes aux cotes de la circulation', mal.join()); verifie(max <= 1100, 'environ 900 triangles par voiture', max + ' au plus'); verifie(F.velo && F.personne && F.personne.ni / 3 <= 680, 'un vélo, une personne', F.velo.ni / 3 + ' et ' + F.personne.ni / 3 + ' triangles');
  return M.circulation({ THREE: THREE, monde: monde(), lire: lire, qualite: 'normale' }).then(function (c) {
    var G = ['petite', 'compacte', 'break', 'camionnette', 'vieille', 'bus'], PO = ['marche', 'arret', 'telephone', 'parle', 'salue', 'recule', 'accoude', 'assis'], tr = { autos: [], cyclistes: [], pietons: [] }, i, cam = new THREE.PerspectiveCamera(60, 2, 0.3, 5000), m, pire = 0, appels = 0; cam.position.set(0, 1.5, 0); cam.updateMatrixWorld(true);
    for (i = 0; i < 24; i++) tr.autos.push({ actif: true, id: i, genre: G[i % 6], teinte: i, x: (i % 4) * 4 - 6, y: 0, z: -12 - i * 6, cap: 180 * (i % 2), tangage: 1, roulis: 0, stop: i % 3 === 0, g: i === 2, d: false, warnings: false, phares: 1, codes: true, braquage: 0, roue: 1, fondu: 1 }); for (i = 0; i < 6; i++) tr.cyclistes.push({ actif: true, id: i, genre: 'velo', teinte: i, x: 8, y: 0, z: -10 - i * 3, cap: 0, roue: 1, cadence: 1, fondu: 1 }); for (i = 0; i < 24; i++) tr.pietons.push({ actif: true, id: i, x: -9, y: 0, z: -6 - i * 2, cap: 40, allure: 1.3, pas: i, pose: PO[i % 8], habits: i * 2, taille: 1.7, fondu: 1 });
    c.maj(tr, cam, 1 / 60, { nuit: 1 }); m = c.mesures(); verifie(m.triangles <= 20000 && m.appels <= 9, 'tout le monde dans le champ : au plus 20 000 triangles et 9 appels', m.triangles + ' triangles, ' + m.appels + ' appels'); var a0 = m.autos + m.gens; for (i = 0; i < 600; i++) { c.maj(tr, cam, 1 / 60, { nuit: 1 }); m = c.mesures(); pire = Math.max(pire, m.triangles); appels = Math.max(appels, m.appels); } verifie(pire <= 20000 && appels <= 9 && m.gens >= 6, 'la portée se règle toute seule : des voitures et des gens', m.autos + ' voitures, ' + m.gens + ' personnes ; ' + a0 + ' au départ');
    verifie(c.croises[0].force > 0 && c.croises[1].force > 0 && Math.abs(c.croises[0].z) <= Math.abs(c.croises[1].z) && c.croises[0].z < 0, 'les deux phares d’en face les plus proches', c.croises[0].z.toFixed(1) + ' et ' + c.croises[1].z.toFixed(1) + ' m'); c.maj(tr, cam, 1 / 60, { nuit: 0 }); verifie(c.croises[0].force === 0, 'de jour, personne n’éblouit');
    var ctx = { nuit: 1, pluie: 0.5, lumieres: [{ x: 0, y: 1, z: 0, dx: 0, dy: 0, dz: -1, force: 14, codes: true }] }, o2 = garde(function () { c.maj(tr, cam, 1 / 60, ctx); }, 6000); verifie(o2 < 54 * 16, 'aucun objet créé dans la boucle d’image (moins d’un nombre par voiture ou personne)', o2.toFixed(1) + ' octet par image');
    var der = F.personne; for (i = 0; i < 24; i++) { tr.autos[i].actif = false; tr.pietons[i].fondu = 0; } for (i = 0; i < 6; i++) tr.cyclistes[i].actif = false; c.maj(tr, cam, 1 / 60, ctx); verifie(c.mesures().appels === 0 && c.mesures().triangles === 0 && der, 'personne : aucun appel'); c.maj(null, cam, 1 / 60, ctx); c.detruire(); c.detruire(); c.maj(tr, cam, 0.1);
    /* tous les corps restent debout : aucune pose de chute n’existe */
    var src = fs.readFileSync(path.join(RACINE, 'js/sim/voiture-modeles.js'), 'utf8'); verifie(/POSES = \{ marche: 0, arret: 1, telephone: 2, parle: 3, salue: 4, recule: 5, accoude: 6, assis: 7, velo: 8 \}/.test(src), 'neuf poses, toutes paisibles (§ 6.2)');
  });
}

/* ================================================================== rétroviseur, écrans */
function divers() {
  console.log('--- rétroviseur et écrans'); var appels = 0, rendu = { getRenderTarget: function () { return null; }, setRenderTarget: function () {}, clear: function () {}, render: function (s, c) { appels++; c.updateMatrixWorld(); }, shadowMap: { autoUpdate: true }, toneMapping: 4 }, r = M.retro({ THREE: THREE, renderer: rendu, scene: {}, qualite: 'haute' }), v = { x: 10, y: 2, z: 5, q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2) }, i, g = { visible: true };
  for (i = 0; i < 30; i++) r.rendre(null, v, g); verifie(appels === 10 && g.visible && rendu.shadowMap.autoUpdate && rendu.toneMapping === 4, 'une image sur trois, tout est remis en place'); var P = new THREE.Vector3(-10, 2, 5).project(r.camera), Q = new THREE.Vector3(-10, 2, 8).project(r.camera); verifie(P.z < 1 && Math.abs(P.x) < 0.1, 'il regarde derrière'); verifie(r.texture.repeat.x === -1 && Q.x < 0, 'ce qui est derrière à droite se lit à droite, comme dans une glace'); r.detruire(); r = M.retro({ THREE: THREE, renderer: rendu, scene: {}, qualite: 'normale' }); appels = 0; r.rendre(null, v, g, true); verifie(!r.actif && !appels, 'en « normale », il ne coûte rien'); r.detruire();
  var c2 = new Proxy({}, { get: function (t, k) { if (k in t) return t[k]; if (k === 'measureText') return function (s) { return { width: String(s).length * 9 }; }; if (k === 'createLinearGradient' || k === 'createRadialGradient') return function () { return { addColorStop: function () {} }; }; return function () { for (var a = 0; a < arguments.length; a++) if (typeof arguments[a] === 'number' && !isFinite(arguments[a])) throw new Error('valeur illisible dans ' + String(k)); }; }, set: function (t, k, x) { t[k] = x; return true; } }), pb = [];
  IDS.forEach(function (id) { var e = M.ecrans(id), n; for (n in e) [{ v: C.creer(id, { x: 0, y: 0, z: 0, cap: 20 }), bord: { gAllume: true, dAllume: false, phares: 2, carte: { points: [0, 0, 3, -20, 6, -50], n: 3, distance: 1240, sens: -1, texte: 'Grande corniche' } }, heure: 9.99, essence: 0.05 }, { v: null, bord: null, essence: 1 }].forEach(function (X) { try { if (typeof e[n].cle(X) !== 'number' || !isFinite(e[n].cle(X))) throw new Error('clé'); e[n].fond(c2, X); e[n].dessin(c2, X); } catch (x) { pb.push(id + '.' + n + ' ' + x.message); } }); }); verifie(!pb.length && M.ecrans('nacre').central && M.ecrans('girelle').combine, 'les écrans des cinq voitures se dessinent, avec ou sans voiture', pb.join(' ; '));
  /* le nom de la rue cède la place à la distance, jamais l’inverse */
  var court = M._.tenir(c2, 'Rue Bel', 200, 20, 700), long = M._.tenir(c2, 'Boulevard de la Princesse Charlotte', 200, 20, 700); verifie(court === 'Rue Bel' && /…$/.test(long) && long.length * 9 <= 200 && M._.tenir(c2, 'Boulevard', 1, 20, 700).length <= 2, 'un nom de rue trop long s’arrête par des points de suspension', long);
  /* à 18 km de l’origine, un nombre simple n’a plus que 2 mm de précision : rien ne repasse par la position dans le monde (plaques et phares mangés) */
  var src = fs.readFileSync(path.join(__dirname, '..', 'js', 'sim', 'voiture-modeles.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); verifie(!/viewMatrix\s*\*\s*(vec4\(\s*)?worldPosition/.test(src), 'positions calculées depuis l’œil, jamais depuis l’origine du monde');
}

/* ================================================================== l’habitacle : option « voiture » de GG.sim.cockpit (S8), sur un poste d’avion existant */
function poste() {
  console.log('--- cockpit.js, vehicule : voiture'); var K; try { K = require('../js/sim/cockpit.js'); } catch (e) { console.log('  (cockpit absent)'); return Promise.resolve(); } K = GG.sim.cockpit; var dos = path.join(RACINE, 'data', 'cockpits');
  if (!fs.existsSync(path.join(dos, 'leger.bin'))) { console.log('  (poste absent)'); return Promise.resolve(); }
  global.document = global.document || { createElement: function () { return { width: 0, height: 0, getContext: function () { return new Proxy({}, { get: function (t, k) { return k in t ? t[k] : k === 'createLinearGradient' || k === 'createRadialGradient' ? function () { return { addColorStop: function () {} }; } : k === 'measureText' ? function () { return { width: 10 }; } : function () {}; }, set: function (t, k, x) { t[k] = x; return true; } }); } }; } };
  var lireP = function (f, genre) { var b; if (genre !== 'bin') return Promise.resolve({ width: 16, height: 16 }); b = fs.readFileSync(path.join(dos, f)); return Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }, p = O.lirePaquet((function () { var b = fs.readFileSync(path.join(dos, 'leger.bin')); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); })()), cles = p.meta.pieces.filter(function (q) { return q.cle && q.genre !== 'voyant' && !q.garde && q.nom.indexOf('essuie') < 0; }).map(function (q) { return q.cle; }).filter(function (k, i, t) { return t.indexOf(k) === i; }).slice(0, 2);
  return K.creer('leger', { THREE: THREE, monde: { nuit: 0, uniformes: { uPluie: u(0), uTemps: u(0) } }, lire: lireP, qualite: 'eco', vehicule: 'voiture', vif: [cles[0]] }).then(function (c) {
    var v = C.creer('pitchoun', { x: 0, y: 0, z: 0, cap: 30, vitesse: 10 }), t = c.reglages.tPieces.value, i, d = function () { return Array.prototype.slice.call(t.image.data); }, ecart = function (a, b) { var s = 0, q; for (q = 0; q < a.length; q++) s += Math.abs(a[q] - b[q]); return s; };
    function essai(k) { c.regler(k, 0); for (i = 0; i < 200; i++) c.maj(v, null, 1 / 60, null); var a = d(); c.regler(k, 1); c.maj(v, null, 1 / 60, null); var b = d(); for (i = 0; i < 200; i++) c.maj(v, null, 1 / 60, null); return [ecart(a, b), ecart(a, d())]; }
    var A = essai(cles[0]), B = essai(cles[1]); verifie(A[1] > 0 && Math.abs(A[0] - A[1]) < 1e-4, 'une commande « vif » suit dans l’image même', cles[0]); verifie(B[1] > 0 && B[0] < B[1] * 0.6, 'les autres restent amorties', cles[1]); verifie(c.X.v === v && Math.abs(c.X.vi - 36) < 0.5, 'les écrans lisent l’état de la voiture', c.X.vi.toFixed(1) + ' km/h'); c.detruire();
  });
}

IDS.reduce(function (q, id) { return q.then(function () { return carrosserie(id); }); }, Promise.resolve()).then(circulation).then(divers).then(poste).then(function () {
  console.log('--- ensemble'); verifie(poids <= 2e6, 'les cinq carrosseries et la circulation pèsent moins de 2 Mo', (poids / 1e6).toFixed(2) + ' Mo');
  console.log(rates.length ? '\nRATÉ : ' + rates.length + ' — ' + rates.join(' ; ') : '\nOK : ' + ok + ' contrôles'); process.exit(rates.length ? 1 : 0);
}).catch(function (e) { console.error(e); process.exit(1); });
