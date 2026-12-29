const ROOT = require('path').join(__dirname, '..');
/*
 * Tests des systèmes des avions de Ciel d’Azur (js/sim/avion-systemes.js), sans écran.
 * Une maquette d’avion obéit aux effets et aux ordres ; un équipage-robot ne lit que s.procedures (ou n’appuie que sur s.suivante()).
 * Chaque panne du catalogue est déclenchée sur chaque avion concerné, cas simple et cas difficile, traitée puis laissée à elle-même.
 *   node tests/test_avion_systemes.js                      tout
 *   node tests/test_avion_systemes.js --voir comete feu 4  raconte une panne, geste par geste
 */
const fs = require('fs'), path = require('path');
const VOL = process.env.VOL ? path.resolve(process.env.VOL) : path.join(ROOT, 'js/sim/avion-vol.js'), V = require(VOL);
const FICHIER = process.env.SYSTEMES || path.join(ROOT, 'js/sim/avion-systemes.js');
const S = require(FICHIER);
const IDS = Object.keys(S.FICHES), GROS = ['pelican', 'comete', 'zenith'], LIGNE = ['comete', 'zenith'];

let failures = 0, controles = 0;
function check(n, c, e) {
  controles++;
  if (c) console.log('  OK  ' + n + (e !== undefined ? '  [' + e + ']' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + e : '')); }
}
/* beaucoup de cas, une seule ligne : les échecs, eux, sont tous écrits */
function lot(nom) {
  const rates = []; let n = 0;
  return { oui(c, quoi) { n++; if (!c) rates.push(quoi); return c; }, fin(plus) { check(nom, !rates.length, rates.length ? rates.length + ' sur ' + n + ' : ' + rates.slice(0, 12).join(' ; ') : n + ' contrôles' + (plus ? ', ' + plus : '')); } };
}
const borne = (v, a, b) => v < a ? a : v > b ? b : v, f = (x, d) => x === null || x === undefined ? '—' : x.toFixed(d === undefined ? 1 : d);
const somme = (t) => t.reduce((a, b) => a + b, 0);

/* ================================================================== la maquette */

/* phase : 'vol' (croisière), 'approche' (descente, train, volets, toucher, arrêt), 'sol' */
function maquette(id, phase, o) {
  o = o || {};
  const F = S.FICHES[id], P = V.AVIONS[id] || null, v = (P || F).vitesses, N = F.n, jet = F.genre === 'jet', sol = phase === 'sol', app = phase === 'approche';
  const alt = o.altitude !== undefined ? o.altitude : sol ? 4 : app ? 700 : jet ? 9000 : 2000, V0 = o.vitesse !== undefined ? o.vitesse : sol ? 0 : app ? v.vref * 1.5 : jet ? 135 : v.vs1 * 1.7;
  const a = {
    id, altitude: alt, hauteur: sol ? 0 : alt - (o.relief || 0), vi: V0, vv: V0, vz: 0, vsol: V0, gaz: sol ? 0 : 0.6, regimes: Array(N).fill(sol && o.froid ? 0 : sol ? (jet ? 0.22 : 0.4) : 0.75), regime: 0.7,
    volets: 0, train: sol || !F.rentrant ? 1 : 0, aerofreins: 0, auSol: sol, masse: F.masse, commandes: { freins: 0, volets: 0, train: sol || !F.rentrant, aerofreins: 0, inverse: false }, effets: null, casse: null
  };
  a.but = { alt, v: V0 }; a.touche = null; a.arret = null; a.t = 0; a.dist = 0; a.impose = false;
  a.ordre = (cle, val) => {
    if (cle === 'gaz') a.gaz = val; else if (cle === 'train') a.commandes.train = val; else if (cle === 'volets') a.commandes.volets = val; else if (cle === 'aerofreins') a.commandes.aerofreins = val;
    else if (cle === 'vol.altitude') { a.but.alt = val; } else if (cle === 'vol.vitesse') { a.but.v = val; a.impose = true; }
  };
  a.pas = (dt) => {
    const E = a.effets; let p = 0; a.t += dt;
    for (let k = 0; k < N; k++) {
      const m = E.moteurs[k], g = Math.min(a.gaz, m.gaz), c = m.marche ? (jet ? 0.22 + 0.78 * Math.pow(g, 0.62) : 0.35 + 0.6 * g) : jet ? 0.03 : 0.25 * borne(a.vv / 60, 0, 1);
      a.regimes[k] += (c - a.regimes[k]) * Math.min(1, dt / 1.5); p += m.marche ? m.poussee * (0.1 + 0.9 * g) / N : 0;
    }
    a.regime = a.regimes[0]; a.carburant = E.carburant;
    if (!E.volets.fige) { const c = Math.min(a.commandes.volets, E.volets.max), T = F.tempsVolets / E.volets.vitesse; a.volets += borne(c - a.volets, -dt / T, dt / T); }
    if (F.rentrant) { const T = F.tempsTrain; if (E.train.secours) a.train = Math.min(1, a.train + dt / T / 1.5); else if (!E.train.bloque) a.train += borne((a.commandes.train ? 1 : 0) - a.train, -dt / T, dt / T); }
    a.aerofreins += borne(a.commandes.aerofreins * E.aerofreins - a.aerofreins, -dt, dt);
    if (!a.auSol) {
      const plane = p < 0.12, vz = plane ? -a.vv / (jet ? 16 : 10) : app ? -3.6 : borne((a.but.alt - a.altitude) / 8, -(12 + 18 * a.aerofreins), 7);
      a.vz += (vz - a.vz) * Math.min(1, dt / 2); a.altitude = Math.max(app ? 0 : 5, a.altitude + a.vz * dt); a.hauteur = a.altitude - (o.relief || 0);
      if (app) {
        if (a.t > 12) a.commandes.train = true;
        if (a.t > 25 && !o.sansVolets) a.commandes.volets = 1;
        a.but.v = a.impose ? a.but.v : v.vref * (a.t < 40 ? 1.4 : 1.05); a.gaz = 0.45;
        if (a.altitude <= 0.01) { a.auSol = true; a.touche = a.vv; a.tTouche = a.t; }
      }
      a.vi += borne(a.but.v - a.vi, -1.5 * dt, 1.5 * dt); a.vv = a.vi; a.vsol = a.vi;
    } else {
      if (a.touche !== null) { a.gaz = 0; a.commandes.aerofreins = 1; a.commandes.freins = E.freinAuto > 0 || a.t - a.tTouche < 2 ? 0 : a.arret === null ? (o.freins || 0.6) : 0; }
      const fr = Math.max(a.commandes.freins, E.freinAuto) * E.freins * F.freinage * 9.8 * (E.train.freins[1] + E.train.freins[2]) / 2;
      a.vsol = Math.max(0, a.vsol - (fr + 0.4) * dt); a.vi = a.vv = a.vsol; a.vz = 0; a.dist += a.vsol * dt; if (a.vsol === 0 && a.arret === null && a.touche !== null) a.arret = a.t;
    }
  };
  return a;
}

/* un équipage. mode 'liste' : la première étape faisable de la procédure la plus urgente ; 'touche' : seulement s.suivante() ; null : personne */
function equipage(s, a, mode, delai, cadence) {
  let t = 0, prochain = 1e9, vu = false;
  const j = { gestes: [], refus: [], evenements: [], premier: null, suspens: {} };
  j.pas = (dt) => {
    t += dt;
    for (const e of s.evenements) { j.evenements.push(Object.assign({ quand: t }, e)); if (e.t === 'ordre') a.ordre(e.cle, e.valeur); }
    s.evenements.length = 0;
    if (!mode) return;
    if (!vu && s.procedures.length) { vu = true; prochain = t + delai; j.premier = t; }
    if (t < prochain) return;
    prochain = t + cadence;
    if (mode === 'touche') { const n = s.suivante(); if (n) agir(n.cle, n.valeur, n.procedure); return; }
    for (const p of s.procedures) {
      if (p.finie) continue;
      for (const x of p.etapes) {
        if (x.faite || x.impossible || !x.cle) continue;
        if (!x.prete) break;
        const deja = j.suspens[x.cle]; if (deja && deja.v === x.valeur && t - deja.t < 40) { if (/^(gaz|train|volets|aerofreins|vol\..*)$/.test(x.cle)) continue; break; }
        agir(x.cle, x.valeur, p.titre); return;
      }
    }
  };
  function agir(c, v, titre) {
    const ok = s.commande(c, v); j.suspens[c] = { v, t }; j.gestes.push({ t, cle: c, valeur: v, ok, titre }); if (!ok) j.refus.push(c + ' : ' + s.refus);
  }
  return j;
}

const DT = 1 / 15;
/* joue une panne. o : {phase, g, op, mode, delai, cadence, duree, milieu, vol, avant(s, a), chaque(s, a, t)} */
function jouer(id, panne, o) {
  const phase = o.phase || S.CATALOGUE[panne].phases.find(p => p === 'vol' || p === 'approche') || 'vol';
  const s = S.creer(id, { graine: 11, depart: phase === 'sol' ? 'pret' : 'vol', carburant: o.carburant }), a = maquette(id, phase, o.vol), j = equipage(s, a, o.mode, o.delai || 5, o.cadence || 1.6);
  const r = { s, a, j, vues: new Set(), procs: new Set(), refusee: null, tPremiere: null, pire: { portance: 1, trainee: 0, masse: 0, freins: 1, lenteur: 0 } };
  let posee = false;
  for (let t = 0; t < (o.duree || 240) && !s.perte && a.arret === null; t += DT) {
    s.pas(a, o.milieu || null, DT);
    if (!posee && t >= 3) { posee = true; if (o.avant) o.avant(s, a); if (!s.panne(panne, Object.assign({ gravite: o.g || 3 }, o.op))) { r.refusee = s.refus; return r; } s.pas(a, o.milieu || null, 0.01); }
    a.pas(DT); j.pas(DT);
    for (const x of s.alertes) { if (!r.vues.has(x.texte)) r.vues.add(x.texte); if (r.tPremiere === null) r.tPremiere = t - 3; }
    for (const p of s.procedures) r.procs.add(p.id);
    const E = s.effets, z = r.pire; if (E.portance < z.portance) z.portance = E.portance; if (E.trainee > z.trainee) z.trainee = E.trainee; if (E.masse > z.masse) z.masse = E.masse; if (E.freins < z.freins) z.freins = E.freins; if (E.gouvernes.lenteur > z.lenteur) z.lenteur = E.gouvernes.lenteur;
    if (o.chaque) o.chaque(s, a, t);
  }
  if (a.arret !== null || a.auSol) for (let t = 0; t < 8; t += DT) { s.pas(a, o.milieu || null, DT); a.pas(DT); j.pas(DT); }
  r.restent = s.procedures.filter(p => !p.finie).map(p => p.titre + ' [' + p.etapes.filter(x => !x.faite && !x.impossible).map(x => x.txt).join(' / ') + ']');
  if (a.arret !== null) r.restent = r.restent.filter(x => !/^Freins très chauds/.test(x));          /* arrêté : il ne reste qu’à laisser refroidir */
  r.alarmes = s.alertes.filter(x => x.niveau === 'alarme').map(x => x.texte);
  return r;
}
function raconter(id, panne, o) {
  const r = jouer(id, panne, o);
  console.log('\n' + id + ' / ' + panne + ' gravité ' + (o.g || 3) + (o.mode ? ' traitée (' + o.mode + ')' : ' laissée') + (r.refusee ? '  REFUS : ' + r.refusee : '') + (r.s.perte ? '  PERDU : ' + r.s.perte : '') + '  ' + f(r.s.etat.temps, 0) + ' s, ' + f(r.a.altitude, 0) + ' m, ' + f(r.a.vi, 0) + ' m/s' + (r.a.arret !== null ? ', arrêté en ' + f(r.a.dist, 0) + ' m' : ''));
  console.log('   alertes   ' + [...r.vues].join(' | ') + '\n   à la fin  ' + r.s.alertes.map(x => x.niveau + ' ' + x.texte).join(' | '));
  console.log('   gestes    ' + r.j.gestes.map(x => f(x.t, 0) + 's ' + x.cle + '=' + x.valeur + (x.ok ? '' : ' REFUS')).join(' ; ') + '\n   restent   ' + (r.restent || []).join(' ; '));
  return r;
}
if (process.argv[2] === '--voir') {
  const id = process.argv[3], p = process.argv[4], g = +process.argv[5] || 3, extra = { milieu: /degivrage|sondes/.test(p) ? { givrage: 0.8, exterieur: -8 } : null };
  for (const mode of ['liste', 'touche', null]) { const r = raconter(id, p, Object.assign({ g, mode, duree: 420 }, extra)); if (process.argv[6]) console.log(JSON.stringify(r.s.effets), JSON.stringify(r.s.etat)); }
  process.exit(0);
}

