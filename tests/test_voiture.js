/*
 * Corniche, hors de l’écran 3D : module du registre, progression, chapitres, textes, menu, raccordements.
 * Les règles des missions ont leur propre test : tests/test_voiture_missions.js ; les routes, tests/test_voiture_route.js ; la conduite, tests/test_voiture_conduite.js.
 *
 *   node tests/test_voiture.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let failures = 0;
function check(nom, ok, extra) {
  if (ok) console.log('  OK  ' + nom);
  else { failures++; console.log('  FAIL ' + nom + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 700) : '')); }
}
const boite = {};
global.localStorage = { getItem: k => (k in boite ? boite[k] : null), setItem: (k, v) => { boite[k] = String(v); }, removeItem: k => { delete boite[k]; } };
require(path.join(ROOT, 'js/games/registry.js'));
const GG = global.GG || globalThis.GG;
if (!GG.esc) GG.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const MV = require(path.join(ROOT, 'js/sim/voiture-missions.js'));
const mod = require(path.join(ROOT, 'js/games/voiture.js'));
const M = mod.MISSIONS, lit = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* ============ module du registre ============ */
console.log('--- Module du registre ---');
check('inscrit au registre', GG.byId.voiture === mod && mod.id === 'voiture' && mod.nom === 'Corniche' && mod.max === 1);
let st = mod.create(['Camille']);
check('une partie neuve : ni finie, ni à reprendre, ni bilan', !mod.over(st) && !mod.aReprendre(st) && mod.bilan(st) === null && mod.scoreOf(st, 0) === 0);
check('action inconnue refusée', !mod.apply(st, 0, { type: 'tricher' }).ok && !mod.apply(st, 0, null).ok);
check('résultat absurde refusé', !mod.apply(st, 0, { type: 'fin', issue: 'champion', mission: 'cles' }).ok && !mod.apply(st, 0, { type: 'fin', issue: 'gagne', mission: 'circuit' }).ok && !mod.apply(st, 0, { type: 'fin', issue: 'gagne', jour: 'demain' }).ok);
check('mission gagnée acceptée', mod.apply(st, 0, { type: 'fin', issue: 'gagne', mission: 'cles', etoiles: [true, false, true], score: 734.6, temps: 201.27, km: 2.4, cartes: ['bv-darse', 'inconnue'], details: [{ txt: '<b>', valeur: 12, ok: 1 }] }).ok);
let d = st.dernier;
check('résultat nettoyé', d.score === 735 && d.temps === 201.3 && d.etoiles.join() === 'true,false,true' && d.details[0].valeur === '12' && d.gagnees === 2 && d.neuves === 1, d);
check('bilan pour les statistiques', mod.bilan(st).issue === 'gagne' && /\S/.test(mod.bilan(st).id) && mod.gagnants(st).join() === '0');
const id1 = mod.bilan(st).id;
mod.apply(st, 0, { type: 'fin', issue: 'gagne', mission: 'cles', etoiles: [true, true, false], score: 500, temps: 250, realiste: true, km: 2.4 });
let p = JSON.parse(boite['gg-voiture']);
check('étoiles cumulées d’un essai à l’autre, meilleur score et meilleur temps gardés', p.m.cles.e.join() === '1,1,1' && p.m.cles.s === 735 && p.m.cles.t === 201.3 && p.m.cles.r === 1 && p.m.cles.n === 2 && p.km === 4.8 && p.cartes.join() === 'bv-darse', p.m.cles);
check('chaque trajet a son propre bilan', mod.bilan(st).id !== id1);
mod.apply(st, 0, { type: 'fin', issue: 'perdu', mission: 'marche', etoiles: [true, true, true], temps: 90, cause: 'x'.repeat(999) });
p = JSON.parse(boite['gg-voiture']);
check('une mission perdue ne donne pas d’étoile', p.m.marche.e.join() === '0,0,0' && p.m.marche.f === 1 && mod.bilan(st).issue === 'perdu' && st.dernier.cause.length === 240);
mod.apply(st, 0, { type: 'fin', issue: 'quitte', mission: 'marche' });
check('un trajet quitté ne compte pas dans les statistiques', mod.bilan(st) === null && mod.gagnants(st) === undefined);
check('balade acceptée, sans étoile', mod.apply(st, 0, { type: 'fin', issue: 'quitte', libre: true, etoiles: [1, 1, 1], km: 12, vus: { v: 3, l: [1, 2, 5], km: 1.2 } }).ok && mod.scoreOf(st, 0) === 3 && JSON.parse(boite['gg-voiture']).vus.l.length === 3);
check('état copiable (JSON) et résumé lisible', JSON.stringify(mod.redact(st)).length < 4000 && /étoiles sur 78/.test(mod.summary(st)));

