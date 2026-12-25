/*
 * Les vrais sons de « Corniche » (js/sim/sons.js), sans navigateur : un Web Audio de papier (tests/outils/faux-audio.js) note tout ce que le jeu
 * demande. Le contrat des paquets et le repli sur les sons calculés ; des vitesses justes ; des boucles en phase, même après dix minutes de
 * conduite ; la pédale ; le contact ; les variantes ; rien de créé en régime établi ; la mémoire rendue ; l’avion laissé tranquille ; et les
 * paquets livrés dans data/corniche/voitures/, un par un. Ce que l’on ENTEND se mesure ailleurs : tests/browser/test_sim_sons.js.
 *
 *   node tests/test_sim_sons.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const RACINE = path.join(__dirname, '..'), VOITURES = path.join(RACINE, 'data/corniche/voitures');
let rates = 0;
function check(nom, ok, detail) {
  if (ok) console.log('  OK  ' + nom);
  else { rates++; console.log('  FAIL ' + nom + (detail !== undefined ? ' -> ' + JSON.stringify(detail).slice(0, 600) : '')); }
}

/* le temps du téléphone, tenu par l’essai : l’horloge, et les minuteurs de plus de cinq secondes */
const minuteur = setTimeout, efface = clearTimeout, maintenant = Date.now;
let longs = [], ajout = 0;
global.setTimeout = function (f, ms, ...x) { if (!(ms >= 5000)) return minuteur(f, ms, ...x); const m = { f, x, a: Date.now() + ms }; longs.push(m); return m; };
global.clearTimeout = m => { const i = longs.indexOf(m); if (i >= 0) longs.splice(i, 1); else if (m && !m.f) efface(m); };
Date.now = () => maintenant() + ajout;
function passe(ms) { ajout += ms; longs.filter(m => m.a <= Date.now()).forEach(m => { longs.splice(longs.indexOf(m), 1); m.f(...m.x); }); }
const attends = ms => new Promise(ok => minuteur(ok, ms));

const A = require('./outils/faux-audio.js').poser();
require('../js/sim/outils.js'); require('../js/sim/sons.js'); require('../js/sim/voiture-conduite.js');
const S = global.GG.sim.sons, FICHES = global.GG.sim.conduite.VOITURES;
if (!S.vrais) { console.log('  FAIL js/sim/sons.js ne sait pas jouer d’enregistrements (GG.sim.sons.vrais)'); process.exit(1); }

/* ---------- des paquets d’essai : des sons quelconques, mais aux longueurs justes ---------- */
const FE = 24000;
function boucle(tr, cycles) {
  const d = new Int16Array(Math.round(cycles * 120 * FE / tr));
  for (let i = 0; i < d.length; i++) d[i] = 9000 * Math.sin(i * 0.7) + (i * 7919) % 4000;
  return d;
}
function coup(ms, fe) { const d = new Int16Array(Math.round(ms * fe / 1000)); for (let i = 0; i < d.length; i++) d[i] = 20000 * Math.exp(-i / 90) * Math.cos(i * 1.3); return d; }
/* une petite voiture : six boucles en charge, deux pied levé, tous ses bruits */
function paquet(o) {
  o = Object.assign({ charge: [820, 1200, 1900, 2900, 4300, 5900], leve: [1800, 3600], ralenti: 820, maxi: 6400 }, o);
  const p = { meta: { v: 1, fe: FE, moteur: { genre: 'explosion', ralenti: o.ralenti, maxi: o.maxi, charge: [], leve: [] }, bruits: {} } };
  function pose(liste, regimes, lettre, gain) {
    regimes.forEach((tr, i) => {
      const s = lettre + tr, cycles = 5 + i, d = p[s] = boucle(tr, cycles);
      liste.push({ s, cycles, tr: +(cycles * 120 * FE / d.length).toFixed(3), gain: +(gain * (1 + 0.4 * i)).toFixed(3) });
    });
  }
  pose(p.meta.moteur.charge, o.charge, 'c', 0.4); pose(p.meta.moteur.leve, o.leve, 'l', 0.2);
  p.dem = coup(2000, FE); p.arr = coup(700, FE);
  ['tic1', 'tic2', 'tic3', 'tac1', 'tac2', 'pousse', 'revient'].forEach(n => { p[n] = coup(60, 32000); });
  const clic = (s, gain) => ({ s, fe: 32000, gain });
  p.meta.bruits = {
    demarrage: [{ s: 'dem', gain: 0.5, lance: 1, prise: 1.5, fondu: 0.3 }], arret: [{ s: 'arr', gain: 0.4 }], clignotant: [clic('tic1', 1), clic('tic2', 0.9), clic('tic3', 1.1)],
    'clignotant-fin': [clic('tac1', 1), clic('tac2', 1)], comodo: [clic('pousse', 0.6)], 'comodo-fin': [clic('revient', 0.6)]
  };
  return p;
}
const GIRELLE = { charge: [900, 1500, 2600, 4200, 6400], leve: [1900, 4200], ralenti: 900, maxi: 7800 };
function electrique() {
  return { meta: { v: 1, fe: FE, moteur: { genre: 'electrique', ralenti: 0, maxi: 16000, charge: [{ s: 'siffle', tr: 6200, gain: 0.5 }], souffle: [{ s: 'air', gain: 0.4, v: 14 }] }, bruits: {} }, siffle: boucle(6200, 40), air: boucle(1000, 9) };
}
function circulation() {
  return { meta: { v: 1, fe: FE, autre: { moteur: [{ s: 'a', cycles: 9, gain: 0.7 }, { s: 'b', cycles: 11, gain: 0.8 }], roulement: [{ s: 'r', gain: 0.5, v: 14 }] } }, a: boucle(1400, 9), b: boucle(2400, 11), r: boucle(1100, 8) };
}
const change = (p, f) => { f(p); return p; };

