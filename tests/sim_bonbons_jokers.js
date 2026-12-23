/*
 * Les prix des jokers de Bonbons, mesurés (Node, sans dépendance) : le script joue le VRAI moteur
 * (js/games/bonbons.js). Lancé à la main, jamais par tests/tout.js.
 *
 *   node tests/sim_bonbons_jokers.js             tout : les prix (deux profils), le record, puis le revenu
 *   node tests/sim_bonbons_jokers.js prix        pépites dépensées par niveau sauvé, pour chaque joker
 *   node tests/sim_bonbons_jokers.js record      ce que rapporte une Pochette-surprise, face à son prix
 *   node tests/sim_bonbons_jokers.js revenu      pépites gagnées par niveau neuf, sans joker
 *
 * Réglages : NB=300 (parties par niveau), COEURS=2 (petits processus en parallèle). La pochette se
 * mesure sur les mêmes parties, ouvertes POSES=4 fois chacune (deux cases tirées à chaque fois) :
 * son effet est plus petit que celui des autres jokers, il lui faut plus de parties.
 * Le travail est découpé (un processus par profil et par niveau, ou par campagne) ; tout le hasard
 * est à graine fixe et chaque morceau a le sien : le découpage ne change aucun chiffre.
 *
 * Deux joueurs simulés : « bot » joue toujours le meilleur coup immédiat ; « moyen » joue un coup
 * sur deux au hasard. La règle de prix se juge sur « moyen » : aucun joker ne coûte plus de 1,5 fois
 * le moins cher, en pépites dépensées par niveau sauvé. Seconde règle : une pochette ne rapporte
 * jamais plus que son prix, en moyenne, sur aucun niveau. Code d'erreur 1 si l'une casse.
 */
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
require(ROOT + '/js/games/registry.js');
const bb = require(ROOT + '/js/games/bonbons.js');
const clone = globalThis.GG.clone;

const NB = Math.max(1, parseInt(process.env.NB || '300', 10));
const COEURS = Math.max(1, parseInt(process.env.COEURS || '2', 10));
const POSES = Math.max(1, parseInt(process.env.POSES || '4', 10));
const NIVEAUX = [5, 14, 18, 24, 29, 36, 40, 47, 53, 60, 300, 3002];
const PROFILS = ['moyen', 'bot'];
const RATIO_MAX = 1.5;   // aucun joker au-delà de 1,5 fois le meilleur marché
const REPERE = 25;       // pépites par niveau neuf, joueur moyen (conception)
const J = bb._JOKERS;

/* ---------- les joueurs simulés ---------- */
/* pose : un hasard à part pour les cases de la Pochette-surprise (la partie garde le sien) */
function lance(lvl, graine, g, pose) {
  const st = bb.create(['Sim']);
  bb._setRandom(g);
  bb.apply(st, 0, { t: 'start', lvl });
  if (pose) bb._setRandom(pose);
  if (!bb.apply(st, 0, { t: 'go', pochette: !!pose, anim: false }).ok) throw new Error('pochette refusée, niveau ' + lvl + ', graine ' + graine);
  bb._setRandom(g);
  return st;
}
/* un échange : le meilleur coup immédiat, ou (joueur moyen) un coup sur deux tiré par h */
function joueCoup(st, profil, h) {
  const p = st.players[0];
  let m;
  if (profil === 'moyen' && h() < 0.5) {
    const tous = bb._allMoves(bb._ctxOf(st, p, null));
    m = tous[Math.floor(h() * tous.length)];
  } else m = bb._meilleurCoup(st, p);
  return !!m && bb.apply(st, 0, { t: 'swap', a: m[0], b: m[1], anim: false }).ok;
}
function finit(st, profil, h) {
  for (let n = 0; n < 500 && st.phase === 'play'; n++) if (!joueCoup(st, profil, h)) break;
  return !!(st.res && st.res.won);
}
/* la meilleure case d'un joker : essai sur une copie, avec un hasard à part */
function meilleureCase(st, k, prive) {
  const p = st.players[0], points = st.goal.k === 'score', reste = bb._goalLeft(st, p), score = p.score;
  let mieux = null;
  bb._setRandom(prive);
  for (let i = 0; i < 64; i++) {
    if (bb._refusJoker(st, p, k, i) !== null) continue;
    const e = clone(st), q = e.players[0];
    bb.apply(e, 0, { t: 'joker', k, i, anim: false });
    const gagne = !!(e.res && e.res.won);
    const v = (gagne ? 1e9 : 0) + (points ? 0 : (reste - bb._goalLeft(e, q)) * 1000) + (q.score - score);
    if (!mieux || v > mieux.v) mieux = { i, v, gagne };
  }
  return mieux;
}
/* joueur avisé : quand il reste 1 coup, ou qu'il manque 3 unités au plus (500 points = 1 unité),
   il cherche la meilleure case ; il joue le joker s'il finit le niveau, ou au dernier coup */
