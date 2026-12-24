/*
 * « Crampons », les sorties libres : chacun des endroits à franchir se franchit pour de bon, le long de la ligne que montrent ses fanions, avec la vraie conduite sur le vrai sol.
 *   node tests/test_quad_jeu.js [barnabe] [esterel] [esteron]      sans rien : les trois ; une demi-minute par terrain.  MACHINE=tarasque : avec une autre, pour voir
 *
 * Une ligne tient s’il existe une façon de la passer qui marche à coup sûr : au pas en courte, au trot ou lancé, sur la ligne, et 60 cm à gauche ou à droite ; dans les deux
 * sens, ou dans le seul qu’annonce la table (FRANCHIS, dans js/games/quad.js). La mare, elle, se passe lancé, arrête celui qui y entre au pas, et a de quoi accrocher le
 * treuil des deux côtés.
 */
'use strict';
console.warn = function () { };
const path = require('path'), RACINE = process.env.DEPOT || path.join(__dirname, '..'), D = Math.PI / 180, de = f => require(path.join(RACINE, f));
globalThis.vibre = globalThis.vibre || function () { };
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

(async () => {
  for (const id of Object.keys(MENU.CARTES)) {
    if (veut.length && veut.indexOf(id) < 0) continue; const l = J._defis(id), c = COINS[id], mares = J._mares(id, c.x0, c.z0), S = await O.monde(id, { humidite: 0.1, bourbiers: mares }), T = [];
    console.log('\n' + id); check('la carte du menu et le jeu montrent les mêmes', l.length > 0 && l === MENU.FRANCHIS[id] && J.defis(id) === l.length, l.length + ' endroits'); check('des noms différents, à plus de cinquante mètres l’un de l’autre', new Set(l.map(q => q[0])).size === l.length && l.every((a, i) => l.every((b, k) => k <= i || Math.hypot(a[1] - b[1], a[2] - b[2]) > 50)));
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
        const lent = passe(S, n, x, z, r, q[4], ['2rm', 'H', 1.5]); check('… au pas et en deux roues, on s’y plante', !/ s$/.test(lent), lent);
        const s = Math.sin(q[4] * D), u = -Math.cos(q[4] * D), k = S.troncs(x, z, 13.5, T); let devant = 0, derriere = 0;
        for (let i = 0; i < k; i++) { const a = (T[i].x - x) * s + (T[i].z - z) * u; if (T[i].r < 0.05) continue; if (a > 4) devant++; if (a < -4) derriere++; }
        check('… avec un arbre pour le treuil des deux côtés', devant > 0 && derriere > 0, devant + ' et ' + derriere);
      }
    }
  }
  console.log(rates ? '\n' + rates + ' RATE(S)' : '\nTout est bon'); process.exit(rates ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