/* ============ progression ============ */
console.log('--- Progression ---');
const sale = mod._assainit({
  m: { cles: { e: [5, null, 'x'], s: -4, t: 'zz', n: 1e99 }, circuit: { e: [1, 1, 1] } }, reglages: { qualite: 'ultra', calme: 'oui', sensibilite: 9, niveau: 'champion', autoGaz: true }, libre: { voiture: 'fusee', lieu: 'paris', ciel: 'grele' },
  garage: { nacre: { teinte: 99, collant: 'flammes' } }, cartes: 'toutes', km: 'loin', vus: { v: 1, l: [1, -3, 2.5, 'a', 7], km: 3 }, jour: { date: 'hier', e: 3 }, reprise: { mission: 'circuit' }, reprises: { circuit: { mission: 'circuit' }, marche: 'x', tour: { mission: 'cles', voiture: 'fusee', etape: 2 } }, tour: { m: 'cles', n: ['seul'] }
});
check('progression abîmée remise d’aplomb', sale.m.cles.e.join() === '1,0,1' && sale.m.cles.s === 0 && !sale.m.circuit && sale.reglages.qualite === 'auto' && sale.reglages.calme === false && sale.reglages.niveau === 'assiste' && sale.reglages.autoGaz === true &&
  sale.libre.voiture === 'pitchoun' && sale.libre.lieu === 'eze-village' && sale.garage.nacre.teinte === 4 && sale.garage.nacre.collant === '' && sale.cartes.length === 0 && sale.km === 0 && sale.vus.l.join() === '1,7' && sale.jour.date === '' && JSON.stringify(sale.reprises) === '{"tour":{"mission":"tour","etape":2}}' && sale.tour === null, sale);
[null, 0, 'x', [], { m: [] }, { m: { cles: 4 }, reglages: 3, garage: null, vus: { l: 5 } }].forEach((x, i) => { let ok = true; try { mod._html({ progres: x }); } catch (e) { ok = e.message; } check('le menu s’affiche avec une progression illisible (' + i + ')', ok === true, ok); });
check('une progression relue ne change plus', JSON.stringify(mod._assainit(JSON.parse(JSON.stringify(sale)))) === JSON.stringify(sale));
const J = (q, jour, e, issue) => mod._fusionne(q, mod._resultat({ issue: issue || 'gagne', jour: jour, etoiles: e, score: 100 }));
let q = mod._vide();
J(q, '2026-12-23', [1, 0, 0]); J(q, '2026-12-23', [1, 1, 0]);
check('défi du jour : étoiles cumulées dans la journée, un jour de série', q.jour.e.join() === '1,1,0' && q.jour.serie === 1);
J(q, '2026-12-24', [1, 0, 0]); J(q, '2026-12-25', [1, 0, 0]);
check('trois jours de suite', q.jour.serie === 3 && q.jour.e.join() === '1,0,0');
J(q, '2026-12-26', [0, 0, 0], 'perdu'); check('un échec ne casse pas la série du jour même', q.jour.serie === 3 && q.jour.dernier === '2026-12-25');
J(q, '2026-12-28', [1, 0, 0]); check('un jour manqué : on repart à un', q.jour.serie === 1);
{ const vraie = global.Date; global.Date = class extends vraie { constructor(...a) { if (a.length) super(...a); else super(2026, 11, 24, 0, 20); } };   /* vingt minutes après minuit */
  try { q = mod._vide(); J(q, '2026-12-23', [1, 0, 0]); J(q, '2026-12-24', [1, 1, 0]); J(q, '2026-12-23', [1, 1, 1]); } finally { global.Date = vraie; }
  check('le défi d’hier, fini après celui d’aujourd’hui, n’efface ni ses étoiles ni la série', q.jour.date === '2026-12-24' && q.jour.e.join() === '1,1,0' && q.jour.serie === 2, q.jour); }
q = mod._assainit({ reprise: { mission: 'tour', etape: 2 }, reprises: { taxi: { mission: 'taxi', etape: 1, voiture: 'nacre' } } });
check('deux missions laissées en route : chacune garde sa place, et sa voiture', q.reprises.tour.etape === 2 && q.reprises.taxi.voiture === 'nacre' && !('reprise' in q), q.reprises);
mod._fusionne(q, mod._resultat({ issue: 'gagne', mission: 'cles', etoiles: [1, 0, 0] })); mod._fusionne(q, mod._resultat({ issue: 'perdu', mission: 'taxi' })); mod._fusionne(q, mod._resultat({ issue: 'quitte', mission: 'taxi' }));
check('ni une autre mission gagnée, ni un essai perdu ou quitté n’y touchent', !!q.reprises.tour && !!q.reprises.taxi);
mod._fusionne(q, mod._resultat({ issue: 'gagne', mission: 'tour', etoiles: [1, 0, 0] })); check('la place s’efface quand la mission est finie, et elle seule', !q.reprises.tour && !!q.reprises.taxi);
check('la fiche propose de reprendre ; repartir du début demande confirmation', /Reprendre là où vous étiez/.test(mod._html({ progres: q, vue: 'fiche', mission: M[5] })) && !/tout début/.test(mod._html({ progres: q, vue: 'fiche', mission: M[5] })) &&
  /Oui, du tout début/.test(mod._html({ progres: q, vue: 'fiche', mission: M[5], repart: true })) && !/Reprendre là/.test(mod._html({ progres: q, vue: 'fiche', mission: M[0] })));

