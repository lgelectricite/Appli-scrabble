/*
 * Ciel d’Azur, hors du simulateur lui-même (qui a tests/test_avion_vol.js) :
 * module du registre, progression, table des missions confrontée au vrai
 * relief, lecture des paquets du décor, chargeur, écran, commandes et règles
 * du service worker.
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const DECOR = path.join(ROOT, 'data', 'cote-azur');

let failures = 0;
function check(nom, ok, extra) {
  if (ok) console.log('  OK  ' + nom);
  else { failures++; console.log('  FAIL ' + nom + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 600) : '')); }
}

const boite = {};
global.localStorage = {
  getItem: k => (k in boite ? boite[k] : null),
  setItem: (k, v) => { boite[k] = String(v); },
  removeItem: k => { delete boite[k]; }
};
require(path.join(ROOT, 'js/games/registry.js'));
const GG = global.GG || globalThis.GG;
const outils = require(path.join(ROOT, 'js/sim/outils.js'));
const charge = require(path.join(ROOT, 'js/sim/charge.js'));
const ecran = require(path.join(ROOT, 'js/sim/ecran.js'));
const commandes = require(path.join(ROOT, 'js/sim/commandes.js'));
const UR = require(path.join(ROOT, 'js/sim/avion-urgences.js')); // comme dans index.html : les missions 16 à 33 avant le menu
const mod = require(path.join(ROOT, 'js/games/avion.js'));

/* ============ module du registre ============ */
console.log('--- Module du registre ---');
check('inscrit au registre', GG.byId.avion === mod && mod.id === 'avion' && mod.nom === 'Ciel d’Azur' && mod.max === 1);
let st = mod.create(['Camille']);
check('une partie neuve : ni finie, ni à reprendre, ni bilan', !mod.over(st) && !mod.aReprendre(st) && mod.bilan(st) === null && mod.scoreOf(st, 0) === 0);
check('action inconnue refusée', !mod.apply(st, 0, { type: 'tricher' }).ok && !mod.apply(st, 0, null).ok);
check('résultat absurde refusé', !mod.apply(st, 0, { type: 'fin', issue: 'champion', mission: 'envol' }).ok &&
  !mod.apply(st, 0, { type: 'fin', issue: 'gagne', mission: 'lune' }).ok);
check('vol gagné accepté', mod.apply(st, 0, { type: 'fin', issue: 'gagne', mission: 'envol', etoiles: [true, false, true], score: 1234.6, temps: 201.27, realiste: false, details: [{ txt: '<b>', valeur: 12, ok: 1 }] }).ok);
let d = st.dernier;
check('résultat nettoyé', d.score === 1235 && d.temps === 201.3 && d.etoiles.join() === 'true,false,true' && d.details[0].valeur === '12' && d.gagnees === 2, d);
check('bilan pour les statistiques', mod.bilan(st).issue === 'gagne' && /\S/.test(mod.bilan(st).id));
const id1 = mod.bilan(st).id;
mod.apply(st, 0, { type: 'fin', issue: 'gagne', mission: 'envol', etoiles: [true, true, false], score: 900, temps: 250, realiste: true });
let p = JSON.parse(boite['gg-avion']);
check('étoiles cumulées d’un essai à l’autre, meilleur score et meilleur temps gardés', p.m.envol.e.join() === '1,1,1' && p.m.envol.s === 1235 && p.m.envol.t === 201.3 && p.m.envol.r === 1 && p.m.envol.n === 2, p.m.envol);
check('chaque vol a son propre bilan', mod.bilan(st).id !== id1);
mod.apply(st, 0, { type: 'fin', issue: 'perdu', mission: 'colis', etoiles: [true, true, true], temps: 90 });
p = JSON.parse(boite['gg-avion']);
check('une mission perdue ne donne pas d’étoile', p.m.colis.e.join() === '0,0,0' && mod.bilan(st).issue === 'perdu');
mod.apply(st, 0, { type: 'fin', issue: 'quitte', mission: 'colis' });
check('un vol quitté ne compte pas dans les statistiques', mod.bilan(st) === null);
check('vol libre accepté, sans étoile', mod.apply(st, 0, { type: 'fin', issue: 'quitte', libre: true, mission: null, temps: 60 }).ok && mod.scoreOf(st, 0) === 3);
check('état copiable (JSON) et résumé lisible', JSON.stringify(mod.redact(st)).length < 4000 && /étoiles sur 99/.test(mod.summary(st)));
const sale = mod._assainit({ m: { envol: { e: [5, null, 'x'], s: -4, t: 'zz', n: 1e99 }, lune: { e: [1, 1, 1] } }, reglages: { qualite: 'ultra', inverse: 'oui', sensibilite: 1.35 }, libre: { avion: 'fusee' } });
check('progression abîmée remise d’aplomb', sale.m.envol.e.join() === '1,0,1' && sale.m.envol.s === 0 && sale.m.envol.t === 0 && !sale.m.lune && sale.reglages.qualite === 'auto' && sale.reglages.inverse === false && sale.reglages.sensibilite === 1.35 && sale.libre.avion === 'cigale', sale);

const regl = x => mod._assainit({ reglages: x }).reglages;
check('commande : incliner d’office, le choix du joueur gardé, l’ancien réglage repris', regl({}).commande === 'auto' && regl({ inclinaison: false }).commande === 'auto' && regl({ inclinaison: true }).commande === 'incliner' &&
  regl({ inclinaison: true, commande: 'doigt' }).commande === 'doigt' && regl({ commande: 'pieds' }).commande === 'auto' && regl({ essaiFait: true }).essaiFait === true && regl({}).essaiFait === false);
check('« Aide à l’atterrissage » : mise d’office, coupée si le joueur la coupe, et une progression d’avant l’a', regl({}).arrondi === true && regl({ arrondi: false }).arrondi === false && regl({ arrondi: 'oui' }).arrondi === true);

/* ============ missions : la table ============ */
console.log('--- Missions ---');
const M = mod.MISSIONS;
const ETAPES = ['decoller', 'altitude', 'vitesse', 'anneaux', 'pylones', 'cap', 'larguer', 'ecoper', 'feux', 'radeaux', 'figure', 'panne', 'atterrir', 'arreter',
  'attendre', 'procedure', 'tenir', 'descendre', 'dos', 'amerrir', 'automate', 'ellipse'];
const TESTS = ['fini', 'temps', 'touche', 'axe', 'zone', 'score', 'precision', 'sans-choc', 'anneaux', 'altmax', 'altmin', 'pylones', 'largages',
  'reaction', 'descente', 'plancher', 'gmax', 'ecartSol', 'ecartAlt', 'axeArret', 'reste', 'zoneEau', 'erreurs', 'note'];
