/*
 * Corniche, la partie : ce que js/sim/voiture-jeu.js calcule sans image ni son. Les missions jouées dans la VRAIE partie (circulation, aides, retour sur la
 * route compris), les croisements, les cyclistes doublés, les rochers contournés, la voiture remise sur la route, la balade et ses cartes postales, le fantôme.
 * Les vingt-six au complet : node tests/outils/joue-partie.js tout enfant assiste auto
 *
 *   node tests/test_voiture_jeu.js
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
let failures = 0;
function check(nom, ok, extra) {
  if (ok) console.log('  OK  ' + nom);
  else { failures++; console.log('  FAIL ' + nom + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 700) : '')); }
}
const range = {};
global.localStorage = { getItem: k => (k in range ? range[k] : null), setItem: (k, v) => { range[k] = String(v); }, removeItem: k => { delete range[k]; } };
const JP = require('./outils/joue-partie.js'), r = JP.route(), VJ = global.GG.sim.voitureJeu, C = global.GG.sim.conduite, dt = 1 / 60;
const par = {}; JP.MISSIONS.forEach(m => { par[m.id] = m; });
const rien = { direction: 0, gaz: 0, freins: 0, freinMain: 0 };

/* ============ la mission 1, trois conducteurs ============ */
console.log('--- La première mission ---');
[['moyen', false, 'gaz et frein'], ['debutant', false, 'un débutant'], ['enfant', true, 'un enfant qui ne fait que tourner']].forEach(([profil, auto, nom]) => {
  const x = JP.joue(par.cles, { profil, autoGaz: auto, graine: 4 });
  check('« Les clés », ' + nom + ' : du premier coup, sans choc ni remise en route', x.P.fini === 'gagne' && x.P.chocs === 0 && x.P.remises === 0 && x.b.etoiles[0] && x.b.etoiles[1], [x.P.fini, x.P.chocs, x.P.remises, x.b.etoiles]);
});

/* ============ avec du monde ============ */
console.log('--- Avec du monde ---');
let m2 = JP.joue(par.marche, { profil: 'moyen', graine: 1 });
check('« Jour de marché » dans la circulation : menée au bout', m2.P.fini === 'gagne' && m2.P.remises === 0, [m2.P.fini, m2.P.remises, Math.round(m2.t)]);
check('jamais une personne parmi les obstacles', m2.personnes === 0 && m2.pris > 500, [m2.personnes, m2.pris]);
/* le cycliste de la mission compte comme les autres : le guide laisse la place, l’étoile du mètre se gagne en conduisant bien */
const metre = b => b.details.find(d => /cycliste/.test(d.txt));
[['enfant', true], ['debutant', false], ['moyen', false]].forEach(([profil, auto]) => {
  const x = JP.joue(par.marche, { profil, autoGaz: auto, graine: 2 }), a = x.P.g.acteurs.find(q => q.role === 'cycliste');
  check('le cycliste du marché, ' + profil + ' en « Assistée » : à ' + (a.passe ? a.ecart.toFixed(2) + ' m' : 'rester derrière'), x.P.fini === 'gagne' && a.passe && a.ecart >= 0.95 && metre(x.b).ok, [x.P.fini, a.passe, a.ecart, metre(x.b)]);
});
let m3 = JP.joue(par.orage, { profil: 'enfant', autoGaz: true, graine: 5 });
check('« Orage » : les rochers se contournent, même en ne faisant que tourner', m3.P.fini === 'gagne' && m3.P.chocs === 0, [m3.P.fini, m3.P.chocs, Math.round(m3.t)]);
check('en ville, moins de voitures quand on court contre la montre', VJ.plafond(par.bateau) < VJ.plafond(par.marche) && VJ.plafond(par.regularite) < 12);

/* ============ § 5.6 : remettre sur la route, sans reproche ============ */
console.log('--- Remettre sur la route ---');
function partie(m, o) { const P = VJ.partie(Object.assign({ route: r, mission: m, voiture: m.voiture, reglages: { niveau: 'assiste' }, graine: 2, trafic: false }, o || {})); P.partir(); return P; }
function tourne(P, s, k) { const l = []; for (let t = 0; t < s; t += dt) { P.pas(dt, k || rien); P.evenements.forEach(e => l.push(e.t + (e.cause ? ':' + e.cause : ''))); P.evenements.length = 0; } return l; }
let P = partie(par.cles); for (let t = 0; t < 14; t += dt) { P.pas(dt, { direction: 0, gaz: 0.7, freins: 0 }); if (P.q > 60) break; }
let q0 = P.q; const s = P.g.parcours.lire(q0, r.nouveau());
C.replacer(P.v, { x: s.x + s.tz * 60, y: s.y - 3, z: s.z - s.tx * 60, cap: s.cap, q: q0, vitesse: 3 });
let l = tourne(P, 5);
check('loin de la route : reposée en moins de quatre secondes, dans sa voie, le nez devant', l.indexOf('remis:loin') >= 0 && P.v.surRoute && Math.abs(P.q - q0) < 40 && Math.abs(((P.v.cap - P.g.parcours.lire(P.q, r.nouveau()).cap) % 360 + 540) % 360 - 180) < 15, [l, P.q, q0]);
P.replacer('joueur'); l = tourne(P, 1.5); check('« Remettre sur la route » : fondu, moins d’une seconde et demie', l.indexOf('remis:joueur') >= 0 && P.voile === 0 && !P.remise, [l, P.voile]);
P = partie(par.cles); l = tourne(P, 12); check('à l’arrêt, pied levé : on ne touche à rien', l.indexOf('remis:coince') < 0 && P.remises === 0, l);

