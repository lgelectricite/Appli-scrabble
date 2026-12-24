/*
 * Crampons, hors du simulateur lui-même : module du registre, tables, verrous, progression, réglages, « Chacun son tour », pages du menu,
 * chargeur des terrains (faux réseau, faux cache), branchements dans l’appli et règles du service worker.
 * La conduite et les terrains ont leurs propres essais (tests/test_quad_physique.js et les autres test_quad_…).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const lisTexte = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const existe = f => fs.existsSync(path.join(ROOT, f));

let failures = 0;
function check(nom, ok, extra) {
  if (ok) console.log('  OK  ' + nom);
  else { failures++; console.log('  FAIL ' + nom + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 700) : '')); }
}

const boite = {};
global.localStorage = {
  getItem: k => (k in boite ? boite[k] : null),
  setItem: (k, v) => { boite[k] = String(v); },
  removeItem: k => { delete boite[k]; }
};
function reseau(enLigne, connexion) { Object.defineProperty(globalThis, 'navigator', { value: { onLine: enLigne, connection: connexion }, configurable: true }); }
reseau(true);
global.caches = { open: () => Promise.reject(new Error('pas encore')) };       // un téléphone qui a de la place ; le vrai faux cache vient avec les essais du chargeur
require(path.join(ROOT, 'js/games/registry.js'));
const GG = global.GG || globalThis.GG;
const charge = require(path.join(ROOT, 'js/sim/charge.js'));
const QC = require(path.join(ROOT, 'js/sim/quad-charge.js'));      // comme dans index.html : les chargeurs avant le menu
const mod = require(path.join(ROOT, 'js/games/quad.js'));
const copie = o => JSON.parse(JSON.stringify(o));
const vide = () => mod._assainit(null);
const garde = () => JSON.parse(boite['gg-quad'] || 'null');
let graine = 7;
const suivantAuSort = n => { graine = (graine * 1103515245 + 12345) % 2147483648; return Math.floor(graine / 2147483648 * n); };      // toujours la même suite

/* ============ module du registre ============ */
console.log('--- Module du registre ---');
check('inscrit au registre', GG.byId.quad === mod && mod.id === 'quad' && mod.nom === 'Crampons' && mod.max === 1);
let st = mod.create(['Camille']);
check('une partie neuve : ni finie, ni à reprendre, ni bilan', !mod.over(st) && !mod.aReprendre(st) && mod.bilan(st) === null && mod.scoreOf(st, 0) === 0);
check('action inconnue refusée', !mod.apply(st, 0, { type: 'tricher' }).ok && !mod.apply(st, 0, null).ok);
check('résultat absurde refusé', !mod.apply(st, 0, { type: 'fin', mission: 'lune', reussi: true }).ok && !mod.apply(st, 0, { type: 'fin', parcours: 'gue', reussi: true }).ok && !('gg-quad' in boite));
const fin = r => mod.apply(st, 0, Object.assign({ type: 'fin' }, r));
check('mission réussie acceptée', fin({ mission: 'premiers-tours', reussi: true, etoiles: [1, 0, 1], temps: 201.274, penalites: 5, distance: 1840.6, cause: '<b>x</b>', stats: { vmax: 1e9, air: -3, tonneaux: '2' }, fantome: 'abc' }).ok);
let d = st.dernier;
check('résultat nettoyé', d.temps === 201.27 && d.distance === 1841 && d.etoiles.join() === '1,0,1' && d.cause === 'bx/b' && d.stats.vmax === 250 && d.stats.air === 0 && d.stats.tonneaux === 2 && d.gagnees === 2 && !('fantome' in d), d);
check('bilan pour les statistiques', mod.bilan(st).issue === 'gagne' && /\S/.test(mod.bilan(st).id) && mod.gagnants(st).join() === '0');
const id1 = mod.bilan(st).id;
fin({ mission: 'premiers-tours', reussi: true, etoiles: [1, 1, 0], temps: 240 });
let p = garde();
check('étoiles cumulées d’un essai à l’autre, meilleur temps gardé', p.m['premiers-tours'].e.join() === '1,1,1' && p.m['premiers-tours'].t === 201.27 && p.m['premiers-tours'].n === 2 && p.m['premiers-tours'].s === 2 && p.sorties === 2 && p.km === 1.84, p);
check('chaque essai a son propre bilan', mod.bilan(st).id !== id1);
fin({ mission: 'treuil', reussi: false, etoiles: [1, 1, 1], temps: 90 });
p = garde();
check('une mission manquée ne donne pas d’étoile, et n’efface rien', p.m.treuil.e.join() === '0,0,0' && p.m.treuil.t === 0 && mod.bilan(st).issue === 'perdu' && mod.gagnants(st) === null && mod.scoreOf(st, 0) === 3);
fin({ mission: 'treuil', quitte: true, reussi: true, etoiles: [1, 1, 1] });
check('un essai quitté ne compte ni étoile, ni statistique', mod.bilan(st) === null && garde().m.treuil.e.join() === '0,0,0');
check('sortie libre acceptée, sans étoile ni bilan', fin({ quitte: true, temps: 60, distance: 5200 }).ok && mod.scoreOf(st, 0) === 3 && garde().km === 7.04 && mod.bilan(st) === null);
check('état copiable (JSON) et résumé lisible', JSON.stringify(mod.redact(st)).length < 2000 && /3 étoiles sur 81/.test(mod.summary(st)));
fin({ parcours: 'speciale-barnabe', vehicule: 'sauterelle', reussi: true, temps: 190, fantome: 'F1', qui: 'Léa' });
fin({ parcours: 'speciale-barnabe', vehicule: 'tarasque', reussi: true, temps: 200, fantome: 'F2' });
let c = garde().chronos['speciale-barnabe'];
check('chrono : le meilleur garde son fantôme, chaque machine son temps', c.t === 190 && c.v === 'sauterelle' && c.f === 'F1' && c.q === 'Léa' && c.d.tarasque === 200 && !st.dernier.record, c);
fin({ mission: 'speciale-barnabe', reussi: true, etoiles: [1, 1, 1], temps: 180, fantome: 'x'.repeat(24001) });
c = garde().chronos['speciale-barnabe'];
check('la mission et l’onglet Chronos partagent leurs temps ; un fantôme trop lourd est laissé', c.t === 180 && c.f === '' && st.dernier.record && st.dernier.avant === 190, c);
fin({ parcours: 'trial-1', vehicule: 'grillon', reussi: true, temps: 50 });
check('une machine que la zone n’admet pas n’y a pas de temps', !garde().chronos['trial-1']);