/* le téléphone refuse d’écrire : on joue quand même, et on le dit */
{
  const ecrit = localStorage.setItem, s = mod.create(['a']); boite['gg-voiture'] = JSON.stringify({ m: { cles: { e: [1, 0, 0], s: 10, t: 9, r: 0, n: 1 } } });
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  mod.apply(s, 0, { type: 'fin', issue: 'gagne', mission: 'cles', etoiles: [1, 1, 0], score: 50, temps: 80 }); mod.apply(s, 0, { type: 'fin', issue: 'gagne', mission: 'marche', etoiles: [1, 0, 0], score: 50, temps: 80 });
  check('mémoire pleine : les étoiles de la séance se cumulent quand même', s.dernier.gagnees === 1 && mod.scoreOf(s, 0) === 3 && JSON.parse(boite['gg-voiture']).m.cles.s === 10, mod.scoreOf(s, 0));
  check('et le menu prévient', /role="alert">Ce téléphone refuse d’enregistrer/.test(mod._html({ progres: {} })));
  localStorage.setItem = ecrit; mod.apply(s, 0, { type: 'fin', issue: 'gagne', mission: 'creneau', etoiles: [1, 0, 0], score: 50, temps: 80 });
  p = JSON.parse(boite['gg-voiture']); check('dès que la place revient, tout est écrit et l’avis s’en va', p.m.cles.e.join() === '1,1,0' && !!p.m.marche && !!p.m.creneau && !/refuse d’enregistrer/.test(mod._html({ progres: {} })), p.m);
}

/* « Le vrai » ciel : ce que la partie reçoit est bien le relevé */
{
  const l = { libre: { ciel: 'vrai', heure: '9.5', lieu: 'monaco' } }, sans = mod._balade(l), avec = mod._balade(l, { nom: 'Pluie', nuages: 0.95, base: 600, visibilite: 7000, vent: { de: 90, force: 6, rafales: 0 }, pluie: 0.4, houle: 0.4, temperature: 11.4, orage: 0, releve: '9\u00a0h\u00a015', source: 'Météo\u00a0: Open-Meteo.com (CC BY 4.0)', etat: 'direct' });
  check('balade sous « Le vrai » ciel : la partie reçoit le temps relevé', sans.vraiTemps && sans.meteo.pluie === 0 && avec.vraiTemps && avec.meteo.pluie === 0.4 && avec.meteo.visibilite === 7000 && avec.mouille === 1, avec.meteo);
  check('et le menu l’affiche avec sa source', /À Nice\u00a0: pluie, 11\u00a0°C, relevé de 9\u00a0h\u00a015\. Météo\u00a0: Open-Meteo\.com \(CC BY 4\.0\)/.test(mod._html({ progres: l, onglet: 'libre' })));
  const orage = mod._balade(l, { nom: 'Orage', nuages: 0.8, base: 900, visibilite: 9000, vent: { de: 90, force: 6, rafales: 5 }, pluie: 0.1, houle: 0.4, temperature: 11, orage: 0.7 }); check('un orage relevé tonne pour de bon', orage.meteo.type === 'orage' && orage.meteo.pluie >= 0.6);
  mod._balade({});
}

