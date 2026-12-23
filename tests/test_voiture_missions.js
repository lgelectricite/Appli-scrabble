/*
 * Corniche, les missions : tables confrontées aux vraies routes, défi du jour sur 400 jours, règles (jauges, étoiles, reprises), et un échantillon
 * joué pour de bon par le conducteur automatique, avec la vraie conduite. Les vingt-six au complet : node tests/outils/joue-missions.js tout
 *
 *   node tests/test_voiture_missions.js
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
let failures = 0;
function check(nom, ok, extra) {
  if (ok) console.log('  OK  ' + nom);
  else { failures++; console.log('  FAIL ' + nom + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 700) : '')); }
}
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
require(path.join(ROOT, 'js/games/registry.js'));
const J = require('./outils/joue-missions.js'), M = J.MISSIONS;
const MV = require(path.join(ROOT, 'js/sim/voiture-missions.js')), C = require(path.join(ROOT, 'js/sim/voiture-conduite.js'));
const r = J.charge(), par = {}; M.forEach(m => { par[m.id] = m; });

/* ============ tables ============ */
console.log('--- Les vingt-six missions ---');
const err = [].concat(...M.map(m => MV.valider(m, r)));
check('toutes valides sur les vraies routes', !err.length, err);
const ecarts = Object.keys(C.VOITURES).map(k => { const v = C.VOITURES[k], G = v.gabarit, a = MV.GABARITS[k] || [0, 0, 0, 0], av = G.porteAv + v.empattement / 2; return [k, a[0] - G.l, a[1] - G.L, a[2] - av, a[3] - (G.l - av)]; });
check('gabarits identiques à ceux de la conduite', ecarts.length === 5 && ecarts.every(x => x.slice(1).every(e => Math.abs(e) < 0.011)), ecarts);
const chronos = M.filter(m => !m.ferme && m.objectifs.some(o => (o.test.liste || [o.test]).some(t => /^(chrono|temps|avance)$/.test(t.type)))).map(m => m.id);
check('sur route ouverte, un horaire seulement pour ' + chronos.length + ' missions, et sous les limites', chronos.every(id => MV.HORAIRES[id]), chronos);
check('la première étoile est toujours « Mission accomplie »', M.every(m => m.objectifs[0].txt === 'Mission accomplie' && m.objectifs[0].test.type === 'fini'));
check('erreurs repérées', MV.valider(Object.assign({}, par.taxi, { id: 'faux', voiture: 'fusee' }), r).length > 0 && MV.valider(Object.assign({}, par.cles, { id: 'faux', objectifs: [par.cles.objectifs[0], par.cles.objectifs[1], { txt: 'Vite', test: { type: 'chrono', valeur: 60 } }] }), r).length > 0);
check('formule des seuils', MV.seuils(100).bien === 130 && MV.seuils(100).or === 110 && MV.duree(98) === '1\u00a0min\u00a038' && MV.duree(125.4) === '2\u00a0min\u00a005');

/* ============ défi du jour ============ */
console.log('--- Défi du jour ---');
let faux = [], vus = {}, autos = {}, suite = 0, avant = null, routes = {}; // chaque route n’est vérifiée en entier qu’une fois : elle ne dépend pas de la date
for (let k = 0; k < 400; k++) {
  const date = new Date(Date.UTC(2026, 11, 23) + k * 864e5).toISOString().slice(0, 10), m = MV.duJour(date), cle = m.modele + ' ' + m.coin, e = MV.valider(m, routes[cle] ? null : r);
  routes[cle] = 1;
  if (e.length || JSON.stringify(MV.duJour(date)) !== JSON.stringify(m)) faux.push(date + ' ' + e);
  vus[m.modele] = (vus[m.modele] || 0) + 1; autos[m.voiture] = (autos[m.voiture] || 0) + 1;
  if (avant && avant.modele === m.modele) suite++;
  avant = m;
}
check('400 jours valides (' + Object.keys(routes).length + ' trajets), et les mêmes pour tout le monde', !faux.length, faux.slice(0, 5));
check('varié : ' + Object.keys(vus).map(k => k + ' ' + vus[k]).join(', '), Object.keys(vus).length === MV.MODELES.length && Object.keys(autos).length === 5 && suite === 0, [vus, autos, suite]);
check('date illisible : un défi quand même', !MV.valider(MV.duJour('n’importe quoi'), r).length);