const FIGURES = ['boucle', 'tonneau', 'dos', 'vol-tranche', 'renversement'];
check('trente-trois missions, numérotées, identifiants uniques, cinq avions', M.length === 33 && Object.keys(mod.AVIONS).length === 5 && new Set(M.map(m => m.id)).size === 33 && M.every((m, i) => m.n === i + 1));
const mal = [];
M.forEach(m => {
  const dit = (c, t) => { if (!c) mal.push(m.id + ' : ' + t); };
  dit(mod.AVIONS[m.avion], 'avion');
  dit(mod.CHAPITRES.some(c => c.id === m.chapitre), 'chapitre');
  dit(m.heure >= 0 && m.heure < 24 && m.duree >= 2 && m.duree <= 12, 'heure ou durée');
  const t = m.meteo;
  dit(t && t.nuages >= 0 && t.nuages <= 1 && t.base > 0 && t.visibilite >= 500 && t.pluie >= 0 && t.pluie <= 1 && t.houle >= 0 && t.houle <= 1 && t.vent.de >= 0 && t.vent.de < 360 && t.vent.force >= 0 && t.vent.rafales >= 0, 'météo');
  dit(m.brief.length > 80 && m.brief.length < 260, 'briefing ' + m.brief.length);
  dit(m.etapes.length && m.etapes.every(e => ETAPES.indexOf(e.type) !== -1 && (e.type === 'ellipse' || e.txt && e.txt.length <= 60)), 'étapes ' + m.etapes.filter(e => ETAPES.indexOf(e.type) === -1 || !e.txt).map(e => e.type));
  m.etapes.forEach(e => { if (e.type === 'figure') dit(FIGURES.indexOf(e.nom) !== -1, 'figure ' + e.nom); });
  dit(m.objectifs.length === 3 && m.objectifs[0].test.type === 'fini' && m.objectifs[0].txt === 'Mission accomplie', 'objectifs');
  m.objectifs.forEach(o => dit(TESTS.indexOf(o.test.type) !== -1 && (o.test.type === 'fini' || o.test.type === 'sans-choc' || o.test.valeur > 0), 'objectif ' + o.txt));
  const na = m.etapes.filter(e => e.type === 'anneaux').reduce((s, e) => s + e.liste.length, 0), oa = m.objectifs.find(o => o.test.type === 'anneaux');
  if (oa) dit(oa.test.valeur === na && oa.txt.indexOf(String(na)) !== -1, 'nombre d’anneaux ' + na);
  const np = m.etapes.filter(e => e.type === 'pylones').reduce((s, e) => s + e.liste.length, 0), op = m.objectifs.find(o => o.test.type === 'pylones');
  if (op) dit(op.test.valeur === np, 'nombre de pylônes ' + np);
  if (m.objectifs.some(o => ['touche', 'axe', 'zone'].indexOf(o.test.type) !== -1)) dit(m.etapes.some(e => e.type === 'atterrir' || e.type === 'amerrir'), 'objectif d’atterrissage sans atterrissage');
});
check('table complète et cohérente', !mal.length, mal);
const textes = [];
(function ramasse(o) { if (typeof o === 'string') textes.push(o); else if (o && typeof o === 'object') Object.keys(o).forEach(k => ramasse(o[k])); })([M, mod.CHAPITRES, mod.AVIONS, mod.VOYAGES, mod.regles, mod.desc]);
const moches = textes.filter(t => /'/.test(t) || /[^\u00a0\u202f\s\d]? [;:!?»]/.test(t.replace(/<[^>]*>/g, '')) || /« /.test(t));
check('textes : apostrophes typographiques, espaces insécables', !moches.length, moches.slice(0, 5));

/* ============ chapitres ============ */
console.log('--- Chapitres et étoiles ---');
const ouvertes = q => { const o = mod._chapitresOuverts(q); return M.filter(m => o[m.chapitre]); };
let vide = mod._vide();
check('au départ : le premier chapitre, trois missions', ouvertes(vide).length === 3 && mod._suggestion(vide).id === 'envol');
let coince = 0, hasard = outils.hasard ? outils.hasard(7) : Math.random, parties = 0;
for (let k = 0; k < 300; k++) { // des pilotes au hasard : une étoile ou plus, dans le désordre
  const q = mod._vide();
  for (let n = 0; n < 33; n++) {
    const reste = ouvertes(q).filter(m => !(q.m[m.id] && q.m[m.id].e[0])), total = 33 - n;
    if (reste.length < Math.min(2, total)) coince++;
    const m = reste[Math.floor(hasard() * reste.length)];
    if (!m) break;
    q.m[m.id] = { e: [1, hasard() < 0.3 ? 1 : 0, hasard() < 0.2 ? 1 : 0], s: 0, t: 0, r: 0, n: 1 };
    parties++;
  }
}
check('jamais coincé : toujours deux missions ouvertes à réussir (' + parties + ' missions simulées)', coince === 0, coince);
const parfait = mod._vide(); M.forEach(m => { parfait.m[m.id] = { e: [1, 1, 1], s: 0, t: 0, r: 0, n: 1 }; });
check('quatre-vingt-dix-neuf étoiles, tout est ouvert', ouvertes(parfait).length === 33 && !!mod._suggestion(parfait));

/* ============ progression : rien ne se perd, le carnet se remplit ============ */
console.log('--- Progression, carnet, urgences ---');
const ANCIEN = { m: { envol: { e: [1, 1, 0], s: 900, t: 140, r: 0, n: 2 }, bercail: { e: [1, 0, 1], s: 2000, t: 190, r: 1, n: 1 } }, reglages: { commande: 'doigt', qualite: 'eco', unites: 'aviation' }, libre: { avion: 'mistral', depart: 'monaco', heure: 10, ciel: 'brume', vent: 'calme' }, vus: {}, vols: 7 };
let ap = mod._assainit(JSON.parse(JSON.stringify(ANCIEN)));
check('une progression d’avant les urgences est gardée telle quelle', ap.m.envol.e.join() === '1,1,0' && ap.m.bercail.s === 2000 && ap.vols === 7 && ap.reglages.unites === 'aviation' && ap.reglages.commande === 'doigt' && ap.reglages.directeur === true &&
  ap.libre.avion === 'mistral' && ap.libre.heure === 10 && ap.libre.ciel === 'brume' && ap.libre.plan === null && !('depart' in ap.libre) && !('ou' in ap.libre) && !('panne' in ap.libre) && ap.libre.froid === false && ap.libre.casse === true && ap.carnet.vols === 7 && ap.carnet.secondes === 0 && ap.honneur === '' && ap.tirage.niveau === 2 && ap.tirage.panne === '', ap);
ap.m.toux = { e: [1, 1, 1], s: 5, t: 9, r: 0, n: 1 };
check('relue deux fois, elle ne bouge plus ; les étoiles des missions 16 à 33 sont gardées', JSON.stringify(mod._assainit(JSON.parse(JSON.stringify(ap)))) === JSON.stringify(ap) && ap.m.toux.e.join() === '1,1,1');
{ // le fichier des urgences absent (mise à jour à moitié arrivée) : le menu tient debout et n’efface rien
  const vm = require('vm'), seul = { console, setTimeout, clearTimeout, isFinite, isNaN }; seul.self = seul; seul.localStorage = global.localStorage; vm.createContext(seul);
  ['js/games/registry.js', 'js/games/avion.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), seul, f));
  const m2 = seul.GG.byId.avion, q = m2._assainit(JSON.parse(JSON.stringify(ap)));
  check('sans le fichier des urgences : quinze missions, et aucune étoile perdue', m2.MISSIONS.length === 15 && q.m.toux.e.join() === '1,1,1' && q.m.envol.e.join() === '1,1,0' && q.carnet.v === 1 && /Premier envol/.test(m2._html(m2._vide(), 'missions')));
}
{ // l’échelle des grades a grandi : le titre gagné à l’avant-première reste, et le mot qui l’explique ne passe qu’une fois
  const vieux = n => { const q = { m: {}, vols: 20 }; M.slice(0, 15).forEach((m, i) => { q.m[m.id] = { e: [3 * i < n, 3 * i + 1 < n, 3 * i + 2 < n].map(Number), s: 1, t: 60, r: 0, n: 1 }; }); return mod._assainit(q); };
  check('grades de l’avant-première : 28, 38 et 45 étoiles gardent leur titre, 27 n’en perd aucun', [27, 28, 37, 38, 44, 45].map(n => vieux(n).honneur).join() === ',Commandant de bord,Commandant de bord,As de la Riviera,As de la Riviera,Légende d’Azur');
  const q = vieux(45), relu = mod._assainit(JSON.parse(JSON.stringify(q))), a1 = mod._html(q, 'missions'), ca = mod._html(q, 'carnet');
  check('… relu, écrit au carnet, expliqué une seule fois', relu.honneur === 'Légende d’Azur' && /Dix-huit nouvelles missions/.test(a1) && /99\u00a0étoiles au lieu de 45/.test(a1) && /Légende d’Azur, titre d’honneur/.test(ca) && !/Dix-huit/.test(mod._html(Object.assign(mod._assainit(q), { salue: true }), 'missions')));
  M.forEach(m => { q.m[m.id] = { e: [1, 1, 1], s: 1, t: 60, r: 0, n: 1 }; }); q.carnet.tranches[20] = 99;
  check('… et s’efface quand le grade est regagné', mod._assainit(q).honneur === 'Légende d’Azur' && !/titre d’honneur/.test(mod._html(q, 'carnet')) && !/Dix-huit/.test(mod._html(q, 'missions')));
  const neuf = mod._html(mod._vide(), 'carnet'), sept = mod._html(mod._assainit(JSON.parse(JSON.stringify(ANCIEN))), 'carnet');
  check('le carnet d’un ancien joueur reprend ses vols', /Votre premier vol s’écrira ici/.test(neuf) && /<small>Vols<\/small><b>7<\/b>/.test(sept) && /Vos prochains vols/.test(sept) && !/premier vol/.test(sept));
}
{ // plus de place, ou navigation privée : rien ne se perd tant que l’appli reste ouverte, et c’est dit
  const garde = global.localStorage.setItem, avant = boite['gg-avion']; delete boite['gg-avion'];
  const s2 = mod.create(['Camille']); global.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  mod.apply(s2, 0, { type: 'fin', issue: 'gagne', mission: 'envol', etoiles: [true, true, true], score: 900, temps: 200 });
  mod.apply(s2, 0, { type: 'fin', issue: 'gagne', mission: 'bercail', etoiles: [true, false, false], score: 900, temps: 200 });
  const dit = ['missions', 'carnet', 'libre'].filter(o => { const h = mod._html(mod._vide(), o); return o === 'missions' ? /refuse d’enregistrer/.test(h) : true; }).length;
  check('le téléphone refuse d’enregistrer : les étoiles restent pour la séance, le menu prévient', mod.scoreOf(s2, 0) === 4 && !('gg-avion' in boite) && dit === 3);
  global.localStorage.setItem = garde; mod.apply(s2, 0, { type: 'fin', issue: 'quitte', libre: true, temps: 60 });
  check('… et tout s’écrit dès que c’est de nouveau possible', JSON.parse(boite['gg-avion']).m.bercail.e.join() === '1,0,0' && mod.scoreOf(s2, 0) === 4 && !/refuse d’enregistrer/.test(mod._html(mod._vide(), 'missions')));
  if (avant) boite['gg-avion'] = avant;
}
const lisP = () => JSON.parse(boite['gg-avion']), note = n => ({ total: n, lettre: 'A', mention: 'Très beau', beurre: n > 94 });
delete boite['gg-avion']; st = mod.create(['Camille']);
mod.apply(st, 0, Object.assign({ type: 'fin' }, mod._copieRes(M[1], { issue: 'gagne', etoiles: [true, true, false], score: 1500, temps: 181, atterrissage: note(88) })));
p = lisP();
check('une mission va au carnet : durée, note, avion', p.carnet.vols === 1 && p.carnet.secondes === 181 && p.carnet.poses === 1 && p.carnet.meilleure.note === 88 && p.carnet.derniers[0].a === 'cigale' && p.carnet.derniers[0].nom === 'Retour au bercail' && p.m.bercail.e.join() === '1,1,0', p.carnet);
const DJ = UR.duJour('2026-12-22'), TI = UR.tirage({ niveau: 3, graine: 5 });
mod.apply(st, 0, Object.assign({ type: 'fin' }, mod._copieRes(DJ, { issue: 'gagne', etoiles: [true, true, true], score: 100, temps: 150, atterrissage: note(77) })));
mod.apply(st, 0, Object.assign({ type: 'fin' }, mod._copieRes(TI, { issue: 'perdu', etoiles: [false, false, false], score: 0, temps: 60 })));
p = lisP();
check('une urgence compte au carnet, jamais en étoiles', p.carnet.vols === 3 && p.carnet.urgences === 1 && p.carnet.jour.cle === '2026-12-22' && p.carnet.jour.serie === 1 && p.carnet.jour.note === 77 && Object.keys(p.m).length === 1 && mod.scoreOf(st, 0) === 2, p);
mod.apply(st, 0, Object.assign({ type: 'fin' }, mod._copieRes(mod._demo(mod._vide()), { issue: 'quitte', temps: 130, atterrissage: note(99) })));
p = lisP();
check('posé par le pilote automatique : des heures, pas de note', p.carnet.vols === 4 && p.carnet.meilleure.note === 88);
{ const avant = p.carnet.secondes, fin = r => mod.apply(st, 0, Object.assign({ type: 'fin' }, mod._copieRes(M[0], r)));
  fin({ issue: 'gagne', etoiles: [true, false, false], score: 10, temps: 100, essais: 250 }); const un = lisP(); fin({ issue: 'quitte', temps: 90, essais: -60 }); const deux = lisP();
  check('les essais recommencés comptent dans les heures de vol, pas dans le temps de la mission', un.carnet.secondes === avant + 350 && un.m.envol.t === 100 && deux.carnet.secondes === avant + 380, [avant, un.carnet.secondes, un.m.envol, deux.carnet.secondes]); }
check('un avion inventé ne passe pas', mod._resultat({ issue: 'quitte', libre: true, vol: { avion: 'fusee' } }).vol === null && mod._resultat({ issue: 'quitte', libre: true, atterrissage: { total: 'x' } }).atterrissage === null);

{ // la carte de l’urgence du jour : pas de note inventée, et une série comptée au calendrier
  const Vraie = Date, le = s => { global.Date = class extends Vraie { constructor(...a) { super(...(a.length ? a : [s])); } static now() { return new Vraie(s).getTime(); } }; };
  const serie = (cle, n) => { const q = mod._vide(); q.vols = 9; q.carnet.vols = 9; q.carnet.jour = { cle, serie: n, record: 6, note: 0 }; return q; };
  const h = [['2027-03-29T00:20:00', '2027-03-28'], ['2027-10-31T23:30:00', '2027-10-30'], ['2027-05-10T00:20:00', '2027-05-09'], ['2028-03-01T12:00:00', '2028-02-29']].map(x => { le(x[0]); return /4\u00a0jours de suite/.test(mod._html(serie(x[1], 4), 'urgences')); });
  le('2027-05-10T12:00:00'); const casse = mod._html(serie('2027-05-05', 4), 'carnet'), tient = mod._html(serie('2027-05-09', 4), 'carnet'), sans = mod._html(serie('2027-05-10', 1), 'urgences'); global.Date = Vraie;
  check('série de l’urgence du jour : juste au changement d’heure et de mois, à zéro quand elle est rompue', h.every(Boolean) && /0, record.6/.test(casse) && /4, record.6/.test(tient), [h, casse.match(/.{20}record.{5}/), tient.match(/.{20}record.{5}/)]);
  check('réussie sans note d’atterrissage : « Réussie », pas « 0 sur 100 »', /✓ Réussie</.test(sans) && !/0\u00a0sur/.test(sans));
}

/* ============ ce que le menu remet au simulateur ============ */
/* rupture en vol : réglage du vol libre seulement, absent des missions et des urgences (la question ne s’y pose pas) */
check('rupture en vol : ni les missions ni les urgences ne la connaissent', mod.MISSIONS.every(m => m.incassable === undefined) && [1, 2, 3, 4, 5].every(n => UR.tirage({ niveau: n, graine: n }).incassable === undefined) && UR.duJour(new Date(2026, 11, 24)).incassable === undefined);
{
  const q = mod._vide(); q.libre.casse = false; const r = mod._assainit(JSON.parse(JSON.stringify(q)));
  check('rupture en vol : coupée, elle le reste d’un jour à l’autre ; une valeur abîmée la remet', r.libre.casse === false && mod._assainit({ libre: { casse: 'x' } }).libre.casse === true && mod._vide().libre.casse === true);
}
/* l’onglet Urgences : la panne se laisse au hasard, ou se choisit parmi celles que l’avion peut vivre à cette difficulté */
{
  const NIV = [1, 2, 3, 4, 5], tire = o => { const q = mod._vide(); Object.assign(q.tirage, o); return mod._assainit(JSON.parse(JSON.stringify(q))); }, liste = h => (h.match(/data-c="panne" data-v="[a-z]+"/g) || []).map(t => t.slice(23, -1)), ratees = [], noms = new Set(); let n = 0;
  Object.keys(mod.AVIONS).concat('').forEach(a => NIV.forEach(k => {
    const l = liste(mod._html(tire({ avion: a, niveau: k }), 'urgences', null, { pannes: true })), vrai = [...new Set(NIV.flatMap(q => UR.sensationsDe(q, a || null)))];
    if (l.length !== vrai.length || !vrai.every(x => l.indexOf(x) !== -1)) ratees.push('liste ' + a + ' ' + k);
    l.forEach(x => { n++; noms.add(x); const q = tire({ avion: a, niveau: k }), m = mod._tire(q, 'panne', x), pres = NIV.filter(j => UR.sensationsDe(j, a || null).indexOf(x) !== -1).map(j => Math.abs(j - k)); if (!(m.tirage && !m.libre && (!a || m.avion === a) && m.niveau === q.tirage.niveau && Math.abs(m.niveau - k) === Math.min(...pres) && m.sensation === x && m.objectifs.length === 3 && m.depart && m.incassable === false)) ratees.push(a + ' ' + k + ' ' + x + ' → ' + m.sensation); });
  }));
  check('pannes au choix : ' + n + ' combinaisons d’avion, de difficulté et de panne, et c’est toujours celle demandée', !ratees.length && n > 200, ratees);
  check('chaque panne du générateur a son nom dans le menu', UR.SENSATIONS.every(x => noms.has(x)), UR.SENSATIONS.filter(x => !noms.has(x)));
  const ferme = mod._html(tire({}), 'urgences', null, { pannes: false }), choisi = mod._html(tire({ avion: 'comete', niveau: 3, panne: 'feu' }), 'urgences', null, { pannes: false }), perdue = tire({ avion: 'cigale', niveau: 1, panne: 'feu' }), h = mod._html(perdue, 'urgences', null, { pannes: false });
  check('sans rien toucher, une surprise ; la panne choisie se voit, et « Des oiseaux » se choisit aussi', !liste(ferme).length && /Tirer une urgence/.test(ferme) && /class="on" aria-pressed="true" data-a="tirage" data-c="panne" data-v="feu"/.test(choisi) && /Voir cette urgence/.test(choisi) && mod._tire(tire({ avion: 'comete', niveau: 3, panne: 'surprise' })).sensation === 'surprise');
  check('une panne que cet avion ne peut pas avoir ne reste pas cochée', UR.sensationsDe(1, 'cigale').indexOf('feu') === -1 && perdue.tirage.panne === '' && /Tirer une urgence/.test(h) && mod._assainit({ tirage: { panne: 'lune' } }).tirage.panne === '', perdue.tirage);
  { // la panne choisie est un entraînement : la rupture se coupe comme en vol libre, et la fiche le propose ; une surprise, elle, est une urgence comme les autres
    const q = tire({ avion: 'comete', niveau: 3, panne: 'feu' }); q.reglages.assistance = 'realiste'; q.libre.casse = false; const m = mod._tire(q), h = mod._html(q, 'urgences', m); mod._html(q, 'urgences', m); const autres = [...Array(12)].map(() => mod._tire(q, '', '', true)), l = tire({ avion: 'comete', niveau: 3 }); l.reglages.assistance = 'realiste'; const s = mod._html(l, 'urgences', mod._tire(l));
    check('panne choisie : la rupture coupée le reste, et se règle sur la fiche', m.sensation === 'feu' && m.incassable === true && /data-c="casse"/.test(h) && !/data-c="casse"/.test(s), [m.sensation, m.incassable]);
    check('« Une autre urgence » : une autre panne, au hasard, avec le même réglage ; le choix du joueur, lui, reste', new Set(autres.map(x => x.sensation)).size > 2 && autres.every(x => x.sensation !== 'feu' && x.incassable === true && x.avion === 'comete' && x.niveau === 3) && q.tirage.panne === 'feu', autres.map(x => x.sensation));
    const u = mod._html(q, 'urgences', null, { pannes: false }), v = mod._html(tire({}), 'urgences', null, { pannes: false });
    check('la panne choisie, « Voir cette urgence » reste collée en bas de l’écran', /<div class="az-bas"><button[^>]*data-a="tirer">Voir cette urgence/.test(u) && u.split('data-a="tirer"').length === 2 && v.split('data-a="tirer"').length === 2 && !/az-bas/.test(v));
  }
  const q = tire({ avion: 'comete', niveau: 1 }), dit = () => q.tirage.niveau + q.tirage.panne; mod._tire(q, 'panne', 'feu'); const monte = dit(); mod._tire(q, 'niveau', '4'); const reste = dit(); mod._tire(q, 'niveau', '1'); const lache = dit(); mod._tire(q, 'panne', 'vitre'); mod._tire(q, 'avion', 'cigale'); const suit = dit(); mod._tire(q, 'avion', 'zenith'); const grimpe = dit(); mod._tire(q, 'niveau', '1'); mod._tire(q, 'panne', ''); const rien = dit();
  check('la panne choisie amène sa difficulté ; une difficulté plus douce la retire ; un autre avion la garde s’il peut l’avoir, à la difficulté qu’il lui faut', [monte, reste, lache, suit, grimpe, rien].join() === '3feu,4feu,1,1vitre,2vitre,1', [monte, reste, lache, suit, grimpe, rien]);
}
check('la démonstration arrive toute seule', (d => d.libre && d.demo === 'finale' && !d.depart && d.avion === 'comete')(mod._demo(mod._vide())));

/* ============ ce qu’il reste à télécharger, dit juste ============ */
{
  const E = o => Object.assign({ su: true, octets: 15686247, manquants: 0, postes: 0, vide: false, hd: 16114654, hdManquants: 16114654, muet: false, erreur: '' }, o), mot = (q, o, page) => mod._html(q, page || 'missions', null, E(o)).replace(/<svg[\s\S]*?<\/svg>|<[^>]*>/g, ' ').replace(/[\u00a0\s]+/g, ' ');
  const vieux = mod._assainit(JSON.parse(JSON.stringify(ANCIEN))), neuf = mod._vide(), tout = { manquants: 15686247, postes: 5155325, vide: true }, maj = { manquants: 3766898, postes: 3766898 }, moitie = { manquants: 9000000, postes: 5155325 };
  check('premier vol : le poids, et celui des photos fines qui suivront', /Premier vol : 16 Mo à télécharger, une seule fois\. Puis 16 Mo de photos plus fines/.test(mot(neuf, tout)) && /Avant le premier vol/.test(mot(neuf, tout, 'prep')) && /16 Mo au plus/.test(mot(neuf, tout, 'prep')), mot(neuf, tout).slice(0, 400));
  check('après la mise à jour : les nouveaux postes de pilotage, pas « Premier vol »', /Nouveaux postes de pilotage : 3,8 Mo/.test(mot(vieux, maj)) && !/Premier vol|premier vol[^ ]* :/.test(mot(vieux, maj)) && /Du nouveau dans le hangar.*Vos étoiles et vos réglages ne bougent pas/.test(mot(vieux, maj, 'prep')) && !/[Pp]remier vol/.test(mot(vieux, maj, 'prep')));
  check('décor effacé par le téléphone, ou à moitié là : dit comme tel', /a effacé le décor/.test(mot(vieux, tout)) && /à reprendre/.test(mot(vieux, tout, 'prep')) && /Encore 9,0 Mo/.test(mot(neuf, moitie)) && /Il reste 9,0 Mo/.test(mot(neuf, moitie, 'prep')));
  check('tout est là : plus un mot ; les photos fines se proposent après le premier vol, jamais avant', !/\d Mo/.test(mot(neuf, {})) && /Ajouter les photos fines \(16 Mo\)/.test(mot(vieux, {})) && !/photos fines/.test(mot(vieux, { hdManquants: 0 })));
  check('sans réseau : la place inconnue est dite, avec de quoi réessayer', /Il faut Internet/.test(mot(vieux, { su: false, muet: true }, 'reglages')) && /Réessayer/.test(mot(vieux, { su: false, muet: true }, 'reglages')));
  check('« Décoller » à l’accueil : un départ manqué se dit à l’accueil', /Vous êtes hors ligne/.test(mot(vieux, { erreur: 'Vous êtes hors ligne' })));
  mod._html(neuf, 'missions', null, E({ su: false, manquants: -1 }));
}

/* ============ les pages, en texte ============ */
const pages = [], essais = [mod._vide(), ap, p, parfait];
essais.forEach((q, i) => ['missions', 'urgences', 'libre', 'carnet', 'reglages'].forEach(o => pages.push([i + ' ' + o, mod._html(mod._assainit(JSON.parse(JSON.stringify(q))), o)])));
M.concat([DJ, TI], [1, 2, 3, 4, 5].map(n => UR.tirage({ niveau: n, graine: 40 + n }))).forEach(m => pages.push(['fiche ' + m.id, mod._html(ap, 'missions', m)]));
const laid = pages.filter(q => /undefined|NaN|\[object|null\u00a0/.test(q[1])).map(q => q[0]);
const brut = pages.map(q => [q[0], q[1].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]*>/g, '\n')]), vilains = brut.filter(q => /[a-zà-ÿ]'[a-zà-ÿ]/i.test(q[1]) || /[^\u00a0\u202f\s\d]? [;:!?»]/.test(q[1]) || /« /.test(q[1])).map(q => q[0] + ' : ' + (/.{0,25}( [;:!?»]|« |[a-z]'[a-z]).{0,10}/i.exec(q[1]) || [''])[0]);
check(pages.length + ' pages écrites sans trou, et bien ponctuées', !laid.length && !vilains.length, [laid, vilains.slice(0, 6)]);
check('l’accueil n’a qu’une grande touche', pages.every(q => !/ missions$/.test(q[0]) || q[1].split('az-go').length === 2) && /data-a="partir" data-v="envol"/.test(pages[0][1]));
check('la route de chaque mission se dessine', M.every(m => { const t = mod._trajet(m); return t.points.length >= 2 && t.points.every(q => isFinite(q[0]) && isFinite(q[1])); }), M.filter(m => mod._trajet(m).points.length < 2).map(m => m.id));