/* ================================================================== */
console.log('Contrat');
{
  const l = lot('catalogue : nom, système, avions, gravité, phases et texte pour chaque panne');
  for (const k in S.CATALOGUE) { const c = S.CATALOGUE[k]; l.oui(c.nom && c.systeme && c.avions.length && c.gravite >= 1 && c.gravite <= 5 && c.phases.length && c.texte && Array.isArray(c.options), k); }
  l.fin(Object.keys(S.CATALOGUE).length + ' pannes');
  const l2 = lot('commandes : type, nom, états, groupe, et valeur lue parmi les états'), compte = [];
  for (const id of IDS) {
    const s = S.creer(id, { depart: 'vol' }), c = s.cles(); compte.push(id + ' ' + c.length);
    for (const q of c) {
      l2.oui(/^(bascule|poussoir|garde|rotatif)$/.test(q.type) && q.nom && q.etats.length && /^(moteurs|feu|carburant|electricite|hydraulique|air|train)$/.test(q.groupe), id + ' ' + q.cle);
      const v = s.lire(q.cle); l2.oui(v !== undefined && (q.type === 'poussoir' || q.min !== undefined || q.etats.length === 1 || q.etats.some(e => e.valeur === v)), id + ' ' + q.cle + ' vaut ' + v);
    }
    l2.oui(new Set(c.map(q => q.cle)).size === c.length, id + ' : clés en double'); l2.oui(S.cles(id).length === c.length, id + ' : cles(id)');
  }
  l2.fin(compte.join(', '));
  const s = S.creer('comete', {}), a = maquette('comete', 'vol'); s.pas(a, null, 0.1);
  check('commande inconnue refusée, avec une phrase', s.commande('siege.ejectable', true) === false && /commande/.test(s.refus), s.refus);
  check('sans valeur, une bascule change d’état', s.commande('intercom') && s.lire('intercom') === true && s.commande('intercom') && s.lire('intercom') === false);
  check('un cadran se lit par son chemin', s.lire('moteur2.egt') > 400 && s.lire('hydro.A.pression') > 200 && s.lire('freins.temperature.0') !== undefined && s.lire('rien.du.tout') === undefined, f(s.lire('moteur2.egt'), 0) + ' °C');
  check('un geste de pilotage devient un ordre pour le jeu', s.commande('vol.altitude', 3000) && s.evenements.some(e => e.t === 'ordre' && e.cle === 'vol.altitude' && e.valeur === 3000));
  check('avion inconnu : erreur claire', (() => { try { S.creer('fusee'); return false; } catch (e) { return /inconnu/.test(e.message); } })());
}

/* ================================================================== */
console.log('Sans panne');
{
  const l = lot('dix minutes de vol : effets neutres à chaque instant, aucune alerte, aucune procédure');
  const debits = [];
  for (const id of IDS) for (const phase of ['vol', 'approche']) {
    const s = S.creer(id, { depart: 'vol', graine: 3 }), a = maquette(id, phase), F = S.FICHES[id]; let pire = null;
    for (let t = 0; t < (phase === 'vol' ? 600 : 230) && a.arret === null; t += DT) {
      s.pas(a, null, DT); a.pas(DT); const E = s.effets;
      const neutre = E.moteurs.every(m => m.marche && m.gaz === 1 && m.poussee === 1 && m.trainee === 0) && E.volets.max === 1 && !E.volets.fige && E.volets.asymetrie === 0 && E.volets.vitesse === 1 && E.train.jambes.every(x => x === 1) && !E.train.bloque && !E.train.secours &&
        E.train.roule.every(x => x === 0) && E.train.freins.every(x => x === 1) && E.freins === 1 && E.freinAuto === 0 && E.gouvernes.tangage === 1 && E.gouvernes.roulis === 1 && E.gouvernes.lacet === 1 && E.gouvernes.lenteur === 0 && E.aerofreins === 1 && E.portance === 1 && E.trainee === 0 && E.masse === 0 && Math.abs(E.balourd) < 1e-9 && E.inverseurs.every(x => x === !!F.inverseurs);
      if (!neutre && !pire) pire = f(t, 1) + ' s ' + JSON.stringify(E);
      if ((s.alertes.some(x => x.niveau !== 'info') || s.procedures.length) && !pire) pire = f(t, 1) + ' s ' + s.alertes.map(x => x.texte) + ' ' + s.procedures.map(x => x.titre);
    }
    l.oui(!pire, id + ' ' + phase + ' ' + pire); if (phase === 'vol') debits.push(id + ' ' + f(s.etat.moteurs[0].debit, 0));
  }
  l.fin('débit d’un moteur en croisière (kg/h) : ' + debits.join(', '));
}

/* ================================================================== */
console.log('Démarrage et arrêt');
function demarrer(id, vite, mode) {
  const s = S.creer(id, { depart: 'froid', graine: 5, demarrage: vite || 1 }), a = maquette(id, 'sol', { froid: true }), j = equipage(s, a, mode || 'liste', 2, 1);
  const t0 = {}, t1 = {}, courbe = []; let t = 0, fin = null, eMax = 0, avant = null;
  for (; t < 900 && fin === null; t += DT) {
    s.pas(a, null, DT); a.pas(DT); j.pas(DT);
    s.etat.moteurs.forEach((m, k) => { if (m.demarreur && t0[k] === undefined) t0[k] = t; if (m.marche && t1[k] === undefined) { t1[k] = t; } if (k === 0 && t0[0] !== undefined && !t1[0]) { courbe.push([t - t0[0], m.n2, m.n1, m.egt]); eMax = Math.max(eMax, m.egt); } });
    if (s.etat.moteurs.every(m => m.marche) && !s.procedures.filter(p => !p.finie).length) fin = t;
  }
  return { s, a, j, fin, durees: Object.keys(t0).map(k => t1[k] - t0[k]), courbe, eMax };
}
{
  for (const id of IDS) {
    const r = demarrer(id), n = S.FICHES[id].n;
    check(id + ' : de tout éteint à prêt, en suivant la liste', r.fin !== null && !r.j.refus.length && !r.s.alertes.some(x => x.niveau !== 'info') && r.durees.length === n, f(r.fin, 0) + ' s en ' + r.j.gestes.length + ' gestes, un moteur en ' + r.durees.map(x => f(x, 0)).join('/') + ' s, EGT au plus ' + f(r.eMax, 0) + ' °C' + (r.j.refus.length ? ' REFUS ' + r.j.refus : '') + (r.s.alertes.length ? ' ' + r.s.alertes.map(x => x.texte) : ''));
    if (S.FICHES[id].genre === 'jet') {
      check(id + ' : un réacteur démarre en 25 à 40 s, N2 d’abord, N1 ensuite, EGT sous la limite', r.durees.every(x => x > 25 && x < 40) && r.courbe.find(c => c[1] > 20)[2] < 3 && r.eMax < 725 && r.eMax > 480, r.courbe.filter((c, i) => i % 75 === 0).map(c => f(c[0], 0) + ' s N2 ' + f(c[1], 0) + ' N1 ' + f(c[2], 0) + ' ' + f(c[3], 0) + '°').join(' · '));
    }
  }
  const r = demarrer('comete', 4), t = demarrer('zenith', 4, 'touche');
  check('démarrage accéléré quatre fois : réacteurs quatre fois plus vite', r.fin !== null && r.durees.every(x => x < 11), r.durees.map(x => f(x)).join('/') + ' s, prêt en ' + f(r.fin, 0) + ' s');
  check('Zénith : tout le démarrage avec la seule touche « étape suivante »', t.fin !== null && !t.j.refus.length, f(t.fin, 0) + ' s, ' + t.j.gestes.length + ' appuis');

  /* les pièges de la séquence */
  const s = S.creer('comete', { depart: 'froid' }), a = maquette('comete', 'sol', { froid: true }), va = (x) => { for (let u = 0; u < x; u += DT) { s.pas(a, null, DT); a.pas(DT); } };
  va(1); const r1 = s.commande('moteur1.demarrage', true), m1 = s.refus; s.commande('batterie', true); va(1); const r2 = s.commande('moteur1.demarrage', true), m2 = s.refus;
  check('sans batterie ni air, le démarreur refuse et dit pourquoi', !r1 && /courant/.test(m1) && !r2 && /auxiliaire/.test(m2), m1 + ' / ' + m2);
  s.commande('apu', true); va(20); const tot = s.etat.apu.marche; va(20); check('le groupe auxiliaire met une trentaine de secondes à tourner', !tot && s.etat.apu.marche);
  s.commande('pompe.gauche', true); s.commande('pompe.droite', true); s.commande('moteur1.demarrage', true); s.commande('moteur1.robinet', true); va(1); let mx = 0; for (let u = 0; u < 60; u += DT) { va(DT); mx = Math.max(mx, s.etat.moteurs[0].egt); }
  check('robinet ouvert trop tôt : démarrage chaud, alarme et procédure', mx > 725 && s.interne.m[0].sante < 1, 'EGT ' + f(mx, 0) + ' °C, santé du moteur ' + s.interne.m[0].sante);
  const d = demarrer('comete'); d.s.commande('moteur1.robinet', false); let n = 0; while (d.s.etat.moteurs[0].n2 > 6 && n < 300) { d.s.pas(d.a, null, DT); d.a.pas(DT); n += DT; }
  check('arrêt au robinet : le régime meurt en quelques dizaines de secondes', !d.s.etat.moteurs[0].marche && n > 10 && n < 60, f(n, 0) + ' s');
}
{
  /* démarrage chaud provoqué par la panne */
  for (const id of GROS) for (const mode of ['liste', null]) {
    const s = S.creer(id, { depart: 'froid', graine: 5 }), a = maquette(id, 'sol', { froid: true }), j = equipage(s, a, 'liste', 2, 1); s.panne('demarrageChaud', { moteur: 1 }); let vu = false;
    for (let t = 0; t < 700; t += DT) { s.pas(a, null, DT); a.pas(DT); if (s.alertes.some(x => /trop chaud/.test(x.texte))) vu = true; if (!vu || mode) j.pas(DT); if (!mode && vu && s.etat.moteurs[0].hs) break; if (s.etat.moteurs.every(m => m.marche)) break; }
    if (mode) check(id + ' : démarrage chaud coupé à temps, refroidi, puis réussi', vu && s.etat.moteurs.every(m => m.marche) && s.interne.m[0].sante === 1, 'gestes : ' + j.gestes.filter(x => /moteur1/.test(x.cle)).map(x => x.cle.slice(8) + (x.valeur === true ? '+' : '−')).join(' '));
    else check(id + ' : démarrage chaud non coupé : turbine détruite', vu && s.etat.moteurs[0].hs);
  }
}