/* ============ chapitres ============ */
console.log('--- Chapitres, voitures et étoiles ---');
const ouvertes = r => { const o = mod._chapitresOuverts(r); return M.filter(m => o[m.chapitre]); };
let vide = mod._vide();
check('au départ : le premier chapitre, trois missions', ouvertes(vide).length === 3 && mod._suggestion(vide).id === 'cles');
let coince = 0, graine = 7, sansVoiture = 0;
const hasard = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
for (let k = 0; k < 400; k++) { // des conducteurs au hasard : une étoile ou plus, dans le désordre
  const r = mod._vide(), chance = hasard();
  for (let n = 0; n < 26; n++) {
    const reste = ouvertes(r).filter(m => !(r.m[m.id] && r.m[m.id].e[0]));
    if (!reste.length) { coince++; break; }
    const m = reste[Math.floor(hasard() * reste.length)];
    r.m[m.id] = { e: [1, hasard() < chance ? 1 : 0, hasard() < chance * 0.5 ? 1 : 0], s: 1, t: 1, r: 0, n: 1, f: 0 };
  }
}
check('jamais bloqué, même avec une seule étoile partout', coince === 0, coince);
const plein = mod._vide(); M.forEach(m => { plein.m[m.id] = { e: [1, 1, 1], s: 999, t: 60, r: 1, n: 3, f: 0 }; });
check('tout gagné : 78 étoiles, cinq teintes, cinq voitures', M.length === 26 && mod._teintesOuvertes(plein) === 5 && Object.keys(mod.VOITURES).every(v => mod._voitureOuverte(plein, v)) && mod._teintesOuvertes(vide) === 2);
const cles = mod._vide(); cles.reglages.cles = true;
check('« Toutes les clés » ouvre chapitres et voitures', ouvertes(cles).length === 26 && Object.keys(mod.VOITURES).every(v => mod._voitureOuverte(cles, v)));
check('seuils croissants, atteignables', mod.CHAPITRES.every((c, i, l) => { const avant = M.filter(m => l.slice(0, i).some(x => x.id === m.chapitre)).length * 3; return c.seuil <= avant && (!i || c.seuil > l[i - 1].seuil); }));
check('numéros de 1 à 26, identifiants uniques', M.every((m, i) => m.n === i + 1) && new Set(M.map(m => m.id)).size === 26);