/* en gaz automatique, le nez dans un mur : le pied n’est pas sur les gaz, le jeu doit quand même s’en apercevoir (sinon la voiture y reste pour toujours) */
P = partie(par.cles, { reglages: { niveau: 'assiste', autoGaz: true } }); tourne(P, 9);
const vraisMurs = P.milieu.contacts, bloc = () => { const p = P.g.parcours.lire(P.q + 5, r.nouveau()); return p; }; let mur = null;
P.milieu.contacts = function (x, z, y, rayon, liste) { if (!mur) return vraisMurs.apply(P.milieu, arguments); const o = liste[0] || (liste[0] = {}); Object.assign(o, { ax: mur.x - mur.tz * 6, az: mur.z + mur.tx * 6, bx: mur.x + mur.tz * 6, bz: mur.z - mur.tx * 6, bas: mur.y - 2, haut: mur.y + 4, nx: -mur.tx, nz: -mur.tz, type: 'mur' }); return 1; };
mur = bloc(); q0 = P.q; l = tourne(P, 20);
check('gaz automatique, bloquée contre un mur : on la remet au bout de quelques secondes', l.indexOf('remis:coince') >= 0, [l.slice(0, 6), P.q - q0, P.v.vitesse]);

/* ============ le volant se sent, même « Assisté » ============ */
console.log('--- Le volant ---');
function deporte(dir) { const Q = partie(par.cles), e = { direction: 0, gaz: 0.7, freins: 0 }; tourne(Q, 3, e); e.direction = dir; const d0 = Q.g.d; tourne(Q, 2, e); return Q.g.d - d0; }
/* 0,2 : quatorze degrés de main ; 0,3 : dix-huit ; 0,5 : vingt-six. Avant le guide « à la main légère », 0,3 ne donnait que trente centimètres, et 0,5 presque cinq mètres d’un coup */
const e0 = deporte(0), e2 = deporte(0.2) - e0, e3 = deporte(0.3) - e0, e5 = deporte(0.5) - e0, eg = deporte(-0.2) - e0, em = deporte(-0.3) - e0;
check('un petit coup de volant déplace la voiture dans sa voie, sans l’en sortir', e2 > 0.4 && e2 < 1.2 && eg < -0.4 && eg > -1.2, [e0, e2, eg]);
check('un geste plus franc la déplace davantage, sans la jeter hors de la route', e3 > e2 + 0.2 && e3 < 2 && em < eg - 0.2 && em > -2 && e5 > e3, [e2, e3, e5, eg, em]);

/* ============ « Je ne fais que tourner » ne fait pas perdre la mission à elle seule ============ */
console.log('--- Pédales automatiques ---');
let x3 = JP.joue(par.cousin, { profil: 'enfant', autoGaz: true, graine: 5 }); check('« Le cousin devant » : elle garde ses distances', x3.P.fini === 'gagne' && x3.b.etoiles[1], [x3.P.fini, x3.b.etoiles, Math.round(x3.t)]);
x3 = JP.joue(par.reserve, { profil: 'enfant', autoGaz: true, graine: 3 }); check('« Le voyant est allumé » : elle laisse filer, et arrive à la pompe', x3.P.fini === 'gagne', [x3.P.fini, x3.P.v.carburant, Math.round(x3.t)]);
/* au slalom, un plongeon : elle revient face à la porte à passer, à quatre mètres au moins du bord */
P = partie(par.cones); tourne(P, 5); const Zq = P.g.zone; P.replacer('eau'); tourne(P, 1.5);
{ const ex = P.v.x - Zq.x, ez = P.v.z - Zq.z, u = ex * Zq.sx + ez * Zq.sz, w = -ex * Zq.sz + ez * Zq.sx, c = P.g.cible, cap = Math.atan2(c.x - P.v.x, P.v.z - c.z) * 180 / Math.PI;
  check('au slalom, remise face à la porte suivante, loin du bord', Math.abs(u) <= Zq.long / 2 - 3.5 && Math.abs(w) <= Zq.large / 2 - 3.5 && Math.abs(((P.v.cap - cap) % 360 + 540) % 360 - 180) < 12, [u, w, P.v.cap, cap]); }

/* ============ la balade ============ */
console.log('--- La balade ---');
const lieux = r.index.lieux, belle = r.lieu('bv-justice');
const balade = { libre: true, id: 'libre', nom: 'Balade', lieu: 'Èze', voiture: 'farandole', depart: { lieu: 'col-eze' }, heure: 15, trafic: 0.3, objectifs: [], etapes: [], montre: [] };
P = partie(balade, { lieux: lieux });
check('on part de la rue du lieu choisi, sur la route', P.libre && P.v.surRoute && P.fil && P.fil.long > 300, P.fil && P.fil.long);
const pil = require('./outils/pilote-voiture.js'); let k = { direction: 0, gaz: 0.5, freins: 0 };
for (let t = 0; t < 60; t += dt) { const S = P.fil.lire(Math.min(P.fil.long, P.q + 9), r.nouveau()), w = P.fil.voie(P.q, 0).d, a = Math.atan2(S.x - S.tz * w - P.v.x, -(S.z + S.tx * w - P.v.z)) * 180 / Math.PI; k.direction = Math.max(-1, Math.min(1, (((a - P.v.cap) % 360 + 540) % 360 - 180) / 22)); k.gaz = P.v.vitesse < 9 ? 0.6 : 0; P.pas(dt, k); P.evenements.length = 0; }
check('la route continue devant soi, et le carnet compte les rues', P.v.distance > 300 && P.v.surRoute && P.resultat().vus.l.length >= 2, [P.v.distance, P.resultat().vus.l.length]);
C.replacer(P.v, { x: belle.x, y: belle.y, z: belle.z, cap: belle.cap, q: 0, vitesse: 0 }); l = tourne(P, 2, { direction: 0, gaz: 0, freins: 1 });
check('s’arrêter devant la vue : une carte postale', l.indexOf('carte') >= 0 && P.cartes.length === 1, [l, P.cartes]);

