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
check('formule des seuils', MV.seuils(100).bien === 115 && MV.seuils(100).or === 100 && MV.duree(98) === '1\u00a0min\u00a038' && MV.duree(125.4) === '2\u00a0min\u00a005' && MV.duree(84.98) === '1\u00a0min\u00a024' && MV.duree(84.9999999) === '1\u00a0min\u00a025');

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
/* vingt minutes d’une traite : la place se garde aussi en chemin, convoi compris. Un chargement déjà secoué, lui, ne se garde pas */
const traite = glisse(par.noces, { duree: 400, image: avance(8) }), pl = traite.g.passage(), ici = traite.g.emporter(traite.v), charge = glisse(par.oeufs, { duree: 220, image: avance(6, 1) });
const re3 = pl && MV.creer({ mission: par.noces, route: r, graine: 1, reprise: JSON.parse(JSON.stringify(pl)) }), gardes = x => x.ev.filter(e => e.t === 'passage').map(e => e.n);
check('une longue route se garde en chemin : on y perd moins de trois minutes, et le convoi est derrière vous', gardes(traite).join() === '0,0' && traite.g.compteurs.temps - pl.a.temps < 180 && re3.etape === 0 && re3.acteurs.filter(x => x.role === 'convoi' && x.actif && x.q < pl.q).length === 4 && Math.abs(ici.q - traite.g.q) < 3 && gardes(charge).length < 2, [gardes(traite), pl && pl.q, traite.g.q, gardes(charge)]);
/* cinq minutes et demie d’arrêt au premier tiers : la navette ne l’attendra plus, sauf depuis la place d’avant l’arrêt */
const flane = glisse(par.bateau, { duree: 1300, image: (g, v, t, dt, s) => avance(t > 300 && t < 630 ? 0 : 10)(g, v, t, dt, s) }), pf = flane.g.passage(), repart = glisse(par.bateau, { duree: 1300, reprise: JSON.parse(JSON.stringify(pf)), image: avance(10) });
check('trop en retard, on ne garde plus la place : « Dernier passage » laisse toujours le temps d’arriver', flane.g.fini === 'perdu' && pf.a.temps < 310 && repart.g.fini === 'gagne', [flane.g.fini, gardes(flane), pf.a.temps, repart.g.fini, repart.g.compteurs.temps]);
/* la page fermée puis rouverte ne refait pas le plein */
const sobre = glisse(par.reserve, { duree: 600, image: (g, v, t, dt, s) => { avance(12)(g, v, t, dt, s); v.carburant = 0.004; } }), ps = sobre.g.passage(), rouverte = glisse(par.reserve, { duree: 0.1, reprise: JSON.parse(JSON.stringify(ps)) });
check('page rouverte : la jauge d’essence est celle que l’on avait', ps.carburant === 0.004 && rouverte.v.carburant === 0.004, [ps.carburant, rouverte.v.carburant]);
/* à sec : arrêté là où la route descend (derrière un feu, une file), on repartira ; sur le plat, c’est fini */
const aSec = pente => { const m = par.reserve, S = r.nouveau(); let q = -1; return glisse(m, { duree: 60, image: (g, v, t, dt, s) => {
  if (q < 0) for (q = 400; q < g.parcours.long - 100; q += 10) { g.parcours.lire(q, S); const y = S.y; g.parcours.lire(q + 12, S); if (pente ? y - S.y > 0.4 : Math.abs(y - S.y) < 0.05) break; }
  if (t < 0.1) { g.parcours.lire(q, S); v.x = S.x; v.y = S.y; v.z = S.z; v.cap = S.cap; } else if (t > 20 && t < 40) v.carburant = 0; v.vitesse = v.vx = pente && t > 40 ? 3 : 0;
} }); }, sP = aSec(true), sR = aSec(false);
check('à sec : perdu sur le plat au bout de trois secondes, pas dans une descente', !sP.g.fini && sR.g.fini === 'perdu' && sR.t > 22 && sR.t < 25, [sP.g.fini, sP.t, sR.g.fini, sR.t]);
/* à la pause et en quittant, on garde l’endroit même, sauf s’il n’y a plus le temps d’arriver */
const retard = glisse(par.bateau, { duree: 600, image: (g, v, t, dt, s) => avance(t > 300 ? 0 : 10)(g, v, t, dt, s) }), ponctuel = glisse(par.bateau, { duree: 200, image: avance(10) });
check('quitter garde la place même, ou le dernier passage s’il y est trop tard', Math.abs(ponctuel.g.emporter(ponctuel.v, true).q - ponctuel.g.q) < 3 && Math.abs(retard.g.emporter(retard.v).q - retard.g.q) < 3 && JSON.stringify(retard.g.emporter(retard.v, true)) === JSON.stringify(retard.g.passage()) && retard.g.passage().a.temps < 310, [ponctuel.g.emporter(ponctuel.v, true).q, ponctuel.g.q, retard.g.passage().a.temps]);
const course = glisse(par.dixsept, { duree: 20, image: avance(12) }); check('route fermée : le chrono ne se reprend pas en plein milieu', JSON.stringify(course.g.emporter(course.v)) === JSON.stringify(course.g.passage()));
/* le bilan n’arrondit jamais du côté flatteur : « 1,0 m au plus » avec l’étoile perdue, cela ne se comprend pas */
function relu(m, champs) { const x = glisse(m, { duree: 8, image: avance(6) }), p = x.g.emporter(x.v) || x.g.passage(); Object.assign(p.a, champs); return MV.creer({ mission: m, route: r, graine: 1, reprise: p }).bilan(); }
const vaut = (m, type, champs) => { const i = m.objectifs.findIndex(o => o.test.type === type); return i < 0 ? 'absent' : relu(m, champs).details[i].valeur; };
/* des pour cent : le nombre que montrait la jauge, et l’étoile avec lui ; une distance : arrondie au-dessus */
const lus = [['confort', { confort: 79.6 }, '80\u00a0%'], ['confort', { confort: 79.4 }, '79\u00a0%'], ['intact', { fragile: 89.4 }, '89\u00a0%'], ['respect', { respTot: 1000, respOk: 896 }, '90\u00a0%'], ['plots', { plots: 3, pirePlot: 0.7004 }, '71\u00a0cm au plus']].map(x => { let m = M.find(q => q.objectifs.some(o => o.test.type === x[0])); m = m && Object.assign({}, m, { ferme: false }); return [m && m.id, x[0], m ? vaut(m, x[0], x[1]) : '', x[2]]; });
check('le bilan arrondit du côté qui ne ment pas', lus.every(x => x[2] === x[3]), lus);
let memes = 0, autres = 0; glisse(par.boulanger, { duree: 30, image: (g, v, t, dt, s) => { avance(t > 5 ? 24 : 8, 1)(g, v, t, dt, s); const d = g.bilan().details.find(x => x.txt === 'Respect de la route'); if (t > 1) d && d.valeur === Math.round(g.jauges.respect) + '\u00a0%' ? memes++ : autres++; } });
check('le bilan montre le même nombre que la jauge', memes > 200 && !autres, [memes, autres]);
/* l’étoile de temps est refusée à qui roule trop vite sur route ouverte */
const lent = glisse(par.boulanger, { duree: 40, image: avance(8, 1) }), vite = glisse(par.boulanger, { duree: 40, image: avance(24, 1) });
check('« respect » : ' + Math.round(lent.g.jauges.respect) + ' % en roulant sagement, ' + Math.round(vite.g.jauges.respect) + ' % à 86 km/h', lent.g.jauges.respect > 90 && vite.g.jauges.respect < 50);
const tMission = par.boulanger.objectifs[1]; check('l’étoile de temps de la mission 5 tombe quand « respect » tombe', /moins/.test(tMission.txt) && !vite.g.bilan().details[1].ok, vite.g.bilan().details);
const jauges = (m, vit, puis) => glisse(m, { duree: puis ? 160 : 40, image: (g, v, t, dt, s) => avance(puis && t > 10 ? puis : vit, 1)(g, v, t, dt, s) }).g.montre.join();
const vues = [jauges(par.album, 24), jauges(par.taxi, 24), jauges(par.taxi, 24, 8), jauges(par.taxi, 8), jauges(par.dixsept, 30), par.taxi.montre.join()];
check('la jauge « Limites » paraît quand cette étoile est en danger, à la place du temps s’il y en a déjà deux, et s’en va ensuite ; jamais sur une route fermée', vues.join(' ') === 'temps,respect confort,respect confort,temps confort,temps temps confort,temps', vues);
const pressee = respOk => relu(par.taxi, { temps: 400, respTot: 1000, respOk }).details[2].valeur;
check('… et le bilan dit pourquoi elle est refusée', pressee(780) === '6\u00a0min\u00a040, limites 78\u00a0%' && pressee(900) === '6\u00a0min\u00a040', [pressee(780), pressee(900)]);

