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
  garage: { nacre: { teinte: 99, collant: 'flammes' } }, cartes: 'toutes', km: 'loin', vus: { v: 1, l: [1, -3, 2.5, 'a', 7], km: 3 }, jour: { date: 'hier', e: 3 }, reprise: { mission: 'circuit' }, tour: { m: 'cles', n: ['seul'] }
});
check('progression abîmée remise d’aplomb', sale.m.cles.e.join() === '1,0,1' && sale.m.cles.s === 0 && !sale.m.circuit && sale.reglages.qualite === 'auto' && sale.reglages.calme === false && sale.reglages.niveau === 'assiste' && sale.reglages.autoGaz === true &&
  sale.libre.voiture === 'pitchoun' && sale.libre.lieu === 'eze-village' && sale.garage.nacre.teinte === 4 && sale.garage.nacre.collant === '' && sale.cartes.length === 0 && sale.km === 0 && sale.vus.l.join() === '1,7' && sale.jour.date === '' && sale.reprise === null && sale.tour === null, sale);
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
q = mod._vide(); q.reprise = { mission: 'tour', etape: 2 }; mod._fusionne(q, mod._resultat({ issue: 'gagne', mission: 'cles', etoiles: [1, 0, 0] }));
check('la reprise d’une autre mission est gardée', q.reprise && q.reprise.mission === 'tour'); mod._fusionne(q, mod._resultat({ issue: 'gagne', mission: 'tour', etoiles: [1, 0, 0] })); check('la reprise s’efface quand la mission est finie', q.reprise === null);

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
[vide, plein, cles, mod._vide()].forEach((r, i) => {
  if (i === 3) { r.m.cles = { e: [1, 0, 0], s: 1, t: 1, r: 0, n: 1, f: 0 }; r.m.marche = { e: [0, 0, 0], s: 0, t: 0, r: 0, n: 2, f: 2 }; r.reglages.niveau = 'normal'; r.reprise = { mission: 'marche' }; }
  ['missions', 'libre', 'garage', 'reglages'].forEach(o => pages.push(['onglet ' + o + ' ' + i, mod._html({ progres: r, onglet: o })]));
  M.forEach(m => pages.push(['fiche ' + m.id + ' ' + i, mod._html({ progres: r, vue: 'fiche', mission: m })]));
  mod.CHAPITRES.forEach(c => pages.push(['chapitre ' + c.id, mod._html({ progres: r, chapitre: c.id })]));
});
[['gagne', [1, 1, 1]], ['gagne', [1, 0, 0]], ['perdu', [0, 0, 0]]].forEach(x => { const s = mod.create(['a']); boite['gg-voiture'] = '{}'; mod.apply(s, 0, { type: 'fin', issue: x[0], mission: 'cles', etoiles: x[1], score: 1234, temps: 98, km: 2.1, cause: x[0] === 'perdu' ? 'La batterie est à plat.' : '', details: M[0].objectifs.map((o, i) => ({ txt: o.txt, valeur: '0,8\u00a0m', ok: !!x[1][i] })) }); pages.push(['bilan ' + x, mod._html({ vue: 'bilan', mission: M[0], dernier: s.dernier })]); });
check('toutes les pages du menu se construisent (' + pages.length + ')', pages.every(x => x[1].length > 200), pages.filter(x => x[1].length <= 200).map(x => x[0]));
const trous = pages.filter(x => /undefined|NaN|\[object|null</.test(x[1].replace(/<path[^>]*>/g, ''))); check('aucun trou dans les pages', !trous.length, trous.map(x => x[0]).slice(0, 5));
const nu = h => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, '\n').replace(/&#39;/g, '\'').replace(/&amp;/g, '&');
const lignes = textes.concat(...pages.map(x => nu(x[1]).split('\n'))).map(t => t.trim()).filter(t => /[a-zà-ü]/i.test(t));
const moches = lignes.filter(t => /'/.test(t) || /[^\u00a0\u202f\s\d]? [;:!?»%€]/.test(t) || /[a-zé)][;:!?»]/.test(t.replace(/\d+:\d+/g, '')) || /« /.test(t) || /\d (km|m|s|min|kWh|kg|ch|h|Mo)(?![a-zà-ü])/.test(t) || / {2}|\.\.\./.test(t));
check('apostrophes typographiques, espaces insécables (' + lignes.length + ' lignes)', !moches.length, Array.from(new Set(moches)).slice(0, 12));
const tu = lignes.filter(t => /(^|[\s«])(tu|ton|ta|tes|toi|t’es|t’as)[\s,.!?]/i.test(t.replace(/\u00a0/g, ' '))); check('vouvoiement partout', !tu.length, tu.slice(0, 5));
const mots = /\b(formule 1|grand prix|circuit|rallye|ferrari|porsche|renault|peugeot|citro[eë]n|fiat|tesla|mercedes|bmw|audi|alpine|bugatti|total|carrefour|james bond|gta|asphalt|gran turismo|forza)\b/i;
check('aucune marque, aucun circuit', !lignes.some(t => mots.test(t)), lignes.filter(t => mots.test(t)).slice(0, 5));
const code = lit('js/games/voiture.js') + lit('js/sim/voiture-missions.js') + lit('css/games/voiture.css');
check('ES5, pas de nom d’outil', !/=>|`|\blet\s|\bconst\s/.test(code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')) && !/claude|opus|sonnet|gpt|gemini/i.test(code));
check('prénoms échappés', !/<img/.test(mod._html({ vue: 'tour', mission: M[0], progres: { tour: { m: 'cles', n: ['<img src=x>', 'Zoé'], r: [null, null] } } })));

/* ============ raccordements et fichiers ============ */
console.log('--- Raccordements ---');
const page = lit('index.html'), app = lit('js/app.js');
check('index.html : feuille et module', page.includes('css/games/voiture.css') && page.includes('js/games/voiture.js') && page.indexOf('js/games/avion.js') < page.indexOf('js/games/voiture.js'));
check('rayon Simulation : l’avion, puis la voiture', /'avion', 'voiture'/.test(app));
const idx = JSON.parse(lit('data/corniche/corniche.json')); let poids = 0;
(function pese(dir) { fs.readdirSync(dir, { withFileTypes: true }).forEach(f => { const c = path.join(dir, f.name); if (f.isDirectory()) pese(c); else poids += fs.statSync(c).size; }); })(path.join(ROOT, 'data/corniche'));
check('data/corniche sous 25 Mo (' + (poids / 1048576).toFixed(1) + ' Mo)', poids <= 25 * 1048576);
const RT = require(path.join(ROOT, 'js/sim/voiture-route.js')), O = require(path.join(ROOT, 'js/sim/outils.js')), b0 = fs.readFileSync(path.join(ROOT, 'data/corniche/reseau.bin'));
const r = RT.creer(O.lirePaquet(b0.buffer.slice(b0.byteOffset, b0.byteOffset + b0.byteLength)), idx), depl = [];
M.forEach(m => { const T = MV.trajet(m, r); if (!T) return; const e = r.lire(T.liste ? T.liste[0] : 0, 0, r.nouveau()); const s = T.lire(0, r.nouveau()); if (!(Math.hypot(s.x - m.carte.x, s.z - m.carte.z) < 30000) || !e) depl.push(m.id); });
check('chaque mission a sa place sur la carte', M.every(m => m.carte && isFinite(m.carte.x) && isFinite(m.carte.z) && m.carte.r > 0) && !depl.length, depl);
const traces = /TRACÉS : début[\s\S]*TRACÉS : fin/.exec(lit('js/games/voiture.js')); check('les tracés de la carte sont là (' + Math.round((traces || [''])[0].length / 1024) + ' Ko)', !!traces && traces[0].length > 20000);
check('module du menu sous 200 Ko', fs.statSync(path.join(ROOT, 'js/games/voiture.js')).size < 200 * 1024);

console.log(failures ? failures + ' échec(s)' : 'Tout est bon.');
process.exit(failures ? 1 : 0);
