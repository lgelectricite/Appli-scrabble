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
[['enfant', true], ['debutant', false], ['moyen', false]].forEach(([profil, auto]) => {
  const x = JP.joue(par.marche, { profil, autoGaz: auto, graine: 2 }), a = x.P.g.acteurs.find(q => q.role === 'cycliste');
  check('le cycliste du marché, ' + profil + ' en « Assistée » : à ' + (a.passe ? a.ecart.toFixed(2) + ' m' : 'rester derrière'), x.P.fini === 'gagne' && a.passe && a.ecart >= 0.95 && x.b.details[1].ok, [x.P.fini, a.passe, a.ecart, x.b.details[1]]);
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

console.log('\nTemps d’une image de calcul : ' + JP.msParImage().toFixed(3) + ' ms');
console.log(failures ? failures + ' échec(s)' : 'Tout est bon.');
process.exit(failures ? 1 : 0);