/* ============ justice et répliques ============ */
console.log('--- Une faute compte une fois, une phrase se dit une fois ---');
/* le slalom sans physique : la voiture va d’une porte à l’autre, au pas de trente centimètres ; « saute » : les portes qu’elle ne prend pas */
function slalom(saute) {
  const file = []; let g0 = null;
  const x = glisse(par.cones, { duree: 400, image: (g, v, t, dt) => {
    g0 = g; if (g.etape !== 1) { v.vitesse = t > 0.1 ? 1 : 0; return; }
    if (!file.length) {
      const l = par.cones.etapes[1].liste, z = g.zone, monde = (u, w) => ({ x: z.x + z.sx * u - z.sz * w, z: z.z + z.sz * u + z.sx * w });
      let d = { x: v.x, z: v.z };
      l.forEach((p, i) => { if (saute.includes(i)) return; const c = (z.cap + p.cap) * Math.PI / 180, m = monde(p.u, p.w); [-3, 2].forEach(k => { const f = { x: m.x + Math.sin(c) * k, z: m.z - Math.cos(c) * k }, L = Math.hypot(f.x - d.x, f.z - d.z), n = Math.max(1, Math.round(L / 0.3)); for (let j = 1; j <= n; j++) file.push([d.x + (f.x - d.x) * j / n, d.z + (f.z - d.z) * j / n, k < 0 ? null : z.cap + p.cap, i]); d = f; }); });
    }
    const f = file[0]; if (file.length > 1) file.shift();
    v.cap = f[2] === null ? Math.atan2(f[0] - v.x, -(f[1] - v.z)) * 180 / Math.PI : f[2]; v.x = f[0]; v.z = f[1]; v.vitesse = 9;
  } });
  return x;
}
/* les cônes : debout dès « Au signal… » ; à la seconde manche ce sont les mêmes, relevés, et chacun ne tombe qu’une fois */
const cones = g => g.objets.filter(o => o.genre === 'cone'), places = l => new Set(l.map(o => o.x.toFixed(2) + ' ' + o.z.toFixed(2))).size;
const signal = glisse(par.cones, { duree: 1 }).g, manche2 = slalom([]), c2 = cones(manche2.g);
check('slalom : quarante cônes debout dès « Au signal… », et les portes sur l’écran de bord', signal.etape === 0 && cones(signal).length === 40 && places(cones(signal)) === 40 && signal.portes.length === 20, [signal.etape, cones(signal).length, signal.portes && signal.portes.length]);
const touche = c2.find(o => !o.etat && !o.releve && Math.hypot(o.x - manche2.v.x, o.z - manche2.v.z) > 8), avantLui = manche2.g.compteurs.cones, couches = c2.filter(o => o.etat).length;
if (touche) { manche2.v.x = touche.x; manche2.v.z = touche.z; for (let k = 0; k < 5; k++) manche2.g.maj(manche2.v, null, 1 / 30); }
check('… les mêmes à la seconde manche, et un cône touché en compte un', manche2.g.etape === 2 && c2.length === 40 && places(c2) === 40 && touche && manche2.g.compteurs.cones === avantLui + 1 && c2.filter(o => o.etat).length === couches + 1, [manche2.g.etape, c2.length, places(c2), manche2.g.compteurs.cones - avantLui]);
const portes = x => x.ev.filter(e => e.t === 'porte' && x.ev.indexOf(e) < x.ev.findIndex(q => q.t === 'passage'));
const plein = portes(manche2), coupe = portes(slalom([10])), coupe2 = portes(slalom([10, 11]));
check('slalom : vingt portes prises, vingt portes comptées', plein.length === 20 && plein.every(e => e.ok), plein.map(e => e.i + (e.ok ? '' : '!')).join(' '));
check('slalom : une porte sautée au demi-tour en coûte une, et l’on continue', coupe.length === 20 && coupe.filter(e => !e.ok).map(e => e.i).join() === '10', coupe.map(e => e.i + (e.ok ? '' : '!')).join(' '));
check('slalom : deux portes sautées en coûtent deux, sans renvoi en arrière', coupe2.length === 20 && coupe2.filter(e => !e.ok).map(e => e.i).join() === '10,11', coupe2.map(e => e.i + (e.ok ? '' : '!')).join(' '));
/* la régularité : vingt secondes perdues au départ, puis la moyenne exacte jusqu’au bout */
const tenue = arret => { let t1 = null; const but = 26 / 3.6; return glisse(par.cap, { duree: 1400, image: (g, v, t, dt, s) => { if (g.etape === 0) { v.vitesse = 1; return; } if (t1 === null) t1 = t; avance(t - t1 < arret ? 0 : but, 1)(g, v, t, dt, s); if (t - t1 < arret) v.vitesse = 0; } }); };
const juste = tenue(0), tard = tenue(20);
check('régularité : à l’heure partout, moins de 3 s d’écart (' + juste.g.compteurs.reguler.toFixed(1) + ')', juste.g.compteurs.controles === 5 && juste.g.compteurs.reguler < 3, juste.g.compteurs);
check('régularité : vingt secondes de retard gardées jusqu’au bout comptent vingt secondes (' + tard.g.compteurs.reguler.toFixed(1) + '), pas cent', tard.g.compteurs.controles === 5 && tard.g.compteurs.reguler > 17 && tard.g.compteurs.reguler < 23, tard.g.compteurs);
/* ce qui se dit */
const dits = x => x.ev.filter(e => e.t === 'radio').map(e => e.txt), doubles = l => l.filter((x, i) => l.indexOf(x) !== i);
const file = glisse(par.guide, { duree: 700, image: avance(17) }), dg = dits(file);
check('Mamie Rose passée à 60 km/h : cinq vues manquées, chaque phrase dite une fois', file.g.compteurs.vus === 0 && dg.length >= 6 && !doubles(dg).length && dg.every(x => /\S/.test(x)), doubles(dg));
const bavard = Object.assign({}, par.tour, { propos: [{ f: 0.005, dit: 'Un.' }, { f: 0.006, dit: 'Deux.' }, { f: 0.012, dit: 'Trois.', qui: 'Suzanne' }] }), quand = [];
const cause = glisse(bavard, { duree: 120, image: avance(14) });
cause.ev.forEach(e => { if (e.t === 'radio' && /^(Un|Deux|Trois)\.$/.test(e.txt)) quand.push([e.txt, e.qui]); });
check('des propos en chemin : dans l’ordre, une fois chacun', quand.map(x => x[0]).join(' ') === 'Un. Deux. Trois.' && quand[2][1] === 'Suzanne' && quand[0][1] === 'Marcel', dits(cause));
check('des propos mal rangés sont refusés', MV.valider(Object.assign({}, bavard, { propos: [{ f: 0.5, dit: 'Un.' }, { f: 0.2, dit: 'Deux.' }] }), r).length > 0 && !MV.valider(bavard, r).length, MV.valider(bavard, r));
const presse = glisse(par.noces, { duree: 200, image: avance(22) }), dn = dits(presse);
check('un convoi semé se plaint, et ne se répète pas', dn.length > 1 && !doubles(dn).length, dn);
/* les missions longues dont la fiche ne porte rien : quelqu’un parle quand même en chemin, chaque phrase une fois */
const longues = ['taxi', 'glaces', 'noces', 'cap', 'goutte', 'dixsept', 'reserve'].map(id => {
  const m = par[id], fiche = JSON.stringify(m), x = glisse(m, { duree: 1100, image: (g, v, t, dt, s) => { if (g.q > g.parcours.long * 0.86) g.fini = g.fini || 'perdu'; avance(g.etape || !/attendre/.test(m.etapes[0].type) ? 11 : 0)(g, v, t, dt, s); } }), l = dits(x);
  return [id, l.filter(q => !fiche.includes(q)).length, doubles(l).length];
});
check('missions longues : une à trois phrases en chemin, jamais deux fois la même', longues.every(x => x[1] >= (x[0] === 'dixsept' ? 1 : x[0] === 'noces' ? 3 : 2) && !x[2]), longues);
/* reprise au dernier passage : la phrase de l’étape se dit une fois, pas deux */
const nav = glisse(par.bateau, { duree: 700, image: avance(11) }), nv = MV.creer({ mission: par.bateau, route: r, graine: 1, reprise: nav.g.passage() }); nv.reprendre(nav.v);
const redit = nv.evenements.filter(e => e.t === 'radio').map(e => e.txt); check('reprise au passage : ce qui se dit ne se dit qu’une fois', nav.g.passage() && redit.length > 0 && !doubles(redit).length, redit);
/* une heure limite se lit à l’envers : ce qu’il reste, et rien quand la mission n’en a pas */
const limite = par.bateau.limites[0].valeur, depart = /(\d+)\u00a0h\u00a0(\d+)/.exec(par.bateau.brief);
check('l’heure limite de la mission 24 : le temps qui reste (' + Math.round(nav.g.reste) + ' s)', Math.abs(nav.g.reste - (limite - nav.g.compteurs.temps)) < 0.5 && a.g.reste === undefined, [nav.g.reste, nav.g.compteurs.temps, a.g.reste]);
check('… et la pendule tombe juste sur l’heure annoncée', Math.abs(par.bateau.heure * 60 + limite / 60 - depart[1] * 60 - depart[2]) < 0.5, [par.bateau.heure, limite, depart[0]]);
/* en chrono, la carte compte les passages : l’heure est déjà dans la jauge */
const pass = []; glisse(par.dixsept, { duree: 420, image: (g, v, t, dt, s) => { if (g.etape === 1 && pass[pass.length - 1] !== g.detail) pass.push(g.detail); if (g.etape) avance(18)(g, v, t, dt, s); } });
check('dix-sept épingles : la carte compte les quatre passages', pass.filter(Boolean).slice(0, 5).join() === '0 sur 4,1 sur 4,2 sur 4,3 sur 4,4 sur 4', pass);
/* ceux qui accompagnent le joueur roulent encore à l’étape d’après et derrière le bilan : on les suit pendant dix secondes de plus, la voiture du joueur posée sur sa voie, puis arrêtée */
function accompagne(id, q0, vit, elan) {
  const m = par[id], P = MV.trajet(m, r), s = P.lire(q0, r.nouveau()), d = P.voie(q0, 0).d;
  const g = MV.creer({ mission: m, route: r, graine: 1, reprise: { mission: id, etape: 0, q: q0, x: s.x - s.tz * d, y: s.y, z: s.z + s.tx * d, cap: s.cap, carburant: 0.5, phares: 1, a: {} } });
  const v = C.creer(m.voiture, { x: s.x, y: s.y, z: s.z, cap: s.cap, vitesse: 0 }), dt = 1 / 30, L = { g, v, figes: 0, sauts: 0, partis: 0, depart: g.acteurs.filter(a => a.actif).length, comptes: '' }; let q = g.q, av = [], apres = 0;
  for (let t = 0; t < 400 && apres < 10; t += dt) {
    const fin = g.cible && g.cible.genre === 'arret' ? g.cible.q - 2.6 - q : 99, w = g.fini ? 0 : Math.min(vit, elan + 1.5 * t, Math.max(0, fin * 0.6)); q += w * dt; g.parcours.lire(q, s); const e = g.parcours.voie(q, 0).d;
    v.x = s.x - s.tz * e; v.y = s.y; v.z = s.z + s.tx * e; v.cap = s.cap; v.vitesse = w; v.evenements.length = 0; g.maj(v, null, dt); g.evenements.length = 0;
    if (g.fini) { if (!apres) L.comptes = JSON.stringify(g.compteurs); apres += dt; }
    const vus = g.acteurs.filter(a => a.actif);
    av.forEach(b => { const n = vus.includes(b.a), k = Math.hypot(b.a.x - b.x, b.a.z - b.z); if (!n) L.partis++; else if (k > b.a.v * dt * 2 + 0.3) L.sauts++; else if (b.a.v > 1 && k < b.a.v * dt * 0.3) L.figes++; });
    av = vus.map(a => ({ a, x: a.x, z: a.z }));
  }
  L.derriere = g.acteurs.filter(a => a.actif && a.q < g.q).map(a => g.q - a.q); L.devant = g.acteurs.filter(a => a.actif && a.q > g.q).map(a => a.q - g.q); L.arretes = g.acteurs.filter(a => a.actif).every(a => a.v < 0.2);
  return L;
}
const cortege = accompagne('noces', MV.trajet(par.noces, r).long - 420, 9, 1), cam = accompagne('cinema', 2500, 12.4, 12.4), cous = accompagne('cousin', 3900, 14, 1);
check('les mariés : quatre voitures derrière vous au départ comme à l’arrivée, arrêtées à la file, ni figées ni envolées', cortege.g.fini === 'gagne' && cortege.depart === 4 && cortege.derriere.length === 4 && Math.max(...cortege.derriere) < 45 && cortege.arretes && !cortege.figes && !cortege.sauts && !cortege.partis, cortege.derriere.concat(cortege.depart, cortege.figes, cortege.sauts, cortege.partis));
check('la voiture-caméra se range derrière vous et s’arrête', cam.g.fini === 'gagne' && cam.derriere.length === 1 && cam.derriere[0] < 15 && Math.abs(cam.g.acteurs[0].dv - cam.g.d) < 0.6 && cam.arretes && !cam.figes && !cam.sauts, [cam.derriere, cam.g.acteurs[0].dv, cam.g.d, cam.figes, cam.sauts]);
check('le cousin finit sa route et vous attend devant', cous.g.fini === 'gagne' && cous.devant.length === 1 && cous.devant[0] > 8 && cous.arretes && !cous.figes && !cous.sauts, [cous.devant, cous.figes, cous.sauts]);
check('une fois la mission finie, plus rien ne compte', [cortege, cam, cous].every(x => x.comptes === JSON.stringify(x.g.compteurs)));
check('au départ des noces, les quatre voitures sont déjà en place derrière vous', (g => g.acteurs.filter(a => a.actif && a.q < g.q).length === 4)(MV.creer({ mission: par.noces, route: r, graine: 1 })));
/* les mariés se trompent de rue : à deux fourches, le joueur prend l’autre ; le convoi le suit, sans sauter ni s’envoler */
const egare = n => {
  const m = par.noces, P = MV.trajet(m, r), C2 = P.codes, i = C2.findIndex(c => r.fin(c) === n), s = r.nouveau(); let c = r.sorties(n, C2[i]).filter(x => x.code !== C2[i + 1]).sort((x, y) => Math.abs(x.angle) - Math.abs(y.angle))[0].code, l = 0;
  const codes = C2.slice(0, i + 1); for (;;) { codes.push(c); l += r.troncon(c >> 1).long; if (l > 200) break; c = r.sorties(r.fin(c), c).sort((x, y) => Math.abs(x.angle) - Math.abs(y.angle))[0].code; }
  P.lire(0, s); const Q = r.parcours(codes, s.u, (c & 1) ? 0 : r.troncon(c >> 1).long), qf = Q.long - l, pose = q => { Q.lire(q, s); const d = Q.voie(q, 0).d; return { x: s.x - s.tz * d, y: s.y, z: s.z + s.tx * d, cap: s.cap }; };
  const g = MV.creer({ mission: m, route: r, graine: 1, reprise: Object.assign({ mission: 'noces', etape: 0, q: qf - 90, carburant: 0.5, phares: 1, a: {} }, pose(qf - 90)) }), v = C.creer(m.voiture, Object.assign({ vitesse: 0 }, pose(qf - 90))), dt = 1 / 30;
  let av = [], sauts = 0, partis = 0, routes = 0;
  for (let q = qf - 90; q < qf + 170; q += 8 * dt) {
    Object.assign(v, pose(q)); v.vitesse = 8; v.evenements.length = 0; g.maj(v, null, dt); g.evenements.forEach(x => { if (x.t === 'replanifie') routes++; }); g.evenements.length = 0;
    av.forEach(b => { if (!b.a.actif) partis++; else if (Math.hypot(b.a.x - b.x, b.a.z - b.z) > b.a.v * dt * 2 + 0.3) sauts++; }); av = g.acteurs.filter(a => a.actif).map(a => ({ a, x: a.x, z: a.z }));
  }
  return [routes, sauts, partis, av.length];
}, deroute = [egare(234), egare(229)];
check('le convoi suit même quand on se trompe de rue', deroute.every(x => x[0] > 0 && !x[1] && !x[2] && x[3] === 4), deroute);
/* un cycliste au bord : le joueur l’a doublé, chacune des quatre voitures s’en écarte aussi */
const frole = [6400, 7000, 7600].map(q0 => {
  const m = par.noces, P = MV.trajet(m, r), s = P.lire(q0 - 60, r.nouveau()), pose = q => { P.lire(q, s); const d = P.voie(q, 0).d; return { x: s.x - s.tz * d, y: s.y, z: s.z + s.tx * d, cap: s.cap }; };
  const g = MV.creer({ mission: m, route: r, graine: 1, reprise: Object.assign({ mission: 'noces', etape: 0, q: q0 - 60, carburant: 0.5, phares: 1, a: {} }, pose(q0 - 60)) }), v = C.creer(m.voiture, Object.assign({ vitesse: 0 }, pose(q0 - 60))), dt = 1 / 30;
  P.lire(q0, s); const bord = P.voie(q0, 0).d + 1.2, W = { actif: true, x: s.x - s.tz * bord, y: s.y, z: s.z + s.tx * bord, cap: s.cap, long: 1.75, large: 0.55 }, T = { cyclistes: [W], evenements: [] }; let mini = 9;
  for (let q = q0 - 60; q < q0 + 90; q += 7 * dt) { Object.assign(v, pose(q)); v.vitesse = 7; v.evenements.length = 0; g.maj(v, T, dt); g.evenements.length = 0; g.acteurs.forEach(a => { if (a.actif && Math.abs(a.q - q0) < (a.long + W.long) / 2) mini = Math.min(mini, bord - a.dv - (a.large + W.large) / 2); }); }
  return +mini.toFixed(2);
});
check('la noce s’écarte du cycliste que le joueur vient de doubler (' + frole.join(', ') + ' m)', frole.every(x => x > 0.4 && x < 3), frole);
/* une épingle à droite : l’autobus d’en face attend au plus serré, un cycliste est arrêté de l’autre côté de la rue ; la noce passe entre les deux, dans sa voie */
const epingle = (() => {
  const m = par.noces, P = MV.trajet(m, r), s = r.nouveau(), RD = Math.PI / 180, pose = (q, d) => { P.lire(q, s); return { x: s.x - s.tz * d, y: s.y, z: s.z + s.tx * d, cap: s.cap }; }, voie = q => P.voie(q, 0).d;
  const g = MV.creer({ mission: m, route: r, graine: 1, reprise: Object.assign({ mission: 'noces', etape: 0, q: 3350, carburant: 0.5, phares: 1, a: {} }, pose(3350, voie(3350))) }), v = C.creer(m.voiture, Object.assign({ vitesse: 0 }, pose(3350, voie(3350)))), dt = 1 / 30;
  const bus = Object.assign({ actif: true, long: 10.5, large: 2.5 }, pose(3416, -0.82)), velo = Object.assign({ actif: true, long: 1.75, large: 0.55 }, pose(3404, -5.4)); bus.cap = (bus.cap + 180) % 360;
  const coins = o => [-1, -0.5, 0, 0.5, 1].reduce((l, m2) => l.concat([-1, 1].map(n => [o.x + Math.sin(o.cap * RD) * o.long / 2 * m2 + Math.cos(o.cap * RD) * o.large / 2 * n, o.z - Math.cos(o.cap * RD) * o.long / 2 * m2 + Math.sin(o.cap * RD) * o.large / 2 * n])), []);
  const dedans = (o, p) => { const dx = p[0] - o.x, dz = p[1] - o.z, c = Math.cos(o.cap * RD), n = Math.sin(o.cap * RD); return Math.min(o.long / 2 - Math.abs(dx * n - dz * c), o.large / 2 - Math.abs(dx * c + dz * n)); };
  let fond = -9, gauche = 0;
  for (let q = 3350; q < 3480; q += 5 * dt) { Object.assign(v, pose(q, voie(q))); v.vitesse = 5; v.evenements.length = 0; g.maj(v, { cyclistes: [velo], autos: [bus], evenements: [] }, dt); g.evenements.length = 0;
    g.acteurs.forEach(a => { if (!a.actif || a.q < 3380 || a.q > 3440) return; gauche = Math.max(gauche, voie(a.q) - a.dv); coins(a).forEach(p => { fond = Math.max(fond, dedans(bus, p)); }); coins(bus).forEach(p => { fond = Math.max(fond, dedans(a, p)); }); }); }
  return [+(-fond).toFixed(2), +gauche.toFixed(2)];
})();
check('dans une épingle, la noce passe sans toucher l’autobus qui l’attend, et sans quitter sa voie pour un cycliste d’en face (' + epingle.join(' ; ') + ' m)', epingle[0] > 0.05 && epingle[1] < 0.5, epingle);
/* le bilan ne note que ce que la mission demande : pas de confort là où il n’en est jamais question */
check('le confort n’est au bilan que s’il est demandé', M.every(m => { const l = glisse(m, { duree: 0.2 }).g.bilan().details.map(d => d.txt).join(), dem = m.objectifs.some(o => (o.test.liste || [o.test]).some(t => t.type === 'confort')); return dem || l.indexOf('Confort') < 0; }));
/* le chargement est mieux calé en « Assistée » : le même virage lui coûte moins */
const secoue = assiste => { const x = glisse(par.oeufs, { duree: 5, image: (g, v, t, dt, s) => { avance(8)(g, v, t, dt, s); v.aides.assiste = assiste; v.alat = t > 1.5 ? 0.5 : 0; } }); return 100 - x.g.jauges.fragile; }, perdu = [secoue(true), secoue(false)];
check('œufs : le même virage appuyé coûte ' + perdu.map(x => x.toFixed(1)).join(' en « Assistée », ') + ' autrement', perdu[1] > 3 && Math.abs(perdu[0] / perdu[1] - 0.6) < 0.05, perdu);
/* l’allure de la voiture qui tient ses gaz : au pas devant les plots, et seulement là */
const allures = {}; glisse(par.rochers, { duree: 130, image: (g, v, t, dt, s) => { avance(6)(g, v, t, dt, s); const k = par.rochers.etapes[g.etape]; if (k) (allures[k.type] = allures[k.type] || []).push(g.allure); } });
allures.plots.shift();                                      // la première est encore celle de l’étape d’avant
check('arrêtée sur chaque plot sans jamais dépasser 18 km/h, libre ailleurs', Math.max(...allures.plots) <= 5 && Math.min(...allures.plots) < 0.1 && allures.plots.every(x => x > 0) && allures.rouler.every(x => !x), Object.keys(allures).map(k => [k, Math.min(...allures[k]), Math.max(...allures[k])]));