/* ============ les photos du menu ============ */
const hors = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), poidsIm = mod.IMAGES.map(n => { try { return fs.statSync(path.join(ROOT, 'img', 'avion-' + n + '.webp')).size; } catch (e) { return 0; } });
check('photos du menu : ' + mod.IMAGES.length + ', toutes là, 60 Ko au plus chacune, ' + Math.round(poidsIm.reduce((a, b) => a + b, 0) / 1024) + ' Ko en tout', poidsIm.every(n => n > 2000 && n <= 60 * 1024) && poidsIm.reduce((a, b) => a + b, 0) <= 1024 * 1024, poidsIm);
check('… une par avion et par chapitre, et toutes gardées hors ligne', Object.keys(mod.AVIONS).concat(mod.CHAPITRES.map(c => 'ch-' + c.id)).every(n => mod.IMAGES.indexOf(n) !== -1) && mod.IMAGES.every(n => hors.indexOf('img/avion-' + n + '.webp') !== -1), mod.IMAGES.filter(n => hors.indexOf('img/avion-' + n + '.webp') === -1));

/* ============ décor ============ */
console.log('--- Décor : paquets et table des matières ---');
const monde = JSON.parse(fs.readFileSync(path.join(DECOR, 'monde.json'), 'utf8'));
const tailles = Object.keys(monde.fichiers).filter(f => { try { return fs.statSync(path.join(DECOR, f)).size !== monde.fichiers[f]; } catch (e) { return true; } });
check('monde.json annonce les vraies tailles (' + Object.keys(monde.fichiers).length + ' fichiers)', !tailles.length, tailles);
const lis = n => { const b = fs.readFileSync(path.join(DECOR, n + '.bin')); return outils.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const relief = lis('relief'), rivage = lis('rivage'), vege = lis('vegetation'), loin = lis('loin'), bat = lis('batiments'), routes = lis('routes');
check('relief, rivage, végétation, horizon : bonnes dimensions', relief.y.length === 1793 * 1281 && rivage.d.length === 3584 * 2560 && vege.v.length === 1792 * 1280 && loin.y.length === 513 * 513);
check('bâtiments et routes lisibles', !!bat && !!routes && Object.keys(bat).length > 1 && Object.keys(routes).length > 1);
function sol(x, z) {
  if (Math.abs(x) > 28672 || Math.abs(z) > 20480) { // hors de la zone détaillée : le relief lointain, au pas de 400 m
    const u = (x + 102400) / 400, v = (z + 102400) / 400, i = u | 0, j = v | 0, a = u - i, b = v - j, y = loin.y, k = j * 513 + i;
    return (y[k] * (1 - a) + y[k + 1] * a) * (1 - b) + (y[k + 513] * (1 - a) + y[k + 514] * a) * b;
  }
  const u = Math.max(0, Math.min(1791.999, (x + 28672) / 32)), v = Math.max(0, Math.min(1279.999, (z + 20480) / 32)), i = u | 0, j = v | 0, a = u - i, b = v - j, y = relief.y, k = j * 1793 + i;
  return ((y[k] * (1 - a) + y[k + 1] * a) * (1 - b) + (y[k + 1793] * (1 - a) + y[k + 1794] * a) * b) * 0.25;
}
const cote = (x, z) => (rivage.d[Math.max(0, Math.min(2559, Math.floor((z + 20480) / 16))) * 3584 + Math.max(0, Math.min(3583, Math.floor((x + 28672) / 16)))] - 128) * 2;
const arbres = (x, z) => vege.v[Math.floor((z + 20480) / 32) * 1792 + Math.floor((x + 28672) / 32)] & 63;

/* ============ missions : le terrain ============ */
console.log('--- Missions sur le vrai terrain ---');
const V = { cigale: [50, 45], mistral: [80, 65], pelican: [65, 45], comete: [90, 31], zenith: [100, 31] }; // vitesse (m/s) et inclinaison tenables
const piste = id => monde.pistes.find(q => q.id === id);
const soucis = []; let garde = 1e9, nAnneaux = 0;
/* les missions 16 à 33 ont leur propre contrôle de terrain dans tests/test_avion_urgences.js */
M.filter(m => m.n <= 15).forEach(m => {
  const dit = (c, t) => { if (!c) soucis.push(m.id + ' : ' + t); };
  const dep = m.depart; let pos;
  if (dep.piste) {
    const q = piste(dep.piste);
    dit(q && q.noms.indexOf(dep.sens) !== -1, 'piste de départ ' + dep.piste + ' ' + dep.sens);
    const fin = q.noms.indexOf(dep.sens) === 0 ? q.b : q.a;
    pos = { x: fin.x, z: fin.z, cap: q.noms.indexOf(dep.sens) === 0 ? q.cap : (q.cap + 180) % 360 };
  } else {
    dit(dep.y - sol(dep.x, dep.z) > 60, 'départ trop bas');
    dit(dep.vitesse > 40, 'vitesse de départ');
    pos = { x: dep.x, z: dep.z, cap: dep.cap };
  }
  m.etapes.forEach(e => {
    if (e.type === 'anneaux') e.liste.forEach((a, i) => {
      nAnneaux++;
      let haut = 0;
      for (let k = -4; k <= 4; k++) { const c = a.cap * Math.PI / 180; haut = Math.max(haut, sol(a.x + Math.cos(c) * a.r * k / 4, a.z + Math.sin(c) * a.r * k / 4)); }
      const g = a.y - a.r - haut; garde = Math.min(garde, g);
      dit(g > 5, 'anneau ' + (i + 1) + ' trop près du sol : ' + g.toFixed(0));
      const dist = Math.hypot(a.x - pos.x, a.z - pos.z);
      dit(dist > 500 && dist < 5200, 'anneau ' + (i + 1) + ' à ' + dist.toFixed(0) + ' m du précédent');
      const da = Math.abs(((a.cap - pos.cap + 540) % 360) - 180), R = da < 4 ? 1e9 : dist / (2 * Math.sin(da * Math.PI / 360)), v = V[m.avion];
      dit(R > v[0] * v[0] / 9.81 / Math.tan(v[1] * Math.PI / 180), 'anneau ' + (i + 1) + ' : virage trop serré, ' + R.toFixed(0) + ' m');
      for (let k = 1; k < 12 && i; k++) { const w = e.liste[i - 1], t = k / 12; dit(w.y + (a.y - w.y) * t - sol(w.x + (a.x - w.x) * t, w.z + (a.z - w.z) * t) > 15, 'relief entre les anneaux ' + i + ' et ' + (i + 1)); }
      pos = a;
    });
    if (e.type === 'pylones') e.liste.forEach((a, i) => { dit(cote(a.x, a.z) < -60, 'pylône ' + (i + 1) + ' trop près du rivage : ' + cote(a.x, a.z)); dit(['gauche', 'droite', 'porte'].indexOf(a.cote) !== -1 && a.cap >= 0, 'côté du pylône'); });
    if (e.type === 'larguer') e.cibles.forEach(c => dit(cote(c.x, c.z) > 20 && c.r >= 30, 'cible à l’eau'));
    if (e.type === 'feux') e.liste.forEach((c, i) => dit(arbres(c.x, c.z) >= 40 && cote(c.x, c.z) > 200, 'foyer ' + (i + 1) + ' hors de la forêt'));
    if (e.type === 'radeaux') e.liste.forEach(c => dit(cote(c.x, c.z) < -200, 'radeau trop près du rivage'));
    if (e.type === 'atterrir') e.pistes.forEach(q => dit(piste(q) && (!e.sens || piste(q).noms.indexOf(e.sens) !== -1), 'piste ' + q + ' ' + e.sens));
  });
});
check('départs, anneaux, pylônes, cibles, foyers et pistes bien placés (' + nAnneaux + ' anneaux, garde mini ' + garde.toFixed(0) + ' m)', !soucis.length, soucis);

/* ============ chargeur ============ */
console.log('--- Chargeur et service worker ---');
charge.base = 'http://x/';
const oblig = charge._liste(monde, false), hd = charge._liste(monde, true);
check('chaque fichier du décor est soit obligatoire, soit haute définition', oblig.length + hd.length === Object.keys(monde.fichiers).length + 1);
check('premier téléchargement raisonnable (' + (charge._total(oblig) / 1048576).toFixed(1) + ' Mo, puis ' + (charge._total(hd) / 1048576).toFixed(1) + ' Mo en fond)', charge._total(oblig) < 14 * 1048576 && charge._total(hd) < 24 * 1048576);
check('taille annoncée de Three.js exacte', fs.statSync(path.join(ROOT, charge.TROIS.url)).size === charge.TROIS.octets);
check('adresses versionnées', oblig.every(f => /\?v=(r\d+|\d+-\d+)$/.test(f.url)));
const neuf = JSON.parse(JSON.stringify(monde)); neuf.fichiers['routes.bin']++;
const deja = {}; oblig.forEach(f => { deja[f.url] = true; });
check('une mise à jour ne reprend que ce qui change', charge._manque(charge._liste(neuf, false), deja).map(f => f.chemin).join() === 'routes.bin');
check('tailles en français, en millions d’octets comme sur le téléphone', charge.mo(10530922) === '11\u00a0Mo' && charge.mo(1572864) === '1,6\u00a0Mo' && charge.mo(9960000) === '10\u00a0Mo');
{ // les photos fines ne partent jamais toutes seules sur un forfait, ni quand le téléphone ne dit rien (Safari)
  const garde = Object.getOwnPropertyDescriptor(global, 'navigator'), avec = c => { Object.defineProperty(global, 'navigator', { value: c === null ? {} : { connection: c }, configurable: true }); return charge.connexionLibre(); };
  const vu = [avec(null), avec({ effectiveType: '4g', downlink: 10 }), avec({ type: 'wifi', effectiveType: '4g', downlink: 10 }), avec({ type: 'cellular', effectiveType: '4g', downlink: 10 }), avec({ effectiveType: '4g', saveData: true }), avec({ effectiveType: '2g' })];
  if (garde) Object.defineProperty(global, 'navigator', garde); else delete global.navigator;
  check('photos fines : seules en Wi-Fi reconnu, sinon on demande', vu.join() === 'false,true,true,false,false,false' && /accord \? !connexionLente\(\) : connexionLibre\(\)/.test(fs.readFileSync(path.join(ROOT, 'js/sim/charge.js'), 'utf8')), vu);
}
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const assets = sw.slice(sw.indexOf('var ASSETS'), sw.indexOf('];', sw.indexOf('var ASSETS')));
check('le décor et Three.js ne sont pas installés d’office', !/cote-azur|three\.min/.test(assets) && /js\/sim\/charge\.js/.test(assets) && /js\/games\/avion\.js/.test(assets) && /css\/games\/avion\.css/.test(assets));
check('leur cache est le même des deux côtés, et conservé', sw.indexOf("var TROISD = '" + charge.CACHE + "'") !== -1 && /key !== TROISD/.test(sw));
{
  const dit = charge.messageDe, aide = /^Le simulateur n’a pas pu démarrer sur ce téléphone\. Fermez/;
  check('une erreur du navigateur, en anglais, ne se lit jamais ; les nôtres, toujours', [Object.assign(new Error('The operation was aborted.'), { code: 20 }), new Error('The network connection was lost.'), new TypeError('Load failed'), new Error('HTTP 503'), {}, null, undefined, 'x'].every(x => aide.test(dit(x))) &&
    dit(Object.assign(new Error('Plus de place.'), { code: 'place' })) === 'Plus de place.' && ['L’affichage 3D n’a pas pu démarrer. Fermez les autres applications, puis réessayez.', 'Une piste de ce vol n’est plus dans la carte de l’Europe. Choisissez un autre plan de vol.'].every(x => dit(new Error(x)) === x));
  check('les menus de l’avion et des voitures disent la même chose', ['avion', 'voiture'].every(n => /function messageDe\(x\) \{ return GG\.sim\.charge\.messageDe\(x\); \}/.test(fs.readFileSync(path.join(ROOT, 'js/games/' + n + '.js'), 'utf8'))));
}
const src = fs.readFileSync(path.join(ROOT, 'js/sim/charge.js'), 'utf8');
const besoin = charge._SCRIPTS.avion.map(n => 'js/sim/' + n + '.js');
check('tous les scripts du simulateur sont gardés avec l’appli', besoin.every(f => sw.indexOf("'" + f + "'") !== -1), besoin.filter(f => sw.indexOf("'" + f + "'") === -1));
check('un serveur qui flanche ne laisse pas une version à trous (joué dans test_service_worker.js)', /if \(!facultatif \|\| r\.status !== 404\) throw/.test(sw));
const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), rang = f => page.indexOf('src="' + f + '"');
const credits = mod._html(mod._vide(), 'reglages'), licences = page.slice(page.indexOf('class="licences"'), page.indexOf('Tout le reste'));
check('sources de données citées à l’accueil et dans le jeu', ['IGN', 'Etalab 2.0', 'décembre 2026', 'COPERNICUS', 'EOX', 'CC BY 4.0', 'Open-Meteo', 'Three.js'].every(x => licences.indexOf(x) !== -1 && credits.indexOf(x) !== -1) && /assemblées, réduites et retouchées/.test(credits));
check('ils existent tous, « outils » d’abord et « avion-jeu » en dernier, chacun reconnu s’il est déjà là', besoin.every(f => fs.existsSync(path.join(ROOT, f))) && charge._SCRIPTS.avion[0] === 'outils' && charge._SCRIPTS.voiture[0] === 'outils' &&
  charge._SCRIPTS.avion[besoin.length - 1] === 'avion-jeu' && new Set(charge._SCRIPTS.avion).size === besoin.length && charge._SCRIPTS.avion.every(n => charge._GLOBAL[n]));