/* ---------- une partie : le temps avance image par image ---------- */
function partie(type, options) {
  const n0 = A.noeuds.length, son = S.creer(); son.moteur(type, options);
  const c = A.ctx(), X = { son, t: () => c.currentTime };
  X.roule = function (secondes, etat, dt) {
    dt = dt || 1 / 30; const t0 = c.currentTime, n = Math.round(secondes / dt);
    for (let i = 0; i < n; i++) { son.maj(typeof etat === 'function' ? etat(i * dt) : etat); c.currentTime = t0 + (i + 1) * dt; }
  };
  X.noeuds = () => A.noeuds.slice(n0);
  /* les boucles qui tournent ; celles d’un paquet se reconnaissent à leur longueur */
  X.boucles = p => X.noeuds().filter(s => s.genre === 'source' && s.loop && s.depart !== null && s.fin === null && (!p || Object.keys(p).some(k => k !== 'meta' && p[k].length === s.buffer.length)));
  X.finir = () => { son.detruire(); return attends(230); };          // le graphe se ferme deux dixièmes de seconde après
  X.coups = depuis => A.noeuds.slice(depuis).filter(s => s.genre === 'source' && !s.loop);
  return X;
}
/* de quoi suivre une boucle : son nombre de cycles et son régime d’origine */
function compte(p, s) { const l = p.meta.moteur ? p.meta.moteur.charge.concat(p.meta.moteur.leve || []) : p.meta.autre.moteur, e = l.filter(q => p[q.s].length === s.buffer.length)[0]; return { nom: e.s, cycles: e.cycles, tr: e.cycles * 120 * FE / s.buffer.length }; }
/* d’un nœud au premier filtre rencontré : la porte de la cabine */
function cabine(n) { while (n && n.genre !== 'filtre') n = n.vers[0]; return n; }
/* le niveau d’ensemble des boucles, à la porte de la cabine */
function niveau(X, p, t) { let e = 0; X.boucles(p).forEach(s => { const k = A.niveau(s.vers[0], t, cabine(s.vers[0])); e += k * k; }); return Math.sqrt(e); }