/* ============ règles ============ */
console.log('--- Règles ---');
/* une voiture que l’on fait glisser sur la route sans physique : de quoi éprouver jauges, étoiles et reprises */
function glisse(m, o) {
  o = o || {}; const g = MV.creer({ mission: m, route: r, graine: 1, reprise: o.reprise }), D = g.depart, v = C.creer(m.voiture, { x: D.x, y: D.y, z: D.z, cap: D.cap, vitesse: 0 }); g.preparer(v);
  let t = 0, fini = null; const ev = [], s = r.nouveau(), dt = 1 / 30;
  v.surRoute = true;
  for (; t < (o.duree || 60) && !fini; t += dt) { if (o.image) o.image(g, v, t, dt, s); v.evenements.length = 0; g.maj(v, null, dt); g.evenements.forEach(e => ev.push(e)); g.evenements.length = 0; fini = g.fini; }
  return { g, v, ev, t };
}
const avance = (vit, but) => (g, v, t, dt, s) => { const c = g.cible, d = but === undefined && c && c.genre === 'arret' ? c.q - 2.6 - g.q : 99, w = Math.max(0, Math.min(vit, d * 0.6)); const q = Math.min(g.parcours.long - 1, g.q + w * dt); g.parcours.lire(q, s); const p = g.parcours.voie(q, 0).d; v.x = s.x - s.tz * p; v.z = s.z + s.tx * p; v.y = s.y; v.cap = s.cap; v.vitesse = v.vx = w; };
let a = glisse(par.cles, { duree: 0.5 });
check('état de départ complet', a.g.etape === 0 && a.g.etapes >= 2 && /\S/.test(a.g.consigne) && a.g.cible && a.g.jauges.fragile === 100 && a.g.jauges.respect >= 99 && !a.g.fini, a.g.jauges);
check('le bilan d’une mission en cours n’a pas d’étoile', a.g.bilan().etoiles.every(x => !x) && a.g.bilan().details.length >= 3, a.g.bilan());
a = glisse(par.tour, { duree: 3700, image: avance(24) });
const passages = a.ev.filter(e => e.t === 'passage').length;
check('le grand tour : des passages en route (' + passages + ')', passages >= 3, a.ev.map(e => e.t).slice(0, 40));
const pa = a.g.passage();
check('un passage se copie en JSON, sous 6 Ko', pa && JSON.stringify(pa).length < 6000 && JSON.stringify(JSON.parse(JSON.stringify(pa))) === JSON.stringify(pa), pa && JSON.stringify(pa).length);
const re = MV.creer({ mission: par.tour, route: r, graine: 1, reprise: JSON.parse(JSON.stringify(pa)) });
check('reprise : même étape, même endroit, à l’arrêt', re.etape === pa.etape && Math.hypot(re.depart.x - pa.x, re.depart.z - pa.z) < 12 && re.depart.vitesse === 0, [re.etape, pa.etape, re.depart]);
let ko = 0; [{}, { mission: 'cles' }, { mission: 'tour', etape: 99, q: 'x', a: null }, 4].forEach(x => { try { const g = MV.creer({ mission: par.tour, route: r, reprise: x }); if (!isFinite(g.depart.x + g.depart.z)) ko++; } catch (e) { ko++; } });
check('reprise abîmée : on repart sans tomber', ko === 0, ko);
/* l’image s’est coupée : on reprend là où l’on était, sans toucher à la place gardée */
const enRoute = glisse(par.tour, { duree: 90, image: avance(12) }), em = enRoute.g.emporter(enRoute.v), garde0 = JSON.stringify(enRoute.g.passage());
const re2 = MV.creer({ mission: par.tour, route: r, graine: 1, reprise: JSON.parse(JSON.stringify(em)) });
check('image coupée en route : on repart sur place, au même temps', em && Math.hypot(re2.depart.x - enRoute.v.x, re2.depart.z - enRoute.v.z) < 12 && re2.etape === enRoute.g.etape && Math.abs(em.a.temps - enRoute.g.compteurs.temps) < 1 && JSON.stringify(enRoute.g.passage()) === garde0, [em && em.q, enRoute.g.q, re2.etape]);
const course = glisse(par.dixsept, { duree: 20, image: avance(12) }); check('route fermée : le chrono ne se reprend pas en plein milieu', JSON.stringify(course.g.emporter(course.v)) === JSON.stringify(course.g.passage()));
/* le bilan n’arrondit jamais du côté flatteur : « 1,0 m au plus » avec l’étoile perdue, cela ne se comprend pas */
function relu(m, champs) { const x = glisse(m, { duree: 8, image: avance(6) }), p = x.g.emporter(x.v) || x.g.passage(); Object.assign(p.a, champs); return MV.creer({ mission: m, route: r, graine: 1, reprise: p }).bilan(); }
const vaut = (m, type, champs) => { const i = m.objectifs.findIndex(o => o.test.type === type); return i < 0 ? 'absent' : relu(m, champs).details[i].valeur; };
const lus = [['confort', { confort: 79.96 }, '79\u00a0%'], ['intact', { fragile: 89.99 }, '89\u00a0%'], ['plots', { plots: 3, pirePlot: 0.7004 }, '71\u00a0cm au plus']].map(x => { let m = M.find(q => q.objectifs.some(o => o.test.type === x[0])); m = m && Object.assign({}, m, { ferme: false }); return [m && m.id, x[0], m ? vaut(m, x[0], x[1]) : '', x[2]]; });
check('le bilan arrondit du côté qui ne ment pas', lus.every(x => x[2] === x[3]), lus);
/* l’étoile de temps est refusée à qui roule trop vite sur route ouverte */
const lent = glisse(par.boulanger, { duree: 40, image: avance(8, 1) }), vite = glisse(par.boulanger, { duree: 40, image: avance(24, 1) });
check('« respect » : ' + Math.round(lent.g.jauges.respect) + ' % en roulant sagement, ' + Math.round(vite.g.jauges.respect) + ' % à 86 km/h', lent.g.jauges.respect > 90 && vite.g.jauges.respect < 50);
const tMission = par.boulanger.objectifs[1]; check('l’étoile de temps de la mission 5 tombe quand « respect » tombe', /moins/.test(tMission.txt) && !vite.g.bilan().details[1].ok, vite.g.bilan().details);