/* ================================================================== */
console.log('Chaque panne, traitée puis laissée');
const froidHumide = { givrage: 0.8, exterieur: -8 };
/* laisse(r, g, id) : ce qui doit arriver si personne ne fait rien ; traite(r, g, id) : ce qu’on doit retrouver après la procédure */
const mk = (r) => r.s.etat.moteurs[r.k], Ek = (r) => r.s.effets.moteurs[r.k], sauf = (r) => !r.s.perte;
const ATTENDU = {
  feu: { op: { moteur: 1 }, duree: 260, alerte: /Feu/, traite: r => !mk(r).feu && !mk(r).robinet && mk(r).force === 0, laisse: r => /feu/i.test(r.s.perte || '') },
  extinction: { duree: 330, alerte: /arrêté/, traite: r => mk(r).marche && Ek(r).poussee > 0.9, laisse: r => !mk(r).marche },
  dommage: { duree: 300, alerte: /détruit/, traite: r => mk(r).hs && !mk(r).feu && !mk(r).robinet, laisse: r => /feu/i.test(r.s.perte || '') },
  pompage: { duree: 330, alerte: /pompe/, traite: r => mk(r).marche && !mk(r).pompage && Ek(r).poussee > 0.95 && mk(r).gaz >= 0.6, laisse: r => mk(r).hs },
  huile: { duree: 370, alerte: /huile/, traite: (r, g, id) => S.FICHES[id].n > 1 ? !mk(r).marche && !mk(r).hs : mk(r).marche, laisse: r => mk(r).hs },
  vibrations: { duree: 300, alerte: /vibrations/, traite: r => mk(r).marche && !mk(r).hs && mk(r).n1 < 62, laisse: r => mk(r).hs },
  oiseaux: { duree: 200, alerte: /./, phase: 'approche', traite: (r) => !mk(r).feu, laisse: (r, g, id) => mk(r).vibration > 2 || mk(r).hs || r.s.etat.cabine.vitre > 0 || r.vues.size > 0 },
  inverseur: { phase: 'approche', duree: 260, alerte: /Inverseur/, traite: r => r.s.effets.inverseurs[r.k] === false, laisse: r => r.s.effets.inverseurs[r.k] === false },
  drapeau: { duree: 200, alerte: /arrêté|freine/, traite: r => mk(r).marche || mk(r).drapeau > 0.9, laisse: r => Ek(r).trainee > 0.95 },
  magneto: { duree: 60, alerte: /ratés/, traite: r => Ek(r).poussee > 0.9, laisse: r => Ek(r).poussee < 0.85 },
  carburateur: { duree: 200, alerte: /carburateur/, traite: r => mk(r).marche && r.s.interne.glaceCarbu < 0.01 && Ek(r).poussee > 0.9, laisse: r => !mk(r).marche },
  fuite: { op: { cote: 'droite' }, duree: 420, alerte: /Fuite/, traite: (r, g, id) => S.FICHES[id].n > 1 ? r.s.etat.carburant.fuite === 0 && r.s.etat.carburant.total > 0.5 * S.FICHES[id].depart : r.s.etat.moteurs[0].marche && r.s.etat.carburant.gauche > 20, laisse: (r, g) => r.s.interne.repandu > 3 * r.s.interne.fuite.perdu * 0.3 && r.s.effets.balourd < -0.05 },
  pompeCarburant: { op: { cote: 'gauche' }, duree: 200, alerte: /[Pp]ompe|gravité|Pression/, traite: r => r.s.etat.moteurs.every(m => m.marche), laisse: (r, g, id) => id === 'pelican' ? r.s.etat.moteurs[0].marche && r.vues.has('Le carburant ne coule plus que par gravité') : !r.s.etat.moteurs[0].marche },
  transfert: { duree: 60, carburant: { comete: 12000, zenith: 100000 }, alerte: /central/, traite: r => r.s.etat.carburant.utilisable < r.s.etat.carburant.total - 100, laisse: r => r.s.etat.carburant.utilisable < r.s.etat.carburant.total - 100 },
  generatrice: { duree: 120, alerte: /Alternateur/, traite: (r, g, id) => g < 4 ? r.s.etat.elec.generatrices[r.k] : S.FICHES[id].ligne ? r.s.etat.elec.apu && r.s.etat.elec.alternatif > 80 : true, laisse: r => !r.s.etat.elec.generatrices[r.k] },
  electrique: { duree: 420, alerte: /Alimentation/, permises: /Alimentation/, traite: (r, g, id) => S.FICHES[id].ligne ? r.s.etat.elec.essentiel > 80 && r.s.etat.elec.ecrans >= 0.5 : r.s.etat.elec.batterie > 0.75, laisse: (r, g, id) => S.FICHES[id].ligne ? r.s.etat.elec.eolienne > 0.9 : r.s.etat.elec.batterie < 0.65 },
  apu: { duree: 40, alerte: /auxiliaire/, sansGeste: true, traite: r => !r.s.commande('apu', true) && /ne répond pas/.test(r.s.refus), laisse: r => r.s.interne.apuHS },
  fumee: { duree: 260, alerte: /Fumée/, traite: r => r.s.etat.cabine.fumee < 0.02 && !r.s.interne.busHS, laisse: (r, g, id) => S.FICHES[id].ligne ? /fumée/.test(r.s.perte || '') : r.s.etat.elec.alternatif === 0 },
  hydraulique: { variantes: id => S.FICHES[id].hydro.split('').map(circuit => ({ circuit })), duree: 150, alerte: /Circuit hydraulique/, traite: (r, g, id, op) => op.circuit !== 'B' || !r.s.effets.volets.fige, laisse: (r, g, id, op) => r.s.etat.hydro[op.circuit].pression < 40 && (op.circuit !== 'B' || r.s.effets.volets.fige) && (op.circuit !== 'A' || r.s.effets.train.bloque) },
  hydrauliqueTotale: { phase: 'approche', duree: 330, alerte: /pression hydraulique/, permises: /pression hydraulique/, traite: (r) => r.a.arret !== null && r.a.train > 0.97 && r.s.etat.cabine.securite, laisse: (r) => r.pire.lenteur > 0.3 },
  gouverne: { variantes: () => ['tangage', 'roulis', 'lacet'].map(axe => ({ axe })), duree: 60, alerte: /gouverne/, traite: (r, g, id, op) => r.s.effets.gouvernes[op.axe] === (g < 4 ? 0.65 : 0.45), laisse: (r, g, id, op) => r.s.effets.gouvernes[op.axe] < 0.7 },
  pressurisation: { duree: 340, alerte: /cabine/, traite: r => r.s.etat.cabine.altitude < 2600 && r.s.etat.cabine.lucidite === 1, laisse: r => /oxygène/.test(r.s.perte || '') },
  decompression: { duree: 420, alerte: /cabine/, traite: r => r.a.altitude < 3300 && r.s.etat.cabine.lucidite > 0.9 && r.s.etat.cabine.tombes, laisse: r => /oxygène/.test(r.s.perte || '') },
  vitre: { vol: id => ({ vitesse: (V.AVIONS[id] || S.FICHES[id]).vitesses.vne * 0.75 }), duree: 560, alerte: /Pare-brise/, traite: r => !r.s.interne.vitreFinie, laisse: r => r.s.interne.vitreFinie },
  degivrage: { milieu: (a) => ({ givrage: a.altitude > (a.id === 'pelican' ? 1300 : 8300) ? 0.8 : 0, exterieur: a.altitude > (a.id === 'pelican' ? 1300 : 8300) ? -8 : 4 }), duree: 420, alerte: /Glace|givr/, traite: r => r.s.etat.givre.ailes < 0.4 && r.s.etat.moteurs.every(m => m.marche) && r.s.etat.anemo.fiable, laisse: r => r.pire.portance < 0.85 && r.pire.masse > 0 && r.pire.trainee > 0.3 },
  sondes: { milieu: froidHumide, duree: 200, avant: (s) => { s.commande('degivrage.ailes', true); s.commande('degivrage.moteurs', true); s.commande('degivrage.sondes', true); }, alerte: /Vitesse indiquée|Chauffage/, permises: /^$/, traite: r => r.s.etat.anemo.fiable && Math.abs(r.s.etat.anemo.vitesse - r.a.vi) < 3, laisse: r => !r.s.etat.anemo.fiable },
  trainBloque: { phase: 'approche', duree: 330, alerte: /train/i, traite: r => r.a.train > 0.97 && r.a.arret !== null, laisse: r => r.a.train < 0.1 },
  jambe: { phase: 'approche', variantes: () => ['gauche', 'droite', 'avant'].map(cote => ({ cote })), duree: 330, alerte: /jambe|Train/, permises: /Train/, traite: (r, g, id, op) => r.s.effets.train.jambes[{ avant: 0, gauche: 1, droite: 2 }[op.cote]] === 0 && r.s.etat.cabine.securite, laisse: (r, g, id, op) => r.s.effets.train.jambes[{ avant: 0, gauche: 1, droite: 2 }[op.cote]] === 0 },
  pneu: { phase: 'approche', variantes: () => ['gauche', 'droite', 'avant'].map(cote => ({ cote })), duree: 330, alerte: /Pneu/, traite: (r, g, id, op) => r.s.effets.train.roule[{ avant: 0, gauche: 1, droite: 2 }[op.cote]] > 0.05 && r.a.arret !== null, laisse: r => r.s.etat.train.pneus.some(x => x === 0) },
  freins: { phase: 'approche', duree: 330, alerte: /Freins/, traite: (r, g) => r.s.interne.freinsHS === (g < 4 ? 0.5 : 0.25) && r.a.arret !== null, laisse: r => r.s.effets.freins < 0.51 },
  antipatinage: { phase: 'approche', vol: { freins: 0.45 }, duree: 330, alerte: /Antipatinage/, traite: r => r.s.etat.train.pneus.every(x => x === 1) && r.a.arret !== null, laisse: r => r.s.effets.freins < 0.8 && !r.s.etat.freins.antipatinage },
  volets: { phase: 'approche', duree: 330, alerte: /Volets/, traite: (r, g, id) => r.a.arret !== null && (g < 4 && S.FICHES[id].hydro ? r.a.volets > 0.6 : r.a.volets < 0.05 && r.a.touche > S.FICHES[id].vitesses.vref * 1.15), laisse: r => r.a.volets < 0.05 },
  voletsDissym: { phase: 'approche', avant: (s, a) => { a.volets = a.commandes.volets = 0.5; }, variantes: () => ['gauche', 'droite'].map(cote => ({ cote })), duree: 330, alerte: /dissym/, traite: (r, g, id, op) => (r.s.effets.volets.asymetrie > 0) === (op.cote === 'droite') && r.s.effets.volets.fige && r.a.volets === 0.5, laisse: r => Math.abs(r.s.effets.volets.asymetrie) > 0.1 },
  aerofreins: { phase: 'approche', duree: 330, alerte: /Aérofreins/, traite: r => r.s.effets.aerofreins === 0 && r.a.arret !== null, laisse: r => r.a.aerofreins === 0 }
};
{
  const T0 = Date.now(), manquants = Object.keys(S.CATALOGUE).filter(p => !ATTENDU[p] && p !== 'demarrageChaud');
  check('chaque panne du catalogue a son essai', !manquants.length, manquants.join(' ') || Object.keys(ATTENDU).length + 1 + ' pannes');
  const depuisTouche = lot('la touche « étape suivante » suffit partout, sans refus'), lent = lot('joueur lent (20 s de réaction, un geste toutes les 4 s) : personne n’est perdu');
  for (const p of Object.keys(ATTENDU)) {
    const A = ATTENDU[p], C = S.CATALOGUE[p], l = lot(C.nom + ' : ' + C.avions.join(', ')), tRetour = [];
    for (const id of C.avions) for (const op of (A.variantes ? A.variantes(id) : [A.op || {}])) for (const g of [3, 4]) {
      const F = S.FICHES[id], k = (op.moteur || (p === 'fuite' || p === 'pompeCarburant' ? (op.cote === 'droite' ? F.cote.indexOf(1) + 1 || 1 : 1) : F.n)) - 1, op2 = Object.assign({}, op); if (C.options.includes('moteur')) op2.moteur = k + 1;
      const base = { g, op: op2, phase: A.phase, duree: A.duree, milieu: null, vol: typeof A.vol === 'function' ? A.vol(id) : A.vol, carburant: A.carburant && A.carburant[id], avant: A.avant };
      const jeu = (mode, delai, cadence) => {
        const mil = typeof A.milieu === 'function' ? {} : A.milieu, o = Object.assign({}, base, { mode, delai, cadence, milieu: mil });
        if (typeof A.milieu === 'function') o.chaque = (s, a) => Object.assign(mil, A.milieu(a));
        const r = jouer(id, p, o); r.k = k; return r;
      };
      const qui = id + (Object.values(op).length ? ' ' + Object.values(op).join(' ') : '') + ' g' + g;
      const r = jeu('liste', 5, 1.6);
      if (!l.oui(!r.refusee, qui + ' refusée : ' + r.refusee)) continue;
      l.oui([...r.vues].some(x => A.alerte.test(x)), qui + ' : pas l’alerte attendue, vu ' + [...r.vues]); if (r.tPremiere !== null) tRetour.push(r.tPremiere);
      l.oui(sauf(r), qui + ' traitée mais perdue : ' + r.s.perte);
      l.oui(A.sansGeste || r.procs.size > 0, qui + ' : aucune procédure proposée'); l.oui(!r.j.refus.length, qui + ' : geste refusé ' + r.j.refus);
      l.oui(!r.restent.length, qui + ' : procédure inachevée ' + r.restent);
      const al = r.alarmes.filter(x => !(A.permises || /^$/).test(x) && !/Moteur arrêté/.test(x)); l.oui(!al.length, qui + ' : alarme après traitement ' + al);
      if (sauf(r)) l.oui(A.traite(r, g, id, op), qui + ' : pas stabilisée ' + r.s.alertes.map(x => x.texte));
      const t = g === 3 ? jeu('touche', 5, 1.6) : null; if (t) depuisTouche.oui(sauf(t) && !t.j.refus.length && !t.restent.length && A.traite(t, g, id, op), p + ' ' + qui + ' ' + (t.s.perte || t.j.refus[0] || t.restent[0] || 'pas stabilisée'));
      const q = g === 4 ? jeu('liste', 20, 4) : null; if (q) lent.oui(sauf(q), p + ' ' + qui + ' : ' + q.s.perte);
      const n = jeu(null); l.oui(A.laisse(n, g, id, op), qui + ' laissée : conséquence absente ' + (n.s.perte || '') + ' ' + n.s.alertes.map(x => x.texte)); l.oui(n.procs.size > 0 || A.sansGeste, qui + ' laissée : aucune procédure proposée');
    }
    l.fin('première alerte après ' + f(Math.min(...tRetour), 0) + (Math.max(...tRetour) - Math.min(...tRetour) > 1 ? ' à ' + f(Math.max(...tRetour), 0) : '') + ' s');
  }
  depuisTouche.fin(); lent.fin();
  console.log('  (' + f((Date.now() - T0) / 1000) + ' s de calcul)');
}

