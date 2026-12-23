/*
 * Ciel d’Azur : les quinze missions volées de bout en bout, sur le vrai relief, par un pilote automatique qui n’a que les commandes
 * du joueur (tests/outils/pilote-avion.js). Rien n’est dessiné : une mission se joue en une demi-seconde.
 *
 * Puis la vie d’une partie : l’accident et sa reprise au dernier passage, la sortie de la région, et des mains au hasard sur les
 * commandes, qui ne doivent jamais faire dérailler le calcul.
 *
 *   node tests/test_avion_missions.js [identifiant…] [--detail]
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), D = path.join(ROOT, 'data', 'cote-azur');
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
require(ROOT + '/js/games/registry.js');
const O = require(ROOT + '/js/sim/outils.js');
require(ROOT + '/js/sim/avion-vol.js');
const W = require(ROOT + '/js/sim/monde.js'), J = require(ROOT + '/js/sim/avion-jeu.js'), Pilote = require('./outils/pilote-avion.js');
const mod = require(ROOT + '/js/games/avion.js');

let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n + (e ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); } }

const donnees = { monde: JSON.parse(fs.readFileSync(path.join(D, 'monde.json'), 'utf8')) };
['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'].forEach(n => { const b = fs.readFileSync(path.join(D, n + '.bin')); donnees[n] = O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); });
const ph = W.physique(donnees);
const monde = { hauteur: ph.hauteur, sol: ph.sol, vent: ph.vent, distRivage: ph.distRivage, pistes: donnees.monde.pistes, zone: ph.zone };

function vole(m, o) {
  o = o || {};
  ph.reglerVent(m.meteo.vent);
  const P = J.partie({ mission: m, reglages: { assistance: o.assistance || 'assiste' }, monde });
  const pil = Pilote(P, monde, o), dt = 1 / 60, journal = [];
  let t = 0, reprises = 0;
  while (P.phase !== 'fini' && t < (o.max || 900)) {
    P.pas(dt, pil(dt)); t += dt;
    while (P.evenements.length) { const e = P.evenements.shift(); journal.push([+t.toFixed(1), e]); if (o.detail) console.log('   ', t.toFixed(1), JSON.stringify(e, (k, v) => k === 'q' ? undefined : v)); }
    if (o.trace && Math.floor(t / o.trace) !== Math.floor((t - dt) / o.trace)) { const a = P.a; console.log('      ' + t.toFixed(0), P.etape && P.etape.type, 'x', a.x.toFixed(0), 'z', a.z.toFixed(0), 'h', a.hauteur.toFixed(0), 'y', a.y.toFixed(0), 'vi', a.vi.toFixed(0), 'cap', a.cap.toFixed(0), 'pente', a.pente.toFixed(1), 'roul', a.roulis.toFixed(0), 'gaz', a.gaz.toFixed(2), 'eau', a.eau.toFixed(0), P.cible.on ? P.cible.type + ' ' + P.cible.dist.toFixed(0) : '-', P.piste ? 'd ' + P.piste.d.toFixed(0) + ' c ' + P.piste.cote.toFixed(0) + ' H ' + P.piste.haut.toFixed(0) : '', P.conseil ? P.conseil.txt : '', P.alarme || ''); }
    if (P.phase === 'accident') { if (++reprises > (o.reprises || 0)) break; P.reprendre(); }
  }
  return { P, t, journal, r: P.resultat(), reprises };
}
module.exports = { vole, monde, ph, donnees, J, Pilote, mod };
if (require.main !== module) return;

const args = process.argv.slice(2), detail = args.includes('--detail'), trace = (args.find(a => a.startsWith('--trace=')) || '').split('=')[1], ids = args.filter(a => !a.startsWith('--'));
const T0 = Date.now();
console.log('--- Les quinze missions, pilote automatique, mode assisté ---');
mod.MISSIONS.filter(m => !ids.length || ids.includes(m.id)).forEach(m => {
  const v = vole(m, { detail, trace: +trace || 0 }), r = v.r;
  check(m.n + '. ' + m.nom + ' : finie, trois étoiles', r.issue === 'gagne' && r.etoiles.every(Boolean),
    (v.P.cause ? v.P.cause + ' (étape ' + (v.P.i + 1) + ') ; ' : '') + r.issue + ', ' + Math.round(r.temps) + ' s, ' + r.score + ' points ; ' + r.details.slice(1).map(d => d.txt + ' : ' + d.valeur + (d.ok ? '' : ' (NON)')).join(' ; '));
});

if (!ids.length) {
  const mission = id => mod.MISSIONS.find(m => m.id === id), partie = (m, assistance) => { ph.reglerVent(m.meteo.vent); return J.partie({ mission: m, reglages: { assistance }, monde }); };
  const vide = P => { const l = P.evenements.map(e => e.t + (e.ou ? ':' + e.ou : '')); P.evenements.length = 0; return l; };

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

  console.log('--- Des mains au hasard ---');
  ['assiste', 'realiste'].forEach(mode => {
    let mal = 0, accidents = 0;
    mod.MISSIONS.forEach(m => {
      let s = m.n * 77; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const P = partie(m, mode), k = { tangage: 0, roulis: 0, lacet: 0, gaz: 1, freins: 0, actions: [] };
      for (let t = 0, suite = 0; t < 180 && P.phase !== 'fini'; t += 1 / 30) {
        if ((suite -= 1 / 30) < 0) { suite = 0.3 + r() * 3; k.tangage = r() < 0.3 ? 0 : r() * 2 - 1; k.roulis = r() < 0.3 ? 0 : r() * 2 - 1; k.lacet = r() < 0.8 ? 0 : r() * 2 - 1; k.gaz = r() < 0.7 ? 1 : r(); if (r() < 0.25) k.actions.push(['volets+', 'volets-', 'train', 'action', 'aerofreins', 'inverseurs'][Math.floor(r() * 6)]); }
        P.pas(1 / 30, k); k.actions.length = 0; vide(P);
        if (![P.a.x, P.a.y, P.a.z, P.a.vi, P.a.cap, P.a.roulis, P.score].every(isFinite)) { mal++; break; }
        if (P.phase === 'accident') { accidents++; P.reprendre(); }
      }
      P.resultat();
    });
    check('quinze missions, commandes au hasard, mode ' + mode + ' : le calcul tient', mal === 0, accidents + ' accidents en 45 minutes');
  });
}
console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nToutes les missions se finissent. (' + ((Date.now() - T0) / 1000).toFixed(0) + ' s)');
process.exit(failures ? 1 : 0);