/* ============ joué pour de bon ============ */
console.log('--- Jouées par le conducteur automatique ---');
const cpu0 = process.cpuUsage().user;
[['cles', 'enfant', 'assiste', 'normal', 1, true], ['cles', 'debutant', 'normal', 'normal', 1], ['marche', 'debutant', 'assiste', 'normal', 1], ['creneau', 'moyen', 'normal', 'normal', 2], ['gomme', 'moyen', 'normal', 'normal', 2], ['cones', 'bon', 'normal', 'or', 3],
  ['sprint', 'moyen', 'normal', 'normal', 2], ['reserve', 'moyen', 'normal', 'normal', 2]].forEach(x => {
  const b = J.joue(r, par[x[0]], { profil: x[1], niveau: x[2], style: x[3], graine: 3, autoGaz: x[5] }), n = b.bilan.etoiles.filter(Boolean).length;
  check(par[x[0]].nom + ' (' + x[1] + ', ' + x[2] + (x[5] ? ', sans pédales' : '') + ') : ' + n + ' étoile' + (n > 1 ? 's' : '') + ' en ' + Math.round(b.bilan.temps) + ' s', b.bilan.issue === 'gagne' && b.bilan.etoiles[0] && n >= x[4] && b.bilan.score > 0, b.bilan);
});
console.log('  (processeur : ' + ((process.cpuUsage().user - cpu0) / 1e6).toFixed(1) + ' s)');
console.log(failures ? failures + ' échec(s)' : 'Tout est bon.');
process.exit(failures ? 1 : 0);