/* ============ joué pour de bon ============ */
console.log('--- Jouées par le conducteur automatique ---');
const cpu0 = process.cpuUsage().user;
[['cles', 'debutant', 'normal', 'normal', 1], ['marche', 'debutant', 'assiste', 'normal', 1], ['creneau', 'moyen', 'normal', 'normal', 2], ['gomme', 'moyen', 'normal', 'normal', 2], ['cones', 'bon', 'normal', 'or', 3],
  ['sprint', 'moyen', 'normal', 'normal', 2], ['reserve', 'moyen', 'normal', 'normal', 2]].forEach(x => {
  const b = J.joue(r, par[x[0]], { profil: x[1], niveau: x[2], style: x[3], graine: 3 }), n = b.bilan.etoiles.filter(Boolean).length;
  check(par[x[0]].nom + ' (' + x[1] + ', ' + x[2] + ') : ' + n + ' étoile' + (n > 1 ? 's' : '') + ' en ' + Math.round(b.bilan.temps) + ' s', b.bilan.issue === 'gagne' && b.bilan.etoiles[0] && n >= x[4] && b.bilan.score > 0, b.bilan);
});
/* « Je ne fais que tourner » : l’allure vient de la partie elle-même (js/sim/voiture-jeu.js), pas du conducteur */
const JP = require('./outils/joue-partie.js');
[['cles', 'enfant'], ['oeufs', 'enfant'], ['cones', 'enfant']].forEach(x => {
  const b = JP.joue(par[x[0]], { profil: x[1], niveau: 'assiste', autoGaz: true, graine: 3 }).b;
  check(par[x[0]].nom + ' (' + x[1] + ', assiste, sans pédales) : finie en ' + Math.round(b.temps) + ' s', b.issue === 'gagne' && b.etoiles[0], b);
});
console.log('  (processeur : ' + ((process.cpuUsage().user - cpu0) / 1e6).toFixed(1) + ' s)');
console.log(failures ? failures + ' échec(s)' : 'Tout est bon.');
process.exit(failures ? 1 : 0);
