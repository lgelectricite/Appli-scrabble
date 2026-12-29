/*
 * « Crampons », les sorties libres : chacun des endroits à franchir se franchit pour de bon, le long de la ligne que montrent ses fanions, avec la vraie conduite sur le vrai sol.
 *   node tests/test_quad_jeu.js [barnabe] [esterel] [esteron]      sans rien : les trois ; une demi-minute par terrain.  MACHINE=tarasque : avec une autre, pour voir
 *
 * Une ligne tient s’il existe une façon de la passer qui marche à coup sûr : au pas en courte, au trot ou lancé, sur la ligne, et 60 cm à gauche ou à droite ; dans les deux
 * sens, ou dans le seul qu’annonce la table (FRANCHIS, dans js/games/quad.js). La mare, elle, se passe lancé, rend celui qui y entre au pas dès qu’il ouvre les gaz, et a de
 * quoi accrocher le treuil des deux côtés.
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
    /* s’il a passé là où il tombait, on le renverse : c’est la caméra que l’on essaie, pas son adresse */
    q.j.gaz = 0.2; while (q.t < 5) q.tour(); if (!q.tombe) { q.v._s.vy = 4.2; q.v._s.wz = 3.9; dits.push('renversé'); } while (q.t < 11) q.tour(); if (!q.tombe) non('il n’est pas tombé : l’essai ne prouve rien'); if (q.bouge > 2) non(q.bouge + ' changements de vue'); if (q.bas < 0.15) non('objectif à ' + q.bas.toFixed(2) + ' m du sol'); if ((q.v.pilote.ejecte || q.v.retourne > 0) && q.dedans) non('encore dans son œil, par terre');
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

/*
 * La netteté de l’image, sur des téléphones de toutes sortes (docs/JEU-QUAD.md, § 7). Le mien : tour, le pas de son écran (16,7 ms ; 33,3 en économie d’énergie, ou quand il a chaud) ;
 * carte et tete, ce que coûtent une image à la carte graphique, selon la netteté, et au processeur ; saute, sa chance de manquer un tour, qui change toutes les quelques secondes.
 */
