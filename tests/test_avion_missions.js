/*
 * Ciel d’Azur : les trente-trois missions volées de bout en bout, en « Assisté » puis en « Réaliste », sur le vrai relief, avec les pièces du bord (systèmes, météo
 * vivante, pilote automatique de l’avion, urgences), par un pilote d’essai qui n’a que les commandes du joueur
 * (tests/outils/pilote-avion.js). Rien n’est dessiné : une mission se joue en une seconde. Mais les bateaux, les immeubles et les bois du
 * jeu sont là (tests/outils/decor-noeud.js) : une mission a mené un jour droit sur un paquebot, et rien ici ne le voyait.
 *
 * Puis la vie d’une partie : l’accident et sa reprise au dernier passage (pannes comprises), la sortie de la région, l’atterrissage
 * de démonstration avec chaque avion, la reprise en main, la mise en route moteurs éteints, les leviers du tableau, et des mains au
 * hasard sur les commandes, qui ne doivent jamais faire dérailler le calcul.
 *
 * Le pilote d’essai prouve qu’une mission se finit ; il ne dit pas que quelqu’un la finit. Pour cela, des joueurs d’essai, téléphone en main
 * (tests/outils/joueur-avion.js), sur les six missions où un débutant n’arrivait presque jamais au bout.
 *
 *   node tests/test_avion_missions.js [identifiant ou numéro…] [--detail] [--vie : sans les missions]
 *   node tests/test_avion_missions.js [identifiant ou numéro…] --joueur=debutant [--fois=10] [--graine=1] : combien de fois il la finit, avec quelles étoiles
 *                                     (enfant, debutant, moyen ou bon ; dix fois trois missions, une à deux minutes)
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), D = path.join(ROOT, 'data', 'cote-azur');
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
require(ROOT + '/js/games/registry.js');
const O = require(ROOT + '/js/sim/outils.js');
['vol', 'systemes', 'meteo', 'pilote', 'urgences'].forEach(n => require(ROOT + '/js/sim/avion-' + n + '.js'));
const W = require(ROOT + '/js/sim/monde.js'), J = require(ROOT + '/js/sim/avion-jeu.js'), Pilote = require('./outils/pilote-avion.js');
const JO = require('./outils/joueur-avion.js'), I = require(ROOT + '/js/sim/inclinaison.js'), Decor = require('./outils/decor-noeud.js');
const mod = require(ROOT + '/js/games/avion.js'), UR = GG.sim.urgences;
/* les missions 16 à 33 vivent dans js/sim/avion-urgences.js ; le menu peut déjà les avoir jointes aux siennes */
const TOUTES = mod.MISSIONS.concat(UR.MISSIONS.filter(m => !mod.MISSIONS.some(q => q.id === m.id)));
/* ce que le pilote d’essai doit savoir d’une mission particulière : la jambe manquante, le but du planeur */
const CONSIGNES = { jambe: { jambe: 0.6 }, fuite: { but: { x: -5000, z: 7330, y: 400, d: 1500 } } };

let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n + (e ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); } }

const donnees = { monde: JSON.parse(fs.readFileSync(path.join(D, 'monde.json'), 'utf8')) };
['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'].forEach(n => { const b = fs.readFileSync(path.join(D, n + '.bin')); donnees[n] = O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); });
const ph = W.physique(donnees);
const monde = { hauteur: ph.hauteur, sol: ph.sol, vent: ph.vent, distRivage: ph.distRivage, pistes: donnees.monde.pistes, zone: ph.zone };

/* o.decor : ce que rend Decor(donnees) ; sans lui, l’avion ne se heurte qu’au relief */
function vole(m, o) {
  o = o || {};
  o = Object.assign({}, CONSIGNES[m.id], o);
  ph.reglerVent(m.meteo.vent);
  const P = J.partie({ mission: m, reglages: { assistance: o.assistance || 'assiste' }, monde: o.decor ? o.decor.monde(monde) : monde });
  if (o.decor) o.decor.saute(P);
  const pil = Pilote(P, monde, o), dt = 1 / 60, journal = [];
  let t = 0, reprises = 0;
  while (P.phase !== 'fini' && t < (o.max || 900)) {
    P.pas(dt, pil(dt)); t += dt; if (o.decor) o.decor.suit(P, dt);
    while (P.evenements.length) { const e = P.evenements.shift(); journal.push([+t.toFixed(1), e]); if (e.t === 'ciel') ph.reglerVent(e.meteo.vent); if (o.detail) console.log('   ', t.toFixed(1), JSON.stringify(e, (k, v) => k === 'q' ? undefined : v)); }
    if (o.trace && Math.floor(t / o.trace) !== Math.floor((t - dt) / o.trace)) { const a = P.a; console.log('      ' + t.toFixed(0), P.etape && P.etape.type, 'x', a.x.toFixed(0), 'z', a.z.toFixed(0), 'h', a.hauteur.toFixed(0), 'y', a.y.toFixed(0), 'vi', a.vi.toFixed(0), 'cap', a.cap.toFixed(0), 'pente', a.pente.toFixed(1), 'roul', a.roulis.toFixed(0), 'gaz', a.gaz.toFixed(2), 'eau', a.eau.toFixed(0), P.cible.on ? P.cible.type + ' ' + P.cible.dist.toFixed(0) : '-', P.piste ? 'd ' + P.piste.d.toFixed(0) + ' c ' + P.piste.cote.toFixed(0) + ' H ' + P.piste.haut.toFixed(0) : '', P.conseil ? P.conseil.txt : '', P.alarme || ''); }
    if (P.phase === 'accident') { if (++reprises > (o.reprises || 0)) break; P.reprendre(); }
  }
  return { P, t, journal, r: P.resultat(), reprises };
}
/* deux ordres de gaz contraires à moins de cinq secondes l’un de l’autre : le joueur ne sait plus lequel suivre. (« Un peu bas : remettez un peu de gaz », puis « Gaz au ralenti »
   en passant le bord de la piste, c’est le geste normal : il ne compte pas.) */
const PLUS = /^(Remettez des gaz|Plus de gaz|Un peu bas|Pleins gaz|Relief devant : pleins gaz)/, MOINS = /[Rr]éduisez les gaz|moins de gaz|gaz à moitié|[Gg]az au ralenti/;
function ecoute(P) {
  let der = '', ordre = null; const contre = [];
  return { contre, pas(t) {
    const c = P.conseil ? P.conseil.txt.replace(/\u00a0/g, ' ') : ''; if (c === der) return; der = c;
    const s = PLUS.test(c) ? 1 : MOINS.test(c) ? -1 : 0; if (!s) return;
    if (ordre && ordre.s !== s && t - ordre.t < 5 && !(/^Un peu bas/.test(ordre.c) && /^Gaz au ralenti/.test(c))) contre.push(ordre.c + ' → ' + c);
    ordre = { s, t, c };
  } };
}
/* la même mission par un joueur d’essai ; comme tout le monde, il laisse tomber quand rien n’avance depuis cinq minutes, ou au bout de vingt */
function joue(m, profil, graine, decor) {
  ph.reglerVent(m.meteo.vent);
  const M = decor ? decor.monde(monde) : monde, P = J.partie({ mission: m, reglages: { assistance: 'assiste', inclinaison: true }, monde: M }), j = JO.creer(P, M, { inclinaison: I, profil, graine }), dt = 1 / 60, bandeau = ecoute(P);
  let t = 0, depuis = 0, ou = '';
  if (decor) decor.saute(P);
  while (P.phase === 'vol' && t - depuis < 300 && t < 1200) {
    P.pas(dt, j(dt)); t += dt; if (decor) decor.suit(P, dt); bandeau.pas(t);
    while (P.evenements.length) { const e = P.evenements.shift(); if (e.t === 'ciel') ph.reglerVent(e.meteo.vent); }
    const c = JO.avance(P); if (c !== ou) { ou = c; depuis = t; }
  }
  return { P, t, r: P.resultat(), contre: bandeau.contre };
}
module.exports = { vole, joue, monde, ph, donnees, J, Pilote, mod, TOUTES, Decor };
if (require.main !== module) return;