/* ============ tables ============ */
console.log('--- Tables ---');
const M = mod.MISSIONS, mal = [], dit = (ok, t) => { if (!ok) mal.push(t); };
check('six chapitres, vingt-sept missions, identifiants uniques', mod.CHAPITRES.length === 6 && M.length === 27 && new Set(M.map(m => m.id)).size === 27 && M.every((m, i) => m.n === i + 1));
check('leur nombre, chapitre par chapitre', mod.CHAPITRES.map(q => q.id + M.filter(m => m.chapitre === q.id).length).join() === 'ecole5,franchir5,randonnee4,chronos4,secours4,trial5' && M.every((m, i) => !i || mod.CHAPITRES.findIndex(q => q.id === m.chapitre) >= mod.CHAPITRES.findIndex(q => q.id === M[i - 1].chapitre)));
M.forEach(m => {
  const t = m.meteo;
  dit(mod.MACHINES[m.vehicule] && mod.CARTES[m.carte] && m.heure >= 0 && m.heure < 24 && m.minutes >= 2 && m.minutes <= 12, m.id + ' : carte, véhicule, heure ou durée');
  dit(t && t.nuages >= 0 && t.nuages <= 1 && t.base > 1300 && t.visibilite >= 1500 && t.pluie >= 0 && t.pluie <= 1 && t.houle >= 0 && t.humidite >= 0 && t.humidite <= 1 && t.vent.de >= 0 && t.vent.de < 360 && t.vent.force >= 0 && t.vent.rafales >= 0, m.id + ' : météo');
  dit(m.texte.length > 80 && m.texte.length < 230, m.id + ' : texte de ' + m.texte.length + ' signes');
  dit(m.conseil.length > 40 && m.conseil.length < 170, m.id + ' : conseil de ' + m.conseil.length + ' signes');
  dit(m.objectifs.length === 3 && m.objectifs[0] === 'Mission accomplie' && m.objectifs.every(o => o.length > 5 && o.length < 46 && !/[.!]$/.test(o)), m.id + ' : objectifs');
  dit(m.lieu && m.ici.every(v => v > 45 && v < 2515), m.id + ' : départ hors de la carte');
  dit(!m.chrono || m.permis.indexOf(m.vehicule) !== -1, m.id + ' : la machine de la mission n’est pas admise au chrono');
  (m.avec || []).forEach(v => dit(mod.MACHINES[v] && v !== m.vehicule, m.id + ' : autre véhicule'));
});
Object.keys(mod.DEPARTS).forEach(k => {
  const d = mod.DEPARTS[k]; // d’ouest en est : c’est le sens des deux flèches
  dit(mod.CARTES[k] && d.length === 8 && new Set(d.map(x => x[0])).size === 8 && d.some(x => x[0] === mod.CARTES[k].depart) && d.every((x, i) => !i || d[i - 1][2] < x[2]), k + ' : départs');
  d.forEach(x => dit(x[1] && x[2] > 100 && x[2] < 2500 && x[3] > 100 && x[3] < 2500 && x[4] > 0 && x[4] < 1300, k + ' ' + x[0]));
});
check('missions, départs et météo complets et cohérents', !mal.length, mal);
check('chaque mission a sa propre météo, et chaque machine son rôle', new Set(M.map(m => m.meteo)).size === 27 && Object.keys(mod.MACHINES).every(v => M.some(m => m.vehicule === v)) && Object.keys(mod.CARTES).every(k => M.some(m => m.carte === k)));
check('huit parcours à chrono', mod.PARCOURS.map(m => m.id).join() === 'speciale-barnabe,speciale-esterel,speciale-esteron,trial-1,trial-2,trial-3,trial-4,trial-5');
check('les étoiles demandées pour un chapitre se gagnent dans ceux d’avant, sans tout rafler', mod.CHAPITRES.every((q, i) => !i || q.etoiles > mod.CHAPITRES[i - 1].etoiles && q.etoiles <= 0.7 * 3 * M.filter(m => mod.CHAPITRES.findIndex(x => x.id === m.chapitre) < i).length));
{ // un dessin à l’échelle : la machine tient dans ses cotes
  const larges = Object.keys(mod.MACHINES).filter(v => Math.abs(mod._COTES[v].long - mod.MACHINES[v].long) > 12);
  check('le garage dessine chaque machine à sa taille', !larges.length, larges.map(v => [v, mod._COTES[v].long, mod.MACHINES[v].long]));
}
const textes = [];
(function ramasse(o) { if (typeof o === 'string') textes.push(o); else if (o && typeof o === 'object') Object.keys(o).forEach(k => ramasse(o[k])); })([M, mod.CHAPITRES, mod.MACHINES, mod.CARTES, mod.DEPARTS, mod.CIELS, mod.COULEURS, mod.regles, mod.desc]);
const moches = textes.filter(t => /'/.test(t) || / [;:!?»]/.test(t.replace(/<[^>]*>/g, '')) || /« /.test(t) || /\.\.\./.test(t));
check('textes : apostrophes typographiques, espaces insécables', !moches.length, moches.slice(0, 5));
check('les règles disent l’école du 4×4 et la vraie vie', ['2RM ou 4RM', 'gamme courte', 'Bloquer', 'Se pencher', 'Treuiller', 'on ne roule que sur les pistes autorisées, casqué, et jamais dans une rivière'].every(x => mod.regles.indexOf(x) !== -1) && mod.regles.replace(/<[^>]*>/g, '').length < 2600);

/* ============ verrous ============ */
console.log('--- Chapitres et étoiles ---');
const ouvertes = q => { const o = mod._chapitresOuverts(q); return M.filter(m => o[m.chapitre]); };
const note = (q, id, e) => { q.m[id] = { e: e, s: 1, t: 0, n: 1 }; };
check('au départ : la première leçon, et le premier chapitre seulement', ouvertes(vide()).length === 5 && mod._suggestion(vide()).id === 'premiers-tours');
let coince = 0, faites = 0;
for (let k = 0; k < 200; k++) { // des joueurs qui prennent les missions dans le désordre, une étoile ou plus à chaque fois
  const q = vide();
  for (let n = 0; n < 27; n++) {
    const reste = ouvertes(q).filter(m => !(q.m[m.id] && q.m[m.id].e[0]));
    if (reste.length < Math.min(2, 27 - n)) coince++;
    if (!reste.length) break;
    note(q, reste[suivantAuSort(reste.length)].id, [1, suivantAuSort(10) < 3 ? 1 : 0, suivantAuSort(10) < 2 ? 1 : 0]);
    faites++;
  }
}
check('jamais coincé : toujours deux missions ouvertes à réussir (' + faites + ' missions simulées)', coince === 0 && faites === 200 * 27, [coince, faites]);
{
  const q = vide(); q.ouverts.trial = 1;
  const o = Object.keys(mod._chapitresOuverts(q)).join();
  check('un chapitre ouvert à la main n’ouvre que lui', o === 'ecole,trial', o);
  M.slice(0, 4).forEach(m => note(q, m.id, [1, 0, 0]));
  check('quatre étoiles ouvrent le franchissement', mod._chapitresOuverts(q).franchir && mod._suggestion(q).id === 'treuil' && mod._suggestion(q, 'treuil').id === 'lapiaz');
  const tout = vide(); M.forEach(m => note(tout, m.id, [1, 1, 1]));
  check('quatre-vingt-une étoiles : tout est ouvert, et il y a toujours une suite', ouvertes(tout).length === 27 && mod._suggestion(tout).id === 'premiers-tours' && mod._suggestion(tout, 'premiers-tours').id === 'quatre-roues');
  tout.m.gue.e = [1, 0, 1];
  check('tout est réussi : la suite est la première mission incomplète', mod._suggestion(tout).id === 'gue');
}

/* ============ sauvegarde ============ */
console.log('--- Progression relue avec méfiance ---');
const neuve = JSON.stringify(vide()), folles = [undefined, 0, '', 'texte', [], [1, 2], { m: 3, chronos: 'x', reglages: [], libre: null, tour: 7, couleurs: 1, vus: 'a', ouverts: 4, sorties: 'x', km: {} }, { v: 99, m: { __proto__: { e: [1, 1, 1] } } }];
check('n’importe quoi donne une progression neuve, sans erreur', folles.every(x => JSON.stringify(mod._assainit(x)) === neuve), folles.map(x => { try { return JSON.stringify(mod._assainit(x)) === neuve; } catch (e) { return String(e); } }));
const sale = mod._assainit({ m: { gue: { e: [5, null, 'x'], s: -4, t: 'zz', n: 1e99 }, lapiaz: { e: [0, 1, 1] }, lune: { e: [1, 1, 1] }, constructor: { e: [1, 1, 1] } }, chronos: { 'trial-1': { t: 80, v: 'grillon' }, 'trial-2': { t: -3, v: 'sanglier' }, 'speciale-esterel': { t: 200.129, v: 'tarasque', f: 7, q: '<i>Zoé</i>', d: { tarasque: 260, fusee: 3, grillon: 'x' } } },
  reglages: { qualite: 'ultra', gaucher: 'oui', sensibilite: 9, son: -2, commande: 'pieds', vibre: false, unite: 'mph', mode: 1 }, libre: { carte: 'constructor', vehicule: 'toString', depart: 'trayas', heure: 25, ciel: 'neige' }, couleurs: { sanglier: 'red', tarasque: '#2f7f93' },
  chrono: { parcours: 'gue', vehicule: 'grillon' }, vus: { 'a-b': 1, 'A B': 1, '<script>': 1 }, ouverts: { trial: 1, lune: 1 }, sorties: 1e12, km: -4 });
check('étoiles, temps et compteurs bornés ; une étoile sans mission réussie n’existe pas', sale.m.gue.e.join() === '1,0,1' && sale.m.gue.s === 0 && sale.m.gue.t === 0 && sale.m.gue.n === 1e6 && sale.m.lapiaz.e.join() === '0,0,0' && Object.keys(sale.m).length === 2 && sale.sorties === 1e6 && sale.km === 0, sale);
check('chronos : machine et temps vérifiés, prénom nettoyé, temps de la machine remis d’accord', Object.keys(sale.chronos).join() === 'speciale-esterel' && copie(sale.chronos['speciale-esterel']).d.tarasque === 200.13 && sale.chronos['speciale-esterel'].q === 'iZoé/i' && sale.chronos['speciale-esterel'].f === '' && Object.keys(sale.chronos['speciale-esterel'].d).length === 1, sale.chronos);
const r = sale.reglages;
check('réglages bornés, un choix inconnu revient au choix d’office', r.qualite === 'auto' && r.gaucher === false && r.sensibilite === 1.6 && r.son === 0 && r.commande === 'incliner' && r.vibre === false && r.unite === 'kmh' && !('mode' in r), r);
check('sortie libre, couleurs, conseils lus et chapitres ouverts : seulement du connu', sale.libre.carte === 'barnabe' && sale.libre.vehicule === 'sanglier' && sale.libre.depart === 'hameau' && sale.libre.heure === 8.5 && sale.libre.ciel === 'beau' && sale.couleurs.sanglier === '#d8662c' && sale.couleurs.tarasque === '#2f7f93' &&
  sale.chrono.parcours === 'speciale-barnabe' && Object.keys(sale.vus).join() === 'a-b' && Object.keys(sale.ouverts).join() === 'trial', sale);
check('relue deux fois, elle ne bouge plus', JSON.stringify(mod._assainit(copie(sale))) === JSON.stringify(sale));
boite['gg-quad'] = '{"m":{"gue"'; check('un enregistrement coupé net ne bloque pas le menu', mod.scoreOf(st, 0) === 0); delete boite['gg-quad'];
{ // plus de place, ou navigation privée
  const ecrit = global.localStorage.setItem, s2 = mod.create(['Camille']);
  global.localStorage.setItem = (k, v) => { if (v.length > 3000) throw new Error('QuotaExceededError'); ecrit(k, v); };
  mod.apply(s2, 0, { type: 'fin', parcours: 'speciale-esteron', vehicule: 'tarasque', reussi: true, temps: 150, fantome: 'y'.repeat(20000) });
  check('plus beaucoup de place : le fantôme s’en va, le temps reste', garde().chronos['speciale-esteron'].t === 150 && garde().chronos['speciale-esteron'].f === '');
  global.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  mod.apply(s2, 0, { type: 'fin', mission: 'premiers-tours', reussi: true, etoiles: [1, 1, 1], temps: 200 });
  mod.apply(s2, 0, { type: 'fin', mission: 'treuil', reussi: true, etoiles: [1, 0, 0], temps: 200 });
  check('plus de place du tout : les étoiles restent pour la séance, le menu prévient', mod.scoreOf(s2, 0) === 4 && !garde().m.treuil && /refuse d’enregistrer/.test(mod._html(vide(), 'missions')));
  global.localStorage.setItem = ecrit; mod.apply(s2, 0, { type: 'fin', quitte: true });
  check('… et tout s’écrit dès que c’est de nouveau possible', garde().m.treuil.e.join() === '1,0,0' && mod.scoreOf(s2, 0) === 4 && !/refuse d’enregistrer/.test(mod._html(vide(), 'missions')));
  delete boite['gg-quad'];
}

/* ============ chacun son tour ============ */
console.log('--- Chacun son tour ---');
const T = mod._tour;
check('prénoms nettoyés, distincts, six au plus', T.nomsSains(['  Léa ', '', 'léa', '<b>Tom</b>', null, 'Un prénom beaucoup trop long', 'A', 'B', 'C']).join('|') === 'Léa|léa 2|bTom/b|Un prénom beau|A|B' && T.nomsSains('x').length === 0, T.nomsSains(['  Léa ', '', 'léa', '<b>Tom</b>', null, 'Un prénom beaucoup trop long', 'A', 'B', 'C']));
let ma = T.nouvelleManche(['Léa', 'Tom', 'Jo'], null);
check('chacun passe une fois, dans l’ordre', T.suivant(ma) === 0 && T.suivant(T.passage(ma, 100, 5, 'fL')) === 1 && T.suivant(T.passage(ma, 0, 0, 'rien')) === 2 && ma.f === 'fL');
T.passage(ma, 90.004, 0, 'fJ');
check('le classement se construit : les arrivés par temps, les autres ensuite', T.suivant(ma) === -1 && T.classement(ma).map(x => x.q + ':' + x.place).join() === '2:1,0:2,1:3' && ma.f === 'fJ' && T.passage(ma, 1, 0, '').res.length === 3, ma);
const rev = T.nouvelleManche(['Léa', 'Tom', 'Jo'], ma);
check('la revanche : le dernier part en premier', rev.ordre.join() === '1,0,2' && rev.n === 2 && !rev.res.length && rev.f === '');
{ const e = T.nouvelleManche(['a', 'b', 'c'], null); T.passage(e, 80, 0, '1'); T.passage(e, 80, 0, '2'); T.passage(e, 85, 0, '3');
  check('deux temps égaux partagent leur place, le premier arrivé garde son fantôme', T.classement(e).map(x => x.place).join() === '1,1,3' && e.f === '1'); }
const tourDe = t => mod._assainit({ tour: t }).tour, bonne = { noms: ['Léa', 'Tom'], parcours: 'trial-2', vehicule: 'tarasque', manche: { ordre: [1, 0], res: [{ q: 1, t: 55.5, p: 5 }], f: 'z', n: 2, c: 'trial-2', v: 'tarasque' } };
check('un prénom est un texte, rien d’autre', T.nomsSains([1, {}, true, ['x'], undefined, 'Léa']).join() === 'Léa');
check('une manche en cours survit à la fermeture de l’appli', JSON.stringify(tourDe(bonne)) === JSON.stringify(bonne), tourDe(bonne));
{ // un autre parcours choisi entre-temps, un chrono seul ou une autre machine : la manche commencée ne bouge pas
  const autre = copie(bonne), sans = copie(bonne); autre.parcours = 'speciale-barnabe'; autre.vehicule = 'grillon'; delete sans.manche.c; delete sans.manche.v;
  const lue = tourDe(autre), d3 = mod._demande(mod._assainit({ tour: autre }), 'tour'), r2 = T.nouvelleManche(['a', 'b'], lue.manche, 'speciale-barnabe', 'grillon');
  check('… et garde son parcours et sa machine, quoi que l’on choisisse ensuite', lue.parcours === 'speciale-barnabe' && lue.vehicule === 'grillon' && lue.manche.c === 'trial-2' && lue.manche.v === 'tarasque' && d3.libre.parcours === 'trial-2' && d3.libre.vehicule === 'tarasque' && d3.libre.carte === 'esteron', [lue, d3.libre]);
  check('… la revanche aussi ; une machine que la zone n’admet pas est remplacée', r2.c === 'trial-2' && r2.v === 'tarasque' && tourDe(sans).manche.c === 'trial-2' && tourDe(sans).manche.v === 'tarasque' && tourDe(Object.assign(copie(bonne), { manche: Object.assign(copie(bonne.manche), { c: 'trial-1', v: 'grillon' }) })).manche.v !== 'grillon', [r2, tourDe(sans)]);
}
check('… abîmée, elle est oubliée, pas les prénoms', [{ ordre: [0, 0], res: [] }, { ordre: [0, 1], res: [{ q: 1 }] }, { ordre: [0], res: [] }, { ordre: [0, 7], res: [] }, { ordre: 'x', res: [] }, { ordre: [0, 1], res: [null] }].every(m => { const t = tourDe(Object.assign({}, bonne, { manche: m })); return t.manche === null && t.noms.join() === 'Léa,Tom'; }) &&
  tourDe({ noms: ['a', 'b'], parcours: 'gue', vehicule: 'grillon' }).parcours === 'speciale-barnabe' && tourDe({ parcours: 'trial-1', vehicule: 'grillon' }).vehicule === 'sanglier');

/* ============ ce que le menu remet au jeu 3D (docs/JEU-QUAD.md, § 8.1) ============ */
console.log('--- La demande de départ ---');
const riche = mod._assainit({ m: { 'premiers-tours': { e: [1, 1, 1], s: 2, t: 151.2, n: 3 }, 'quatre-roues': { e: [1, 1, 0], s: 1, t: 203, n: 1 }, 'gamme-courte': { e: [1, 0, 1], s: 1, t: 190, n: 2 }, lapiaz: { e: [1, 0, 0], s: 1, t: 340, n: 2 } },
  chronos: { 'speciale-barnabe': { t: 185.42, v: 'sauterelle', f: 'fantome', q: 'Léa', d: { sauterelle: 185.42, tarasque: 199.87 } } }, reglages: { commande: 'doigt', aide: 'realiste', qualite: 'eco' }, libre: { carte: 'esteron', vehicule: 'tarasque', depart: 'plan', heure: 22, ciel: 'pluie' },
  couleurs: { tarasque: '#2f7f93' }, chrono: { parcours: 'speciale-barnabe', vehicule: 'grillon', fantome: true }, tour: bonne, vus: { treuil: 1 }, sorties: 14, km: 38.4 });
let q = mod._demande(riche, 'mission', 'gue');
check('mission : l’identifiant et sa fiche complète, couleur comprise', q.mission === 'gue' && q.fiche.id === 'gue' && q.fiche.carte === 'esteron' && q.fiche.vehicule === 'sanglier' && /^#[0-9a-f]{6}$/.test(q.fiche.couleur) && q.fiche.meteo.humidite >= 0 && q.fiche.objectifs.length === 3 && q.libre === null && q.tour === null && !('couleur' in M.find(m => m.id === 'gue')), q);
check('réglages : une copie, avec ce que lisent les pièces communes', q.reglages !== riche.reglages && q.reglages.commande === 'doigt' && q.reglages.inclinaison === false && q.reglages.realiste === true && q.reglages.vus.treuil === 1 && q.qualite === 'eco');
q = mod._demande(riche, 'libre');
check('sortie libre : tout ce que le joueur a choisi', q.mission === null && q.fiche === null && q.libre.carte === 'esteron' && q.libre.vehicule === 'tarasque' && q.libre.depart === 'plan' && q.libre.heure === 22 && q.libre.couleur === '#2f7f93' && q.libre.jeu === 'balade' && q.libre.parcours === null && q.libre.meteo.pluie > 0 && q.libre.meteo.humidite > 0.5, q.libre);
q = mod._demande(riche, 'chrono');
check('chrono : le parcours, la machine choisie, le fantôme du record', q.libre.jeu === 'chrono' && q.libre.parcours === 'speciale-barnabe' && q.libre.vehicule === 'grillon' && q.fantome === 'fantome');
riche.chrono.fantome = false;
check('… et sans lui si le joueur ne le veut pas', mod._demande(riche, 'chrono').fantome === '' && mod._demande(riche, 'mission', 'speciale-barnabe').fantome === '');
q = mod._demande(riche, 'tour');
check('chacun son tour : qui passe, son rang, le temps à battre et son fantôme', q.tour.nom === 'Léa' && q.tour.rang === 2 && q.tour.sur === 2 && q.tour.meilleur.nom === 'Tom' && q.tour.meilleur.t === 55.5 && q.fantome === 'z' && q.libre.parcours === 'trial-2' && q.libre.vehicule === 'tarasque', q.tour);

/* ============ les pages, en texte ============ */
{ // hors ligne : la phrase dit ce qui manque et ce qui se joue en attendant, bien accordée
  const garde = mod._D.w, pese = (cartes, machines, base) => { mod._D.w = { base: base || 0, communs: { octets: 9, manquants: 0 }, cartes: {}, machines: {} }; Object.keys(mod.CARTES).forEach(c => { mod._D.w.cartes[c] = { octets: 9, manquants: cartes.indexOf(c) === -1 ? 9 : 0 }; }); Object.keys(mod.MACHINES).forEach(v => { mod._D.w.machines[v] = { octets: 9, manquants: machines.indexOf(v) === -1 ? 9 : 0 }; }); };
  const dit = (carte, cartes, machines, base, absente) => { pese(cartes, machines, base); if (absente) mod._D.w.machines[absente] = { octets: 0, manquants: 0 }; return mod._horsLigne({ carte: carte }).replace(/\u00a0/g, ' ').replace(/^Vous êtes hors ligne, et /, ''); }, tous = Object.keys(mod.MACHINES);
  const l = [
    [dit('esteron', ['barnabe', 'esterel'], ['sanglier', 'grillon', 'sauterelle']), 'ce terrain n’est pas encore sur ce téléphone. En attendant, Saint-Barnabé et l’Estérel sont prêts, avec le Sanglier, le Grillon et la Sauterelle.'],
    [dit('esterel', ['barnabe'], tous), 'ce terrain n’est pas encore sur ce téléphone. En attendant, Saint-Barnabé est prêt.'],
    [dit('barnabe', ['barnabe'], ['sauterelle', 'tarasque']), 'cette machine n’est pas encore sur ce téléphone. En attendant, la Sauterelle et la Tarasque sont prêtes.'],
    [dit('esterel', ['barnabe'], ['sanglier', 'grillon', 'sauterelle'], 0, 'tarasque'), 'ce terrain n’est pas encore sur ce téléphone. En attendant, Saint-Barnabé est prêt, avec le Sanglier, le Grillon et la Sauterelle.'],      // une machine pas encore en ligne n’est pas « prête »
    [dit('barnabe', ['barnabe'], ['grillon']), 'cette machine n’est pas encore sur ce téléphone. En attendant, le Grillon est là.'],
    [dit('barnabe', ['barnabe', 'esterel', 'esteron'], tous, 5e6), 'ce terrain n’est pas encore sur ce téléphone. Tout se télécharge une seule fois : reconnectez-vous un instant.']
  ];
  mod._D.w = garde;
  check('hors ligne : ce qui manque, et ce qui se joue en attendant', l.every(x => x[0] === x[1]), l.filter(x => x[0] !== x[1]));
}

console.log('--- Pages du menu ---');
const parfait = vide(); M.forEach(m => { parfait.m[m.id] = { e: [1, 1, 1], s: 1, t: 120.5, n: 1 }; }); mod.PARCOURS.forEach(m => { parfait.chronos[m.id] = { t: 99.99, v: m.vehicule, f: 'x', q: '', d: { [m.vehicule]: 99.99 } }; }); parfait.sorties = 90; parfait.km = 612.4;
const w = { base: 9960000, baseAvant: false, terrain: 0, manquants: 12000000, reste: 7000000, vide: false, avant: false, communs: { octets: 4e6, manquants: 1e6 }, cartes: { barnabe: { octets: 3e6, manquants: 3e6 }, esterel: { octets: 3e6, manquants: 0 }, esteron: { octets: 3.4e6, manquants: 1234567 } }, machines: { sanglier: { octets: 7e5, manquants: 0 }, grillon: { octets: 5e5, manquants: 0 }, sauterelle: { octets: 5e5, manquants: 5e5 }, tarasque: { octets: 8e5, manquants: 8e5 } } };
const pages = [], profils = { neuf: vide(), riche: riche, parfait: parfait }, page = (nom, prog, vue, etat) => pages.push([nom, mod._html(mod._assainit(copie(prog)), vue, etat)]);
Object.keys(profils).forEach(k => ['missions', 'libre', 'chronos', 'reglages'].forEach(o => [null, w].forEach(x => page(k + ' ' + o + (x ? ' pesé' : ''), profils[k], o, { w: x, qui: 'seul' }))));
page('riche missions chapitre fermé', riche, 'missions', { chapitre: 'trial' });
['neuf', 'riche'].forEach(k => page(k + ' tour', profils[k], 'chronos', { qui: 'tour' }));
M.forEach(m => page('fiche ' + m.id, riche, 'fiche', { mission: m }));
Object.keys(mod.MACHINES).forEach(v => ['2rm', '4rm', 'bloque'].forEach(x => [false, true].forEach(l => page('garage ' + v + ' ' + x + l, riche, 'garage', { machine: v, mode: x, leve: l }))));
page('passe', riche, 'passe', { w: null }); page('passe pesé', riche, 'passe', { w: w });
['arreter', 'passer'].forEach(x => page('passe ' + x, riche, 'passe', { sur: x }));
page('tour neuve', riche, 'chronos', { qui: 'tour', sur: 'neuve' });
{ const f = copie(riche); f.tour.manche.res = []; page('passe premier', f, 'passe'); page('tour sans passage', f, 'chronos', { qui: 'tour' }); page('missions sans passage', f, 'missions'); }
{ const f = copie(riche); T.passage(f.tour.manche, 0, 0, ''); page('podium', f, 'podium'); page('manche finie', f, 'chronos', { qui: 'tour' }); const z = copie(riche); z.tour.manche = { ordre: [0, 1], res: [{ q: 0, t: 0, p: 0 }, { q: 1, t: 0, p: 0 }], f: '', n: 1 }; page('podium vide', z, 'podium'); }
const cible = { carte: 'esterel', vehicule: 'tarasque', nom: 'Sortie libre' }, manque = (carte, o) => Object.assign({ base: 0, vide: false, commence: false, avant: false, communs: { manquants: 0 }, cartes: { esterel: { manquants: carte } }, machines: {} }, o);
page('prep neuf', vide(), 'prep', { cible: cible, manque: manque(3e6, { base: 9960000, manquants: 13500000, vide: true }), occupe: false, pret: false, part: 0 });
page('prep suite', riche, 'prep', { manque: manque(1e6, { manquants: 1500000, commence: true }) });
page('prep nouveau', riche, 'prep', { manque: manque(3e6, { manquants: 3500000 }) });
page('prep machine', riche, 'prep', { manque: manque(0, { manquants: 2600000 }) });
page('prep avant', riche, 'prep', { manque: manque(3e6, { manquants: 3200000, avant: true }) });
page('prep coupé', riche, 'prep', { manque: manque(2e6, { manquants: 2100000 }), part: 0.4, erreur: 'Le téléchargement s’est interrompu. Vérifiez votre connexion et réessayez\u00a0: ce qui est déjà arrivé est gardé.' });
page('prep en cours', riche, 'prep', { occupe: true, part: 0.4, txt: 'Le relief…', erreur: '' });
page('prep prêt', riche, 'prep', { occupe: false, pret: true, part: 1 });
{ const oui = QC.plein; QC.plein = () => true; ['missions', 'libre', 'chronos'].forEach(o => page('plein ' + o, riche, o, { w: w, qui: 'seul' })); page('plein passe', riche, 'passe', { w: w });
  [['neuf', { base: 9960000, manquants: 13500000, vide: true }], ['suite', { manquants: 1500000, commence: true }], ['machine', { manquants: 2600000 }]].forEach(x => page('plein prep ' + x[0], riche, 'prep', { cible: { carte: 'esterel', vehicule: 'tarasque', nom: 'Sortie libre' }, manque: Object.assign({ base: 0, vide: false, commence: false, avant: false, communs: { manquants: 0 }, cartes: { esterel: { manquants: 1e6 } }, machines: {} }, x[1]), occupe: false, pret: false, part: 0, erreur: '' }));
  page('prep prêt, téléphone plein', riche, 'prep', { occupe: false, pret: true }); page('réglages, téléphone plein', riche, 'reglages', { w: Object.assign({}, w, { base: 0, reste: 0, communs: { octets: 4e6, manquants: 0 }, cartes: { barnabe: { octets: 3e6, manquants: 0 }, esterel: { octets: 3e6, manquants: 0 }, esteron: { octets: 3e6, manquants: 0 } }, machines: { sanglier: { octets: 7e5, manquants: 0 }, grillon: { octets: 5e5, manquants: 0 }, sauterelle: { octets: 5e5, manquants: 0 }, tarasque: { octets: 8e5, manquants: 0 } } }) }); QC.plein = oui; }
const bilan = o => ({ occupe: false, pret: false, ctx: { state: { dernier: Object.assign({ id: 'x', mission: null, parcours: null, vehicule: 'sauterelle', reussi: true, etoiles: [0, 0, 0], gagnees: 0, record: false, avant: 0, temps: 185.42, penalites: 0, distance: 1840, cause: '', stats: { vmax: 54, air: 0, tonneaux: 1, treuil: 0, patine: 0 } }, o) } } });
page('bilan réussi', riche, 'bilan', bilan({ mission: 'gue', etoiles: [1, 1, 0], gagnees: 2, record: true, avant: 200 }));
page('bilan manqué', riche, 'bilan', bilan({ mission: 'gue', reussi: false, cause: 'Le moteur s’est noyé.' }));
page('bilan record', riche, 'bilan', bilan({ parcours: 'speciale-barnabe', record: true, avant: 199.1 }));
page('bilan chrono', riche, 'bilan', bilan({ parcours: 'speciale-barnabe', temps: 190.5, penalites: 5 }));
page('bilan sortie', riche, 'bilan', bilan({ cause: 'La machine est restée sur le toit.' }));
const nu = h => h.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<\/?(b|i|em)>/g, '').replace(/<[^>]*>/g, '\n'), de = n => pages.find(x => x[0] === n)[1], mots = n => nu(de(n)).replace(/[\u00a0\s]+/g, ' ');
const troues = pages.filter(x => /undefined|NaN|\[object|null\u00a0|Infinity/.test(x[1])).map(x => x[0]);
const vilains = pages.map(x => [x[0], (/.{0,25}( [;:!?»]|« |[a-zà-ÿ]'[a-zà-ÿ]|\.\.\.).{0,10}/i.exec(nu(x[1])) || [''])[0]]).filter(x => x[1]);
check(pages.length + ' pages écrites sans trou, et bien ponctuées', !troues.length && !vilains.length, [troues, vilains.slice(0, 6)]);
check('jamais plus d’une grande touche par page', pages.every(x => x[1].split('class="qd-go"').length <= 2), pages.filter(x => x[1].split('class="qd-go"').length > 2).map(x => x[0]));
check('l’affiche lance la suite en un toucher : « Premiers tours » la première fois', /class="qd-go" data-a="partir" data-v="premiers-tours"/.test(de('neuf missions')) && /Pour commencer/.test(mots('neuf missions')) && /data-a="partir" data-v="ponts-croises"/.test(de('riche missions')) && /À suivre/.test(mots('riche missions')));
{ // le petit mot au-dessus du nom dit juste ce qui reste à prendre
  const mot = (id, e) => { const p = mod._assainit(copie(parfait)); if (id) p.m[id].e = e; const h = mod._html(p, 'missions'); return [/qd-affiche-bas"><small>([^<]*)</.exec(h)[1], /data-a="partir" data-v="([^"]*)"/.exec(h)[1]].join(' : '); };
  const l = [mot('gue', [1, 1, 0]), mot('gue', [1, 0, 0]), mot('gue', [0, 0, 0]), mot('')];
  check('… et compte juste ce qui reste à prendre', l[0] === 'Il reste une étoile à prendre : gue' && l[1] === 'Il reste deux étoiles à prendre : gue' && l[2] === 'On y retourne : gue' && /^Pour le plaisir : /.test(l[3]), l);
}
const touche = n => mots(n).replace(/.*?(En route|C’est parti|C’est moi, en route) /, '').slice(0, 60);      // ce que dit la grande touche, sous son nom
check('le poids est sur la grande touche, terrain par terrain', /^14 Mo à télécharger, une seule fois/.test(touche('neuf missions pesé')) && /Ensuite, tout marche sans Internet/.test(mots('neuf missions pesé')) && !/Mo/.test(mots('neuf missions')) && /^13 Mo à télécharger, une seule fois/.test(touche('riche libre pesé')) && /^14 Mo à télécharger, une seule fois/.test(touche('riche chronos pesé')) && /À battre : 3 min 05,42/.test(mots('riche chronos')), ['neuf missions pesé', 'riche libre pesé', 'riche chronos pesé'].map(touche));
check('la page du téléchargement dit pourquoi, et combien', /Avant le premier départ .* 14 Mo à télécharger, une seule fois/.test(mots('prep neuf')) && /On reprend où l’on en était Une partie est déjà sur ce téléphone\. Encore 1,5 Mo/.test(mots('prep suite')) && /Un nouveau terrain .* 3,5 Mo/.test(mots('prep nouveau')) && /Une nouvelle machine Tarasque 1000 : 2,6 Mo/.test(mots('prep machine')) && /Le terrain est là/.test(mots('prep prêt')) && /data-a="partir-pret"/.test(de('prep prêt')), ['prep neuf', 'prep suite', 'prep machine'].map(mots));
check('une mise à jour se propose, la version d’avant aussi', /Le terrain a été amélioré La mise à jour pèse 3,2 Mo/.test(mots('prep avant')) && /data-a="partir-avant"/.test(de('prep avant')) && !/partir-avant/.test(de('prep nouveau')), mots('prep avant'));
check('après une coupure : dite une seule fois, puis quoi faire, puis la même grande touche', /Téléchargement arrêté Vérifiez votre connexion .* est gardé\. Réessayer Il reste 2,1 Mo/.test(mots('prep coupé')), mots('prep coupé'));
{ const p = pages.filter(x => /^plein /.test(x[0])).map(x => [x[0], mots(x[0])]), ment = p.filter(x => /une seule fois|(marche|joue) sans Internet|même sans Internet/.test(x[1]));
  check('un téléphone plein : nulle part « une seule fois » ni « sans Internet », sur ' + p.length + ' pages', p.length === 7 && !ment.length && p.slice(0, 3).every(x => /1\d Mo à télécharger/.test(x[1])) && /ne peut pas garder les terrains/.test(p[0][1]), ment.length ? ment : p.slice(0, 1)); }
{ // le départ d’une sortie libre : huit lieux sur la carte entière, un nom et deux flèches qui disent où elles mènent
  const h = de('neuf libre'), m = mots('neuf libre');
  check('sortie libre : les huit lieux, celui d’où l’on part et son altitude, et deux flèches qui disent où elles mènent', h.split('class="qd-punaise la"').length === 8 && h.split('class="qd-punaise ici"').length === 2 && /Saint-Barnabé 967 m d’altitude/.test(m) && /data-v="-1" aria-label="Départ\u00a0: Saint-Barnabé\. Plus à l’ouest\u00a0: Vers le Serre de la Lune"/.test(h) && /data-v="1" aria-label="Départ\u00a0: Saint-Barnabé\. Plus à l’est\u00a0: Chemin de Colle Martine"/.test(h), m.slice(0, 500));
}
check('un téléphone plein roule quand même, et le menu ne promet rien de faux', /data-a="partir-pret"/.test(de('prep prêt, téléphone plein')) && /pour aujourd’hui\..* la prochaine fois/.test(mots('prep prêt, téléphone plein')) && /Tout est prêt pour aujourd’hui/.test(mots('réglages, téléphone plein')) && !/même sans réseau/.test(mots('réglages, téléphone plein')), [mots('prep prêt, téléphone plein'), mots('réglages, téléphone plein').slice(-500)]);
{ // la place : une ligne par morceau, et leur somme est celle de « Tout garder »
  const l = mots('riche reglages pesé'), dq = /Horizon et nature 11 Mo Saint-Barnabé 3,0 Mo Estérel sur ce téléphone Estéron 1,2 Mo Machines 2 sur 4, 1,3 Mo/.test(l), t = /Tout garder hors ligne \(17 Mo\)/.test(l);
  check('la place, morceau par morceau : rien n’est compté deux fois', dq && t, l.slice(-700));
  const g = (f, etat) => { const x = mod._assainit(copie(riche)); f(x); return mod._html(x, 'missions', Object.assign({ w: w }, etat)); }, oui = QC.plein, avecPlein = f => { QC.plein = () => true; const h = f(); QC.plein = oui; return h; };
  const propose = h => /data-a="garder"/.test(h), la = Object.assign({}, w, { base: 0 }), gl = f => g(f, { w: la }), clair = h => nu(h).replace(/[\u00a0\s]+/g, ' ');       // la : l’horizon et le moteur sont là, il manque des terrains
  check('garder le reste du jeu : proposé après la première sortie, son poids dit, un refus retenu', propose(gl(() => {})) && /Garder aussi Saint-Barnabé et l’Estéron \? 7,0 Mo à télécharger, une seule fois, machines comprises/.test(clair(gl(() => {}))) && !propose(gl(x => { x.sorties = 0; })) && !propose(gl(x => { x.vus['suite-non'] = 1; })) && !propose(gl(x => { x.vus['suite-oui'] = 1; })) && !propose(avecPlein(() => gl(() => {}))), clair(gl(() => {})).slice(0, 900));
  check('… et jamais à côté d’un premier téléchargement : une seule demande à la fois', !propose(g(() => {})) && /En route 1\d Mo à télécharger/.test(mots('riche missions pesé')), mots('riche missions pesé').slice(0, 400));
  reseau(false); const horsL = gl(() => {}); reseau(true, { type: 'wifi', effectiveType: '4g' }); const libreL = gl(() => {}); reseau(true);
  check('… jamais hors ligne, ni quand le téléphone se dit sur une connexion sans compteur : là, il se sert seul', !propose(horsL) && !propose(libreL) && /Hors ligne : il manque/.test(nu(horsL).replace(/[\u00a0\s]+/g, ' ')));
  mod._D.w = null;
}
{ // rien d’une famille ne s’efface sur un toucher de travers
  const sansGo = n => !/class="qd-go/.test(de(n)), non = n => /data-a="non"/.test(de(n));
  check('arrêter, passer son tour, recommencer : une question d’abord, et ce que l’on perdrait', sansGo('passe arreter') && sansGo('passe passer') && sansGo('tour neuve') && ['passe arreter', 'passe passer', 'tour neuve'].every(non) && /Arrêter la manche \? Le temps déjà fait sera perdu/.test(mots('passe arreter')) && /data-a="arreter-oui"/.test(de('passe arreter')) && /Léa ne roulera pas dans cette manche/.test(mots('passe passer')) && /data-a="passer-oui"/.test(de('passe passer')) && /data-a="neuve-oui"/.test(de('tour neuve')), ['passe arreter', 'passe passer', 'tour neuve'].map(n => mots(n).slice(-160)));
  check('une manche commencée attend ses joueurs : la grande touche la reprend, l’affiche la rappelle', /class="qd-go" data-a="reprendre"><b>Reprendre la manche/.test(de('riche tour')) && !/data-a="manche"/.test(de('riche tour')) && /Une manche vous attend Entre les galets : au tour de Léa, 1 passage sur 2/.test(mots('riche missions')), [mots('riche tour').slice(-300), mots('riche missions').slice(0, 900)]);
  check('… mais une manche où personne n’a roulé ne retient personne', /data-a="manche"/.test(de('tour sans passage')) && /data-a="ensemble"/.test(de('missions sans passage')) && !/vous attend/.test(mots('missions sans passage')) && /La manche commence, en piste Tom/.test(mots('passe premier')));
}
{ // les phrases du navigateur n’aident personne : elles vont à la console
  const m = x => mod._messageDe(x, false), anglais = [Object.assign(new Error('The operation was aborted.'), { name: 'AbortError', code: 20 }), new TypeError('Failed to fetch'), new RangeError('Invalid typed array length: 12'), null, 'texte', { code: 'bizarre' }].map(m);
  check('jamais un message technique en anglais ; les nôtres passent tels quels', anglais.every(t => /^Le jeu n’a pas pu démarrer sur ce téléphone/.test(t)) && m(Object.assign(new Error('Ce terrain n’est pas encore en ligne.'), { code: 'absent' })) === 'Ce terrain n’est pas encore en ligne.' && /^Un fichier du terrain est abîmé.* il sera repris/.test(m({ code: 'abime', chemin: 'nature/plantes.bin' })) && m(Object.assign(new Error('Un fichier du décor est abîmé.'), { code: 'abime' })) === 'Un fichier du décor est abîmé.', anglais);
}
check('un verrou dit ce qui manque, et laisse passer', /S’ouvre avec 27 étoiles/.test(mots('riche missions chapitre fermé')) && /Il vous manque 19 étoiles/.test(mots('riche missions chapitre fermé')) && /data-a="ouvrir" data-v="trial"/.test(de('riche missions chapitre fermé')), mots('riche missions chapitre fermé').slice(-500));
check('le garage explique la roue en l’air', /tourne dans le vide/.test(mots('garage sanglier 4rmtrue')) && /la machine passe/.test(mots('garage tarasque bloquetrue')) && /Les deux roues arrière/.test(mots('garage sauterelle 4rmtrue')) && Object.keys(mod.MACHINES).every(v => ['Roues motrices', 'Gammes', 'Blocage', 'Treuil', 'Débattement', 'Poids'].every(x => mots('garage ' + v + ' 2rmfalse').indexOf(x) !== -1)));
check('le schéma montre les roues qui poussent', mod._poussent('sanglier', '2rm', false).join() !== mod._poussent('sanglier', '4rm', false).join() && mod._poussent('sanglier', '4rm', true).join() !== mod._poussent('sanglier', 'bloque', true).join(), [mod._poussent('sanglier', '2rm', false), mod._poussent('sanglier', '4rm', true), mod._poussent('sanglier', 'bloque', true)]);
check('le bilan : étoiles et suite, ou temps et écart au record', /2 nouvelles étoiles/.test(mots('bilan réussi')) && /Mission suivante/.test(mots('bilan réussi')) && /moteur s’est noyé/.test(mots('bilan manqué')) && /Nouveau record 3 min 05,42 13,68 s de mieux/.test(mots('bilan record')) && /À 5,08 s du record .*\+ 5 s/.test(mots('bilan chrono')), [mots('bilan record').slice(0, 200), mots('bilan chrono').slice(0, 200)]);
check('la manche : à qui, quel temps battre, puis le podium', /Entre les galets Tarasque, Estéron Passez le téléphone à Léa/.test(mots('passe')) && /C’est moi, en route À battre : 55,50 s, Tom/.test(mots('passe')) && /Tom : 55,50 s, en tête/.test(mots('passe')) && /Tom gagne la manche/.test(mots('podium')) && /data-a="terminer"/.test(de('podium')) && /Voir le podium/.test(mots('manche finie')) && /le terrain gagne/.test(mots('podium vide')), mots('passe').slice(0, 300));
check('rien ne parle d’avion hors des crédits', pages.every(x => !/\bvols?\b|avions?\b|atterri|pilotage/i.test(nu(x[1]).replace(/décor de Ciel d’Azur/, ''))), pages.filter(x => /\bvols?\b|avions?\b|atterri|pilotage/i.test(nu(x[1]).replace(/décor de Ciel d’Azur/, ''))).map(x => x[0]));
check('des temps lisibles', [59.999, 60, 185.42, 5, 3599.996].map(mod._chrono).join('|') === '1\u00a0min\u00a000,00|1\u00a0min\u00a000,00|3\u00a0min\u00a005,42|5,00\u00a0s|60\u00a0min\u00a000,00', [59.999, 60, 185.42, 5, 3599.996].map(mod._chrono));
check('les prénoms ne peuvent pas injecter de code', (() => { const f = copie(riche); f.tour.noms = ['A&B', 'x"y']; const h = mod._html(mod._assainit(f), 'passe'); return h.indexOf('A&B') === -1 && h.indexOf('A&amp;B') !== -1 && h.indexOf('x"y') === -1; })());

/* ============ branchements ============ */
console.log('--- Branchements dans l’appli ---');
const sw = lisTexte('sw.js'), index = lisTexte('index.html'), appli = lisTexte('js/app.js'), sur = (f, t) => t.indexOf("'" + f + "'") !== -1;
const bloc = nom => sw.slice(sw.indexOf('var ' + nom + ' = ['), sw.indexOf('];', sw.indexOf('var ' + nom + ' = ['))).replace(/\/\/.*$/gm, ''), assets = bloc('ASSETS'), legers = bloc('LEGERS');
const images = fs.readdirSync(path.join(ROOT, 'img')).filter(f => /^quad-.*\.webp$/.test(f)).map(f => 'img/' + f), scripts = fs.readdirSync(path.join(ROOT, 'js/sim')).filter(f => /^quad-.*\.js$/.test(f)).map(f => 'js/sim/' + f);
check('photos du menu (' + mod.IMAGES.length + ') : toutes là, 60 Ko au plus, gardées hors ligne ; aucune oubliée', mod.IMAGES.every(n => images.indexOf('img/quad-' + n + '.webp') !== -1 && fs.statSync(path.join(ROOT, 'img/quad-' + n + '.webp')).size <= 60 * 1024) && images.every(f => sur(f, legers) && mod.IMAGES.indexOf(f.slice(9, -5)) !== -1), images);
check('le menu, sa feuille et le chargeur s’installent avec l’appli', ['js/games/quad.js', 'css/games/quad.css', 'js/sim/quad-charge.js', 'js/sim/charge.js'].every(f => sur(f, assets) && existe(f)));
const annonces = (legers.match(/'[^']*quad-[^']*'/g) || []).map(x => x.slice(1, -1)), besoin = charge._SCRIPTS.quad.map(n => 'js/sim/' + n + '.js'), quads = besoin.filter(f => /quad-/.test(f));
check('le service worker n’annonce que des fichiers présents', annonces.every(existe), annonces.filter(f => !existe(f)));
const oublies = scripts.filter(f => f !== 'js/sim/quad-charge.js' && annonces.indexOf(f) === -1);
if (existe('js/sim/quad-jeu.js')) check('le jeu 3D est là : tous ses scripts existent et se gardent hors ligne', besoin.every(existe) && besoin.every(f => sur(f, legers)) && !oublies.length, [besoin.filter(f => !existe(f)), oublies]);
else console.log('  --  jeu 3D pas encore livré ; il manque : ' + quads.filter(f => !existe(f)).join(', ') + (oublies.length ? ' ; à inscrire dans LEGERS de sw.js : ' + oublies.join(', ') : ''));
check('scripts du jeu : « outils » d’abord, « quad-jeu » en dernier, chacun reconnu s’il est déjà là', charge._SCRIPTS.quad[0] === 'outils' && charge._SCRIPTS.quad[besoin.length - 1] === 'quad-jeu' && new Set(charge._SCRIPTS.quad).size === besoin.length && charge._SCRIPTS.quad.every(n => charge._GLOBAL[n]) && charge._SCRIPTS.quad.indexOf('quad-charge') === -1 && !charge._SCRIPTS.quad.some(n => /avion|cockpit/.test(n)));
const hors = scripts.filter(f => f !== 'js/sim/quad-charge.js' && besoin.indexOf(f) === -1);
if (hors.length) console.log('  --  présents, mais pas chargés par SCRIPTS.quad (js/sim/charge.js) : ' + hors.join(', '));
if (existe('js/sim/quad-physique.js')) { // le garage ne raconte pas d’histoires : ses chiffres sont ceux de la conduite (docs/JEU-QUAD.md, § 5.2)
  const V = (require(path.join(ROOT, 'js/sim/quad-physique.js')) && GG.sim.quadPhysique || {}).VEHICULES || {}, faux = [];
  Object.keys(mod.MACHINES).forEach(k => {
    const m = mod.MACHINES[k], v = V[k], cm = x => Math.round(x * 100), dit = (n, a, b) => { if (b !== undefined && !isNaN(b) && Math.abs(a - b) > 0.6) faux.push(k + ' ' + n + ' : ' + a + ' au garage, ' + b + ' en conduite'); };
    if (!v) { faux.push(k + ' : inconnu de la conduite'); return; }
    dit('masse', m.kg, v.masse); dit('puissance', m.kw, v.moteur && v.moteur.puissance); dit('vitesse', m.v, v.vmax); dit('vitesse en courte', m.courte, v.vmaxL || 0); dit('garde', m.garde, v.garde && cm(v.garde));
    dit('longueur', m.long, v.gabarit && cm(v.gabarit.l)); dit('débattement', m.deb, v.debattement && v.debattement.ar && cm(v.debattement.ar[0] + v.debattement.ar[1])); if (/^Oui/.test(m.treuil) !== !!v.treuil) faux.push(k + ' : treuil');
  });
  check('le garage et la conduite donnent les mêmes chiffres', !faux.length, faux);
}
if (existe('js/sim/quad-missions.js')) { // les mêmes identifiants des deux côtés
  const D = (require(path.join(ROOT, 'js/sim/quad-missions.js')) && GG.sim.quadMissions || {}).DEFS;
  if (D) check('chaque mission du menu a son tracé', M.every(m => D[m.id]) && mod.PARCOURS.every(m => D[m.id]), M.filter(m => !D[m.id]).map(m => m.id));
}
const rang = f => index.indexOf('src="' + f + '"'), feuille = index.indexOf('css/games/quad.css');
check('au démarrage : l’inclinaison et les deux chargeurs avant le menu, chacun une seule fois', ['js/sim/inclinaison.js', 'js/sim/charge.js', 'js/sim/quad-charge.js'].every(f => rang(f) > 0 && rang(f) < rang('js/games/quad.js') && index.split('src="' + f + '"').length === 2) && index.split('js/games/quad.js').length === 2 && rang('js/games/quad.js') < rang('js/app.js'));
check('la feuille du menu vient après celle de l’écran 3D commun', feuille > index.indexOf('css/games/avion.css') && index.split('css/games/quad.css').length === 2);
check('rangé avec les simulateurs', /id: 'simulation'[^}]*jeux: \[[^\]]*'quad'/.test(appli));
const credits = nu(de('neuf reglages')), licences = index.slice(index.indexOf('class="licences"'), index.indexOf('Tout le reste'));
check('sources citées dans le jeu, et en résumé à l’accueil', ['LiDAR HD', 'BD ORTHO', 'BD TOPO', 'IGN', 'Etalab 2.0', 'CC0', 'Three.js'].every(x => credits.indexOf(x) !== -1) && /Crampons/.test(licences) && ['IGN', 'Etalab 2.0', 'CC0', 'Three.js'].every(x => licences.indexOf(x) !== -1), [credits.slice(-900), licences.slice(-500)]);
check('les deux chaînes de vérification jouent ces essais', ['.github/workflows/tests.yml', '.github/workflows/pages.yml'].every(f => /node tests\/test_quad\.js/.test(lisTexte(f))));
const TABLE = existe('data/quad/quad.json') ? JSON.parse(lisTexte('data/quad/quad.json')) : null;
if (TABLE) {
  const t = QC._saine(TABLE), tailles = Object.keys(t.fichiers).filter(f => !existe('data/quad/' + f) || fs.statSync(path.join(ROOT, 'data/quad', f)).size !== t.fichiers[f]), lourd = Object.keys(t.cartes).map(k => QC._total(QC._liste(t, k, ['sanglier'])));
  check('quad.json annonce les vraies tailles, sinon relancer outils/quad/table.py (' + Object.keys(t.fichiers).length + ' fichiers, ' + QC.mo(QC._total(QC._liste(t))) + ' en tout, ' + QC.mo(Math.max.apply(null, lourd)) + ' au plus pour rouler)', !tailles.length && Object.keys(t.fichiers).length === Object.keys(TABLE.fichiers).length, tailles);
  check('les trois terrains du menu y sont', Object.keys(mod.CARTES).every(k => t.cartes[k] && Object.keys(t.fichiers).some(f => f.indexOf('cartes/' + k + '-') === 0)));
  const tout = QC._liste(t, null, null, true), base = QC._liste(t).filter(f => !/-fin\.bin$/.test(f.chemin)); // les budgets du cahier (§ 3.3 et 3.4)
  check('9 Mo au plus pour la base, 19 avec le sol fin, 100 en tout', QC._total(base) <= 9e6 && QC._total(QC._liste(t)) <= 19.5e6 && QC._total(tout) <= 100e6, [QC._total(base), QC._total(QC._liste(t)), QC._total(tout)]);
  const loin = []; // les départs du menu sont ceux des terrains, au même endroit : quad-jeu les cherche par leur identifiant
  Object.keys(mod.DEPARTS).forEach(k => {
    const f = 'data/quad/cartes/' + k + '-sol.bin'; if (!existe(f)) return;
    const b = fs.readFileSync(path.join(ROOT, f)), meta = JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString('utf8')).meta;
    mod.DEPARTS[k].forEach(x => { const v = (meta.departs || []).find(q => q.id === x[0]), e = v ? Math.hypot(v.x - TABLE.cartes[k].x0 - x[2], v.z - TABLE.cartes[k].z0 - x[3]) : -1; if (e < 0 || e > 25 || v.nom !== x[1]) loin.push([k, x[0], v ? v.nom : 'introuvable', Math.round(e)]); });
    if ((meta.departs || []).length !== mod.DEPARTS[k].length || meta.departs[0].id !== mod.CARTES[k].depart) loin.push([k, 'le terrain en a ' + (meta.departs || []).length + ', le premier est ' + ((meta.departs || [])[0] || {}).id]);
    // les altitudes, lues dans le relief : celles des départs à 4 m près, celles du terrain à 10 m près
    if (!existe(f.replace('-sol.bin', '-relief.bin')) || !existe('js/sim/quad-relief.js')) return;
    require(path.join(ROOT, 'js/sim/quad-relief.js'));
    const o = fs.readFileSync(path.join(ROOT, f.replace('-sol.bin', '-relief.bin'))), r = GG.sim.quadRelief.toutDeSuite(o.buffer.slice(o.byteOffset, o.byteOffset + o.length)); let bas = 32767, haut = -32768;
    for (let i = 0; i < r.h.length; i++) { if (r.h[i] < bas) bas = r.h[i]; if (r.h[i] > haut) haut = r.h[i]; }
    (meta.departs || []).forEach(q => { const x = mod.DEPARTS[k].find(y => y[0] === q.id), a = r.zero + r.h[Math.round(q.z - TABLE.cartes[k].z0) * r.n + Math.round(q.x - TABLE.cartes[k].x0)] * r.unite; if (x && Math.abs(a - x[4]) > 4) loin.push([k, q.id, 'est à ' + Math.round(a) + ' m']); });
    const dit = mod.CARTES[k].alt.replace(/\u202f/g, '').match(/\d+/g).map(Number), vrai = [r.zero + bas * r.unite, r.zero + haut * r.unite];
    if (Math.abs(dit[0] - vrai[0]) > 10 || Math.abs(dit[1] - vrai[1]) > 10) loin.push([k, 'va de ' + vrai.map(Math.round).join(' à ') + ' m']);
  });
  check('les départs de la sortie libre sont ceux des terrains : même nom, même endroit, même altitude', !loin.length, loin);
} else console.log('  --  data/quad/quad.json pas encore publié');

/* ============ chargeur : un faux réseau et un faux cache, réglables ============ */
const S = { fichiers: {}, journal: [], regle: null, mort: false, actifs: 0, deFront: 0 }, B = { boites: {}, plein: false };
const attends = ms => new Promise(f => setTimeout(f, ms));
function octets(nom, n) { const b = new Uint8Array(n); for (let i = 0, k = nom.length; i < n; i++) b[i] = k = (k * 31 + i + nom.charCodeAt(i % nom.length)) & 255; return b; }
/* regle(chemin, n) → { coupe: octets avant la coupure, gele: octets avant le silence, muet, code, tronque: octets envoyés, remplace: un autre contenu, entier, lent: ms par morceau } ; n : 1re, 2e… demande de ce fichier */
global.fetch = function (url, o) {
  o = o || {};
  const u = new URL(url), chemin = u.pathname.replace(/^\/(data\/quad\/)?/, ''), n = S.journal.filter(j => j.chemin === chemin).length, x = S.regle && S.regle(chemin, n) || {};
  S.journal.push({ chemin: chemin, v: u.search, marque: (o.headers || {})['x-gg-charge'], sur: o.cache === 'no-cache', douce: o.priority === 'low' });
  return new Promise((oui, non) => {
    const arret = () => non(Object.assign(new Error('annulé'), { name: 'AbortError' }));
    if (o.signal) { if (o.signal.aborted) return arret(); o.signal.addEventListener('abort', arret); }
    if (S.mort) return non(new TypeError('Failed to fetch'));
    if (x.muet) return null;
    const b = S.fichiers[chemin];
    if (!b || x.code) return oui(new Response('', { status: x.code || 404 }));
    const entier = x.remplace || b, envoi = x.tronque ? entier.subarray(0, x.tronque) : entier;
    let i = 0, fini = false;
    const clos = () => { if (!fini) { fini = true; S.actifs--; } };
    S.actifs++; S.deFront = Math.max(S.deFront, S.actifs);
    if (o.signal) o.signal.addEventListener('abort', clos);
    return oui(new Response(new ReadableStream({
      pull: k => attends(x.lent || 0).then(() => {
        if (x.coupe !== undefined && i >= x.coupe) { clos(); k.error(new TypeError('network error')); return null; }
        if (x.gele !== undefined && i >= x.gele) { clos(); return new Promise(() => {}); }
        if (i >= envoi.length) { clos(); k.close(); return null; }
        k.enqueue(envoi.subarray(i, i + 1000)); i += 1000;
        return null;
      }),
      cancel: clos
    }), { headers: { 'content-length': String(entier.length) } }));
  });
};
function Boite() { this.m = new Map(); }
Boite.prototype.keys = function () { return Promise.resolve(Array.from(this.m.keys()).map(url => ({ url: url }))); };
Boite.prototype.match = function (k) { const e = this.m.get(k.url || k); return Promise.resolve(e ? new Response(e) : undefined); };
Boite.prototype.put = function (k, rep) { return (typeof B.plein === 'function' ? B.plein(k.url || k) : B.plein) ? Promise.reject(new Error('QuotaExceededError')) : rep.blob().then(b => { this.m.set(k.url || k, b); }); };
Boite.prototype.delete = function (k) { return Promise.resolve(this.m.delete(k.url || k)); };
const faux = { open: n => Promise.resolve(B.boites[n] || (B.boites[n] = new Boite())), delete: n => { const y = n in B.boites; delete B.boites[n]; return Promise.resolve(y); }, keys: () => Promise.resolve(Object.keys(B.boites)) };
global.caches = faux;
global.createImageBitmap = b => b.size % 2 ? Promise.reject(new Error('image illisible')) : Promise.resolve({ octets: b.size });

const TAILLES = { 'cartes/barnabe-relief.bin': 9200, 'cartes/barnabe-sol.bin': 5100, 'cartes/barnabe-photo.webp': 4300, 'cartes/esterel-relief.bin': 9900, 'cartes/esterel-sol.bin': 6200, 'cartes/esterel-photo.webp': 4100, 'cartes/esteron-relief.bin': 8800, 'cartes/esteron-sol.bin': 5600, 'cartes/esteron-photo.webp': 4700,
  'matieres/couleur.webp': 7000, 'nature/plantes.bin': 2100, 'vehicules/sanglier.bin': 3300, 'vehicules/grillon.bin': 2500, 'vehicules/sauterelle.bin': 2900, 'vehicules/tarasque.bin': 4900, 'vehicules/tarasque-vitre.webp': 800, 'vehicules/pilote.bin': 1900 };
function publie(changes, version) { // ce que sert le site
  const f = Object.assign({}, TAILLES, changes), t = { version: version || 1, cartes: { barnabe: { nom: 'B' }, esterel: { nom: 'E' }, esteron: { nom: 'N' } }, fichiers: {} };
  S.fichiers = {};
  Object.keys(f).forEach(k => { S.fichiers[k] = octets(k, f[k]); t.fichiers[k] = f[k]; });
  S.fichiers['matieres/matieres.json'] = new TextEncoder().encode('{"roche":1}'); t.fichiers['matieres/matieres.json'] = 11;
  S.fichiers['quad.json'] = new TextEncoder().encode(JSON.stringify(t));
  return t;
}
const calme = async () => { for (let i = 0; i < 4000 && QC._enRoute(); i++) await attends(5); };                         // rien ne traîne d’une scène à l’autre
const rouvre = async () => { await calme(); QC.oublier(); S.journal = []; S.regle = null; S.mort = false; S.deFront = 0; B.plein = false; reseau(true); };      // l’appli fermée puis rouverte : le téléphone garde son cache
const neuf = async () => { await rouvre(); B.boites = {}; global.caches = faux; };                                              // un téléphone neuf
const demandes = () => S.journal.filter(j => j.chemin !== 'quad.json').map(j => j.chemin), range = () => Array.from((B.boites[QC.CACHE] || new Boite()).m.keys()).map(u => u.replace('http://x/data/quad/', '')).sort();
const rate = promesse => promesse.then(() => ({ code: 'aucune erreur' }), e => e);
const part = (carte, plus) => QC.jeu(Object.assign({ carte: carte, vehicules: ['grillon'], suite: false }, plus));
const somme = l => l.reduce((s, k) => s + (TAILLES[k] || 11), 0), COMMUNS = ['matieres/couleur.webp', 'matieres/matieres.json', 'nature/plantes.bin', 'vehicules/pilote.bin'], CARTE = k => ['relief.bin', 'sol.bin', 'photo.webp'].map(x => 'cartes/' + k + '-' + x);

(async function () {
  console.log('--- Chargeur des terrains ---');
  QC.base = 'http://x/';
  /* patience longue, sauf dans les essais qui la mesurent : une machine occupée ne doit rien faire échouer */
  const patience = o => Object.assign(QC._DELAIS, { silence: 20000, pause: 2, table: 20000, tableGardee: 20000, suite: 25 }, o);
  const jusqua = async f => { for (let i = 0; i < 2000 && !await f(); i++) await attends(10); return f(); };
  patience();
  const t1 = publie();
  check('table douteuse refusée, chemins suspects écartés', [null, {}, { fichiers: {} }, { cartes: {} }, 'x'].every(x => { try { QC._saine(x); return false; } catch (e) { return true; } }) && Object.keys(QC._saine({ cartes: {}, fichiers: { 'a/b.bin': 3, '../x': 4, '/etc': 5, 'a/../b': 6, 'c.bin': -1, 'd.bin': 'x' } }).fichiers).join() === 'a/b.bin');
  const noms = l => l.map(f => f.chemin), l1 = QC._liste(QC._saine(t1), 'barnabe', ['grillon']);
  check('une carte et une machine : rien de plus, le relief d’abord', noms(l1).slice().sort().join() === CARTE('barnabe').concat(COMMUNS, 'vehicules/grillon.bin').sort().join() && l1[0].chemin === 'cartes/barnabe-relief.bin', noms(l1));
  check('le sol fin (« -fin.bin ») vient toujours avec sa carte, la haute finesse seulement si on la demande', QC._liste({ version: 1, fichiers: { 'cartes/barnabe-fin.bin': 9, 'cartes/barnabe-photo-hd.bin': 9, 'cartes/esterel-fin.bin': 9 } }, 'barnabe', ['grillon']).map(f => f.chemin).join() === 'cartes/barnabe-fin.bin');
  check('les pièces d’une machine viennent avec elle', noms(QC._liste(QC._saine(t1), 'esterel', ['tarasque'])).filter(x => /vehicules/.test(x)).sort().join() === 'vehicules/pilote.bin,vehicules/tarasque-vitre.webp,vehicules/tarasque.bin');
  check('adresses versionnées par la taille, et par la version de la table', l1[0].url === 'http://x/data/quad/cartes/barnabe-relief.bin?v=9200' && /\?v=9200-3$/.test(QC._liste(QC._saine(publie({}, 3)), 'barnabe', [])[0].url));

  publie(); await neuf();
  const besoin1 = CARTE('barnabe').concat(COMMUNS, 'vehicules/grillon.bin');
  let po = await QC.poids(), po1 = await QC.poids('barnabe', ['grillon']);
  check('peser un téléphone neuf : le tout, une carte, une machine', po.vide && po.octets === po.manquants && po.octets === somme(Object.keys(TAILLES)) + 11 && po.reste === 0 && po1.manquants === somme(besoin1) && po1.reste === po.octets - po1.octets && Object.keys(po.cartes).length === 3 && po.communs.manquants + po.cartes.barnabe.manquants + po.machines.grillon.manquants === po1.manquants && po.machines.tarasque.octets === 5700 && !po.cartes.barnabe.entame && !demandes().length, [po, po1]);
  check('… et le détail ne compte rien deux fois', [po.cartes, po.machines].reduce((s, o) => s + Object.keys(o).reduce((q, k) => q + o[k].octets, 0), po.communs.octets) === po.octets && po.communs.octets === somme(COMMUNS), po);
  const vus = []; let pq = await part('barnabe', { progres: (f, t, x) => vus.push([f, t, x]) });
  const der = vus[vus.length - 1];
  check('premier départ : chaque fichier demandé une fois, au site lui-même, marqué pour le service worker', demandes().slice().sort().join() === besoin1.slice().sort().join() && S.journal.every(j => j.marque === '1' && j.sur) && S.deFront <= 4, S.journal);
  check('la progression monte sans dépasser, et dit ce qui arrive', der[0] === der[1] && der[1] === somme(besoin1) && vus.every((x, i) => x[0] <= x[1] && (!i || !vus[i - 1][1] || x[0] >= vus[i - 1][0])) && vus.some(x => /relief/.test(x[2])) && vus.length > 20, der);
  check('tout est rangé, avec sa table', range().length === besoin1.length + 1 && range().indexOf('quad.json') !== -1);
  const b1 = await pq.tampon('cartes/barnabe-relief.bin'), b2 = await pq.tampon('cartes/barnabe-relief.bin');
  check('ce que le jeu reçoit : une copie neuve à chaque appel, intacte', b1 !== b2 && Buffer.from(b1).equals(Buffer.from(octets('cartes/barnabe-relief.bin', 9200))) && (await pq.json('matieres/matieres.json')).roche === 1 && (await pq.image('cartes/barnabe-photo.webp')).octets === 4300 && pq.carte === 'barnabe' && !!pq.table.cartes.barnabe);
  check('… et dit ce qui n’existe pas', pq.a('nature/plantes.bin') && !pq.a('nature/fleurs.bin') && (await rate(pq.tampon('nature/fleurs.bin'))).code === 'absent' && (await rate(part('lune'))).code === 'absent');

  await neuf(); await Promise.all([QC.poids(), QC.poids('barnabe', ['grillon']), part('barnabe')]);
  check('trois questions en même temps ne lisent la table qu’une fois', S.journal.filter(j => j.chemin === 'quad.json').length === 1, S.journal.length);
  await rouvre(); await part('barnabe');
  check('la fois d’après : plus rien à télécharger', !demandes().length && (await QC.poids('barnabe', ['grillon'])).manquants === 0 && !(await QC.poids()).vide);
  await rouvre(); await part('esterel', { vehicules: ['tarasque'] });
  check('une autre carte, une autre machine : seulement ce qui manque', demandes().slice().sort().join() === CARTE('esterel').concat('vehicules/tarasque.bin', 'vehicules/tarasque-vitre.webp').sort().join(), demandes());
  await rouvre(); reseau(false);
  pq = await part('esterel');
  const seul = await rate(part('esteron'));
  check('hors ligne : ce qui est là se joue sans rien demander', !S.journal.length && (await pq.tampon('cartes/esterel-sol.bin')).byteLength === 6200);
  check('… le reste dit pourquoi, et combien', seul.code === 'hors-ligne' && /hors ligne/.test(seul.message) && /Mo\)/.test(seul.message), seul.message);

  console.log('--- Chargeur : coupures, délais, annulation ---');
  await neuf(); S.regle = f => (f === 'cartes/barnabe-sol.bin' ? { coupe: 2000 } : null);
  let coups = 0, e = await rate(part('barnabe', { progres: () => { coups++; } })); const coupsLa = coups, partis = S.journal.length; await calme(); const arrives = range();
  check('… plus aucun fichier commencé en silence, et la jauge ne bouge plus', S.journal.length === partis && coups === coupsLa && arrives.length < besoin1.length, [partis, S.journal.length, coupsLa, coups, arrives]);
  check('réseau coupé : trois essais, puis un message ; ce qui est arrivé est gardé', e.code === 'reseau' && S.journal.filter(j => j.chemin === 'cartes/barnabe-sol.bin').length === 3 && arrives.length >= 3 && !arrives.some(x => /barnabe-sol/.test(x)), [e.code, arrives]);
  await rouvre(); check('… et le menu sait que ce terrain est entamé', (await QC.poids('barnabe', ['grillon'])).cartes.barnabe.entame === true && !(await QC.poids()).cartes.esterel.entame);
  let total = -1; const devant = besoin1.filter(x => !arrives.some(y => y.indexOf(x) === 0));
  await part('barnabe', { progres: (f, t) => { if (total < 0 && t) total = t; } });
  check('… la reprise ne redemande que le reste, et l’annonce juste', demandes().slice().sort().join() === devant.sort().join() && total === somme(devant), [demandes(), total]);
  await neuf(); S.regle = (f, n) => (f === 'cartes/barnabe-relief.bin' && !n ? { coupe: 4000 } : null); const pas = [];
  await part('barnabe', { progres: (f, t) => pas.push([f, t]) });
  check('une coupure brève passe inaperçue, et la jauge reste juste', pas.every(x => x[0] <= x[1]) && pas[pas.length - 1][0] === somme(besoin1) && range().length === besoin1.length + 1);
  await neuf(); patience({ silence: 400 }); S.regle = (f, n) => (f === 'cartes/barnabe-relief.bin' && !n ? { gele: 3000 } : f === 'nature/plantes.bin' && !n ? { muet: true } : null);
  let h = Date.now(); await part('barnabe'); h = Date.now() - h; patience();
  check('une connexion figée, ou muette, est tenue pour morte puis reprise', h >= 390 && S.journal.filter(j => /relief/.test(j.chemin)).length >= 2 && S.journal.filter(j => /plantes/.test(j.chemin)).length >= 2 && range().length === besoin1.length + 1, h);
  await neuf(); S.regle = f => (f === 'nature/plantes.bin' ? { tronque: 900 } : null); e = await rate(part('barnabe'));
  check('un fichier incomplet est refusé, jamais rangé', e.code === 'reseau' && !range().some(x => /plantes/.test(x)));
  await neuf(); S.regle = f => (f === 'nature/plantes.bin' ? { code: 503 } : null);
  check('un serveur en panne aussi', (await rate(part('barnabe'))).code === 'reseau' && !range().some(x => /plantes/.test(x)));
  await neuf(); S.regle = f => (f === 'quad.json' ? null : /relief/.test(f) ? { gele: 3000 } : { lent: 4 });      // le relief n’arrivera jamais : sans l’annulation, on attendrait vingt secondes
  const stop = new AbortController(); setTimeout(() => stop.abort(), 30); h = Date.now();
  e = await rate(part('barnabe', { signal: stop.signal })); h = Date.now() - h;
  await attends(40); const avant = S.journal.length; await attends(40);
  check('annuler s’arrête net, sans rien ranger à moitié', e.code === 'annule' && h < 15000 && S.journal.length === avant && !range().some(x => /relief/.test(x)), [e.code, h, range()]);
  S.regle = null; await part('barnabe');
  check('… et l’on repart aussitôt', (await QC.poids('barnabe', ['grillon'])).manquants === 0);
  await neuf(); S.regle = () => ({ lent: 1 });
  await Promise.all([part('barnabe'), part('barnabe')]);
  check('deux demandes en même temps ne téléchargent qu’une fois', demandes().length === besoin1.length, demandes().length);
  await neuf(); S.regle = () => ({ lent: 3 });
  { const un = new AbortController(), a = rate(part('barnabe', { signal: un.signal })); await attends(15); un.abort(); const b = part('barnabe'); check('annuler puis relancer aussitôt aboutit', (await a).code === 'annule' && !!(await b).a('nature/plantes.bin')); }

  console.log('--- Chargeur : ce qui arrive est bien le terrain, et rien d’autre ---');
  const crie = console.warn, plaintes = []; console.warn = t => plaintes.push(String(t));
  publie(); await neuf(); S.regle = f => (f === 'cartes/barnabe-sol.bin' ? { remplace: octets('<html>portail', 1200) } : null);
  e = await rate(part('barnabe')); await calme();
  check('la page d’un réseau d’hôtel à la place d’un terrain : jamais rangée, demandée une seule fois, et une phrase claire', e.code === 'autre' && /s’identifier/.test(e.message) && !range().some(x => /barnabe-sol/.test(x)) && S.journal.filter(j => j.chemin === 'cartes/barnabe-sol.bin').length === 1, [e.code, e.message, range()]);
  check('… la table est relue, et la console dit quel fichier, et quel outil relancer', S.journal.filter(j => j.chemin === 'quad.json').length === 2 && plaintes.length === 1 && /cartes\/barnabe-sol\.bin pèse 1200 octets, la table en annonce 5100 \(outils\/quad\/table\.py\)/.test(plaintes[0]), plaintes);
  S.regle = null; await part('barnabe');
  check('… une fois identifié, on finit, sans reprendre ce qui était venu', range().length === besoin1.length + 1 && S.journal.filter(j => j.chemin === 'cartes/barnabe-relief.bin').length === 1);
  await neuf(); let bouge = false; S.regle = f => { if (f === 'cartes/barnabe-sol.bin' && !bouge) { bouge = true; publie({ 'cartes/barnabe-sol.bin': 5150 }); } return null; };
  pq = await part('barnabe');
  check('le site change pendant le téléchargement : le départ aboutit avec la version neuve', bouge && pq.table.fichiers['cartes/barnabe-sol.bin'] === 5150 && (await pq.tampon('cartes/barnabe-sol.bin')).byteLength === 5150 && range().filter(x => /barnabe-sol/.test(x)).join() === 'cartes/barnabe-sol.bin?v=5150' && S.journal.filter(j => j.chemin === 'cartes/barnabe-relief.bin').length === 1, S.journal.map(j => j.chemin));
  console.warn = crie;
  publie(); await neuf(); await part('barnabe'); await rouvre();
  const adr = 'http://x/data/quad/nature/plantes.bin?v=2100'; B.boites[QC.CACHE].m.set(adr, new Blob([octets('autre chose', 900)]));
  pq = await part('barnabe');
  check('un fichier mal rangé se répare à la lecture, lui seul', Buffer.from(await pq.tampon('nature/plantes.bin')).equals(Buffer.from(octets('nature/plantes.bin', 2100))) && demandes().join() === 'nature/plantes.bin' && B.boites[QC.CACHE].m.get(adr).size === 2100, demandes());
  await rouvre(); await QC.jeter({ carte: 'barnabe', vehicules: ['grillon'], chemin: 'nature/plantes.bin' });
  const unSeul = (await QC.poids('barnabe', ['grillon'])).manquants; await QC.jeter({ carte: 'barnabe', vehicules: ['grillon'] });
  check('un fichier que le jeu ne sait pas lire est jeté : lui seul s’il est nommé, sinon tout ce départ', unSeul === 2100 && (await QC.poids('barnabe', ['grillon'])).manquants === somme(besoin1), unSeul);

  console.log('--- Chargeur : table, versions, ménage ---');
  await neuf(); await part('barnabe'); await rouvre(); patience({ tableGardee: 60 }); S.regle = f => (f === 'quad.json' ? { muet: true } : null); h = Date.now(); await part('barnabe'); h = Date.now() - h;
  check('table qui ne vient pas : on roule vite avec celle que l’on a', h < 15000 && !demandes().length, h);
  await neuf(); patience({ table: 60 }); S.regle = f => (f === 'quad.json' ? { muet: true } : null);
  check('… et sans rien au téléphone, un message', (await rate(QC.poids())).code === 'reseau'); patience();
  await neuf(); delete S.fichiers['quad.json']; check('terrains pas encore publiés : dit simplement', (e = await rate(QC.poids())).code === 'absent' && /pas encore en ligne/.test(e.message));
  await neuf(); S.fichiers['quad.json'] = new TextEncoder().encode('<html>'); check('table illisible : une erreur de réseau, rien de rangé', (await rate(QC.poids())).code === 'reseau' && !range().length);

  publie(); await neuf(); await part('barnabe'); await rouvre(); publie({ 'cartes/barnabe-sol.bin': 5150 });
  check('une mise à jour s’annonce à son juste poids', (await QC.poids('barnabe', ['grillon'])).manquants === 5150);
  await part('barnabe');
  check('… ne reprend que le fichier qui a changé, et jette l’ancien', demandes().join() === 'cartes/barnabe-sol.bin' && range().filter(x => /barnabe-sol/.test(x)).join() === 'cartes/barnabe-sol.bin?v=5150');
  await rouvre(); publie({ 'cartes/barnabe-sol.bin': 5150 }, 2); await part('barnabe');
  check('version augmentée : tout est repris, rien d’ancien ne reste', demandes().length === besoin1.length && range().filter(x => x !== 'quad.json').every(x => /-2$/.test(x)), range());

  publie(); await neuf(); await part('barnabe'); await part('esterel');
  await rouvre(); publie({ 'cartes/barnabe-relief.bin': 9300, 'cartes/esterel-relief.bin': 9950 }); await part('barnabe');
  const milieu = range();
  await rouvre(); reseau(false); pq = await part('esterel');
  check('mise à jour à moitié venue : aucun terrain perdu hors ligne', milieu.indexOf('cartes/esterel-relief.bin?v=9900') !== -1 && (await pq.tampon('cartes/esterel-relief.bin')).byteLength === 9900, milieu);
  await rouvre(); await part('esterel');
  check('… puis, une fois tout là, l’ancien s’en va, sans rien reprendre deux fois', demandes().join() === 'cartes/esterel-relief.bin' && !range().some(x => /9900|v=9200/.test(x)) && range().some(x => /9950/.test(x)) && range().some(x => /9300/.test(x)) && range().length === besoin1.length + 4, [demandes(), range()]);
  publie(); await neuf(); await part('barnabe'); await rouvre(); publie({ 'cartes/barnabe-photo.webp': 4400 }); S.regle = f => (/photo/.test(f) ? { coupe: 1000 } : null);
  pq = await part('barnabe');
  check('mise à jour impossible à finir : on roule avec l’ancienne', (await pq.image('cartes/barnabe-photo.webp')).octets === 4300 && pq.table.fichiers['cartes/barnabe-photo.webp'] === 4300);

  publie(); await neuf(); await part('barnabe'); await rouvre(); publie({ 'cartes/barnabe-relief.bin': 9300 });
  po = await QC.poids('barnabe', ['grillon']); const enLigne = [po.manquants, po.avant, po.cartes.barnabe.avant].join();                  // l’appli s’ouvre avec Internet, et lit la table neuve…
  pq = await part('barnabe', { avant: true }); const rienPris = demandes().length;
  check('une mise à jour attend : la version d’avant se joue tout de suite si on la préfère', enLigne === '9300,true,true' && !rienPris && pq.table.fichiers['cartes/barnabe-relief.bin'] === 9200 && (await pq.tampon('cartes/barnabe-relief.bin')).byteLength === 9200, [enLigne, demandes()]);
  reseau(false); po = await QC.poids('barnabe', ['grillon']); pq = await part('barnabe');                                                // … puis le train entre dans le tunnel
  check('… et hors ligne, il ne manque rien', po.manquants === 0 && po.avant && po.cartes.barnabe.manquants === 0 && (await pq.tampon('cartes/barnabe-relief.bin')).byteLength === 9200 && !demandes().length && (await QC.poids('esterel', ['grillon'])).manquants > 0, po);

  console.log('--- Chargeur : la suite, la place, les fichiers abîmés ---');
  publie(); await neuf(); await part('barnabe', { suite: true }); await attends(150);
  check('un téléphone qui ne dit rien de sa connexion (Safari) : rien ne part sans un oui', demandes().length === besoin1.length, demandes().length);
  await neuf(); reseau(true, { type: 'cellular', effectiveType: '4g' }); await part('barnabe', { suite: true }); await attends(150);
  check('… ni sur le forfait', demandes().length === besoin1.length, demandes().length);
  await neuf(); reseau(true, { type: 'wifi', effectiveType: '4g' }); await part('barnabe', { suite: true });
  check('… mais en Wi-Fi annoncé comme tel, le reste vient seul', await jusqua(async () => (await QC.poids()).manquants === 0));
  await neuf(); await part('barnabe', { suite: true, accord: true });
  const juste = demandes().length; await jusqua(async () => (await QC.poids()).manquants === 0); const apres = S.journal.slice(1 + juste);
  check('le reste vient ensuite, un fichier à la fois, en basse priorité', juste === besoin1.length && apres.filter(j => j.chemin !== 'quad.json').length === Object.keys(TAILLES).length + 1 - besoin1.length && apres.every(j => j.douce || j.chemin === 'quad.json') && (await QC.poids()).manquants === 0, [juste, apres.length]);
  await neuf(); reseau(true, { effectiveType: '3g', saveData: true }); await part('barnabe', { suite: true, accord: true }); await attends(120);
  check('… jamais sur une connexion lente ou économe, même avec un oui', demandes().length === besoin1.length);
  await neuf(); S.regle = f => (/esterel|esteron/.test(f) ? { lent: 8 } : null); await part('barnabe', { suite: true, accord: true }); await jusqua(async () => S.journal.some(j => j.douce)); const avantLui = S.journal.length; await part('esteron', { vehicules: ['sanglier'] });
  check('… et laisse passer le joueur s’il choisit une autre carte', S.journal.slice(0, avantLui).some(j => j.douce) && S.journal.slice(avantLui).some(j => /esteron-relief/.test(j.chemin)) && !S.journal.slice(avantLui).some(j => j.douce), S.journal.slice(avantLui));
  await neuf(); S.regle = f => (/tarasque\.bin/.test(f) ? { gele: 1000 } : null);
  { const moi = new AbortController(), tout = rate(QC.suite({ force: true, signal: moi.signal })); await jusqua(async () => S.journal.some(j => /tarasque\.bin/.test(j.chemin))); await part('barnabe');
    check('« Tout garder » aussi laisse passer le joueur', (await tout).code === 'annule' && !moi.signal.aborted && (await QC.poids('barnabe', ['grillon'])).manquants === 0 && (await QC.poids()).manquants > 0, (await tout).message); }
  await neuf(); let dernier = null; const fait = await QC.suite({ force: true, progres: (f, t) => { dernier = [f, t]; } });
  check('« Tout garder hors ligne » va au bout et le dit', fait.complet && dernier[0] === dernier[1] && dernier[1] === somme(Object.keys(TAILLES)) + 11 && (await QC.poids()).manquants === 0, dernier);
  check('un téléphone qui garde tout le dit', !QC.plein());
  await QC.effacer(); po = await QC.poids(); check('rendre la place : plus rien sur le téléphone', po.vide && po.manquants === po.octets && !(QC.CACHE in B.boites && B.boites[QC.CACHE].m.size));
  await neuf(); B.plein = true; pq = await part('barnabe');
  check('téléphone plein : on roule quand même, le temps de la séance', (await pq.tampon('cartes/barnabe-relief.bin')).byteLength === 9200 && !range().length && (await QC.poids('barnabe', ['grillon'])).manquants === 0 && QC.plein() && (await rate(QC.suite({ force: true }))).code === 'place');
  const lus = S.journal.length; await part('barnabe', { suite: true, accord: true }); await attends(120);
  check('… sans rien reprendre d’un départ à l’autre, ni remplir la mémoire du reste du jeu', S.journal.length === lus, S.journal.length - lus);
  await neuf(); global.caches = undefined; pq = await part('barnabe');
  check('sans cache du tout (navigation privée) : pareil', (await pq.json('matieres/matieres.json')).roche === 1);
  await neuf(); global.caches = Object.assign({}, faux, { open: () => Promise.reject(Object.assign(new Error('The operation is insecure.'), { name: 'SecurityError' })) }); await QC.poids(); const avantTout = QC.plein(); pq = await part('barnabe', { suite: true, accord: true }); await attends(120);
  check('un navigateur qui refuse d’ouvrir son cache : on le sait avant le premier téléchargement, on roule, et le reste du jeu ne vient pas pour rien', avantTout && QC.plein() && (await pq.tampon('cartes/barnabe-relief.bin')).byteLength === 9200 && (await rate(QC.suite({ force: true }))).code === 'place' && demandes().slice().sort().join() === besoin1.slice().sort().join(), [avantTout, demandes()]);
  global.caches = faux; await QC.poids(); check('… et si ce refus n’était que passager, on n’en parle plus', !QC.plein());
  { let rangs = 0; await neuf(); B.plein = () => ++rangs > 2; e = await rate(QC.suite({ force: true }));
    check('« Tout garder » sur un téléphone qui se remplit : on s’arrête là, sans prendre le reste pour rien', e.code === 'place' && /ne peut pas tout garder/.test(e.message) && range().length === 2 && demandes().length <= 5, [e.message, demandes(), range()]); }
  await neuf(); S.fichiers['matieres/matieres.json'] = new TextEncoder().encode('{"roche":12'.slice(0, 11)); pq = await part('barnabe'); e = await rate(pq.json('matieres/matieres.json')); S.fichiers['matieres/matieres.json'] = new TextEncoder().encode('{"roche":1}');
  check('un fichier abîmé sur le téléphone est jeté, puis repris', e.code === 'abime' && e.chemin === 'matieres/matieres.json' && !range().some(x => /matieres\.json/.test(x)) && (await pq.json('matieres/matieres.json')).roche === 1, e.message);
  QC.oublier();

  console.log('--- Chargeur : la haute finesse, seulement pour qui la demande (docs/JEU-QUAD.md, § 3.4) ---');
  const FINES = { 'cartes/barnabe-photo-hd.bin': 13100, 'cartes/esterel-photo-hd.bin': 12900, 'matieres/matieres-hd.bin': 9700, 'vehicules/grillon-hd.bin': 4400, 'vehicules/tarasque-hd.bin': 4500, 'vehicules/pilote-hd.bin': 3900 };
  const LES = ['cartes/barnabe-photo-hd.bin', 'matieres/matieres-hd.bin', 'vehicules/grillon-hd.bin', 'vehicules/pilote-hd.bin'], fines = () => demandes().filter(x => /-hd\.bin$/.test(x)), pesees = LES.reduce((s, k) => s + FINES[k], 0);
  publie(FINES); await neuf(); po = await QC.poids(); po1 = await QC.poids('barnabe', ['grillon']); pq = await part('barnabe', { suite: true, accord: true }); await jusqua(async () => (await QC.poids()).manquants === 0);
  check('sans la demander : ni dans les poids, ni au départ, ni dans la suite, ni en route', po.octets === somme(Object.keys(TAILLES)) + 11 && po1.manquants === somme(besoin1) && po1.communs.octets === somme(COMMUNS) && !pq.a(LES[0]) && (await rate(pq.blob(LES[0]))).code === 'absent' && (await rate(pq.tampon(LES[1]))).code === 'absent' && !fines().length, [po.octets, po1.manquants, fines()]);
  await neuf(); po1 = await QC.poids('barnabe', ['grillon'], { hd: true });
  check('la demander : son poids est dit, au bon endroit', po1.manquants === somme(besoin1) + pesees && po1.cartes.barnabe.octets === somme(CARTE('barnabe')) + 13100 && po1.machines.grillon.octets === 2500 + 4400 && po1.communs.octets === somme(COMMUNS) + 9700 + 3900, po1);
  const phrases = []; let bout = null; pq = await part('barnabe', { hd: true, progres: (f, t, x) => { bout = [f, t]; if (phrases[phrases.length - 1] !== x) phrases.push(x); } });
  check('… elle vient après la base, et le jeu sait qu’elle est là', demandes().findIndex(x => /-hd/.test(x)) === besoin1.length && fines().slice().sort().join() === LES.slice().sort().join() && bout[0] === bout[1] && bout[1] === somme(besoin1) + pesees && /finesse/.test(phrases[phrases.length - 2]) && LES.every(pq.a) && !pq.a('cartes/esterel-photo-hd.bin') && (await pq.blob(LES[0])).size === 13100, [phrases, demandes()]);
  await rouvre(); reseau(false); pq = await part('barnabe'); check('… et reste sur le téléphone, même hors ligne', LES.every(pq.a) && (await pq.tampon(LES[0])).byteLength === 13100 && !S.journal.length);
  await rouvre(); publie(Object.assign({}, FINES, { 'cartes/barnabe-photo-hd.bin': 12800 })); pq = await part('barnabe');
  check('… une photo plus récente : rien ne part sans un oui, la périmée rend sa place, le reste ne bouge pas', !demandes().length && !pq.a(LES[0]) && pq.a(LES[1]) && !range().some(x => /photo-hd/.test(x)) && range().some(x => /matieres-hd/.test(x)), [demandes(), range()]);
  publie(FINES); await neuf(); S.regle = f => (/photo-hd/.test(f) ? { coupe: 3000 } : null); pq = await part('barnabe', { hd: true }); await calme();
  check('si elle ne peut pas venir, on roule sans', !pq.a(LES[0]) && pq.a('cartes/barnabe-relief.bin') && range().indexOf('quad.json') !== -1 && (await QC.poids('barnabe', ['grillon'])).manquants === 0 && (await rate(pq.blob(LES[0]))).code === 'absent', range());
  await neuf(); S.regle = f => (/-hd/.test(f) ? { lent: 5 } : null);
  { const arret = new AbortController(), d = rate(part('barnabe', { hd: true, signal: arret.signal })); await jusqua(async () => fines().length > 0); arret.abort(); check('le joueur peut l’arrêter : la base, elle, est déjà gardée', (await d).code === 'annule' && (await QC.poids('barnabe', ['grillon'])).manquants === 0); }
  await neuf(); B.plein = true; pq = await part('barnabe', { hd: true });
  check('téléphone plein : elle ne vient pas prendre la mémoire', !fines().length && !LES.some(pq.a) && (await pq.tampon('cartes/barnabe-relief.bin')).byteLength === 9200, fines());
  await neuf(); B.plein = u => /-hd\.bin/.test(u); await part('barnabe', { hd: true }); pq = await part('barnabe', { hd: true });
  check('… et si la place manque pendant qu’elle arrive : on s’arrête là, sans la garder en mémoire', fines().length <= 2 && !LES.some(pq.a) && QC.plein() && (await QC.poids('barnabe', ['grillon'])).manquants === 0, fines());
  await neuf(); await part('barnabe'); await rouvre(); reseau(false); { const totaux = []; pq = await part('barnabe', { hd: true, progres: (f, t) => totaux.push(t) }); check('hors ligne : on ne l’attend pas, et la jauge ne la compte pas', !Math.max.apply(null, totaux) && pq.a('cartes/barnabe-relief.bin') && !S.journal.length, [totaux, S.journal]); }
  await neuf(); { const r = await QC.suite({ force: true, hd: true }), p = await QC.poids(null, null, { hd: true }); check('tout garder, haute finesse comprise : tout y est, et plus rien ne manque', r.complet && !p.manquants && p.octets === somme(Object.keys(TAILLES)) + 11 + Object.keys(FINES).reduce((s, k) => s + FINES[k], 0) && Object.keys(FINES).every(k => range().some(x => x.indexOf(k + '?') === 0)), [p, range()]); }
  await neuf(); await part('barnabe', { hd: true }); await QC.jeter({ carte: 'barnabe', vehicules: ['grillon'] }); check('« jeter » un départ la jette aussi : un fichier illisible ne revient pas à chaque fois', range().join() === 'quad.json', range());
  publie(); QC.oublier();

  console.log('--- Le décor commun, sans ce qui ne sert qu’à l’avion ---');
  /* un petit décor : le relief, un carreau de sol, les pistes d’aérodrome, un poste de pilotage */
  const DECOR = 'gggames-3d-1', decor = (version, relief, aero) => {
    S.fichiers['data/cote-azur/monde.json'] = new TextEncoder().encode(JSON.stringify({ version: version, fichiers: { 'relief.bin': relief, 'sol/0_0.webp': 50, 'aero/piste.webp': aero } })); S.fichiers['data/cockpits/poids.json'] = new TextEncoder().encode('{"cigale.bin":7000}');
    [['data/cote-azur/relief.bin', relief], ['data/cote-azur/sol/0_0.webp', 50], ['data/cote-azur/aero/piste.webp', aero], ['data/cockpits/cigale.bin', 7000], ['vendor/three.min.js', 300]].forEach(x => { S.fichiers[x[0]] = octets(x[0], x[1]); });
  };
  const la3d = () => Array.from((B.boites[DECOR] || new Boite()).m.keys()).map(u => u.replace(/^http:\/\/x\/(data\/)?|\?.*$/g, '')), gardee = async () => { const b = B.boites[DECOR] && B.boites[DECOR].m.get('http://x/data/cote-azur/monde.json'); return b ? JSON.parse(await b.text()).version : 0; };
  /* sans page, les scripts ne se chargent pas : chaque départ s’arrête là, une fois le décor venu, et c’est tout ce que l’on regarde ici */
  const prend = async (id, o) => { charge.oublier(); S.journal = []; const x = await rate(charge.jeu(id, o)); await attends(60); return x; };
  await neuf(); charge.base = 'http://x/'; decor(1, 100, 900);
  const demande3d = async id => { charge.oublier(); S.journal = []; const x = await charge.poids(id); return [S.journal.some(j => /cockpits/.test(j.chemin)), x.postes, x.manquants]; };
  const dq = await demande3d('quad'), da = await demande3d('avion');
  check('Crampons ne pèse ni les postes de pilotage, ni les pistes d’aérodrome', dq[0] === false && dq[1] === 0 && da[0] === true && da[1] === 7000 && da[2] - dq[2] === 7900, [dq, da]);
  await prend('quad'); await jusqua(async () => await gardee() === 1);
  check('… et ne les télécharge pas ; hors ligne, il a tout ce qu’il lui faut, pas l’avion', !la3d().some(x => /aero|cigale/.test(x)) && la3d().filter(x => x !== 'cockpits/poids.json').length === 4 && await gardee() === 1 && await charge.pret('quad') && !await charge.pret('avion'), la3d());
  await prend('avion'); const avecLui = la3d();
  check('l’avion ne reprend que ce qui lui manque', avecLui.some(x => /aero/.test(x)) && avecLui.some(x => /cigale/.test(x)) && !S.journal.some(j => /relief|sol\//.test(j.chemin)) && await charge.pret('avion'), S.journal.map(j => j.chemin));
  decor(2, 101, 901); await prend('quad');
  await jusqua(async () => await gardee() === 2);
  check('un décor neuf venu pour Crampons ne prive pas l’avion du sien : ses pistes d’aérodrome viennent avec', S.journal.some(j => /aero/.test(j.chemin)) && await charge.pret('avion') && (await charge.poids('quad')).manquants === 0, [await gardee(), la3d(), S.journal.map(j => j.chemin)]);
  await charge.garder('quad'); // le même rangement, sans le démarrage qui s’arrête ici faute de page (et qui rappelle alors l’ancien décor)
  check('… et l’ancien s’en va', await gardee() === 2 && la3d().filter(x => /relief|aero/.test(x)).length === 2 && await charge.pret('quad') && await charge.pret('avion'), la3d());
  await neuf(); decor(1, 100, 900); await prend('quad'); await jusqua(async () => await gardee() === 1); decor(2, 101, 901); charge.oublier(); S.journal = [];
  const pese3 = (await charge.poids('quad')).manquants; await rate(charge.jeu('quad', { avant: true }));
  check('« avant » : on roule avec le décor que l’on a, sans rien prendre', pese3 === 151 && await charge.pret('quad') && !S.journal.some(j => /relief|sol\//.test(j.chemin)), [pese3, await charge.pret('quad'), la3d(), S.journal.map(j => j.chemin)]);
  await prend('quad'); await jusqua(async () => await gardee() === 2); await charge.garder('quad');
  check('Crampons seul sur ce téléphone : la version neuve remplace l’ancienne', await gardee() === 2 && la3d().filter(x => /relief/.test(x)).length === 1, la3d());
  { // plus de place : le décor reste en mémoire le temps de la séance, et le menu ne redemande pas dix millions d’octets
    const outils = GG.sim.outils; GG.sim.outils = { lirePaquet: () => ({}) }; global.THREE = {};
    await neuf(); decor(1, 100, 900); B.plein = true; charge.oublier(); const x = await charge.jeu('quad'), y = await charge.poids('quad');
    check('téléphone plein : le décor déjà venu ne se retélécharge pas d’un départ à l’autre', !!x.monde && y.manquants === 0 && charge.plein() && !la3d().length && (await charge.poids('avion')).manquants > 0, y);
    delete global.THREE; if (outils) GG.sim.outils = outils; else delete GG.sim.outils; charge.oublier();
  }

  console.log('--- Service worker ---');
  const ecoute = {}, caisses = {}, cles = ['gggames-v1', 'gggames-3d-1', 'gggames-quad-1', 'autre'], jetes = [], ctx = { console: console, URL: URL, Request: Request, Response: Response, setTimeout: setTimeout, clearTimeout: clearTimeout, Promise: Promise };
  ctx.self = { addEventListener: (n, f) => { ecoute[n] = f; }, location: { origin: 'http://x' }, skipWaiting: () => {}, clients: { claim: () => {} } };
  ctx.caches = { keys: () => Promise.resolve(cles), delete: k => { jetes.push(k); return Promise.resolve(true); }, match: () => Promise.resolve(undefined), open: n => Promise.resolve({ match: () => Promise.resolve(caisses[n]), put: () => Promise.resolve() }) };
  ctx.fetch = () => Promise.resolve(new Response('reseau')); vm.createContext(ctx); vm.runInContext(sw, ctx);
  await new Promise(f => ecoute.activate({ waitUntil: x => x.then(f) }));
  check('une nouvelle version de l’appli garde le cache de Crampons et celui du décor', jetes.join() === 'gggames-v1,autre' && sw.indexOf("var QUAD = '" + QC.CACHE + "'") !== -1, jetes);
  const passe = async (u, marque) => { let rep = null; ecoute.fetch({ request: { method: 'GET', url: u, headers: { get: k => (k === 'x-gg-charge' && marque ? '1' : null) } }, respondWith: x => { rep = x; } }); return rep ? (await (await rep).text()) : 'laissée'; };
  caisses['gggames-quad-1'] = new Response('rangé');
  check('il laisse passer les demandes du chargeur, et sert les autres depuis son cache', (await passe('http://x/data/quad/cartes/barnabe-sol.bin?v=3', true)) === 'laissée' && (await passe('http://x/data/quad/cartes/barnabe-sol.bin?v=3')) === 'rangé' && (await passe('http://x/data/quad/quad.json', true)) === 'laissée');

  console.log(failures ? '\n' + failures + ' ECHEC(S)' : '\nCRAMPONS, TOUT EST BON');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
