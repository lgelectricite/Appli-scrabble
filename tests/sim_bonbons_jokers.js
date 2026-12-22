/*
 * Les prix des jokers de Bonbons, mesurés (Node, sans dépendance) : le script joue le VRAI moteur
 * (js/games/bonbons.js). Lancé à la main, jamais par tests/tout.js.
 *
 *   node tests/sim_bonbons_jokers.js             tout : les prix (deux profils), puis le revenu
 *   node tests/sim_bonbons_jokers.js prix        pépites dépensées par niveau sauvé, pour chaque joker
 *   node tests/sim_bonbons_jokers.js revenu      pépites gagnées par niveau neuf, sans joker
 *
 * Réglages : NB=300 (parties par niveau), COEURS=2 (petits processus en parallèle).
 * Le travail est découpé (un processus par profil et par niveau, ou par campagne) ; tout le hasard
 * est à graine fixe et chaque morceau a le sien : le découpage ne change aucun chiffre.
 *
 * Deux joueurs simulés : « bot » joue toujours le meilleur coup immédiat ; « moyen » joue un coup
 * sur deux au hasard. La règle de prix se juge sur « moyen » : aucun joker ne coûte plus de 1,5 fois
 * le moins cher, en pépites dépensées par niveau sauvé. Code d'erreur 1 si elle casse.
 */
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
require(ROOT + '/js/games/registry.js');
const bb = require(ROOT + '/js/games/bonbons.js');
const clone = globalThis.GG.clone;

const NB = Math.max(1, parseInt(process.env.NB || '300', 10));
const COEURS = Math.max(1, parseInt(process.env.COEURS || '2', 10));
const NIVEAUX = [5, 14, 18, 24, 29, 36, 40, 47, 53, 60, 300, 3002];
const PROFILS = ['moyen', 'bot'];
const RATIO_MAX = 1.5;   // aucun joker au-delà de 1,5 fois le meilleur marché
const REPERE = 25;       // pépites par niveau neuf, joueur moyen (conception)
const J = bb._JOKERS;

/* ---------- les joueurs simulés ---------- */
function lance(lvl, graine, g) {
  const st = bb.create(['Sim']);
  bb._setRandom(g);
  bb.apply(st, 0, { t: 'start', lvl });
  bb.apply(st, 0, { t: 'go' });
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
  /* NB parties d'un niveau, quatre fois les mêmes graines : sans joker, Cuillère, Éclair, Rab */
  prix(profil, lvl) {
    const r = { profil, lvl: +lvl, nb: NB, sans: 0, cuillere: 0, cuillereJ: 0, croix: 0, croixJ: 0, servis: 0, sauves: 0 };
    const prive = { cuillere: bb._mulberry(987654321), croix: bb._mulberry(987654321) };
    for (let k = 0; k < NB; k++) {
      const graine = 3000000 + 97 * k + r.lvl;
      const neuve = () => { const g = bb._mulberry(graine); return { g, h: bb._mulberry(graine * 7 + 1), st: lance(r.lvl, graine, g) }; };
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
    }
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
  ['sans', 'cuillere', 'cuillereJ', 'croix', 'croixJ', 'servis', 'sauves'].forEach(k => { t[k] = somme(tables, k); });
  const cout = {
    cuillere: J.cuillere.prix * t.cuillereJ / (t.cuillere - t.sans),
    croix: J.croix.prix * t.croixJ / (t.croix - t.sans),
    rab: J.rab.prix * t.servis / t.sauves
  };
  const v = [cout.cuillere, cout.croix, cout.rab], ratio = Math.max(...v) / Math.min(...v);
  console.log('\n--- Prix, joueur « ' + profil + ' » : ' + tables.length + ' niveaux × ' + tables[0].nb + ' parties ---');
  console.log('  niveau : sans joker, Cuillère (usages), Éclair (usages), Rab servis, sauvés');
  tables.forEach(x => console.log('  ' + String(x.lvl).padStart(6) + ' : ' + pct(x.sans / x.nb) + ', ' + pct(x.cuillere / x.nb) + ' (' + dec(x.cuillereJ / x.nb, 2) + '), ' +
    pct(x.croix / x.nb) + ' (' + dec(x.croixJ / x.nb, 2) + '), ' + x.servis + ', ' + x.sauves));
  console.log('  ensemble : sans joker ' + pct(t.sans / t.nb) + ' ; Cuillère ' + pct(t.cuillere / t.nb) + ' (' + dec(t.cuillereJ / t.nb, 2) + ' usage) ; Éclair ' +
    pct(t.croix / t.nb) + ' (' + dec(t.croixJ / t.nb, 2) + ' usage) ; Rab ' + t.servis + ' servis, ' + pct(t.sauves / t.servis) + ' sauvent le niveau');
  console.log('  pépites dépensées par niveau sauvé : Cuillère à ' + J.cuillere.prix + ' = ' + Math.round(cout.cuillere) + ' ; Éclair à ' + J.croix.prix + ' = ' +
    Math.round(cout.croix) + ' ; Rab à ' + J.rab.prix + ' = ' + Math.round(cout.rab) + ' ; rapport max/min ' + dec(ratio, 2));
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
    process.stdout.write(JSON.stringify(TACHES[process.argv[3]](process.argv[4], +process.argv[5])));
    return;
  }
  if (['tout', 'prix', 'revenu'].indexOf(quoi) === -1) { console.log('Usage : node tests/sim_bonbons_jokers.js [prix|revenu]'); process.exit(2); }
  const t0 = Date.now();
  let ok = true;
  if (quoi !== 'revenu') ok = await prix() && ok;
  if (quoi !== 'prix') ok = await revenu() && ok;
  console.log('\n' + (ok ? 'Règles de prix tenues.' : 'À REVOIR : une règle de prix casse.') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
  process.exit(ok ? 0 : 1);
})();