function finitAvec(st, k, profil, h, g, prive) {
  const p = st.players[0];
  let joues = 0;
  for (let n = 0; n < 500 && st.phase === 'play'; n++) {
    const unites = bb._goalLeft(st, p) / (st.goal.k === 'score' ? 500 : 1);
    if (!joues && (p.moves === 1 || unites <= 3)) {
      const c = meilleureCase(st, k, prive);
      bb._setRandom(g);
      if (c && (c.gagne || p.moves === 1)) {
        bb.apply(st, 0, { t: 'joker', k, i: c.i, anim: false });
        joues++;
        continue;
      }
    }
    if (!joueCoup(st, profil, h)) break;
  }
  return { gagne: !!(st.res && st.res.won), joues };
}

/* ---------- les tâches (un petit processus chacune) ---------- */
const TACHES = {
  /* NB parties d'un niveau, toujours les mêmes graines : sans joker, Cuillère, Éclair, Rab, pochette */
  prix(profil, lvl) {
    const r = { profil, lvl: +lvl, nb: NB, sans: 0, cuillere: 0, cuillereJ: 0, croix: 0, croixJ: 0, servis: 0, sauves: 0, pochette: 0, pochetteJ: 0 };
    const prive = { cuillere: bb._mulberry(987654321), croix: bb._mulberry(987654321), pochette: bb._mulberry(987654321) };
    for (let k = 0; k < NB; k++) {
      const graine = 3000000 + 97 * k + r.lvl;
      const neuve = pose => { const g = bb._mulberry(graine); return { g, h: bb._mulberry(graine * 7 + 1), st: lance(r.lvl, graine, g, pose) }; };
      let x = neuve();
      if (finit(x.st, profil, x.h)) r.sans++;
      else if (bb._refusRab(x.st, x.st.players[0]) === null && bb.apply(x.st, 0, { t: 'rab' }).ok) {
        // (la partie avec Rab est la partie sans joker, tant qu'elle n'a pas échoué)
        r.servis++;
        if (finit(x.st, profil, x.h)) r.sauves++;
      }
      ['cuillere', 'croix'].forEach(j => {
        x = neuve();
        const f = finitAvec(x.st, j, profil, x.h, x.g, prive[j]);
        if (f.gagne) r[j]++;
        r[j + 'J'] += f.joues;
      });
      for (let q = 0; q < POSES; q++) {
        x = neuve(prive.pochette);
        if (finit(x.st, profil, x.h)) r.pochette++;
        r.pochetteJ++;
      }
    }
    return r;
  },
  /* une pochette par partie, 16 parties par niveau : ce qu'elle fait gagner au-delà du meilleur
     score obtenu sans joker, et ce qu'elle change sur un niveau encore jamais réussi */
  record(profil, lvl, bloc) {
    const r = { profil, lvl: +lvl, nb: 16, sans: 0, avec: 0, best: 0, gain: 0, pire: 0, neufSans: 0, neufAvec: 0, ptsSans: 0, ptsAvec: 0 }, notes = [];
    const pose = bb._mulberry(987654321 + (bloc | 0));
    for (let q = 0; q < 2; q++) for (let k = 0; k < r.nb; k++) {
      const graine = 500000 + 1000000 * (bloc | 0) + 1000 * r.lvl + k, st = lance(r.lvl, graine, bb._mulberry(graine), q ? pose : null);
      if (!finit(st, profil, bb._mulberry(graine * 7 + 1))) continue;
      if (q) { r.avec++; r.ptsAvec += st.res.score; r.neufAvec += Math.floor(st.res.score / 1000); notes.push(st.res.score); }
      else { r.sans++; r.ptsSans += st.res.score; r.neufSans += Math.floor(st.res.score / 1000); r.best = Math.max(r.best, st.res.score); }
    }
    notes.forEach(n => { const g = Math.max(0, Math.floor(n / 1000) - Math.floor(r.best / 1000)); r.gain += g; r.pire = Math.max(r.pire, g); });
    return r;
  },
  /* une campagne, niveaux 1 à 60 rejoués jusqu'à la réussite, créditée par la vraie tirelire */
  campagne(profil, c) {
    const sac = bb._sac.vide(), parNiveau = [];
    let parties = 0, sansFin = 0;
    for (let L = 1; L <= 60; L++) {
      const avant = sac.pts;
      let ok = false;
      for (let a = 0; a < 300 && !ok; a++) {
        const graine = (profil === 'bot' ? 9000000 : 7000000) + 100000 * c + 1000 * L + a;
        const st = lance(L, graine, bb._mulberry(graine));
        ok = finit(st, profil, bb._mulberry(graine * 7 + 1));
        parties++;
        st.res.ts = parties;
        bb._sac.crediter(sac, st.res);
      }
      if (!ok) sansFin++;
      parNiveau.push(sac.pts - avant);
    }
    return { profil, c: +c, pts: sac.pts, parties, sansFin, parNiveau };
  },
  /* revenu par réussite : dix parties par niveau de 1 à 60 (dix tranches) */
  reussites(profil, tranche) {
    const r = { profil, parties: 0, gagnees: 0, points: 0, pepites: 0 };
    for (let n = 1; n <= 60; n++) for (let k = 10 * tranche; k < 10 * tranche + 10; k++) {
      const graine = 3000000 + 97 * k + n, st = lance(n, graine, bb._mulberry(graine));
      r.parties++;
      if (!finit(st, profil, bb._mulberry(graine * 7 + 1))) continue;
      r.gagnees++;
      r.points += st.res.score;
      r.pepites += Math.floor(st.res.score / 1000);
    }
    return r;
  }
};
function processus(args) {
  return new Promise((ok, ko) => {
    const p = spawn(process.execPath, [__filename, 'tache'].concat(args.map(String)), { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
    let sortie = '';
    p.stdout.on('data', d => { sortie += d; });
    p.on('close', code => {
      if (code !== 0) return ko(new Error('tâche ' + args.join(' ') + ' : sortie ' + code));
      ok(JSON.parse(sortie));
    });
  });
}
async function enParallele(taches) {
  const res = new Array(taches.length);
  let suivante = 0;
  await Promise.all(Array.from({ length: Math.min(COEURS, taches.length) }, async () => {
    while (suivante < taches.length) { const n = suivante++; res[n] = await processus(taches[n]); }
  }));
  return res;
}

/* ---------- les bilans ---------- */
const pct = x => (100 * x).toFixed(1).replace('.', ',') + ' %';
const dec = (x, n) => x.toFixed(n).replace('.', ',');
const somme = (t, k) => t.reduce((s, x) => s + x[k], 0);

function bilanPrix(profil, tables) {
  const t = { nb: somme(tables, 'nb') };
  ['sans', 'cuillere', 'cuillereJ', 'croix', 'croixJ', 'servis', 'sauves', 'pochette', 'pochetteJ'].forEach(k => { t[k] = somme(tables, k); });
  const cout = {
    cuillere: J.cuillere.prix * t.cuillereJ / (t.cuillere - t.sans),
    croix: J.croix.prix * t.croixJ / (t.croix - t.sans),
    rab: J.rab.prix * t.servis / t.sauves,
    // (chaque partie sans joker compte pour les POSES parties avec pochette de même graine)
    pochette: J.pochette.prix * t.pochetteJ / (t.pochette - t.sans * POSES)
  };
  const v = [cout.cuillere, cout.croix, cout.rab, cout.pochette], ratio = Math.max(...v) / Math.min(...v);
  console.log('\n--- Prix, joueur « ' + profil + ' » : ' + tables.length + ' niveaux × ' + tables[0].nb + ' parties ---');
  console.log('  niveau : sans joker, Cuillère (usages), Éclair (usages), Rab servis, sauvés, Pochette-surprise');
  tables.forEach(x => console.log('  ' + String(x.lvl).padStart(6) + ' : ' + pct(x.sans / x.nb) + ', ' + pct(x.cuillere / x.nb) + ' (' + dec(x.cuillereJ / x.nb, 2) + '), ' +
    pct(x.croix / x.nb) + ' (' + dec(x.croixJ / x.nb, 2) + '), ' + x.servis + ', ' + x.sauves + ', ' + pct(x.pochette / x.pochetteJ)));
  console.log('  ensemble : sans joker ' + pct(t.sans / t.nb) + ' ; Cuillère ' + pct(t.cuillere / t.nb) + ' (' + dec(t.cuillereJ / t.nb, 2) + ' usage) ; Éclair ' +
    pct(t.croix / t.nb) + ' (' + dec(t.croixJ / t.nb, 2) + ' usage) ; Rab ' + t.servis + ' servis, ' + pct(t.sauves / t.servis) + ' sauvent le niveau ; Pochette ' + pct(t.pochette / t.pochetteJ) +
    ' (' + dec(100 * (t.pochette / t.pochetteJ - t.sans / t.nb), 1) + ' points de plus, ' + t.pochetteJ + ' parties)');
  console.log('  pépites dépensées par niveau sauvé : Cuillère à ' + J.cuillere.prix + ' = ' + Math.round(cout.cuillere) + ' ; Éclair à ' + J.croix.prix + ' = ' +
    Math.round(cout.croix) + ' ; Rab à ' + J.rab.prix + ' = ' + Math.round(cout.rab) + ' ; Pochette à ' + J.pochette.prix + ' = ' + Math.round(cout.pochette) + ' ; rapport max/min ' + dec(ratio, 2));
  return ratio;
}
async function prix() {
  const taches = [];
  PROFILS.forEach(p => NIVEAUX.forEach(n => taches.push(['prix', p, n])));
  const res = await enParallele(taches);
  let ok = true;
  PROFILS.forEach(p => {
    const r = bilanPrix(p, res.filter(x => x.profil === p));
    if (p !== 'moyen') { console.log('  (pour information : la règle se juge sur le joueur moyen)'); return; }
    ok = r <= RATIO_MAX;
    console.log((ok ? '  OK   ' : '  FAIL ') + 'aucun joker au-delà de ' + dec(RATIO_MAX, 1) + ' fois le meilleur marché');
  });
  return ok;
}
/* une pochette ne doit jamais se rembourser toute seule : ni face au record, ni sur un niveau neuf.
   Un premier passage trouve les niveaux les plus généreux ; comme le plus grand de soixante petits
   échantillons est flatté par le hasard, ces niveaux-là sont rejoués sur des graines neuves (REPRISES
   blocs de 16 parties, chacun avec son record), et c'est ce second passage qui juge */
const REPRISES = 12, SUSPECTS = 4;
const auRecord = x => (x.best > 0 ? x.gain / x.nb : 0), auNeuf = x => (x.neufAvec - x.neufSans) / x.nb;
async function record() {
  const prixP = J.pochette.prix, taches = [], secondes = [];
  PROFILS.forEach(p => { for (let L = 1; L <= 60; L++) taches.push(['record', p, L]); });
  const res = await enParallele(taches);
  const pires = (p, f) => res.filter(x => x.profil === p).sort((a, b) => f(b) - f(a)).slice(0, SUSPECTS).map(x => x.lvl);
  PROFILS.forEach(p => new Set(pires(p, auRecord).concat(pires(p, auNeuf))).forEach(L => { for (let q = 1; q <= REPRISES; q++) secondes.push(['record', p, L, q]); }));
  const res2 = await enParallele(secondes);
  let ok = true;
  console.log('\n--- Ce que rapporte une Pochette-surprise à ' + prixP + ' pépites, niveaux 1 à 60 ---');
  PROFILS.forEach(p => {
    const t = res.filter(x => x.profil === p), battables = t.filter(x => x.best > 0), n = somme(t, 'nb');
    console.log('  joueur « ' + p + ' » : ' + pct(somme(t, 'sans') / n) + ' de réussite sans, ' + pct(somme(t, 'avec') / n) + ' avec ; ' +
      Math.round(somme(t, 'ptsSans') / somme(t, 'sans')) + ' puis ' + Math.round(somme(t, 'ptsAvec') / somme(t, 'avec')) + ' points par réussite');
    console.log('    en moyenne : ' + dec(somme(battables, 'gain') / somme(battables, 'nb'), 1) + ' pépites au-delà du record (le meilleur de 16 parties sans joker), jusqu’à ' + Math.max(...battables.map(x => x.pire)) +
      ' sur une seule partie ; ' + dec((somme(t, 'neufAvec') - somme(t, 'neufSans')) / n, 1) + ' de plus par partie sur un niveau neuf');
    const t2 = res2.filter(x => x.profil === p), niv = [...new Set(t2.map(x => x.lvl))].map(L => {
      const b = t2.filter(x => x.lvl === L), c = b.filter(x => x.best > 0);
      return { L, rec: c.length ? somme(c, 'gain') / somme(c, 'nb') : 0, neuf: somme(b, 'neufAvec') / somme(b, 'nb') - somme(b, 'neufSans') / somme(b, 'nb') };
    }).sort((a, b) => a.L - b.L);
    console.log('    niveaux les plus généreux, rejoués ' + 16 * REPRISES + ' fois (record, niveau neuf) : ' + niv.map(x => x.L + ' : ' + dec(x.rec, 1) + ', ' + dec(x.neuf, 1)).join(' ; '));
    const bon = niv.every(x => x.rec < prixP && x.neuf < prixP);
    ok = ok && bon;
    console.log((bon ? '  OK   ' : '  FAIL ') + 'jamais rentable en moyenne, sur aucun niveau');
  });
  return ok;
}
async function revenu() {
  const taches = [];
  PROFILS.forEach(p => { for (let c = 0; c < 8; c++) taches.push(['campagne', p, c]); });
  for (let k = 0; k < 10; k++) taches.push(['reussites', 'moyen', k]);
  const res = await enParallele(taches);
  console.log('\n--- Revenu sans joker, niveaux 1 à 60 ---');
  let ok = true;
  PROFILS.forEach(p => {
    const c = res.filter(x => x.profil === p && x.parNiveau), par = somme(c, 'pts') / (60 * c.length);
    const niv = c[0].parNiveau.map((_, i) => ({ L: i + 1, v: c.reduce((s, x) => s + x.parNiveau[i], 0) / c.length })).sort((a, b) => a.v - b.v);
    console.log('  règle du record, joueur « ' + p + ' » : ' + dec(par, 1) + ' pépites par niveau neuf (' + dec(somme(c, 'parties') / (60 * c.length), 1) +
      ' tentatives ; ' + somme(c, 'pts') + ' pépites et ' + somme(c, 'parties') + ' parties en ' + c.length + ' campagnes, de ' + Math.min(...c.map(x => x.pts)) + ' à ' +
      Math.max(...c.map(x => x.pts)) + ') ; de ' + dec(niv[0].v, 0) + ' (niveau ' + niv[0].L + ') à ' + dec(niv[59].v, 0) + ' (niveau ' + niv[59].L + ')' +
      (somme(c, 'sansFin') ? ' ; niveaux jamais réussis : ' + somme(c, 'sansFin') : ''));
    if (p === 'moyen') {
      ok = Math.abs(par - REPERE) < 0.25 * REPERE;
      console.log((ok ? '  OK   ' : '  FAIL ') + 'à moins de 25 % du repère de ' + REPERE + ' pépites par niveau neuf');
    }
  });
  const r = res.filter(x => x.gagnees !== undefined), g = somme(r, 'gagnees');
  console.log('  par réussite, joueur « moyen » : ' + pct(g / somme(r, 'parties')) + ' de réussite, ' + Math.round(somme(r, 'points') / g) + ' points et ' +
    dec(somme(r, 'pepites') / g, 1) + ' pépites par réussite');
  return ok;
}

(async () => {
  const quoi = process.argv[2] || 'tout';
  if (quoi === 'tache') {
    process.stdout.write(JSON.stringify(TACHES[process.argv[3]](process.argv[4], +process.argv[5], +process.argv[6] || 0)));
    return;
  }
  if (['tout', 'prix', 'record', 'revenu'].indexOf(quoi) === -1) { console.log('Usage : node tests/sim_bonbons_jokers.js [prix|record|revenu]'); process.exit(2); }
  const t0 = Date.now();
  let ok = true;
  if (quoi === 'tout' || quoi === 'prix') ok = await prix() && ok;
  if (quoi === 'tout' || quoi === 'record') ok = await record() && ok;
  if (quoi === 'tout' || quoi === 'revenu') ok = await revenu() && ok;
  console.log('\n' + (ok ? 'Règles de prix tenues.' : 'À REVOIR : une règle de prix casse.') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
  process.exit(ok ? 0 : 1);
})();
