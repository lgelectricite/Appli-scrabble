/*
 * « Crampons », les sorties libres : chacun des endroits à franchir se franchit pour de bon, le long de la ligne que montrent ses fanions, avec la vraie conduite sur le vrai sol.
 *   node tests/test_quad_jeu.js [barnabe] [esterel] [esteron]      sans rien : les trois ; une demi-minute par terrain.  MACHINE=tarasque : avec une autre, pour voir
 *
 * Une ligne tient s’il existe une façon de la passer qui marche à coup sûr : au pas en courte, au trot ou lancé, sur la ligne, et 60 cm à gauche ou à droite ; dans les deux
 * sens, ou dans le seul qu’annonce la table (FRANCHIS, dans js/games/quad.js). La mare, elle, se passe lancé, arrête celui qui y entre au pas, et a de quoi accrocher le
 * treuil des deux côtés.
 *
 * Et les départs à plusieurs (docs/JEU-QUAD.md, § 8.3) : six places par départ, jamais dans un tronc, l’eau ou une pente ; « Rejoindre » pose toujours tout près, tourné vers l’ami.
 * Et l’œil du pilote (§ 6.5) : de vrais tonneaux sur le sol de l’Estérel, une vraie marche arrière.
 */
'use strict';
console.warn = function () { };
const path = require('path'), RACINE = process.env.DEPOT || path.join(__dirname, '..'), D = Math.PI / 180, de = f => require(path.join(RACINE, f));
globalThis.vibre = globalThis.vibre || function () { }; globalThis.THREE = de('vendor/three.min.js');      /* pour la caméra : ses vecteurs seuls, rien ne se dessine */
['js/games/registry.js', 'js/sim/charge.js', 'js/sim/quad-charge.js'].forEach(de);                       /* le menu d’abord : c’est lui qui ouvre GG */
const MENU = de('js/games/quad.js'), O = de('tests/outils/pilote-quad.js'), QP = O.QP, J = process.env.QUAD_JEU ? require(process.env.QUAD_JEU) : de('js/sim/quad-jeu.js');
const COINS = de('data/quad/quad.json').cartes, borne = (x, a, b) => Math.max(a, Math.min(b, x)), veut = process.argv.slice(2), VEH = process.env.MACHINE || 'sanglier';
let rates = 0;
function check(nom, bon, dit) { if (!bon) rates++; console.log((bon ? '  ok   ' : '  RATE ') + nom + (dit ? '  (' + dit + ')' : '')); }

/* rouler tout droit par (x, z), au cap donné, decale mètres à droite ; f : [mode, gamme, m/s, lancé]. Rend les secondes, ou ce qui l’a arrêté */
function passe(S, n, x, z, r, cap, f, decale) {
  const s = Math.sin(cap * D), u = -Math.cos(cap * D), recul = r + (f[3] ? 7 : 6); x -= u * (decale || 0); z += s * (decale || 0); const X = x - s * recul, Z = z - u * recul;
  S.fenetre.suivre(X, Z, 1e9, 0, 0); if (S.neuf) S.neuf();
  const v = QP.creer(VEH, S, { x: X, z: Z, cap: (cap + 360) % 360, vitesse: f[3] ? f[2] : 0 }), B = J._balade({ sol: S, H: { toast: () => { } }, v, faits: '' }), R = { niveau: 'assiste', boite: 'auto' };
  const j = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: f[0], blocageAr: false, gamme: f[1], treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0 };
  for (let t = 0, pris = 0; t < 32; t += 1 / 30) {
    const a = (v.x - x) * s + (v.z - z) * u + 6, e = ((Math.atan2(x + s * a - v.x, v.z - z - u * a) / D - v.cap + 540) % 360 + 360) % 360 - 180;
    j.direction = borne(e / 22, -1, 1); j.gaz = borne(0.3 + (f[2] - v.vitesse) * 0.3 + 0.012 * v.tangage, 0, 1); j.freins = v.vitesse > f[2] + 2 ? 0.5 : 0;
    QP.pas(v, QP.aider(v, j, R, 1 / 30), 1 / 30); S.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z); B.maj(1 / 30);
    if (B.liste[n].fait) return Math.round(t) + ' s'; if (v.retourne > 1 || v.pilote.ejecte) return 'chute';
    pris = Math.abs(v.vitesse) < 0.25 && t > 2 ? pris + 1 / 30 : 0; if (pris > 4) return 'planté';
  } return 'trop long';
}

