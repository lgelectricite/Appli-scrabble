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
check('les règles disent l’école du 4×4 et la vraie vie', ['2RM ou 4RM', 'gamme courte', 'Bloquer', 'Se pencher', 'Treuiller', 'Le temps d’or est celui d’un bon pilote', 'on ne roule que sur les pistes autorisées, casqué, et jamais dans une rivière'].every(x => mod.regles.indexOf(x) !== -1) && mod.regles.replace(/<[^>]*>/g, '').length < 2600);
{ // l’écran de chargement montre le conseil de la mission et une astuce tirée au sort : jamais deux fois la même phrase
  const bouts = t => t.replace(/\u00a0/g, ' ').split(/[.:,?!;]/).map(x => x.trim().toLowerCase()).filter(x => x.length > 14), deux = [];
  mod._ASTUCES.forEach(a => bouts(a).forEach(x => M.concat(mod.PARCOURS).forEach(m => { if (bouts(m.conseil || '').some(y => y.indexOf(x) !== -1 || x.indexOf(y) !== -1)) deux.push([m.id, x]); })));
  check('aucune astuce ne répète le conseil d’une mission', mod._ASTUCES.length > 5 && !deux.length, deux);
}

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
{ const x = copie(bonne); T.passage(x.manche, 0, 0, '', 1); const y = tourDe(x).manche, z = tourDe({ noms: ['a', 'b'], parcours: 'trial-2', vehicule: 'tarasque', manche: { ordre: [0, 1], res: [{ q: 0, t: 50, p: 0, s: 1 }, { q: 1, t: 0, p: 0 }], f: '', n: 1 } }).manche;
  check('… un tour passé reste un tour passé, et un temps ne l’est jamais', y.res[1].s === 1 && !('s' in y.res[0]) && T.classement(y).map(r => r.q + ':' + (r.s || 0)).join() === '1:0,0:1' && !('s' in z.res[0]) && !('s' in z.res[1]), [y, z]); }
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
/* l’écran « Hors ligne » et la haute finesse : js/sim/quad-finesse.js, qui vient juste après le menu. Ici, sans réseau et sans l’écouter */
const HF = require(path.join(ROOT, 'js/sim/quad-finesse.js')); { const e = HF.ecoute; HF.ecoute = () => {}; mod._poseFin(); HF.ecoute = e; }
/* une pesée de la haute finesse, aux vrais poids : la : les cartes entières ; base : les terrains déjà là ; machines : celles qui roulent déjà ici */
const fines = (la, base, machines) => {
  const PH = 12963000, MA = 9790208, V = 3896416, x = (o, oui) => ({ octets: o, manque: oui ? 0 : o }), commun = x(MA + V, la.length), P = { cartes: {}, machines: {}, commun: commun, partage: Object.assign({}, commun), tout: Object.assign({}, commun) }, plus = (a, b) => { a.octets += b.octets; a.manque += b.manque; };
  Object.keys(mod.MACHINES).forEach(v => { const oui = machines.indexOf(v) !== -1, m = P.machines[v] = Object.assign(x(V, oui && la.length), { base: oui }); if (oui) plus(P.partage, m); plus(P.tout, m); });
  Object.keys(mod.CARTES).forEach(k => { const c = P.cartes[k] = Object.assign(x(PH, la.indexOf(k) !== -1), { base: base.indexOf(k) !== -1, la: la.indexOf(k) !== -1 }); plus(P.tout, c); });
  return P;
};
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
{ // un vrai abandon, un tour passé, et une manche où personne n’a roulé : page() passe par la mémoire du téléphone, comme après une réouverture
  const f = copie(riche), trois = l => { const x = copie(riche); x.tour = { noms: ['Léa', 'Tom', 'Jo'], parcours: 'trial-2', vehicule: 'tarasque', manche: T.nouvelleManche(['Léa', 'Tom', 'Jo'], null, 'trial-2', 'tarasque') }; l.forEach(r => T.passage(x.tour.manche, r[0], 0, '', r[1])); return x; };
  f.tour = trois([[0, 0]]).tour; page('passe après un abandon', f, 'passe'); page('passe après un tour passé', trois([[0, 1]]), 'passe'); page('podium partagé', trois([[0, 1], [61.2, 0], [0, 0]]), 'podium'); page('podium sans personne', trois([[0, 1], [0, 1], [0, 1]]), 'podium'); page('podium sans arrivée', trois([[0, 1], [0, 0], [0, 1]]), 'podium');
}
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
/* la haute finesse : rien encore, une carte entière, et ce que la grande touche annonce */
const avecFines = (vue, f) => { HF.vue = vue; f(); HF.vue = null; }, voulue = (o, q) => { const p = copie(q || riche); p.reglages = Object.assign({}, p.reglages, { finesse: 'haute' }); p.vus = { 'fin-oui': 1 }; p.fin = {}; return Object.assign(p, o); }, la0 = { base: 0, communs: { octets: 4e6, manquants: 0 } };
avecFines(fines([], ['barnabe', 'esterel'], ['sanglier', 'grillon']), () => {
  ['reglages', 'libre', 'missions'].forEach(o => page('fine rien ' + o, riche, o, { w: Object.assign({}, w, la0) }));
  page('fine voulue libre', voulue(), 'libre', { w: w }); page('fine voulue reglages', voulue(), 'reglages', { w: w }); page('fine sans', voulue({ fin: { esteron: 0 } }), 'libre', { w: w });
  page('fine voulue prep', voulue(), 'prep', { cible: { carte: 'esterel', vehicule: 'tarasque', vehicules: ['tarasque'], nom: 'Sortie libre' }, manque: { base: 0, vide: false, commence: false, avant: false, manquants: 3500000, communs: { manquants: 0 }, cartes: { esterel: { manquants: 3e6 } }, machines: {} }, occupe: false, pret: false, part: 0, erreur: '' });
});
avecFines(fines(['barnabe'], ['barnabe', 'esterel'], ['sanglier', 'grillon']), () => {
  ['reglages', 'libre', 'missions'].forEach(o => page('fine une ' + o, voulue({ fin: { barnabe: 1 } }), o, { w: Object.assign({}, w, la0), efface: '' })); page('fine retirer', voulue(), 'reglages', { w: w, efface: 'barnabe' }); page('fine effacer', voulue(), 'reglages', { w: w, efface: '1' }); mod._V.efface = '';
  { const v = HF.vue, x = HF.vue = fines(['barnabe'], ['barnabe'], ['sanglier']); x.machines.tarasque.base = true; x.partage.octets += 3896416; x.partage.manque += 3896416; page('fine machine', voulue({ fin: { barnabe: 1 } }), 'reglages', { w: w }); x.cartes.barnabe.la = false; x.cartes.barnabe.manque = 4e6; x.partage.manque = 0; page('fine arrêtée', voulue({ fin: { barnabe: 2 } }), 'missions', { w: Object.assign({}, w, la0) }); page('fine à finir', voulue({ fin: { barnabe: 1 } }), 'missions', { w: Object.assign({}, w, la0) }); HF.vue = v; }
  page('fine essentielle', Object.assign(copie(riche), { reglages: {} }), 'reglages', { w: w }); const oui = QC.plein; QC.plein = () => true; page('fine pleine', riche, 'reglages', { w: w }); page('fine pleine libre', riche, 'libre', { w: w }); QC.plein = oui;
});
const bilan = o => ({ occupe: false, pret: false, ctx: { state: { dernier: Object.assign({ id: 'x', mission: null, parcours: null, vehicule: 'sauterelle', reussi: true, etoiles: [0, 0, 0], gagnees: 0, record: false, avant: 0, temps: 185.42, penalites: 0, distance: 1840, cause: '', stats: { vmax: 54, air: 0, tonneaux: 1, treuil: 0, patine: 0 } }, o) } } });
page('bilan réussi', riche, 'bilan', bilan({ mission: 'gue', etoiles: [1, 1, 0], gagnees: 2, record: true, avant: 200 }));
page('bilan manqué', riche, 'bilan', bilan({ mission: 'gue', reussi: false, cause: 'Le moteur s’est noyé.' }));
page('bilan record', riche, 'bilan', bilan({ parcours: 'speciale-barnabe', record: true, avant: 199.1 }));
page('bilan chrono', riche, 'bilan', bilan({ parcours: 'speciale-barnabe', temps: 190.5, penalites: 5 }));
page('bilan sortie', riche, 'bilan', bilan({ cause: 'La machine est restée sur le toit.' }));
/* « Rouler ensemble » : l’entrée, le salon et l’arrivée, avec un faux lien vers les autres téléphones (docs/JEU-QUAD.md, § 8.3). Le salon ne vient qu’en ouvrant « À plusieurs » */
const seul = !GG.sim.quadSalon && require(path.join(ROOT, 'js/sim/quad-salon.js')) && !!GG.sim.quadSalon, SALLES = mod._installe(), piece = (nom, prog, vue, etat) => { mod._html(mod._assainit(copie(prog)), 'missions', etat); pages.push([nom, SALLES.page(vue)]); };
const GENS = [['Léa', 'sanglier', '#d8662c'], ['Tom', 'sauterelle', '#a93a2a'], ['Zoé', 'grillon', '#2f7f95'], ['Bérengère-Anne', 'tarasque', '#7f9468'], ['Papy', 'sanglier', '#d9cdb0'], ['Maximilien-Jo', 'tarasque', '#4d5563']];
const rien = { manquants: 0 }, la = { base: 0, communs: rien, cartes: { barnabe: rien, esterel: rien, esteron: rien }, machines: { sanglier: rien, grillon: rien, sauterelle: rien, tarasque: rien } };       // tout est déjà sur ce téléphone
const lienVers = (n, moi, o) => Object.assign({ role: moi ? 'g' : 'h', code: 'W8M4QK', moi: 'j' + moi, etat: 'salon', sortie: 0, depart: null, classement: [], joueurs: GENS.slice(0, n).map((g, i) => Object.assign({ id: 'j' + i, nom: g[0], vehicule: g[1], couleur: g[2], hote: !i, pret: i === 1, charge: i === 2 ? 0.43 : 1, la: true, ou: 'salon', casque: i }, ((o || {}).lui || {})[i])) }, o, { reglages: Object.assign({ carte: 'esteron', heure: 13, meteo: 'beau', jeu: 'balade', parcours: '', depart: 'iscles' }, (o || {}).reglages) });
const salon = (nom, n, moi, o, plus, etat, vue) => { SALLES.faux(lienVers(n, moi, o), plus); piece('salon ' + nom, vide(), vue || 'salon', Object.assign({ w: la }, etat)); SALLES.faux(null); }, roulent = { 0: { ou: 'sortie' }, 1: { ou: 'sortie' } }, SPECIALE = { jeu: 'course', parcours: 'speciale-barnabe' };
piece('à plusieurs', vide(), 'plusieurs'); reseau(false); piece('à plusieurs, hors ligne', vide(), 'plusieurs'); reseau(true); piece('à plusieurs, au retour', vide(), 'plusieurs', { mot: 'Léa a fermé la sortie.' }); piece('rejoindre', vide(), 'rejoindre', { mot: '', code: 'w8m', de: '' }); piece('invité', vide(), 'rejoindre', { code: 'W8M4QK', de: 'Léa' });
for (let n = 1; n < 7; n++) [0, n - 1].forEach(moi => salon((moi ? 'à ' : 'à l’hôte, ') + n, n, moi));
Object.keys(mod.CARTES).forEach(c => Object.keys(mod.CIELS).forEach(m => [8.5, 13, 17.75, 22].forEach(h => salon([c, m, h].join(' '), 3, 0, { reglages: { carte: c, meteo: m, heure: h, depart: '' } })))); mod.PARCOURS.forEach(m => [0, 1].forEach(moi => salon(m.id + ' ' + moi, 2, moi, { reglages: { jeu: m.chapitre === 'trial' ? 'zone' : 'course', parcours: m.id, carte: m.carte, heure: m.heure, meteo: m.ciel } })));
salon('chez Zoé', 3, 2, { lui: { 2: { charge: 1 } } }); salon('chez Tom, prêt', 3, 1, null, { veut: true }); salon('chez Zoé, sans le terrain', 3, 2, { lui: { 2: { charge: 0 } } }, null, { w: Object.assign({}, la, { cartes: { barnabe: rien, esterel: rien, esteron: { manquants: 17.1e6 } } }) });
salon('déjà en balade', 4, 3, { sortie: 1, lui: roulent }); salon('course commencée', 4, 3, { sortie: 1, depart: 1e12, reglages: SPECIALE, lui: roulent }); salon('l’hôte, les autres roulent', 3, 0, { sortie: 1, lui: { 1: { ou: 'sortie' } } }, { parti: 1 }); salon('coupé', 3, 1, { lui: { 0: { la: false } } }, { mot: 'Léa a perdu la connexion… on l’attend.' });
salon('quitter, l’hôte', 2, 0, null, null, { sur: 'quitter' }); salon('quitter', 2, 1, null, null, { sur: 'quitter' }); salon('repartir', 2, 0, { sortie: 1, lui: { 1: { ou: 'sortie' } } }, null, { sur: 'repartir' }); salon('autre', 2, 1, null, null, { sur: 'autre', de: 'Hugo', code: 'ABC234' }); salon('sans', 4, 0, { reglages: SPECIALE, lui: { 3: { la: false } } }, null, { sur: 'sans' }); mod._V.sur = '';
salon('reprendre la course', 3, 1, { sortie: 1, depart: 1e12, reglages: SPECIALE, lui: { 0: { ou: 'sortie' }, 2: { ou: 'sortie' } }, classement: [{ id: 'j0', nom: 'Léa', etat: 'roule' }, { id: 'j1', nom: 'Tom', etat: 'abandon' }, { id: 'j2', nom: 'Zoé', etat: 'roule' }] }, { courait: true }); salon('télécharge', 2, 1, null, null, { occupe: true, part: 0.4, recu: 7e6, total: 17e6, txt: 'La carte et les chemins' }); mod._D.occupe = false;
const PLACES = [{ id: 'j0', nom: 'Léa', temps: 191.8, penalites: 5, etat: 'arrive' }, { id: 'j3', nom: 'Bérengère-Anne', etat: 'roule', temps: 0 }, { id: 'j1', nom: 'Tom', temps: 184.21, penalites: 0, etat: 'arrive' }, { id: 'j2', nom: 'Zoé', etat: 'abandon' }];
salon('podium', 4, 0, { sortie: 2, reglages: SPECIALE, classement: PLACES }, { parti: 2 }, null, 'arrivee'); salon('podium fini', 4, 1, { sortie: 2, reglages: SPECIALE, classement: PLACES.filter(x => x.etat !== 'roule') }, { parti: 2 }, null, 'arrivee'); salon('personne au bout', 2, 0, { sortie: 1, reglages: SPECIALE, classement: [{ id: 'j0', nom: 'Léa', etat: 'abandon' }] }, { parti: 1 }, null, 'arrivee');
salon('écarts', 4, 0, { sortie: 1, reglages: SPECIALE, classement: [100, 159.9, 160, 276.7].map((t, i) => ({ id: 'j' + i, nom: GENS[i][0], temps: t, penalites: 0, etat: 'arrive' })) }, { parti: 1 }, null, 'arrivee');
const TRIAL = { jeu: 'zone', parcours: mod.PARCOURS.filter(m => m.chapitre === 'trial')[0].id }, AU_BOUT = { 1: { ou: 'sortie' }, 2: { ou: 'sortie' } }, finis = [{ id: 'j1', nom: 'Tom', temps: 69.13, penalites: 10, etat: 'arrive' }, { id: 'j0', nom: 'Léa', temps: 83.58, penalites: 0, etat: 'arrive' }, { id: 'j2', nom: 'Zoé', temps: 64.02, penalites: 10, etat: 'arrive' }];
salon('podium du trial', 3, 0, { sortie: 3, reglages: TRIAL, lui: AU_BOUT, classement: finis }, { parti: 3, partants: { j1: 1 } }, null, 'arrivee'); salon('trial, une roule', 3, 0, { sortie: 3, depart: 1, reglages: TRIAL, lui: AU_BOUT, classement: [finis[0], { id: 'j2', nom: 'Zoé', etat: 'roule', temps: 0 }] }, { parti: 3 });
salon('tous au bout', 3, 0, { sortie: 1, depart: 1, reglages: SPECIALE, lui: AU_BOUT, classement: finis }, { parti: 1, partants: { j1: 1 } }); salon('la suite', 3, 2, { sortie: 1, reglages: { carte: 'esterel', heure: 22, meteo: 'nuit' }, classement: finis }, { parti: 1, jouee: { k: '', nom: 'La spéciale du plateau', jeu: 'course' } }, null, 'arrivee');
/* ce qu’un téléphone abîmé, ou malveillant, pourrait envoyer */
const SALE = '"><img src=x onerror=alert(1)>'; salon('abîmé', 0, 1, { sortie: NaN, code: SALE, reglages: { carte: SALE, heure: 'x', meteo: '__proto__', jeu: SALE, parcours: SALE, depart: SALE }, classement: [{ id: SALE, nom: SALE, temps: 'x', penalites: -4, etat: 'arrive' }, { etat: SALE }], joueurs: Array.from({ length: 40 }, (x, i) => ({ id: i ? SALE + i : 'j1', nom: i % 2 ? SALE : null, vehicule: i ? 'constructor' : SALE, couleur: 'red;background:url(x)', charge: i ? NaN : 1e9, casque: i ? 99 : -1, ou: SALE })) });
salon('abîmé, arrivée', 0, 1, { classement: [{ id: SALE, nom: SALE, temps: 1e99, penalites: 'x', etat: 'arrive' }, { id: 'toString', nom: SALE, temps: 5, etat: 'arrive' }], reglages: 'x', joueurs: [{ id: 'j1' }] }, null, null, 'arrivee');
const nu = h => h.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<\/?(b|i|em)>/g, '').replace(/<[^>]*>/g, '\n'), de = n => pages.find(x => x[0] === n)[1], mots = n => nu(de(n)).replace(/[\u00a0\s]+/g, ' ');
const troues = pages.filter(x => /undefined|NaN|\[object|null\u00a0|Infinity/.test(x[1])).map(x => x[0]);
const vilains = pages.map(x => [x[0], (/.{0,25}( [;:!?»]|« |[a-zà-ÿ]'[a-zà-ÿ]|\.\.\.).{0,10}/i.exec(nu(x[1])) || [''])[0]]).filter(x => x[1]);
check(pages.length + ' pages écrites sans trou, et bien ponctuées', !troues.length && !vilains.length, [troues, vilains.slice(0, 6)]);
check('jamais plus d’une grande touche par page', pages.every(x => x[1].split('class="qd-go"').length <= 2), pages.filter(x => x[1].split('class="qd-go"').length > 2).map(x => x[0]));
check('l’affiche lance la suite en un toucher : « Premiers tours » la première fois', /class="qd-go" data-a="partir" data-v="premiers-tours"/.test(de('neuf missions')) && /Pour commencer/.test(mots('neuf missions')) && /data-a="partir" data-v="ponts-croises"/.test(de('riche missions')) && /À suivre/.test(mots('riche missions')));
{ // le téléphone a fermé la page en pleine mission : ce que le jeu 3D avait rangé à la dernière porte (« gg-quad-mission ») se reprend d’un toucher
  const G = (n, o) => Object.assign({ passage: n, etape: 2, temps: 312.4, penalites: 5, distance: 2100, n: {}, reprise: { x: 1500, z: 1200, cap: 1.2, vitesse: 4, mode: '4rm', gamme: 'L', etape: 2, s: 2000 }, etats: Array(12).fill('avenir').fill('passee', 0, n), tenus: [null, true, false], des: [], zero: [0], note: 0, charge: null }, o);
  const range = x => { boite['gg-quad-mission'] = typeof x === 'string' ? x : JSON.stringify(Object.assign({ t: Date.now() - 6e5, m: 'tour-plateau', a: 'normal', n: 12, g: G(6) }, x)); }, affiche = () => { const h = mod._html(mod._assainit(copie(riche)), 'missions', { w: null }); return h.slice(0, h.indexOf('</section>')); };
  range(); const h = affiche(), t = nu(h).replace(/[\u00a0\s]+/g, ' ');
  check('une mission coupée net se reprend : l’affiche dit laquelle et à quelle porte, et l’on peut l’oublier', /class="qd-go" data-a="reprise"><b>Reprendre<\/b><small>(<span[^>]*>)?Porte 7 sur 12</.test(h) && /Mission interrompue La traversée du plateau/.test(t) && /data-a="oublier">Oublier</.test(h) && !/data-a="(partir|fiche)"/.test(h), t);
  const r = mod._demande(riche, 'reprise'), n = mod._demande(riche, 'mission', 'tour-plateau');
  check('… le jeu reçoit où l’on en était, l’aide d’alors, et repart sans carton ; le réglage du joueur ne bouge pas, et un départ ordinaire part de zéro', r.mission === 'tour-plateau' && r.garde.passage === 6 && r.garde.temps === 312.4 && r.reprise.x === 1500 && r.dejaEssaye === true && r.reglages.aide === 'normal' && r.reglages.realiste === false && riche.reglages.aide === 'realiste' && !n.garde && !n.reprise && !n.dejaEssaye && n.reglages.aide === 'realiste', r);
  range({ a: 'pilote' }); check('… une aide inconnue : celle des réglages', mod._demande(riche, 'reprise').reglages.aide === 'realiste');
  const non = [['plus d’une heure', { t: Date.now() - 3.7e6 }], ['l’horloge a reculé', { t: Date.now() + 864e5 }], ['mission inconnue', { m: 'lune' }], ['aucune porte passée', { g: G(0) }], ['un autre tracé', { n: 13 }], ['sans la place où repartir', { g: G(6, { reprise: null }) }], ['coupée en deux', '{"t":1'], ['rien', 'null'], ['un mot', '"x"']].filter(x => { range(x[1]); const y = affiche(); return !/data-a="partir" data-v="ponts-croises"/.test(y) || /reprise|oublier/.test(y); });
  delete boite['gg-quad-mission']; check('… trop vieille, inconnue ou abîmée : l’affiche de tous les jours', !non.length && /data-a="partir" data-v="ponts-croises"/.test(affiche()), non.map(x => x[0]));
}
{ // le petit mot au-dessus du nom dit juste ce qui reste à prendre
  const mot = (id, e) => { const p = mod._assainit(copie(parfait)); if (id) p.m[id].e = e; const h = mod._html(p, 'missions'); return [/qd-affiche-bas"><small>([^<]*)</.exec(h)[1], /data-a="partir" data-v="([^"]*)"/.exec(h)[1]].join(' : '); };
  const l = [mot('gue', [1, 1, 0]), mot('gue', [1, 0, 0]), mot('gue', [0, 0, 0]), mot('')];
  check('… et compte juste ce qui reste à prendre', l[0] === 'Il reste une étoile à prendre : gue' && l[1] === 'Il reste deux étoiles à prendre : gue' && l[2] === 'On y retourne : gue' && /^Pour le plaisir : /.test(l[3]), l);
}
const touche = n => mots(n).replace(/.*?(En route|C’est parti|C’est moi, en route) /, '').slice(0, 60);      // ce que dit la grande touche, sous son nom
check('le poids est sur la grande touche, terrain par terrain', /^14 Mo à télécharger, une seule fois/.test(touche('neuf missions pesé')) && /Ensuite, tout marche sans Internet pour cette sortie\./.test(mots('neuf missions pesé')) && !/Mo/.test(mots('neuf missions')) && /^13 Mo à télécharger, une seule fois/.test(touche('riche libre pesé')) && /^14 Mo à télécharger, une seule fois/.test(touche('riche chronos pesé')) && /À battre : 3 min 05,42/.test(mots('riche chronos')), ['neuf missions pesé', 'riche libre pesé', 'riche chronos pesé'].map(touche));
{ // le premier téléchargement ne prend que la sortie proposée : tant qu’il manque un terrain ou une machine, l’affiche ne promet qu’elle
  const la = o => { const r = mod._assainit(null), h = mod._html(r, 'missions', { w: Object.assign({}, w, { base: 0, communs: { octets: 4e6, manquants: 0 }, cartes: Object.assign({}, w.cartes, { barnabe: { octets: 3e6, manquants: 0 } }) }, o) }); mod._D.w = null; return nu(/<p class="qd-poids">[\s\S]*?<\/p>/.exec(h)[0]).replace(/[\u00a0\s]+/g, ' ').trim(); }, l = [la({ reste: 7e6 }), la({ reste: 0 })];
  check('« jouable sans Internet » : pour cette sortie, tant que le reste du jeu n’est pas là', l[0] === 'Tout est sur ce téléphone pour cette sortie : jouable sans Internet.' && l[1] === 'Tout est sur ce téléphone : jouable sans Internet.', l);
}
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
  { // une version neuve en ligne, celle d’avant entière : hors ligne aussi, on joue ; le menu disait « il manque »
    const pese = o => { const cartes = {}; Object.keys(w.cartes).forEach(c => { cartes[c] = Object.assign({ octets: 3e6, manquants: 4e5 }, o); }); return Object.assign({}, w, { base: 0, communs: { octets: 4e6, manquants: 0 }, cartes: cartes, machines: {} }); };
    const dit = o => { const h = g(() => {}, { w: pese(o) }); return [/class="qd-poids-go">([^<]*)</.exec(h)[1], /class="qd-poids">([^<]*)</.exec(h)[1]].join(' / ').replace(/[\u00a0\s]+/g, ' '); };
    reseau(false); const l = [dit({ avant: true }), dit({})]; reseau(true); l.push(dit({ avant: true }));
    check('hors ligne avec la version d’avant : on peut jouer, et c’est ce qui est dit', l[0] === 'Jouable sans Internet / La version d’avant est toujours là.' && /^Hors ligne : il manque 0,4 Mo \/ Le terrain se télécharge avec Internet/.test(l[1]) && l[2] === 'Mise à jour : 0,4 Mo / La version d’avant est toujours là, si vous préférez.', l); }
  { // rien sur ce téléphone, et pas de réseau pour compter ce qui manque : seule l’affiche le disait
    const h = v => mod._html(mod._assainit(copie(riche)), v, { w: null, muet: true }), go = x => ((/class="qd-poids-go">([^<]*)</.exec(x) || [])[1] || '').replace(/[\u00a0\s]+/g, ' ');
    reseau(false); const l = ['missions', 'libre', 'chronos'].map(v => go(h(v))), petite = /class="qd-poids">([^<]*)</.exec(h('missions'))[1]; reseau(true); const enLigne = go(h('libre'));
    check('hors ligne, sans rien de connu : la grande touche le dit, sur chaque page', l.every(x => x === 'Hors ligne : il manque le terrain') && petite === 'Le terrain se télécharge avec Internet, une seule fois.' && enLigne === '', [l, petite, enLigne]); }
  check('… jamais hors ligne, ni quand le téléphone se dit sur une connexion sans compteur : là, il se sert seul', !propose(horsL) && !propose(libreL) && /Hors ligne : il manque/.test(nu(horsL).replace(/[\u00a0\s]+/g, ' ')));
  mod._D.w = null;
}
{ // la haute finesse : son poids toujours dit avant, une question, une réponse retenue
  const chiffre = x => QC.mo(x).replace('\u00a0', ' '), UNE = 12963000 + 9790208 + 3 * 3896416, r = mots('fine rien reglages'), u = mots('fine une reglages');
  check('l’écran « Hors ligne » : la haute finesse carte par carte, à son poids, d’un toucher', chiffre(UNE) === '34 Mo' && /Haute finesse Sol, roche et machines plus nets\. Elle arrive pendant que vous jouez\. Saint-Barnabé 34 Mo à télécharger Prendre Estérel 34 Mo à télécharger Prendre Estéron Prenez d’abord le terrain/.test(r) && /Tout garder hors ligne \(7,0 Mo\)/.test(r) && /Finesse Essentielle Haute Légère à télécharger/.test(r), r.slice(r.indexOf('Finesse'), r.indexOf('Sources')));
  check('… la première prise, les autres ne comptent plus que leur photo ; « Tout garder » compte tout', /Saint-Barnabé sur ce téléphone Estérel 13 Mo à télécharger Prendre/.test(u) && /plus nets : Saint-Barnabé\./.test(u) && /Tout garder hors ligne \((\d+) Mo\) Dont 34 Mo de haute finesse, ensuite et en fond/.test(u) && /data-a="fin-retirer" data-v="barnabe"/.test(de('fine une reglages')), u.slice(u.indexOf('Finesse'), u.indexOf('Sources')));
  check('… retirer demande d’abord, et dit la place rendue', /Retirer la haute finesse \? 34 Mo rendus\. Le terrain reste jouable\. Retirer Garder/.test(mots('fine retirer')) && /haute finesse comprise \? Vos étoiles/.test(mots('fine effacer')), mots('fine retirer').slice(-900));
  check('« Essentielle » ne jette rien, et un téléphone plein n’en propose pas', /La haute finesse reste sur ce téléphone, sans servir/.test(mots('fine essentielle')) && !/Prendre/.test(mots('fine pleine')) && !/fin-prendre/.test(de('fine pleine libre')), mots('fine essentielle').slice(-1500));
  const signes = n => (de(n).match(/data-v="(\w+)">(?:(?!<\/button>).)*qd-hd/g) || []).map(x => /data-v="(\w+)"/.exec(x)[1]).join();
  check('un signe discret sur les cartes en haute finesse, et sur elles seules', signes('fine une libre') === 'barnabe' && !signes('fine rien libre') && !signes('fine essentielle'), signes('fine une libre'));
  const q = mots('fine rien missions'), g = (f, vue, etat) => { const p = mod._assainit(copie(riche)); f(p); HF.vue = fines([], ['barnabe', 'esterel', 'esteron'], ['sanglier']); const h = mod._html(p, vue || 'missions', Object.assign({ w: Object.assign({}, w, la0) }, etat)); HF.vue = null; mod._D.w = null; return h; };
  check('la question, une fois, après la première sortie ; un refus retenu, une autre question à la fois', /Saint-Barnabé en haute finesse \? Sol, roche et machines plus nets : 34 Mo à télécharger, une seule fois, pendant que vous jouez\. Les autres terrains suivront, leur poids toujours dit d’avance\. Oui, 34 Mo Non merci/.test(q) && !/Garder aussi/.test(q) && !/en haute finesse/.test(g(p => { p.vus['fin-non'] = 1; })) && /data-a="garder"/.test(g(p => { p.vus['fin-non'] = 1; })) && !/en haute finesse/.test(g(p => { p.sorties = 0; })), q.slice(0, 900));
  check('un refus : la touche s’en va aussi de la sortie libre, pas des réglages', /fin-prendre/.test(g(() => {}, 'libre')) && !/fin-prendre/.test(g(p => { p.vus['fin-non'] = 1; }, 'libre')) && /fin-prendre/.test(g(p => { p.vus['fin-non'] = 1; }, 'reglages')));
  check('voulue pour tous les terrains : ce qui suivra est dit avant de partir, et se refuse', /^13 Mo à télécharger, puis 38 Mo en fond/.test(touche('fine voulue libre')) && /Puis 38 Mo de haute finesse, pendant que vous roulez\. Sans/.test(mots('fine voulue libre')) && /Puis 38 Mo de haute finesse, pendant que vous roulez\./.test(mots('fine voulue prep')) && !/en fond|finesse, pendant/.test(mots('fine sans')), [touche('fine voulue libre'), mots('fine voulue libre').slice(0, 700), mots('fine voulue prep')]);
  check('une machine de plus : ce qu’il manque pour elle, d’un toucher ; arrêtée par le joueur, l’affiche n’insiste pas', /Saint-Barnabé Encore 3,9 Mo pour les machines Compléter/.test(mots('fine machine')) && !/finesse/.test(mots('fine arrêtée')) && /data-a="garder"/.test(de('fine arrêtée')) && /Haute finesse Pas finie : il reste 4,0 Mo Reprendre/.test(mots('fine à finir')), [mots('fine machine').slice(-1500, -900), mots('fine arrêtée').slice(0, 600), mots('fine à finir').slice(0, 600)]);
  const p = mod._assainit({ reglages: { finesse: 'énorme' }, fin: { barnabe: 2, esterel: 7, lune: 1, esteron: 0 } }); check('ce qui vient du téléphone est remis d’aplomb', p.reglages.finesse === 'essentielle' && JSON.stringify(p.fin) === '{"barnabe":2,"esteron":0}', p.fin);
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
check('passer son tour n’est pas échouer : dit à la page suivante et au podium ; un vrai abandon garde sa phrase, et si personne n’a roulé, personne ne gagne', /Léa n’est pas au bout\. Ça arrive aux meilleurs\. –Léa pas au bout/.test(mots('passe après un abandon')) && /Léa a passé son tour\. –Léa a passé son tour/.test(mots('passe après un tour passé')) && !/pas au bout|meilleurs/.test(mots('passe après un tour passé')) && /Tom gagne la manche/.test(mots('podium partagé')) && /–Léa a passé son tour –Jo pas au bout/.test(mots('podium partagé')) && /Personne n’a roulé –Léa/.test(mots('podium sans personne')) && !/gagne|pas au bout/.test(mots('podium sans personne')) && /Personne au bout : le terrain gagne/.test(mots('podium sans arrivée')), ['passe après un abandon', 'passe après un tour passé', 'podium partagé', 'podium sans personne'].map(n => mots(n).slice(0, 260)));
check('rien ne parle d’avion hors des crédits', pages.every(x => !/\bvols?\b|avions?\b|atterri|pilotage/i.test(nu(x[1]).replace(/décor de Ciel d’Azur/, ''))), pages.filter(x => /\bvols?\b|avions?\b|atterri|pilotage/i.test(nu(x[1]).replace(/décor de Ciel d’Azur/, ''))).map(x => x[0]));
check('des temps lisibles', [59.999, 60, 185.42, 5, 3599.996].map(mod._chrono).join('|') === '1\u00a0min\u00a000,00|1\u00a0min\u00a000,00|3\u00a0min\u00a005,42|5,00\u00a0s|60\u00a0min\u00a000,00', [59.999, 60, 185.42, 5, 3599.996].map(mod._chrono));
check('les prénoms ne peuvent pas injecter de code', (() => { const f = copie(riche); f.tour.noms = ['A&B', 'x"y']; const h = mod._html(mod._assainit(f), 'passe'); return h.indexOf('A&B') === -1 && h.indexOf('A&amp;B') !== -1 && h.indexOf('x"y') === -1; })());

{ // « Rouler ensemble » : ce que disent la grande touche et les étiquettes, selon le moment
  const bas = n => mots('salon ' + n).replace(/.*(?=(En route|On en refait une|C’est bon pour (moi|vous)|Les rejoindre) )/, '').trim(), a = (n, x) => new RegExp('data-a="' + x + '"').test(de('salon ' + n));
  check('« À plusieurs » : créer, rejoindre, ou chacun son tour ; hors ligne, une phrase et chacun son tour', /Rouler ensemble .*Chacun son tour .*Créer une sortie Rejoindre avec un code/.test(mots('à plusieurs')) && /Pas d’Internet pour l’instant/.test(mots('à plusieurs, hors ligne')) && /class="qd-go" data-a="chacun"/.test(de('à plusieurs, hors ligne')) && !/s-creer|s-code/.test(de('à plusieurs, hors ligne')) && /Léa a fermé la sortie\./.test(mots('à plusieurs, au retour')), mots('à plusieurs'));
  check('rejoindre : le code tapé, ou « Léa vous invite » et une seule touche', /value="W8M"/.test(de('rejoindre')) && !/invite Sortie/.test(mots('rejoindre')) && /Une place vous attend Léa vous invite/.test(mots('invité')) && /class="qd-go" data-a="s-rejoindre"><b>Rejoindre Léa<\/b><small>Sortie W8M\u00a04QK/.test(de('invité')), mots('invité'));
  check('le salon : le code, chacun, sa machine et où il en est', /Le code de la sortie W8M4QK Inviter/.test(mots('salon à l’hôte, 4')) && /Léa guide Tom c’est bon Zoé terrain 43 % Bérengère-Anne se prépare/.test(mots('salon à l’hôte, 4')) && de('salon à l’hôte, 6').split('href="#qd-p-tarasque"').length === 3 && /Au complet/.test(mots('salon à l’hôte, 6')) && !a('à l’hôte, 6', 's-inviter') && a('à l’hôte, 5', 's-inviter'), mots('salon à l’hôte, 4').slice(0, 400));
  check('l’hôte règle et part quand il veut ; les autres suivent, et se disent prêts', a('à l’hôte, 2', 's-regle') && !a('à 2', 's-regle') && a('à l’hôte, 1', 's-partir') && /^En route Les autres vous rejoindront en chemin/.test(bas('à l’hôte, 1')) && /^En route Tout le monde est là/.test(bas('à l’hôte, 2')) && /^En route Zoé se prépare encore/.test(bas('à l’hôte, 3')) && /^C’est bon pour moi Léa donnera le départ/.test(bas('chez Zoé')) && /^C’est bon pour vous Léa va donner le départ Attendez-moi/.test(bas('chez Tom, prêt')) && /17 Mo à télécharger, une seule fois/.test(bas('chez Zoé, sans le terrain')), [bas('à l’hôte, 1'), bas('à l’hôte, 3'), bas('chez Zoé'), bas('chez Zoé, sans le terrain')]);
  check('on entre dans une balade en route, pas dans une course commencée ; et c’est dit', /^Les rejoindre Léa et Tom roulent déjà/.test(bas('déjà en balade')) && /Léa en balade Tom en balade/.test(mots('salon déjà en balade')) && !a('course commencée', 's-rejoint') && /La course est commencée\. Vous serez de la prochaine\./.test(mots('salon course commencée')) && a('l’hôte, les autres roulent', 's-partir') && !a('l’hôte, les autres roulent', 's-regle'), [bas('déjà en balade'), mots('salon course commencée').slice(0, 300)]);
  check('une question avant de fermer, de quitter, de repartir sans les autres, ou d’aller ailleurs', /Fermer la sortie \? Tom reviendra au menu\. Fermer Rester/.test(mots('salon quitter, l’hôte')) && /Le code reste bon pour revenir\. Quitter Rester/.test(mots('salon quitter')) && /Tom roule encore\. Donner un nouveau départ \? Repartir Attendre/.test(mots('salon repartir')) && /Quitter cette sortie pour celle d’Hugo \?/.test(mots('salon autre')) && ['quitter, l’hôte', 'quitter', 'repartir', 'autre'].every(n => a(n, 'non') && !/qd-go/.test(de('salon ' + n))), mots('salon quitter, l’hôte').slice(-160));
  check('l’arrivée : le podium, qui court encore, et l’on en refait une', /sortie 2 Tom est en tête/.test(mots('salon podium')) && /1Tom 3:04,2 2Léa 3:11,8 \+ 7,6 s, dont 5 s de pénalité Bérengère-Anne en piste –Zoé a abandonné/.test(mots('salon podium')) && /Tom gagne la course/.test(mots('salon podium fini')) && /^On en refait une /.test(bas('podium')) && /Personne au bout : le terrain gagne/.test(mots('salon personne au bout')), mots('salon podium'));
  check('un écart s’écrit comme en piste : au dixième sous la minute, à la seconde juste au-delà', (mots('salon écarts').match(/\+ [\d,]+ (?:min \d+ )?s/g) || []).join('|') === '+ 59,9 s|+ 1 min 00 s|+ 2 min 57 s', mots('salon écarts').slice(0, 400));
  check('le trial : le moins de pénalités gagne, puis le plus rapide ; la règle est écrite au salon, et le temps s’écrit comme en piste', /Léa gagne le trial/.test(mots('salon podium du trial')) && /1Léa 0 pénalité en 1:23,6 2Zoé 2 pénalités en 0:54,0 3Tom 2 pénalités en 0:59,1/.test(mots('salon podium du trial')) && /Le moins de pénalités gagne ; à égalité, le plus rapide\./.test(mots('salon ' + TRIAL.parcours + ' 0')), mots('salon podium du trial'));
  check('qui a fini ne retient plus personne : l’hôte change la sortie dès que tous sont au bout, et voit qui en est ; pas avant', a('tous au bout', 's-regle') && /^On en refait une Tout le monde est là/.test(bas('tous au bout')) && /Tom en est ! Zoé au podium/.test(mots('salon tous au bout')) && !a('trial, une roule', 's-regle') && /Tom regarde Zoé en piste/.test(mots('salon trial, une roule')) && /Zoé roule encore\. Vous pourrez changer de terrain à la fin du trial\./.test(mots('salon trial, une roule')), [mots('salon tous au bout').slice(0, 300), mots('salon trial, une roule').slice(0, 500)]);
  check('sur la page des résultats, ce que l’hôte prépare est dit au-dessus de la touche ; la même sortie ne s’annonce pas', /Prochaine sortie : balade de nuit, Estérel C’est bon pour moi/.test(mots('salon la suite')) && !/Prochaine sortie/.test(mots('salon podium fini')), mots('salon la suite').slice(-260));
  check('une course ne part pas sans prévenir : qui se prépare, qui a perdu le réseau', /Zoé se prépare encore, Bérengère-Anne a perdu le réseau\. Partir quand même \? Partir Attendre/.test(mots('salon sans')) && a('sans', 's-partir-oui') && a('sans', 'non'), mots('salon sans').slice(-200));
  check('la page rechargée en pleine course : on la reprend', a('reprendre la course', 's-rejoint') && /Reprendre la course Votre temps court toujours/.test(mots('salon reprendre la course')), mots('salon reprendre la course').slice(-200));
  check('rien de ce qui vient des autres n’est cru : ni code, ni réglage, ni nom, ni couleur ; six machines au plus', ['salon abîmé', 'salon abîmé, arrivée'].every(n => de(n).indexOf('<img') === -1 && de(n).indexOf('url(x)') === -1 && de(n).indexOf('onerror=alert(1)>') === -1) && de('salon abîmé').split('class="qd-pilote"').length === 7, mots('salon abîmé').slice(0, 400));
}

/* ============ branchements ============ */
console.log('--- Ce que le jeu change dans les nuanceurs des autres ---');
{
  /* quad-ciel.js et quad-decor.js remplacent des phrases écrites ailleurs. L’une change là-bas ? La greffe saute sans bruit : un simple mot dans la console. Ici, elle rougit */
  const lis = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const tableau = (src, nom) => { // le tableau « nom = […] », tel qu’il est écrit dans le fichier
    let i = src.indexOf('[', src.indexOf(nom + ' = [')), n = 0, q = false; const a = i; if (src.indexOf(nom + ' = [') < 0) return [];
    for (; i < src.length; i++) {
      const c = src[i];
      if (q) { if (c === '\\') i++; else if (c === "'") q = false; } else if (c === "'") q = true; else if (c === '/' && src[i + 1] === '*') i = src.indexOf('*/', i) + 1; else if (c === '/' && src[i + 1] === '/') i = src.indexOf('\n', i);
      else if (c === '[') n++; else if (c === ']' && !--n) return new Function('return ' + src.slice(a, i + 1))();
    }
    return [];
  };
  const plat = f => lis(f).replace(/'\s*(?:\/\*[^]*?\*\/\s*|\/\/[^\n]*\n\s*)*[,+]\s*(?:\/\*[^]*?\*\/\s*|\/\/[^\n]*\n\s*)*'/g, '\n').replace(/\\n/g, '\n').replace(/\\'/g, "'"); // une ligne du nuanceur par morceau de texte
  const manque = (l, ou) => { const tout = ou.map(plat).join('\n'); return l.filter((x, i) => i % 2 === 0 && tout.indexOf(x) < 0).map(x => x.slice(0, 70)); };
  const C = 'js/sim/quad-ciel.js', D = 'js/sim/quad-decor.js', E = 'js/sim/quad-effets.js', DC = 'js/sim/decor.js', M = 'js/sim/monde.js', mal = []; let n = 0;
  [[C, 'BATI_V', [DC]], [C, 'BATI_F', [DC]], [C, 'ARBRES_F', [DC]], [C, 'SOL_V', [M]], [C, 'SOL_F', [M]], [D, 'MAISONS', [DC, C]], [C, 'NORD', [M]], [D, 'MAILLE', [M]]].forEach(x => { const l = tableau(lis(x[0]), x[1]); n += l.length / 2; if (!l.length || l.length % 2) mal.push(x[1] + ' introuvable'); manque(l, x[2]).forEach(y => mal.push(x[1] + ' : ' + y)); });
  tableau(lis(C), 'TREMPE').forEach(x => { n += x[2].length / 2; manque(x[2], [E, D]).forEach(y => mal.push('pluie sur « ' + x[0] + ' » : ' + y)); });
  { const x = (lis(C).match(/t = '(gl_FragColor = [^']*)'/) || [])[1]; n++; if (!x || lis(E).indexOf(x) < 0) mal.push('eau de nuit : ' + x); }
  /* celles qui tiennent en une ligne : la taille de la carte des pentes, les arbres lointains, le dôme du ciel */
  [[M, 'vec2( 1793.0, 1281.0 )'], [DC, 'float d = distance(c, b), lim ='], [DC, 'k = g * (1. - smoothstep(.78, 1., d / lim))'], [DC, 'sp = floor(iB.w / 16.)'], [M, '  gl_FragColor = vec4( col, 1.0 );'], [M, 'vec3 d = normalize( vDir )'], [C, '  gl_FragColor = vec4( col, 1.0 );'], [C, 'vec3 d = normalize( vDir )']].forEach(x => { n++; if (lis(x[0]).indexOf(x[1]) < 0 || lis(D).indexOf(x[1]) < 0) mal.push(x[0] + ' : ' + x[1]); });
  check('chaque phrase remplacée existe toujours, mot pour mot : ' + n, n >= 38 && !mal.length, mal);
  /* les corrections de la relecture « vrai iPhone » : chacune laisse une trace dans le code */
  const r = require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'docs/quad-suite/cles-iphone.js'), ROOT], { encoding: 'utf8' }).stdout, q = /^(\d+) sur (\d+) en place/.exec(r) || [];
  check('les corrections « vrai iPhone » sont toutes en place : ' + q[1] + ' sur ' + q[2], q[1] === q[2] && +q[2] > 60, r.slice(0, 500));
}

console.log('--- Branchements dans l’appli ---');
const sw = lisTexte('sw.js'), index = lisTexte('index.html'), appli = lisTexte('js/app.js'), sur = (f, t) => t.indexOf("'" + f + "'") !== -1;
const bloc = nom => sw.slice(sw.indexOf('var ' + nom + ' = ['), sw.indexOf('];', sw.indexOf('var ' + nom + ' = ['))).replace(/\/\/.*$/gm, ''), assets = bloc('ASSETS'), legers = bloc('LEGERS');
const images = fs.readdirSync(path.join(ROOT, 'img')).filter(f => /^quad-.*\.webp$/.test(f)).map(f => 'img/' + f), scripts = fs.readdirSync(path.join(ROOT, 'js/sim')).filter(f => /^quad-.*\.js$/.test(f)).map(f => 'js/sim/' + f);
check('photos du menu (' + mod.IMAGES.length + ') : toutes là, 60 Ko au plus (120 pour l’affiche), gardées hors ligne ; aucune oubliée', mod.IMAGES.every(n => images.indexOf('img/quad-' + n + '.webp') !== -1 && fs.statSync(path.join(ROOT, 'img/quad-' + n + '.webp')).size <= (n === 'affiche' ? 120 : 60) * 1024) && images.every(f => sur(f, legers) && mod.IMAGES.indexOf(f.slice(9, -5)) !== -1), images);
check('le menu, sa feuille et le chargeur s’installent avec l’appli', ['js/games/quad.js', 'css/games/quad.css', 'js/sim/quad-charge.js', 'js/sim/charge.js'].every(f => sur(f, assets) && existe(f)));
check('… mais index.html ne les demande qu’avec les fichiers communs qui les connaissent (tests/browser/test_maj.js) : « --crampons » dans css/style.css, la liste « quad » dans js/sim/charge.js', /:root \{[^}]*--crampons: 1;/.test(lisTexte('css/style.css')) && /getPropertyValue\('--crampons'\)/.test(index) && /_SCRIPTS\.quad\)\) return;/.test(index) && index.split('\n').filter(l => /quad(-charge)?\.(js|css)/.test(l)).every(l => /document\.(write|querySelector)|^ +'<script src=/.test(l)));
{ // le salon de « Rouler ensemble » : gardé hors ligne lui aussi, mais lu seulement par qui l’ouvre ; ce que le menu lui prête arrive dans le même ordre des deux côtés
  const noms = (f, motif) => ((motif.exec(lisTexte(f)) || [])[1] || f).replace(/\s+/g, ' '), donne = noms('js/games/quad.js', /GG\.sim\.quadSalon\(([^)]*)\);/), prend = noms('js/sim/quad-salon.js', /GG\.sim\.quadSalon = function \(([^)]*)\)/);
  check('« Rouler ensemble » vient à part : ni dans index.html, ni avec le menu, mais gardé hors ligne avec sa feuille', seul && index.indexOf('quad-salon') === -1 && sur('css/games/quad-salon.css', assets) && existe('css/games/quad-salon.css') && sur('js/sim/quad-salon.js', legers) && charge._GLOBAL['quad-salon'] === 'quadSalon');
  check('ce que le menu prête au salon : mêmes noms, même ordre', donne === prend && donne.split(', ').length > 50, [donne, prend]);
  console.log('  --  au démarrage de l’appli : js/games/quad.js ' + Math.round(fs.statSync(path.join(ROOT, 'js/games/quad.js')).size / 1000) + ' Ko ; en ouvrant « À plusieurs » : js/sim/quad-salon.js ' + Math.round(fs.statSync(path.join(ROOT, 'js/sim/quad-salon.js')).size / 1000) + ' Ko ; juste après le menu : js/sim/quad-finesse.js ' + Math.round(fs.statSync(path.join(ROOT, 'js/sim/quad-finesse.js')).size / 1000) + ' Ko');
  check('le menu, lu par toute l’appli à son ouverture, pèse moins de 220 Ko ; la haute finesse vient à part, gardée hors ligne', fs.statSync(path.join(ROOT, 'js/games/quad.js')).size < 220000 && index.indexOf('quad-finesse') === -1 && sur('js/sim/quad-finesse.js', legers) && charge._GLOBAL['quad-finesse'] === 'quadFinesse');
}
const annonces = (legers.match(/'[^']*quad-[^']*'/g) || []).map(x => x.slice(1, -1)), besoin = charge._SCRIPTS.quad.map(n => 'js/sim/' + n + '.js'), quads = besoin.filter(f => /quad-/.test(f));
check('le service worker n’annonce que des fichiers présents', annonces.every(existe), annonces.filter(f => !existe(f)));
const oublies = scripts.filter(f => f !== 'js/sim/quad-charge.js' && annonces.indexOf(f) === -1);
if (existe('js/sim/quad-jeu.js')) check('le jeu 3D est là : tous ses scripts existent et se gardent hors ligne', besoin.every(existe) && besoin.every(f => sur(f, legers)) && !oublies.length, [besoin.filter(f => !existe(f)), oublies]);
else console.log('  --  jeu 3D pas encore livré ; il manque : ' + quads.filter(f => !existe(f)).join(', ') + (oublies.length ? ' ; à inscrire dans LEGERS de sw.js : ' + oublies.join(', ') : ''));
check('scripts du jeu : « outils » d’abord, « quad-jeu » en dernier, chacun reconnu s’il est déjà là', charge._SCRIPTS.quad[0] === 'outils' && charge._SCRIPTS.quad[besoin.length - 1] === 'quad-jeu' && new Set(charge._SCRIPTS.quad).size === besoin.length && charge._SCRIPTS.quad.every(n => charge._GLOBAL[n]) && charge._SCRIPTS.quad.indexOf('quad-charge') === -1 && !charge._SCRIPTS.quad.some(n => /avion|cockpit/.test(n)));
const hors = scripts.filter(f => f !== 'js/sim/quad-charge.js' && f !== 'js/sim/quad-salon.js' && f !== 'js/sim/quad-finesse.js' && besoin.indexOf(f) === -1);       // le chargeur, le salon et la haute finesse : c’est le menu qui les demande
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
check('la feuille du menu vient après celle de l’écran 3D commun', feuille > index.indexOf('css/games/avion.css') && index.slice(0, index.indexOf('</head>')).split('css/games/quad.css').length === 2);
check('rangé avec les simulateurs', /id: 'simulation'[^}]*jeux: \[[^\]]*'quad'/.test(appli));
check('« Rouler ensemble » a son propre salon : dans le filtre « À plusieurs », jamais proposé par le salon commun, et les invitations lui arrivent', mod.min === 1 && mod.max === 1 && mod.ensemble === 6 && typeof mod.invite === 'function' && typeof mod.sortieGardee === 'function' && /filtre === 'plusieurs'\) return \(m\.ensemble \|\| m\.max\) > 1/.test(appli) && /hote\.invite\(court, invit\.de\)/.test(appli));
const credits = nu(de('neuf reglages')), licences = index.slice(index.indexOf('class="licences"'), index.indexOf('Tout le reste'));
check('sources citées dans le jeu, et en résumé à l’accueil', ['LiDAR HD', 'BD ORTHO', 'BD TOPO', 'IGN', 'Etalab 2.0', 'CC0', 'Three.js'].every(x => credits.indexOf(x) !== -1) && /Crampons/.test(licences) && ['IGN', 'Etalab 2.0', 'CC0', 'Three.js'].every(x => licences.indexOf(x) !== -1), [credits.slice(-900), licences.slice(-500)]);
{ // GitHub joue les suites par lots (tests/lot.js), à chaque envoi et avant chaque mise en ligne
  const lot = require('./lot.js').LOTS.quad || [], suites = fs.readdirSync(__dirname).map(f => (/^test_(quad\w*)\.js$/.exec(f) || [])[1]).filter(Boolean), oubli = suites.filter(s => lot.indexOf(s) < 0);
  check('les deux chaînes de vérification jouent ces essais : un lot de ' + lot.length + ' suites', suites.length > 6 && !oubli.length && ['.github/workflows/tests.yml', '.github/workflows/pages.yml'].every(f => /lot: \[[^\]]*\bquad\b[^\]]*\]/.test(lisTexte(f)) && /node tests\/lot\.js \$\{\{ matrix\.lot \}\}/.test(lisTexte(f))), oubli);
}
const TABLE = existe('data/quad/quad.json') ? JSON.parse(lisTexte('data/quad/quad.json')) : null;
if (TABLE) {
  const t = QC._saine(TABLE), tailles = Object.keys(t.fichiers).filter(f => !existe('data/quad/' + f) || fs.statSync(path.join(ROOT, 'data/quad', f)).size !== t.fichiers[f]), lourd = Object.keys(t.cartes).map(k => QC._total(QC._liste(t, k, ['sanglier'])));
  check('quad.json annonce les vraies tailles, sinon relancer outils/quad/table.py (' + Object.keys(t.fichiers).length + ' fichiers, ' + QC.mo(QC._total(QC._liste(t))) + ' en tout, ' + QC.mo(Math.max.apply(null, lourd)) + ' au plus pour rouler)', !tailles.length && Object.keys(t.fichiers).length === Object.keys(TABLE.fichiers).length, tailles);
  { const h = require('crypto'), mal = Object.keys(t.fichiers).filter(f => existe('data/quad/' + f) && t.v[f] !== h.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'data/quad', f))).digest('hex').slice(0, 8));
    check('… et leurs vraies empreintes : refait au même poids, un fichier change d’adresse ; inchangé, il ne se reprend jamais', Object.keys(t.v).length === Object.keys(t.fichiers).length && !mal.length, mal); }
  check('les trois terrains du menu y sont', Object.keys(mod.CARTES).every(k => t.cartes[k] && Object.keys(t.fichiers).some(f => f.indexOf('cartes/' + k + '-') === 0)));
  const tout = QC._liste(t, null, null, true), base = QC._liste(t).filter(f => !/-fin\.bin$/.test(f.chemin)); // les budgets du cahier (§ 3.3 et 3.4)
  check('10 Mo au plus pour la base, 27 avec le sol fin, 100 en tout', QC._total(base) <= 10e6 && QC._total(QC._liste(t)) <= 27e6 && QC._total(tout) <= 100e6, [QC._total(base), QC._total(QC._liste(t)), QC._total(tout)]);
  const loin = [], pentes = []; // les départs du menu sont ceux des terrains, au même endroit : quad-jeu les cherche par leur identifiant
  Object.keys(mod.DEPARTS).forEach(k => {
    const f = 'data/quad/cartes/' + k + '-sol.bin'; if (!existe(f)) return;
    const b = fs.readFileSync(path.join(ROOT, f)), meta = JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString('utf8')).meta;
    mod.DEPARTS[k].forEach(x => { const v = (meta.departs || []).find(q => q.id === x[0]), e = v ? Math.hypot(v.x - TABLE.cartes[k].x0 - x[2], v.z - TABLE.cartes[k].z0 - x[3]) : -1; if (e < 0 || e > 1.5 || v.nom !== x[1]) loin.push([k, x[0], v ? v.nom : 'introuvable', Math.round(e)]); });
    if ((meta.departs || []).length !== mod.DEPARTS[k].length || meta.departs[0].id !== mod.CARTES[k].depart) loin.push([k, 'le terrain en a ' + (meta.departs || []).length + ', le premier est ' + ((meta.departs || [])[0] || {}).id]);
    // les altitudes, lues dans le relief : celles des départs à 4 m près, celles du terrain à 10 m près
    if (!existe(f.replace('-sol.bin', '-relief.bin')) || !existe('js/sim/quad-relief.js')) return;
    require(path.join(ROOT, 'js/sim/quad-relief.js'));
    const o = fs.readFileSync(path.join(ROOT, f.replace('-sol.bin', '-relief.bin'))), r = GG.sim.quadRelief.toutDeSuite(o.buffer.slice(o.byteOffset, o.byteOffset + o.length)); let bas = 32767, haut = -32768;
    for (let i = 0; i < r.h.length; i++) { if (r.h[i] < bas) bas = r.h[i]; if (r.h[i] > haut) haut = r.h[i]; }
    (meta.departs || []).forEach(q => { const x = mod.DEPARTS[k].find(y => y[0] === q.id), a = r.zero + r.h[Math.round(q.z - TABLE.cartes[k].z0) * r.n + Math.round(q.x - TABLE.cartes[k].x0)] * r.unite; if (x && Math.abs(a - x[4]) > 4) loin.push([k, q.id, 'est à ' + Math.round(a) + ' m']); });
    mod.FRANCHIS[k].forEach(q => { // un franchissement qui ne se compte que dans un sens : son nom dit ce que fait la pente, au vrai relief
      const c = q[4] * Math.PI / 180, a = s => r.h[Math.round(q[2] - Math.cos(c) * s) * r.n + Math.round(q[1] + Math.sin(c) * s)] * r.unite, monte = a(q[3]) - a(-q[3]);
      if (q[5] && (/montée/i.test(q[0]) && monte < 1 || /descente/i.test(q[0]) && monte > -1)) pentes.push([q[0], Math.round(monte * 10) / 10 + ' m']);
    });
    const dit = mod.CARTES[k].alt.replace(/\u202f/g, '').match(/\d+/g).map(Number), vrai = [r.zero + bas * r.unite, r.zero + haut * r.unite];
    if (Math.abs(dit[0] - vrai[0]) > 10 || Math.abs(dit[1] - vrai[1]) > 10) loin.push([k, 'va de ' + vrai.map(Math.round).join(' à ') + ' m']);
  });
  check('les départs de la sortie libre sont ceux des terrains : même nom, même endroit, même altitude', !loin.length, loin);
  check('une « montée » monte et une « descente » descend, dans le sens où le jeu la compte', !pentes.length, pentes);
} else console.log('  --  data/quad/quad.json pas encore publié');