(async () => {
  let p, X, M, t, n0, av;

  console.log('--- Le contrat des paquets ---');
  p = paquet(); av = A.tampons;
  check('un bon paquet est pris', S.vrais('pitchoun', p) === true && S.vrais('pitchoun') === true && S.vrais.refus === '', S.vrais.refus);
  check('rien n’est converti tant qu’on ne s’en sert pas', A.tampons === av);
  check('demander un paquet absent : non, sans erreur', S.vrais('nacre') === false);
  const mauvais = {
    'sans « meta »': q => { delete q.meta; },
    'd’une autre version': q => { q.meta.v = 2; },
    'à qui il manque une boucle': q => { delete q.c1900; },
    'dont une boucle est muette': q => { q.c1900.fill(0); },
    'au nombre de cycles non entier': q => { const e = q.meta.moteur.charge[2]; e.tr *= 7.5 / e.cycles; e.cycles = 7.5; },
    'au régime faux de 0,5 %': q => { q.meta.moteur.charge[2].tr *= 1.005; },
    'à neuf boucles de moteur': q => { q.c5000 = boucle(5000, 9); q.meta.moteur.charge.push({ s: 'c5000', cycles: 9, gain: 1 }); },
    'sans boucle en charge': q => { q.meta.moteur.charge = []; },
    'au genre inconnu': q => { q.meta.moteur.genre = 'vapeur'; },
    'qui n’est pas en 16 bits': q => { q.c1900 = new Float32Array(q.c1900.length).fill(0.5); },
    'au gain nul': q => { q.meta.moteur.charge[1].gain = 0; }
  };
  const pris = Object.keys(mauvais).filter(k => S.vrais('essai', change(paquet(), mauvais[k])) !== false || !S.vrais.refus || S.vrais('essai'));
  check('refusé, et l’on sait pourquoi, un paquet ' + Object.keys(mauvais).join(', '), !pris.length, pris);
  check('null, un nombre, un objet vide : refusés sans erreur', [null, 7, {}, { meta: null }].every(x => S.vrais('essai', x) === false));
  p = change(paquet(), q => { q.meta.bruits.clignotant[1].s = 'rien'; q.meta.bruits.comodo = [{ s: 'rien' }]; });
  check('un petit bruit abîmé n’emporte pas le reste', S.vrais('essai', p) === true && /comodo/.test(S.vrais.refus), S.vrais.refus);
  S.vrais('essai', null);

  console.log('--- Sans vrais sons : les sons calculés ---');
  S.vrais('pitchoun', null);
  X = partie('auto4', { vrais: 'pitchoun' }); await S.preparer('auto4', true, { vrais: 'pitchoun' });
  X.roule(1, { tours: 1500, charge: 0.5, interieur: 1 });
  check('pas de paquet : le moteur calculé tourne', !X.son.stats().vrai && X.boucles().length >= 3, X.son.stats());
  check('ses clics et son démarreur aussi', X.son.jouer('clignotant', { volume: 0.42 }) === true && Math.abs(X.son.demarrer({ delai: 0.25 }) - 0.5) < 1e-9);
  check('le levier du clignotant n’a pas de version calculée : rien, sans erreur', X.son.jouer('comodo') === false);
  await X.finir();
  const longueurs = Object.keys(paquet()).filter(k => /^[cl]\d/.test(k)).map(k => paquet()[k].length);
  S.vrais('pitchoun', paquet()); A.refuser = n => longueurs.indexOf(n) >= 0;
  X = partie('auto4', { vrais: 'pitchoun' }); await S.preparer('auto4', true); A.refuser = null; X.roule(1, { tours: 1500, charge: 0.5 });
  check('un téléphone qui refuse ces boucles : le moteur calculé, pas le silence', !X.son.stats().vrai && X.boucles().length >= 3 && /téléphone/.test(S.vrais.refus), [X.son.stats(), S.vrais.refus]);
  await X.finir(); S.vrais('pitchoun', null);

  console.log('--- Des vitesses justes, des boucles en phase ---');
  p = paquet(); const P0 = paquet(); S.vrais('pitchoun', p);
  X = partie('auto4', { vrais: 'pitchoun' }); X.roule(0.5, { tours: 820, charge: 0, interieur: 1 }); M = X.boucles(P0);
  check('huit boucles, parties ensemble', X.son.stats().vrai && M.length === 8 && M.every(s => s.depart === M[0].depart) && M[0].depart > 0, M.map(s => s.depart));
  let pire = 0, ou = '';
  [820, 1300, 2000, 3100, 4600, 6300].forEach(n => {
    X.roule(1, { tours: n, charge: 0.6, interieur: 1 }); t = X.t(); X.roule(24, { tours: n, charge: 0.6, interieur: 1 });
    M.forEach(s => { const e = Math.abs(A.avance(s, t, X.t()) / 24 * compte(P0, s).tr / n - 1); if (e > pire) { pire = e; ou = compte(P0, s).nom + ' à ' + n; } });
  });
  /* un rien de plus, un pour cent : il faut le suivre aussi */
  [2600, 3800, 5400].forEach(n => {
    X.roule(3, { tours: n, charge: 0.6, interieur: 1 }); X.roule(1, { tours: n * 1.01, charge: 0.6, interieur: 1 }); t = X.t(); X.roule(8, { tours: n * 1.01, charge: 0.6, interieur: 1 });
    M.forEach(s => { const e = Math.abs(A.avance(s, t, X.t()) / 8 * compte(P0, s).tr / (n * 1.01) - 1); if (e > pire) { pire = e; ou = compte(P0, s).nom + ', de ' + n + ' à un pour cent de plus'; } });
  });
  check('le régime que l’on entend est le vrai, à 0,5 % près, du ralenti à la zone rouge', pire < 0.005, [(pire * 100).toFixed(3) + ' %', ou]);
  let g = 12345, tr = 900, vise = 900, gaz = 0; const alea = () => (g = (g * 16807) % 2147483647) / 2147483647;
  X.roule(600, () => {
    if (alea() < 0.03) { vise = 820 + alea() * 5500; gaz = alea() < 0.4 ? 0 : alea(); }
    tr += (vise - tr) * 0.06;
    return { tours: tr, charge: gaz, interieur: alea() < 0.5 ? 1 : 0, rapport: Math.floor(tr / 1500) };
  }, 1 / 28);
  const tours = M.map(s => A.avance(s, 0, X.t()) * FE / s.buffer.length * compte(P0, s).cycles), ecart = Math.max(...tours) - Math.min(...tours);
  check('dix minutes de conduite plus tard, elles en sont toutes au même point du cycle, à un centième près', M.length === 8 && tours[0] > 10000 && ecart < 0.01, [ecart, tours[0]]);

  console.log('--- La pédale et les niveaux ---');
  check('un vrai moteur entre par la cabine, jamais par la saturation des sons calculés', M.every(s => { let n = s.vers[0]; for (let k = 0; k < 6 && n && n.vers; k++) { if (n.genre === 'courbe') return false; n = n.vers[0]; } return cabine(s).type === 'peaking'; }));
  X.roule(2, { tours: 2400, charge: 0, interieur: 0 }); t = X.t();
  const bas = niveau(X, P0, t); X.roule(0.4, { tours: 2400, charge: 1, interieur: 0 }); const haut = niveau(X, P0, t + 0.4);
  let m = 0; while (m < 0.4 && Math.abs(niveau(X, P0, t + m) - haut) > 0.1 * (haut - bas)) m += 0.002;
  check('pied au plancher : plus fort, et cela prend de 45 à 105 ms', haut > bas * 1.6 && m >= 0.045 && m <= 0.105, [bas, haut, m]);
  const ecarts = [], N = P0.meta.moteur.charge.map(e => [Math.log(e.tr), 20 * Math.log10(e.gain)]);
  for (let n = 820; n <= 5900; n *= 1.03) {
    X.roule(0.5, { tours: n, charge: 1, interieur: 0 }); const x = Math.log(n); let i = 0; while (i < N.length - 2 && x > N[i + 1][0]) i++;
    const u = Math.max(0, Math.min(1, (x - N[i][0]) / (N[i + 1][0] - N[i][0]))), droit = N[i][1] + u * (N[i + 1][1] - N[i][1]);
    ecarts.push(20 * Math.log10(niveau(X, P0, X.t())) - droit);          // toujours le même : ce que le jeu ajoute à tous les moteurs
  }
  const bosse = Math.max(...ecarts) - Math.min(...ecarts); check('d’une boucle à la suivante, le niveau va tout droit : ni creux, ni bosse', bosse < 0.5, bosse);
  /* le limiteur, tel que voiture-conduite.js le fait battre : une image de gaz, deux sans, vingt fois par seconde ; puis on lève vraiment le pied */
  let k0 = 0, coupe = 9; X.roule(1, { tours: 6300, charge: 1 });
  X.roule(0.6, () => { if (k0 > 6 && k0 % 3 === 0) coupe = Math.min(coupe, niveau(X, P0, X.t())); return { tours: 6380, charge: k0++ % 3 ? 0 : 1 }; }, 1 / 60);
  X.roule(0.3, { tours: 6380, charge: 0 }, 1 / 60); const peu = niveau(X, P0, X.t()); X.roule(1, { tours: 6380, charge: 0 }); const pied = niveau(X, P0, X.t());
  check('zone rouge : chaque coupure d’allumage s’entend, plus nette qu’un pied levé', coupe < 0.75 * pied, [coupe, pied]);
  check('le pied levé dans le rouge, lui, ne fait pas de trou', peu > 0.93 * pied, [peu, pied]);
  const dedans = change(paquet(), q => { q.meta.moteur.charge.concat(q.meta.moteur.leve).forEach(e => { e.dedans = 1.5; }); });
  S.vrais('farandole', dedans); let Y = partie('auto4', { vrais: 'farandole' }); Y.roule(1, { tours: 2000, charge: 1, interieur: 0 }); const dehors = niveau(Y, P0, Y.t()); Y.roule(1, { tours: 2000, charge: 1, interieur: 1 });
  check('« dedans » rend dans la cabine ce qu’elle retire', Math.abs(niveau(Y, P0, Y.t()) / dehors - 1.5) < 0.03, niveau(Y, P0, Y.t()) / dehors); await Y.finir(); S.vrais('farandole', null);

  console.log('--- Rien de créé en régime établi ---');
  X.roule(3, { tours: 2000, charge: 0.4, interieur: 1, vitesse: 14, vitesseSol: 14, sol: 1, rapport: 2 }); av = [A.crees, A.tampons];
  X.roule(30, s => ({ tours: 1500 + 1000 * Math.sin(s), charge: 0.5 + 0.5 * Math.sin(s * 1.7), interieur: s > 15 ? 1 : 0, vitesse: 14, vitesseSol: 14, sol: 1, rapport: 2 }));
  check('trente secondes de route : ni nœud, ni tampon', A.crees === av[0] && A.tampons === av[1], [A.crees - av[0], A.tampons - av[1]]);

  console.log('--- Les variantes ---');
  const joue = nom => { n0 = A.noeuds.length; const ok = X.son.jouer(nom, { volume: 0.42 }), l = X.coups(n0); X.roule(0.36, { tours: 820 }); return ok && l.length === 1 ? l[0].buffer : null; };
  const tics = []; for (let i = 0; i < 200; i++) tics.push(joue('clignotant'));
  check('jamais deux fois de suite le même tic, et les trois servent', tics.every((b, i) => b && b.sampleRate === 32000 && (!i || b !== tics[i - 1])) && new Set(tics).size === 3, new Set(tics).size);
  check('le tac, le levier que l’on pousse, le levier qui revient : enregistrés', ['clignotant-fin', 'comodo', 'comodo-fin'].every(n => { const b = joue(n); return b && b.sampleRate === 32000 && b.length === 1920; }));
  check('un bruit que le paquet n’a pas reste calculé', (joue('klaxon') || []).length > 5000);

  console.log('--- Le contact ---');
  X.roule(2, { tours: 820, charge: 0, marche: 1, interieur: 1 }); n0 = A.noeuds.length; t = X.t(); X.roule(0.4, { tours: 700, charge: 0, marche: 0, interieur: 1 });
  let l = X.coups(n0);
  check('on coupe : le bruit d’arrêt, une seule fois, et les boucles se taisent en un dixième de seconde', l.length === 1 && l[0].buffer.length === P0.arr.length && niveau(X, P0, t + 0.12) < 0.05 * haut, [l.length, niveau(X, P0, t + 0.12)]);
  X.roule(6, { tours: 0, charge: 0, marche: 0, interieur: 1 }); check('coupé depuis un moment : plus aucune boucle ne tourne', X.boucles(P0).length === 0);
  /* il a déjà le pied sur les gaz : le démarreur donne quand même ses quelques coups, puis le moteur est là, sans attendre la fin de l’enregistrement */
  n0 = A.noeuds.length; t = X.t(); const court = X.son.demarrer({ volume: 0.6, court: 0.45, interieur: 1 }); X.roule(1.5, { tours: 1100, charge: 0.6, marche: 1, interieur: 1 }); l = X.coups(n0); M = X.boucles(P0);
  const porte = s => A.valeur(X.boucles(P0)[0].vers[0].vers[0].gain, t + s);
  check('elle repart d’un court coup de démarreur, puis toutes ses boucles ensemble', Math.abs(court - 0.95) < 0.01 && l.length === 1 && Math.abs(l[0].saut - 0.55) < 0.01 && M.length === 8 && M.every(s => s.depart === M[0].depart) && porte(0.4) < 1e-6 && porte(0.7) > 0.95, [court, l.length, l[0] && l[0].saut, M.length, porte(0.4), porte(0.7)]);
  await X.finir();
  X = partie('auto4', { vrais: 'pitchoun' }); t = X.t(); const prise = X.son.demarrer({ volume: 0.7, delai: 0.25, interieur: 0 });
  X.roule(3.2, { tours: 820, charge: 0, marche: 1, interieur: 0 });
  const entreeA = s => A.valeur(X.boucles(P0)[0].vers[0].vers[0].gain, t + s), v = [0.1, prise - 0.05, prise + 0.15, prise + 0.45].map(entreeA);
  check('au départ, la boucle du ralenti attend que le moteur prenne, puis entre le temps d’un fondu', Math.abs(prise - 1.75) < 0.01 && v[0] < 1e-6 && v[1] < 1e-6 && v[2] > 0.6 && v[2] < 0.9 && v[3] > 0.97, [prise, v]);
  await X.finir();
  X = partie('auto4', { vrais: 'pitchoun' }); n0 = A.noeuds.length; t = X.t(); X.son.demarrer({ delai: 0.25 }); X.roule(0.6, { tours: 820, charge: 0, marche: 1 }); X.roule(0.4, { tours: 1500, charge: 0.8, marche: 1 });
  check('s’il accélère avant, le démarreur s’efface et le moteur est là', entreeA(1) > 0.95 && X.coups(n0).length === 1 && X.coups(n0)[0].fin < t + 1.2, [entreeA(1), X.coups(n0).map(s => s.fin - t)]);
  await X.finir();

  console.log('--- L’électrique ---');
  const E0 = electrique(), sifflet = { siffle: E0.siffle }; S.vrais('nacre', electrique());
  X = partie('electrique', { vrais: 'nacre' }); n0 = A.noeuds.length;
  check('pas de démarreur : rien à attendre, rien à entendre', X.son.demarrer({ volume: 0.7, delai: 0.25 }) === 0 && X.coups(n0).length === 0);
  X.roule(1, { tours: 9300, charge: 1, vitesse: 20, interieur: 1 }); t = X.t(); X.roule(10, { tours: 9300, charge: 1, vitesse: 20, interieur: 1 }); M = X.boucles(sifflet);
  check('le sifflement suit le régime', X.son.stats().vrai && M.length === 1 && Math.abs(A.avance(M[0], t, X.t()) / 10 / 1.5 - 1) < 0.003);
  X.roule(6, { tours: 0, charge: 0, vitesse: 0, interieur: 1 }); check('arrêtée : silence, et sa boucle ne tourne plus', X.boucles(sifflet).length === 0);
  await X.finir();
  /* une seule boucle, citée à plusieurs régimes : autant de points sur sa courbe de niveau, mais elle ne joue qu’une fois, à la vitesse de sa première citation */
  const points = [[6200, 0.5], [2500, 0.2], [12000, 0.9]]; S.vrais('nacre', change(electrique(), q => { q.meta.moteur.charge = points.map(x => ({ s: 'siffle', tr: x[0], gain: x[1] })); }));
  X = partie('electrique', { vrais: 'nacre' }); X.roule(1, { tours: 2500, charge: 1, interieur: 0 }); M = X.boucles(sifflet); const tenu = [];
  points.concat([[3937, 0.316]]).forEach(x => { X.roule(2, { tours: x[0], charge: 1, interieur: 0 }); t = X.t(); X.roule(4, { tours: x[0], charge: 1, interieur: 0 }); tenu.push([A.avance(M[0], t, X.t()) / 4 / (x[0] / 6200) - 1, niveau(X, sifflet, X.t()) / x[1]]); });
  check('une boucle citée à trois régimes : elle joue une seule fois, juste, et son niveau passe par les trois points', M.length === 1 && tenu.every(x => Math.abs(x[0]) < 0.003 && Math.abs(x[1] / tenu[0][1] - 1) < 0.02), [M.length, tenu]);
  await X.finir(); S.vrais('nacre', null);

  console.log('--- La voiture d’à côté ---');
  const C0 = circulation(), deux = { a: C0.a, b: C0.b }, sol = { route: 1, autre: null }, etat = { tours: 1500, charge: 0.3, interieur: 1, vitesse: 10, vitesseSol: 10, sol: 1, auto: sol };
  S.vrais('circulation', circulation()); S.vrais('pitchoun', paquet());
  X = partie('auto4', { vrais: 'pitchoun' }); X.roule(1, etat); check('personne à côté : rien ne tourne pour elle', X.boucles(deux).length === 0);
  sol.autre = { tours: 1900, charge: 0.5, distance: 12, pan: 0.3, vitesse: 11, doppler: 1.05 }; X.roule(1, etat); t = X.t(); X.roule(8, etat); M = X.boucles(deux);
  const va = M.map(s => A.avance(s, t, X.t()) / 8 * compte(C0, s).tr / 1900);
  check('elle vient : son moteur enregistré, en phase, plus aigu de 5 % (son effet Doppler)', M.length === 2 && M[0].depart === M[1].depart && Math.abs(va[0] - va[1]) < 1e-6 && Math.abs(va[0] / 1.05 - 1) < 0.002, va);
  sol.autre = null; X.roule(6, etat); check('elle s’en va : ses boucles s’arrêtent', X.boucles(deux).length === 0);
  /* un téléphone à court de mémoire refuse ses boucles, à elle seule : le reste du son ne doit pas en souffrir */
  const lourds = ['a', 'b', 'r'].map(k => C0[k].length), petite = S.table('a4-mi').canaux[0].length; await X.finir(); S.vrais('circulation', circulation()); S.vrais('pitchoun', paquet());
  X = partie('auto4', { vrais: 'pitchoun' }); A.refuser = n => lourds.indexOf(n) >= 0;
  sol.autre = { tours: 1900, charge: 0.5, distance: 12, pan: 0.3, vitesse: 11, doppler: 1 }; sol.tunnel = 1; X.roule(1, etat); A.refuser = null; l = X.boucles();
  check('ses boucles refusées par le téléphone : elle garde son moteur calculé, et l’écho du tunnel suit quand même', X.son.stats().vrai && X.boucles(P0).length === 8 && l.some(s => s.buffer.length === petite) && X.noeuds().some(q => q.genre === 'echo' && A.valeur(q.vers[0].gain, X.t()) > 0.3), [l.length, l.some(s => s.buffer.length === petite)]);
  sol.autre = null; sol.tunnel = 0; S.vrais('circulation', circulation());

  console.log('--- La mémoire ---');
  X.roule(0.3, { tours: 900 }); S.vrais('girelle', paquet(GIRELLE)); check('on lit une autre voiture : celle que l’on conduit reste', S.vrais('pitchoun') && S.vrais('girelle')); await X.finir();
  S.vrais('girelle', paquet(GIRELLE)); check('la partie suivante en prend une autre : la première rend sa mémoire tout de suite, la circulation reste', !S.vrais('pitchoun') && S.vrais('girelle') && S.vrais('circulation'));
  X = partie('auto6', { vrais: 'girelle' }); X.roule(0.3, { tours: 900 }); check('et la seconde joue ses boucles à elle', X.son.stats().vrai && X.boucles(paquet(GIRELLE)).length === 7 && X.boucles(P0).length === 0, [X.boucles(paquet(GIRELLE)).length, X.boucles(P0).length]);
  /* ce qu’un minuteur oublié retiendrait : on ramasse la mémoire pour de vrai, et l’on compte ce qui survit de cette partie */
  require('v8').setFlagsFromString('--expose-gc'); const ramasse = require('vm').runInNewContext('gc'), restes = X.noeuds().map(q => new WeakRef(q)); X.roule(0.3, { tours: 900 }); await X.finir();
  X = M = l = null; A.noeuds.length = 0; await attends(20); ramasse(); check('la partie finie, plus un nœud de son moteur ne reste en mémoire, même pendant que l’on garde les réserves', restes.length > 20 && restes.every(q => !q.deref()) && S.vrais('girelle'), [restes.length, restes.filter(q => q.deref()).length]);
  passe(60000); check('une minute après la partie, rien n’est perdu : on rejoue sans relire', S.vrais('girelle'));
  passe(31000); check('redemandée juste avant l’oubli, elle n’est pas jetée pendant que la partie se prépare', S.vrais('girelle')); const mem = S.vrais.memoire();
  passe(95000); passe(95000); check('sans nouvelle partie, tout est rendu', mem > 100000 && S.vrais.memoire() === 0 && !S.vrais('girelle') && !S.vrais('circulation'), [mem, S.vrais.memoire()]);

  console.log('--- Ce que l’on ne calcule plus ---');
  /* chaque fois comme une première partie : rien en réserve */
  async function prepare(attendu, livre) {
    passe(95000); passe(95000); const s = S.creer(), o = A.octets;
    if (attendu) { S.preparer('auto4', true, { vrais: 'pitchoun', attendu: true }); await attends(1500); }
    const tot = A.octets - o;
    if (livre) { S.vrais('pitchoun', paquet()); S.vrais('circulation', circulation()); }
    await S.preparer('auto4', true, { vrais: 'pitchoun' }); s.moteur('auto4', { vrais: 'pitchoun' }); const r = { tot, octets: A.octets - o, s }; await attends(20); return r;
  }
  const seuls = await prepare(false, false); seuls.s.detruire(); const avec = await prepare(true, true); X = avec;
  const enreg = Object.keys(P0).filter(k => /^[cl]\d/.test(k)).reduce((s, k) => s + P0[k].length * 4, 0);
  console.log('       une petite voiture : ' + (seuls.octets / 1048576).toFixed(1) + ' Mo de sons calculés sans enregistrements, ' + ((avec.octets - enreg) / 1048576).toFixed(1) + ' Mo avec');
  const place = ['a4-bas', 'a4-mi', 'a4-haut', 'petarade', 'demarrage', 'clignotant', 'clignotant-fin'].reduce((s, n) => { const x = S.table(n); return s + x.canaux.length * x.canaux[0].length * 4; }, 0);
  check('les vrais sons là, le moteur calculé, sa pétarade, la voiture d’à côté, le démarreur et les clics ne se calculent plus', place > 1e6 && seuls.octets - (avec.octets - enreg) === place, [seuls.octets, avec.octets, enreg, place]);
  check('pendant qu’on les attend non plus', avec.tot === avec.octets - enreg && avec.tot > 500000, [avec.tot, avec.octets - enreg]);
  avec.s.detruire(); const sans = await prepare(true, false);
  check('s’ils ne viennent pas, tout ce qui manquait se calcule', sans.octets === seuls.octets && sans.tot === avec.tot, [sans.octets, seuls.octets]); sans.s.detruire();

  console.log('--- L’avion ---');
  S.vrais('pitchoun', paquet()); X = partie('cigale'); await S.preparer('cigale'); X.roule(0.5, { regime: 0.6, vitesse: 40, interieur: 1 });
  check('un avion n’a que faire des voitures : moteur calculé, aucun enregistrement', !X.son.stats().vrai && X.son.vrais() === '' && X.boucles().length >= 4 && X.boucles(P0).length === 0, X.son.stats()); await X.finir();
  check('plus rien n’écoute la page', A.ecoutes() === 0, A.ecoutes());

  console.log('--- Les paquets livrés ---');
  const index = JSON.parse(fs.readFileSync(path.join(RACINE, 'data/corniche/corniche.json'), 'utf8')).fichiers, noms = ['pitchoun', 'farandole', 'girelle', 'nacre', 'bastidon', 'circulation'];
  const la = noms.filter(id => fs.existsSync(path.join(VOITURES, id + '-sons.bin'))); let total = 0;
  check('les cinq voitures et la circulation ont leurs sons', la.length === noms.length, 'il manque : ' + noms.filter(id => la.indexOf(id) < 0).join(', '));
  const deplie = id => { const b = fs.readFileSync(path.join(VOITURES, id + '-sons.bin')); return global.GG.sim.outils.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const communs = la.indexOf('circulation') < 0 ? {} : deplie('circulation').meta.bruits || {};          // un clic que la voiture n’a pas se prend là
  la.forEach(id => {
    const b = fs.readFileSync(path.join(VOITURES, id + '-sons.bin')), q = deplie(id), M1 = q.meta.moteur, B = q.meta.bruits || {}, faux = [];
    total += b.length;
    if (index['voitures/' + id + '-sons.bin'] !== b.length) faux.push('l’index annonce ' + index['voitures/' + id + '-sons.bin'] + ' octets, il y en a ' + b.length);
    if (b.length > (id === 'circulation' ? 0.3 : 1) * 1048576) faux.push('trop lourd');
    if (S.vrais(id, q) !== true || S.vrais.refus) faux.push('refusé : ' + S.vrais.refus);
    if (M1) {
      const F = FICHES[id].moteur, elec = M1.genre === 'electrique';
      if (elec !== (id === 'nacre')) faux.push('genre : ' + M1.genre);
      if (M1.ralenti !== (F.ralenti || 0) || M1.maxi !== F.maxi) faux.push('ralenti et maxi : ' + M1.ralenti + ', ' + M1.maxi + ' au lieu de ' + F.ralenti + ', ' + F.maxi);
      if (!elec && (M1.charge.length < 4 || !(M1.leve || []).length)) faux.push('il faut au moins quatre boucles en charge et une pied levé');
      (elec ? ['clignotant', 'clignotant-fin'] : ['demarrage', 'arret', 'clignotant', 'clignotant-fin', 'comodo', 'comodo-fin']).forEach(n => { if (!(B[n] || /^c/.test(n) && communs[n] || []).length) faux.push('pas de « ' + n + ' »'); });
      (elec ? [] : B.demarrage || []).forEach(e => { const n = q[e.s].length / (e.fe || q.meta.fe); if (!(e.lance > 0.2 && e.prise >= e.lance && e.prise + (e.fondu || 0.3) <= n + 0.02)) faux.push('démarrage : « lance » ' + e.lance + ', « prise » ' + e.prise + ' pour ' + n.toFixed(2) + ' s'); });
    }
    (M1 ? M1.charge.concat(M1.leve || []) : q.meta.autre ? q.meta.autre.moteur : []).forEach(e => {
      const d = q[e.s]; let c = 0, s = 0; for (let i = 0; i < d.length; i++) { c = Math.max(c, Math.abs(d[i])); if (i) s += (d[i] - d[i - 1]) * (d[i] - d[i - 1]); }
      const saut = Math.abs(d[0] - d[d.length - 1]) / Math.sqrt(s / d.length);
      if (c > 0.951 * 32768) faux.push(e.s + ' : crête à ' + (c / 32768).toFixed(2)); if (saut > 5) faux.push(e.s + ' : saut au raccord, ' + saut.toFixed(1) + ' fois la pente ordinaire');
    });
    ['clignotant', 'clignotant-fin', 'comodo', 'comodo-fin'].forEach(n => (B[n] || []).forEach(e => { // le clic doit tomber avec le voyant
      const d = q[e.s], fe = e.fe || q.meta.fe; let c = 0, i; for (i = 0; i < d.length; i++) c = Math.max(c, Math.abs(d[i]));
      for (i = 0; i < d.length && Math.abs(d[i]) < 0.1 * c; i++); if (i / fe > 0.012) faux.push(e.s + ' commence ' + Math.round(i / fe * 1000) + ' ms trop tard');
    }));
    check(id + ' : ' + (b.length / 1048576).toFixed(2).replace('.', ',') + ' Mo', !faux.length, faux); S.vrais(id, null);
  });
  check('4,5 Mo en tout au plus', total <= 4.5 * 1048576, total);

  console.log(rates ? '\n' + rates + ' ÉCHEC(S)' : '\nTout est bon.'); process.exit(rates ? 1 : 0);
})().catch(e => { console.log('  FAIL ' + (e && e.stack || e)); process.exit(1); });