/* les quatre fanions, vus par qui arrive : l’orange (b) à droite, le bleu (a) à gauche, l’entrée devant la sortie, comme dans les missions ; rend ce qui cloche */
function fanions(S, n, x, z, r, cap) {
  const s = Math.sin(cap * D), u = -Math.cos(cap * D), v = { x: x - s * (r + 14), z: z - u * (r + 14), vitesse: 5, auSol: 4, retourne: 0, roulis: 0, tangage: 0, evenements: [], eau: { profondeur: 0 }, moteur: { marche: true } }, B = J._balade({ sol: S, H: { toast: () => { } }, v, faits: '' });
  B.liste.forEach((q, i) => { q.fait = i !== n; }); B.maj(1 / 30); const f = B.fanions; if (!f) return 'pas de fanions';
  if (f.passages.length !== 2 || f.passages.some(p => (p.b.x - p.a.x) * -u + (p.b.z - p.a.z) * s < 4)) return 'fanions à l’envers'; const e = f.passages.map(p => (p.x - x) * s + (p.z - z) * u); return e[0] < 0 && e[1] > 0 ? '' : 'l’entrée est derrière';
}

/* à plusieurs : les six places de chaque départ, balade, course et zone ; la même table sur tous les téléphones, sans se parler */
async function ensemble(id, S) {
  const mal = [], cas = S.departs.map(d => [d.nom, 'balade', S, null, { x: d.x, z: d.z, cap: d.cap }]); let n = 0, pire = 0, serre = 1e9;
  for (const q in O.QM.DEFS) if (/^(speciale|trial)-/.test(q) && O.QM.DEFS[q].carte === id) { const L = { libre: { carte: id, parcours: q, jeu: 'chrono', vehicule: 'sanglier' } }, W = await O.mondeDe(L), M = O.QM.creer(L, W, { vehicule: 'sanglier' }); cas.push([q, /^trial/.test(q) ? 'zone' : 'course', W, M, M.depart]); }
  for (const [nom, jeu, W, M, d] of cas) {
    const l = J._cases(W, M, jeu, d); if (l.length !== 6 || l.some(a => !(a.x === a.x && a.z === a.z && a.cap >= 0 && a.cap < 360))) { mal.push(nom + ' : ' + l.length + ' places'); continue; }
    l.forEach((a, i) => {
      const pente = Math.atan(Math.hypot(W.base(a.x + 1.1, a.z) - W.base(a.x - 1.1, a.z), W.base(a.x, a.z + 1.1) - W.base(a.x, a.z - 1.1)) / 2.2) / D, ou = nom + ', place ' + (i + 1) + ' : ';
      if (!O.QM.libre(W, a.x, a.z, 0.9)) mal.push(ou + 'un obstacle'); if (W.eau(a.x, a.z) > W.hauteur(a.x, a.z) + 0.05) mal.push(ou + 'dans l’eau'); if (pente > 24) mal.push(ou + 'pente de ' + pente.toFixed(0) + '°');
      l.forEach((b, k) => { if (k > i && Math.hypot(a.x - b.x, a.z - b.z) < (jeu === 'course' ? 1.8 : 4)) mal.push(ou + 'sur la place ' + (k + 1)); });
      if (M) { let m = 1e9; for (let q = 0; q < M.ligne.n; q++) m = Math.min(m, Math.hypot(M.ligne.x[q] - a.x, M.ligne.z[q] - a.z)); if (jeu === 'zone' ? m < 4.8 : m > 2) mal.push(ou + 'à ' + m.toFixed(1) + ' m du tracé'); }
    });
  }
  check('à plusieurs : six places à chaque départ, dégagées, à l’écart les unes des autres ; en zone, hors du tracé', !mal.length, mal.length ? mal.slice(0, 6).join(' ; ') : cas.length + ' départs'); mal.length = 0;
  for (let k = 0; k < 3000; k++) {                                                                       /* un ami, n’importe où sur les pistes */
    const c = S.pistePres(S.x0 + ((k * 0.61803) % 1 - 0.5) * 9000, S.z0 + ((k * 0.41421) % 1 - 0.5) * 9000, 120, {}); if (!c) continue; const w = S.surPiste(c.piste, c.s, {}); if (!S.dedans(w.x, w.z, 40)) continue;
    const l = [0, 1, 2, 3, 4].map(k => J._presDe(S, { x: w.x, z: w.z, cap: w.cap, v: { x: 0, z: 0 } }, [], k)); n++; if (l.some(r => !r)) { mal.push('rien près de ' + w.x.toFixed(0) + ' ; ' + w.z.toFixed(0)); continue; }
    l.forEach((r, i) => {
      const m = Math.hypot(r.x - w.x, r.z - w.z), e = ((Math.atan2(w.x - r.x, r.z - w.z) / D - r.cap) % 360 + 540) % 360 - 180; pire = Math.max(pire, m); if (m < 6 || m > 25 || Math.abs(e) > 1 || !O.QM.libre(S, r.x, r.z, 0.9)) mal.push(m.toFixed(1) + ' m, ' + e.toFixed(0) + '°');
      l.forEach((q, j) => { if (j > i) serre = Math.min(serre, Math.hypot(q.x - r.x, q.z - r.z)); });
    });
  }
  check('« Rejoindre » : à moins de vingt-cinq mètres, dégagé, tourné vers l’ami', n > 40 && !mal.length, mal.length ? mal.slice(0, 6).join(' ; ') : n + ' amis sur les pistes, au plus loin ' + pire.toFixed(0) + ' m');
  check('cinq qui rejoignent le même ami au même instant, sans se voir : jamais l’un sur l’autre', serre > 3 && serre < 1e9, 'les plus serrés à ' + serre.toFixed(1) + ' m');
}