/* ================================================================== */
console.log('Moteurs et incendie');
/* fait tourner s et a pendant x secondes ; chaque(t) facultatif, rend false pour s’arrêter */
function tourner(s, a, x, chaque, mil, dt) { dt = dt || DT; for (let t = 0; t < x; t += dt) { s.pas(a, mil || null, dt); a.pas(dt); for (const e of s.evenements) if (e.t === 'ordre') a.ordre(e.cle, e.valeur); if (!s.garder) s.evenements.length = 0; if (chaque && chaque(t) === false) return t; } return x; }
function neuf(id, phase, o, vol) { o = Object.assign({ graine: 4, depart: phase === 'sol' ? 'pret' : 'vol' }, o); const s = S.creer(id, o), a = maquette(id, phase, vol); tourner(s, a, 1); return [s, a]; }
{
  let [s, a] = neuf('comete', 'vol'); s.panne('feu', { moteur: 1, gravite: 4 }); tourner(s, a, 8);
  const m = s.etat.moteurs[0], tot = m.feu; s.commande('moteur1.gaz', 0); s.commande('moteur1.robinet', false);
  const trop = s.commande('moteur1.extincteur1', true), pourquoi = s.refus; s.commande('moteur1.feu', true); s.commande('moteur1.extincteur1', true);
  let bas = 1; tourner(s, a, 29, () => { bas = Math.min(bas, m.force); }); const apres1 = m.feu, x2 = s.procedures[0].etapes[4], pret = x2.prete; tourner(s, a, 2);
  s.commande('moteur1.extincteur2', true); const t = tourner(s, a, 60, () => m.feu);
  check('feu tenace : la première bouteille l’affaiblit, trente secondes d’attente, la seconde l’éteint', tot && !trop && /poignée/.test(pourquoi) && apres1 && bas < 0.2 && !pret && !m.feu && t < 20, 'force au plus bas ' + f(bas, 2) + ', éteint ' + f(t, 0) + ' s après la seconde');
  const r1 = s.commande('moteur1.feu', false), r2 = s.commande('moteur1.demarrage', true); check('un moteur qui a brûlé ne se rallume pas', r1 && !r2 && /jamais|détruit/.test(s.refus), s.refus);
  [s, a] = neuf('comete', 'vol'); s.panne('feu', { moteur: 1, gravite: 3 }); tourner(s, a, 60); s.commande('moteur1.robinet', false); tourner(s, a, 30);
  check('robinet fermé sans poignée ni bouteille : le feu couve, il ne gagne plus l’aile', s.etat.moteurs[0].feu && s.etat.moteurs[0].force < 0.6 && s.interne.m[0].brule < 95, 'force ' + f(s.etat.moteurs[0].force, 2));

  /* rallumage en vol : l’enveloppe */
  const essai = (alt, v, apu) => {
    const [s, a] = neuf('comete', 'vol', {}, { altitude: alt, vitesse: v }); s.panne('extinction', { moteur: 1 }); s.panne('extinction', { moteur: 2 }); a.pas = () => {}; a.regimes = [0.05, 0.05]; a.gaz = 0; tourner(s, a, 40);
    if (apu) { s.commande('apu', true); tourner(s, a, 40); } s.commande('moteur1.robinet', false); s.commande('moteur1.demarrage', true); tourner(s, a, 15); s.commande('moteur1.robinet', true); tourner(s, a, 60, () => !s.etat.moteurs[0].marche); return s.etat.moteurs[0].marche;
  };
  const E = [essai(7000, 150), essai(7000, 90), essai(7000, 90, true), essai(9500, 150), essai(9500, 150, true)];
  check('rallumage : au moulinet si l’on va vite, à l’air du groupe auxiliaire sinon, jamais trop haut', E[0] && !E[1] && E[2] && !E[3] && !E[4], '7000 m 150 m/s ' + E[0] + ', 90 m/s ' + E[1] + ', 90 m/s avec groupe ' + E[2] + ', 9500 m ' + E[3]);
  const deux = (id) => { const s = S.creer(id, { graine: 2 }), a = maquette(id, 'vol', { altitude: 7000 }), j = equipage(s, a, 'touche', 6, 1.5); tourner(s, a, 2); for (let k = 1; k <= S.FICHES[id].n; k++) s.panne('extinction', { moteur: k }); let t = 0; s.garder = true; for (; t < 400 && !s.etat.moteurs.every(m => m.marche); t += DT) { s.pas(a, null, DT); a.pas(DT); j.pas(DT); } return { t, alt: a.altitude, ok: s.etat.moteurs.every(m => m.marche), refus: j.refus, n: j.gestes.length }; };
  for (const id of GROS) { const r = deux(id); check(id + ' : tous les moteurs éteints à 7 000 m, tous relancés avec la seule touche « étape suivante »', r.ok && !r.refus.length, f(r.t, 0) + ' s, ' + r.n + ' appuis, à ' + f(r.alt, 0) + ' m ' + r.refus); }
}

/* ================================================================== */
console.log('Carburant');
{
  const l = lot('masse conservée : départ = reste + brûlé + répandu + vidangé');
  let pire = 0;
  for (const id of IDS) {
    const F = S.FICHES[id], cap = somme(Object.values((V.AVIONS[id] ? { x: V.AVIONS[id].carburant.max } : F.reservoirs))), q0 = cap * 0.9, [s, a] = neuf(id, 'vol', { carburant: q0 });
    s.panne('fuite', { gravite: 4 }); s.commande('intercom', true); s.commande('vidange', true); s.commande('apu', true); if (F.n > 1) s.commande('transfert', 1);
    tourner(s, a, 500); const c = s.etat.carburant, I = s.interne, e = Math.abs(c.gauche + c.droite + c.centre + I.brule + I.repandu + I.vidange - q0); pire = Math.max(pire, e / q0);
    l.oui(e < q0 * 1e-9 && I.brule > 0, id + ' écart ' + e);
  }
  l.fin('écart relatif au plus ' + pire.toExponential(1));
  let [s, a] = neuf('comete', 'vol', { carburant: 12000 }, { altitude: 3000 }); s.commande('vidange', true); const c = s.etat.carburant, t0 = c.total; tourner(s, a, 100); const deb = (t0 - c.total) / 100; tourner(s, a, 1200, () => c.vidange);
  check('vidange : une quinzaine de kg par seconde, et elle se ferme seule au minimum', deb > 13 && deb < 18 && !c.vidange && c.total > 2480 && c.total <= 2500, f(deb) + ' kg/s, reste ' + f(c.total, 0) + ' kg');
  [s, a] = neuf('comete', 'sol'); check('pas de vidange au sol', !s.commande('vidange', true), s.refus);
  [s, a] = neuf('comete', 'vol', { carburant: 9000 }); s.panne('fuite', { cote: 'droite', gravite: 4 }); tourner(s, a, 400); const b1 = s.effets.balourd, d1 = s.etat.carburant.desequilibre; s.commande('moteur2.robinet', false); tourner(s, a, 5); const rf = s.etat.carburant.fuite; s.commande('transfert', 1); tourner(s, a, 900);
  check('fuite à droite → l’aile gauche pèse ; robinet fermé → fuite arrêtée ; transfert → équilibre, puis arrêt tout seul', b1 < -0.1 && d1 < -700 && rf === 0 && Math.abs(s.effets.balourd) < 0.02 && s.etat.carburant.transfert === 0, 'balourd ' + f(b1, 2) + ' → ' + f(s.effets.balourd, 3));
  for (const id of ['cigale', 'pelican', 'zenith']) {
    [s, a] = neuf(id, 'vol', { carburant: S.FICHES[id].depart * 0.02 }); const ts = []; let bas = false; tourner(s, a, 1500, (t) => { if (s.alertes.some(x => /épuisé/.test(x.texte))) bas = true; s.etat.moteurs.forEach((m, k) => { if (!m.marche && ts[k] === undefined) ts[k] = t; }); return ts.filter(x => x !== undefined).length < S.FICHES[id].n; }); tourner(s, a, 3);
    check(id + ' : panne sèche annoncée, puis tous les moteurs s’arrêtent, et la procédure de plané arrive', bas && s.etat.carburant.total < 1e-6 && s.procedures.some(p => p.id === 'planer'), 'à ' + ts.map(x => f(x, 0)).join('/') + ' s');
  }
  [s, a] = neuf('comete', 'vol', {}, { altitude: 9000 }); const d9 = s.etat.moteurs[0].debit, [s2] = neuf('comete', 'vol', {}, { altitude: 500 }); check('un réacteur brûle nettement moins en altitude, à manette égale', d9 < 0.6 * s2.etat.moteurs[0].debit, f(s2.etat.moteurs[0].debit, 0) + ' → ' + f(d9, 0) + ' kg/h');
}