(async () => {
const decor = await Decor(donnees);

const args = process.argv.slice(2), detail = args.includes('--detail'), trace = (args.find(a => a.startsWith('--trace=')) || '').split('=')[1], ids = args.filter(a => !a.startsWith('--'));
const joueur = (args.find(a => a.startsWith('--joueur=')) || '').split('=')[1], nombre = (cle, d) => +(args.find(a => a.startsWith('--' + cle + '=')) || '=' + d).split('=')[1];
if (joueur) {
  TOUTES.filter(m => !ids.length || ids.includes(m.id) || ids.includes(String(m.n))).forEach(m => {
    const n = nombre('fois', 10), g0 = nombre('graine', 1), etoiles = [0, 0, 0], causes = {}, temps = []; let trois = 0, contre = 0;
    for (let g = g0; g < g0 + n; g++) {
      const v = joue(m, joueur, g, decor), c = (v.P.phase === 'vol' ? 'laisse tomber' : v.P.cause || v.r.issue) + ', étape ' + (v.P.i + 1);
      contre += v.contre.length;
      if (v.r.issue === 'gagne') temps.push(Math.round(v.r.temps)); else causes[c] = (causes[c] || 0) + 1;
      v.r.etoiles.forEach((e, i) => { if (e) etoiles[i]++; }); if (v.r.etoiles.every(Boolean)) trois++;
    }
    temps.sort((a, b) => a - b);
    console.log(m.n + '. ' + m.nom + ' : ' + joueur + ' ' + temps.length + ' sur ' + n + ' ; étoiles ' + etoiles.join(' ') + ', les trois ' + trois + (temps.length ? ' ; de ' + temps[0] + ' à ' + temps[temps.length - 1] + ' s' : '') + (contre ? ' ; ' + contre + ' contre-ordres' : '') +
      Object.keys(causes).map(c => ' ; ' + causes[c] + ' × ' + c).join(''));
  });
  process.exit(0);
}
const T0 = Date.now();
if (!args.includes('--vie')) console.log('--- Les trente-trois missions, pilote d’essai, mode assisté ---');
if (!args.includes('--vie')) TOUTES.filter(m => !ids.length || ids.includes(m.id) || ids.includes(String(m.n))).forEach(m => {
  const v = vole(m, { detail, trace: +trace || 0, decor }), r = v.r;
  check(m.n + '. ' + m.nom + ' : finie, trois étoiles', r.issue === 'gagne' && r.etoiles.every(Boolean),
    (v.P.cause ? v.P.cause + ' (étape ' + (v.P.i + 1) + ') ; ' : '') + r.issue + ', ' + Math.round(r.temps) + ' s, ' + r.score + ' points ; ' + r.details.slice(1).map(d => d.txt + ' : ' + d.valeur + (d.ok ? '' : ' (NON)')).join(' ; '));
});

/* « Réaliste » : personne ne tient la pente ni l’inclinaison, ne sort les volets, ne garde l’axe au sol ni n’arrondit à sa place : il le fait à la main, avec le vrai
   manche (des g en l’air, une vitesse de rotation roues au sol). Une mission qui ne se finirait plus là dirait que l’avion ne se pilote plus */
if (!args.includes('--vie')) console.log('--- Les mêmes, commandes réelles ---');
if (!args.includes('--vie')) TOUTES.filter(m => !ids.length || ids.includes(m.id) || ids.includes(String(m.n))).forEach(m => {
  const v = vole(m, { assistance: 'realiste', detail, trace: +trace || 0 }), r = v.r;
  check(m.n + '. ' + m.nom + ', « Réaliste » : finie, trois étoiles', r.issue === 'gagne' && r.etoiles.every(Boolean),
    (v.P.cause ? v.P.cause + ' (étape ' + (v.P.i + 1) + ') ; ' : '') + r.issue + ', ' + Math.round(r.temps) + ' s, ' + r.score + ' points ; ' + r.details.slice(1).map(d => d.txt + ' : ' + d.valeur + (d.ok ? '' : ' (NON)')).join(' ; '));
});

if (!ids.length) {
  const mission = id => TOUTES.find(m => m.id === id), nomDe = id => mission(id).n + '. ' + mission(id).nom, partie = (m, assistance) => { ph.reglerVent(m.meteo.vent); return J.partie({ mission: m, reglages: { assistance }, monde }); };
  const vide = P => { const l = P.evenements.map(e => { if (e.t === 'ciel') ph.reglerVent(e.meteo.vent); return e.t + (e.ou ? ':' + e.ou : e.quoi ? ':' + e.quoi : ''); }); P.evenements.length = 0; return l; };

  console.log('--- Accident et reprise ---');
  {
    const m = mission('iles'), P = partie(m, 'assiste'), pil = Pilote(P, monde, {});
    let t = 0;
    while (P.stat.anneaux < 6 && t < 400) { P.pas(1 / 60, pil(1 / 60)); t += 1 / 60; vide(P); }
    for (let i = 0; i < 600; i++) P.pas(1 / 60, pil(1 / 60));
    const n = P.stat.anneaux, score = P.score;
    P.assister(false);
    for (t = 0; t < 60 && P.phase === 'vol'; t += 1 / 60) P.pas(1 / 60, { tangage: -1, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] });
    check('piquer à fond, commandes réelles : accident, avec sa cause', P.phase === 'accident' && !!P.cause, P.cause);
    P.assister(true);
    const possible = P.reprisePossible(), ok = P.reprendre(), a = P.a;
    check('la reprise rend l’avion entier, en vol, au dernier passage', possible && ok && P.phase === 'vol' && !a.casse && !P.cause && a.hauteur > 25 && P.etape.type === 'anneaux', 'à ' + Math.round(a.hauteur) + ' m');
    check('les anneaux déjà franchis et les points sont gardés', P.stat.anneaux >= 5 && P.stat.anneaux <= n && P.score > 0 && P.score <= score, P.stat.anneaux + ' anneaux, ' + P.score + ' points');
    const pil2 = Pilote(P, monde, {});
    for (t = 0; t < 700 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, pil2(1 / 60)); vide(P); }
    check('la mission se finit quand même', P.resultat().issue === 'gagne', P.resultat().etoiles.filter(Boolean).length + ' étoile(s)');
    P.recommencer();
    check('« Recommencer » remet tout à zéro', P.phase === 'vol' && P.temps === 0 && P.score === 0 && P.stat.anneaux === 0 && P.a.auSol && P.i === 0);
  }

  console.log('--- Sortie de la région ---');
  [['cigale', 0, 18500, 180, 55], ['comete', 26500, 18000, 135, 120]].forEach(([avion, x, z, cap, vitesse]) => {
    const P = partie({ libre: true, id: 'libre', avion, heure: 12, meteo: { vent: { de: 120, force: 3, rafales: 1 } }, depart: { x, y: 1800, z, cap, vitesse, pente: 0, gaz: 0.6, volets: 0, train: avion === 'cigale' } }, 'assiste'), vus = [];
    let dep = 0, t = 0, dedans = 0;
    for (; t < 240; t += 1 / 30) { P.pas(1 / 30, { tangage: 0, roulis: 0, lacet: 0, gaz: 0.7, freins: 0, actions: [] }); vus.push(...vide(P)); const d = Math.max(Math.abs(P.a.x) - 28672, Math.abs(P.a.z) - 20480); dep = Math.max(dep, d); if (dep > 0 && d < -400) dedans = dedans || t; }
    check(avion + ' : prévenu, puis ramené par le copilote', vus.includes('zone:bord') && vus.includes('demi-tour') && dedans > 0 && dep < 8000 && P.phase === 'vol', 'sorti de ' + Math.round(dep) + ' m, rentré en ' + Math.round(dedans) + ' s');
  });

  /* en réaliste, personne ne ramène l’avion : douze kilomètres plus loin, la carte s’arrête. En vol libre, on peut faire demi-tour et continuer.
     Le Mistral sort bas, dans une vallée, et la montagne qu’il retrouve monte plus haut que lui : on le rend au-dessus */
  [['cigale', { x: -40400, y: 900, z: 4000, cap: 262, vitesse: 50, train: true }], ['comete', { x: -40300, y: 2500, z: 6000, cap: 262, vitesse: 150 }], ['zenith', { x: 9000, y: 7000, z: 32200, cap: 180, vitesse: 150 }], ['mistral', { x: -18302, y: 1150, z: -32300, cap: 0, vitesse: 90 }]].forEach(([avion, d]) => {
    const neutre = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.6, freins: 0, actions: [] };
    const P = partie({ libre: true, id: 'libre', avion, heure: 12, meteo: { vent: { de: 120, force: 3, rafales: 1 } }, depart: { piste: 'nice-04r' }, incassable: false }, 'realiste'), vus = [], passages = P.passages.length;
    GG.sim.vol.replacer(P.a, Object.assign({ pente: 0, gaz: 0.6, volets: 0, train: false, carburant: P.a.carburant * 0.41, assistance: 'realiste' }, d)); P.enVol = 1; P.c.train = !!d.train;
    if (avion === 'comete') P.systemes.panne('extinction', { moteur: 2 });
    let t = 0; for (; t < 90 && P.phase === 'vol'; t += 1 / 30) { P.pas(1 / 30, neutre); vus.push(...vide(P)); }
    const a = P.a, avant = { y: a.y, v: a.vi, q: a.carburant, temps: P.temps, reprises: P.stat.reprises, gaz: P.c.gaz, volets: a.volets, train: a.train > 0.5, marche: P.systemes ? P.systemes.etat.moteurs.map(m => m.marche).join() : '' }, peut = P.peutRevenir();
    /* la carte reste une minute à l’écran : l’avion s’en va tout seul, et peut même tomber */
    for (let i = 0; i < 60 * 30; i++) { P.pas(1 / 30, Object.assign({}, neutre, { tangage: -0.6 })); vus.push(...vide(P)); }
    const fois = vus.filter(e => e === 'perdu').length, ok = P.revenir(), dit = P.evenements.map(e => e.t + (e.retour ? ':retour' : '') + (e.reprise ? ':reprise' : '')).join(' '), dedans = Math.max(Math.abs(a.x) - 28672, Math.abs(a.z) - 20480), sol = monde.hauteur(a.x, a.z), route = Math.abs(((Math.atan2(-a.x, a.z) * 180 / Math.PI - a.cap + 540) % 360) - 180);
    check(avion + ' en réaliste : sorti de la région, il peut faire demi-tour, et l’avion est tel qu’il était en sortant', vus.includes('zone:dehors') && fois === 1 && peut && ok && P.phase === 'vol' && !P.cause && !a.casse && !P.peutRevenir() && !P.revenir() &&
      dedans < -2900 && route < 2 && a.y >= avant.y - 1 && a.y > sol + 400 && Math.abs(a.vi - avant.v) < 12 && Math.abs(a.carburant - avant.q) < 5 && P.temps === avant.temps && P.stat.reprises === avant.reprises && P.passages.length === passages && (!P.systemes || P.systemes.etat.moteurs.map(m => m.marche).join() === avant.marche),
      JSON.stringify({ fois, dedans: Math.round(dedans), y: Math.round(a.y), avant: Math.round(avant.y), sol: Math.round(sol), route: +route.toFixed(1), v: +(a.vi - avant.v).toFixed(1), q: +(a.carburant - avant.q).toFixed(1), moteurs: avant.marche, reprises: P.stat.reprises, passages: P.passages.length }));
    /* ses gaz, ou ce qu’il faut pour ne pas descendre : à 87 m/s, 0,6 ne suffit pas au Mistral */
    const palier = GG.sim.vol.trimer(avion, { altitude: a.y, vitesse: a.vv, volets: a.volets, train: a.train, masse: a.masse }).gaz;
    check('… ses gaz, ses volets et son train aussi, et ce n’est pas une « reprise au dernier passage »', P.c.gaz > avant.gaz - 0.01 && P.c.gaz < Math.max(avant.gaz, palier) + 0.01 && Math.abs(a.volets - avant.volets) < 0.02 && a.train > 0.5 === avant.train && dit === 'reprise:retour etape:reprise', JSON.stringify({ gaz: [avant.gaz, P.c.gaz, +palier.toFixed(3)], volets: [avant.volets, a.volets], train: [avant.train, a.train > 0.5], dit }));
    let loin = -1e9, al = []; for (t = 0; t < 45 && P.phase === 'vol'; t += 1 / 30) { P.pas(1 / 30, neutre); al.push(...vide(P)); loin = Math.max(loin, Math.abs(a.x) - 28672, Math.abs(a.z) - 20480); }
    check('… et le vol continue, sans qu’on lui redise qu’il s’en va', P.phase === 'vol' && loin < 0 && !al.includes('zone:dehors') && !al.includes('perdu'), Math.round(loin) + ' m ' + al.join(' '));
  });
  {
    const P = partie(TOUTES[0], 'realiste');
    GG.sim.vol.replacer(P.a, { x: P.limites.x0 - 11900, y: 1500, z: 0, cap: 270, vitesse: 55, pente: 0, gaz: 0.6, assistance: 'realiste' }); P.enVol = 1;
    for (let t = 0; t < 60 && P.phase === 'vol'; t += 1 / 30) { P.pas(1 / 30, { tangage: 0, roulis: 0, lacet: 0, gaz: 0.7, freins: 0, actions: [] }); vide(P); }
    check('en mission, sortir de la région reste un échec : pas de demi-tour offert', P.phase === 'fini' && P.cause === 'Vous avez quitté la région' && !P.peutRevenir() && !P.revenir() && P.phase === 'fini', P.phase + ' ' + P.cause);
  }

  /* ce que la carte promet : « L’avion va très bien […] Faites demi-tour : le vol continue. » */
  {
    const neutre = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.6, freins: 0, actions: [] }, k = q => Object.assign({}, neutre, q), V = GG.sim.vol;
    const libre = (avion, assistance) => partie({ libre: true, id: 'libre', avion, heure: 12, meteo: { vent: { de: 120, force: 3, rafales: 1 } }, depart: { piste: 'nice-04r' }, incassable: false }, assistance || 'realiste');
    /* l’avion, quatre cents mètres avant la carte ; puis jusqu’à elle */
    const bord = (avion, d, assistance) => { const P = libre(avion, assistance), q = Object.assign({ x: P.limites.x0 - 11600, y: 2500, z: 6000, cap: 262, vitesse: 150, pente: 0, gaz: 0.6, volets: 0, train: false, assistance: P.a.assistance }, d); V.replacer(P.a, q); P.enVol = 1; P.c.train = q.train; P.c.volets = q.volets; P.c.gaz = q.gaz; return P; };
    const avance = (P, s, c) => { for (let i = 0; i < s * 30; i++) P.pas(1 / 30, c || neutre); return P; }, sors = (P, c) => { for (let i = 0; i < 3600 && P.phase === 'vol'; i++) P.pas(1 / 30, c || neutre); return P; };
    const dos = [['cigale', 1200, 52], ['mistral', 1800, 80], ['pelican', 1500, 70], ['comete', 2400, 130], ['zenith', 3000, 150]].map(([avion, y, vitesse]) => {
      const P = bord(avion, { x: -28172, y, vitesse, train: avion === 'cigale' || avion === 'mistral' }, 'assiste'); let t = 0, m = 0;
      for (; t < 120 && !P.demiTour; t += 1 / 30) P.pas(1 / 30, neutre); avance(P, 1.5); const lui = P.demiTour; P.assister(false);
      for (t = 0; t < 25 && P.phase === 'vol'; t += 1 / 30) { P.pas(1 / 30, neutre); m = Math.max(m, Math.abs(P.a.roulis)); }
      return { avion, lui, encore: P.demiTour, roulis: Math.round(m), phase: P.phase };
    });
    check('« Réaliste » choisi pendant que le copilote fait demi-tour : il lâche le manche, et aucun des cinq avions ne part sur le dos', dos.every(q => q.lui && !q.encore && q.roulis < 70 && q.phase === 'vol'), JSON.stringify(dos));
    /* pendant le demi-tour, le copilote braque lui-même la gouverne ; ensuite, la main du joueur redemande des g. Restée « en direct », elle lèverait le nez de l’avion de ligne cinq fois plus vite */
    const main = tour => {
      const P = bord('comete', { x: tour ? -28172 : -15000, y: 2400, vitesse: 130, train: false }, 'assiste'); let t = 0, q = 0, direct = false;
      if (tour) { for (; t < 120 && !P.demiTour; t += 1 / 60) P.pas(1 / 60, neutre); for (t = 0; t < 1.5; t += 1 / 60) P.pas(1 / 60, neutre); direct = P.demiTour && P.c.direct === true; }
      P.assister(false); V.replacer(P.a, { x: -9000, y: 2400, z: 6000, cap: 100, vitesse: 130, pente: 0, gaz: 0.5, volets: 0, train: false, assistance: 'realiste' });
      for (t = 0; t < 1; t += 1 / 60) P.pas(1 / 60, k({ gaz: 0.5 }));
      for (t = 0; t < 4; t += 1 / 60) { P.pas(1 / 60, k({ gaz: 0.5, tangage: 0.34 })); q = Math.max(q, P.a.w.x * 180 / Math.PI); }
      return { direct, apres: P.c.direct, q };
    }, avec = main(true), sans = main(false);
    check('… et la main retrouve son poids : dix degrés de téléphone lèvent le nez aussi doucement que sans demi-tour', avec.direct && !avec.apres && avec.q < 2.5 && Math.abs(avec.q - sans.q) < 0.3, avec.q.toFixed(1) + ' °/s, ' + sans.q.toFixed(1) + ' sans demi-tour, direct ' + avec.direct + ' puis ' + avec.apres);
    let P = sors(bord('comete')); P.assister(true); P.revenir(); avance(P, 12, k({ roulis: 1 }));
    check('« Assisté » choisi pendant que la carte arrive : l’avion rendu l’est pour de bon', P.assiste && P.a.assistance === 'assiste' && Math.abs(P.a.roulis) < 60, P.a.assistance + ', roulis ' + Math.round(P.a.roulis) + '°');
    P = sors(bord('comete')); const garde = P.emporter(), Q = libre('comete'), repart = !!garde && Q.retrouver(garde);
    check('l’image se coupe pendant que la carte est là : le vol est gardé, et repart de dedans', repart && Q.phase === 'vol' && !Q.a.auSol && Q.a.x > Q.limites.x0 + 2900 && Math.abs(Q.a.y - P.retour.op.y) < 1, garde ? Math.round(Q.a.x) + ' ' + Math.round(Q.a.y) : 'rien d’emporté');
    P = sors(bord('zenith', { y: 1500, vitesse: 200, gaz: 1 }), k({ gaz: 1 })); const vite = P.a.survitesse, al = P.alarme; avance(P, 20, k({ gaz: 1 }));
    check('sous la carte, aucune alarme ne reste donnée', P.phase === 'fini' && vite > 0.05 && al === null && P.alarme === null && P.conseil === null, 'survitesse ' + vite.toFixed(2) + ', ' + al + ' puis ' + P.alarme);
    const sig = V.densite(2500) / 1.225; P = sors(bord('comete', { vitesse: 1.13 * V.vitesseLimite(V.AVIONS.comete, sig) / Math.sqrt(sig), gaz: 1 }), k({ gaz: 1 })); const trop = P.a.vi / P.a.vmax; P.revenir(); const rendu = P.a.vi / P.a.vmax; avance(P, 20, k({ gaz: 1 }));
    check('sorti au-delà de la vitesse limite : rendu en dessous, il ne casse pas cinq secondes plus tard', trop > 1.08 && rendu < 0.97 && rendu > 0.9 && P.phase === 'vol', trop.toFixed(2) + ' fois la limite, rendu à ' + rendu.toFixed(2) + ' ; ' + (P.cause || P.phase));
    P = sors(bord('comete', { vitesse: 88, volets: 0.5, train: true })); const sortis = [P.a.volets, P.a.train]; P.revenir();
    check('volets et train sortis : rendus sortis', P.phase === 'vol' && sortis[0] > 0.3 && Math.abs(P.a.volets - sortis[0]) < 0.03 && P.a.train === 1 && P.c.train === true, JSON.stringify([sortis, P.a.volets, P.a.train]));
    P.evenements.length = 0; avance(P, 2); const l = P.emporter(); P.evenements.length = 0; P.reprendre(l.length - 1); const dernier = P.evenements.filter(e => e.t === 'reprise')[0];
    check('… et la reprise suivante, au dernier passage, le dit de nouveau', !!dernier && !dernier.retour, JSON.stringify(dernier));
    P = bord('mistral', { vitesse: 95, train: true }); P.pas(1 / 30, k({ actions: ['action'] })); const fumait = P.fumee; sors(P).revenir();
    check('fumigène allumé en sortant : éteint au retour, comme son dessin', fumait === true && P.fumee === false, fumait + ' puis ' + P.fumee);
    P = bord('comete'); P.pilote.engager(true, P.a); P.pilote.mode({ cap: 262, altitude: 2500, vitesse: 150 }); sors(P); const tenait = P.pilote.etat.engage; P.revenir(); avance(P, 40);
    const vers = Math.abs(((Math.atan2(-P.a.x, P.a.z) * 180 / Math.PI - P.a.cap + 540) % 360) - 180);
    check('pilote automatique engagé en sortant : il l’est encore, et ramène l’avion', tenait && P.phase === 'vol' && P.pilote.etat.engage && vers < 5 && Math.abs(P.a.y - 2500) < 60, JSON.stringify({ avant: tenait, engage: P.pilote.etat.engage, vers: +vers.toFixed(1), y: Math.round(P.a.y) }));

    P = libre('comete'); let roule = 0; for (let i = 0; i < 40 * 30; i++) { P.pas(1 / 30, k({ gaz: 1 })); if (P.a.vsol > 1.5 || !P.a.auSol) roule += 1 / 30; }
    check('vol libre parti de la piste : le chronomètre tourne, et le carnet compte ce vol', roule > 25 && Math.abs(P.temps - roule) < 1 && P.resultat().temps === P.temps, Math.round(P.temps) + ' s comptées sur ' + Math.round(roule));
    P = bord('cigale', { x: 3000, y: 500, z: 9000, cap: 90, vitesse: 52, train: true }, 'assiste'); let lache = 0; for (let i = 0; i < 120 * 30; i++) { P.pas(1 / 30, k({ actions: i % 90 ? [] : ['action'] })); lache += P.evenements.filter(e => e.t === 'largage').length; P.evenements.length = 0; }
    check('vol libre : un colis posé quitte la liste, elle ne grandit pas toute la journée', lache > 25 && P.colis.length < lache - 5 && P.colis.every(q => !q.fini), lache + ' lâchés, ' + P.colis.length + ' encore en l’air');
    const sonne = tangage => { const P = bord('comete', { x: 6000, y: 2400, z: 10000, cap: 90, vitesse: 116, gaz: 0.45 }); let n = 0; for (let i = 0; i < 6 * 30; i++) { P.pas(1 / 30, k({ gaz: 0.45, tangage: i > 30 ? tangage : 0 })); if (P.alarme === 'decrochage') n++; } return n; }, pousse = sonne(-1), tire = sonne(1);
    check('réaliste, manche à fond : l’alarme de décrochage sonne quand on tire, pas quand on pousse (elle dirait de pousser encore)', tire > 0 && pousse === 0, tire + ' et ' + pousse + ' pas sur 180');
  }

  console.log('--- Accident pendant une panne, et reprise ---');
  {
    const m = mission('feu-moteur'), P = partie(m, 'assiste'), pil = Pilote(P, monde, {});
    let t = 0;
    while (P.i < 3 && t < 300 && P.phase === 'vol') { P.pas(1 / 60, pil(1 / 60)); t += 1 / 60; vide(P); }
    for (let i = 0; i < 1500; i++) { P.pas(1 / 60, pil(1 / 60)); vide(P); }
    const eteint = !P.systemes.etat.moteurs[1].marche, i0 = P.i;
    P.assister(false);
    for (t = 0; t < 90 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, { tangage: -1, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] }); vide(P); }
    P.assister(true);
    const ok = P.phase === 'accident' && P.reprendre(), M2 = P.systemes.etat.moteurs;
    check('la reprise rend l’avion dans l’état où il était à ce passage : moteur 2 coupé, l’autre en marche', eteint && ok && !M2[1].marche && M2[0].marche && P.i <= i0 && P.i >= 2, 'étape ' + (P.i + 1));
    const pil2 = Pilote(P, monde, {});
    for (t = 0; t < 12; t += 1 / 60) { P.pas(1 / 60, pil2(1 / 60)); vide(P); }
    check('l’extincteur déjà percuté finit d’étouffer le feu', !M2[1].feu && P.phase === 'vol');
    for (t = 0; t < 700 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, pil2(1 / 60)); vide(P); }
    check('et la mission se finit', P.resultat().issue === 'gagne', P.resultat().details.map(d => d.valeur).join(', '));
  }

  console.log('--- « Regardez : il se pose tout seul » ---');
  const libre = (avion, plus) => Object.assign({ libre: true, id: 'libre', nom: 'Vol libre', avion, heure: 11, meteo: { vent: { de: 60, force: 4, rafales: 1 } }, etapes: [], etoiles: [] }, plus);
  const neutre = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.5, freins: 0, actions: [] };
  ['cigale', 'mistral', 'pelican', 'comete', 'zenith'].forEach(avion => {
    const P = partie(libre(avion, { demo: 'finale' }), 'assiste'); let t = 0, fini = false, touche = 0;
    for (; t < 420 && !fini && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, Object.assign(neutre, { gaz: P.gazPilote ? P.c.gaz : 0.5, gazTenus: true, actions: [] })); const l = vide(P); if (l.includes('touche') && !touche) touche = t; fini = l.includes('demo-finie') || P.enVol > 0 && P.a.auSol && P.a.vsol < 1; }
    const n = P.noteAtterrissage();
    check(avion + ' : approche, arrondi, roulage, arrêt, sans personne aux commandes', fini && P.phase === 'vol' && !P.a.casse && n && n.total >= 80 && !!P.a._ && P.a.vsol < 2, 'posé en ' + Math.round(touche) + ' s, note ' + (n && n.total));
  });

  console.log('--- Le pilote automatique dans la vraie partie ---');
  {
    const KT = 0.514444, FT = 0.3048, FM = 60 / FT;
    const suit = (avion, mode, depart, T, gestes, fin) => {
      const P = partie(libre(avion, { meteo: { vent: { de: 60, force: 3, rafales: 0 } }, depart: Object.assign({ pente: 0, gaz: 0.5, volets: 0, train: false }, depart) }), mode), r = { P, vmax: 0, bas: 1e9, rendu: '' };
      const k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.5, gazTenus: true, freins: 0, actions: [] }; let t = 0, j = 0;
      for (; t < T && P.phase === 'vol' && !(fin && fin(P)); t += 1 / 60) {
        while (j < gestes.length && t >= gestes[j][0]) gestes[j++][1](P, k);
        k.actions = []; k.gaz = k.gazTenus ? P.c.gaz : Math.min(1, k.gaz + 1 / 60);
        P.pas(1 / 60, k); r.vmax = Math.max(r.vmax, P.a.vi / P.a.vmax); r.bas = Math.min(r.bas, P.a.hauteur);
        while (P.evenements.length) { const e = P.evenements.shift(); if (e.t === 'pilote' && e.quoi === 'debraye' && !P.a.auSol) r.rendu = e.d.raison || '?'; }
      }
      r.t = t; return r;
    };
    const engage = P => P.pilote.engager(true, P.a), KTm = v => v * KT; let r;
    /* la capture d’écran d’un joueur : 3 000 ft/min vers 41 000 pieds. Au bord de la région, le copilote et le pilote se battaient, et le pilote rendait la main vers 13 000 pieds */
    ['assiste', 'realiste'].forEach(mode => {
      r = suit('comete', mode, { x: 4000, y: 900, z: 6000, cap: 295, vitesse: 130 }, mode === 'assiste' ? 420 : 200, [[1, P => { engage(P); P.pilote.mode({ vitesse: KTm(330) }); P.pilote.mode({ altitude: 41000 * FT, vz: 3000 / FM }); }]]);
      check('comete ' + mode + ' : 3 000 ft/min vers 41 000 pieds, demi-tour au bord de la région compris, le pilote garde la main', r.P.phase === 'vol' && !r.rendu && r.P.pilote.etat.engage && r.P.a.y / FT > (mode === 'assiste' ? 19000 : 11000), Math.round(r.P.a.y / FT) + ' pieds en ' + Math.round(r.t) + ' s ' + r.rendu);
    });
    ['comete', 'zenith'].forEach(avion => {
      r = suit(avion, 'realiste', { x: 0, y: 1500, z: 9000, cap: 250, vitesse: 130 }, 110, [[1, engage], [5, (P, k) => { k.gaz = P.c.gaz; k.gazTenus = false; }]]);
      check(avion + ' réaliste : pilote engagé, manette poussée à fond et oubliée, la structure tient, et le joueur lit pourquoi les gaz baissent', r.P.phase === 'vol' && !r.P.a.casse && r.vmax < 0.995 && /le pilote réduit les gaz/.test(r.P.pilote.etat.message), 'au plus ' + (r.vmax * 100).toFixed(1) + ' % de la vitesse limite, « ' + r.P.pilote.etat.message + ' »');
      r = suit(avion, 'realiste', { x: 0, y: 3500 * FT, z: 11000, cap: 200, vitesse: KTm(210) * 1.06 }, 100, [[1, engage], [6, P => P.pilote.mode({ altitude: 3500 * FT, vz: P.pilote.limites.vz[0] })]]);
      check(avion + ' réaliste : MONTÉE tournée à fond vers le bas, l’avion s’arrête au-dessus de la mer', r.P.phase === 'vol' && !r.rendu && r.bas > 90, Math.round(r.bas) + ' m au plus bas, « ' + r.P.pilote.etat.message + ' »');
    });
    r = suit('comete', 'assiste', { x: 4000, y: 1500, z: 9000, cap: 200, vitesse: 130 }, 620, [[1, engage], [30, P => P.montrer()]], P => P.enVol > 0 && P.a.auSol && P.a.vsol < 2);
    check('« Atterrissage automatique » demandé alors que le pilote tient un cap : il se pose', r.P.a.auSol && !r.P.a.casse && !r.rendu, 'en ' + Math.round(r.t) + ' s ' + r.rendu);
    r = suit('comete', 'assiste', { x: -20000, y: 1524, z: 17500, cap: 190, vitesse: KTm(230) * 1.08 }, 700, [[2, P => P.montrer()]], P => P.enVol > 0 && P.a.auSol && P.a.vsol < 2);
    check('… demandé au bord de la région, en s’éloignant : le demi-tour ne le détourne pas de la piste', r.P.a.auSol && !r.P.a.casse && !r.rendu, 'en ' + Math.round(r.t) + ' s ' + r.rendu);
    let loin = 0; r = suit('comete', 'assiste', { x: -20000, y: 1524, z: 17500, cap: 190, vitesse: KTm(230) * 1.08 }, 260, [[2, P => P.montrer()], [6, P => P.pilote.mode({ approche: null })]], P => { const d = Math.max(Math.abs(P.a.x) - 28672, Math.abs(P.a.z) - 20480); loin = Math.max(loin, d); return loin > 0 && d < -1500; });
    check('… puis annulé : plus rien ne le ramène, le copilote fait le demi-tour', r.t < 259 && loin > 0 && loin < 8000 && !r.rendu && r.P.pilote.etat.engage, 'sorti de ' + Math.round(loin) + ' m, rentré en ' + Math.round(r.t) + ' s ' + r.rendu);
  }

  console.log('--- Reprendre la main ---');
  {
    const P = partie(libre('comete', { demo: 'finale' }), 'assiste'); let t = 0, pire = 0, avant = null, coupe = -1;
    const k = { tangage: 0.05, roulis: -0.04, lacet: 0, gaz: 0.5, freins: 0, actions: [], gazTenus: true };
    for (; t < 30; t += 1 / 60) { P.pas(1 / 60, k); vide(P); }
    const engage = P.pilote.etat.engage, r0 = P.a.roulis;
    k.gazTenus = false; k.gaz = P.c.gaz;
    for (t = 0; t < 6; t += 1 / 60) { k.roulis = Math.min(0.8, k.roulis + 1.6 / 60); k.gaz = P.c.gaz; P.pas(1 / 60, k); vide(P); if (coupe < 0 && !P.pilote.etat.engage) coupe = t; if (coupe < 0 || t < coupe + 0.5) { if (avant !== null) pire = Math.max(pire, Math.abs(P.c.roulis - avant)); avant = P.c.roulis; } }
    check('pencher franchement débraye le pilote automatique', engage && coupe > 0 && coupe < 1.5 && !P.pilote.etat.engage, 'en ' + coupe.toFixed(1) + ' s');
    check('sans à-coup : l’ordre passe d’une main à l’autre en continu', pire < 0.12 && P.a.roulis > r0 + 8, 'plus grand saut ' + pire.toFixed(3));
    /* le pilote automatique braque lui-même la gouverne (« direct ») ; la main, elle, demande des g. Rendue, elle retrouve sa loi : sinon le même geste lèverait le nez cinq fois plus vite */
    const leve = pilote => {
      const P = partie(libre('comete', { depart: { x: 0, y: 2400, z: 9000, cap: 200, vitesse: 140, pente: 0, gaz: 0.5, volets: 0, train: false } }), 'realiste'), k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.5, freins: 0, actions: [] }; let q = 0, direct = false;
      for (let i = 0; i < 9 * 60; i++) { if (pilote && i === 60) P.pilote.engager(true, P.a); if (pilote && i === 240) { direct = P.pilote.etat.engage && P.c.direct === true; P.pilote.engager(false, P.a); } k.tangage = i > 300 ? 0.34 : 0; k.gaz = P.c.gaz; P.pas(1 / 60, k); vide(P); if (i > 300) q = Math.max(q, P.a.w.x * 180 / Math.PI); }
      return { q, direct, apres: P.c.direct };
    }, avec = leve(true), sans = leve(false);
    check('… et la main retrouve son poids : dix degrés de téléphone lèvent le nez aussi doucement qu’avant le pilote', avec.direct && !avec.apres && avec.q < 2.5 && Math.abs(avec.q - sans.q) < 0.3, avec.q.toFixed(1) + ' °/s, ' + sans.q.toFixed(1) + ' sans l’avoir engagé');
  }

  /* en « réaliste », « Terrain ! » est le seul avertissement. Le joueur met une seconde à réagir, remet les ailes à plat et relève le nez d’un geste ordinaire : dix degrés de
     téléphone. Un avion lourd met deux secondes à cabrer ; prévenu six secondes d’avance comme les autres, un sur dix passait la montagne */
  console.log('--- « Terrain ! » sonne à temps ---');
  {
    const I = require(ROOT + '/js/sim/inclinaison.js'), V = GG.sim.vol, vers = []; let n = 12345; const H = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
    while (vers.length < 16) {
      const x = -26000 + H() * 52000, z = -26000 + H() * 30000, y = 350 + H() * 1500, cap = H() * 360, k = cap * Math.PI / 180; if (monde.hauteur(x, z) > y - 250) continue;
      for (let d = 1500; d < 9000; d += 250) { const X = x + Math.sin(k) * d, Z = z - Math.cos(k) * d; if (Math.abs(X) > 28000 || Math.abs(Z) > 20000) break; if (monde.hauteur(X, Z) > y) { vers.push({ x, y, z, cap }); break; } }
    }
    [['comete', 220], ['zenith', 230], ['pelican', 130], ['cigale', 100]].forEach(([avion, kt]) => {
      const pr = I.PROFILS[avion].realiste, ordre = I._reponse(10 / pr.tangage, 1.2 / pr.tangage, pr.kt); let sonne = 0, passe = 0;
      vers.forEach(d => {
        const P = partie(libre(avion, { meteo: { vent: { de: 120, force: 0, rafales: 0 } }, depart: { piste: 'nice-04r', sens: '04R' } }), 'realiste'), a = P.a, k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.6, freins: 0, actions: [] }; let s = -1;
        V.replacer(a, { x: d.x, y: d.y, z: d.z, cap: d.cap, vitesse: kt * V.KT / Math.sqrt(V.densite(d.y) / 1.225), pente: 0, gaz: 0.6, volets: 0, train: false, carburant: a.carburant, assistance: 'realiste' }); P.enVol = 20; P.c.train = false; P.c.volets = 0;
        for (let t = 0; t < 130 && P.phase === 'vol' && !(s >= 0 && t > s + 10); t += 1 / 60) {
          if (s < 0 && P.alarme === 'terrain') { s = t; sonne++; }
          const u = s < 0 ? 0 : Math.max(0, Math.min(1, (t - s - 1) / 0.4)); k.tangage = ordre * u * u * (3 - 2 * u); k.roulis = u ? Math.max(-0.5, Math.min(0.5, -a.roulis / 30)) : 0; k.actions = []; P.pas(1 / 60, k); vide(P);
        }
        if (s >= 0 && P.phase === 'vol') passe++;
      });
      check(avion + ' en palier vers la montagne : l’alarme, une seconde, dix degrés de téléphone, et il passe', sonne >= 7 && passe >= sonne - 1, passe + ' fois sur ' + sonne);
    });
    /* en descente à six degrés vers la mer, la même alarme et le même geste : regarder moins loin vers le plat que vers la montagne noyait les avions lourds */
    [['comete', 220], ['zenith', 230], ['pelican', 150]].forEach(([avion, kt]) => {
      const pr = I.PROFILS[avion].realiste, ordre = I._reponse(10 / pr.tangage, 1.2 / pr.tangage, pr.kt), P = partie(libre(avion, { meteo: { vent: { de: 120, force: 0, rafales: 0 } }, depart: { piste: 'nice-04r', sens: '04R' } }), 'realiste'), a = P.a, k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.4, freins: 0, actions: [] }; let s = -1, bas = 1e9, avant = 0;
      V.replacer(a, { x: 14000, y: 600, z: 12000, cap: 170, vitesse: kt * V.KT, pente: -5, gaz: 0.4, volets: 0, train: false, carburant: a.carburant, assistance: 'realiste' }); P.enVol = 20; P.c.train = false; P.c.volets = 0;
      for (let t = 0; t < 90 && P.phase === 'vol' && !(s >= 0 && t > s + 10); t += 1 / 60) {
        if (s < 0 && P.alarme === 'terrain') { s = t; avant = a.y / -a.vz; }
        const u = s < 0 ? 0 : Math.max(0, Math.min(1, (t - s - 1) / 0.4)), pente = Math.asin(a.vz / Math.hypot(a.v.x, a.v.y, a.v.z)) * 180 / Math.PI;
        k.tangage = s < 0 ? Math.max(-0.4, Math.min(0.4, (-6 - pente) * 0.08 - a.w.x * 0.5)) : ordre * u * u * (3 - 2 * u); k.roulis = Math.max(-0.5, Math.min(0.5, -a.roulis / 30)); k.actions = []; P.pas(1 / 60, k); vide(P); if (s >= 0) bas = Math.min(bas, a.y);
      }
      check(avion + ' en descente vers la mer : l’alarme, une seconde, dix degrés de téléphone, et il passe', s >= 0 && P.phase === 'vol', s < 0 ? 'aucune alarme' : 'prévenu ' + avant.toFixed(1) + ' s avant l’eau, au plus bas à ' + bas.toFixed(0) + ' m' + (P.cause ? ', ' + P.cause : ''));
    });
    /* pas trop tôt non plus : six secondes au plus en « assisté » (l’avion y répond aussitôt, et l’alarme lui rend toute sa vivacité) et pour le Mistral, qui vole exprès au ras du relief */
    [['comete', 220, 'assiste', 6], ['pelican', 130, 'assiste', 6], ['mistral', 150, 'assiste', 6], ['cigale', 100, 'realiste', 9], ['mistral', 150, 'realiste', 6], ['pelican', 130, 'realiste', 9], ['zenith', 230, 'realiste', 12]].forEach(([avion, kt, mode, loin]) => {
      let tot = 0, sonne = 0;
      vers.slice(0, 8).forEach(d => {
        const P = partie(libre(avion, { meteo: { vent: { de: 120, force: 0, rafales: 0 } }, depart: { piste: 'nice-04r', sens: '04R' } }), mode), a = P.a, k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.6, freins: 0, actions: [] };
        V.replacer(a, { x: d.x, y: d.y, z: d.z, cap: d.cap, vitesse: kt * V.KT / Math.sqrt(V.densite(d.y) / 1.225), pente: 0, gaz: 0.6, volets: 0, train: false, carburant: a.carburant, assistance: mode }); P.enVol = 20; P.c.train = false; P.c.volets = 0;
        for (let t = 0; t < 130 && P.phase === 'vol' && P.alarme !== 'terrain'; t += 1 / 30) { k.actions = []; P.pas(1 / 30, k); vide(P); }
        if (P.alarme !== 'terrain') return;
        sonne++; let t = 0; while (t < 20) { const h = monde.hauteur(a.x + a.v.x * t, a.z + a.v.z * t); if (a.y + a.vz * t < h + 8) break; t += 0.05; } tot = Math.max(tot, t);
      });
      check(avion + ' ' + mode + ' : « Terrain ! » ne sonne pas plus de ' + loin + ' secondes d’avance', sonne >= 3 && tot > loin * 0.6 && tot <= loin + 0.2, tot.toFixed(1) + ' s au plus, ' + sonne + ' alarmes');
    });
    const nice = { depart: { piste: 'nice-04r', sens: '04R' } }, P = partie(libre('comete', nice), 'realiste'), Q = partie(libre('cigale', nice), 'realiste'), dit = (p, cause) => { p.cause = cause; return J._consolation(p); };
    check('train cassé en touchant : on parle de relever le nez, pas de sortir le train', ['Le train avant a cédé : posé sur le nez', 'Atterrissage trop dur : le train a cédé'].every(c => /vingt mètres/.test(dit(P, c)) && /cinq mètres/.test(dit(Q, c))) && /Sortez le train/.test(dit(P, 'Posé sur le ventre, train rentré')), dit(P, 'Atterrissage trop dur : le train a cédé'));
    /* en « assisté », l’avion s’arrondit seul : lui demander l’arrondi à vingt mètres le faisait remonter */
    const A = partie(libre('comete', nice), 'assiste');
    check('… et en « assisté », de le laisser se poser tout seul', /se pose tout seul/.test(dit(A, 'Atterrissage trop dur : le train a cédé')) && !/mètres/.test(dit(A, 'Le train avant a cédé : posé sur le nez')), dit(A, 'Atterrissage trop dur : le train a cédé'));
    const juste = [['Une aile a touché le sol', /ailes à plat/], ['Un réacteur a touché le sol', /ailes à plat/], ['Le nez a heurté le sol', /ailes à plat/], ['Le feu a gagné l’aile', /liste d’urgence/], ['Le feu a gagné la cabine', /liste d’urgence/], ['La fumée a envahi le poste de pilotage', /liste d’urgence/], ['L’équipage a manqué d’oxygène', /liste d’urgence/], ['L’avion a percuté le sol', /descendez moins vite/], ['L’avion a percuté le relief', /plus de hauteur/], ['Une aile a touché l’eau', /ras de l’eau/], ['Survitesse : la structure a lâché', /Trop de vitesse/], ['Trop de g : les ailes ont lâché', /geste trop fort/], ['Vous avez percuté un immeuble', /plus de hauteur/]].filter(q => !q[1].test(dit(P, q[0])));
    check('chaque accident a une phrase qui parle de lui', !juste.length, juste.map(q => q[0] + ' : ' + dit(P, q[0])).join(' | '));
  }

  console.log('--- Moteurs éteints : la mise en route ---');
  ['cigale', 'comete'].forEach(avion => {
    const P = partie(libre(avion, { froid: true, depart: { piste: 'nice-04r', sens: '04R' } }), 'assiste'); let t = 0, gestes = 0, dit = 0, bouge = 0;
    const froid = P.moteursEteints(), x = P.a.x, z = P.a.z;
    for (; t < 90 && P.moteursEteints(); t += 1 / 30) {
      P.pas(1 / 30, { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [] }); vide(P);
      if (P.conseil && P.conseil.id === 'froid') dit++;
      const q = P.systemes.suivante(); if (q && Math.floor(t) % 2 === 0 && P.systemes.commande(q.cle, q.valeur) !== false) gestes++;
      bouge = Math.max(bouge, Math.hypot(P.a.x - x, P.a.z - z));
    }
    check(avion + ' : le bandeau dicte chaque geste, les moteurs tournent', froid && !P.moteursEteints() && dit > 0 && gestes >= 1 && gestes <= 12 && bouge < 3, gestes + ' gestes, ' + t.toFixed(0) + ' s');
    for (let i = 0; i < 25 * 30; i++) { P.pas(1 / 30, { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] }); vide(P); }
    check(avion + ' : puis il roule et accélère', P.a.vsol > 20, Math.round(P.a.vsol * 3.6) + ' km/h');
  });
  /* réaliste, gaz à fond à l’instant même où le dernier réacteur est en marche : les moteurs poussent ensemble, l’avion reste sur l’axe */
  ['comete', 'zenith'].forEach(avion => {
    const P = partie(libre(avion, { froid: true, depart: { piste: 'nice-04r', sens: '04R' }, meteo: { vent: { de: 110, force: 4, rafales: 1 } } }), 'realiste'), k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [] };
    const x = P.a.x, z = P.a.z, c = P.a.cap * Math.PI / 180; let t = 0, saut = 0, r = P.a.regime, pire = 0, cap = 0;
    for (; t < 120 && P.moteursEteints(); t += 1 / 60) {
      P.pas(1 / 60, k); vide(P); const q = P.systemes.suivante(); if (q && Math.floor(t) % 2 === 0) P.systemes.commande(q.cle, q.valeur);
      saut = Math.max(saut, Math.abs(P.a.regime - r)); r = P.a.regime;
    }
    k.gaz = 1;
    for (t = 0; t < 60 && P.a.auSol && P.a.vi < P.fiche.vitesses.vr; t += 1 / 60) { P.pas(1 / 60, k); vide(P); pire = Math.max(pire, Math.abs((P.a.x - x) * Math.cos(c) + (P.a.z - z) * Math.sin(c))); cap = Math.max(cap, Math.abs(((P.a.cap - c * 180 / Math.PI) % 360 + 540) % 360 - 180)); }
    check(avion + ', moteurs éteints puis gaz à fond aussitôt : tout droit jusqu’à la rotation', !P.moteursEteints() && P.a.vi >= P.fiche.vitesses.vr && pire < 2 && cap < 1.5, 'écart ' + pire.toFixed(2) + ' m, cap ' + cap.toFixed(2) + '°');
    check(avion + ' : le régime monte sans marche pendant la mise en route (le son le suit)', saut < 0.02 && r > 0.2, 'plus grand saut ' + saut.toFixed(3) + ', ralenti ' + r.toFixed(2));
  });
  /* vol libre, « réaliste » : une finale à la main, que l’on rate exprès, puis que l’on refait de là où elle a commencé (demande du joueur du 29/12/2026) */
  {
    const p = donnees.monde.pistes.find(q => q.id === 'nice-04r'), L = Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z), ux = (p.b.x - p.a.x) / L, uz = (p.b.z - p.a.z) / L, D = 180 / Math.PI, cap = Math.atan2(ux, -uz) * D, tour = d => ((d % 360) + 540) % 360 - 180, borne = (v, a, b) => Math.max(a, Math.min(b, v));
    const vr = GG.sim.vol.AVIONS.comete.vitesses.vref, neuve = arrondi => { const m = libre('comete', { incassable: false, depart: { x: p.a.x - ux * 9000, y: p.a.y + 492, z: p.a.z - uz * 9000, cap, vitesse: vr * 1.4, pente: -3, gaz: 0.35, volets: 0, train: false }, meteo: { vent: { de: 40, force: 2, rafales: 0.5 } } }); ph.reglerVent(m.meteo.vent); return J.partie({ mission: m, reglages: arrondi === undefined ? { assistance: 'realiste' } : { assistance: 'realiste', arrondi }, monde }); };
    const finale = (P, rate) => {
      const dits = [], cartes = []; let touche = null;
      for (let t = 0; t < 200 && P.phase === 'vol' && !(touche && P.a.vsol < 5); t += 1 / 60) {
        const a = P.a, le = (a.x - p.a.x) * ux + (a.z - p.a.z) * uz, e = (a.z - p.a.z) * ux - (a.x - p.a.x) * uz, route = tour(Math.atan2(a.v.x, -a.v.z) * D - cap), k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [] };
        if (a.auSol) { k.freins = 0.5; k.roulis = borne(-a.roulis * 0.1, -0.5, 0.5); }
        else {
          const but = rate && le > -60 ? -14 : -Math.atan2(a.hauteur, Math.max(300 - le, 150)) * D;
          k.tangage = a.hauteur < 14 && !rate ? 0.2 : borne((but - a.pente) * 0.15, -0.8, 0.5); k.roulis = borne((borne(-e * 0.3 - route * 3, -12, 12) - a.roulis) * 0.05, -0.5, 0.5); k.gaz = a.hauteur > (rate ? 1 : 16) ? borne(0.35 + ((le < -2700 ? vr * 1.3 : vr) - a.vi) * 0.05, 0, 1) : 0;
        }
        if (le > -4000) { P.c.train = true; P.c.volets = 1; }
        P.pas(1 / 60, k);
        if (P.conseil && dits[dits.length - 1] !== P.conseil.txt) dits.push(P.conseil.txt);
        while (P.evenements.length) { const q = P.evenements.shift(); if (q.t === 'touche') touche = q; if (q.t === 'passage') cartes.push(q); }
      }
      return { dits, touche, cartes };
    };
    const P = neuve(), r = finale(P), fin = P.passages.filter(q => q.finale);
    check('vol libre en réaliste, la Comète posée à la main : l’aide est là d’office, le toucher est doux', !P.a.casse && P.a._.arrondi === true && !!r.touche && r.touche.vz < 3, r.touche && r.touche.vz.toFixed(1) + ' m/s');
    check('… un collègue rappelle le train, la vitesse, le nez, une chose à la fois', ['Le train', 'Trop vite\u00a0: réduisez les gaz', 'Relevez doucement le nez'].every(x => r.dits.indexOf(x) >= 0) && r.dits.length < 9, r.dits.join(' / '));
    check('… et l’entrée en finale est gardée, une fois, sans rien en dire', fin.length === 1 && !r.cartes.length, fin.length + ' passage, ' + r.cartes.length + ' message');
    const Q = neuve(false); finale(Q, true); const mot = J._consolation(Q), c = Q.choc, enFinale = Q.reprisePossible() && Q.repriseEnFinale();
    check('aide coupée au menu, descente jamais arrêtée : le train cède, la carte dit à quelle vitesse, et ce qu’il tient', Q.a._.arrondi === false && Q.phase === 'accident' && /cédé/.test(Q.cause) && c && c.vz > c.tient && /^Tout le monde est sain et sauf\. Touché à \d+,\d\u00a0m\/s, le train tient jusqu’à \d,\d\. Vers vingt mètres/.test(mot), Q.cause + ' ; ' + mot);
    Q.reprendre(); check('… « Reprendre en finale » rend l’avion en l’air, devant la piste, et l’aide comme on l’avait laissée', enFinale && Q.phase === 'vol' && Q.a.hauteur > 150 && Q.a.hauteur < 450 && !Q.choc && Q.a._.arrondi === false, Math.round(Q.a.hauteur) + ' m');
    Q.arrondir(true); const s = finale(Q); check('… et l’on se pose', !Q.a.casse && !!s.touche && s.touche.vz < 4 && Q.passages.filter(q => q.finale).length === 1, s.touche && s.touche.vz.toFixed(1) + ' m/s');
    /* ce que le collègue ne doit pas dire (relecture du 29/12/2026) */
    const palier = (h, loin, o) => { const m = libre('comete', { incassable: false, depart: { x: p.a.x - ux * loin, y: Math.max(p.a.y, 0) + h, z: p.a.z - uz * loin, cap, vitesse: vr * 1.05, pente: 0, gaz: 0.5, volets: o.volets === undefined ? 1 : o.volets, train: true }, meteo: { vent: { de: 40, force: o.vent || 2, rafales: o.vent ? 3 : 0.5 } } }); ph.reglerVent(m.meteo.vent); return J.partie({ mission: m, reglages: { assistance: 'realiste' }, monde }); };
    const suit = (P, T, but) => { const l = []; for (let t = 0; t < T && P.phase === 'vol' && !P.a.auSol; t += 1 / 60) { const a = P.a, le = (a.x - p.a.x) * ux + (a.z - p.a.z) * uz, e = (a.z - p.a.z) * ux - (a.x - p.a.x) * uz, route = tour(Math.atan2(a.v.x, -a.v.z) * D - cap); P.pas(1 / 60, { tangage: borne((but(a, le) - a.vz) * 0.08 - a.w.x * 1.5, -0.5, 0.5), roulis: borne((borne(-e * 0.3 - route * 3, -12, 12) - a.roulis) * 0.05, -0.5, 0.5), lacet: 0, gaz: borne(0.5 + (vr * 1.05 - a.vi) * 0.05, 0, 1), freins: 0, actions: [] }); vide(P); const c = P.conseil ? P.conseil.txt : ''; if (!l.length || l[l.length - 1][0] !== c) l.push([c, le, a.hauteur]); } return l; };
    const ras = suit(palier(11, 2600, {}), 25, (a, le) => (11 - a.hauteur) * 0.4), tot = ras.filter(x => x[0] === 'Gaz au ralenti' && x[1] < -400);
    check('trop bas, loin de la piste : jamais « Gaz au ralenti », qui ferait tomber l’avion à la mer', !tot.length, ras.map(x => (x[0] || '—') + ' à ' + Math.round(-x[1]) + ' m').join(', '));
    const vol = suit(palier(269, 5000, { volets: 0.5 }), 90, (a, le) => -Math.max(1.5, a.hauteur * 70 / Math.max(300 - le, 200))), fin2 = vol.filter(x => x[0] === 'Relevez doucement le nez');
    check('volets oubliés à mi-course : le mot s’efface près du sol, et laisse la place au nez', vol.some(x => x[0] === 'Les volets') && fin2.length > 0, vol.map(x => (x[0] || '—') + ' ' + Math.round(x[2]) + ' m').join(', '));
    const M = neuve(); M.choc = { vz: 48, tient: 6.1 }; M.cause = 'L’avion a percuté le sol'; const roc = J._consolation(M); check('un avion jeté contre la montagne : ni leçon d’arrondi, ni chiffre de train', !/Touché|relevez/.test(roc), roc);
  }
  /* réaliste, vent de travers, posé à la main en crabe sans jamais toucher au palonnier : le nez revient dans l’axe, l’avion reste sur la piste */
  {
    const p = donnees.monde.pistes.find(q => q.id === 'nice-04r'), L = Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z), ux = (p.b.x - p.a.x) / L, uz = (p.b.z - p.a.z) / L, D = 180 / Math.PI, cap = Math.atan2(ux, -uz) * D, tour = d => ((d % 360) + 540) % 360 - 180, borne = (v, a, b) => Math.max(a, Math.min(b, v));
    [['comete', 120], ['comete', 300], ['zenith', 120], ['zenith', 300]].forEach(([avion, de]) => {
      const vr = GG.sim.vol.AVIONS[avion].vitesses.vref, P = partie(libre(avion, { depart: { x: p.a.x - ux * 700, y: p.a.y + 52, z: p.a.z - uz * 700, cap, vitesse: vr, pente: -3, gaz: 0.35, volets: 1, train: true }, meteo: { vent: { de, force: 5, rafales: 1.6 } } }), 'realiste');
      let t = 0, pose = null, pire = 0, nez = 0, e = 0; P.arrondir(false);          /* c’est le roulage que l’on juge : l’aide à l’arrondi allongerait le vol, et changerait l’endroit du toucher */
      for (; t < 90 && P.phase === 'vol' && (pose === null || P.a.vsol > 10); t += 1 / 60) {
        const a = P.a, k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [] }, route = tour(Math.atan2(a.v.x, -a.v.z) * D - cap); e = (a.z - p.a.z) * ux - (a.x - p.a.x) * uz;
        if (!a.auSol && pose === null) { k.tangage = borne(((a.hauteur > 9 ? -3 : -0.6) - a.pente) * 0.12, -0.4, 0.5); k.roulis = borne((borne(-e * 0.5 - route * 3, -12, 12) - a.roulis) * 0.06, -0.6, 0.6); k.gaz = a.hauteur > 8 ? borne(0.35 + (vr - a.vi) * 0.05, 0, 1) : 0; }
        else { if (pose === null) { pose = e; nez = tour(a.cap - cap); } k.roulis = borne(-a.roulis * 0.1, -0.5, 0.5); k.freins = 0.5; pire = Math.max(pire, Math.abs(e)); }
        P.pas(1 / 60, k); vide(P);
      }
      check(avion + ', vent ' + de + ', posé en crabe sans palonnier : il reste sur la piste et revient sur sa ligne', pose !== null && P.phase === 'vol' && Math.abs(nez) > 6 && pire < 24 && Math.abs(e - pose) < 2, 'nez ' + nez.toFixed(1) + '°, au plus à ' + pire.toFixed(1) + ' m de l’axe, touché à ' + (pose === null ? '—' : pose.toFixed(1)) + ', arrêté à ' + e.toFixed(1) + (P.cause ? ' ; ' + P.cause : ''));
    });
  }

  console.log('--- Les leviers du tableau ---');
  {
    const P = partie(libre('comete', { depart: { piste: 'nice-04r', sens: '04R' } }), 'assiste'), k = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] }; let t = 0;
    for (; t < 18; t += 1 / 30) { P.pas(1 / 30, k); vide(P); }
    const v0 = P.a.vsol; k.gaz = 0; P.pas(1 / 30, k); P.poseInverseurs(true); k.gaz = 0.8;
    for (t = 0; t < 8; t += 1 / 30) { P.pas(1 / 30, k); vide(P); }
    check('inverseurs tirés au tableau, manette avancée : l’assistance ne les rentre pas, l’avion freine', P.c.inverseurs && P.a.vsol < v0 - 5, Math.round(v0 * 3.6) + ' puis ' + Math.round(P.a.vsol * 3.6) + ' km/h');
    P.poseInverseurs(false); P.pas(1 / 30, k); check('et ils se rentrent', !P.c.inverseurs);
  }

  console.log('--- L’écope du Pélican, au doigt sur son levier ---');
  {
    const P = partie(TOUTES.find(m => m.id === 'feu'), 'assiste'), pil = Pilote(P, monde, {}); let t = 0;
    const pas = n => { for (let i = 0; i < n; i++) { P.pas(1 / 60, pil(1 / 60)); vide(P); } };
    for (; t < 200 && P.phase === 'vol' && !(P.a.ecope && P.a.eau > 200); t += 1 / 60) pas(1);
    const e0 = P.a.eau, auto = P.c.ecope; P.poseEcope(false); pas(60); const e1 = P.a.eau, leve = !P.c.ecope && !P.a.ecope; P.poseEcope(true); for (t = 0; t < 12 && P.a.eau < e1 + 60; t += 1 / 60) pas(1);
    check('le levier relevé arrête de remplir, redescendu il reprend', auto === true && leve && e1 - e0 < 30 && P.a.eau > e1 + 60, [e0, e1, P.a.eau].map(Math.round).join(' puis ') + ' L');
    for (t = 0; t < 60 && P.etape && P.etape.type === 'ecoper'; t += 1 / 60) pas(1);
    check('étape suivante : l’automatisme reprend la main', P.phase === 'vol' && P.ecopeMain === null && P.a.eau > 5000, Math.round(P.a.eau) + ' L');
    P.a.eau = P.fiche.eauMax; check('soutes pleines : le levier refuse', P.poseEcope(true) === false && P.ecopeMain === null);
    const bas = y => { const L = partie(libre('pelican', { depart: { x: 6000, y, z: 9000, cap: 90, vitesse: 65, pente: 0, gaz: 0.5, volets: 0, train: false } }), 'assiste'); for (let i = 0; i < 20; i++) { L.pas(1 / 60, { tangage: 0, roulis: 0, lacet: 0, gaz: 0.5, freins: 0, actions: [] }); vide(L); } return L.c.ecope; };
    check('en vol libre, l’écope n’est armée qu’au ras de la mer', bas(450) === false && bas(60) === true);
    const C = partie(libre('cigale', { depart: { piste: 'nice-04r', sens: '04R' } }), 'assiste'); check('… et la Cigale n’a pas d’écope', C.poseEcope(true) === false);
    const k = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.12, freins: 0, actions: [] };
    C.poseParc(true); for (t = 0; t < 4; t += 1 / 60) { C.pas(1 / 60, k); vide(C); } const tenu = C.a.vsol < 0.3 && C.parc; k.gaz = 1; for (t = 0; t < 6; t += 1 / 60) { C.pas(1 / 60, k); vide(C); }
    check('frein de parc : il tient l’avion, puis se desserre quand on met les gaz', tenu && !C.parc && C.a.vsol > 5, Math.round(C.a.vsol * 3.6) + ' km/h');
  }

  console.log('--- Ce qui arrive à un débutant ---');
  {
    const rien = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [] };
    /* jusqu’à l’étape voulue avec le pilote d’essai, puis l’avion est mis où l’on veut */
    const jusque = (id, type, eau) => { const P = partie(mission(id), 'assiste'), pil = Pilote(P, monde, {}); for (let t = 0; t < 400 && !(P.etape && P.etape.type === type && P.enVol > 0 && !P.a.auSol && P.a.flotte === !!eau); t += 1 / 60) { P.pas(1 / 60, pil(1 / 60)); vide(P); } return P; };
    const mets = (P, x, y, z, cap, v) => { const a = P.a, r = cap * Math.PI / 180, vx = Math.sin(r) * v, vz = -Math.cos(r) * v; a.x = x; a.y = y; a.z = z; if (a.v.set) a.v.set(vx, 0, vz); else { a.v.x = vx; a.v.y = 0; a.v.z = vz; } };

    let P = jusque('bercail', 'atterrir'), s = P.piste.s, t = 0, x = s.x + s.ux * 300 - s.uz * 95, z = s.z + s.uz * 300 + s.ux * 95;
    mets(P, x, ph.hauteur(x, z) + P.a.y - P.a.y + 1.6, z, s.cap, 0);
    for (; t < 40 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, rien); vide(P); }
    check('arrêté dans l’herbe, à côté de la piste : le vol se termine et le dit, au lieu d’attendre sans fin', P.phase === 'fini' && P.issue === 'perdu' && /à côté de la piste/.test(P.cause), P.phase + ', ' + P.cause + ' à ' + t.toFixed(0) + ' s');

    /* il remet les gaz pour repartir : la consigne tenait une seconde, puis « Maintenez les freins » dès que l’avion roulait */
    P = jusque('bercail', 'atterrir'); const lus = []; let envol = 0;
    mets(P, x, ph.hauteur(x, z) + 1.6, z, s.cap, 0);
    for (t = 0; t < 60 && P.phase === 'vol' && !envol; t += 1 / 60) { P.pas(1 / 60, Object.assign({}, rien, { gaz: t > 1.5 ? 1 : 0, tangage: P.conseil && /Tirez/.test(P.conseil.txt) ? 0.5 : 0 })); vide(P); const c = P.conseil ? P.conseil.txt : ''; if (t > 1 && c && lus[lus.length - 1] !== c && P.a.auSol) lus.push(c); if (!P.a.auSol && P.a.hauteur > 5) envol = t; }
    check('… et s’il remet les gaz, une seule consigne jusqu’à l’envol : pleins gaz, puis tirer', envol > 0 && lus.length === 2 && /pleins gaz, on redécolle/.test(lus[0]) && /^Tirez doucement/.test(lus[1]), lus.join(' / ') + (envol ? ' ; envolé à ' + envol.toFixed(0) + ' s' : ' ; jamais envolé, ' + P.cause));
    /* les roues à peine levées, « Gaz au ralenti, laissez-la se poser » : qui obéissait retombait dans l’herbe, et finissait dans les arbres au deuxième essai */
    P = jusque('bercail', 'atterrir'); const suite = []; let vole = 0, haut = 0;
    mets(P, x, ph.hauteur(x, z) + 1.6, z, s.cap, 0);
    for (t = 0; t < 90 && P.phase === 'vol' && (!vole || t < vole + 20); t += 1 / 60) {
      const c = P.conseil ? P.conseil.txt : ''; P.pas(1 / 60, Object.assign({}, rien, { gaz: t > 1.5 && !/ralenti|[Rr]éduisez|freins/.test(c) ? 1 : 0, tangage: /Tirez/.test(c) ? 0.4 : /refait un tour/.test(c) ? 0.15 : 0 })); vide(P);
      if (!vole && t > 5 && !P.a.auSol && P.a.hauteur > 0.5) vole = t; if (vole) { haut = Math.max(haut, P.a.hauteur); if (c && suite[suite.length - 1] !== c) suite.push(c); }
    }
    check('… et une fois en l’air, on monte et l’on refait un tour : plus un mot pour se reposer dans l’herbe', vole > 0 && P.phase === 'vol' && haut > 60 && suite.some(c => /refait un tour/.test(c)) && !suite.some(c => /ralenti|laissez-la|freins|[Rr]éduisez|Trop long/.test(c)) && P.cible.type !== 'piste', suite.join(' / ') + ' ; ' + Math.round(haut) + ' m');
    P = jusque('nuit', 'atterrir'); s = P.piste.s; const xl = s.x + s.ux * 900 - s.uz * 95, zl = s.z + s.uz * 900 + s.ux * 95; let ordre = '';
    mets(P, xl, ph.hauteur(xl, zl) + 4, zl, s.cap, 0);
    for (t = 0; t < 40 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, Object.assign({}, rien, { gaz: t > 1.5 ? 1 : 0 })); vide(P); if (P.conseil && /redécolle/.test(P.conseil.txt)) ordre = P.conseil.txt; }
    check('… un avion de ligne, lui, ne repart pas de l’herbe : on ne le lui demande pas, et le vol se termine', P.phase === 'fini' && /à côté de la piste/.test(P.cause) && !ordre && t < 15, P.phase + ', ' + P.cause + ' à ' + t.toFixed(0) + ' s' + (ordre ? ', « ' + ordre + ' »' : ''));

    /* une panne qui voulait qu’on se pose sur la piste : le vol se termine en trois secondes ; « pleins gaz, on redécolle » n’avait pas le temps d’être suivi */
    const vains = [], finis = [];
    ['noir', 'toux'].forEach(id => {
      P = jusque(id, 'atterrir'); for (t = 0; t < 2 && !P.piste; t += 1 / 60) { P.pas(1 / 60, Object.assign({}, rien, { gaz: 0.6 })); vide(P); } if (!P.piste) { vains.push(id + ' : pas de piste'); return; } s = P.piste.s; const xp = s.x + s.ux * 300 - s.uz * 95, zp = s.z + s.uz * 300 + s.ux * 95; mets(P, xp, ph.hauteur(xp, zp) + 1.6, zp, s.cap, 0);
      for (t = 0; t < 30 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, Object.assign({}, rien, { gaz: 0 })); vide(P); const c = P.conseil ? P.conseil.txt : ''; if (/redécolle/.test(c) && !vains.includes(id)) vains.push(id); }
      finis.push(id + ' ' + P.issue + ' à ' + t.toFixed(0) + ' s');
    });
    check('… et dans une mission à panne, où l’on a fini de voler, on ne demande pas de redécoller', !vains.length && finis.every(f => / perdu /.test(f)), finis.join(', ') + (vains.length ? ' ; vains : ' + vains.join(', ') : ''));

    /* moteurs morts, l’avion de ligne plane lentement : le copilote sortait un cran, la consigne de la piste le faisait rentrer, et cela recommençait trente fois par vol */
    const cran = (mort, haut) => { const Q = partie(mission('nuit'), 'assiste'), a = Q.a; let n = 0; GG.sim.vol.replacer(a, { x: -4000, y: haut || 2400, z: 12000, cap: 60, vitesse: 1.32 * a.vs * 1.12, pente: -3, gaz: 0, volets: 0, train: false, assistance: 'assiste' }); Q.enVol = 20; Q.h = 60; Q.c.train = false; if (mort) GG.sim.vol.panne(a, true); Q.evenements.length = 0;
      for (t = 0; t < 25 && Q.phase === 'vol'; t += 1 / 60) { Q.pas(1 / 60, rien); Q.evenements.forEach(e => { if (e.t === 'copilote' && /sort les volets/.test(e.txt)) n++; }); Q.evenements.length = 0; } return n; };
    { const vif = cran(false), mort = cran(true), bas = cran(true, 240); check('avion de ligne lent : le copilote sort les volets ; moteurs morts, seulement près de l’eau', vif > 0 && mort === 0 && bas > 0, vif + ' cran(s) moteurs tournants, ' + mort + ' moteurs morts, ' + bas + ' à 240 m de l’eau'); }

    /* la zone d’eau juste derrière : « Virez à droite », « Virez à gauche », jusqu’à cinquante fois en deux minutes */
    P = jusque('coque', 'amerrir'); { const q = P.etape.d.zone, cote = []; let sur = 0; GG.sim.vol.replacer(P.a, { x: q.x, y: 420, z: q.z + 3200, cap: 180, vitesse: 62, pente: 0, gaz: 0.55, volets: 0, train: false, assistance: 'assiste' }); P.c.train = false;
      for (t = 0; t < 50 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, Object.assign({}, rien, { gaz: 0.55, roulis: 0.16 * Math.sin(t * 1.3) + 0.08 * Math.sin(t * 2.9 + 1) })); vide(P); const c = P.conseil && /^Virez à (droite|gauche), vers la zone/.exec(P.conseil.txt); if (c) { sur += 1 / 60; if (cote[cote.length - 1] !== c[1]) cote.push(c[1]); } }
      check('la zone d’amerrissage juste derrière : un côté où virer, et le bandeau s’y tient', sur > 20 && cote.length <= 2, sur.toFixed(0) + ' s de consigne : ' + cote.join(', ')); }


    /* la petite main montre ce que dit la phrase : rien quand on ne peut pas repartir, « tirez » dès que la phrase le demande */
    { const cmd = { el: { querySelector: () => ({ offsetLeft: 20, offsetTop: 100, offsetWidth: 60, offsetHeight: 180 }) } }, ecran = { l: 956, h: 440, marges: { g: 62, d: 62, h: 0, b: 21 } }, geste = (txt, gaz) => { const g = (J._geste || (() => null))('redecolle', { a: { auSol: true, vi: 20 }, c: { gaz }, fiche: { vitesses: { vr: 70 } }, conseil: { id: 'redecolle', txt } }, cmd, ecran, { inclinaison: true }); return g ? g.id + ' ' + g.sens : 'rien'; };
      const lu = [geste('Vous n’êtes pas sur la piste', 0), geste('Hors piste\u00a0: pleins gaz, on redécolle', 0), geste('Hors piste\u00a0: pleins gaz, on redécolle', 1), geste('Tirez doucement pour monter', 1), geste('Tirez doucement pour monter', 0.6)];
      check('… et la petite main fait le geste de la phrase', lu.join(', ') === 'rien, redecolle haut, rien, redecollebas bas, redecollebas bas', lu.join(', ')); }

    P = jusque('bercail', 'atterrir'); s = P.piste.s; let dit = '';
    mets(P, s.x + s.ux * 150, s.y + 90, s.z + s.uz * 150, s.cap, 42);
    for (t = 0; t < 6 && !dit; t += 1 / 60) { P.pas(1 / 60, Object.assign(rien, { gaz: 0.3 })); vide(P); if (P.conseil && P.conseil.id === 'remise') dit = P.conseil.txt; }
    for (t = 0; t < 1; t += 1 / 60) { P.pas(1 / 60, rien); vide(P); }
    check('trop haut au-dessus de la piste : « on refait un tour », au lieu de piquer vers le bout', /refait un tour/.test(dit) && P.cible.type !== 'piste', dit + ' ; but : ' + P.cible.type);

    P = jusque('feu', 'ecoper', true); dit = ''; x = P.a.eau;
    for (t = 0; t < 150 && P.phase === 'vol' && P.a.eau < 4500; t += 1 / 60) { P.pas(1 / 60, Object.assign(rien, { gaz: P.gazAuto || P.c.gaz > 0.3 && dit ? P.c.gaz : 0 })); vide(P); if (!dit && P.conseil && P.conseil.id === 'gaz-eau') dit = P.conseil.txt; }
    check('posé sur l’eau, manette au ralenti : « Plus de gaz », le copilote aide, les soutes se remplissent', dit === 'Plus de gaz' && P.a.eau >= 4500, dit + ', de ' + Math.round(x) + ' à ' + Math.round(P.a.eau) + ' L en ' + t.toFixed(0) + ' s');

    /* les soutes pleines, l’avion glisse encore : l’étape des feux commence là, son point de passage se note dès qu’il a repris vingt-cinq mètres. Un accident juste après rendait tout à refaire */
    P = partie(mission('feu'), 'assiste'); let pil = Pilote(P, monde, {}), n = 0;
    for (t = 0; t < 400 && !(P.etape.type === 'feux' && P.a.hauteur > 60); t += 1 / 60) { P.pas(1 / 60, pil(1 / 60)); vide(P); } n = P.passages.length;
    for (t = 0; t < 10; t += 1 / 60) { P.pas(1 / 60, pil(1 / 60)); vide(P); } P.assister(false);
    for (t = 0; t < 60 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, { tangage: -1, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] }); vide(P); } P.assister(true);
    const tombe = P.phase === 'accident', repris = P.reprendre();
    check('accident après l’écopage : on reprend en vol, soutes pleines, pas au premier mètre de la mission', n === 2 && tombe && repris && P.etape.type === 'feux' && P.a.eau > 5000 && P.a.hauteur > 20, n + ' passages, ' + P.etape.type + ', ' + Math.round(P.a.eau) + ' L, à ' + Math.round(P.a.hauteur) + ' m');

    /* la descente d’urgence demande 24 m/s : l’avion y frémit, et « Baissez encore le nez » se relayait avec « Parfait » plusieurs fois par vol */
    P = jusque('altitude', 'descendre'); Object.assign(P.a, { survitesse: 0, aerofreins: 1, pente: -12 }); P.c.gaz = 0; n = 0; dit = '';
    for (t = 0; t < 40; t++) { P.a.vz = t % 2 ? -23.6 : -24.4; x = P.U.conseil(P.etape); if (x !== dit) { dit = x; n++; } }
    P.a.vz = -28; x = P.U.conseil(P.etape); check('descente d’urgence : le conseil ne change pas à chaque frémissement ; il félicite quand elle descend assez', n === 1 && /^Baissez encore/.test(dit) && /^Parfait/.test(x), n + ' textes, « ' + dit + ' » puis « ' + x + ' »');

    /* on quitte la piste, et la mission demandera plus tard de s’y poser : elle n’est pas « devant » pour autant. Le copilote sortait le train à cent mètres, en pleine montée, sous l’alarme rouge */
    const faux = []; ph.reglerVent(mission('grandvol').meteo.vent);
    P = J.partie({ mission: mission('grandvol'), reglages: { assistance: 'assiste', inclinaison: true }, monde }); pil = JO.creer(P, monde, { inclinaison: I, profil: 'debutant', graine: 1 });
    for (t = n = 0; t < 100 && P.phase === 'vol'; t += 1 / 60) {
      P.pas(1 / 60, pil(1 / 60)); if (P.alarme === 'train') faux.push('alarme'); if (!P.c.train && !n) n = t;
      while (P.evenements.length) { const e = P.evenements.shift(); if (e.t === 'ciel') ph.reglerVent(e.meteo.vent); if (/sort le train/.test(e.txt || '')) faux.push(e.txt + ' à ' + Math.round(P.a.hauteur) + ' m'); }
    }
    check(nomDe('grandvol') + ' : le train rentré après le décollage le reste, sans alarme', n > 0 && P.a.hauteur > 150 && !faux.length, faux.length ? faux[0] + ', ' + faux.length + ' fois' : 'rentré à ' + n.toFixed(0) + ' s');
    /* le même en « Réaliste », train rentré dès quinze mètres : en montée, « Sortez le train » n’a rien à dire. Le Pélican la faisait sonner sept secondes à chaque départ de Nice */
    const sonne = ['04R', '22L'].map(sens => {
      P = partie(libre('pelican', { depart: { piste: 'nice-04r', sens } }), 'realiste'); const a = P.a, cap0 = a.cap, c = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] }; let s = 0;
      for (t = 0; t < 70 && P.phase === 'vol'; t += 1 / 60) {
        c.actions.length = 0; c.lacet = a.auSol ? Math.max(-1, Math.min(1, (((cap0 - a.cap + 540) % 360) - 180) / 6)) : 0; c.roulis = a.auSol ? 0 : Math.max(-0.5, Math.min(0.5, -a.roulis / 40));
        c.tangage = a.auSol ? (a.vi > P.fiche.vitesses.vr ? 0.5 : 0) : Math.max(-0.5, Math.min(0.5, (11 - a.tangage) / 12)); if (!a.auSol && a.hauteur > 15 && P.c.train) c.actions.push('train');
        P.pas(1 / 60, c); vide(P); if (P.alarme === 'train') s += 1 / 60;
      }
      return a.hauteur > 200 && !P.c.train ? s : 99;
    });
    check('… et le Pélican décolle sans l’alarme « train rentré »', Math.max(...sonne) === 0, sonne.map(s => s.toFixed(1) + ' s').join(', '));
  }

  console.log('--- L’eau devant soi ---');
  /* la flèche mène au repère d’eau : du départ jusqu’à lui et deux kilomètres plus loin, le large est libre à 250 m de chaque côté. Le paquebot au mouillage devant Cannes
     était à vingt mètres de cette ligne, un premier placement de la 5 l’a prouvé */
  [['feu', P => P.eau0], ['coque', P => P.etapes.find(e => e.type === 'amerrir').d.zone]].forEach(([id, ou]) => {
    const P = partie(mission(id), 'assiste'), a = P.a, b = ou(P), L = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, vus = []; let eau = 0;
    for (let s = 0; s <= L + 2000; s += 50) {
      const x = a.x + ux * s, z = a.z + uz * s; if (s % 500 === 0) decor.saute({ a: { x, y: 30, z, cap: Math.atan2(ux, -uz) * 180 / Math.PI, hauteur: 30 } });
      if (monde.distRivage(x, z) > -250) continue;
      eau += 50; const o = decor.obstacle(x, 5, z, 250); if (o) vus.push(o.type + ' à ' + s + ' m');
    }
    check(nomDe(id) + ' : rien sur l’eau où la flèche mène', eau > 3000 && !vus.length, vus.length ? vus[0] : (eau / 1000).toFixed(1).replace('.', ',') + ' km de large');
    if (id === 'feu') check('… et le repère est au nord des trois foyers : on rentre par la plaine, pas par la montagne', P.feux.every(f => f.z > b.z + 700), 'repère z ' + Math.round(b.z) + ', foyers z ' + P.feux.map(f => Math.round(f.z)).join(', '));
  });

  /* la 19 dit « droit sur la piste 22 gauche » : le cap du départ doit couper l’axe loin avant elle. Il le coupait au-dessus de la piste, et un débutant
     s’y mettait trop tard. Le tirage du bloc suivant ne suffit pas à le voir : ce départ-là réussissait encore une fois sur trois */
  {
    const d = mission('medecin').depart, l = monde.pistes.find(p => p.id === 'nice-04r'), R = Math.PI / 180, ux = Math.sin((l.cap + 180) * R), uz = -Math.cos((l.cap + 180) * R);
    const vx = Math.sin(d.cap * R), vz = -Math.cos(d.cap * R), x = d.x - l.b.x, z = d.z - l.b.z, k = -(ux * z - uz * x) / (ux * vz - uz * vx), avant = -(ux * (x + k * vx) + uz * (z + k * vz));
    check(nomDe('medecin') + ' : droit devant, on coupe l’axe de la piste bien avant elle', k > 0 && avant > 5000, (avant / 1000).toFixed(1).replace('.', ',') + ' km avant le seuil');
  }

  console.log('--- Le téléphone en main ---');
  {
    /* En assisté, à l’inclinaison, sans une seule reprise au dernier passage (le vrai joueur, lui, y a droit). Les tirages se suivent, aucun n’est choisi, et l’on s’arrête
       dès que la réponse est sûre. Rouge après un changement du vol ou du relief : « --joueur=debutant --fois=20 » dit si la mission est redevenue trop dure, ou si c’est le tirage. */
    const finis = [], bandeau = { parties: 0, contre: [] }, nom = nomDe, finie = r => r.issue === 'gagne', deuxieme = r => r.etoiles[1];
    const assez = (id, profil, voulus, sur, reussi) => {
      let n = 0, g = 0;
      while (n < voulus && g - n <= sur - voulus) { const v = joue(mission(id), profil, ++g, decor), r = v.r; if (/^(feu|nuit|grandvol)$/.test(id)) { bandeau.parties++; bandeau.contre.push(...v.contre); } if (reussi(r)) n++; if (profil === 'debutant' && finie(r)) finis.push([id, r.etoiles.every(Boolean)]); }
      return { ok: n >= voulus, txt: profil + ' ' + n + ' sur ' + g };
    };
    [['feu', 2, 5], ['coque', 3, 4], ['medecin', 4, 7]].forEach(([id, n, sur]) => { const d = assez(id, 'debutant', n, sur, finie); check(nom(id) + ' : un débutant la finit', d.ok, d.txt); });
    [['nuit', 2, 5], ['grandvol', 2, 5], ['altitude', 2, 6]].forEach(([id, n, sur]) => {
      const d = assez(id, 'debutant', 2, 5, finie), m = assez(id, 'moyen', n, sur, deuxieme);
      check(nom(id) + ' : un débutant la finit, un joueur moyen y prend la deuxième étoile', d.ok && m.ok, d.txt + ', ' + m.txt);
    });
    /* la 17 n’y est pas : un débutant qui la finit la finit aussi bien qu’un autre */
    const durs = finis.filter(v => v[0] !== 'coque'), trois = durs.filter(v => v[1]).length, chacune = ['feu', 'medecin', 'nuit', 'grandvol', 'altitude'].every(id => durs.filter(v => v[0] === id).length > 1);
    check('… et les trois étoiles y restent rares pour un débutant', chacune && trois * 2 < durs.length, trois + ' fois sur ' + durs.length + (chacune ? '' : ', et il ne les finit pas toutes'));
    /* écope au ras de l’eau, anneaux en avion de ligne : jusqu’à dix changements en vingt secondes, sept ou huit par partie, quand deux règles se répondaient */
    check('… et le bandeau ne demande pas de mettre les gaz, puis de les réduire', bandeau.parties > 6 && bandeau.contre.length <= bandeau.parties, bandeau.contre.length + ' fois en ' + bandeau.parties + ' parties' + (bandeau.contre.length ? ' : ' + bandeau.contre.slice(0, 3).join(' ; ') : ''));
  }

  console.log('--- Les mots de l’écran ---');
  {
    /* la montre du bord compte les secondes entières ; la fiche arrondissait, et l’on lisait « moins de 4 min 15 : 4 min 15 » avec son étoile */
    { const P = partie(mission('medecin'), 'assiste'); P.phase = 'fini'; P.issue = 'gagne'; const lu = [254.9, 255.4].map(t => { P.tempsFinal = t; const v = P.objectif({ type: 'temps', valeur: 255 }); return J._montre(t) + ' ' + v.valeur + ' ' + v.ok; }).join(' ; '); check('la fiche de fin et la montre du bord disent le même temps', lu === '4:14 4\u00a0min\u00a014 true ; 4:15 4\u00a0min\u00a015 false', lu); }
    { const P = partie(mission('feu'), 'assiste'); P.cause = 'Posé sur le ventre, train rentré'; const un = J._consolation(P), R = partie(mission('nuit'), 'assiste'); R.cause = P.cause; const deux = J._consolation(R); check('échoué sur la rive en écopant : on parle de hauteur, pas du train ; devant une piste, du train', /ne se pose que sur l’eau/.test(un) && /Sortez le train/.test(deux), un); }
    /* sans phrase prévue pour cette faute-là, la mission répondait par son conseil général : le train venait de casser, on parlait du vent ou du brouillard */
    { const ratees = [], C = UR.conseilEchec, ligne = TOUTES.filter(m => m.conseils && m.avion !== 'pelican' && m.etapes.some(e => e.type === 'atterrir'));
      ligne.forEach(m => ['Atterrissage trop dur : le train a cédé', 'Posé sur le ventre, train rentré'].forEach(cause => { const P = partie(m, 'assiste'); P.cause = cause; const x = J._consolation(P); if (x === m.conseils.defaut && C(m, cause, P) === x) ratees.push(m.id + ' : ' + x); }));
      check('train cassé ou oublié : jamais le conseil général de la mission, qui parle d’autre chose', ligne.length > 8 && !ratees.length, ligne.length + ' missions' + (ratees.length ? ' ; ' + ratees.slice(0, 3).join(' | ') : '')); }
    check('jamais de « Mission 0 » pour une urgence', J._numero({ n: 0, tirage: true }) === 'Urgence surprise' && J._numero({ n: 0, jour: '2026-12-23', tirage: true }) === 'Urgence du jour' && J._numero({ n: 0 }) === 'Urgence surprise' && J._numero({ n: 12 }) === 'Mission 12');
    /* en inclinant, il n’y a pas de manche : chaque consigne du bord se dit avec le téléphone. Une poignée, une manette, elles, se tirent et se poussent */
    const restent = [], ordre = /\b(tirez|poussez|relâchez|lâchez)\b(?! (d’abord )?(la manette|le réchauffage|la sortie|la poignée|les gaz|rien))|\bmanche (à (droite|gauche|fond)|de ce côté)|sur le manche/i;
    let n = 0, droits = 0;
    ['js/sim/avion-jeu.js', 'js/sim/avion-urgences.js', 'js/sim/avion-pilote.js', 'js/sim/avion-systemes.js'].forEach(f => {
      let s = fs.readFileSync(path.join(ROOT, f), 'utf8'); const a = s.indexOf('function motsTel'); if (a > 0) s = s.slice(0, a) + s.slice(s.indexOf('function creerHud'));
      for (const q of s.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) {
        const t = q[1].replace(/\\u00a0/g, '\u00a0').replace(/\\u202f/g, '\u202f'); if (!/ /.test(t) || /[<>{}=]/.test(t) && !/\{[lLiI][el]\}/.test(t)) continue;
        n++; if (ordre.test(t)) droits++; [false, true].forEach(inv => { const d = J._motsTel(inv)(t); if (ordre.test(d) || /téléphone vers (vous|l’avant)( d’abord l|-)/i.test(d)) restent.push(d); });
      }
    });
    check('en inclinant, plus aucun « tirez », « poussez » ou « manche à fond » dans les consignes', n > 900 && droits > 20 && !restent.length, n + ' phrases, ' + droits + ' traduites' + (restent.length ? ' ; restent : ' + restent.slice(0, 4).join(' | ') : ''));
    const faux = []; let poignees = 0;
    for (const q of fs.readFileSync(path.join(ROOT, 'js/sim/avion-systemes.js'), 'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) { const p = q[1]; if (!/\b(tirez|poussez)\b.*(poignée|manette|sortie de secours|réchauffage|robinet|levier)/i.test(p)) continue; poignees++; const d = J._motsTel(false)(p); if (/téléphone/i.test(d)) faux.push(d); }
    check('… mais une poignée se tire toujours à la main', poignees > 2 && !faux.length, poignees + ' consignes' + (faux.length ? ' ; ' + faux.join(' | ') : ''));
  }

  console.log('--- Avion de ligne : gaz réduits pour l’approche, puis oubliés ---');
  {
    /* vingt secondes de virage à douze pour cent de gaz, sous le plan de descente : l’aide baissait le nez pour garder sa vitesse, les volets ne pouvaient pas sortir, et l’avion finissait dans la mer */
    const loin = { id: 'loin', n: 0, avion: 'comete', nom: 'Approche', heure: 12, meteo: { vent: { de: 60, force: 0, rafales: 0 }, nuages: 0, base: 3000, visibilite: 50000 }, etapes: [{ type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'Posez-la' }], objectifs: [], conseils: {} };
    [['comete', 14000, 118], ['zenith', 60000, 120]].forEach(([avion, carburant, vitesse]) => [[0.5, 0], [-0.5, 0.2], [0.5, 0.45], [0, 0]].forEach(([roulis, tangage]) => {
      const P = partie(Object.assign({}, loin, { avion, depart: { x: 5600, y: 320, z: 9000, cap: 90, vitesse, pente: 0, gaz: 0.12, volets: 0, train: false } }), 'assiste'), a = P.a; a.carburant = carburant; P.enVol = 20; let t = 0, bas = 1e9, sortis = 0;
      for (; t < 120 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, { roulis: Math.abs(a.roulis) > 34 ? 0 : roulis, tangage, lacet: 0, gaz: 0.12, freins: 0, actions: [] }); vide(P); bas = Math.min(bas, a.hauteur); if (!sortis && P.c.volets > 0.05) sortis = t; }
      check(avion + ', deux minutes gaz oubliés, ' + (roulis ? 'en virage' : 'tout droit') + (tangage ? ', en tirant' : '') + ' : il tient sa hauteur, et le copilote peut sortir les volets', P.phase === 'vol' && bas > 270 && sortis > 0, 'au plus bas ' + bas.toFixed(0) + ' m, volets à ' + sortis.toFixed(0) + ' s' + (P.cause ? ', ' + P.cause : ''));
    }));
    /* le téléphone tenu un peu trop cabré jusqu’au bout, gaz oubliés : elle montait et retombait en dents de scie, et finissait dans l’eau à un kilomètre du seuil. Elle se pose, ou passe trop haut */
    {
      const vent = { de: 320, force: 9, rafales: 5 }, c = 41.89 * Math.PI / 180, fins = [];
      [[0.75, 0.5], [1.25, 0.4], [1.25, 0.5], [1, 0.3]].forEach(([haut, tire]) => {
        const P = partie(Object.assign({}, loin, { meteo: { vent, nuages: 0, base: 3000, visibilite: 50000 }, depart: { x: 326 - Math.sin(c) * 9000, y: 9300 * Math.tan(3 * Math.PI / 180) * haut + 3, z: 1379 + Math.cos(c) * 9000, cap: 42, vitesse: GG.sim.vol.AVIONS.comete.vitesses.vref * 1.45, pente: 0, gaz: 0, volets: 0, train: false } }), 'assiste'), a = P.a; a.carburant = 16000; P.enVol = 20;
        let t = 0, d = 9000;
        for (; t < 180 && P.phase === 'vol' && P.stat.touche === null && d > -400; t += 1 / 60) {
          const q = P.piste; let roulis = 0; if (q) { d = q.d; roulis = Math.max(-0.7, Math.min(0.7, ((q.s.cap - a.route + 540) % 360 - 180 + Math.max(-30, Math.min(30, -q.cote / 25))) / 20)); }
          P.pas(1 / 60, { roulis, tangage: a.hauteur < 12 && d < 400 ? 0 : tire, lacet: 0, gaz: 0, freins: 0, actions: [] }); vide(P);
        }
        fins.push(P.phase === 'accident' ? P.cause + ' à ' + d.toFixed(0) + ' m' : P.stat.touche !== null ? 'posée' : d < 0 ? 'trop haut' : 'à ' + d.toFixed(0) + ' m');
      });
      check('comete lourde, vent de travers, gaz oubliés et nez tenu trop haut jusqu’au bout : jamais dans la mer', fins.every(f => /^(posée|trop haut)$/.test(f)), fins.join(' ; '));
    }
    /* les autres avions n’en ont pas besoin : lents, volets déjà sortis, ils se passent de ce copilote-là */
    ['cigale', 'mistral', 'pelican'].forEach(avion => {
      const P = partie(Object.assign({}, loin, { avion, depart: { x: 5600, y: 320, z: 9000, cap: 90, vitesse: 50, pente: 0, gaz: 0.12, volets: 0, train: false } }), 'assiste'); let filet = 0; P.enVol = 20;
      for (let t = 0; t < 30 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, { roulis: 0, tangage: 0.2, lacet: 0, gaz: 0.12, freins: 0, actions: [] }); vide(P); if (P.a.hauteur > 60) filet = Math.max(filet, P.filet); }
      check(avion + ' : loin de la piste, la manette reste au joueur', filet < 0.01, 'gaz ajoutés ' + filet.toFixed(2));
    });
    /* au-dessus du plan, le copilote ne touche à rien : c’est là qu’il faut ralentir et descendre */
    const P = partie(Object.assign({}, loin, { depart: { x: -9000, y: 900, z: 9000, cap: 45, vitesse: 110, pente: -3, gaz: 0.12, volets: 0, train: false } }), 'assiste'); let filet = 0, haut = 0; P.enVol = 20;
    for (let t = 0; t < 15 && P.phase === 'vol'; t += 1 / 60) { P.pas(1 / 60, { roulis: 0, tangage: 0, lacet: 0, gaz: 0.12, freins: 0, actions: [] }); vide(P); if (P.ils.pente < 0) { haut = 1; filet = Math.max(filet, P.filet); } }
    check('… et trop haut, il laisse les gaz réduits', !haut || filet < 0.01, 'gaz ajoutés ' + filet.toFixed(2));
  }

  console.log('--- Une colline devant ---');
  ['pelican', 'cigale', 'comete'].forEach(avion => {
    const v = { pelican: 58, cigale: 50, comete: 130 }[avion], P = partie(libre(avion, { depart: { x: -19000 + (avion === 'comete' ? 3000 : 0), y: 120, z: 17045, cap: 290, vitesse: v, pente: 0, gaz: 0.6, volets: 0, train: false } }), 'assiste'); let t = 0, dit = 0, alarme = 0, txts = [];
    for (; t < 90 && P.phase === 'vol'; t += 1 / 30) { P.pas(1 / 30, { tangage: 0, roulis: 0, lacet: 0, gaz: 0.6, freins: 0, actions: [] }); vide(P); if (P.conseil && P.conseil.id === 'relief') { if (!dit) dit = t; if (txts.indexOf(P.conseil.txt) < 0) txts.push(P.conseil.txt); } if (P.alarme === 'terrain' && !alarme) alarme = t; }
    check(avion + ' : le conseil vient bien avant l’alarme', dit > 0 && (!alarme || alarme - dit > 4) && txts.length <= 3, 'conseil ' + dit.toFixed(0) + ' s, alarme ' + (alarme ? alarme.toFixed(0) + ' s' : 'jamais') + ' : ' + txts.join(' / '));
  });

  console.log('--- L’avion de ligne sans moteur ---');
  /* le bandeau le menait sur la pente d’un petit planeur, et le copilote sortait le train et les volets trop tard : il arrivait dix fois trop haut, et le joueur moyen perdait presque toujours */
  ['comete', 'zenith'].forEach(avion => {
    let gagne = 0, n = 0; const causes = [];
    [3, 4].forEach(niveau => { for (let graine = 1; graine <= 4; graine++) { const m = UR.tirage({ niveau, graine, avion, sensation: 'planeur' }), v = joue(m, 'moyen', 1, decor); n++; if (v.r.issue === 'gagne') gagne++; else causes.push('niveau ' + niveau + ' tirage ' + graine + ' : ' + (v.P.cause || v.r.issue)); } });
    check(avion + ' : ' + n + ' missions en plané, un joueur moyen en gagne au moins sept', n === 8 && gagne >= 7, gagne + ' sur ' + n + (causes.length ? ' ; ' + causes.join(', ') : ''));
  });

  console.log('--- Des mains au hasard ---');
  ['assiste', 'realiste'].forEach(mode => {
    let mal = 0, accidents = 0;
    TOUTES.forEach(m => {
      let s = m.n * 77; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const P = partie(m, mode), k = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] };
      for (let t = 0, suite = 0; t < 180 && P.phase !== 'fini'; t += 1 / 30) {
        if ((suite -= 1 / 30) < 0) { suite = 0.3 + r() * 3; k.tangage = r() < 0.3 ? 0 : r() * 2 - 1; k.roulis = r() < 0.3 ? 0 : r() * 2 - 1; k.lacet = r() < 0.8 ? 0 : r() * 2 - 1; k.gaz = r() < 0.7 ? 1 : r(); if (P.systemes && r() < 0.35) { const l = P.systemes.cles(), c = l[Math.floor(r() * l.length)]; P.systemes.commande(c.cle, r() < 0.5 ? undefined : r()); } if (P.pilote && r() < 0.12) { P.montrer(); } if (r() < 0.25) k.actions.push(['volets+', 'volets-', 'train', 'action', 'aerofreins', 'inverseurs'][Math.floor(r() * 6)]); }
        P.pas(1 / 30, k); k.actions.length = 0; vide(P);
        if (![P.a.x, P.a.y, P.a.z, P.a.vi, P.a.cap, P.a.roulis, P.score].every(isFinite)) { mal++; break; }
        if (P.phase === 'accident') { accidents++; P.reprendre(); }
      }
      P.resultat();
    });
    check(TOUTES.length + ' missions, commandes et tableau de bord au hasard, mode ' + mode + ' : le calcul tient', mal === 0, accidents + ' accidents en ' + TOUTES.length * 3 + ' minutes');
  });
}
console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nToutes les missions se finissent. (' + ((Date.now() - T0) / 1000).toFixed(0) + ' s)');
process.exit(failures ? 1 : 0);
})().catch(e => { console.log(e.stack || e); process.exit(1); });