/* ============ chargeur : un faux réseau et un faux cache, réglables ============ */
const S = { fichiers: {}, journal: [], regle: null, mort: false, sansRange: false, actifs: 0, deFront: 0 }, B = { boites: {}, plein: false };
const attends = ms => new Promise(f => setTimeout(f, ms));
function octets(nom, n) { const b = new Uint8Array(n); for (let i = 0, k = nom.length; i < n; i++) b[i] = k = (k * 31 + i + nom.charCodeAt(i % nom.length)) & 255; return b; }
/* regle(chemin, n, [du, au]) → { html: une page, coupe: octets avant la coupure, gele: octets avant le silence, muet, code, tronque: octets envoyés, remplace: un autre contenu, entier, lent: ms par morceau } ; n : 1re, 2e… demande de ce fichier */
global.fetch = function (url, o) {
  o = o || {};
  const u = new URL(url), chemin = u.pathname.replace(/^\/(data\/quad\/)?/, ''), n = S.journal.filter(j => j.chemin === chemin).length, morceau = /^bytes=(\d+)-(\d+)$/.exec((o.headers || {}).Range || ''), x = S.regle && S.regle(chemin, n, morceau && [+morceau[1], +morceau[2]]) || {};
  S.journal.push({ chemin: chemin, range: morceau && [+morceau[1], +morceau[2]], v: u.search, marque: (o.headers || {})['x-gg-charge'], sur: o.cache === 'no-cache', douce: o.priority === 'low' });
  return new Promise((oui, non) => {
    const arret = () => non(Object.assign(new Error('annulé'), { name: 'AbortError' }));
    if (o.signal) { if (o.signal.aborted) return arret(); o.signal.addEventListener('abort', arret); }
    if (S.mort) return non(new TypeError('Failed to fetch'));
    if (x.muet) return null;
    const b = S.fichiers[chemin];
    if (!b || x.code) return oui(new Response('', { status: x.code || 404 }));
    let entier = x.remplace || b, tete = null;
    if (morceau && !S.sansRange && !x.remplace) { // comme un vrai serveur : 206 et la place du morceau, ou 416 s’il est au-delà de la fin
      if (+morceau[1] >= entier.length) return oui(new Response('', { status: 416, headers: { 'content-range': 'bytes */' + entier.length } }));
      tete = 'bytes ' + morceau[1] + '-' + Math.min(+morceau[2], entier.length - 1) + '/' + entier.length; entier = entier.subarray(+morceau[1], +morceau[2] + 1);
    }
    const envoi = x.tronque ? entier.subarray(0, x.tronque) : entier;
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
    }), { status: tete ? 206 : 200, headers: Object.assign({ 'content-length': String(entier.length), 'content-type': x.html ? 'text/html; charset=utf-8' : 'application/octet-stream' }, tete ? { 'content-range': tete } : {}) }));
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

  /* une mise à jour à moitié venue : ce terrain n'est entier que dans la version d'avant, cette machine que dans la neuve. À elles deux, elles ne font pas un départ */
  publie(); await neuf(); await part('barnabe'); await rouvre(); publie({ 'cartes/barnabe-relief.bin': 9300 }); S.fichiers['vehicules/sauterelle.bin'] = octets('vehicules/sauterelle.bin', 2950); { const t = JSON.parse(new TextDecoder().decode(S.fichiers['quad.json'])); t.fichiers['vehicules/sauterelle.bin'] = 2950; S.fichiers['quad.json'] = new TextEncoder().encode(JSON.stringify(t)); }
  await part('esteron', { vehicules: ['sauterelle'] }); reseau(false);
  { const w0 = mod._D.w, x = await QC.poids(), menu = v => { const p = mod._assainit({}); p.sorties = 2; p.libre.carte = 'barnabe'; p.libre.vehicule = v; const h = mod._html(p, 'libre', { w: mod._D.w }); return ((/class="qd-poids-go">([^<]*)</.exec(h) || [])[1] || '').replace(/[\u00a0\s]+/g, ' '); };
    mod._D.w = { base: 0, baseAvant: false, communs: x.communs, cartes: x.cartes, machines: x.machines, reste: 0 };
    const exact = async v => [(await QC.poids('barnabe', [v])).manquants, (await rate(part('barnabe', { vehicules: [v] }))).code || ''], l = [await exact('grillon'), await exact('sauterelle')], dit = [menu('grillon'), menu('sauterelle')], phrase = mod._horsLigne({ carte: 'barnabe', vehicule: 'sauterelle' }).replace(/\u00a0/g, ' ');
    check('mise à jour à moitié venue, hors ligne : la touche et la phrase disent ce que le départ fera', l[0][0] === 0 && l[0][1] === 'aucune erreur' && l[1][0] === 9300 && l[1][1] === 'hors-ligne' && dit[0] === '' && /^Hors ligne : il manque/.test(dit[1]) && /cette machine n’est pas encore/.test(phrase) && /le Grillon/.test(phrase) && !/Sauterelle/.test(phrase), [l, dit, phrase, x.cartes.barnabe, x.machines]);
    mod._D.w = w0; reseau(true); }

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
  {
    /* le même, sur un Wi-Fi sans Internet : le téléphone se croit en ligne, mais rien ne le remplacerait */
    const m = B.boites[QC.CACHE].m, cle = Array.from(m.keys()).find(x => /matieres\.json/.test(x)), bon = m.get(cle); m.set(cle, new Blob(['{"roche":12']));
    S.mort = true; e = await rate(pq.json('matieres/matieres.json')); const la = m.has(cle); m.set(cle, bon); const lu = await pq.json('matieres/matieres.json'); S.mort = false;
    check('… mais seulement si le réseau peut le rendre : sinon il reste, et il se relit', e.code === 'abime' && la && lu.roche === 1, [e.code, la]);
    /* la mémoire a manqué un instant : une seule lecture rate, et rien ne répond, ou seulement la page de connexion de l’hôtel */
    const relief = Array.from(m.keys()).find(x => /barnabe-relief/.test(x)), photo = Array.from(m.keys()).find(x => /barnabe-photo\.webp/.test(x)), lit = Boite.prototype.match, avant = range().join(), suites = [];
    for (const reseauDe of ['mort', 'portail', 'bon']) {
      let une = true; await rouvre(); Boite.prototype.match = function (k) { return une && (k.url || k) === relief ? (une = false, Promise.reject(new Error('mémoire'))) : lit.call(this, k); };
      S.mort = reseauDe === 'mort'; if (reseauDe === 'portail') S.regle = () => ({ html: true, remplace: new TextEncoder().encode('<html>Bienvenue') });
      await rate(part('barnabe')); Boite.prototype.match = lit; if (reseauDe !== 'bon') { await QC.jeter({ chemin: 'cartes/barnabe-photo.webp' }); suites.push(range().join() === avant, (await rate(part('barnabe'))).code === 'aucune erreur'); }
      else { await QC.jeter({ chemin: 'cartes/barnabe-photo.webp' }); suites.push(m.has(relief) && !m.has(photo)); }
    }
    check('une lecture qui rate une fois : le fichier reste tant que rien ne peut le rendre, et le départ suivant marche ; avec du réseau, il est repris', suites.length === 5 && suites.every(Boolean), suites);
  }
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
  await neuf(); B.plein = u => /-hd\.bin/.test(u); await part('barnabe', { hd: true }); pq = await part('barnabe');
  check('… et si la place manque pendant qu’elle arrive : on s’arrête là, sans la garder en mémoire, et le terrain, lui, se garde toujours', fines().length <= 2 && !LES.some(pq.a) && !QC.plein() && range().some(x => /barnabe-relief/.test(x)) && (await QC.poids('barnabe', ['grillon'])).manquants === 0, fines());
  await neuf(); await part('barnabe'); await rouvre(); reseau(false); { const totaux = []; pq = await part('barnabe', { hd: true, progres: (f, t) => totaux.push(t) }); check('hors ligne : on ne l’attend pas, et la jauge ne la compte pas', !Math.max.apply(null, totaux) && pq.a('cartes/barnabe-relief.bin') && !S.journal.length, [totaux, S.journal]); }
  await neuf(); { const r = await QC.suite({ force: true, hd: true }), p = await QC.poids(null, null, { hd: true }); check('tout garder, haute finesse comprise : tout y est, et plus rien ne manque', r.complet && !p.manquants && p.octets === somme(Object.keys(TAILLES)) + 11 + Object.keys(FINES).reduce((s, k) => s + FINES[k], 0) && Object.keys(FINES).every(k => range().some(x => x.indexOf(k + '?') === 0)), [p, range()]); }
  await neuf(); await part('barnabe', { hd: true }); await QC.jeter({ carte: 'barnabe', vehicules: ['grillon'] }); check('« jeter » un départ la jette aussi : un fichier illisible ne revient pas à chaque fois', range().join() === 'quad.json', range());
  console.log('--- Chargeur : les gros fichiers, morceau par morceau ---');
  const GROS = Object.assign({}, QC._GROS), crypte = require('crypto'), PH = 'cartes/barnabe-photo-hd.bin', sha = b => crypte.createHash('sha1').update(b).digest('hex').slice(0, 8);
  const signe = (change) => { const t = JSON.parse(new TextDecoder().decode(S.fichiers['quad.json'])); t.v = {}; Object.keys(t.fichiers).forEach(k => { t.v[k] = sha(S.fichiers[k]); }); Object.assign(t.v, change); S.fichiers['quad.json'] = new TextEncoder().encode(JSON.stringify(t)); return t; }; // la table, avec ses empreintes, comme outils/quad/table.py
  const recus = f => S.journal.filter(j => j.chemin === f), pese1 = f => recus(f).reduce((s, j) => s + (j.range ? Math.min(j.range[1], S.fichiers[f].length - 1) - j.range[0] + 1 : S.fichiers[f].length), 0), pieces = f => range().filter(x => x.indexOf(f + '?') === 0 && /&o=/.test(x)).length;
  Object.assign(QC._GROS, { des: 8000, morceau: 1000, tranche: 4 });
  const FIN = () => QC.jeu({ carte: 'barnabe', vehicules: ['grillon'], suite: false, hd: true });
  publie(FINES); signe(); await neuf(); pq = await FIN();
  check('un gros fichier : demandé par morceaux, rangé par morceaux, avec sa fiche ; le jeu le reçoit entier, intact', recus(PH).length === 4 && recus(PH).every(j => j.range && j.range[1] - j.range[0] < 4000) && pieces(PH) === 14 && range().some(x => x.indexOf(PH) === 0 && /&entier$/.test(x)) && pq.a(PH) && Buffer.from(await pq.tampon(PH)).equals(Buffer.from(S.fichiers[PH])) && (await pq.blob(PH)).size === 13100 && pese1(PH) === 13100, [recus(PH), range()]);
  await rouvre(); reseau(false); pq = await part('barnabe'); check('… et le retrouve sans réseau', pq.a(PH) && Buffer.from(await pq.tampon(PH)).equals(Buffer.from(S.fichiers[PH])) && !S.journal.length && (await QC.poids('barnabe', ['grillon'], { hd: true })).manquants === 0);
  await neuf(); S.regle = f => (f === PH || /relief/.test(f) ? { coupe: 1000 } : null); const jauge = []; pq = await part('barnabe', { hd: true, progres: (f, t) => jauge.push([f, t]) });
  check('coupé à chaque morceau : il avance quand même jusqu’au bout, sans rien redemander, et la jauge reste juste', pq.a(PH) && Buffer.from(await pq.tampon(PH)).equals(Buffer.from(S.fichiers[PH])) && recus(PH).length === 14 && new Set(recus(PH).map(j => j.range[0])).size === 14 && jauge[jauge.length - 1][0] === jauge[jauge.length - 1][1] && jauge.every(x => x[0] <= x[1]), [recus(PH).length, jauge.slice(-2)]);
  for (const ou of [2500, 12000, 13099]) { // un morceau, presque tout, le dernier octet
    await neuf(); let vu = 0; const veut = Math.floor(ou / 1000);
    S.regle = (f, n, m) => { if (f !== PH || ou > Math.min(m[1], 13099)) return null; vu++; return { coupe: Math.ceil((ou - m[0]) / 1000) * 1000, tronque: Math.max(1, ou - m[0]) }; };
    pq = await FIN(); const garde = pieces(PH); await rouvre(); po = await QC.poids('barnabe', ['grillon'], { hd: true });
    const reste = po.cartes.barnabe.manquants; pq = await FIN();
    check('l’appli fermée après une coupure à l’octet ' + ou + ' : ' + garde + ' morceaux gardés, le poids annoncé est ce qui manque, et c’est tout ce qui se redemande', vu > 0 && garde === veut && reste === 13100 - veut * 1000 && pese1(PH) === reste && demandes().every(x => /-hd/.test(x)) && Buffer.from(await pq.tampon(PH)).equals(Buffer.from(S.fichiers[PH])), [vu, garde, veut, reste, pese1(PH), demandes()]);
  }
  await neuf(); S.sansRange = true; S.regle = (f, n) => (f === PH && !n ? { coupe: 6500 } : null); pq = await FIN(); S.sansRange = false;
  check('un serveur qui ne sait pas couper : ce fichier seul recommence, et l’on ne garde que ce qui manquait', recus(PH).length === 2 && !recus(PH)[1].range && pq.a(PH) && pieces(PH) === 14 && Buffer.from(await pq.tampon(PH)).equals(Buffer.from(S.fichiers[PH])), recus(PH));
  { const cri = console.warn, dits = []; console.warn = t => dits.push(String(t));
    await neuf(); S.regle = f => (f === PH ? { remplace: octets('<html>portail', 1200), html: true } : null); pq = await FIN();
    check('la page d’un hôtel à sa place : demandée une fois, rien de rangé, on roule sans', !pq.a(PH) && recus(PH).length === 1 && !pieces(PH) && pq.a('cartes/barnabe-relief.bin'), recus(PH));
    await neuf(); S.fichiers[PH] = octets(PH, 9000); pq = await FIN(); const court = recus(PH).length; publie(FINES); signe();
    check('plus court sur le site que dans la table : refusé dès la première réponse', !pq.a(PH) && court === 1 && !pieces(PH), court);
    await neuf(); S.fichiers[PH] = octets('autre', 13100); pq = await FIN(); const faux1 = pieces(PH); publie(FINES); signe();
    check('au bon poids, mais pas le bon : l’empreinte le dit, et rien n’en reste', !pq.a(PH) && !faux1 && dits.some(x => /photo-hd\.bin n’a pas l’empreinte/.test(x)), [faux1, dits]);
    await neuf(); signe({ 'cartes/barnabe-sol.bin': '00000000' }); e = await rate(part('barnabe')); await calme(); signe();
    check('un petit fichier aussi : jamais rangé, une phrase claire', e.code === 'autre' && !range().some(x => /barnabe-sol/.test(x)) && recus('cartes/barnabe-sol.bin').length === 1, [e.code, range()]);
    await neuf(); const REL = 'cartes/barnabe-relief.bin'; S.regle = f => (f === REL && recus(REL).length === 2 && S.fichiers[REL].length === 9200 ? (publie(Object.assign({}, FINES, { [REL]: 9250 })), signe(), null) : null); pq = await part('barnabe');
    check('le site change au milieu d’un gros fichier : on finit avec le neuf, sans morceau de l’ancien', pq.table.fichiers[REL] === 9250 && Buffer.from(await pq.tampon(REL)).equals(Buffer.from(S.fichiers[REL])) && !range().some(x => /relief\.bin\?v=9200/.test(x)), range().filter(x => /relief/.test(x)));
    console.warn = cri; publie(FINES); signe(); }
  await neuf(); await FIN(); const k7 = Array.from(B.boites[QC.CACHE].m.keys()).filter(x => /photo-hd/.test(x) && /&o=5000/.test(x))[0]; B.boites[QC.CACHE].m.delete(k7); await rouvre(); po = await QC.poids('barnabe', ['grillon'], { hd: true }); pq = await FIN();
  check('un morceau perdu par le téléphone : lui seul revient', !!k7 && po.manquants === 1000 && pese1(PH) === 1000 && Buffer.from(await pq.tampon(PH)).equals(Buffer.from(S.fichiers[PH])), [po.manquants, recus(PH)]);
  await neuf(); { let n = 0; B.plein = u => /photo-hd/.test(u) && ++n > 5; pq = await FIN(); check('plus de place au sixième morceau : la place prise est rendue, le terrain est là, et le téléphone n’est pas dit plein', !pq.a(PH) && !pieces(PH) && !QC.plein() && (await QC.poids('barnabe', ['grillon'])).manquants === 0, range()); }
  await neuf(); { let n = 0; B.plein = u => /relief/.test(u) && ++n > 3; pq = await part('barnabe'); const r = Buffer.from(await pq.tampon('cartes/barnabe-relief.bin')).equals(Buffer.from(S.fichiers['cartes/barnabe-relief.bin'])), n1 = S.journal.length; pq = await part('barnabe'); await pq.tampon('cartes/barnabe-relief.bin');
    check('plus de place au milieu d’un terrain : il se finit en mémoire, et sert toute la séance', r && QC.plein() && S.journal.length === n1 && (await QC.poids('barnabe', ['grillon'])).manquants === 0, [r, S.journal.length - n1]); }
  await neuf(); await FIN(); await rouvre(); publie(Object.assign({}, FINES, { 'cartes/esteron-photo.webp': 4800 }), 7); signe(); pq = await FIN();
  check('nouvelle version du jeu, fichiers inchangés : pas un octet redemandé', !demandes().length && pq.a(PH), demandes());
  await rouvre(); S.fichiers[PH] = octets('refaite', 13100); signe(); po = await QC.poids('barnabe', ['grillon'], { hd: true });
  check('… refaite au même poids : elle seule est à reprendre', po.manquants === 13100, po.manquants); publie(FINES); signe();

  console.log('--- La haute finesse, carte par carte ---');
  const PE = 'cartes/esterel-photo-hd.bin', PARTAGE = ['matieres/matieres-hd.bin', 'vehicules/pilote-hd.bin', 'vehicules/grillon-hd.bin'], pesent = l => l.reduce((s, k) => s + FINES[k], 0), fini = () => jusqua(async () => !HF.etat().marche);
  const seance = async () => { await HF.oublie(); await neuf(); await part('barnabe'); S.journal = []; await HF.pese(); }, venus = () => fines().reduce((l, f) => l.concat(l.indexOf(f) < 0 ? f : []), []), octetsVenus = () => venus().reduce((s, f) => s + pese1(f), 0);
  Object.assign(HF._DELAIS, { reessai: 20, retour: 5, dit: 0 });
  await seance(); let annonce = HF.prendre('barnabe'), annonce2; const quoi = [], arrives2 = []; const chut = HF.ecoute((q, f) => { quoi.push(q); if (f) arrives2.push(f); });
  check('le poids annoncé : sa photo, et ce qui sert partout ; un terrain pas encore là se reconnaît', annonce === 13100 + pesent(PARTAGE) && HF.vue.cartes.barnabe.base && !HF.vue.cartes.esterel.base && !HF.vue.cartes.barnabe.la && HF.rendrait('barnabe') === 0, [annonce, HF.vue]);
  pq = await part('barnabe'); const guet = []; const fin2 = pq.guette(f => guet.push(f)), avant2 = pq.a(PH);
  HF.veut(['barnabe']); HF.va(); annonce2 = HF.prendre('esterel'); HF.veut(['barnabe', 'esterel']); HF.va(); await fini();
  check('deux cartes demandées coup sur coup : ce qui est commun n’est annoncé, ni pris, qu’une fois ; la première d’abord', annonce2 === 12900 && venus().join() === [PH].concat(PARTAGE, PE).join() && octetsVenus() === annonce + annonce2 && HF.vue.cartes.barnabe.la && HF.vue.cartes.esterel.la && HF.vue.tout.manque === FINES['vehicules/tarasque-hd.bin'], [annonce2, venus(), octetsVenus(), annonce]);
  check('le jeu en route l’apprend, fichier par fichier, une fois chacun entier', !avant2 && guet.join() === venus().join() && pq.a(PH) && (await pq.blob(PH)).size === 13100 && quoi.indexOf('fini') === quoi.length - 1 && arrives2.length === 5, [guet, quoi.slice(-3)]);
  fin2(); check('« Essentielle » : le jeu la dit absente, même là', !(await part('barnabe', { hd: false })).a(PH) && (await part('barnabe')).a(PH));
  const r1 = HF.rendrait('esterel'), rendu1 = await HF.retire('esterel'), r2 = HF.rendrait('barnabe'), rendu2 = await HF.retire('barnabe');
  check('retirer : la photo de la carte seule, puis le reste avec la dernière ; les terrains restent, et la place annoncée est la place rendue', r1 === 12900 && rendu1 === 12900 && r2 === annonce && rendu2 === annonce && !range().some(x => /-hd/.test(x)) && (await QC.poids('barnabe', ['grillon'])).manquants === 0, [r1, rendu1, r2, rendu2, range()]);
  await seance(); S.regle = f => (/-hd/.test(f) ? { lent: 3 } : null); HF.veut(['barnabe']); HF.va(); await jusqua(async () => pieces(PH) > 2); await HF.retire('barnabe'); await attends(60);
  check('retirer pendant que cela arrive : tout s’arrête, pas un morceau ne traîne', !range().some(x => /-hd/.test(x)) && !HF.etat().marche && HF.vue.cartes.barnabe.manque === 13100, range().filter(x => /-hd/.test(x)));
  await seance(); S.regle = f => (/-hd/.test(f) ? { lent: 3 } : null); HF.veut(['barnabe']); HF.va(); await jusqua(async () => pieces(PH) > 4); HF.arrete('barnabe'); await calme(); await HF.pese(); const la3 = pieces(PH), reste3 = HF.prendre('barnabe'); S.regle = null; S.journal = []; HF.veut(['barnabe']); HF.va(); await fini();
  check('arrêter, puis reprendre : seulement la suite, au poids dit', la3 >= 5 && la3 < 14 && reste3 === annonce - la3 * 1000 && octetsVenus() === reste3 && HF.vue.cartes.barnabe.la, [la3, reste3, octetsVenus()]);
  await seance(); HF.veut(['barnabe']); HF.va(); HF.arrete('barnabe'); await attends(60); { const rien = !fines().length && !HF.etat().marche; HF.veut(['barnabe', 'esterel']); HF.va(); HF.arrete('barnabe'); await fini();
    check('arrêter à peine demandée, avant le premier octet : rien ne part, et l’autre carte vient sans elle', rien && venus()[0] === PE && venus().indexOf(PH) < 0 && HF.vue.cartes.esterel.la, [rien, venus()]); }
  await seance(); S.regle = f => (/-hd/.test(f) ? { lent: 3 } : null); HF.veut(['barnabe']); HF.va(); await jusqua(async () => pieces(PH) > 2); patience({ suite: 250 }); S.regle = null; await part('esterel'); { const n = S.journal.length, m = S.journal.slice().reverse().findIndex(j => /-hd/.test(j.chemin)); await attends(100); const pause = S.journal.length === n; await fini(); patience();
    check('un départ passe devant : la file s’efface, puis reprend seule sans rien perdre', pause && m >= CARTE('esterel').length && HF.vue.cartes.barnabe.la && pieces(PH) === 14 && new Set(recus(PH).map(j => j.range[0])).size >= recus(PH).length - 1, [pause, m, recus(PH)]); }
  await seance(); S.regle = (f, n) => (/-hd/.test(f) && n < 8 ? { coupe: 0 } : null); HF.veut(['barnabe']); HF.va(); await jusqua(async () => HF.etat().cause === 'reseau'); const attendait = HF.etat().marche; await fini();
  check('une coupure : elle attend, le dit, et reprend seule', attendait && HF.vue.cartes.barnabe.la && !HF.etat().cause, HF.etat());
  await seance(); S.regle = (f, n) => (f === PH && n < 8 ? { coupe: 0 } : null); { const dites = [], assez = HF.ecoute(q => { if (q === 'etat') dites.push(HF.etat().cause); }); HF.veut(['barnabe']); HF.va(); await fini(); assez();
    check('… réessayer ne lui fait pas dire qu’elle arrive : elle le dit au premier octet', dites.join('|') === '|reseau|reseau|', dites); }
  await seance(); { let n = 0; B.plein = u => /matieres-hd/.test(u) && ++n > 2; HF.veut(['barnabe']); HF.va(); await fini(); check('plus de place : elle s’arrête, le dit, garde ce qui est entier, et rend le reste', HF.etat().cause === 'place' && pieces(PH) === 14 && !pieces('matieres/matieres-hd.bin') && !QC.plein(), [HF.etat(), range()]); }
  await seance(); S.fichiers['quad.json'] = new TextEncoder().encode(JSON.stringify(Object.assign(signe(), {}))); delete S.fichiers['matieres/matieres-hd.bin']; HF.veut(['barnabe']); HF.va(); await fini();
  check('un fichier annoncé, mais pas en ligne, n’empêche pas les autres', !HF.etat().cause && pieces(PH) === 14 && range().some(x => /pilote-hd/.test(x)) && range().some(x => /grillon-hd/.test(x)) && HF.vue.cartes.barnabe.la, [HF.etat(), range()]); publie(FINES); signe();
  await seance(); { const cri = console.warn; console.warn = () => {}; S.fichiers[PH] = octets('autre', 13100); HF.veut(['barnabe']); HF.va(); await fini(); console.warn = cri; check('la mauvaise empreinte : une seule fois, puis on le dit', HF.etat().cause === 'autre' && pese1(PH) === 13100 && !pieces(PH), [HF.etat(), pese1(PH)]); publie(FINES); signe(); }
  await seance(); GG.sim.ecran = { actuel: () => ({ enPause: false }) }; QC._DELAIS.repos = 40; HF.veut(['barnabe']); { const h = Date.now(); HF.va(); await jusqua(async () => pieces(PH) > 5); const d = Date.now() - h, un = recus(PH).every(j => j.range[1] - j.range[0] < 1000); GG.sim.ecran = undefined; await fini();
    check('en pleine sortie : un morceau à la fois, et un repos entre deux ; hors d’elle, à pleine vitesse', d >= 5 * 40 && un && HF.vue.cartes.barnabe.la, [d, recus(PH)]); } patience();
  chut(); await HF.oublie(); QC.surDepart = null; Object.assign(QC._GROS, GROS);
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
  /* le premier téléchargement de l’avion s’est arrêté en route : une piste est là, l’autre non. Crampons, qui ne les montre pas, refusait de partir sans réseau */
  { const deux = v => { decor(v, 100 + v, 900); const m = JSON.parse(new TextDecoder().decode(S.fichiers['data/cote-azur/monde.json'])); m.fichiers['aero/phare.webp'] = 700; S.fichiers['data/cote-azur/monde.json'] = new TextEncoder().encode(JSON.stringify(m)); S.fichiers['data/cote-azur/aero/phare.webp'] = octets('data/cote-azur/aero/phare.webp', 700); };
    await neuf(); deux(1); await prend('quad'); await jusqua(async () => await gardee() === 1); const cle = charge._liste(JSON.parse(new TextDecoder().decode(S.fichiers['data/cote-azur/monde.json'])), false).filter(f => /piste/.test(f.chemin))[0];
    await B.boites[DECOR].put(cle.url, new Response(octets('data/cote-azur/aero/piste.webp', 900)));
    const seul = async () => { charge.oublier(); return [await charge.pret('quad'), (await charge.poids('quad')).manquants]; };
    reseau(false); const coupe = await seul(); reseau(true); S.mort = true; const muet = await seul(); S.mort = false; const avec = await seul();
    check('l’avion arrêté en plein téléchargement : Crampons part quand même sans réseau, connecté pour rien ou non', coupe.join() === 'true,0' && muet.join() === 'true,0', [coupe, muet]);
    check('… et avec du réseau, il prend la piste qui manque : le ménage ne retirera rien à l’avion', avec[1] === 700, avec);
    /* une version neuve arrive là-dessus : celle d’avant sert encore à Crampons, au choix du joueur, ou si la neuve n’a pas pu venir */
    const memeVersion = (await charge.poids('quad')).avant; deux(2); charge.oublier(); S.journal = []; const neuve = await charge.poids('quad'); await rate(charge.jeu('quad', { avant: true })); const pris = S.journal.map(j => j.chemin).filter(x => /relief|sol\/|aero/.test(x));
    charge.oublier(); S.regle = x => (/relief/.test(x) ? { code: 500 } : null); const sans = await rate(charge.jeu('quad')); S.regle = null; await neuf(); charge.oublier(); S.regle = x => (/relief/.test(x) ? { code: 500 } : null); const rien = await rate(charge.jeu('quad')); S.regle = null;
    check('… une version neuve en ligne : celle d’avant, entière pour lui, est offerte et ne demande rien ; elle le dépanne aussi si la neuve n’arrive pas', !memeVersion && neuve.avant && neuve.manquants === 1752 && !pris.length && sans.code === 'script' && rien.code === 'reseau', [memeVersion, neuve.avant, neuve.manquants, pris, sans.code, rien.code]); }
  { // un réseau muet : le téléphone se dit connecté, la table du décor est venue, puis plus rien. Les photos qui manquent ne servent qu’à l’avion : Crampons partait au bout de 78 s, ou pas du tout
    const outils = GG.sim.outils, plus = charge._DELAIS.plus; GG.sim.outils = { lirePaquet: () => ({}) }; global.THREE = {}; charge._DELAIS.plus = 150;
    const trois = v => { decor(v, 100 + v, 900 + v); const m = JSON.parse(new TextDecoder().decode(S.fichiers['data/cote-azur/monde.json'])); ['a', 'b'].forEach(n => { m.fichiers['aero/' + n + '.webp'] = 700; S.fichiers['data/cote-azur/aero/' + n + '.webp'] = octets(n, 700); }); S.fichiers['data/cote-azur/monde.json'] = new TextEncoder().encode(JSON.stringify(m)); };
    const roule = async () => { charge.oublier(); S.journal = []; const h = Date.now(), x = await charge.jeu('quad').catch(e => e); const d = Date.now() - h; await attends(80); return { x: x, d: d, aero: S.journal.filter(j => /aero/.test(j.chemin)).length }; };
    await neuf(); delete B.boites[DECOR]; trois(1); charge.oublier(); await charge.garder('avion'); for (const k of B.boites[DECOR].m.keys()) if (/aero\/[ab]/.test(k)) B.boites[DECOR].m.delete(k);
    S.regle = x => (/aero/.test(x) ? { muet: true } : null); const muet = await roule(); S.regle = null;
    check('réseau muet, photos de l’avion en partie là : Crampons part quand même, en un instant, et ne les demande qu’une fois', !!muet.x.monde && muet.d < 1500 && muet.aero === 2 && await charge.pret('quad') && !charge.plein(), [muet.x.code, muet.d, muet.aero]);
    const venu = await roule(); check('… le réseau revenu, elles viennent avec le départ suivant', !!venu.x.monde && venu.aero === 2 && await charge.pret('avion'), [venu.x.code, venu.aero]);
    trois(2); S.regle = x => (/aero/.test(x) ? { muet: true } : null); const neuve = await roule(); S.regle = null; const reste = await gardee(); reseau(false); charge.oublier(); const vole = await charge.pret('avion'); reseau(true);
    check('un décor neuf venu sans les photos de l’avion : Crampons en profite, l’avion garde le sien entier, sans réseau', neuve.x.monde.version === 2 && reste === 1 && vole, [neuve.x.code, reste, vole]);
    const apres = await roule(); await jusqua(async () => await gardee() === 2); check('… et tout passe à la version neuve quand elles viennent', apres.x.monde.version === 2 && await gardee() === 2 && await charge.pret('avion') && !la3d().some(x => /901/.test(x)), [await gardee(), la3d()]);
    /* la version d’avant ne s’en va que si la neuve sert tout ce qu’elle servait, aux trois jeux */
    const garde1 = async id => { delete B.boites[DECOR]; trois(1); charge.oublier(); await charge.garder(id); trois(2); charge.oublier(); }, sansReseau = async id => { await attends(80); const v = await gardee(); reseau(false); charge.oublier(); const p = await charge.pret(id); reseau(true); return v + ' ' + p; };
    await garde1('avion'); await charge.poids('quad'); S.regle = x => (/aero/.test(x) ? { muet: true } : null); const stop = new AbortController(), parti = charge.jeu('quad', { signal: stop.signal }).catch(e => e); await attends(80); stop.abort(); await parti; S.regle = null;
    reseau(false); const hors = await charge.jeu('quad').catch(e => e); const suivi = await sansReseau('avion');
    check('une mise à jour coupée en route : Crampons part avec ce qui est venu, et l’avion garde sa version entière', !!hors.monde && hors.monde.version === 2 && suivi === '1 true', [hors.code, suivi]);
    const autres = {}; for (const id of ['voiture', 'avion']) { await garde1('quad'); const x = await charge.jeu(id, id === 'avion' ? { loin: true } : {}).catch(e => e); autres[id] = (x.monde ? x.monde.version : x.code) + ' ' + await sansReseau('quad'); }
    check('un décor neuf pris pour la voiture, ou pour un vol d’Europe, n’en a pas toutes les photos : Crampons garde le sien', autres.voiture === '2 1 true' && autres.avion === '2 1 true', autres);
    /* un téléphone presque plein : les fichiers neufs ont tenu, leur table non. Le ménage jetait quand même ceux d’avant, et plus rien ne partait sans réseau */
    await garde1('quad'); B.plein = u => /monde\.json/.test(u); const sature = await charge.garder('quad').then(() => 'gardé', e => e.code); B.plein = false; const encore = await sansReseau('quad');
    check('plus de place pour la table neuve : celle d’avant reste, avec ses fichiers, et « garder » dit que la place manque', sature === 'place' && encore === '1 true', [sature, encore]);
    charge._DELAIS.plus = plus; delete global.THREE; if (outils) GG.sim.outils = outils; else delete GG.sim.outils; charge.oublier(); await neuf(); }
  { // un poste de pilotage rangé abîmé : « Recharger l’application » garde le décor, donc lui aussi ; un neuf prend sa place, au premier vol avec du réseau
    await neuf(); delete B.boites[DECOR]; decor(1, 100, 900); charge.oublier(); const un = (await charge.cockpit('cigale.bin', 'bin')).byteLength, u = Array.from(B.boites[DECOR].m.keys()).filter(k => /cigale/.test(k))[0];
    const taille = async () => (await (await B.boites[DECOR].match(u)).blob()).size; await B.boites[DECOR].put(u, new Response(octets('x', 100))); reseau(false); charge.oublier(); const deux = (await charge.cockpit('cigale.bin', 'bin').catch(() => ({}))).byteLength; await attends(60); const seul = await taille();
    reseau(true); charge.oublier(); await charge.cockpit('cigale.bin', 'bin').catch(() => 0); await jusqua(async () => await taille() === 7000);
    check('un poste de pilotage abîmé reste tant qu’il n’y a pas de réseau, puis laisse la place à un neuf', un === 7000 && deux === 100 && seul === 100 && await taille() === 7000, [un, deux, seul, await taille()]); charge.oublier(); await neuf(); }
  { // le site change pendant que l’appli est ouverte : sa table, lue au premier départ, ne dit plus la taille de ce qu’il rend
    delete B.boites[DECOR]; decor(1, 100, 900); charge.oublier(); await charge.poids('quad'); decor(2, 130, 900);
    const relief = async () => { S.journal = []; await charge.jeu('quad').catch(e => e); await attends(80); return S.journal.filter(j => /relief/.test(j.chemin)).length; }, un = await relief(), deux = await relief();
    check('le site change alors que l’appli est ouverte : ce qu’il a rendu ne se redemande pas à chaque départ', un === 1 && deux === 0, [un, deux]); }
  { // l’écran : allumé pour ce que l’on attend, pas pour la suite qui vient en fond
    const E = GG.sim.ecran, dits = []; GG.sim.ecran = { tenir: (n, oui) => dits.push(n + ' ' + oui) }; publie(); await neuf(); QC.oublier();
    const p1 = await part('barnabe'); await attends(30); const depart = dits.splice(0).join(); await QC.suite({ accord: true }).then(null, () => 0); await attends(30); const fond = dits.splice(0).join(); await rouvre(); B.boites = {}; await QC.suite({ force: true }).then(null, () => 0); await attends(30); const garder = dits.splice(0).join();
    check('un terrain que l’on attend, ou « Tout garder », tient l’écran allumé ; la suite, en fond, laisse le téléphone s’éteindre', !!p1 && depart === 'decor true,decor false' && fond === '' && garder === 'decor true,decor false', [depart, fond, garder]);
    await neuf(); await part('barnabe', { suite: true, accord: true }); await attends(10); dits.length = 0; await jusqua(async () => (await QC.poids()).manquants === 0); await attends(30);
    check('… même quand elle part toute seule, vingt secondes après une sortie', (await QC.poids()).manquants === 0 && !dits.length, dits);
    if (E) GG.sim.ecran = E; else delete GG.sim.ecran; publie(); await neuf(); }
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