/* un nom de travers ne casse rien : on ne l’entend pas. Chaque son que la partie demande existe donc, dans ceux du quad (bruit) ou dans les sons communs (joue) */
function sons() {
  const code = require('fs').readFileSync(path.join(RACINE, 'js/sim/quad-jeu.js'), 'utf8'), noms = f => [...new Set([...code.matchAll(new RegExp('\\b' + f + '\\(([^,)]*)', 'g'))].flatMap(m => [...m[1].matchAll(/'([\w-]+)'/g)].map(q => q[1])))];
  const l = [['bruit', de('js/sim/quad-sons.js')], ['joue', de('js/sim/sons.js')]].map(([f, S]) => [noms(f), noms(f).filter(n => !S.table(n))]); check('chaque son que la partie demande existe, le klaxon compris', l[0][0].indexOf('klaxon') >= 0 && l[1][0].length > 3 && !l[0][1].length && !l[1][1].length, l.map(q => (q[1].length ? 'inconnus : ' + q[1] : q[0])).join(' ; '));
}

/* deux amis au plus ont de vraies roues : les plus grands de ceux que l’on voit. Sur une grille, ceux qui sont derrière la caméra, et plus près d’elle, les prenaient à celui qui est à côté de moi */
function roues() {
  const q = de('js/sim/quad-modeles.js').interne.guichet, a = {}, b = {}, c = {}, l = [[a, 500, false, 0], [b, 500, false, 1], [c, 200, true, 1], [b, 500, false, -1], [a, 500, false, 0], [b, 400, true, 0], [a, 500, false, -1], [a, 250, true, -1], [a, 300, true, 1], [c, 200, true, -1], [a, 100, true, -1], [b, 0, true, -1]];
  const mal = l.map(([m, h, vu, veut], i) => [i, q(m, h, vu), veut]).filter(x => x[1] !== x[2]); check('de vraies roues pour les deux amis les plus grands de ceux que l’on voit : personne de derrière ne les leur prend', !mal.length, mal.length ? JSON.stringify(mal) : l.length + ' demandes');
}

