/*
 * Ciel d’Azur : la caméra de derrière (js/sim/avion-jeu.js) et celle du film (js/sim/avion-ralenti.js) restent dans l’axe de l’avion. Sans image.
 *
 *   Par vent de travers, un avion marche en crabe : son nez n’est pas sur sa route. La caméra suit le nez, elle ne se met pas de biais ; et dans
 *   un virage qui dure, elle ne reste pas en retard. En voltige, elle ne saute pas quand le nez passe à la verticale.
 *
 *   node tests/test_avion_camera.js [--detail]
 */
'use strict';
const path = require('path'), ROOT = path.join(__dirname, '..');
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
require(ROOT + '/js/games/registry.js'); require(ROOT + '/js/sim/outils.js');
['vol', 'systemes', 'meteo', 'pilote', 'urgences'].forEach(n => require(ROOT + '/js/sim/avion-' + n + '.js'));
const { monde, base } = require('./aide_europe.js'), N = require(ROOT + '/js/sim/navigation.js'), J = require(ROOT + '/js/sim/avion-jeu.js'), Q = require(ROOT + '/js/sim/avion-ralenti.js');
const muet = console.warn; console.warn = () => {}; const T = require(ROOT + '/vendor/three.min.js'); console.warn = muet;
const B = base(), detail = process.argv.includes('--detail'), T0 = Date.now(), DEG = 180 / Math.PI, borne = (x, a, b) => Math.max(a, Math.min(b, x)), ecart = a => Math.atan2(Math.sin(a), Math.cos(a)) * DEG, f = x => x.toFixed(2).replace('.', ',') + '°';

let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); } }

/* les reculs des cinq avions, comme dans js/sim/avion-modeles.js ; les lourds volent dans un vent d’altitude */
const AVIONS = { cigale: { recul: 15, haut: 3.6 }, mistral: { recul: 13, haut: 2.9 }, pelican: { recul: 34, haut: 8.5 }, comete: { recul: 52, haut: 11.5, lourd: true }, zenith: { recul: 92, haut: 20, lourd: true } };

/*
 * Un vol de `duree` secondes, vent de travers compris : o {vent (nœuds), penche(t) → inclinaison à tenir (degrés), mains(k, t, P): d’autres commandes, haut: mètres ajoutés au départ}
 * Rend, en degrés et après huit secondes : {derive: du nez à la route, au plus ; ecart: du nez à l’axe de la caméra, au plus ; film: le même dans le film ; bouge: ce que la caméra tourne d’une image à l’autre, au plus}
 */
function vole(avion, o) {
  const vent = { de: 160, force: o.vent, rafales: 1 }, meteo = { nuages: 0.2, base: 1800, visibilite: 40000, vent }, plan = { de: 'LFPG', deP: '', vers: '', versP: '', par: [], debut: 'vol' };
  const m = { libre: true, europe: true, id: 'libre', nom: 'Vol libre', avion, heure: 11, meteo, plan, navigation: N.preparer({ plan, avion, vent, base: B }), etapes: [], etoiles: [] };
  const M = monde({ aero: 'LFPG' }, { rayon: 6000 }), P = J.partie({ mission: m, reglages: { assistance: 'realiste' }, monde: M }), a = P.a, g = AVIONS[avion], dt = 1 / 60;
  M.precision = () => ({ proche: 1, loin: 420000 }); M.reglerVent(vent); a.y += o.haut || 0;
  const vues = { poursuite: { recul: g.recul, haut: g.haut }, pilote: { x: 0, y: 1, z: -5, fov: 62, tangage: 0 }, aile: { x: -5, y: 1, z: 3, vers: { x: 0, y: 0, z: -3 } }, tour: { x: 20, y: 3, z: -42 } };
  const K = J._camera(T, P, M, { camera: vues, vue() {} }, { l: 956, h: 440 }), R = Q.creer({ secondes: 120, monde: M }), k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.8, gazTenus: true, freins: 0, actions: [] };
  const nez = new T.Vector3(), q = new T.Quaternion(), c = new T.Vector3(), avant = new T.Quaternion(), y0 = a.y, r = { derive: 0, ecart: 0, film: 0, bouge: 0, haut: 0, axes: [] };
  for (let t = 0; t < o.duree; t += dt) {
    k.roulis = borne(((o.penche ? o.penche(t) : 0) - a.roulis) * 0.04 - (a.w ? a.w.z * -0.4 : 0), -1, 1); k.tangage = borne((y0 - a.y) * 0.004 - a.vz * 0.03, -0.6, 0.6); if (o.mains) o.mains(k, t, P);
    P.pas(dt, k); k.actions.length = 0; P.evenements.length = 0; M.suivre(a.x, a.z); K.maj(dt); R.noter(a, P.sys || null, a.temps);
    if (P.phase !== 'vol') throw new Error(avion + ' : ' + P.phase + ' après ' + t.toFixed(0) + ' s');
    q.set(a.q.x, a.q.y, a.q.z, a.q.w); nez.set(0, 0, -1).applyQuaternion(q); c.set(0, 0, -1).applyQuaternion(K.cam.quaternion); const cap = Math.atan2(nez.x, -nez.z);
    if (t > 0.1) r.bouge = Math.max(r.bouge, avant.angleTo(K.cam.quaternion) * DEG); avant.copy(K.cam.quaternion); r.haut = Math.max(r.haut, Math.abs(Math.asin(borne(nez.y, -1, 1)) * DEG));
    if (t > 8) { r.derive = Math.max(r.derive, Math.abs(ecart(Math.atan2(a.v.x, -a.v.z) - cap))); r.ecart = Math.max(r.ecart, Math.abs(ecart(Math.atan2(c.x, -c.z) - cap))); r.axes.push([a.temps, cap]); }
  }
  r.axes.forEach(p => { if (p[0] > R.fin - 2) return; const s = R.camera(p[0], 'poursuite', {}); r.film = Math.max(r.film, Math.abs(ecart(Math.atan2(s.cible.x - s.x, -(s.cible.z - s.z)) - p[1]))); });
  if (detail) console.log('      ' + avion + ' ' + JSON.stringify(Object.assign({}, r, { axes: r.axes.length })));
  return r;
}

console.log('--- Tout droit, vent de travers ---');
Object.keys(AVIONS).forEach(id => {
  const r = vole(id, { vent: AVIONS[id].lourd ? 30 : 9, duree: 22 });
  check(id + ' : la caméra reste derrière le nez, pas derrière la route', r.derive > 8 && r.ecart < 0.6, 'dérive ' + f(r.derive) + ', écart ' + f(r.ecart));
  check(id + ' : dans le film aussi', r.film < 1, f(r.film));
});

console.log('--- En virage ---');
Object.keys(AVIONS).forEach(id => {
  const r = vole(id, { vent: 5, duree: 26, penche: () => AVIONS[id].lourd ? 25 : 40 });
  check(id + ' : elle tourne avec l’avion, sans retard', r.ecart < 2, f(r.ecart));
});

console.log('--- En voltige ---');
{
  const r = vole('mistral', { vent: 5, duree: 24, haut: 900, mains: (k, t) => { if (t > 4) { k.tangage = 1; k.gaz = 1; } } });
  check('une boucle : rien ne saute quand le nez passe à la verticale', r.haut > 80 && r.bouge < 6, 'nez à ' + f(r.haut) + ', ' + f(r.bouge) + ' par image au plus');
}

console.log(failures ? '\n' + failures + ' échec(s)' : '\nLa caméra reste dans l’axe (' + ((Date.now() - T0) / 1000).toFixed(1).replace('.', ',') + ' s)');
process.exit(failures ? 1 : 0);