/* ================================================================== */
console.log('Électricité, hydraulique, air');
{
  const tenir = (id, delester) => { const [s, a] = neuf(id, 'vol'); s.panne('electrique', { gravite: 4 }) || s.panne('generatrice', { gravite: 4 }); s.interne.tEolienne = -1e9; if (delester) s.commande('delestage', true); return tourner(s, a, 6000, () => s.etat.elec.batterie > 0) / 60; };
  const m = LIGNE.concat('pelican', 'cigale').map(id => [id, tenir(id), tenir(id, true)]); check('batterie seule : 12 à 25 minutes, trois fois plus en délestant', m.every(x => x[1] > 12 && x[1] < 26 && x[2] > 2.8 * x[1]), m.map(x => x[0] + ' ' + f(x[1], 0) + ' → ' + f(x[2], 0) + ' min').join(', '));
  let [s, a] = neuf('comete', 'vol', {}, { altitude: 3000 }); s.panne('electrique', { gravite: 4 }); s.garder = true; tourner(s, a, 25); const seule = s.interne.eolienne, v = s.etat.elec.essentiel, h = s.etat.hydro.C.pression; a.but.v = 38; tourner(s, a, 90);
  check('l’éolienne sort seule, donne courant et pression ; elle faiblit quand l’avion ralentit trop', seule && v > 100 && h > 150 && s.etat.elec.essentiel === 0, f(v, 0) + ' V, circuit C ' + f(h, 0) + ' bar ; à 38 m/s ' + s.etat.elec.essentiel + ' V');
  [s, a] = neuf('comete', 'vol', {}, { altitude: 1500, vitesse: 90 }); s.panne('hydraulique', { circuit: 'A' }); tourner(s, a, 60); a.commandes.train = true; tourner(s, a, 20); const bloque = a.train, ph = s.procedures.some(p => p.id === 'train'); s.commande('train.secours', true); const t = tourner(s, a, 60, () => a.train < 1); tourner(s, a, 2);
  check('circuit A vide : levier baissé, rien ; sortie de secours, trois vertes', bloque === 0 && ph && t > 10 && t < 20 && s.etat.train.jambes.every(x => x === 1) && !s.alertes.some(x => /[Tt]rain/.test(x.texte)), f(t, 0) + ' s');
  /* train coincé : l’alarme rouge crie en finale. Quand la mission demande de se poser sur l’eau, roues rentrées, elle n’a plus rien à dire (elle a sonné 84 s dans « Qui a besoin de roues ? ») */
  const crie = amerrir => { const [s, a] = neuf('comete', 'vol', {}, { altitude: 240, vitesse: 75 }); let n = 0; s.panne('trainBloque'); a.commandes.train = true; a.but.alt = 20; tourner(s, a, 40, () => { if (s.alertes.some(x => x.texte === 'Train non verrouillé')) n += DT; }, { amerrir }); return n; };
  const finale = crie(false), mer = crie(true); check('train coincé : « Train non verrouillé » en finale, jamais quand on se pose exprès sur l’eau', finale > 10 && mer === 0, f(finale, 0) + ' s, ' + f(mer, 0) + ' s');
  [s, a] = neuf('comete', 'vol', {}, { altitude: 3000 }); s.commande('moteur1.robinet', false); tourner(s, a, 30); check('un moteur arrêté ne coûte ni son circuit hydraulique ni le courant de l’autre', s.etat.hydro.A.pression > 170 && s.etat.elec.alternatif > 100 && s.effets.gouvernes.lenteur === 0, 'A ' + f(s.etat.hydro.A.pression, 0) + ' bar');
  const G = {}; for (const id of GROS) { [s, a] = neuf(id, 'vol', {}, { altitude: 3000 }); s.panne('hydrauliqueTotale'); tourner(s, a, 60); G[id] = s.effets.gouvernes; }
  check('plus d’hydraulique : gouvernes à moitié et lentes sur les avions de ligne, moins touchées sur le Pélican', G.comete.tangage === 0.5 && G.comete.lenteur > 0.75 && G.pelican.tangage >= 0.7 && G.pelican.lenteur < 0.4, 'comète ' + JSON.stringify(G.comete) + ' pélican ' + JSON.stringify(G.pelican));

  const cab = [5000, 9000, 11000].map(alt => { const [s, a] = neuf('comete', 'vol', {}, { altitude: alt }); tourner(s, a, 60); return [alt, s.etat.cabine.altitude, s.etat.cabine.diff]; });
  check('cabine : 2 400 m au plus à 11 000 m, moins de 0,62 bar d’écart', cab[2][1] < 2450 && cab[2][2] < 0.62 && cab[2][2] > 0.5, cab.map(x => x[0] + ' m → ' + f(x[1], 0) + ' m, ' + f(x[2], 2) + ' bar').join(' ; '));
  const lucide = (alt, g) => { const [s, a] = neuf('comete', 'vol', {}, { altitude: alt }); a.but.alt = alt; s.panne('decompression', { gravite: g }); return tourner(s, a, 900, () => !s.perte); };
  const lu = [lucide(6000, 4), lucide(9000, 4), lucide(11000, 4)]; check('sans masque, de moins en moins de temps quand on monte', lu[0] > 180 && lu[1] > 50 && lu[1] < 110 && lu[2] < lu[1] && lu[2] > 35, '6 000 m ' + f(lu[0], 0) + ' s, 9 000 m ' + f(lu[1], 0) + ' s, 11 000 m ' + f(lu[2], 0) + ' s');
  [s, a] = neuf('comete', 'vol'); s.panne('decompression', { gravite: 4 }); tourner(s, a, 4); s.commande('masques', true); a.but.alt = 9000; const sauve = tourner(s, a, 600, () => !s.perte) === 600; check('masques en place : dix minutes d’air', sauve && s.etat.cabine.lucidite === 1 && s.etat.cabine.oxygene < 0.4, 'reste ' + f(s.etat.cabine.oxygene, 2));

  /* givre */
  for (const id of GROS) {
    [s, a] = neuf(id, 'vol'); a.but.alt = a.altitude; tourner(s, a, 150, null, froidHumide); const E = s.effets, p = [E.portance, E.trainee, E.masse / S.FICHES[id].masse]; s.commande('degivrage.ailes', true); s.commande('degivrage.moteurs', true); s.commande('degivrage.sondes', true); tourner(s, a, 60, null, froidHumide);
    check(id + ' : deux minutes et demie de givre fort, puis dégivrage', p[0] < 0.9 && p[0] > 0.75 && p[1] > 0.15 && p[2] > 0.002 && s.effets.portance === 1 && s.effets.masse === 0 && s.etat.anemo.fiable, 'portance ' + f(p[0], 2) + ', traînée ' + f(p[1], 2) + ', masse +' + f(p[2] * 100, 1) + ' %');
  }
  /* sondes */
  [s, a] = neuf('comete', 'vol'); s.panne('sondes', { gravite: 3 }); tourner(s, a, 40); const v3 = s.etat.anemo.vitesse; [s, a] = neuf('comete', 'vol'); a.but.alt = 9000; s.panne('sondes', { gravite: 4 }); tourner(s, a, 5); a.but.alt = 9700; tourner(s, a, 110);
  check('sondes : bouchée devant, la vitesse affichée s’effondre ; bouchée partout, elle grimpe avec l’altitude', v3 < 20 && s.etat.anemo.vitesse > a.vi + 15, 'réelle 135 : ' + f(v3, 0) + ' et ' + f(s.etat.anemo.vitesse, 0) + ' m/s (+' + f(a.altitude - 9000, 0) + ' m)');
}

/* au-dessus des montagnes, aucune descente conseillée ne mène dans le relief ; un geste sans espoir n’est pas demandé */
{
  const l = lot('les descentes conseillées restent 500 m au-dessus du relief'), n = [];
  for (const [id, panne, alt, relief, m] of [['comete', 'decompression', 9000, 2900], ['zenith', 'vitre', 9000, 3000], ['comete', 'degivrage', 4500, 2400, { givrage: 0.8, exterieur: -6 }], ['pelican', 'degivrage', 3600, 2500, { givrage: 0.8, exterieur: -6 }], ['cigale', 'extinction', 2600, 1800], ['comete', 'decompression', 9000, 0, { relief: 2900 }]]) {
    const [s, a] = neuf(id, 'vol', null, { altitude: alt, relief }), sommet = Math.max(relief, m && m.relief || 0), r = { bas: 1e9, z: null }; if (panne !== 'extinction') s.panne(panne, { gravite: 4 });
    tourner(s, a, 700, (t) => { if (Math.abs(t % 3) < DT / 2) { const x = s.suivante(); if (x) { if (x.cle === 'vol.altitude') r.z = x.valeur; s.commande(x.cle, x.valeur); } } r.bas = Math.min(r.bas, a.altitude - sommet); }, m);
    l.oui(r.bas >= 500 && (r.z === null ? panne === 'extinction' : r.z >= sommet + 600), id + ' ' + panne + ' : ordre ' + r.z + ' m, passe à ' + f(r.bas, 0) + ' m du relief'); if (r.z) n.push(id + ' ' + r.z + ' m pour ' + sommet);
  }
  l.fin(n.join(', '));
  const b = lot('un geste que l’on sait refusé n’est jamais demandé (groupe auxiliaire en panne, vidange sans courant)');
  for (const id of LIGNE) for (const [x, y, cle] of [['apu', 'generatrice', 'apu'], ['apu', 'electrique', 'apu'], ['electrique', 'jambe', 'vidange']]) {
    const [s, a] = neuf(id, 'vol'); s.panne(x, { gravite: 4 }); s.panne(y, { gravite: 4, moteur: 1, cote: 'gauche' }); let vu = false; if (cle === 'vidange') for (const k of s.cles()) if (/^generatrice/.test(k.cle)) s.commande(k.cle, false);
    tourner(s, a, 60, () => { const n = s.suivante(); if (n && n.cle === cle && n.valeur) vu = true; else if (n) s.commande(n.cle, n.valeur); }); b.oui(!vu, id + ' ' + x + ' + ' + y + ' demande ' + cle);
  }
  for (const id of LIGNE) {                                                                /* vidange ouverte pendant l’approche : elle se ferme seule, on ne la redemande pas, fût-ce un instant */
    const [s, a] = neuf(id, 'approche', { carburant: S.FICHES[id].capacite * 0.6 }); s.panne('jambe', { cote: 'gauche' }); let non = '', ouverte = false;
    tourner(s, a, 240, () => { const n = s.suivante(); if (n && !s.commande(n.cle, n.valeur)) non = n.cle + ' : ' + s.refus; ouverte = ouverte || s.etat.carburant.vidange; }, null, 1 / 60); b.oui(ouverte && !non, id + ' approche ' + (ouverte ? non : 'jamais ouverte'));
  }
  b.fin();
}