/* le frein et les gaz se voient aux mains : les deux leviers et la palette, livrés dans le guidon, s’en détachent au chargement. Un guidon refait : revoir LEVIER et PALETTE (js/sim/quad-modeles.js) */
function mains() {
  const lire = id => { const b = require('fs').readFileSync(path.join(RACINE, 'data/quad/vehicules', id + '.bin')); return GG.sim.outils.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }; de('js/sim/outils.js');
  const l = ['sanglier', 'grillon', 'sauterelle', 'tarasque'].map(id => { const p = lire(id), n = p.meta.pieces.length; de('js/sim/quad-modeles.js').interne.detacher(p); return id + ' : ' + (p.meta.pieces.slice(n).map(q => q.nom).join(', ') || 'rien'); }), bon = l.filter(q => / : levierG, levierD, palette$/.test(q)).length === 3 && l[3] === 'tarasque : rien';
  check('sur chaque quad, l’index a ses leviers et le pouce sa palette', bon, bon ? '' : l.join(' ; ')); const p = lire('pilote'), ras = ['posG', 'posP', 'posO'].map(k => Array.from(p[k]).filter(x => x === 0 || x === 65535).length); check('les gants tiennent dans la boîte de leur paquet : rien n’en est raboté', !ras[0] && !ras[1] && !ras[2], ras.join(' ') + ' points au bord');
  bord(lire('tarasque'));
}

/* l’écran central de la Tarasque et son rétroviseur : le nuanceur y peint la carte du lieu et le pays derrière elle, à l’endroit où il les sait. Un générateur les déplace : y reporter leur place et leur face (Q_CARTE, js/sim/quad-modeles.js) */
function bord(p) {
  const code = require('fs').readFileSync(path.join(RACINE, 'js/sim/quad-modeles.js'), 'utf8'), n = p.liv.length, a = p.meta.boite[0], b = p.meta.boite[1], pt = i => [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * p.pos[i + k * n] / 65535);
  const l = [...code.matchAll(/vec3 c = vqR\.xyz - vec3\(([^)]*)\)[^]*?(?:n0 = |dot\( c, )vec3\(([^)]*)\)(?: \) \) < 0\.004|;)/g)].map(q => [q[1], q[2]].map(t => t.replace(/\s/g, '').split(',').map(Number)));
  const aires = l.map(([c, f]) => {
    let s = 0; for (let i = 0; i < p.ix.length; i += 3) {
      const q = [0, 1, 2].map(k => pt(p.ix[i + k]).map((x, j) => x - c[j])); if (q.some(x => Math.hypot(...x) > 0.135 || Math.abs(x[0] * f[0] + x[1] * f[1] + x[2] * f[2]) > 0.0018)) continue;
      const u = q[1].map((x, k) => x - q[0][k]), v = q[2].map((x, k) => x - q[0][k]); s += Math.max(0, (u[1] * v[2] - u[2] * v[1]) * f[0] + (u[2] * v[0] - u[0] * v[2]) * f[1] + (u[0] * v[1] - u[1] * v[0]) * f[2]) * 5000;
    } return s;
  });
  check('l’écran de navigation et le rétroviseur sont bien là où le nuanceur les peint', aires.length === 2 && aires[0] > 200 && aires[1] > 100, aires.map(s => s.toFixed(0) + ' cm²').join(', '));
}

/* la vue du pilote : il tombe, elle sort d’un coup et ne rentre qu’une fois, jamais sous terre ; relevé, on est aussitôt dans son casque. Il recule : on conduit de derrière, au bout d’une demi-seconde. Et chaque machine
   dont le pilote a ôté son casque pour elle le retrouve, même si l’on en regarde déjà une autre. Le modèle est faux, la caméra, la conduite et le sol sont les vrais ; tombé, son œil est mis au pire : dans la terre */