function nettete() {
  const E = de('js/sim/ecran.js'), N = J._nettete, B = 1000 / 60, alea = g => () => { g = g + 0x6D2B79F5 | 0; let t = Math.imul(g ^ g >>> 15, 1 | g); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const joue = (tel, min, sec, graine) => {
    const h = alea(graine), r = new E._Regulateur(min, 2), o = { chg: 0, flou: 0, bas: 0, lent: 0, peine: 0, ips: 0 }; let t = 0, pret = 0, n = 0, sort = 0, chance = 0; r.image = N.regle(() => { if (!o.peine) o.peine = t / 1000; });
    while (t < sec * 1000) {
      if (t > sort) { sort = t + 1500 + 5000 * h(); chance = (tel.saute || 0) * h(); } const T = typeof tel.tour === 'function' ? tel.tour(t) : tel.tour; pret = Math.max(pret, t - T) + Math.max(tel.tete || 4, tel.carte ? tel.carte(r.v) : 3);
      const suit = Math.max(t + T, Math.ceil(pret / T - 1e-6) * T) + (h() < chance ? B * Math.ceil(1.5 * h()) : 0), dt = suit - t; t = suit; n++; if (r.image(dt)) o.chg++; if (r.v < 1.4) o.flou += dt / 1000; if (r.v < min + 1e-6) o.bas += dt / 1000; if (!o.lent && r.lent >= 8) o.lent = t / 1000; if (t > sec * 750) o.ips += 4 / sec;
    }
    o.v = r.v; return o;
  }, plusieurs = (tel, min, sec) => [1, 2, 3, 4, 5, 6, 7, 8].map(g => joue(tel, min, sec, g * 7919)), pire = (l, k) => Math.max.apply(null, l.map(o => o[k])), dit = l => 'netteté ' + Math.min.apply(null, l.map(o => o.v)).toFixed(2) + ' au moins à la fin, floue ' + pire(l, 'flou').toFixed(0) + ' s au pire, ' + pire(l, 'chg') + ' changements';
  console.log('la netteté de l’image');
  let l = plusieurs({ tour: 2 * B }, 1, 1200); check('téléphone bridé à 30 images par seconde (économie d’énergie, ou il a chaud), vingt minutes : l’image reste nette, et ne respire pas', pire(l, 'flou') < 5 && pire(l, 'chg') <= 14 && !pire(l, 'lent') && !pire(l, 'peine'), dit(l));
  l = plusieurs({ tour: 2 * B, saute: 0.6 }, 1, 600); check('… et il manque des images, jusqu’à six sur dix : jamais coincée au plus flou', pire(l, 'bas') < 20 && pire(l, 'flou') < 45 && l.every(o => o.v > 1.6), dit(l));
  l = plusieurs({ tour: B, tete: 45 }, 1, 600); check('processeur à la peine (45 ms) : l’herbe et le lointain s’allègent en moins d’une minute, sans flouter, et le téléphone ne passe pas pour trop lent', l.every(o => o.peine > 0 && o.peine < 60) && pire(l, 'flou') < 5 && !pire(l, 'lent'), 'dit à ' + pire(l, 'peine').toFixed(0) + ' s, ' + dit(l));
  l = plusieurs({ tour: B, carte: v => 4 * v * v }, 1, 120); check('puce rapide : toute la netteté, 60 images par seconde', l.every(o => o.v === 2 && o.ips > 58), dit(l));
  l = plusieurs({ tour: B, carte: v => 16 * v * v }, 0.75, 600); check('puce graphique modeste : la netteté descend jusqu’à la fluidité, et s’y tient', l.every(o => 16 * o.v * o.v < 20 && o.ips > 52) && pire(l, 'chg') < 16, dit(l) + ', ' + l[0].ips.toFixed(0) + ' images par seconde');
  l = plusieurs({ tour: B, carte: v => 60 * v * v }, 1, 600); check('puce trop lente : au plus léger, et la partie suivante s’ouvrira un cran en dessous', l.every(o => o.v < 1.02 && o.lent > 0 && o.lent < 90), 'dit à ' + pire(l, 'lent').toFixed(0) + ' s, ' + dit(l));
  l = plusieurs({ tour: 2 * B, carte: v => 9.5 * v * v }, 1, 600); check('bridé, et l’image la plus nette un peu trop lourde : juste ce qu’il faut de moins', l.every(o => o.v > 1.5 && o.ips > 27), dit(l));
  l = plusieurs({ tour: t => t < 18e4 ? 2 * B : B, carte: v => 5 * v * v }, 1, 900); check('la bride levée au bout de trois minutes : de nouveau 60 images par seconde', l.every(o => o.ips > 55), l.map(o => o.ips.toFixed(0)).join(', ') + ' images par seconde');
  /* il se pose sur la partie qui s’ouvre, et rend à l’écran commun, pour l’avion et la voiture, ce qui est à lui */
  const c = E._Regulateur.prototype, avant = c.image, a = new E._Regulateur(1, 2); let rends = N.pose(() => { }); a.image(16); const pris = a.image !== avant && c.image === avant && new E._Regulateur(1, 2).image === avant; rends(); rends = N.pose(() => { }); rends();
  check('le réglage est celui de cette partie seule : les autres jeux 3D gardent le leur', pris && c.image === avant);
  const garde = globalThis.localStorage, boite = { 'gg-sim-mesure-2': JSON.stringify({ gpu: 'Apple GPU', max: 'normale', quand: Date.now(), memoire: 'normale', coupe: Date.now() }) }, lu = () => JSON.parse(boite['gg-sim-mesure-2']);
  globalThis.localStorage = { getItem: k => k in boite ? boite[k] : null, setItem: (k, v) => { boite[k] = String(v); }, removeItem: k => { delete boite[k]; } }; N.pardonne(); const une = lu(); E._apprend('Apple GPU', 'max', 'eco'); N.pardonne(); const deux = lu(); globalThis.localStorage = garde;
  check('un iPhone passé pour trop lent à cause de sa bride est pardonné, une fois ; une image coupée faute de mémoire compte toujours', !une.max && une.memoire === 'normale' && deux.max === 'eco' && deux.memoire === 'normale', JSON.stringify([une.max, une.memoire, deux.max, deux.memoire]));
}

/* les sorties libres : la flèche ne montre jamais derrière au départ, le chemin est libre et large du côté où l’on regarde, et qui file tout droit dans le décor n’est jamais laissé sans un mot */
function departs(id, S) {
  const mal = [], muets = [], l = J._defis(id), vers = (d, faits) => J._vers(S, d, faits), loin = (d, q) => Math.hypot(S.x0 + q[1] - d.x, S.z0 + q[2] - d.z), angle = (d, cap, x, z) => Math.abs(((Math.atan2(x - d.x, d.z - z) / D - cap) % 360 + 540) % 360 - 180); let tourne = 0;
  /* ce que montre la flèche, à peine assis sur la machine */
  const fleche = (d, faits) => { const cap = vers(d, faits), v = { x: d.x, z: d.z, cap, vitesse: 0, auSol: 4, retourne: 0, roulis: 0, tangage: 0, evenements: [], eau: { profondeur: 0 }, moteur: { marche: true } }, B = J._balade({ sol: S, H: { toast: () => { } }, v, faits }); B.partir(); B.maj(1 / 60); return angle(d, cap, B.defi.x, B.defi.z); };
  S.departs.forEach(d => {
    const cap = vers(d, ''), pres = l.slice().sort((a, b) => loin(d, a) - loin(d, b)); tourne += cap !== d.cap ? 1 : 0;
    if (cap !== d.cap && cap !== (d.cap + 180) % 360) mal.push(d.id + ' : cap ' + cap); if (fleche(d, '') > 90.5) mal.push(d.id + ' : la flèche à ' + fleche(d, '').toFixed(0) + '°');
    if (fleche(d, l.map(q => q === pres[0] ? '1' : '0').join('')) > 90.5) mal.push(d.id + ', le premier déjà trouvé'); if (vers(d, l.map(() => '1').join('')) !== d.cap) mal.push(d.id + ', tous trouvés');
    if (!O.QM.libre(S, d.x + Math.sin(cap * D) * 3, d.z - Math.cos(cap * D) * 3, 0.9)) mal.push(d.id + ' : un arbre ou une pierre à trois mètres devant');
    /* retourné vers un but lointain, « Le Hameau » s’ouvrait sur un sentier de 1,5 m au bord du vide, et « Le Petit Plan » sur un cul-de-sac : la route prévue est la bonne, sauf si le but est tout près */
    if (cap !== d.cap && loin(d, pres[0]) > 400 && l.some(q => angle(d, d.cap, S.x0 + q[1], S.z0 + q[2]) < 90)) mal.push(d.id + ' : tourné vers un but à ' + loin(d, pres[0]).toFixed(0) + ' m');
  });
  check('au départ, la route prévue, ou l’autre sens pour un but tout près ; la flèche ne montre jamais derrière', !mal.length, mal.length ? mal.slice(0, 6).join(' ; ') : S.departs.length + ' départs, ' + tourne + ' tournés vers le premier franchissement à trouver');
  /*
   * « Recommencer », après avoir roulé jusqu’à celui qui est le plus près : de nouveau au départ, la flèche en montre un devant, comme la première fois (elle gardait celui que l’on suivait, dans le dos).
   * Et une fois un autre franchi, elle mène au plus proche : celui du départ gardait son avantage, et l’on y revenait, des centaines de mètres plus loin
   */
  const dos = [], detour = [];
  S.departs.forEach(d => {
    const cap = vers(d, ''), v = { x: d.x, z: d.z, cap, vitesse: 0, auSol: 4, retourne: 0, roulis: 0, tangage: 0, evenements: [], eau: { profondeur: 0 }, moteur: { marche: true } }, B = J._balade({ sol: S, H: { toast: () => { } }, v, faits: '' }), dist = q => Math.hypot(q.x - v.x, q.z - v.z), reste = () => B.liste.filter(q => !q.fait).sort((a, b) => dist(a) - dist(b));
    const va = (q, bord) => { const x = v.x, z = v.z, L = dist(q), m = Math.max(0, L - bord), n = Math.max(1, Math.ceil(m / 3)); v.vitesse = 6; for (let i = 1; i <= n; i++) { v.x = x + (q.x - x) * m / L * i / n; v.z = z + (q.z - z) * m / L * i / n; B.maj(0.5); } };
    B.partir(); B.maj(1 / 60); const un = B.defi, autre = reste().filter(q => q !== un)[0], pres = reste()[0]; va(pres, pres.r + 25); v.x = d.x; v.z = d.z; v.vitesse = 0; B.neuf(); B.partir(); B.maj(1 / 60); if (angle(d, cap, B.defi.x, B.defi.z) > 90.5) dos.push(d.id + ' : ' + B.defi.nom);
    va(autre, autre.r + 25); v.x = autre.x; v.z = autre.z; autre.fait = true; B.maj(0.5); B.maj(0.5); const p = reste()[0]; if (dist(B.defi) > dist(p) / 0.85 + 1) detour.push(d.id + ' : ' + B.defi.nom + ' à ' + dist(B.defi).toFixed(0) + ' m, ' + p.nom + ' à ' + dist(p).toFixed(0));
  });
  check('… après « Recommencer » non plus ; et un autre franchi, elle mène au plus proche', !dos.length && !detour.length, dos.concat(detour).join(' ; '));
  let plantes = 0; const R = { niveau: 'assiste', boite: 'auto' };
  for (const d of S.departs.slice(0, 2)) for (let c = 0; c < 360; c += 45) {
    S.fenetre.suivre(d.x, d.z, 1e9, 0, 0); const v = QP.creer(VEH, S, { x: d.x, z: d.z, cap: (d.cap + c) % 360 }), j = { direction: 0, gaz: 1, freins: 0, mode: '4rm', gamme: 'H', treuil: 0 }; let x = v.x, z = v.z, t0 = 0, muet = 0, o = null, compte = false;
    for (let t = 0; t < 14; t += 1 / 60) {
      o = QP.aider(v, j, R, 1 / 60, o); QP.pas(v, o, 1 / 60); S.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z); if (v.retourne > 0 || v.pilote.ejecte) break;
      if (Math.hypot(v.x - x, v.z - z) > 1) { x = v.x; z = v.z; t0 = t; } if (t - t0 > 4.5) { if (!compte) { compte = true; plantes++; } if (!v.conseil) muet += 1 / 60; }
    }
    if (muet > 1.5) muets.push(d.id + ' vers ' + (d.cap + c) % 360 + '° : ' + muet.toFixed(1) + ' s sans un mot, nez à ' + v.tangage.toFixed(0) + '°');
  }
  check('tout droit dans le décor, gaz à fond : planté, il est toujours conseillé', !muets.length, muets.length ? muets.join(' ; ') : plantes + ' fois planté sur 16');
  /*
   * Le buggy pris de biais contre un jeune tronc : ses roues ne tournent même plus ; quarante-six secondes sans un mot, avant que le conseil ne compte aussi le temps passé sur place.
   * Plus fort, il s’en dégage parfois seul, pour un centimètre de plus ou de moins : c’est permis, et il file alors à travers champs, ce qui ne regarde plus cet essai (à vingt mètres, le tronc est passé).
   * D’où trois départs, à vingt centimètres à gauche, au milieu, et à trente à droite. Il en reste toujours un où il est pris ; et sans ce compte, l’écran se tait trente-deux secondes dans le premier.
   * À un millimètre près, 3,2 à 3,8 s de silence, deux fois sur quarante : cinq permises.
   */
  const d = id === 'esteron' && S.departs.filter(q => q.id === 'gravieres')[0];
  if (d) {
    const places = []; let pire = 0;
    for (const cote of [-0.2, 0, 0.3]) {
      if (S.neuf) S.neuf(); S.fenetre.suivre(d.x, d.z, 1e9, 0, 0); const v = QP.creer('tarasque', S, { x: d.x, z: d.z + cote, cap: 87 }), j = { direction: 0, gaz: 1, freins: 0, mode: '4rm', gamme: 'H', treuil: 0 }; let x = v.x, z = v.z, t0 = 0, o = null, suite = 0, place = 0;
      for (let t = 0; t < 40 && Math.hypot(v.x - d.x, v.z - d.z) < 20; t += 1 / 60) {
        o = QP.aider(v, j, R, 1 / 60, o); QP.pas(v, o, 1 / 60); S.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z); if (Math.hypot(v.x - x, v.z - z) > 1) { x = v.x; z = v.z; t0 = t; }
        if (t - t0 > 4.5) place += 1 / 60; if (t - t0 > 4.5 && !v.conseil) { suite += 1 / 60; pire = Math.max(pire, suite); } else suite = 0;
      }
      places.push(place);
    }
    check('… et le buggy, contre un jeune tronc, qu’il y reste pris ou s’en dégage seul : jamais plus de cinq secondes sans un mot', Math.max(...places) > 10 && pire < 5, pire.toFixed(1) + ' s au plus ; sur place ' + places.map(p => p.toFixed(0)).join(', ') + ' s');
  }
}

(async () => {
  sons(); roues(); mains(); pente(); nettete();
  for (const id of Object.keys(MENU.CARTES)) {
    if (veut.length && veut.indexOf(id) < 0) continue; const l = J._defis(id), c = COINS[id], mares = J._mares(id, c.x0, c.z0), S = await O.monde(id, { humidite: 0.1, bourbiers: mares }), T = [];
    console.log('\n' + id); check('la carte du menu et le jeu montrent les mêmes', l.length > 0 && l === MENU.FRANCHIS[id] && J.defis(id) === l.length, l.length + ' endroits'); check('des noms différents, à plus de cinquante mètres l’un de l’autre', new Set(l.map(q => q[0])).size === l.length && l.every((a, i) => l.every((b, k) => k <= i || Math.hypot(a[1] - b[1], a[2] - b[2]) > 50)));
    await ensemble(id, S); if (id === 'esterel') oeil(S); departs(id, S);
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