/* ================================================================== */
console.log('Roues et freins');
{
  /* arrête l’avion lancé à v sur la piste. o : {freins, autofrein, panne, gaz} */
  const arreter = (id, v, o) => {
    o = o || {}; const [s, a] = neuf(id, 'sol', { graine: 9 }), F = S.FICHES[id]; s.interne.enVol = true; a.vsol = a.vv = a.vi = v; if (o.autofrein) s.commande('autofrein', o.autofrein); if (o.panne) s.panne(o.panne, o.op); if (o.autofrein) { a.auSol = false; a.altitude = a.hauteur = 5; tourner(s, a, 0.5); a.auSol = true; a.vsol = a.vv = a.vi = v; a.gaz = 0; } a.commandes.freins = o.freins || 0;
    const e0 = somme(s.interne.energie), d0 = a.dist, dec = []; let vp = v, bilan = 0; const t = tourner(s, a, 200, (t) => { dec.push((vp - a.vsol) / DT); vp = a.vsol; bilan += 0.4 * F.masse * a.vsol * DT; return a.vsol > 0; });
    const r = { s, a, t, d: a.dist - d0, disque: Math.max(...s.etat.freins.temperature), energie: somme(s.interne.energie) - e0, cinetique: F.masse * v * v / 2, autre: bilan, dec: somme(dec.slice(Math.floor(dec.length * 0.4), Math.floor(dec.length * 0.8))) / Math.max(1, Math.floor(dec.length * 0.8) - Math.floor(dec.length * 0.4)) };
    a.commandes.freins = 0; let j = 0, d = r.disque; tourner(s, a, 900, () => { j = Math.max(j, ...s.etat.freins.jante); d = Math.max(d, ...s.etat.freins.temperature); }); r.jante = j; r.creve = s.etat.train.pneus.filter(x => x === 0).length; r.disque = d; return r;
  };
  const l = lot('énergie : ce que l’avion perd, les freins le gagnent (à 3 % près)'), ch = [];
  for (const id of IDS) { const v = (V.AVIONS[id] || S.FICHES[id]).vitesses.vref, r = arreter(id, v, { freins: 0.6 }), e = (r.energie + r.autre) / r.cinetique; l.oui(Math.abs(e - 1) < 0.03, id + ' ' + f(e, 3)); ch.push([id, v, r]); }
  l.fin();
  check('atterrissage freiné aux deux tiers, sans inverseurs : freins chauds mais aucun pneu perdu', ch.every(x => x[2].creve === 0 && x[2].disque < 620), ch.map(x => x[0] + ' ' + f(x[1] * 3.6, 0) + ' km/h ' + f(x[2].d, 0) + ' m, disque ' + f(x[2].disque, 0) + '°, jante ' + f(x[2].jante, 0) + '°').join(' ; '));
  const rto = LIGNE.map(id => arreter(id, id === 'comete' ? 82 : 88, { freins: 1 })); check('décollage interrompu à la limite : freins brûlants, puis les pneus se dégonflent par leurs bouchons fusibles', rto.every(r => r.disque > 600 && r.creve === 2), rto.map(r => f(r.d, 0) + ' m, disque ' + f(r.disque, 0) + '°, jante ' + f(r.jante, 0) + '°, pneus ' + r.creve).join(' ; '));
  const auto = [1, 2, 3].map(n => arreter('comete', 70, { autofrein: n })); check('freinage automatique : trois ralentissements bien distincts', Math.abs(auto[0].dec - 1.5) < 0.15 && Math.abs(auto[1].dec - 2.2) < 0.2 && auto[2].dec > 2.7, auto.map(r => f(r.dec, 2) + ' m/s² ' + f(r.d, 0) + ' m').join(', '));
  const pat = [0.45, 1].map(x => arreter('comete', 70, { freins: x, panne: 'antipatinage' })); check('sans antipatinage : par petites touches tout va bien, à fond les pneus éclatent', pat[0].creve === 0 && pat[1].creve === 2, 'arrêt en ' + f(pat[0].d, 0) + ' et ' + f(pat[1].d, 0) + ' m');
  const fa = arreter('comete', 70, { freins: 1, panne: 'freins', op: { gravite: 4 } }), no = arreter('comete', 70, { freins: 1 }); check('freins affaiblis : distance multipliée', fa.d > 2.2 * no.d, f(no.d, 0) + ' → ' + f(fa.d, 0) + ' m');
  let [s, a] = neuf('comete', 'sol'); a.vsol = 60; a.commandes.freins = 1; const n0 = s.etat.freins.temperature[0]; tourner(s, a, 25); a.auSol = false; a.hauteur = a.altitude = 500; a.vi = a.but.v = 110; a.train = 1; const chaud = s.etat.freins.temperature[0]; a.commandes.train = true; tourner(s, a, 300); const air = s.etat.freins.temperature[0]; check('train sorti en l’air, les freins refroidissent vite', chaud > 200 && air < chaud * 0.5, f(n0, 0) + '° → ' + f(chaud, 0) + '° → ' + f(air, 0) + '° en 5 min');
}