/* une balade ne finit jamais dans une rue fermée : la route annoncée continue toujours, depuis chaque lieu ; et qui s’y engage exprès repart dans l’autre sens */
const genent = [];
const partout = lieux.map(q => {
  const Q = partie(Object.assign({}, balade, { depart: { lieu: q.id } }), { lieux }).fil, S = r.nouveau(), l = [];
  for (let m = 4; m < Q.long - 4; m += 2) {                                          // le milieu de la voie, et ce qu’il y a autour
    Q.lire(m, S); const w = Q.voie(m, 0).d, x = S.x - S.tz * w, z = S.z + S.tx * w, n = r.contacts(x, z, S.y, 1.2, l);
    for (let i = 0; i < n; i++) { const o = l[i], dx = o.bx - o.ax, dz = o.bz - o.az, h = Math.max(0, Math.min(1, ((x - o.ax) * dx + (z - o.az) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(o.ax + dx * h - x, o.az + dz * h - z) < 0.85) genent.push([q.id, Math.round(m), o.type]); }
  }
  return [q.id, Q.mur, Math.round(Q.long)];
});
check('de tous les lieux, la route proposée continue sur trois kilomètres', partout.length > 40 && partout.every(q => !q[1] && q[2] >= 3000), partout.filter(q => q[1] || q[2] < 3000));
check('… et sa voie est libre d’un bout à l’autre : ni voiture garée, ni mur, ni poteau', genent.length === 0, genent.slice(0, 5));
function conduit(P, s, o) {                                                          // suit la route annoncée ; pédales au conducteur, ou à la voiture
  const S = r.nouveau(), k2 = { direction: 0, gaz: 0, freins: 0, freinMain: 0 }, l = []; let km = 0, plusCourt = 1e9;
  for (let t = 0; t < s && !(o && o.jusque && o.jusque(P)); t += dt) {
    const Q = P.fil, v = P.v; Q.lire(Math.min(Q.long, P.q + 5 + v.vitesse * 0.75), S); const w = Q.voie(Math.min(Q.long, P.q + 5), 0).d, a = Math.atan2(S.x - S.tz * w - v.x, -(S.z + S.tx * w - v.z)) * 180 / Math.PI;
    k2.direction = Math.max(-1, Math.min(1, (((a - v.cap) % 360 + 540) % 360 - 180) / 26)); k2.gaz = o && o.auto ? 0 : v.vitesse < Math.min(9, P.limite || 9) ? 0.5 : 0; km += Math.abs(v.vitesse) * dt; if (t > 3) plusCourt = Math.min(plusCourt, Q.long - P.q);
    P.pas(dt, k2); P.evenements.forEach(e => l.push(e.t + (e.cause ? ':' + e.cause : ''))); P.evenements.length = 0;
  }
  return { l, km, plusCourt };
}
[['col-eze', true], ['port-nice', false]].forEach(([lieu, auto]) => {
  const Q = partie(Object.assign({}, balade, { voiture: 'pitchoun', depart: { lieu } }), { voiture: 'pitchoun', lieux, reglages: { niveau: 'assiste', autoGaz: auto } }), x = conduit(Q, 150, { auto });
  check('balade depuis ' + lieu + (auto ? ', sans toucher aux pédales' : '') + ' : jamais bloqué, toujours de la route devant', Q.remises === 0 && x.km > 900 && x.plusCourt > 600, [Q.remises, Math.round(x.km), Math.round(x.plusCourt), x.l.filter(e => /remis|impasse/.test(e))]);
});
const fermee = r.fermees().find(q => { const c = q.t * 2 + (q.u > 5 ? 0 : 1); return r.troncon(q.t).long > 60 && r.permis(c) && !r.vivant(c); });
[true, false].forEach(auto => {
  const T3 = r.troncon(fermee.t), bout = fermee.u > 5, u = bout ? fermee.u - 50 : fermee.u + 50, S = r.lire(fermee.t, u, r.nouveau()), cap = bout ? S.cap : S.cap + 180;
  const Q = partie(Object.assign({}, balade, { voiture: 'pitchoun', depart: { t: fermee.t, u } }), { voiture: 'pitchoun', lieux, reglages: { niveau: 'assiste', autoGaz: auto } });
  Q.reposer({ x: S.x, y: S.y, z: S.z, cap, q: 0 }); Q.fil = null; const dedans = partie(Object.assign({}, balade, { depart: { t: fermee.t, u } }), { lieux });
  check('rue fermée (' + (T3.rue || 'sans nom') + ') : on n’en part que par le côté ouvert', !dedans.fil.mur, dedans.fil.mur);
  Q.fil = r.parcours([fermee.t * 2 + (bout ? 0 : 1)], u); Q.fil.mur = true; Q.fil.depuis = 0;
  const x = conduit(Q, 30, { auto, jusque: P2 => P2.remises > 0 }), y = conduit(Q, 40, { auto });
  check('… engagé dedans' + (auto ? ', sans pédales' : '') + ' : prévenu, arrêté avant la barrière, et reparti dans l’autre sens', x.l.indexOf('impasse') >= 0 && x.l.indexOf('remis:impasse') > x.l.indexOf('impasse') && Q.chocs === 0 && Q.remises === 1 && y.km > 150 && !Q.fil.mur, [x.l.filter(e => /remis|impasse|choc/.test(e)), Q.chocs, Q.remises, Math.round(y.km)]);
});

/* ============ dans la pente, sans toucher à rien ============ */
console.log('--- À l’arrêt dans la pente ---');
[['normal', 'manuelle'], ['normal', 'auto'], ['realiste', 'manuelle'], ['realiste', 'auto']].forEach(([niveau, boite]) => {
  const Q = partie(par.sprint, { reglages: { niveau, boite } }), x0 = Q.v.x, z0 = Q.v.z; tourne(Q, 12);
  const calme = Math.hypot(Q.v.x - x0, Q.v.z - z0); tourne(Q, 2.5, { direction: 0, gaz: 0.8, freins: 0 });
  check(niveau + ', boîte ' + boite + ' : elle attend son conducteur, puis part', calme < 0.3 && Q.v.vitesse > 4, [calme, Q.v.vitesse]);
});
/* « Je ne fais que tourner » : la voiture garde les pédales sur la route, et les rend pour se garer */
let G2 = partie(par.creneau, { reglages: { niveau: 'assiste', autoGaz: true } }); tourne(G2, 0.5);
check('se garer : les pédales reviennent au conducteur', G2.regl.autoGaz === false);
G2 = partie(par.cles, { reglages: { niveau: 'assiste', autoGaz: true } }); tourne(G2, 0.5);
check('… et la voiture les garde sur la route', G2.regl.autoGaz === true);

/* ============ le fantôme ============ */
console.log('--- Le fantôme ---');
const F = VJ.fantome;
check('seulement là où la route est fermée et le temps compté', JP.MISSIONS.filter(F.vaut).every(m => m.ferme) && F.vaut(par.sprint) && F.vaut(par.dixsept) && !F.vaut(par.bateau) && !F.vaut(par.lune) && !F.vaut(par.cles), JP.MISSIONS.filter(F.vaut).map(m => m.id));
let T = null, tf = 0, pts = []; const sp = JP.joue(par.sprint, { profil: 'moyen', graine: 3, chaque: (P2, d) => { if (!T) { if (Math.abs(P2.v.vitesse) <= 0.4) return; T = F.traceur(); } tf += d; T.note(tf, P2.v, P2.q); if (Math.abs(tf % 5) < d) pts.push([tf, P2.v.x, P2.v.y, P2.v.z, P2.q, P2.v.cap]); } });
const f = T.fin(tf, 'girelle'), L = F.lecteur(f); let pire = 0, pireC = 0, pireE = 0;
pts.forEach(q => { L.maj(q[0], { x: 0, y: 0, z: 0 }, dt); pire = Math.max(pire, Math.hypot(L.auto.x - q[1], L.auto.y - q[2], L.auto.z - q[3])); pireC = Math.max(pireC, Math.abs(((L.auto.cap - q[5]) % 360 + 540) % 360 - 180)); pireE = Math.max(pireE, Math.abs(L.ecart(q[0], q[4]))); });
check('le passage relu colle au vrai à 60 cm, 3° et un dixième de seconde près', sp.P.fini === 'gagne' && pts.length > 10 && pire < 0.6 && pireC < 3 && pireE < 0.1, [pire, pireC, pireE, pts.length]);
check('un passage tient en ' + Math.round(f.s.length / 1024) + ' Ko', f.s.length < 30000);
check('on garde le meilleur', F.garde('sprint', f) && !F.garde('sprint', Object.assign({}, f, { t: f.t + 1 })) && F.garde('sprint', Object.assign({}, f, { t: f.t - 1 })) && F.lit('sprint').t === f.t - 1 && F.lit('cles') === null);

/* ============ un tournant manqué, puis on recommence ============ */
console.log('--- Un tournant manqué, puis on recommence ---');
const CM = require('./outils/conducteur-missions.js'), I = global.GG.sim.inclinaison || require(path.join(ROOT, 'js/sim/inclinaison.js')), loin = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/* on conduit jusqu’à `q`, on se retrouve dans une rue voisine, à contre-itinéraire : « Nouvel itinéraire » */
function manque(M, q, apres) {
  const o = { route: r, mission: M, voiture: M.voiture, reglages: { niveau: 'assiste' }, graine: 2, trafic: false }, P = VJ.partie(o), f2 = CM.conduis({ partie: P, mission: M, route: r, profil: 'moyen', graine: 2, niveau: 'assiste', inclinaison: I }), Q0 = P.g.parcours, codes = {}, s = r.nouveau();
  let garde = null, ok = false, t = 0;
  Q0.codes.forEach(c => { codes[c >> 1] = 1; }); P.partir();
  for (; t < 300 && P.q < q; t += dt) { P.pas(dt, f2(dt)); P.evenements.length = 0; }
  garde = P.g.passage();
  for (let q2 = P.q + apres; q2 < Q0.long - 150 && !ok; q2 += 40) {
    const c = Q0.lire(q2, r.nouveau()); let pose = null;
    for (let k = 0; k < r.stats().troncons && !pose; k++) {
      if (codes[k]) continue; const T2 = r.troncon(k); if (!T2 || T2.long < 60 || !r.permis(k * 2)) continue;
      r.lire(k, T2.long / 2, s); if (Math.hypot(s.x - c.x, s.z - c.z) < 90 && Math.abs(s.y - c.y) < 15 && Q0.proche(s.x, s.z, s.y, r.nouveau(), {}).dist > 18) pose = { x: s.x, y: s.y, z: s.z, cap: s.cap, q: 0, vitesse: 4 };
    }
    if (!pose) continue; C.replacer(P.v, pose);
    for (let u = 0; u < 12 && !ok; u += dt) { P.pas(dt, { direction: 0, gaz: 0.35, freins: 0 }); P.evenements.forEach(e => { if (e.t === 'replanifie') ok = true; }); P.evenements.length = 0; }
  }
  return { o, P, Q0, garde, ok };
}
{
  const x = manque(par.marche, 90, 300), P = x.P, ici = { x: P.v.x, z: P.v.z };
  check('un nouvel itinéraire part de la voiture, celui de la mission reste à part', x.ok && P.g.parcours !== x.Q0 && P.g.origine === x.Q0 && P.g.parcours.proche(ici.x, ici.z, P.v.y, r.nouveau(), {}).dist < 25, x.ok);
  const n = VJ.partie(Object.assign({}, x.o, { graine: 7, parcours: P.g.origine }));
  check('« Recommencer » repart du vrai départ', loin(n.depart, P.depart) < 1 && n.g.parcours.long === x.Q0.long, [loin(n.depart, P.depart), n.g.parcours.long, x.Q0.long]);
  const e2 = P.g.emporter(P.v), coupe = VJ.partie(Object.assign({}, x.o, { graine: 5, reprise: JSON.parse(JSON.stringify(e2)) }));
  check('l’image s’est coupée après le détour : on reprend où l’on était', loin(coupe.depart, ici) < 30, [loin(coupe.depart, ici), e2 && e2.q]);
  const g2 = P.g.passage(), p2 = P.g.reprendre(P.v);
  check('« Dernier passage » ramène au dernier passage', g2 && loin(p2, g2) < 15 && P.g.parcours === x.Q0, [g2 && loin(p2, g2), g2 && g2.etape]);
  /* l’image se coupe derrière le cycliste, puis après l’avoir doublé : il est devant, puis il est passé, et l’étoile du mètre reste gagnée */
  let suit = null, passe = null; const lit = Q => Q.g.bilan().details.find(d => /cycliste/.test(d.txt)).valeur;
  JP.joue(par.marche, { profil: 'enfant', autoGaz: true, graine: 1, chaque: Q => {      // le guide laisse toujours le mètre : la suite n’en dépend pas
    const a = Q.g.acteurs.find(y => y.role === 'cycliste'); if (!a) return;
    if (!suit && !a.passe && a.v > 2 && a.q - Q.q < 30 && a.q - Q.q > 6) suit = { r: Q.g.emporter(Q.v), q: Q.q };
    if (!passe && a.passe && Q.q > a.q + 40) passe = { r: Q.g.emporter(Q.v), lu: lit(Q) };
  } });
  const repart = c => { const Q = VJ.partie({ route: r, mission: par.marche, voiture: 'pitchoun', reglages: { niveau: 'assiste' }, graine: 1, trafic: false, reprise: JSON.parse(JSON.stringify(c.r)) }), ev = []; Q.partir(); for (let u = 0; u < 3; u += dt) { Q.pas(dt, { direction: 0, gaz: 0, freins: 1, freinMain: 0 }); Q.evenements.forEach(e => ev.push(e.t)); Q.evenements.length = 0; } return { Q, ev, a: Q.g.acteurs.find(y => y.role === 'cycliste') }; };
  const s1 = suit && repart(suit), s2 = passe && repart(passe);
  check('l’image s’est coupée derrière le cycliste : il est toujours devant', s1 && s1.a.actif && !s1.a.passe && s1.a.q > s1.Q.q + 10 && s1.ev.indexOf('serre') < 0, s1 && [s1.a.q, s1.Q.q, s1.a.passe, s1.ev]);
  check('… et après l’avoir doublé : l’étoile du mètre est gardée (' + (s2 && lit(s2.Q)) + ')', s2 && lit(s2.Q) === passe.lu && s2.ev.indexOf('serre') < 0 && s2.Q.g.compteurs.propres === 1 && !s2.Q.g.compteurs.sales, s2 && [lit(s2.Q), passe.lu, s2.ev]);
  const no = manque(par.noces, 250, 60), file = no.P.g.acteurs.filter(a => a.role === 'convoi');
  check('le cortège des mariés ne se dédouble pas', no.ok && file.length === par.noces.etapes.find(e => e.type === 'convoi').nombre, [no.ok, file.length]);
}

/* ============ au rendez-vous ============ */
console.log('--- Au rendez-vous ---');
{
  /* quelqu’un attend sur le trottoir : il monte (le taxi), ou il regarde partir ses cageots (le marché) ; chaque réplique ne se dit qu’une fois, et le client ne parle qu’une fois à bord */
  const suis = (M, fin) => {
    const R = { radios: [], arret: 0, apres: 0, chaussee: 0, vus: {}, monte: -1 };
    R.x = JP.joue(M, { profil: 'moyen', graine: 3, chaque(P) {
      if (fin && P.temps > fin) { P.fini = P.fini || 'arret'; return; }
      const e = M.etapes[P.g.etape], l = P.c.pietons.filter(p => p.actif && p.fixe && !p.efface), pres = l.filter(p => loin(p, P.v) < 12).length;
      P.evenements.forEach(v => { if (v.t === 'radio') R.radios.push([+P.temps.toFixed(1), v.txt]); if (v.t === 'embarque' && R.monte < 0) { R.monte = P.temps; R.arret = R.pres; } });
      R.pres = pres; if (R.monte >= 0 && P.temps > R.monte + 1.5 && P.temps < R.monte + 2.5) R.apres = Math.max(R.apres, pres);
      if (e && e.type === 'livrer' && P.g.cible && pres) R.vus[Math.round(P.g.cible.q)] = 1;
      l.forEach(p => { const s = r.proche(p.x, p.z, p.y, r.nouveau(), {}); if (Math.abs(s.d) < (s.d < 0 ? s.lg : s.ld) - 0.05) R.chaussee++; });
    } });
    return R;
  };
  const taxi = suis(par.taxi, 45), mot = par.taxi.etapes[0].dit, dits = taxi.radios.filter(q => q[1] === mot);
  check('le client du taxi attend sur le trottoir, puis il monte', taxi.monte > 2 && taxi.arret === 1 && taxi.apres === 0 && taxi.chaussee === 0, [taxi.monte, taxi.arret, taxi.apres, taxi.chaussee]);
  check('il ne parle qu’une fois à bord, et qu’une seule fois', dits.length === 1 && dits[0][0] >= taxi.monte - 0.1, taxi.radios);
  const marche = suis(par.marche, 40);
  check('le primeur, lui, reste devant ses cageots', marche.monte > 2 && marche.arret === 1 && marche.apres === 1 && marche.chaussee === 0, [marche.monte, marche.arret, marche.apres, marche.chaussee]);
  const pain = suis(par.boulanger);
  check('cinq portes, quelqu’un devant chacune', pain.x.P.fini === 'gagne' && Object.keys(pain.vus).length === 5 && pain.chaussee === 0, [pain.x.P.fini, pain.vus, pain.chaussee]);
}

/* ============ croiser quelqu’un, gaz à fond ============ */
console.log('--- Croiser quelqu’un ---');
/* La vidéo d’un joueur, le 24 décembre : le doigt au fond du « Gaz », un cycliste arrive en face, de son côté, et la voiture tombe de 44 à 4 km/h. L’aide prenait pour un obstacle celui
   que l’on ne fait que croiser. Ici, tous les 5 % de la route du marché : la voiture est lancée quatre secondes et demie, puis quelqu’un naît en face, à 95 m */
function croise(M0, f, genre, niveau, graine) {
  const M = Object.assign({}, M0, { trafic: 0, pietons: 0, decor: null }), Q0 = VJ.partie({ route: r, mission: M, voiture: M.voiture, reglages: { niveau }, graine }), Q = Q0.g.parcours, S1 = r.nouveau(), S2 = r.nouveau(), q = f * Q.long, plein = { direction: 0, gaz: 1, freins: 0 };
  const x = { f, jeu: 99, freine: 0, urgence: 0, v0: 0, vmin: 999, efface: false, touche: false, passe: false }; let V = null, i = 0, vu = -9;
  if (q + 260 > Q.long) return null;
  Q0.partir(); Q.lire(q, S1); const w = Q.voie(q, 0).d; Q0.reposer({ x: S1.x - S1.tz * w, y: S1.y, z: S1.z + S1.tx * w, cap: S1.cap, q });
  for (let t = 0; t < 4.5; t += dt) Q0.pas(dt, plein);
  while (i < Q.codes.length && Q.bornes[i + 1] <= Q0.q + 95) i++;
  const c0 = Q.codes[i]; if (c0 === undefined || !Q0.c._voies.arcs[c0 ^ 1]) return null;
  V = Q0.c._naitre(genre, c0 ^ 1, r.troncon(c0 >> 1).long - (Q0.q + 95 - Q.bornes[i])); if (!V) return null; V.fondu = 1; Q0.evenements.length = 0;
  for (let t = 0; t < 14; t += dt) {
    Q0.pas(dt, plein); const v = Q0.v; Q.lire(Q0.q, S1); const av = (V.x - v.x) * S1.tx + (V.z - v.z) * S1.tz; Q.lire(Math.min(Q.long, Q0.q + Math.max(0, av)), S2); const ec = (V.x - S2.x) * -S2.tz + (V.z - S2.z) * S2.tx;
    if (Math.abs(ec) > 9 || !V.actif && av > 12) return null;                          // il a tourné dans une autre rue
    if (Q0.evenements.some(e => e.t === 'choc' || e.t === 'accrochage')) x.touche = true; Q0.evenements.length = 0; if (av > 1 && (V.efface || !V.actif)) x.efface = true;
    if (av < 60 && av > -5) { x.v0 = x.v0 || v.vitesse * 3.6; x.vmin = Math.min(x.vmin, v.vitesse * 3.6); const D = Q0.regl.devant; if (D && D.id === V.id && D.genre !== 'pieton') { vu = t; if (v.aides.ralentit || v.aides.urgence) x.freine += dt; } if (v.aides.urgence && t - vu < 0.45) x.urgence += dt; if (Math.abs(av) < 2.2) x.jeu = Math.min(x.jeu, Q0.d - ec - V.large / 2 - Q0.c._joueur.large / 2); }
    if (av < -6) { x.passe = true; break; }
  }
  return x;
}
function croisements(genre, niveau) { const l = []; for (let f = 0.03, g = 3; f < 0.97; f += 0.05) { const x = croise(par.marche, f, genre, niveau, g++); if (x) l.push(x); } return l; }
const dis = l => l.map(x => [x.f.toFixed(2), Math.round(x.v0) + ' > ' + Math.round(x.vmin) + ' km/h', 'freine ' + x.freine.toFixed(1), 'jeu ' + x.jeu.toFixed(2)]);
{
  const velos = croisements('velo', 'assiste'), net = velos.filter(x => x.freine < 0.1 && x.urgence < 0.05);
  check('un cycliste en face : la voiture ne freine pas pour lui (' + net.length + ' fois sur ' + velos.length + ')', velos.length >= 8 && velos.length - net.length <= 1, dis(velos.filter(x => net.indexOf(x) < 0)));
  check('… elle ne s’arrête jamais, et lui ne disparaît pas', velos.every(x => x.passe && !x.efface && (x.vmin > 25 || x.freine < 0.5)), dis(velos.filter(x => !x.passe || x.efface || x.vmin <= 25 && x.freine >= 0.5)));
  check('… elle lui laisse sa place : ' + Math.min(...velos.map(x => x.jeu)).toFixed(2) + ' m au plus près', velos.every(x => x.jeu > 0.3 && !x.touche), dis(velos.filter(x => x.jeu <= 0.3 || x.touche)));
  const autos = croisements('compacte', 'assiste'), sec = autos.filter(x => x.urgence > 0.05);
  check('une auto en face : presque jamais un coup de frein (' + sec.length + ' sur ' + autos.length + ')', autos.length >= 8 && sec.length <= 2 && autos.filter(x => x.touche).length <= 1, dis(autos.filter(x => x.urgence > 0.05 || x.touche)));
  const reel = croisements('velo', 'realiste');
  check('en « Réaliste », l’aide ne freine pas non plus pour celui que l’on croise', reel.length >= 5 && reel.every(x => x.urgence < 0.05 || x.jeu < 0.4), dis(reel.filter(x => x.urgence >= 0.05)));
}

/* Nez à nez dans une rue étroite, gaz à fond, puis à gauche face à un cycliste : la règle du croisement ne doit rien coûter à ceux qui sont vraiment devant nous.
   L’aide regardait si les deux corps allaient se toucher ; à l’arrêt ils ne se touchent jamais : elle remettait les gaz, freinait, remettait les gaz… trente fois par seconde */
function lance(M0, f, genre, niveau, v0, loin, lat) {
  const M = Object.assign({}, M0, { trafic: 0, decor: null, acteurs: undefined }), Q0 = VJ.partie({ route: r, mission: M, voiture: M.voiture, reglages: { niveau }, graine: 4, densite: 0, pietons: 0, cyclistes: 0 }), Q = Q0.g.parcours, S1 = r.nouveau(), q = f * Q.long; let i = 0;
  Q0.partir(); Q.lire(q, S1); const w = lat ? -Math.max(1.1, S1.lg / 2) : Q.voie(q, 0).d, ou = { x: S1.x - S1.tz * w, y: S1.y, z: S1.z + S1.tx * w, cap: S1.cap, q, vitesse: v0 / 3.6 };
  Q0.reposer(ou); GG.sim.conduite.replacer(Q0.v, ou); Q0.pas(dt, { direction: 0, gaz: 1, freins: 0 });
  while (i < Q.codes.length && Q.bornes[i + 1] <= Q0.q + loin) i++;
  if (!Q0.c._voies.arcs[Q.codes[i] ^ 1]) return null;                                // une rue à sens unique
  const V = Q0.c._naitre(genre, Q.codes[i] ^ 1, r.troncon(Q.codes[i] >> 1).long - (Q0.q + loin - Q.bornes[i])); if (!V) return null; V.fondu = 1; Q0.evenements.length = 0; return { P: Q0, Q, V, q };
}
{
  const l = [['goutte', 0.030], ['reserve', 0.030], ['bateau', 0.690]].map(([id, f]) => {
    const x = lance(par[id], f, 'compacte', 'assiste', 30, 85), P = x.P; let t = 0, n = 0, sens = 0;
    for (; t < 45 && P.q < x.q + 120; t += dt) { P.pas(dt, { direction: 0, gaz: 1, freins: 0 }); P.evenements.length = 0; const s = P.ordres.freins > 0.3 ? -1 : P.ordres.gaz > 0.15 ? 1 : sens; if (Math.abs(P.v.vitesse) < 1.4 && s !== sens) n++; sens = s; }
    return { id, t: Math.round(t), n };
  });
  check('nez à nez dans une rue étroite, gaz à fond : pas d’hésitation, et l’on finit par passer (' + l.map(x => x.id + ' ' + x.t + ' s').join(', ') + ')', l.every(x => x.t < 42 && x.n < 25), l);
}
{
  const l = [0.03, 0.11, 0.19, 0.27, 0.35, 0.43, 0.51, 0.59, 0.67, 0.75, 0.83].map(f => lance(par.marche, f, 'velo', 'normal', 50, 85, true)).filter(Boolean).map(x => {
    const P = x.P, v = P.v, S1 = r.nouveau(), S2 = r.nouveau(), S3 = r.nouveau(); let av = 99;
    for (let t = 0; t < 14; t += dt) {                                              // le joueur roule à gauche, sur la ligne du cycliste
      x.Q.lire(P.q, S1); av = (x.V.x - v.x) * S1.tx + (x.V.z - v.z) * S1.tz; if (x.V.efface || !x.V.actif) return 'effacé à ' + Math.round(v.vitesse * 3.6) + ' km/h'; if (av < 1) return 'passé';
      if (v.vitesse < 0.5 && t > 1) return av < 14 ? 'arrêtée' : 'ailleurs'; x.Q.lire(Math.min(x.Q.long, P.q + av), S2);
      const ec = (x.V.x - S2.x) * -S2.tz + (x.V.z - S2.z) * S2.tx, W = Math.max(4, v.vitesse), c = v.cap * Math.PI / 180; x.Q.lire(P.q + W * 0.25 + 0.6, S3);
      const k = S3.courbure - (4 * (P.d - Math.max(ec, 1 - S1.lg)) - 3.6 * W * (Math.sin(c) * S1.tz + Math.cos(c) * S1.tx)) / (W * W);
      P.pas(dt, { direction: Math.max(-1, Math.min(1, Math.atan(P.fiche.empattement * k) * (1 + W * W / 900) / GG.sim.conduite.braquageMax(v, 'normal'))), gaz: 1, freins: 0 }); P.evenements.length = 0;
    }
    return 'ailleurs';
  }).filter(x => x !== 'ailleurs'), bon = l.filter(x => x === 'arrêtée').length;
  check('à gauche, droit sur un cycliste, gaz à fond : la voiture s’arrête devant lui (' + bon + ' fois sur ' + l.length + ')', l.length >= 6 && bon >= l.length - 2, l);
}

/* ============ nez à nez dans une rue trop étroite pour deux ============ */
console.log('--- Nez à nez ---');
/* Le doigt au fond du « Gaz », une auto en face, la rue fait moins de 4,3 m. L’aide arrête la voiture AVANT de toucher, l’autre recule, et l’on repart : si l’on vient au contact,
   celui d’en face ne peut plus reculer et la partie se fige. La voiture est lancée quatre secondes, puis l’auto naît à 60 m */
function nezANez(M0, f, niveau, graine) {
  const M = Object.assign({}, M0, { trafic: 0, pietons: 0, decor: null }), P = VJ.partie({ route: r, mission: M, voiture: M.voiture, reglages: { niveau }, graine }), Q = P.g.parcours, S1 = r.nouveau(), q = f * Q.long, plein = { direction: 0, gaz: 1, freins: 0 };
  const x = { f, passe: 0, secours: 0, remis: 0, large: 0 }; let i = 0;
  if (q + 260 > Q.long) return null;
  P.partir(); Q.lire(q, S1); const w = Q.voie(q, 0).d; P.reposer({ x: S1.x - S1.tz * w, y: S1.y, z: S1.z + S1.tx * w, cap: S1.cap, q });
  for (let t = 0; t < 4; t += dt) P.pas(dt, plein);
  for (let a = 16; a <= 38; a += 4) { Q.lire(Math.min(Q.long, P.q + a), S1); x.large = Math.max(x.large, S1.lg + S1.ld); } if (x.large > 4.3) return null;
  while (i < Q.codes.length && Q.bornes[i + 1] <= P.q + 60) i++;
  const c0 = Q.codes[i]; if (c0 === undefined || !P.c._voies.arcs[c0 ^ 1]) return null;
  const V = P.c._naitre('compacte', c0 ^ 1, r.troncon(c0 >> 1).long - (P.q + 60 - Q.bornes[i])); if (!V) return null; V.fondu = 1; P.evenements.length = 0;
  for (let t = 0; t < 60; t += dt) {
    P.pas(dt, plein); P.evenements.forEach(e => { if (e.t === 'secours') x.secours++; if (e.t === 'remis') x.remis++; }); P.evenements.length = 0; Q.lire(P.q, S1);
    if (!V.actif || (V.x - P.v.x) * S1.tx + (V.z - P.v.z) * S1.tz < -4) { x.passe = t; break; }
  }
  return x;
}
{
  const l = []; for (let f = 0.02, g = 3; f < 0.97; f += 0.01) { const x = nezANez(par.marche, f, 'assiste', g++); if (x) l.push(x); }
  const mal = l.filter(x => !x.passe || x.passe > 40 || x.remis), dit = x => [x.f.toFixed(2), x.large.toFixed(1) + ' m', x.passe ? 'passé en ' + x.passe.toFixed(0) + ' s' : 'jamais passé', 'secours ' + x.secours, 'remis ' + x.remis];
  check('gaz à fond, une auto en face dans une rue étroite : on finit toujours par passer, sans être remis sur la route (' + (l.length - mal.length) + ' fois sur ' + l.length + ')', l.length >= 6 && !mal.length, mal.map(dit));
}

/* ============ gaz à fond en « Assisté » : la route seule ============ */
console.log('--- Gaz à fond, la route seule ---');
/* Deux virages qui s’opposent à moins de quatre mètres (le carrefour en baïonnette de « Jour de marché », q = 1 674 m) et la sortie d’une épingle (« La montagne rend le courant », 6 800 m) : la voiture
   arrivait à l’allure du virage seul, n’avait pas le temps de retourner ses roues, et finissait dans la glissière ou sur le trottoir d’en face. Le volant est celui d’un conducteur moyen */
{
  const CM = require('./outils/conducteur-missions.js'), I = require('../js/sim/inclinaison.js');
  const passe = (id, q0, q1, graine) => {
    const M = Object.assign({}, par[id], { trafic: 0, pietons: 0 }), P = VJ.partie({ route: r, mission: M, voiture: M.voiture, reglages: { niveau: 'assiste' }, graine }), f = CM.conduis({ partie: P, mission: M, route: r, profil: 'moyen', graine, niveau: 'assiste', inclinaison: I }), Q = P.g.parcours, S1 = r.nouveau(), x = { id, graine, chocs: 0, dehors: 0 };
    P.partir(); Q.lire(q0, S1); const w = Q.voie(q0, 0).d, ou = { x: S1.x - S1.tz * w, y: S1.y, z: S1.z + S1.tx * w, cap: S1.cap, q: q0, vitesse: 8 }; P.reposer(ou); C.replacer(P.v, ou);
    for (let t = 0; t < 60 && P.q < q1; t += dt) {
      const k = f(dt); k.gaz = 1; k.freins = 0; k.arriere = false; k.freinMain = 0; P.pas(dt, k);
      P.evenements.forEach(e => { if (e.t === 'choc') x.chocs++; }); P.evenements.length = 0; if (!P.v.surRoute) x.dehors += dt;
    }
    x.dehors = Math.round(x.dehors * 10) / 10; x.q = Math.round(P.q); return x;
  };
  const l = [1, 2, 3, 4, 5].map(g => passe('marche', 1600, 1710, g)).concat([1, 2, 3].map(g => passe('goutte', 6740, 6860, g)));
  check('un carrefour en baïonnette et une épingle, gaz tenu : ni choc ni sortie de route (' + l.length + ' passages)', l.every(x => x.chocs === 0 && x.dehors < 0.5 && x.q >= (x.id === 'marche' ? 1700 : 6850)), l);
}

/* ============ ce que disent les compteurs ============ */
console.log('--- Les compteurs disent vrai ---');
{
  const P = VJ.partie({ route: r, mission: par.taxi, voiture: 'nacre', reglages: { niveau: 'normal' }, graine: 2 }); P.partir(); for (let i = 0; i < 30; i++) P.pas(dt, rien);
  const A = P.g.compteurs, avant = A.respTot; P.c.evenements.push({ t: 'rouge', id: 1 }); P.pas(dt, rien);
  check('un feu grillé se paie sur le respect de la route', A.respTot - avant > 10, [avant, A.respTot]);
  const S0 = JP.MISSIONS.find(m => m.etapes.some(e => e.type === 'chrono' && !e.moyenne && (e.controles || []).length)), l = [];
  JP.joue(S0, { profil: 'bon', graine: 1, chaque: Q => { Q.evenements.forEach(e => { if (e.t === 'controle') l.push(e); }); if (l.length) Q.fini = Q.fini || 'arret'; } });
  check('« ' + S0.nom + ' », un passage sans moyenne imposée : pas d’écart inventé', l.length > 0 && l[0].ecart === undefined && l[0].temps > 1, l[0]);
}

console.log('\nTemps d’une image de calcul : ' + JP.msParImage().toFixed(3) + ' ms');
console.log(failures ? failures + ' échec(s)' : 'Tout est bon.');
process.exit(failures ? 1 : 0);