check('au démarrage : inclinaison et missions d’urgence avant le menu du jeu, chacune une seule fois', ['js/sim/inclinaison.js', 'js/sim/avion-urgences.js'].every(f => rang(f) > 0 && rang(f) < rang('js/games/avion.js') && page.split('src="' + f + '"').length === 2));
check('feuilles de style du simulateur : liées dans l’ordre et gardées', page.indexOf('css/games/avion.css') > 0 && page.indexOf('css/games/avion.css') < page.indexOf('css/games/avion-console.css') && /css\/games\/avion-console\.css/.test(assets));
const postes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cockpits/poids.json'), 'utf8')), lp = charge._postes(postes);
check('postes de pilotage : la table dit vrai, adresses versionnées, jamais bloquants (' + (charge._total(lp) / 1048576).toFixed(1) + ' Mo)', lp.length > 0 && lp.every(f => f.facultatif && /\/data\/cockpits\/[^?]+\?v=\d+$/.test(f.url)) &&
  Object.keys(postes).every(f => fs.statSync(path.join(ROOT, 'data/cockpits', f)).size === postes[f]) && /cote-azur\|cockpits/.test(sw), lp.map(f => f.chemin));

/* ============ écran ============ */
console.log('--- Écran : qualité et résolution ---');
const q = (gpu, mem, coeurs) => ecran.choisirQualite(gpu, { deviceMemory: mem, hardwareConcurrency: coeurs });
check('choix initial de la qualité', q('Adreno (TM) 740', 8, 8) === 'haute' && q('Adreno (TM) 619', 6, 8) === 'normale' && q('Adreno (TM) 610', 4, 8) === 'eco' && q('Mali-G57 MC2', 4, 8) === 'normale' && q('Mali-G52', 4, 8) === 'eco' &&
  q('Mali-G715', 8, 8) === 'haute' && q('Apple GPU', undefined, 6) === 'haute' && q('Adreno (TM) 740', 2, 8) === 'eco' && q('ANGLE (Google, SwiftShader)', 8, 8) === 'eco');