/* ================================================================== */
console.log('Solidité');
function nombres(x, chemin, mauvais) { if (typeof x === 'number') { if (x - x !== 0) mauvais.push(chemin); } else if (x && typeof x === 'object') for (const k in x) nombres(x[k], chemin + '.' + k, mauvais); return mauvais; }
function hasard(g) { let a = g >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/* n’importe quoi, n’importe quand : commandes, pannes, givre, cadence d’images, posés et redécollages */
function singe(id, g, minutes, coupe) {
  const h = hasard(g), s = S.creer(id, { graine: g }), a = maquette(id, h() < 0.3 ? 'sol' : 'vol', { altitude: 3000 + h() * 6000 }), c = s.cles(), pannes = S.pannesDe(id), mil = { givrage: 0, exterieur: -5, pluie: 0 }, r = { mauvais: [], pannes: 0, gestes: 0, alertes: 0, s, bornes: [] };
  let tp = 40;
  for (let t = 0; t < minutes * 60; ) {
    const dt = 1 / 60 + h() * 0.05; t += dt; s.pas(a, mil, dt); a.pas(dt); for (const e of s.evenements) if (e.t === 'ordre') a.ordre(e.cle, e.valeur); s.evenements.length = 0; r.alertes = Math.max(r.alertes, s.alertes.length);
    if (h() < 0.03) { const q = c[Math.floor(h() * c.length)]; s.commande(q.cle, q.min !== undefined ? h() * 1.4 - 0.2 : h() < 0.1 ? undefined : q.etats[Math.floor(h() * q.etats.length)].valeur); r.gestes++; }
    if (h() < 0.01) { const n = s.suivante(); if (n) s.commande(n.cle, n.valeur); }
    if (h() < 0.004) { mil.givrage = h() < 0.5 ? 0 : h(); mil.exterieur = 20 - 60 * h(); a.gaz = h(); a.commandes.train = h() < 0.5; a.commandes.volets = h(); a.commandes.freins = h(); a.commandes.aerofreins = h(); a.but.alt = 500 + h() * 10000; a.but.v = 40 + h() * 120; if (h() < 0.15) { a.auSol = !a.auSol; } }
    if (t > tp) { tp += 20 + 60 * h(); if (s.panne(pannes[Math.floor(h() * pannes.length)])) r.pannes++; }
    if (coupe && t > coupe.t && !coupe.texte) { coupe.texte = s.instantane(); coupe.reste = null; }
    if (Math.floor(t) % 5 === 0 && !r.mauvais.length) { nombres(s.etat, 'etat', r.mauvais); nombres(s.effets, 'effets', r.mauvais); nombres(s.interne, 'interne', r.mauvais); const E = s.effets; if (E.portance < 0.5 || E.portance > 1 || E.freins < 0 || E.freins > 1 || Math.abs(E.balourd) > 1 || E.trainee < 0 || E.trainee > 1 || E.carburant < 0 || E.moteurs.some(m => m.poussee < 0 || m.poussee > 1.06 || m.trainee < 0 || m.trainee > 1)) r.bornes.push(JSON.stringify(E)); }
    if (s.perte) s.perte = null;                                                /* on continue quand même : rien ne doit casser */
  }
  r.empreinte = s.instantane(); return r;
}
{
  const l = lot('dix minutes de commandes et de pannes au hasard : aucun NaN, effets dans leurs bornes'); let g = 0, p = 0;
  for (const id of IDS) for (let k = 1; k <= 3; k++) { const r = singe(id, k * 101, 10); g += r.gestes; p += r.pannes; l.oui(!r.mauvais.length, id + ' ' + k + ' NaN ' + r.mauvais.slice(0, 4)); l.oui(!r.bornes.length, id + ' ' + k + ' bornes ' + r.bornes[0]); }
  l.fin(g + ' gestes, ' + p + ' pannes');
  const m = lot('même graine, même histoire ; autre graine, autre histoire'); for (const id of IDS) { m.oui(singe(id, 77, 4).empreinte === singe(id, 77, 4).empreinte, id + ' diverge'); m.oui(singe(id, 77, 4).empreinte !== singe(id, 78, 4).empreinte, id + ' insensible à la graine'); } m.fin();

  /* un état de vol incomplet ou absurde ne casse rien */
  const v = lot('état de vol vide, absurde ou NaN : on tient'); for (const id of IDS) for (const a of [{}, { altitude: NaN, vv: Infinity, gaz: 'x', regimes: [NaN], auSol: 1 }, { altitude: 1e9, vi: -50, regimes: null, commandes: null, volets: 9, train: -4 }]) { const s = S.creer(id, {}); let ok = true; try { for (let t = 0; t < 20; t += 0.1) { s.pas(a, { exterieur: NaN, givrage: 'beaucoup' }, 0.1); if (t === 5) S.pannesDe(id).forEach(p => s.panne(p)); } s.pas(null, null, 0.1); s.pas(a, null, NaN); s.pas(a, null, 50); } catch (e) { ok = e.message; } v.oui(ok === true && !nombres(s.etat, '', []).length && !nombres(s.effets, '', []).length, id + ' ' + ok + ' ' + nombres(s.etat, '', []).concat(nombres(s.effets, '', []))); } v.fin();

  /* cadence d’images : mêmes systèmes à 20, 30, 60 et 120 images par seconde */
  const cad = (id, dt) => { const s = S.creer(id, { graine: 6 }), a = { altitude: 6000, hauteur: 6000, vv: 130, vi: 130, vz: 0, vsol: 130, gaz: 0.7, regimes: [0.8, 0.8, 0.8, 0.8], volets: 0, train: 0, auSol: false, commandes: { train: false } }; for (let i = 0, n = Math.round(90 / dt); i < n; i++) { if (i === Math.round(5 / dt)) { s.panne('feu', { moteur: 1, gravite: 4 }); s.panne('hydraulique', { circuit: 'B' }); } if (i === Math.round(30 / dt)) { s.commande('moteur1.robinet', false); s.commande('moteur1.feu', true); s.commande('moteur1.extincteur1', true); } s.pas(a, { givrage: 0.5, exterieur: -10 }, dt); } return s.etat; };
  const c = lot('résultat indépendant de la cadence d’images (20 à 120 par seconde)'); let e = 0; for (const id of GROS) { const ref = cad(id, 1 / 60); for (const ips of [20, 30, 120]) { const x = cad(id, 1 / ips); [[x.moteurs[0].force, ref.moteurs[0].force], [x.hydro.B.pression / 207, ref.hydro.B.pression / 207], [x.givre.ailes, ref.givre.ailes], [x.carburant.total / 1000, ref.carburant.total / 1000]].forEach((q, i) => { const d = Math.abs(q[0] - q[1]); e = Math.max(e, d); c.oui(d < 0.01, id + ' ' + ips + ' ' + i + ' ' + q); }); } } c.fin('écart au plus ' + e.toExponential(1));

  /* point de passage : on fige, on recopie en texte, on reprend, et la suite est la même */
  const ps = lot('point de passage : la suite est identique après reprise'), oct = []; for (const id of IDS) for (const g of [5, 6]) {
    const h1 = hasard(g), s = S.creer(id, { graine: g }), a = maquette(id, 'vol'), noms = S.pannesDe(id); const etape = (s, a, n, jrn) => { for (let i = 0; i < n; i++) { s.pas(a, { givrage: 0.4, exterieur: -6 }, DT); a.pas(DT); if (i % 20 === 0) { const x = s.suivante(); if (x) { s.commande(x.cle, x.valeur); } jrn.push(x ? x.txt : '-'); } for (const e of s.evenements) if (e.t === 'ordre') a.ordre(e.cle, e.valeur); s.evenements.length = 0; } };
    etape(s, a, 60, []); for (let i = 0; i < 4; i++) s.panne(noms[Math.floor(h1() * noms.length)]); etape(s, a, 700, []);
    const texte = s.instantane(), b = maquette(id, 'vol'); oct.push(texte.length); for (const k in a) if (typeof a[k] !== 'function' && k !== 'effets') b[k] = JSON.parse(JSON.stringify(a[k])); Object.assign(b.but, a.but); const s2 = S.creer(id, { graine: 999 }); const ok = s2.reprendre(texte); ps.oui(ok, id + ' refusé'); const j1 = [], j2 = []; ps.oui(s2.alertes.map(x => x.texte).join() === s.alertes.map(x => x.texte).join(), id + ' ' + g + ' alertes différentes'); ps.oui(s2.procedures.map(x => x.titre + x.etapes.map(y => y.faite)).join() === s.procedures.map(x => x.titre + x.etapes.map(y => y.faite)).join(), id + ' ' + g + ' procédures différentes : ' + s2.procedures.map(x => x.titre + x.etapes.map(y => y.faite)).join() + ' / ' + s.procedures.map(x => x.titre + x.etapes.map(y => y.faite)).join());
    etape(s, a, 1500, j1); etape(s2, b, 1500, j2); ps.oui(JSON.stringify(s.etat) === JSON.stringify(s2.etat), id + ' ' + g + ' état divergent'); ps.oui(j1.join() === j2.join(), id + ' ' + g + ' consignes divergentes');
  }
  /* une descente commencée : les étapes rebâties sont celles d’origine, texte et altitude compris */
  for (const [id, panne, x] of [['comete', 'decompression', 90], ['comete', 'degivrage', 90], ['pelican', 'degivrage', 90], ['zenith', 'vitre', 90], ['pelican', 'feu', 6], ['zenith', 'extinction', 6]]) {
    const [s, a] = neuf(id, 'vol'), m = { givrage: 0.8, exterieur: -6 }; s.panne(panne, { gravite: 4, moteur: 1, cote: 'gauche' }); tourner(s, a, x, (t) => { if (Math.abs(t % 3) < DT / 2) { const x = s.suivante(); if (x) s.commande(x.cle, x.valeur); } }, m);
    const s2 = S.creer(id, {}), l = q => q.procedures.map(x => x.titre + '|' + x.conseil + '|' + x.etapes.map(y => y.txt + y.valeur + y.faite).join('|')).join('\n'); ps.oui(s2.reprendre(s.instantane()) && l(s) === l(s2) && s.procedures.length > 0, id + ' ' + panne + ' : ' + l(s) + ' / ' + l(s2));
  }
  ps.oui(S.creer('comete', {}).reprendre('{"id":"pelican"}') === false && S.creer('comete', {}).reprendre('n’importe quoi') === false, 'texte étranger accepté'); ps.fin(f(Math.max(...oct) / 1024) + ' ko au plus');

  /* coût */
  require('v8').setFlagsFromString('--expose-gc'); const gc = require('vm').runInNewContext('gc');
  /* Fenêtres courtes : au-delà d’un méga-octet, un ramassage tombe au milieu et cache ce qui a été créé. L’étalon (vingt petits objets par image, créés exprès) prouve que la mesure voit.
     On garde la fenêtre la plus basse : ce que le code crée à chaque image est dans toutes, une recompilation du moteur JavaScript dans quelques-unes.
     Le code optimisé, le seul qui ne range pas ses nombres dans des objets, est préparé à part : sur une machine chargée il arrive tard. Tant que la mesure est haute, on lui laisse du temps et d’autres fenêtres.
     Il arrive que le moteur JavaScript y renonce pour cet avion-là (sur GitHub, 1 091 octets quatre cents fois de suite, puis 347 avec un avion neuf) : on recommence avec un avion neuf, deux fois. Ce que le code crée vraiment y serait encore. */
  let puits = null; const cout = [], IMAGES = 250, attente = new Int32Array(new SharedArrayBuffer(4));
  for (const id of IDS) for (const etalon of [0, 20]) for (let neufs = 0; neufs < 3; neufs++) {
    const s = S.creer(id, { graine: 1 }), a = maquette(id, 'vol'), w = [], d = [], pas = (n) => { for (let i = 0; i < n; i++) { s.pas(a, froidHumide, 1 / 60); for (let k = 0; k < etalon; k++) puits = { a: k, b: puits === null, c: 1, d: 2 }; } };
    pas(4000); s.panne('feu', { moteur: 1 }); s.panne('gouverne'); pas(8000); s.evenements.length = 0;
    for (let j = 0, bas = Infinity; j < 60 || j < 400 && !etalon && bas >= 600; j++) {
      if (j >= 60) Atomics.wait(attente, 0, 0, 20);
      gc(); const h = process.memoryUsage().heapUsed, t0 = process.hrtime.bigint(); pas(IMAGES); d.push(Number(process.hrtime.bigint() - t0) / 1e3 / IMAGES); w.push((process.memoryUsage().heapUsed - h) / IMAGES); s.evenements.length = 0; bas = Math.min(bas, w[j]);
    }
    w.sort((x, y) => x - y); d.sort((x, y) => x - y); if (etalon) { cout[cout.length - 1].etalon = w[0]; break; } if (w[0] >= 600 && neufs < 2) continue;
    /* trois fois dix minutes : une vraie fuite grossit à chaque fois, une recompilation du moteur JavaScript ne laisse un reste qu’une fois */
    let reste = Infinity; for (let j = 0; j < 3; j++) { gc(); const h1 = process.memoryUsage().heapUsed; for (let i = 0; i < 36; i++) { pas(1000); s.evenements.length = 0; } gc(); reste = Math.min(reste, process.memoryUsage().heapUsed - h1); }
    cout.push({ id, us: d[0], o: w[0], reste }); break;
  }
  check('temps de calcul : moins de 0,05 ms par image', cout.every(x => x.us < 50), cout.map(x => x.id + ' ' + f(x.us, 1) + ' µs').join(', '));
  check('mémoire : moins de 600 octets de nombres de passage par image, aucun objet, rien qui s’accumule en dix minutes', cout.every(x => x.o < 600 && x.reste < 60000), cout.map(x => x.id + ' ' + f(x.o, 0) + ' o, reste ' + f(x.reste / 1024, 0) + ' ko').join(' ; '));
  check('la mesure de mémoire voit bien vingt petits objets créés exprès', cout.every(x => x.etalon - x.o > 700), cout.map(x => x.id + ' +' + f(x.etalon - x.o, 0) + ' o').join(', '));
}

/* ================================================================== */
console.log('Avec le vrai modèle de vol');
if (!/a\.effets/.test(fs.readFileSync(VOL, 'utf8'))) console.log('  (non vérifié : ' + path.basename(VOL) + ' ne lit pas encore a.effets)');
else {
  const pistes = [{ id: 'p', a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 0, z: -3000 }, largeur: 45, longueur: 3000, cap: 0, surface: 'dur' }], so = { y: 0, nx: 0, ny: 1, nz: 0, type: 'piste', piste: 'p' }, monde = { pistes, sol: (x) => { so.type = Math.abs(x) < 22.5 ? 'piste' : 'herbe'; return so; } }, H = 1 / 60, volants = IDS.filter(id => V.AVIONS[id]);
  const ec = d => ((d % 360) + 540) % 360 - 180;
  /* effets neutres ou pas d’effets du tout : la même trajectoire, au bit près */
  const l = lot('effets neutres : trajectoire identique au bit près, deux minutes de voltige douce');
  const voltige = (id, mode, effets) => {
    const P = V.AVIONS[id], a = V.creer(id, { y: 2500, cap: 20, vitesse: P.vitesses.croisiere * 0.85, assistance: mode, graine: 5 }), k = mode === 'assiste' ? 1 : 0.35, c = {}, r = []; if (effets) { a.effets = S.creer(id, { carburant: a.carburant }).effets; a.effets.carburant = a.carburant; }
    for (let t = 0; t < 120; t += H) { c.gaz = 0.55 + 0.4 * Math.sin(t * 0.21); c.roulis = 0.5 * k * Math.sin(t * 0.5); c.tangage = 0.12 * k * Math.sin(t * 0.7); c.lacet = 0.1 * Math.sin(t * 0.3); c.volets = P.crans.length > 1 && t % 60 > 40 ? 0.5 : 0; c.train = !P.trainRentrant || t % 80 > 50; c.aerofreins = t % 50 > 42 ? 0.6 : 0; V.pas(a, c, monde, H); a.evenements.length = 0; r.push(a.x, a.y, a.z, a.q.x, a.q.w, a.vi, a.roulis); }
    return r;
  };
  for (const id of volants) for (const mode of ['assiste', 'realiste']) {                  /* sans consommation : le poids ne doit pas brouiller la comparaison */
    const q = V.AVIONS[id].moteur.conso; V.AVIONS[id].moteur.conso = 0; const x = voltige(id, mode, false), y = voltige(id, mode, true); V.AVIONS[id].moteur.conso = q;
    l.oui(x.length === y.length && x.every((v, n) => v === y[n]), id + ' ' + mode + ' diffère au pas ' + Math.floor(x.findIndex((v, n) => v !== y[n]) / 7));
  }
  l.fin();
  /* vol en palier assisté, puis panne ; ou finale et arrêt */
  const voler = (id, o, T, prep, chaque) => { const P = V.AVIONS[id], a = V.creer(id, Object.assign({ y: 2000, cap: 0, vitesse: P.vitesses.croisiere * 0.75, assistance: 'assiste', graine: 5 }, o)), s = S.creer(id, { graine: 5 }), c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: a.volets, train: a.train > 0.5, aerofreins: 0, inverseurs: false }, z = { a, s, c, roulis: 0, y: 0, x: 0, touche: null }, v = P.vitesses.croisiere * 0.75; let fait = false;
    for (let t = 0; t < T && !a.casse; t += H) { if (!fait && t >= (o && o.finale ? 0 : 10)) { fait = true; s.pas(a, null, H); prep(s, a); } s.pas(a, o && o.milieu, H); if (o && o.finale) finale(a, c, P, z); else { c.tangage = borne((2000 - a.y) * 0.004 - a.vz * 0.03, -0.4, 0.4); c.roulis = borne(-ec(a.route) / 25, -0.8, 0.8); c.gaz = borne(0.55 + (v - a.vi) * 0.05, 0, 1); } if (chaque) chaque(a, c, s); V.pas(a, c, monde, H); for (const e of a.evenements) if (e.t === 'touche' && z.touche === null) { z.touche = e.vz; z.z0 = a.z; } a.evenements.length = 0; s.evenements.length = 0; if (t > 15) { z.roulis = Math.max(z.roulis, Math.abs(a.roulis)); z.y = Math.max(z.y, Math.abs(a.y - 2000)); } if (z.touche !== null) { z.x = Math.max(z.x, Math.abs(a.x)); if (a.vsol < 0.1) break; } }
    z.d = z.touche === null ? NaN : z.z0 - a.z; return z; };
  function finale(a, c, P, z) { const vise = a.id === 'comete' || a.id === 'zenith' ? -300 : a.id === 'pelican' ? -150 : -90, h = a.hauteur, hf = P.masse > 50000 ? 12 : P.masse > 10000 ? 7 : 4, d = a.z - vise, gC = d < 60 ? -2.5 : borne(-Math.atan2(h, Math.max(30, d)) * 57.3, -7, 1), g = borne(gC + (gC - a.pente) * 0.8, -P.assiste.descend, P.assiste.monte), m = g > 0 ? P.assiste.monte : P.assiste.descend; z.ig = z.ig === undefined ? a.gaz : borne(z.ig + (P.vitesses.vref - a.vi) * 0.004 * H, 0, 1); c.volets = 1; c.train = true;
    if (a.auSol) { c.gaz = 0; c.tangage = c.roulis = c.lacet = 0; c.freins = 0.6; c.inverseurs = !!P.moteur.inverseur && a.vsol > 25; } else if (h < hf) { c.gaz = 0; c.tangage = c.roulis = 0; } else { c.gaz = borne(z.ig + (P.vitesses.vref - a.vi) * 0.03, 0, 1); const x = Math.min(1, Math.abs(g) / m); c.tangage = (g > 0 ? 1 : -1) * (-0.6 + Math.sqrt(0.36 + 1.6 * x)) / 0.8; c.roulis = borne((borne(-a.x * 0.08, -20, 20) - ec(a.route)) / 18, -1, 1); } }
  const F0 = (id) => ({ finale: true, x: 10, y: V.preparer(id).hRepos + 1700 * Math.tan(3 / 57.3), z: 1700 - (id === 'comete' ? 300 : id === 'pelican' ? 150 : 90), vitesse: V.AVIONS[id].vitesses.vref * 1.02, pente: -3, volets: 1, train: true }), gros = volants.filter(id => GROS.includes(id));
  const vols = (nom, ids, prep, bon, o, T) => { const l = lot(nom), n = []; for (const id of ids) { const z = voler(id, o, T || 90, prep); l.oui(!z.a.casse && bon(z, id), id + ' ' + (z.a.casse || '') + ' roulis ' + f(z.roulis) + '° écart ' + f(z.y, 0) + ' m ' + f(z.a.vi) + ' m/s'); n.push(id + ' roulis ' + f(z.roulis) + '°, ' + f(z.a.vi, 0) + ' m/s'); } l.fin(n.join(' ; ')); };
  vols('moteur droit éteint : l’avion tient son palier sur l’autre', gros, s => s.panne('extinction', { moteur: s.etat.moteurs.length }), z => z.roulis < 15 && z.y < 150 && z.s.effets.moteurs[z.s.effets.moteurs.length - 1].poussee === 0);
  vols('plus d’hydraulique : lourd, lent, mais pilotable et sans oscillation', gros, s => { s.panne('hydrauliqueTotale'); }, z => z.roulis < 12 && z.y < 150, null, 200);
  vols('tous les moteurs perdus : il plane', volants, s => s.etat.moteurs.forEach((m, k) => s.panne('dommage', { moteur: k + 1, gravite: 3 })), z => z.a.vi > z.a.vs * 1.05 && z.a.vi < V.AVIONS[z.a.id].vitesses.vne, null, 45);
  vols('volet dissymétrique : l’avion penche, l’aide le tient', volants.filter(id => V.AVIONS[id].crans.length > 1), s => s.panne('voletsDissym', { gravite: 4, cote: 'droite' }), z => z.roulis < 15 && z.y < 200, { volets: 0.5 }, 60);
  vols('givre fort : décrochage plus haut, avion plus lourd', gros.concat('cigale'), () => {}, z => z.a.vs > V.AVIONS[z.a.id].vitesses.vs1 * 0.93 * 1.08 && z.s.effets.masse > 0, { milieu: froidHumide }, 160);
  const pos = lot('atterrissages : normal, freins faibles, inverseur, pneu, jambes, sans hydraulique'), m = [];
  for (const id of volants) {
    const n = voler(id, F0(id), 120, () => {}); pos.oui(!n.a.casse && n.a.vsol < 0.1 && n.x < 22, id + ' normal ' + n.a.casse + ' ' + f(n.x)); m.push(id + ' ' + f(n.d, 0) + ' m');
    const fr = voler(id, F0(id), 160, s => s.panne('freins', { gravite: 4 })); pos.oui(!fr.a.casse && fr.d > 1.2 * n.d, id + ' freins faibles ' + fr.a.casse + ' ' + f(fr.d, 0)); m[m.length - 1] += ' (freins faibles ' + f(fr.d, 0) + ')';
    const p = voler(id, F0(id), 160, s => s.panne('pneu', { cote: 'gauche' })); pos.oui(!p.a.casse && p.x < 25, id + ' pneu ' + p.a.casse + ' ' + f(p.x));
    if (!gros.includes(id)) continue;
    const i = voler(id, F0(id), 160, s => s.panne('inverseur', { moteur: 1 })); pos.oui(!i.a.casse && i.x < 25, id + ' inverseur ' + i.a.casse + ' ' + f(i.x));
    for (const cote of ['gauche', 'droite', 'avant']) { const j = voler(id, F0(id), 160, s => s.panne('jambe', { cote })); pos.oui(!j.a.casse && j.a.vsol < 0.2 && j.x < 40, id + ' jambe ' + cote + ' ' + j.a.casse + ' ' + f(j.x)); }
    const h = voler(id, F0(id), 160, (s) => { s.panne('hydrauliqueTotale'); for (const X of 'ABC') s.etat.hydro[X].quantite = 0; }); pos.oui(!h.a.casse && h.a.vsol < 0.1 && h.x < 30, id + ' sans hydraulique ' + h.a.casse + ' ' + f(h.x));
  }
  pos.fin(m.join(', '));
}