/* ============ textes ============ */
console.log('--- Textes ---');
const textes = [];
(function ramasse(o, c) { if (typeof o === 'string') { if (!/^(img|carte|d|c)$/.test(c)) textes.push(o); } else if (o && typeof o === 'object') Object.keys(o).forEach(k => ramasse(o[k], k)); })([M, mod.CHAPITRES, mod.VOITURES, mod.LIEUX, mod.CIELS, mod.BELVEDERES.map(b => b.filter(x => typeof x === 'string')), mod.regles, mod.desc]);
for (let k = 0, t = Date.UTC(2026, 11, 1); k < 60; k++) { const j = MV.duJour(new Date(t + k * 864e5).toISOString().slice(0, 10)); textes.push(j.nom, j.brief, j.fin, ...j.etapes.map(e => e.txt), ...j.objectifs.map(o => o.txt)); }
const pages = [];
const nu = h => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, '\n').replace(/&#39;/g, '\'').replace(/&amp;/g, '&');
[vide, plein, cles, mod._vide()].forEach((r, i) => {
  if (i === 3) { r.m.cles = { e: [1, 0, 0], s: 1, t: 1, r: 0, n: 1, f: 0 }; r.m.marche = { e: [0, 0, 0], s: 0, t: 0, r: 0, n: 2, f: 2 }; r.reglages.niveau = 'normal'; r.reprises = { marche: { mission: 'marche' } }; }
  ['missions', 'libre', 'garage', 'reglages'].forEach(o => pages.push(['onglet ' + o + ' ' + i, mod._html({ progres: r, onglet: o })]));
  M.forEach(m => pages.push(['fiche ' + m.id + ' ' + i, mod._html({ progres: r, vue: 'fiche', mission: m })]));
  mod.CHAPITRES.forEach(c => pages.push(['chapitre ' + c.id, mod._html({ progres: r, chapitre: c.id })]));
});
[['gagne', [1, 1, 1]], ['gagne', [1, 0, 0]], ['perdu', [0, 0, 0]]].forEach(x => { const s = mod.create(['a']); boite['gg-voiture'] = '{}'; mod.apply(s, 0, { type: 'fin', issue: x[0], mission: 'cles', etoiles: x[1], score: 1234, temps: 98, km: 2.1, cause: x[0] === 'perdu' ? 'La batterie est à plat.' : '', details: M[0].objectifs.map((o, i) => ({ txt: o.txt, valeur: '0,8\u00a0m', ok: !!x[1][i] })) }); pages.push(['bilan ' + x, mod._html({ vue: 'bilan', mission: M[0], dernier: s.dernier })]); });
require(path.join(ROOT, 'js/sim/charge.js'));
{ const etat = (f, m, s) => ({ secteurs: { faits: f, total: 19 }, octets: 16.2e6, manquants: m, socle: { octets: 7.6e6, manquants: s }, complet: !m && !s, texte: m || s ? 'Hors ligne\u00a0: ' + f + ' secteurs sur 19' : 'Toute la côte est sur ce téléphone.' });
  [[0, 16.2e6, 7.6e6], [4, 9e6, 0], [19, 0, 0]].forEach((e, i) => [false, true].forEach(l => { const r = mod._vide(); r.reglages.qualite = 'haute'; r.reglages.cote = l; pages.push(['hors ligne ' + i + l, mod._html({ progres: r, onglet: 'reglages', etat: etat(...e), libere: l })]); }));
  [[{ manquants: 12.3e6, suite: 13e6, enRoute: 1.6e6 }], [{ manquants: 1.2e6, suite: 0, enRoute: 0 }], [null, 'tour', { tour: 8.4e6 }], [null, 'cles'], [{ manquants: 12.3e6, suite: 13e6, enRoute: 1.6e6, musique: 1392498 }]].forEach((x, i) => pages.push(['avant de partir ' + i, mod._html({ vue: 'prep', mission: M[25], poids: x[0], pret: x[1], loin: x[2] })]));
  pages.push(['avant la balade', mod._html({ vue: 'prep', mission: { libre: true, depart: { lieu: 'monaco' }, voiture: 'pitchoun' }, poids: { manquants: 9e6, suite: 13e6, enRoute: 2.4e6, musique: 2777670 } })]);
  pages.push(['repartir', mod._html({ vue: 'fiche', mission: M[25], progres: { reprises: { tour: { mission: 'tour' } } }, repart: true, prets: { 'tour-pitchoun': 0 }, loin: { 'tour-pitchoun': 8.4e6 } })]);
  const h = n => nu(pages.find(x => x[0] === n)[1]);
  check('« Tout garder » annonce aussi le socle commun', /Tout garder hors ligne \(24\u00a0Mo\)/.test(h('hors ligne 0false')) && !/Libérer/.test(h('hors ligne 0false')) && /Libérer la place \(7,2\u00a0Mo\)/.test(h('hors ligne 1false')) && !/Tout garder/.test(h('hors ligne 2false')), h('hors ligne 0false').slice(-900));
  check('« Avant de partir » : le poids, les alentours, le forfait, et le reste de la côte seulement si on le veut', /12\u00a0Mo/.test(h('avant de partir 0')) && /alentours \(1,6\u00a0Mo\)/.test(h('avant de partir 0')) && /forfait/.test(h('avant de partir 0')) && /11\u00a0Mo de plus/.test(h('avant de partir 0')) && !/de plus/.test(h('avant de partir 1')));
  check('la musique du menu est annoncée quand elle manque, et le bouton dit le total ; sinon rien n’en est dit', /12\u00a0Mo\s+à télécharger, une seule fois, et 1,4\u00a0Mo de musique\./.test(h('avant de partir 4')) && /Télécharger \(14\u00a0Mo\)/.test(h('avant de partir 4')) && /Télécharger \(12\u00a0Mo\)/.test(h('avant de partir 0')) && !/musique/.test(h('avant de partir 0')) && /et 2,8\u00a0Mo de musique/.test(h('avant la balade')), h('avant de partir 4').slice(0, 500));
  check('en balade, les alentours sont ceux du départ : la suite dépend de la route choisie', /alentours du départ \(2,4\u00a0Mo\) suivent pendant que vous roulez, puis la route où vous irez\./.test(h('avant la balade')));
  check('un long trajet ne se dit pas prêt sans réseau tant que la fin manque', /gardez du réseau/.test(h('avant de partir 2')) && /même sans Internet/.test(h('avant de partir 3')) && /La suite \(8,4\u00a0Mo\) arrive en roulant/.test(h('repartir')));
}
check('toutes les pages du menu se construisent (' + pages.length + ')', pages.every(x => x[1].length > 200), pages.filter(x => x[1].length <= 200).map(x => x[0]));
const trous = pages.filter(x => /undefined|NaN|\[object|null</.test(x[1].replace(/<path[^>]*>/g, ''))); check('aucun trou dans les pages', !trous.length, trous.map(x => x[0]).slice(0, 5));
const lignes = textes.concat(...pages.map(x => nu(x[1]).split('\n'))).map(t => t.trim()).filter(t => /[a-zà-ü]/i.test(t));
const moches = lignes.filter(t => /'/.test(t) || /[^\u00a0\u202f\s\d]? [;:!?»%€]/.test(t) || /[a-zé)][;:!?»]/.test(t.replace(/\d+:\d+/g, '')) || /« /.test(t) || /\d (km|m|s|min|kWh|kg|ch|h|Mo)(?![a-zà-ü])/.test(t) || / {2}|\.\.\./.test(t));
check('apostrophes typographiques, espaces insécables (' + lignes.length + ' lignes)', !moches.length, Array.from(new Set(moches)).slice(0, 12));
const tu = lignes.filter(t => /(^|[\s«])(tu|ton|ta|tes|toi|t’es|t’as)[\s,.!?]/i.test(t.replace(/\u00a0/g, ' '))); check('vouvoiement partout', !tu.length, tu.slice(0, 5));
const mots = /\b(formule 1|grand prix|circuit|rallye|ferrari|porsche|renault|peugeot|citro[eë]n|fiat|tesla|mercedes|bmw|audi|alpine|bugatti|total|carrefour|james bond|gta|asphalt|gran turismo|forza)\b/i;
check('aucune marque, aucun circuit', !lignes.some(t => mots.test(t)), lignes.filter(t => mots.test(t)).slice(0, 5));
const code = lit('js/games/voiture.js') + lit('js/sim/voiture-missions.js') + lit('css/games/voiture.css');
check('ES5, pas de nom d’outil', !/=>|`|\blet\s|\bconst\s/.test(code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')) && !/claude|opus|sonnet|gpt|gemini/i.test(code));
check('prénoms échappés', !/<img/.test(mod._html({ vue: 'tour', mission: M[0], progres: { tour: { m: 'cles', n: ['<img src=x>', 'Zoé'], r: [null, null] } } })));

/* la tuile de l’accueil : une photo du jeu, légère, gardée hors ligne avec l’appli */
const tuile = 'img/voiture-tuile.webp', pese = fs.existsSync(path.join(ROOT, tuile)) ? fs.statSync(path.join(ROOT, tuile)).size : 0;
check('la photo de la tuile (' + Math.round(pese / 1024) + ' Ko) : là, 60 Ko au plus, citée par la feuille de style et gardée hors ligne', pese > 2000 && pese <= 60 * 1024 && lit('css/games/voiture.css').indexOf('url(../../' + tuile + ')') !== -1 && lit('sw.js').indexOf("'" + tuile + "'") !== -1, pese);

/* ============ les autocollants ============ */
console.log('--- Autocollants ---');
{ const ids = mod.CHAPITRES.map(c => c.id), garage = (r, auto) => mod._html({ progres: r, onglet: 'garage', auto: auto || 'pitchoun' }), bouton = (h, v) => (h.match(/<button[^>]*data-a="collant"[^>]*>/g) || []).find(b => b.includes('data-v="' + v + '"')) || '', fois = (h, c) => h.split('d="' + mod.DESSINS[c][1].split('|')[1] + '"').length - 1;
  const couche = /^(#[0-9a-f]{3}|#[0-9a-f]{6})?\|M[-\d., a-zA-Z]+(\|(#[0-9a-f]{3}|#[0-9a-f]{6})?\|\d*(\|-?\d+)?)?$/, faux = ids.filter(c => !(mod.DESSINS[c] || []).length || !/^#/.test(mod.DESSINS[c][0]) || mod.DESSINS[c].some(x => !couche.test(x)));
  check('six dessins, un par chapitre, en couches que le menu et la 3D savent peindre', !faux.length && Object.keys(mod.DESSINS).length === 6 && new Set(ids.map(c => mod.DESSINS[c].join())).size === 6, faux);
  const un = mod._vide(); M.filter(m => m.chapitre === 'carte').forEach(m => { un.m[m.id] = { e: [1, 1, 1], s: 1, t: 1, r: 0, n: 1, f: 0 }; }); un.garage.pitchoun.collant = 'carte'; un.garage.nacre.collant = 'voyage';
  const rien = garage(vide), tout = garage(plein), le = garage(un), nacre = garage(un, 'nacre'), presque = JSON.parse(JSON.stringify(un)); presque.m[M.find(m => m.chapitre === 'carte').id].e[2] = 0;
  check('sans étoile : les six se voient, grisés, « Aucun » est choisi, et la page dit comment les gagner', ids.every(c => /aria-disabled="true"/.test(bouton(rien, c)) && fois(rien, c) === 1) && /class="on"/.test(bouton(rien, '')) && /Un chapitre terminé à trois étoiles partout offre une teinte et son autocollant\./.test(rien));
  check('un chapitre plein donne le sien, et lui seul ; une étoile en moins, et il n’est plus gagné', ids.every(c => /aria-disabled/.test(bouton(le, c)) === (c !== 'carte') && !/aria-disabled/.test(bouton(tout, c))) && /aria-disabled/.test(bouton(garage(presque), 'carte')) && fois(garage(presque), 'carte') === 1);
  const der = M.find(m => m.chapitre === 'carte').id, fini = e => mod._fusionne(presque, mod._resultat({ issue: 'gagne', mission: der, etoiles: e })).plein, l = [fini([1, 1, 0]), fini([1, 0, 1]), fini([1, 1, 1])];
  check('… la dernière étoile du chapitre le fait annoncer au bilan ; une fois, pas à chaque partie d’après', l.join() === 'false,true,false', l);
  check('choisi, il est sur la portière, en grand et dans la rangée ; un autre, pas gagné, n’y monte pas', /class="on"/.test(bouton(le, 'carte')) && fois(le, 'carte') === 3 && fois(nacre, 'voyage') === 1 && /class="on"/.test(bouton(nacre, '')), [fois(le, 'carte'), fois(nacre, 'voyage')]);
  check('« Toutes les clés » les donne tous', ids.every(c => !/aria-disabled/.test(bouton(garage(cles), c))));
  check('la partie reçoit la teinte, l’autocollant et son dessin, et la voiture le porte', /garage: \{ teinte: teinteDe\(V\.prog, id\), collant: collantDe\(V\.prog, id\), dessin: DESSINS\[collantDe\(V\.prog, id\)\] \}/.test(lit('js/games/voiture.js')) && /a\.collant\(o\.garage && o\.garage\.dessin\)/.test(lit('js/sim/voiture-jeu.js'))); }

/* ============ une nouvelle version de l’appli, pendant que l’on est dans le menu (GG.recharger, js/app.js) ============ */
{ const s = {}, v = mod._vue(), tour = { m: 'taxi', n: ['Camille', 'Zoé'], r: [null, null] }; global.sessionStorage = { getItem: k => (k in s ? s[k] : null), setItem: (k, x) => { s[k] = String(x); }, removeItem: k => { delete s[k]; } };
  const passe = (o, progres) => { mod._html(Object.assign({ progres: progres || {} }, o)); mod.avantRecharge(); mod._html({ progres: progres || {} }); mod._retrouve(); return [v.vue, v.onglet, v.mission ? v.mission.id + '/' + v.chapitre : ''].join(); };
  const taxi = M.find(m => m.id === 'taxi'), vus = [passe({ vue: 'fiche', mission: taxi }), passe({ vue: 'prep', mission: taxi }), passe({ vue: 'tour', mission: taxi }, { tour: tour }), passe({ onglet: 'libre' }), passe({ vue: 'prep', onglet: 'libre', mission: { libre: true, depart: {} } }), passe({ onglet: 'reglages' })];
  check('rechargée pour changer de version, l’appli revient au même endroit', vus.join(' ') === 'fiche,missions,taxi/services fiche,missions,taxi/services tour,missions, accueil,libre, accueil,libre, accueil,reglages,' && !Object.keys(s).length, vus);
  s['gg-voiture-ou'] = '{abîmé'; mod._html({ progres: {} }); mod._retrouve(); const a = v.vue; s['gg-voiture-ou'] = JSON.stringify({ m: 'circuit', t: 1, o: 'casino' }); mod._retrouve(); check('un repère illisible : la carte', a === 'accueil' && v.vue === 'accueil' && v.onglet === 'missions');
  delete global.sessionStorage; mod._retrouve(); check('sans mémoire de séance, rien ne casse', v.vue === 'accueil');
  const appels = (lit('js/games/voiture.js') + lit('js/sim/voiture-charge.js')).match(/\.scripts\(.*/g); check('les morceaux du jeu sont demandés au nom de ce menu : jamais de rechargement sous les doigts d’un joueur parti ailleurs', appels.length === 2 && appels.every(x => /, 'voiture'\)/.test(x)), appels); }

/* ============ raccordements et fichiers ============ */
console.log('--- Raccordements ---');
const page = lit('index.html'), app = lit('js/app.js');
check('index.html : feuille et module', page.includes('css/games/voiture.css') && page.includes('js/games/voiture.js') && page.indexOf('js/games/avion.js') < page.indexOf('js/games/voiture.js'));
{ const css = lit('css/games/voiture.css').replace(/\/\*[\s\S]*?\*\//g, ''), regles = css.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '').match(/[^{}]+\{[^{}]*\}/g).map(x => x.trim()), vus = {}, doubles = [];
  regles.forEach(x => { if (vus[x]) doubles.push(x.slice(0, 80)); vus[x] = 1; });
  check('voiture.css : accolades fermées, aucune règle recopiée deux fois', css.split('{').length === css.split('}').length && !doubles.length, doubles.slice(0, 4)); }
check('quitter le menu ne parle pas de partie perdue quand rien n’est à reprendre', /if \(rienAReprendre\(\)\) \{ quitToHome\(\); return; \}\s*askConfirm\('Quitter la partie'/.test(app));
check('crédits de l’appli : l’IGN pour les deux simulateurs', /Ciel d’Azur, en avion, et Corniche, en voiture\u00a0: photos aériennes, relief, bâtiments et routes de l’IGN/.test(page) && /données téléchargées en décembre 2026/.test(nu(mod._html({ onglet: 'reglages' }))) && /Open-Meteo\.com/.test(mod._html({ onglet: 'reglages' })));
check('rayon Simulation : l’avion, puis la voiture', /'avion', 'voiture'/.test(app));
const idx = JSON.parse(lit('data/corniche/corniche.json')); let poids = 0;
(function pese(dir) { fs.readdirSync(dir, { withFileTypes: true }).forEach(f => { const c = path.join(dir, f.name); if (f.isDirectory()) pese(c); else poids += fs.statSync(c).size; }); })(path.join(ROOT, 'data/corniche'));
check('data/corniche sous 25 Mo (' + (poids / 1048576).toFixed(1) + ' Mo)', poids <= 25 * 1048576);
const RT = require(path.join(ROOT, 'js/sim/voiture-route.js')), O = require(path.join(ROOT, 'js/sim/outils.js')), b0 = fs.readFileSync(path.join(ROOT, 'data/corniche/reseau.bin'));
const r = RT.creer(O.lirePaquet(b0.buffer.slice(b0.byteOffset, b0.byteOffset + b0.byteLength)), idx), depl = [];
M.forEach(m => { const T = MV.trajet(m, r); if (!T) return; const e = r.lire(T.liste ? T.liste[0] : 0, 0, r.nouveau()); const s = T.lire(0, r.nouveau()); if (!(Math.hypot(s.x - m.carte.x, s.z - m.carte.z) < 30000) || !e) depl.push(m.id); });
check('chaque mission a sa place sur la carte', M.every(m => m.carte && isFinite(m.carte.x) && isFinite(m.carte.z) && m.carte.r > 0) && !depl.length, depl);
const traces = /TRACÉS : début[\s\S]*TRACÉS : fin/.exec(lit('js/games/voiture.js')); check('les tracés de la carte sont là (' + Math.round((traces || [''])[0].length / 1024) + ' Ko)', !!traces && traces[0].length > 20000);
/* le poids annoncé : ce que le jeu ira vraiment chercher */
const CH = require(path.join(ROOT, 'js/sim/voiture-charge.js')), jeu = lit('js/sim/voiture-jeu.js'), sfx = lit('js/sfx.js');
{ const autour = +(/var AUTOUR = (\d+)/.exec(jeu) || [])[1], devant = +(/r\.secteurs\(x \+ dx \* (\d+), z \+ dz \* \1, AUTOUR, liste\)/.exec(jeu) || [])[1], liste = [], oublies = new Set();
  M.forEach(m => { const pts = CH._trace(idx, { mission: m }, r).points, b = CH._besoins(idx, pts), la = new Set(b.depart.concat(b.chemin, b.suite));
    pts.forEach((p0, i) => { const a = pts[i - 1] || p0, c = pts[i + 1] || p0, dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz), n = l ? r.secteurs(p0.x + dx / l * devant, p0.z + dz / l * devant, autour, liste) : 0;
      for (let k = 0; k < n; k++) ['s/', 'b/'].forEach(d => { const f = d + liste[k] + '.bin'; if (idx.fichiers[f] && !la.has(f)) oublies.add(m.id + ' ' + f); }); }); });
  check('« Les alentours » : tous les secteurs que le jeu demande en roulant sont comptés, dans les 26 missions', autour > 0 && devant > 0 && !oublies.size, [autour, devant, Array.from(oublies).slice(0, 6)]); }
{ const azur = ((/azur: \[([^\]]*)\]/.exec(sfx) || [])[1] || '').match(/[a-z-]+/g) || [];
  check('la musique du menu : tous les morceaux de son ambiance, à l’octet près', /voiture: 'azur'/.test(sfx) && azur.length > 0 && azur.slice().sort().join() === Object.keys(CH._morceaux).sort().join() && azur.every(n => fs.statSync(path.join(ROOT, 'audio/musique', n + '.m4a')).size === CH._morceaux[n]), CH._morceaux); }
check('module du menu sous 200 Ko', fs.statSync(path.join(ROOT, 'js/games/voiture.js')).size < 200 * 1024);

(async () => {
  const avant = [GG.musique, GG.reglages], [un, deux] = Object.keys(CH._morceaux), poidsDe = CH._morceaux, regle = { son: true, musique: true }, l = []; let piste = '', garde = [];
  GG.musique = { etat: () => ({ piste }) }; GG.reglages = { get: k => regle[k] }; Object.defineProperty(global, 'caches', { configurable: true, writable: true, value: { match: async u => (garde.some(n => u === 'audio/musique/' + n + '.m4a') ? {} : undefined) } });
  l.push(await CH._musique()); piste = un; l.push(await CH._musique()); garde = [un]; piste = 'lobby-time'; l.push(await CH._musique()); garde = [un, deux]; l.push(await CH._musique()); garde = []; regle.musique = false; l.push(await CH._musique()); regle.musique = true; regle.son = false; l.push(await CH._musique());
  regle.son = true; delete global.caches; l.push(await CH._musique()); [GG.musique, GG.reglages] = avant;
  check('musique : les morceaux qui manquent, un seul quand l’autre joue ou est déjà là, rien si le joueur l’a coupée', l.join() === [poidsDe[un] + poidsDe[deux], poidsDe[deux], poidsDe[deux], 0, 0, 0, poidsDe[un] + poidsDe[deux]].join(), l);
})().catch(e => check('musique : le calcul ne casse pas', false, String(e))).then(() => {
  console.log(failures ? failures + ' échec(s)' : 'Tout est bon.');
  process.exit(failures ? 1 : 0);
});