function oeil(S) {
  const L = [['sanglier', -20768.27, 18009.32, -27.14], ['sanglier', -20723.46, 18033.63, 268.47], ['grillon', -20765.95, 18018.01, -56.74], ['sauterelle', -20723.46, 18033.63, 268.47], ['tarasque', -20768.27, 18009.32, -27.14]], mal = [], dits = [];
  const machine = (id, x, z, cap) => {
    const v = QP.creer(id, S, { x, z, cap: (cap + 360) % 360, vitesse: 0 }), m = { dit: 'dehors', vue: g => { m.dit = g; }, reperes: { oeil: { x: 0, y: 1.55, z: 0.1 } } }, K = J._cameras({ sol: S, F: QP.VEHICULES[id], direction: () => 0 }), j = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '4rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0 };
    K.choisir('pilote'); K.saut(); S.fenetre.suivre(x, z, 1e9, 0, 0);
    const q = { v, m, K, j, dedans: false, bouge: 0, bas: 1e9, tombe: false, t: 0, tour: () => { QP.pas(v, QP.aider(v, j, { niveau: 'assiste', boite: 'auto' }, 1 / 60), 1 / 60); S.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z); q.voir(); q.t += 1 / 60; }, voir: () => {
      m.reperes.oeil.y = v.pilote.ejecte ? -1 : 1.55; K.maj(1 / 60, v, m, null); const d = K.vue === 'pilote'; if (d !== q.dedans) q.bouge++; q.dedans = d; q.tombe = q.tombe || v.retourne > 0.6 || v.pilote.ejecte;
      const c = K.cam.position; q.bas = Math.min(q.bas, c.y - S.hauteur(c.x, c.z, c.y + 3)); } }; q.voir(); q.bouge = 0; return q;
  };
  for (const [id, x, z, cap] of L) {
    const q = machine(id, x, z, cap), non = t => mal.push(id + ' ' + Math.round(x) + ' : ' + t); if (q.m.dit !== 'pilote') non('pas dans son œil au départ');
    q.j.gaz = 0.2; while (q.t < 10) q.tour(); if (!q.tombe) non('il n’est pas tombé : l’essai ne prouve rien'); if (q.bouge > 2) non(q.bouge + ' changements de vue'); if (q.bas < 0.15) non('objectif à ' + q.bas.toFixed(2) + ' m du sol'); if ((q.v.pilote.ejecte || q.v.retourne > 0) && q.dedans) non('encore dans son œil, par terre');
    dits.push(id + ' ' + q.bouge + ', ' + q.bas.toFixed(1) + ' m'); QP.redresser(q.v); q.K.saut(); q.voir(); if (!q.dedans || q.m.dit !== 'pilote') non('relevé, il n’est pas dans son casque');
  }
  check('un tonneau dans l’œil du pilote : la vue sort, ne clignote pas, ne passe jamais sous terre ; relevé, il est aussitôt dans son casque', !mal.length, (mal.length ? mal : dits).join(' ; '));
  mal.length = dits.length = 0;
  for (const id of ['sanglier', 'tarasque']) {
    const a = S.surPiste(0, 200, {}), q = machine(id, a.x, a.z, a.cap), B = { dit: 'dehors', vue: g => { B.dit = g; }, reperes: q.m.reperes }; let sort = 0, rentre = 0;
    q.j.freins = 1; while (q.t < 0.5) q.tour(); q.j.freins = 0; q.j.arriere = true; q.j.gaz = 0.4; while (q.t < 4) { q.tour(); if (!sort && !q.dedans) sort = q.t; } const vite = q.v.vitesse; if (q.dedans || q.m.dit !== 'dehors' || q.bouge !== 1 || vite > -1) mal.push(id + ' recule à ' + vite.toFixed(1) + ' m/s, vue : ' + q.K.vue + ', casque : ' + q.m.dit);
    q.j.arriere = false; q.j.gaz = 0; q.j.freins = 0.6; while (q.t < 7) { q.tour(); if (q.v.vitesse > -0.2) { q.j.freins = 0; q.j.gaz = 0.4; } if (!rentre && q.dedans) rentre = q.t; } if (!q.dedans || q.m.dit !== 'pilote' || q.bouge !== 2) mal.push(id + ' repart, vue : ' + q.K.vue + ', casque : ' + q.m.dit + ', ' + q.bouge + ' changements');
    q.K.film('spectateur'); q.K.saut(); q.K.maj(1 / 60, q.v, B, null); if (q.m.dit !== 'dehors' || B.dit !== 'dehors') mal.push(id + ' : resté sans tête quand on regarde un ami'); dits.push(id + ' sort à ' + sort.toFixed(1) + ' s, rentre à ' + rentre.toFixed(1) + ' s');
  }
  check('en marche arrière, on conduit de derrière, et l’on rentre en repartant ; qui a ôté son casque pour la vue le retrouve', !mal.length, (mal.length ? mal : dits).join(' ; '));
}