function simule(cout, plancher, secondes) { // cout : ms par image à l'échelle 1 (∝ surface) ; plancher : processeur
  const r = new ecran._Regulateur(0.75, 1.6); let t = 0, changes = 0, tard = 0;
  while (t < secondes * 1000) { const ms = Math.max(16.7, plancher, cout * r.v * r.v); if (r.image(ms)) { changes++; if (t > secondes * 500) tard++; } t += ms; }
  return { v: r.v, changes, tard };
}
const vite = simule(4, 0, 60), moyen = simule(14, 0, 120), lent = simule(60, 0, 60), bride = simule(4, 33.3, 60);
check('carte rapide : pleine finesse', vite.v > 1.55, vite);
check('carte moyenne : se stabilise près de 60 images par seconde, sans yoyo', 14 * moyen.v * moyen.v < 21 && moyen.v > 0.9 && moyen.tard <= 6, moyen);
check('carte lente : descend au plancher lisible', Math.abs(lent.v - 0.75) < 1e-6, lent);
check('téléphone bridé à 30 images par seconde : garde sa finesse', bride.v > 1.3, bride);

/* ============ commandes ============ */
console.log('--- Commandes ---');
const c = commandes._courbe;
check('manche : mort au centre, doux puis franc, symétrique', c(0.05, 0.07) === 0 && c(0.3, 0.07) < 0.2 && Math.abs(c(1, 0.07) - 1) < 1e-9 && Math.abs(c(-0.5, 0.07) + c(0.5, 0.07)) < 1e-12);
const s = {}, inc = (b, g, a) => { const r = commandes._inclinaison(b, g, a, s); return [Math.round(r.roulis), Math.round(r.assiette)]; };
// téléphone tenu en paysage, haut de l'image à droite du téléphone (angle 90), penché de 40° vers l'arrière
check('inclinaison en paysage : neutre, puis volant à droite et à gauche', JSON.stringify([inc(0, -50, 90), inc(20, -50, 90)[0] > 5, inc(-20, -50, 90)[0] < -5]) === JSON.stringify([[0, 40], true, true]), [inc(0, -50, 90), inc(20, -50, 90), inc(-20, -50, 90)]);
check('inclinaison : l’autre paysage est symétrique', inc(0, 50, 270)[0] === 0 && inc(0, 50, 270)[1] === 40 && inc(-20, 50, 270)[0] > 5, inc(-20, 50, 270));
const ids = commandes.BOUTONS_AVION.map(b => b.id);
const libres = fs.readFileSync(path.join(ROOT, 'js/sim/commandes.js'), 'utf8');
check('« Centrer » s’ajoute tout seul, et le doigt au centre reste libre', /listeB\.push\(CENTRER\)/.test(libres) && /\.penche \.sim-zone, \.penche \.sim-manche \{ display: none; \}/.test(fs.readFileSync(path.join(ROOT, 'css/games/avion.css'), 'utf8')));
check('boutons de l’avion', ['train', 'volets+', 'volets-', 'freins', 'camera', 'pause'].every(i => ids.indexOf(i) !== -1) && commandes.BOUTONS_AVION.every(b => commandes.ICONES[b.icone]));

/* ============ bouton retour ============ */
let suite = '';
const a = GG.sim.surRetour(() => { suite += 'a'; return true; }), b = GG.sim.surRetour(() => { suite += 'b'; return suite.length > 1; });
GG.sim.retour(); b(); GG.sim.retour(); a();
check('bouton retour : le dernier écran ouvert répond d’abord', suite === 'baa' && GG.sim.retour() === false, suite);

console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nCiel d’Azur : tout est bon.');
process.exit(failures ? 1 : 0);