/* ================================================================== */
console.log('Textes et code');
{
  const vus = new Set(), cles = lot('chaque étape de procédure commande quelque chose qui existe sur cet avion'), bons = lot('français : apostrophe courbe, espace insécable, majuscule, phrases finies');
  for (const id of IDS) {
    const c = new Set(S.cles(id).map(q => q.cle).concat(['gaz', 'train', 'volets', 'aerofreins', 'vol.altitude', 'vol.vitesse'])); S.cles(id).forEach(q => { vus.add(q.nom); q.etats.forEach(x => vus.add(x.nom)); });
    for (const p of S.pannesDe(id)) for (const g of [3, 4]) for (const phase of ['vol', 'approche']) { const r = S.creer(id, { graine: 8 }), a = maquette(id, phase); tourner(r, a, 1); r.panne(p, { gravite: g }); r.garder = true; tourner(r, a, 60, () => { r.procedures.forEach(q => { vus.add(q.titre); vus.add(q.conseil); q.etapes.forEach(x => { vus.add(x.txt); vus.add(x.aide); if (x.cle) cles.oui(c.has(x.cle), id + ' ' + q.id + ' ' + x.cle); cles.oui(!!x.aide, id + ' ' + x.txt + ' sans explication'); }); }); r.alertes.forEach(x => vus.add(x.texte)); }, froidHumide, 0.2); r.evenements.forEach(e => { if (e.texte) vus.add(e.texte); }); }
  }
  for (const k in S.CATALOGUE) { vus.add(S.CATALOGUE[k].nom); vus.add(S.CATALOGUE[k].texte); }
  const source = fs.readFileSync(FICHIER, 'utf8'); (source.match(/'[^'\n]*(?:\\'[^'\n]*)*'/g) || []).filter(x => / /.test(x) && /[a-zà-ÿ]{3}/.test(x)).forEach(x => vus.add('~' + x.slice(1, -1).replace(/\\u00a0/g, '\u00a0')));
  for (let x of vus) { const morceau = x[0] === '~'; if (morceau) x = x.slice(1); bons.oui(!/[a-zà-ÿ]'[a-zà-ÿ]/i.test(x) && !/"/.test(x), 'apostrophe droite : ' + x); bons.oui(!/[^\u00a0\s] ?[;:!?»](\s|$)/.test(x) || /\u00a0[;:!?»]/.test(x) && !/ [;:!?»]/.test(x), 'espace insécable : ' + x); if (!morceau) { bons.oui(/^[A-ZÀÉÈÊÎÔ0-9]/.test(x), 'majuscule : ' + x); bons.oui(!/ {2}|^\s|\s$|\bundefined\b|\bNaN\b|null/.test(x), 'forme : [' + x + ']'); bons.oui(!/(^|[^a-zà-ÿ])(tu|ton|tes|toi)(?![a-zà-ÿ])/i.test(x), 'tutoiement : ' + x); } }
  cles.fin(); bons.fin(vus.size + ' textes');
  const nu = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/\/(?:[^\/\\\n]|\\.)+\/g?(?=\.|,|\))/g, 'R').replace(/\/\/.*$/gm, '');
  check('ES5 : ni flèche, ni let/const/class, ni gabarit, ni décomposition', !/=>|\b(let|const|class|import|export|async|await)\b|`|\.\.\./.test(nu), (nu.match(/=>|\b(let|const|class|import|export|async|await)\b|`|\.\.\./) || [''])[0]);
  check('ni page, ni THREE, ni horloge, ni hasard non reproductible', !/\b(document|window|THREE|Date|performance|requestAnimationFrame|localStorage)\b|Math\.random/.test(nu));
}

console.log(failures ? '\nFAIL : ' + failures + ' échec(s) sur ' + controles : '\nOK : ' + controles + ' contrôles');
process.exit(failures ? 1 : 0);