/* « Pause » au milieu des autres, sur une forte pente : la machine freine, puis se tient là, le temps qu’il faut. Le frein de parc, lui, ne retient que l’essieu arrière : nez en bas, au-delà de 30 %, elle filait de vingt-sept mètres par minute */
function pente() {
  const mal = [], dits = [];
  for (const id of Object.keys(QP.VEHICULES)) for (const p of [15, 25, 35, 45]) for (const sens of [1, -1]) {
    const S = O.QS.essai({ nature: () => O.QS.N.terre, hauteur: (x, z) => p / 100 * sens * z, detail: false }), v = QP.creer(id, S, { x: 0, z: 0, cap: 0 }), A = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, parking: true, glisse: 0 };
    QP.replacer(v, { x: 0, z: 0, cap: 0, vitesse: 6 }); let x = 0, z = 0;
    for (let i = 0; i < 30 * 60; i++) { if (i === 10 * 60) { x = v.x; z = v.z; } if (v.vitesse > 0.8) { A.parking = false; A.freins = 0.7; } else J._retenir(A, v, true, 1 / 60); QP.pas(v, A, 1 / 60); }
    const g = Math.hypot(v.x - x, v.z - z); if (g > 0.1 || v.retourne) mal.push(id + ', ' + p + ' % nez en ' + (sens > 0 ? 'bas' : 'haut') + ' : ' + g.toFixed(1) + ' m en vingt secondes'); dits.push(g);
  }
  check('en pause au milieu des autres, elle tient dans la pente, jusqu’à 45 %, nez en bas comme en l’air', !mal.length, mal.length ? mal.slice(0, 5).join(' ; ') : 'au pire ' + (100 * Math.max(...dits)).toFixed(0) + ' cm en vingt secondes');
}

(async () => {
  sons(); roues(); mains(); pente();
  for (const id of Object.keys(MENU.CARTES)) {
    if (veut.length && veut.indexOf(id) < 0) continue; const l = J._defis(id), c = COINS[id], mares = J._mares(id, c.x0, c.z0), S = await O.monde(id, { humidite: 0.1, bourbiers: mares }), T = [];
    console.log('\n' + id); check('la carte du menu et le jeu montrent les mêmes', l.length > 0 && l === MENU.FRANCHIS[id] && J.defis(id) === l.length, l.length + ' endroits'); check('des noms différents, à plus de cinquante mètres l’un de l’autre', new Set(l.map(q => q[0])).size === l.length && l.every((a, i) => l.every((b, k) => k <= i || Math.hypot(a[1] - b[1], a[2] - b[2]) > 50)));
    await ensemble(id, S); if (id === 'esterel') oeil(S);
    for (let n = 0; n < l.length; n++) {
      const q = l[n], x = S.x0 + q[1], z = S.z0 + q[2], r = q[3], dits = []; let bon = true;
      for (const cap of q[5] ? [q[4]] : [q[4], q[4] + 180]) {
        const o = []; let sur = false;
        for (const f of q[6] ? [['4rm', 'H', 7, 1], ['4rm', 'H', 8, 1], ['bloque', 'H', 6.5, 1]] : [['bloque', 'L', 2.5], ['4rm', 'H', 5], ['bloque', 'H', 7.5]]) {
          const t = []; for (const w of [0, 0.6, -0.6]) { t.push(passe(S, n, x, z, r, cap, f, w)); if (!/ s$/.test(t[t.length - 1])) break; }
          o.push((f[1] === 'L' ? 'au pas ' : f[2] < 6 ? 'au trot ' : 'lancé ') + t.join(' ')); if ((sur = t.length === 3 && / s$/.test(t[2]))) break;
        }
        if (!sur) bon = false; dits.push('cap ' + cap % 360 + ' : ' + o.join(', '));
        const f = fanions(S, n, x, z, r, cap); if (f) { bon = false; dits.push(f); }
      }
      check(q[0], bon, dits.join(' ; '));
      if (q[6]) {
        const lent = passe(S, n, x, z, r, q[4], ['2rm', 'H', 1.5]); check('… au pas et en deux roues, on en sort aussi, sans treuil', / s$/.test(lent), lent);      /* demandé par le propriétaire, 27 décembre : une mare rend toujours la machine */
        const s = Math.sin(q[4] * D), u = -Math.cos(q[4] * D), k = S.troncs(x, z, 13.5, T); let devant = 0, derriere = 0;
        for (let i = 0; i < k; i++) { const a = (T[i].x - x) * s + (T[i].z - z) * u; if (T[i].r < 0.05) continue; if (a > 4) devant++; if (a < -4) derriere++; }
        check('… avec un arbre pour le treuil des deux côtés', devant > 0 && derriere > 0, devant + ' et ' + derriere);
      }
    }
  }
  console.log(rates ? '\n' + rates + ' RATE(S)' : '\nTout est bon'); process.exit(rates ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
